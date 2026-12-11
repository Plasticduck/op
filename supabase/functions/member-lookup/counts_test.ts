// deno test --no-lock supabase/functions/member-lookup/counts_test.ts
import { assert, assertEquals, assertThrows } from 'jsr:@std/assert@1'
import { addDays, centralToday, countsSql, drbBySite, flexByCarWash, mergeCounts, parseSiteList } from './counts.ts'

Deno.test('today is the Central date', () => {
  // 03:00 UTC on Dec 12 is still Dec 11 in Central.
  assertEquals(centralToday(new Date('2026-12-12T03:00:00Z')), '2026-12-11')
  assertEquals(centralToday(new Date('2026-12-12T07:00:00Z')), '2026-12-12')
  assertEquals(addDays('2026-03-01', -1), '2026-02-28')
})

Deno.test('the SiteWatch queries stay inside what the query endpoint accepts', () => {
  const q = countsSql('2026-12-11')
  for (const sql of Object.values(q)) {
    // The endpoint refuses any text with "SET" in it, and PLAN is a reserved word.
    assert(!/SET/i.test(sql), sql)
    assert(!/\bPLAN\b/i.test(sql), sql)
  }
  // Two months of pass rows; each customer's latest one decides.
  assert(q.sites.includes("s.LOGDATE >= '2026-10-10'"))
  assert(q.sites.includes('GROUP BY sp.CUSTOMER'))
  // Active: paid through today or later, and not expired (21), discontinued (27) or terminated (29).
  assert(q.sites.includes(`SUBSTRING(x.K FROM 47 FOR 10) >= '2026-12-11' AND SUBSTRING(x.K FROM 57 FOR 4) NOT IN ('0021', '0027', '0029')`))
  // Past due reaches back a month.
  assert(q.sites.includes("WHERE SUBSTRING(x.K FROM 47 FOR 10) >= '2026-11-10'"))
  // Cancelling (7) is still active; a plan change's old plan (30) is never an end.
  assert(!q.sites.includes("'0030'"))
  assertThrows(() => countsSql("2026-12-11' OR 1=1 --"))
})

