// iSolved roster + timecards -> one line per hourly employee per site.

// deno-lint-ignore no-explicit-any
export type Any = any

export type EmployeeLine = {
  site: string // MW15, Corporate, Spotless or Unassigned
  employeeId: string | null // iSolved's employee number, leading zeros kept; null = iSolved has none
  name: string
  wage: number | null // null = no hourly wage in iSolved
  hours: number
  overtimeHours: number
  laborCost: number | null
}

const OT_MULTIPLIER = 1.5

// Timecard "Location" labor code: NN -> MWNN, COR -> Corporate, SPO -> Spotless.
function siteLabel(code: string): string {
  if (!code) return 'Unassigned'
  if (/^\d+$/.test(code)) return 'MW' + code.padStart(2, '0')
  const u = code.toUpperCase()
  return u === 'COR' ? 'Corporate' : u === 'SPO' ? 'Spotless' : code
}
const isPto = (p: Any) => /pto/i.test(String(p.payItemName ?? '')) || String(p.payItemCode) === '03'
const round = (n: number) => Math.round(n * 100) / 100

export function employeeLines(roster: Any[], timecards: Any[]): EmployeeLine[] {
  // A timecard can carry the employee number, iSolved's own row id, or both.
  const byNumber = new Map<string, Any>()
  const byId = new Map<string, Any>()
  for (const e of roster) {
    if (e.employeeNumber != null) byNumber.set(String(e.employeeNumber), e)
    if (e.id != null) byId.set(String(e.id), e)
  }
  const lines = new Map<string, EmployeeLine>()
  for (const r of timecards) {
    const person = byNumber.get(String(r.employeeNumber)) ?? byId.get(String(r.employeeId))
    if (person?.payType === 'Salary') continue
    // Never the row id: it isn't the Employee ID payroll uses.
    const employeeId = String(r.employeeNumber ?? person?.employeeNumber ?? '').trim() || null
    const name = [r.employeeFirstName, r.employeeLastName].filter(Boolean).join(' ').trim() || employeeId || 'No name'
    const wage = Number(person?.hourlyRate) > 0 ? Number(person.hourlyRate) : null
    for (const t of r.timecardData ?? []) {
      const site = siteLabel(String((t.labors ?? []).find((l: Any) => l.laborTitle === 'Location')?.laborValue ?? ''))
      for (const p of t.payItems ?? []) {
        const hours = Number(p.payItemHours) || 0
        if (!hours || isPto(p)) continue
        const key = `${site}|${employeeId ?? 'row:' + r.employeeId}`
        const line = lines.get(key) ?? { site, employeeId, name, wage, hours: 0, overtimeHours: 0, laborCost: null }
        line.hours += hours
        if (/overtime/i.test(String(p.payItemName ?? ''))) line.overtimeHours += hours
        lines.set(key, line)
      }
    }
  }
  return [...lines.values()]
    .map((l) => ({
      ...l,
      hours: round(l.hours),
      overtimeHours: round(l.overtimeHours),
      laborCost: l.wage == null ? null : round(l.wage * (l.hours + l.overtimeHours * (OT_MULTIPLIER - 1))),
    }))
    .filter((l) => l.hours > 0)
    .sort((a, b) => a.site.localeCompare(b.site) || a.name.localeCompare(b.name))
}
