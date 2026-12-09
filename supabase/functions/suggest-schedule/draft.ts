// AI suggest on the Schedule page: what Claude is told, the shape of its answer, and
// how the answer is cleaned and checked before the manager sees it. Pure functions,
// tested in draft_test.ts; index.ts gathers the data and calls Claude.
//
// The draft always covers the week. History only shapes who works when: a roster with
// no history still gets a full schedule, built against the labor plan's requirement
// (Mighty Wash sites with site rules) or a typical day. The labor-planning handoff's
// rules (docs/labor-planning/NOTES.md) are in the prompt and in the checks
// (_shared/staffing.ts); nothing is saved until the manager applies it.

import {
  dayScheduleWarnings, gmWeekWarnings, headcountBySlot, intervalHours, isoWeekday, SLOT_MIN, toHHMM, toMin, WEEKDAY,
  workingIntervals, type Interval, type PlannedShift, type SiteRules, type Slot,
} from '../_shared/staffing.ts'

export const HISTORY_DAYS = 42
export const LUNCH_OVER_MIN = 6 * 60 // a shift spanning more than this gets a one-hour lunch
export const LUNCH_MIN = 60
export const MAX_HOURLY_WEEK = 40
export const GM_ROLE = /\b(gm|general manager)\b/i
// Without site rules or history: the hours a site is assumed to run, and the floor.
export const DEFAULT_OPEN = '07:00'
export const DEFAULT_CLOSE = '20:00'
export const DEFAULT_MIN_PEOPLE = 2

const r1 = (n: number) => Math.round(n * 10) / 10

// ---- inputs -------------------------------------------------------------------------

export type Person = {
  id: string // employees.id
  key: string // what Claude sees: p1, p2, ...
  name: string // first name and last initial
  pay: 'hourly' | 'salaried'
  gm: boolean
  title: string | null
}

// One day someone worked (or was scheduled), site local. ivs are working time only.
export type Source = 'isolved' | 'timeclock' | 'schedule'
export type WorkDay = { person: string; date: string; site: string; ivs: Interval[]; hours: number; source: Source }

// A shift already in the drafted week: on this site's schedule (site null) or another's.
export type Fixed = { person: string; date: string; start: string; end: string; role: string | null; lunch: boolean; site: string | null }

export type TimeOff = { person: string; date: string; status: 'approved' | 'pending' }

export type Need = { from: string; to: string; people: number; phase?: string }

export type DayInfo = {
  index: number // days after week_start
  date: string
  weekday: string
  draft: boolean
  why_not?: string // past, or closed and why
  holiday?: string | null
  // From the labor plan (Mighty Wash sites with site rules):
  slots?: Slot[]
  span?: string[]
  hours_to_allot?: number
  forecast_cars?: number | null
  peak?: number
}

export type Ctx = {
  site: string
  weekStart: string
  rules: SiteRules | null
  days: DayInfo[]
  people: Person[]
  history: Map<string, Usual | null> // by person id
  typical: Map<number, Need[]> // by ISO weekday, from history, when there's no requirement
  timeOff: TimeOff[]
  fixed: Fixed[]
  sources: string[]
}

// ---- history ------------------------------------------------------------------------

// For each person and date, the best source wins: iSolved (what was worked and paid),
// then Operator's time clock, then Operator's schedule (what was planned).
export function mergeSources(...lists: WorkDay[][]): WorkDay[] {
  const seen = new Set<string>()
  const out: WorkDay[] = []
  for (const list of lists) {
    const add: WorkDay[] = []
    for (const w of list) if (!seen.has(w.person + '|' + w.date)) add.push(w)
    for (const w of add) seen.add(w.person + '|' + w.date)
    out.push(...add)
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.person.localeCompare(b.person))
}

