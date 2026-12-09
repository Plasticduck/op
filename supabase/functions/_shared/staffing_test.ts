// deno test supabase/functions/_shared/staffing_test.ts
import { assert, assertEquals } from 'jsr:@std/assert@1'
import {
  addDays, allotment, badWeather, cplh, dayCoverage, dayScheduleWarnings, gmWeekWarnings, headcountBySlot, holidayName,
  intervalHours, oneHourPeaks, parsePunch, spanSlots, weatherFactors, weekdayProfile, workingIntervals,
  type HistDay, type PlannedShift, type SiteRules,
} from './staffing.ts'

const base: SiteRules = {
  site_number: 1, family: 'standard_qc', original_class: 'QC', market: 'lubbock',
  first_open: '07:00', last_close: '20:30', weekday_open: '07:00', weekday_close: '19:00',
  sunday_open: '11:30', sunday_close: '19:00', sunday_prep_minutes: 60,
  opening_min: 2, third_at: '07:30', core_from: '08:00', core_until: null, core_min: 4, closing_min: 3,
  sunday_min: null, extra_trigger: 30, second_prep_trigger: 38, cars_per_person: null, max_people: 6,
  gm_weekly_target: 45, flags: [], notes: '',
}

// Handoff section 11: MW01 Sep 10-Dec 8 (90 days), 7a..6p.
const MW01: Record<string, number[]> = {
  Mon: [4.8, 24.9, 33.2, 44, 45.5, 50.2, 47.1, 50.5, 43.6, 36.8, 34.5, 22.2],
  Tue: [3.8, 18.9, 22.5, 27.4, 30, 35, 36.9, 37.6, 35.6, 35.5, 32, 18.2],
  Wed: [4.3, 16.3, 26.5, 37.3, 38.4, 43.6, 49.1, 48.5, 43.2, 44.5, 37.4, 24.4],
  Thu: [5.5, 22.9, 29.6, 31.4, 39.1, 46.2, 45.9, 46.9, 47.8, 49.2, 43.1, 28.3],
  Fri: [6.1, 22.9, 35.1, 36.3, 45.5, 48.2, 47.5, 45.8, 48.3, 52.2, 40.2, 23.9],
  Sat: [4.5, 15.8, 33.8, 41.9, 47.5, 51.5, 52.2, 52.1, 43.8, 38.2, 30.8, 16.7],
  Sun: [0, 0, 0, 0, 22.3, 51.9, 49.2, 46.5, 49.1, 46.7, 34.9, 23.1],
}
const at = (row: number[]) => (h: number) => (h >= 7 && h <= 18 ? row[h - 7] : 0)
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

function firstHourWith(slots: ReturnType<typeof dayCoverage>, text: string): string | null {
  const s = slots.find((x) => x.why.some((w) => w.includes(text)))
  return s ? s.start : null
}

Deno.test('MW01: first 30+ and 38+ hours match the handoff (section 6), no rounding of 29.6', () => {
  // Handoff: first >=30 Mon 9, Tue 11, Wed 10, Thu 10, Fri 9, Sat 9, Sun noon;
  // first >=38 Mon 10, Tue none, Wed 11, Thu 11, Fri 11, Sat 10, Sun noon.
  const want30 = ['09:00', '11:00', '10:00', '10:00', '09:00', '09:00', '12:00']
  const want38 = ['10:00', null, '11:00', '11:00', '11:00', '10:00', '12:00']
  DAYS.forEach((d, i) => {
    const slots = dayCoverage(base, i + 1, at(MW01[d]))
    assertEquals(firstHourWith(slots, '(≥ 30)'), want30[i], d + ' 30')
    assertEquals(firstHourWith(slots, 'second prep'), want38[i], d + ' 38')
  })
})

Deno.test('QC weekday ramp: 2 at 7, 3 at 7:30, MSA at 8, closers after 7 PM', () => {
  const s = dayCoverage(base, 1, at(MW01.Mon))
  const need = (t: string) => s.find((x) => x.start === t)!.need
  assertEquals(s[0].start, '07:00')
  assertEquals(s[s.length - 1].start, '20:00')
  assertEquals(need('07:00'), 2)
  assertEquals(need('07:30'), 3)
  assertEquals(need('08:00'), 4) // 24.9 cars: no trigger
  assertEquals(need('09:00'), 5) // 33.2
  assertEquals(need('10:00'), 6) // 44: extra + second prep
  assertEquals(need('18:00'), 4) // 22.2
  assertEquals(need('19:00'), 3)
  assertEquals(need('20:00'), 3)
  // Never a seventh automatically.
  assert(s.every((x) => x.need <= 6))
})

Deno.test('Sunday: opening prep before 11:30, service from 11:30', () => {
  const s = dayCoverage(base, 7, at(MW01.Sun))
  assertEquals(s[0].start, '10:30')
  assertEquals(s[0].phase, 'prep')
  assertEquals(s.find((x) => x.start === '11:30')!.need, 4) // 22.3 cars
  assertEquals(s.find((x) => x.start === '12:00')!.need, 6) // 51.9
})

