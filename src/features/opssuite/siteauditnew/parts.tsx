import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { useAuth } from '@/lib/auth'
import { siteAuditPhotos } from '@/lib/queries/opsSuite'
import { BONUS_NEW_EMAILS } from '../bonusnew/access'
import {
  fmtPercent,
  fmtPoints,
  fmtScore,
  gradeTone,
  officialText,
  resultDetail,
  sectionNote,
  type AuditForm,
  type AuditResult,
  type Rating,
  type SectionResult,
  type Tone,
} from './form'

const TONE_TEXT: Record<Tone, string> = { ok: 'text-ok', warn: 'text-warn', danger: 'text-danger' }
const TONE_BOX: Record<Tone, string> = {
  ok: 'border-ok/40 bg-ok-soft',
  warn: 'border-warn/40 bg-warn-soft',
  danger: 'border-danger/40 bg-danger-soft',
}
const TONE_PILL: Record<Tone, string> = {
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  danger: 'bg-danger-soft text-danger',
}

export function GradePill({ grade, safetyFailed }: { grade: string | null; safetyFailed?: boolean | null }) {
  if (!grade) return <span className="text-ink-subtle">—</span>
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-sm font-bold', TONE_PILL[gradeTone(grade, safetyFailed)])}>
      {grade}
      {safetyFailed && <span className="text-[11px] font-semibold uppercase tracking-wide">Safety</span>}
    </span>
  )
}

export function SectionChip({ r, form }: { r: SectionResult; form: AuditForm }) {
  const { text, tone } = sectionNote(r, form)
  return (
    <span className={cn('shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold', tone === 'muted' ? 'bg-content text-ink-muted' : TONE_PILL[tone])}>
      {text}
    </span>
  )
}

const RATING_PILL: Record<Rating, { label: string; tone: Tone }> = {
  pass: { label: 'Pass', tone: 'ok' },
  warn: { label: 'Needs attention', tone: 'warn' },
  fail: { label: 'Fail', tone: 'danger' },
}

export function RatingPill({ value }: { value: Rating | null }) {
  if (!value) return <span className="shrink-0 rounded-md bg-content px-2 py-0.5 text-xs font-semibold text-ink-muted">Not rated</span>
  const p = RATING_PILL[value]
  return <span className={cn('shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold', TONE_PILL[p.tone])}>{p.label}</span>
}

// An audit taken before the grading changed on 2026-12-28.
export function OldGradingPill() {
  return <span className="inline-flex shrink-0 items-center rounded-md bg-warn-soft px-2 py-0.5 text-xs font-semibold text-warn">Old grading system</span>
}

// Official audits count toward the GM bonus; unofficial ones don't.
export function OfficialPill({ official }: { official: boolean | null }) {
  if (official == null) return null
  return (
    <span className={cn('inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-xs font-semibold', official ? 'bg-accent-soft text-accent' : 'bg-ink/10 text-ink-muted')}>
      {officialText(official)}
    </span>
  )
}

// Where a submitted audit is in its follow-up: waiting on the Regional Manager to
// acknowledge it (Needs attention), or Complete.
export function ReviewPill({ status }: { status: string | null }) {
  const cls = 'inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-xs font-semibold'
  if (status === 'needs_attention') return <span className={cn(cls, TONE_PILL.danger)}>Needs attention</span>
  if (status === 'complete') return <span className={cn(cls, TONE_PILL.ok)}>Complete</span>
  return <span className="text-ink-subtle">—</span>
}

// A text box that grows with what's typed.
export function GrowTextarea({ value, onChange, label, placeholder, className, minPx = 64 }: {
  value: string
  onChange: (v: string) => void
  label: string
  placeholder?: string
  className?: string
  minPx?: number
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.max(minPx, el.scrollHeight + 2) + 'px'
  }, [value, minPx])
  return (
    <textarea
      ref={ref}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={label}
      rows={2}
      className={cn(
        'min-h-16 resize-none rounded-md border border-border bg-card px-3 py-2 text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-accent',
        className,
      )}
    />
  )
}

