// DENO_NO_PACKAGE_JSON=1 npx deno test --no-lock supabase/functions/ask-operator/labor_hours_test.ts
import { assert, assertEquals } from 'jsr:@std/assert@1'
import { ISOLVED_NOTE } from './isolved.ts'
import { ISOLVED_ONLY, siteWatchHoursRefusal, withoutHours } from './labor_hours.ts'
import { SCHEMA, buildPerf } from './site_data.ts'

Deno.test('a query for SiteWatch hours is refused', () => {
  assert(siteWatchHoursRefusal('select site, sum(hours) as h from site_performance_days group by 1'))
  assert(siteWatchHoursRefusal('select d."hours" from public.site_performance_days d'))
  assert(siteWatchHoursRefusal('SELECT SUM(cars)/SUM(HOURS) AS cph FROM SITE_PERFORMANCE_DAYS'))
})

Deno.test('everything else still runs', () => {
  assertEquals(siteWatchHoursRefusal('select site, avg(cars_per_hour) as cph, sum(labor_cost) as lc from site_performance_days group by 1'), null)
  assertEquals(siteWatchHoursRefusal("select cars from site_performance_days where date > now() - interval '24 hours'"), null)
  assertEquals(siteWatchHoursRefusal('select cars from site_performance_days -- not hours'), null)
  assertEquals(siteWatchHoursRefusal('select extract(epoch from clock_out - clock_in) / 3600 as hours from time_entries'), null)
})

Deno.test('select * loses the hours column, other tables keep theirs', () => {
  const rows = [{ site: 'MW05', cars: 10, hours: 4, cars_per_hour: 2.5, row: { hours: 4, cars: 10 } }]
  assertEquals(withoutHours('select * from site_performance_days', rows), [{ site: 'MW05', cars: 10, cars_per_hour: 2.5, row: { cars: 10 } }] as typeof rows)
  assertEquals(withoutHours('select hours from time_entries_view', [{ hours: 4 }]), [{ hours: 4 }])
})

Deno.test('the iSolved note carries the rule and no longer offers SiteWatch hours', () => {
  assert(ISOLVED_NOTE.includes(ISOLVED_ONLY))
  assert(!ISOLVED_NOTE.includes('say which one you used'))
})

// No hours in what the model is sent, in a summary or one site's days.
Deno.test('get_site_performance and the schema have no hours', () => {
  const feed = { report: { sites: { 'MightyWash 005': [{ date: '2026-12-20', cars: 100, sales: 5, hours: 40, hours_worked: 40, labor_cost: 1 }] } } }
  for (const site of [null, '5']) {
    const text = JSON.stringify(buildPerf(feed, null, site, 30))
    assert(text.includes('"cars":100'))
    assert(!/"hours(_worked)?":/.test(text))
  }
  const line = SCHEMA.split('\n').find((l) => l.startsWith('site_performance_days('))!
  assert(!/\bhours\b/.test(line.slice(0, line.indexOf(')'))))
})
