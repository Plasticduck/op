import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, Search, TriangleAlert } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { currency } from '@/lib/format'
import { cn } from '@/lib/utils'
import { fetchMsaTranscripts, type MsaKind, type MsaPitchGrade, type MsaRecording, type TranscriptQuery, type WashFilter, type WashState } from '@/lib/queries/msaTranscripts'
import { KIND_LABELS, KIND_ONE, KIND_ORDER, TOPICS, WASH_STATE, WASH_STEPS, hookPointLabel, int, siteLabel, topicLabel } from './labels'

const PAGE_SIZE = 50

export type ListControls = {
  kind: MsaKind | 'opps' | ''
  topic: string
  pitched: '' | 'yes' | 'no'
  wash: WashFilter | ''
  search: string
}

const WASH_FILTERS: { value: WashFilter; label: string }[] = [
  { value: 'full', label: 'All four steps done' },
  { value: 'hook_done', label: 'Hook done' },
  ...WASH_STEPS.map((s) => ({ value: `missed_${s.key}` as WashFilter, label: `Missed ${s.label}` })),
]

// ---- W.A.S.H. marks ------------------------------------------------------------
const MARK: Record<WashState, string> = {
  done: 'border-ok/50 bg-ok-soft text-ok',
  partial: 'border-warn/50 bg-warn-soft text-warn',
  missed: 'border-danger/50 bg-danger-soft text-danger line-through',
  unclear: 'border-dashed border-border text-ink-subtle',
}
const CUSTOMER: Record<string, string> = { new: 'First visit', returning: 'Been in before', member: 'Member' }

// The four letters, each in its step's state. The words are in the title and the panel.
function WashMarks({ g }: { g: MsaPitchGrade }) {
  const words = WASH_STEPS.map((s) => `${s.label}: ${WASH_STATE[g[s.key] ?? 'unclear'].label}`)
  return (
    <span role="img" aria-label={`W.A.S.H. ${words.join(', ')}`} title={words.join('\n')} className="inline-flex items-center gap-0.5">
      {WASH_STEPS.map((s) => (
        <span key={s.key} className={cn('inline-flex size-5 items-center justify-center rounded border text-[11px] font-bold', MARK[g[s.key] ?? 'unclear'])}>{s.letter}</span>
      ))}
    </span>
  )
}

function washNote(g: MsaPitchGrade | null): string | null {
  if (!g) return null
  if (g.status === 'queued') return 'W.A.S.H. grading…'
  if (g.status === 'failed') return 'W.A.S.H.: could not grade'
  if (!g.gradeable) return g.not_gradeable === 'member' ? 'W.A.S.H.: member, not graded' : 'W.A.S.H.: too little recorded'
  return null
}

function WashPanel({ g }: { g: MsaPitchGrade }) {
  if (g.status !== 'graded' || !g.gradeable) {
    const why = g.status === 'queued' ? 'Being graded against W.A.S.H. now; check back within the hour.'
      : g.status === 'failed' ? "This conversation couldn't be graded against W.A.S.H."
      : g.not_gradeable === 'member' ? "Not graded against W.A.S.H.: the customer is already a member or renewing their own membership, so the pitch doesn't apply."
      : 'Not graded against W.A.S.H.: too little of the conversation was recorded to judge.'
    return <p className="mb-3 text-sm text-ink-subtle">{why}</p>
  }
  return (
    <div className="mb-3 rounded-lg border border-border bg-content/40 p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">W.A.S.H. check</span>
        {g.customer && CUSTOMER[g.customer] && <span className="text-xs text-ink-subtle">{CUSTOMER[g.customer]}</span>}
      </div>
      <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
        {WASH_STEPS.map((s) => {
          const st = g[s.key] ?? 'unclear'
          const quote = g.quotes?.[s.key]
          return (
            <div key={s.key} className="flex gap-2 text-sm">
              <dt className="w-16 shrink-0 pt-0.5 font-medium text-ink">{s.label}</dt>
              <dd className="min-w-0">
                <Badge tone={WASH_STATE[st].tone}>{WASH_STATE[st].label}</Badge>
                {quote && <q className="mt-0.5 block italic text-ink-muted">{quote}</q>}
              </dd>
            </div>
          )
        })}
      </dl>
      {g.hook_points.length > 0 && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-ink-muted">The Hook included:</span>
          {g.hook_points.map((p) => <span key={p} className="rounded-full border border-border px-2 py-0.5 text-ink-muted">{hookPointLabel(p)}</span>)}
        </div>
      )}
      {g.note && <p className="mt-2.5 text-sm text-ink"><span className="font-medium">Coaching: </span>{g.note}</p>}
      <p className="mt-2 text-xs text-ink-subtle">Graded by Claude from the transcript. A noisy recording can mislead it; the lines are below.</p>
    </div>
  )
}

