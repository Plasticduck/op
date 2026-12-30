import { useState, type ReactNode } from 'react'
import { Pencil, Plus } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import type { Risk, Target } from '@/lib/queries/acquisitions'
import { cn } from '@/lib/utils'
import { RowEditor, type Field } from './RowEditor'

// The scorecard and the risks, in the playbook and in each acquisition. A row is edited in a
// dialog; the whole list is saved at once.

const LEVELS = [['high', 'High'], ['medium', 'Medium'], ['low', 'Low']] as const
const STATUSES = [['watching', 'Watching'], ['happening', 'Happening'], ['closed', 'Closed']] as const
const name = (list: readonly (readonly [string, string])[], key: string) => list.find(([k]) => k === key)?.[1] ?? key

const TARGET_FIELDS: Field[] = [
  { key: 'metric', label: 'What we measure', required: true },
  { key: 'often', label: 'How often' },
  { key: 'target90', label: 'Day 90 target' },
  { key: 'target180', label: 'Day 180 target' },
]
const RESULT_FIELDS: Field[] = [{ key: 'baseline', label: 'Baseline' }, { key: 'day90', label: 'Day 90 result' }, { key: 'day180', label: 'Day 180 result' }]
const RISK_FIELDS: Field[] = [
  { key: 'risk', label: 'Risk', required: true },
  { key: 'level', label: 'How serious', options: LEVELS },
  { key: 'plan', label: 'What we do about it', long: true },
  { key: 'owner', label: 'Who watches it' },
]
const TRACK_FIELDS: Field[] = [{ key: 'status', label: 'Status', options: STATUSES }, { key: 'note', label: 'Notes', long: true }]
const NEW_TARGET: Target = { metric: '', often: '', target90: '', target180: '', baseline: '', day90: '', day180: '' }
const NEW_RISK: Risk = { risk: '', level: 'medium', plan: '', owner: '', status: 'watching', note: '' }

function EditableTable<T extends Record<string, string>>({ rows, head, cells, fields, blank, thing, canEdit, onSave }: {
  rows: T[]; head: string[]; cells: (r: T) => ReactNode[]; fields: Field[]; blank: T; thing: string; canEdit: boolean; onSave: (rows: T[]) => Promise<void>
}) {
  const [open, setOpen] = useState<number | null>(null) // rows.length is a new one
  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto rounded-md border border-border bg-card">
        <table className="w-full min-w-3xl text-sm">
          <thead className="bg-content text-left text-xs text-ink-muted"><tr>{head.map((h) => <th key={h} className="px-4 py-2 font-medium">{h}</th>)}{canEdit && <th className="w-12"><span className="sr-only">Edit</span></th>}</tr></thead>
          <tbody className="divide-y divide-border">
            {rows.map((r, i) => (
              <tr key={i} className="align-top text-ink">
                {cells(r).map((c, j) => <td key={j} className={cn('px-4 py-3', j === 0 && 'font-medium')}>{c}</td>)}
                {canEdit && <td className="px-1 py-1.5"><Button variant="ghost" size="icon" aria-label={`Edit row ${i + 1}`} onClick={() => setOpen(i)}><Pencil className="size-4" /></Button></td>}
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={head.length + 1} className="px-4 py-6 text-center text-ink-muted">Nothing here yet.</td></tr>}
          </tbody>
        </table>
      </div>
      {canEdit && <div><Button variant="secondary" size="sm" onClick={() => setOpen(rows.length)}><Plus className="size-4" /> Add a {thing}</Button></div>}
      {open != null && (
        <RowEditor
          title={open < rows.length ? `Edit ${thing}` : `Add a ${thing}`} row={rows[open] ?? blank} fields={fields} isNew={open >= rows.length}
          onClose={() => setOpen(null)}
          onSave={async (row) => { await onSave(open < rows.length ? rows.map((r, i) => (i === open ? row : r)) : [...rows, row]); setOpen(null) }}
          onRemove={async () => { await onSave(rows.filter((_, i) => i !== open)); setOpen(null) }}
        />
      )}
    </div>
  )
}

// `results` adds what this site actually did.
export function ScorecardTable({ rows, results, canEdit, onSave }: { rows: Target[]; results?: boolean; canEdit: boolean; onSave: (rows: Target[]) => Promise<void> }) {
  const got = (v: string) => v || <span className="font-normal text-ink-subtle">Not in yet</span>
  return (
    <EditableTable rows={rows} thing="measure" blank={NEW_TARGET} canEdit={canEdit} onSave={onSave} fields={results ? [...RESULT_FIELDS, ...TARGET_FIELDS] : TARGET_FIELDS}
      head={results ? ['What we measure', 'Baseline', 'Day 90 target', 'Day 90 result', 'Day 180 target', 'Day 180 result'] : ['What we measure', 'How often', 'Day 90 target', 'Day 180 target']}
      cells={(r) => (results ? [r.metric, got(r.baseline), r.target90, got(r.day90), r.target180, got(r.day180)] : [r.metric, r.often, r.target90, r.target180])} />
  )
}

export function RisksTable({ rows, tracking, canEdit, onSave }: { rows: Risk[]; tracking?: boolean; canEdit: boolean; onSave: (rows: Risk[]) => Promise<void> }) {
  const level = (r: Risk) => <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', r.level === 'high' ? 'bg-danger-soft text-danger' : r.level === 'medium' ? 'bg-warn-soft text-warn' : 'bg-ok-soft text-ok')}>{name(LEVELS, r.level)}</span>
  const status = (r: Risk) => <><span className={r.status === 'happening' ? 'font-medium text-danger' : ''}>{name(STATUSES, r.status)}</span>{r.note && <span className="mt-1 block whitespace-pre-line text-ink-muted">{r.note}</span>}</>
  return (
    <EditableTable rows={rows} thing="risk" blank={NEW_RISK} canEdit={canEdit} onSave={onSave} fields={tracking ? [...TRACK_FIELDS, ...RISK_FIELDS] : RISK_FIELDS}
      head={['Risk', 'How serious', 'What we do about it', 'Who watches it', ...(tracking ? ['Status'] : [])]}
      cells={(r) => [r.risk, level(r), r.plan, r.owner, ...(tracking ? [status(r)] : [])]} />
  )
}
