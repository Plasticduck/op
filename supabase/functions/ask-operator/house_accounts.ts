// Operator AI's house_accounts tool: MW19 (the Lube Shop) house accounts from
// SiteWatch, the commercial fleets that charge oil changes and services to an
// account. People call it "fleet activity" or "fleet accounts". It calls
// drb-house-accounts (behind the House Accounts page) with the person's own login,
// so that function's access rule decides, as on the page. Results are trimmed for
// the model: the full account list for a year is about 4,000 rows.

import type Anthropic from 'npm:@anthropic-ai/sdk'
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'

export const HOUSE_ACCOUNTS_TOOL: Anthropic.Tool = {
  name: 'house_accounts',
  description:
    "MW19 (the Lube Shop) house accounts, live from SiteWatch: commercial fleets that charge oil changes and lube services to an account (also called fleet accounts or fleet activity). A company usually has many account records, one per vehicle or driver, entered loosely: Devon Energy's trucks are \"DEVON #ARI\", \"DEVON ENERGY ARI\", \"ARI Devon Energy\" and so on, so search by the company's key word (devon), not the full name. " +
    "mode 'vehicles' (for any question about a company's vehicles or what was done to them): every vehicle serviced on accounts whose name, plate or VIN contains search, one row per VIN, with its latest plate (other_plates = earlier plates or temporary tags it was rung up under), year, make, model, visits, dollars charged, first and last visit, and the services done (counted by visit); visits: true adds each visit's date, dollars and services (best with a narrow search such as one plate). A search word can also match a person's name (a driver called Devon), so mention rows whose account name doesn't look like the company. " +
    "mode 'accounts' (for revenue and trends): each account's charges for start-end against a compare period (the period just before, same length, unless compare_start/compare_end are given), with % change, tickets, average ticket, last visit, new and lapsed flags; search narrows to matching names, and without search the top accounts and companies come back. " +
    "Only lube tickets count (wash-only house charges are left out). This is not Mighty Wash's own trucks: those are in Verizon Reveal (fleet_people, vehicle_site_visits).",
  input_schema: {
    type: 'object',
    properties: {
      mode: { type: 'string', enum: ['vehicles', 'accounts'], description: "'vehicles' = each vehicle and its services; 'accounts' = revenue by account vs a compare period." },
      start: { type: 'string', description: 'Start date YYYY-MM-DD.' },
      end: { type: 'string', description: 'End date YYYY-MM-DD.' },
      search: { type: 'string', description: "Part of an account name, plate or VIN, e.g. 'devon'. Required for mode 'vehicles'." },
      visits: { type: 'boolean', description: "mode 'vehicles': true adds every visit (date, dollars, services) per vehicle." },
      compare_start: { type: 'string', description: "mode 'accounts': optional compare period start YYYY-MM-DD." },
      compare_end: { type: 'string', description: "mode 'accounts': optional compare period end YYYY-MM-DD." },
    },
    required: ['mode', 'start', 'end'],
  },
}

export const HOUSE_ACCOUNTS_NOTE =
  "House accounts / fleet accounts / fleet activity (commercial customers such as Devon Energy charging lube services to an account at MW19, the Lube Shop) live in SiteWatch: use the house_accounts tool, never run_sql, which has no house account data. A list of a company's vehicles or what was done to them is mode 'vehicles' with the company's key word as search."

type Input = {
  mode?: string; start?: string; end?: string; search?: string; visits?: boolean
  compare_start?: string; compare_end?: string
}
// deno-lint-ignore no-explicit-any
type Any = any

// Room for a full vehicle list with services; visit lists stop being added past it.
const MAX_CHARS = 60_000

async function invoke(client: SupabaseClient, body: Record<string, unknown>): Promise<Any> {
  const { data, error } = await client.functions.invoke('drb-house-accounts', { body })
  if (!error) return data ?? {}
  let message = error.message
  const res = (error as { context?: Response }).context
  if (res && typeof res.json === 'function') {
    try {
      const j = await res.json()
      message = j?.message ?? j?.error ?? message
    } catch { /* keep the generic message */ }
  }
  throw new Error(message)
}

const money = (n: unknown) => Math.round((Number(n) || 0) * 100) / 100

