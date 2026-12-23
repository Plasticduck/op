import { useState } from 'react'
import { AlertTriangle, Check, Info, Lock } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { cn } from '@/lib/utils'
import type { BonusDepartment, BonusMark, BonusRequirement, MarkResult } from '@/lib/queries/bonusNew'
import { markKey, type Board, type Finding, type Site } from './logic'

export type OnMark = (requirementId: string, locationId: string, result: MarkResult | null, note: string) => Promise<void>

// One GM's month: every requirement, what Operator has on record, and the exceptions.
export function GmPanel({ site, monthLabel, departments, board, onMark, onClose }: {
  site: Site
  monthLabel: string
  departments: BonusDepartment[]
  board: Board
  onMark: OnMark
  onClose: () => void
}) {
  return (
    <Modal open onClose={onClose} size="lg" title={`${site.name} · ${site.gm ?? 'No GM named'}`} description={`Minimum requirements for ${monthLabel}`}>
      <div className="space-y-6">
        {departments.map((d) => {
          const other = board.otherReports(site, d)
          return (
            <section key={d.id}>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-ink">{d.name}</h3>
                {d.signed_at ? (
                  <span className="inline-flex items-center gap-1 text-xs text-ink-muted">
                    <Lock className="size-3" /> Signed off by {d.signed_by_name}, {format(parseISO(d.signed_at), 'MMM d')}
                  </span>
                ) : (
                  <span className="text-xs text-ink-muted">Not signed off yet</span>
                )}
              </div>
              {other.length > 0 && (
                <div className="mb-2 rounded-md bg-content px-3 py-2">
                  <p className="text-xs font-medium text-ink">Also reported this month</p>
                  <Findings items={other} />
                </div>
              )}
              <ul className="divide-y divide-border rounded-md border border-border">
                {board.reqsOf(d.id).map((r) => {
                  const mark = board.marks.get(markKey(r.id, site.id))
                  return (
                    <RequirementRow
                      key={`${r.id}|${mark?.marked_at ?? ''}`}
                      r={r}
                      mark={mark}
                      signed={!!d.signed_at}
                      canMark={d.can_review && !d.signed_at}
                      findings={board.findings(site, d, r)}
                      onMark={(result, note) => onMark(r.id, site.id, result, note)}
                    />
                  )
                })}
              </ul>
            </section>
          )
        })}
      </div>
    </Modal>
  )
}

function Findings({ items }: { items: Finding[] }) {
  if (!items.length) return null
  return (
    <ul className="mt-1 space-y-0.5">
      {items.map((f, i) => (
        <li key={i} className={cn('flex items-start gap-1.5 text-xs', f.flag ? 'text-warn' : 'text-ink-muted')}>
          {f.flag ? <AlertTriangle className="mt-0.5 size-3 shrink-0" /> : <Info className="mt-0.5 size-3 shrink-0" />}
          {f.text}
        </li>
      ))}
    </ul>
  )
}

function RequirementRow({ r, mark, signed, canMark, findings, onMark }: {
  r: BonusRequirement
  mark: BonusMark | undefined
  signed: boolean
  canMark: boolean
  findings: Finding[]
  onMark: (result: MarkResult | null, note: string) => Promise<void>
}) {
  const [picking, setPicking] = useState<MarkResult | null>(null)
  const [note, setNote] = useState(mark?.note ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = async (result: MarkResult | null) => {
    setBusy(true)
    setError(null)
    try {
      await onMark(result, note)
      setPicking(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not save.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className="px-3 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-ink">{r.text}</p>
          {r.detail && <p className="mt-0.5 text-xs text-ink-muted">{r.detail}</p>}
        </div>
        {mark ? (
          <Badge tone={mark.result === 'not_met' ? 'danger' : 'neutral'} className="shrink-0">{mark.result === 'not_met' ? 'Not met' : 'Excused'}</Badge>
        ) : signed ? (
          <Badge tone="ok" className="shrink-0"><Check className="size-3" /> Met</Badge>
        ) : (
          <span className="shrink-0 text-xs text-ink-subtle">Not marked</span>
        )}
      </div>
      <Findings items={findings} />
      {mark && (
        <p className="mt-1.5 text-xs text-ink">
          {mark.note} <span className="text-ink-muted">({mark.marked_by_name}, {format(parseISO(mark.marked_at), 'MMM d')})</span>
        </p>
      )}
      {canMark && !picking && (
        <div className="mt-2 flex flex-wrap gap-2">
          {mark?.result !== 'not_met' && <Button size="sm" variant="secondary" onClick={() => setPicking('not_met')}>Not met</Button>}
          {mark?.result !== 'excused' && <Button size="sm" variant="secondary" onClick={() => setPicking('excused')}>Excused or doesn't apply</Button>}
          {mark && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void save(null)}>Clear</Button>}
        </div>
      )}
      {picking && (
        <div className="mt-2 space-y-2">
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            maxLength={1000}
            autoFocus
            aria-label="Reason"
            placeholder={picking === 'not_met' ? 'What was missed?' : 'Why is it excused, and who approved it?'}
            className="w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-accent"
          />
          <div className="flex gap-2">
            <Button size="sm" disabled={busy || !note.trim()} onClick={() => void save(picking)}>
              {picking === 'not_met' ? 'Mark not met' : 'Mark excused'}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setPicking(null)}>Cancel</Button>
          </div>
        </div>
      )}
      {error && <p className="mt-2 text-xs text-danger">{error}</p>}
    </li>
  )
}
