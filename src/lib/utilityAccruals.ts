// Finance > Utility Accruals: reads the Utilities section of the emailed QuickBooks report
// (Profit & Loss by class, this month beside earlier ones) and suggests what to accrue.
// Pure: the caller hands over the sheet as rows of cells. Kevan's rules (2026-12-14): only
// the Utilities accounts, by location, flag zeros and negatives, estimate from previous
// months, and take everything from these reports, never from the FP&A model.

export const UTILITIES = [
  { gl: '70085', name: 'Phone' },
  { gl: '70086', name: 'Internet' },
  { gl: '70087', name: 'Pumping' },
  { gl: '70088', name: 'Electric' },
  { gl: '70089', name: 'Garbage & Recycling' },
  { gl: '70090', name: 'Gas' },
  { gl: '70091', name: 'Water/Storm/Sewer' },
] as const
const TOTAL = /^total\s+70084\b/i

export type UtilityLine = { month: string; location: string; gl: string; amount: number }
export type ParsedReport = {
  month: string // the month the report is for, YYYY-MM
  months: string[] // every month on it, newest first
  locations: string[] // in the report's order
  lines: UtilityLine[]
  mismatches: string[] // locations whose lines don't add up to the report's own total
}

const cents = (n: number) => Math.round(n * 100) / 100
const text = (c: unknown) => String(c ?? '').replace(/\s+/g, ' ').trim()

// QuickBooks writes a month as "Nov 26". Anything else on that row ("$ Change") is ignored.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
export function monthOf(c: unknown): string | null {
  const m = text(c).toLowerCase().match(/^([a-z]{3})[a-z]* '?(\d{2}|\d{4})$/)
  const i = m ? MONTHS.indexOf(m[1]) : -1
  return m && i >= 0 ? `${m[2].length === 2 ? '20' + m[2] : m[2]}-${String(i + 1).padStart(2, '0')}` : null
}

function amountOf(c: unknown): number | null {
  if (typeof c === 'number') return Number.isFinite(c) ? c : null
  const t = text(c).replace(/[$,]/g, '')
  if (!t) return 0 // QuickBooks can leave a zero blank
  const n = Number(t.replace(/^\((.*)\)$/, '-$1').replace(/^(.*)-$/, '-$1'))
  return Number.isFinite(n) ? n : null
}

// One sheet. Null when it isn't this report (QuickBooks adds a tips sheet to its exports).
export function parseUtilitySheet(rows: unknown[][]): ParsedReport | null {
  const head = rows.findIndex((r) => (r ?? []).filter((c) => monthOf(c)).length >= 1)
  if (head < 0) return null

  // The location sits on a row above, over the first of its columns.
  const named = rows.slice(0, head).reverse().find((r) => (r ?? []).some((c, i) => i > 0 && /^\d{2}\s*-/.test(text(c)))) ?? []
  const columns: { at: number; month: string; location: string }[] = []
  let location = ''
  const width = Math.max(rows[head].length, named.length)
  for (let i = 0; i < width; i++) {
    location = text(named[i]) || location
    const month = monthOf(rows[head][i])
    if (month && isLocation(location)) columns.push({ at: i, month, location })
  }
  if (!columns.length) return null
  // A month twice under one location means the headings don't line up with the columns, and
  // one wash's bills would land on another.
  if (new Set(columns.map((c) => `${c.location}|${c.month}`)).size !== columns.length) {
    throw new Error("The report's columns aren't laid out as expected, so nothing was read from it.")
  }
  const firstAmount = Math.min(...columns.map((c) => c.at))

  const lines: UtilityLine[] = []
  let total: unknown[] | null = null
  for (const r of rows.slice(head + 1)) {
    const label = text((r ?? []).slice(0, firstAmount).find((c) => text(c)))
    if (TOTAL.test(label)) { total = r; break }
    const gl = label.match(/^(\d{5})\b/)?.[1]
    if (!gl || !UTILITIES.some((u) => u.gl === gl)) continue
    for (const c of columns) {
      const amount = amountOf(r[c.at])
      if (amount === null) throw new Error(`Couldn't read the amount for ${c.location}, ${label}.`)
      lines.push({ month: c.month, location: c.location, gl, amount: cents(amount) })
    }
  }
  if (!lines.length) return null

  const bad = new Set<string>()
  for (const c of columns) {
    const sum = lines.filter((l) => l.location === c.location && l.month === c.month).reduce((a, l) => a + l.amount, 0)
    const said = total ? amountOf(total[c.at]) : null
    if (said === null || Math.abs(cents(sum) - said) >= 0.01) bad.add(c.location)
  }
  const months = [...new Set(columns.map((c) => c.month))].sort().reverse()
  return { month: months[0], months, locations: [...new Set(columns.map((c) => c.location))], lines, mismatches: [...bad] }
}

// "01 - First St", "22- Second St": a wash. Corporate and TOTAL aren't.
const isLocation = (s: string) => /^\d{2}\s*-/.test(s)

// ---- What to accrue ---------------------------------------------------------------

export type UtilityCell = {
  gl: string
  booked: number
  before: { month: string; amount: number }[] // previous months, newest first
  usual: number | null // what a month normally costs, null when there's nothing to go on
  flagged: boolean
  accrue: number | null // null on a flagged line = no estimate, someone has to decide
}
export type UtilityRow = { location: string; cells: UtilityCell[]; booked: number; accrue: number }

const LOOK_BACK = 3

// The middle of the last three months: one odd month (a catch-up bill, a reversal) doesn't
// move it the way an average or "same as last month" would.
function middle(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b)
  const i = Math.floor(s.length / 2)
  return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2
}

