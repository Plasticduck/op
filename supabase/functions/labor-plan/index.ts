// labor-plan — Supabase Edge Function (Deno).
// Mighty Wash labor planning from Kelly Spiller's handoff (docs/labor-planning/NOTES.md):
// forecast cars by site, day and hour, the people each 30 minutes needs, the hours to
// allot, and how the schedule and the actual iSolved labor compare. The rules are in
// _shared/staffing.ts, the plan in _shared/labor_plan.ts; site rules in labor_site_config (migration 0279).
//
// Actions (POST body):
//   { action: 'plan', site, start, end }   up to 14 days for one site (planners)
//   { action: 'actuals', days?, start?, end? }   copy iSolved totals per site and day
//        into labor_actuals, and each person's worked days into labor_employee_days
//        (service role: hourly + nightly crons, migrations 0280-0281)
//   { action: 'snapshot' }   archive the next 14 days per modeled site in
//        labor_forecasts, one row per morning (service role: daily cron)
//
// Who: the planners (PLANNER_EMAILS, the same list as auth_is_labor_planner() in SQL)
// or the service role. Planners see totals only: no names and no pay, since one of
// them isn't on the Labor Data list. Nothing here writes a schedule.

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { addDays, headcountBySlot, parsePunch, SLOT_MIN, toHHMM, weatherFactors, type Interval } from '../_shared/staffing.ts'
import {
  buildPlan, HISTORY_START, histDays, later, loadSite, MAX_DAYS, MW_ACCOUNT, NM_SITES, planDay, r1, siteLabel, siteZone, sum, zoneNow,
} from '../_shared/labor_plan.ts'

const PLANNER_EMAILS = new Set(['kevan@washlyfe.com', 'kellyspiller@mighty-wash.com'])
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
function jwtRole(auth: string): string | null {
  const t = auth.replace(/^Bearer\s+/i, '').split('.')
  if (t.length !== 3) return null
  try { return JSON.parse(atob(t[1].replace(/-/g, '+').replace(/_/g, '/'))).role ?? null } catch { return null }
}


