// Mighty Wash labor planning: the rules from Kelly Spiller's "Labor Intelligence &
// Automated Scheduling" handoff (version 2026-12-09; docs/labor-planning/NOTES.md),
// as pure functions so labor-plan, Operator AI and the tests share one copy.
//
//   forecast   hourly cars = normal-weather weekday/hour baseline (usable days in the
//              last 90: data present, not a closure, holiday, bad-weather or post-rain
//              day; missing days are never zeros) x weather factor (observed from this
//              site's own history, shown as provisional: the handoff says weather weights
//              are not yet approved) x holiday factor (none approved: flagged) x trend (1).
//   coverage   people actively working per 30-minute slot, from the site's scheduling
//              family + market triggers + site overrides. Triggers compare the forecast
//              for that clock hour, unrounded (29.6 is not 30).
//   allotment  coverage hours + lunch relief; planned CPLH = forecast cars / allotment.
//
// Site rules come from labor_site_config (versioned, seeded from the handoff's
// section 5 register). Nothing here invents a rule the handoff marks unconfirmed:
// those stay null and surface as flags.

export type Family = 'standard_qc' | 'qc_hdwt' | 'qc_mvp' | 'non_qc_small' | 'non_qc_larger' | 'exclude'
export type Market = 'lubbock' | 'permian' | 'new_mexico' | 'central_tx' | 'panhandle' | 'big_country'

export const QC_FAMILIES = new Set<Family>(['standard_qc', 'qc_hdwt', 'qc_mvp'])

export const FAMILY_LABEL: Record<Family, string> = {
  standard_qc: 'Standard QC',
  qc_hdwt: 'QC + hand dry / wheel tire',
  qc_mvp: 'QC exterior (MVP, interiors later)',
  non_qc_small: 'Small-market non-QC',
  non_qc_larger: 'Larger non-QC',
  exclude: 'Not modeled',
}
export const MARKET_LABEL: Record<Market, string> = {
  lubbock: 'Lubbock',
  permian: 'Permian Basin',
  new_mexico: 'New Mexico',
  central_tx: 'Central Texas',
  panhandle: 'Panhandle',
  big_country: 'Big Country',
}

export type SiteRules = {
  site_number: number
  family: Family
  original_class: string | null
  market: Market
  first_open: string // earliest opener, HH:MM
  last_close: string // latest closer
  weekday_open: string // customer hours Mon-Sat
  weekday_close: string
  sunday_open: string
  sunday_close: string
  sunday_prep_minutes: number // opening work before Sunday's customer open
  opening_min: number // people at the first open
  third_at: string | null // QC: third person (weekdays)
  core_from: string // QC: dedicated MSA starts; larger non-QC: sales booth starts
  core_until: string | null // larger non-QC: sales booth ends
  core_min: number // people during service once the core is in
  closing_min: number // after customer close, to the last closer
  sunday_min: number | null // Sunday customer-hours floor (MW22: 5)
  extra_trigger: number | null // one more person at this many forecast cars/hour
  second_prep_trigger: number | null // QC: second prep (Lubbock 38, New Mexico 30); null = not confirmed
  cars_per_person: number | null // larger non-QC: people = cars / this, within the floor and cap
  max_people: number // never automatically above this
  gm_weekly_target: number
  flags: string[] // open questions the handoff says to confirm
  notes: string
  effective_from?: string
  approved_by?: string | null
}

// ---- time helpers ---------------------------------------------------------------

export const SLOT_MIN = 30
export const toMin = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + (m || 0)
}
export const toHHMM = (min: number): string =>
  String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0')
export const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400_000).toISOString().slice(0, 10)
// ISO weekday: 1 = Monday .. 7 = Sunday.
export const isoWeekday = (d: string): number => {
  const w = new Date(d + 'T00:00:00Z').getUTCDay()
  return w === 0 ? 7 : w
}
export const WEEKDAY = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

// ---- holidays and weather -------------------------------------------------------

