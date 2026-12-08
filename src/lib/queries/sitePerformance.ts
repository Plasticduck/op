// Site Performance — client access to the Mighty Wash live-ops dashboard, proxied
// through the `site-performance` edge function (the dashboard is password-gated;
// the password lives only as a server secret, never in the browser). One typed
// module for the whole feed, mirroring the dashboard's own JSON shapes.

import { supabase } from '@/lib/supabase'
import { fnErrorMessage } from '@/lib/fnError'
import { DEFAULT_REGIONS, resolveRegions, type RegionDef } from '@/lib/regions'

// ---------- Feed shapes (mirror the dashboard's /api/* responses) ----------

export type SiteDay = {
  date: string
  cars: number
  hours: number
  cars_per_hour: number | null
  sales: number
  labor_cost: number
  labor_pct: number | null
  // Punches with no partner (a missed clock-in or clock-out) that day.
  unpaired_punches?: number
  unpaired_hours?: number
}
export type SiteReport = {
  end_date: string
  generated_at: string
  sites: Record<string, SiteDay[]>
}

export type MsaRow = {
  msa: string
  site: string
  today_conversion_pct: number | null
  today_eligible_washes: number
  today_sales: number
  today_hours_worked?: number
  mtd_conversion_pct: number | null
  mtd_eligible_washes: number
  mtd_sales: number
  mtd_days_worked?: number
}
export type MsaReport = { generated_at: string; month_start: string; rows: MsaRow[] }

export type RechargeDay = { date: string; amount: number }
export type RechargeTotal = { date: string; amount: number; source: 'sitewatch' | 'official' }
export type RechargeRevenueReport = {
  cache_generated_at: string | null
  month_start: string
  sites: Record<string, RechargeDay[]>
  mtd_by_site: Record<string, number>
  mtd_total: number
  totals: RechargeTotal[]
}

export type AuditDay = { date: string; count: number; passed: boolean }
export type RechargeAuditReport = { sites: Record<string, AuditDay[]> }

export type RinsedSite = {
  avg_to_date: number | null
  live_conversion_pct: number | null
  days: { date: string; conversion_pct: number | null }[]
}
export type RinsedReport = {
  cache_generated_at: string | null
  company_avg: number | null
  sites: Record<string, RinsedSite>
}

export type Rep = { name: string; conversion_pct: number }
export type Under15Site = {
  site: string
  avg_to_date: number
  top_rep: Rep | null
  low_rep: Rep | null
}
export type Under15Report = {
  cache_generated_at: string | null
  generated_at: string | null
  threshold: number
  company_avg: number | null
  sites: Under15Site[]
}

export type PlanCounts = Record<string, number>
export type PlanSite = {
  today: PlanCounts
  mtd: PlanCounts
  by_employee?: Record<string, { today: PlanCounts; mtd: PlanCounts }>
}
export type PlanBreakdownReport = { sites: Record<string, PlanSite> }

export type ChurnSite = {
  voluntary_churn_pct: number | null
  cc_churn_pct: number | null
  period_total?: number
}
// Whole-site churn (DRB and FlexWash members) for the last full month and the
// month before; vol + cc = total.
export type WholeSiteChurn = { vol: number | null; cc: number | null; total: number | null }
export type ChurnReport = {
  cache_generated_at: string | null
  sites: Record<string, ChurnSite>
  month?: string
  month_label?: string
  prev_month?: string
  whole_site?: Record<string, WholeSiteChurn>
  prev_whole_site?: Record<string, WholeSiteChurn>
  // Last month for the sites prev_whole_site leaves out (they were DRB only then).
  prev_drb?: Record<string, WholeSiteChurn>
}

export type HcFlag = {
  msa: string
  site: string
  sales: number
  denominator: number
  conversion_display: string
  likely_cause: string
  earliest_sale_time: string | null
  earliest_punch_in_time: string | null
}
export type HighConversionFlags = { flags: HcFlag[]; threshold: number }

export type RecordEntry = {
  value: number
  date?: string
  month?: string
  site?: string
  msa?: string
  eligible_washes?: number
  conversion_pct?: number | null
  days_worked?: number
  hours_worked?: number
  still_counting?: boolean
}
export type RecordMetric = { day?: RecordEntry; month?: RecordEntry }
export type CompanyRecordsReport = { generated_at: string; records: Record<string, RecordMetric> }

