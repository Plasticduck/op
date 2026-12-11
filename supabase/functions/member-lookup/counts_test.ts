// deno test --no-lock supabase/functions/member-lookup/counts_test.ts
import { assert, assertEquals, assertThrows } from 'jsr:@std/assert@1'
import { BRANCH, billingWindow, centralToday, countsSql, drbBySite, flexByCarWash, mergeCounts, monthBefore, parseSiteList } from './counts.ts'

Deno.test('the billing window runs from the same date last month through yesterday', () => {
  assertEquals(billingWindow('2026-12-11'), { start: '2026-11-11', end: '2026-12-10', before: '2026-12-11' })
  assertEquals(billingWindow('2026-01-05').start, '2025-12-05')
  // A shorter month holds the date to its last day.
  assertEquals(monthBefore('2026-03-31'), '2026-02-28')
  assertEquals(monthBefore('2028-03-30'), '2028-02-29')
  assertEquals(monthBefore('2026-05-31'), '2026-04-30')
})

Deno.test('today is the Central date', () => {
  // 03:00 UTC on Dec 12 is still Dec 11 in Central.
  assertEquals(centralToday(new Date('2026-12-12T03:00:00Z')), '2026-12-11')
  assertEquals(centralToday(new Date('2026-12-12T07:00:00Z')), '2026-12-12')
})

Deno.test('a plan billed on any day of the month falls in the window exactly once', () => {
  // Every bill day 1-28 for two months; the window must catch each one once.
  const w = billingWindow('2026-12-11')
  for (let d = 1; d <= 28; d++) {
    const bills = [`2026-11-${String(d).padStart(2, '0')}`, `2026-12-${String(d).padStart(2, '0')}`]
    assertEquals(bills.filter((b) => b >= w.start && b < w.before).length, 1, `bill day ${d}`)
  }
})

Deno.test('the SiteWatch queries stay inside what the query endpoint accepts', () => {
  const q = countsSql('2026-11-11', '2026-12-11')
  for (const sql of Object.values(q)) {
    // The endpoint refuses any text with "SET" in it.
    assert(!/SET/i.test(sql), sql)
    assert(sql.includes("s.LOGDATE>='2026-11-11' AND s.LOGDATE<'2026-12-11' AND si.FLAGS>=0"), sql)
  }
  assert(q.lines.includes(`'${BRANCH.terminated}'`))
  assert(!q.members.includes(BRANCH.terminated))
  assert(q.members.includes('COUNT(DISTINCT cc.CUSTOMER)'))
  assertThrows(() => countsSql("2026-11-11' OR 1=1 --", '2026-12-11'))
})

Deno.test('SITELIST names become store numbers; OLD, HQ and hub rows keep no store', () => {
  const m = parseSiteList([
    [24, 'MightyWash 001'],
    [5, 'MightyWash 003 '],
    [3, 'OLD MightyWash 003'],
    [98, 'Mighty Wash HQ'],
    [42, 'Mighty Wash 034'],
    [0, 'nothing'],
  ])
  assertEquals(m.get(24), { store: 1, name: 'MightyWash 001' })
  assertEquals(m.get(5)?.store, 3)
  assertEquals(m.get(3)?.store, null)
  assertEquals(m.get(98)?.store, null)
  assertEquals(m.get(42)?.store, 34)
  assertEquals(m.has(0), false)
})

const siteMap = parseSiteList([[24, 'MightyWash 001'], [27, 'MightyWash 005'], [98, 'Mighty Wash HQ']])
const lines = [
  [24, BRANCH.recharged, 1800],
  [24, BRANCH.sold, 120],
  [24, BRANCH.terminated, 60],
  [27, BRANCH.recharged, 900],
  [98, BRANCH.recharged, 40],
]
const members = [[24, 1700], [27, 880], [98, 39]]
const plans = [
  [24, 'Mighty Recharge', BRANCH.recharged, 1000],
  [24, 'Super Recharge', BRANCH.recharged, 800],
  [24, 'Mighty Plan', BRANCH.sold, 120],
]

