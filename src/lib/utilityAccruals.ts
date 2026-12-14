// Finance > Utility Accruals: reads the Utilities section of the emailed QuickBooks report
// (Profit & Loss by class, this month beside earlier ones) and suggests what to accrue.
// Pure: the caller hands over the sheet as rows of cells. Kevan's rules (2026-12-14): only
// the Utilities accounts, by location, flag zeros, negatives and unusually low bills,
// estimate from previous months, and no pumping at a closed wash. The FP&A model's closed months fill in history and are what it's tested against.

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

// `|| 0` turns -0 into 0, which would otherwise print as -0.00.
const cents = (n: number) => Math.round(n * 100) / 100 || 0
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
  prior: number | null // the month before, null when no report or closed month has it
  before: { month: string; amount: number }[] // previous months, newest first
  usual: number | null // what a month normally costs, null when there's nothing to go on
  flagged: boolean // zero or negative
  low: boolean // a bill, but far under the usual
  over: number // on a negative or low line: how far last month ran over the usual, already taken off below
  short: number // on a low line, what it would take to reach the usual
  accrue: number | null // null on a flagged line = no estimate, someone has to decide
}
export type UtilityRow = { location: string; cells: UtilityCell[]; booked: number; accrue: number }

const LOOK_BACK = 3
// Low means under two thirds of both the usual month and the same month last year (so a
// spring gas bill doesn't count), by enough to matter. Over the FP&A's closed months that
// is about 7 lines a month. Most were followed by another low bill, not a catch-up, so a low
// line is for someone to check and isn't an accrual by itself.
const LOW = 2 / 3
const LOW_MIN = 100
const PUMPING = '70087'

// The middle of the last three months: one odd month (a catch-up bill, a reversal) doesn't
// move it the way an average or "same as last month" would.
function middle(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b)
  const i = Math.floor(s.length / 2)
  return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2
}

