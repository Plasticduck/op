// AI suggest: everyone's hours for the week, the site's allotted hours, and what a fair
// week looks like for each person. Pure functions used by the prompt's data (draft.ts),
// the checks (draft.ts) and the step that evens a draft out (balance.ts).

import { intervalHours, isoWeekday, toMin, workingIntervals, type PlannedShift } from '../_shared/staffing.ts'
import { cardWindow, LUNCH_MIN, LUNCH_OVER_MIN, MAX_SHIFT_MIN, MIN_SHIFT_MIN, type Ctx, type Person, type Suggestion } from './draft.ts'

export const MAX_HOURLY_WEEK = 40
const MANAGEMENT = /\b(gm|agm|manager)\b/i
export const r1 = (n: number) => Math.round(n * 10) / 10

// Salaried management is the only group without a 40-hour limit. "Salaried" is partly a
// guess (no hourly rate on the roster), so a Prep or an MSA with no rate still stops at 40.
export const overtimeExempt = (p: Person) => p.pay === 'salaried' && (p.gm || MANAGEMENT.test(p.position))

export function weekCap(p: Person): number | null {
  const max = p.card?.max_week_hours ?? null
  if (overtimeExempt(p)) return max
  return max == null ? MAX_HOURLY_WEEK : Math.min(max, MAX_HOURLY_WEEK)
}

export const paidOf = (s: { start_time: string; end_time: string; lunch_start: string | null; lunch_end: string | null }) =>
  (toMin(s.end_time) - toMin(s.start_time) - (s.lunch_start && s.lunch_end ? toMin(s.lunch_end) - toMin(s.lunch_start) : 0)) / 60

// Each person's paid hours and days so far this week, before the draft: days already worked
// (ctx.worked, in place of what was scheduled that day) and shifts on this or another
// site's schedule, lunches off.
export function alreadyThisWeek(ctx: Ctx): { hours: Map<string, number>; days: Map<string, Set<string>> } {
  const hours = new Map<string, number>()
  const days = new Map<string, Set<string>>()
  const add = (person: string, date: string, h: number) => {
    if (h <= 0) return
    hours.set(person, (hours.get(person) ?? 0) + h)
    days.set(person, (days.get(person) ?? new Set()).add(date))
  }
  const byDay = new Map<string, PlannedShift[]>()
  for (const f of ctx.fixed) {
    const k = f.person + '|' + f.date
    if (!ctx.worked?.has(k)) byDay.set(k, [...(byDay.get(k) ?? []), { ...f, gm: false } as PlannedShift])
  }
  for (const [k, list] of byDay) {
    const [person, date] = k.split('|')
    for (const ivs of workingIntervals(list).values()) add(person, date, intervalHours(ivs))
  }
  for (const [k, h] of ctx.worked ?? []) {
    const [person, date] = k.split('|')
    add(person, date, h)
  }
  return { hours, days }
}

export function weekTotals(ctx: Ctx, suggestions: Suggestion[]) {
  const t = alreadyThisWeek(ctx)
  for (const s of suggestions) {
    t.hours.set(s.employee_id, (t.hours.get(s.employee_id) ?? 0) + paidOf(s))
    t.days.set(s.employee_id, (t.days.get(s.employee_id) ?? new Set()).add(ctx.days[s.day_index].date))
  }
  return t
}

// The labor plan's allotted hours for the days being drafted, and how many of them shifts
// already on this site's schedule use. null: the site has no plan to hold the draft to.
export type Budget = { allotted: number; onSchedule: number; days: Set<number> }
export function weekBudget(ctx: Ctx): Budget | null {
  const planned = ctx.days.filter((d) => d.draft && d.hours_to_allot != null)
  if (!planned.length) return null
  const dates = new Set(planned.map((d) => d.date))
  let onSchedule = 0
  const byDate = new Map<string, PlannedShift[]>()
  for (const f of ctx.fixed) if (!f.site && dates.has(f.date)) byDate.set(f.date, [...(byDate.get(f.date) ?? []), { ...f, gm: false } as PlannedShift])
  for (const list of byDate.values()) for (const ivs of workingIntervals(list).values()) onSchedule += intervalHours(ivs)
  return { allotted: r1(planned.reduce((s, d) => s + (d.hours_to_allot ?? 0), 0)), onSchedule: r1(onSchedule), days: new Set(planned.map((d) => d.index)) }
}
export const budgetUsed = (b: Budget, suggestions: Suggestion[]) =>
  b.onSchedule + suggestions.filter((s) => b.days.has(s.day_index)).reduce((n, s) => n + paidOf(s), 0)

// The days someone could still be given a shift, with the most paid hours each could hold.
export function openDays(ctx: Ctx, p: Person): { index: number; paid: number }[] {
  const out: { index: number; paid: number }[] = []
  for (const d of ctx.days) {
    if (!d.draft) continue
    if (ctx.timeOff.some((t) => t.person === p.id && t.date === d.date && t.status === 'approved')) continue
    if (ctx.fixed.some((f) => f.person === p.id && f.date === d.date && !f.lunch)) continue
    const w = cardWindow(p.card, d.date)
    if (w === 'off') continue
    const len = Math.min(w ? w[1] - w[0] : MAX_SHIFT_MIN, 9 * 60)
    if (len < MIN_SHIFT_MIN) continue
    out.push({ index: d.index, paid: (len > LUNCH_OVER_MIN ? len - LUNCH_MIN : len) / 60 })
  }
  return out
}

