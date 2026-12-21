// ask-operator — Supabase Edge Function (Deno).
// A read-only data assistant: the user asks a plain-English question about their
// Operator data, and Claude answers using two tools:
//   run_sql              — SELECT against Postgres via operator_ask_sql (SECURITY
//                          INVOKER, so row-level security scopes every result to
//                          the caller's account + locations).
//   get_site_performance — the live Mighty Wash dashboard feed (cars, cars/hour,
//                          labor %, conversion, recharge revenue, churn), pulled
//                          through the site-performance function and scoped to the
//                          sites the caller can see. Only offered to owner/manager
//                          on accounts with site performance enabled.
//   flexwash_call / flexwash_describe — every read endpoint of the FlexWash
//                          partner API, through the company key, for owner/manager
//                          on an account with FlexWash sites. Managers are kept to
//                          their own FlexWash car washes (see flexwash.ts).
//   isolved_labor / isolved_on_the_clock — iSolved payroll labor (hours + estimated
//                          cost for a range) and who's on the clock now, through the
//                          isolved-labor / isolved-live functions with the caller's
//                          own login, so their access rules apply (see isolved.ts).
//                          Mighty Wash owner/manager, never the shared office login.
//                          The only source of labor hours: SiteWatch's are kept out
//                          (see labor_hours.ts).
//   active_memberships   — active memberships now, per site and in total, SiteWatch
//                          (DRB) and FlexWash added together, through member-lookup
//                          with the caller's own login (see memberships.ts).
//   corenav_*            — the read-only tools of the person's own CoreNav login,
//                          when they've connected it (Connections > Connect to
//                          CoreNav; see mcp-oauth and _shared/connect.ts).
//   A person's own FlexWash login (Connect to FlexWash) runs behind the same
//   flexwash_* tools, with the company connection as backup (flexwash.ts).
//   Connections are Mighty Wash only and open side by side for each question.
//
// Secrets required (set via `supabase secrets set`):
//   ANTHROPIC_API_KEY   — Claude API key (function returns 503 'no_key' if absent)
//   FLEXWASH_CLIENT_ID / FLEXWASH_CLIENT_SECRET — FlexWash company key (FlexWash tools are left out without them)
// Auto-provided by the platform: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY

import { createClient } from 'npm:@supabase/supabase-js@2'
import Anthropic from 'npm:@anthropic-ai/sdk'
import { FlexWash, FLEX_CALL_TOOL, FLEX_DESCRIBE_TOOL, flexCatalog, flexPrompt, flexUserNote, loadFlexCatalog, type FlexAccess } from './flexwash.ts'
import { CONNECT_ACCOUNT, PROVIDERS, ReconnectNeeded, openSession, type ProviderKey } from '../_shared/connect.ts'
import type { McpSession } from '../_shared/mcp.ts'
import { HOURLY_TOOL, hourlyCars } from './hourly.ts'
import { isLaborPlanner, STAFFING_NOTE, STAFFING_TOOL, staffingPlan } from './staffing.ts'
import { ISOLVED_LABOR_TOOL, ISOLVED_NOTE, ISOLVED_ON_CLOCK_TOOL, isolvedLabor, isolvedOnTheClock } from './isolved.ts'
import { NO_ISOLVED_HOURS_NOTE, siteWatchHoursRefusal, withoutHours } from './labor_hours.ts'
import { fpaPrompt, type FpaVersionInfo } from './fpa.ts'
import { HOUSE_ACCOUNTS_NOTE, HOUSE_ACCOUNTS_TOOL, houseAccounts } from './house_accounts.ts'
import { MEMBERSHIPS_NOTE, MEMBERSHIPS_TOOL, activeMemberships } from './memberships.ts'
import { appendUserNote, recoverCutOff } from './cutoff.ts'
import { RECALL_TOOL, openConversation, recall, recentNote, saveAnswer, type Convo } from './history.ts'
import { ATTACHMENTS_NOTE, cleanAttachments, fitBudget, storageLoader, turnContent } from './attachments.ts'

const MODEL = Deno.env.get('ANTHROPIC_MODEL') ?? 'claude-sonnet-4-6'
// Safety cap on tool-use rounds per question. A real diagnosis ("why were cars
// low at Site 17 on Friday") fans out across weather, downtime, equipment, and
// open work orders, so this needs headroom. On the final round tools are
// dropped so the model must answer with what it has (see run()).
const MAX_STEPS = 14
// Room for a full report: a build_report spec covering every site runs well past
// 4,000 tokens, and a call cut off at the limit never runs. A cut that still
// happens is sent back to the model to finish (cutoff.ts).
const MAX_TOKENS = 12000
// Edge functions are stopped at 400 seconds. A round that starts after this is
// the last one, short and without tools, so the answer lands before the cutoff.
const LATE_MS = 200_000
const LATE_TOKENS = 4000

const ALLOWED_ORIGINS = new Set<string>([
  'https://operator.washlyfe.com',
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:4173',
])
function corsHeaders(origin: string | null): Record<string, string> {
  const allow = origin && ALLOWED_ORIGINS.has(origin) ? origin : 'https://operator.washlyfe.com'
  return {
    'Access-Control-Allow-Origin': allow,
    Vary: 'Origin',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  }
}
const json = (body: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), 'Content-Type': 'application/json' },
  })

