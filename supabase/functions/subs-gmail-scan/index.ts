// subs-gmail-scan — Supabase Edge Function (Deno).
// IT > Subscriptions' "Find in Gmail": with the person's consent, reads their mailbox once
// for receipts, invoices and renewal notices and lists the subscriptions it finds for them
// to add (subs_found, migration 0291). Nothing is added to Subscriptions by itself.
//
// POST { action: 'config' }                                   a signed-in reader
//   -> { configured, client_id?, scope }  (the page builds Google's sign-in link from it)
// POST { action: 'scan', code, code_verifier, redirect_uri }   a signed-in reader
//   -> { run_id } at once; the scan carries on in the background and updates
//      subs_scan_runs as it goes, which the page watches.
//
// What keeps it safe (the full account is docs/subscriptions/SECURITY.md):
// - Read-only Gmail scope, signed in with Google by the person themselves (PKCE), in an
//   OAuth app internal to the company's Google Workspace.
// - access_type=online: there's no refresh token. The access token lives only in this
//   function's memory for the scan and is revoked when it ends, whatever happens.
// - Mail that looks personal or sensitive (banking, pay, health, taxes, sign-in codes) is
//   left out by sender and subject before any message is opened (gmail.ts looksSensitive),
//   and card numbers, SSNs, bank numbers and codes are taken out of what the AI reads
//   (_shared/redact.ts).
// - Only what was worked out is kept (vendor, cost, dates, the sender and subject, Gmail
//   message ids), for the person who scanned alone (RLS). No email bodies are stored or
//   logged; they go to Claude only through _shared/subs_extract.ts, as data.
//
// Auth: a signed-in person who can open /app/subscriptions (subs_reader_for).
// Secrets: GMAIL_SCAN_CLIENT_ID, GMAIL_SCAN_CLIENT_SECRET (Google OAuth client, internal
// to the mighty-wash.com Workspace, Gmail API on), ANTHROPIC_API_KEY.

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { type Block, extract } from '../_shared/subs_extract.ts'
import { redactSensitive } from '../_shared/redact.ts'
import {
  b64urlToB64, bodyText, buildGroups, chooseGroups, dateIn, emailBlock, firstPdf, type Group, header, looksSensitive, MAX_MESSAGES,
  MAX_PDF_BYTES, MESSAGES_PER_GROUP, type Meta, ownDomains, parseFrom, type Part, SEARCH_QUERY,
} from './gmail.ts'

const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly'
const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me'
const REDIRECTS = new Set([
  'https://operator.washlyfe.com/app/subscriptions/gmail',
  'http://localhost:5173/app/subscriptions/gmail',
  'http://localhost:5174/app/subscriptions/gmail',
  'http://localhost:4173/app/subscriptions/gmail',
])
// Stop starting new senders after this long, so the run ends well inside the platform's limit.
const BUDGET_MS = 110_000
const METADATA_CONCURRENCY = 10
const EXTRACT_CONCURRENCY = 6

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

// deno-lint-ignore no-explicit-any
type Any = any
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined

