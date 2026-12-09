// Mighty Wash labor plan for one site and a span of days: forecast, staffing
// requirement, Operator schedule and iSolved actuals. Shared by labor-plan (the
// Staffing guide and Operator AI) and suggest-schedule (AI suggest on the Schedule
// page). Rules in staffing.ts; tables in migrations 0279-0281.

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import {
  addDays, allotment, badWeather, cplh, dayCoverage, dayScheduleWarnings, FAMILY_LABEL, fmt12, gmWeekWarnings, headcountBySlot,
  holidayName, intervalHours, isoWeekday, MARKET_LABEL, oneHourPeaks, SLOT_MIN, toHHMM, toMin, WEATHER_LABEL,
  weatherFactors, WEEKDAY, weekdayProfile, workingIntervals,
  type Family, type HistDay, type Interval, type Market, type PlannedShift, type SiteRules, type Slot, type WeatherKind,
} from './staffing.ts'

export const MW_ACCOUNT = '54f3e299-1f61-4ed2-9921-3d02160b72e6'
export const HISTORY_START = '2026-01-01' // site_hourly_cars starts here
export const BASELINE_DAYS = 90
export const MAX_DAYS = 14
export const NM_SITES = new Set([16, 17, 18, 19, 20, 21, 23, 26]) // Mountain time
export const siteZone = (n: number) => (NM_SITES.has(n) ? 'America/Denver' : 'America/Chicago')
export const GM_ROLE = /\b(gm|general manager)\b/i

// Today's date and the minutes since midnight in a zone.
export function zoneNow(zone: string): { date: string; min: number } {
  const p: Record<string, string> = {}
  for (const part of new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date())) p[part.type] = part.value
  return { date: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) }
}
export const r1 = (n: number) => Math.round(n * 10) / 10
export const sum = (xs: number[]) => xs.reduce((s, v) => s + v, 0)
export const siteLabel = (n: number) => 'MW' + String(n).padStart(2, '0')
const hhmm = (t: string | null) => (t ? t.slice(0, 5) : null)
export const later = (a: string, b: string) => (a > b ? a : b)

// ---- site rules -------------------------------------------------------------------

export type ConfigRow = Record<string, unknown> & { id: string; site_number: number; effective_from: string; created_at: string }
export function toRules(c: ConfigRow): SiteRules {
  const n = (v: unknown) => (v == null ? null : Number(v))
  return {
    site_number: c.site_number,
    family: c.family as Family,
    original_class: (c.original_class as string) ?? null,
    market: c.market as Market,
    first_open: hhmm(c.first_open as string)!,
    last_close: hhmm(c.last_close as string)!,
    weekday_open: hhmm(c.weekday_open as string)!,
    weekday_close: hhmm(c.weekday_close as string)!,
    sunday_open: hhmm(c.sunday_open as string)!,
    sunday_close: hhmm(c.sunday_close as string)!,
    sunday_prep_minutes: Number(c.sunday_prep_minutes),
    opening_min: Number(c.opening_min),
    third_at: hhmm(c.third_at as string | null),
    core_from: hhmm(c.core_from as string)!,
    core_until: hhmm(c.core_until as string | null),
    core_min: Number(c.core_min),
    closing_min: Number(c.closing_min),
    sunday_min: n(c.sunday_min),
    extra_trigger: n(c.extra_trigger),
    second_prep_trigger: n(c.second_prep_trigger),
    cars_per_person: n(c.cars_per_person),
    max_people: Number(c.max_people),
    gm_weekly_target: Number(c.gm_weekly_target),
    flags: (c.flags as string[]) ?? [],
    notes: (c.notes as string) ?? '',
    effective_from: c.effective_from,
    approved_by: (c.approved_by as string) ?? null,
  }
}
// The version in force on a date: the latest effective on or before it (newest
// entry wins a tie); before the first version, the first version.
export function rulesOn(versions: ConfigRow[], date: string): ConfigRow | null {
  if (!versions.length) return null
  const sorted = [...versions].sort((a, b) => b.effective_from.localeCompare(a.effective_from) || b.created_at.localeCompare(a.created_at))
  return sorted.find((v) => v.effective_from <= date) ?? sorted[sorted.length - 1]
}

// ---- history ----------------------------------------------------------------------

