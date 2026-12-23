import { format, parseISO } from 'date-fns'
import { siteNumber } from '@/lib/queries/sitePerformance'
import type { BonusDepartment, BonusMark, BonusMonth, BonusRequirement, SiteHours } from '@/lib/queries/bonusNew'
import { auditItemName } from './pay'

// How a GM stands on the month's minimum requirements (pure).
//
// Run by exception: a GM meets a requirement unless someone marks it not met. What Operator finds
// on its own waits as "to review" until the site's Regional Manager marks it not met, excused, or fine.

export type Site = { id: string; name: string; region: string; gm: string | null }

// GM names come from the current Bonuses page, typed by hand: "GM Ray Williams", "No GM", "NA".
export function gmName(siteManagers: unknown, locationId: string, period: string): string | null {
  const byMonth = (siteManagers as Record<string, { gm?: Record<string, unknown> }> | null | undefined)?.[locationId]?.gm
  if (!byMonth || typeof byMonth !== 'object') return null
  const last = Object.keys(byMonth).filter((k) => k <= period).sort().at(-1)
  const raw = last ? byMonth[last] : ''
  const name = typeof raw === 'string' ? raw.replace(/^\s*GM\b[\s:]*/i, '').trim() : ''
  return !name || /^(no gm|n\/?a|none|tbd|vacant)$/i.test(name) ? null : name
}

export type DeptState = 'missed' | 'review' | 'clear'
export type DeptStatus = { state: DeptState; missed: number; excused: number; total: number; review: number }
export type Overall = 'clear' | 'review' | 'missed' | 'disqualified' | 'no_gm'
export type GmRow = { site: Site; byDept: Map<string, DeptStatus>; overall: Overall; review: number; missed: number; fixed: number }

export type Finding = { flag: boolean; text: string }

const day = (d: string) => format(parseISO(d), 'MMM d')
const dayList = (dates: string[]) => {
  const shown = dates.slice(0, 5).map(day).join(', ')
  return dates.length > 5 ? `${shown} and ${dates.length - 5} more` : shown
}
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const shortType = (t: string) => t.replace(/ Violation$/, '')

export const markKey = (requirementId: string, locationId: string) => `${requirementId}|${locationId}`

