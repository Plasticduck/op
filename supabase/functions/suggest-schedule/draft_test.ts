// deno test --no-lock supabase/functions/suggest-schedule/draft_test.ts
import { assert, assertEquals } from 'jsr:@std/assert@1'
import { dayCoverage, spanSlots, type SiteRules } from '../_shared/staffing.ts'
import {
  answerSchema, cardFor, cardSnapshot, checkDraft, cleanDraft, DEFAULT_MIN_PEOPLE, draftAsAnswer, fitLength, flattenAnswer, labelQc, MAX_SHIFT_MIN, mergeSources, midLunch, MIN_SHIFT_MIN,
  parseTime, positionOf, problemsWorthFixing, runs, shiftMenu, snapshot, summarize, titleFor, typicalCoverage,
  type Card, type Ctx, type DayInfo, type Person, type RawShift, type WorkDay,
} from './draft.ts'

const rules: SiteRules = {
  site_number: 1, family: 'standard_qc', original_class: 'QC', market: 'lubbock',
  first_open: '07:00', last_close: '20:30', weekday_open: '07:00', weekday_close: '19:00',
  sunday_open: '11:30', sunday_close: '19:00', sunday_prep_minutes: 60,
  opening_min: 2, third_at: '07:30', core_from: '08:00', core_until: null, core_min: 4, closing_min: 3,
  sunday_min: null, extra_trigger: 30, second_prep_trigger: 38, cars_per_person: null, max_people: 6,
  gm_weekly_target: 45, flags: [], notes: '',
}

// Week of Mon 2026-12-14.
const WEEK = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']
const NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const people: Person[] = [
  { id: 'gm-1', key: 'p1', name: 'Gina M.', pay: 'salaried', gm: true, title: null, position: 'GM', position_set: false },
  { id: 'emp-2', key: 'p2', name: 'Ana R.', pay: 'hourly', gm: false, title: null, position: 'Wash Attendant', position_set: false },
  { id: 'emp-3', key: 'p3', name: 'Ben T.', pay: 'hourly', gm: false, title: null, position: 'Wash Attendant', position_set: false },
]
const wd = (date: string, iv: [string, string][], person = 'emp-2', site = 'MW01', source: WorkDay['source'] = 'isolved'): WorkDay => {
  const ivs = iv.map(([a, b]) => ({ from: Number(a.slice(0, 2)) * 60 + Number(a.slice(3)), to: Number(b.slice(0, 2)) * 60 + Number(b.slice(3)) }))
  return { person, date, site, ivs, hours: ivs.reduce((s, i) => s + (i.to - i.from) / 60, 0), source }
}

function ctxWith(over: Partial<Ctx> = {}, withPlan = false): Ctx {
  const days: DayInfo[] = WEEK.map((date, index) => {
    const d: DayInfo = { index, date, weekday: NAMES[index], draft: true }
    if (withPlan) {
      d.slots = dayCoverage(rules, index + 1, () => 20)
      d.span = spanSlots(d.slots)
      d.hours_to_allot = 40
    }
    return d
  })
  return {
    site: 'MW01', weekStart: WEEK[0], rules: withPlan ? rules : null, days, people, history: new Map(), typical: new Map(),
    timeOff: [], fixed: [], sources: [], ...over,
  }
}
const shift = (person: string, date: string, start: string, end: string, lunch: string | null = null, role: string | null = null): RawShift =>
  ({ person, date, start, end, lunch_start: lunch, role, why: 'test' })

Deno.test('mergeSources: iSolved beats the time clock, which beats the schedule, per person and day', () => {
  const out = mergeSources(
    [wd('2026-12-01', [['07:00', '15:00']], 'emp-2', 'MW01', 'isolved')],
    [wd('2026-12-01', [['06:55', '15:10']], 'emp-2', 'MW01', 'timeclock'), wd('2026-12-02', [['07:00', '12:00']], 'emp-2', 'MW01', 'timeclock')],
    [wd('2026-12-02', [['08:00', '16:00']], 'emp-2', 'MW01', 'schedule'), wd('2026-12-03', [['09:00', '17:00']], 'emp-2', 'MW01', 'schedule')],
  )
  assertEquals(out.map((w) => [w.date, w.source]), [['2026-12-01', 'isolved'], ['2026-12-02', 'timeclock'], ['2026-12-03', 'schedule']])
})

