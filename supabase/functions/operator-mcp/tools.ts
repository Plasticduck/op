// The lookups the connector offers Claude and ChatGPT: Operator AI's own, run as the person who
// connected, so what each one can see is decided in the same places (row-level
// security, the other functions' checks, site_data.ts). All of them only read. Opening
// the Documents and Development pages' files (files.ts) is the one thing Operator AI can't do.
//
// Left out on purpose: Operator AI's pickers and PDF reports (they draw on its page;
// the apps make their own), its past conversations, and CoreNav (which has its own
// connector in Claude).

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import type Anthropic from 'npm:@anthropic-ai/sdk'
import { CONNECT_ACCOUNT } from '../_shared/connect.ts'
import { FlexWash, FLEX_CALL_TOOL, FLEX_DESCRIBE_TOOL, flexCatalog, flexPrompt, flexUserNote } from '../ask-operator/flexwash.ts'
import { fpaPrompt, type FpaVersionInfo } from '../ask-operator/fpa.ts'
import { HOURLY_TOOL, hourlyCars } from '../ask-operator/hourly.ts'
import { HOUSE_ACCOUNTS_NOTE, HOUSE_ACCOUNTS_TOOL, houseAccounts } from '../ask-operator/house_accounts.ts'
import { ISOLVED_LABOR_TOOL, ISOLVED_NOTE, ISOLVED_ON_CLOCK_TOOL, isolvedLabor, isolvedOnTheClock } from '../ask-operator/isolved.ts'
import { NO_ISOLVED_HOURS_NOTE, siteWatchHoursRefusal, withoutHours } from '../ask-operator/labor_hours.ts'
import { MEMBERSHIPS_NOTE, MEMBERSHIPS_TOOL, activeMemberships } from '../ask-operator/memberships.ts'
import { PERF_TOOL, QUERY_DASHBOARD_TOOL, RUN_SQL_TOOL, SCHEMA, buildPerf, dashboardQuery, loadPerfFeed, siteNum, type DataAccess } from '../ask-operator/site_data.ts'
import { isLaborPlanner, STAFFING_NOTE, STAFFING_TOOL, staffingPlan } from '../ask-operator/staffing.ts'
import { DOCUMENTS, developmentTools, documentTools } from './files.ts'

export type Ctx = {
  svc: SupabaseClient
  userClient: SupabaseClient
  uid: string
  email: string
  access: DataAccess
}
// deno-lint-ignore no-explicit-any
type Input = any
export type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }
export type ConnectorTool = {
  name: string
  title: string
  description: string
  inputSchema: Record<string, unknown>
  run: (input: Input) => Promise<string | Content[]>
}

// Claude's apps take about 150,000 characters from one tool; this keeps an answer
// readable and leaves it room to think.
export const MAX_CHARS = 60_000

// As many rows as fit, as valid JSON, saying so when some were left out.
export function fitRows(rows: unknown[], max = MAX_CHARS): string {
  const full = JSON.stringify(rows)
  if (full.length <= max) return full
  const kept: string[] = []
  let size = 200
  for (const r of rows) {
    const t = JSON.stringify(r)
    if (size + t.length + 1 > max) break
    kept.push(t)
    size += t.length + 1
  }
  return `{"rows":[${kept.join(',')}],"note":"Showing the first ${kept.length} of ${rows.length} rows; the rest were too long to send. Select fewer columns, summarize, or ask for a smaller range."}`
}

const clip = (text: string, max = MAX_CHARS) =>
  text.length <= max ? text : `${text.slice(0, max)}… (cut off here: ${text.length.toLocaleString('en-US')} characters in all. Ask for less at a time.)`

const centralDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date())

// Sent when an app connects. Clients may show only the start of it (ChatGPT: 512
// characters), so the detail is in operator_guide.
export const INSTRUCTIONS =
  "Operator is the user's car wash operations system. These tools read live business data and cannot change anything: if asked to add, edit, approve or delete something, say it has to be done in Operator (operator.washlyfe.com). Call operator_guide first in a conversation: it lists the database tables and says which tool answers what. Labor hours come only from the iSolved tools. Every result is already limited to what this person may see, so an empty result means nothing they can see, not that nothing exists. Give the real numbers, never estimates."

const GUIDE_TOOL = {
  name: 'operator_guide',
  description:
    "How to look things up in Operator: today's date, which tool answers which question, the database tables and columns for run_sql, and what the figures mean. Call it once before using the other tools.",
  inputSchema: { type: 'object', properties: {} },
}

