import type { BonusRules } from '@/lib/queries/bonusNew'
import { cn } from '@/lib/utils'
import type { GmRow } from './logic'
import { OverallBadge } from './OverallBadge'
import { money, score2, type Estimate } from './pay'
import { Tile } from './ByGm'

export type PayRow = GmRow & { pay: Estimate }

// Every GM's estimate for the month and the three parts it's made of.
export function BonusTable({ rows, rules, monthOver, liveFailed, onOpen }: {
  rows: PayRow[]
  rules: BonusRules
  monthOver: boolean
  liveFailed: boolean
  onOpen: (siteId: string) => void
}) {
  const gms = rows.filter((r) => r.site.gm)
  const sum = (f: (r: PayRow) => number) => gms.reduce((s, r) => s + f(r), 0)
  const missing = (what: string) => gms.filter((r) => r.pay.missing.includes(what)).length
  const coaching = gms.filter((r) => r.pay.conversion.belowMinimum)
  const regions = [...new Set(rows.map((r) => r.site.region))]
  const undecided = gms.some((r) => r.pay.cut == null)
  const th = 'px-3 py-2 text-right font-medium'
  const td = 'px-3 py-2 text-right tabular-nums'

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label={monthOver ? 'Estimated total' : 'Estimated total so far'} value={money(sum((r) => r.pay.total), 0)} note={`${gms.length} GMs`} />
        <Tile label="Conversion" value={money(sum((r) => r.pay.conversion.pay), 0)} note={missing('conversion') ? `${missing('conversion')} with no number yet` : `${coaching.length} below ${rules.conversion_minimum}%`} />
        <Tile label="Site audit" value={money(sum((r) => r.pay.audit.pay ?? 0), 0)} note={missing('site audit') ? `${missing('site audit')} not audited ${monthOver ? 'that month' : 'yet'}` : 'All audited'} />
        <Tile label="Membership book" value={money(sum((r) => r.pay.recharges.pay), 0)} note={`${sum((r) => r.pay.recharges.count ?? 0).toLocaleString('en-US')} recharges`} />
      </div>
      <p className="text-sm text-ink-muted">
        Estimates only. {!monthOver && 'The month isn\'t over, so these keep moving. '}
        {undecided && 'What a missed requirement takes off isn\'t decided yet, so nothing is taken off for one. '}
        A dash means there is nothing to go on yet, not zero.
        {liveFailed && ' The live conversion numbers did not load.'}
      </p>
      <div className="overflow-x-auto rounded-md border border-border bg-card">
        <table className="w-full min-w-[860px] text-sm">
          <thead>
            <tr className="border-b border-border text-xs text-ink-muted">
              <th className="sticky left-0 bg-card px-3 py-2 text-left font-medium">GM</th>
              <th className={th}>Conversion</th>
              <th className={th}>Site audit</th>
              <th className={th}>Recharges</th>
              <th className={th}>{monthOver ? 'Estimate' : 'Estimate so far'}</th>
              <th className="px-3 py-2 text-left font-medium">Requirements</th>
            </tr>
          </thead>
          {regions.map((region) => (
            <tbody key={region}>
              <tr className="bg-content">
                <th colSpan={6} scope="colgroup" className="px-3 py-1.5 text-left text-xs font-semibold text-ink"><span className="sticky left-3">{region}</span></th>
              </tr>
              {rows.filter((r) => r.site.region === region).map((r) => {
                const { conversion, audit, recharges } = r.pay
                return (
                  <tr key={r.site.id} className="border-b border-border last:border-0">
                    <td className="sticky left-0 bg-card px-3 py-1.5">
                      <button type="button" onClick={() => onOpen(r.site.id)} className="block w-36 text-left hover:underline">
                        <span className="block font-medium text-ink">{r.site.name}</span>
                        <span className="block truncate text-xs text-ink-muted">{r.site.gm ?? 'No GM named'}</span>
                      </button>
                    </td>
                    <td className={td}>
                      <Amount value={conversion.pct == null ? null : conversion.pay} sub={conversion.pct == null ? undefined : score2(conversion.pct)} warn={conversion.belowMinimum} />
                    </td>
                    <td className={td}>
                      <Amount value={audit.pay} sub={audit.score == null ? undefined : `${score2(audit.score)}${audit.safetyFailed ? ', Safety failed' : ''}`} warn={audit.pay === 0} />
                    </td>
                    <td className={td}>
                      <Amount value={recharges.count == null ? null : recharges.pay} sub={recharges.count?.toLocaleString('en-US')} />
                    </td>
                    <td className={cn(td, 'font-semibold text-ink')}>{r.site.gm ? money(r.pay.total) : <span className="font-normal text-ink-subtle">–</span>}</td>
                    <td className="whitespace-nowrap px-3 py-2"><OverallBadge row={r} /></td>
                  </tr>
                )
              })}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  )
}

function Amount({ value, sub, warn }: { value: number | null; sub?: string; warn?: boolean }) {
  if (value == null) return <span className="text-ink-subtle">–</span>
  return (
    <>
      <span className="block text-ink">{money(value)}</span>
      {sub && <span className={cn('block text-xs', warn ? 'text-warn' : 'text-ink-muted')}>{sub}</span>}
    </>
  )
}
