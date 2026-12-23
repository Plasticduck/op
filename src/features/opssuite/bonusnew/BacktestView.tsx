import { useEffect, useMemo, useState } from 'react'
import { format, parseISO } from 'date-fns'
import { Button } from '@/components/ui/Button'
import { backtest, type BacktestData, type BacktestRow } from './backtest'
import { Tile } from './ByGm'
import type { Site } from './logic'
import { money, scoreAudit } from './pay'

const name = (p: string) => format(parseISO(p), 'MMMM')

// The new program on the last three finished months, next to today's formula.
export function BacktestView({ sites, load, gmAt }: {
  sites: Site[]
  load: () => Promise<BacktestData>
  gmAt: (siteId: string, period: string) => string | null
}) {
  const [data, setData] = useState<BacktestData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tries, setTries] = useState(0)
  useEffect(() => {
    let on = true
    load().then((d) => { if (on) setData(d) }, (e) => { if (on) setError(e instanceof Error ? e.message : 'This did not load.') })
    return () => { on = false }
  }, [load, tries])
  const rows = useMemo(() => (data ? backtest(data, sites, gmAt, name) : []), [data, sites, gmAt])

  if (error) return (
    <div className="py-10 text-center text-sm">
      <p className="text-danger">{error}</p>
      <Button className="mt-3" variant="secondary" onClick={() => { setError(null); setTries(tries + 1) }}>Try again</Button>
    </div>
  )
  if (!data) return <p className="py-12 text-center text-sm text-ink-muted">Loading three months...</p>

  const months = data.periods.length
  const sum = (f: (r: BacktestRow) => number) => rows.reduce((s, r) => s + f(r), 0)
  const perMonth = (n: number) => `${money(n / months, 0)} a month`
  const audits = data.periods.flatMap(({ month }) => month.audits.map((a) => scoreAudit(a.ratings, month.rules)))
  const perGm = (f: (r: BacktestRow) => number) => {
    const each = rows.map((r) => f(r) / r.months).sort((a, b) => a - b)
    return each.length ? `${money(each[0], 0)} to ${money(each[each.length - 1], 0)}` : '–'
  }
  const gaps = rows.filter((r) => r.gaps.length)
  const span = `${name(data.periods[0].period)} to ${format(parseISO(data.periods[months - 1].period), 'MMMM yyyy')}`
  const th = 'px-3 py-2 text-right font-medium'
  const td = 'px-3 py-2 text-right tabular-nums text-ink'

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-muted">
        {span}, GMs only. {audits.length === 0 ? 'No site audit' : audits.length === 1 ? 'Only one site audit' : `Only ${audits.length} site audits`} in those months used the current form, so the audit bonus can't be tested yet:
        each GM is shown with none of it and with all of it. Nothing is taken off for missed requirements.
      </p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Today's bonus" value={perMonth(sum((r) => r.today))} note={`${money((sum((r) => r.today) / months) * 12, 0)} a year. ${perGm((r) => r.today)} per GM a month. ${money(sum((r) => r.oneTime) / months, 0)} a month of it is one-time $1,500 awards`} />
        <Tile label="New, no audit bonus" value={perMonth(sum((r) => r.low))} note={`${money((sum((r) => r.low) / months) * 12, 0)} a year. ${perGm((r) => r.low)} per GM a month`} />
        <Tile label="New, perfect audits" value={perMonth(sum((r) => r.high))} note={`${money((sum((r) => r.high) / months) * 12, 0)} a year. ${perGm((r) => r.high)} per GM a month`} />
        <Tile label="Of the new: membership book" value={perMonth(sum((r) => r.book))} note={`Conversion adds ${perMonth(sum((r) => r.conversion))}`} />
      </div>
      <div className="overflow-x-auto rounded-md border border-border bg-card">
        <table className="w-full min-w-[860px] text-sm">
          <caption className="px-3 py-2 text-left text-xs text-ink-muted">Average per month for each GM</caption>
          <thead>
            <tr className="border-y border-border text-xs text-ink-muted">
              <th className="sticky left-0 bg-card px-3 py-2 text-left font-medium">GM</th>
              <th className={th}>Recharges</th>
              <th className={th}>Book</th>
              <th className={th}>Conversion</th>
              <th className={th}>New, no audit bonus</th>
              <th className={th}>New, perfect audit</th>
              <th className={th}>Today</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const avg = (n: number) => money(n / r.months, 0)
              return (
                <tr key={r.site.id} className="border-b border-border last:border-0">
                  <td className="sticky left-0 bg-card px-3 py-2">
                    <span className="block w-36 font-medium text-ink">{r.site.name}{r.gaps.length > 0 && ' *'}</span>
                    <span className="block w-36 truncate text-xs text-ink-muted">{r.site.gm ?? 'No GM now'}{r.months < months && `, ${r.months} of ${months} months`}</span>
                  </td>
                  <td className={td}>{Math.round(r.recharges / r.months).toLocaleString('en-US')}</td>
                  <td className={td}>{avg(r.book)}</td>
                  <td className={td}>{avg(r.conversion)}</td>
                  <td className={td}>{avg(r.low)}</td>
                  <td className={`${td} font-semibold`}>{avg(r.high)}</td>
                  <td className={td}>{avg(r.today)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {gaps.length > 0 && (
        <p className="text-xs text-ink-muted">* Missing something, so it counts as nothing earned: {gaps.map((r) => `${r.site.name} (${r.gaps.join('; ')})`).join(', ')}.</p>
      )}
    </div>
  )
}
