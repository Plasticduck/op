// suggest-schedule: Supabase Edge Function (Deno). AI suggest on the Schedule page.
// Drafts a week for one site from what Operator knows: the roster and each person's
// employee card (employee_cards, migration 0292: availability, hours, positions, notes),
// who worked which days and hours (iSolved, Operator's time clock and past schedules), time off,
// shifts already on the grid here and at other sites, and for Mighty Wash sites with
// site rules the labor plan's requirement (_shared/labor_plan.ts). It always drafts
// the week when the site has people; thin history only means more defaults. Nothing
// is saved: the page previews the draft and the manager applies it.
//
// iSolved work history (labor_employee_days, migration 0281) is used only for people
// who can already see iSolved labor (the Labor Data rule in isolved-labor: its admins
// and page grants, or a Regional Manager for their region's sites); for everyone else
// the draft leaves it out and says so.
//
// Answers stream: spaces every 10 s keep the connection open while Claude works, then
// the JSON (supabase.functions.invoke parses it). Errors after that point arrive the
// same way as { error, message } with status 200.
//
// as_user (service role only, like isolved-labor's asUser): run as a given login's
// email, to check what a manager would get. This function is deployed with the
// gateway's JWT check off, so a token's claims prove nothing: the bearer must be the
// service-role key itself.
//
// Secrets: ANTHROPIC_API_KEY (503 no_key if absent).

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import Anthropic from 'npm:@anthropic-ai/sdk'
import { pageGranted } from '../_shared/page_access.ts'
import { buildPlan, MW_ACCOUNT, siteLabel, siteZone, zoneNow } from '../_shared/labor_plan.ts'
import { addDays, isoWeekday, toMin, WEEKDAY, type Interval, type SiteRules } from '../_shared/staffing.ts'
import {
  answerSchema, cardFor, checkDraft, cleanDraft, draftAsAnswer, flattenAnswer, GM_ROLE, HISTORY_DAYS, mergeSources, positionOf, problemsWorthFixing,
  summarize, SYSTEM_PROMPT, snapshot, titleFor, typicalCoverage,
  type Answer, type Checks, type Ctx, type DayInfo, type Fixed, type Person, type RawAnswer, type Suggestion, type TimeOff, type WorkDay,
} from './draft.ts'
import { balanceDraft } from './balance.ts'

const MODEL = 'claude-opus-5-5'
// low, not medium: at medium Claude reasoned through a 20-person week for longer than the
// function may run (400 s), so big sites always timed out. The checks below and the
// second pass catch what a quicker first draft misses.
const EFFORT = 'low'
const MAX_TOKENS = 32000
// Paid plans stop a function at 400 s. A second pass to fix gaps only starts while
// there's time for it; whatever is left of AI_BUDGET_MS is its limit.
const AI_BUDGET_MS = 360_000
const SECOND_PASS_BEFORE_MS = 170_000
const HEARTBEAT_MS = 10_000
const LABOR_DATA_EMAILS = new Set(['kevan@washlyfe.com', 'lkeith@mighty-wash.com'])
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

const ALLOWED_ORIGINS = new Set<string>([
  'https://operator.washlyfe.com',
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:4173',
])
function corsHeaders(origin: string | null): Record<string, string> {
  const allow = origin && ALLOWED_ORIGINS.has(origin) ? origin : 'https://operator.washlyfe.com'
  return {
    'Access-Control-Allow-Origin': allow,
    'Vary': 'Origin',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  }
}

// ---- helpers ------------------------------------------------------------------------

async function pageAll<T>(q: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = []
  for (let i = 0; ; i += 1000) {
    const { data, error } = await q(i, i + 999)
    if (error) throw new Error(error.message)
    out.push(...(data ?? []))
    if (!data || data.length < 1000) return out
  }
}

function localClock(zone: string) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  return (iso: string) => {
    const p: Record<string, string> = {}
    for (const part of f.formatToParts(new Date(iso))) p[part.type] = part.value
    return { date: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) }
  }
}

function validZone(z: string | null | undefined): string | null {
  if (!z) return null
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: z })
    return z
  } catch {
    return null
  }
}