Deno.test('SiteWatch: active memberships are plans sold plus recharged in the window', () => {
  const drb = drbBySite(siteMap, lines, members, plans)
  const one = drb.find((s) => s.site_id === 24)!
  assertEquals([one.store, one.active_memberships, one.members, one.sold, one.recharged, one.terminated], [1, 1920, 1700, 120, 1800, 60])
  assertEquals(one.plans[0], { plan: 'Mighty Recharge', sold: 0, recharged: 1000 })
  assertEquals(drb.find((s) => s.site_id === 98)?.store, null)
})

Deno.test('FlexWash: counts by car wash, by id or in the order asked', () => {
  const byId = flexByCarWash({ rows: [{ carWashId: '352', start: { count: 400 }, end: { count: 450 } }] }, ['352'])
  assertEquals(byId.get('352'), { active: 450, month_ago: 400 })
  const byOrder = flexByCarWash([{ start: { count: 10 }, end: { count: 12 } }, { end: { count: 7 } }], ['350', '352'])
  assertEquals(byOrder.get('350'), { active: 12, month_ago: 10 })
  assertEquals(byOrder.get('352'), { active: 7, month_ago: null })
  assertEquals(flexByCarWash(null, ['1']).size, 0)
})

Deno.test('a site with members in both systems adds them together', () => {
  const drb = drbBySite(siteMap, lines, members, plans)
  const flex = new Map([['352', { active: 450, month_ago: 400 }], ['301', { active: 300, month_ago: 290 }]])
  const labels = new Map([[1, 'MW01 Amarillo'], [5, 'MW05 Canyon'], [17, 'MW17 Lubbock']])
  const flexSites = [{ site_number: 1, car_wash_id: '352' }, { site_number: 17, car_wash_id: '301' }]
  const r = mergeCounts({ labels, drb, flex, flexSites, allowed: null })
  const one = r.sites.find((s) => s.site_number === 1)!
  assertEquals(one.site, 'MW01 Amarillo')
  assertEquals(one.drb?.active_memberships, 1920)
  assertEquals(one.flexwash, { car_wash_id: '352', active: 450, month_ago: 400 })
  assertEquals(one.total_active, 2370)
  assertEquals(r.sites.find((s) => s.site_number === 17)?.drb, null)
  assertEquals(r.sites.map((s) => s.site_number), [1, 5, 17])
  // HQ billing stays in the company total, shown apart.
  assertEquals(r.other_drb.map((o) => o.site_id), [98])
  assertEquals(r.totals, { drb: 1920 + 900 + 40, flexwash: 750, combined: 1920 + 900 + 40 + 750 })
})

Deno.test("a manager sees only their stores, and never the HQ bucket", () => {
  const drb = drbBySite(siteMap, lines, members, plans)
  const flex = new Map([['352', { active: 450, month_ago: 400 }], ['301', { active: 300, month_ago: 290 }]])
  const flexSites = [{ site_number: 1, car_wash_id: '352' }, { site_number: 17, car_wash_id: '301' }]
  const r = mergeCounts({ labels: new Map(), drb, flex, flexSites, allowed: new Set([5]) })
  assertEquals(r.sites.map((s) => s.site_number), [5])
  assertEquals(r.sites[0].site, 'MW05')
  assertEquals(r.other_drb, [])
  assertEquals(r.totals, { drb: 900, flexwash: 0, combined: 900 })
})

Deno.test('one system down still reports the other', () => {
  const flex = new Map([['352', { active: 450, month_ago: 400 }]])
  const r = mergeCounts({ labels: new Map(), drb: null, flex, flexSites: [{ site_number: 1, car_wash_id: '352' }], allowed: null })
  assertEquals(r.totals, { drb: null, flexwash: 450, combined: 450 })
  const r2 = mergeCounts({ labels: new Map(), drb: drbBySite(siteMap, lines, members, null), flex: null, flexSites: [], allowed: null })
  assertEquals(r2.totals.flexwash, null)
  assertEquals(r2.sites.find((s) => s.site_number === 1)?.drb?.plans, [])
})