Deno.serve(async (req) => {
  const started = Date.now()
  const origin = req.headers.get('Origin')
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(origin), 'Content-Type': 'application/json' } })
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(origin) })
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const url = Deno.env.get('SUPABASE_URL')!
  const svc = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: u } = await svc.auth.getUser(token)
  if (!u?.user) return json({ error: 'unauthorized' }, 401)
  const userId = u.user.id
  const { data: ok } = await svc.rpc('subs_reader_for', { p_user: userId })
  if (!ok) return json({ error: 'forbidden', message: "You don't have Subscriptions." }, 403)
  const { data: me } = await svc.from('users').select('account_id').eq('id', userId).maybeSingle()
  if (!me) return json({ error: 'forbidden' }, 403)
  const accountId = me.account_id as string

  let body: Record<string, unknown> = {}
  try { body = await req.json() } catch { /* checked below */ }

  const clientId = Deno.env.get('GMAIL_SCAN_CLIENT_ID')
  const clientSecret = Deno.env.get('GMAIL_SCAN_CLIENT_SECRET')

  if (body.action === 'config') {
    const configured = !!clientId && !!clientSecret
    return json({ configured, ...(configured ? { client_id: clientId } : {}), scope: SCOPE })
  }
  if (body.action !== 'scan') return json({ error: 'bad_request' }, 400)

  const apiKey = Deno.env.get('ANTHROPIC_API_KEY')
  if (!clientId || !clientSecret || !apiKey) {
    return json({ error: 'no_key', message: "Find in Gmail isn't set up yet." }, 503)
  }
  const code = typeof body.code === 'string' ? body.code : ''
  const verifier = typeof body.code_verifier === 'string' ? body.code_verifier : ''
  const redirectUri = typeof body.redirect_uri === 'string' ? body.redirect_uri : ''
  if (!REDIRECTS.has(redirectUri)) return json({ error: 'bad_request', message: 'That return address is not allowed.' }, 400)
  if (!code || code.length > 2000 || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) {
    return json({ error: 'bad_request', message: 'The Google sign-in came back incomplete. Try again.' }, 400)
  }

  // One scan at a time per person, and not back to back. A scan stuck "running" past
  // 10 minutes didn't finish; it's closed so it can't block the next one.
  const tenAgo = new Date(Date.now() - 10 * 60_000).toISOString()
  await svc.from('subs_scan_runs').update({ status: 'failed', finished_at: new Date().toISOString(), note: "This scan didn't finish." })
    .eq('user_id', userId).eq('status', 'running').lt('started_at', tenAgo)
  const { data: recent } = await svc.from('subs_scan_runs').select('status, started_at')
    .eq('user_id', userId).gte('started_at', tenAgo)
  const twoAgo = Date.now() - 2 * 60_000
  if ((recent ?? []).some((r: Any) => r.status === 'running')) {
    return json({ error: 'busy', message: 'A scan of your Gmail is already running. Give it a minute.' }, 429)
  }
  if ((recent ?? []).some((r: Any) => Date.parse(r.started_at) > twoAgo)) {
    return json({ error: 'busy', message: 'You just ran a scan. Try again in a couple of minutes.' }, 429)
  }

  // The code is swapped for a token here, on the server, with the client secret and the
  // page's PKCE verifier. Only the access token is used; nothing from Google is saved.
  let accessToken = ''
  try {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri,
        grant_type: 'authorization_code', code_verifier: verifier,
      }),
    })
    const t = await res.json().catch(() => ({}))
    if (!res.ok || typeof t.access_token !== 'string') {
      return json({ error: 'google_denied', message: "Google didn't accept the sign-in. Try again." }, 400)
    }
    accessToken = t.access_token
    const granted = String(t.scope ?? '').split(/\s+/)
    if (!granted.includes(SCOPE)) {
      await revoke(accessToken)
      return json({ error: 'google_denied', message: 'Reading Gmail was not allowed on the Google screen, so nothing was scanned.' }, 400)
    }
  } catch {
    if (accessToken) await revoke(accessToken)
    return json({ error: 'google_denied', message: "Couldn't reach Google. Try again." }, 400)
  }

  const { data: run, error: runErr } = await svc.from('subs_scan_runs')
    .insert({ account_id: accountId, user_id: userId, status: 'running' }).select('id').single()
  if (runErr || !run) {
    await revoke(accessToken)
    return json({ error: 'failed', message: "Couldn't start the scan." }, 500)
  }

  const work = scan({ svc, accessToken, apiKey, accountId, userId, runId: run.id, started })
  if (typeof EdgeRuntime !== 'undefined' && EdgeRuntime?.waitUntil) EdgeRuntime.waitUntil(work)
  else await work
  return json({ run_id: run.id })
})

async function revoke(token: string) {
  try {
    await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }),
    })
  } catch { /* the token expires within the hour regardless */ }
}