Deno.test('the latest-row key puts each field where the queries read it', () => {
  // Build a key the way the SQL does and read it back at the same positions.
  const key =
    '2026-12-10 23:03:44.0000' + '000000123456' + '0000000002' + '2027-01-08' + '0007' + '000000000024' + '000000500007'
  assertEquals(key.slice(46, 56), '2027-01-08') // FROM 47 FOR 10
  assertEquals(key.slice(56, 60), '0007') // FROM 57 FOR 4
  assertEquals(Number(key.slice(60, 72)), 24) // FROM 61 FOR 12
  assertEquals(Number(key.slice(72, 84)), 500007) // FROM 73 FOR 12
  // A later sale sorts higher however the rest reads.
  const older = '2026-12-09 23:59:59.0000' + '999999999999' + '9999999999' + '2099-12-31' + '0003' + '000000000024' + '000000500007'
  assert(key > older)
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

const siteMap = parseSiteList([[24, 'MightyWash 001'], [27, 'MightyWash 005'], [98, 'Mighty Wash HQ'], [3, 'OLD MightyWash 003']])
// HOME, ACTIVE, CANCELLING, DECLINED, PASTDUE
const siteRows = [
  [24, 4580, 59, 20, 140],
  [27, 3246, 61, 9, 90],
  [98, 955, 13, 2, 30],
  [3, 0, 0, 0, 4],
]
// HOME, plan type, count
const planRows = [[24, 500007, 1138], [24, 500010, 703], [24, 999, 2739], [27, 500007, 3246], [98, 500007, 955]]
const planNames = [[500007, 'Unlimited WONDER'], [500010, 'Unlimited SUPER']]

Deno.test('SiteWatch: each home site with its active, cancelling, declined and past-due passes', () => {
  const drb = drbBySite(siteMap, siteRows, planRows, planNames)
  const one = drb.find((s) => s.site_id === 24)!
  assertEquals([one.store, one.active, one.cancelling, one.declined_today, one.past_due], [1, 4580, 59, 20, 140])
  // Plans by name, biggest first; an unknown plan type keeps its number.
  assertEquals(one.plans, [{ plan: 'Plan 999', active: 2739 }, { plan: 'Unlimited WONDER', active: 1138 }, { plan: 'Unlimited SUPER', active: 703 }])
  assertEquals(drb.find((s) => s.site_id === 98)?.store, null)
  // An old site with only past-due passes still shows, so past due adds up.
  assertEquals(drb.find((s) => s.site_id === 3)?.past_due, 4)
  // Without the plan queries the counts still stand.
  assertEquals(drbBySite(siteMap, siteRows, null, null).find((s) => s.site_id === 24)?.plans, [])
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
  const drb = drbBySite(siteMap, siteRows, planRows, planNames)
  const flex = new Map([['352', { active: 450, month_ago: 400 }], ['301', { active: 300, month_ago: 290 }]])
  const labels = new Map([[1, 'MW01 Amarillo'], [5, 'MW05 Canyon'], [17, 'MW17 Lubbock']])
  const flexSites = [{ site_number: 1, car_wash_id: '352' }, { site_number: 17, car_wash_id: '301' }]
  const r = mergeCounts({ labels, drb, flex, flexSites, allowed: null })
  const one = r.sites.find((s) => s.site_number === 1)!
  assertEquals(one.site, 'MW01 Amarillo')
  assertEquals(one.drb?.active, 4580)
  assertEquals(one.flexwash, { car_wash_id: '352', active: 450, month_ago: 400 })
  assertEquals(one.total_active, 5030)
  assertEquals(r.sites.find((s) => s.site_number === 17)?.drb, null)
  assertEquals(r.sites.map((s) => s.site_number), [1, 5, 17])
  // HQ and the old site stay out of the stores but in the SiteWatch total.
  assertEquals(r.other_drb.map((o) => o.site_id), [98, 3])
  assertEquals(r.totals, { drb: 4580 + 3246 + 955, flexwash: 750, combined: 4580 + 3246 + 955 + 750 })
})

Deno.test('a manager sees only their stores, and never the sites that are not stores', () => {
  const drb = drbBySite(siteMap, siteRows, planRows, planNames)
  const flex = new Map([['352', { active: 450, month_ago: 400 }], ['301', { active: 300, month_ago: 290 }]])
  const flexSites = [{ site_number: 1, car_wash_id: '352' }, { site_number: 17, car_wash_id: '301' }]
  const r = mergeCounts({ labels: new Map(), drb, flex, flexSites, allowed: new Set([5]) })
  assertEquals(r.sites.map((s) => s.site_number), [5])
  assertEquals(r.sites[0].site, 'MW05')
  assertEquals(r.other_drb, [])
  assertEquals(r.totals, { drb: 3246, flexwash: 0, combined: 3246 })
})

Deno.test('two SiteWatch ids for one store add together', () => {
  const two = parseSiteList([[24, 'MightyWash 001'], [44, 'MightyWash 001 New']])
  const drb = drbBySite(two, [[24, 100, 1, 0, 2], [44, 50, 0, 1, 0]], [[24, 500007, 100], [44, 500007, 50]], planNames)
  const r = mergeCounts({ labels: new Map(), drb, flex: null, flexSites: [], allowed: null })
  assertEquals(r.sites.length, 1)
  assertEquals(r.sites[0].drb?.active, 150)
  assertEquals(r.sites[0].drb?.past_due, 2)
  assertEquals(r.sites[0].drb?.plans.length, 2)
})

Deno.test('one system down still reports the other', () => {
  const flex = new Map([['352', { active: 450, month_ago: 400 }]])
  const r = mergeCounts({ labels: new Map(), drb: null, flex, flexSites: [{ site_number: 1, car_wash_id: '352' }], allowed: null })
  assertEquals(r.totals, { drb: null, flexwash: 450, combined: 450 })
  const r2 = mergeCounts({ labels: new Map(), drb: drbBySite(siteMap, siteRows, null, null), flex: null, flexSites: [], allowed: null })
  assertEquals(r2.totals.flexwash, null)
})