// `report` is the month being closed. `all` is every report received, newest first: a past
// month is read from the newest one that has it, since that's after its bills were booked.
// `closed` says whether a wash was shut for a month.
export function suggestAccruals(
  report: ParsedReport, all: ParsedReport[], closed: (location: string, month: string) => boolean = () => false,
): { rows: UtilityRow[]; months: string[] } {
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

  const there = (month: string, location: string) => past.get(month)?.locations.some((l) => siteKey(l) === siteKey(location)) ?? false
  const lastMonth = monthBefore(report.month)
  const yearAgo = `${+report.month.slice(0, 4) - 1}${report.month.slice(4)}`

  const rows = washes(report).map((location): UtilityRow => {
    const shut = closed(location, report.month)
    const cells = UTILITIES.map(({ gl }): UtilityCell => {
      const booked = read(report, report.month, location, gl) ?? 0
      const prior = there(lastMonth, location) ? read(past.get(lastMonth)!, lastMonth, location, gl) ?? 0 : null
      const before = months.flatMap((month) => {
        // A location missing from an old report wasn't open yet, which isn't a zero.
        if (!there(month, location)) return []
        // Once a wash reopens, the months it was shut say nothing about a normal one.
        if (!shut && closed(location, month)) return []
        return [{ month, amount: read(past.get(month)!, month, location, gl) ?? 0 }]
      })
      const mid = before.length ? cents(middle(before.map((b) => b.amount))) : null
      const usual = mid !== null && mid > 0 ? mid : null
      // A zero is only a missing bill if there's ever anything here.
      const flagged = booked < 0 || (booked === 0 && (before.length === 0 || before.some((b) => b.amount !== 0)))
      // A negative is last month's accrual reversed with no bill behind it yet, so it takes
      // the usual amount plus what was reversed to leave a normal month. Unless last month
      // ran high: then the negative is at least partly that month being corrected (both of
      // October 2026's were), and accruing the whole of it would book the cost twice.
      // Nothing is pumped at a closed wash, so none is due, and a negative is an earlier
      // accrual coming off. Filling it back in would book pumping that never happened.
      if (shut && gl === PUMPING) return { gl, booked, prior, before, usual: 0, flagged: booked < 0, low: false, over: 0, short: 0, accrue: booked < 0 ? 0 : null }
      const last = before.find((b) => b.month === lastMonth)
      const ran = usual !== null && last ? Math.max(0, cents(last.amount - usual)) : 0
      const short = usual !== null ? cents(usual - booked - ran) : 0
      const lastYear = there(yearAgo, location) ? read(past.get(yearAgo)!, yearAgo, location, gl) ?? 0 : 0
      const low = booked > 0 && usual !== null && booked < LOW * usual && short >= LOW_MIN && !(lastYear > 0 && booked >= LOW * lastYear)
      return {
        gl, booked, prior, before, usual, flagged, low,
        over: booked < 0 || low ? ran : 0,
        short: low ? short : 0,
        accrue: flagged && usual !== null ? Math.max(0, cents(usual - booked - (booked < 0 ? ran : 0))) : null,
      }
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
export const siteKey = (location: string) => location.match(/^\d{2}/)?.[0] ?? location

// One name per wash. QuickBooks has two for site 8 (IBA beside Odessa Tres Hermanas); amounts
// are added up by number, so listing both would show, and accrue, the same money twice. The
// name with the bills on it is the one kept.
function washes(report: ParsedReport): string[] {
  const size = new Map<string, number>()
  for (const l of report.lines) size.set(l.location, (size.get(l.location) ?? 0) + Math.abs(l.amount))
  const names = new Map<string, string>()
  for (const l of report.locations) {
    const had = names.get(siteKey(l))
    if (had === undefined || (size.get(l) ?? 0) > (size.get(had) ?? 0)) names.set(siteKey(l), l)
  }
  return [...names.values()]
}

export const monthBefore = (m: string) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5) - 2, 15)).toISOString().slice(0, 7)

// ---- The FP&A model ----------------------------------------------------------------

export type FpaLine = { month: string; qb_class: string | null; gl: string | null; amount: number }

// The model's QuickBooks lines, as one report per closed month, newest first. One per month
// so a wash that hadn't opened yet is missing from that month rather than zero in it.
export function fpaMonths(rows: FpaLine[]): ParsedReport[] {
  const byMonth = new Map<string, UtilityLine[]>()
  for (const r of rows) {
    const location = text(r.qb_class)
    if (!isLocation(location) || !UTILITIES.some((u) => u.gl === r.gl)) continue
    const month = r.month.slice(0, 7)
    byMonth.set(month, [...(byMonth.get(month) ?? []), { month, location, gl: r.gl!, amount: r.amount }])
  }
  return [...byMonth].sort((a, b) => b[0].localeCompare(a[0])).map(([month, lines]) => ({
    month, months: [month], locations: [...new Set(lines.map((l) => l.location))].sort(), lines, mismatches: [],
  }))
}

const totals = (r: ParsedReport, month: string) => {
  const t = new Map<string, number>()
  for (const l of r.lines) {
    if (l.month !== month) continue
    const k = `${siteKey(l.location)}|${l.gl}`
    t.set(k, cents((t.get(k) ?? 0) + l.amount))
  }
  return t
}

export type Difference = { month: string; location: string; gl: string; report: number; fpa: number }

// The report's earlier months against the model's. They come from the same books, so a
// difference is something booked or changed after the model was loaded.
export function compareToFpa(report: ParsedReport, model: ParsedReport[]): { months: string[]; checked: number; differences: Difference[] } {
  const differences: Difference[] = []
  const months: string[] = []
  let checked = 0
  for (const month of report.months) {
    const closed = model.find((m) => m.month === month)
    if (!closed) continue
    months.push(month)
    const ours = totals(report, month), theirs = totals(closed, month)
    const here = washes(report)
    for (const location of [...here, ...washes(closed).filter((l) => !here.some((x) => siteKey(x) === siteKey(l)))]) {
      for (const { gl } of UTILITIES) {
        const k = `${siteKey(location)}|${gl}`
        const a = ours.get(k) ?? 0, b = theirs.get(k) ?? 0
        checked++
        if (Math.abs(a - b) >= 0.01) differences.push({ month, location, gl, report: a, fpa: b })
      }
    }
  }
  return { months, checked, differences }
}

// How many of the 12 months before `month` had a bill, for telling a late bill from one that
// only comes every few months. Null with less than a year to count.
export function billedMonths(model: ParsedReport[], month: string, location: string, gl: string): number | null {
  const year = model.filter((m) => m.month < month).slice(0, 12)
  if (year.length < 12 || !year.every((m) => m.locations.some((l) => siteKey(l) === siteKey(location)))) return null
  return year.filter((m) => (totals(m, m.month).get(`${siteKey(location)}|${gl}`) ?? 0) !== 0).length
}

export type EstimateTest = { gl: string; actual: number; estimate: number; miss: number }

// What the usual month would have said for each closed month, against what was booked.
// `miss` adds up every line's error, so highs and lows don't cancel out.
export function testEstimate(model: ParsedReport[]): { months: string[]; byUtility: EstimateTest[] } {
  const byUtility: EstimateTest[] = UTILITIES.map(({ gl }) => ({ gl, actual: 0, estimate: 0, miss: 0 }))
  const months: string[] = []
  model.slice(0, 12).forEach((closed, i) => {
    if (model.length < i + 1 + LOOK_BACK) return
    months.push(closed.month)
    for (const row of suggestAccruals(closed, model).rows) {
      row.cells.forEach((c, n) => {
        if (c.before.length < LOOK_BACK) return // a new wash has no usual month yet
        const t = byUtility[n]
        t.actual += c.booked
        t.estimate += c.usual ?? 0
        t.miss += Math.abs((c.usual ?? 0) - c.booked)
      })
    }
  })
  return { months, byUtility }
}
