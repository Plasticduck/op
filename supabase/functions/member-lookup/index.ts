// member-lookup — Supabase Edge Function (Deno).
// Active-member lookup by license plate for the lube center. Given a plate, it
// asks BOTH car-wash systems whether that vehicle is an active member:
//   - FlexWash: POST /external/resolve-vehicle { licensePlate } -> the vehicle's
//     subscription (current status from its statusLog, package, memberSince).
//   - DRB (SiteWatch): find the plate in the live database and decide "active"
//     from recent membership billing (an ARM plan purchase or recharge in the
//     trailing window). SiteWatch's plate table isn't referenced anywhere else in
//     the app, so the plate column is DISCOVERED from the Firebird catalog at
//     runtime (cached) and the match is reported in `drb.diagnostics` so the exact
//     schema can be confirmed against a real plate.
//
// { mode: 'active_counts' } instead counts every store's active memberships in both
// systems, for Operator AI's active_memberships tool (rules in counts.ts); a manager
// gets only their own stores.
//
// Body: { plate: string, state?: string } | { mode: 'discover' } | { mode: 'active_counts' }
// Auth: owner/manager of the Mighty Wash account, or the service role.
// Secrets: FLEXWASH_CLIENT_ID, FLEXWASH_CLIENT_SECRET, MW_DASHBOARD_PASSWORD,
//          MW_DASHBOARD_URL (optional).

import { createClient } from 'npm:@supabase/supabase-js@2'
import { billingWindow, centralToday, countsSql, drbBySite, flexByCarWash, mergeCounts, parseSiteList } from './counts.ts'

const FLEX_BASE = 'https://api.flexwash.com'
const PROVIDER = 'flexwash'
const DEFAULT_DRB_BASE = 'https://dashboard.tail1e050b.ts.net'
const MW_ACCOUNT = '54f3e299-1f61-4ed2-9921-3d02160b72e6'
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36'
// ARM membership billing lives under this report-category branch; a purchase or
// recharge here in the trailing window means an active DRB member.
const ARM_BILLING_BRANCH = '001004'
const ACTIVE_WINDOW_DAYS = 45
// FlexWash subscription statuses that count as an active (or paused-but-kept) member.
const FLEX_ACTIVE = new Set(['active', 'active_external', 'prepaid_active'])
const FLEX_PAUSED = new Set(['frozen'])

// deno-lint-ignore no-explicit-any
type Any = any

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

// Normalize a plate for matching: uppercase, strip everything but A-Z0-9.
const normPlate = (s: string) => (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '')

// ---- FlexWash -------------------------------------------------------------
async function getFlexToken(svc: Any, clientId: string, clientSecret: string): Promise<string> {
  const { data: cached } = await svc.from('service_tokens').select('token, expires_at').eq('provider', PROVIDER).maybeSingle()
  if (cached && new Date(cached.expires_at).getTime() > Date.now() + 60_000) return cached.token as string
  const res = await fetch(`${FLEX_BASE}/external/access-token`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId, clientSecret }),
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok || !j.accessToken) throw new Error(`token request failed (${res.status})`)
  await svc.from('service_tokens').upsert(
    { provider: PROVIDER, token: j.accessToken, expires_at: new Date(Date.now() + 23 * 3600_000).toISOString(), updated_at: new Date().toISOString() },
    { onConflict: 'provider' },
  )
  return j.accessToken as string
}

