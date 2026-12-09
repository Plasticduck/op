// deno test supabase/functions/ask-operator/staffing_test.ts
import { assert, assertEquals } from 'jsr:@std/assert@1'
import { changePoints, compactPlan, isLaborPlanner, siteNumberOf } from './staffing.ts'

Deno.test('planners only', () => {
  assert(isLaborPlanner('KellySpiller@mighty-wash.com '))
  assert(isLaborPlanner('kevan@washlyfe.com'))
  assert(!isLaborPlanner('someone@mighty-wash.com'))
  assert(!isLaborPlanner(null))
})

Deno.test('site names and numbers', () => {
  assertEquals(siteNumberOf('MW01'), 1)
  assertEquals(siteNumberOf('mw #22'), 22)
  assertEquals(siteNumberOf(7), 7)
  assertEquals(siteNumberOf('Spotless'), null)
})

Deno.test('requirement as change points with an end', () => {
  const slots = [['07:00', 2], ['07:30', 3], ['08:00', 4], ['08:30', 4], ['19:00', 3], ['19:30', 3], ['20:00', 3]].map(([start, need]) => ({ start: start as string, need: need as number }))
  assertEquals(changePoints(slots), '07:00 2 · 07:30 3 · 08:00 4 · 19:00 3 · 20:30 end')
  assertEquals(changePoints([]), 'none')
})

Deno.test('compact plan keeps totals and leaves out empty fields', () => {
  const day = (status: string, extra: Record<string, unknown> = {}) => ({
    date: '2026-12-10', weekday: 'Thu', status, closed: null, holiday: null,
    forecast: { cars: 455, low: 405, upside: 498, sample_days: 10, hourly: [0, 0, 0, 0, 0, 0, 0, 5.5, 22.9], hourly_upside: null },
    weather: { source: 'forecast', conditions: 'Clear', temp_max: 58, precip_in: 0, kind: null, factor: null, samples: 0, adjusted_cars: null },
    plan: { slots: [{ start: '07:00', need: 2 }, { start: '07:30', need: 3 }], upside: [2, 3], coverage_hours: 2.5, lunch_relief: 0, allotted: 2.5, upside_allotted: 2.5, peak: 3, planned_cplh: 182 },
    scheduled: null, archived: null, notes: [], warnings: [],
    actual: { cars: null, partial: false, hours: null, gm_hours: null, people: null, cplh: null, open_punches: 0 },
    ...extra,
  })
  const out = compactPlan({ label: 'MW01', rules: null, weather_factors: {}, days: [day('future')], totals: { allotted_hours: 2.5 }, week_warnings: [], sources: {} })
  // deno-lint-ignore no-explicit-any
  const d = (out.days as any[])[0]
  assertEquals(d.required_people, '07:00 2 · 07:30 3 · 08:00 end')
  assertEquals(d.hourly_forecast, { 7: 5.5, 8: 22.9 })
  assertEquals(d.weather, 'forecast: Clear 58°F')
  assertEquals(d.actual, undefined)
  assertEquals(d.busy_day_required, undefined)
  assertEquals(d.notes, undefined)
  assertEquals((out.totals as { allotted_hours: number }).allotted_hours, 2.5)
})
