import { useMemo } from 'react'
import { CheckCircle2 } from 'lucide-react'
import { compareToFpa, testEstimate, type ParsedReport } from '@/lib/utilityAccruals'
import { money, monthName, utilityName } from './format'

// The report and the accrual rule, each tested against the FP&A model's closed months.

const TH = 'px-3 py-2.5 text-right font-medium first:px-4 first:text-left last:px-4'
const TD = 'px-3 py-2 text-right tabular-nums text-ink-muted first:px-4 first:text-left last:px-4'
const percent = (part: number, whole: number) => (whole ? Math.round((100 * part) / whole) : 0)
const signed = (n: number) => `${n > 0 ? '+' : ''}${n}%`

export function ReportVsFpa({ report, model }: { report: ParsedReport; model: ParsedReport[] }) {
  const { months, checked, differences } = useMemo(() => compareToFpa(report, model), [report, model])
  const names = months.map((m) => monthName(m)).join(' and ')
  const rows = [...differences].sort((a, b) => Math.abs(b.report - b.fpa) - Math.abs(a.report - a.fpa))
  return (
    <section className="mt-6 overflow-hidden rounded-xl border border-border bg-card">
      <div className={`px-4 py-3 ${rows.length ? 'border-b border-border' : ''}`}>
        <h2 className="text-sm font-semibold text-ink">Report against the FP&amp;A</h2>
        {months.length === 0 ? (
          <p className="text-xs text-ink-muted">The FP&amp;A is closed through {monthName(model[0].month)}, and that month isn't on this report, so there's nothing to compare.</p>
        ) : rows.length === 0 ? (
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-muted"><CheckCircle2 className="size-3.5 text-ok" /> All {checked} amounts for {names} match.</p>
        ) : (
          <p className="text-xs text-ink-muted">{rows.length} of {checked} amounts for {names} {rows.length === 1 ? 'differs' : 'differ'}. Something was booked or changed after the FP&amp;A was loaded.</p>
        )}
      </div>
      {rows.length > 0 && (
        <div className="max-h-96 overflow-auto">
          <table className="w-full min-w-[680px] text-sm">
            <thead className="bg-content text-left text-xs uppercase tracking-wide text-ink-muted">
              <tr><th className={TH}>Location</th><th className="px-3 py-2.5 font-medium">Utility</th><th className={TH}>Month</th><th className={TH}>Report</th><th className={TH}>FP&amp;A</th><th className={TH}>Difference</th></tr>
            </thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.month + d.location + d.gl} className="border-t border-border">
                  <td className="px-4 py-2 font-medium text-ink">{d.location}</td>
                  <td className="px-3 py-2 text-ink-muted">{utilityName(d.gl)}</td>
                  <td className={TD}>{monthName(d.month, true)}</td>
                  <td className={TD}>{money(d.report)}</td>
                  <td className={TD}>{money(d.fpa)}</td>
                  <td className="px-4 py-2 text-right font-medium tabular-nums text-ink">{money(d.report - d.fpa)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

export function EstimateVsFpa({ model }: { model: ParsedReport[] }) {
  const { months, byUtility } = useMemo(() => testEstimate(model), [model])
  if (!months.length) return null
  const all = byUtility.reduce((a, t) => ({ gl: '', actual: a.actual + t.actual, estimate: a.estimate + t.estimate, miss: a.miss + t.miss }), { gl: '', actual: 0, estimate: 0, miss: 0 })
  const row = (t: typeof all, name: string, strong = false) => (
    <tr key={name} className={strong ? 'border-t-2 border-border bg-content font-semibold' : 'border-t border-border'}>
      <td className="px-4 py-2 font-medium text-ink">{name}</td>
      <td className={TD}>{money(t.actual)}</td>
      <td className={TD}>{money(t.estimate)}</td>
      <td className={TD}>{signed(percent(t.estimate - t.actual, t.actual))}</td>
      <td className={TD}>{percent(t.miss, t.actual)}%</td>
    </tr>
  )
  return (
    <section className="mt-6 overflow-hidden rounded-xl border border-border bg-card">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-semibold text-ink">How the estimate tests against the FP&amp;A</h2>
        <p className="text-xs text-ink-muted">
          Every location's usual month, worked out the same way for {monthName(months.at(-1)!)} to {monthName(months[0])}, against what was booked. The last column is the average miss on a single location's bill.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[620px] text-sm">
          <thead className="bg-content text-left text-xs uppercase tracking-wide text-ink-muted">
            <tr><th className={TH}>Utility</th><th className={TH}>Booked</th><th className={TH}>Estimated</th><th className={TH}>Total off by</th><th className={TH}>One bill off by</th></tr>
          </thead>
          <tbody>
            {byUtility.map((t) => row(t, utilityName(t.gl)))}
            {row(all, 'All utilities', true)}
          </tbody>
        </table>
      </div>
    </section>
  )
}
