import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { addMonths, format, parseISO } from 'date-fns'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/utils'
import type { BonusMonth, MarkResult, RequirementInput, Reviewer } from '@/lib/queries/bonusNew'
import { ByDepartment } from './ByDepartment'
import { ByGm } from './ByGm'
import { GmPanel } from './GmPanel'
import { ListEditor } from './ListEditor'
import { buildBoard, type Site } from './logic'

export type RequirementActions = {
  mark: (requirementId: string, locationId: string, result: MarkResult | null, note: string) => Promise<void>
  signOff: (departmentId: string, signed: boolean) => Promise<void>
  saveRequirement: (r: RequirementInput) => Promise<void>
  saveDepartment: (id: string, reviewers: string[], note: string, openQuestion: string) => Promise<void>
  loadPeople: () => Promise<Reviewer[]>
}

const VIEWS = [
  { key: 'gm', label: 'By GM' },
  { key: 'department', label: 'By department' },
  { key: 'list', label: 'The list' },
] as const

// The first month there is a list for.
export const FIRST_PERIOD = '2026-12-01'

// The month's minimum requirements. Takes its data and actions from the page, so it can be
// checked on its own with sample data.
export function Requirements({ month, sites, period, lastPeriod, onPeriod, actions }: {
  month: BonusMonth | null // null while it loads
  sites: Site[]
  period: string
  lastPeriod: string
  onPeriod: (p: string) => void
  actions: RequirementActions
}) {
  const [view, setView] = useState<(typeof VIEWS)[number]['key']>('gm')
  const [dept, setDept] = useState('')
  const [open, setOpen] = useState<{ siteId: string; departmentId: string | null } | null>(null)
  const board = useMemo(() => (month ? buildBoard(month) : null), [month])
  const rows = useMemo(() => (board ? sites.map(board.row) : []), [board, sites])
  const label = format(parseISO(period), 'MMMM yyyy')
  const step = (n: number) => onPeriod(format(addMonths(parseISO(period), n), 'yyyy-MM-01'))
  const openSite = open && sites.find((s) => s.id === open.siteId)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex rounded-md border border-border bg-card p-0.5" role="tablist" aria-label="View">
          {VIEWS.map((v) => (
            <button
              key={v.key}
              type="button"
              role="tab"
              aria-selected={view === v.key}
              onClick={() => setView(v.key)}
              className={cn('h-9 rounded px-3 text-sm', view === v.key ? 'bg-accent-soft font-medium text-accent' : 'text-ink-muted hover:text-ink')}
            >
              {v.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <Button size="icon" variant="ghost" disabled={period <= FIRST_PERIOD} onClick={() => step(-1)} aria-label="Previous month"><ChevronLeft className="size-4" /></Button>
          <span className="w-36 text-center text-sm font-medium text-ink">{label}</span>
          <Button size="icon" variant="ghost" disabled={period >= lastPeriod} onClick={() => step(1)} aria-label="Next month"><ChevronRight className="size-4" /></Button>
        </div>
      </div>
      {!month || !board ? (
        <p className="py-12 text-center text-sm text-ink-muted">Loading...</p>
      ) : view === 'gm' ? (
        <ByGm rows={rows} departments={month.departments} onOpen={(siteId, departmentId) => setOpen({ siteId, departmentId })} />
      ) : view === 'department' ? (
        <ByDepartment
          departments={month.departments}
          sites={sites}
          board={board}
          monthLabel={label}
          monthOver={month.month_over}
          selected={dept}
          onSelect={setDept}
          onOpen={(siteId, departmentId) => setOpen({ siteId, departmentId })}
          onSignOff={actions.signOff}
        />
      ) : (
        <ListEditor
          month={month}
          monthLabel={label}
          loadPeople={actions.loadPeople}
          onSaveRequirement={actions.saveRequirement}
          onSaveDepartment={actions.saveDepartment}
        />
      )}
      {month && board && open && openSite && (
        <GmPanel
          site={openSite}
          monthLabel={label}
          departments={open.departmentId ? month.departments.filter((d) => d.id === open.departmentId) : month.departments}
          board={board}
          onMark={actions.mark}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  )
}