type WeatherRow = { date: string; weather_code: number | null; conditions: string | null; temp_max: number | null; temp_min: number | null; precip_in: number | null }
type Closure = { date: string; site_number: number | null; reason: string }

export type SiteData = {
  versions: ConfigRow[]
  hourly: Map<string, Record<number, number>> // date -> hour -> cars
  weather: Map<string, WeatherRow>
  closures: Map<string, string>
}

export async function loadSite(svc: SupabaseClient, site: number, from: string, to: string, weatherTo: string): Promise<SiteData> {
  const [cfg, loc, cls, hrs] = await Promise.all([
    svc.from('labor_site_config').select('*').eq('account_id', MW_ACCOUNT).eq('site_number', site),
    svc.from('locations').select('id').eq('account_id', MW_ACCOUNT).eq('name', siteLabel(site)).maybeSingle(),
    svc.from('labor_closures').select('date, site_number, reason').eq('account_id', MW_ACCOUNT).gte('date', from).lte('date', weatherTo)
      .or(`site_number.is.null,site_number.eq.${site}`),
    svc.rpc('labor_hourly_days', { p_account: MW_ACCOUNT, p_site: site, p_from: from, p_to: to }),
  ])
  if (cfg.error) throw new Error('site rules: ' + cfg.error.message)
  if (hrs.error) throw new Error('hourly cars: ' + hrs.error.message)
  const hourly = new Map<string, Record<number, number>>()
  for (const row of (hrs.data ?? []) as { date: string; hours: Record<string, number> }[]) {
    const h: Record<number, number> = {}
    for (const [k, v] of Object.entries(row.hours ?? {})) h[Number(k)] = Number(v)
    hourly.set(row.date, h)
  }
  const weather = new Map<string, WeatherRow>()
  const locId = (loc.data as { id: string } | null)?.id
  if (locId) {
    const { data } = await svc.from('weather_days').select('date, weather_code, conditions, temp_max, temp_min, precip_in')
      .eq('location_id', locId).gte('date', from).lte('date', weatherTo).order('date')
    for (const w of (data ?? []) as WeatherRow[]) {
      weather.set(w.date, { ...w, temp_max: w.temp_max == null ? null : Number(w.temp_max), temp_min: w.temp_min == null ? null : Number(w.temp_min), precip_in: w.precip_in == null ? null : Number(w.precip_in) })
    }
  }
  const closures = new Map<string, string>()
  for (const c of (cls.data ?? []) as Closure[]) {
    // A site's own entry beats an all-sites one.
    if (c.site_number === site || !closures.has(c.date)) closures.set(c.date, c.reason)
  }
  return { versions: (cfg.data ?? []) as ConfigRow[], hourly, weather, closures }
}

// Complete past days as the baseline sees them (today is partial, so never in).
export function histDays(d: SiteData, before: string): HistDay[] {
  const out: HistDay[] = []
  for (const [date, hours] of d.hourly) {
    if (date >= before) continue
    const kind = badWeather(d.weather.get(date))
    const prevKind = badWeather(d.weather.get(addDays(date, -1)))
    out.push({ date, hours, weather: kind, postRain: !kind && (prevKind === 'rain' || prevKind === 'snow'), closed: d.closures.has(date) })
  }
  return out.sort((a, b) => a.date.localeCompare(b.date))
}

// ---- one day's plan ---------------------------------------------------------------

type ActualRow = { date: string; hours: number; gm_hours: number; pto: number; people: number; headcount: Record<string, number>; open_punches: number; synced_at: string }

