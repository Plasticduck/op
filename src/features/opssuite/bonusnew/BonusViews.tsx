import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { addMonths, format, parseISO } from 'date-fns'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/utils'
import type { BonusMonth, BonusRules, MarkInput, RequirementInput, Reviewer } from '@/lib/queries/bonusNew'
import type { BacktestData } from './backtest'
import { BacktestView } from './BacktestView'
import { BonusTable } from './BonusTable'
import { ByDepartment } from './ByDepartment'
import { ByGm } from './ByGm'
import { GmPanel } from './GmPanel'
import { ListEditor } from './ListEditor'
import { buildBoard, type Site } from './logic'
import { estimate } from './pay'
import { RulesView } from './RulesView'

export type BonusActions = {
  mark: (requirementId: string, locationId: string, m: MarkInput) => Promise<void>
  saveRequirement: (r: RequirementInput) => Promise<void>
  saveDepartment: (id: string, reviewers: string[], note: string, openQuestion: string, guidance: string) => Promise<void>
  saveRules: (r: BonusRules) => Promise<void>
  loadPeople: () => Promise<Reviewer[]>
}

const VIEWS = [
  { key: 'bonus', label: 'Bonus' },
  { key: 'gm', label: 'Requirements' },
  { key: 'department', label: 'By department' },
  { key: 'list', label: 'The list' },
  { key: 'rules', label: 'Pay rules' },
  { key: 'backtest', label: 'Back-test' },
] as const

// The first month there is a list for.
export const FIRST_PERIOD = '2026-12-01'

// The whole page below the title. Takes its data and actions from the page, so it can be
// checked on its own with sample data.
export function BonusViews({ month, sites, period, lastPeriod, liveConversion, liveFailed, onPeriod, actions, loadBacktest, gmAt }: {
  month: BonusMonth | null // null while it loads
  sites: Site[]
  period: string
  lastPeriod: string
  liveConversion: Map<number, number> | null // this month so far, by site number
  liveFailed: boolean
  onPeriod: (p: string) => void
  actions: BonusActions
  loadBacktest: () => Promise<BacktestData>
  gmAt: (siteId: string, period: string) => string | null
}) {
  const [view, setView] = useState<(typeof VIEWS)[number]['key']>('bonus')
  const [dept, setDept] = useState('')
  const [open, setOpen] = useState<{ siteId: string; departmentId: string | null } | null>(null)
  const board = useMemo(() => (month ? buildBoard(month) : null), [month])
  const rows = useMemo(
    () => (month && board ? sites.map((s) => ({ ...board.row(s), pay: estimate(month, s, liveConversion) })) : []),
    [month, board, sites, liveConversion],
  )
  const label = format(parseISO(period), 'MMMM yyyy')
  const step = (n: number) => onPeriod(format(addMonths(parseISO(period), n), 'yyyy-MM-01'))
  const openRow = open && rows.find((r) => r.site.id === open.siteId)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex max-w-full overflow-x-auto rounded-md border border-border bg-card p-0.5" role="tablist" aria-label="View">
          {VIEWS.map((v) => (
            <button
              key={v.key}
              type="button"
              role="tab"
              aria-selected={view === v.key}
              onClick={() => setView(v.key)}
              className={cn('h-9 shrink-0 whitespace-nowrap rounded px-3 text-sm', view === v.key ? 'bg-accent-soft font-medium text-accent' : 'text-ink-muted hover:text-ink')}
            >
              {v.label}
            </button>
          ))}
        </div>
        {view !== 'backtest' && view !== 'rules' && (
          <div className="flex items-center gap-1">
            <Button size="icon" variant="ghost" disabled={period <= FIRST_PERIOD} onClick={() => step(-1)} aria-label="Previous month"><ChevronLeft className="size-4" /></Button>
            <span className="w-36 text-center text-sm font-medium text-ink">{label}</span>
            <Button size="icon" variant="ghost" disabled={period >= lastPeriod} onClick={() => step(1)} aria-label="Next month"><ChevronRight className="size-4" /></Button>
          </div>
        )}
      </div>
      {view === 'backtest' ? (
        <BacktestView sites={sites} load={loadBacktest} gmAt={gmAt} />
      ) : !month || !board ? (
        <p className="py-12 text-center text-sm text-ink-muted">Loading...</p>
      ) : view === 'bonus' ? (
        <BonusTable rows={rows} rules={month.rules} monthOver={month.month_over} liveFailed={liveFailed} onOpen={(siteId) => setOpen({ siteId, departmentId: null })} />
      ) : view === 'gm' ? (
        <ByGm rows={rows} departments={month.departments} onOpen={(siteId, departmentId) => setOpen({ siteId, departmentId })} />
      ) : view === 'department' ? (
        <ByDepartment
          departments={month.departments}
          sites={sites}
          board={board}
          selected={dept}
          onSelect={setDept}
          onOpen={(siteId, departmentId) => setOpen({ siteId, departmentId })}
        />
      ) : view === 'rules' ? (
        <RulesView rules={month.rules} canEdit={month.can_edit} onSave={actions.saveRules} />
      ) : (
        <ListEditor
          month={month}
          monthLabel={label}
          loadPeople={actions.loadPeople}
          onSaveRequirement={actions.saveRequirement}
          onSaveDepartment={actions.saveDepartment}
        />
      )}
      {month && board && open && openRow && (
        <GmPanel
          site={openRow.site}
          month={month}
          monthLabel={label}
          departments={open.departmentId ? month.departments.filter((d) => d.id === open.departmentId) : month.departments}
          board={board}
          pay={open.departmentId ? null : openRow.pay}
          onMark={actions.mark}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  )
}
