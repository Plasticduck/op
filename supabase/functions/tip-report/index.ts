// tip-report: Supabase Edge Function (Deno).
// The employee lines of the Tips Import page: iSolved worked hours, wage and
// labor cost per hourly employee per site, each with their iSolved Employee ID.
// Someone who worked at two sites gets a line at each. Same pay rules as Labor
// Data (isolved-labor): the wage on the roster today, overtime at 1.5x, PTO is
// not time worked, salaried staff left out. Read only, nothing is saved.
// It returns wages, so only Kevan, or someone granted the page, may call it.

import { createClient } from 'npm:@supabase/supabase-js@2'
import { pageGranted } from '../_shared/page_access.ts'
import { employeeLines, type Any } from './lines.ts'

const MW_ACCOUNT = '54f3e299-1f61-4ed2-9921-3d02160b72e6'
const PAGE = '/app/hr/tips-import'
const EMAILS = new Set(['kevan@washlyfe.com'])

const ALLOWED_ORIGINS = new Set<string>([
  'https://operator.washlyfe.com',
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:4173',
])
function corsHeaders(origin: string | null): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin && ALLOWED_ORIGINS.has(origin) ? origin : 'https://operator.washlyfe.com',
    Vary: 'Origin',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  }
}
const json = (body: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(origin), 'Content-Type': 'application/json' } })

// The gateway has already checked the token's signature (verify_jwt is on).
function jwtRole(auth: string): string | null {
  const t = auth.replace(/^Bearer\s+/i, '').split('.')
  if (t.length !== 3) return null
  try { return JSON.parse(atob(t[1].replace(/-/g, '+').replace(/_/g, '/'))).role ?? null } catch { return null }
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin')
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(origin) })

  const url = Deno.env.get('SUPABASE_URL')!
  const auth = req.headers.get('Authorization') ?? ''
  if (!auth.startsWith('Bearer ')) return json({ error: 'unauthorized' }, 401, origin)
  if (jwtRole(auth) !== 'service_role') {
    const userClient = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } })
    const { data: u } = await userClient.auth.getUser()
    if (!u.user) return json({ error: 'unauthorized' }, 401, origin)
    const svc = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
    const { data: row } = await svc.from('users').select('account_id').eq('id', u.user.id).maybeSingle()
    const ok = row?.account_id === MW_ACCOUNT &&
      (EMAILS.has((u.user.email ?? '').toLowerCase()) || (await pageGranted(svc, u.user.id, PAGE)))
    if (!ok) return json({ error: 'forbidden', message: 'This report shows wages, so it is limited to approved people.' }, 403, origin)
  }

  const base = Deno.env.get('ISOLVED_BASE_URL')
  const cid = Deno.env.get('ISOLVED_CLIENT_ID')
  const secret = Deno.env.get('ISOLVED_API_SECRET')
  const client = Deno.env.get('ISOLVED_CLIENT')
  const legal = Deno.env.get('ISOLVED_LEGAL')
  if (!base || !cid || !secret || !client || !legal) return json({ error: 'no_key', message: 'iSolved is not configured.' }, 503, origin)

  let body: { start?: string; end?: string } = {}
  try { body = await req.json() } catch { /* empty */ }
  const { start, end } = body
  const re = /^\d{4}-\d{2}-\d{2}$/
  if (!start || !end || !re.test(start) || !re.test(end) || start > end) {
    return json({ error: 'bad_request', message: 'start and end (YYYY-MM-DD) are required.' }, 400, origin)
  }

  try {
    const res = await fetch(base + '/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: 'Basic ' + btoa(cid + ':' + secret) },
      body: 'grant_type=client_credentials',
    })
    const token = ((await res.json()) as Any).access_token
    if (!res.ok || !token) throw new Error('iSolved sign-in failed (' + res.status + ')')

    // Pages count from 0, 100 at a time, four pages at once (one by one took over
    // half a minute). Past the last page iSolved answers with an empty page or a
    // 404; a 404 on the first page is a real error.
    const all = async (path: string): Promise<Any[]> => {
      const read = async (page: number): Promise<Any[]> => {
        const r = await fetch(`${base}/api/clients/${client}/legals/${legal}/${path}pageSize=100&page=${page}`, {
          headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
        })
        if (r.status === 404 && page > 0) return []
        if (!r.ok) throw new Error('iSolved did not answer (' + r.status + ')')
        return ((await r.json()) as Any).results ?? []
      }
      const out: Any[] = []
      for (let page = 0; page < 200; page += 4) {
        const pages = await Promise.all([0, 1, 2, 3].map((i) => read(page + i)))
        out.push(...pages.flat())
        if (pages.some((p) => p.length === 0)) break
      }
      return out
    }
    const [roster, timecards] = await Promise.all([all('employees?'), all(`timecardData?startDate=${start}&endDate=${end}&`)])
    return json({ start, end, employees: employeeLines(roster, timecards) }, 200, origin)
  } catch (e) {
    return json({ error: 'isolved_error', message: e instanceof Error ? e.message : String(e) }, 502, origin)
  }
})
