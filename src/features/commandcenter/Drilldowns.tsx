import { Link } from 'react-router-dom'
import { ExternalLink } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/utils'
import { RankChart, TrendChart, type RankRow, type TrendProps } from './charts'
import { centralDate, fmtKpi, fmtPct, fmtShortDay, monthName, type SiteRow } from './logic'
import { StatBox, KpiCellBody } from './parts'
import { extrasFor, KPI_META, TONE, type DrillCtx } from './display'
import { HIGHER_IS_BETTER, KPI_KEYS, STATUS_LABEL, type KpiKey, type Targets } from './targets'

const periodLabel = (ctx: DrillCtx) => {
  const w = ctx.period === 'mtd' ? ctx.windows.mtd : ctx.windows.t30
  if (!w) return 'Month to date (starts tomorrow)'
  return `${ctx.period === 'mtd' ? 'Month to date' : 'Last 30 days'}: ${fmtShortDay(w.start)} to ${fmtShortDay(w.end)}`
}

// The daily chart for a KPI, or null for the ones that aren't daily.
function trendFor(kpi: KpiKey, row: SiteRow, t: Targets): Omit<TrendProps, 'height'> | null {
  const s = row.series
  const fmt = (v: number) => fmtKpi(kpi, v)
  switch (kpi) {
    case 'conversion':
      return { days: s.days, values: s.conversion, kind: 'line', format: fmt, reference: { label: `Target ${t.conversion.good}%`, values: s.days.map(() => t.conversion.good) }, label: `${row.code} daily conversion` }
    case 'cars':
      return { days: s.days, values: s.cars, format: fmt, reference: { label: 'Forecast', values: s.carsFc }, label: `${row.code} cars washed per day` }
    case 'retail':
      return { days: s.days, values: s.retail, format: fmt, reference: { label: 'Forecast', values: s.retailFc }, label: `${row.code} retail washes per day` }
    case 'labor':
      return { days: s.days, values: s.hours, format: (v) => `${v.toFixed(1)} hrs`, reference: { label: 'Allocation', values: s.alloc }, label: `${row.code} labor hours per day` }
    case 'clockErrors':
      return { days: s.days, values: s.unpaired, format: fmt, label: `${row.code} unpaired punches per day` }
    default:
      return null
  }
}