class GmailError extends Error {
  constructor(public status: number) {
    super(`gmail ${status}`)
  }
}

// Read-only GETs, retried once on a rate limit or a server error.
function gmail(accessToken: string) {
  return async (path: string): Promise<Any> => {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(`${GMAIL}${path}`, { headers: { Authorization: `Bearer ${accessToken}` } })
      if (res.ok) return await res.json()
      await res.body?.cancel()
      if (attempt === 0 && (res.status === 429 || res.status >= 500)) {
        await new Promise((r) => setTimeout(r, 1500))
        continue
      }
      throw new GmailError(res.status)
    }
  }
}

async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
  let i = 0
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) {
      const item = items[i++]
      await fn(item)
    }
  })
  await Promise.all(workers)
}

async function scan(o: {
  svc: SupabaseClient
  accessToken: string
  apiKey: string
  accountId: string
  userId: string
  runId: string
  started: number
}) {
  const { svc, accessToken, apiKey, accountId, userId, runId, started } = o
  const get = gmail(accessToken)
  const setRun = (patch: Record<string, unknown>) => svc.from('subs_scan_runs').update(patch).eq('id', runId)
  try {
    const profile = await get('/profile')
    const googleEmail = String(profile.emailAddress ?? '').toLowerCase()
    await setRun({ google_email: googleEmail || null })

    // The messages that look like bills.
    const ids: string[] = []
    let pageToken = ''
    while (ids.length < MAX_MESSAGES) {
      const q = new URLSearchParams({ q: SEARCH_QUERY, maxResults: String(Math.min(200, MAX_MESSAGES - ids.length)) })
      if (pageToken) q.set('pageToken', pageToken)
      const page = await get(`/messages?${q}`)
      for (const m of page.messages ?? []) ids.push(String(m.id))
      pageToken = page.nextPageToken ?? ''
      if (!pageToken) break
    }
    await setRun({ messages: ids.length })

    // Who sent each, and when.
    const metas: Meta[] = []
    await pool(ids, METADATA_CONCURRENCY, async (id) => {
      try {
        const m = await get(`/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`)
        const headers = m.payload?.headers
        metas.push({ id, from: parseFrom(header(headers, 'From')), subject: header(headers, 'Subject'), date: Number(m.internalDate ?? 0) })
      } catch (e) {
        if (e instanceof GmailError && e.status === 401) throw e
      }
    })

    const [{ data: known }, { data: existing }, { data: cats }, { data: settings }] = await Promise.all([
      svc.from('subs_services').select('vendor_domain').eq('account_id', accountId).not('vendor_domain', 'is', null),
      svc.from('subs_found').select('group_key, status, last_seen').eq('account_id', accountId).eq('found_by', userId),
      svc.from('subs_categories').select('name').eq('account_id', accountId).eq('archived', false).order('sort'),
      svc.from('subs_settings').select('timezone').eq('account_id', accountId).maybeSingle(),
    ])
    const tz = (settings?.timezone as string | undefined) ?? 'America/Chicago'
    const today = dateIn(Date.now(), tz)
    const categories = (cats ?? []).map((c: Any) => String(c.name))
    const knownDomains = new Set((known ?? []).map((k: Any) => String(k.vendor_domain).toLowerCase()))
    const before = new Map((existing ?? []).map((r: Any) => [String(r.group_key), r]))

    // Senders already added or dismissed come back only when they've sent something newer.
    // Sensitive personal mail is set aside here, on sender and subject alone: never opened.
    const sensitive = metas.filter(looksSensitive).length
    const safe = metas.filter((m) => !looksSensitive(m))
    const groups = buildGroups(safe, ownDomains(googleEmail), knownDomains).filter((g) => {
      const prev = before.get(g.key)
      if (!prev || prev.status === 'new') return true
      return !prev.last_seen || dateIn(g.messages[0].date, tz) > String(prev.last_seen)
    })
    const chosen = chooseGroups(groups)
    await setRun({ senders: chosen.length })

    let found = 0
    let unread = 0
    let left = 0
    await pool(chosen, EXTRACT_CONCURRENCY, async (g) => {
      if (Date.now() - started > BUDGET_MS) { left++; return }
      try {
        const data = await readGroup(get, g, apiKey, categories, today, tz)
        if (!data.vendor && data.cost == null) return
        const { error } = await svc.from('subs_found').upsert({
          account_id: accountId,
          found_by: userId,
          run_id: runId,
          group_key: g.key,
          sender: g.address,
          sender_name: g.name || null,
          subject: redactSensitive(g.messages[0].subject).slice(0, 300) || null,
          last_seen: dateIn(g.messages[0].date, tz),
          message_count: g.messages.length,
          gmail_ids: g.messages.slice(0, 10).map((m) => m.id),
          google_email: googleEmail || null,
          data,
          is_subscription: data.is_subscription,
          confidence: data.confidence,
        }, { onConflict: 'account_id,found_by,group_key' })
        if (error) { unread++; return }
        found++
        await setRun({ found })
      } catch (e) {
        if (e instanceof GmailError && e.status === 401) throw e
        unread++
      }
    })

    const notes = [
      sensitive ? `Left out ${sensitive} email${sensitive === 1 ? '' : 's'} that looked personal or sensitive (banking, pay, health, taxes, sign-in codes) without opening them.` : '',
      left ? `Stopped early: ${left} sender${left === 1 ? '' : 's'} left, run it again to continue.` : '',
      unread ? `${unread} sender${unread === 1 ? "'s" : "s'"} email couldn't be read.` : '',
    ].filter(Boolean)
    await setRun({ status: 'done', finished_at: new Date().toISOString(), found, note: notes.join(' ') || null })
  } catch (e) {
    // Only the kind of failure is logged: never a token, an address or an email.
    console.error('[subs-gmail-scan] failed:', e instanceof GmailError ? e.message : (e as Error)?.name ?? 'error')
    const note = e instanceof GmailError && e.status === 401
      ? 'Google ended the sign-in before the scan finished. Run it again.'
      : e instanceof GmailError && e.status === 403
        ? "Google didn't allow reading Gmail. The Gmail API may be off for this Google account."
        : "The scan stopped with an error. Run it again; if it keeps happening, tell IT."
    await setRun({ status: 'failed', finished_at: new Date().toISOString(), note })
  } finally {
    await revoke(accessToken)
  }
}