export async function houseAccounts(input: Input, client: SupabaseClient): Promise<{ text: string; rows: number }> {
  const start = String(input.start ?? '')
  const end = String(input.end ?? '')
  const search = String(input.search ?? '').trim()

  if (input.mode === 'vehicles') {
    if (search.length < 2) throw new Error("mode 'vehicles' needs search: part of an account name, plate or VIN (e.g. 'devon').")
    const d = await invoke(client, { action: 'vehicles', start, end, search, visits: input.visits === true })
    let budget = MAX_CHARS
    let omitted = 0
    const vehicles = ((d.vehicles ?? []) as Any[]).map((v) => {
      const row: Record<string, unknown> = {
        plate: v.plate,
        ...(Array.isArray(v.otherPlates) && v.otherPlates.length ? { other_plates: v.otherPlates.join(', ') } : {}),
        vin: v.vin,
        year: v.year,
        vehicle: [v.make, v.model].filter(Boolean).join(' ') || null,
        account: v.account,
        visits: v.visits,
        spent: v.spent,
        first_visit: v.firstVisit,
        last_visit: v.lastVisit,
        services: ((v.services ?? []) as { name: string; count: number }[]).slice(0, 8).map((s) => `${s.name} x${s.count}`).join(', '),
      }
      budget -= JSON.stringify(row).length
      if (Array.isArray(v.visitList)) {
        const list = (v.visitList as { date: string; spent: number; services: string[] }[])
          .map((x) => ({ date: x.date, spent: x.spent, services: x.services.join(', ') }))
        const size = JSON.stringify(list).length
        if (size < budget) { row.visit_list = list; budget -= size } else omitted++
      }
      return row
    })
    const out = {
      site: 'MW19 (Lube Shop)',
      range: d.range,
      search: d.search,
      summary: d.summary,
      vehicles,
      ...(omitted ? { visit_lists_omitted: `${omitted} vehicles' visit lists left out for length; ask with a narrower search (one plate) for those.` } : {}),
      ...(d.truncated ? { truncated: 'More tickets than could be read; narrow the dates or the search.' } : {}),
      note: d.note,
    }
    return { text: JSON.stringify(out), rows: vehicles.length }
  }

  const d = await invoke(client, {
    start, end,
    ...(input.compare_start && input.compare_end ? { compareStart: input.compare_start, compareEnd: input.compare_end } : {}),
  })
  const all = (d.accounts ?? []) as Any[]
  const q = search.toLowerCase()
  const matched = q ? all.filter((a) => `${a.name} ${a.company}`.toLowerCase().includes(q)) : all
  const brief = (a: Any) => ({
    account: a.name,
    revenue: a.revenue,
    prior_revenue: a.priorRevenue,
    pct_change: a.pctChange,
    tickets: a.visits,
    prior_tickets: a.priorVisits,
    avg_ticket: a.avgTicket,
    last_visit: a.lastVisit,
    ...(a.isNew ? { new: true } : {}),
    ...(a.isLapsed ? { lapsed: true } : {}),
  })
  const sum = (list: Any[], f: (a: Any) => number) => money(list.reduce((s, a) => s + (Number(f(a)) || 0), 0))
  // Without a search, also roll accounts up by company (the page's grouping key).
  let companies: unknown[] | undefined
  if (!q) {
    const byCo = new Map<string, { company: string; accounts: number; revenue: number; prior_revenue: number }>()
    for (const a of all) {
      const c = byCo.get(a.companyKey) ?? { company: a.company, accounts: 0, revenue: 0, prior_revenue: 0 }
      c.accounts++
      c.revenue += Number(a.revenue) || 0
      c.prior_revenue += Number(a.priorRevenue) || 0
      byCo.set(a.companyKey, c)
    }
    companies = [...byCo.values()]
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 30)
      .map((c) => ({ ...c, revenue: money(c.revenue), prior_revenue: money(c.prior_revenue) }))
  }
  const shown = matched.filter((a) => a.revenue > 0 || a.priorRevenue > 0).slice(0, 60)
  const out = {
    site: 'MW19 (Lube Shop)',
    range: d.range,
    compare_range: d.priorRange,
    all_accounts: d.summary,
    ...(q
      ? {
        search,
        matched: {
          accounts: matched.filter((a) => a.revenue > 0).length,
          prior_accounts: matched.filter((a) => a.priorRevenue > 0).length,
          revenue: sum(matched, (a) => a.revenue),
          prior_revenue: sum(matched, (a) => a.priorRevenue),
          tickets: sum(matched, (a) => a.visits),
          prior_tickets: sum(matched, (a) => a.priorVisits),
        },
      }
      : { top_companies: companies }),
    accounts: shown.map(brief),
    ...(matched.length > shown.length ? { accounts_not_listed: matched.length - shown.length } : {}),
    note: `${d.note ?? ''} Tickets count every ticket, so a voided and re-rung charge counts more than once; use mode 'vehicles' for real visits.`.trim(),
  }
  return { text: JSON.stringify(out), rows: shown.length }
}
