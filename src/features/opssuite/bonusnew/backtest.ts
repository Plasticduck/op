import type { GmBonusBase, GmBonusMonth } from '@/lib/queries/gmBonus'
import type { BonusMonth } from '@/lib/queries/bonusNew'
import { computeGmBonus, lifetimeAvgDelta, lifetimeAvgGoal, membershipLevels, type LevelCounts } from '@/lib/gmBonus'
import { estimate } from './pay'
import type { Site } from './logic'

// The new program on months that already happened, next to what today's formula comes to (pure).
// Audits on the program's own form (Site Audits form 2) only started in late December 2026, so earlier months can't be scored:
// each GM is shown without an audit bonus and with a perfect one, which is the range they'd land in.

export type BacktestData = { periods: { period: string; month: BonusMonth }[]; gmMonths: GmBonusMonth[]; gmBases: GmBonusBase[] }
export type BacktestRow = {
  site: Site
  months: number // months with a GM named; the rest are left out, as today's bonus does
  conversion: number
  book: number
  recharges: number
  low: number
  high: number
  today: number
  oneTime: number // the part of `today` that is one-time $1,500 awards
  gaps: string[]
}

const counts = (x: LevelCounts) => ({ mighty_count: x.mighty_count, super_count: x.super_count, wonder_count: x.wonder_count, fourth_count: x.fourth_count })
const before = (period: string) => {
  const [y, m] = period.split('-').map(Number)
  return m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, '0')}-01`
}

// What the current Bonuses page comes to for the GM: the same formula and inputs, an override first.
export function todaysPay(d: Pick<BacktestData, 'gmMonths' | 'gmBases'>, site: { id: string; name: string }, period: string): { total: number; oneTime: number } | null {
  const row = d.gmMonths.find((m) => m.location_id === site.id && m.period === period)
  if (!row) return null
  if (row.under_construction) return { total: 0, oneTime: 0 }
  if (row.gm_override != null) return { total: Number(row.gm_override), oneTime: 0 }
  const prev = d.gmMonths.find((m) => m.location_id === site.id && m.period === before(period))
  const base = (kind: string) => d.gmBases.filter((b) => b.location_id === site.id && b.kind === kind && b.effective_from <= period)
    .sort((a, b) => a.effective_from.localeCompare(b.effective_from)).at(-1)
  const members = base('membership')
  const avg = base('avg')
  const r = computeGmBonus({
    current: { ...counts(row), avg_mos: Number(row.avg_mos), churn_pct: Number(row.churn_pct), conversion_pct: Number(row.conversion_pct) },
    previous: prev ? counts(prev) : null,
    membershipBase: members ? counts(members) : null,
    avgBase: avg ? Number(avg.avg_mos) : null,
    avgMonthsGoal: lifetimeAvgGoal(site.name),
    avgMonthsDelta: lifetimeAvgDelta(site.name),
    levels: membershipLevels(site.name),
  })
  return { total: r.gmTotal, oneTime: r.oneTimeTotal }
}

export function backtest(d: BacktestData, sites: Site[], gmAt: (siteId: string, period: string) => string | null, monthName: (p: string) => string): BacktestRow[] {
  return sites.flatMap((site) => {
    const row: BacktestRow = { site, months: 0, conversion: 0, book: 0, recharges: 0, low: 0, high: 0, today: 0, oneTime: 0, gaps: [] }
    for (const { period, month } of d.periods) {
      if (!gmAt(site.id, period)) continue
      const e = estimate(month, site, null)
      const today = todaysPay(d, site, period)
      row.months++
      row.conversion += e.conversion.pay
      row.book += e.recharges.pay
      row.recharges += e.recharges.count ?? 0
      row.low += e.conversion.pay + e.recharges.pay
      row.high += e.conversion.pay + e.recharges.pay + month.rules.audit_max
      row.today += today?.total ?? 0
      row.oneTime += today?.oneTime ?? 0
      if (e.conversion.pct == null) row.gaps.push(`${monthName(period)}: conversion ${e.conversion.why.startsWith('Not') ? 'not entered' : `entered as ${e.conversion.why.split(' ')[0]}`}`)
      if (e.recharges.count == null) row.gaps.push(`${monthName(period)}: no recharge counts`)
    }
    return row.months ? [row] : []
  })
}