async function flexPost(token: string, path: string, body: unknown): Promise<{ status: number; data: Any }> {
  const res = await fetch(`${FLEX_BASE}${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body ?? {}),
  })
  const data = await res.json().catch(() => null)
  return { status: res.status, data }
}

// resolve-vehicle requires an organizationId (query param), and the car-wash-list
// endpoint ALSO requires it (chicken-and-egg). Customer endpoints work without it,
// so the org id is discovered once via a recent payment -> order -> customer detail
// (customer.carWash.organizationId), then cached in service_tokens + memory. An
// explicit FLEXWASH_ORG_ID env var overrides discovery.
let flexOrgIdCache: string | null = null
let flexOrgDebug: Any = {}
async function discoverFlexOrgId(svc: Any, token: string, carWashIds: string[]): Promise<string | null> {
  if (flexOrgIdCache) { flexOrgDebug = { orgSource: 'memory', orgId: flexOrgIdCache }; return flexOrgIdCache }
  const env = Deno.env.get('FLEXWASH_ORG_ID')
  if (env) { flexOrgIdCache = env; flexOrgDebug = { orgSource: 'env', orgId: env }; return env }
  const { data: stored } = await svc.from('service_tokens').select('token, expires_at').eq('provider', 'flexwash_org').maybeSingle()
  if (stored?.token && new Date(stored.expires_at).getTime() > Date.now()) {
    flexOrgIdCache = stored.token; flexOrgDebug = { orgSource: 'cache', orgId: stored.token }; return stored.token
  }
  const dbg: Any = { orgSource: 'discover' }
  if (!carWashIds.length) { flexOrgDebug = { ...dbg, error: 'no car_wash_ids configured' }; return null }
  const end = new Date().toISOString().slice(0, 10)
  const start = new Date(Date.now() - 90 * 86400_000).toISOString().slice(0, 10)
  const pay = await flexPost(token, '/external/accounting/get-payments-detail', { carWashIds, dateRange: { start, end }, limit: 20 })
  dbg.paymentsStatus = pay.status
  const orderId = ((pay.data?.paymentsDetail ?? []) as Any[]).map((p) => String(p.order?.id ?? '')).find(Boolean)
  if (!orderId) { flexOrgDebug = { ...dbg, error: 'no recent orders to derive org from', paymentsError: pay.data?.error ?? null }; return null }
  const order = await flexPost(token, '/external/orders/get-order', { orderId })
  const customerId = order.data?.customer?.id ? String(order.data.customer.id) : null
  dbg.orderStatus = order.status
  if (!customerId) { flexOrgDebug = { ...dbg, error: 'order had no customer' }; return null }
  const det = await flexPost(token, '/external/customers/get-customer-details', { customerId })
  dbg.customerStatus = det.status
  const orgId = det.data?.customer?.carWash?.organizationId ? String(det.data.customer.carWash.organizationId) : null
  if (!orgId) { flexOrgDebug = { ...dbg, error: 'customer detail had no organizationId', customerError: det.data?.error ?? null }; return null }
  flexOrgIdCache = orgId
  flexOrgDebug = { ...dbg, orgId }
  await svc.from('service_tokens').upsert(
    { provider: 'flexwash_org', token: orgId, expires_at: new Date(Date.now() + 90 * 86400_000).toISOString(), updated_at: new Date().toISOString() },
    { onConflict: 'provider' },
  )
  return orgId
}

async function flexResolve(svc: Any, token: string, plate: string, carWashIds: string[]): Promise<Any> {
  const orgId = await discoverFlexOrgId(svc, token, carWashIds)
  if (!orgId) return { status: 400, data: { error: 'could not determine FlexWash organization' }, diag: { ...flexOrgDebug } }
  const res = await fetch(`${FLEX_BASE}/external/resolve-vehicle?organizationId=${encodeURIComponent(orgId)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ licensePlate: plate }),
  })
  const data = await res.json().catch(() => null)
  return { status: res.status, data, diag: { ...flexOrgDebug, resolveStatus: res.status, resolveError: (data as Any)?.error ?? null } }
}

function flexResult(status: number, data: Any, diag?: Any) {
  if (status === 404) return { found: false, active: false, status: null as string | null, label: 'Not a member', plan: null, memberSince: null, customerId: null, diagnostics: diag }
  if (status >= 400 || !data?.vehicle) {
    return { found: false, active: false, status: null, label: 'Lookup failed', plan: null, memberSince: null, customerId: null, error: data?.error ?? `status ${status}`, diagnostics: diag }
  }
  const v = data.vehicle
  const sub = v.vehicleSubscription
  // Current status = the most recent entry in the subscription's statusLog.
  let cur: string | null = null
  if (sub?.statusLog?.length) {
    const sorted = [...sub.statusLog].sort((a: Any, b: Any) => (String(a.insertedAt) < String(b.insertedAt) ? 1 : -1))
    cur = sorted[0]?.status ?? null
  }
  const active = cur ? FLEX_ACTIVE.has(cur) : false
  const paused = cur ? FLEX_PAUSED.has(cur) : false
  const label = !sub ? 'Not a member' : active ? 'Active member' : paused ? 'Frozen' : 'Inactive'
  return {
    found: true,
    active,
    paused,
    status: cur,
    label,
    plan: sub?.package?.name ?? null,
    priceCents: sub?.package?.priceInCents ?? null,
    memberSince: v.memberSince ?? null,
    customerId: v.customerId ?? null,
  }
}

