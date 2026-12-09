// Operator AI's staffing_plan tool: Mighty Wash labor planning from Kelly Spiller's
// handoff (docs/labor-planning/NOTES.md), the same plan the Schedule page's
// Staffing guide shows. It calls labor-plan with the person's own login, so that
// function's planner check decides who gets it; offered only to the planners.
// Totals only: no names, no pay.

import type Anthropic from 'npm:@anthropic-ai/sdk'
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'

export const LABOR_PLANNER_EMAILS = new Set(['kevan@washlyfe.com', 'kellyspiller@mighty-wash.com'])
export const isLaborPlanner = (email: string | null | undefined) => !!email && LABOR_PLANNER_EMAILS.has(email.trim().toLowerCase())

export const STAFFING_TOOL: Anthropic.Tool = {
  name: 'staffing_plan',
  description:
    "Mighty Wash labor plan for ONE site over up to 14 days: forecast cars (normal-weather baseline from the 90 days before, by weekday and hour, with the 25th-75th percentile range), weather and its provisional effect, the people required each 30 minutes under the handoff's rules (as change points), coverage hours + lunch relief = hours to allot, planned CPLH, Operator's schedule (net hours, warnings against the rules), and for past days actual cars, iSolved hours (GM included), actual CPLH and variances. Use for staffing, labor allotment, CPLH targets, schedule checks, and forecast vs actual questions. Call once per site.",
  input_schema: {
    type: 'object',
    properties: {
      site: { type: 'string', description: 'Site name or number, e.g. "MW01" or "1".' },
      start: { type: 'string', description: 'Start date YYYY-MM-DD.' },
      end: { type: 'string', description: 'End date YYYY-MM-DD, at most 13 days after start. Defaults to start.' },
    },
    required: ['site', 'start'],
  },
}

export const STAFFING_NOTE = `Labor planning (this user is a planner): use staffing_plan for staffing, allotment and schedule questions. Rules it applies (handoff v2026-12-09): CPLH = cars / working hours including GM, for a span SUM(cars)/SUM(hours). Planning span 7:00 AM earliest opener to 8:30 PM latest closer; standard Sunday 11:30 AM-7 PM with opening prep before; customer hours must come from the confirmed operating calendar. QC sites: two openers at 7, a third at 7:30, dedicated MSA from 8 (core 4), +1 at 30 forecast cars/hour, second prep at 38 in Lubbock and 30 in New Mexico (Permian and other markets unconfirmed: flagged, never added), never more than two dedicated QC, three closers after customer close. Small non-QC: two actively working all day, +1 at 30. Larger non-QC (MW16-18): sales booth 8-6, about 10 cars per person, cap 6. GM: 45 working hours Tuesday-Saturday, off Sunday and Monday. Real contiguous shifts, 4-hour practical minimum, never a one-hour shift for a one-hour peak; a person at lunch is not coverage. Triggers compare unrounded forecasts (29.6 is not 30). Weather effects are measured from the site's own history but not approved, so the requirement stays on the normal baseline; holidays have no approved factor. Hours come from iSolved only. Missing data is missing, never zero: say which days have no hours or cars. Never invent named assignments, availability, qualifications or breaks, and never say a schedule was published or changed: the plan is advice for the manager to build in the Schedule page. Report sample sizes, and when it matters that FlexWash's own reports run higher than Operator's car counts (MW12 Nov 30-Dec 6: 8%), not yet reconciled.`

const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)