export type DayPlan = {
  date: string
  weekday: string
  status: 'past' | 'today' | 'future'
  closed: string | null
  holiday: string | null
  modeled: boolean
  rules_id: string | null
  forecast: {
    cars: number | null // normal-weather baseline
    low: number | null // 25th percentile day
    upside: number | null // 75th percentile day
    sample_days: number
    excluded: { holiday: number; weather: number; postRain: number; closed: number }
    hourly: number[] | null // 24 values, site local
    hourly_upside: number[] | null
  }
  weather: {
    source: 'forecast' | 'observed' | null
    conditions: string | null
    temp_max: number | null
    precip_in: number | null
    kind: WeatherKind | null
    factor: number | null
    samples: number
    adjusted_cars: number | null
  }
  plan: {
    slots: Slot[]
    upside: number[] // need per slot at the 75th percentile, same slots
    weather_need: number[] | null
    coverage_hours: number
    lunch_relief: number
    allotted: number
    upside_allotted: number
    weather_allotted: number | null
    peak: number
    planned_cplh: number | null
    one_hour_peaks: string[]
  }
  span: string[] // slot starts shared by the series below
  need: (number | null)[] // requirement per span slot
  scheduled: { shifts: number; people: number; net_hours: number; gross_hours: number; headcount: number[] } | null
  actual: {
    cars: number | null
    hourly: number[] | null
    partial: boolean // today, so far
    hours: number | null
    gm_hours: number | null
    pto: number | null
    people: number | null
    headcount: number[] | null
    open_punches: number
    cplh: number | null
    synced_at: string | null
  }
  archived: { made_on: string; lead_days: number; baseline_cars: number; adjusted_cars: number | null; allotted_hours: number | null } | null
  notes: string[]
  warnings: string[]
}

function slotSpan(slots: Slot[], extra: Interval[][]): string[] {
  let from = slots.length ? toMin(slots[0].start) : 7 * 60
  let to = slots.length ? toMin(slots[slots.length - 1].start) + SLOT_MIN : 20 * 60 + 30
  for (const ivs of extra) for (const iv of ivs) {
    from = Math.min(from, Math.floor(iv.from / SLOT_MIN) * SLOT_MIN)
    if (iv.to != null) to = Math.max(to, Math.ceil(iv.to / SLOT_MIN) * SLOT_MIN)
  }
  from = Math.max(from, 4 * 60)
  to = Math.min(to, 24 * 60)
  const out: string[] = []
  for (let t = from; t < to; t += SLOT_MIN) out.push(toHHMM(t))
  return out
}