const when = (s: string) =>
  new Date(s).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
// FlexWash labels speakers spk_0, spk_1, ... in the order they first talk.
const speakerName = (label: string) => { const n = Number(label.replace(/\D/g, '')); return Number.isFinite(n) ? `Speaker ${n + 1}` : label }

function highlight(text: string, term: string): ReactNode {
  const q = term.trim()
  if (!q) return text
  const parts = text.split(new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'ig'))
  return parts.map((p, i) => (i % 2 ? <mark key={i} className="rounded bg-warn-soft px-0.5 text-ink">{p}</mark> : p))
}

export function TranscriptRow({ r, search }: { r: MsaRecording; search: string }) {
  const [open, setOpen] = useState(false)
  const preview = (r.transcript ?? '').trim()
  const otherTopics = (r.topics ?? []).filter((t) => t !== 'membership')
  const graded = r.pitch?.status === 'graded' && r.pitch.gradeable ? r.pitch : null
  const pitchNote = washNote(r.pitch)
  return (
    <li className="rounded-xl border border-border bg-card">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="block w-full p-3 text-left sm:p-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="font-medium text-ink">{when(r.local_at)}</span>
          <Badge>{siteLabel(r.site_number)}</Badge>
          <span className="text-ink">{r.employee_name ?? 'No employee'}</span>
          {r.customer_name && <span className="text-ink-subtle">Customer: {r.customer_name}</span>}
          <span className="ml-auto flex items-center gap-2">
            <span className="tabular-nums text-ink">{currency(r.total_cents / 100)}</span>
            <ChevronDown className={cn('size-4 text-ink-subtle transition', open && 'rotate-180')} />
          </span>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
          {graded && <WashMarks g={graded} />}
          {pitchNote && <span className="text-ink-subtle">{pitchNote}</span>}
          <Badge tone={r.kind === 'membership_sale' ? 'ok' : 'neutral'}>
            {KIND_ONE[r.kind]}{r.kind === 'membership_sale' && r.plan_tier ? `: ${r.plan_tier}` : ''}
          </Badge>
          {r.pitched && <Badge tone="accent">Membership mentioned</Badge>}
          {otherTopics.map((t) => <span key={t} className="rounded-full border border-border px-2 py-0.5 text-ink-muted">{topicLabel(t)}</span>)}
          {r.purchased.length > 0 && <span className="text-ink-subtle">{r.purchased.join(', ')}</span>}
        </div>
        <p className={cn('mt-2 text-sm', preview ? 'line-clamp-2 text-ink-muted' : 'italic text-ink-subtle')}>
          {preview ? highlight(preview, search) : r.transcript == null ? 'Not transcribed yet' : 'Nothing was picked up on this recording'}
        </p>
      </button>
      {open && (
        <div className="border-t border-border p-3 sm:p-4">
          {r.pitch && <WashPanel g={r.pitch} />}
          {r.audio_url && <audio controls preload="none" src={r.audio_url} className="mb-3 w-full" />}
          {r.segments?.length ? (
            <ol className="flex flex-col gap-1.5">
              {r.segments.map((g, i) => {
                const second = g.speakerLabel.endsWith('1')
                return (
                  <li key={i} className="flex gap-3 text-sm">
                    <span className={cn('w-20 shrink-0 pt-0.5 text-xs font-semibold', second ? 'text-accent' : 'text-ink-muted')}>{speakerName(g.speakerLabel)}</span>
                    <span className="text-ink">{highlight(g.transcript, search)}</span>
                  </li>
                )
              })}
            </ol>
          ) : (
            <p className="text-sm text-ink-subtle">No transcript lines.</p>
          )}
          <p className="mt-3 text-xs text-ink-subtle">{int(r.word_count ?? 0)} words. Speakers are numbered by FlexWash in the order they first talk; it doesn&apos;t say which one is the MSA.</p>
        </div>
      )}
    </li>
  )
}