// `report` is the month being closed. `all` is every report received, newest first: a past
// month is read from the newest one that has it, since that's after its bills were booked.
export function suggestAccruals(report: ParsedReport, all: ParsedReport[]): { rows: UtilityRow[]; months: string[] } {
  const past = new Map<string, ParsedReport>()
  for (const r of [...all, report]) for (const m of r.months) if (m < report.month && !past.has(m)) past.set(m, r)
  const months = [...past.keys()].sort().reverse().slice(0, LOOK_BACK)
  const index = new Map<ParsedReport, Map<string, number>>()
  const read = (r: ParsedReport, month: string, location: string, gl: string): number | undefined => {
    let ix = index.get(r)
    if (!ix) {
      ix = new Map()
      for (const l of r.lines) {
        const k = `${l.month}|${siteKey(l.location)}|${l.gl}`
        ix.set(k, (ix.get(k) ?? 0) + l.amount)
      }
      index.set(r, ix)
    }
    return ix.get(`${month}|${siteKey(location)}|${gl}`)
  }

  const rows = report.locations.map((location): UtilityRow => {
    const cells = UTILITIES.map(({ gl }): UtilityCell => {
      const booked = read(report, report.month, location, gl) ?? 0
      const before = months.flatMap((month) => {
        // A location missing from an old report wasn't open yet, which isn't a zero.
        if (!past.get(month)!.locations.some((l) => siteKey(l) === siteKey(location))) return []
        return [{ month, amount: read(past.get(month)!, month, location, gl) ?? 0 }]
      })
      const mid = before.length ? cents(middle(before.map((b) => b.amount))) : null
      const usual = mid !== null && mid > 0 ? mid : null
      // A zero is only a missing bill if there's ever anything here.
      const flagged = booked < 0 || (booked === 0 && (before.length === 0 || before.some((b) => b.amount !== 0)))
      // A negative is last month's accrual reversed with no bill behind it yet, so it takes
      // the usual amount plus what was reversed to leave a normal month.
      return { gl, booked, before, usual, flagged, accrue: flagged && usual !== null ? cents(usual - booked) : null }
    })
    return {
      location,
      cells,
      booked: cents(cells.reduce((a, c) => a + c.booked, 0)),
      accrue: cents(cells.reduce((a, c) => a + (c.accrue ?? 0), 0)),
    }
  })
  return { rows, months }
}

// The same wash on two reports, even if its class was renamed in between.
const siteKey = (location: string) => location.match(/^\d{2}/)?.[0] ?? location