export function siteNumberOf(v: unknown): number | null {
  const m = /^\s*(?:mw\s*#?\s*)?(\d{1,2})\s*$/i.exec(String(v ?? ''))
  return m ? Number(m[1]) : null
}

type Slot = { start: string; need: number }
// "7:00 2 · 7:30 3 · 8:00 4 · ... · 20:30 end": the requirement where it changes.
export function changePoints(slots: Slot[], slotMin = 30): string {
  if (!slots.length) return 'none'
  const parts: string[] = []
  let last = -1
  for (const s of slots) {
    if (s.need !== last) parts.push(`${s.start} ${s.need}`)
    last = s.need
  }
  const [h, m] = slots[slots.length - 1].start.split(':').map(Number)
  const endMin = h * 60 + m + slotMin
  parts.push(`${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')} end`)
  return parts.join(' · ')
}

// deno-lint-ignore no-explicit-any
export function compactPlan(p: any): Record<string, unknown> {
  const r = p.rules
  return {
    site: p.label,
    family: r?.family_label ?? null,
    market: r?.market_label ?? null,
    rules: r && {
      hours: `openers ${r.first_open?.slice(0, 5)}, customer ${r.weekday_open?.slice(0, 5)}-${r.weekday_close?.slice(0, 5)} (Sun ${r.sunday_open?.slice(0, 5)}-${r.sunday_close?.slice(0, 5)}), last closer ${r.last_close?.slice(0, 5)}`,
      openers: r.opening_min, core: r.core_min, closers: r.closing_min, sunday_min: r.sunday_min,
      extra_at: r.extra_trigger, second_prep_at: r.second_prep_trigger, cars_per_person: r.cars_per_person, max: r.max_people,
      gm_weekly_hours: r.gm_weekly_target, effective_from: r.effective_from, approved_by: r.approved_by,
      old_rm_hours: r.old_rm, notes: r.notes || undefined,
    },
    open_questions: r?.flags?.length ? r.flags : undefined,
    weather_factors: p.weather_factors,
    // deno-lint-ignore no-explicit-any
    days: (p.days ?? []).map((d: any) => ({
      date: d.date,
      weekday: d.weekday,
      status: d.status,
      closed: d.closed || undefined,
      holiday: d.holiday || undefined,
      forecast_cars: d.forecast.cars,
      range_p25_p75: d.forecast.cars != null ? [d.forecast.low, d.forecast.upside] : undefined,
      sample_days: d.forecast.sample_days,
      weather: d.weather.conditions ? `${d.weather.source}: ${d.weather.conditions}${d.weather.temp_max != null ? ` ${Math.round(d.weather.temp_max)}°F` : ''}${d.weather.precip_in ? `, ${d.weather.precip_in} in` : ''}` : null,
      weather_adjusted_cars: d.weather.adjusted_cars ?? undefined,
      hourly_forecast: d.forecast.hourly
        ? Object.fromEntries((d.forecast.hourly as number[]).map((v, h) => [h, v]).filter(([, v]) => (v as number) > 0))
        : undefined,
      required_people: changePoints(d.plan.slots),
      busy_day_required: d.plan.upside_allotted !== d.plan.allotted
        ? changePoints(d.plan.slots.map((s: Slot, i: number) => ({ start: s.start, need: d.plan.upside[i] })))
        : undefined,
      peak_people: d.plan.peak,
      coverage_hours: d.plan.coverage_hours,
      lunch_relief_hours: d.plan.lunch_relief,
      hours_to_allot: d.plan.allotted,
      busy_day_hours: d.plan.upside_allotted,
      planned_cplh: d.plan.planned_cplh,
      first_forecast: d.archived ?? undefined,
      scheduled: d.scheduled ? { net_hours: d.scheduled.net_hours, gross_hours: d.scheduled.gross_hours, people: d.scheduled.people } : null,
      actual: d.status === 'future' ? undefined : {
        cars: d.actual.cars, so_far: d.actual.partial || undefined,
        hours: d.actual.hours, gm_hours: d.actual.gm_hours, people: d.actual.people, cplh: d.actual.cplh,
        open_punches: d.actual.open_punches || undefined,
      },
      notes: d.notes.length ? d.notes : undefined,
      schedule_warnings: d.warnings.length ? d.warnings : undefined,
    })),
    totals: p.totals,
    week_warnings: p.week_warnings?.length ? p.week_warnings : undefined,
    sources: p.sources,
  }
}

export async function staffingPlan(input: { site?: unknown; start?: unknown; end?: unknown }, userClient: SupabaseClient): Promise<string> {
  const site = siteNumberOf(input.site)
  if (site == null) throw new Error('Give one site, e.g. "MW01".')
  if (!isDate(input.start)) throw new Error('start must be YYYY-MM-DD.')
  const end = isDate(input.end) ? input.end : input.start
  const { data, error } = await userClient.functions.invoke('labor-plan', { body: { action: 'plan', site, start: input.start, end } })
  if (error) {
    let msg = error.message
    // deno-lint-ignore no-explicit-any
    const ctx = (error as any).context
    if (ctx instanceof Response) {
      try { const b = await ctx.clone().json(); msg = b?.message ?? b?.error ?? msg } catch { /* not JSON */ }
    }
    throw new Error(msg)
  }
  if (data?.error) throw new Error(data.message ?? data.error)
  return JSON.stringify(compactPlan(data))
}