function DailyTable({ chart }: { chart: Omit<TrendProps, 'height'> }) {
  return (
    <details className="mt-2 text-sm">
      <summary className="cursor-pointer text-xs font-medium text-accent">Daily numbers</summary>
      <div className="mt-2 max-h-56 overflow-auto rounded-md border border-border">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-content text-ink-muted">
            <tr><th className="px-2 py-1 text-left font-medium">Day</th><th className="px-2 py-1 text-right font-medium">Actual</th>{chart.reference && <th className="px-2 py-1 text-right font-medium">{chart.reference.label}</th>}</tr>
          </thead>
          <tbody>
            {chart.days.map((d, i) => (
              <tr key={d} className="border-t border-border">
                <td className="px-2 py-1 text-ink">{fmtShortDay(d)}</td>
                <td className="px-2 py-1 text-right tabular-nums text-ink">{chart.values[i] == null ? '—' : chart.format(chart.values[i]!)}</td>
                {chart.reference && <td className="px-2 py-1 text-right tabular-nums text-ink-muted">{chart.reference.values[i] == null ? '—' : chart.format(chart.reference.values[i]!)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}

const baseLabel = (kpi: KpiKey) => (kpi === 'labor' ? 'Allocation / day' : kpi === 'cars' || kpi === 'retail' ? 'Forecast' : 'Target')

// One site, one KPI: the numbers, the daily trend and how it's counted.
export function KpiAnalysisModal({ row, kpi, ctx, onClose, onOpenSite }: { row: SiteRow; kpi: KpiKey; ctx: DrillCtx; onClose: () => void; onOpenSite: () => void }) {
  const cell = row.cells[kpi]
  const t = ctx.targets
  const p = ctx.period
  const chart = trendFor(kpi, row, t)
  const company = ctx.totals[kpi]
  const today = centralDate()
  const base = kpi === 'cars' || kpi === 'retail' || kpi === 'labor'
  return (
    <Modal open onClose={onClose} size="xl" title={`${row.code} ${row.name}: ${KPI_META[kpi].title}`} description={periodLabel(ctx)}>
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {kpi === 'churn' ? (
            <>
              <StatBox label={monthName(ctx.churnMonth) || 'Last month'} value={fmtKpi('churn', row.churn?.total)} status={cell.status.t30} sub={STATUS_LABEL[cell.status.t30]} />
              <StatBox label="Voluntary" value={fmtKpi('churn', row.churn?.vol)} />
              <StatBox label="Credit card" value={fmtKpi('churn', row.churn?.cc)} />
              <StatBox label={monthName(ctx.churnPrevMonth) || 'Month before'} value={fmtKpi('churn', row.churn?.prevTotal)} sub={`Target ≤${t.churn.good}%`} />
            </>
          ) : kpi === 'workOrders' ? (
            <>
              <StatBox label="Open now" value={fmtKpi(kpi, cell.value.t30)} status={cell.status.t30} sub={STATUS_LABEL[cell.status.t30]} />
              <StatBox label="New this month" value={fmtKpi(kpi, row.newWos.mtd)} />
              <StatBox label="New, last 30 days" value={fmtKpi(kpi, row.newWos.t30)} />
              <StatBox label="All sites open" value={fmtKpi(kpi, company.value.t30)} />
            </>
          ) : (
            <>
              <StatBox label="Month to date" value={fmtKpi(kpi, cell.value.mtd)} status={cell.status.mtd} sub={base ? `${fmtPct(cell.score.mtd)} of ${kpi === 'labor' ? 'allocation' : 'forecast'}` : STATUS_LABEL[cell.status.mtd]} />
              <StatBox label="Last 30 days" value={fmtKpi(kpi, cell.value.t30)} status={cell.status.t30} sub={base ? `${fmtPct(cell.score.t30)} of ${kpi === 'labor' ? 'allocation' : 'forecast'}` : STATUS_LABEL[cell.status.t30]} />
              <StatBox
                label={baseLabel(kpi)}
                value={base ? fmtKpi(kpi, cell.base[p]) : kpi === 'conversion' ? `≥${t.conversion.good}%` : `≤${t.clockErrors.good}`}
                sub={base ? (p === 'mtd' ? 'Same days, MTD' : 'Same days, last 30') : kpi === 'conversion' ? `Attention down to ${t.conversion.warn}%` : `Attention up to ${t.clockErrors.warn}`}
              />
              <StatBox
                label="All sites"
                value={base ? fmtPct(company.score[p]) : fmtKpi(kpi, company.value[p])}
                sub={base ? `of ${kpi === 'labor' ? 'allocation' : 'forecast'}` : kpi === 'conversion' ? 'Average of sites' : 'Total'}
              />
            </>
          )}
        </div>

        {chart && (
          <div>
            <h3 className="mb-1 text-sm font-medium text-ink">
              {kpi === 'labor' ? 'Labor hours a day' : kpi === 'conversion' ? 'Daily conversion' : kpi === 'clockErrors' ? 'Unpaired punches a day' : `${KPI_META[kpi].title} a day`}
              <span className="ml-2 text-xs font-normal text-ink-muted">{fmtShortDay(row.series.days[0])} to {fmtShortDay(row.series.days[row.series.days.length - 1])}</span>
            </h3>
            <TrendChart {...chart} height={220} />
            <DailyTable chart={chart} />
          </div>
        )}

        {kpi === 'workOrders' && (
          <div>
            <h3 className="mb-2 text-sm font-medium text-ink">Open work orders ({row.openWos.length})</h3>
            {row.openWos.length === 0 ? (
              <p className="text-sm text-ink-muted">Nothing open.</p>
            ) : (
              <ul className="max-h-72 divide-y divide-border overflow-auto rounded-md border border-border">
                {[...row.openWos].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((w) => {
                  const age = Math.max(0, Math.round((Date.parse(today) - Date.parse(centralDate(new Date(w.created_at)))) / 86_400_000))
                  return (
                    <li key={w.id}>
                      <Link to={`/app/work-orders/${w.id}`} className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-content">
                        <span className="w-14 shrink-0 tabular-nums text-ink-muted">#{w.number ?? ''}</span>
                        <span className="min-w-0 flex-1 truncate text-ink">{w.title}</span>
                        <span className="shrink-0 text-xs text-ink-muted">{w.status.replace('_', ' ')}</span>
                        <span className={cn('w-16 shrink-0 text-right text-xs tabular-nums', age > 30 ? 'font-medium text-danger' : 'text-ink-muted')}>{age}d old</span>
                        <ExternalLink className="size-3.5 shrink-0 text-ink-subtle" />
                      </Link>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        )}

        <p className="rounded-md bg-content px-3 py-2 text-xs text-ink-muted">{KPI_META[kpi].how(t)}</p>
        <div className="flex justify-end">
          <Button variant="secondary" size="sm" onClick={onOpenSite}>Open {row.code} scorecard</Button>
        </div>
      </div>
    </Modal>
  )
}

// Every KPI for one site, plus its three daily trends.
export function SiteScorecardModal({ row, ctx, onClose, onPickKpi }: { row: SiteRow; ctx: DrillCtx; onClose: () => void; onPickKpi: (k: KpiKey) => void }) {
  const t = ctx.targets
  const extras = extrasFor(row, ctx)
  const charts = (['cars', 'labor', 'conversion'] as KpiKey[]).map((k) => [k, trendFor(k, row, t)] as const)
  return (
    <Modal open onClose={onClose} size="xl" title={`${row.code} ${row.name}`} description={`${row.region} · ${row.format} · ${periodLabel(ctx)}`}>
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {KPI_KEYS.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => onPickKpi(k)}
              className={cn('rounded-md border border-border px-2 py-2 text-center transition hover:ring-2 hover:ring-accent/40', TONE[row.cells[k].status[ctx.period]])}
            >
              <div className="mb-1 text-[11px] font-medium uppercase tracking-wide text-ink-muted">{KPI_META[k].title}</div>
              <KpiCellBody kpi={k} cell={row.cells[k]} period={ctx.period} extras={extras} compact />
            </button>
          ))}
        </div>
        {charts.map(([k, c]) => c && (
          <div key={k}>
            <h3 className="mb-1 text-sm font-medium text-ink">
              {k === 'cars' ? 'Cars washed a day, against forecast' : k === 'labor' ? 'Labor hours a day, against allocation' : 'Daily conversion, against target'}
            </h3>
            <TrendChart {...c} height={170} />
          </div>
        ))}
      </div>
    </Modal>
  )
}

// One KPI across every site in view, best first.
export function KpiComparisonModal({ kpi, rows, ctx, onClose, onPickSite }: { kpi: KpiKey; rows: SiteRow[]; ctx: DrillCtx; onClose: () => void; onPickSite: (n: number) => void }) {
  const t = ctx.targets
  const p = ctx.period
  const base = kpi === 'cars' || kpi === 'retail' || kpi === 'labor'
  const rank: RankRow[] = rows.map((r) => {
    const c = r.cells[kpi]
    const value = base ? c.score[p] : c.value[p]
    return {
      key: String(r.n),
      label: `${r.code} ${r.name}`,
      value,
      display: base ? fmtPct(value) : fmtKpi(kpi, value),
      status: c.status[p],
      sub: base ? `${fmtKpi(kpi, c.value[p])} against ${fmtKpi(kpi, c.base[p])}` : undefined,
    }
  })
  rank.sort((a, b) => (a.value == null ? 1 : b.value == null ? -1 : HIGHER_IS_BETTER[kpi] ? b.value - a.value : a.value - b.value))
  const target = base
    ? { value: t[kpi].good, label: `${t[kpi].good}%` }
    : kpi === 'conversion' || kpi === 'churn'
    ? { value: t[kpi].good, label: `Target ${t[kpi].good}%` }
    : undefined
  return (
    <Modal open onClose={onClose} size="lg" title={`${KPI_META[kpi].title}: every site`} description={kpi === 'churn' ? `${monthName(ctx.churnMonth)} churn` : kpi === 'workOrders' ? 'Open now' : `${periodLabel(ctx)}${base ? `, as % of ${kpi === 'labor' ? 'allocation' : 'forecast'}` : ''}`}>
      <div className="flex flex-col gap-3">
        <RankChart rows={rank} target={target} onPick={(k) => onPickSite(Number(k))} />
        <p className="rounded-md bg-content px-3 py-2 text-xs text-ink-muted">{KPI_META[kpi].how(t)}</p>
      </div>
    </Modal>
  )
}
