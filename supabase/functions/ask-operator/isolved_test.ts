// Run from op/: DENO_NO_PACKAGE_JSON=1 npx deno test --no-lock supabase/functions/ask-operator/isolved_test.ts
import { assert, assertEquals } from 'jsr:@std/assert@1'
import { laborRequest, siteKey, summarizeLabor, summarizeLive } from './isolved.ts'

Deno.test('sites by number, code or name', () => {
  assertEquals(['5', 'MW5', 'mw05', '#05', 'Mighty Wash 5', 'Corporate', 'corp', 'Spotless', 'spotless car wash'].map(siteKey),
    ['MW05', 'MW05', 'MW05', 'MW05', 'MW05', 'Corporate', 'Corporate', 'Spotless', 'Spotless'])
})

const emp = (name: string, site: string, hours: number, cost: number) => ({
  employeeNumber: name.slice(0, 3), name, payType: 'Hourly', rate: 12, rated: true, totalHours: hours, cost, byPayType: { Hourly: hours }, sites: [site],
})
const LABOR = {
  range: { startDate: '2026-11-17', endDate: '2026-11-17' },
  includesToday: false,
  regions: ['Lubbock Region'],
  region: { names: [], locked: false },
  salariedScope: 'none',
  sites: [
    { code: '05', site: 'MW05', totalHours: 30, cost: 400, byPayType: { Hourly: 30 }, employees: 3, onClock: 0 },
    { code: '12', site: 'MW12', totalHours: 8, cost: 100, byPayType: { Hourly: 8 }, employees: 2, onClock: 0 },
  ],
  employees: [
    emp('Ana Lopez', 'MW05', 10, 150), emp('Ben Ruiz', 'MW05', 20, 250), emp('Cal Moss', 'MW05', 0, 0),
    emp('Dee Park', 'MW12', 8, 100), emp('Eve Shaw', 'MW12', 0, 0),
    ...Array.from({ length: 60 }, (_, i) => emp(`Extra ${i}`, 'MW12', 1, i)),
  ],
  totals: { totalHours: 38, totalCost: 500, employees: 65 },
  assumptions: { note: 'Base-rate estimate, not payroll gross.' },
}

Deno.test('labor: every site, the top people by cost, and plain names for the scope', () => {
  const s = summarizeLabor(LABOR, {})
  assertEquals(s.sites.length, 2)
  assertEquals(s.salaried, 'exclude')
  assertEquals(s.employees.length, 40)
  assertEquals(s.employees[0].name, 'Ben Ruiz')
  // Nobody who didn't work in the default list.
  assert(!s.employees.some((e) => e.hours === 0 && e.cost === 0))
  assert(s.employees_note.includes('63 employees worked'))
})

Deno.test('labor hours count the GMs unless asked for hourly only', () => {
  const r = laborRequest({ start: '2026-12-01', end: '2026-12-06' })
  assertEquals(r.salariedScope, 'exclude-corporate')
  assertEquals(r.gmHours, true)
  assertEquals(laborRequest({ start: '2026-12-01', end: '2026-12-06', salaried: 'exclude' }).salariedScope, 'none')
  assertEquals(laborRequest({ start: '2026-12-01', end: '2026-12-06', salaried: 'only' }).salariedScope, 'only')
  assertEquals(laborRequest({ start: '2026-12-01', end: '2026-12-06', salaried: 'bogus' }).salariedScope, 'exclude-corporate')
})

const GM = { employeeNumber: '900', name: 'Gus Manager', payType: 'Salary', rate: 30, rated: true, totalHours: 45, cost: 900, byPayType: { Salaried: 45 }, sites: ['MW05'] }

Deno.test('labor with GMs: the note says so, and their pay shows only when allowed', () => {
  const withGm = { ...LABOR, salariedScope: 'exclude-corporate', employees: [GM, ...LABOR.employees] }
  const admin = summarizeLabor(withGm, { site: 'MW05' }) as Record<string, unknown>
  assertEquals(admin.salaried, 'include')
  assert(String(admin.salaried_note).includes('GMs'))
  const gm = (admin.employees as Record<string, unknown>[]).find((e) => e.name === 'Gus Manager')!
  assertEquals([gm.hours, gm.cost, gm.rate], [45, 900, 30])
  // A Regional Manager: the GM's hours, never their pay.
  const rm = summarizeLabor({ ...withGm, salaryPayHidden: true, employees: [{ ...GM, rate: 0, cost: 0 }, ...LABOR.employees] }, { site: 'MW05' }) as Record<string, unknown>
  const rmGm = (rm.employees as Record<string, unknown>[]).find((e) => e.name === 'Gus Manager')!
  assertEquals(rmGm.hours, 45)
  assert(!('cost' in rmGm) && !('rate' in rmGm))
  assert(String(rm.salaried_note).includes('not shown'))
  assert((rm.employees as Record<string, unknown>[]).some((e) => e.name === 'Ana Lopez' && e.cost === 150))
  // Hourly only: no GM note.
  assertEquals((summarizeLabor(LABOR, {}) as Record<string, unknown>).salaried_note, undefined)
})

Deno.test('labor: one site lists all its people, worked or not', () => {
  const s = summarizeLabor(LABOR, { site: '5' })
  assertEquals(s.sites.map((x) => x.site), ['MW05'])
  assertEquals(s.employees.map((e) => e.name).sort(), ['Ana Lopez', 'Ben Ruiz', 'Cal Moss'])
})

