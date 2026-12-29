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
  dayScheduleWarnings, gmWeekWarnings, headcountBySlot, isoWeekday, QC_ROLE, SLOT_MIN, toHHMM, toMin, WEEKDAY,
  workingIntervals, type Interval, type PlannedShift, type SiteRules, type Slot,
} from '../_shared/staffing.ts'
import { budgetUsed, lowHours, poolBeforeDraft, roomThisWeek, weekBudget, weekCap, weekTargets, weekTotals, alreadyThisWeek } from './hours.ts'

export const HISTORY_DAYS = 42
export const LUNCH_OVER_MIN = 6 * 60 // a shift spanning more than this gets a one-hour lunch
export const LUNCH_MIN = 60
export const GM_ROLE = /\b(gm|general manager)\b/i
// Without site rules or history: the hours a site is assumed to run, and the floor.
export const DEFAULT_OPEN = '07:00'
export const DEFAULT_CLOSE = '20:00'
export const DEFAULT_MIN_PEOPLE = 2
// Shift length: the handoff's 4-hour planning minimum (shorter answers are lengthened)
// and its longest example, the GM's 7:00 to 5:00 (longer answers are cut back).
export const MIN_SHIFT_MIN = 4 * 60
export const MAX_SHIFT_MIN = 10 * 60
// Who someone is when the roster doesn't say: most hourly staff are Wash Attendants.
export const DEFAULT_POSITION = 'Wash Attendant'
const MSA_POSITION = /\bmsa\b/i

const r1 = (n: number) => Math.round(n * 10) / 10

// ---- inputs -------------------------------------------------------------------------

// The person's employee card (employee_cards, migration 0292), as the manager set it.
// Availability and the "at most" limits are rules: cleanDraft keeps shifts inside the
// availability and checkDraft flags the limits. The rest steers Claude. Same rules as
// the page's src/lib/employeeCard.ts; change both together.
export type CardWindow = { off: true } | { from: string; to: string }
export type Card = {
  availability: Partial<Record<number, CardWindow>> // ISO weekday, 1 Monday
  employment: 'full_time' | 'part_time' | null
  min_week_hours: number | null
  max_week_hours: number | null
  max_days: number | null
  preferred_shift: 'opener' | 'mid' | 'closer' | 'evening' | null
  also_positions: string[]
  can_open: boolean | null
  can_close: boolean | null
  notes: string
}

export type Person = {
  id: string // employees.id
  key: string // what Claude sees: p1, p2, ...
  name: string // first name and last initial
  pay: 'hourly' | 'salaried'
  gm: boolean
  title: string | null
  position: string // title, or assumed from pay (position_set false)
  position_set: boolean
  card?: Card | null
}

const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/

// A card row from the database, read defensively; null when nothing on it is set.
export function cardFor(row: Record<string, unknown> | null | undefined): Card | null {
  if (!row) return null
  const availability: Card['availability'] = {}
  const raw = row.availability
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw as Record<string, Record<string, unknown>>)) {
      const wd = Number(k)
      if (!(wd >= 1 && wd <= 7) || !v || typeof v !== 'object') continue
      if (v.off === true) availability[wd] = { off: true }
      else if (typeof v.from === 'string' && typeof v.to === 'string' && HHMM_RE.test(v.from) && HHMM_RE.test(v.to) && v.from < v.to) {
        availability[wd] = { from: v.from, to: v.to }
      }
    }
  }
  const num = (v: unknown) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
  const one = <T extends string>(v: unknown, list: readonly T[]) => (list.includes(v as T) ? (v as T) : null)
  const card: Card = {
    availability,
    employment: one(row.employment, ['full_time', 'part_time'] as const),
    min_week_hours: num(row.min_week_hours),
    max_week_hours: num(row.max_week_hours),
    max_days: num(row.max_days),
    preferred_shift: one(row.preferred_shift, ['opener', 'mid', 'closer', 'evening'] as const),
    also_positions: Array.isArray(row.also_positions) ? row.also_positions.map(String) : [],
    can_open: typeof row.can_open === 'boolean' ? row.can_open : null,
    can_close: typeof row.can_close === 'boolean' ? row.can_close : null,
    notes: typeof row.notes === 'string' ? row.notes.trim().slice(0, 1000) : '',
  }
  const empty = !Object.keys(availability).length && card.employment == null && card.min_week_hours == null &&
    card.max_week_hours == null && card.max_days == null && card.preferred_shift == null && !card.also_positions.length &&
    card.can_open == null && card.can_close == null && !card.notes
  return empty ? null : card
}