export type SitePerformanceFeed = {
  fetched_at: string
  report: SiteReport | null
  msa: MsaReport | null
  recharge_revenue: RechargeRevenueReport | null
  recharge_audit: RechargeAuditReport | null
  rinsed: RinsedReport | null
  under15: Under15Report | null
  plan_breakdown: PlanBreakdownReport | null
  churn: ChurnReport | null
  high_conversion_flags: HighConversionFlags | null
  company_records: CompanyRecordsReport | null
}

export async function fetchSitePerformance(): Promise<SitePerformanceFeed> {
  const { data, error } = await supabase.functions.invoke('site-performance', { body: {} })
  if (error || (data && data.error)) {
    const msg = await fnErrorMessage(error, data, 'Could not load site performance data.')
    throw new Error(msg)
  }
  return data as SitePerformanceFeed
}

// ---------- Historical archive (site_performance_days) ----------
//
// The live feed only carries ~30 days; this archive accumulates daily so any
// date range can be queried. Rows are scoped to the caller's account by RLS.
export type SitePerfDayRow = {
  site: string
  site_number: number | null
  date: string
  cars: number | null
  hours: number | null
  cars_per_hour: number | null
  sales: number | null
  labor_cost: number | null
  labor_pct: number | null
  recharge: number | null
}

export async function fetchSitePerformanceHistory(
  startDate: string,
  endDate: string,
): Promise<SitePerfDayRow[]> {
  // PostgREST caps a response at ~1000 rows, and a wide range easily exceeds that
  // (≈33 sites/day → a year is ~12k rows). Page through so totals cover the whole
  // range instead of silently stopping after the earliest ~30 days. The order is
  // fully deterministic (date, then site) so range windows don't skip or repeat.
  const PAGE = 1000
  const all: SitePerfDayRow[] = []
  for (let from = 0; from < 200_000; from += PAGE) {
    const { data, error } = await supabase
      .from('site_performance_days')
      .select('site, site_number, date, cars, hours, cars_per_hour, sales, labor_cost, labor_pct, recharge')
      .gte('date', startDate)
      .lte('date', endDate)
      .order('date')
      .order('site')
      .range(from, from + PAGE - 1)
    if (error) throw new Error(error.message)
    const rows = (data as SitePerfDayRow[] | null) ?? []
    all.push(...rows)
    if (rows.length < PAGE) break
  }
  return all
}

// ---------- Custom Query (dashboard's guided + raw-SQL query feature) ----------
//
// Proxied through the site-performance function's /api passthrough, which reaches
// the dashboard's own query endpoints under the shared authenticated session.
export type CustomQueryResult = {
  columns: string[]
  rows: (string | number | null)[][]
  row_count: number
  truncated?: boolean
  error?: string
}
export type GuidedOption = { key: string; label: string }
export type GuidedSite = { name: string; interior_capable?: boolean }
export type GuidedOptions = { metrics: GuidedOption[]; sites: GuidedSite[] }

async function dashApi(path: string, method: 'GET' | 'POST', apiBody?: unknown): Promise<unknown> {
  const { data, error } = await supabase.functions.invoke('site-performance', {
    body: { api: { path, method, body: apiBody } },
  })
  if (error) {
    const msg = await fnErrorMessage(error, data, 'Dashboard request failed.')
    throw new Error(msg)
  }
  return (data as { data?: unknown } | null)?.data ?? null
}

export async function fetchGuidedQueryOptions(): Promise<GuidedOptions> {
  return (await dashApi('/api/guided_query_options', 'GET')) as GuidedOptions
}
export async function runGuidedQuery(p: {
  metric: string
  sites: string[]
  start: string
  end: string
}): Promise<CustomQueryResult> {
  return (await dashApi('/api/guided_query', 'POST', p)) as CustomQueryResult
}
export async function runCustomSql(sql: string): Promise<CustomQueryResult> {
  return (await dashApi('/api/custom_query', 'POST', { sql })) as CustomQueryResult
}

// Official per-site cars / gross sales / recharge $ over a date range, keyed by
// site number, from site_daily_metrics (the dashboard's daily numbers plus
// FlexWash, stored hourly by sync-site-daily). site_daily_totals adds DRB and
// FlexWash for every metric: FlexWash is stored from each site's cutover day, and
// DRB's legacy billing / stray washes after it count too, as on the official
// monthly car count sheet.
export type SiteRangeTotals = { cars: Map<number, number>; sales: Map<number, number>; recharge: Map<number, number> }
export async function fetchSiteDailyTotals(start: string, end: string): Promise<SiteRangeTotals> {
  const { data, error } = await supabase.rpc('site_daily_totals', { p_start: start, p_end: end })
  if (error) throw new Error(error.message)
  const out: SiteRangeTotals = { cars: new Map(), sales: new Map(), recharge: new Map() }
  for (const r of data ?? []) {
    out.cars.set(r.site_number, Number(r.cars) || 0)
    out.sales.set(r.site_number, Number(r.sales) || 0)
    out.recharge.set(r.site_number, Number(r.recharge) || 0)
  }
  return out
}