export function planDay(
  site: number, date: string, today: string, d: SiteData, hist: HistDay[], factors: ReturnType<typeof weatherFactors>,
  actualRow: ActualRow | null, shifts: PlannedShift[], archived: DayPlan['archived'],
): DayPlan {
  const status: DayPlan['status'] = date < today ? 'past' : date === today ? 'today' : 'future'
  const cfg = rulesOn(d.versions, date)
  const rules = cfg ? toRules(cfg) : null
  const wd = isoWeekday(date)
  const notes: string[] = []
  const closed = d.closures.get(date) ?? null
  const holiday = holidayName(date)
  const modeled = !!rules && rules.family !== 'exclude'

  // Baseline as of the day (or today, for days ahead): the 90 days before it.
  const asOf = date < today ? date : today
  const windowFrom = addDays(asOf, -BASELINE_DAYS)
  const prof = weekdayProfile(hist.filter((h) => h.date >= windowFrom && h.date < asOf), wd)
  const have = prof.days > 0
  const sumH = (xs: number[]) => Math.round(sum(xs))

  const w = d.weather.get(date) ?? null
  const kind = badWeather(w)
  const f = kind ? factors[kind] : null
  const factor = f?.factor ?? null
  const carsAt = (h: number) => (have ? prof.mean[h] : null)

  const slots = rules ? dayCoverage(rules, wd, carsAt, !!closed) : []
  const upSlots = rules && have ? dayCoverage(rules, wd, (h) => prof.p75[h], !!closed) : slots
  const wSlots = rules && have && factor != null ? dayCoverage(rules, wd, (h) => prof.mean[h] * factor, !!closed) : null
  const al = allotment(slots)
  const upAl = allotment(upSlots)
  const wAl = wSlots ? allotment(wSlots) : null
  const forecastCars = closed ? 0 : have ? sumH(prof.mean) : null

  // Schedule and actual headcount on the same slots as the requirement.
  const work = workingIntervals(shifts)
  const actualHead = actualRow ? actualRow.headcount : null
  const actualIvs: Interval[][] = actualHead
    ? [Object.keys(actualHead).map((k) => ({ from: toMin(k), to: toMin(k) + SLOT_MIN }))]
    : []
  const span = slotSpan(slots, [...work.values(), ...actualIvs])
  const needBy = new Map(slots.map((s) => [s.start, s.need]))
  const need = span.map((s) => needBy.get(s) ?? (slots.length ? 0 : null))
  const schedHead = shifts.length ? headcountBySlot([...work.values()], span) : null

  if (!rules) notes.push(`${siteLabel(site)} has no site rules yet.`)
  else if (rules.family === 'exclude') notes.push(`${siteLabel(site)} is not modeled in the handoff (${rules.notes || 'excluded'}).`)
  if (closed) notes.push(`Closed: ${closed}.`)
  if (holiday && !closed) notes.push(`${holiday}: no holiday factor is approved yet, so this is an ordinary ${WEEKDAY[wd]} baseline. Plan it by hand.`)
  if (modeled && !closed && !have) notes.push(`No usable ${WEEKDAY[wd]}s in the 90 days before ${asOf}: minimum coverage only.`)
  else if (modeled && !closed && prof.days < 6) notes.push(`Only ${prof.days} usable ${WEEKDAY[wd]}${prof.days === 1 ? '' : 's'} behind this forecast.`)
  if (kind && !closed) {
    const label = WEATHER_LABEL[kind]
    const what = status === 'future' ? 'forecast' : 'day'
    if (factor != null) notes.push(`${label} ${what}: this site's past ${kind} days ran ${Math.round(factor * 100)}% of normal (${f!.samples} days). Provisional: weather weights aren't approved, so the requirement stays on the normal baseline.`)
    else notes.push(`${label} ${what}: too few past ${kind} days at this site (${f?.samples ?? 0}) to estimate an effect.`)
  }
  if (modeled && status === 'future' && !w) notes.push('No weather forecast yet for this day.')
  const unconfirmed = [...new Set(slots.map((s) => s.unconfirmed).filter(Boolean) as string[])]
  if (unconfirmed.length) notes.push(unconfirmed[0].charAt(0).toUpperCase() + unconfirmed[0].slice(1) + '.')
  const peaks = oneHourPeaks(slots)
  for (const p of peaks) notes.push(`The requirement steps up for one hour at ${fmt12(toMin(p))}: cover it with a longer relief or an extended shift, not a one-hour shift.`)

  const warnings = rules && modeled && schedHead ? dayScheduleWarnings(rules, date, shifts, slots, span, schedHead) : []

  const actualHourly = d.hourly.get(date) ?? null
  const actualCars = actualHourly ? sumH(Object.values(actualHourly)) : null
  const actualHead2 = actualHead ? span.map((s) => Number(actualHead[s] ?? 0)) : null
  const netHours = sum([...work.values()].map(intervalHours))
  const gross = shifts.filter((s) => !s.lunch).reduce((acc, s) => {
    const a = toMin(s.start)
    let b = toMin(s.end)
    if (b <= a) b += 1440
    return acc + (b - a) / 60
  }, 0)

  return {
    date,
    weekday: WEEKDAY[wd],
    status,
    closed,
    holiday,
    modeled,
    rules_id: cfg?.id ?? null,
    forecast: {
      cars: forecastCars,
      low: closed ? 0 : have ? prof.daily.p25 : null,
      upside: closed ? 0 : have ? prof.daily.p75 : null,
      sample_days: prof.days,
      excluded: prof.excluded,
      hourly: have && !closed ? prof.mean : null,
      hourly_upside: have && !closed ? prof.p75 : null,
    },
    weather: {
      source: w ? (status === 'future' ? 'forecast' : 'observed') : null,
      conditions: w?.conditions ?? null,
      temp_max: w?.temp_max ?? null,
      precip_in: w?.precip_in ?? null,
      kind,
      factor,
      samples: f?.samples ?? 0,
      adjusted_cars: forecastCars != null && factor != null ? Math.round(forecastCars * factor) : null,
    },
    plan: {
      slots,
      upside: slots.map((s) => upSlots.find((u) => u.start === s.start)?.need ?? s.need),
      weather_need: wSlots ? slots.map((s) => wSlots.find((u) => u.start === s.start)?.need ?? s.need) : null,
      coverage_hours: al.coverageHours,
      lunch_relief: al.lunchRelief,
      allotted: al.allotted,
      upside_allotted: upAl.allotted,
      weather_allotted: wAl?.allotted ?? null,
      peak: al.peak,
      planned_cplh: cplh(forecastCars, al.allotted),
      one_hour_peaks: peaks,
    },
    span,
    need,
    scheduled: schedHead
      ? { shifts: shifts.filter((s) => !s.lunch).length, people: work.size, net_hours: r1(netHours), gross_hours: r1(gross), headcount: schedHead }
      : null,
    actual: {
      cars: status === 'future' ? null : actualCars,
      hourly: status === 'future' || !actualHourly ? null : Array.from({ length: 24 }, (_, h) => actualHourly[h] ?? 0),
      partial: status === 'today',
      hours: actualRow ? Number(actualRow.hours) : null,
      gm_hours: actualRow ? Number(actualRow.gm_hours) : null,
      pto: actualRow ? Number(actualRow.pto) : null,
      people: actualRow ? actualRow.people : null,
      headcount: actualHead2,
      open_punches: actualRow?.open_punches ?? 0,
      cplh: actualRow && actualCars != null ? cplh(actualCars, Number(actualRow.hours)) : null,
      synced_at: actualRow?.synced_at ?? null,
    },
    archived,
    notes,
    warnings,
  }
}