Deno.test('summarize: weekday pattern, weekly hours over covered weeks, opener count, other sites', () => {
  // Two covered weeks, Mon Nov 30 to Sun Dec 13. Ana opens both Mondays, works one Tuesday at MW05.
  const covered = new Set<string>()
  for (let i = 0; i < 14; i++) covered.add(new Date(Date.UTC(2026, 10, 30 + i)).toISOString().slice(0, 10))
  const all = [
    wd('2026-11-30', [['07:00', '11:00'], ['12:00', '15:30']]),
    wd('2026-12-07', [['07:00', '11:00'], ['12:00', '15:30']]),
    wd('2026-11-30', [['09:00', '18:00']], 'emp-3'),
    wd('2026-12-07', [['10:00', '19:00']], 'emp-3'),
    wd('2026-12-08', [['08:00', '16:00']], 'emp-2', 'MW05'),
  ]
  const u = summarize('emp-2', all, covered, 'MW01')!
  assertEquals(u.days, 3)
  assertEquals(u.weeks, 2)
  assertEquals(u.avg_week_hours, 11.5) // (7.5 + 7.5 + 8) / 2
  assertEquals(u.by_weekday.Mon, { worked: 2, of: 2, start: '07:00', end: '15:30', hours: 7.5 })
  assertEquals(u.by_weekday.Tue, undefined) // that Tuesday was at another site
  assertEquals(u.opened, 2)
  assertEquals(u.closed, 0)
  assertEquals(u.other_sites, ['MW05'])
  assertEquals(u.last_worked, '2026-12-08')
  const b = summarize('emp-3', all, covered, 'MW01')!
  assertEquals(b.closed, 2)
  // Nothing in the covered dates: no history, not "zero hours".
  assertEquals(summarize('gm-1', all, covered, 'MW01'), null)
  assertEquals(summarize('emp-2', all, new Set(['2026-10-01']), 'MW01'), null)
})

Deno.test('summarize: under a week of coverage gives no weekly average', () => {
  const u = summarize('emp-2', [wd('2026-12-07', [['07:00', '15:00']])], new Set(['2026-12-07', '2026-12-08']), 'MW01')!
  assertEquals(u.avg_week_hours, null)
})

Deno.test('typicalCoverage: average people at once by weekday, as runs', () => {
  const covered = new Set(['2026-11-30', '2026-12-07'])
  const all = [
    wd('2026-11-30', [['07:00', '15:00']], 'a'), wd('2026-11-30', [['07:00', '15:00']], 'b'), wd('2026-11-30', [['11:00', '19:00']], 'c'),
    wd('2026-12-07', [['07:00', '15:00']], 'a'), wd('2026-12-07', [['07:00', '15:00']], 'b'), wd('2026-12-07', [['11:00', '19:00']], 'c'),
    wd('2026-12-01', [['07:00', '15:00']], 'a'), // not covered
  ]
  const t = typicalCoverage(all, covered, 'MW01')
  assertEquals([...t.keys()], [1])
  assertEquals(t.get(1), [
    { from: '07:00', to: '11:00', people: 2 },
    { from: '11:00', to: '15:00', people: 3 },
    { from: '15:00', to: '19:00', people: 1 },
  ])
})

Deno.test('runs: keeps phases apart and skips zeros', () => {
  assertEquals(runs(['07:00', '07:30', '08:00', '08:30'], [2, 2, 0, 2], ['opening', 'service', undefined, 'service']), [
    { from: '07:00', to: '07:30', people: 2, phase: 'opening' },
    { from: '07:30', to: '08:00', people: 2, phase: 'service' },
    { from: '08:30', to: '09:00', people: 2, phase: 'service' },
  ])
})

Deno.test('snapshot: no pay rates, default day when there is no plan or history, typical when there is', () => {
  const ctx = ctxWith({ typical: new Map([[2, [{ from: '08:00', to: '17:00', people: 3 }]]]) })
  const s = snapshot(ctx)
  assert(!JSON.stringify(s).includes('rate'))
  assertEquals(s.days[0].need_from, 'default')
  assertEquals(s.days[0].need, [{ from: '07:00', to: '20:00', people: DEFAULT_MIN_PEOPLE }])
  assertEquals(s.days[1].need_from, 'typical')
  assertEquals(s.people.map((p) => p.id), ['p1', 'p2', 'p3'])
  assertEquals(s.people[0].gm, true)
  assertEquals(s.people[1].position, 'Wash Attendant')
  assertEquals(s.people[1].position_assumed, true)
})