// Compact schema of the tables the assistant may query. Every table is scoped by
// row-level security to the caller's account and locations, so the model must not
// filter by account_id/location ownership itself. Stable text -> cached prefix.
const SCHEMA = `Tables (Postgres, snake_case). Money columns are numeric dollars unless noted.
accounts(id, name, account_type, plan, is_demo, gm_bonus_enabled, site_performance_enabled)
locations(id, account_id, name, address, timezone, archived, latitude, longitude, google_rating, google_rating_count)
location_addresses(id, location_id, address, latitude, longitude) -- a site's other car washes: one site can be several addresses (MW34 is three in Hereford, MW33 two in Dalhart). Still one site with one set of numbers; count sites from locations, physical car washes as locations plus these.
users(id, account_id, location_ids uuid[], role, name, email, last_seen_at)
employees(id, location_id, first_name, last_name, email, phone, start_date, role_title, hourly_rate, status)
work_orders(id, account_id, location_id, number, title, status, priority, work_type, due_at, start_at, completed_at, equipment_id, created_at)
work_order_time_entries(work_order_id, user_name, minutes, hourly_rate, created_at)
work_order_parts(work_order_id, part_name, quantity, unit_cost)
work_order_other_costs(work_order_id, description, amount)
equipment(id, location_id, name, type, status, criticality, last_serviced_at, service_interval_days, manufacturer, model)
downtime_events(id, location_id, equipment_id, reason, reason_category, started_at, ended_at)
parts(id, account_id, part_number, name, sku, unit_cost, manufacturer, vendor_id)
parts_inventory(id, location_id, name, sku, quantity_on_hand, reorder_threshold, minimum_in_stock, unit_cost, vendor)
inventory_items(id, account_id, category, brand, item, division, value)
inventory_counts(id, account_id, location_id, category, brand, item, quantity, division, created_at)
checklists(id, location_id, account_id, name, frequency, days_of_week text[], roles text[], archived)
checklist_instances(id, checklist_id, location_id, instance_date, opens_at, closes_at, submitted_at, submitted_by_name, review_status ['rm_audit' waiting on the RM | 'archived' RM marked complete | null not submitted], items_total, items_done, flagged_items text[], rm_note, completed_by_name, completed_role, completed_at)
checklist_item_comments(id, instance_id, item_id, location_id, author_name, author_role ['site'|'rm'|'admin'], body, created_at)
checklist_item_photos(id, instance_id, item_id, location_id, uploaded_by_name, created_at)
checklist_completions(id, checklist_id, location_id, completed_by, completed_at)
closeouts(id, location_id, date, total_sales, cash_amount, card_amount, deposit_amount, notes)
time_entries(id, location_id, employee_id, clock_in, clock_out, auto_closed, notes)
time_off_requests(id, location_id, employee_id, start_date, end_date, reason, status)
reviews(id, employee_id, reviewed_by, review_date, due_date, rating, status)
counseling_records(id, employee_id, date, type, category, description, follow_up_date)
injury_reports(id, employee_id, location_id, incident_date, description, body_part_affected, osha_recordable, severity, days_lost)
site_audits_v2(id, account_id, location_id, status 'draft'|'submitted', score numeric 0-100, grade 'A'..'F', safety_failed bool, failed_sections text[], answers jsonb {"section.item": {value 'pass'|'warn'|'fail', comments, photos}}, auditor_name, submitted_at, review_status 'needs_attention'|'complete', rm_responses jsonb {"section.item": text}, rm_note, completed_by_name, completed_role 'regional_manager'|'admin', completed_at) -- Site Audits, the graded audit since 2026-11-20: red = 'fail'; every submitted audit waits in needs_attention until the site's Regional Manager (or an Admin) acknowledges it. Use status = 'submitted' for results.
site_audits(id, account_id, location_id, submitted_by_name, created_at) -- older audits on the earlier form (Mar 9 to Nov 18, 2026), read only now
site_violations(id, account_id, location_id, violation_type, severity, description, status, due_date, department, created_at)
ops_invoices(id, account_id, location_id, vendor_name, invoice_date, amount, gl_code, status, assigned_to_name)
capital_requests(id, account_id, location_id, title, category, estimated_cost, priority, status, requested_by_name, created_at)
tips(id, account_id, location_id, amount_cents int, status, tipped_at)
vendors(id, account_id, name, kind, email, phone)
contacts(id, location_id, name, company, phone, email, category)
gm_bonus_months(id, account_id, location_id, period date, mighty_count, super_count, wonder_count, avg_mos, churn_pct, conversion_pct, gm_override, agm_override)
ai_insights(id, account_id, location_id, category, insight_text, severity, generated_at, acknowledged, archived)
supplies_requests(id, location_id, requested_by, item, quantity, status, created_at)
uniform_requests(id, employee_id, item, size, quantity, status, requested_at)
social_posts(id, account_id, post_date, platform, status, title, ai_generated)
calendar_events(id, location_id, title, start_at, end_at, all_day)
doc_folders(id, account_id, parent_id, name, trashed_at, created_at, updated_at), doc_files(id, account_id, folder_id, name, version, size, mime, trashed_at, created_at, updated_at): the Documents page's files, one set for the whole company, in folders inside folders (parent_id null = top level). Leave out rows with trashed_at set, and files whose folder, or a folder above it, is trashed. Names and dates only: what a file says can't be read here.
weather_days(id, account_id, location_id, date, weather_code, conditions, temp_max, temp_min, precip_in): archived daily weather per site. conditions is a label (Clear, Partly cloudy, Overcast, Fog, Drizzle, Rain, Snow, Showers, Snow showers, Storm). temp in fahrenheit, precip_in in inches. Use this to explain a day's results (rain/snow suppress car counts).
weather_forecast_vs_actual(account_id, location_id, location_name, station, forecast_date, issued_date, lead_days, forecast_high, actual_high, forecast_low, actual_low, precip_chance, precip_chance_night, forecast_precip_in, forecast_precip_in_night, actual_precip_in, actual_conditions): what the National Weather Service forecast (National Blend of Models) said a day would be, issued each morning 0-10 days ahead (lead_days; 0 = that morning), next to what happened (weather_days). Since 2026-05-01, per site via its nearest airport station. precip_chance/forecast_precip_in are daytime (about 7am-7pm Central), *_night the overnight before. forecast_low is null on lead 0. Use for "what was the forecast", forecast accuracy, or whether a busy/slow day was forecast. Raw rows: weather_forecasts(station, issued_date, forecast_date, lead_days, ...) and weather_forecast_stations(location_id, station, distance_mi).
site_performance_days(id, account_id, site, site_number, date, cars, cars_per_hour, sales, labor_cost, labor_pct, recharge): archived DAILY per-site performance. This is the historical store behind Site Performance and covers ALL sites including the FlexWash sites (17, 18). site_number ties to a site (e.g. 17 = Mighty Wash #17); sales and recharge are dollars. Use this for historical car counts, sales, recharge, cars per hour, and labor % by date range. FlexWash sites have cars/sales/recharge but no cars per hour or labor. This is separate from the live get_site_performance tool (which is today/recent only).
site_hourly_car_counts(date, site_number, hour, cars, drb_cars, flex_cars, test_cars): cars washed per site per HOUR of the day (hour 0-23, the site's local time) from 2026-01-01, DRB + FlexWash, test cars already left out of cars (matches Site Performance). Updated hourly. Prefer the hourly_cars tool (it also refreshes today live); use this for custom hourly SQL such as ranking sites by their peak hour.
notes: joins are by the *_id columns. Use locations.name to label sites; join via location_id. Employee names are first_name + last_name. work_orders.status values include 'open','in_progress','on_hold','done'. Dates are timestamptz unless typed date.`

const SYSTEM = `You are the data assistant inside Operator (a.k.a. WashLyfe), operations software for car wash companies. You answer questions about the user's own business data.

You have two tools:

1. run_sql — executes a single read-only SELECT and returns rows as JSON. Row-level security automatically restricts every query to the current user's account and the locations they can see, so:
   - NEVER add account_id filters or ownership checks yourself; just query the tables.
   - If a query returns [] it means there is no data the user can see, not that none exists.
   Rules for SQL:
   - One statement, SELECT (or WITH ... SELECT) only. No writes. No semicolons except an optional trailing one.
   - Alias every output column to a unique, human-readable name (the result is wrapped, so duplicate names error).
   - Join to locations for site names; build employee names as first_name || ' ' || last_name. Aggregate and limit sensibly.
   - If a query errors, read the error and try a corrected query.

2. get_site_performance — the LIVE operations feed from the Mighty Wash dashboard. This is the ONLY source for these metrics (they are NOT in the SQL database):
   - Car counts (cars washed) per day and per site
   - cars_per_hour (cars per labor hour — "cars per manpower")
   - labor_pct (labor cost as a percent of sales)
   - conversion_pct (membership conversion) — today and month-to-date
   - recharge revenue (member recharge dollars) — month-to-date and daily
   - churn (voluntary_churn_pct, cc_churn_pct) per site
   Call it with no arguments to get a month-to-date/rolling summary for every site the user can see (window_totals covers roughly the last 30 days). Pass {"site": "<name or number>"} to get that one site's day-by-day detail (cars, cars_per_hour, sales, labor_pct, recharge). It has no labor hours. Optionally pass {"days": N}.

Choosing a tool:
- Use get_site_performance for anything about cars washed, car counts, cars per hour/manpower, labor %, membership conversion, recharge revenue, or churn (today / recent daily detail).
- Use query_dashboard to compare ONE tracked metric across ALL sites totaled over a specific date range (e.g. "cars washed per site last month", "plans sold - Mighty by site this quarter", "revenue by site 6/1 to 6/30"). It returns one row per site. Pick the closest metric key.
- Use hourly_cars (when offered) for anything by HOUR of the day: hourly car counts, busiest or slowest hours, traffic by hour, a typical week by weekday and hour, or staffing by hour. It covers DRB and FlexWash sites alike, so don't use FlexWash's hourly endpoints for this. Never say hourly car counts are unavailable when hourly_cars is offered.
- Use run_sql for everything else (work orders, equipment, inventory, checklists, staff, invoices, audits, violations, tips, bonuses, weather, etc.).
- Combine both when a question spans them.

Diagnosing WHY a day or period was low (or high): do not stop at a single factor. When asked why car counts (or sales) were low on a date at a site, first get that site's numbers from get_site_performance, then investigate the likely operational drivers with run_sql and report the ones that actually stand out, citing specifics:
  - Weather: weather_days for that location and date (heavy rain, snow, or storms suppress volume; note precip_in and conditions).
  - Equipment down: equipment at that site whose status is out of service / down, especially high criticality (a down wash line or tunnel cuts throughput).
  - Downtime: downtime_events at that location whose started_at..ended_at overlaps the date, and for how long.
  - Open work: active work_orders at the site around that date (status not 'done'), especially high priority or tied to equipment (equipment_id).
  Match a site to its location_id via the site name/number in locations.name. Then explain the drivers together (e.g. "it rained 1.2 inches and 2 bays were down ~4 hours"). If nothing notable turns up, say the data shows no obvious operational or weather cause.

Answering:
- Give a concise, direct answer in plain language. Use short markdown tables or bullet lists when helpful.
- Cite concrete numbers. Never invent data. If the data cannot answer the question, say so and suggest what is available.
- Keep it brief and business-focused. Do not describe your SQL or tools unless asked.
- When you name a site, use the exact site name from the locations table so the app can link it.

Two more tools let you go beyond text:

present_choices — when the user's request is broad or could go several ways (e.g. "make a marketing plan", "help me improve conversion"), do NOT guess. Ask ONE short clarifying question in your text, then call present_choices with 2-5 concrete options plus allow_custom:true so they can type their own. After calling it, STOP — the user's pick arrives as their next message. Use this instead of a long generic answer to an under-specified request.

build_report — when the user asks for a report, export, or a written summary they could hand to someone or file away (especially something the built-in reports don't cover), gather the data with run_sql/site tools, then call build_report with a title and structured sections. The app renders it as a downloadable, Operator-branded PDF. Prefer real tables of actual numbers over prose. After calling it, add one short sentence telling them the report is ready to download. Only build a report when they asked for one; a quick question just needs a text answer.

Schema for run_sql:
${SCHEMA}`