// Copy iSolved's day-by-day totals per site into labor_actuals. Needs a JWT service
// key on the request to pass on to isolved-labor (the cron's).
async function syncActuals(svc: SupabaseClient, auth: string, start: string, end: string) {
  const url = Deno.env.get('SUPABASE_URL')!
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), 110_000)
  let res: Response
  try {
    res = await fetch(`${url}/functions/v1/isolved-labor`, {
      method: 'POST',
      headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ startDate: start, endDate: end, salariedScope: 'exclude-corporate', daily: true, dailyEmployees: {} }),
      signal: ctl.signal,
    })
  } catch (e) {
    clearTimeout(timer)
    return { ok: false, error: 'isolved_unreachable', message: String((e as Error)?.message ?? e) }
  }
  clearTimeout(timer)
  if (!res.ok) return { ok: false, error: 'isolved_error', status: res.status, message: (await res.text()).slice(0, 300) }
  // deno-lint-ignore no-explicit-any
  const j: any = await res.json()
  const daysOut = (j?.daily?.days ?? []) as { date: string; sites: { site: string; totalHours: number; pto: number; employees: number }[] }[]
  const empDays = (j?.daily?.employeeDays ?? []) as { employeeNumber: string; payType: string; date: string; site: string; hours: number; punches: string[] }[]
  const rows: Record<string, unknown>[] = []
  // One row per person, site and day; the upsert refuses a key twice in one batch.
  const personRows = new Map<string, { account_id: string; site_number: number; date: string; isolved_number: string; pay_type: string | null; hours: number; punches: string[]; synced_at: string }>()
  const now = new Date().toISOString()
  for (const day of daysOut) {
    for (const s of day.sites ?? []) {
      const m = /^MW(\d+)$/.exec(s.site)
      if (!m) continue
      const site = Number(m[1])
      const zone = siteZone(site)
      const local = zoneNow(zone)
      const shift = NM_SITES.has(site) ? -60 : 0
      const people = empDays.filter((e) => e.date === day.date && e.site === s.site)
      let open = 0
      const ivs: Interval[][] = people.map((p) => {
        const list: Interval[] = []
        const times: string[] = []
        for (const pp of p.punches ?? []) {
          const iv = parsePunch(pp, shift, day.date === local.date ? local.min : null)
          if (iv) times.push(`${toHHMM(Math.max(0, iv.from))}-${iv.to == null ? '' : toHHMM(iv.to)}`)
          if (!iv || iv.to == null) { open++; continue }
          list.push(iv)
        }
        if (p.employeeNumber && (Number(p.hours) > 0 || times.length)) {
          const key = `${site}|${day.date}|${p.employeeNumber}`
          const had = personRows.get(key)
          if (had) {
            had.hours = r1(had.hours + (Number(p.hours) || 0))
            had.punches.push(...times)
          } else {
            personRows.set(key, {
              account_id: MW_ACCOUNT, site_number: site, date: day.date, isolved_number: String(p.employeeNumber),
              pay_type: p.payType || null, hours: Number(p.hours) || 0, punches: times, synced_at: now,
            })
          }
        }
        return list
      })
      const slots: string[] = []
      for (let t = 0; t < 1440; t += SLOT_MIN) slots.push(toHHMM(t))
      const head = headcountBySlot(ivs, slots)
      const headcount: Record<string, number> = {}
      slots.forEach((st, i) => { if (head[i] > 0) headcount[st] = head[i] })
      rows.push({
        account_id: MW_ACCOUNT,
        site_number: site,
        date: day.date,
        hours: s.totalHours ?? 0,
        gm_hours: r1(sum(people.filter((p) => p.payType === 'Salary').map((p) => Number(p.hours) || 0))),
        pto: s.pto ?? 0,
        people: s.employees ?? 0,
        headcount,
        open_punches: open,
        synced_at: now,
      })
    }
  }
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await svc.from('labor_actuals').upsert(rows.slice(i, i + 500), { onConflict: 'account_id,site_number,date' })
    if (error) return { ok: false, error: 'write_failed', message: error.message }
  }
  // Each person's worked days (for AI suggest's history). A corrected timecard can
  // drop a person from a day, so the synced days are replaced, not merged.
  if (daysOut.length) {
    const { error: delErr } = await svc.from('labor_employee_days').delete().eq('account_id', MW_ACCOUNT).gte('date', start).lte('date', end)
    if (delErr) return { ok: false, error: 'write_failed', message: delErr.message }
    const list = [...personRows.values()]
    for (let i = 0; i < list.length; i += 500) {
      const { error } = await svc.from('labor_employee_days').upsert(list.slice(i, i + 500), { onConflict: 'account_id,site_number,date,isolved_number' })
      if (error) return { ok: false, error: 'write_failed', message: error.message }
    }
  }
  return { ok: true, start, end, rows: rows.length, person_days: personRows.size }
}