// TTAF (Total To Account For) for the year to date per site, DRB and FlexWash
// apart, plus the same dates last year, keyed by site number. From
// site_daily_ttaf (site_ttaf_ytd, migration 0243), stored hourly by
// sync-site-daily. Runs through yesterday (Central), or the last day stored if
// the sync is behind; `through` is that day.
export type TtafYtdSite = { drb: number; flex: number; drbLy: number; flexLy: number }
export type TtafYtd = { through: string | null; sites: Map<number, TtafYtdSite> }
export async function fetchTtafYtd(): Promise<TtafYtd> {
  const { data, error } = await supabase.rpc('site_ttaf_ytd', {})
  if (error) throw new Error(error.message)
  const out: TtafYtd = { through: null, sites: new Map() }
  for (const r of data ?? []) {
    out.through = r.through
    out.sites.set(r.site_number, { drb: Number(r.drb) || 0, flex: Number(r.flex) || 0, drbLy: Number(r.drb_ly) || 0, flexLy: Number(r.flex_ly) || 0 })
  }
  return out
}

// First and last day stored in site_daily_metrics (null when empty).
export async function fetchSiteDailyBounds(): Promise<{ min: string; max: string } | null> {
  const { data, error } = await supabase.rpc('site_daily_bounds')
  if (error) throw new Error(error.message)
  const b = data?.[0]
  return b?.min_date && b?.max_date ? { min: b.min_date, max: b.max_date } : null
}

// Monthly car totals for sites with no daily car source (site_performance_months,
// e.g. MW33 from the monthly car count sheet), keyed by site number. Only months
// lying entirely inside [start, end] count, since there's no daily split.
export async function fetchMonthlyCars(start: string, end: string): Promise<Map<number, number>> {
  const { data, error } = await supabase
    .from('site_performance_months')
    .select('site_number, month, cars')
    .gte('month', start)
    .lte('month', end)
  if (error) throw new Error(error.message)
  const m = new Map<number, number>()
  for (const r of data ?? []) {
    const [y, mo] = r.month.split('-').map(Number)
    const lastDay = `${r.month.slice(0, 8)}${String(new Date(y, mo, 0).getDate()).padStart(2, '0')}`
    if (lastDay > end) continue
    m.set(r.site_number, (m.get(r.site_number) ?? 0) + (Number(r.cars) || 0))
  }
  return m
}

// Just the By-MSA feed (salesperson conversion), without the ~10 other reports
// the full feed pulls. Used by the standalone MSA Performance page.
export async function fetchMsaReport(): Promise<MsaReport> {
  return (await dashApi('/api/msa_report', 'GET')) as MsaReport
}

// ---------- TTAF (Total To Account For) ----------
//
// Monthly per-site figure replicating the dashboard's "TTAF by Site" sheet:
// TTAF = recharge revenue + retail dollars (all the money to account for).
// The report carries every backfilled month, keyed "YYYY-MM" then site number.
export type TtafSite = {
  site_number: number
  cars_washed: number
  actual_recharge_count: number
  actual_recharge_revenue: number
  retail_dollars: number
  ttaf: number
  dollars_per_recharge: number
  pct_rev_from_recharge: number
  conversion_pct: number | null
  total_members: number
}
export type TtafReport = {
  first_month: string | null
  last_live_refresh: string | null
  months: Record<string, Record<string, TtafSite>>
}
export async function fetchTtafReport(): Promise<TtafReport> {
  return (await dashApi('/api/ttaf_report', 'GET')) as TtafReport
}