export type Usual = {
  days: number // days worked in the window, any site
  weeks: number // weeks of the window the sources cover
  avg_week_hours: number | null
  by_weekday: Record<string, { worked: number; of: number; start: string; end: string; hours: number }>
  opened: number // days they were among the first in at this site
  closed: number // days they were among the last out
  last_worked: string | null
  other_sites: string[]
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
const round15 = (min: number) => Math.round(min / 15) * 15

// One person's pattern. covered: the dates the sources have data for at all, so a
// day without a record counts as a day off only when the site's records exist for it.
export function summarize(person: string, all: WorkDay[], covered: Set<string>, site: string): Usual | null {
  const mine = all.filter((w) => w.person === person && covered.has(w.date))
  if (!mine.length) return null
  const here = mine.filter((w) => w.site === site && w.ivs.length)
  // Each date's first in and last out at this site, across everyone.
  const dayOpen = new Map<string, number>()
  const dayClose = new Map<string, number>()
  const dayPeople = new Map<string, number>()
  for (const w of all) {
    if (w.site !== site || !w.ivs.length) continue
    const a = Math.min(...w.ivs.map((i) => i.from))
    const b = Math.max(...w.ivs.map((i) => i.to ?? i.from))
    dayOpen.set(w.date, Math.min(dayOpen.get(w.date) ?? Infinity, a))
    dayClose.set(w.date, Math.max(dayClose.get(w.date) ?? -Infinity, b))
    dayPeople.set(w.date, (dayPeople.get(w.date) ?? 0) + 1)
  }
  const ofWeekday = new Map<number, number>()
  for (const d of covered) ofWeekday.set(isoWeekday(d), (ofWeekday.get(isoWeekday(d)) ?? 0) + 1)
  const byWd = new Map<number, WorkDay[]>()
  for (const w of here) byWd.set(isoWeekday(w.date), [...(byWd.get(isoWeekday(w.date)) ?? []), w])
  const by_weekday: Usual['by_weekday'] = {}
  for (const [wd, list] of [...byWd].sort((a, b) => a[0] - b[0])) {
    by_weekday[WEEKDAY[wd]] = {
      worked: list.length,
      of: ofWeekday.get(wd) ?? list.length,
      start: toHHMM(round15(median(list.map((w) => Math.min(...w.ivs.map((i) => i.from)))))),
      end: toHHMM(round15(median(list.map((w) => Math.max(...w.ivs.map((i) => i.to ?? i.from)))))),
      hours: r1(median(list.map((w) => w.hours))),
    }
  }
  let opened = 0
  let closed = 0
  for (const w of here) {
    if ((dayPeople.get(w.date) ?? 0) < 2) continue
    const a = Math.min(...w.ivs.map((i) => i.from))
    const b = Math.max(...w.ivs.map((i) => i.to ?? i.from))
    if (a <= (dayOpen.get(w.date) ?? 0) + 30) opened++
    if (b >= (dayClose.get(w.date) ?? 0) - 30) closed++
  }
  const weeks = covered.size / 7
  const total = mine.reduce((s, w) => s + w.hours, 0)
  return {
    days: mine.length,
    weeks: r1(weeks),
    avg_week_hours: weeks >= 1 ? r1(total / weeks) : null,
    by_weekday,
    opened,
    closed,
    last_worked: mine[mine.length - 1].date,
    other_sites: [...new Set(mine.filter((w) => w.site !== site).map((w) => w.site))].sort(),
  }
}

// How many people usually work at once at this site, by weekday and half hour, as
// runs of the same rounded count. Only covered dates with records count.
export function typicalCoverage(all: WorkDay[], covered: Set<string>, site: string): Map<number, Need[]> {
  const byDate = new Map<string, Interval[][]>()
  for (const w of all) {
    if (w.site !== site || !covered.has(w.date) || !w.ivs.length) continue
    byDate.set(w.date, [...(byDate.get(w.date) ?? []), w.ivs])
  }
  const slots: string[] = []
  for (let t = 4 * 60; t < 24 * 60; t += SLOT_MIN) slots.push(toHHMM(t))
  const sums = new Map<number, { n: number; total: number[] }>()
  for (const [date, people] of byDate) {
    const wd = isoWeekday(date)
    const head = headcountBySlot(people, slots)
    const cur = sums.get(wd) ?? { n: 0, total: slots.map(() => 0) }
    cur.n++
    head.forEach((h, i) => (cur.total[i] += h))
    sums.set(wd, cur)
  }
  const out = new Map<number, Need[]>()
  for (const [wd, { n, total }] of sums) {
    out.set(wd, runs(slots, total.map((t) => Math.round(t / n))))
  }
  return out
}

// Consecutive half hours with the same count, zeros left out.
export function runs(slots: string[], counts: number[], phases?: (string | undefined)[]): Need[] {
  const out: Need[] = []
  slots.forEach((st, i) => {
    const people = counts[i]
    const phase = phases?.[i]
    const prev = out[out.length - 1]
    const t = toMin(st)
    if (people > 0 && prev && prev.people === people && prev.phase === phase && toMin(prev.to) === t) prev.to = toHHMM(t + SLOT_MIN)
    else if (people > 0) out.push({ from: st, to: toHHMM(t + SLOT_MIN), people, ...(phase ? { phase } : {}) })
  })
  return out
}

// ---- what Claude sees -----------------------------------------------------------------

export const SYSTEM_PROMPT = `You build a draft weekly schedule for one car wash site. A manager reviews the draft before anything is saved, so always draft the whole week: never return an empty schedule while there are people on the roster. Where the data is thin, use sensible defaults and say what you assumed in notes.

The input is JSON. Times are 24-hour "HH:MM" in the site's local time.
- days: the dates to schedule, each with need (how many people must be actively working in each period; lunch doesn't count) from one of: the labor plan (forecast cars by hour, the site's opening and closing minimums and its triggers), with hours_to_allot (the day's planned paid hours); typical (how many usually worked at once on that weekday in recent weeks); or default (no plan or history: the site is assumed open ${DEFAULT_OPEN} to ${DEFAULT_CLOSE} with at least ${DEFAULT_MIN_PEOPLE} people on). skipped lists dates not to schedule.
- rules: the site's planning rules, when it has them: earliest opener, latest closer, customer hours, the GM's weekly target.
- people: the roster. pay is hourly or salaried; gm marks the general manager (salaried people are management: GM or AGM). usual is what they actually worked in recent weeks: by weekday how many of those weekdays they worked ("worked" of "of") with their usual start, end and paid hours, their average weekly hours, and how often they opened or closed. usual null means no history. Per date: off (approved time off: never schedule them), pending (a time-off request not yet decided: avoid them that day if you can), booked (a shift already at another site: never overlap it), here (a shift already on this site's schedule: keep it, it already counts toward need, and don't repeat it).

How to build it:
1. Coverage first. In every period of every day, the people actively working must meet need. A person at lunch is not working.
2. Real shifts: one contiguous shift per person per day, at least 4 hours, starting and ending on the hour or half hour, inside the planning hours (no one before the earliest opener or after the latest closer).
3. Lunch: every shift longer than 6 hours gets a one-hour unpaid lunch (lunch_start), roughly mid-shift. Stagger lunches so need still holds while someone is at lunch.
4. Follow each person's usual pattern where you can: the weekdays they usually work, their usual start and end, and about their usual weekly hours. Give people without history fair, sensible shifts, and use them to fill what's left.
5. Hourly people: at most 40 paid hours in the week, counting here and booked shifts. Never schedule anyone in two places at once.
6. Management: each day needs an opening manager and a closing manager: the GM, a salaried person, or someone who usually opens or closes.
7. The GM works Tuesday to Saturday, about 45 working hours (for example 07:00 to 17:00 with a one-hour lunch), and is off Sunday and Monday; role "GM".
8. Never more than two people labeled QC at the same time.
9. Hours: meet need without much labor beyond it, and land near hours_to_allot when it's given. Never go below need to save hours.
10. If need can't be met (not enough people or hours), schedule what is feasible and say in notes which day and times are short and why. Never invent people.

role: a short label or null: "GM", "Open" or "Close" for the opening and closing manager, or a function a person's title shows (QC, Prep, MSA).
why: one short line for the manager, like "Usual Tuesday opener" or "Covers the 4 PM rush".
notes: up to 6 short plain sentences for the manager: assumptions, gaps, anything to confirm. No em dashes.`

const short = (d: DayInfo) => `${d.weekday} ${d.date}`

export function snapshot(ctx: Ctx) {
  const drafted = ctx.days.filter((d) => d.draft)
  const keyOf = new Map(ctx.people.map((p) => [p.id, p.key]))
  const r = ctx.rules
  return {
    site: ctx.site,
    week_start: ctx.weekStart,
    rules: r && {
      kind: r.family,
      earliest_opener: r.first_open,
      latest_closer: r.last_close,
      customer_hours: { weekdays: `${r.weekday_open} to ${r.weekday_close}`, sunday: `${r.sunday_open} to ${r.sunday_close}` },
      max_people_at_once: r.max_people,
      gm_weekly_hours: r.gm_weekly_target,
      notes: r.notes || undefined,
    },
    days: drafted.map((d) => {
      const wd = isoWeekday(d.date)
      if (d.slots?.length) {
        return {
          date: d.date,
          day: d.weekday,
          holiday: d.holiday ?? undefined,
          need_from: 'labor plan',
          need: runs(d.slots.map((s) => s.start), d.slots.map((s) => s.need), d.slots.map((s) => s.phase)),
          hours_to_allot: d.hours_to_allot,
          forecast_cars: d.forecast_cars ?? undefined,
        }
      }
      const typical = ctx.typical.get(wd)
      if (typical?.length) return { date: d.date, day: d.weekday, holiday: d.holiday ?? undefined, need_from: 'typical', need: typical }
      return {
        date: d.date,
        day: d.weekday,
        holiday: d.holiday ?? undefined,
        need_from: 'default',
        need: [{ from: DEFAULT_OPEN, to: DEFAULT_CLOSE, people: DEFAULT_MIN_PEOPLE }],
      }
    }),
    skipped: ctx.days.filter((d) => !d.draft).map((d) => ({ date: d.date, why: d.why_not })),
    // Shifts on this site's schedule for people not on its roster: they count too.
    others_here: drafted.flatMap((d) =>
      ctx.fixed.filter((f) => f.date === d.date && !f.site && !f.lunch && !keyOf.has(f.person)).map((f) => ({ date: f.date, from: f.start, to: f.end }))
    ),
    people: ctx.people.map((p) => {
      const byDate: Record<string, Record<string, unknown>> = {}
      const at = (date: string) => (byDate[date] ??= {})
      for (const t of ctx.timeOff) if (t.person === p.id && drafted.some((d) => d.date === t.date)) at(t.date)[t.status === 'approved' ? 'off' : 'pending'] = true
      for (const f of ctx.fixed) {
        if (f.person !== p.id || f.lunch || !drafted.some((d) => d.date === f.date)) continue
        const v = { from: f.start, to: f.end, ...(f.role ? { role: f.role } : {}), ...(f.site ? { site: f.site } : {}) }
        const k = f.site ? 'booked' : 'here'
        at(f.date)[k] = [...((at(f.date)[k] as unknown[]) ?? []), v]
      }
      return {
        id: keyOf.get(p.id),
        name: p.name,
        pay: p.pay,
        ...(p.gm ? { gm: true } : {}),
        ...(p.title ? { title: p.title } : {}),
        usual: ctx.history.get(p.id) ?? null,
        ...(Object.keys(byDate).length ? { week: byDate } : {}),
      }
    }),
  }
}

// The answer's shape. Structured outputs take part of JSON Schema only: no sizes or
// ranges, every object closed. Times and ranges are checked in cleanDraft.
export function answerSchema(personKeys: string[], dates: string[]) {
  const nullable = (s: Record<string, unknown>) => ({ anyOf: [s, { type: 'null' }] })
  return {
    type: 'object',
    additionalProperties: false,
    required: ['shifts', 'notes'],
    properties: {
      shifts: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['person', 'date', 'start', 'end', 'lunch_start', 'role', 'why'],
          properties: {
            person: { type: 'string', enum: personKeys },
            date: { type: 'string', enum: dates },
            start: { type: 'string' },
            end: { type: 'string' },
            lunch_start: nullable({ type: 'string' }),
            role: nullable({ type: 'string' }),
            why: { type: 'string' },
          },
        },
      },
      notes: { type: 'array', items: { type: 'string' } },
    },
  }
}

