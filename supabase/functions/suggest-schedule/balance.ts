// AI suggest: the step between Claude's draft and the manager. Claude writes a sensible
// week, but adding up 20 people's hours is not its strength, so this does the arithmetic:
//   1. nobody over their weekly limit (40 hours, or their card's) or their days;
//   2. the site's paid hours brought down to the labor plan's allotted hours, taking only
//      time that leaves the requirement met;
//   3. gaps filled by people with room, while there are allotted hours left;
//   4. shifts moved from people with a lot of hours to people with few or none;
//   5. lunches moved where one leaves a gap.
// It only makes changes the draft's own rules allow: availability, time off, one shift a
// day, 4 to 10 hours, MSA shifts to MSAs, an opening and a closing manager, two QC at most.
// Coverage is given up only where the weekly limit leaves no other way.

import { isoWeekday, QC_ROLE, SLOT_MIN, toHHMM, toMin } from '../_shared/staffing.ts'
import {
  canWorkMsa, cardWindow, dayBounds, DEFAULT_CLOSE, DEFAULT_MIN_PEOPLE, DEFAULT_OPEN, dayKind, labelQc, LUNCH_MIN, LUNCH_OVER_MIN,
  midLunch, MIN_SHIFT_MIN, roleFor, SHIFT_LABELS, shiftMenu, type Ctx, type Person, type StdShift, type Suggestion,
} from './draft.ts'
import { alreadyThisWeek, dayLimit, overtimeExempt, r1, weekBudget, weekCap, weekTargets } from './hours.ts'

type Work = { p: Person; day: number; a: number; b: number; lunch: number | null; label: string | null; msa: boolean; why: string }
type Span = { a: number; b: number; lunch: number | null }

const EPS = 0.01
const MSA = /\bmsa\b/i
const LEADER = /\b(gm|agm|manager|supervisor)\b/i
const FLOOR_ALSO = /\b(qc|prep|tunnel|wash|attendant)\b/i
const paid = (w: Span) => (w.b - w.a - (w.lunch == null ? 0 : LUNCH_MIN)) / 60