function nthWeekday(year: number, month: number, weekday: number, n: number): string {
  // weekday: 0 = Sunday .. 6 = Saturday; n = 1.. (or -1 for the last)
  if (n > 0) {
    const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay()
    const day = 1 + ((weekday - first + 7) % 7) + (n - 1) * 7
    return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10)
  }
  const last = new Date(Date.UTC(year, month, 0))
  const back = (last.getUTCDay() - weekday + 7) % 7
  return new Date(Date.UTC(year, month - 1, last.getUTCDate() - back)).toISOString().slice(0, 10)
}
function easter(year: number): string {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}
// Days whose traffic isn't a normal weekday's. Kept out of the baseline; a forecast
// for one is flagged (no holiday factor is approved yet).
export function holidayName(date: string): string | null {
  const y = Number(date.slice(0, 4))
  const md = date.slice(5)
  if (md === '01-01') return "New Year's Day"
  if (md === '07-04') return 'Independence Day'
  if (md === '12-24') return 'Christmas Eve'
  if (md === '12-25') return 'Christmas Day'
  if (md === '12-31') return "New Year's Eve"
  if (date === easter(y)) return 'Easter'
  if (date === nthWeekday(y, 5, 1, -1)) return 'Memorial Day'
  if (date === nthWeekday(y, 9, 1, 1)) return 'Labor Day'
  if (date === nthWeekday(y, 11, 4, 4)) return 'Thanksgiving'
  if (date === addDays(nthWeekday(y, 11, 4, 4), 1)) return 'Day after Thanksgiving'
  return null
}

export type Weather = { temp_max: number | null; precip_in: number | null; weather_code: number | null }
export type WeatherKind = 'rain' | 'cold' | 'snow'
// A day that belongs in the bad-weather cohort rather than the ordinary-day profile.
export function badWeather(w: Weather | null | undefined): WeatherKind | null {
  if (!w) return null
  const code = w.weather_code ?? -1
  if ([56, 57, 66, 67, 71, 73, 75, 77, 85, 86].includes(code)) return 'snow'
  if ((w.precip_in ?? 0) >= 0.1) return 'rain'
  if (w.temp_max != null && w.temp_max < 40) return 'cold'
  return null
}
export const WEATHER_LABEL: Record<WeatherKind, string> = { rain: 'Rain', cold: 'Cold (high under 40°F)', snow: 'Snow or ice' }

// ---- baseline -------------------------------------------------------------------

export type HistDay = {
  date: string
  hours: Record<number, number> // hour (site local) -> cars; an hour not listed had none
  weather?: WeatherKind | null
  postRain?: boolean
  closed?: boolean
}
export type Profile = {
  weekday: number
  days: number // usable days behind the means
  mean: number[] // 24 hours
  p25: number[]
  p75: number[]
  daily: { mean: number; p25: number; p75: number }
  excluded: { holiday: number; weather: number; postRain: number; closed: number }
}

const total = (h: Record<number, number>) => Object.values(h).reduce((s, v) => s + v, 0)
function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0
  const pos = (sorted.length - 1) * q
  const lo = Math.floor(pos), hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}
const r1 = (n: number) => Math.round(n * 10) / 10

// The normal-weather profile for one weekday from the days given (the caller passes
// the window, e.g. the 90 days before the date being planned). Days with no data
// at all are simply absent; a day present with no cars in an hour counts that hour as 0.
export function weekdayProfile(days: HistDay[], weekday: number): Profile {
  const excluded = { holiday: 0, weather: 0, postRain: 0, closed: 0 }
  const usable: HistDay[] = []
  for (const d of days) {
    if (isoWeekday(d.date) !== weekday) continue
    if (d.closed) { excluded.closed++; continue }
    if (holidayName(d.date)) { excluded.holiday++; continue }
    if (d.weather) { excluded.weather++; continue }
    if (d.postRain) { excluded.postRain++; continue }
    if (total(d.hours) <= 0) continue // present but empty: no data, not a zero day
    usable.push(d)
  }
  const mean: number[] = [], p25: number[] = [], p75: number[] = []
  for (let h = 0; h < 24; h++) {
    const vals = usable.map((d) => d.hours[h] ?? 0).sort((a, b) => a - b)
    mean.push(vals.length ? r1(vals.reduce((s, v) => s + v, 0) / vals.length) : 0)
    p25.push(r1(quantile(vals, 0.25)))
    p75.push(r1(quantile(vals, 0.75)))
  }
  const totals = usable.map((d) => total(d.hours)).sort((a, b) => a - b)
  return {
    weekday,
    days: usable.length,
    mean,
    p25,
    p75,
    daily: {
      mean: totals.length ? Math.round(totals.reduce((s, v) => s + v, 0) / totals.length) : 0,
      p25: Math.round(quantile(totals, 0.25)),
      p75: Math.round(quantile(totals, 0.75)),
    },
    excluded,
  }
}