export const DEFAULT_MAX_DAYS = 5
export const dayLimit = (p: Person) => p.card?.max_days ?? DEFAULT_MAX_DAYS

// What someone usually works in a week: their history, shaped by their card.
function usualHours(ctx: Ctx, p: Person): number {
  const avg = ctx.history.get(p.id)?.avg_week_hours ?? null
  const kind = p.card?.employment
  let h = avg ?? (kind === 'full_time' ? 34 : kind === 'part_time' ? 18 : 24)
  if (kind === 'full_time') h = Math.max(h, 30)
  if (kind === 'part_time') h = Math.min(h, 29)
  return Math.max(h, 8)
}

// A fair week for each person: hours for the whole week (what they already have included),
// in proportion to what they usually work, adding up to the hours there are to give and
// never past their limit, their days or their availability. pool: paid hours to share
// among everyone with a 40-hour limit; left out, usual hours are used as they are.
export function weekTargets(ctx: Ctx, pool?: number): Map<string, number> {
  const already = alreadyThisWeek(ctx)
  const list = ctx.people.filter((p) => !overtimeExempt(p)).map((p) => {
    const has = already.hours.get(p.id) ?? 0
    const free = Math.max(0, dayLimit(p) - (already.days.get(p.id)?.size ?? 0))
    const open = openDays(ctx, p).map((d) => d.paid).sort((a, b) => b - a).slice(0, free).reduce((s, h) => s + h, 0)
    const room = Math.max(0, Math.min((weekCap(p) ?? MAX_HOURLY_WEEK) - has, open))
    return { p, has, room, usual: usualHours(ctx, p), least: p.card?.min_week_hours ?? 0 }
  })
  const share = (x: (typeof list)[number], k: number) => Math.min(x.room, Math.max(0, Math.max(k * x.usual, x.least) - x.has))
  let k = 1
  if (pool != null) {
    let lo = 0
    let hi = 6
    for (let i = 0; i < 40; i++) {
      k = (lo + hi) / 2
      if (list.reduce((s, x) => s + share(x, k), 0) < pool) lo = k
      else hi = k
    }
  }
  return new Map(list.map((x) => [x.p.id, r1(x.has + share(x, k))]))
}

// About how many more paid hours the roster can work on the drafted days with no one over
// their limit.
export function roomThisWeek(ctx: Ctx): number {
  const already = alreadyThisWeek(ctx)
  const targets = weekTargets(ctx, 1e6)
  let sum = 0
  for (const p of ctx.people) {
    if (overtimeExempt(p)) sum += Math.min(openDays(ctx, p).length, dayLimit(p)) * 9
    else sum += Math.max(0, (targets.get(p.id) ?? 0) - (already.hours.get(p.id) ?? 0))
  }
  return r1(sum)
}

// Hours to share before there is a draft: the allotment, less what's already on the
// schedule and what salaried management will use of it.
export function poolBeforeDraft(ctx: Ctx): number | undefined {
  const b = weekBudget(ctx)
  if (!b) return undefined
  let management = 0
  for (const p of ctx.people) {
    if (!overtimeExempt(p)) continue
    const open = openDays(ctx, p).filter((d) => !p.gm || (isoWeekday(ctx.days[d.index].date) >= 2 && isoWeekday(ctx.days[d.index].date) <= 6))
    management += Math.min(open.length, dayLimit(p)) * 9
  }
  return Math.max(0, b.allotted - b.onSchedule - management)
}

// People the draft leaves with nothing, or with well under a fair week, and why. "could
// work" marks the ones another pass might fix.
export function lowHours(ctx: Ctx, suggestions: Suggestion[]): string[] {
  const t = weekTotals(ctx, suggestions)
  const pool = suggestions.filter((s) => { const p = ctx.people.find((x) => x.id === s.employee_id); return p && !overtimeExempt(p) }).reduce((n, s) => n + paidOf(s), 0)
  const targets = weekTargets(ctx, pool)
  const out: string[] = []
  const away: string[] = []
  for (const p of ctx.people) {
    if (overtimeExempt(p)) continue
    const h = t.hours.get(p.id) ?? 0
    const fair = targets.get(p.id) ?? 0
    if (h > 0) {
      if (fair >= 10 && h < fair * 0.5) out.push(`${p.name} could work more: ${r1(h)} hours this week, where an even share would be about ${Math.round(fair)}.`)
      continue
    }
    if (!openDays(ctx, p).length) away.push(p.name)
    else out.push(`${p.name} could work but has no shifts this week: nothing open fits their hours and position.`)
  }
  if (away.length) out.push(`Not scheduled because their card or time off leaves no day open: ${away.join(', ')}.`)
  return out
}