Deno.test('snapshot: standard shifts by day type, each day names its set, MSA shifts only with an MSA', () => {
  const s = snapshot(ctxWith({}, true))
  assertEquals(Object.keys(s.standard_shifts), ['Mon-Fri', 'Saturday', 'Sunday'])
  assertEquals(s.days.map((d) => d.shift_set), ['Mon-Fri', 'Mon-Fri', 'Mon-Fri', 'Mon-Fri', 'Mon-Fri', 'Saturday', 'Sunday'])
  const names = (k: string) => (s.standard_shifts[k] as { shift: string }[]).map((x) => x.shift)
  assert(!names('Mon-Fri').some((n) => n.startsWith('MSA')))
  const msa: Person = { id: 'emp-4', key: 'p4', name: 'Cy D.', pay: 'hourly', gm: false, title: 'MSA', position: 'MSA', position_set: true }
  const s2 = snapshot(ctxWith({ people: [...people, msa] }, true))
  const opener = (s2.standard_shifts['Mon-Fri'] as { shift: string; start: string; end: string; for: string; label?: string }[]).find((x) => x.shift === 'MSA opener')
  assertEquals(opener, { shift: 'MSA opener', start: '08:00', end: '17:00', for: 'MSA', label: 'Opener' })
  const cy = s2.people.find((p) => p.id === 'p4')!
  assertEquals([cy.position, cy.position_assumed], ['MSA', undefined])
})

Deno.test('shiftMenu: the sample week\'s times from the site\'s hours', () => {
  const at = (k: Parameters<typeof shiftMenu>[1], msa = true) => Object.fromEntries(shiftMenu(rules, k, msa).map((s) => [s.name, s.start + '-' + s.end]))
  assertEquals(at('weekday'), {
    'Opener': '07:00-16:00', 'Management opener': '07:00-16:30', 'GM day': '07:00-17:00', 'Mid': '09:30-18:00',
    'Closer': '12:00-20:30', 'Late closer': '13:00-20:30', 'Evening': '15:30-20:30', 'Short evening': '16:30-20:30',
    'MSA opener': '08:00-17:00', 'MSA closer': '12:00-19:00',
  })
  assertEquals(at('saturday')['Saturday day'], '08:00-16:00')
  assertEquals(at('weekday')['Saturday day'], undefined)
  // Sunday opens at 11:30 with an hour of prep before it.
  assertEquals(at('sunday'), {
    'Sunday opener': '10:30-18:00', 'Sunday full day': '10:30-20:30', 'Sunday mid': '11:30-18:00', 'Sunday closer': '13:00-20:30',
    'MSA Sunday': '11:30-19:00',
  })
  assertEquals(Object.keys(at('weekday', false)).filter((n) => n.startsWith('MSA')), [])
  // No site rules: the assumed day, still nothing under 4 hours or over 10.
  const plain = shiftMenu(null, 'weekday', false)
  assertEquals(plain.find((s) => s.name === 'Closer'), { name: 'Closer', start: '11:30', end: '20:00', who: 'any position; management closes', label: 'Closer' })
  for (const k of ['weekday', 'saturday', 'sunday'] as const) {
    for (const s of [...shiftMenu(rules, k, true), ...shiftMenu(null, k, true)]) {
      const len = parseTime(s.end)! - parseTime(s.start)!
      assert(len >= MIN_SHIFT_MIN && len <= MAX_SHIFT_MIN, s.name + ' ' + s.start + '-' + s.end)
    }
  }
})

Deno.test('positionOf: the title when set, else GM, AGM or Wash Attendant', () => {
  assertEquals(positionOf('MSA', false, 'hourly'), { position: 'MSA', position_set: true })
  assertEquals(positionOf(null, true, 'salaried'), { position: 'GM', position_set: false })
  assertEquals(positionOf(null, false, 'salaried'), { position: 'AGM', position_set: false })
  assertEquals(positionOf(null, false, 'hourly'), { position: 'Wash Attendant', position_set: false })
})

Deno.test('fitLength: 4 to 10 hours, inside the day where it can be', () => {
  const m = (t: string) => parseTime(t)!
  const open = m('07:00')
  const close = m('20:30')
  assertEquals(fitLength(m('15:00'), m('16:30'), open, close), [m('15:00'), m('19:00')]) // runs longer
  assertEquals(fitLength(m('19:00'), m('20:30'), open, close), [m('16:30'), m('20:30')]) // closes: starts earlier
  assertEquals(fitLength(m('09:00'), m('17:00'), open, close), [m('09:00'), m('17:00')]) // fine
  assertEquals(fitLength(m('07:00'), m('20:30'), open, close), [m('10:30'), m('20:30')]) // closes the day: keeps the end
  assertEquals(fitLength(m('07:00'), m('19:00'), open, close), [m('07:00'), m('17:00')]) // keeps the start
  assertEquals(fitLength(m('10:30'), m('11:00'), m('10:00'), m('12:00')), null) // the day has no 4 hours
})

