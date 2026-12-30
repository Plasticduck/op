// isolved-live — Supabase Edge Function (Deno).
// Real-time labor: who is currently clocked in, broken out by site, with each
// person's hours for the current pay week. The pay week runs Monday -> Sunday,
// so "this week" = Monday of the current week through today (inclusive).
//
// Source: iSolved timecardData. An OPEN punch (clocked in, not out) is an entry
// with outPunchId null and a real in-time; its clock-in time is
// inPunchDateTimeEffective (Central local). Week hours = sum of payItemHours
// (paid hours, matching the Labor Data report) plus time accrued on an open punch.
//
// Auth: the listed people, anyone granted On the Clock, and regular managers, who get
// their own site only (_shared/site_manager.ts); or the service role.
// Secrets: ISOLVED_BASE_URL, ISOLVED_CLIENT_ID, ISOLVED_API_SECRET, ISOLVED_CLIENT,
//          ISOLVED_LEGAL.

import { createClient } from 'npm:@supabase/supabase-js@2'
import { pageGranted } from '../_shared/page_access.ts'
import { managerLive, siteManagerOf, type SiteManager } from '../_shared/site_manager.ts'

// deno-lint-ignore no-explicit-any
type Any = any
// Who may view live labor. Covers the Labor Data page allowlist plus the wider
// set granted the dedicated On the Clock page (regional managers + owners).
const LABOR_DATA_EMAILS = new Set([
  'kevan@washlyfe.com',
  'lkeith@mighty-wash.com',
  'kellyspiller@mighty-wash.com',
  'kspiller@mighty-wash.com',
  'zachary@mighty-wash.com',
  'mcanales@mighty-wash.com',
  'isabel@mighty-wash.com',
  'rbreed@mighty-wash.com',
  'djones@mighty-wash.com',
])
const OPEN_ACCRUAL_CAP_H = 16 // cap in-progress time added to week totals (guards forgotten punches)
const FT_YEAR_HOURS = 2080
const OT_MULTIPLIER = 1.5

// Effective hourly rate for estimating labor cost (base rate, else derived).
function annualSalaryOf(e: Any): number {
  const annual = Number(e.annualSalary) || 0
  if (annual > 0) return annual
  const perPay = Number(e.perPaySalary) || 0
  const freq = Number(e.payFrequency) || 0
  return perPay > 0 && freq > 0 ? perPay * freq : 0
}
function effRate(e: Any): number {
  const hr = Number(e.hourlyRate) || 0
  if (hr > 0) return hr
  const annual = annualSalaryOf(e)
  return annual > 0 ? annual / FT_YEAR_HOURS : 0
}
const siteNumOf = (label: string): number => { const m = label.match(/^MW(\d+)$/); return m ? parseInt(m[1], 10) : 9999 }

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
    Vary: 'Origin',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  }
}
const json = (body: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(origin), 'Content-Type': 'application/json' } })

function jwtRole(auth: string): string | null {
  const t = auth.replace(/^Bearer\s+/i, '').split('.')
  if (t.length !== 3) return null
  try { return JSON.parse(atob(t[1].replace(/-/g, '+').replace(/_/g, '/'))).role ?? null } catch { return null }
}

