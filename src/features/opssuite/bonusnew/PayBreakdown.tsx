import type { ReactNode } from 'react'
import { format, parseISO } from 'date-fns'
import { siteNumber } from '@/lib/queries/sitePerformance'
import type { BonusMonth } from '@/lib/queries/bonusNew'
import { laborText, type Site } from './logic'
import { auditItemName, money, score2, type Estimate } from './pay'

// Where one GM's estimate comes from.
export function PayBreakdown({ pay, month, site }: { pay: Estimate; month: BonusMonth; site: Site }) {
  const { conversion, audit, recharges } = pay
  const rules = month.rules
  const n = siteNumber(site.name)
  const hours = n == null ? undefined : month.hours?.find((h) => h.site === n)
  return (
    <section className="rounded-md border border-border">
      <div className="flex items-baseline justify-between gap-3 border-b border-border px-3 py-2.5">
        <h3 className="text-sm font-semibold text-ink">{month.month_over ? 'Estimated bonus' : 'Estimated bonus so far'}</h3>
        <span className="text-lg font-semibold tabular-nums text-ink">{money(pay.total)}</span>
      </div>
      <dl className="divide-y divide-border text-sm">
        <Part name="Conversion" amount={conversion.pct == null ? null : conversion.pay}>
          {conversion.pct == null ? conversion.why : `${score2(conversion.pct)}${conversion.soFar ? ' so far this month' : ''}`}
          {conversion.belowMinimum && <span className="block text-warn">Below {rules.conversion_minimum}%: operational review and coaching.</span>}
        </Part>
        <Part name="Site audit" amount={audit.pay}>
          {audit.all.length === 0 && 'No official Site Audit NEW submitted this month'}
          {audit.all.map(({ audit: a, result: r }) => (
            <div key={a.id} className="[&+&]:mt-2">
              <p>
                {format(parseISO(a.date), 'MMM d')}: {score2(r.score)}
                {r.safety.length > 0 ? ', failed on Safety' : r.score < rules.audit_passing ? `, under the ${rules.audit_passing}% needed` : ''}
              </p>
              {(r.safety.length > 0 || r.sections.some((s) => s.failed.length > 0)) && (
                <ul className="mt-0.5 list-disc pl-4">
                  {r.safety.length > 0 && <li className="text-danger">Safety: {r.safety.map(auditItemName).join(', ')}</li>}
                  {r.sections.filter((s) => s.failed.length > 0).map((s) => (
                    <li key={s.title}>{s.title}: {s.failed.map(auditItemName).join(', ')} ({s.failed.length > 1 ? 'section lost, ' : ''}-{s.lost.toFixed(2)} points)</li>
                  ))}
                </ul>
              )}
              {r.attention.length > 0 && <p className="mt-0.5">Needs attention: {r.attention.map(auditItemName).join(', ')}</p>}
            </div>
          ))}
        </Part>
        <Part name="Membership book" amount={recharges.count == null ? null : recharges.pay}>
          {recharges.count == null ? 'No recharge counts for this site'
            : `${recharges.count.toLocaleString('en-US')} recharges at ${money(rules.recharge_rate)}${!month.month_over && recharges.through ? `, through ${format(parseISO(recharges.through), 'MMM d')}` : ''}`}
        </Part>
        {pay.cut !== 0 && (
          <Part name="Requirements not met" amount={pay.cut == null ? null : pay.total - pay.earned}>
            {pay.disqualified ? 'Disqualified, so the month pays nothing.' : pay.cut == null ? 'What a miss takes off isn\'t decided yet, so nothing is taken off here.' : `${pay.cut}% taken off`}
          </Part>
        )}
      </dl>
      {hours && <p className="border-t border-border px-3 py-2.5 text-xs text-ink-muted">Labor, from iSolved with GM hours included: {laborText(hours)}</p>}
    </section>
  )
}

function Part({ name, amount, children }: { name: string; amount: number | null; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 px-3 py-2.5">
      <div className="min-w-0">
        <dt className="font-medium text-ink">{name}</dt>
        <dd className="mt-0.5 text-xs text-ink-muted">{children}</dd>
      </div>
      <dd className="shrink-0 tabular-nums text-ink">{amount == null ? '–' : money(amount)}</dd>
    </div>
  )
}