// ---- the answer -----------------------------------------------------------------------

export type RawShift = { person: string; date: string; start: string; end: string; lunch_start: string | null; role: string | null; why: string }
export type RawAnswer = { shifts: RawShift[]; notes: string[] }

export type Suggestion = {
  employee_id: string
  day_index: number
  start_time: string
  end_time: string
  lunch_start: string | null
  lunch_end: string | null
  role_label: string | null
  rationale: string
}

export function parseTime(s: unknown): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s ?? '').trim())
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) return null
  return h * 60 + min
}

// A lunch hour in the middle of a shift, on the half hour, at least an hour from
// either end.
export function midLunch(from: number, to: number): number {
  const mid = Math.floor((from + to - LUNCH_MIN) / 2 / 30) * 30
  return Math.min(Math.max(mid, from + 60), to - 60 - LUNCH_MIN)
}

const overlaps = (a: [number, number], b: [number, number]) => a[0] < b[1] && b[0] < a[1]

// Turns Claude's answer into shifts the page can apply: unknown people or dates,
// bad times, approved time off and double bookings are left out (and listed), and a
// long shift without a usable lunch gets one in the middle.
export function cleanDraft(raw: RawAnswer, ctx: Ctx): { suggestions: Suggestion[]; notes: string[] } {
  const byKey = new Map(ctx.people.map((p) => [p.key, p]))
  const day = new Map(ctx.days.filter((d) => d.draft).map((d) => [d.date, d]))
  const off = new Set(ctx.timeOff.filter((t) => t.status === 'approved').map((t) => t.person + '|' + t.date))
  const taken = new Map<string, [number, number][]>() // person|date -> busy spans
  const busy = (k: string) => taken.get(k) ?? []
  for (const f of ctx.fixed) {
    if (f.lunch) continue
    const a = toMin(f.start)
    let b = toMin(f.end)
    if (b <= a) b += 1440
    taken.set(f.person + '|' + f.date, [...busy(f.person + '|' + f.date), [a, b]])
  }
  const left: string[] = []
  let lunchesAdded = 0
  const out: Suggestion[] = []
  for (const s of raw.shifts ?? []) {
    const p = byKey.get(s.person)
    const d = day.get(s.date)
    if (!p || !d) continue
    const a = parseTime(s.start)
    const b = parseTime(s.end)
    if (a == null || b == null || b - a < 60) {
      left.push(`${p.name} on ${short(d)}: the times didn't make sense (${s.start} to ${s.end}).`)
      continue
    }
    const k = p.id + '|' + s.date
    if (off.has(k)) {
      left.push(`${p.name} on ${short(d)}: approved time off.`)
      continue
    }
    if (busy(k).some((x) => overlaps(x, [a, b]))) {
      left.push(`${p.name} on ${short(d)}: overlaps a shift they already have.`)
      continue
    }
    taken.set(k, [...busy(k), [a, b]])
    let lunch = parseTime(s.lunch_start)
    if (lunch != null && (lunch < a || lunch + LUNCH_MIN > b)) lunch = null
    if (lunch == null && b - a > LUNCH_OVER_MIN) {
      lunch = midLunch(a, b)
      lunchesAdded++
    }
    out.push({
      employee_id: p.id,
      day_index: d.index,
      start_time: toHHMM(a),
      end_time: toHHMM(b),
      lunch_start: lunch == null ? null : toHHMM(lunch),
      lunch_end: lunch == null ? null : toHHMM(lunch + LUNCH_MIN),
      role_label: s.role?.trim().slice(0, 40) || null,
      rationale: String(s.why ?? '').trim().slice(0, 200),
    })
  }
  const notes: string[] = []
  if (lunchesAdded) notes.push(`Added a one-hour lunch mid-shift to ${lunchesAdded} shift${lunchesAdded === 1 ? '' : 's'} over 6 hours that had none.`)
  if (left.length) {
    notes.push(`Left out ${left.length} suggested shift${left.length === 1 ? '' : 's'}: ${left.slice(0, 6).join(' ')}${left.length > 6 ? ` And ${left.length - 6} more.` : ''}`)
  }
  out.sort((x, y) => x.day_index - y.day_index || x.start_time.localeCompare(y.start_time))
  return { suggestions: out, notes }
}