export function TranscriptList({ base, controls, onControls }: {
  base: Omit<TranscriptQuery, 'kind' | 'topic' | 'pitched' | 'wash' | 'search'>
  controls: ListControls
  onControls: (c: Partial<ListControls>) => void
}) {
  const [page, setPage] = useState(0)
  const [rows, setRows] = useState<MsaRecording[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [typed, setTyped] = useState(controls.search)
  const topRef = useRef<HTMLDivElement>(null)

  // Search waits for a pause in typing.
  useEffect(() => { setTyped(controls.search) }, [controls.search])
  useEffect(() => {
    if (typed === controls.search) return
    const t = setTimeout(() => onControls({ search: typed }), 400)
    return () => clearTimeout(t)
  }, [typed, controls.search, onControls])

  const query = useMemo<TranscriptQuery>(() => ({
    ...base,
    kind: controls.kind || null,
    topic: controls.topic || null,
    pitched: controls.pitched === '' ? null : controls.pitched === 'yes',
    wash: controls.wash || null,
    search: controls.search,
  }), [base, controls])
  const queryKey = JSON.stringify(query)
  useEffect(() => { setPage(0) }, [queryKey])

  useEffect(() => {
    let live = true
    setLoading(true)
    setError(null)
    fetchMsaTranscripts(query, page, PAGE_SIZE)
      .then((r) => { if (live) { setRows(r.rows); setTotal(r.total); setLoading(false) } })
      .catch((e) => { if (live) { setError(e instanceof Error ? e.message : String(e)); setLoading(false) } })
    return () => { live = false }
    // queryKey stands in for query, which is rebuilt on every render of the parent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryKey, page])

  const from = total ? page * PAGE_SIZE + 1 : 0
  const to = Math.min(total, (page + 1) * PAGE_SIZE)
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <div ref={topRef} className="flex scroll-mt-4 flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor="mt-kind" className="text-xs font-medium text-ink-muted">Order type</label>
          <Select id="mt-kind" value={controls.kind} onChange={(e) => onControls({ kind: e.target.value as ListControls['kind'] })} className="h-9 w-56">
            <option value="">All recorded orders</option>
            <option value="opps">Opportunities (paying + sold)</option>
            {KIND_ORDER.map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="mt-pitch" className="text-xs font-medium text-ink-muted">Membership mentioned</label>
          <Select id="mt-pitch" value={controls.pitched} onChange={(e) => onControls({ pitched: e.target.value as ListControls['pitched'] })} className="h-9 w-40">
            <option value="">Either</option>
            <option value="yes">Yes</option>
            <option value="no">No</option>
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="mt-topic" className="text-xs font-medium text-ink-muted">Topic</label>
          <Select id="mt-topic" value={controls.topic} onChange={(e) => onControls({ topic: e.target.value })} className="h-9 w-48">
            <option value="">Any topic</option>
            {TOPICS.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="mt-wash" className="text-xs font-medium text-ink-muted">W.A.S.H.</label>
          <Select id="mt-wash" value={controls.wash} onChange={(e) => onControls({ wash: e.target.value as ListControls['wash'] })} className="h-9 w-48">
            <option value="">Any</option>
            {WASH_FILTERS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
          </Select>
        </div>
        <div className="flex min-w-[14rem] flex-1 flex-col gap-1">
          <label htmlFor="mt-search" className="text-xs font-medium text-ink-muted">Search transcripts</label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-subtle" />
            <Input id="mt-search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="A word or phrase, e.g. cancel anytime" className="h-9 pl-8" />
          </div>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger-soft px-4 py-3 text-sm text-danger">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <div><p className="font-medium">Could not load transcripts.</p><p className="mt-0.5 text-danger/80">{error}</p></div>
        </div>
      )}

      <div className="flex items-center justify-between text-xs text-ink-muted">
        <span>{loading ? 'Loading…' : total ? `${int(from)}–${int(to)} of ${int(total)} recorded orders, newest first` : 'No recorded orders match.'}</span>
        {pages > 1 && (
          <span className="flex items-center gap-1">
            <Button variant="secondary" size="sm" disabled={page === 0 || loading} onClick={() => setPage((p) => p - 1)} aria-label="Previous page"><ChevronLeft className="size-4" /></Button>
            <span className="px-1 tabular-nums">Page {page + 1} of {int(pages)}</span>
            <Button variant="secondary" size="sm" disabled={page + 1 >= pages || loading} onClick={() => setPage((p) => p + 1)} aria-label="Next page"><ChevronRight className="size-4" /></Button>
          </span>
        )}
      </div>

      <ul className={cn('flex flex-col gap-2', loading && 'opacity-60')}>
        {rows.map((r) => <TranscriptRow key={r.id} r={r} search={controls.search} />)}
      </ul>

      {pages > 1 && !loading && (
        <div className="flex justify-center gap-2">
          <Button variant="secondary" size="sm" disabled={page === 0} onClick={() => { setPage((p) => p - 1); topRef.current?.scrollIntoView({ block: 'start' }) }}>Newer</Button>
          <Button variant="secondary" size="sm" disabled={page + 1 >= pages} onClick={() => { setPage((p) => p + 1); topRef.current?.scrollIntoView({ block: 'start' }) }}>Older</Button>
        </div>
      )}
    </div>
  )
}