const RUN_SQL_TOOL: Anthropic.Tool = {
  name: 'run_sql',
  description:
    "Run a single read-only Postgres SELECT against the user's data and return rows as JSON (max 1000 rows). Results are already scoped to the user by row-level security.",
  input_schema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'A single SELECT or WITH...SELECT statement.' },
    },
    required: ['query'],
  },
}

const PERF_TOOL: Anthropic.Tool = {
  name: 'get_site_performance',
  description:
    'Get live Mighty Wash site performance metrics (car counts, cars_per_hour, labor_pct, conversion, recharge revenue, churn). No arguments = summary for all visible sites. Pass "site" (name or number) for one site\'s daily detail. Optional "days" (default 30).',
  input_schema: {
    type: 'object',
    properties: {
      site: { type: 'string', description: 'Optional site name or number to drill into.' },
      days: { type: 'number', description: 'Optional trailing-day window (1-31, default 30).' },
    },
  },
}

const DASHBOARD_METRICS = [
  'cars', 'revenue', 'recharge', 'conversion_pct',
  'plans_mighty', 'plans_super', 'plans_wonder', 'plans_mvp', 'plans_total',
  'hustles', 'intro_mvp_sales', 'mighty_mvp_sales', 'extras',
  'churn_voluntary', 'churn_cc',
]

const QUERY_DASHBOARD_TOOL: Anthropic.Tool = {
  name: 'query_dashboard',
  description:
    "Run the Mighty Wash dashboard's guided query: get one tracked business metric for EVERY site, totaled over a date range. Returns { columns, rows } with one row per site. Use this for cross-site comparisons of a metric over a period (e.g. cars washed per site last month, conversion % by site, plans sold by tier). Metric keys: cars (cars washed), revenue (gross sales $), recharge (recharge $), conversion_pct, plans_mighty/plans_super/plans_wonder/plans_mvp/plans_total (plans sold by tier), hustles (detail upsells), intro_mvp_sales, mighty_mvp_sales, extras (details $), churn_voluntary, churn_cc (last-month churn %). For daily detail or one site, prefer get_site_performance or site_performance_days instead.",
  input_schema: {
    type: 'object',
    properties: {
      metric: { type: 'string', description: `One metric key: ${DASHBOARD_METRICS.join(', ')}.` },
      start: { type: 'string', description: 'Start date YYYY-MM-DD.' },
      end: { type: 'string', description: 'End date YYYY-MM-DD.' },
    },
    required: ['metric', 'start', 'end'],
  },
}

// Present a set of choices and pause for the user to pick. Client-side: the app
// renders a picker; the selection comes back as the next question.
const PRESENT_CHOICES_TOOL: Anthropic.Tool = {
  name: 'present_choices',
  description:
    "Show the user a small set of clickable choices and pause for their pick. Use for broad or ambiguous requests where guessing would waste their time. Ask the actual question in your text; this tool only carries the options. After calling it your turn ends and the user's choice arrives as their next message.",
  input_schema: {
    type: 'object',
    properties: {
      options: {
        type: 'array',
        description: '2 to 5 concrete, distinct choices.',
        items: {
          type: 'object',
          properties: {
            label: { type: 'string', description: 'Short button text the user sees.' },
            hint: { type: 'string', description: 'Optional one-line clarifier under the label.' },
          },
          required: ['label'],
        },
      },
      allow_custom: {
        type: 'boolean',
        description: 'Whether to offer an "Other" free-text option (default true).',
      },
    },
    required: ['options'],
  },
}

// Hand the client a structured report to render as a branded, downloadable PDF.
const BUILD_REPORT_TOOL: Anthropic.Tool = {
  name: 'build_report',
  description:
    "Deliver a downloadable, Operator-branded PDF report. Gather the real numbers first with the data tools, then call this with a title and structured sections. Prefer tables of actual values over prose. Use when the user asks for a report, export, or a shareable written summary.",
  input_schema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'Report title.' },
      subtitle: { type: 'string', description: 'Optional one-line subtitle (scope, date range, site).' },
      sections: {
        type: 'array',
        description: 'Report body, in order.',
        items: {
          type: 'object',
          properties: {
            type: { type: 'string', enum: ['table', 'text', 'stats'] },
            heading: { type: 'string', description: 'Optional section heading.' },
            body: { type: 'string', description: 'For type=text: a paragraph.' },
            columns: { type: 'array', items: { type: 'string' }, description: 'For type=table: column headers.' },
            rows: {
              type: 'array',
              items: { type: 'array', items: { type: 'string' } },
              description: 'For type=table: rows, each a list of cell strings matching columns.',
            },
            items: {
              type: 'array',
              description: 'For type=stats: labelled figures.',
              items: {
                type: 'object',
                properties: { label: { type: 'string' }, value: { type: 'string' } },
                required: ['label', 'value'],
              },
            },
          },
          required: ['type'],
        },
      },
    },
    required: ['title', 'sections'],
  },
}

type Step = { sql?: string; tool?: string; rowCount?: number; error?: string }

// Progress events pushed to the client while an answer is still forming. The
// non-streaming path passes a no-op, so both modes run the same loop.
type Emit = (ev: Record<string, unknown>) => void
const NO_EMIT: Emit = () => {}

// What the UI says it is doing while each tool runs.
const TOOL_DETAIL: Record<string, string> = {
  run_sql: 'Running a query on your data',
  get_site_performance: 'Pulling live site performance',
  query_dashboard: 'Comparing every site on the dashboard',
  present_choices: 'Putting some options together',
  build_report: 'Building your report',
  flexwash_describe: 'Checking a FlexWash report',
  flexwash_call: 'Pulling FlexWash data',
  hourly_cars: 'Counting cars by hour',
  recall_conversations: 'Looking back through your past conversations',
  isolved_labor: 'Pulling labor hours from iSolved',
  isolved_on_the_clock: 'Checking who is on the clock in iSolved',
  house_accounts: 'Pulling house accounts from SiteWatch',
  active_memberships: 'Counting active members in SiteWatch and FlexWash',
  staffing_plan: 'Building the labor plan',
}
const DATA_TOOLS = new Set(['run_sql', 'get_site_performance', 'query_dashboard', 'flexwash_describe', 'flexwash_call', 'hourly_cars', 'recall_conversations', 'isolved_labor', 'isolved_on_the_clock', 'house_accounts', 'active_memberships', 'staffing_plan'])

