import { supabase } from '@/lib/supabase'
import { getCompany, updateCompany } from '@/lib/queries/companySettings'

// Dashboard - NEW (features/commandcenter): the database side. The live Site
// Performance feed (conversion, churn, labor hours, unpaired punches) comes from
// fetchSitePerformance in sitePerformance.ts; this module adds daily cars and
// retail cars (site_daily_metrics), the FP&A forecast, site formats and open
// work orders. The forecast is readable only by fpa_readers (RLS).

const PAGE = 1000

export type DailyCars = { site: number; date: string; cars: number; retail: number | null }

// Cars as Site Performance counts them (DRB minus test cars, plus FlexWash) and
// FlexWash retail (single) washes, per site and day. Paged: a month of every
// site is past PostgREST's 1,000-row cap.
export async function fetchDailyCars(start: string, end: string): Promise<DailyCars[]> {
  const out: DailyCars[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('site_daily_metrics')
      .select('site_number, date, drb_cars, drb_test_cars, flex_cars, flex_retail_cars')
      .gte('date', start)
      .lte('date', end)
      .order('date')
      .order('site_number')
      .range(from, from + PAGE - 1)
    if (error) throw new Error(error.message)
    for (const r of data ?? []) {
      out.push({
        site: r.site_number,
        date: r.date,
        cars: (Number(r.drb_cars) || 0) - (Number(r.drb_test_cars) || 0) + (Number(r.flex_cars) || 0),
        retail: r.flex_retail_cars == null ? null : Number(r.flex_retail_cars),
      })
    }
    if (!data || data.length < PAGE) break
  }
  return out
}

export type MonthForecast = { cars: number | null; retail: number | null }

// FP&A forecast Total Cars and Retail Cars by site number, then month (YYYY-MM).
export async function fetchCarForecast(months: string[]): Promise<Map<number, Map<string, MonthForecast>>> {
  const { data, error } = await supabase
    .from('fpa_current_forecast')
    .select('entity_key, metric, month, value')
    .in('metric', ['Total Cars', 'Retail Cars'])
    .in('month', months.map((m) => `${m}-01`))
  if (error) throw new Error(error.message)
  const out = new Map<number, Map<string, MonthForecast>>()
  for (const r of data ?? []) {
    const n = /^S(\d+)$/.exec(String(r.entity_key ?? ''))?.[1]
    if (!n || !r.month) continue
    const site = Number(n)
    const month = String(r.month).slice(0, 7)
    const bySite = out.get(site) ?? new Map<string, MonthForecast>()
    const f = bySite.get(month) ?? { cars: null, retail: null }
    if (r.metric === 'Total Cars') f.cars = r.value == null ? null : Number(r.value)
    else f.retail = r.value == null ? null : Number(r.value)
    bySite.set(month, f)
    out.set(site, bySite)
  }
  return out
}

export type FpaSite = { site: number; name: string | null; format: string | null; status: string | null }

// Each site's short name, format (Express, Flex/Interior, Lube) and status from
// the FP&A model's site list.
export async function fetchFpaSites(): Promise<FpaSite[]> {
  const { data, error } = await supabase.from('fpa_current_sites').select('site_number, name, format, status')
  if (error) throw new Error(error.message)
  return (data ?? [])
    .filter((r) => r.site_number != null)
    .map((r) => ({ site: Number(r.site_number), name: r.name, format: r.format, status: r.status }))
}

export type CcWorkOrder = {
  id: string
  number: number | null
  title: string
  status: string
  priority: string | null
  location_id: string | null
  created_at: string
  due_at: string | null
}

export const OPEN_WO_STATUSES = ['open', 'in_progress', 'on_hold']

// Every open work order, plus every one created since `sinceIso` (for the new
// per day pace), whatever its status now.
export async function fetchCcWorkOrders(sinceIso: string): Promise<CcWorkOrder[]> {
  const out: CcWorkOrder[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('work_orders')
      .select('id, number, title, status, priority, location_id, created_at, due_at')
      .or(`status.in.(${OPEN_WO_STATUSES.join(',')}),created_at.gte.${sinceIso}`)
      .order('created_at')
      .range(from, from + PAGE - 1)
    if (error) throw new Error(error.message)
    out.push(...((data ?? []) as CcWorkOrder[]))
    if (!data || data.length < PAGE) break
  }
  return out
}

// Saves the page's targets into company_settings, over a fresh copy so another
// setting saved meanwhile isn't lost.
export async function saveCommandCenterTargets(accountId: string, targets: unknown) {
  const fresh = await getCompany(accountId)
  return updateCompany(accountId, { settings: { ...fresh.settings, commandCenterTargets: targets } })
}