// iSolved punches as stored by labor-plan: "07:58-16:30"; an open punch ends in "-".
function punchInterval(p: string): Interval | null {
  const m = /^(\d{1,2}):(\d{2})-(?:(\d{1,2}):(\d{2}))?$/.exec(p)
  if (!m || m[3] == null) return null
  const from = Number(m[1]) * 60 + Number(m[2])
  let to = Number(m[3]) * 60 + Number(m[4])
  if (to < from) to += 1440
  return { from, to }
}

const siteNumberOf = (name: string) => {
  const m = /^MW0*(\d+)$/i.exec(name.trim())
  return m ? Number(m[1]) : null
}

// Same rule as isolved-labor's laborAccess: its admins, a page grant for Labor Data or
// Salaried Labor, or the Regional Manager of a region that has this site this quarter.
function quarterStart(date: string): string {
  const [y, m] = date.split('-').map(Number)
  return y + '-' + String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, '0') + '-01'
}
function effectiveManager(val: unknown, quarter: string): string | null {
  if (typeof val === 'string') return val.trim() || null
  if (!val || typeof val !== 'object') return null
  const keys = Object.keys(val as Record<string, string>).filter((k) => k <= quarter).sort()
  const name = keys.length ? (val as Record<string, string>)[keys[keys.length - 1]] : null
  return name?.trim() || null
}
async function isolvedAllowed(svc: SupabaseClient, uid: string, email: string, roleCategory: string | null, name: string | null, locationId: string): Promise<boolean> {
  if (LABOR_DATA_EMAILS.has(email)) return true
  if ((await pageGranted(svc, uid, '/app/hr/payroll-labor')) || (await pageGranted(svc, uid, '/app/hr/salaried-labor'))) return true
  if (roleCategory !== 'regional_manager' || !name) return false
  const { data: acct } = await svc.from('accounts').select('company_settings').eq('id', MW_ACCOUNT).single()
  const settings = ((acct as { company_settings?: Record<string, unknown> } | null)?.company_settings ?? {}) as Record<string, unknown>
  const regions = (Array.isArray(settings.regions) ? settings.regions : []) as { name?: string; siteIds?: string[] }[]
  const managers = (settings.regionalManagers ?? {}) as Record<string, unknown>
  const quarter = quarterStart(zoneNow('America/Chicago').date)
  const me = name.trim().toLowerCase()
  return regions.some((r) => r.name && (r.siteIds ?? []).includes(locationId) && (effectiveManager(managers[r.name], quarter) ?? '').toLowerCase() === me)
}

// ---- gathering ----------------------------------------------------------------------

type Emp = { id: string; first_name: string; last_name: string; isolved_number: string | null; job_role: string | null; role_title: string | null; hourly_rate: number | null }
type ShiftRow = { employee_id: string; date: string; start_time: string; end_time: string; role_label: string | null; schedules: { location_id: string } | null }

type Gathered = { ctx: Ctx; emps: Emp[]; usedPlan: boolean }

