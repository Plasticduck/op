import { supabase } from '@/lib/supabase'
import { fnErrorMessage } from '@/lib/fnError'

// iSolved payroll/labor. Timecard hours for a date range, rolled up by site,
// pay type, and employee. The credentials live server-side in the isolved-labor
// edge function, which is restricted to a single admin.
// onClock = people clocked in at the site right now (only when the range includes today).
export type LaborSite = { code: string; site: string; totalHours: number; cost: number; byPayType: Record<string, number>; employees: number; onClock?: number; uncostedHours?: number }
export type LaborEmployee = { employeeNumber: string; name: string; payType: string; rate: number; rated: boolean; totalHours: number; cost: number; byPayType: Record<string, number>; sites: string[]; payHidden?: boolean }
// Which salaried staff a labor query includes:
//   - 'exclude-corporate': hourly + salaried except Corporate salaried (Labor Data;
//                          a Regional Manager also never gets anyone whose home is Corporate)
//   - 'none':              hourly only, no salaried (Labor Data, salaried hidden)
//   - 'only':              salaried only, all sites incl. Corporate (Salaried Labor)
export type SalariedScope = 'exclude-corporate' | 'none' | 'only'

export type LaborResponse = {
  range: { startDate: string; endDate: string }
  includesToday?: boolean
  payTypes: string[]
  sites: LaborSite[]
  employees: LaborEmployee[]
  salariedScope?: SalariedScope
  // Regions an admin can pick from; what's in view (locked = an RM's own region).
  regions?: string[]
  region?: { names: string[]; locked: boolean }
  // A Regional Manager with salaried shown: salaried hours are in, their pay is
  // not (rate and cost come back 0), so cost covers hourly staff only.
  salaryPayHidden?: boolean
  // A site's manager: 'site' = pay of hourly people based at their site only, 'none' =
  // nobody's (the login covers several sites). Hidden pay is out of every cost, and
  // uncostedHours is the hourly time that leaves without a cost.
  payView?: 'site' | 'none'
  totals: { totalHours: number; totalCost: number; byPayType: Record<string, number>; employees: number; sites: number; unratedEmployees: number; unratedHours: number; onClock?: number; uncostedHours?: number }
  assumptions?: { otMultiplier: number; salariedBasis: string; note: string }
  error?: string
  message?: string
}

// region (admins only): limit the report to one region's sites. Regional
// Managers are always limited to their own region by the server.
export const isolvedLabor = (startDate: string, endDate: string, salariedScope: SalariedScope = 'exclude-corporate', region?: string | null) =>
  supabase.functions.invoke<LaborResponse>('isolved-labor', { body: { startDate, endDate, salariedScope, ...(region ? { region } : {}) } })

// Real-time labor: who is clocked in now, by site, with current pay-week hours
// (the pay week runs Monday -> Sunday). Served by the isolved-live function.
export type LiveSiteEmployee = {
  employeeNumber: string
  name: string
  salaried: boolean
  onClock: boolean
  clockInAt: string | null // naive Central ISO of the open punch
  clockInTime: string | null // e.g. "10:58 AM"
  elapsedHours: number
  siteDayHours: number
  siteDayCost: number
  siteWeekHours: number
  siteWeekCost: number
  siteWeekPTO: number
  siteDayPTO: number
  totalWeekHours: number
  payHidden?: boolean
}
export type LiveSite = {
  site: string
  clockedIn: number
  weekHours: number
  weekCost: number
  weekCostSalary: number
  weekCostHourly: number
  weekPTO: number
  employeeCount: number
  employees: LiveSiteEmployee[]
}
export type LiveResponse = {
  ok: boolean
  generatedAt: string
  central: { now: string; today: string; weekStart: string; weekLabel: string }
  totals: { clockedIn: number; weekHours: number; weekCost: number; weekCostSalary: number; weekCostHourly: number; weekPTO: number; employees: number; sites: number }
  sites: LiveSite[]
  // Only for a site's manager: the sites they get, and whose pay (see LaborResponse).
  scope?: { sites: string[]; payView: 'site' | 'none' }
  error?: string
  message?: string
}

export const isolvedLive = () => supabase.functions.invoke<LiveResponse>('isolved-live', { body: {} })

// iSolved worked hours per employee over a date range (Tips NEW). Company-wide
// by default (pass excludeSites to drop e.g. New Mexico staff), or one site.
export type TipsHoursEmployee = { number: string; name: string; hours: number; site?: string }
export type TipsHoursResponse = {
  ok?: boolean
  scope?: string
  excludedSites?: string[]
  employees?: TipsHoursEmployee[]
  totalHours?: number
  days?: number
  salariedExcluded?: number
  excludedEmployees?: number
  rosterError?: string | null
  error?: string
  message?: string
}
export const tipsHours = (
  start: string,
  end: string,
  opts: { site?: string; excludeSites?: Array<string | number> } = {},
) => supabase.functions.invoke<TipsHoursResponse>('tips-hours', { body: { start, end, ...opts } })

// Tips Import: iSolved hours, wage and labor cost, one line per hourly employee per
// site. Wages, so the edge function only answers Kevan or someone granted the page.
export type TipReportEmployee = {
  site: string // MW15, Corporate, Spotless or Unassigned
  employeeId: string | null // iSolved Employee ID as text, leading zeros kept
  name: string
  wage: number | null
  hours: number
  overtimeHours: number
  laborCost: number | null
}
export async function tipReportEmployees(start: string, end: string): Promise<TipReportEmployee[]> {
  const { data, error } = await supabase.functions.invoke<{ employees: TipReportEmployee[] }>('tip-report', { body: { start, end } })
  if (error || !data) throw new Error(await fnErrorMessage(error, null, 'iSolved did not answer. Try again in a minute.'))
  return data.employees
}

// Sync the active iSolved roster into the `employees` table so staff show up as
// schedulable labor at their site (no manual profiles). Mighty Wash only; the
// edge function is gated to MW owners/managers. Returns per-run counts.
export type RosterSyncResponse = {
  ok?: boolean
  synced?: number
  active_roster?: number
  deactivated?: number
  skipped?: { corporate: number; unassigned: number; unmapped: number; noName: number }
  synced_at?: string
  error?: string
  message?: string
}
export const isolvedRosterSync = () =>
  supabase.functions.invoke<RosterSyncResponse>('isolved-roster-sync', { body: {} })
