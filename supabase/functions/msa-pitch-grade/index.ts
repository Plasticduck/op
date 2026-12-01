// msa-pitch-grade: grades MSA Transcripts against the W.A.S.H. sales pitch (Welcome,
// Answer, Support, Hook). Rubric and model: rubric.ts. Data: msa_pitch_grades
// (migration 0273), one row per recording, shown on the MSA Transcripts page.
//
// Each run (cron every 20 minutes, migration 0274):
//   1. collects any Message Batch that has ended and writes its grades;
//   2. sends the next ungraded opportunity transcripts (paying wash customers and
//      membership sales from GRADE_FROM on, newest first) as new batches, up to
//      BATCH_MAX a batch and OPEN_MAX batches in flight.
// Batches cost half the regular price and most end within the hour, so a conversation
// is graded an hour or two after it is synced. A transcript that changes after grading
// (FlexWash fills in late) is graded again.
//
// POST {}                       a run (above)
// POST { preview: n | ids[] }   grade a sample of recent transcripts (or these ids) now,
//                               one request each, and return the grades; nothing is saved
//
// Callers: the cron (service role) or the super admin. Secrets: ANTHROPIC_API_KEY
// (503 'no_key' if absent).

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import Anthropic from 'npm:@anthropic-ai/sdk'
import { MW_ACCOUNT } from '../_shared/hourly_cars.ts'
import { buildParams, GRADE_FROM, MIN_WORDS, MODEL, parseGrade, SCRIPT, tooShort, transcriptText, type Grade, type QueueRow } from './rubric.ts'

// deno-lint-ignore no-explicit-any
type Any = any

const SUPER_ADMIN = 'kevan@washlyfe.com'
// PostgREST returns at most 1,000 rows a call, so that is a batch (~6 KB a request,
// ~6 MB to send). Each run fills every free slot up to OPEN_MAX.
const BATCH_MAX = 1000
const OPEN_MAX = 6
const PREVIEW_MAX = 30
const CUSTOM_ID = /^[A-Za-z0-9_-]{1,64}$/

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

// Token use, summed, and what it cost (Sonnet 5.5 per million tokens; batches half that).
type Usage = { input: number; output: number; cache_read: number; cache_write: number }
const zero = (): Usage => ({ input: 0, output: 0, cache_read: 0, cache_write: 0 })
function addUsage(u: Usage, m: Any) {
  u.input += m?.input_tokens ?? 0
  u.output += m?.output_tokens ?? 0
  u.cache_read += m?.cache_read_input_tokens ?? 0
  u.cache_write += m?.cache_creation_input_tokens ?? 0
}
const usd = (u: Usage, batch: boolean) =>
  Math.round(((u.input * 2 + u.output * 10 + u.cache_read * 0.1 + u.cache_write * 2.5) / 1e6) * (batch ? 0.5 : 1) * 100) / 100

// A grade (or a failure) as a row for msa_pitch_save.
function gradeRow(id: string, g: Grade) {
  return { recording_id: id, status: 'graded', model: MODEL, ...g, error: null }
}
function failRow(id: string, error: string) {
  return {
    recording_id: id, status: 'failed', model: MODEL, gradeable: null, not_gradeable: null, customer: null,
    welcome: null, answer: null, support: null, hook: null, hook_points: [], quotes: {}, note: null, error,
  }
}
function fromMessage(id: string, msg: Any) {
  if (msg?.stop_reason === 'refusal' || msg?.stop_reason === 'max_tokens') return failRow(id, msg.stop_reason)
  const text = (msg?.content ?? []).find((b: Any) => b?.type === 'text')?.text ?? ''
  try { return gradeRow(id, parseGrade(text)) } catch (e) { return failRow(id, `unparseable: ${e instanceof Error ? e.message : e}`) }
}

async function saveRows(svc: SupabaseClient, rows: Record<string, unknown>[]) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await svc.rpc('msa_pitch_save', { p_rows: rows.slice(i, i + 500) })
    if (error) throw new Error(`save failed: ${error.message}`)
  }
}