Deno.test('snapshot: labor plan need, time off, shifts here and elsewhere, other people here', () => {
  const ctx = ctxWith({
    timeOff: [{ person: 'emp-2', date: WEEK[1], status: 'approved' }, { person: 'emp-3', date: WEEK[2], status: 'pending' }],
    fixed: [
      { person: 'emp-2', date: WEEK[0], start: '07:00', end: '15:00', role: 'Open', lunch: false, site: null },
      { person: 'emp-3', date: WEEK[0], start: '08:00', end: '12:00', role: null, lunch: false, site: 'MW05' },
      { person: 'someone-else', date: WEEK[3], start: '10:00', end: '16:00', role: null, lunch: false, site: null },
    ],
  }, true)
  const s = snapshot(ctx)
  assertEquals(s.days[0].need_from, 'labor plan')
  assertEquals(s.days[0].need[0], { from: '07:00', to: '07:30', people: 2, phase: 'opening' })
  const ana = s.people.find((p) => p.id === 'p2')!
  const ben = s.people.find((p) => p.id === 'p3')!
  assertEquals(ana.week?.[WEEK[1]], { off: true })
  assertEquals(ana.week?.[WEEK[0]], { here: [{ from: '07:00', to: '15:00', role: 'Open' }] })
  assertEquals(ben.week?.[WEEK[2]], { pending: true })
  assertEquals(ben.week?.[WEEK[0]], { booked: [{ from: '08:00', to: '12:00', site: 'MW05' }] })
  assertEquals(s.others_here, [{ date: WEEK[3], from: '10:00', to: '16:00' }])
  assertEquals(s.rules?.earliest_opener, '07:00')
})

Deno.test('answerSchema: every object closed, people and dates limited to the input', () => {
  // deno-lint-ignore no-explicit-any
  const sch = answerSchema(['p1', 'p2'], [WEEK[0]]) as Record<string, any>
  assertEquals(sch.additionalProperties, false)
  const person = sch.properties.people.items
  assertEquals(person.additionalProperties, false)
  assertEquals(person.properties.person.enum, ['p1', 'p2'])
  assertEquals(person.required.length, Object.keys(person.properties).length)
  const item = person.properties.shifts.items
  assertEquals(item.additionalProperties, false)
  assertEquals(item.properties.date.enum, [WEEK[0]])
  assertEquals(item.properties.label.anyOf[0].enum, ['Opener', 'Closer'])
  assertEquals(item.required.length, Object.keys(item.properties).length)
})

Deno.test('flattenAnswer: one row per shift, role from the roster position plus the label, why from the person', () => {
  const ctx = ctxWith()
  const raw = flattenAnswer({
    people: [
      { person: 'p1', why: 'GM day', shifts: [{ date: WEEK[1], start: '07:00', end: '17:00', lunch_start: '12:00', label: 'Opener' }] },
      { person: 'p2', why: 'Usual closer', shifts: [
        { date: WEEK[0], start: '12:00', end: '20:30', lunch_start: null, label: 'Closer' },
        { date: WEEK[1], start: '09:30', end: '18:00', lunch_start: null, label: null },
      ] },
      { person: 'p9', why: 'not on the roster', shifts: [{ date: WEEK[0], start: '07:00', end: '15:00', lunch_start: null, label: null }] },
    ],
    notes: ['Short Sunday'],
  }, ctx)
  assertEquals(raw.shifts.map((s) => [s.person, s.date, s.role, s.why]), [
    ['p1', WEEK[1], 'GM - Opener', 'GM day'],
    ['p2', WEEK[0], 'Wash Attendant - Closer', 'Usual closer'],
    ['p2', WEEK[1], 'Wash Attendant', 'Usual closer'],
    ['p9', WEEK[0], null, 'not on the roster'],
  ])
  assertEquals(raw.notes, ['Short Sunday'])
  // cleanDraft drops the unknown person, as before.
  assertEquals(cleanDraft(raw, ctx).suggestions.map((s) => s.role_label), ['Wash Attendant - Closer', 'GM - Opener', 'Wash Attendant'])
})

Deno.test('draftAsAnswer: groups the cleaned draft back by person for the second pass', () => {
  const ctx = ctxWith()
  const raw = flattenAnswer({
    people: [{ person: 'p2', why: 'Usual opener', shifts: [
      { date: WEEK[0], start: '07:00', end: '16:00', lunch_start: '11:30', label: 'Opener' },
      { date: WEEK[2], start: '07:00', end: '16:00', lunch_start: '11:30', label: 'Opener' },
    ] }],
    notes: [],
  }, ctx)
  const back = draftAsAnswer(ctx, cleanDraft(raw, ctx).suggestions, ['n'])
  assertEquals(back, {
    people: [{ person: 'p2', why: 'Usual opener', shifts: [
      { date: WEEK[0], start: '07:00', end: '16:00', lunch_start: '11:30', label: 'Opener' },
      { date: WEEK[2], start: '07:00', end: '16:00', lunch_start: '11:30', label: 'Opener' },
    ] }],
    notes: ['n'],
  })
})