Deno.test('unconfirmed second-prep market: flagged, not added', () => {
  const permian = { ...base, market: 'permian' as const, second_prep_trigger: null }
  const s = dayCoverage(permian, 5, () => 45)
  const noon = s.find((x) => x.start === '12:00')!
  assertEquals(noon.need, 5)
  assert(noon.unconfirmed?.includes("isn't confirmed"))
})

Deno.test('MW22: Sunday five 11:30-7, three closers', () => {
  const mw22 = { ...base, site_number: 22, market: 'permian' as const, second_prep_trigger: null, sunday_min: 5 }
  const s = dayCoverage(mw22, 7, () => 12)
  assert(s.filter((x) => x.phase === 'service').every((x) => x.need === 5))
  assert(s.filter((x) => x.phase === 'closing').every((x) => x.need === 3))
})

Deno.test('small non-QC: two all day = 27 coverage hours, +1 at 30', () => {
  const small: SiteRules = { ...base, family: 'non_qc_small', market: 'big_country', third_at: null, core_min: 2, closing_min: 2, second_prep_trigger: null, max_people: 3 }
  const quiet = dayCoverage(small, 2, () => 15)
  assertEquals(allotment(quiet).coverageHours, 27)
  assert(quiet.every((x) => x.need === 2))
  const busy = dayCoverage(small, 2, (h) => (h === 12 ? 31 : 15))
  assertEquals(busy.find((x) => x.start === '12:00')!.need, 3)
  assertEquals(oneHourPeaks(busy), ['12:00'])
})

Deno.test('larger non-QC: booth 8-6, ten cars per person, cap 6', () => {
  const larger: SiteRules = { ...base, family: 'non_qc_larger', market: 'new_mexico', third_at: null, core_from: '08:00', core_until: '18:00', core_min: 3, closing_min: 2, extra_trigger: null, second_prep_trigger: null, cars_per_person: 10, max_people: 6 }
  const s = dayCoverage(larger, 3, (h) => (h === 13 ? 47 : h === 14 ? 75 : 20))
  const need = (t: string) => s.find((x) => x.start === t)!.need
  assertEquals(need('07:00'), 2)
  assertEquals(need('08:00'), 3)
  assertEquals(need('13:00'), 4) // 47 -> 4
  assertEquals(need('14:00'), 6) // 75 -> capped 6
  assertEquals(need('18:00'), 2)
  assertEquals(need('19:30'), 2)
})

Deno.test('excluded sites and closures have no coverage', () => {
  assertEquals(dayCoverage({ ...base, family: 'exclude' }, 1, () => 50), [])
  assertEquals(dayCoverage(base, 4, () => 50, true), [])
})

Deno.test('allotment adds lunch relief; CPLH is a ratio of sums', () => {
  const a = allotment(dayCoverage(base, 1, at(MW01.Mon)))
  assert(a.coverageHours > 0)
  assertEquals(a.lunchRelief, Math.round(a.coverageHours / 8))
  assertEquals(a.allotted, Math.round((a.coverageHours + a.lunchRelief) * 10) / 10)
  assertEquals(cplh(490, 70), 7)
  assertEquals(cplh(100, 0), null)
})

Deno.test('baseline: holidays, weather, post-rain and closures are left out; missing days are absent', () => {
  const days: HistDay[] = [
    { date: '2026-11-02', hours: { 9: 10, 10: 20 } }, // Mon
    { date: '2026-11-09', hours: { 9: 30 } }, // Mon, hour 10 had no cars -> 0
    { date: '2026-11-16', hours: { 9: 99 }, weather: 'rain' },
    { date: '2026-11-23', hours: { 9: 99 }, postRain: true },
    { date: '2026-11-30', hours: { 9: 99 }, closed: true },
    { date: '2026-11-26', hours: {} }, // Thanksgiving (Thu), not a Monday anyway
  ]
  const p = weekdayProfile(days, 1)
  assertEquals(p.days, 2)
  assertEquals(p.mean[9], 20)
  assertEquals(p.mean[10], 10)
  assertEquals(p.daily.mean, 30)
  assertEquals(p.excluded, { holiday: 0, weather: 1, postRain: 1, closed: 1 })
  const thu = weekdayProfile([{ date: '2026-11-26', hours: { 9: 5 } }], 4)
  assertEquals(thu.days, 0)
  assertEquals(thu.excluded.holiday, 1)
})