// ---- DRB / SiteWatch ------------------------------------------------------
async function drbLogin(base: string, password: string): Promise<string> {
  const res = await fetch(`${base}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': BROWSER_UA },
    body: `password=${encodeURIComponent(password)}`,
    redirect: 'manual',
  })
  const m = (res.headers.get('set-cookie') ?? '').match(/session=[^;]+/)
  if (!m) throw new Error(`login failed (status ${res.status})`)
  return m[0]
}
type SqlResult = { columns: string[]; row_count: number; rows: Any[][]; truncated?: boolean }
async function runSql(base: string, cookie: string, sql: string): Promise<SqlResult> {
  const r = await fetch(`${base}/api/custom_query`, {
    method: 'POST',
    headers: { Cookie: cookie, 'User-Agent': BROWSER_UA, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sql }),
  })
  const data = await r.json().catch(() => null)
  if (!r.ok || !data || (data as { error?: unknown }).error) {
    throw new Error(`custom_query failed (${r.status}): ${JSON.stringify((data as Any)?.error ?? '').slice(0, 200)}`)
  }
  return data as SqlResult
}

// Candidate plate columns, discovered from the Firebird catalog and cached for the
// life of the (warm) function instance. Each entry knows its table and how it links
// to a customer so membership can be judged.
type PlateCol = { table: string; col: string; link: 'ARMCUSTOMER' | 'CUSTOMER' | 'CUSTOMERCODE' | null }
let plateColsCache: PlateCol[] | null = null

async function discoverPlateCols(base: string, cookie: string): Promise<PlateCol[]> {
  if (plateColsCache) return plateColsCache
  // Columns whose name looks like a plate: LICENSEPLATE, PLATE, PLATENUMBER,
  // LICENSE, LPR… (SiteWatch naming isn't documented, so cast a wide net).
  const cat = await runSql(base, cookie,
    `SELECT TRIM(rf.RDB$RELATION_NAME), TRIM(rf.RDB$FIELD_NAME) ` +
    `FROM RDB$RELATION_FIELDS rf ` +
    `WHERE (rf.RDB$FIELD_NAME CONTAINING 'PLATE' OR rf.RDB$FIELD_NAME CONTAINING 'LICENSE' OR rf.RDB$FIELD_NAME CONTAINING 'LPR') ` +
    `AND rf.RDB$RELATION_NAME NOT STARTING WITH 'RDB$' AND rf.RDB$RELATION_NAME NOT STARTING WITH 'MON$'`)
  const raw = (cat.rows ?? []).map((r) => ({ table: String(r[0] ?? '').trim(), col: String(r[1] ?? '').trim() })).filter((x) => x.table && x.col)
  if (!raw.length) { plateColsCache = []; return [] }
  // For each candidate table, learn which customer-link columns it has.
  const tables = [...new Set(raw.map((x) => x.table))]
  const inList = tables.map((t) => `'${t.replace(/'/g, "''")}'`).join(', ')
  const colsRes = await runSql(base, cookie,
    `SELECT TRIM(RDB$RELATION_NAME), TRIM(RDB$FIELD_NAME) FROM RDB$RELATION_FIELDS WHERE RDB$RELATION_NAME IN (${inList})`)
  const colsByTable = new Map<string, Set<string>>()
  for (const r of colsRes.rows ?? []) {
    const t = String(r[0] ?? '').trim(); const c = String(r[1] ?? '').trim().toUpperCase()
    if (!colsByTable.has(t)) colsByTable.set(t, new Set())
    colsByTable.get(t)!.add(c)
  }
  const linkOf = (t: string): PlateCol['link'] => {
    const cols = colsByTable.get(t) ?? new Set()
    if (cols.has('ARMCUSTOMER')) return 'ARMCUSTOMER'
    if (cols.has('CUSTOMER')) return 'CUSTOMER'
    if (cols.has('CUSTOMERCODE')) return 'CUSTOMERCODE'
    return null
  }
  // Prefer tables that link to a customer; among those, ARM links first.
  const out = raw.map((x) => ({ ...x, link: linkOf(x.table) }))
  // Keep only plausible plate-VALUE columns: a column literally named …PLATE…, or
  // one on a table that links to a customer. Drops LPR config flags like
  // SITELIST.ENABLELPR or SYSTEMALERT.XPTHELPREQUEST (they contain "LPR"/"LICENSE"
  // but hold no plate and have no customer link).
  const filtered = out.filter((c) => c.col.toUpperCase().includes('PLATE') || c.link !== null)
  filtered.sort((a, b) => {
    const rank = (l: PlateCol['link']) => (l === 'ARMCUSTOMER' ? 0 : l === 'CUSTOMER' ? 1 : l === 'CUSTOMERCODE' ? 2 : 3)
    return rank(a.link) - rank(b.link)
  })
  plateColsCache = filtered
  return filtered
}

