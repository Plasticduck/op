// dev-upload-alert — Supabase Edge Function (Deno).
// Alerts for Development (Operations - Admin, migration 0294), by email and text:
//
// - New files (event 'added', the default): which file was added, to which folder, and by
//   whom. The page calls it once an upload finishes, with the new files' ids, so a dropped
//   folder of 40 files is one alert, not 40. Each file is claimed (dev_files.alerted_at,
//   migration 0296) before sending, so a file is announced once.
// - Deleted (event 'deleted', Kevan 2026-12-16: "when a file is removed as well"): files and
//   folders moved to the trash. It answers at once and sends 15 seconds later, past the
//   page's Undo, and only for what is still in the trash then; each deletion is claimed
//   (trash_alerted_for, migration 0297) so it goes once, and a later deletion goes again.
//   Deleting for good from the trash doesn't alert: that deletion was already announced.
//
// Who hears (Kevan, 2026-12-16): only Kevan while it's tried out ("Let's test how that would
// look with just my account"), his own changes included. The plan is every Development
// member except the person who made the change (features/development/access.ts).
//
// Body: { event?: 'added' | 'deleted', file_ids?: string[], folder_ids?: string[] (deleted
// only), dryRun?: boolean }. dryRun returns the alert and who it would go to, sending and
// claiming nothing, and without the wait.
// Auth: a signed-in Development member: the items are read with the caller's own session, so
// RLS (dev_reader) decides. The service role may call it too. New files count only within an
// hour of being added.
// Secrets: RESEND_API_KEY (optional RESEND_FROM) for email; TWILIO_ACCOUNT_SID,
// TWILIO_API_KEY_SID, TWILIO_API_KEY_SECRET and TWILIO_MESSAGING_SERVICE_SID or
// TWILIO_FROM for the text, as site-audit-new-notify. Either missing skips that channel.

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { Resend } from 'npm:resend@4'
import { composeAlert, composeDeleteAlert, type Alert, type NewFile, type Removed } from './message.ts'

// deno-lint-ignore no-explicit-any
type Any = any
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void }

const RECIPIENTS = ['kevan@washlyfe.com']
const APP = 'https://operator.washlyfe.com'
const RECENT_MS = 60 * 60 * 1000
const MAX_ITEMS = 1000
// The page offers Undo for 8 seconds after a delete; this waits a little longer.
const UNDO_WAIT_MS = 15_000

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
const uuids = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x)))] : []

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

// Folder paths, as the page shows them: "Development / Lubbock / Permits".
async function folderPaths(svc: SupabaseClient, accountId: string) {
  const { data } = await svc.from('dev_folders').select('id, parent_id, name').eq('account_id', accountId)
  const rows = (data ?? []) as Any[]
  const byId = new Map(rows.map((f) => [f.id as string, f]))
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
  // A folder and every folder under it.
  const under = (id: string): string[] => {
    const out = [id]
    for (let i = 0; i < out.length; i++) for (const f of rows) if (f.parent_id === out[i] && !out.includes(f.id)) out.push(f.id)
    return out
  }
  return { pathOf, under }
}

async function namesOf(svc: SupabaseClient, ids: (string | null)[]): Promise<string> {
  const want = [...new Set(ids.filter(Boolean))] as string[]
  if (!want.length) return ''
  const { data } = await svc.from('users').select('id, name').in('id', want)
  const names = ((data ?? []) as Any[]).map((u) => String(u.name ?? '').trim()).filter(Boolean)
  return names.join(' and ')
}

async function recipients(svc: SupabaseClient, accountId: string) {
  const { data } = await svc
    .from('users')
    .select('name, email, phone, sms_opt_in')
    .eq('account_id', accountId)
    .or(RECIPIENTS.map((e) => `email.ilike.${e}`).join(','))
  const people = ((data ?? []) as Any[]).filter((p) => RECIPIENTS.includes(String(p.email ?? '').toLowerCase()))
  return {
    email: people.map((p) => String(p.email).toLowerCase()),
    sms: [...new Set(people.filter((p) => p.sms_opt_in).map((p) => e164(p.phone)).filter(Boolean))] as string[],
  }
}

