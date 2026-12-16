// subs-extract — Supabase Edge Function (Deno).
// IT > Subscriptions' "Add from a receipt": reads a receipt, invoice or renewal notice
// (a PDF, a photo or pasted email text) and returns what it says about the subscription,
// so the Add form can fill in for the person to check. Nothing is saved here.
//
// POST { text?: string, file?: base64, media_type?: 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp' }
// Auth: a signed-in person who can open /app/subscriptions (subs_reader_for).
// Secrets: ANTHROPIC_API_KEY (503 'no_key' if absent).

import { createClient } from 'npm:@supabase/supabase-js@2'
import { extract, ExtractError } from '../_shared/subs_extract.ts'
import { redactSensitive } from '../_shared/redact.ts'

const FILE_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
const MAX_FILE_BYTES = 10 * 1024 * 1024
const MAX_TEXT = 60_000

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

Deno.serve(async (req) => {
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
  const { data: ok } = await svc.rpc('subs_reader_for', { p_user: u.user.id })
  if (!ok) return json({ error: 'forbidden', message: "You don't have Subscriptions." }, 403)
  const { data: me } = await svc.from('users').select('account_id').eq('id', u.user.id).maybeSingle()
  if (!me) return json({ error: 'forbidden' }, 403)

  let body: { text?: unknown; file?: unknown; media_type?: unknown } = {}
  try { body = await req.json() } catch { /* checked below */ }
  const text = typeof body.text === 'string' ? body.text.trim().slice(0, MAX_TEXT) : ''
  const mediaType = typeof body.media_type === 'string' ? body.media_type : ''
  const file = typeof body.file === 'string' ? body.file.replace(/^data:[^;]+;base64,/, '') : ''
  if (!text && !file) return json({ error: 'bad_request', message: 'Add a file or paste the email.' }, 400)
  if (file && !FILE_TYPES.has(mediaType)) return json({ error: 'bad_request', message: 'Send a PDF, JPEG, PNG or WebP.' }, 400)
  if (file.length * 0.75 > MAX_FILE_BYTES) return json({ error: 'too_big', message: 'That file is over 10 MB.' }, 413)

  const apiKey = Deno.env.get('ANTHROPIC_API_KEY')
  if (!apiKey) return json({ error: 'no_key', message: "Reading receipts isn't set up yet." }, 503)

  const { data: cats } = await svc.from('subs_categories').select('name').eq('account_id', me.account_id).eq('archived', false).order('sort')
  const categories = (cats ?? []).map((c) => c.name as string)
  const { data: s } = await svc.from('subs_settings').select('timezone').eq('account_id', me.account_id).maybeSingle()
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: s?.timezone ?? 'America/Chicago' }).format(new Date())

  const docs = []
  if (file) {
    docs.push(mediaType === 'application/pdf'
      ? { type: 'document', source: { type: 'base64', media_type: mediaType, data: file } }
      : { type: 'image', source: { type: 'base64', media_type: mediaType, data: file } })
  }
  // Card numbers, SSNs, bank numbers and codes come out before the AI reads it.
  if (text) docs.push({ type: 'text', text: `<pasted_document>\n${redactSensitive(text)}\n</pasted_document>` })

  try {
    const fields = await extract(apiKey, docs, categories, today, 'Work out the subscription this document is about.')
    return json({ fields })
  } catch (e) {
    const code = e instanceof ExtractError ? e.code : 'ai_failed'
    console.error('[subs-extract]', e)
    return code === 'unreadable'
      ? json({ error: 'unreadable', message: "Couldn't make out a subscription from that. Try another file, or fill it in by hand." }, 422)
      : json({ error: 'ai_failed', message: "Couldn't read it right now. Try again in a minute." }, 502)
  }
})
