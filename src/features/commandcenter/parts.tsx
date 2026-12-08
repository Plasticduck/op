import { ArrowDown, ArrowRight, ArrowUp } from 'lucide-react'
import { cn } from '@/lib/utils'
import { fmtKpi, type Cell, type Period, type Trend } from './logic'
import { STATUS_LABEL, type KpiKey, type Status } from './targets'
import { baseText, DOT, subLine, TONE, type CellExtras } from './display'

export function TrendIcon({ trend, className }: { trend: Trend | null; className?: string }) {
  if (!trend) return null
  const Icon = trend === 'up' ? ArrowUp : trend === 'down' ? ArrowDown : ArrowRight
  return <Icon aria-label={trend === 'up' ? 'rising' : trend === 'down' ? 'falling' : 'steady'} className={cn('size-4 shrink-0', className)} strokeWidth={2.5} />
}

export function KpiCellBody({ kpi, cell, period, extras, compact }: { kpi: KpiKey; cell: Cell; period: Period; extras: CellExtras; compact?: boolean }) {
  const v = cell.value[period]
  const empty = cell.value.mtd == null && cell.value.t30 == null
  const base = baseText(kpi, cell, period)
  return (
    <>
      <div className="flex items-center justify-center gap-1">
        <span className={cn('font-semibold tabular-nums', compact ? 'text-base' : 'text-lg leading-6')}>{fmtKpi(kpi, v)}</span>
        {!empty && <TrendIcon trend={cell.trend} />}
      </div>
      {empty ? (
        <div className="mx-auto mt-0.5 line-clamp-2 max-w-[150px] text-[11px] leading-tight text-ink-muted" title={cell.note}>{cell.note ?? 'No data'}</div>
      ) : (
        <>
          <div className="mt-0.5 whitespace-nowrap text-[11px] tabular-nums text-ink-muted">{subLine(kpi, cell, extras)}</div>
          {base && <div className="text-[11px] font-medium tabular-nums">{base}</div>}
        </>
      )}
      <span className="sr-only">{STATUS_LABEL[cell.status[period]]}</span>
    </>
  )
}

export function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
      {(['ok', 'warn', 'danger'] as Status[]).map((s) => (
        <span key={s} className="inline-flex items-center gap-1.5">
          <span className={cn('size-2.5 rounded-full', DOT[s])} /> {STATUS_LABEL[s]}
        </span>
      ))}
    </div>
  )
}

export function StatBox({ label, value, sub, status }: { label: string; value: string; sub?: string; status?: Status }) {
  return (
    <div className={cn('rounded-md border border-border px-3 py-2.5', status && status !== 'none' ? TONE[status] : 'bg-card')}>
      <div className="text-[11px] font-medium uppercase tracking-wide text-ink-muted">{label}</div>
      <div className={cn('mt-0.5 text-lg font-semibold tabular-nums', !status || status === 'none' ? 'text-ink' : '')}>{value}</div>
      {sub && <div className="text-[11px] text-ink-muted">{sub}</div>}
    </div>
  )
}