// Archive the next 14 days per modeled site. A site that already has this
// morning's rows is skipped, so the retry run only fills what the first missed.
async function snapshot(svc: SupabaseClient) {
  const { data: cur } = await svc.from('labor_site_config_current').select('site_number, family').eq('account_id', MW_ACCOUNT)
  const sites = ((cur ?? []) as { site_number: number; family: string }[]).filter((c) => c.family !== 'exclude').map((c) => c.site_number).sort((a, b) => a - b)
  const madeOn = zoneNow('America/Chicago').date
  const { data: done } = await svc.from('labor_forecasts').select('site_number').eq('account_id', MW_ACCOUNT).eq('made_on', madeOn)
  const have = new Set(((done ?? []) as { site_number: number }[]).map((r) => r.site_number))
  const results: Record<string, number | string> = {}
  const todo = sites.filter((s) => !have.has(s))
  for (let i = 0; i < todo.length; i += 6) {
    await Promise.all(todo.slice(i, i + 6).map(async (site) => {
      try {
        const today = zoneNow(siteZone(site)).date
        const end = addDays(today, MAX_DAYS - 1)
        const d = await loadSite(svc, site, later(HISTORY_START, addDays(today, -365)), today, end)
        const hist = histDays(d, today)
        const factors = weatherFactors(hist)
        const rows: Record<string, unknown>[] = []
        for (let dt = today; dt <= end; dt = addDays(dt, 1)) {
          const p = planDay(site, dt, today, d, hist, factors, null, [], null)
          if (!p.modeled || p.forecast.cars == null) continue
          const hourly: Record<string, [number, number]> = {}
          p.forecast.hourly?.forEach((v, h) => { if (v > 0 || (p.forecast.hourly_upside?.[h] ?? 0) > 0) hourly[String(h)] = [v, p.forecast.hourly_upside![h]] })
          const w = d.weather.get(dt)
          rows.push({
            account_id: MW_ACCOUNT, site_number: site, date: dt, made_on: madeOn,
            lead_days: Math.round((Date.parse(dt) - Date.parse(today)) / 86400_000),
            baseline_cars: p.forecast.cars, hourly, sample_days: p.forecast.sample_days,
            weather: w ?? null, weather_kind: p.weather.kind, weather_factor: p.weather.factor, adjusted_cars: p.weather.adjusted_cars,
            coverage_hours: p.plan.coverage_hours, allotted_hours: p.plan.allotted, rules_id: p.rules_id,
          })
        }
        const { error } = await svc.from('labor_forecasts').upsert(rows, { onConflict: 'account_id,site_number,date,made_on' })
        results[siteLabel(site)] = error ? 'error: ' + error.message : rows.length
      } catch (e) {
        results[siteLabel(site)] = 'error: ' + String((e as Error)?.message ?? e)
      }
    }))
  }
  return { ok: true, made_on: madeOn, skipped: [...have].length, results }
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin')
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(origin), 'Content-Type': 'application/json' } })
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(origin) })
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const url = Deno.env.get('SUPABASE_URL')!
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const auth = req.headers.get('Authorization') ?? ''
  if (!auth.startsWith('Bearer ')) return json({ error: 'unauthorized', message: 'Sign in first.' }, 401)
  const isService = jwtRole(auth) === 'service_role' || auth === `Bearer ${serviceKey}`

  // deno-lint-ignore no-explicit-any
  let body: any = {}
  try { body = await req.json() } catch { /* empty */ }
  const action = String(body?.action ?? 'plan')

  if (!isService) {
    const userClient = createClient(url, anonKey, { global: { headers: { Authorization: auth } } })
    const { data: u } = await userClient.auth.getUser()
    const email = (u.user?.email ?? '').trim().toLowerCase()
    if (!u.user) return json({ error: 'unauthorized', message: 'Sign in first.' }, 401)
    if (!PLANNER_EMAILS.has(email)) return json({ error: 'forbidden', message: 'Labor planning is limited to the planners for now.' }, 403)
    if (action !== 'plan') return json({ error: 'forbidden', message: 'That runs on a schedule.' }, 403)
  }
  const svc = createClient(url, serviceKey, { auth: { persistSession: false } })

  try {
    if (action === 'plan') {
      const site = Number(body.site)
      const start = String(body.start ?? '')
      const end = String(body.end ?? start)
      if (!Number.isInteger(site) || site < 1 || site > 99) return json({ error: 'bad_request', message: 'Pick a site.' }, 400)
      if (!DAY_RE.test(start) || !DAY_RE.test(end) || end < start) return json({ error: 'bad_request', message: 'Dates are YYYY-MM-DD, start on or before end.' }, 400)
      if (addDays(start, MAX_DAYS - 1) < end) return json({ error: 'bad_request', message: `Up to ${MAX_DAYS} days at a time.` }, 400)
      if (start < HISTORY_START) return json({ error: 'bad_request', message: `Hourly history starts ${HISTORY_START}.` }, 400)
      return json(await buildPlan(svc, site, start, end))
    }
    if (action === 'actuals') {
      if (jwtRole(auth) !== 'service_role') return json({ error: 'needs_jwt', message: 'isolved-labor needs a JWT service key; call with the legacy service_role JWT.' }, 400)
      const today = zoneNow('America/Chicago').date
      const days = Math.max(1, Math.min(31, Number(body.days) || 2))
      const start = DAY_RE.test(String(body.start ?? '')) ? String(body.start) : addDays(today, -(days - 1))
      const end = DAY_RE.test(String(body.end ?? '')) ? String(body.end) : today
      return json(await syncActuals(svc, auth, start, end))
    }
    if (action === 'snapshot') return json(await snapshot(svc))
    return json({ error: 'bad_request', message: 'Unknown action.' }, 400)
  } catch (e) {
    console.error('labor-plan', e)
    return json({ error: 'failed', message: String((e as Error)?.message ?? e) }, 500)
  }
})