// How bad weather moved this site's traffic: for each past bad-weather day, its cars
// against the normal-weather mean for the same weekday over the 8 weeks before it;
// the factor is the median ratio. Fewer than MIN_WEATHER_SAMPLES days gives none.
export const MIN_WEATHER_SAMPLES = 4
export type WeatherFactor = { kind: WeatherKind; factor: number | null; samples: number }
export function weatherFactors(days: HistDay[]): Record<WeatherKind, WeatherFactor> {
  const byDate = [...days].sort((a, b) => a.date.localeCompare(b.date))
  const ratios: Record<WeatherKind, number[]> = { rain: [], cold: [], snow: [] }
  for (const d of byDate) {
    if (!d.weather || d.closed || holidayName(d.date)) continue
    const wd = isoWeekday(d.date)
    const from = addDays(d.date, -56)
    const normal = byDate.filter((x) => x.date >= from && x.date < d.date && isoWeekday(x.date) === wd && !x.weather && !x.postRain && !x.closed && !holidayName(x.date) && total(x.hours) > 0)
    if (normal.length < 3) continue
    const expected = normal.reduce((s, x) => s + total(x.hours), 0) / normal.length
    const actual = total(d.hours)
    if (expected > 0 && actual > 0) ratios[d.weather].push(actual / expected)
  }
  const out = {} as Record<WeatherKind, WeatherFactor>
  for (const kind of ['rain', 'cold', 'snow'] as WeatherKind[]) {
    const v = ratios[kind].sort((a, b) => a - b)
    out[kind] = { kind, samples: v.length, factor: v.length >= MIN_WEATHER_SAMPLES ? Math.round(quantile(v, 0.5) * 100) / 100 : null }
  }
  return out
}

// ---- coverage -------------------------------------------------------------------

export type Slot = {
  start: string // HH:MM, site local
  need: number // people actively working
  phase: 'prep' | 'opening' | 'service' | 'closing'
  cars: number | null // forecast cars for this clock hour
  why: string[]
  unconfirmed?: string // a trigger the handoff hasn't confirmed would add someone here
}

export function dayCoverage(r: SiteRules, weekday: number, carsAt: (hour: number) => number | null, closed = false): Slot[] {
  if (r.family === 'exclude' || closed) return []
  const sunday = weekday === 7
  const custOpen = toMin(sunday ? r.sunday_open : r.weekday_open)
  const custClose = toMin(sunday ? r.sunday_close : r.weekday_close)
  const start = sunday ? custOpen - r.sunday_prep_minutes : toMin(r.first_open)
  const end = toMin(r.last_close)
  const qc = QC_FAMILIES.has(r.family)
  const slots: Slot[] = []
  for (let t = start; t < end; t += SLOT_MIN) {
    const cars = carsAt(Math.floor(t / 60))
    const c = cars ?? 0
    const why: string[] = []
    let need: number
    let phase: Slot['phase']
    let unconfirmed: string | undefined
    if (t >= custClose) {
      phase = 'closing'
      need = r.closing_min
      why.push(`closing crew ${r.closing_min}`)
    } else if (sunday && t < custOpen) {
      phase = 'prep'
      need = r.opening_min
      why.push(`Sunday opening prep ${r.opening_min}`)
    } else if (!sunday && t < toMin(r.core_from) && (qc || r.family === 'non_qc_larger')) {
      phase = 'opening'
      need = r.opening_min
      if (qc && r.third_at && t >= toMin(r.third_at)) {
        need += 1
        why.push(`openers ${r.opening_min} + third at ${r.third_at}`)
      } else why.push(`openers ${r.opening_min}`)
    } else {
      phase = 'service'
      if (r.family === 'non_qc_larger') {
        const inBooth = !r.core_until || t < toMin(r.core_until)
        const base = inBooth ? r.core_min : r.opening_min
        why.push(inBooth ? `core ${r.core_min} with sales booth` : `core ${base}`)
        need = base
        if (r.cars_per_person && c > 0) {
          const byCars = Math.min(r.max_people, Math.floor(c / r.cars_per_person))
          if (byCars > need) {
            why.push(`${byCars} at ${r1(c)} cars/hr (${r.cars_per_person} cars per person)`)
            need = byCars
          }
        }
      } else {
        need = r.core_min
        why.push(qc ? `core ${r.core_min} (incl. dedicated MSA)` : `core ${r.core_min}`)
        if (r.extra_trigger != null && c >= r.extra_trigger) {
          need += 1
          why.push(`+1 at ${r1(c)} cars/hr (≥ ${r.extra_trigger})`)
        }
        if (qc) {
          if (r.second_prep_trigger != null) {
            if (c >= r.second_prep_trigger) {
              need += 1
              why.push(`+1 second prep at ${r1(c)} cars/hr (≥ ${r.second_prep_trigger})`)
            }
          } else if (c >= 38) {
            unconfirmed = `second prep: ${r1(c)} cars/hr would add one at Lubbock's 38; this market's threshold isn't confirmed`
          }
        }
        if (need > r.max_people) {
          why.push(`capped at ${r.max_people}`)
          need = r.max_people
        }
      }
      if (sunday && r.sunday_min != null && need < r.sunday_min) {
        why.push(`Sunday minimum ${r.sunday_min}`)
        need = r.sunday_min
      }
    }
    slots.push({ start: toHHMM(t), need, phase, cars: cars == null ? null : r1(cars), why, ...(unconfirmed ? { unconfirmed } : {}) })
  }
  return slots
}