// Resolve a normalized plate to customer OBJIDs via a candidate plate column.
async function plateToCustomers(base: string, cookie: string, pc: PlateCol, plate: string): Promise<string[]> {
  const normExpr = `UPPER(REPLACE(REPLACE(REPLACE(TRIM(p.${pc.col}), ' ', ''), '-', ''), '.', ''))`
  let sql: string
  if (pc.link === 'CUSTOMER') {
    sql = `SELECT DISTINCT p.CUSTOMER FROM ${pc.table} p WHERE ${normExpr} = '${plate}' ROWS 50`
  } else if (pc.link === 'CUSTOMERCODE') {
    sql = `SELECT DISTINCT cc.CUSTOMER FROM ${pc.table} p JOIN CUSTOMERCODE cc ON cc.OBJID = p.CUSTOMERCODE WHERE ${normExpr} = '${plate}' ROWS 50`
  } else if (pc.link === 'ARMCUSTOMER') {
    // ARMCUSTOMER row -> its CUSTOMER. ARMCUSTOMER has a CUSTOMER column.
    sql = `SELECT DISTINCT ac.CUSTOMER FROM ${pc.table} p JOIN ARMCUSTOMER ac ON ac.OBJID = p.ARMCUSTOMER WHERE ${normExpr} = '${plate}' ROWS 50`
  } else {
    return []
  }
  const res = await runSql(base, cookie, sql)
  return (res.rows ?? []).map((r) => String(r[0] ?? '').trim()).filter(Boolean)
}

// Is any of these customers an active DRB member? (ARM plan purchase or recharge
// under the ARM billing branch in the trailing window.) Returns the best record.
async function drbActiveFor(base: string, cookie: string, customerIds: string[]): Promise<Any> {
  if (!customerIds.length) return { active: false }
  const ids = customerIds.map((c) => c.replace(/[^0-9]/g, '')).filter(Boolean)
  if (!ids.length) return { active: false }
  const cutoff = new Date(Date.now() - ACTIVE_WINDOW_DAYS * 86400_000).toISOString().slice(0, 10)
  const inIds = ids.join(', ')
  // Name + most recent ARM-billing date per customer.
  const sql =
    `SELECT c.OBJID, TRIM(c.FIRSTNAME), TRIM(c.LASTNAME), ` +
    `(SELECT MAX(s.LOGDATE) FROM SALE s ` +
    `  JOIN CUSTOMERCODE cc ON cc.OBJID = s.CUSTOMERCODE AND cc.CUSTOMER = c.OBJID ` +
    `  JOIN SALEITEMS si ON si.SITE = s.SITE AND si.SALEID = s.OBJID AND si.FLAGS >= 0 ` +
    `  JOIN ITEM it ON it.OBJID = si.ITEM ` +
    `  JOIN ITEMRPTCATEGORY rc ON rc.OBJID = it.REPORTCATEGORY ` +
    `  WHERE rc.BRANCH STARTING WITH '${ARM_BILLING_BRANCH}') ` +
    `FROM CUSTOMER c WHERE c.OBJID IN (${inIds})`
  const res = await runSql(base, cookie, sql)
  let best: Any = { active: false }
  for (const r of res.rows ?? []) {
    const name = [String(r[1] ?? '').trim(), String(r[2] ?? '').trim()].filter(Boolean).join(' ').trim() || null
    const lastBill = r[3] ? String(r[3]).slice(0, 10) : null
    const active = !!lastBill && lastBill >= cutoff
    const rec = { active, name, customerObjid: String(r[0] ?? ''), lastBillingDate: lastBill }
    if (active) return { ...rec, label: 'Active member' }
    if (!best.name) best = { ...rec, label: lastBill ? 'Inactive (lapsed)' : 'Not a member' }
  }
  return best
}