export function buildBoard(m: BonusMonth) {
  const marks = new Map<string, BonusMark>(m.marks.map((x) => [markKey(x.requirement_id, x.location_id), x]))
  const labor = new Map(m.labor.map((x) => [x.site, x]))
  const cars = new Map(m.no_cars.map((x) => [x.site, x]))
  const hours = new Map((m.hours ?? []).map((x) => [x.site, x]))
  const verifiers = new Map(m.verifiers.map((x) => [x.location_id, x]))
  const active = m.requirements.filter((r) => !r.parked)
  const reqsOf = (departmentId: string) => active.filter((r) => r.department_id === departmentId)

  const violationsFor = (site: Site, d: BonusDepartment) =>
    m.violations.filter((v) => v.location_id === site.id && d.violation_department != null
      && v.department === d.violation_department && (!d.violation_types || d.violation_types.includes(v.type)))

  // What Operator already has on record that bears on one requirement at one site.
  function findings(site: Site, d: BonusDepartment, r: BonusRequirement): Finding[] {
    const n = siteNumber(site.name)
    const out: Finding[] = []
    for (const c of r.checks) {
      const at = c.indexOf(':')
      const kind = at < 0 ? c : c.slice(0, at)
      const arg = at < 0 ? '' : c.slice(at + 1)
      if (kind === 'violation') {
        for (const v of violationsFor(site, d)) {
          if (v.type === arg) out.push({ flag: true, text: `${shortType(v.type)} violation reported ${day(v.date)}` })
        }
      } else if (kind === 'missed_punches') {
        const l = n == null ? undefined : labor.get(n)
        if (l && l.days > 0) {
          out.push(l.missed_punches > 0
            ? { flag: true, text: `${plural(l.missed_punches, 'shift', 'shifts')} in iSolved with no clock-out` }
            : { flag: false, text: 'No missed clock-outs in iSolved' })
        }
      } else if (kind === 'gm_hours') {
        const l = n == null ? undefined : labor.get(n)
        if (l && l.days > 0) {
          out.push(l.gm_days === 0
            ? { flag: true, text: 'No GM hours in iSolved this month' }
            : { flag: false, text: `GM hours in iSolved on ${l.gm_days} of ${plural(l.days, 'day', 'days')}` })
        }
      } else if (kind === 'no_cars') {
        const x = n == null ? undefined : cars.get(n)
        if (!x || x.days === 0) out.push({ flag: false, text: 'No daily car counts for this site' })
        else if (x.dates.length === x.days) out.push({ flag: true, text: 'No cars washed on any day this month' })
        else if (x.dates.length > 0) out.push({ flag: true, text: `No cars washed on ${dayList(x.dates)}` })
        else out.push({ flag: false, text: 'Cars washed every day' })
      } else if (kind === 'audit_item') {
        for (const a of m.audits) {
          if (a.location_id === site.id && a.ratings[arg] === 'fail') out.push({ flag: true, text: `Site audit ${day(a.date)}: ${auditItemName(arg)} failed` })
        }
      } else if (kind === 'labor_model') {
        // Only sent to people with labor access. How far over is too far isn't decided, so it's shown, not flagged.
        const h = n == null ? undefined : hours.get(n)
        if (h) out.push({ flag: false, text: laborText(h) })
      }
    }
    return out
  }

  // The department's violations that no single requirement covers: shown, but nothing waits on them.
  function otherReports(site: Site, d: BonusDepartment): Finding[] {
    const covered = new Set(reqsOf(d.id).flatMap((r) => r.checks))
    return violationsFor(site, d)
      .filter((v) => !covered.has(`violation:${v.type}`))
      .map((v) => ({ flag: true, text: `${v.type === 'Other' ? 'A' : shortType(v.type)} violation reported ${day(v.date)}` }))
  }

  function deptStatus(site: Site, d: BonusDepartment): DeptStatus {
    const reqs = reqsOf(d.id)
    let missed = 0
    let excused = 0
    // Several requirements can point at the same record; count it once.
    const flags = new Set<string>()
    for (const r of reqs) {
      const mark = marks.get(markKey(r.id, site.id))
      if (mark?.result === 'not_met') missed++
      else if (mark?.result === 'excused') excused++
      if (!mark) for (const f of findings(site, d, r)) if (f.flag) flags.add(f.text)
    }
    return { state: missed ? 'missed' : flags.size ? 'review' : 'clear', missed, excused, total: reqs.length, review: flags.size }
  }

  function row(site: Site): GmRow {
    const byDept = new Map(m.departments.map((d) => [d.id, deptStatus(site, d)]))
    const all = [...byDept.values()]
    const missed = all.reduce((s, x) => s + x.missed, 0)
    const review = all.reduce((s, x) => s + x.review, 0)
    const mine = m.marks.filter((x) => x.location_id === site.id && x.result === 'not_met')
    return {
      site, byDept, missed, review, fixed: mine.filter((x) => x.fixed_on).length,
      overall: !site.gm ? 'no_gm' : mine.some((x) => x.severity === 'disqualify') ? 'disqualified' : missed ? 'missed' : review ? 'review' : 'clear',
    }
  }

  return { marks, verifiers, reqsOf, findings, otherReports, deptStatus, row }
}
export type Board = ReturnType<typeof buildBoard>

const whole = (n: number) => Math.round(n).toLocaleString('en-US')
export function laborText(h: SiteHours): string {
  const model = h.model_days > 0 && h.model_hours != null && h.hours_on_model_days != null
    ? `${whole(h.hours_on_model_days)} labor hours against ${whole(h.model_hours)} in the model, over the ${plural(h.model_days, 'day', 'days')} with a plan`
    : `${whole(h.hours)} labor hours; no plan from the model to compare`
  return `${model}. ${h.hours > 0 ? (h.cars / h.hours).toFixed(1) : '0'} cars per labor hour.`
}
