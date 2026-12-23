import { useState } from 'react'
import { AlertTriangle, Info } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Field } from '@/components/forms/Field'
import { cn } from '@/lib/utils'
import type { BonusDepartment, BonusMark, BonusMonth, BonusRequirement, MarkInput, MarkResult, Severity } from '@/lib/queries/bonusNew'
import { markKey, type Board, type Finding, type Site } from './logic'
import { centralDay, type Estimate } from './pay'
import { PayBreakdown } from './PayBreakdown'

export type OnMark = (requirementId: string, locationId: string, m: MarkInput) => Promise<void>

// One GM's month: what the bonus comes to so far, every requirement, and the exceptions.
export function GmPanel({ site, month, monthLabel, departments, board, pay, onMark, onClose }: {
  site: Site
  month: BonusMonth
  monthLabel: string
  departments: BonusDepartment[]
  board: Board
  pay: Estimate | null // null when only one department is open
  onMark: OnMark
  onClose: () => void
}) {
  const verifier = board.verifiers.get(site.id)
  const by = verifier?.name ? `Regional Manager: ${verifier.name}` : 'No Regional Manager for this site'
  return (
    <Modal open onClose={onClose} size="lg" title={`${site.name} · ${site.gm ?? 'No GM named'}`} description={`${monthLabel} · ${by}`}>
      <div className="space-y-6">
        {pay && <PayBreakdown pay={pay} month={month} site={site} />}
        {departments.map((d) => {
          const other = board.otherReports(site, d)
          return (
            <section key={d.id}>
              <h3 className="text-sm font-semibold text-ink">{d.name}</h3>
              {d.guidance && <p className="mt-0.5 text-xs text-ink-muted">{d.guidance}</p>}
              {other.length > 0 && (
                <div className="mt-2 rounded-md bg-content px-3 py-2">
                  <p className="text-xs font-medium text-ink">Also reported this month</p>
                  <Findings items={other} />
                </div>
              )}
              <ul className="mt-2 divide-y divide-border rounded-md border border-border">
                {board.reqsOf(d.id).map((r) => {
                  const mark = board.marks.get(markKey(r.id, site.id))
                  return (
                    <RequirementRow
                      key={`${r.id}|${mark ? JSON.stringify(mark) : ''}`}
                      r={r}
                      mark={mark}
                      canMark={verifier?.can_verify ?? false}
                      waitsOnMaintenance={d.key === 'maintenance'}
                      findings={board.findings(site, d, r)}
                      onMark={(m) => onMark(r.id, site.id, m)}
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

const SEVERITY: { key: Severity; label: string; hint: string }[] = [
  { key: 'routine', label: 'Routine', hint: 'A late receipt or something they can correct' },
  { key: 'serious', label: 'Serious', hint: 'Repeated failures, or safety procedures not enforced' },
  { key: 'disqualify', label: 'Disqualifies', hint: 'Substantiated fraud or intentional manipulation. The whole month is lost.' },
]
const MARKED: Record<MarkResult, { label: string; tone: 'danger' | 'neutral' | 'ok' }> = {
  not_met: { label: 'Not met', tone: 'danger' },
  excused: { label: 'Excused', tone: 'neutral' },
  ok: { label: 'Looked at, fine', tone: 'ok' },
}
const AREA = 'w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-accent'

function RequirementRow({ r, mark, canMark, waitsOnMaintenance, findings, onMark }: {
  r: BonusRequirement
  mark: BonusMark | undefined
  canMark: boolean
  waitsOnMaintenance: boolean
  findings: Finding[]
  onMark: (m: MarkInput) => Promise<void>
}) {
  const [picking, setPicking] = useState<'not_met' | 'excused' | null>(null)
  const [note, setNote] = useState(mark?.note ?? '')
  const [severity, setSeverity] = useState<Severity>(mark?.severity ?? 'routine')
  const [fix, setFix] = useState(mark?.fix ?? '')
  const [fixedOn, setFixedOn] = useState(mark?.fixed_on ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const flagged = !mark && findings.some((f) => f.flag)

  const save = async (result: MarkResult | null) => {
    setBusy(true)
    setError(null)
    try {
      await onMark(result === 'not_met' ? { result, note, severity, fix, fixedOn: fixedOn || null } : { result, note: result === 'excused' ? note : '' })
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
          <Badge tone={MARKED[mark.result].tone} className="shrink-0">
            {mark.severity === 'serious' ? 'Not met, serious' : mark.severity === 'disqualify' ? 'Disqualifies' : MARKED[mark.result].label}
          </Badge>
        ) : flagged ? <Badge tone="warn" className="shrink-0">To review</Badge> : null}
      </div>
      <Findings items={findings} />
      {mark && (
        <div className="mt-1.5 space-y-0.5 text-xs text-ink">
          <p>{mark.note} <span className="text-ink-muted">({mark.marked_by_name}, {format(parseISO(centralDay(mark.marked_at)), 'MMM d')})</span></p>
          {mark.fix && <p><span className="text-ink-muted">To fix:</span> {mark.fix}</p>}
          {mark.fixed_on && <p className="text-ok">Fixed {format(parseISO(mark.fixed_on), 'MMM d')}</p>}
        </div>
      )}
      {canMark && !picking && (
        <div className="mt-2 flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => setPicking('not_met')}>{mark?.result === 'not_met' ? 'Update' : 'Not met'}</Button>
          {mark?.result !== 'excused' && <Button size="sm" variant="secondary" onClick={() => setPicking('excused')}>Excused or doesn't apply</Button>}
          {flagged && <Button size="sm" variant="secondary" disabled={busy} onClick={() => void save('ok')}>Looked at, fine</Button>}
          {mark && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void save(null)}>Clear</Button>}
        </div>
      )}
      {picking && (
        <div className="mt-3 space-y-3 rounded-md bg-content p-3">
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            maxLength={1000}
            autoFocus
            aria-label="Reason"
            placeholder={picking === 'not_met' ? 'What was missed?' : waitsOnMaintenance ? 'Reported and waiting on Maintenance? Say when it was reported.' : 'Why is it excused, and who approved it?'}
            className={AREA}
          />
          {picking === 'not_met' && (
            <>
              <fieldset className="space-y-1.5">
                <legend className="text-sm font-medium text-ink">How serious is it?</legend>
                {SEVERITY.map((s) => (
                  <label key={s.key} className="flex items-start gap-2 text-sm text-ink">
                    <input type="radio" className="mt-0.5 size-4" checked={severity === s.key} onChange={() => setSeverity(s.key)} />
                    <span>{s.label} <span className="block text-xs text-ink-muted">{s.hint}</span></span>
                  </label>
                ))}
              </fieldset>
              <Field label="What has to happen to fix it">
                {(id) => <Input id={id} value={fix} maxLength={500} onChange={(e) => setFix(e.target.value)} />}
              </Field>
              <Field label="Fixed on" hint="Leave blank until it's fixed.">
                {(id) => <Input id={id} type="date" value={fixedOn} onChange={(e) => setFixedOn(e.target.value)} />}
              </Field>
            </>
          )}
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
