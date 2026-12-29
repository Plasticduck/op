// deno test --no-lock supabase/functions/suggest-schedule/balance_test.ts
import { assert, assertEquals } from 'jsr:@std/assert@1'
import { dayCoverage, spanSlots, toMin, type SiteRules } from '../_shared/staffing.ts'
import { balanceDraft } from './balance.ts'
import { budgetUsed, overtimeExempt, weekBudget, weekCap, weekTargets, weekTotals } from './hours.ts'
import { cardFor, cardWindow, checkDraft, cleanDraft, snapshot, type Card, type Ctx, type DayInfo, type Person, type RawShift } from './draft.ts'

const rules: SiteRules = {
  site_number: 1, family: 'standard_qc', original_class: 'QC', market: 'lubbock',
  first_open: '07:00', last_close: '20:30', weekday_open: '07:00', weekday_close: '19:00',
  sunday_open: '11:30', sunday_close: '19:00', sunday_prep_minutes: 60,
  opening_min: 2, third_at: '07:30', core_from: '08:00', core_until: null, core_min: 4, closing_min: 3,
  sunday_min: null, extra_trigger: 30, second_prep_trigger: 38, cars_per_person: null, max_people: 6,
  gm_weekly_target: 45, flags: [], notes: '',
}
const WEEK = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']
const NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const person = (n: number, position = 'Wash Attendant', over: Partial<Person> = {}): Person =>
  ({ id: 'e' + n, key: 'p' + n, name: 'Person ' + n, pay: 'hourly', gm: false, title: position, position, position_set: true, card: null, ...over })
const card = (row: Record<string, unknown>): Card => cardFor(row)!
const evenings = { availability: Object.fromEntries([1, 2, 3, 4, 5, 6].map((d) => [d, { from: '16:00', to: '20:30' }]).concat([[7, { off: true }]] as never)) }

// 14 people; Monday is over when midweek.
function ctxOf(midweek = true, over: Partial<Ctx> = {}): Ctx {
  const days: DayInfo[] = WEEK.map((date, index) => {
    if (midweek && index === 0) return { index, date, weekday: NAMES[0], draft: false, why_not: 'past' }
    const slots = dayCoverage(rules, index + 1, () => 25)
    const need = slots.reduce((s, x) => s + x.need, 0) / 2
    return { index, date, weekday: NAMES[index], draft: true, slots, span: spanSlots(slots), hours_to_allot: need + Math.round(need / 8) }
  })
  const people = [
    person(1, 'GM', { pay: 'salaried', gm: true }), person(2, 'Supervisor'), person(3, 'Supervisor'),
    ...Array.from({ length: 9 }, (_, i) => person(4 + i)),
    person(13, 'Prep', { pay: 'salaried' }), // no pay rate on the roster, not management
    person(14, 'Wash Attendant', { card: card(evenings) }), // evenings only
    person(15, 'Wash Attendant', { card: card({ availability: Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((d) => [d, { off: true }])) }) }),
  ]
  return { site: 'MW01', weekStart: WEEK[0], rules, days, people, history: new Map(), typical: new Map(), timeOff: [], fixed: [], sources: [], ...over }
}
// The same few people every day, the way a lazy draft comes back.
function lazy(ctx: Ctx, keys = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p13']) {
  const shifts: RawShift[] = ctx.days.filter((d) => d.draft).flatMap((d) => keys.map((k, i): RawShift => {
    const [start, end] = d.index === 6 ? (i % 2 ? ['13:00', '20:30'] : ['10:30', '18:00']) : i % 2 ? ['12:00', '20:30'] : ['07:00', '16:00']
    return { person: k, date: d.date, start, end, lunch_start: null, role: null, why: '' }
  }))
  return cleanDraft({ shifts, notes: [] }, ctx).suggestions
}
const totals = (ctx: Ctx, list: ReturnType<typeof lazy>) => weekTotals(ctx, list).hours

Deno.test('weekCap: 40 for everyone but salaried management, less when the card says', () => {
  assertEquals(weekCap(person(1)), 40)
  assertEquals(weekCap(person(1, 'Prep', { pay: 'salaried' })), 40)
  assertEquals(weekCap(person(1, 'MSA', { pay: 'salaried' })), 40)
  assertEquals(weekCap(person(1, 'AGM', { pay: 'salaried' })), null)
  assertEquals(weekCap(person(1, 'AGM')), 40)
  assertEquals(weekCap(person(1, 'QC', { card: card({ max_week_hours: 20 }) })), 20)
})

Deno.test('hours already worked this week count toward 40, in place of what was scheduled', () => {
  const ctx = ctxOf(true, {
    worked: new Map([['e4|' + WEEK[0], 8.5]]),
    fixed: [{ person: 'e4', date: WEEK[0], start: '07:00', end: '12:00', role: null, lunch: false, site: null }, { person: 'e5', date: WEEK[0], start: '07:00', end: '16:00', role: null, lunch: false, site: null },
      { person: 'e5', date: WEEK[0], start: '11:00', end: '12:00', role: 'Lunch', lunch: true, site: null }],
  })
  const h = totals(ctx, [])
  assertEquals(h.get('e4'), 8.5)
  assertEquals(h.get('e5'), 8)
  const five = lazy(ctx, ['p4']).slice(0, 5) // five more days on top
  assert(checkDraft(ctx, five).over_40 === 1)
  assert(totals(ctx, balanceDraft(ctx, five).suggestions).get('e4')! <= 40)
})