Deno.test('parseTime and midLunch', () => {
  assertEquals(parseTime('7:30'), 450)
  assertEquals(parseTime('24:00'), null)
  assertEquals(parseTime('7:30 PM'), null)
  assertEquals(midLunch(7 * 60, 15 * 60), 10 * 60 + 30) // 7-3: lunch 10:30-11:30
  assertEquals(midLunch(10 * 60, 20 * 60 + 30), 14 * 60 + 30)
  assertEquals(midLunch(7 * 60, 13 * 60 + 30), 9 * 60 + 30)
})

Deno.test('cleanDraft: keeps good shifts, leaves out time off, overlaps and bad times, adds missing lunches', () => {
  const ctx = ctxWith({
    timeOff: [{ person: 'emp-2', date: WEEK[1], status: 'approved' }],
    fixed: [{ person: 'emp-3', date: WEEK[0], start: '08:00', end: '12:00', role: null, lunch: false, site: 'MW05' }],
    days: WEEK.map((date, index) => ({ index, date, weekday: NAMES[index], draft: index > 0 || true })),
  })
  const { suggestions, notes } = cleanDraft({
    shifts: [
      shift('p2', WEEK[0], '07:00', '15:00', '11:00', 'Open'), // fine, own lunch
      shift('p2', WEEK[1], '07:00', '15:00'), // approved time off
      shift('p3', WEEK[0], '11:00', '19:00'), // overlaps MW05 8-12
      shift('p3', WEEK[2], '10:00', '20:00'), // no lunch: one added
      shift('p3', WEEK[2], '12:00', '16:00'), // overlaps the shift just kept
      shift('p1', WEEK[3], '17:00', '09:00'), // backwards
      shift('p9', WEEK[3], '07:00', '15:00'), // unknown person
      shift('p2', WEEK[4], '09:00', '13:00', '16:00'), // lunch outside the shift: dropped, short shift needs none
    ],
    notes: [],
  }, ctx)
  assertEquals(suggestions.map((s) => [s.employee_id, s.day_index, s.start_time, s.end_time, s.lunch_start, s.lunch_end]), [
    ['emp-2', 0, '07:00', '15:00', '11:00', '12:00'],
    ['emp-3', 2, '10:00', '20:00', '14:30', '15:30'],
    ['emp-2', 4, '09:00', '13:00', null, null],
  ])
  assertEquals(suggestions[0].role_label, 'Open')
  assert(notes.some((n) => n.startsWith('Added a one-hour lunch mid-shift to 1 shift ')))
  const left = notes.find((n) => n.startsWith('Left out 4 '))!
  assert(left.includes('Ana R. on Tue 2026-12-15: approved time off.'), left)
  assert(left.includes('Ben T. on Mon 2026-12-14: overlaps'), left)
})

Deno.test('cleanDraft: no shift under 4 hours or over 10 reaches the manager', () => {
  const { suggestions, notes } = cleanDraft({
    shifts: [
      shift('p2', WEEK[0], '15:00', '16:00'), // an hour: runs to 19:00
      shift('p3', WEEK[0], '18:30', '20:00'), // ends at the assumed 20:00 close: starts at 16:00
      shift('p2', WEEK[1], '06:00', '20:00'), // 14 hours ending at close: 10:00 to 20:00
    ],
    notes: [],
  }, ctxWith())
  assertEquals(suggestions.map((s) => [s.employee_id, s.day_index, s.start_time, s.end_time]), [
    ['emp-2', 0, '15:00', '19:00'],
    ['emp-3', 0, '16:00', '20:00'],
    ['emp-2', 1, '10:00', '20:00'],
  ])
  assert(notes.includes('Lengthened 2 shifts to the 4-hour minimum.'), notes.join(' | '))
  assert(notes.includes('Cut 1 shift back to 10 hours.'), notes.join(' | '))
})

Deno.test('cleanDraft: skips dates that are not being drafted', () => {
  const ctx = ctxWith()
  ctx.days[0].draft = false
  const { suggestions } = cleanDraft({ shifts: [shift('p2', WEEK[0], '07:00', '15:00')], notes: [] }, ctx)
  assertEquals(suggestions, [])
})