// Best-effort schema probe: list SiteWatch tables and columns that could hold
// plate/vehicle/LPR data, so an unfamiliar schema can be identified from a lookup.
async function schemaProbe(base: string, cookie: string): Promise<Any> {
  const out: Any = {}
  try {
    const t = await runSql(base, cookie,
      `SELECT TRIM(RDB$RELATION_NAME) FROM RDB$RELATIONS ` +
      `WHERE (RDB$RELATION_NAME CONTAINING 'VEHICLE' OR RDB$RELATION_NAME CONTAINING 'PLATE' OR RDB$RELATION_NAME CONTAINING 'LPR' OR RDB$RELATION_NAME CONTAINING 'TAG' OR RDB$RELATION_NAME CONTAINING 'ARM') ` +
      `AND RDB$RELATION_NAME NOT STARTING WITH 'RDB$' AND RDB$RELATION_NAME NOT STARTING WITH 'MON$'`)
    out.tables = (t.rows ?? []).map((r) => String(r[0] ?? '').trim()).filter(Boolean).slice(0, 60)
  } catch (e) { out.tablesErr = String(e).slice(0, 160) }
  return out
}

async function drbLookup(base: string, password: string, plateNorm: string): Promise<Any> {
  const cookie = await drbLogin(base, password)
  const cols = await discoverPlateCols(base, cookie)
  const diagnostics: Any = { plateColumns: cols.map((c) => `${c.table}.${c.col}${c.link ? ` -> ${c.link}` : ''}`) }
  if (!cols.length) {
    diagnostics.schemaProbe = await schemaProbe(base, cookie)
    return { found: false, active: false, label: 'No plate data', plan: null, memberSince: null, diagnostics: { ...diagnostics, note: 'No plate-like column found in SiteWatch.' } }
  }
  // Try candidate columns in preference order; stop at the first that matches a row.
  let matchedVia: string | null = null
  let customers: string[] = []
  for (const pc of cols) {
    if (!pc.link) continue
    try {
      const found = await plateToCustomers(base, cookie, pc, plateNorm)
      if (found.length) { customers = found; matchedVia = `${pc.table}.${pc.col} -> ${pc.link}`; break }
    } catch (e) { diagnostics[`err_${pc.table}_${pc.col}`] = String(e).slice(0, 160) }
  }
  diagnostics.matchedVia = matchedVia
  if (!customers.length) {
    // No usable plate column matched — include the table probe so the real plate
    // table (if any) can be identified.
    if (!matchedVia) diagnostics.schemaProbe = await schemaProbe(base, cookie)
    return { found: false, active: false, label: 'Not a member', plan: null, memberSince: null, diagnostics }
  }
  const rec = await drbActiveFor(base, cookie, customers)
  return {
    found: true,
    active: !!rec.active,
    label: rec.label ?? (rec.active ? 'Active member' : 'Inactive'),
    name: rec.name ?? null,
    lastBillingDate: rec.lastBillingDate ?? null,
    plan: null,
    memberSince: null,
    diagnostics,
  }
}

// ---- Active membership counts (mode 'active_counts') ----------------------
// Each system is asked on its own; one being down still returns the other, with
// the reason in `errors`.
const siteNumOf = (name: unknown): number | null => {
  const m = String(name ?? '').match(/(\d+)/)
  return m ? parseInt(m[1], 10) : null
}
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300)