const FLEX_LIST_TOOL = {
  name: 'flexwash_endpoints',
  description:
    'The list of FlexWash reports and lookups (names, inputs and what each returns), the car wash IDs, and the rules for using them. FlexWash is the point of sale and membership system at the FlexWash sites. Call it before flexwash_call.',
  inputSchema: { type: 'object', properties: {} },
}

// The super admin's own setting for the page (page_access): the person's, else their role's.
async function documentsOpen({ userClient, uid, email }: Ctx): Promise<boolean> {
  if (email.trim().toLowerCase() === 'kevan@washlyfe.com') return true
  const { data, error } = await userClient.from('page_access').select('user_id, allowed').eq('page', DOCUMENTS.path)
  if (error) return false
  const rows = (data ?? []) as { user_id: string | null; allowed: boolean }[]
  return (rows.find((r) => r.user_id === uid) ?? rows.find((r) => !r.user_id))?.allowed ?? true
}

export async function toolsFor(ctx: Ctx): Promise<ConnectorTool[]> {
  const { svc, userClient, uid, access } = ctx
  const { profile, isManagerPlus, perfAvailable, allowedNumbers, flexAccess } = access
  const mightyWash = profile.account_id === CONNECT_ACCOUNT
  const officeLogin = profile.role_category === 'corporate_display'
  const hourly = perfAvailable && mightyWash
  const isolved = isManagerPlus && mightyWash && !officeLogin
  const lube = isManagerPlus && mightyWash
  const staffing = mightyWash && !officeLogin && isLaborPlanner(ctx.email)
  const flex = flexAccess ? new FlexWash(svc, flexAccess) : null
  // Documents is for every login, unless Kevan has blocked that page for them or their role.
  // Development is for the people dev_reader() names (or anyone Kevan has granted it).
  const [{ data: devReader }, documents] = await Promise.all([officeLogin ? { data: false } : userClient.rpc('dev_reader'), documentsOpen(ctx)])
  const development = devReader === true
  const isolvedCtx = { userClient, svc, uid, accountId: profile.account_id, roleCategory: profile.role_category ?? null }

  const guide = async () => {
    // The FP&A model is described only to the people on its reader list.
    let fpa = ''
    if (!officeLogin) {
      const { data: canRead } = await userClient.rpc('fpa_can_read')
      if (canRead === true) {
        const { data } = await userClient.from('fpa_current_version').select('label, last_closed_month, info').maybeSingle()
        if (data) fpa = fpaPrompt(data as FpaVersionInfo)
      }
    }
    return [
      `Today is ${centralDate()} (Central).`,
      `WHICH TOOL
${perfAvailable ? `- get_site_performance: cars, cars per hour, sales, labor %, conversion, recharge and churn, today and the last 30 days. query_dashboard: one of those metrics for every site over a date range.
` : ''}${hourly ? `- hourly_cars: anything by hour of the day.
` : ''}${lube ? `- active_memberships: how many members are active. house_accounts: MW19's commercial accounts.
` : ''}${isolved ? `- isolved_labor and isolved_on_the_clock: labor hours, cost, punches, who is working.
` : ''}${flex ? `- flexwash_endpoints, then flexwash_call: anything inside the FlexWash point of sale.
` : ''}${staffing ? `- staffing_plan: how many people a site needs.
` : ''}${documents ? `- document_files, then read_document: the files on the Documents page (SOPs, safety data sheets, policies, forms) and what they say.
` : ''}${development ? `- development_files, then read_development_file: the files on the Development page (site development documents).
` : ''}- run_sql: everything else (work orders, equipment, inventory, checklists, staff, invoices, audits, violations, tips, weather).`,
      `RUN_SQL RULES
- One SELECT (or WITH ... SELECT). It runs read only and returns at most 1000 rows.
- Every table is already limited to this person's company and sites. Never filter by account_id.
- Give each output column its own name. Join locations for site names.
- If a query fails, read the error and correct it.
- To explain a slow or busy day, check weather_days, downtime_events, equipment that is down and open work_orders for that site and date, and say which ones stand out.`,
      isolved ? ISOLVED_NOTE : mightyWash ? NO_ISOLVED_HOURS_NOTE : '',
      lube ? MEMBERSHIPS_NOTE : '',
      lube ? HOUSE_ACCOUNTS_NOTE : '',
      staffing ? STAFFING_NOTE : '',
      fpa,
      officeLogin ? 'This is a shared office login, which cannot see pay, injury reports, counseling records or performance reviews. If asked, say so in one sentence and do not estimate them.' : '',
      SCHEMA,
    ].filter(Boolean).join('\n\n')
  }

  const from = (t: Anthropic.Tool, title: string, run: ConnectorTool['run']): ConnectorTool => ({
    name: t.name,
    title,
    description: t.description ?? '',
    inputSchema: t.input_schema as Record<string, unknown>,
    run,
  })

  const tools: ConnectorTool[] = [
    { ...GUIDE_TOOL, title: 'How to look things up', run: guide },
    {
      ...from(RUN_SQL_TOOL, 'Look up Operator data', async (input) => {
        const query = String(input.query ?? '').trim()
        if (!query) throw new Error('Pass a query.')
        const refusal = siteWatchHoursRefusal(query)
        if (refusal) throw new Error(refusal)
        const { data, error } = await userClient.rpc('operator_ask_sql', { query })
        if (error) throw new Error(error.message)
        return fitRows(withoutHours(query, (data ?? []) as unknown[]))
      }),
      description: "Run one read-only Postgres SELECT against the user's Operator data and get the rows as JSON (at most 1000). Results are already limited to what this person can see. The tables and columns are in operator_guide: read it first.",
    },
  ]

  if (perfAvailable) {
    tools.push(
      from(PERF_TOOL, 'Site performance', async (input) => {
        const days = Math.max(1, Math.min(31, Math.round(Number(input.days ?? 30)) || 30))
        const feed = await loadPerfFeed(userClient)
        const sites = buildPerf(feed, allowedNumbers, input.site != null && input.site !== '' ? String(input.site) : null, days)
        return clip(JSON.stringify({ as_of: feed?.fetched_at, sites }))
      }),
      from(QUERY_DASHBOARD_TOOL, 'Compare every site', async (input) => clip(JSON.stringify((await dashboardQuery(userClient, input)) ?? {}))),
    )
  }
  if (hourly) {
    tools.push(from(HOURLY_TOOL, 'Cars by hour', async (input) => {
      let sites: number[] | null = allowedNumbers ? [...allowedNumbers] : null
      if (Array.isArray(input.sites) && input.sites.length) {
        sites = input.sites.map(siteNum).filter((n: number | null): n is number => n != null && (!allowedNumbers || allowedNumbers.has(n)))
        if (!sites!.length) throw new Error('None of those sites are ones this user can see.')
      }
      return clip(await hourlyCars(input, sites, { svc, userClient }))
    }))
  }
  if (isolved) {
    tools.push(
      from(ISOLVED_LABOR_TOOL, 'Labor hours (iSolved)', async (input) => clip(await isolvedLabor(input, isolvedCtx))),
      from(ISOLVED_ON_CLOCK_TOOL, 'On the clock now (iSolved)', async (input) => clip(await isolvedOnTheClock(input, isolvedCtx))),
    )
  }
  if (lube) {
    tools.push(
      from(MEMBERSHIPS_TOOL, 'Active memberships', async (input) => clip((await activeMemberships(input, userClient)).text)),
      from(HOUSE_ACCOUNTS_TOOL, 'House accounts', async (input) => clip((await houseAccounts(input, userClient)).text)),
    )
  }
  if (documents) tools.push(...documentTools(userClient, MAX_CHARS))
  if (development) tools.push(...developmentTools(userClient, MAX_CHARS))
  if (staffing) tools.push(from(STAFFING_TOOL, 'Staffing plan', async (input) => clip(await staffingPlan(input, userClient))))
  if (flex) {
    tools.push(
      { ...FLEX_LIST_TOOL, title: 'FlexWash reports', run: () => Promise.resolve(`${flexPrompt(flexCatalog(flexAccess, null), false)}\n\n${flexUserNote(flexAccess, false)}`) },
      from(FLEX_DESCRIBE_TOOL, 'About a FlexWash report', (input) => Promise.resolve(flex.describe(String(input.endpoint ?? '')))),
      from(FLEX_CALL_TOOL, 'Run a FlexWash report', async (input) => (await flex.call(String(input.endpoint ?? ''), input.input)).text),
    )
  }
  return tools
}