Deno.test('checkDraft: gaps against the plan, the GM week, 40-hour cap with other sites, pending time off', () => {
  const ctx = ctxWith({
    timeOff: [{ person: 'emp-3', date: WEEK[0], status: 'pending' }],
    fixed: [{ person: 'emp-2', date: WEEK[6], start: '08:00', end: '18:00', role: null, lunch: false, site: 'MW05' }],
  }, true)
  const raw: RawShift[] = [
    shift('p1', WEEK[0], '07:00', '17:00', '11:00', 'GM'), // GM on a Monday
    shift('p3', WEEK[0], '07:00', '15:00', '11:00'),
  ]
  // Ana: 9 h net a day Mon-Fri = 45 h, plus 10 h at MW05 Sunday.
  for (let i = 0; i < 5; i++) raw.push(shift('p2', WEEK[i], '07:00', '17:00', '12:00'))
  const { suggestions } = cleanDraft({ shifts: raw, notes: [] }, ctx)
  const c = checkDraft(ctx, suggestions)
  assert(c.short_slots > 0)
  const mon = c.days.find((d) => d.date === WEEK[0])!
  assert(mon.warnings.some((w) => w.startsWith('Short ')), mon.warnings.join(' | '))
  assert(c.week.some((w) => w.includes('The GM is scheduled Monday')))
  assert(c.week.some((w) => w === 'Ana R. would work 55 hours this week, over 40.'), c.week.join(' | '))
  assertEquals(c.over_40, 1)
  assert(c.week.some((w) => w.startsWith('Ben T. is on the draft Mon 2026-12-14 but has a pending time-off request')))
  const p = problemsWorthFixing(c)
  assert(p.some((x) => x.startsWith(WEEK[0] + ': Short ')))
  assert(p.some((x) => x.includes('over 40')))
})

Deno.test('checkDraft: without a plan, an empty drafted day is flagged', () => {
  const ctx = ctxWith()
  const { suggestions } = cleanDraft({ shifts: WEEK.slice(0, 6).map((d) => shift('p2', d, '07:00', '11:00')), notes: [] }, ctx)
  const c = checkDraft(ctx, suggestions)
  assertEquals(c.days, [{ date: WEEK[6], warnings: ['No one is scheduled.'] }])
})

// ---- employee cards ------------------------------------------------------------------

const card = (over: Partial<Card> = {}): Card => ({
  availability: {}, employment: null, min_week_hours: null, max_week_hours: null, max_days: null,
  preferred_shift: null, also_positions: [], can_open: null, can_close: null, notes: '', ...over,
})
const withCard = (id: string, c: Card): Person[] => people.map((p) => (p.id === id ? { ...p, card: c } : p))

Deno.test('cardFor: reads the row, drops bad availability, null when nothing is set', () => {
  assertEquals(cardFor(null), null)
  assertEquals(cardFor({ employee_id: 'x', availability: {}, also_positions: [], notes: '  ' }), null)
  const c = cardFor({
    availability: { '1': { from: '07:00', to: '15:00' }, '7': { off: true }, '8': { off: true }, '2': { from: '15:00', to: '07:00' }, '3': { from: '7am', to: '3pm' } },
    employment: 'part_time', min_week_hours: '12.5', max_week_hours: 24, max_days: 3, preferred_shift: 'closer',
    also_positions: ['MSA'], can_open: false, can_close: true, notes: ' Rides with a coworker ', bogus: 1,
  })!
  assertEquals(c.availability, { 1: { from: '07:00', to: '15:00' }, 7: { off: true } })
  assertEquals([c.employment, c.min_week_hours, c.max_week_hours, c.max_days, c.preferred_shift], ['part_time', 12.5, 24, 3, 'closer'])
  assertEquals([c.also_positions, c.can_open, c.can_close, c.notes], [['MSA'], false, true, 'Rides with a coworker'])
  assertEquals(cardFor({ preferred_shift: 'graveyard', employment: 'contract', can_open: 'yes' }), null)
})