// ---- checks ---------------------------------------------------------------------------

export type Checks = { days: { date: string; warnings: string[] }[]; week: string[]; short_slots: number; over_40: number }

// The draft and the shifts already here, as the labor plan's checks read a schedule.
export function plannedFor(ctx: Ctx, suggestions: Suggestion[]): PlannedShift[] {
  const gm = new Set(ctx.people.filter((p) => p.gm).map((p) => p.id))
  const dateOf = new Map(ctx.days.map((d) => [d.index, d.date]))
  const out: PlannedShift[] = []
  for (const f of ctx.fixed) {
    if (f.site) continue
    out.push({ person: f.person, date: f.date, start: f.start, end: f.end, role: f.role, lunch: f.lunch, gm: gm.has(f.person) || GM_ROLE.test(f.role ?? '') })
  }
  for (const s of suggestions) {
    const date = dateOf.get(s.day_index)!
    const isGm = gm.has(s.employee_id) || GM_ROLE.test(s.role_label ?? '')
    out.push({ person: s.employee_id, date, start: s.start_time, end: s.end_time, role: s.role_label, lunch: false, gm: isGm })
    if (s.lunch_start && s.lunch_end) out.push({ person: s.employee_id, date, start: s.lunch_start, end: s.lunch_end, role: 'Lunch', lunch: true, gm: isGm })
  }
  return out
}