// Roster workLocation -> site: "#NN" -> MWNN, COR* -> Corporate, SPT/SPO* ->
// Spotless (matches the Labor Data report).
function siteFromWorkLocation(wl: string): string {
  if (!wl) return 'Unassigned'
  const m = wl.match(/#\s*(\d+)/)
  if (m) return 'MW' + m[1].padStart(2, '0')
  const u = wl.trim().toUpperCase()
  if (u.startsWith('COR')) return 'Corporate'
  if (u.startsWith('SPT') || u.startsWith('SPO')) return 'Spotless'
  return 'Unassigned'
}

// Timecard "Location" labor codes: NN -> MWNN, COR -> Corporate, SPO -> Spotless.
function siteLabel(code: string): string {
  if (!code) return 'Unassigned'
  if (/^\d+$/.test(code)) return 'MW' + code.padStart(2, '0')
  const u = code.toUpperCase()
  if (u === 'COR') return 'Corporate'
  if (u === 'SPO') return 'Spotless'
  return code
}

// Central-time parts for a Date (DST-safe via Intl).
function centralParts(d: Date): { date: string; iso: string } {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  })
  const p: Record<string, string> = {}
  for (const part of fmt.formatToParts(d)) p[part.type] = part.value
  const hh = p.hour === '24' ? '00' : p.hour
  return { date: `${p.year}-${p.month}-${p.day}`, iso: `${p.year}-${p.month}-${p.day}T${hh}:${p.minute}:${p.second}` }
}
const dowOf = (dateStr: string): number => new Date(dateStr + 'T12:00:00Z').getUTCDay() // 0=Sun
const addDays = (dateStr: string, n: number): string => new Date(new Date(dateStr + 'T00:00:00Z').getTime() + n * 86400_000).toISOString().slice(0, 10)
// Minutes between two naive Central datetime strings (same tz), in hours.
const diffHours = (fromIso: string, toIso: string): number => (Date.parse(toIso + 'Z') - Date.parse(fromIso + 'Z')) / 3600_000
const isMidnight = (iso: string): boolean => /T00:00:00$/.test(iso)
const hhmm = (iso: string): string => {
  const m = iso.match(/T(\d{2}):(\d{2})/)
  if (!m) return ''
  let h = parseInt(m[1], 10); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12; if (h === 0) h = 12
  return `${h}:${m[2]} ${ap}`
}