Deno.test('cleanDraft: card days off are left out, shifts held inside the card hours when 4 still fit', () => {
  // Ana: off Sundays, Monday 07:00 to 13:00, Tuesday 12:00 to 15:00 (too short for any shift).
  const ctx = ctxWith({ people: withCard('emp-2', card({ availability: { 7: { off: true }, 1: { from: '07:00', to: '13:00' }, 2: { from: '12:00', to: '15:00' } } })) })
  const { suggestions, notes } = cleanDraft({ shifts: [
    shift('p2', WEEK[6], '11:00', '18:00'),
    shift('p2', WEEK[0], '07:00', '16:00', '11:00'),
    shift('p2', WEEK[1], '12:00', '20:30'),
    shift('p2', WEEK[2], '12:00', '20:30'),
  ], notes: [] }, ctx)
  assertEquals(suggestions.map((s) => [s.day_index, s.start_time, s.end_time]), [[0, '07:00', '13:00'], [2, '12:00', '20:30']])
  assert(notes.some((n) => n === 'Kept 1 shift inside the hours on the employee\'s card.'), notes.join(' | '))
  const left = notes.find((n) => n.startsWith('Left out 2'))!
  assert(left.includes('Ana R. on Sun 2026-12-20: not available Sundays (employee card).'), left)
  assert(left.includes('outside the 12:00 to 15:00 on their employee card'), left)
  // The 6-hour Monday that was clipped keeps a lunch inside it.
  const mon = suggestions[0]
  assert(mon.lunch_start == null || (mon.lunch_start >= '07:00' && mon.lunch_end! <= '13:00'))
})

Deno.test('checkDraft: card limits on hours and days, at least as a note only, hourly never past 40', () => {
  const ctx = ctxWith({ people: people.map((p) =>
    p.id === 'emp-2' ? { ...p, card: card({ max_week_hours: 24, max_days: 3 }) }
    : p.id === 'emp-3' ? { ...p, card: card({ min_week_hours: 30, max_week_hours: 45 }) }
    : p) })
  const raw: RawShift[] = []
  for (let i = 0; i < 4; i++) raw.push(shift('p2', WEEK[i], '07:00', '15:00', '11:00')) // 4 days x 7 h = 28
  for (let i = 0; i < 6; i++) raw.push(shift('p3', WEEK[i], '07:00', '16:00', '11:00')) // 6 x 8 = 48
  const { suggestions } = cleanDraft({ shifts: raw, notes: [] }, ctx)
  const c = checkDraft(ctx, suggestions)
  assert(c.week.includes('Ana R. would work 28 hours this week, over the 24 on their employee card.'), c.week.join(' | '))
  assert(c.week.includes('Ana R. would work 4 days this week, more than the 3 on their employee card.'), c.week.join(' | '))
  // Ben's card says 45, but hourly people stop at 40.
  assert(c.week.includes('Ben T. would work 48 hours this week, over 40.'), c.week.join(' | '))
  assertEquals([c.over_40, c.over_days], [2, 1])
  const p = problemsWorthFixing(c)
  assert(p.some((x) => x.includes('over the 24 on their employee card')))
  assert(p.some((x) => x.includes('more than the 3 on their employee card')))
  // Under "at least" is reported but not sent back as a problem to fix.
  const few = checkDraft(ctx, cleanDraft({ shifts: [shift('p3', WEEK[0], '07:00', '15:00', '11:00')], notes: [] }, ctx).suggestions)
  assert(few.week.includes('Ben T. has 7 hours this week, under the 30 at least on their employee card.'), few.week.join(' | '))
  assert(!problemsWorthFixing(few).some((x) => x.includes('at least')))
})

Deno.test('snapshot: the card as Claude reads it; also_works MSA turns on MSA shifts', () => {
  assertEquals(cardSnapshot(card({ availability: { 7: { off: true }, 1: { from: '07:00', to: '15:00' } }, employment: 'part_time', max_week_hours: 24, max_days: 3, preferred_shift: 'opener', also_positions: ['MSA'], can_open: true, can_close: false, notes: 'No doubles' })), {
    available: { Mon: '07:00 to 15:00', Sun: 'not available' },
    employment: 'part-time', week_hours: { at_most: 24 }, at_most_days: 3, prefers: 'opener', also_works: ['MSA'], can_open: true, can_close: false, notes: 'No doubles',
  })
  const s = snapshot(ctxWith({ people: withCard('emp-3', card({ also_positions: ['MSA'] })) }, true))
  assert((s.standard_shifts['Mon-Fri'] as { shift: string }[]).some((x) => x.shift === 'MSA opener'))
  const ben = s.people.find((p) => p.id === 'p3')!
  assertEquals(ben.card, { also_works: ['MSA'] })
  assertEquals(s.people.find((p) => p.id === 'p2')!.card, undefined)
})

// ---- floor positions -----------------------------------------------------------------

Deno.test('titleFor: the role, or the schedule position when it says which side they prep', () => {
  assertEquals(titleFor('Prep', 'D/S Prep'), 'D/S Prep')
  assertEquals(titleFor('Prep', 'Cashier'), 'Prep')
  assertEquals(titleFor('QC', 'D/S Prep'), 'QC')
  assertEquals([titleFor(null, 'MSA'), titleFor(' ', null)], ['MSA', null])
})