// ---- the schedule on Operator's Schedule page ---------------------------------------

export async function loadShifts(svc: SupabaseClient, site: number, start: string, end: string): Promise<PlannedShift[]> {
  const { data: loc } = await svc.from('locations').select('id').eq('account_id', MW_ACCOUNT).eq('name', siteLabel(site)).maybeSingle()
  const locId = (loc as { id: string } | null)?.id
  if (!locId) return []
  const { data: scheds } = await svc.from('schedules').select('id').eq('location_id', locId)
    .gte('week_start_date', addDays(start, -6)).lte('week_start_date', end)
  const ids = ((scheds ?? []) as { id: string }[]).map((s) => s.id)
  if (!ids.length) return []
  const { data: rows } = await svc.from('shifts').select('employee_id, date, start_time, end_time, role_label')
    .in('schedule_id', ids).gte('date', start).lte('date', end)
  const list = (rows ?? []) as { employee_id: string; date: string; start_time: string; end_time: string; role_label: string | null }[]
  const empIds = [...new Set(list.map((r) => r.employee_id))]
  const roles = new Map<string, string>()
  if (empIds.length) {
    const { data: emps } = await svc.from('employees').select('id, job_role').in('id', empIds)
    for (const e of (emps ?? []) as { id: string; job_role: string | null }[]) roles.set(e.id, e.job_role ?? '')
  }
  return list.map((r) => {
    const lunch = (r.role_label ?? '').trim().toLowerCase() === 'lunch'
    return {
      person: r.employee_id,
      date: r.date,
      start: r.start_time.slice(0, 5),
      end: r.end_time.slice(0, 5),
      role: r.role_label,
      lunch,
      gm: GM_ROLE.test(r.role_label ?? '') || GM_ROLE.test(roles.get(r.employee_id) ?? ''),
    }
  })
}

// ---- actions --------------------------------------------------------------------------