const PLURAL = ['', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays']

// The hours a person's card lets them work on a date: null any time, 'off', or a window
// in minutes.
export function cardWindow(card: Card | null | undefined, date: string): null | 'off' | [number, number] {
  const w = card?.availability[isoWeekday(date)]
  if (!w) return null
  return 'off' in w ? 'off' : [toMin(w.from), toMin(w.to)]
}

export const canWorkMsa = (p: Person) => MSA_POSITION.test(p.position) || !!p.card?.also_positions.some((x) => MSA_POSITION.test(x))

// A person's position for scheduling: their title when the roster has one; otherwise the
// GM is GM, another salaried person an AGM, and everyone else a Wash Attendant.
export function positionOf(title: string | null, gm: boolean, pay: Person['pay']): { position: string; position_set: boolean } {
  if (title) return { position: title, position_set: true }
  if (gm) return { position: 'GM', position_set: false }
  return { position: pay === 'salaried' ? 'AGM' : DEFAULT_POSITION, position_set: false }
}

// The roster title to schedule someone under: the employee card's role, but their schedule
// position when it says which side they prep ("D/S Prep"), since the role is only "Prep".
export function titleFor(jobRole: string | null | undefined, roleTitle: string | null | undefined): string | null {
  const job = (jobRole ?? '').trim()
  const pos = (roleTitle ?? '').trim()
  if (job === 'Prep' && /\bprep\b/i.test(pos)) return pos
  return job || pos || null
}

// The floor positions share the same shifts; Wash Attendant is the general one.
export const FLOOR = 'floor positions (QC, Prep, Tunnel Captain, Wash Attendant)'

// Quality control and passenger side prep are one job on Mighty Wash rosters: position QC
// with Prep on the card. Two of them at once work as QC (never a third, see _shared/staffing);
// the rest are labeled for the prep spot.
export const QC_EXTRA = 'P/S Prep'
const MAX_QC = 2
const canPrep = (p: Person) => QC_ROLE.test(p.position) && !!p.card?.also_positions.some((x) => /\bprep\b/i.test(x))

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
  // Hours actually worked on this week's days that are already over, by "person|date".
  // They count toward 40 in place of whatever was scheduled that day.
  worked?: Map<string, number>
}

// ---- standard shifts ------------------------------------------------------------------

// Shift times by position, from a real Mighty Wash week (Kevan, 2026-12-10): openers 7:00
// to 4:00 (management to 4:30), mids 9:30 to 6:00, closers 12:00 or 1:00 to 8:30, evening
// closers 3:30 or 4:30 to 8:30, MSA 8:00 to 5:00 and 12:00 to 7:00, Saturday 8:00 to 4:00,
// Sunday 11:00 to 6:00, 1:00 to 8:30 and the whole day for management. Each is set from the
// site's own earliest opener, latest closer and customer hours, so a site with other hours
// moves with them. Claude builds the week from these instead of fitting odd pieces to need.
export type StdShift = { name: string; start: string; end: string; who: string; label: 'Opener' | 'Closer' | null }
export type DayKind = 'weekday' | 'saturday' | 'sunday'
export const SHIFT_SET: Record<DayKind, string> = { weekday: 'Mon-Fri', saturday: 'Saturday', sunday: 'Sunday' }

export const dayKind = (date: string): DayKind => {
  const wd = isoWeekday(date)
  return wd === 7 ? 'sunday' : wd === 6 ? 'saturday' : 'weekday'
}

// The planning window in minutes: the first start and the last end the day allows.
export function boundsFor(r: SiteRules | null, kind: DayKind): [number, number] {
  if (!r) return [toMin(DEFAULT_OPEN), toMin(DEFAULT_CLOSE)]
  return [kind === 'sunday' ? toMin(r.sunday_open) - r.sunday_prep_minutes : toMin(r.first_open), toMin(r.last_close)]
}
export const dayBounds = (r: SiteRules | null, date: string) => boundsFor(r, dayKind(date))