// ---------- Details (Interior Services / attach rate) ----------
//
// Powers the standalone Details page, mirroring the dashboard's "Details" tab.
// Attach rate = (hustles + intro MVP + mighty MVP sales) / cars washed. Teams
// and per-site rollups each carry a live "today" figure and a month-to-date one;
// the daily breakdown is a separate per-site + month query.
export type InteriorDailyRow = {
  date: string
  cars: number
  hustles: number
  intro_mvp: number
  mighty_mvp: number
  conv: number
  run_pct: number
  extras: number
}
export type InteriorTeam = {
  team: string
  sites: number[]
  today_cars: number; today_conv: number; today_hustles: number
  today_intro_mvp: number; today_mighty_mvp: number; today_pct: number; today_extras: number
  mtd_cars: number; mtd_conv: number; mtd_hustles: number
  mtd_intro_mvp: number; mtd_mighty_mvp: number; mtd_pct: number; mtd_extras: number
}
export type InteriorSiteRollup = {
  site_number: number
  site_name: string
  team: string | null
  yesterday_pct: number | null
  today_cars: number; today_conv: number; today_hustles: number
  today_intro_mvp: number; today_mighty_mvp: number; today_pct: number; today_extras: number
  mtd_cars: number; mtd_conv: number; mtd_hustles: number
  mtd_intro_mvp: number; mtd_mighty_mvp: number; mtd_pct: number; mtd_extras: number
}
export type InteriorServicesReport = {
  generated_at: string
  window: { start: string; end: string }
  commentary: string[]
  teams: InteriorTeam[]
  site_rollup: InteriorSiteRollup[]
  site_daily: Record<string, InteriorDailyRow[]>
}
export async function fetchInteriorServicesReport(): Promise<InteriorServicesReport> {
  return (await dashApi('/api/interior_services_report', 'GET')) as InteriorServicesReport
}

export type InteriorDailyBreakdown = {
  site_number: number | string
  year: number
  month: number
  days: InteriorDailyRow[]
  totals: {
    cars: number; conv: number; hustles: number
    intro_mvp: number; mighty_mvp: number; pct: number; extras: number
  }
}
export async function fetchInteriorDailyBreakdown(
  site: string | number,
  year: number,
  month: number,
): Promise<InteriorDailyBreakdown> {
  const q = `?site=${encodeURIComponent(String(site))}&year=${year}&month=${month}`
  return (await dashApi(`/api/interior_daily_breakdown${q}`, 'GET')) as InteriorDailyBreakdown
}

// Earliest and latest archived dates, so the UI can show what history exists.
export async function fetchSitePerformanceHistoryBounds(): Promise<{ min: string | null; max: string | null }> {
  const [{ data: lo }, { data: hi }] = await Promise.all([
    supabase.from('site_performance_days').select('date').order('date', { ascending: true }).limit(1),
    supabase.from('site_performance_days').select('date').order('date', { ascending: false }).limit(1),
  ])
  return {
    min: (lo as { date: string }[] | null)?.[0]?.date ?? null,
    max: (hi as { date: string }[] | null)?.[0]?.date ?? null,
  }
}

// ---------- Per-site metric extraction ----------
//
// The feeds name sites inconsistently, so pull a site's headline numbers by its
// site NUMBER. Shared by the dashboard cards and region views.

function findByNumber<T>(rec: Record<string, T> | null | undefined, n: number | null): T | undefined {
  if (!rec || n == null) return undefined
  for (const [k, v] of Object.entries(rec)) if (siteNumber(k) === n) return v
  return undefined
}

export type SiteMetrics = {
  cars: number | null
  sales: number | null
  carsPerHour: number | null
  laborPct: number | null
  laborPctMtd: number | null // month-to-date labor %, used by the site scorecard
  conversion: number | null
  conversionMtd: number | null // month-to-date conversion %, used by the site scorecard
  churn: number | null
  churnCc: number | null
  rechargeMtd: number | null
  plansSold: number | null
}