// Hours where the requirement steps up for a single hour and back down: cover with a
// longer relief or extended shift, never a one-hour shift (handoff sections 4 and 9).
export function oneHourPeaks(slots: Slot[]): string[] {
  const byHour = new Map<number, number>()
  for (const s of slots) {
    const h = Math.floor(toMin(s.start) / 60)
    byHour.set(h, Math.max(byHour.get(h) ?? 0, s.need))
  }
  const hours = [...byHour.keys()].sort((a, b) => a - b)
  const out: string[] = []
  for (let i = 1; i < hours.length - 1; i++) {
    const h = hours[i]
    const n = byHour.get(h)!
    if (n > byHour.get(hours[i - 1])! && n > byHour.get(hours[i + 1])!) out.push(toHHMM(h * 60))
  }
  return out
}

// One hour of lunch relief per this many hours of coverage: someone on the clock
// covers each unpaid lunch, so the allotment carries it.
export const LUNCH_EVERY_HOURS = 8

export type DayAllotment = { coverageHours: number; lunchRelief: number; allotted: number; peak: number }
export function allotment(slots: Slot[]): DayAllotment {
  const coverageHours = slots.reduce((s, x) => s + x.need, 0) * (SLOT_MIN / 60)
  const lunchRelief = coverageHours > 0 ? Math.round(coverageHours / LUNCH_EVERY_HOURS) : 0
  return {
    coverageHours: r1(coverageHours),
    lunchRelief,
    allotted: r1(coverageHours + lunchRelief),
    peak: slots.reduce((m, x) => Math.max(m, x.need), 0),
  }
}

// CPLH over a span: SUM(cars) / SUM(hours), never a mean of daily CPLH.
export function cplh(cars: number | null | undefined, hours: number | null | undefined): number | null {
  if (cars == null || hours == null || hours <= 0) return null
  return Math.round((cars / hours) * 100) / 100
}

// ---- actual headcount from iSolved punches ---------------------------------------

// isolved-labor writes each punch pair as "07:58-16:30" in Central time, with
// " next day", "still on the clock" or "no clock-out" variants. Returns minutes
// after the site's local midnight; a pair with no clock-out has no end (skipped
// and counted by the caller). zoneShift: minutes to add to Central to get site time
// (Mountain = -60).
export type Interval = { from: number; to: number | null }
export function parsePunch(p: string, zoneShift: number, nowLocalMin: number | null): Interval | null {
  const m = /^(\d{2}):(\d{2})-(.*)$/.exec(p.trim())
  if (!m) return null
  const from = Number(m[1]) * 60 + Number(m[2]) + zoneShift
  const rest = m[3].trim()
  if (rest.startsWith('still')) return { from, to: nowLocalMin }
  const o = /^(\d{2}):(\d{2})( next day)?/.exec(rest)
  if (!o) return { from, to: null }
  const to = Number(o[1]) * 60 + Number(o[2]) + (o[3] ? 1440 : 0) + zoneShift
  return to > from ? { from, to } : null
}

