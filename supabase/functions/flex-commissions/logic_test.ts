// deno test supabase/functions/flex-commissions/logic_test.ts
// deno-lint-ignore-file no-explicit-any
import { assert, assertEquals, assertRejects } from 'jsr:@std/assert@1'
import {
  addDays, FirstRecharges, flexDay, flexSale, parseSites, readWindow, sellerName, sitewatchSales, sitewatchSql, tierOfPlan, tierOfSiteWatch,
} from './logic.ts'

Deno.test('seller names line up across systems, and system accounts are nobody', () => {
  assertEquals(sellerName('  Pat   Example '), 'Pat Example')
  assertEquals(sellerName('Pat Example #12'), 'Pat Example')
  assertEquals(sellerName('xpt employee'), null)
  assertEquals(sellerName('Employee XPT'), null)
  assertEquals(sellerName('FlexWash Admin'), null)
  assertEquals(sellerName(null), null)
})

Deno.test('plan names to tiers in both systems', () => {
  assertEquals(tierOfPlan('Mighty Protect UNLMTD'), 'Mighty')
  assertEquals(tierOfPlan('Phase 2 Super UNLMTD'), 'Super Shine')
  assertEquals(tierOfPlan('Wonder Clean UNLMTD'), 'Wonder')
  assertEquals(tierOfPlan('MVP UNLMTD'), 'Other')
  assertEquals(tierOfPlan('MVP Mighty ARM Sld'), 'Other')
  assertEquals(tierOfPlan('Special Group M'), 'Mighty')
  assertEquals(tierOfPlan('DRB Founders'), 'Other')
})

Deno.test("SiteWatch's commission item decides the tier when there is one", () => {
  assertEquals(tierOfSiteWatch('Intro Unl Super', '27 Pat Example -S', '27 Pat Example -S'), 'Super Shine')
  assertEquals(tierOfSiteWatch('$10 FTM MIGHTY Sld', '27 Pat Example -W', '27 Pat Example -W'), 'Wonder')
  assertEquals(tierOfSiteWatch('$10 FTM MIGHTY Sld', null, null), 'Wonder')
  assertEquals(tierOfSiteWatch('Intro MVP', '27 Pat Example -$15', '27 Pat Example -$15'), 'Other')
  assertEquals(tierOfSiteWatch('Special Group W', null, null), 'Wonder')
  // Two commission items that disagree: go by the plan.
  assertEquals(tierOfSiteWatch('Intro Unl Super', '27 A B -M', '9 C D -S'), 'Super Shine')
})

const order = (o: Record<string, unknown> = {}) => ({
  localizedInsertedAt: '11/4/2026 3:05 PM',
  carWash: { id: 352, name: 'Wash' },
  employee: { name: 'Pat  Example' },
  package: { name: 'Super Shine UNLMTD' },
  vehicles: [{ id: '00000000-0000-0000-0000-aaaaaaaaaaaa', licensePlate: 'OLD1' }],
  ...o,
})

Deno.test('a FlexWash order becomes a sale at its store', () => {
  const stores = new Map([['352', 17]])
  assertEquals(flexDay('1/9/2026 8:00 AM'), '2026-01-09')
  assertEquals(flexSale(order(), stores), {
    sys: 'flexwash', store: 17, site: 'Mighty Wash #17', seller: 'Pat Example', tier: 'Super Shine',
    plan: 'Super Shine UNLMTD', day: '2026-11-04', first: null, key: 'aaaaaaaaaaaa',
  })
  assertEquals(flexSale(order({ employee: null, vehicles: [] }), stores)?.seller, null)
  assertEquals(flexSale(order({ vehicles: [] }), stores)?.key, null)
})

Deno.test('first recharge: earliest later day, whatever the plate or order of pages', () => {
  const f = new FirstRecharges([['aaaaaaaaaaaa', '2026-11-04'], ['bbbbbbbbbbbb', '2026-11-05']])
  f.add([
    order(), // the sale itself
    order({ localizedInsertedAt: '1/4/2027 3:00 AM' }),
    order({ localizedInsertedAt: '12/4/2026 3:00 AM', vehicles: [{ id: '00000000-0000-0000-0000-aaaaaaaaaaaa', licensePlate: 'NEW1' }] }),
    order({ vehicles: [{ id: 'someone-else' }], localizedInsertedAt: '12/5/2026 3:00 AM' }),
    order({ vehicles: undefined, localizedInsertedAt: '12/5/2026 3:00 AM' }),
  ])
  assertEquals([...f.found], [['aaaaaaaaaaaa|2026-11-04', '2026-12-04']])
})