async function activeCounts(
  svc: Any,
  managerSites: string[] | null,
  cfg: { flexId?: string; flexSecret?: string; drbPassword?: string; drbBase: string },
): Promise<Any> {
  const today = centralToday()
  const win = billingWindow(today)
  const [{ data: locs }, { data: fsites }] = await Promise.all([
    svc.from('locations').select('id, name').eq('account_id', MW_ACCOUNT).eq('archived', false),
    svc.from('flexwash_sites').select('site_number, car_wash_id').eq('account_id', MW_ACCOUNT).eq('active', true).order('site_number'),
  ])
  const labels = new Map<number, string>()
  for (const l of (locs ?? []) as { id: string; name: string }[]) {
    const n = siteNumOf(l.name)
    if (n != null && !labels.has(n)) labels.set(n, l.name)
  }
  let allowed: Set<number> | null = null
  if (managerSites) {
    const mine = new Set(managerSites)
    allowed = new Set(((locs ?? []) as { id: string; name: string }[]).filter((l) => mine.has(l.id)).map((l) => siteNumOf(l.name)).filter((n): n is number => n != null))
  }
  const flexSites = ((fsites ?? []) as { site_number: number; car_wash_id: string }[])
    .filter((s) => allowed == null || allowed.has(s.site_number))

  const drbP = (async () => {
    if (!cfg.drbPassword) throw new Error('SiteWatch is not configured.')
    const cookie = await drbLogin(cfg.drbBase, cfg.drbPassword)
    const q = countsSql(win.start, win.before)
    const [sites, lines, members, plans] = await Promise.all([
      runSql(cfg.drbBase, cookie, 'SELECT sl.ID, TRIM(sl.SITENAME) FROM SITELIST sl'),
      runSql(cfg.drbBase, cookie, q.lines),
      runSql(cfg.drbBase, cookie, q.members),
      // The plan mix is extra: without it the counts still stand.
      runSql(cfg.drbBase, cookie, q.plans).catch(() => null),
    ])
    const plansCut = !plans || !!plans.truncated || (plans.row_count ?? 0) >= 1000
    return { rows: drbBySite(parseSiteList(sites.rows), lines.rows, members.rows, plansCut ? null : plans!.rows), plansCut }
  })()

  const flexP = (async () => {
    if (!cfg.flexId || !cfg.flexSecret) throw new Error('FlexWash is not configured.')
    const ids = flexSites.map((s) => String(s.car_wash_id))
    if (!ids.length) return { counts: new Map(), frozen: null as Any, across: null as Any }
    const token = await getFlexToken(svc, cfg.flexId, cfg.flexSecret)
    const orgId = await discoverFlexOrgId(svc, token, ids)
    if (!orgId) throw new Error('Could not find the FlexWash organization.')
    const call = async (path: string, body: unknown) => {
      const r = await fetch(`${FLEX_BASE}${path}?organizationId=${encodeURIComponent(orgId)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      })
      const data = await r.json().catch(() => null)
      if (!r.ok) throw new Error(`FlexWash ${r.status}: ${String((data as Any)?.message ?? (data as Any)?.error ?? '').slice(0, 200)}`)
      return data
    }
    // end = the day after the range, so the range ending yesterday gives today's count.
    const range = { start: win.start, end: win.end }
    const [by, across, frozen] = await Promise.all([
      call('/external/memberships/get-active-memberships-by-car-wash', { carWashIds: ids, dateRange: range }),
      call('/external/memberships/get-active-memberships-across', { carWashIds: ids, dateRange: range }).catch(() => null),
      call('/external/memberships/get-frozen-memberships-on', { carWashIds: ids, on: today }).catch(() => null),
    ])
    return { counts: flexByCarWash(by, ids), across, frozen }
  })()

  const [drb, flex] = await Promise.allSettled([drbP, flexP])
  const merged = mergeCounts({
    labels,
    drb: drb.status === 'fulfilled' ? drb.value.rows : null,
    flex: flex.status === 'fulfilled' ? flex.value.counts : null,
    flexSites,
    allowed,
  })
  const f = flex.status === 'fulfilled' ? flex.value : null
  const errors: Record<string, string> = {}
  if (drb.status === 'rejected') errors.drb = errText(drb.reason)
  if (flex.status === 'rejected') errors.flexwash = errText(flex.reason)
  return {
    ok: true,
    as_of: today,
    drb_window: { start: win.start, end: win.end },
    ...merged,
    flexwash_frozen: f?.frozen?.count ?? null,
    flexwash_by_package: f?.across?.end?.byPackageTemplate ?? null,
    flexwash_month_ago: f?.across?.start?.count ?? null,
    drb_plans_left_out: drb.status === 'fulfilled' && drb.value.plansCut,
    ...(Object.keys(errors).length ? { errors } : {}),
  }
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin')
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(origin) })

  const url = Deno.env.get('SUPABASE_URL')!
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const svc = createClient(url, serviceKey, { auth: { persistSession: false } })

  // Auth: owner/manager of the Mighty Wash account, or the service role.
  const authHeader = req.headers.get('Authorization') ?? ''
  // The manager's own sites (null = every site: an owner or the service role).
  let managerSites: string[] | null = null
  if (jwtRole(authHeader) !== 'service_role') {
    const userClient = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } } })
    const { data: u } = await userClient.auth.getUser()
    if (!u.user) return json({ error: 'unauthorized' }, 401, origin)
    const { data: p } = await svc.from('users').select('role, account_id, location_ids').eq('id', u.user.id).single()
    if (!p || (p.role !== 'owner' && p.role !== 'manager')) return json({ error: 'forbidden' }, 403, origin)
    if (p.account_id !== MW_ACCOUNT) return json({ error: 'unsupported_account' }, 400, origin)
    if (p.role === 'manager') managerSites = ((p.location_ids ?? []) as string[]).map(String)
  }

  const flexId = Deno.env.get('FLEXWASH_CLIENT_ID')
  const flexSecret = Deno.env.get('FLEXWASH_CLIENT_SECRET')
  const drbPassword = Deno.env.get('MW_DASHBOARD_PASSWORD')
  const drbBase = (Deno.env.get('MW_DASHBOARD_URL') ?? DEFAULT_DRB_BASE).replace(/\/$/, '')

  let body: { plate?: string; state?: string; mode?: string } = {}
  try { body = await req.json() } catch { /* empty */ }

  // Discovery helper: list SiteWatch plate columns (no plate needed).
  if (body.mode === 'discover') {
    if (!drbPassword) return json({ error: 'no_key', message: 'DRB is not configured.' }, 503, origin)
    try {
      const cookie = await drbLogin(drbBase, drbPassword)
      plateColsCache = null
      const cols = await discoverPlateCols(drbBase, cookie)
      return json({ ok: true, plateColumns: cols }, 200, origin)
    } catch (e) { return json({ error: 'discover_failed', message: String(e) }, 502, origin) }
  }

  if (body.mode === 'active_counts') return json(await activeCounts(svc, managerSites, { flexId, flexSecret, drbPassword, drbBase }), 200, origin)

  const plateRaw = String(body.plate ?? '').trim()
  const plate = normPlate(plateRaw)
  if (!plate || plate.length < 2) return json({ error: 'bad_request', message: 'A license plate is required.' }, 400, origin)

  // Query both systems in parallel; each failure is isolated so one source being
  // down never blanks the other.
  const flexP = (async () => {
    if (!flexId || !flexSecret) return { found: false, active: false, label: 'Not configured', plan: null, memberSince: null }
    try {
      // Known FlexWash car-wash ids for this account (fallback for org-id discovery).
      const { data: sites } = await svc.from('flexwash_sites').select('car_wash_id').eq('active', true)
      const carWashIds = ((sites as { car_wash_id: string }[] | null) ?? []).map((s) => String(s.car_wash_id)).filter(Boolean)
      const token = await getFlexToken(svc, flexId, flexSecret)
      const { status, data, diag } = await flexResolve(svc, token, plate, carWashIds)
      return flexResult(status, data, diag)
    } catch (e) { return { found: false, active: false, label: 'Lookup failed', plan: null, memberSince: null, error: String(e).slice(0, 160) } }
  })()
  const drbP = (async () => {
    if (!drbPassword) return { found: false, active: false, label: 'Not configured', plan: null, memberSince: null }
    try { return await drbLookup(drbBase, drbPassword, plate) }
    catch (e) { return { found: false, active: false, label: 'Lookup failed', plan: null, memberSince: null, error: String(e).slice(0, 160) } }
  })()

  const [flex, drb] = await Promise.all([flexP, drbP])
  const anyActive = !!(flex as Any).active || !!(drb as Any).active
  return json({ ok: true, plate: plateRaw, normalizedPlate: plate, anyActive, flexwash: flex, drb }, 200, origin)
})