Deno.test('labelQc: a QC on all day, never three at once, the rest on passenger side prep', () => {
  const qc = (n: number, also = ['Prep']): Person => ({ id: 'q' + n, key: 'q' + n, name: 'Q' + n, pay: 'hourly', gm: false, title: 'QC', position: 'QC', position_set: true, card: also.length ? card({ also_positions: also }) : null })
  const crew = [1, 2, 3, 4, 5, 6].map((n) => qc(n))
  const mk = (n: number, start: string, end: string, label: string | null = null, day = WEEK[0]) => shift('q' + n, day, start, end, null, label ? 'QC - ' + label : 'QC')
  const at = (ctx: Ctx, raw: RawShift[]) => Object.fromEntries(cleanDraft({ shifts: raw, notes: [] }, ctx).suggestions.map((s) => [s.employee_id, s.role_label]))
  const full = [mk(1, '07:00', '16:00', 'Opener'), mk(2, '07:00', '16:00', 'Opener'), mk(3, '09:30', '18:00'), mk(4, '12:00', '20:30', 'Closer'), mk(5, '12:00', '20:30', 'Closer'), mk(6, '16:30', '20:30')]
  const got = at(ctxWith({ people: crew }), full)
  assertEquals(got, { q1: 'QC - Opener', q2: 'P/S Prep - Opener', q3: 'P/S Prep', q4: 'QC - Closer', q5: 'P/S Prep - Closer', q6: 'QC' })
  // No QC warning from the labor plan's own check.
  const ctx = ctxWith({ people: crew }, true)
  const w = checkDraft(ctx, cleanDraft({ shifts: full, notes: [] }, ctx).suggestions).days.flatMap((d) => d.warnings)
  assert(!w.some((x) => /QC are scheduled/.test(x)), w.join(' | '))
  // Two at once are both QC; a QC already on the schedule takes one of the two places.
  assertEquals(at(ctxWith({ people: crew }), full.slice(0, 2)), { q1: 'QC - Opener', q2: 'QC - Opener' })
  const fixed = [{ person: 'x', date: WEEK[0], start: '07:00', end: '16:00', role: 'QC', lunch: false, site: null }]
  assertEquals(Object.values(at(ctxWith({ people: crew, fixed }), full.slice(0, 2))).filter((r) => r!.startsWith('QC')).length, 1)
  // People who only work QC keep the label; days are separate; other positions are untouched.
  const only = ctxWith({ people: [qc(1, []), qc(2, []), qc(3), ...people] })
  assertEquals(at(only, [mk(1, '07:00', '16:00'), mk(2, '07:00', '16:00'), mk(3, '07:00', '16:00'), shift('p2', WEEK[0], '07:00', '16:00', null, 'Wash Attendant')]),
    { q1: 'QC', q2: 'QC', q3: 'P/S Prep', 'emp-2': 'Wash Attendant' })
  assertEquals(labelQc([], only), [])
  // A gap in the middle of the day doesn't stop the evening from getting its QC.
  assertEquals(at(ctxWith({ people: crew }), [mk(1, '07:00', '11:00'), mk(2, '15:00', '20:30'), mk(3, '15:00', '20:30'), mk(4, '15:30', '20:30')]), { q1: 'QC', q2: 'QC', q3: 'QC', q4: 'P/S Prep' })
})

Deno.test('labelQc: random days never put three QC on, or leave QC off while one could be on', () => {
  let seed = 7
  const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n
  const crew: Person[] = Array.from({ length: 9 }, (_, i) => ({ id: 'q' + i, key: 'q' + i, name: 'Q' + i, pay: 'hourly', gm: false, title: 'QC', position: 'QC', position_set: true, card: card({ also_positions: ['Prep'] }) }))
  for (let k = 0; k < 300; k++) {
    const raw = crew.slice(0, 1 + rnd(9)).map((p) => {
      const a = 420 + 30 * rnd(20)
      const b = Math.min(1230, a + 240 + 30 * rnd(11))
      const hm = (m: number) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')
      return shift(p.key, WEEK[0], hm(a), hm(b), null, 'QC')
    })
    const s = cleanDraft({ shifts: raw, notes: [] }, ctxWith({ people: crew })).suggestions
    for (let t = 420; t < 1230; t += 30) {
      const on = s.filter((x) => parseTime(x.start_time)! <= t && t < parseTime(x.end_time)!)
      const n = on.filter((x) => x.role_label === 'QC').length
      assert(n <= 2, 'three QC')
      assert(!on.length || n >= 1, 'no QC at ' + t)
    }
  }
})