Deno.test('weather factor: median ratio to the prior 8 weeks, needs 4 samples', () => {
  const days: HistDay[] = []
  // Eight normal Mondays at 100, then rain Mondays at 50, 60, 70, 80.
  let d = '2026-06-01'
  for (let i = 0; i < 8; i++) { days.push({ date: d, hours: { 12: 100 } }); d = addDays(d, 7) }
  for (const v of [50, 60, 70]) { days.push({ date: d, hours: { 12: v }, weather: 'rain' }); d = addDays(d, 7) }
  assertEquals(weatherFactors(days).rain, { kind: 'rain', samples: 3, factor: null })
  days.push({ date: d, hours: { 12: 80 }, weather: 'rain' })
  assertEquals(weatherFactors(days).rain, { kind: 'rain', samples: 4, factor: 0.65 })
})

Deno.test('bad-weather classification', () => {
  assertEquals(badWeather({ temp_max: 70, precip_in: 0.25, weather_code: 61 }), 'rain')
  assertEquals(badWeather({ temp_max: 35, precip_in: 0, weather_code: 3 }), 'cold')
  assertEquals(badWeather({ temp_max: 30, precip_in: 0.3, weather_code: 73 }), 'snow')
  assertEquals(badWeather({ temp_max: 70, precip_in: 0.05, weather_code: 1 }), null)
})

Deno.test('holidays', () => {
  assertEquals(holidayName('2026-11-26'), 'Thanksgiving')
  assertEquals(holidayName('2026-11-27'), 'Day after Thanksgiving')
  assertEquals(holidayName('2026-04-05'), 'Easter')
  assertEquals(holidayName('2026-05-25'), 'Memorial Day')
  assertEquals(holidayName('2026-09-07'), 'Labor Day')
  assertEquals(holidayName('2026-12-25'), 'Christmas Day')
  assertEquals(holidayName('2026-12-08'), null)
})

Deno.test('punches: Central to site time, next day, open, missing clock-out', () => {
  assertEquals(parsePunch('07:58-16:30', 0, null), { from: 478, to: 990 })
  assertEquals(parsePunch('07:58-16:30', -60, null), { from: 418, to: 930 })
  assertEquals(parsePunch('22:00-01:00 next day', 0, null), { from: 1320, to: 1500 })
  assertEquals(parsePunch('07:00-still on the clock', 0, 600), { from: 420, to: 600 })
  assertEquals(parsePunch('07:00-no clock-out', 0, 600), { from: 420, to: null })
  assertEquals(parsePunch('garbage', 0, null), null)
})

Deno.test('headcount: share of each slot, one person counted once', () => {
  const slots = ['07:00', '07:30', '08:00']
  const a = [{ from: 420, to: 480 }, { from: 450, to: 495 }] // overlapping punches, one person
  const b = [{ from: 435, to: 510 }]
  assertEquals(headcountBySlot([a, b], slots), [1.5, 2, 1.5])
  assertEquals(spanSlots([]).length, 27)
})

Deno.test('schedule: lunch is off the clock; warnings for early, late, short, a third QC and gaps', () => {
  const mk = (person: string, start: string, end: string, role: string | null = null, lunch = false, gm = false): PlannedShift =>
    ({ person, date: '2026-12-10', start, end, role, lunch, gm })
  const shifts = [
    mk('a', '06:30', '15:00', 'QC'), mk('a', '11:00', '12:00', 'Lunch', true),
    mk('b', '07:00', '15:30', 'QC'), mk('c', '12:00', '21:00', 'QC'), mk('d', '17:00', '19:00'),
  ]
  const iv = workingIntervals(shifts)
  assertEquals(intervalHours(iv.get('a')!), 7.5)
  const slots = dayCoverage(base, 4, () => 20)
  const span = spanSlots(slots)
  const sched = headcountBySlot([...iv.values()], span)
  const w = dayScheduleWarnings(base, '2026-12-10', shifts, slots, span, sched)
  assert(w.some((x) => x.startsWith('A shift starts at 6:30 AM')), w.join('\n'))
  assert(w.some((x) => x.includes('runs to 9 PM')))
  assert(w.some((x) => x.includes('5 PM to 7 PM shift is 2 h')))
  assert(w.some((x) => x.includes('3 QC are scheduled at 12 PM')))
  assert(w.some((x) => x === 'Short 2 people 8 AM to 11 AM.'), w.join('\n'))
  assertEquals(dayScheduleWarnings(base, '2026-12-10', [], slots, span, sched), [])
})

Deno.test('GM week: 45 hours Tuesday to Saturday', () => {
  const gm = (date: string, start: string, end: string, lunch = false): PlannedShift => ({ person: 'g', date, start, end, role: lunch ? 'Lunch' : 'GM', lunch, gm: true })
  const week = ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12'].flatMap((d) => [gm(d, '07:00', '17:00'), gm(d, '12:00', '13:00', true)])
  assertEquals(gmWeekWarnings(base, week), [])
  const w = gmWeekWarnings(base, [...week, gm('2026-12-13', '11:00', '15:00')])
  assert(w.some((x) => x.includes('scheduled Sunday')))
  assert(w.some((x) => x.includes('49 working hours')))
})