async function getToken(base: string, cid: string, secret: string): Promise<string> {
  const res = await fetch(base + '/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: 'Basic ' + btoa(cid + ':' + secret) },
    body: 'grant_type=client_credentials',
  })
  const j = (await res.json()) as Any
  if (!res.ok || !j.access_token) throw new Error('token failed ' + res.status)
  return j.access_token as string
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin')
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(origin) })

  const url = Deno.env.get('SUPABASE_URL')!
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!

  // A regular manager's limits, whatever else they've been granted.
  let manager: SiteManager | null = null
  const auth = req.headers.get('Authorization') ?? ''
  if (jwtRole(auth) !== 'service_role') {
    if (!auth.startsWith('Bearer ')) return json({ error: 'unauthorized' }, 401, origin)
    const userClient = createClient(url, anonKey, { global: { headers: { Authorization: auth } } })
    const { data: u } = await userClient.auth.getUser()
    if (!u.user) return json({ error: 'unauthorized' }, 401, origin)
    const svc = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
    try {
      manager = await siteManagerOf(svc, { id: u.user.id })
    } catch (e) {
      return json({ error: 'access_check_failed', message: e instanceof Error ? e.message : String(e) }, 500, origin)
    }
    if (manager && !manager.sites.size) {
      return json({ error: 'forbidden', message: 'No site is assigned to this login, so there is no labor to show.' }, 403, origin)
    }
    // Otherwise the listed people, or anyone the super admin granted On the Clock.
    if (!manager && !LABOR_DATA_EMAILS.has((u.user.email ?? '').toLowerCase()) && !(await pageGranted(svc, u.user.id, '/app/hr/on-the-clock'))) {
      return json({ error: 'forbidden', message: 'Labor data is restricted to approved users.' }, 403, origin)
    }
  }

  const base = Deno.env.get('ISOLVED_BASE_URL')
  const cid = Deno.env.get('ISOLVED_CLIENT_ID')
  const secret = Deno.env.get('ISOLVED_API_SECRET')
  const client = Deno.env.get('ISOLVED_CLIENT')
  const legal = Deno.env.get('ISOLVED_LEGAL')
  if (!base || !cid || !secret || !client || !legal) return json({ error: 'no_key', message: 'iSolved is not configured.' }, 503, origin)

  const now = new Date()
  const cNow = centralParts(now)
  const today = cNow.date
  // Week starts Monday. dowOf is 0=Sun..6=Sat, so days since Monday = (dow + 6) % 7.
  const weekStart = addDays(today, -((dowOf(today) + 6) % 7)) // Monday of the current week

  type Emp = {
    employeeNumber: string; name: string; salaried: boolean
    onClock: boolean; clockInAt: string | null; clockInSite: string | null; elapsedHours: number
    totalWeekHours: number; totalWeekCost: number; totalWeekPTO: number
    bySite: Map<string, { hours: number; dayHours: number; cost: number; dayCost: number; pto: number; dayPTO: number; onClock: boolean; clockInAt: string | null; elapsedHours: number }>
  }
  const emps = new Map<string, Emp>()
  const empOf = (num: string, name: string): Emp => {
    let e = emps.get(num)
    if (!e) { e = { employeeNumber: num, name, salaried: false, onClock: false, clockInAt: null, clockInSite: null, elapsedHours: 0, totalWeekHours: 0, totalWeekCost: 0, totalWeekPTO: 0, bySite: new Map() }; emps.set(num, e) }
    return e
  }
  const siteBucket = (e: Emp, site: string) => {
    let b = e.bySite.get(site)
    if (!b) { b = { hours: 0, dayHours: 0, cost: 0, dayCost: 0, pto: 0, dayPTO: 0, onClock: false, clockInAt: null, elapsedHours: 0 }; e.bySite.set(site, b) }
    return b
  }

  // Weekly salary cost per site from the roster: each ACTIVE salaried person's
  // annual salary / 52, assigned to their iSolved work location. Salaried staff
  // don't punch a clock, so their cost comes from the roster, not timecards (same
  // approach as the Salaried Labor / Labor Data views). Corporate and Unassigned
  // are excluded — not operational wash sites shown here. Declared outside the try
  // so the per-site overlay after the fetch can read it.
  const salaryWeekBySite = new Map<string, number>()
  // The site iSolved has each person coded to, by number and by id.
  const homeByKey = new Map<string, string>()

  try {
    let token = await getToken(base, cid, secret)
    const getJson = async (pageUrl: string): Promise<Any> => {
      let res = await fetch(pageUrl, { headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' } })
      if (res.status === 401) { token = await getToken(base, cid, secret); res = await fetch(pageUrl, { headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' } }) }
      if (!res.ok) throw new Error(`isolved ${res.status}`)
      return await res.json()
    }

    // The iSolved API is 0-INDEXED and its nextPageUrl is unreliable at large page
    // sizes (starting at page=1 silently drops the whole first page). Page from 0
    // with a modest size until an empty page.
    const PAGE_SIZE = 100

    // Employee roster -> hourly rate, for an ESTIMATED labor cost (base rate x
    // hours, overtime at 1.5x). Rates/names only; no SSN/DOB leaves the function.
    const rateByKey = new Map<string, number>()
    // Salaried vs hourly comes from the roster payType ('Salary'), matching the
    // Labor Data report. Used to label people in the view.
    const salariedByKey = new Map<string, boolean>()
    for (let page = 0; page < 100; page++) {
      const d = await getJson(`${base}/api/clients/${client}/legals/${legal}/employees?pageSize=${PAGE_SIZE}&page=${page}`)
      const results = d.results ?? []
      if (results.length === 0) break
      for (const e of results) {
        const r = effRate(e)
        const salaried = String(e.payType ?? '') === 'Salary'
        if (e.employeeNumber != null) { rateByKey.set(String(e.employeeNumber), r); salariedByKey.set(String(e.employeeNumber), salaried) }
        if (e.id != null) { rateByKey.set('id:' + String(e.id), r); salariedByKey.set('id:' + String(e.id), salaried) }
        const home = siteFromWorkLocation(String(e.workLocation ?? ''))
        if (e.employeeNumber != null) homeByKey.set(String(e.employeeNumber), home)
        if (e.id != null) homeByKey.set('id:' + String(e.id), home)
        if (salaried && String(e.employmentStatus) === 'Active') {
          const site = home
          const weekly = annualSalaryOf(e) / 52
          if (weekly > 0 && site !== 'Corporate' && site !== 'Unassigned') {
            salaryWeekBySite.set(site, (salaryWeekBySite.get(site) ?? 0) + weekly)
          }
        }
      }
    }

    for (let page = 0; page < 60; page++) {
      const d = await getJson(`${base}/api/clients/${client}/legals/${legal}/timecardData?startDate=${weekStart}&endDate=${today}&pageSize=${PAGE_SIZE}&page=${page}`)
      const results = d.results ?? []
      if (results.length === 0) break
      for (const r of results) {
        const num = String(r.employeeNumber ?? r.employeeId ?? '')
        const name = [r.employeeFirstName, r.employeeLastName].filter(Boolean).join(' ').trim() || num
        const rate = rateByKey.get(num) ?? rateByKey.get('id:' + String(r.employeeId)) ?? 0
        const e = empOf(num, name)
        e.salaried = salariedByKey.get(num) ?? salariedByKey.get('id:' + String(r.employeeId)) ?? e.salaried
        // An open punch only means "on the clock" if its in-time is AFTER the
        // employee's latest genuine clock-OUT. iSolved stores completed blocks with
        // NULL punch IDs but real in/out TIMES (manual/adjusted), and leaves stale
        // in-punches whose out == in; keying off the out TIME (not the punch id)
        // keeps those from showing the person as still clocked in.
        // A genuine clock-OUT is an out time that is either from a real out punch
        // (outPunchId present — e.g. an auto "Out" logged at the same minute as its
        // placeholder in) or simply after the in. Both encodings mean "clocked out".
        let latestOut = ''
        for (const t of r.timecardData ?? []) {
          const i = String(t.inPunchDateTimeEffective ?? '')
          const o = String(t.outPunchDateTimeEffective ?? '')
          if (o && (t.outPunchId != null || o > i) && o > latestOut) latestOut = o
        }
        for (const t of r.timecardData ?? []) {
          const loc = (t.labors ?? []).find((l: Any) => l.laborTitle === 'Location')?.laborValue ?? ''
          const site = siteLabel(String(loc))
          if (site === 'Corporate') continue // Corporate (office) staff are not part of the On the Clock view
          const bucket = siteBucket(e, site)
          const isToday = String(t.timecardDate ?? '').slice(0, 10) === today
          // Worked hours + estimated cost for completed/partial entries. PTO
          // (payItemName "PTO" / code 03) is tracked separately and is NOT counted
          // in worked hours or in the daily/weekly cost.
          let hrs = 0, cost = 0, pto = 0
          for (const p of t.payItems ?? []) {
            const h = Number(p.payItemHours) || 0
            const type = String(p.payItemName || p.payItemCode || '')
            if (/pto/i.test(type) || String(p.payItemCode) === '03') { pto += h; continue }
            hrs += h
            cost += rate * h * (/overtime/i.test(type) ? OT_MULTIPLIER : 1)
          }
          bucket.hours += hrs; bucket.cost += cost; bucket.pto += pto
          e.totalWeekHours += hrs; e.totalWeekCost += cost; e.totalWeekPTO += pto
          if (isToday) { bucket.dayHours += hrs; bucket.dayCost += cost; bucket.dayPTO += pto }
          // Open = currently clocked in: an in-time with no genuine out (no real
          // out punch and no out time after the in), and no later clock-out supersedes it.
          const inEff = String(t.inPunchDateTimeEffective ?? '')
          const outEff = String(t.outPunchDateTimeEffective ?? '')
          const hasOut = !!outEff && (t.outPunchId != null || outEff > inEff)
          const open = !!inEff && !isMidnight(inEff) && !hasOut
            && (!latestOut || inEff > latestOut)
          if (open) {
            const elapsed = Math.max(0, diffHours(inEff, cNow.iso))
            const accr = Math.min(elapsed, OPEN_ACCRUAL_CAP_H)
            bucket.onClock = true; bucket.clockInAt = inEff; bucket.elapsedHours = Math.round(elapsed * 100) / 100
            bucket.hours += accr; e.totalWeekHours += accr
            bucket.cost += rate * accr; e.totalWeekCost += rate * accr
            if (isToday) { bucket.dayHours += accr; bucket.dayCost += rate * accr }
            // An employee's headline clock-in = their most recent open punch.
            if (!e.clockInAt || inEff > e.clockInAt) { e.onClock = true; e.clockInAt = inEff; e.clockInSite = site; e.elapsedHours = Math.round(elapsed * 100) / 100 }
          }
        }
      }
    }
  } catch (e) {
    return json({ error: 'isolved_error', message: e instanceof Error ? e.message : String(e) }, 502, origin)
  }

  // Build per-site breakout.
  type SiteEmp = { employeeNumber: string; name: string; salaried: boolean; onClock: boolean; clockInAt: string | null; clockInTime: string | null; elapsedHours: number; siteDayHours: number; siteDayCost: number; siteWeekHours: number; siteWeekCost: number; siteWeekPTO: number; siteDayPTO: number; totalWeekHours: number }
  const sitesMap = new Map<string, { site: string; clockedIn: number; weekHours: number; weekCost: number; weekCostSalary: number; weekCostHourly: number; weekPTO: number; employees: SiteEmp[] }>()
  const round = (n: number) => Math.round(n * 100) / 100
  for (const e of emps.values()) {
    for (const [site, b] of e.bySite) {
      if (b.hours <= 0 && !b.onClock && b.pto <= 0) continue
      let s = sitesMap.get(site)
      if (!s) { s = { site, clockedIn: 0, weekHours: 0, weekCost: 0, weekCostSalary: 0, weekCostHourly: 0, weekPTO: 0, employees: [] }; sitesMap.set(site, s) }
      s.employees.push({
        employeeNumber: e.employeeNumber, name: e.name, salaried: e.salaried,
        onClock: b.onClock, clockInAt: b.clockInAt, clockInTime: b.clockInAt ? hhmm(b.clockInAt) : null,
        elapsedHours: round(b.elapsedHours), siteDayHours: round(b.dayHours), siteDayCost: round(b.dayCost), siteWeekHours: round(b.hours), siteWeekCost: round(b.cost), siteWeekPTO: round(b.pto), siteDayPTO: round(b.dayPTO), totalWeekHours: round(e.totalWeekHours),
      })
      s.weekHours += b.hours
      s.weekPTO += b.pto
      // Hourly cost comes from punches; salaried punch cost is ignored (salary is
      // costed from the roster below). PTO is excluded from cost entirely.
      if (!e.salaried) s.weekCostHourly += b.cost
      if (b.onClock) s.clockedIn += 1
    }
  }

  // Overlay roster-based weekly salary cost onto each site (adding a card for a
  // site that has active salaried staff but no punches this week), then total.
  for (const [site, weekly] of salaryWeekBySite) {
    let s = sitesMap.get(site)
    if (!s) { s = { site, clockedIn: 0, weekHours: 0, weekCost: 0, weekCostSalary: 0, weekCostHourly: 0, weekPTO: 0, employees: [] }; sitesMap.set(site, s) }
    s.weekCostSalary += weekly
  }
  for (const s of sitesMap.values()) s.weekCost = s.weekCostHourly + s.weekCostSalary

  const sites = [...sitesMap.values()].map((s) => ({
    site: s.site, clockedIn: s.clockedIn, weekHours: round(s.weekHours), weekCost: round(s.weekCost), weekCostSalary: round(s.weekCostSalary), weekCostHourly: round(s.weekCostHourly), weekPTO: round(s.weekPTO), employeeCount: s.employees.length,
    employees: s.employees.sort((a, b) => (Number(b.onClock) - Number(a.onClock)) || (b.siteWeekHours - a.siteWeekHours)),
  })).sort((a, b) => (siteNumOf(a.site) - siteNumOf(b.site)) || a.site.localeCompare(b.site, undefined, { numeric: true }))

  const central = { now: cNow.iso, today, weekStart, weekLabel: `${weekStart} to ${addDays(weekStart, 6)}` }
  if (manager) {
    const homeOf = (num: string) => homeByKey.get(num) ?? homeByKey.get('id:' + num)
    return json({
      ok: true, generatedAt: now.toISOString(), central,
      scope: { sites: [...manager.sites].sort(), payView: manager.showPay ? 'site' : 'none' },
      ...managerLive(sites, manager, homeOf),
    }, 200, origin)
  }

  // Only employees with non-Corporate activity (Corporate-only staff were skipped
  // above and leave no site buckets), so the summary matches the shown sites.
  const active = [...emps.values()].filter((e) => e.bySite.size > 0)
  return json({
    ok: true,
    generatedAt: now.toISOString(),
    central,
    totals: {
      clockedIn: active.filter((e) => e.onClock).length,
      weekHours: round(active.reduce((s, e) => s + e.totalWeekHours, 0)),
      weekCost: round(sites.reduce((a, s) => a + s.weekCost, 0)),
      weekCostSalary: round(sites.reduce((a, s) => a + s.weekCostSalary, 0)),
      weekCostHourly: round(sites.reduce((a, s) => a + s.weekCostHourly, 0)),
      weekPTO: round(sites.reduce((a, s) => a + s.weekPTO, 0)),
      employees: active.length,
      sites: sites.length,
    },
    sites,
  }, 200, origin)
})
