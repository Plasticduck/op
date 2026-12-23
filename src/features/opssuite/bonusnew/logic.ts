import { format, parseISO } from 'date-fns'
import { siteNumber } from '@/lib/queries/sitePerformance'
import type { BonusDepartment, BonusMark, BonusMonth, BonusRequirement } from '@/lib/queries/bonusNew'

// How a GM stands on the month's minimum requirements (pure).
//
// Nothing counts as met until its department signs the month off, so a department that hasn't
// looked yet never passes anyone. One requirement not met is enough to not qualify.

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

export type DeptState = 'missed' | 'met' | 'open'
export type DeptStatus = { state: DeptState; missed: number; excused: number; total: number; flags: number }
export type Overall = 'qualified' | 'not_qualified' | 'waiting' | 'no_gm'
export type GmRow = { site: Site; byDept: Map<string, DeptStatus>; overall: Overall; waitingOn: number; missed: number }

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
  const audits = new Map(m.audits.map((x) => [x.location_id, x]))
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
      } else if (kind === 'audit') {
        const a = audits.get(site.id)
        if (a) {
          const failed = (a.failed ?? []).includes(arg)
          out.push({ flag: failed, text: `Site audit ${day(a.date)}: ${sectionName(arg)} ${failed ? 'failed' : 'passed'}` })
        }
      }
    }
    return out
  }

  // The department's violations that no single requirement covers.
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
    for (const f of otherReports(site, d)) flags.add(f.text)
    return { state: missed ? 'missed' : d.signed_at || reqs.length === 0 ? 'met' : 'open', missed, excused, total: reqs.length, flags: flags.size }
  }

  function row(site: Site): GmRow {
    const byDept = new Map(m.departments.map((d) => [d.id, deptStatus(site, d)]))
    const all = [...byDept.values()]
    const missed = all.reduce((s, x) => s + x.missed, 0)
    const waitingOn = m.departments.filter((d) => !d.signed_at && reqsOf(d.id).length > 0).length
    return {
      site, byDept, missed, waitingOn,
      overall: !site.gm ? 'no_gm' : missed ? 'not_qualified' : waitingOn ? 'waiting' : 'qualified',
    }
  }

  return { marks, reqsOf, findings, otherReports, deptStatus, row }
}
export type Board = ReturnType<typeof buildBoard>

const sectionName = (s: string) =>
  s === 'VACS' ? 'Vacs' : s === 'SAFETY' ? 'Safety' : s === 'TUNNEL EQUIPMENT & CLEANLINESS' ? 'Tunnel equipment' : s
