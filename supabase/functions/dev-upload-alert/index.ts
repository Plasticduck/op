// dev-upload-alert — Supabase Edge Function (Deno).
// New files in Development (Operations - Admin, migration 0294): an email and a text saying
// which file was added, to which folder, and by whom. The page calls it once an upload
// finishes, with the new files' ids, so a dropped folder of 40 files is one alert, not 40.
// Each file is claimed (dev_files.alerted_at, migration 0296) before sending, so a file is
// announced once however often this is called.
//
// Who hears (Kevan, 2026-12-16): only Kevan while it's tried out ("Let's test how that would
// look with just my account"), his own uploads included. The plan is every Development
// member except the person who uploaded (features/development/access.ts).
//
// Body: { file_ids: string[], dryRun?: boolean }. dryRun returns the alert and who it would
// go to, sending and claiming nothing.
// Auth: a signed-in Development member: the files are read with the caller's own session,
// so RLS (dev_reader) decides. The service role may call it too. Only files added in the
// last hour count.
// Secrets: RESEND_API_KEY (optional RESEND_FROM) for email; TWILIO_ACCOUNT_SID,
// TWILIO_API_KEY_SID, TWILIO_API_KEY_SECRET and TWILIO_MESSAGING_SERVICE_SID or
// TWILIO_FROM for the text, as site-audit-new-notify. Either missing skips that channel.

import { createClient } from 'npm:@supabase/supabase-js@2'
import { Resend } from 'npm:resend@4'
import { composeAlert, type NewFile } from './message.ts'

// deno-lint-ignore no-explicit-any
type Any = any

const RECIPIENTS = ['kevan@washlyfe.com']
const APP = 'https://operator.washlyfe.com'
const RECENT_MS = 60 * 60 * 1000
const MAX_FILES = 1000

const ALLOWED_ORIGINS = new Set<string>(['https://operator.washlyfe.com', 'http://localhost:5173', 'http://localhost:5174', 'http://localhost:4173'])
function corsHeaders(origin: string | null): Record<string, string> {
  const allow = origin && ALLOWED_ORIGINS.has(origin) ? origin : 'https://operator.washlyfe.com'
  return { 'Access-Control-Allow-Origin': allow, Vary: 'Origin', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
}
const json = (body: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(origin), 'Content-Type': 'application/json' } })
function jwtRole(auth: string): string | null {
  const t = auth.replace(/^Bearer\s+/i, '').split('.')
  if (t.length !== 3) return null
  try {
    return JSON.parse(atob(t[1].replace(/-/g, '+').replace(/_/g, '/'))).role ?? null
  } catch {
    return null
  }
}
function e164(raw: unknown): string | null {
  const d = String(raw ?? '').replace(/[^\d+]/g, '')
  if (/^\+\d{10,15}$/.test(d)) return d
  if (/^\d{10}$/.test(d)) return `+1${d}`
  if (/^1\d{10}$/.test(d)) return `+${d}`
  return null
}