// Average number of people on the clock in each slot (a person counts for the
// share of the slot they were on). One person's overlapping punches count once.
export function headcountBySlot(people: Interval[][], slotStarts: string[]): number[] {
  return slotStarts.map((s) => {
    const a = toMin(s), b = a + SLOT_MIN
    let sum = 0
    for (const ivs of people) {
      const cut = ivs
        .filter((iv) => iv.to != null)
        .map((iv) => [Math.max(a, iv.from), Math.min(b, iv.to as number)] as const)
        .filter(([x, y]) => y > x)
        .sort((p, q) => p[0] - q[0])
      let covered = 0, cur = -1
      for (const [x, y] of cut) {
        const lo = Math.max(x, cur)
        if (y > lo) covered += y - lo
        cur = Math.max(cur, y)
      }
      sum += covered / SLOT_MIN
    }
    return r1(sum)
  })
}

// Slots across a whole day for charting (the planning span, or 07:00-20:30 when a
// site has no plan), so actual and scheduled headcount line up with the requirement.
export function spanSlots(slots: Slot[], fallback = ['07:00', '20:30']): string[] {
  const from = slots.length ? toMin(slots[0].start) : toMin(fallback[0])
  const to = slots.length ? toMin(slots[slots.length - 1].start) + SLOT_MIN : toMin(fallback[1])
  const out: string[] = []
  for (let t = from; t < to; t += SLOT_MIN) out.push(toHHMM(t))
  return out
}

// ---- checking a schedule against the plan and the handoff's rules ---------------

export const fmt12 = (min: number): string => {
  const m = ((min % 1440) + 1440) % 1440
  const h = Math.floor(m / 60), mm = m % 60
  return `${h % 12 || 12}${mm ? ':' + String(mm).padStart(2, '0') : ''} ${h < 12 ? 'AM' : 'PM'}`
}

// One scheduled block on Operator's Schedule page. A Lunch block is an unpaid
// break inside that person's shift: off the clock, so not active coverage.
export type PlannedShift = { person: string; date: string; start: string; end: string; role: string | null; lunch: boolean; gm: boolean }

export const QC_ROLE = /\bqc\b|quality/i

// Each person's working time for one day: their shifts with their lunches taken out.
export function workingIntervals(shifts: PlannedShift[]): Map<string, Interval[]> {
  const out = new Map<string, Interval[]>()
  const byPerson = new Map<string, PlannedShift[]>()
  for (const s of shifts) byPerson.set(s.person, [...(byPerson.get(s.person) ?? []), s])
  for (const [person, list] of byPerson) {
    const span = (s: PlannedShift) => {
      const a = toMin(s.start)
      let b = toMin(s.end)
      if (b <= a) b += 1440
      return [a, b] as const
    }
    let work: [number, number][] = list.filter((s) => !s.lunch).map((s) => [...span(s)] as [number, number])
    for (const l of list.filter((s) => s.lunch)) {
      const [la, lb] = span(l)
      work = work.flatMap(([a, b]) => {
        if (lb <= a || la >= b) return [[a, b] as [number, number]]
        const parts: [number, number][] = []
        if (la > a) parts.push([a, la])
        if (lb < b) parts.push([lb, b])
        return parts
      })
    }
    out.set(person, work.map(([from, to]) => ({ from, to })))
  }
  return out
}

export const intervalHours = (ivs: Interval[]): number =>
  ivs.reduce((s, iv) => s + (iv.to == null ? 0 : Math.max(0, iv.to - iv.from)), 0) / 60