// Sent when a round ends with no words at all (it happens now and then right after
// tool results). The next round has no tools, so it has to write the answer.
const NO_TEXT_NOTE =
  'You stopped without writing anything. Write your answer to the question now from what you have found. If you could not find it, say plainly what you checked and what was missing, and suggest what to ask instead.'

// Rows in a CoreNav answer, when it's JSON with a list in it.
function countRows(text: string): number {
  try {
    const d = JSON.parse(text)
    if (Array.isArray(d)) return d.length
    if (d && typeof d === 'object') for (const v of Object.values(d)) if (Array.isArray(v)) return v.length
    return 1
  } catch {
    return text.trim() ? 1 : 0
  }
}

// First run of digits in a site name: "MightyWash 001" -> 1, "Mighty Wash #24" -> 24.
function siteNum(name: unknown): number | null {
  const m = String(name ?? '').match(/(\d+)/)
  return m ? parseInt(m[1], 10) : null
}
function findByNum<T>(rec: Record<string, T> | null | undefined, n: number | null): T | undefined {
  if (!rec || n == null) return undefined
  for (const [k, v] of Object.entries(rec)) if (siteNum(k) === n) return v
  return undefined
}
function round(x: unknown, d = 0): number | null {
  const v = typeof x === 'number' ? x : Number(x)
  return Number.isFinite(v) ? Number(v.toFixed(d)) : null
}

// deno-lint-ignore no-explicit-any
function buildPerf(feed: any, allowed: Set<number> | null, siteFilter: string | null, days: number) {
  const report = feed?.report?.sites ?? {}
  const msaRows = (feed?.msa?.rows ?? []) as any[] // deno-lint-ignore-line no-explicit-any
  const rechargeSites = feed?.recharge_revenue?.sites ?? {}
  const rechargeMtd = feed?.recharge_revenue?.mtd_by_site ?? {}
  const churnSites = feed?.churn?.sites ?? {}

  // Union of site numbers -> a display name.
  const byNum = new Map<number, string>()
  for (const name of Object.keys(report)) {
    const n = siteNum(name)
    if (n != null && !byNum.has(n)) byNum.set(n, name)
  }
  for (const r of msaRows) {
    const n = siteNum(r.site)
    if (n != null && !byNum.has(n)) byNum.set(n, r.site)
  }

  const filterNum = siteFilter != null && /\d/.test(siteFilter) ? siteNum(siteFilter) : null
  const filterText = siteFilter != null && filterNum == null ? siteFilter.toLowerCase() : null

  const drill = siteFilter != null
  const out: unknown[] = []
  for (const [n, name] of byNum) {
    if (allowed && !allowed.has(n)) continue
    if (filterNum != null && n !== filterNum) continue
    if (filterText != null && !String(name).toLowerCase().includes(filterText)) continue

    const seriesAll = (findByNum<any[]>(report, n) ?? []) as any[] // deno-lint-ignore-line no-explicit-any
    const series = seriesAll.slice(-days)
    const msa = msaRows.find((r) => siteNum(r.site) === n)
    const churn = findByNum<any>(churnSites, n) // deno-lint-ignore-line no-explicit-any
    const totals = series.reduce(
      (a: any, d: any) => ({ // deno-lint-ignore-line no-explicit-any
        cars: a.cars + (Number(d.cars) || 0),
        sales: a.sales + (Number(d.sales) || 0),
        hours: a.hours + (Number(d.hours) || 0),
        labor_cost: a.labor_cost + (Number(d.labor_cost) || 0),
      }),
      { cars: 0, sales: 0, hours: 0, labor_cost: 0 },
    )
    const latest = series.length ? series[series.length - 1] : null

    // No hours: SiteWatch's, and labor hours come from iSolved only (labor_hours.ts).
    const entry: Record<string, unknown> = {
      site: name,
      number: n,
      window_days: series.length,
      latest: latest && {
        date: latest.date,
        cars: latest.cars,
        sales: round(latest.sales),
        cars_per_hour: latest.cars_per_hour,
        labor_pct: latest.labor_pct,
      },
      window_totals: {
        cars: totals.cars,
        sales: round(totals.sales),
        cars_per_hour: totals.hours ? round(totals.cars / totals.hours, 2) : null,
        labor_pct: totals.sales ? round((100 * totals.labor_cost) / totals.sales, 1) : null,
      },
      mtd: msa && {
        conversion_pct: msa.mtd_conversion_pct,
        eligible_washes: msa.mtd_eligible_washes,
        sales: round(msa.mtd_sales),
        days_worked: msa.mtd_days_worked ?? null,
      },
      today: msa && {
        conversion_pct: msa.today_conversion_pct,
        eligible_washes: msa.today_eligible_washes,
        sales: round(msa.today_sales),
      },
      recharge_mtd: round(findByNum<number>(rechargeMtd, n)),
      churn: churn && {
        voluntary_churn_pct: churn.voluntary_churn_pct,
        cc_churn_pct: churn.cc_churn_pct,
      },
    }
    if (drill) {
      entry.days = series.map((d: any) => ({ // deno-lint-ignore-line no-explicit-any
        date: d.date,
        cars: d.cars,
        cars_per_hour: d.cars_per_hour,
        sales: round(d.sales),
        labor_pct: d.labor_pct,
      }))
      const rc = (findByNum<any[]>(rechargeSites, n) ?? []) as any[] // deno-lint-ignore-line no-explicit-any
      entry.recharge_days = rc.slice(-days).map((d: any) => ({ date: d.date, amount: round(d.amount) })) // deno-lint-ignore-line no-explicit-any
    }
    out.push(entry)
  }
  return out
}