export function siteMetrics(feed: SitePerformanceFeed | null, n: number | null): SiteMetrics {
  const days = findByNumber<SiteDay[]>(feed?.report?.sites, n)
  const day = days && days.length ? days[days.length - 1] : undefined
  const msaRow = feed?.msa?.rows?.find((r) => siteNumber(r.site) === n)
  // Site-level conversion (Rinsed) is the site's own rate, independent of which
  // salespeople are on the roster; the MSA feed is only a per-rep fallback.
  const rinsed = findByNumber<RinsedSite>(feed?.rinsed?.sites, n)
  const churn = findByNumber(feed?.churn?.sites, n)
  // Plans sold today = the sum of every plan tier's today count for the site.
  const plan = findByNumber<PlanSite>(feed?.plan_breakdown?.sites, n)
  const plansSold = plan?.today ? Object.values(plan.today).reduce((a, b) => a + (Number(b) || 0), 0) : null
  // Month-to-date labor % = sum(labor cost) / sum(sales) over this month's days.
  const monthPrefix = (day?.date ?? '').slice(0, 7)
  const monthDays = monthPrefix ? (days ?? []).filter((d) => String(d.date ?? '').startsWith(monthPrefix)) : []
  const laborSum = monthDays.reduce((a, d) => a + (Number(d.labor_cost) || 0), 0)
  const salesSum = monthDays.reduce((a, d) => a + (Number(d.sales) || 0), 0)
  const laborPctMtd = salesSum > 0 ? Math.round((laborSum / salesSum) * 1000) / 10 : null
  return {
    cars: day?.cars ?? null,
    sales: day?.sales ?? msaRow?.today_sales ?? null,
    carsPerHour: day?.cars_per_hour ?? null,
    laborPct: day?.labor_pct ?? null,
    laborPctMtd,
    conversion: rinsed?.live_conversion_pct ?? msaRow?.today_conversion_pct ?? null,
    conversionMtd: rinsed?.avg_to_date ?? msaRow?.mtd_conversion_pct ?? null,
    churn: churn?.voluntary_churn_pct ?? null,
    churnCc: churn?.cc_churn_pct ?? null,
    rechargeMtd: findByNumber<number>(feed?.recharge_revenue?.mtd_by_site, n) ?? null,
    plansSold,
  }
}

// ---------- Region mapping ----------
//
// The dashboard names sites inconsistently across feeds ("MightyWash 001",
// "Mighty Wash #1", "MightyWash 017"), so every mapping keys off the site
// NUMBER pulled from the name. The number-to-region table is derived from the
// account's saved regions when it has them (resolving each region's location ids
// to a site number via the loaded locations), and falls back to the built-in
// DEFAULT_REGIONS otherwise, so sites always group even before regions are saved.

export const OTHER_REGION = 'Other'
// HQ is a central-billing/e-commerce sales line (no cars/labor, no site number).
// It rolls into the company sales total but shows as its own standalone group.
export const HQ_REGION = 'HQ'

// First run of digits in a name: "MightyWash 001" -> 1, "Mighty Wash #24" -> 24.
export function siteNumber(name: string): number | null {
  const m = name.match(/(\d+)/)
  return m ? parseInt(m[1], 10) : null
}

export type RegionIndex = { order: string[]; regionForNumber: (n: number | null) => string }

export function buildRegionIndex(
  locations: { id: string; name: string }[],
  savedRegions?: RegionDef[] | null,
): RegionIndex {
  const saved = resolveRegions(savedRegions)
  const byNumber = new Map<number, string>()
  const order: string[] = []

  if (saved.length) {
    const numberByLocId = new Map<string, number>()
    for (const l of locations) {
      const n = siteNumber(l.name)
      if (n !== null) numberByLocId.set(l.id, n)
    }
    for (const r of saved) {
      order.push(r.name)
      for (const id of r.siteIds) {
        const n = numberByLocId.get(id)
        if (n !== null && n !== undefined) byNumber.set(n, r.name)
      }
    }
  } else {
    for (const r of DEFAULT_REGIONS) {
      order.push(r.name)
      for (const s of r.sites) {
        const n = siteNumber(s)
        if (n !== null) byNumber.set(n, r.name)
      }
    }
  }
  order.push(HQ_REGION)
  order.push(OTHER_REGION)

  return {
    order,
    regionForNumber: (n) => (n !== null && byNumber.has(n) ? byNumber.get(n)! : OTHER_REGION),
  }
}

// Group any list of dashboard site entities into region order, dropping empty
// regions. `nameOf` extracts the site name from each entity.
export function groupByRegion<T>(
  items: T[],
  nameOf: (item: T) => string,
  index: RegionIndex,
): { region: string; items: T[] }[] {
  const buckets = new Map<string, T[]>()
  for (const item of items) {
    const name = nameOf(item)
    const region = name === HQ_REGION ? HQ_REGION : index.regionForNumber(siteNumber(name))
    const list = buckets.get(region) ?? []
    list.push(item)
    buckets.set(region, list)
  }
  // Within each region, list sites in numerical order (unnumbered sites last).
  const bySiteNumber = (a: T, b: T) => {
    const na = siteNumber(nameOf(a))
    const nb = siteNumber(nameOf(b))
    if (na == null && nb == null) return 0
    if (na == null) return 1
    if (nb == null) return -1
    return na - nb
  }
  return index.order
    .filter((r) => buckets.has(r))
    .map((region) => ({ region, items: buckets.get(region)!.slice().sort(bySiteNumber) }))
}