export function checkDraft(ctx: Ctx, suggestions: Suggestion[]): Checks {
  const planned = plannedFor(ctx, suggestions)
  const days: Checks['days'] = []
  let shortSlots = 0
  for (const d of ctx.days.filter((x) => x.draft)) {
    const mine = planned.filter((s) => s.date === d.date)
    const warnings: string[] = []
    if (ctx.rules && d.slots?.length && d.span?.length) {
      const ivs = [...workingIntervals(mine).values()]
      const scheduled = headcountBySlot(ivs, d.span)
      const need = new Map(d.slots.map((s) => [s.start, s.need]))
      d.span.forEach((st, i) => (shortSlots += Math.max(0, Math.round((need.get(st) ?? 0) - scheduled[i]))))
      warnings.push(...dayScheduleWarnings(ctx.rules, d.date, mine, d.slots, d.span, scheduled))
    } else if (!mine.some((s) => !s.lunch)) {
      warnings.push('No one is scheduled.')
    }
    if (warnings.length) days.push({ date: d.date, warnings })
  }

  const week: string[] = []
  if (ctx.rules) week.push(...gmWeekWarnings(ctx.rules, planned))
  // Paid hours in the week, counting shifts already booked at other sites.
  const hours = new Map<string, number>()
  const all = [...planned, ...ctx.fixed.filter((f) => f.site).map((f) => ({ ...f, gm: false } as PlannedShift))]
  const byPersonDay = new Map<string, PlannedShift[]>()
  for (const s of all) byPersonDay.set(s.person + '|' + s.date, [...(byPersonDay.get(s.person + '|' + s.date) ?? []), s])
  for (const [k, list] of byPersonDay) {
    const person = k.split('|')[0]
    for (const ivs of workingIntervals(list).values()) hours.set(person, (hours.get(person) ?? 0) + intervalHours(ivs))
  }
  let over40 = 0
  for (const p of ctx.people) {
    const h = hours.get(p.id) ?? 0
    if (p.pay === 'hourly' && h > MAX_HOURLY_WEEK + 0.01) {
      over40++
      week.push(`${p.name} would work ${r1(h)} hours this week, over 40.`)
    }
  }
  const pending = ctx.timeOff.filter((t) => t.status === 'pending')
  for (const t of pending) {
    if (!suggestions.some((s) => s.employee_id === t.person && ctx.days[s.day_index]?.date === t.date)) continue
    const p = ctx.people.find((x) => x.id === t.person)
    const d = ctx.days.find((x) => x.date === t.date)
    if (p && d) week.push(`${p.name} is on the draft ${short(d)} but has a pending time-off request that day.`)
  }
  return { days, week, short_slots: shortSlots, over_40: over40 }
}

// What to send back for a second pass: the gaps, double hours and pending time off.
export function problemsWorthFixing(c: Checks): string[] {
  const out: string[] = []
  for (const d of c.days) for (const w of d.warnings) if (/^Short |No one is scheduled|before the|after the|planning minimum|QC are scheduled/.test(w)) out.push(`${d.date}: ${w}`)
  for (const w of c.week) if (/over 40|pending time-off|GM is scheduled/.test(w)) out.push(w)
  return out
}

// Compact draft for the second pass, in the answer's own shape.
export function draftAsAnswer(ctx: Ctx, suggestions: Suggestion[], notes: string[]): RawAnswer {
  const keyOf = new Map(ctx.people.map((p) => [p.id, p.key]))
  return {
    shifts: suggestions.map((s) => ({
      person: keyOf.get(s.employee_id)!,
      date: ctx.days[s.day_index].date,
      start: s.start_time,
      end: s.end_time,
      lunch_start: s.lunch_start,
      role: s.role_label,
      why: s.rationale,
    })),
    notes,
  }
}

