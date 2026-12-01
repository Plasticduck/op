import { supabase } from '@/lib/supabase'
import { fnErrorMessage } from '@/lib/fnError'
import type { Database } from '@/lib/database.types'

// MSA Transcripts: FlexWash's recorded orders (POS / drive-thru audio with a
// transcript), copied hourly into msa_recordings by msa-transcripts-sync
// (migration 0269). Readable by every Admin and by page grants (msa_transcripts_reader, 0272).
// The W.A.S.H. grades (0273) are read by the same people.

export type MsaKind = 'membership_sale' | 'retail' | 'member' | 'fleet' | 'issue' | 'other'

// Counts behind the two rates on every breakdown. opps = paying wash customers +
// membership sales; opp_t / opp_p = those with a transcript / with a membership
// mention in it.
export type RateCounts = { recorded: number; opps: number; sold: number; opp_t: number; opp_p: number }
export type MsaDayRow = RateCounts & { date: string }
export type MsaHourRow = RateCounts & { hour: number }
export type MsaEmployeeRow = RateCounts & {
  name: string
  sites: number[]
  sold_t: number
  sold_p: number
  avg_words: number
  declined: number
  profanity: number
  mighty: number
  super: number
  wonder: number
}
export type MsaSiteRow = RateCounts & { site_number: number; employees: number; sold_t: number; sold_p: number; transcribed: number }
export type MsaTopicRow = { topic: string; n: number; opp: number; sold: number }

export type MsaDashboard = {
  totals: RateCounts & {
    transcribed: number
    avg_words: number
    sold_t: number
    sold_p: number
    employees: number
    sites: number
    days: number
  }
  kinds: Partial<Record<MsaKind, number>>
  by_day: MsaDayRow[]
  by_hour: MsaHourRow[]
  by_employee: MsaEmployeeRow[]
  by_site: MsaSiteRow[]
  topics: MsaTopicRow[]
  tiers: Record<string, number>
  packages: { name: string; n: number }[]
  employee_options: string[]
  synced_at: string | null
  first_date: string | null
}

export type MsaFilter = { start: string; end: string; sites?: number[] | null; employee?: string | null }

export async function fetchMsaDashboard(f: MsaFilter): Promise<MsaDashboard> {
  const { data, error } = await supabase.rpc('msa_transcript_dashboard', {
    p_start: f.start,
    p_end: f.end,
    p_sites: f.sites?.length ? f.sites : undefined,
    p_employee: f.employee || undefined,
  })
  if (error) throw new Error(error.message)
  return data as unknown as MsaDashboard
}

// ---- W.A.S.H. grades ---------------------------------------------------------
// Each opportunity conversation graded against the W.A.S.H. sales pitch (Welcome,
// Answer, Support, Hook) by msa-pitch-grade (migration 0273).

export type WashStep = 'welcome' | 'answer' | 'support' | 'hook'
export type WashState = 'done' | 'partial' | 'missed' | 'unclear'
type PitchRow = Database['public']['Tables']['msa_pitch_grades']['Row']
export type MsaPitchGrade = Pick<PitchRow, 'gradeable' | 'hook_points' | 'note'> & {
  status: 'queued' | 'graded' | 'failed'
  not_gradeable: 'too_little' | 'member' | null
  customer: 'new' | 'returning' | 'member' | 'unknown' | null
  quotes: Partial<Record<WashStep, string>>
} & Record<WashStep, WashState | null>

// The transcript list's W.A.S.H. filter.
export type WashFilter = 'full' | 'hook_done' | `missed_${WashStep}`

// Done / heard counts per step for one MSA or site (heard = not unclear).
export type WashCounts = {
  n: number; complete: number; full: number; sold: number
  w: number; wc: number; a: number; ac: number; s: number; sc: number; h: number; hc: number
}
export type MsaPitchDashboard = {
  totals: {
    opps_t: number; graded: number; waiting: number; failed: number; members: number; too_little: number
    gradeable: number; complete: number; full: number; sold: number; complete_sold: number; full_sold: number; hook_tried: number
  }
  steps: Partial<Record<WashStep, Record<WashState, number>>> | null
  by_steps: { steps: number; n: number; sold: number }[]
  hook_points: Record<string, number>
  by_day: { date: string; n: number; complete: number; full: number; h: number; hc: number }[]
  by_employee: (WashCounts & { name: string; sites: number[] })[]
  by_site: (WashCounts & { site_number: number; employees: number })[]
  graded_from: string | null
}

