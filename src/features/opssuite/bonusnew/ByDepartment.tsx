import { useState } from 'react'
import { AlertTriangle, ChevronRight, Lock, LockOpen } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { cn } from '@/lib/utils'
import type { BonusDepartment } from '@/lib/queries/bonusNew'
import type { Board, Site } from './logic'
import { signers } from './signers'

// One department's month: mark the exceptions, then sign off everyone else.
export function ByDepartment({ departments, sites, board, monthLabel, monthOver, selected, onSelect, onOpen, onSignOff }: {
  departments: BonusDepartment[]
  sites: Site[]
  board: Board
  monthLabel: string
  monthOver: boolean
  selected: string
  onSelect: (id: string) => void
  onOpen: (siteId: string, departmentId: string) => void
  onSignOff: (departmentId: string, signed: boolean) => Promise<void>
}) {
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const d = departments.find((x) => x.id === selected) ?? departments[0]
  if (!d) return null

  const reqs = board.reqsOf(d.id)
  const rows = sites.map((site) => ({ site, s: board.deptStatus(site, d) }))
  const missed = rows.filter((r) => r.s.missed > 0)
  const unlooked = rows.filter((r) => r.s.flags > 0)

  const run = async (signed: boolean) => {
    setBusy(true)
    setError(null)
    try {
      await onSignOff(d.id, signed)
      setConfirm(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not save.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Department">
        {departments.map((x) => (
          <button
            key={x.id}
            type="button"
            role="tab"
            aria-selected={x.id === d.id}
            onClick={() => { onSelect(x.id); setError(null) }}
            className={cn(
              'inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm',
              x.id === d.id ? 'border-accent bg-accent-soft font-medium text-accent' : 'border-border bg-card text-ink hover:bg-content',
            )}
          >
            {x.name} {x.signed_at && <Lock className="size-3" aria-label="Signed off" />}
          </button>
        ))}
      </div>

      <div className="rounded-md border border-border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-ink">{d.name}</h2>
            <p className="mt-0.5 text-sm text-ink-muted">
              {d.signed_at
                ? `Signed off by ${d.signed_by_name} on ${format(parseISO(d.signed_at), 'MMMM d')}. Everyone not marked below met the requirements.`
                : `Signs off: ${signers(d)}. Mark only the exceptions; signing off counts everyone else as met.`}
            </p>
          </div>
          {d.can_review && (d.signed_at ? (
            <Button variant="secondary" disabled={busy} onClick={() => void run(false)}><LockOpen className="size-4" /> Reopen</Button>
          ) : (
            <div className="text-right">
              <Button disabled={busy || !monthOver || reqs.length === 0} onClick={() => setConfirm(true)}>Sign off {monthLabel}</Button>
              {!monthOver && <p className="mt-1 text-xs text-ink-muted">Opens when the month is over</p>}
            </div>
          ))}
        </div>
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-ink">
          {reqs.map((r) => <li key={r.id}>{r.text}</li>)}
        </ol>
        {error && !confirm && <p className="mt-3 text-sm text-danger">{error}</p>}
      </div>

      <ul className="divide-y divide-border rounded-md border border-border bg-card">
        {rows.map(({ site, s }) => (
          <li key={site.id}>
            <button type="button" onClick={() => onOpen(site.id, d.id)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-content">
              <span className="w-20 shrink-0 text-sm font-medium text-ink">{site.name}</span>
              <span className="min-w-0 flex-1 truncate text-sm text-ink-muted">{site.gm ?? 'No GM named'}</span>
              {s.flags > 0 && !d.signed_at && (
                <span className="inline-flex shrink-0 items-center gap-1 text-xs text-warn"><AlertTriangle className="size-3.5" /> {s.flags} to look at</span>
              )}
              {s.excused > 0 && <Badge className="shrink-0">{s.excused} excused</Badge>}
              {s.missed > 0 ? <Badge tone="danger" className="shrink-0">{s.missed} not met</Badge> : s.state === 'met' ? <Badge tone="ok" className="shrink-0">Met</Badge> : null}
              <ChevronRight className="size-4 shrink-0 text-ink-subtle" />
            </button>
          </li>
        ))}
      </ul>

      <Modal open={confirm} onClose={() => setConfirm(false)} title={`Sign off ${d.name} for ${monthLabel}?`} size="md">
        <div className="space-y-3 text-sm text-ink">
          <p>
            {missed.length === 0
              ? 'No one is marked as missing a requirement, so every GM will count as meeting this department\'s list.'
              : `${missed.map((r) => r.site.name).join(', ')} ${missed.length === 1 ? 'is' : 'are'} marked with something not met. Every other GM will count as meeting this department's list.`}
          </p>
          {unlooked.length > 0 && (
            <p className="rounded-md bg-warn-soft px-3 py-2 text-warn">
              Operator has something on record you haven't marked at {unlooked.map((r) => r.site.name).join(', ')}.
            </p>
          )}
          {error && <p className="text-danger">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirm(false)}>Cancel</Button>
            <Button disabled={busy} onClick={() => void run(true)}>Sign off</Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