// 1. Write the grades of every batch that has ended.
async function collect(svc: SupabaseClient, ai: Anthropic) {
  const out = { batches: 0, graded: 0, failed: 0, retry: 0, usd: 0 }
  const { data: open, error } = await svc.from('msa_pitch_batches').select('id').eq('status', 'in_progress').order('created_at')
  if (error) throw new Error(error.message)
  for (const { id } of (open ?? []) as { id: string }[]) {
    let batch: Any
    try {
      batch = await ai.messages.batches.retrieve(id)
    } catch (e) {
      if (!(e instanceof Anthropic.NotFoundError)) throw e
      // Gone on Anthropic's side: free its recordings to be sent again.
      await svc.from('msa_pitch_grades').delete().eq('batch_id', id).eq('status', 'queued')
      await svc.from('msa_pitch_batches').update({ status: 'lost', ended_at: new Date().toISOString(), error: 'batch not found' }).eq('id', id)
      continue
    }
    if (batch.processing_status !== 'ended') continue

    const rows: Record<string, unknown>[] = []
    const usage = zero()
    let retry = 0
    for await (const r of await ai.messages.batches.results(id)) {
      const res: Any = r.result
      if (res.type === 'succeeded') {
        addUsage(usage, res.message?.usage)
        rows.push(fromMessage(r.custom_id, res.message))
      } else if (res.type === 'errored' && String(res.error?.error?.type ?? res.error?.type ?? '').startsWith('invalid_request')) {
        rows.push(failRow(r.custom_id, `invalid_request: ${res.error?.error?.message ?? ''}`.trim()))
      } else {
        // Server errors, expired and canceled requests go back in the queue.
        retry++
      }
    }
    await saveRows(svc, rows)
    // Anything of this batch still queued (retries, or missing from the results) is sent again.
    await svc.from('msa_pitch_grades').delete().eq('batch_id', id).eq('status', 'queued')
    const graded = rows.filter((x) => x.status === 'graded').length
    await svc.from('msa_pitch_batches').update({
      status: 'ended', ended_at: new Date().toISOString(),
      graded, failed: rows.length - graded, retried: retry, usage, usd: usd(usage, true),
    }).eq('id', id)
    out.batches++
    out.graded += graded
    out.failed += rows.length - graded
    out.retry += retry
    out.usd += usd(usage, true)
  }
  return out
}

// 2. Send the next ungraded transcripts.
async function submit(svc: SupabaseClient, ai: Anthropic) {
  const { count, error: cErr } = await svc.from('msa_pitch_batches').select('id', { count: 'exact', head: true }).eq('status', 'in_progress')
  if (cErr) throw new Error(cErr.message)
  if ((count ?? 0) >= OPEN_MAX) return { sent: 0, short: 0, note: `${count} batches in flight` }

  const { data, error } = await svc.rpc('msa_pitch_queue', { p_since: GRADE_FROM, p_limit: BATCH_MAX })
  if (error) throw new Error(error.message)
  const queue = (data ?? []) as (QueueRow & { account_id: string })[]
  const base = (r: QueueRow & { account_id: string }) => ({ recording_id: r.id, account_id: r.account_id, script: SCRIPT, words: r.word_count })

  // Too little to grade: recorded as such, no model call.
  const short = queue.filter((r) => r.word_count < MIN_WORDS || !transcriptText(r))
  if (short.length) {
    const { error: sErr } = await svc.from('msa_pitch_grades').upsert(
      short.map((r) => ({ ...base(r), status: 'graded', model: null, batch_id: null, ...tooShort(), error: null, graded_at: new Date().toISOString() })),
      { onConflict: 'recording_id' },
    )
    if (sErr) throw new Error(`save failed: ${sErr.message}`)
  }
  const send = queue.filter((r) => !short.includes(r) && CUSTOM_ID.test(r.id))
  if (!send.length) return { sent: 0, short: short.length }

  const batch = await ai.messages.batches.create({
    requests: send.map((r) => ({ custom_id: r.id, params: buildParams(r) })),
  } as never)
  const { error: bErr } = await svc.from('msa_pitch_batches').insert({ id: batch.id, model: MODEL, script: SCRIPT, requested: send.length })
  if (bErr) {
    await ai.messages.batches.cancel(batch.id).catch(() => {})
    throw new Error(`could not record batch ${batch.id}: ${bErr.message}`)
  }
  // Held as queued so the next run doesn't send them again. A regrade clears the old marks.
  const held = send.map((r) => ({
    ...base(r), status: 'queued', batch_id: batch.id, model: MODEL, gradeable: null, not_gradeable: null, customer: null,
    welcome: null, answer: null, support: null, hook: null, hook_points: [], quotes: {}, note: null, error: null,
  }))
  for (let i = 0; i < held.length; i += 500) {
    const { error: hErr } = await svc.from('msa_pitch_grades').upsert(held.slice(i, i + 500), { onConflict: 'recording_id' })
    if (hErr) {
      await ai.messages.batches.cancel(batch.id).catch(() => {})
      await svc.from('msa_pitch_grades').delete().eq('batch_id', batch.id).eq('status', 'queued')
      await svc.from('msa_pitch_batches').update({ status: 'lost', ended_at: new Date().toISOString(), error: hErr.message }).eq('id', batch.id)
      throw new Error(`could not hold batch ${batch.id}: ${hErr.message}`)
    }
  }
  return { sent: send.length, short: short.length, batch: batch.id }
}