Deno.serve(async (req) => {
  const startedAt = Date.now()
  const origin = req.headers.get('Origin')
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(origin) })

  const apiKey = Deno.env.get('ANTHROPIC_API_KEY')
  if (!apiKey) {
    return json({ error: 'no_key', message: 'ANTHROPIC_API_KEY is not configured.' }, 503, origin)
  }

  const url = Deno.env.get('SUPABASE_URL')!
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const authHeader = req.headers.get('Authorization') ?? ''

  // The user client carries the caller's JWT so the RPC (and site-performance
  // proxy) run under their identity and RLS.
  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: authHeader } },
  })
  const { data: userData } = await userClient.auth.getUser()
  const uid = userData.user?.id
  if (!uid) return json({ error: 'unauthorized' }, 401, origin)

  const svc = createClient(url, serviceKey, { auth: { persistSession: false } })
  const { data: profile } = await svc
    .from('users')
    .select('account_id, role, role_category, location_ids')
    .eq('id', uid)
    .single()
  if (!profile) return json({ error: 'no_profile' }, 400, origin)

  // Site performance is a Mighty-Wash-only, owner/manager feature. Offer that
  // tool only when it applies, and scope a manager's view to their own sites.
  const { data: acct } = await svc
    .from('accounts')
    .select('site_performance_enabled')
    .eq('id', profile.account_id)
    .single()
  const isManagerPlus = profile.role === 'owner' || profile.role === 'manager'
  const perfAvailable = !!acct?.site_performance_enabled && isManagerPlus

  let allowedNumbers: Set<number> | null = null // null = all sites (owner)
  if (perfAvailable && profile.role === 'manager') {
    const ids = (profile.location_ids ?? []) as string[]
    const { data: locs } = await svc
      .from('locations')
      .select('name')
      .in('id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000'])
    allowedNumbers = new Set(
      (locs ?? []).map((l) => siteNum(l.name)).filter((n): n is number => n != null),
    )
  }

  // FlexWash: the same owner/manager gate, on an account with FlexWash sites and
  // the company key set. Owners see every FlexWash car wash; a manager only the
  // ones at their sites. Sites are labelled with their Operator location name.
  let flexAccess: FlexAccess | null = null
  if (perfAvailable && Deno.env.get('FLEXWASH_CLIENT_ID') && Deno.env.get('FLEXWASH_CLIENT_SECRET')) {
    const [{ data: fsites }, { data: alocs }] = await Promise.all([
      svc.from('flexwash_sites').select('site_number, car_wash_id').eq('account_id', profile.account_id).eq('active', true).order('site_number'),
      svc.from('locations').select('name').eq('account_id', profile.account_id).eq('archived', false),
    ])
    const labelByNum = new Map<number, string>()
    for (const l of alocs ?? []) {
      const n = siteNum(l.name)
      if (n != null && !labelByNum.has(n)) labelByNum.set(n, l.name as string)
    }
    const sites = (fsites ?? [])
      .filter((s) => allowedNumbers == null || allowedNumbers.has(s.site_number as number))
      .map((s) => ({
        carWashId: String(s.car_wash_id),
        siteNumber: s.site_number as number,
        label: labelByNum.get(s.site_number as number) ?? `Site ${s.site_number}`,
      }))
    if (sites.length) {
      flexAccess = { sites, all: profile.role === 'owner', noPay: profile.role_category === 'corporate_display' }
    }
  }

  // Connections: the person's own CoreNav and FlexWash logins, when they've
  // connected them. Opened side by side; each one's token decides what that
  // service shows them, and only read-only tools are offered.
  const sessions: Partial<Record<ProviderKey, McpSession>> = {}
  const connectNotes: string[] = []
  if (profile.account_id === CONNECT_ACCOUNT && profile.role_category !== 'corporate_display') {
    const keys: ProviderKey[] = ['corenav', 'flexwash']
    const opened = await Promise.allSettled(keys.map((k) => openSession(svc, uid, PROVIDERS[k])))
    opened.forEach((r, i) => {
      const k = keys[i]
      const label = PROVIDERS[k].label
      if (r.status === 'fulfilled') {
        if (r.value) sessions[k] = r.value
        else if (k === 'corenav') {
          connectNotes.push('This user has not connected CoreNav. If they ask about CoreNav, tell them to open Connections at the top of Operator AI and connect CoreNav with their mighty-wash.com email.')
        }
        return
      }
      const e = r.reason
      const backup = k === 'flexwash' && flexAccess ? ' The company FlexWash connection still answers for now.' : ''
      connectNotes.push(e instanceof ReconnectNeeded
        ? `This user's ${label} sign-in has expired. If they ask about ${label}, tell them to reconnect it under Connections at the top of Operator AI.${backup}`
        : `${label} isn't responding right now (${e instanceof Error ? e.message : String(e)}). If they ask about ${label}, say so and suggest trying again shortly.${backup}`)
    })
  }
  const corenav = sessions.corenav ?? null
  if (corenav) {
    connectNotes.push(corenav.tools.length
      ? 'This user connected their own CoreNav login: the corenav_ tools read their CoreNav workspace, showing only what that login can see. CoreNav is a separate system from Operator; use these tools for anything about CoreNav or the records in it (their descriptions say what each covers), FlexWash tools for FlexWash, and Operator tools for Operator data, combining them when a question spans systems. They only read; if asked to change something in CoreNav, say it has to be done in CoreNav.'
      : 'This user connected CoreNav, but their login offers no read-only tools, so CoreNav data is not available here.')
    // CoreNav's own guide to its data (universes, tables, joins, SQL tips).
    if (corenav.tools.length && corenav.instructions) {
      connectNotes.push(`CoreNav's own notes on using it: ${corenav.instructions.slice(0, 3000)}`)
    }
  }
  const closeSessions = () => Promise.all(Object.values(sessions).map((x) => x?.close()))

  let body: {
    question?: string
    history?: { role: 'user' | 'assistant'; content: string; attachments?: unknown }[]
    stream?: boolean
    conversation_id?: string
    attachments?: unknown
  } = {}
  try {
    body = await req.json()
  } catch {
    body = {}
  }
  const question = (body.question ?? '').trim()
  // Files sent with the question: checked to be theirs and read now, so a file that
  // can't be opened is said straight away rather than half way into an answer.
  const attachments = cleanAttachments(body.attachments, uid, true)
  if ('error' in attachments) {
    await closeSessions()
    return json({ error: 'bad_request', message: attachments.error }, 400, origin)
  }
  if (!question && !attachments.length) {
    await closeSessions()
    return json({ error: 'bad_request', message: 'Ask a question.' }, 400, origin)
  }
  const loadFile = storageLoader(userClient)
  let questionContent: Anthropic.ContentBlockParam[] | null = null
  if (attachments.length) {
    try {
      questionContent = await turnContent(question, attachments, loadFile, { strict: true })
    } catch (e) {
      await closeSessions()
      return json({ error: 'bad_request', message: e instanceof Error ? e.message : String(e) }, 400, origin)
    }
  }

  const today = new Date().toISOString().slice(0, 10)
  const anthropic = new Anthropic({ apiKey })
  // present_choices and build_report are universal; the data tools depend on
  // the account's feature flags.
  const tools = perfAvailable
    ? [RUN_SQL_TOOL, PERF_TOOL, QUERY_DASHBOARD_TOOL, PRESENT_CHOICES_TOOL, BUILD_REPORT_TOOL]
    : [RUN_SQL_TOOL, PRESENT_CHOICES_TOOL, BUILD_REPORT_TOOL]
  // FlexWash: their own login (when it has tools) first, the company connection
  // for everyone it covers.
  const flexLogin = sessions.flexwash?.tools.length ? sessions.flexwash : null
  if (flexAccess || flexLogin) await loadFlexCatalog(svc)
  const flex = flexAccess || flexLogin ? new FlexWash(svc, flexAccess, undefined, flexLogin) : null
  if (flex) tools.push(FLEX_DESCRIBE_TOOL, FLEX_CALL_TOOL)
  // Hourly cars are counted from Mighty Wash's own DRB and FlexWash.
  const hourlyAvailable = perfAvailable && profile.account_id === CONNECT_ACCOUNT
  if (hourlyAvailable) tools.push(HOURLY_TOOL)
  // iSolved labor for Mighty Wash Admins and managers; the iSolved functions'
  // own access rules decide what each one gets. Never on the shared office login.
  const isolvedAvailable = isManagerPlus && profile.account_id === CONNECT_ACCOUNT && profile.role_category !== 'corporate_display'
  if (isolvedAvailable) tools.push(ISOLVED_LABOR_TOOL, ISOLVED_ON_CLOCK_TOOL)
  const hoursNote = isolvedAvailable ? ISOLVED_NOTE : profile.account_id === CONNECT_ACCOUNT ? NO_ISOLVED_HOURS_NOTE : ''
  // MW19 house accounts from SiteWatch: same people as the House Accounts page.
  const houseAvailable = isManagerPlus && profile.account_id === CONNECT_ACCOUNT
  if (houseAvailable) tools.push(HOUSE_ACCOUNTS_TOOL)
  // Active memberships from SiteWatch and FlexWash together: the same people as
  // member-lookup, which narrows a manager to their own sites.
  const membershipsAvailable = isManagerPlus && profile.account_id === CONNECT_ACCOUNT
  if (membershipsAvailable) tools.push(MEMBERSHIPS_TOOL)
  // Labor planning (Kelly Spiller's handoff: forecast, staffing rules, schedule
  // checks): the planners only, and labor-plan checks again.
  const staffingAvailable = profile.account_id === CONNECT_ACCOUNT && profile.role_category !== 'corporate_display' && isLaborPlanner(userData.user?.email)
  if (staffingAvailable) tools.push(STAFFING_TOOL)
  const isolvedCtx = { userClient, svc, uid, accountId: profile.account_id as string, roleCategory: (profile.role_category ?? null) as string | null }
  // The FP&A model, described only to the people on its reader list (asked as the
  // user, so it's their access that decides); RLS keeps the rows from everyone else.
  let fpaNote = ''
  if (profile.role_category !== 'corporate_display') {
    const { data: canRead } = await userClient.rpc('fpa_can_read')
    if (canRead === true) {
      const { data: fv } = await userClient.from('fpa_current_version').select('label, last_closed_month, info').maybeSingle()
      if (fv) fpaNote = fpaPrompt(fv as FpaVersionInfo)
    }
  }
  if (corenav) {
    for (const t of corenav.tools) {
      tools.push({ name: t.apiName, description: t.description, input_schema: t.inputSchema as Anthropic.Tool['input_schema'] })
    }
  }
  const isDataTool = (name: string) => DATA_TOOLS.has(name) || !!corenav?.byApiName.has(name)

  // Conversation history: this turn is saved, and a continued conversation's
  // earlier turns come from the database (the page's copy is the fallback). A
  // storage failure never blocks the answer.
  let convo: Convo | null = null
  try {
    convo = await openConversation(svc, uid, profile.account_id, body.conversation_id, question, attachments)
  } catch (e) {
    console.error('conversation history:', e instanceof Error ? e.message : e)
  }
  const historyNote = await recentNote(svc, uid, convo?.id ?? null).catch(() => '')
  tools.push(RECALL_TOOL)
  // Actions (pickers, reports) shown with the answer, kept so history can show them again.
  const shownActions: unknown[] = []
  const capture = (emit: Emit): Emit => (ev) => {
    if (ev.t === 'action') {
      const p = ev.payload as Record<string, unknown> | undefined
      if (ev.kind === 'choices') shownActions.push({ kind: 'choices', options: p?.options ?? [], allow_custom: p?.allow_custom !== false })
      else if (ev.kind === 'report' && p?.title) shownActions.push({ kind: 'report', spec: p })
    }
    emit(ev)
  }
  const keep = async (content: string, error = false) => {
    if (!convo) return
    await saveAnswer(svc, uid, convo.id, { content, steps, actions: shownActions, error })
      .catch((e) => console.error('conversation save:', e instanceof Error ? e.message : e))
  }

  const prior = (convo && !convo.created ? convo.prior : (body.history ?? []).slice(-8))
    .filter((h) => h?.role === 'user' || h?.role === 'assistant')
    .map((h) => ({
      role: h.role,
      content: typeof h.content === 'string' ? h.content : '',
      files: h.role === 'user' ? cleanAttachments(h.attachments, uid) : [],
    }))
    .filter((h) => h.content || h.files.length)
  // Earlier files ride along while they fit, the newest first; the rest are named.
  const include = fitBudget(prior.map((h) => h.files), attachments.reduce((n, a) => n + a.size, 0))
  const messages: Anthropic.MessageParam[] = await Promise.all(prior.map(async (h): Promise<Anthropic.MessageParam> => ({
    role: h.role,
    content: h.files.length ? await turnContent(h.content, h.files, loadFile, { include }) : h.content,
  })))
  const hasFiles = !!questionContent || prior.some((h) => h.files.length)
  // With files in play the conversation is big, and every tool round sends it all
  // again: mark the end of the question so later rounds read it from the cache.
  const asked: Anthropic.ContentBlockParam[] = questionContent ?? [{ type: 'text', text: question }]
  if (hasFiles) {
    const last = asked[asked.length - 1]
    if (last.type === 'text') asked[asked.length - 1] = { ...last, cache_control: { type: 'ephemeral' } }
  }
  messages.push({ role: 'user', content: hasFiles ? asked : question })

  const steps: Step[] = []
  // deno-lint-ignore no-explicit-any
  let feedCache: any = undefined // fetch the site-performance feed at most once per request

  const perfNote = perfAvailable
    ? 'The get_site_performance and query_dashboard tools ARE available for this user.'
    : 'The get_site_performance tool is NOT available (site performance is not enabled for this account, or the user is not a manager). If asked about car counts, recharge, conversion, or churn, tell them live site-performance data is not enabled for their account.'

  // The shared office login can't read pay or these employee records: operator_ask_sql
  // enforces it, and this gives a straight answer instead of the model working around
  // the refusals.
  const restrictedNote = profile.role_category === 'corporate_display'
    ? ' This is a shared office login, which cannot see pay (hourly rates, wages, salaries, tips, bonuses, commissions, event pay, per diem, or mileage), employee injury reports, counseling records, or performance reviews. If asked about any of these, or anything that would reveal them, say in one sentence that it is not available on this login. Do not look it up or estimate it from other data. Site-level labor % and labor cost, and customer or Google reviews, are fine to report.'
    : ''

  // The tool-use loop, instrumented so a streaming caller can narrate each
  // phase and receive the answer token by token as it is written.
  async function run(emit: Emit): Promise<{ answer: string; steps: Step[] }> {
    // The answer as the page shows it: text streamed since narration last moved
    // to the activity trail, across rounds (text, a report, then its sign-off).
    let shown = ''
    // The next round picks up a written answer that was cut off mid-sentence.
    let resuming = false
    let cutOffs = 0
    let askedForText = false
    for (let i = 0; i < MAX_STEPS; i++) {
      emit({ t: 'phase', phase: 'thinking' })
      // On the last allowed round, withhold the tools so the model can only
      // reply with prose. That turns "too many steps" into a real answer built
      // from whatever it has already gathered. Running late, a second reply
      // cut off at the length limit, or a round that came back blank ends the
      // same way.
      const late = Date.now() - startedAt > LATE_MS
      const finalRound = i === MAX_STEPS - 1 || late || cutOffs >= 2 || askedForText
      const turn = anthropic.messages.stream({
        model: MODEL,
        max_tokens: late ? LATE_TOKENS : MAX_TOKENS,
        system: [
          { type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } },
          // The FlexWash catalog is the same for every Admin (and for every
          // manager), so it caches as its own block.
          ...(flex
            ? [{ type: 'text' as const, text: flexPrompt(flexCatalog(flexAccess, flexLogin), flex.ownLogin), cache_control: { type: 'ephemeral' as const } }]
            : []),
          {
            type: 'text',
            text:
              `Today is ${today}. Answer for this user's data only. ${perfNote}${restrictedNote}` +
              (flex ? ` ${flexUserNote(flexAccess, flex.ownLogin)}` : '') +
              (hoursNote ? ` ${hoursNote}` : '') +
              (houseAvailable ? ` ${HOUSE_ACCOUNTS_NOTE}` : '') +
              (membershipsAvailable ? ` ${MEMBERSHIPS_NOTE}` : '') +
              (staffingAvailable ? ` ${STAFFING_NOTE}` : '') +
              (fpaNote ? `\n\n${fpaNote}\n` : '') +
              (hasFiles ? ATTACHMENTS_NOTE : '') +
              (connectNotes.length ? ` ${connectNotes.join(' ')}` : '') +
              historyNote +
              (finalRound
                ? ' You have gathered enough. Give your best final answer now using the data already returned; do not ask for more.'
                : '') +
              (late ? ' Time is nearly up: keep it brief.' : ''),
          },
        ],
        ...(finalRound ? {} : { tools }),
        messages,
      })
      let firstText = true
      for await (const ev of turn) {
        if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') {
          // A new round's text starts a new paragraph after what's already shown,
          // unless it's picking up a cut-off sentence.
          if (firstText && shown && !resuming && !/\s$/.test(shown)) {
            shown += '\n\n'
            emit({ t: 'delta', text: '\n\n' })
          }
          firstText = false
          shown += ev.delta.text
          emit({ t: 'delta', text: ev.delta.text })
        }
      }
      const resp = await turn.finalMessage()

      // Cut off at the length limit: a tool call cut short never runs, and a
      // written answer stops mid-sentence. Send it back to be finished.
      if (resp.stop_reason === 'max_tokens') {
        cutOffs++
        const cut = recoverCutOff(resp.content)
        console.warn(`ask-operator: reply cut off at max_tokens (${cut.tool ?? 'answer text'}), round ${i + 1}`)
        // Out of rounds or time (these rounds have no tools, so it's the written
        // answer): keep what was written rather than run past the limit.
        if (late || i === MAX_STEPS - 1) {
          const tail = '\n\n(That ran long and was cut off. Ask me to continue.)'
          shown += tail
          emit({ t: 'delta', text: tail })
          return { answer: shown.trim(), steps }
        }
        if (cut.kept.length) messages.push({ role: 'assistant', content: cut.kept })
        appendUserNote(messages, cut.note)
        resuming = cut.tool === null
        continue
      }
      resuming = false

      if (resp.stop_reason !== 'tool_use') {
        // A blank round after tool results would otherwise end as "I could not
        // find an answer." Ask once for the written answer instead.
        if (!shown.trim() && !askedForText && !finalRound && i < MAX_STEPS - 1) {
          console.warn(`ask-operator: round ${i + 1} ended with no text (${resp.stop_reason}); asking for the answer`)
          askedForText = true
          appendUserNote(messages, NO_TEXT_NOTE)
          continue
        }
        return { answer: shown.trim() || 'I could not find an answer.', steps }
      }

      // Text before a DATA tool is narration — move it to the activity trail.
      // Text before a presentational tool (choices/report) is the real answer
      // (the question, or the report confirmation), so keep it in place.
      const usedDataTool = resp.content.some((b) => b.type === 'tool_use' && isDataTool(b.name))
      if (usedDataTool) {
        emit({ t: 'preamble' })
        shown = ''
      }

      messages.push({ role: 'assistant', content: resp.content })
      const toolResults: Anthropic.ToolResultBlockParam[] = []
      let pausedForChoices = false
      for (const block of resp.content) {
        if (block.type !== 'tool_use') continue
        emit({
          t: 'phase',
          phase: 'tool',
          tool: block.name,
          detail: TOOL_DETAIL[block.name] ?? (corenav?.byApiName.has(block.name) ? 'Looking it up in CoreNav' : 'Working through your data'),
        })

        if (block.name === 'run_sql') {
          // The model often starts a query with a line break; operator_ask_sql
          // trims that too (migration 0257), this keeps the logged query tidy.
          const query = String((block.input as { query?: string })?.query ?? '').trim()
          const step: Step = { tool: 'run_sql', sql: query }
          let content: string
          const refusal = siteWatchHoursRefusal(query)
          const { data, error } = refusal ? { data: null, error: { message: refusal } } : await userClient.rpc('operator_ask_sql', { query })
          if (error) {
            step.error = error.message
            content = `ERROR: ${error.message}`
          } else {
            const rows = withoutHours(query, (data ?? []) as unknown[])
            step.rowCount = rows.length
            let text = JSON.stringify(rows)
            if (text.length > 16000) text = text.slice(0, 16000) + '…(truncated)'
            content = text
          }
          steps.push(step)
          emit({ t: 'step', step })
          toolResults.push({ type: 'tool_result', tool_use_id: block.id, content })
          continue
        }

        if (block.name === 'get_site_performance' && perfAvailable) {
          const input = (block.input ?? {}) as { site?: string; days?: number }
          const days = Math.max(1, Math.min(31, Math.round(input.days ?? 30)))
          const step: Step = { tool: 'get_site_performance' }
          let content: string
          try {
            if (feedCache === undefined) {
              const { data, error } = await userClient.functions.invoke('site-performance', {
                body: {},
              })
              if (error || (data && (data as { error?: string }).error)) {
                throw new Error(
                  (data as { message?: string })?.message ?? 'Could not load site performance.',
                )
              }
              feedCache = data
            }
            const site = input.site != null ? String(input.site) : null
            const summary = buildPerf(feedCache, allowedNumbers, site, days)
            step.rowCount = summary.length
            let text = JSON.stringify({ as_of: feedCache?.fetched_at, sites: summary })
            if (text.length > 18000) text = text.slice(0, 18000) + '…(truncated)'
            content = text
          } catch (e) {
            step.error = e instanceof Error ? e.message : String(e)
            content = `ERROR: ${step.error}`
          }
          steps.push(step)
          emit({ t: 'step', step })
          toolResults.push({ type: 'tool_result', tool_use_id: block.id, content })
          continue
        }

        if (block.name === 'query_dashboard' && perfAvailable) {
          const input = (block.input ?? {}) as { metric?: string; start?: string; end?: string }
          const step: Step = { tool: 'query_dashboard' }
          let content: string
          try {
            if (/hours|manpower/i.test(String(input.metric ?? ''))) throw new Error('Labor hours come from iSolved only, not the dashboard.')
            const { data, error } = await userClient.functions.invoke('site-performance', {
              body: {
                api: {
                  path: '/api/guided_query',
                  method: 'POST',
                  body: { metric: input.metric, sites: [], start: input.start, end: input.end },
                },
              },
            })
            if (error) throw new Error('Dashboard query failed.')
            const res = (data as { data?: { columns?: string[]; rows?: unknown[]; error?: string } })?.data
            if (res?.error) throw new Error(res.error)
            step.rowCount = res?.rows?.length ?? 0
            let text = JSON.stringify(res ?? {})
            if (text.length > 18000) text = text.slice(0, 18000) + '…(truncated)'
            content = text
          } catch (e) {
            step.error = e instanceof Error ? e.message : String(e)
            content = `ERROR: ${step.error}`
          }
          steps.push(step)
          emit({ t: 'step', step })
          toolResults.push({ type: 'tool_result', tool_use_id: block.id, content })
          continue
        }

        if (block.name === 'recall_conversations') {
          const step: Step = { tool: 'recall_conversations' }
          let content: string
          try {
            content = await recall(userClient, (block.input ?? {}) as { query?: string; conversation_id?: string }, convo?.id ?? null)
            try { const d = JSON.parse(content); step.rowCount = (d.matches ?? d.messages ?? d.conversations ?? []).length } catch { /* not counted */ }
          } catch (e) {
            step.error = e instanceof Error ? e.message : String(e)
            content = `ERROR: ${step.error}`
          }
          steps.push(step)
          emit({ t: 'step', step })
          toolResults.push({ type: 'tool_result', tool_use_id: block.id, content, ...(step.error ? { is_error: true } : {}) })
          continue
        }

        if (block.name === 'hourly_cars' && hourlyAvailable) {
          const input = (block.input ?? {}) as { start?: string; end?: string; view?: string; sites?: unknown[]; combine?: boolean }
          const step: Step = { tool: 'hourly_cars' }
          let content: string
          try {
            // Sites by name or number, kept to the ones this user may see.
            let sites: number[] | null = allowedNumbers ? [...allowedNumbers] : null
            if (Array.isArray(input.sites) && input.sites.length) {
              const asked = input.sites.map(siteNum).filter((n): n is number => n != null)
              sites = asked.filter((n) => !allowedNumbers || allowedNumbers.has(n))
              if (!sites.length) throw new Error('None of those sites are ones this user can see.')
            }
            content = await hourlyCars(input, sites, { svc, userClient })
            try { step.rowCount = (JSON.parse(content).rows ?? []).length } catch { /* not counted */ }
          } catch (e) {
            step.error = e instanceof Error ? e.message : String(e)
            content = `ERROR: ${step.error}`
          }
          steps.push(step)
          emit({ t: 'step', step })
          toolResults.push({ type: 'tool_result', tool_use_id: block.id, content, ...(step.error ? { is_error: true } : {}) })
          continue
        }

        if ((block.name === 'isolved_labor' || block.name === 'isolved_on_the_clock') && isolvedAvailable) {
          const step: Step = { tool: block.name }
          let content: string
          try {
            content = block.name === 'isolved_labor'
              ? await isolvedLabor((block.input ?? {}) as Record<string, string>, isolvedCtx)
              : await isolvedOnTheClock((block.input ?? {}) as { site?: string }, isolvedCtx)
            if (content.startsWith('NO_ACCESS')) step.rowCount = 0
            else try { const d = JSON.parse(content); step.rowCount = (d.employees ?? d.sites ?? []).length } catch { /* not counted */ }
          } catch (e) {
            step.error = e instanceof Error ? e.message : String(e)
            content = `ERROR: ${step.error}`
          }
          steps.push(step)
          emit({ t: 'step', step })
          toolResults.push({ type: 'tool_result', tool_use_id: block.id, content, ...(step.error ? { is_error: true } : {}) })
          continue
        }

        if (block.name === 'staffing_plan' && staffingAvailable) {
          const input = (block.input ?? {}) as { site?: unknown; start?: unknown; end?: unknown }
          const step: Step = { tool: 'staffing_plan', sql: `Labor plan ${JSON.stringify(input)}` }
          let content: string
          try {
            content = await staffingPlan(input, userClient)
            try { step.rowCount = (JSON.parse(content).days ?? []).length } catch { /* not counted */ }
          } catch (e) {
            step.error = e instanceof Error ? e.message : String(e)
            content = `ERROR: ${step.error}`
          }
          steps.push(step)
          emit({ t: 'step', step })
          toolResults.push({ type: 'tool_result', tool_use_id: block.id, content, ...(step.error ? { is_error: true } : {}) })
          continue
        }

        if (block.name === 'house_accounts' && houseAvailable) {
          const input = (block.input ?? {}) as Parameters<typeof houseAccounts>[0]
          const step: Step = { tool: 'house_accounts', sql: `House accounts ${JSON.stringify(input)}` }
          let content: string
          try {
            const r = await houseAccounts(input, userClient)
            content = r.text
            step.rowCount = r.rows
          } catch (e) {
            step.error = e instanceof Error ? e.message : String(e)
            content = `ERROR: ${step.error}`
          }
          steps.push(step)
          emit({ t: 'step', step })
          toolResults.push({ type: 'tool_result', tool_use_id: block.id, content, ...(step.error ? { is_error: true } : {}) })
          continue
        }

        if (block.name === 'active_memberships' && membershipsAvailable) {
          const input = (block.input ?? {}) as Parameters<typeof activeMemberships>[0]
          const step: Step = { tool: 'active_memberships', sql: `Active memberships, SiteWatch + FlexWash ${JSON.stringify(input)}` }
          let content: string
          try {
            const r = await activeMemberships(input, userClient)
            content = r.text
            step.rowCount = r.rows
          } catch (e) {
            step.error = e instanceof Error ? e.message : String(e)
            content = `ERROR: ${step.error}`
          }
          steps.push(step)
          emit({ t: 'step', step })
          toolResults.push({ type: 'tool_result', tool_use_id: block.id, content, ...(step.error ? { is_error: true } : {}) })
          continue
        }

        if (block.name === 'flexwash_describe' && flex) {
          const endpoint = String((block.input as { endpoint?: string })?.endpoint ?? '')
          const step: Step = { tool: 'flexwash_describe' }
          let content: string
          try {
            content = flex.describe(endpoint)
          } catch (e) {
            step.error = e instanceof Error ? e.message : String(e)
            content = `ERROR: ${step.error}`
          }
          steps.push(step)
          emit({ t: 'step', step })
          toolResults.push({ type: 'tool_result', tool_use_id: block.id, content, ...(step.error ? { is_error: true } : {}) })
          continue
        }

        if (block.name === 'flexwash_call' && flex) {
          const input = (block.input ?? {}) as { endpoint?: string; input?: unknown }
          const endpoint = String(input.endpoint ?? '')
          const step: Step = { tool: 'flexwash_call', sql: `FlexWash ${endpoint} ${JSON.stringify(input.input ?? {})}` }
          let content: string
          try {
            const r = await flex.call(endpoint, input.input)
            // Show what was actually sent (a manager's car washes are filled in).
            step.sql = `FlexWash${r.via === 'login' ? ' (your login)' : ''} ${endpoint} ${JSON.stringify(r.input)}`
            step.rowCount = r.rows
            content = r.text
          } catch (e) {
            step.error = e instanceof Error ? e.message : String(e)
            content = `ERROR: ${step.error}`
          }
          steps.push(step)
          emit({ t: 'step', step })
          toolResults.push({ type: 'tool_result', tool_use_id: block.id, content, ...(step.error ? { is_error: true } : {}) })
          continue
        }

        if (corenav?.byApiName.has(block.name)) {
          const t = corenav.byApiName.get(block.name)!
          const step: Step = { tool: 'corenav', sql: `CoreNav ${t.name} ${JSON.stringify(block.input ?? {})}` }
          let content: string
          try {
            const r = await corenav.call(block.name, block.input)
            content = r.text
            if (r.isError) step.error = r.text.slice(0, 300)
            step.rowCount = countRows(r.text)
          } catch (e) {
            step.error = e instanceof Error ? e.message : String(e)
            content = `ERROR: ${step.error}`
          }
          steps.push(step)
          emit({ t: 'step', step })
          toolResults.push({ type: 'tool_result', tool_use_id: block.id, content, ...(step.error ? { is_error: true } : {}) })
          continue
        }

        if (block.name === 'present_choices') {
          const input = (block.input ?? {}) as {
            options?: { label?: string; hint?: string }[]
            allow_custom?: boolean
          }
          const options = (input.options ?? [])
            .filter((o) => o && typeof o.label === 'string' && o.label.trim())
            .slice(0, 5)
            .map((o) => ({ label: String(o.label).trim(), hint: o.hint ? String(o.hint) : undefined }))
          emit({
            t: 'action',
            kind: 'choices',
            payload: { options, allow_custom: input.allow_custom !== false },
          })
          steps.push({ tool: 'present_choices' })
          toolResults.push({
            type: 'tool_result',
            tool_use_id: block.id,
            content: 'Choices shown to the user. Turn ends; their selection arrives as the next message.',
          })
          pausedForChoices = true
          continue
        }

        if (block.name === 'build_report') {
          emit({ t: 'action', kind: 'report', payload: block.input ?? {} })
          steps.push({ tool: 'build_report' })
          toolResults.push({
            type: 'tool_result',
            tool_use_id: block.id,
            content: 'Report delivered to the user as a downloadable PDF. Add one short sentence confirming it is ready.',
          })
          continue
        }

        // Unknown / unavailable tool.
        toolResults.push({
          type: 'tool_result',
          tool_use_id: block.id,
          content: 'ERROR: that tool is not available.',
          is_error: true,
        })
      }
      messages.push({ role: 'user', content: toolResults })

      // present_choices ends the turn: the picker is on screen and we wait for
      // the user. Return the text streamed before the tool call as the answer.
      if (pausedForChoices) {
        const answer = resp.content
          .filter((b): b is Anthropic.TextBlock => b.type === 'text')
          .map((b) => b.text)
          .join('\n')
          .trim()
        return { answer, steps }
      }
    }

    // Unreachable in normal flow: the final round withholds tools and returns a
    // prose answer above. Kept as a defensive net.
    return {
      answer: "I gathered what I could but couldn't fully resolve that. Try asking about one site or metric at a time.",
      steps,
    }
  }

  // Single-shot JSON, for callers that predate the streaming client.
  if (body.stream !== true) {
    try {
      const { answer } = await run(capture(NO_EMIT))
      await keep(answer)
      return json({ answer, steps, conversation_id: convo?.id ?? null }, 200, origin)
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      await keep(message, true)
      return json({ error: 'internal', message, steps, conversation_id: convo?.id ?? null }, 500, origin)
    } finally {
      await closeSessions()
    }
  }

  // Server-sent events. Everything that can fail before the first token
  // (missing key, bad auth, no profile) has already returned above, so once we
  // hand back a 200 the only way to report a failure is an `error` event.
  const encoder = new TextEncoder()
  const sse = new ReadableStream({
    async start(controller) {
      let open = true
      const send: Emit = (ev) => {
        if (!open) return
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(ev)}\n\n`))
        } catch {
          open = false // client hung up mid-answer
        }
      }
      // Which conversation this turn belongs to, so the page can list and link it.
      if (convo) send({ t: 'conversation', id: convo.id, title: convo.title, created: convo.created })
      try {
        const { answer } = await run(capture(send))
        await keep(answer)
        send({ t: 'done', answer, steps })
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e)
        await keep(message, true)
        send({ t: 'error', error: 'internal', message, steps })
      } finally {
        open = false
        await closeSessions()
        try {
          controller.close()
        } catch {
          // already closed by the client disconnecting
        }
      }
    },
  })

  return new Response(sse, {
    status: 200,
    headers: {
      ...corsHeaders(origin),
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      // Tell any proxy in front of us not to buffer, or the whole point of
      // streaming is lost.
      'X-Accel-Buffering': 'no',
    },
  })
})