export function shiftMenu(r: SiteRules | null, kind: DayKind, withMsa: boolean): StdShift[] {
  const [open, close] = boundsFor(r, kind)
  const custOpen = r ? toMin(kind === 'sunday' ? r.sunday_open : r.weekday_open) : open
  const custClose = r ? toMin(kind === 'sunday' ? r.sunday_close : r.weekday_close) : close
  const h = (n: number) => n * 60
  const msaFrom = r?.core_from ? toMin(r.core_from) : open + h(1)
  const list: [string, number, number, string, StdShift['label']][] = kind === 'sunday'
    ? [
      ['Sunday opener', open, open + h(7.5), 'any position', 'Opener'],
      ['Sunday full day', open, Math.min(close, open + h(10)), 'AGM or Supervisor (the GM is off Sunday)', 'Opener'],
      ['Sunday mid', custOpen, custOpen + h(6.5), FLOOR, null],
      ['Sunday closer', close - h(7.5), close, 'any position; management closes', 'Closer'],
    ]
    : [
      ['Opener', open, open + h(9), 'any position; management opens', 'Opener'],
      ['Management opener', open, open + h(9.5), 'AGM, Supervisor', 'Opener'],
      ['GM day', open, open + h(10), 'GM (Tuesday to Saturday)', 'Opener'],
      ...(kind === 'saturday' ? [['Saturday day', open + h(1), open + h(9), 'any position', null] as [string, number, number, string, null]] : []),
      ['Mid', open + h(2.5), open + h(11), FLOOR, null],
      ['Closer', close - h(8.5), close, 'any position; management closes', 'Closer'],
      ['Late closer', close - h(7.5), close, 'any position', 'Closer'],
      ['Evening', close - h(5), close, `${FLOOR}, part-time`, null],
      ['Short evening', close - h(4), close, `${FLOOR}, part-time`, null],
    ]
  if (withMsa) {
    if (kind === 'sunday') list.push(['MSA Sunday', custOpen, custClose, 'MSA', null])
    else list.push(['MSA opener', msaFrom, msaFrom + h(9), 'MSA', 'Opener'], ['MSA closer', custClose - h(7), custClose, 'MSA', 'Closer'])
  }
  const out: StdShift[] = []
  const seen = new Set<string>()
  for (const [name, a0, b0, who, label] of list) {
    const a = Math.max(open, a0)
    const b = Math.min(close, b0, a + MAX_SHIFT_MIN)
    if (b - a < MIN_SHIFT_MIN || seen.has(name)) continue
    seen.add(name)
    out.push({ name, start: toHHMM(a), end: toHHMM(b), who, label })
  }
  return out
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
- days: the dates to schedule. Each has need (how many people must be actively working in each period; lunch doesn't count) from one of: the labor plan (forecast cars by hour, the site's opening and closing minimums and its triggers), with hours_to_allot (the day's planned paid hours); typical (how many usually worked at once on that weekday in recent weeks); or default (no plan or history: the site is assumed open ${DEFAULT_OPEN} to ${DEFAULT_CLOSE} with at least ${DEFAULT_MIN_PEOPLE} people on). shift_set names the list in standard_shifts to build that day from. skipped lists dates not to schedule.
- standard_shifts: the shifts this company actually works, by day type, set from this site's hours. They come from a real week at one of its car washes: openers 07:00 to 16:00 (management to 16:30), mids 09:30 to 18:00, closers 12:00 or 13:00 to 20:30, part-time evenings 15:30 or 16:30 to 20:30, MSAs 08:00 to 17:00 and 12:00 to 19:00, Saturday days 08:00 to 16:00, Sundays 11:00 to 18:00, 13:00 to 20:30 and the whole day for management. "for" says which positions usually work each one; label marks the opening and closing shifts.
- week_hours: when the labor plan sets them, the paid hours allotted for all the days to schedule (allotted), what shifts already on the schedule use of it, and what is left for you to give out (left).
- rules: the site's planning rules, when it has them: earliest opener, latest closer, customer hours, the GM's weekly target.
- people: the roster. position is their job (GM, AGM, Supervisor, Tunnel Captain, MSA, QC, Prep, Wash Attendant and so on; D/S Prep is driver's side prep, P/S Prep passenger side); position_assumed means the roster doesn't say, so it was guessed from pay. hours_so_far is what they already have this week (worked, or on a schedule here or elsewhere); hours_left is the most paid hours you may still give them; aim_for is a fair total for the whole week, hours_so_far included. pay is hourly or salaried; gm marks the general manager (salaried people are management: GM or AGM). usual is what they actually worked in recent weeks: by weekday how many of those weekdays they worked ("worked" of "of") with their usual start, end and paid hours, their average weekly hours, and how often they opened or closed. usual null means no history. Per date: off (approved time off: never schedule them), pending (a time-off request not yet decided: avoid them that day if you can), booked (a shift already at another site: never overlap it), here (a shift already on this site's schedule: keep it, it already counts toward need, and don't repeat it).
- card: what the manager entered on the person's employee card, when there is one. Where it and usual disagree, the card wins. available lists only the weekdays they're limited on: "not available", or the hours they can work that day (weekdays not listed are open). week_hours (at_least, at_most) and at_most_days shape their week. employment is full-time or part-time. prefers is the shift they want as their home shift. also_works lists other positions they're trained for. can_open and can_close say whether they can open or close the site (true: they can; false: they can't). notes are the manager's own instructions for scheduling them.

How to build it:
1. Build every shift from the day's standard shifts. Move a start or end by up to an hour only when need, the planning hours or a person's usual hours call for it, and keep to the hour or half hour. Every shift is one contiguous block of 4 to 10 hours inside the planning hours (no one before the earliest opener or after the latest closer). Never a shift under 4 hours, not even to patch a small gap: stretch or shift a neighboring standard shift instead.
2. Coverage. In every period of every day, the people actively working must meet need; a person at lunch is not working. Meet need by choosing which standard shifts to use and how many people on each, not by cutting shifts to fit the curve.
3. Consistency. Give each person a home shift (opener, mid, closer, evening or an MSA shift) and keep them on it, at the same times, on most of the days they work. Use the same set of shifts Monday to Friday unless need clearly differs. A week a manager can read at a glance beats one that matches need to the half hour.
4. Weekly shape. Full-time people work about 5 shifts of 8 to 9 hours with two days off; part-time people 3 or 4 shifts of 4 to 7.5 hours. Follow each person's usual pattern where there is one (the weekdays they work, their start and end, their weekly hours). Without history, split the hours evenly instead of filling a few people up first.
5. Positions. MSA shifts go only to people whose position is MSA or whose card's also_works has MSA; if no one is, leave those shifts out and say so in notes. Each day needs an opening manager and a closing manager: the GM, a salaried person, a Supervisor, someone whose card says can_open (for opening) or can_close (for closing), or someone who usually opens or closes. Never count on someone whose card says can_open false to open, or can_close false to close. QC, Prep, Tunnel Captain and Wash Attendant are floor positions: they work the same opener, mid, closer and evening shifts and all count toward need. Spread them so the mix holds all day: where the roster allows, have someone who can prep (position D/S Prep, P/S Prep or Prep, or also_works Prep), a QC and an MSA on in both the morning and the evening, and split Tunnel Captains between opening and closing instead of putting them all on one side of the day.
6. Employee cards. Never schedule anyone on a weekday their card says they're not available, and keep every shift inside the hours their card gives for that day (a window under 4 hours means no shift that day). Never go over week_hours.at_most or at_most_days. Reach week_hours.at_least when need allows. Give people the shift their card prefers as their home shift when you can, and part-time people part-time weeks. Follow card notes unless one would break a rule here; then say in notes which one you couldn't follow and why.
7. Lunch: every shift longer than 6 hours gets a one-hour unpaid lunch (lunch_start), roughly mid-shift. Stagger lunches so need still holds while someone is at lunch.
8. No overtime. Never give anyone more paid hours than their hours_left (paid hours leave out the lunch hour: 07:00 to 16:00 with lunch is 8). It already counts what they worked earlier this week. 40 is a limit, not a goal: plan for aim_for. Never schedule anyone in two places at once, or two shifts in one day.
9. The GM works the GM day Tuesday to Saturday, about 45 working hours (07:00 to 17:00 with a one-hour lunch), and is off Sunday and Monday, unless the GM's card says otherwise.
10. Never more than two people working as QC at the same time. A QC whose also_works has Prep also preps the passenger side: Operator labels two at a time QC and the rest P/S Prep, so schedule them by need like anyone on the floor.
11. Hours: keep the week's paid hours at or under week_hours.left, and each day near its hours_to_allot. Meet need with as little labor beyond it as you can; never go below need to save hours.
12. Fair weeks. Everyone who can work gets shifts: bring each person near their aim_for before giving anyone more than theirs. People with narrow availability come first for the shifts that fit them (someone free only after 16:00 gets the evenings; someone free only until 16:00 gets the openers). Leave someone out only when their card or time off leaves no day open.
13. If need can't be met (not enough people or hours), schedule what is feasible and say in notes which day and times are short and why. Never invent people.

The answer lists each person who works this week once, with all of their shifts. Leave out only people who can't work any of the days.
label: "Opener" on an opening shift, "Closer" on a closing shift, otherwise null. Operator puts the person's position in front (for example "Wash Attendant - Opener", "GM - Opener", "MSA - Closer").
why: a few words for the manager about that person's week, like "Usual weekday opener" or "Part-time evenings for the rush".
notes: up to 6 short plain sentences for the manager: assumptions, gaps, anything to confirm. No em dashes.`

const short = (d: DayInfo) => `${d.weekday} ${d.date}`

export function snapshot(ctx: Ctx) {
  const drafted = ctx.days.filter((d) => d.draft)
  const keyOf = new Map(ctx.people.map((p) => [p.id, p.key]))
  const r = ctx.rules
  const budget = weekBudget(ctx)
  const already = alreadyThisWeek(ctx).hours
  const targets = weekTargets(ctx, poolBeforeDraft(ctx))
  const withMsa = ctx.people.some(canWorkMsa)
  const kinds = [...new Set(drafted.map((d) => dayKind(d.date)))]
  const standard_shifts = Object.fromEntries(kinds.map((k) => [
    SHIFT_SET[k],
    shiftMenu(r, k, withMsa).map((s) => ({ shift: s.name, start: s.start, end: s.end, for: s.who, ...(s.label ? { label: s.label } : {}) })),
  ]))
  return {
    site: ctx.site,
    week_start: ctx.weekStart,
    standard_shifts,
    ...(budget ? { week_hours: { allotted: budget.allotted, on_schedule: budget.onSchedule, left: r1(Math.max(0, budget.allotted - budget.onSchedule)) } } : {}),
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
      const base = { date: d.date, day: d.weekday, shift_set: SHIFT_SET[dayKind(d.date)], holiday: d.holiday ?? undefined }
      if (d.slots?.length) {
        return {
          ...base,
          need_from: 'labor plan',
          need: runs(d.slots.map((s) => s.start), d.slots.map((s) => s.need), d.slots.map((s) => s.phase)),
          hours_to_allot: d.hours_to_allot,
          forecast_cars: d.forecast_cars ?? undefined,
        }
      }
      const typical = ctx.typical.get(wd)
      if (typical?.length) return { ...base, need_from: 'typical', need: typical }
      return { ...base, need_from: 'default', need: [{ from: DEFAULT_OPEN, to: DEFAULT_CLOSE, people: DEFAULT_MIN_PEOPLE }] }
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
      const cap = weekCap(p)
      const has = already.get(p.id) ?? 0
      return {
        id: keyOf.get(p.id),
        name: p.name,
        position: p.position,
        ...(p.position_set ? {} : { position_assumed: true }),
        pay: p.pay,
        ...(p.gm ? { gm: true } : {}),
        ...(has ? { hours_so_far: r1(has) } : {}),
        ...(cap != null ? { hours_left: r1(Math.max(0, cap - has)) } : {}),
        ...(targets.has(p.id) ? { aim_for: Math.round(targets.get(p.id)!) } : {}),
        usual: ctx.history.get(p.id) ?? null,
        ...(p.card ? { card: cardSnapshot(p.card) } : {}),
        ...(Object.keys(byDate).length ? { week: byDate } : {}),
      }
    }),
  }
}

// A card as Claude reads it: only what's set, in the prompt's words.
export function cardSnapshot(c: Card): Record<string, unknown> {
  const available: Record<string, string> = {}
  for (let wd = 1; wd <= 7; wd++) {
    const w = c.availability[wd]
    if (w) available[WEEKDAY[wd]] = 'off' in w ? 'not available' : `${w.from} to ${w.to}`
  }
  const hours: Record<string, number> = {}
  if (c.min_week_hours != null) hours.at_least = c.min_week_hours
  if (c.max_week_hours != null) hours.at_most = c.max_week_hours
  return {
    ...(Object.keys(available).length ? { available } : {}),
    ...(c.employment ? { employment: c.employment === 'full_time' ? 'full-time' : 'part-time' } : {}),
    ...(Object.keys(hours).length ? { week_hours: hours } : {}),
    ...(c.max_days != null ? { at_most_days: c.max_days } : {}),
    ...(c.preferred_shift ? { prefers: c.preferred_shift } : {}),
    ...(c.also_positions.length ? { also_works: c.also_positions } : {}),
    ...(c.can_open != null ? { can_open: c.can_open } : {}),
    ...(c.can_close != null ? { can_close: c.can_close } : {}),
    ...(c.notes ? { notes: c.notes } : {}),
  }
}

// The answer's shape. Structured outputs take part of JSON Schema only: no sizes or
// ranges, every object closed. Times and ranges are checked in cleanDraft.
// Grouped by person, with the role reduced to an Opener / Closer label: a big site's week
// is over 100 shifts, and writing each person's key, reason and full role on every one
// made the answer long enough to run past the function's time limit.
export const SHIFT_LABELS = ['Opener', 'Closer'] as const
export function answerSchema(personKeys: string[], dates: string[]) {
  const nullable = (s: Record<string, unknown>) => ({ anyOf: [s, { type: 'null' }] })
  return {
    type: 'object',
    additionalProperties: false,
    required: ['people', 'notes'],
    properties: {
      people: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['person', 'why', 'shifts'],
          properties: {
            person: { type: 'string', enum: personKeys },
            why: { type: 'string' },
            shifts: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['date', 'start', 'end', 'lunch_start', 'label'],
                properties: {
                  date: { type: 'string', enum: dates },
                  start: { type: 'string' },
                  end: { type: 'string' },
                  lunch_start: nullable({ type: 'string' }),
                  label: nullable({ type: 'string', enum: [...SHIFT_LABELS] }),
                },
              },
            },
          },
        },
      },
      notes: { type: 'array', items: { type: 'string' } },
    },
  }
}

// ---- the answer -----------------------------------------------------------------------

// What Claude sends (answerSchema), and the flat list the rest of this file works on.
export type AnswerShift = { date: string; start: string; end: string; lunch_start: string | null; label: string | null }
export type Answer = { people: { person: string; why: string; shifts: AnswerShift[] }[]; notes: string[] }
export type RawShift = { person: string; date: string; start: string; end: string; lunch_start: string | null; role: string | null; why: string }
export type RawAnswer = { shifts: RawShift[]; notes: string[] }

// "Wash Attendant - Opener": the position comes from the roster, the label from Claude.
export function roleFor(position: string, label: string | null | undefined): string {
  return label === 'Opener' || label === 'Closer' ? `${position} - ${label}` : position
}

export function flattenAnswer(a: Answer, ctx: Ctx): RawAnswer {
  const byKey = new Map(ctx.people.map((p) => [p.key, p]))
  const shifts: RawShift[] = []
  for (const g of a.people ?? []) {
    const p = byKey.get(g.person)
    for (const s of g.shifts ?? []) {
      shifts.push({
        person: g.person, date: s.date, start: s.start, end: s.end, lunch_start: s.lunch_start ?? null,
        role: p ? roleFor(p.position, s.label) : null, why: String(g.why ?? ''),
      })
    }
  }
  return { shifts, notes: Array.isArray(a.notes) ? a.notes.map(String) : [] }
}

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

// A shift held to 4 to 10 hours. A short one keeps its start and runs longer, or keeps its
// end and starts earlier when that would pass the day's last close; it never leaves the
// planning hours unless Claude's own times already did. A long one keeps the end that
// closes the day and otherwise its start. null: the day can't hold 4 hours.
export function fitLength(a: number, b: number, open: number, close: number): [number, number] | null {
  if (b - a > MAX_SHIFT_MIN) return b >= close ? [b - MAX_SHIFT_MIN, b] : [a, a + MAX_SHIFT_MIN]
  if (b - a >= MIN_SHIFT_MIN) return [a, b]
  const lo = Math.min(open, a)
  const hi = Math.max(close, b)
  const start = Math.min(a, hi - MIN_SHIFT_MIN)
  return start < lo ? null : [start, start + MIN_SHIFT_MIN]
}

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
  let lengthened = 0
  let trimmed = 0
  let moved = 0
  const out: Suggestion[] = []
  for (const s of raw.shifts ?? []) {
    const p = byKey.get(s.person)
    const d = day.get(s.date)
    if (!p || !d) continue
    const a0 = parseTime(s.start)
    const b0 = parseTime(s.end)
    if (a0 == null || b0 == null || b0 <= a0) {
      left.push(`${p.name} on ${short(d)}: the times didn't make sense (${s.start} to ${s.end}).`)
      continue
    }
    const fit = fitLength(a0, b0, ...dayBounds(ctx.rules, s.date))
    if (!fit) {
      left.push(`${p.name} on ${short(d)}: ${s.start} to ${s.end} is under 4 hours and the day has no room to lengthen it.`)
      continue
    }
    let [a, b] = fit
    if (b - a > b0 - a0) lengthened++
    else if (b - a < b0 - a0) trimmed++
    // The employee card: no shift on a day off, and a shift that runs past the hours
    // they can work is held inside them when 4 hours still fit.
    const win = cardWindow(p.card, s.date)
    if (win === 'off') {
      left.push(`${p.name} on ${short(d)}: not available ${PLURAL[isoWeekday(s.date)]} (employee card).`)
      continue
    }
    if (win && (a < win[0] || b > win[1])) {
      const ca = Math.max(a, win[0])
      const cb = Math.min(b, win[1])
      if (cb - ca < MIN_SHIFT_MIN) {
        left.push(`${p.name} on ${short(d)}: ${toHHMM(a)} to ${toHHMM(b)} is outside the ${toHHMM(win[0])} to ${toHHMM(win[1])} on their employee card.`)
        continue
      }
      a = ca
      b = cb
      moved++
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
  const shifts = (n: number) => `${n} shift${n === 1 ? '' : 's'}`
  if (lengthened) notes.push(`Lengthened ${shifts(lengthened)} to the 4-hour minimum.`)
  if (trimmed) notes.push(`Cut ${shifts(trimmed)} back to 10 hours.`)
  if (moved) notes.push(`Kept ${shifts(moved)} inside the hours on the employee's card.`)
  if (lunchesAdded) notes.push(`Added a one-hour lunch mid-shift to ${lunchesAdded} shift${lunchesAdded === 1 ? '' : 's'} over 6 hours that had none.`)
  if (left.length) {
    notes.push(`Left out ${left.length} suggested shift${left.length === 1 ? '' : 's'}: ${left.slice(0, 6).join(' ')}${left.length > 6 ? ` And ${left.length - 6} more.` : ''}`)
  }
  out.sort((x, y) => x.day_index - y.day_index || x.start_time.localeCompare(y.start_time))
  return { suggestions: labelQc(out, ctx), notes }
}

// Which of the day's QC / passenger side prep people are labeled QC. First enough of them
// to keep one QC on all day, then a second wherever that never makes three; the others are
// labeled for prep. QC shifts already on the schedule, and people who only work QC, count first.
export function labelQc(list: Suggestion[], ctx: Ctx): Suggestion[] {
  const who = new Map(ctx.people.map((p) => [p.id, p]))
  const flexible = (s: Suggestion) => { const p = who.get(s.employee_id); return !!p && canPrep(p) }
  const span = (s: Suggestion): [number, number] => [toMin(s.start_time), toMin(s.end_time)]
  const asPrep = new Set<Suggestion>()
  for (const d of ctx.days) {
    const flex = list.filter((s) => s.day_index === d.index && flexible(s))
    if (!flex.length) continue
    const qc: [number, number][] = [
      ...ctx.fixed.filter((f) => f.date === d.date && !f.site && !f.lunch && QC_ROLE.test(f.role ?? '')).map((f): [number, number] => {
        const a = toMin(f.start)
        const b = toMin(f.end)
        return [a, b <= a ? b + 1440 : b]
      }),
      ...list.filter((s) => s.day_index === d.index && !flexible(s) && QC_ROLE.test(s.role_label ?? '')).map(span),
    ]
    const onAt = (t: number) => qc.filter(([a, b]) => a <= t && t < b).length
    // The most QC on at once during a shift: only changes where one starts.
    const room = ([a, b]: [number, number]) => Math.max(onAt(a), ...qc.filter(([x]) => x > a && x < b).map(([x]) => onAt(x))) < MAX_QC
    const left = [...flex].sort((x, y) => span(x)[0] - span(y)[0] || span(y)[1] - span(x)[1])
    const take = (s: Suggestion) => { qc.push(span(s)); left.splice(left.indexOf(s), 1) }
    const end = Math.max(...flex.map((s) => span(s)[1]))
    let t = Math.min(...flex.map((s) => span(s)[0]))
    while (t < end) {
      if (onAt(t)) { t = Math.max(...qc.filter(([a, b]) => a <= t && t < b).map(([, b]) => b)); continue }
      const next = left.filter((s) => span(s)[0] <= t && span(s)[1] > t && room(span(s))).sort((x, y) => span(y)[1] - span(x)[1])[0]
      if (next) take(next)
      else t = Math.min(end, ...[...left.map((s) => span(s)[0]), ...qc.map(([a]) => a)].filter((x) => x > t))
    }
    for (const s of [...left]) if (room(span(s))) take(s)
    for (const s of left) asPrep.add(s)
  }
  return list.map((s) => {
    if (!asPrep.has(s)) return s
    const label = SHIFT_LABELS.find((l) => (s.role_label ?? '').endsWith(' - ' + l))
    return { ...s, role_label: roleFor(QC_EXTRA, label) }
  })
}

// ---- checks ---------------------------------------------------------------------------

// over_40: people over their weekly hours (40 for hourly, or their card's at most);
// over_days: people working more days than their card allows.
// over_hours: paid hours beyond the allotment; low: people who could work and got little or
// nothing; hours: the draft's paid hours against the allotment, for the days it covers.
export type Checks = {
  days: { date: string; warnings: string[] }[]; week: string[]; short_slots: number; over_40: number; over_days: number
  over_hours: number; low: number; hours: { scheduled: number; allotted: number } | null
}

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
  // Paid hours in the week, counting days already worked and shifts booked at other sites.
  const { hours, days: daysWorked } = weekTotals(ctx, suggestions)
  let over40 = 0
  let overDays = 0
  for (const p of ctx.people) {
    const h = hours.get(p.id) ?? 0
    const cap = weekCap(p)
    const fromCard = p.card?.max_week_hours != null && cap === p.card.max_week_hours
    if (cap != null && h > cap + 0.01) {
      over40++
      week.push(fromCard
        ? `${p.name} would work ${r1(h)} hours this week, over the ${cap} on their employee card.`
        : `${p.name} would work ${r1(h)} hours this week, over 40.`)
    }
    const min = p.card?.min_week_hours
    if (min != null && h + 0.01 < min) week.push(`${p.name} has ${r1(h)} hours this week, under the ${min} at least on their employee card.`)
    const n = daysWorked.get(p.id)?.size ?? 0
    const maxDays = p.card?.max_days
    if (maxDays != null && n > maxDays) {
      overDays++
      week.push(`${p.name} would work ${n} days this week, more than the ${maxDays} on their employee card.`)
    }
  }
  const pending = ctx.timeOff.filter((t) => t.status === 'pending')
  for (const t of pending) {
    if (!suggestions.some((s) => s.employee_id === t.person && ctx.days[s.day_index]?.date === t.date)) continue
    const p = ctx.people.find((x) => x.id === t.person)
    const d = ctx.days.find((x) => x.date === t.date)
    if (p && d) week.push(`${p.name} is on the draft ${short(d)} but has a pending time-off request that day.`)
  }
  // The site's hours against the plan's, and people left with little or nothing.
  const budget = weekBudget(ctx)
  const scheduled = budget ? budgetUsed(budget, suggestions) : 0
  const overHours = budget ? Math.max(0, scheduled - budget.allotted) : 0
  if (budget && overHours > Math.max(2, budget.allotted * 0.01)) {
    week.push(`This draft uses ${r1(scheduled)} paid hours; the labor plan allots ${budget.allotted} for these days. The rest of the time is needed to meet the requirement.`)
  }
  const room = budget ? roomThisWeek(ctx) : 0
  if (budget && shortSlots && room + budget.onSchedule < budget.allotted) {
    week.push(`The people here can work about ${Math.round(room)} more hours on these days without overtime, and the labor plan allots ${r1(budget.allotted - budget.onSchedule)}: some gaps need more people, not more hours.`)
  }
  const low = suggestions.length ? lowHours(ctx, suggestions) : []
  week.push(...low)
  return {
    days, week, short_slots: shortSlots, over_40: over40, over_days: overDays,
    over_hours: r1(overHours), low: low.filter((x) => / could work /.test(x)).length,
    hours: budget && { scheduled: r1(scheduled), allotted: budget.allotted },
  }
}