// An item's photos as thumbnails that open the full picture.
export function AuditPhotos({ paths, small }: { paths: string[]; small?: boolean }) {
  const [urls, setUrls] = useState<Record<string, string>>({})
  const key = paths.join('|')
  useEffect(() => {
    let alive = true
    for (const p of paths) siteAuditPhotos.signedUrl(p).then((u) => { if (alive && u) setUrls((prev) => ({ ...prev, [p]: u })) })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  const box = small ? 'size-14' : 'size-20'
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {paths.map((p) =>
        urls[p] ? (
          <a key={p} href={urls[p]} target="_blank" rel="noreferrer" className={cn('block overflow-hidden rounded-md border border-border', box)}>
            <img src={urls[p]} alt="Audit photo" className="size-full object-cover" />
          </a>
        ) : (
          <div key={p} className={cn('animate-pulse rounded-md border border-border bg-content', box)} />
        ),
      )}
    </div>
  )
}

// What the audit is worth to the site's GM. Only for people who can see Bonus NEW, until the
// new bonus program is announced.
function BonusLine({ result, official }: { result: AuditResult; official?: boolean | null }) {
  const { profile } = useAuth()
  const rule = result.form.bonus
  if (!rule || result.bonus == null || !BONUS_NEW_EMAILS.includes((profile?.email ?? '').toLowerCase())) return null
  if (official === false) return <p className="mt-1 text-sm font-medium text-ink">Unofficial: doesn't count toward the bonus.</p>
  const usd = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: Number.isInteger(n) ? 0 : 2 })
  return (
    <p className="mt-1 text-sm font-medium text-ink">
      Audit bonus: {usd(result.bonus)} of {usd(rule.max)}
      {result.bonus === 0 && !result.safetyFailed && `, because the score is under ${fmtPercent(rule.passing)}`}
    </p>
  )
}

// The audit's result: the grade (or FAILED on Safety), the points, and which
// sections failed. While items are still unrated it shows the score so far.
export function ResultBox({ result, className, official }: { result: AuditResult; className?: string; official?: boolean | null }) {
  const { form } = result
  const score = form.itemPoints == null
    ? <>{fmtScore(result.points, form).replace(' / 100', '')} <span className="text-base font-medium text-ink-muted">/ 100</span></>
    : fmtScore(result.points, form)
  if (result.safetyFailed) {
    return (
      <div className={cn('rounded-md border px-4 py-3', TONE_BOX.danger, className)}>
        <p className="text-2xl font-bold tracking-tight text-danger">FAILED</p>
        <p className="mt-0.5 text-sm font-medium text-ink">A Safety item failed, so the whole audit fails.</p>
        <p className="mt-1 text-sm text-ink-muted">
          {form.itemPoints == null
            ? resultDetail(result).replace(' passed.', ` passed (${fmtPoints(result.points)} points).`)
            : `Operational score: ${fmtScore(result.points, form)}. ${resultDetail(result)}`}
        </p>
        <BonusLine result={result} official={official} />
      </div>
    )
  }
  if (!result.grade) {
    return (
      <div className={cn('rounded-md border border-border bg-card px-4 py-3', className)}>
        <p className="text-sm font-medium text-ink-muted">Score so far</p>
        <p className="text-2xl font-bold tracking-tight text-ink">
          {score}
        </p>
        <p className="mt-0.5 text-sm text-ink-muted">
          {result.rated} of {result.total} items rated. The grade shows once every item is rated.
        </p>
      </div>
    )
  }
  const tone = gradeTone(result.grade)
  return (
    <div className={cn('flex items-center gap-4 rounded-md border px-4 py-3', TONE_BOX[tone], className)}>
      <p className={cn('text-5xl font-bold leading-none tracking-tight', TONE_TEXT[tone])}>{result.grade}</p>
      <div className="min-w-0">
        <p className="text-2xl font-bold tracking-tight text-ink">
          {score}
        </p>
        <p className="text-sm text-ink-muted">{resultDetail(result)}</p>
        <BonusLine result={result} official={official} />
      </div>
    </div>
  )
}