async function gather(
  svc: SupabaseClient, loc: { id: string; name: string; account_id: string; timezone: string | null }, weekStart: string,
  withIsolved: boolean,
): Promise<Gathered> {
  const weekEnd = addDays(weekStart, 6)
  const siteNum = loc.account_id === MW_ACCOUNT ? siteNumberOf(loc.name) : null
  const site = siteNum ? siteLabel(siteNum) : loc.name
  const zone = siteNum ? siteZone(siteNum) : (validZone(loc.timezone) ?? 'America/Chicago')
  const today = zoneNow(zone).date
  const histEnd = addDays(weekStart <= today ? weekStart : today, -1)
  const histStart = addDays(histEnd, -(HISTORY_DAYS - 1))
  const sources: string[] = []
  // This week's days that are over: what was worked then counts toward 40 hours.
  const pastEnd = weekStart < today && weekEnd >= today ? addDays(today, -1) : null

  const { data: empRows, error: empErr } = await svc.from('employees')
    .select('id, first_name, last_name, isolved_number, job_role, role_title, hourly_rate')
    .eq('location_id', loc.id).eq('status', 'active').order('first_name')
  if (empErr) throw new Error('roster: ' + empErr.message)
  const emps = (empRows ?? []) as Emp[]
  const ids = emps.map((e) => e.id)
  const nums = emps.map((e) => e.isolved_number).filter((n): n is string => !!n)

  const [locs, plan, offRows, weekHere, weekMine, histShifts, entries, iso, isoCovered, cardRows, pastIso, pastEntries] = await Promise.all([
    svc.from('locations').select('id, name').eq('account_id', loc.account_id),
    siteNum ? buildPlan(svc, siteNum, weekStart, weekEnd).catch((e) => { console.error('labor plan', e); return null }) : Promise.resolve(null),
    ids.length
      ? svc.from('time_off_requests').select('employee_id, start_date, end_date, status').in('employee_id', ids)
        .in('status', ['approved', 'pending']).lte('start_date', weekEnd).gte('end_date', weekStart)
      : Promise.resolve({ data: [] }),
    // Everything already on this site's schedule this week, whoever it's for.
    pageAll<ShiftRow>((a, b) => svc.from('shifts').select('employee_id, date, start_time, end_time, role_label, schedules!inner(location_id)')
      .eq('schedules.location_id', loc.id).gte('date', weekStart).lte('date', weekEnd).range(a, b) as never),
    // The roster's shifts this week anywhere (other sites block those hours).
    ids.length
      ? pageAll<ShiftRow>((a, b) => svc.from('shifts').select('employee_id, date, start_time, end_time, role_label, schedules(location_id)')
        .in('employee_id', ids).gte('date', weekStart).lte('date', weekEnd).range(a, b) as never)
      : Promise.resolve([] as ShiftRow[]),
    ids.length
      ? pageAll<ShiftRow>((a, b) => svc.from('shifts').select('employee_id, date, start_time, end_time, role_label, schedules(location_id)')
        .in('employee_id', ids).gte('date', histStart).lte('date', histEnd).range(a, b) as never)
      : Promise.resolve([] as ShiftRow[]),
    ids.length
      ? pageAll<{ employee_id: string; location_id: string; clock_in: string; clock_out: string }>((a, b) => svc.from('time_entries')
        .select('employee_id, location_id, clock_in, clock_out').in('employee_id', ids).not('clock_out', 'is', null)
        .gte('clock_in', addDays(histStart, -1) + 'T00:00:00Z').lt('clock_in', addDays(histEnd, 2) + 'T00:00:00Z').range(a, b) as never)
      : Promise.resolve([]),
    withIsolved && siteNum && nums.length
      ? pageAll<{ site_number: number; date: string; isolved_number: string; pay_type: string | null; hours: number; punches: string[] }>((a, b) =>
        svc.from('labor_employee_days').select('site_number, date, isolved_number, pay_type, hours, punches').eq('account_id', MW_ACCOUNT)
          .in('isolved_number', nums).gte('date', histStart).lte('date', histEnd).order('date').range(a, b) as never)
      : Promise.resolve([]),
    withIsolved && siteNum
      ? svc.from('labor_actuals').select('date').eq('account_id', MW_ACCOUNT).eq('site_number', siteNum).gte('date', histStart).lte('date', histEnd)
      : Promise.resolve({ data: [] }),
    ids.length
      ? svc.from('employee_cards').select('*').eq('account_id', loc.account_id).in('employee_id', ids)
      : Promise.resolve({ data: [], error: null }),
    pastEnd && withIsolved && siteNum && nums.length
      ? pageAll<{ date: string; isolved_number: string; hours: number }>((a, b) =>
        svc.from('labor_employee_days').select('date, isolved_number, hours').eq('account_id', MW_ACCOUNT)
          .in('isolved_number', nums).gte('date', weekStart).lte('date', pastEnd).order('date').range(a, b) as never)
      : Promise.resolve([]),
    pastEnd && ids.length
      ? pageAll<{ employee_id: string; clock_in: string; clock_out: string }>((a, b) => svc.from('time_entries')
        .select('employee_id, clock_in, clock_out').in('employee_id', ids).not('clock_out', 'is', null)
        .gte('clock_in', weekStart + 'T00:00:00Z').lt('clock_in', addDays(pastEnd, 2) + 'T00:00:00Z').range(a, b) as never)
      : Promise.resolve([]),
  ])
  if (cardRows.error) throw new Error('employee cards: ' + cardRows.error.message)
  const cards = new Map(((cardRows.data ?? []) as Record<string, unknown>[]).map((r) => [String(r.employee_id), cardFor(r)]))
  const locName = new Map(((locs.data ?? []) as { id: string; name: string }[]).map((l) => [l.id, l.name]))

  // History, best source first per person and day.
  const byNum = new Map(emps.filter((e) => e.isolved_number).map((e) => [e.isolved_number!, e.id]))
  const isolvedDays: WorkDay[] = []
  const isolvedPay = new Map<string, string>()
  for (const r of iso) {
    const person = byNum.get(r.isolved_number)
    if (!person) continue
    if (r.pay_type) isolvedPay.set(person, r.pay_type)
    const ivs = (r.punches ?? []).map(punchInterval).filter((x): x is Interval => !!x)
    isolvedDays.push({ person, date: r.date, site: siteLabel(r.site_number), ivs, hours: Number(r.hours) || 0, source: 'isolved' })
  }
  const clock = localClock(zone)
  const clockDays = new Map<string, WorkDay>()
  for (const t of entries) {
    const a = clock(t.clock_in)
    const b = clock(t.clock_out)
    const mins = (Date.parse(t.clock_out) - Date.parse(t.clock_in)) / 60000
    if (!(mins > 0 && mins < 16 * 60) || a.date < histStart || a.date > histEnd) continue
    const k = t.employee_id + '|' + a.date
    const w = clockDays.get(k) ?? { person: t.employee_id, date: a.date, site: locName.get(t.location_id) ?? site, ivs: [], hours: 0, source: 'timeclock' as const }
    w.ivs.push({ from: a.min, to: b.date === a.date ? b.min : b.min + 1440 })
    w.hours += mins / 60
    clockDays.set(k, w)
  }
  const shiftDays = new Map<string, WorkDay>()
  for (const s of histShifts) {
    if ((s.role_label ?? '').trim().toLowerCase() === 'lunch') continue
    const a = toMin(s.start_time.slice(0, 5))
    let b = toMin(s.end_time.slice(0, 5))
    if (b <= a) b += 1440
    const k = s.employee_id + '|' + s.date
    const w = shiftDays.get(k) ?? { person: s.employee_id, date: s.date, site: locName.get(s.schedules?.location_id ?? '') ?? site, ivs: [], hours: 0, source: 'schedule' as const }
    w.ivs.push({ from: a, to: b })
    w.hours += (b - a) / 60
    shiftDays.set(k, w)
  }
  // Lunches come off the scheduled hours.
  for (const s of histShifts) {
    if ((s.role_label ?? '').trim().toLowerCase() !== 'lunch') continue
    const w = shiftDays.get(s.employee_id + '|' + s.date)
    if (w) w.hours = Math.max(0, w.hours - (toMin(s.end_time.slice(0, 5)) - toMin(s.start_time.slice(0, 5))) / 60)
  }
  // Hours worked on this week's days that are over: iSolved, else the time clock. A day with
  // neither keeps the hours that were scheduled (hours.ts).
  const worked = new Map<string, number>()
  if (pastEnd) {
    for (const t of pastEntries) {
      const date = clock(t.clock_in).date
      const h = (Date.parse(t.clock_out) - Date.parse(t.clock_in)) / 3_600_000
      if (h > 0 && h < 16 && date >= weekStart && date <= pastEnd) worked.set(t.employee_id + '|' + date, (worked.get(t.employee_id + '|' + date) ?? 0) + h)
    }
    const fromIsolved = new Map<string, number>()
    for (const r of pastIso) {
      const person = byNum.get(r.isolved_number)
      if (person && Number(r.hours) > 0) fromIsolved.set(person + '|' + r.date, (fromIsolved.get(person + '|' + r.date) ?? 0) + Number(r.hours))
    }
    for (const [k, h] of fromIsolved) worked.set(k, h)
    sources.push(
      worked.size
        ? `Hours already worked this week (${weekStart} to ${pastEnd}), counted toward 40`
        : "Hours already worked this week: none on record for your login, so only shifts on the schedule count toward 40 for those days",
    )
  }
  const work = mergeSources(isolvedDays, [...clockDays.values()], [...shiftDays.values()])
  // Dates the sources cover: iSolved synced this site that day, or the time clock or
  // schedule has anything for the roster then.
  const covered = new Set<string>([
    ...((isoCovered.data ?? []) as { date: string }[]).map((r) => r.date),
    ...[...clockDays.values()].map((w) => w.date),
    ...[...shiftDays.values()].map((w) => w.date),
  ])
  const counts = { isolved: isolvedDays.length, timeclock: clockDays.size, schedule: shiftDays.size }
  if (counts.isolved) sources.push(`iSolved worked days and punches (${counts.isolved} person-days, ${histStart} to ${histEnd})`)
  else if (withIsolved && siteNum) sources.push('iSolved work history: none synced yet for these dates')
  else if (siteNum) sources.push("iSolved work history: not used (your login doesn't have iSolved labor access)")
  if (counts.timeclock) sources.push(`Operator time clock (${counts.timeclock} person-days)`)
  if (counts.schedule) sources.push(`Past Operator schedules (${counts.schedule} person-days)`)
  if (!counts.isolved && !counts.timeclock && !counts.schedule) sources.push('No work history in the last 6 weeks: shifts are spread fairly across the roster')

  // People. Pay type from iSolved when it's there; otherwise the roster sync stores an
  // hourly rate only for hourly people.
  const people: Person[] = emps.map((e, i) => {
    const pay = isolvedPay.get(e.id) ? (isolvedPay.get(e.id) === 'Salary' ? 'salaried' : 'hourly') : e.hourly_rate != null ? 'hourly' : 'salaried'
    const title = titleFor(e.job_role, e.role_title)
    const gm = !!title && GM_ROLE.test(title)
    const name = `${e.first_name} ${(e.last_name ?? '').trim().slice(0, 1)}${e.last_name ? '.' : ''}`.trim()
    return { id: e.id, key: 'p' + (i + 1), name, pay, gm, title, ...positionOf(title, gm, pay), card: cards.get(e.id) ?? null }
  })
  const withCards = people.filter((p) => p.card).length
  sources.push(withCards
    ? `Employee cards (${withCards} of ${people.length} people): availability, hours and positions followed as set`
    : 'No employee cards filled in for these people yet (Employees page, or the card icon by each name here)')
  // No title says who the GM is: a lone salaried person is; among several, the one
  // with the most hours here, if history shows it.
  if (!people.some((p) => p.gm)) {
    const salaried = people.filter((p) => p.pay === 'salaried')
    if (salaried.length === 1) salaried[0].gm = true
    else if (salaried.length > 1) {
      const hours = (id: string) => work.filter((w) => w.person === id && w.site === site).reduce((s, w) => s + w.hours, 0)
      const ranked = salaried.map((p) => ({ p, h: hours(p.id) })).sort((a, b) => b.h - a.h)
      if (ranked[0].h > 0 && ranked[0].h > ranked[1].h) ranked[0].p.gm = true
    }
    for (const p of people) if (p.gm) Object.assign(p, positionOf(p.title, true, p.pay))
  }
  const history = new Map(people.map((p) => [p.id, summarize(p.id, work, covered, site)]))

  // The week.
  const all: string[] = []
  for (let i = 0; i < 7; i++) all.push(addDays(weekStart, i))
  const allPast = all.every((d) => d < today)
  const planDays = new Map((plan?.days ?? []).map((d) => [d.date, d]))
  const days: DayInfo[] = all.map((date, index) => {
    const p = planDays.get(date)
    const info: DayInfo = { index, date, weekday: WEEKDAY[isoWeekday(date)], draft: true, holiday: p?.holiday ?? null }
    if (p?.closed) return { ...info, draft: false, why_not: 'closed: ' + p.closed }
    if (!allPast && date < today) return { ...info, draft: false, why_not: 'past' }
    if (p && p.modeled && p.plan.slots.length) {
      info.slots = p.plan.slots
      info.span = p.span
      info.hours_to_allot = p.plan.allotted
      info.forecast_cars = p.forecast.cars
      info.peak = p.plan.peak
    }
    return info
  })
  const usedPlan = days.some((d) => d.slots?.length)
  if (usedPlan) sources.push(`${site} labor plan: forecast cars by hour and the people required each half hour`)
  else if (siteNum && !plan?.rules) sources.push(`${site} has no site rules in the labor plan yet: coverage follows recent weeks or a default day`)

  // Time off, one row per date in the week.
  const timeOff: TimeOff[] = []
  for (const r of (offRows.data ?? []) as { employee_id: string; start_date: string; end_date: string; status: string }[]) {
    for (const d of all) if (d >= r.start_date && d <= r.end_date) timeOff.push({ person: r.employee_id, date: d, status: r.status === 'approved' ? 'approved' : 'pending' })
  }
  if (timeOff.length) sources.push('Time-off requests (approved and pending)')

  // Shifts already in the week.
  const fixed: Fixed[] = []
  const seen = new Set<string>()
  for (const s of [...weekHere, ...weekMine]) {
    const here = s.schedules?.location_id === loc.id
    const k = [s.employee_id, s.date, s.start_time, s.end_time, here].join('|')
    if (seen.has(k)) continue
    seen.add(k)
    fixed.push({
      person: s.employee_id, date: s.date, start: s.start_time.slice(0, 5), end: s.end_time.slice(0, 5), role: s.role_label,
      lunch: (s.role_label ?? '').trim().toLowerCase() === 'lunch',
      site: here ? null : (locName.get(s.schedules?.location_id ?? '') ?? 'another site'),
    })
  }
  if (fixed.some((f) => !f.site)) sources.push("Shifts already on this week's schedule (kept)")
  if (fixed.some((f) => f.site)) sources.push('Shifts the same people have at other sites this week')

  return {
    ctx: {
      site, weekStart, rules: (plan?.rules ?? null) as SiteRules | null, days, people, history,
      typical: typicalCoverage(work, covered, site), timeOff, fixed, sources, worked,
    },
    emps,
    usedPlan,
  }
}

