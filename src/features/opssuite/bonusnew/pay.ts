import { CURRENT_FORM, itemKey } from '@/features/opssuite/siteauditnew/form'
import { siteNumber } from '@/lib/queries/sitePerformance'
import type { BonusMark, BonusMonth, BonusRules, MonthAudit } from '@/lib/queries/bonusNew'

// What a GM's month is worth under the new program (pure): conversion + site audit + recharges.
//
// The audit is an Official one from Site Audits (Kevan, 2026-12-23), whose form and point values
// this uses: a sixth for each section, 3.125 points off for one failed item, the whole section once
// two or more fail, and any Safety failure loses the audit bonus. Audits on the old
// grading system don't pay anything here. The most it pays and the passing score come from the pay rules, so changing those
// also needs CURRENT_FORM.bonus, which the audit page shows its dollars from.

const PAY_FORM = CURRENT_FORM
export const paysBonus = (a: MonthAudit) => a.form === PAY_FORM.version
export const SECTION_WORTH = PAY_FORM.sectionPoints
export const ITEM_WORTH = PAY_FORM.itemPoints ?? 0
const TITLES: Record<string, string> = {
  prep_qc: 'Prep and QC', msa: 'MSA', site: 'Site', tunnel: 'Tunnel equipment and cleanliness', vacs: 'Vacs', site_walk: 'Site walk',
}

const ITEMS = new Map(PAY_FORM.sections.flatMap((s) => s.items.map((it) => [itemKey(s, it), { section: s.id, label: it.label.replace(/ \(.*\)$/, '').replace(' - ', ' ') }] as const)))
export const auditItemName = (key: string) => {
  const it = ITEMS.get(key)
  if (!it) return key
  return it.section === 'msa' ? `MSA ${it.label}` : it.label // Smile and Wave is rated for prep, QC and the MSA
}
const keysOf = (section: string) => [...ITEMS].filter(([, v]) => v.section === section).map(([k]) => k)

export type SectionScore = { title: string; failed: string[]; lost: number }
export type AuditScore = { score: number; sections: SectionScore[]; safety: string[]; attention: string[]; pay: number }

export function scoreAudit(ratings: MonthAudit['ratings'], rules: BonusRules): AuditScore {
  const bad = (k: string) => ratings[k] === 'fail' || (rules.attention_fails === true && ratings[k] === 'warn')
  const sections = PAY_FORM.sections.filter((s) => !s.failsAudit).map((s) => {
    const failed = keysOf(s.id).filter(bad)
    return { title: TITLES[s.id] ?? s.title, failed, lost: failed.length >= 2 ? SECTION_WORTH : failed.length * ITEM_WORTH }
  })
  const safety = keysOf('safety').filter(bad)
  const score = 100 - sections.reduce((n, s) => n + s.lost, 0)
  const passed = safety.length === 0 && score >= rules.audit_passing - 1e-9
  return {
    score, sections, safety,
    attention: [...ITEMS.keys()].filter((k) => ratings[k] === 'warn'),
    pay: passed ? cents((score / 100) * rules.audit_max) : 0,
  }
}

const cents = (n: number) => Math.round(n * 100) / 100

export const conversionPay = (pct: number, rules: BonusRules) =>
  [...rules.conversion_tiers].sort((a, b) => a.from - b.from).reduce((pay, t) => (pct >= t.from ? t.pay : pay), 0)

export type Estimate = {
  conversion: { pct: number | null; pay: number; soFar: boolean; belowMinimum: boolean; why: string }
  audit: { all: { audit: MonthAudit; result: AuditScore }[]; score: number | null; safetyFailed: boolean; pay: number | null }
  recharges: { count: number | null; pay: number; through: string | null }
  earned: number
  missing: string[] // parts with nothing to go on yet; they add nothing, they aren't zero
  cut: number | null // % of the month lost to misses; null when what a miss costs isn't decided
  disqualified: boolean
  total: number // after what's known to come off
}

const DAY = 86_400_000
export const centralDay = (at: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(at))

// % lost to one miss, or null when that rule is still to be decided.
export function missCost(m: BonusMark, rules: BonusRules): number | null {
  if (m.severity === 'disqualify') return 100
  if (m.severity === 'serious') return rules.serious_cut
  if (m.fixed_on && rules.correction_days != null
    && Date.parse(m.fixed_on) - Date.parse(centralDay(m.marked_at)) <= rules.correction_days * DAY) return 0
  return rules.routine_cut
}

export function estimate(m: BonusMonth, site: { id: string; name: string }, liveConversion: Map<number, number> | null): Estimate {
  const rules = m.rules
  const n = siteNumber(site.name)

  const entered = m.conversions.find((c) => c.location_id === site.id)?.pct
  const live = n == null ? undefined : liveConversion?.get(n)
  let pct: number | null = null
  let why = ''
  if (entered != null && entered > 100) why = `${entered}% was entered, which can't be right`
  else if (entered) pct = entered
  else if (!m.month_over && live) pct = live // 0 means the feed has nothing for the site
  else why = m.month_over ? 'Not entered on the Bonuses page' : 'No conversion for this site yet'
  const conversion = {
    pct, why, soFar: pct != null && !entered,
    pay: pct == null ? 0 : conversionPay(pct, rules),
    belowMinimum: pct != null && pct < rules.conversion_minimum,
  }

  const all = m.audits.filter((a) => a.location_id === site.id && paysBonus(a)).map((audit) => ({ audit, result: scoreAudit(audit.ratings, rules) }))
  const latest = all.at(-1)
  const low = all.reduce<(typeof all)[number] | undefined>((x, a) => (!x || a.result.pay < x.result.pay || (a.result.pay === x.result.pay && a.result.score < x.result.score) ? a : x), undefined)
  const used = rules.audit_pick === 'lowest' ? low : latest
  const avg = (f: (a: AuditScore) => number) => all.reduce((s, a) => s + f(a.result), 0) / all.length
  const audit = {
    all,
    score: !used ? null : rules.audit_pick === 'average' ? avg((a) => a.score) : used.result.score,
    safetyFailed: !!used && used.result.safety.length > 0,
    pay: !used ? null : rules.audit_pick === 'average' ? cents(avg((a) => a.pay)) : used.result.pay,
  }

  const r = n == null ? undefined : m.recharges.find((x) => x.site === n)
  const recharges = { count: r?.count ?? null, pay: cents((r?.count ?? 0) * rules.recharge_rate), through: r?.through ?? null }

  const costs = m.marks.filter((x) => x.location_id === site.id && x.result === 'not_met').map((x) => missCost(x, rules))
  const known = Math.min(100, costs.reduce<number>((s, c) => s + (c ?? 0), 0))
  const disqualified = m.marks.some((x) => x.location_id === site.id && x.severity === 'disqualify')
  const earned = cents(conversion.pay + (audit.pay ?? 0) + recharges.pay)
  return {
    conversion, audit, recharges, earned, disqualified,
    missing: [pct == null && 'conversion', audit.pay == null && 'site audit', recharges.count == null && 'recharges'].filter((x): x is string => !!x),
    cut: known >= 100 ? 100 : costs.includes(null) ? null : known,
    total: cents(earned * (1 - known / 100)),
  }
}

export const money = (n: number, digits = 2) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits })
export const score2 = (n: number) => `${(Math.round(n * 100) / 100).toFixed(2).replace(/\.00$/, '')}%`
