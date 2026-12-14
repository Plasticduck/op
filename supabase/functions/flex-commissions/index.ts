// flex-commissions — Supabase Edge Function (Deno).
// Membership-sale commissions from both point-of-sale systems, for /app/commissions.
// The rules (who sold it, which plan, what counts as a first recharge) are in logic.ts;
// the page adds up the pay per salesperson.
//
// The page asks in pieces, because one call can't hold the company: the first version read
// every FlexWash line item for every site (about 220 MB for a month) and was stopped for
// using too much memory. Each piece is read a page at a time and answers only what the
// page needs. Read-only in both systems. Member names, plates and phones are only compared
// here: none of them go to the page.
//
// Body, one of:
//   { mode: 'sites' }                                   car washes, stores in either system
//   { mode: 'flexwash_sales', start, end }              new memberships, every car wash, each
//                                                       checked for a paid SiteWatch plan before
//   { mode: 'flexwash_recharges', start, end, carWashIds, vehicles: [[key, saleDay]] }
//                                                       first paid recharge after each sale
//   { mode: 'sitewatch', start, end }                   new memberships + first recharge
// Dates are YYYY-MM-DD, inclusive.
//
// Auth: kevan@washlyfe.com, anyone granted the Commissions page, or the service role.
// Secrets: FLEXWASH_CLIENT_ID / FLEXWASH_CLIENT_SECRET; MW_DASHBOARD_PASSWORD (and
// optionally MW_DASHBOARD_URL) for SiteWatch. A missing one answers 503 no_key.

import { createClient } from 'npm:@supabase/supabase-js@2'
import { pageGranted } from '../_shared/page_access.ts'
import { dateWindows, postOnce, type FlexPoster } from '../_shared/flexwash_pages.ts'
import {
  canCheck, FirstRecharges, flexMember, flexSale, historySql, markReturning, parseSites, PLATES_PER_QUERY, readWindow,
  SITELIST_SQL, siteLabel, sitewatchSales, type Member, type Sale, type SwSite,
} from './logic.ts'
// deno-lint-ignore no-explicit-any
type Any = any

const KEVAN = 'kevan@washlyfe.com'
const FLEX_BASE = 'https://api.flexwash.com'
const SITEWATCH_BASE = 'https://dashboard.tail1e050b.ts.net'
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36'
const PAGE = 1000
const SALES_DAYS = 62 // longest sales range in one call
const RECHARGE_DAYS = 100
const RECHARGE_WASHES = 10

const ALLOWED_ORIGINS = new Set<string>(['https://operator.washlyfe.com', 'http://localhost:5173', 'http://localhost:5174', 'http://localhost:4173'])
function corsHeaders(origin: string | null): Record<string, string> {
  const allow = origin && ALLOWED_ORIGINS.has(origin) ? origin : 'https://operator.washlyfe.com'
  return { 'Access-Control-Allow-Origin': allow, Vary: 'Origin', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
}
const json = (body: unknown, status: number, origin: string | null) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(origin), 'Content-Type': 'application/json' } })
function jwtRole(auth: string): string | null {
  const t = auth.replace(/^Bearer\s+/i, '').split('.')
  if (t.length !== 3) return null
  try { return JSON.parse(atob(t[1].replace(/-/g, '+').replace(/_/g, '/'))).role ?? null } catch { return null }
}
class Fail extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message) }
}

async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  let i = 0
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await fn(items[i++])
  }))
}

// ---- FlexWash ---------------------------------------------------------------------

