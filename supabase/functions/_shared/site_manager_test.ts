// Run from op/: DENO_NO_PACKAGE_JSON=1 npx deno test --no-lock supabase/functions/_shared/site_manager_test.ts
import { assert, assertEquals, assertRejects } from 'jsr:@std/assert@1'
import { canSeePay, managerLive, siteManagerFrom, siteManagerOf } from './site_manager.ts'

const one = siteManagerFrom(['MW05'], ['Rita  Region'])
const many = siteManagerFrom(['MW05', 'MW12', 'Corporate', 'All Sites'], ['Rita Region'])

Deno.test('pay: only hourly people based at the one site, never a Regional Manager', () => {
  assert(canSeePay(one, { home: 'MW05', salaried: false, name: 'Ana Lopez' }))
  assert(!canSeePay(one, { home: 'MW05', salaried: true, name: 'Gus Manager' }))
  assert(!canSeePay(one, { home: 'MW12', salaried: false, name: 'Fay Floater' }))
  assert(!canSeePay(one, { home: 'Corporate', salaried: false, name: 'Cory Office' }))
  assert(!canSeePay(one, { home: undefined, salaried: false, name: 'No Home' }))
  assert(!canSeePay(one, { home: 'MW05', salaried: false, name: 'rita region' }))
})

Deno.test('several sites: hours for those sites, nobody\'s pay, and never Corporate', () => {
  assertEquals([...many.sites], ['MW05', 'MW12'])
  assert(!canSeePay(many, { home: 'MW05', salaried: false, name: 'Ana Lopez' }))
  assertEquals(siteManagerFrom([], []).showPay, false)
})

const e = (n: string, name: string, salaried: boolean, cost: number, onClock = false) => ({ employeeNumber: n, name, salaried, onClock, siteDayCost: cost / 5, siteWeekCost: cost })
const site = (name: string, employees: ReturnType<typeof e>[]) => ({ site: name, clockedIn: 1, weekHours: 100, weekCost: 5000, weekCostSalary: 1500, weekCostHourly: 3500, weekPTO: 0, employeeCount: employees.length, employees })
const LIVE = [
  site('MW05', [e('1', 'Ana Lopez', false, 400, true), e('2', 'Gus Manager', true, 1500), e('3', 'Fay Floater', false, 300, true), e('4', 'Cory Office', false, 900)]),
  site('MW12', [e('5', 'Dee Park', false, 500, true)]),
]
const home = (n: string) => ({ '1': 'MW05', '2': 'MW05', '3': 'MW12', '4': 'Corporate', '5': 'MW12' })[n]

Deno.test('on the clock: own site, hidden pay is gone from rows and totals', () => {
  const r = managerLive(LIVE, one, home)
  assertEquals(r.sites.map((s) => s.site), ['MW05'])
  assertEquals(r.sites[0].employees.map((x) => [x.name, x.siteWeekCost, x.payHidden]), [
    ['Ana Lopez', 400, false], ['Gus Manager', 0, true], ['Fay Floater', 0, true], ['Cory Office', 0, true],
  ])
  assertEquals([r.sites[0].weekCost, r.sites[0].weekCostHourly, r.sites[0].weekCostSalary], [400, 400, 0])
  assertEquals([r.totals.weekCost, r.totals.weekCostSalary, r.totals.clockedIn, r.totals.sites], [400, 0, 2, 1])
  assert(!/1500|300|900|3500|5000/.test(JSON.stringify(r)))
  assertEquals(managerLive(LIVE, many, home).totals.weekCost, 0)
})

// deno-lint-ignore no-explicit-any
const svc = (user: any, error: any = null) => ({
  // deno-lint-ignore no-explicit-any
  from: (t: string): any => {
    // deno-lint-ignore no-explicit-any
    const q: any = { select: () => q, eq: () => q, in: () => q, ilike: () => q, maybeSingle: () => Promise.resolve({ data: user, error }) }
    q.then = (ok: (v: unknown) => void) => ok({ data: t === 'locations' ? [{ name: 'MW05' }] : [{ name: 'Rita Region' }], error: null })
    return q
  },
})

Deno.test('who is limited: plain managers only, and a failed lookup never means no limits', async () => {
  assertEquals((await siteManagerOf(svc({ role: 'manager', role_category: null, location_ids: ['a'] }), { id: 'x' }))?.sites, new Set(['MW05']))
  assertEquals(await siteManagerOf(svc({ role: 'manager', role_category: 'regional_manager', location_ids: ['a'] }), { id: 'x' }), null)
  assertEquals(await siteManagerOf(svc({ role: 'owner', role_category: null, location_ids: [] }), { id: 'x' }), null)
  await assertRejects(() => siteManagerOf(svc(null, { message: 'down' }), { id: 'x' }))
})