// What to send back for a second pass: the gaps, double hours and pending time off.
export function problemsWorthFixing(c: Checks): string[] {
  const out: string[] = []
  for (const d of c.days) for (const w of d.warnings) if (/^Short |No one is scheduled|before the|after the|planning minimum|QC are scheduled/.test(w)) out.push(`${d.date}: ${w}`)
  for (const w of c.week) if (/over 40|labor plan allots| could work but |over the .* on their employee card|more than the .* on their employee card|pending time-off|GM is scheduled/.test(w)) out.push(w)
  return out
}

// Compact draft for the second pass, in the answer's own shape.
export function draftAsAnswer(ctx: Ctx, suggestions: Suggestion[], notes: string[]): Answer {
  const keyOf = new Map(ctx.people.map((p) => [p.id, p.key]))
  const groups = new Map<string, Answer['people'][number]>()
  for (const s of suggestions) {
    const key = keyOf.get(s.employee_id)!
    const g = groups.get(key) ?? { person: key, why: s.rationale, shifts: [] }
    const label = SHIFT_LABELS.find((l) => (s.role_label ?? '').endsWith(' - ' + l)) ?? null
    g.shifts.push({ date: ctx.days[s.day_index].date, start: s.start_time, end: s.end_time, lunch_start: s.lunch_start, label })
    groups.set(key, g)
  }
  return { people: [...groups.values()], notes }
}