Deno.test('balanceDraft: no overtime, inside the allotted hours, nobody who can work left out', () => {
  for (const midweek of [true, false]) {
    const ctx = ctxOf(midweek, midweek ? { worked: new Map(['e2', 'e3', 'e4', 'e5'].map((p) => [p + '|' + WEEK[0], 8])) } : {})
    const before = lazy(ctx)
    assert(checkDraft(ctx, before).over_40 > 0)
    const { suggestions } = balanceDraft(ctx, before)
    const c = checkDraft(ctx, suggestions)
    assertEquals(c.over_40, 0)
    // Only the evenings-only person may stay under an even share, and is named when so.
    assertEquals(c.week.filter((w) => / could work /.test(w) && !/^Person 14 could work more/.test(w)), [])
    const b = weekBudget(ctx)!
    assert(budgetUsed(b, suggestions) <= b.allotted + 2, `${budgetUsed(b, suggestions)} of ${b.allotted}`)
    const h = totals(ctx, suggestions)
    for (const p of ctx.people) {
      if (overtimeExempt(p)) continue
      if (p.id === 'e15') assertEquals(h.get(p.id) ?? 0, 0)
      else assert((h.get(p.id) ?? 0) >= 4, `${p.id} has ${h.get(p.id)}`)
    }
    // The person with no days open is explained, not flagged as a problem.
    assert(c.week.some((w) => /no day open: Person 15\./.test(w)))
  }
})

Deno.test('balanceDraft: keeps to availability, one shift a day, 4 to 10 hours, and a manager at each end', () => {
  const ctx = ctxOf(false, { timeOff: [{ person: 'e7', date: WEEK[2], status: 'approved' }, { person: 'e8', date: WEEK[3], status: 'pending' }] })
  const { suggestions } = balanceDraft(ctx, lazy(ctx))
  const seen = new Set<string>()
  for (const s of suggestions) {
    const p = ctx.people.find((x) => x.id === s.employee_id)!
    const date = ctx.days[s.day_index].date
    const [a, b] = [toMin(s.start_time), toMin(s.end_time)]
    assert(!seen.has(p.id + date))
    seen.add(p.id + date)
    assert(b - a >= 240 && b - a <= 600)
    assertEquals(!!s.lunch_start, b - a > 360)
    const w = cardWindow(p.card, date)
    assert(w !== 'off' && (!w || (a >= w[0] && b <= w[1])))
    assert(!ctx.timeOff.some((t) => t.person === p.id && t.date === date))
  }
  const leads = new Set(['e1', 'e2', 'e3'])
  for (const d of ctx.days) {
    const day = suggestions.filter((s) => s.day_index === d.index && leads.has(s.employee_id))
    assert(day.some((s) => s.end_time === '20:30') || day.length < 2, d.date + ' has no closing manager')
  }
})

Deno.test('balanceDraft: MSA shifts stay with MSAs', () => {
  const ctx = ctxOf(false)
  ctx.people[3] = person(4, 'MSA')
  ctx.people[4] = person(5, 'MSA')
  const { suggestions } = balanceDraft(ctx, lazy(ctx, ['p1', 'p2', 'p3', 'p4', 'p6']))
  const h = totals(ctx, suggestions)
  assert(h.get('e4')! <= 40)
  assert((h.get('e5') ?? 0) > 0) // the other MSA picks some up
  for (const s of suggestions) assertEquals(/^MSA/.test(s.role_label ?? ''), s.employee_id === 'e4' || s.employee_id === 'e5')
})

Deno.test('balanceDraft: a draft that is already fair is left alone', () => {
  const ctx = ctxOf(false)
  ctx.people = ctx.people.slice(3, 6)
  ctx.days.forEach((d) => { d.slots = undefined; d.span = undefined; d.hours_to_allot = undefined; d.draft = d.index < 4 })
  for (let wd = 1; wd <= 4; wd++) ctx.typical.set(wd, [{ from: '07:00', to: '16:00', people: 2 }])
  const fair: RawShift[] = [0, 1, 2, 3].flatMap((i) => ['p4', 'p5', 'p6'].map((k, n) => ({ person: k, date: WEEK[i], start: '07:00', end: '16:00', lunch_start: ['10:00', '11:00', '12:00'][n], role: 'Wash Attendant - Opener', why: '' })))
  const before = cleanDraft({ shifts: fair, notes: [] }, ctx).suggestions
  const r = balanceDraft(ctx, before)
  assertEquals(r.notes, [])
  assertEquals(r.suggestions, before)
})

Deno.test('weekTargets: in proportion to usual hours, inside limits and open days, adding up to the hours there are', () => {
  const ctx = ctxOf(false)
  const t = weekTargets(ctx, 200)
  assertEquals(t.has('e1'), false)
  assertEquals(t.get('e15'), 0)
  assert(Math.abs([...t.values()].reduce((a, b) => a + b, 0) - 200) < 2)
  for (const h of t.values()) assert(h <= 40)
})

Deno.test('snapshot: Claude sees the week allotment and each person hours left', () => {
  const ctx = ctxOf(true, { worked: new Map([['e4|' + WEEK[0], 8]]) })
  const s = snapshot(ctx)
  assert(s.week_hours!.allotted > 0)
  const p4 = s.people.find((p) => p.id === 'p4') as Record<string, unknown>
  assertEquals([p4.hours_so_far, p4.hours_left], [8, 32])
  assert(Number(p4.aim_for) > 8)
  assertEquals('hours_left' in s.people[0], false) // the salaried GM
})