export function balanceDraft(ctx: Ctx, suggestions: Suggestion[]): { suggestions: Suggestion[]; notes: string[] } {
  if (!suggestions.length) return { suggestions, notes: [] }
  const who = new Map(ctx.people.map((p) => [p.id, p]))
  const work: Work[] = suggestions.flatMap((s) => {
    const p = who.get(s.employee_id)
    if (!p) return []
    return [{
      p, day: s.day_index, a: toMin(s.start_time), b: toMin(s.end_time), lunch: s.lunch_start ? toMin(s.lunch_start) : null,
      label: SHIFT_LABELS.find((l) => (s.role_label ?? '').endsWith(' - ' + l)) ?? null, msa: MSA.test(p.position), why: s.rationale,
    }]
  })

  // ---- coverage ----
  const wdOf = ctx.days.map((d) => isoWeekday(d.date))
  const bounds = ctx.days.map((d) => dayBounds(ctx.rules, d.date))
  const starts: number[][] = []
  const need: number[][] = []
  const have: number[][] = []
  for (const d of ctx.days) {
    const n = new Map<number, number>()
    if (d.slots?.length) for (const s of d.slots) n.set(toMin(s.start), s.need)
    else {
      const typical = ctx.typical.get(wdOf[d.index])
      for (const x of typical?.length ? typical : [{ from: DEFAULT_OPEN, to: DEFAULT_CLOSE, people: DEFAULT_MIN_PEOPLE }]) {
        for (let t = toMin(x.from); t < toMin(x.to); t += SLOT_MIN) n.set(t, x.people)
      }
    }
    starts[d.index] = [...n.keys()].sort((x, y) => x - y)
    need[d.index] = starts[d.index].map((t) => n.get(t)!)
    have[d.index] = starts[d.index].map(() => 0)
  }
  // How much of each half hour a shift works.
  const cover = (day: number, w: Span): number[] =>
    starts[day].map((t) => {
      const cut = (x: number, y: number) => Math.max(0, Math.min(t + SLOT_MIN, y) - Math.max(t, x))
      return (cut(w.a, w.b) - (w.lunch == null ? 0 : cut(w.lunch, w.lunch + LUNCH_MIN))) / SLOT_MIN
    })
  const put = (day: number, w: Span, sign: 1 | -1) => cover(day, w).forEach((c, i) => (have[day][i] += sign * c))
  // Half hours of shortage a change adds (or, below zero, fixes).
  const shortChange = (day: number, out: Span[], add: Span[]): number => {
    const diff = starts[day].map(() => 0)
    for (const w of out) cover(day, w).forEach((c, i) => (diff[i] -= c))
    for (const w of add) cover(day, w).forEach((c, i) => (diff[i] += c))
    return diff.reduce((s, x, i) => s + Math.max(0, need[day][i] - have[day][i] - x) - Math.max(0, need[day][i] - have[day][i]), 0)
  }
  const indexOf = new Map(ctx.days.map((d) => [d.date, d.index]))
  const fixedHere = ctx.fixed.filter((f) => !f.site && ctx.days[indexOf.get(f.date) ?? -1]?.draft)
  for (const f of fixedHere) put(indexOf.get(f.date)!, { a: toMin(f.start), b: toMin(f.end), lunch: null }, f.lunch ? -1 : 1)
  for (const w of work) put(w.day, w, 1)

  // ---- hours ----
  const already = alreadyThisWeek(ctx)
  const hours = new Map(ctx.people.map((p) => [p.id, already.hours.get(p.id) ?? 0]))
  for (const w of work) hours.set(w.p.id, hours.get(w.p.id)! + paid(w))
  const h = (p: Person) => hours.get(p.id)!
  const mine = (p: Person) => work.filter((w) => w.p === p)
  const daysOf = (p: Person) => new Set([...(already.days.get(p.id) ?? []), ...mine(p).map((w) => ctx.days[w.day].date)]).size
  const budget = weekBudget(ctx)
  const used = () => (budget ? budget.onSchedule + work.filter((w) => budget.days.has(w.day)).reduce((s, w) => s + paid(w), 0) : 0)
  const roomFor = (extra: number, over = 0) => !budget || used() + extra <= budget.allotted + over + EPS

  // Everyone's fair share of the hours the draft ends up with (no more than the allotment).
  const exemptHours = work.filter((w) => overtimeExempt(w.p)).reduce((s, w) => s + paid(w), 0)
  const cappedHours = work.filter((w) => !overtimeExempt(w.p)).reduce((s, w) => s + paid(w), 0)
  const targets = weekTargets(ctx, budget ? Math.min(cappedHours, Math.max(0, budget.allotted - budget.onSchedule - exemptHours)) : cappedHours)
  // How far someone's week is from fair: squared, so the furthest off counts most, and
  // having no hours at all is worst.
  const unfair = (p: Person, x: number) => {
    const t = targets.get(p.id)
    if (t == null) return 0
    return (x - t) ** 2 / Math.max(t, 8) + (x < EPS && t > 0 ? 15 : 0)
  }
  const change = (p: Person, by: number) => unfair(p, h(p) + by) - unfair(p, h(p))

  // ---- rules ----
  const canOpen = (p: Person) => {
    const u = ctx.history.get(p.id)
    return p.card?.can_open ?? (p.gm || LEADER.test(p.position) || (!!u && u.opened >= 3 && u.opened / u.days >= 0.25))
  }
  const canClose = (p: Person) => {
    const u = ctx.history.get(p.id)
    return p.card?.can_close ?? (p.gm || LEADER.test(p.position) || (!!u && u.closed >= 3 && u.closed / u.days >= 0.25))
  }
  const opens = (day: number, w: Span) => w.a <= bounds[day][0] + 30
  const closes = (day: number, w: Span) => w.b >= bounds[day][1] - 30
  const fixedSpans = fixedHere.flatMap((f) => { const p = who.get(f.person); return p && !f.lunch ? [{ p, day: indexOf.get(f.date)!, a: toMin(f.start), b: toMin(f.end), lunch: null }] : [] })
  // Taking these shifts off the day and adding those keeps an opening and closing manager
  // whenever there was one.
  const keepsManagers = (day: number, out: Work[], add: { p: Person; span: Span }[]) => {
    const now = [...work.filter((w) => w.day === day), ...fixedSpans.filter((w) => w.day === day)]
    const next = [...now.filter((w) => !out.includes(w as Work)).map((w) => ({ p: w.p, span: w as Span })), ...add]
    if (now.some((w) => opens(day, w) && canOpen(w.p)) && !next.some((x) => opens(day, x.span) && canOpen(x.p))) return false
    if (now.some((w) => closes(day, w) && canClose(w.p)) && !next.some((x) => closes(day, x.span) && canClose(x.p))) return false
    return true
  }
  const off = new Set(ctx.timeOff.map((t) => t.person + '|' + t.date)) // pending too: never move someone onto a day they asked off
  const booked = new Set(ctx.fixed.filter((f) => !f.lunch).map((f) => f.person + '|' + f.date))
  const onlyQc = (p: Person) => QC_ROLE.test(p.position) && !p.card?.also_positions.some((x) => /\bprep\b/i.test(x))
  // Whether someone could work a shift, leaving out shifts they'd be giving up for it.
  const fits = (p: Person, day: number, s: Span, msa: boolean, without: Work[] = []): boolean => {
    if (overtimeExempt(p) || p.gm) return false
    const date = ctx.days[day].date
    const k = p.id + '|' + date
    if (off.has(k) || booked.has(k)) return false
    if (msa ? !canWorkMsa(p) : MSA.test(p.position) && !p.card?.also_positions.some((x) => FLOOR_ALSO.test(x))) return false
    const win = cardWindow(p.card, date)
    if (win === 'off' || (win && (s.a < win[0] || s.b > win[1]))) return false
    const own = mine(p).filter((w) => !without.includes(w))
    if (own.some((w) => w.day === day)) return false
    const gone = without.filter((w) => w.p === p).reduce((n, w) => n + paid(w), 0)
    if (h(p) - gone + paid(s) > (weekCap(p) ?? Infinity) + EPS) return false
    if (new Set([...(already.days.get(p.id) ?? []), ...own.map((w) => ctx.days[w.day].date)]).size + 1 > dayLimit(p)) return false
    if (onlyQc(p) && work.filter((w) => w.day === day && !without.includes(w) && onlyQc(w.p) && w.a < s.b && s.a < w.b).length >= 2) return false
    return true
  }
  // What makes a shift a poor match: a day they never work, far from their usual start, a
  // short night, or taking a specialist's place.
  const mismatch = (p: Person, day: number, s: Span, from?: Person): number => {
    let c = 0
    const u = ctx.history.get(p.id)
    const wd = u?.by_weekday[ctx.days[day].weekday]
    if (u && u.weeks >= 3 && !wd) c += 1.5
    const pref = p.card?.preferred_shift
    const mid = bounds[day][0] + (bounds[day][1] - bounds[day][0]) / 2
    if (pref === 'opener' && s.a > bounds[day][0] + 120) c += 2
    if ((pref === 'closer' || pref === 'evening') && s.a < mid - 60) c += 2
    if (!pref && wd && Math.abs(toMin(wd.start) - s.a) > 150) c += 1.5
    for (const w of mine(p)) {
      if (w.day === day - 1 && s.a + 1440 - w.b < 600) c += 3
      if (w.day === day + 1 && w.a + 1440 - s.b < 600) c += 3
    }
    if (from && from.position !== p.position && /\b(qc|prep|supervisor|agm|tunnel)\b/i.test(from.position)) c += 1
    return c
  }

  // ---- changes ----
  const remove = (w: Work) => { work.splice(work.indexOf(w), 1); put(w.day, w, -1); hours.set(w.p.id, h(w.p) - paid(w)) }
  const insert = (w: Work) => { work.push(w); put(w.day, w, 1); hours.set(w.p.id, h(w.p) + paid(w)) }
  const reshape = (w: Work, s: Span) => { remove(w); insert({ ...w, ...s, label: w.label === 'Opener' && !opens(w.day, s) && s.a !== w.a ? null : w.label === 'Closer' && s.b !== w.b && !closes(w.day, s) ? null : w.label }) }
  // The same shift with other ends. Lunch stays where it was when it still fits.
  const spanOf = (a: number, b: number, lunch: number | null): Span => {
    if (b - a <= LUNCH_OVER_MIN) return { a, b, lunch: null }
    return { a, b, lunch: lunch != null && lunch >= a + 60 && lunch + LUNCH_MIN <= b - 60 ? lunch : midLunch(a, b) }
  }
  // Every way to shorten a shift by whole half hours at one end, down to 4 hours.
  const trims = (w: Work): Span[] => {
    const out: Span[] = []
    for (let cut = 30; w.b - w.a - cut >= MIN_SHIFT_MIN; cut += 30) {
      for (const s of [spanOf(w.a + cut, w.b, w.lunch), spanOf(w.a, w.b - cut, w.lunch)]) if (paid(s) < paid(w) - EPS) out.push(s)
    }
    return out
  }
  type Move = { cost: number; run: () => void }
  const best = (list: Iterable<Move>): Move | null => {
    let b: Move | null = null
    for (const m of list) if (!b || m.cost < b.cost) b = m
    return b
  }

  // 1. The weekly limit and the most days. Hand the shift to someone with room, or shorten
  // it, or take it out: whichever costs the week least.
  let limited = 0
  for (const p of ctx.people) {
    const cap = weekCap(p) ?? Infinity
    const maxDays = p.card?.max_days ?? Infinity
    for (let guard = 0; guard < 40; guard++) {
      const over = h(p) - cap
      const overDays = daysOf(p) > maxDays
      if ((over <= EPS && !overDays) || !mine(p).length) break
      const moves: Move[] = []
      for (const w of mine(p)) {
        const size = paid(w)
        const notEnough = size < over - EPS ? 3 : 0
        const lead = keepsManagers(w.day, [w], []) ? 0 : 20
        moves.push({ cost: 2 + 2 * shortChange(w.day, [w], []) + change(p, -size) + lead + notEnough, run: () => remove(w) })
        for (const q of ctx.people) {
          if (q === p || !fits(q, w.day, w, w.msa)) continue
          const leadQ = keepsManagers(w.day, [w], [{ p: q, span: w }]) ? 0 : 20
          moves.push({ cost: change(p, -size) + change(q, size) + mismatch(q, w.day, w, p) + leadQ + notEnough, run: () => { remove(w); insert({ ...w, p: q, why: 'Takes a shift from someone at their weekly limit' }) } })
        }
        if (overDays) continue
        for (const s of trims(w)) {
          const cut = size - paid(s)
          const leadT = keepsManagers(w.day, [w], [{ p, span: s }]) ? 0 : 20
          moves.push({ cost: 1 + 2 * shortChange(w.day, [w], [s]) + change(p, -cut) + leadT + (cut < over - EPS ? 3 : 0) + Math.max(0, cut - over) * 0.3, run: () => reshape(w, s) })
        }
      }
      best(moves)!.run()
      limited++
    }
  }

  // 2. Down to the allotted hours, from time the requirement doesn't need.
  const overDay = (day: number) => work.filter((w) => w.day === day).reduce((s, w) => s + paid(w), 0) > (ctx.days[day].hours_to_allot ?? Infinity)
  let saved = 0
  const trimToBudget = () => {
    if (!budget) return
    for (let guard = 0; guard < 80; guard++) {
      const over = used() - budget.allotted
      if (over <= 0.25) return
      const moves: Move[] = []
      for (const w of work) {
        if (!budget.days.has(w.day) || overtimeExempt(w.p) || w.p.gm) continue
        const least = w.p.card?.min_week_hours ?? 0
        const options: (Span | null)[] = [null, ...trims(w)]
        for (const s of options) {
          const cut = paid(w) - (s ? paid(s) : 0)
          if (cut > over + 1 || (least && h(w.p) - cut < least)) continue
          const cost = change(w.p, -cut) + (s ? 0.5 : 0) + (overDay(w.day) ? 0 : 1) - 2 * Math.min(cut, over)
          if (cost >= 2) continue
          if (shortChange(w.day, [w], s ? [s] : []) > EPS || !keepsManagers(w.day, [w], s ? [{ p: w.p, span: s }] : [])) continue
          moves.push({ cost, run: () => { saved += cut; if (s) reshape(w, s); else remove(w) } })
        }
      }
      const m = best(moves)
      if (!m) return
      m.run()
    }
  }
  trimToBudget()

  // 3. Gaps, while the allotment has hours left: a standard shift for someone with room.
  // For someone with no shifts at all, any standard shift the allotment has room for.
  // Two part-time shifts join the standard ones here: a short morning, and an MSA evening for
  // MSAs who are only free after school or another job.
  const withMsa = ctx.people.some(canWorkMsa)
  const menus = ctx.days.map((d): StdShift[] => {
    if (!d.draft) return []
    const [open, close] = bounds[d.index]
    return [
      ...shiftMenu(ctx.rules, dayKind(d.date), withMsa).filter((m) => !/^(Management|GM|Sunday full)/.test(m.name)),
      { name: 'Short morning', start: toHHMM(open), end: toHHMM(open + 5 * 60), who: 'any position', label: 'Opener' },
      ...(withMsa ? [{ name: 'MSA evening', start: toHHMM(close - 270), end: toHHMM(close), who: 'MSA', label: 'Closer' } as StdShift] : []),
    ]
  })
  let filled = 0
  const addShifts = (forNobody: boolean) => {
    for (let guard = 0; guard < 25; guard++) {
      const moves: Move[] = []
      for (const d of ctx.days) {
        if (!d.draft) continue
        const gap = have[d.index].some((x, i) => need[d.index][i] - x > 0.5)
        if (!gap && !forNobody) continue
        for (const m of menus[d.index]) {
          for (const p of ctx.people) {
            if (overtimeExempt(p) || p.gm || (forNobody && h(p) > EPS)) continue
            const win = cardWindow(p.card, d.date)
            if (win === 'off') continue
            const a = Math.max(toMin(m.start), win ? win[0] : 0)
            const b = Math.min(toMin(m.end), win ? win[1] : 1440)
            if (b - a < MIN_SHIFT_MIN) continue
            const s = spanOf(a, b, null)
            if (!roomFor(paid(s))) continue
            const msa = m.who === 'MSA'
            const fixes = -shortChange(d.index, [], [s])
            if (!forNobody && fixes < paid(s) * 0.8) continue // a good part of it has to fill the gap
            const cost = change(p, paid(s)) + mismatch(p, d.index, s) - fixes
            if (cost >= 0 || !fits(p, d.index, s, msa)) continue
            const label = m.label === 'Opener' && a === toMin(m.start) ? 'Opener' : m.label === 'Closer' && b === toMin(m.end) ? 'Closer' : null
            moves.push({ cost, run: () => insert({ p, day: d.index, ...s, label, msa, why: forNobody ? 'Added so everyone available gets hours' : 'Fills a gap' }) })
          }
        }
      }
      const m = best(moves)
      if (!m) return
      m.run()
      filled++
    }
  }
  addShifts(false)

  // 4. An even week: move a shift, trade two on the same day, or split a long one, from
  // someone above their fair share to someone below it, while it makes the week fairer. A
  // split pays for the lunch hour it does away with, so it may pass the allotment by 2 hours
  // for a moment; each round ends by trimming back.
  let evened = 0
  for (let round = 0; round < 3; round++) {
    const before = evened
    for (let guard = 0; guard < 80; guard++) {
      let top: { gain: number; run: () => void } | null = null
      const offer = (gain: number, ok: () => boolean, run: () => void) => { if (gain > (top?.gain ?? 1.5) && ok()) top = { gain, run } }
      const takers = ctx.people.filter((p) => !overtimeExempt(p) && !p.gm && h(p) < (targets.get(p.id) ?? 0) - 1)
      for (const w of work) {
        const from = w.p
        if (overtimeExempt(from) || from.gm || h(from) <= (targets.get(from.id) ?? 0)) continue
        const least = from.card?.min_week_hours ?? 0
        const size = paid(w)
        for (const q of takers) {
          if (q === from) continue
          const theirs = work.find((x) => x.p === q && x.day === w.day)
          const why = 'Evens out hours across the team'
          if (theirs) {
            const diff = size - paid(theirs)
            if (diff <= EPS || h(from) - diff < least) continue
            offer(-change(from, -diff) - change(q, diff) - mismatch(q, w.day, w, from) - mismatch(from, w.day, theirs, q),
              () => fits(q, w.day, w, w.msa, [theirs]) && fits(from, w.day, theirs, theirs.msa, [w]) && keepsManagers(w.day, [w, theirs], [{ p: q, span: w }, { p: from, span: theirs }]),
              () => { remove(w); remove(theirs); insert({ ...w, p: q, why }); insert({ ...theirs, p: from }) })
            continue
          }
          if (h(from) - size >= least) {
            offer(-change(from, -size) - change(q, size) - mismatch(q, w.day, w, from),
              () => fits(q, w.day, w, w.msa) && keepsManagers(w.day, [w], [{ p: q, span: w }]),
              () => { remove(w); insert({ ...w, p: q, why }) })
          }
          // Split into two pieces of 4 to 6 hours, neither needing a lunch.
          for (let c = w.a + MIN_SHIFT_MIN; c <= w.b - MIN_SHIFT_MIN; c += 30) {
            const first: Span = { a: w.a, b: c, lunch: null }
            const second: Span = { a: c, b: w.b, lunch: null }
            if (c - w.a > LUNCH_OVER_MIN || w.b - c > LUNCH_OVER_MIN) continue
            const extra = paid(first) + paid(second) - size
            for (const [keep, give] of [[first, second], [second, first]]) {
              const lose = size - paid(keep)
              if (h(from) - lose < least) continue
              offer(-change(from, -lose) - change(q, paid(give)) - mismatch(q, w.day, give, from) - 2.5,
                () => roomFor(extra, 2) && fits(q, w.day, give, w.msa) && keepsManagers(w.day, [w], [{ p: from, span: keep }, { p: q, span: give }]),
                () => {
                  const labelFor = (s: Span) => (w.label === 'Opener' && s === first) || (w.label === 'Closer' && s === second) ? w.label : null
                  remove(w)
                  insert({ ...w, ...keep, label: labelFor(keep) })
                  insert({ ...w, ...give, p: q, label: labelFor(give), why })
                })
            }
          }
        }
      }
      if (!top) break
      ;(top as { run: () => void }).run()
      evened++
    }
    trimToBudget()
    if (evened === before) break
  }
  addShifts(true)
  trimToBudget()

  // 5. Gaps a lunch leaves: move a lunch on that day up to 90 minutes, when it closes one.
  for (const d of ctx.days) {
    if (!d.draft) continue
    for (let guard = 0; guard < 10; guard++) {
      if (!have[d.index].some((x, i) => need[d.index][i] - x > 0.25)) break
      const moves: Move[] = []
      for (const w of work) {
        if (w.day !== d.index || w.lunch == null) continue
        for (let by = -90; by <= 90; by += 30) {
          const lunch = w.lunch + by
          if (!by || lunch < w.a + 120 || lunch + LUNCH_MIN > w.b - 120) continue
          const s: Span = { a: w.a, b: w.b, lunch }
          const gain = -shortChange(d.index, [w], [s])
          if (gain > EPS) moves.push({ cost: Math.abs(by) / 60 - 4 * gain, run: () => reshape(w, s) })
        }
      }
      const m = best(moves)
      if (!m) break
      m.run()
    }
  }

  const notes: string[] = []
  const times = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
  if (limited) notes.push(`Made ${times(limited, 'change', 'changes')} so no one goes over their weekly hours or days, counting hours already worked this week.`)
  if (saved >= 0.5) notes.push(`Took out ${r1(saved)} hours the requirement didn't need, to stay near the allotted hours.`)
  if (filled) notes.push(`Added ${times(filled, 'shift', 'shifts')} for people with room in their week.`)
  if (evened) notes.push(`Moved ${times(evened, 'shift', 'shifts')} to spread hours more evenly.`)

  const out = work.map((w): Suggestion => ({
    employee_id: w.p.id,
    day_index: w.day,
    start_time: toHHMM(w.a),
    end_time: toHHMM(w.b),
    lunch_start: w.lunch == null ? null : toHHMM(w.lunch),
    lunch_end: w.lunch == null ? null : toHHMM(w.lunch + LUNCH_MIN),
    role_label: roleFor(w.msa && !MSA.test(w.p.position) ? 'MSA' : w.p.position, w.label).slice(0, 40),
    rationale: w.why,
  }))
  out.sort((x, y) => x.day_index - y.day_index || x.start_time.localeCompare(y.start_time))
  return { suggestions: labelQc(out, ctx), notes }
}
