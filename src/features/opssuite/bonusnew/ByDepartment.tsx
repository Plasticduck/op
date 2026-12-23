import { AlertTriangle, ChevronRight } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { cn } from '@/lib/utils'
import type { BonusDepartment } from '@/lib/queries/bonusNew'
import type { Board, Site } from './logic'
import { inCharge } from './signers'

// One department's month, exceptions first. Nobody has to go through the sites with nothing on them.
export function ByDepartment({ departments, sites, board, selected, onSelect, onOpen }: {
  departments: BonusDepartment[]
  sites: Site[]
  board: Board
  selected: string
  onSelect: (id: string) => void
  onOpen: (siteId: string, departmentId: string) => void
}) {
  const d = departments.find((x) => x.id === selected) ?? departments[0]
  if (!d) return null
  const statuses = (x: BonusDepartment) => sites.map((site) => ({ site, s: board.deptStatus(site, x) }))
  const rows = statuses(d)
  const exceptions = rows.filter((r) => r.s.review > 0 || r.s.missed > 0 || r.s.excused > 0)
    .sort((a, b) => b.s.review - a.s.review || b.s.missed - a.s.missed)
  const quiet = rows.filter((r) => !exceptions.includes(r))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Department">
        {departments.map((x) => {
          const review = statuses(x).filter((r) => r.s.review > 0).length
          return (
            <button
              key={x.id}
              type="button"
              role="tab"
              aria-selected={x.id === d.id}
              onClick={() => onSelect(x.id)}
              className={cn(
                'inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm',
                x.id === d.id ? 'border-accent bg-accent-soft font-medium text-accent' : 'border-border bg-card text-ink hover:bg-content',
              )}
            >
              {x.name}
              {review > 0 && <span className="inline-flex items-center gap-0.5 text-xs text-warn" aria-label={`${review} sites to review`}><AlertTriangle className="size-3" />{review}</span>}
            </button>
          )
        })}
      </div>

      <div className="rounded-md border border-border bg-card p-4">
        <h2 className="text-base font-semibold text-ink">{d.name}</h2>
        <p className="mt-0.5 text-sm text-ink-muted">In charge: {inCharge(d)}. Only exceptions need marking.</p>
        {d.guidance && <p className="mt-2 text-sm text-ink">{d.guidance}</p>}
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-ink">
          {board.reqsOf(d.id).map((r) => <li key={r.id}>{r.text}</li>)}
        </ol>
      </div>

      {exceptions.length === 0 ? (
        <p className="rounded-md border border-border bg-card px-4 py-3 text-sm text-ink-muted">Nothing to review and nothing marked this month.</p>
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border bg-card">
          {exceptions.map(({ site, s }) => (
            <li key={site.id}>
              <button type="button" onClick={() => onOpen(site.id, d.id)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-content">
                <span className="w-20 shrink-0 text-sm font-medium text-ink">{site.name}</span>
                <span className="min-w-0 flex-1 truncate text-sm text-ink-muted">{site.gm ?? 'No GM named'}</span>
                {s.review > 0 && <Badge tone="warn" className="shrink-0">{s.review} to review</Badge>}
                {s.excused > 0 && <Badge className="shrink-0">{s.excused} excused</Badge>}
                {s.missed > 0 && <Badge tone="danger" className="shrink-0">{s.missed} not met</Badge>}
                <ChevronRight className="size-4 shrink-0 text-ink-subtle" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {quiet.length > 0 && (
        <div>
          <p className="text-xs text-ink-muted">Nothing on these sites. Pick one to mark something.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {quiet.map(({ site }) => (
              <button key={site.id} type="button" onClick={() => onOpen(site.id, d.id)} className="h-9 rounded-md border border-border bg-card px-3 text-sm text-ink hover:bg-content">
                {site.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