async function send(alert: Alert, to: { email: string[]; sms: string[] }, emailText: string): Promise<Any> {
  let email: Any = { ok: false, error: 'no_key' }
  const resendKey = Deno.env.get('RESEND_API_KEY')
  if (resendKey && to.email.length) {
    try {
      const { data, error } = await new Resend(resendKey).emails.send({
        from: Deno.env.get('RESEND_FROM') ?? 'WashLyfe Operator <notifications@washlyfe.com>',
        to: to.email,
        subject: alert.subject,
        html: alert.html,
        text: emailText,
      })
      email = error ? { ok: false, error: error.message } : { ok: true, id: data?.id }
    } catch (e) {
      email = { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  }
  const sms = await Promise.all(to.sms.map((n) => sendSms(n, alert.text)))
  return { email, sms }
}

// What is still in the trash (and not yet announced for this deletion), as alert items;
// claims them unless dryRun.
async function deletedItems(svc: SupabaseClient, accountId: string, fileIds: string[], folderIds: string[], dryRun: boolean) {
  let files: Any[] = []
  let folders: Any[] = []
  if (fileIds.length) {
    const { data } = await svc.from('dev_files').select('id, folder_id, name, trashed_at, trashed_by, trash_alerted_for').eq('account_id', accountId).in('id', fileIds)
    files = ((data ?? []) as Any[]).filter((f) => f.trashed_at && f.trash_alerted_for !== f.trashed_at)
  }
  if (folderIds.length) {
    const { data } = await svc.from('dev_folders').select('id, parent_id, name, trashed_at, trashed_by, trash_alerted_for').eq('account_id', accountId).in('id', folderIds)
    folders = ((data ?? []) as Any[]).filter((f) => f.trashed_at && f.trash_alerted_for !== f.trashed_at)
  }
  if (!dryRun && (files.length || folders.length)) {
    const { data: claimed, error } = await svc.rpc('dev_claim_trash_alerts', {
      p_account: accountId,
      p_files: files.map((f) => f.id),
      p_folders: folders.map((f) => f.id),
    })
    if (error) throw new Error(error.message)
    const got = new Set(((claimed ?? []) as Any[]).map((c) => `${c.kind}:${c.id}`))
    files = files.filter((f) => got.has(`file:${f.id}`))
    folders = folders.filter((f) => got.has(`folder:${f.id}`))
  }
  const { pathOf, under } = await folderPaths(svc, accountId)
  const items: Removed[] = []
  for (const f of folders) {
    const { count } = await svc.from('dev_files').select('id', { count: 'exact', head: true }).eq('account_id', accountId).in('folder_id', under(f.id)).is('trashed_at', null)
    items.push({ kind: 'folder', name: f.name, from: pathOf(f.parent_id), filesInside: count ?? 0 })
  }
  for (const f of files) items.push({ kind: 'file', name: f.name, from: pathOf(f.folder_id) })
  const who = await namesOf(svc, [...folders, ...files].map((x) => x.trashed_by))
  return { items, who }
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin')
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(origin) })
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, origin)

  const url = Deno.env.get('SUPABASE_URL')!
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const svc = createClient(url, serviceKey, { auth: { persistSession: false } })

  let body: { event?: string; file_ids?: unknown; folder_ids?: unknown; dryRun?: boolean } = {}
  try {
    body = await req.json()
  } catch {
    /* empty */
  }
  const event = body.event ?? 'added'
  if (event !== 'added' && event !== 'deleted') return json({ error: 'bad_request' }, 400, origin)
  const fileIds = uuids(body.file_ids)
  const folderIds = event === 'deleted' ? uuids(body.folder_ids) : []
  const total = fileIds.length + folderIds.length
  if (total === 0 || total > MAX_ITEMS) return json({ error: 'bad_request' }, 400, origin)

  // Read as the caller, so only a Development member gets anywhere.
  const auth = req.headers.get('Authorization') ?? ''
  const isService = jwtRole(auth) === 'service_role' || auth === `Bearer ${serviceKey}`
  let reader: SupabaseClient = svc
  if (!isService) {
    if (!auth.startsWith('Bearer ')) return json({ error: 'unauthorized' }, 401, origin)
    reader = createClient(url, anonKey, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } })
    const { data: u } = await reader.auth.getUser()
    if (!u.user?.id) return json({ error: 'unauthorized' }, 401, origin)
  }

  // ---------------------------------------------------------------- deleted
  if (event === 'deleted') {
    const [fr, dr] = await Promise.all([
      fileIds.length ? reader.from('dev_files').select('id, account_id').in('id', fileIds) : Promise.resolve({ data: [] }),
      folderIds.length ? reader.from('dev_folders').select('id, account_id').in('id', folderIds) : Promise.resolve({ data: [] }),
    ])
    const seen = [...((fr.data ?? []) as Any[]), ...((dr.data ?? []) as Any[])]
    if (!seen.length) return json({ ok: true, nothing: true }, 200, origin)
    const accountId = seen[0].account_id as string
    const visibleFiles = ((fr.data ?? []) as Any[]).filter((f) => f.account_id === accountId).map((f) => f.id)
    const visibleFolders = ((dr.data ?? []) as Any[]).filter((f) => f.account_id === accountId).map((f) => f.id)

    const run = async (dryRun: boolean) => {
      const { items, who } = await deletedItems(svc, accountId, visibleFiles, visibleFolders, dryRun)
      if (!items.length) return { ok: true, nothing: true }
      const alert = composeDeleteAlert(items, who, new Date(), APP)
      const to = await recipients(svc, accountId)
      if (dryRun) return { dryRun: true, items: items.length, email: { to: to.email, subject: alert.subject }, sms: { to: to.sms.map((t) => t.slice(-4)), text: alert.text } }
      const result = { event, items: items.length, ...(await send(alert, to, `${alert.text}\n\nOpen the trash: ${APP}/app/development?view=trash`)) }
      console.log('dev-upload-alert', JSON.stringify(result))
      return { ok: true, ...result }
    }
    if (body.dryRun) return json(await run(true), 200, origin)
    // Past the Undo: what's been put back by then isn't announced.
    EdgeRuntime.waitUntil(
      (async () => {
        await new Promise((r) => setTimeout(r, UNDO_WAIT_MS))
        try {
          await run(false)
        } catch (e) {
          console.error('dev-upload-alert deleted', e instanceof Error ? e.message : String(e))
        }
      })(),
    )
    return json({ ok: true, queued: true, after_seconds: UNDO_WAIT_MS / 1000 }, 202, origin)
  }

  // ---------------------------------------------------------------- added
  const { data: rows, error: readErr } = await reader
    .from('dev_files')
    .select('id, account_id, folder_id, name, size, created_at, created_by, trashed_at, alerted_at')
    .in('id', fileIds)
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

  const { pathOf } = await folderPaths(svc, accountId)
  const newFiles: NewFile[] = files
    .sort((a, b) => pathOf(a.folder_id).localeCompare(pathOf(b.folder_id)) || String(a.name).localeCompare(String(b.name)))
    .map((f) => ({ id: f.id, name: f.name, size: Number(f.size ?? 0), folderId: f.folder_id, folder: pathOf(f.folder_id) }))
  const alert = composeAlert(newFiles, await namesOf(svc, files.map((f) => f.created_by)), new Date(), APP)
  const to = await recipients(svc, accountId)

  if (body.dryRun) return json({ dryRun: true, files: newFiles.length, email: { to: to.email, subject: alert.subject }, sms: { to: to.sms.map((t) => t.slice(-4)), text: alert.text } }, 200, origin)

  const result = { event, files: newFiles.length, ...(await send(alert, to, `${alert.text}\n\nOpen Development: ${APP}/app/development`)) }
  console.log('dev-upload-alert', JSON.stringify(result))
  return json({ ok: true, ...result }, 200, origin)
})