// The token is shared with the other FlexWash functions (service_tokens).
async function flexPoster(svc: Any): Promise<FlexPoster> {
  const clientId = Deno.env.get('FLEXWASH_CLIENT_ID')
  const clientSecret = Deno.env.get('FLEXWASH_CLIENT_SECRET')
  if (!clientId || !clientSecret) throw new Fail(503, 'no_key', 'FlexWash is not configured.')
  let token = ''
  const { data: cached } = await svc.from('service_tokens').select('token, expires_at').eq('provider', 'flexwash').maybeSingle()
  if (cached && new Date(cached.expires_at).getTime() > Date.now() + 60_000) token = cached.token
  else {
    const res = await fetch(`${FLEX_BASE}/external/access-token`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clientId, clientSecret }) })
    const j = await res.json().catch(() => ({})) as Any
    if (!res.ok || !j.accessToken) throw new Fail(502, 'flexwash_error', `FlexWash sign-in failed (${res.status}).`)
    token = j.accessToken
    await svc.from('service_tokens').upsert({ provider: 'flexwash', token, expires_at: new Date(Date.now() + 23 * 3600_000).toISOString(), updated_at: new Date().toISOString() }, { onConflict: 'provider' })
  }
  return async (path, b) => {
    const r = await fetch(`${FLEX_BASE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(b) })
    return { ok: r.ok, status: r.status, data: await r.json().catch(() => null), retryAfter: Number(r.headers.get('Retry-After')) || undefined }
  }
}

// Hands each page of an order list to `take` and lets it go, so a long list never sits in memory.
async function eachOrderPage(post: FlexPoster, path: string, body: Record<string, unknown>, take: (orders: Any[]) => void) {
  for (let offset = 0; ; offset += PAGE) {
    const data = await postOnce(post, path, { ...body, paginationOpts: { limit: PAGE, offset } })
    if (!Array.isArray(data?.orders)) throw new Error('FlexWash answered without any orders.')
    take(data.orders)
    if (data.orders.length < PAGE) return
  }
}

async function carWashes(svc: Any): Promise<{ id: string; store: number }[]> {
  const { data, error } = await svc.from('flexwash_sites').select('car_wash_id, site_number').eq('active', true).order('site_number')
  if (error) throw new Error(error.message)
  return (data as Any[]).map((r) => ({ id: String(r.car_wash_id), store: Number(r.site_number) }))
}

// `unchecked` counts the sales that couldn't be looked up in SiteWatch, so a returning
// member among them would still show as new.
async function flexwashSales(svc: Any, start: string, end: string): Promise<{ sales: Sale[]; unchecked: number }> {
  const washes = await carWashes(svc)
  const storeOf = new Map(washes.map((w) => [w.id, w.store]))
  const post = await flexPoster(svc)
  const range = { carWashIds: washes.map((w) => w.id), dateRange: { start, end } }
  // The orders report answers one plan at a time, so first which plans sold.
  const stats = await postOnce(post, '/external/memberships/get-new-membership-stats', range)
  if (!Array.isArray(stats?.byPackageTemplate)) throw new Error('FlexWash answered without its membership plans.')
  const sold: { sale: Sale; member: Member }[] = []
  await pool(stats.byPackageTemplate as Any[], 4, (t) =>
    eachOrderPage(post, '/external/order-list/get-new-membership-revenue-by-package-template-orders', { ...range, packageTemplateId: t.packageTemplateId }, (orders) => {
      for (const o of orders) {
        const sale = flexSale(o, storeOf)
        if (sale) sold.push({ sale, member: flexMember(o) })
      }
    }))
  return { sales: sold.map((s) => s.sale), unchecked: await checkHistory(sold) }
}

async function checkHistory(sold: { sale: Sale; member: Member }[]): Promise<number> {
  const plates = [...new Set(sold.map((s) => s.member.plate).filter(canCheck))]
  const read = new Set<string>()
  const rows: Any[][] = []
  const batches: string[][] = []
  for (let i = 0; i < plates.length; i += PLATES_PER_QUERY) batches.push(plates.slice(i, i + PLATES_PER_QUERY))
  try {
    const run = batches.length ? await siteWatch() : null
    await pool(batches, 2, async (b) => {
      const a = await run!(historySql(b))
      if (a.truncated) return
      for (const r of a.rows) rows.push(r)
      for (const p of b) read.add(p)
    })
  } catch (e) {
    // SiteWatch being down doesn't lose the FlexWash sales; the page says they weren't checked.
    console.error(`flex-commissions history: ${e instanceof Error ? e.message : e}`)
  }
  markReturning(sold, rows)
  return sold.filter((s) => !read.has(s.member.plate)).length
}

// ---- SiteWatch --------------------------------------------------------------------

async function siteWatch(): Promise<(sql: string) => Promise<Any>> {
  const password = Deno.env.get('MW_DASHBOARD_PASSWORD')
  if (!password) throw new Fail(503, 'no_key', 'SiteWatch is not configured.')
  const base = (Deno.env.get('MW_DASHBOARD_URL') ?? SITEWATCH_BASE).replace(/\/$/, '')
  const res = await fetch(`${base}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': BROWSER_UA },
    body: `password=${encodeURIComponent(password)}`,
    redirect: 'manual',
  })
  const cookie = (res.headers.get('set-cookie') ?? '').match(/session=[^;]+/)?.[0]
  await res.body?.cancel()
  if (!cookie) throw new Error(`SiteWatch sign-in failed (${res.status}).`)
  return async (sql) => {
    for (let attempt = 0; ; attempt++) {
      let why: string
      try {
        const r = await fetch(`${base}/api/custom_query`, {
          method: 'POST',
          headers: { Cookie: cookie, 'User-Agent': BROWSER_UA, 'Content-Type': 'application/json' },
          body: JSON.stringify({ sql }),
        })
        const data = await r.json().catch(() => null) as Any
        if (r.ok && data && !data.error && Array.isArray(data.rows)) return data
        why = `SiteWatch couldn't answer (${r.status}).`
      } catch {
        why = "SiteWatch couldn't be reached."
      }
      if (attempt >= 1) throw new Error(why)
      await new Promise((r) => setTimeout(r, 1500))
    }
  }
}

