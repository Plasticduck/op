// deno test supabase/functions/flex-commissions/logic_test.ts
// deno-lint-ignore-file no-explicit-any
import { assert, assertEquals, assertRejects, assertThrows } from 'jsr:@std/assert@1'
import {
  addDays, canCheck, FirstRecharges, flexDay, flexMember, flexSale, historySql, markReturning, parseSites, readWindow, sellerName,
  sitewatchSales, sitewatchSql, tierOfPlan,
} from './logic.ts'

Deno.test('seller names line up across systems, and system accounts are nobody', () => {
  assertEquals(sellerName('  Pat   Example '), 'Pat Example')
  assertEquals(sellerName('Pat Example #12'), 'Pat Example')
  assertEquals(sellerName('xpt employee'), null)
  assertEquals(sellerName('Employee XPT'), null)
  assertEquals(sellerName('FlexWash Admin'), null)
  assertEquals(sellerName(null), null)
})

Deno.test('plan names to tiers in both systems, whatever the deal', () => {
  assertEquals(tierOfPlan('Mighty Protect UNLMTD'), 'Mighty')
  assertEquals(tierOfPlan('Phase 2 Super UNLMTD'), 'Super Shine')
  assertEquals(tierOfPlan('Wonder Clean UNLMTD'), 'Wonder')
  assertEquals(tierOfPlan('$10 FTM MIGHTY Sld'), 'Mighty')
  assertEquals(tierOfPlan('$10 FTM SUPER Sld'), 'Super Shine')
  assertEquals(tierOfPlan('Special Group M'), 'Mighty')
  assertEquals(tierOfPlan('Special Group Wonder'), 'Wonder')
  assertEquals(tierOfPlan('DRB Founders'), 'Other')
  for (const p of ['MVP UNLMTD', 'Launch MVP UNLMTD', 'Intro MVP', 'MVP Mighty ARM Sld']) assertEquals(tierOfPlan(p), 'MVP')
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
    plan: 'Super Shine UNLMTD', day: '2026-11-04', first: null, returning: false, key: 'aaaaaaaaaaaa',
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

//              site cust rung                   sold          item                login          recharged     before
const row = (o: Record<number, any> = {}) =>
  Object.assign(['37', '1', '2026-11-14 08:00:00', '2026-11-14', 'Intro Unl Wonder', 'Sam Register', '2026-12-14', '0'], o)

Deno.test('SiteWatch sales: the register login, site, recharge and returning members', () => {
  const sites = parseSites([['37', 'MightyWash 027'], ['98', 'Mighty Wash Headquarters'], ['1', 'OLD MW02']])
  const sales = sitewatchSales([
    row(),
    row({ 1: '2', 7: '1' }), // had a paid plan before
    row({ 1: '3', 5: 'xpt employee', 6: null }), // rung under the kiosk's login
    row({ 1: '4', 5: null }),
    row({ 0: '98', 1: '5' }),
  ], sites)
  assertEquals(sales.map((s) => s.returning), [false, true, false, false, false])
  assertEquals(sales.map((s) => s.seller), ['Sam Register', 'Sam Register', null, null, 'Sam Register'])
  assertEquals(sales[0], {
    sys: 'sitewatch', store: 27, site: 'Mighty Wash #27', seller: 'Sam Register', tier: 'Wonder', plan: 'Intro Unl Wonder', day: '2026-11-14', first: '2026-12-14', returning: false,
  })
  assertEquals([sales[2].first, sales[4].store, sales[4].site], [null, null, 'Mighty Wash Headquarters'])
})

Deno.test('a pass ended and sold again the same day is one sale, the last', () => {
  const sales = sitewatchSales([row({ 2: '2026-11-14 10:00:00', 4: 'Intro Unl Super' }), row()], parseSites([['37', 'MightyWash 027']]))
  assertEquals(sales.map((s) => s.tier), ['Super Shine'])
})

Deno.test('a FlexWash member with a paid SiteWatch plan before is returning, if it is the same person', () => {
  const sale = (plate: string, phone: string | null, name: string | null) => {
    const o = order({ vehicles: [{ id: 1, licensePlate: plate }], customer: { phoneNumber: phone, name } })
    return { sale: flexSale(o, new Map())!, member: flexMember(o) }
  }
  const rows = [
    ['ABC1234-TX', '2025-03-01', '(806) 555-0101', 'JANE', 'EXAMPLE'],
    ['NEW1-NM~1', '2026-11-04', '806-555-0102', 'Al', 'Today'], // first paid the day of the sale
    ['FREE1-TX', null, '806-555-0103', 'Bo', 'Free'], // never paid for a plan
    ['TWO1-TX', '2024-01-01', '806-555-0000', 'Old', 'Owner'],
    ['TWO1-NM', '2024-06-01', null, 'Cy', 'Second Jr'],
  ]
  const list = [
    sale('abc-1234', '8065550101', null), // phone
    sale('ABC1234', null, 'Jane Newname'), // a name
    sale('ABC1234', '8065559999', 'Somebody Else'), // the car changed hands
    sale('ABC12345', '8065550101', 'Jane Example'), // another vehicle
    sale('NEW1', '8065550102', 'Al Today'),
    sale('FREE1', '8065550103', 'Bo Free'),
    sale('TWO1', null, 'Cy Second'),
    sale('TWO1', null, 'Pat Other Jr'),
    sale('', null, null),
  ]
  markReturning(list, rows)
  assertEquals(list.map((l) => l.sale.returning), [true, true, false, false, false, false, true, false, false])
})

Deno.test('only plain plates are looked up, never one SiteWatch would refuse', () => {
  assertEquals(['ABC1234', 'SET1234', 'DROP1', 'AB', "A'B1", ''].map(canCheck), [true, false, false, false, false, false])
  const sql = historySql(['ABC1234', 'XYZ9'])
  assert(sql.endsWith("WHERE cc.CODE STARTING WITH 'ABC1234-' OR cc.CODE STARTING WITH 'XYZ9-'"))
  assert(!/SET/i.test(sql))
  assertThrows(() => historySql(['SET1234']))
  assertThrows(() => historySql(["X' OR '1'='1"]))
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