Deno.test('labor: find people by part of a name', () => {
  assertEquals(summarizeLabor(LABOR, { employee: 'park' }).employees.map((e) => e.name), ['Dee Park'])
})

const liveEmp = (name: string, onClock: boolean) => ({
  employeeNumber: name, name, salaried: false, onClock, clockInAt: null, clockInTime: onClock ? '06:58' : null, elapsedHours: onClock ? 3.1 : 0,
  siteDayHours: 3, siteDayCost: 40, siteWeekHours: 20, siteWeekCost: 260, siteWeekPTO: 0, siteDayPTO: 0, totalWeekHours: 20,
})
const LIVE = {
  ok: true,
  generatedAt: '2026-11-19T16:00:00Z',
  central: { today: '2026-11-19', weekStart: '2026-11-16' },
  totals: { clockedIn: 3, weekHours: 100, weekCost: 2000 },
  sites: [
    { site: 'MW05', clockedIn: 2, weekHours: 60, weekCost: 1200, weekCostSalary: 500, weekCostHourly: 700, weekPTO: 4, employeeCount: 3, employees: [liveEmp('Ana', true), liveEmp('Ben', true), liveEmp('Cal', false)] },
    { site: 'MW12', clockedIn: 1, weekHours: 40, weekCost: 800, weekCostSalary: 300, weekCostHourly: 500, weekPTO: 0, employeeCount: 1, employees: [liveEmp('Dee', true)] },
  ],
}

Deno.test('on the clock: everyone sees every site, with who is on now', () => {
  const s = summarizeLive(LIVE, null, {}) as { sites: { site: string; on_clock: { name: string }[] }[]; totals: unknown; scope: string }
  assertEquals(s.scope, 'every site')
  assertEquals(s.totals, LIVE.totals)
  assertEquals(s.sites.find((x) => x.site === 'MW05')!.on_clock.map((e) => e.name), ['Ana', 'Ben'])
})

Deno.test("on the clock: a Regional Manager only sees their region, totals recounted", () => {
  const s = summarizeLive(LIVE, new Set(['MW12']), {}) as { sites: { site: string }[]; totals: { clocked_in: number; week_cost: number }; scope: string }
  assertEquals(s.sites.map((x) => x.site), ['MW12'])
  assertEquals([s.totals.clocked_in, s.totals.week_cost, s.scope], [1, 800, 'your region'])
  // Asking for a site outside the region gives nothing from it.
  const other = summarizeLive(LIVE, new Set(['MW12']), { site: 'MW05' }) as { employees?: unknown; error?: string }
  assertEquals(other.employees, undefined)
  assert(other.error?.includes('not one you can see'))
})

Deno.test('on the clock: one site lists its people', () => {
  const s = summarizeLive(LIVE, null, { site: '5' }) as { employees: { name: string; on_clock: boolean; hours_so_far?: number }[] }
  assertEquals(s.employees.map((e) => [e.name, e.on_clock, e.hours_so_far]), [['Ana', true, 3.1], ['Ben', true, 3.1], ['Cal', false, undefined]])
})

Deno.test('a site\'s manager: own site, a note about the hidden pay, and no figure for it', () => {
  const floater = { ...emp('Fay Floater', 'MW05', 6, 0), rate: 0, payHidden: true }
  const s = summarizeLabor({ ...LABOR, payView: 'site', salaryPayHidden: true, salariedScope: 'exclude-corporate', employees: [emp('Ana Lopez', 'MW05', 10, 150), floater, { ...GM, rate: 0, cost: 0 }] }, {}) as Record<string, unknown>
  assert(String(s.pay_note).includes('one site'))
  const by = (n: string) => (s.employees as Record<string, unknown>[]).find((e) => e.name === n)!
  assertEquals([by('Ana Lopez').rate, by('Ana Lopez').cost], [12, 150])
  for (const n of ['Fay Floater', 'Gus Manager']) assert(!('rate' in by(n)) && !('cost' in by(n)), n)
  assertEquals((summarizeLabor(LABOR, {}) as Record<string, unknown>).pay_note, undefined)

  const row = { employeeNumber: '3', name: 'Fay Floater', salaried: false, onClock: true, clockInTime: '8:00 AM', elapsedHours: 2, siteDayHours: 2, siteDayCost: 0, siteWeekHours: 6, siteWeekCost: 0, siteWeekPTO: 0, totalWeekHours: 30, payHidden: true }
  const live = { scope: { sites: ['MW05'], payView: 'site' }, totals: { clockedIn: 1 }, sites: [{ site: 'MW05', clockedIn: 1, weekHours: 6, weekCost: 0, weekCostSalary: 0, weekCostHourly: 0, weekPTO: 0, employeeCount: 1, employees: [row] }] }
  const mine = summarizeLive(live, null, { site: 'MW05' }) as Record<string, unknown>
  assert(String(mine.scope).includes('own sites only: MW05') && String(mine.pay_note).includes('one site'))
  const f = (mine.employees as Record<string, unknown>[])[0]
  assert(!('day_cost' in f) && !('week_cost' in f))
  assertEquals(f.week_hours, 6)
  assert(String((summarizeLive(live, null, { site: 'MW12' }) as Record<string, unknown>).error).includes('not one you can see'))
})