Deno.test('a vehicle sold twice keeps a first recharge for each sale', () => {
  const f = new FirstRecharges([['aaaaaaaaaaaa', '2026-09-01'], ['aaaaaaaaaaaa', '2026-11-04']])
  f.add([order({ localizedInsertedAt: '12/4/2026 3:00 AM' }), order({ localizedInsertedAt: '10/1/2026 3:00 AM' })])
  assertEquals(f.found.get('aaaaaaaaaaaa|2026-09-01'), '2026-10-01')
  assertEquals(f.found.get('aaaaaaaaaaaa|2026-11-04'), '2026-12-04')
})

Deno.test('SiteWatch query: whole last day, nothing the endpoint refuses', () => {
  const sql = sitewatchSql('2026-11-30', '2026-12-02')
  assert(sql.includes("s.LOGDATE>='2026-11-30' AND s.LOGDATE<'2026-12-03'"))
  assert(!/SET/i.test(sql))
  assertEquals(addDays('2026-12-31', 1), '2027-01-01')
})

//              site cust rung                   sold          item               seller1        seller2        tag1                 tag2                 login          recharged    before
const row = (o: Record<number, any> = {}) =>
  Object.assign(['37', '1', '2026-11-14 08:00:00', '2026-11-14', 'Intro Unl Wonder', 'Pat Example', 'Pat Example', '27 Pat Example -W', '27 Pat Example -W', 'Sam Register', '2026-12-14', '0'], o)

Deno.test('SiteWatch sales: seller, site, recharge, and returning members left out', () => {
  const sites = parseSites([['37', 'MightyWash 027'], ['98', 'Mighty Wash Headquarters'], ['1', 'OLD MW02']])
  const { sales, returning } = sitewatchSales([
    row(),
    row({ 1: '2', 11: '1' }), // had a plan before
    row({ 1: '3', 5: null, 6: null, 7: null, 8: null }), // no commission item: the login
    row({ 1: '4', 5: null, 6: null, 7: null, 8: null, 9: 'xpt employee', 10: null }), // kiosk
    row({ 0: '98', 1: '5' }),
    row({ 1: '6', 5: 'Al First', 6: 'Sam Register' }), // two sellers: the one at the register
  ], sites)
  assertEquals(returning, 1)
  assertEquals(sales.map((s) => s.seller), ['Pat Example', 'Sam Register', null, 'Pat Example', 'Sam Register'])
  assertEquals(sales[0], {
    sys: 'sitewatch', store: 27, site: 'Mighty Wash #27', seller: 'Pat Example', tier: 'Wonder', plan: 'Intro Unl Wonder', day: '2026-11-14', first: '2026-12-14',
  })
  assertEquals([sales[2].first, sales[3].store, sales[3].site], [null, null, 'Mighty Wash Headquarters'])
})

Deno.test('a pass ended and sold again the same day is one sale, the last', () => {
  const sites = parseSites([['37', 'MightyWash 027']])
  const { sales } = sitewatchSales([
    row({ 2: '2026-11-14 10:00:00', 4: 'Intro Unl Super', 7: 'x -S', 8: 'x -S' }),
    row(),
    row({ 2: '2026-11-15 09:00:00', 3: '2026-11-15', 11: '1' }),
  ], sites)
  assertEquals(sales.map((s) => s.tier), ['Super Shine'])
})

Deno.test('a full answer is read again in smaller pieces, so no sale is lost', async () => {
  // 600 sales a day, on sites 1 and 2.
  const day = (d: string, half?: number) =>
    Array.from({ length: 600 }, (_, i) => [1 + (i % 2), `${d}-${i}`]).filter((r) => half == null || (r[0] as number) % 2 === half)
  let calls = 0
  const run = (perDay: number) => (sql: string) => {
    calls++
    const [a, b] = [...sql.matchAll(/s\.LOGDATE[><]=?'(\d{4}-\d{2}-\d{2})'/g)].map((m) => m[1])
    const half = sql.match(/MOD\(s\.SITE, 2\)=(\d)/)?.[1]
    let rows: any[][] = []
    for (let d = a; d < b; d = addDays(d, 1)) for (let i = 0; i < perDay; i++) rows = rows.concat(day(d, half == null ? undefined : Number(half)))
    return Promise.resolve({ rows: rows.slice(0, 1000), truncated: rows.length > 1000 })
  }
  const got = await readWindow(run(1), '2026-11-29', '2026-12-02')
  assertEquals(new Set(got.map((r) => r[1])).size, 2400)
  assertEquals(got.length, 2400)
  assertEquals(calls, 7)
  assertEquals((await readWindow(run(2), '2026-11-29', '2026-11-29')).length, 1200)
  await assertRejects(() => readWindow(run(4), '2026-11-29', '2026-11-29'), Error, 'Too many SiteWatch sales')
})