// Grade a sample now, one request each, for checking the rubric. Nothing is saved.
async function preview(svc: SupabaseClient, ai: Anthropic, want: number | string[]) {
  const cols = 'id, word_count, transcript, segments, kind, plan_tier, site_number, employee_name, local_at'
  let rows: Any[] = []
  if (Array.isArray(want)) {
    const { data } = await svc.from('msa_recordings').select(cols).in('id', want.slice(0, PREVIEW_MAX).map(String))
    rows = data ?? []
  } else {
    const since = new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10)
    const { data } = await svc.from('msa_recordings').select(cols)
      .in('kind', ['retail', 'membership_sale']).eq('transcribed', true).gte('word_count', MIN_WORDS).gte('local_date', since)
      .order('local_at', { ascending: false }).limit(1000)
    const pool = [...(data ?? [])]
    const n = Math.min(PREVIEW_MAX, Math.max(1, Math.floor(want)))
    for (let i = 0; i < n && pool.length; i++) rows.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0])
  }
  const usage = zero()
  const out: Any[] = []
  const queue = [...rows]
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (let r = queue.shift(); r; r = queue.shift()) {
      try {
        const msg = await ai.messages.create(buildParams(r) as never) as Any
        addUsage(usage, msg.usage)
        out.push({ id: r.id, site: r.site_number, msa: r.employee_name, kind: r.kind, tier: r.plan_tier, words: r.word_count, transcript: transcriptText(r), ...fromMessage(r.id, msg), usage: msg.usage })
      } catch (e) {
        out.push({ id: r.id, error: e instanceof Error ? e.message : String(e) })
      }
    }
  }))
  return { model: MODEL, script: SCRIPT, n: out.length, usd: usd(usage, false), usage, grades: out }
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin')
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(origin) })
  const started = Date.now()

  const url = Deno.env.get('SUPABASE_URL')!
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
  const svcKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const auth = req.headers.get('Authorization') ?? ''

  if (jwtRole(auth) !== 'service_role') {
    if (!auth.startsWith('Bearer ')) return json({ error: 'unauthorized' }, 401, origin)
    const userClient = createClient(url, anonKey, { global: { headers: { Authorization: auth } } })
    const { data: u } = await userClient.auth.getUser()
    if (!u.user) return json({ error: 'unauthorized' }, 401, origin)
    if ((u.user.email ?? '').toLowerCase() !== SUPER_ADMIN) return json({ error: 'forbidden' }, 403, origin)
  }

  const apiKey = Deno.env.get('ANTHROPIC_API_KEY')
  if (!apiKey) return json({ error: 'no_key', message: 'ANTHROPIC_API_KEY is not configured.' }, 503, origin)
  const ai = new Anthropic({ apiKey })
  const svc = createClient(url, svcKey, { auth: { persistSession: false } })

  let body: { preview?: number | string[] } = {}
  try { body = await req.json() } catch { /* empty body */ }

  try {
    if (body.preview != null) return json(await preview(svc, ai, body.preview), 200, origin)
    const collected = await collect(svc, ai)
    const submitted = []
    for (let i = 0; i < OPEN_MAX; i++) {
      const s = await submit(svc, ai)
      submitted.push(s)
      if (!s.sent) break
    }
    return json({ ok: true, account: MW_ACCOUNT, collected, submitted, ms: Date.now() - started }, 200, origin)
  } catch (e) {
    return json({ error: 'grade_failed', message: e instanceof Error ? e.message : String(e), ms: Date.now() - started }, 500, origin)
  }
})