export async function buildPlan(svc: SupabaseClient, site: number, start: string, end: string) {
  const zone = siteZone(site)
  const today = zoneNow(zone).date
  const histFrom = later(HISTORY_START, addDays(start < today ? start : today, -365))
  const histTo = end < today ? end : today
  const d = await loadSite(svc, site, histFrom, histTo, end)
  const hist = histDays(d, today)
  const factors = weatherFactors(hist)

  const [act, shifts, arch] = await Promise.all([
    svc.from('labor_actuals').select('date, hours, gm_hours, pto, people, headcount, open_punches, synced_at')
      .eq('account_id', MW_ACCOUNT).eq('site_number', site).gte('date', start).lte('date', end),
    loadShifts(svc, site, start, end),
    svc.from('labor_forecasts').select('date, made_on, lead_days, baseline_cars, adjusted_cars, allotted_hours')
      .eq('account_id', MW_ACCOUNT).eq('site_number', site).gte('date', start).lte('date', end).order('made_on'),
  ])
  const actuals = new Map(((act.data ?? []) as ActualRow[]).map((a) => [a.date, a]))
  // The first forecast made for each day: what accuracy is measured against.
  const firstForecast = new Map<string, DayPlan['archived']>()
  for (const a of (arch.data ?? []) as { date: string; made_on: string; lead_days: number; baseline_cars: number; adjusted_cars: number | null; allotted_hours: number | null }[]) {
    if (!firstForecast.has(a.date)) firstForecast.set(a.date, { made_on: a.made_on, lead_days: a.lead_days, baseline_cars: Number(a.baseline_cars), adjusted_cars: a.adjusted_cars == null ? null : Number(a.adjusted_cars), allotted_hours: a.allotted_hours == null ? null : Number(a.allotted_hours) })
  }

  const days: DayPlan[] = []
  for (let dt = start; dt <= end; dt = addDays(dt, 1)) {
    days.push(planDay(site, dt, today, d, hist, factors, actuals.get(dt) ?? null, shifts.filter((s) => s.date === dt), firstForecast.get(dt) ?? null))
  }

  const cfg = rulesOn(d.versions, start < today ? today : start)
  const rules = cfg ? toRules(cfg) : null
  const weekWarnings = rules ? gmWeekWarnings(rules, shifts) : []

  // Week totals: CPLH is a ratio of sums, and comparisons use matched days only.
  const fc = days.filter((x) => x.forecast.cars != null)
  const matched = days.filter((x) => x.status === 'past' && x.forecast.cars != null && x.actual.cars != null)
  const matchedHours = days.filter((x) => x.status === 'past' && x.actual.hours != null && x.actual.cars != null)
  const schedDays = days.filter((x) => x.scheduled)
  const missing = {
    forecast: days.filter((x) => x.modeled && x.forecast.cars == null && !x.closed).map((x) => x.date),
    actual_cars: days.filter((x) => x.status === 'past' && x.actual.cars == null && !x.closed).map((x) => x.date),
    actual_hours: days.filter((x) => x.status === 'past' && x.actual.hours == null && !x.closed).map((x) => x.date),
  }
  const totals = {
    forecast_cars: fc.length ? sum(fc.map((x) => x.forecast.cars!)) : null,
    allotted_hours: r1(sum(days.map((x) => x.plan.allotted))),
    planned_cplh: fc.length ? cplh(sum(fc.map((x) => x.forecast.cars!)), sum(fc.map((x) => x.plan.allotted))) : null,
    scheduled_net_hours: schedDays.length ? r1(sum(schedDays.map((x) => x.scheduled!.net_hours))) : null,
    scheduled_gross_hours: schedDays.length ? r1(sum(schedDays.map((x) => x.scheduled!.gross_hours))) : null,
    matched_days: matched.length,
    matched_forecast_cars: matched.length ? sum(matched.map((x) => x.forecast.cars!)) : null,
    actual_cars: matched.length ? sum(matched.map((x) => x.actual.cars!)) : null,
    car_variance: matched.length ? sum(matched.map((x) => x.actual.cars! - x.forecast.cars!)) : null,
    hours_days: matchedHours.length,
    actual_hours: matchedHours.length ? r1(sum(matchedHours.map((x) => x.actual.hours!))) : null,
    actual_gm_hours: matchedHours.length ? r1(sum(matchedHours.map((x) => x.actual.gm_hours ?? 0))) : null,
    hours_allotted_on_those_days: matchedHours.length ? r1(sum(matchedHours.map((x) => x.plan.allotted))) : null,
    hour_variance: matchedHours.length ? r1(sum(matchedHours.map((x) => x.actual.hours! - x.plan.allotted))) : null,
    actual_cplh: matchedHours.length ? cplh(sum(matchedHours.map((x) => x.actual.cars!)), sum(matchedHours.map((x) => x.actual.hours!))) : null,
    missing,
  }

  return {
    site,
    label: siteLabel(site),
    zone,
    today,
    rules: rules && {
      ...rules,
      id: cfg!.id,
      family_label: FAMILY_LABEL[rules.family],
      market_label: MARKET_LABEL[rules.market],
      old_rm: { min: cfg!.old_rm_min ?? null, avg: cfg!.old_rm_avg ?? null, max: cfg!.old_rm_max ?? null },
    },
    weather_factors: factors,
    days,
    totals,
    week_warnings: weekWarnings,
    sources: {
      cars: 'Operator hourly car counts (SiteWatch + FlexWash, test cars left out).',
      actual_hours: 'iSolved, GM included, copied hourly into labor_actuals.',
      schedule: "Operator's Schedule page (iSolved schedules aren't connected).",
    },
  }
}