// A sender's newest emails (and the newest one's PDF, when small enough) to Claude.
async function readGroup(get: (path: string) => Promise<Any>, g: Group, apiKey: string, categories: string[], today: string, tz: string) {
  const docs: Block[] = []
  const texts: Block[] = []
  const latest = g.messages.slice(0, MESSAGES_PER_GROUP)
  for (let i = 0; i < latest.length; i++) {
    const m = latest[i]
    const full = await get(`/messages/${encodeURIComponent(m.id)}?format=full`)
    const payload = full.payload as Part | undefined
    texts.push({ type: 'text', text: emailBlock({ from: m.from, subject: m.subject, date: dateIn(m.date, tz) }, bodyText(payload)) })
    if (i === 0) {
      const pdf = firstPdf(payload)
      if (pdf && pdf.size > 0 && pdf.size <= MAX_PDF_BYTES) {
        try {
          const att = await get(`/messages/${encodeURIComponent(m.id)}/attachments/${encodeURIComponent(pdf.attachmentId)}`)
          if (typeof att.data === 'string' && att.data) {
            docs.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: b64urlToB64(att.data) } })
          }
        } catch (e) {
          if (e instanceof GmailError && e.status === 401) throw e
        }
      }
    }
  }
  const intro = `These are the newest ${latest.length} of ${g.messages.length} emails from one sender${docs.length ? ', with the PDF attached to the newest' : ''}. ` +
    'Work out the subscription they are about. If they are about several services from this sender, describe the main recurring one.'
  return await extract(apiKey, [...docs, ...texts], categories, today, intro)
}
