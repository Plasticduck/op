// msa-transcripts-sync — Supabase Edge Function (Deno).
// Copies FlexWash's recorded orders (POS / drive-thru audio + transcript, from
// orders/get-orders-with-audio-recordings) into msa_recordings (migration 0269) for
// the MSA Transcripts page. The orders carry no car wash id, so FlexWash is asked
// one car wash at a time. Calls FlexWash directly with the company key (the
// flexwash proxy would spend a function-to-function call per site).
//
// Body:
//   {}                                   yesterday and today (the hourly cron, and
//                                        the page's Sync now button)
//   { start, end, carWashIds? }          a backfill window (YYYY-MM-DD, at most 10
//                                        days): service role or the super admin only
//
// Callers: the cron (service role), or someone who can open the page (a Mighty
// Wash Admin, or a page grant from the super admin), as msa_transcripts_reader().

import { createClient } from 'npm:@supabase/supabase-js@2'
import { pageGranted } from '../_shared/page_access.ts'
import { addDays, centralToday, flexClient, flexZones, MW_ACCOUNT, siteZone } from '../_shared/hourly_cars.ts'
import { toRow, type Site } from './classify.ts'
// deno-lint-ignore no-explicit-any
type Any = any

const SUPER_ADMIN = 'kevan@washlyfe.com'
const PAGE = '/app/msa-transcripts'
// A page is ~2 KB an order. One run tops out near 25K orders (WORKER_RESOURCE_LIMIT
// on a whole November, 43K, and on 16 days of late November, 26K), so pages stay
// small and a backfill window is at most 10 days (~15K orders in Nov 2026). The
// hourly run (two days) is ~3K.
const PAGE_SIZE = 1000
const MAX_DAYS = 10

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
const DAY = /^\d{4}-\d{2}-\d{2}$/
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400_000)

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin')
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(origin) })
  const started = Date.now()

  const url = Deno.env.get('SUPABASE_URL')!
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
  const svcKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const svc = createClient(url, svcKey, { auth: { persistSession: false } })
  const auth = req.headers.get('Authorization') ?? ''

  let body: { start?: string; end?: string; carWashIds?: string[] } = {}
  try { body = await req.json() } catch { /* empty body */ }

  let superAdmin = jwtRole(auth) === 'service_role'
  if (!superAdmin) {
    if (!auth.startsWith('Bearer ')) return json({ error: 'unauthorized' }, 401, origin)
    const userClient = createClient(url, anonKey, { global: { headers: { Authorization: auth } } })
    const { data: u } = await userClient.auth.getUser()
    if (!u.user) return json({ error: 'unauthorized' }, 401, origin)
    const email = (u.user.email ?? '').toLowerCase()
    const { data: me } = await svc.from('users').select('role, account_id').eq('id', u.user.id).maybeSingle()
    const admin = me?.role === 'owner' && me?.account_id === MW_ACCOUNT
    if (!admin && !(await pageGranted(svc, u.user.id, PAGE))) {
      return json({ error: 'forbidden', message: 'MSA Transcripts is for Admins.' }, 403, origin)
    }
    superAdmin = email === SUPER_ADMIN
  }

  const today = centralToday()
  let start = addDays(today, -1)
  let end = today
  if (body.start || body.end) {
    if (!superAdmin) return json({ error: 'forbidden', message: 'Only the super admin can sync a chosen window.' }, 403, origin)
    if (!body.start || !DAY.test(body.start) || (body.end && !DAY.test(body.end))) return json({ error: 'bad_request', message: 'start and end are YYYY-MM-DD.' }, 400, origin)
    start = body.start
    end = body.end && body.end < today ? body.end : today
    if (start > end || daysBetween(start, end) > MAX_DAYS) return json({ error: 'bad_request', message: `Pick a window of at most ${MAX_DAYS} days.` }, 400, origin)
  }

  const { data: siteRows, error: siteErr } = await svc.from('flexwash_sites')
    .select('site_number, car_wash_id, account_id, active').eq('account_id', MW_ACCOUNT).eq('active', true).order('site_number')
  if (siteErr) return json({ error: 'db_error', message: siteErr.message }, 500, origin)
  let sites: Site[] = ((siteRows ?? []) as Any[]).map((r) => ({ site_number: r.site_number, car_wash_id: String(r.car_wash_id), account_id: r.account_id }))
  if (body.carWashIds?.length) {
    const want = new Set(body.carWashIds.map(String))
    sites = sites.filter((s) => want.has(s.car_wash_id))
  }

  let flex: ReturnType<typeof flexClient>
  let zones: Map<string, string>
  try {
    flex = flexClient(svc)
    zones = await flexZones(flex)
  } catch (e) {
    return json({ error: 'flex_error', message: e instanceof Error ? e.message : 'FlexWash could not be reached.' }, 502, origin)
  }

  const out = { fetched: 0, saved: 0, skipped: 0, bySite: {} as Record<number, number>, errors: [] as string[] }

  async function syncSite(site: Site) {
    const flexZone = zones.get(site.car_wash_id) ?? 'America/Chicago'
    const realZone = siteZone(site.site_number)
    let n = 0
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const j = await flex('/external/orders/get-orders-with-audio-recordings', {
        carWashIds: [site.car_wash_id],
        dateRange: { start, end },
        paginationOpts: { limit: PAGE_SIZE, offset },
      })
      const orders = (j?.orders ?? []) as Any[]
      out.fetched += orders.length
      const rows = orders.map((o) => toRow(o, site, flexZone, realZone)).filter((r): r is Record<string, unknown> => !!r)
      out.skipped += orders.length - rows.length
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await svc.from('msa_recordings').upsert(rows.slice(i, i + 500), { onConflict: 'id' })
        if (error) throw new Error(`save failed: ${error.message}`)
      }
      n += rows.length
      if (orders.length < PAGE_SIZE) break
    }
    out.saved += n
    out.bySite[site.site_number] = n
  }

  // A few car washes at a time; one that fails is reported and the rest carry on.
  const queue = [...sites]
  await Promise.all(Array.from({ length: Math.min(4, queue.length) }, async () => {
    for (let s = queue.shift(); s; s = queue.shift()) {
      try { await syncSite(s) } catch (e) { out.errors.push(`MW${String(s.site_number).padStart(2, '0')}: ${e instanceof Error ? e.message : e}`) }
    }
  }))

  return json({ ok: out.errors.length === 0, start, end, sites: sites.length, ...out, ms: Date.now() - started }, 200, origin)
})