export async function fetchMsaPitchDashboard(f: MsaFilter): Promise<MsaPitchDashboard> {
  const { data, error } = await supabase.rpc('msa_pitch_dashboard', {
    p_start: f.start,
    p_end: f.end,
    p_sites: f.sites?.length ? f.sites : undefined,
    p_employee: f.employee || undefined,
  })
  if (error) throw new Error(error.message)
  return data as unknown as MsaPitchDashboard
}

// ---- Transcripts -------------------------------------------------------------

type RecordingRow = Database['public']['Tables']['msa_recordings']['Row']
export type MsaSegment = { speakerLabel: string; transcript: string }
export type MsaRecording = Pick<
  RecordingRow,
  'id' | 'site_number' | 'local_at' | 'employee_name' | 'customer_name' | 'total_cents' | 'plan_tier' | 'purchased' | 'audio_url' | 'transcript' | 'topics' | 'pitched' | 'transcribed' | 'word_count'
> & { kind: MsaKind; segments: MsaSegment[] | null; pitch: MsaPitchGrade | null }

export type TranscriptQuery = MsaFilter & {
  kind?: MsaKind | 'opps' | null
  pitched?: boolean | null
  topic?: string | null
  wash?: WashFilter | null
  search?: string
}

const COLUMNS = 'id, site_number, local_at, employee_name, customer_name, total_cents, kind, plan_tier, purchased, audio_url, transcript, segments, topics, pitched, transcribed, word_count'
const PITCH = 'status, gradeable, not_gradeable, customer, welcome, answer, support, hook, hook_points, quotes, note'

export async function fetchMsaTranscripts(q: TranscriptQuery, page: number, pageSize = 50): Promise<{ rows: MsaRecording[]; total: number }> {
  // A W.A.S.H. filter keeps only recordings with a matching grade (inner join).
  const select = `${COLUMNS}, pitch:msa_pitch_grades${q.wash ? '!inner' : ''}(${PITCH})`
  let r = supabase.from('msa_recordings').select(select, { count: 'exact' }).gte('local_date', q.start).lte('local_date', q.end)
  if (q.sites?.length) r = r.in('site_number', q.sites)
  if (q.employee) r = r.eq('employee_name', q.employee)
  if (q.kind === 'opps') r = r.in('kind', ['retail', 'membership_sale'])
  else if (q.kind) r = r.eq('kind', q.kind)
  // "Not pitched" only means something where there is a transcript to read.
  if (q.pitched != null) r = r.eq('pitched', q.pitched).eq('transcribed', true)
  if (q.topic) r = r.contains('topics', [q.topic])
  if (q.wash) {
    r = r.eq('pitch.status', 'graded').eq('pitch.gradeable', true)
    if (q.wash === 'full') r = r.eq('pitch.welcome', 'done').eq('pitch.answer', 'done').eq('pitch.support', 'done').eq('pitch.hook', 'done')
    else if (q.wash === 'hook_done') r = r.eq('pitch.hook', 'done')
    else r = r.eq(`pitch.${q.wash.slice('missed_'.length)}`, 'missed')
  }
  const s = q.search?.trim()
  if (s) r = r.ilike('transcript', `%${s.replace(/[\\%_]/g, (c) => '\\' + c)}%`)
  const { data, error, count } = await r.order('local_at', { ascending: false }).order('id').range(page * pageSize, page * pageSize + pageSize - 1)
  if (error) throw new Error(error.message)
  // One grade per recording; PostgREST gives it as an object (or a one-item list on older schemas).
  const rows = ((data ?? []) as unknown as (Omit<MsaRecording, 'pitch'> & { pitch: MsaPitchGrade | MsaPitchGrade[] | null })[])
    .map((x) => ({ ...x, pitch: Array.isArray(x.pitch) ? x.pitch[0] ?? null : x.pitch }))
  return { rows, total: count ?? 0 }
}

// The FlexWash sites, for the site filter (manager+ by RLS).
export async function fetchMsaSites(): Promise<{ site_number: number; name: string | null }[]> {
  const { data } = await supabase.from('flexwash_sites').select('site_number, name').eq('active', true).order('site_number')
  return data ?? []
}

// Pull yesterday and today from FlexWash now, instead of waiting for the hourly run.
export async function syncMsaRecordings(): Promise<{ saved: number; errors: string[] }> {
  const { data, error } = await supabase.functions.invoke('msa-transcripts-sync', { body: {} })
  if (error) throw new Error(await fnErrorMessage(error, data, 'Sync failed'))
  return { saved: Number(data?.saved) || 0, errors: Array.isArray(data?.errors) ? data.errors : [] }
}