// ---- Claude ---------------------------------------------------------------------------

type Final = { content?: { type: string; text?: string }[]; stop_reason?: string | null; usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number } }
// One Claude call, for the logs and the response's run field: how long it took and how
// much it wrote, so a slow draft can be told apart from a slow data load.
type Pass = { ms: number; stop: string | null; output_tokens: number | null; input_tokens: number | null; cache_read: number | null }

async function askClaude(
  anthropic: Anthropic, content: unknown[], schema: unknown, signal: AbortSignal, passes: Pass[],
): Promise<{ answer: Answer } | { error: string; message: string }> {
  const request = {
    model: MODEL,
    max_tokens: MAX_TOKENS,
    system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
    output_config: { effort: EFFORT, format: { type: 'json_schema', schema } },
    messages: [{ role: 'user', content }],
  }
  const t0 = Date.now()
  let msg: Final
  try {
    msg = (await anthropic.messages.stream(request as never, { signal }).finalMessage()) as unknown as Final
  } catch (e) {
    passes.push({ ms: Date.now() - t0, stop: signal.aborted ? 'aborted' : 'error', output_tokens: null, input_tokens: null, cache_read: null })
    throw e
  }
  const u = msg.usage ?? {}
  passes.push({ ms: Date.now() - t0, stop: msg.stop_reason ?? null, output_tokens: u.output_tokens ?? null, input_tokens: u.input_tokens ?? null, cache_read: u.cache_read_input_tokens ?? null })
  console.log(JSON.stringify({ fn: 'suggest-schedule', call: passes[passes.length - 1] }))
  if (msg.stop_reason === 'refusal') return { error: 'refused', message: "Claude wouldn't draft this schedule. Try again, or build it by hand." }
  if (msg.stop_reason === 'max_tokens') return { error: 'too_long', message: 'The draft ran too long to finish. Try again.' }
  const text = (msg.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('').trim()
  try {
    const parsed = JSON.parse(text) as Answer
    if (!Array.isArray(parsed?.people)) throw new Error('no people')
    return { answer: { people: parsed.people, notes: Array.isArray(parsed.notes) ? parsed.notes.map(String) : [] } }
  } catch {
    return { error: 'ai_failed', message: "The draft came back in a shape Operator couldn't read. Try again." }
  }
}

// Claude's answer made usable: cleaned (draft.ts), then evened out so no one goes over their
// week, the site stays at its allotted hours and everyone gets a share (balance.ts).
function finish(raw: RawAnswer, ctx: Ctx) {
  const clean = cleanDraft(raw, ctx)
  const even = balanceDraft(ctx, clean.suggestions)
  return { suggestions: even.suggestions, notes: [...clean.notes, ...even.notes] }
}

const score = (c: Checks) => c.short_slots + 4 * (c.over_40 + c.over_days) + 2 * c.low + c.over_hours / 2 + problemsWorthFixing(c).length

// ---- handler --------------------------------------------------------------------------

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin')
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(origin), 'Content-Type': 'application/json' } })
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(origin) })
  const started = Date.now()

  const apiKey = Deno.env.get('ANTHROPIC_API_KEY')
  if (!apiKey) return json({ error: 'no_key', message: 'ANTHROPIC_API_KEY is not configured.' }, 503)

  const url = Deno.env.get('SUPABASE_URL')!
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!

  let body: { location_id?: string; week_start?: string; as_user?: string } = {}
  try { body = await req.json() } catch { /* allow empty */ }

  const auth = req.headers.get('Authorization') ?? ''
  const bearer = auth.replace(/^Bearer\s+/i, '').trim()
  const svc = createClient(url, serviceKey, { auth: { persistSession: false } })
  let uid: string | undefined
  let authEmail = ''
  if (body.as_user && bearer && bearer === serviceKey) {
    const { data: who } = await svc.from('users').select('id, email').ilike('email', String(body.as_user).trim()).maybeSingle()
    uid = (who as { id: string } | null)?.id
    authEmail = String((who as { email?: string } | null)?.email ?? '')
  } else {
    const userClient = createClient(url, anonKey, { global: { headers: { Authorization: auth } } })
    const { data: u } = await userClient.auth.getUser()
    uid = u.user?.id
    authEmail = u.user?.email ?? ''
  }
  if (!uid) return json({ error: 'unauthorized' }, 401)

  const { data: profile } = await svc.from('users').select('account_id, role, role_category, location_ids, name, email').eq('id', uid).single()
  const prof = profile as { account_id: string; role: string; role_category: string | null; location_ids: string[] | null; name: string | null; email: string | null } | null
  if (!prof || (prof.role !== 'owner' && prof.role !== 'manager') || prof.role_category === 'corporate_display') {
    return json({ error: 'forbidden', message: 'AI suggest is for Admins and managers.' }, 403)
  }

  const locationId = body.location_id
  const weekStart = body.week_start
  if (!locationId || !weekStart || !DAY_RE.test(weekStart)) return json({ error: 'bad_request', message: 'location_id and week_start are required' }, 400)

  const { data: locRow } = await svc.from('locations').select('id, name, account_id, timezone').eq('id', locationId).single()
  const loc = locRow as { id: string; name: string; account_id: string; timezone: string | null } | null
  if (!loc || loc.account_id !== prof.account_id) return json({ error: 'forbidden' }, 403)
  if (prof.role !== 'owner' && !(prof.location_ids ?? []).includes(loc.id)) return json({ error: 'forbidden', message: "You don't manage this site." }, 403)

  const email = (authEmail || prof.email || '').toLowerCase()
  const withIsolved = loc.account_id === MW_ACCOUNT && (await isolvedAllowed(svc, uid, email, prof.role_category, prof.name, loc.id))

  let g: Gathered
  try {
    g = await gather(svc, loc, weekStart, withIsolved)
  } catch (e) {
    console.error('suggest-schedule gather', e)
    return json({ error: 'data_failed', message: "Couldn't load this site's data: " + String((e as Error)?.message ?? e).slice(0, 200) }, 500)
  }
  const gatherMs = Date.now() - started
  const { ctx, emps } = g
  const employees = emps.map((e) => ({ id: e.id, name: `${e.first_name} ${e.last_name}`.trim() }))
  const days = ctx.days.map((d) => ({ index: d.index, date: d.date, drafted: d.draft, why_not: d.why_not ?? null }))
  const base = { model: MODEL, week_start: weekStart, employees, days, sources: ctx.sources, labor_plan: g.usedPlan }
  if (!ctx.people.length) {
    return json({ ...base, suggestions: [], notes: [], checks: { days: [], week: [] }, message: `No active employees at ${loc.name}. Add people to this site (Mighty Wash: they come from the iSolved roster) and try again.` })
  }
  const dates = ctx.days.filter((d) => d.draft).map((d) => d.date)
  if (!dates.length) {
    return json({ ...base, suggestions: [], notes: [], checks: { days: [], week: [] }, message: 'Every day this week is past or closed, so there is nothing to draft.' })
  }

  const anthropic = new Anthropic({ apiKey })
  const schema = answerSchema(ctx.people.map((p) => p.key), dates)
  const data: { type: string; text: string; cache_control?: { type: string } } = {
    type: 'text',
    text: 'Draft the schedule for this week. Data:\n' + JSON.stringify(snapshot(ctx)),
    cache_control: { type: 'ephemeral' },
  }
  const abort = new AbortController()
  const enc = new TextEncoder()

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true
      const send = (s: string) => {
        if (!open) return
        try { controller.enqueue(enc.encode(s)) } catch { open = false }
      }
      send(' ')
      const beat = setInterval(() => send(' '), HEARTBEAT_MS)
      let timedOut = false
      const timer = setTimeout(() => { timedOut = true; abort.abort() }, Math.max(1_000, AI_BUDGET_MS - (Date.now() - started)))
      const passes: Pass[] = []
      const run = () => ({ gather_ms: gatherMs, total_ms: Date.now() - started, effort: EFFORT, passes })
      try {
        const first = await askClaude(anthropic, [data], schema, abort.signal, passes).catch((e) => ({
          error: timedOut ? 'timeout' : 'ai_failed',
          message: timedOut ? 'Drafting took longer than 6 minutes, so Operator stopped it. Try again.' : 'AI suggest failed: ' + String((e as Error)?.message ?? e).slice(0, 200),
        }))
        if ('error' in first) {
          console.log(JSON.stringify({ fn: 'suggest-schedule', site: ctx.site, people: ctx.people.length, result: first.error, run: run() }))
          send(JSON.stringify({ ...first, run: run() }))
          return
        }
        const raw = flattenAnswer(first.answer, ctx)
        let draft = finish(raw, ctx)
        let notes = [...raw.notes.slice(0, 6), ...draft.notes]
        let checks = checkDraft(ctx, draft.suggestions)
        let revised = false

        // One more pass when the draft leaves gaps or breaks a rule, if there's time.
        const problems = problemsWorthFixing(checks)
        if (problems.length && Date.now() - started < SECOND_PASS_BEFORE_MS) {
          const ask = {
            type: 'text',
            text: 'Checked against the requirement and rules, your draft has these problems:\n- ' + problems.slice(0, 40).join('\n- ') +
              '\n\nYour draft:\n' + JSON.stringify(draftAsAnswer(ctx, draft.suggestions, raw.notes)) +
              '\n\nFix what you can and return the complete corrected schedule: every shift, not only the changes. Fix a gap by moving or stretching a shift, or by adding another standard shift of 4 hours or more; never by adding a short piece. Keep people on their home shifts and inside their employee cards, never past their hours_left, and the week inside week_hours.left. Where a problem cannot be fixed with these people, say why in notes.',
          }
          const second = await askClaude(anthropic, [data, ask], schema, abort.signal, passes).catch(() => null)
          if (second && 'answer' in second) {
            const raw2 = flattenAnswer(second.answer, ctx)
            const d2 = finish(raw2, ctx)
            const c2 = checkDraft(ctx, d2.suggestions)
            if (d2.suggestions.length && score(c2) < score(checks)) {
              draft = d2
              notes = [...raw2.notes.slice(0, 6), ...d2.notes]
              checks = c2
              revised = true
            }
          }
        }

        const suggestions: Suggestion[] = draft.suggestions
        console.log(JSON.stringify({
          fn: 'suggest-schedule', site: ctx.site, people: ctx.people.length, days: dates.length,
          shifts: suggestions.length, short_slots: checks.short_slots, over_40: checks.over_40, over_days: checks.over_days, low: checks.low, hours: checks.hours, cards: ctx.people.filter((p) => p.card).length, revised, plan: g.usedPlan, run: run(),
        }))
        send(JSON.stringify({
          ...base,
          suggestions,
          notes,
          checks: { days: checks.days, week: checks.week },
          hours: checks.hours,
          revised,
          run: run(),
          ...(suggestions.length ? {} : { message: "Claude didn't return any usable shifts. Try again." }),
        }))
      } finally {
        clearInterval(beat)
        clearTimeout(timer)
        open = false
        try { controller.close() } catch { /* the page hung up */ }
      }
    },
    cancel() {
      abort.abort()
    },
  })

  return new Response(stream, {
    status: 200,
    headers: {
      ...corsHeaders(origin),
      'Content-Type': 'application/json',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  })
})
