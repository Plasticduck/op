// What Operator AI (ask-operator) and the Claude connector (operator-mcp) share: the
// description of the database, who may see which sites, and the site performance
// lookups. Change it here and both follow.

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import type Anthropic from 'npm:@anthropic-ai/sdk'
import type { FlexAccess } from './flexwash.ts'

// Compact schema of the tables the assistant may query. Every table is scoped by
// row-level security to the caller's account and locations, so the model must not
// filter by account_id/location ownership itself. Stable text -> cached prefix.
export const SCHEMA = `Tables (Postgres, snake_case). Money columns are numeric dollars unless noted.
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
site_audits_v2(id, account_id, location_id, form_version int, official bool, status 'draft'|'submitted', score numeric 0-100, grade 'A'..'F', safety_failed bool, failed_sections text[], answers jsonb {"section.item": {value 'pass'|'warn'|'fail', comments, photos}}, auditor_name, submitted_at, review_status 'needs_attention'|'complete', rm_responses jsonb {"section.item": text}, rm_note, completed_by_name, completed_role 'regional_manager'|'admin', completed_at) -- Site Audits: red = 'fail'; every submitted audit waits in needs_attention until the site's Regional Manager (or an Admin) acknowledges it. Use status = 'submitted' for results. form_version 2 is the current audit (since Dec 28, 2026), scored as a percent; official = true is the site's audit of record, false is practice or a check-in, so say which. form_version 1 is the OLD grading system (Nov 20 to Dec 28, 2026): different questions and scoring, so never average or compare the two together; say 'old grading system' when you use it.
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

export const RUN_SQL_TOOL: Anthropic.Tool = {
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

export const PERF_TOOL: Anthropic.Tool = {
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

export const QUERY_DASHBOARD_TOOL: Anthropic.Tool = {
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

// First run of digits in a site name: "MightyWash 001" -> 1, "Mighty Wash #24" -> 24.
export function siteNum(name: unknown): number | null {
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
export function buildPerf(feed: any, allowed: Set<number> | null, siteFilter: string | null, days: number) {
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

// The live site performance feed, asked for with the person's own login.
// deno-lint-ignore no-explicit-any
export async function loadPerfFeed(userClient: SupabaseClient): Promise<any> {
  const { data, error } = await userClient.functions.invoke('site-performance', { body: {} })
  if (error || (data && (data as { error?: string }).error)) {
    throw new Error((data as { message?: string })?.message ?? 'Could not load site performance.')
  }
  return data
}

type DashboardInput = { metric?: string; start?: string; end?: string }

// One dashboard metric for every site over a date range.
export async function dashboardQuery(
  userClient: SupabaseClient,
  input: DashboardInput,
): Promise<{ columns?: string[]; rows?: unknown[]; error?: string } | undefined> {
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
  return res
}

export type DataAccess = {
  profile: { account_id: string; role: string; role_category: string | null; location_ids: string[] | null }
  isManagerPlus: boolean
  perfAvailable: boolean
  allowedNumbers: Set<number> | null // null = every site
  flexAccess: FlexAccess | null
}

// Who this person is and which sites' numbers they may see. Null when the login
// has no Operator profile.
export async function loadAccess(svc: SupabaseClient, uid: string): Promise<DataAccess | null> {
  const { data: profile } = await svc
    .from('users')
    .select('account_id, role, role_category, location_ids')
    .eq('id', uid)
    .single()
  if (!profile) return null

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
      flexAccess = { sites, all: profile.role === 'owner', noPay: profile.role_category === 'corporate_display', noLaborCost: profile.role === 'manager' && !profile.role_category }
    }
  }

  return { profile: profile as DataAccess['profile'], isManagerPlus, perfAvailable, allowedNumbers, flexAccess }
}
