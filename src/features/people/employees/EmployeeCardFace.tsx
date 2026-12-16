import { Link } from 'react-router-dom'
import { IdCard, Pencil } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/utils'
import { shortDate } from '@/lib/format'
import { cardChips, compactTime, isEmptyCard, WEEKDAYS, windowLabel, type Availability } from '@/lib/employeeCard'
import type { EmployeeCard } from '@/lib/queries/employeeCards'

// The week at a glance: one box per weekday, open (any time), limited (set hours) or off.
export function WeekStrip({ availability, compact = false }: { availability: Availability; compact?: boolean }) {
  return (
    <div className={cn('grid grid-cols-7', compact ? 'gap-0.5' : 'gap-1')}>
      {WEEKDAYS.map((d) => {
        const w = availability[d.key]
        const off = !!w && 'off' in w
        const hours = !!w && !off
        return (
          <div
            key={d.key}
            title={`${d.short}: ${windowLabel(w)}`}
            className={cn(
              'flex flex-col items-center rounded leading-tight',
              compact ? 'px-0.5 py-0.5 text-[10px]' : 'px-0.5 py-1 text-[11px]',
              off ? 'bg-danger-soft text-danger' : hours ? 'bg-warn-soft text-warn' : 'bg-ok-soft text-ok',
            )}
          >
            <span className="font-semibold">{compact ? d.letter : d.short}</span>
            {!compact && (
              <span className="tabular">
                {off ? 'Off' : hours && w && !('off' in w) ? <>{compactTime(w.from)}<br />{compactTime(w.to)}</> : 'Any'}
              </span>
            )}
          </div>
        )
      })}
    </div>
  )
}

export function EmployeeCardFace({
  name,
  position,
  card,
  href,
  onEdit,
  className,
}: {
  name: string
  position: string | null
  card: EmployeeCard | null
  href?: string
  onEdit?: () => void
  className?: string
}) {
  const empty = !card || isEmptyCard(card)
  const chips = card ? cardChips(card) : []
  return (
    <div className={cn('flex flex-col gap-3 rounded-md border border-border bg-card p-4', className)}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          {href ? (
            <Link to={href} className="block truncate font-medium text-ink hover:text-accent">{name}</Link>
          ) : (
            <span className="block truncate font-medium text-ink">{name}</span>
          )}
          <span className="text-xs text-ink-muted">{position ?? 'No position set'}</span>
        </div>
        {onEdit && (
          <Button variant="ghost" size="sm" onClick={onEdit} title="Edit the employee card">
            {empty ? <IdCard className="size-4" /> : <Pencil className="size-4" />}
            {empty ? 'Fill in' : 'Edit'}
          </Button>
        )}
      </div>
      {empty ? (
        <p className="text-sm text-ink-muted">No card yet. Fill one in so AI suggest knows when they can work and what they're suited for.</p>
      ) : (
        <>
          <WeekStrip availability={card!.availability} />
          {chips.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {chips.map((c) => <span key={c} className="rounded-full bg-content px-2 py-0.5 text-xs text-ink-muted">{c}</span>)}
            </div>
          )}
          {card!.notes.trim() && <p className="line-clamp-3 whitespace-pre-line text-sm text-ink">{card!.notes}</p>}
          <p className="text-[11px] text-ink-subtle">
            Updated {shortDate(card!.updated_at)}{card!.updated_by_name ? ` by ${card!.updated_by_name}` : ''}
          </p>
        </>
      )}
    </div>
  )
}