async function sendSms(to: string, text: string): Promise<Any> {
  const accountSid = Deno.env.get('TWILIO_ACCOUNT_SID')
  const keySid = Deno.env.get('TWILIO_API_KEY_SID')
  const keySecret = Deno.env.get('TWILIO_API_KEY_SECRET')
  const fromNum = Deno.env.get('TWILIO_FROM')
  const messagingServiceSid = Deno.env.get('TWILIO_MESSAGING_SERVICE_SID')
  if (!accountSid || !keySid || !keySecret || (!fromNum && !messagingServiceSid)) return { to: to.slice(-4), ok: false, error: 'twilio_not_configured' }
  const form = new URLSearchParams()
  form.set('To', to)
  if (messagingServiceSid) form.set('MessagingServiceSid', messagingServiceSid)
  else form.set('From', fromNum as string)
  form.set('Body', text)
  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
      method: 'POST',
      headers: { Authorization: 'Basic ' + btoa(`${keySid}:${keySecret}`), 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    })
    const d = await res.json().catch(() => null)
    if (!res.ok) return { to: to.slice(-4), ok: false, status: res.status, code: d?.code, error: d?.message ?? 'twilio_error' }
    return { to: to.slice(-4), ok: true, sid: d?.sid }
  } catch (e) {
    return { to: to.slice(-4), ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin')
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(origin) })
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, origin)

  const url = Deno.env.get('SUPABASE_URL')!
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const svc = createClient(url, serviceKey, { auth: { persistSession: false } })

  let body: { file_ids?: unknown; dryRun?: boolean } = {}
  try {
    body = await req.json()
  } catch {
    /* empty */
  }
  const ids = Array.isArray(body.file_ids) ? [...new Set(body.file_ids.filter((x): x is string => typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x)))] : []
  if (ids.length === 0 || ids.length > MAX_FILES) return json({ error: 'bad_request' }, 400, origin)

  // Read the files as the caller, so only a Development member gets anywhere.
  const auth = req.headers.get('Authorization') ?? ''
  const isService = jwtRole(auth) === 'service_role' || auth === `Bearer ${serviceKey}`
  let reader = svc
  if (!isService) {
    if (!auth.startsWith('Bearer ')) return json({ error: 'unauthorized' }, 401, origin)
    reader = createClient(url, anonKey, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } })
    const { data: u } = await reader.auth.getUser()
    if (!u.user?.id) return json({ error: 'unauthorized' }, 401, origin)
  }
  const { data: rows, error: readErr } = await reader
    .from('dev_files')
    .select('id, account_id, folder_id, name, size, created_at, created_by, trashed_at, alerted_at')
    .in('id', ids)
  if (readErr) return json({ error: readErr.message }, 500, origin)
  const since = Date.now() - RECENT_MS
  let files = ((rows ?? []) as Any[]).filter((f) => !f.trashed_at && !f.alerted_at && new Date(f.created_at).getTime() >= since)
  if (files.length === 0) return json({ ok: true, nothing: true }, 200, origin)
  const accountId = files[0].account_id as string
  files = files.filter((f) => f.account_id === accountId)

  // Claim them, so a file is announced once.
  if (!body.dryRun) {
    const { data: claimed, error: claimErr } = await svc
      .from('dev_files')
      .update({ alerted_at: new Date().toISOString() })
      .in('id', files.map((f) => f.id))
      .is('alerted_at', null)
      .select('id')
    if (claimErr) return json({ error: claimErr.message }, 500, origin)
    const mine = new Set(((claimed ?? []) as Any[]).map((c) => c.id))
    files = files.filter((f) => mine.has(f.id))
    if (files.length === 0) return json({ ok: true, already: true }, 200, origin)
  }

  // Folder paths, as the page shows them: "Development / Lubbock / Permits".
  const { data: folderRows } = await svc.from('dev_folders').select('id, parent_id, name').eq('account_id', accountId)
  const byId = new Map(((folderRows ?? []) as Any[]).map((f) => [f.id as string, f]))
  const pathOf = (id: string | null): string => {
    const names: string[] = []
    const seen = new Set<string>()
    let cur = id ? byId.get(id) : undefined
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id)
      names.unshift(cur.name)
      cur = cur.parent_id ? byId.get(cur.parent_id) : undefined
    }
    return ['Development', ...names].join(' / ')
  }
  const newFiles: NewFile[] = files
    .sort((a, b) => pathOf(a.folder_id).localeCompare(pathOf(b.folder_id)) || String(a.name).localeCompare(String(b.name)))
    .map((f) => ({ id: f.id, name: f.name, size: Number(f.size ?? 0), folderId: f.folder_id, folder: pathOf(f.folder_id) }))

  const uploaderIds = [...new Set(files.map((f) => f.created_by).filter(Boolean))] as string[]
  const { data: uploaders } = uploaderIds.length ? await svc.from('users').select('id, name').in('id', uploaderIds) : { data: [] }
  const names = ((uploaders ?? []) as Any[]).map((u) => String(u.name ?? '').trim()).filter(Boolean)
  const uploader = names.length === 1 ? names[0] : names.length > 1 ? names.join(' and ') : ''

  const alert = composeAlert(newFiles, uploader, new Date(), APP)

  const { data: people } = await svc
    .from('users')
    .select('name, email, phone, sms_opt_in')
    .eq('account_id', accountId)
    .or(RECIPIENTS.map((e) => `email.ilike.${e}`).join(','))
  const recipients = ((people ?? []) as Any[]).filter((p) => RECIPIENTS.includes(String(p.email ?? '').toLowerCase()))
  const emailTo = recipients.map((p) => String(p.email).toLowerCase())
  const smsTo = [...new Set(recipients.filter((p) => p.sms_opt_in).map((p) => e164(p.phone)).filter(Boolean))] as string[]

  if (body.dryRun) return json({ dryRun: true, files: newFiles.length, email: { to: emailTo, subject: alert.subject }, sms: { to: smsTo.map((t) => t.slice(-4)), text: alert.text } }, 200, origin)

  let email: Any = { ok: false, error: 'no_key' }
  const resendKey = Deno.env.get('RESEND_API_KEY')
  if (resendKey && emailTo.length) {
    try {
      const { data, error } = await new Resend(resendKey).emails.send({
        from: Deno.env.get('RESEND_FROM') ?? 'WashLyfe Operator <notifications@washlyfe.com>',
        to: emailTo,
        subject: alert.subject,
        html: alert.html,
        text: `${alert.text}\n\nOpen Development: ${APP}/app/development`,
      })
      email = error ? { ok: false, error: error.message } : { ok: true, id: data?.id }
    } catch (e) {
      email = { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  }
  const sms = await Promise.all(smsTo.map((to) => sendSms(to, alert.text)))
  const result = { files: newFiles.length, email, sms }
  console.log('dev-upload-alert', JSON.stringify(result))
  return json({ ok: true, ...result }, 200, origin)
})