async function siteWatchSites(run: (sql: string) => Promise<Any>): Promise<Map<number, SwSite>> {
  return parseSites((await run(SITELIST_SQL)).rows)
}

// -----------------------------------------------------------------------------------

type Body = { mode?: string; start?: string; end?: string; carWashIds?: unknown; vehicles?: unknown }

function range(body: Body, maxDays: number): { start: string; end: string } {
  const ok = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s))
  const { start, end } = body
  if (!ok(start) || !ok(end) || start > end) throw new Fail(400, 'bad_request', 'start and end (YYYY-MM-DD) are required.')
  if ((Date.parse(end) - Date.parse(start)) / 86400_000 >= maxDays) throw new Fail(400, 'bad_request', `At most ${maxDays} days in one call.`)
  return { start, end }
}

async function answer(svc: Any, body: Body): Promise<Record<string, unknown>> {
  if (body.mode === 'sites') {
    const washes = await carWashes(svc)
    const stores = new Set(washes.map((w) => w.store))
    // FlexWash's list is enough to run on, so SiteWatch being down doesn't stop the page.
    const listed = await siteWatch().then(siteWatchSites).catch(() => null)
    for (const s of listed?.values() ?? []) if (s.store) stores.add(s.store)
    return { carWashes: washes, sites: [...stores].sort((a, b) => a - b).map((store) => ({ store, site: siteLabel(store) })) }
  }

  if (body.mode === 'flexwash_sales') {
    const { start, end } = range(body, SALES_DAYS)
    return await flexwashSales(svc, start, end)
  }

  if (body.mode === 'flexwash_recharges') {
    const r = range(body, RECHARGE_DAYS)
    const ids = Array.isArray(body.carWashIds) ? body.carWashIds.map(String) : []
    if (!ids.length || ids.length > RECHARGE_WASHES) throw new Fail(400, 'bad_request', `1 to ${RECHARGE_WASHES} car washes in one call.`)
    const vehicles = (Array.isArray(body.vehicles) ? body.vehicles : []).map((v: Any) => [String(v?.[0]), String(v?.[1])] as [string, string])
    const post = await flexPoster(svc)
    const first = new FirstRecharges(vehicles)
    await pool(ids, 3, (id) =>
      eachOrderPage(post, '/external/order-list/search-orders', { carWashIds: [id], dateRange: r, orderTypes: ['membershipBilling'], status: 'paid' }, (orders) => first.add(orders)))
    return { first: Object.fromEntries(first.found) }
  }

  if (body.mode === 'sitewatch') {
    const { start, end } = range(body, SALES_DAYS)
    const run = await siteWatch()
    const sites = await siteWatchSites(run)
    const rows: Any[][] = []
    await pool(dateWindows(start, end, 2), 2, async (w) => {
      for (const row of await readWindow(run, w.start, w.end)) rows.push(row)
    })
    return { sales: sitewatchSales(rows, sites) }
  }

  // A page left open from before this changed asks with no mode.
  throw new Fail(409, 'old_page', 'The Commissions page was updated. Refresh to load the new version.')
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin')
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(origin) })

  const url = Deno.env.get('SUPABASE_URL')!
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
  const svc = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const auth = req.headers.get('Authorization') ?? ''

  // The gateway has already checked the token's signature (verify_jwt is on).
  if (jwtRole(auth) !== 'service_role') {
    if (!auth.startsWith('Bearer ')) return json({ error: 'unauthorized' }, 401, origin)
    const userClient = createClient(url, anonKey, { global: { headers: { Authorization: auth } } })
    const { data: u } = await userClient.auth.getUser()
    if (!u.user) return json({ error: 'unauthorized' }, 401, origin)
    // Kevan, or anyone he granted Commissions on the Team page.
    if ((u.user.email ?? '').toLowerCase() !== KEVAN && !(await pageGranted(svc, u.user.id, '/app/commissions'))) {
      return json({ error: 'forbidden', message: 'Commissions is restricted.' }, 403, origin)
    }
  }

  const body = await req.json().catch(() => ({})) as Body
  try {
    return json({ ok: true, ...(await answer(svc, body)) }, 200, origin)
  } catch (e) {
    if (e instanceof Fail) return json({ error: e.code, message: e.message }, e.status, origin)
    const message = e instanceof Error ? e.message : String(e)
    console.error(`flex-commissions ${body.mode}: ${message}`)
    return json({ error: 'source_error', message }, 502, origin)
  }
})