// Warnings for one day's schedule. People are never named: the page already shows
// who is where, and the same text goes to Operator AI.
export function dayScheduleWarnings(r: SiteRules, date: string, shifts: PlannedShift[], slots: Slot[], span: string[], scheduled: number[]): string[] {
  const out: string[] = []
  const work = shifts.filter((s) => !s.lunch)
  if (!work.length) return out
  const sunday = isoWeekday(date) === 7
  const earliest = sunday ? toMin(r.sunday_open) - r.sunday_prep_minutes : toMin(r.first_open)
  const latest = toMin(r.last_close)
  const starts = work.map((s) => toMin(s.start))
  const ends = work.map((s) => { const a = toMin(s.start), b = toMin(s.end); return b <= a ? b + 1440 : b })
  const first = Math.min(...starts), last = Math.max(...ends)
  if (first < earliest) out.push(`A shift starts at ${fmt12(first)}, before the ${fmt12(earliest)} ${sunday ? 'Sunday opening prep' : 'earliest opener'}.`)
  if (last > latest) out.push(`A shift runs to ${fmt12(last)}, after the ${fmt12(latest)} latest closer.`)
  const shortOnes = work.filter((s, i) => ends[i] - starts[i] < 240)
  for (const s of shortOnes) {
    const a = toMin(s.start)
    let b = toMin(s.end)
    if (b <= a) b += 1440
    out.push(`The ${fmt12(a)} to ${fmt12(b)} shift is ${r1((b - a) / 60)} h; 4 hours is the planning minimum.`)
  }
  // Never a third QC.
  const qc = work.filter((s) => s.role && QC_ROLE.test(s.role))
  if (qc.length > 2) {
    const ivs = workingIntervals(shifts.filter((s) => s.lunch || (s.role && QC_ROLE.test(s.role))))
    const qcPeople = [...new Set(qc.map((s) => s.person))]
    const counts = headcountBySlot(qcPeople.map((p) => ivs.get(p) ?? []), span)
    const i = counts.findIndex((c) => c > 2.01)
    if (i >= 0) out.push(`${Math.round(counts[i])} QC are scheduled at ${fmt12(toMin(span[i]))}. The handoff allows two dedicated QC; never a third.`)
  }
  // Coverage against the requirement: runs of 30-minute slots with the same gap
  // (people, rounded), so each line says exactly how many are missing when.
  const need = new Map(slots.map((s) => [s.start, s.need]))
  const runs: { from: number; to: number; gap: number }[] = []
  span.forEach((st, i) => {
    const n = need.get(st)
    const gap = n == null ? 0 : Math.round(scheduled[i] - n)
    const t = toMin(st)
    const prev = runs[runs.length - 1]
    if (gap !== 0 && prev && prev.gap === gap && prev.to === t) prev.to = t + SLOT_MIN
    else if (gap !== 0) runs.push({ from: t, to: t + SLOT_MIN, gap })
  })
  for (const g of runs.filter((g) => g.gap < 0)) {
    const n = -g.gap
    out.push(`Short ${n} ${n === 1 ? 'person' : 'people'} ${fmt12(g.from)} to ${fmt12(g.to)}.`)
  }
  for (const g of runs.filter((g) => g.gap > 0 && g.to - g.from >= 60)) {
    out.push(`${g.gap} over the requirement ${fmt12(g.from)} to ${fmt12(g.to)}. Lower demand can delay a nonessential shift or allow an approved early release; never go below the requirement.`)
  }
  return out
}

// The GM's week: 45 working hours Tuesday to Saturday, off Sunday and Monday.
export function gmWeekWarnings(r: SiteRules, shifts: PlannedShift[]): string[] {
  const gm = shifts.filter((s) => s.gm)
  if (!gm.length) return []
  const out: string[] = []
  const byDay = new Map<string, PlannedShift[]>()
  for (const s of shifts) if (gm.some((g) => g.person === s.person)) byDay.set(s.date, [...(byDay.get(s.date) ?? []), s])
  let hours = 0
  for (const [date, list] of [...byDay].sort()) {
    const wd = isoWeekday(date)
    if ((wd === 7 || wd === 1) && list.some((s) => !s.lunch)) out.push(`The GM is scheduled ${wd === 7 ? 'Sunday' : 'Monday'} (${date}); the plan has the GM off Sunday and Monday, with other qualified management covering.`)
    for (const ivs of workingIntervals(list).values()) hours += intervalHours(ivs)
  }
  if (Math.abs(hours - r.gm_weekly_target) >= 1) out.push(`The GM is scheduled ${r1(hours)} working hours this week; the target is ${r.gm_weekly_target}, Tuesday to Saturday.`)
  return out
}
