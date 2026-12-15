import { number, STYLE, styledXlsx, text, type Zip } from './styledXlsx.ts'

// The Excel files Finance > Utility Accruals makes. Months are YYYY-MM.

const cents = (n: number) => Math.round(n * 100) / 100

// ---- Journal entry ------------------------------------------------------------------
// Laid out like the one accounting already books from (Kevan's JE.xlsx, 2026-12-14): a debit
// to the utility and a credit to Utilities Payable for each accrual, by location, with totals.

export type JournalLine = { gl: string; location: string | number; amount: number }

// The names on accounting's entry, shorter than the QuickBooks account names.
const ACCOUNTS: Record<string, string> = {
  70085: 'Phone', 70086: 'Internet', 70087: 'Pumping', 70088: 'Electric', 70089: 'Garbage', 70090: 'Gas', 70091: 'Water',
}
const PAYABLE = 'Utilities Payable'
const FIRST_ROW = 10

const place = (at: string, v: string | number) => (typeof v === 'number' ? number(at, v) : text(at, v))
// The month's last day, the way Excel counts dates.
const monthEnd = (month: string) => Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0) / 86400000 + 25569

export function journalFile(month: string, lines: JournalLine[], zip: Zip): Uint8Array {
  const rows = [
    { n: 1, cells: [text('A1', 'MightyWash Operations', STYLE.bold)] },
    { n: 2, cells: [text('A2', 'Month End Utilities Review/Accrual', STYLE.bold)] },
    { n: 3, cells: [text('A3', 'As of the month end', STYLE.bold), number('D3', monthEnd(month), STYLE.date)] },
    { n: 9, cells: ['GL Account', 'Account Name', 'Location', 'Debit', 'Credit'].map((h, i) => text(`${'ABCDE'[i]}9`, h, STYLE.bold)) },
  ]
  let n = FIRST_ROW
  for (const l of lines) {
    rows.push({ n, cells: [number(`A${n}`, Number(l.gl)), text(`B${n}`, ACCOUNTS[l.gl] ?? l.gl), place(`C${n}`, l.location), number(`D${n}`, l.amount, STYLE.dollars)] })
    rows.push({ n: n + 1, cells: [text(`B${n + 1}`, PAYABLE), place(`C${n + 1}`, l.location), number(`E${n + 1}`, l.amount, STYLE.dollars)] })
    n += 2
  }
  // Summed by Excel, so the totals follow if someone edits a line before booking it.
  const total = cents(lines.reduce((a, l) => a + l.amount, 0))
  rows.push({ n: n + 2, cells: ['D', 'E'].map((c) => number(`${c}${n + 2}`, total, STYLE.dollars, `SUM(${c}${FIRST_ROW}:${c}${n - 1})`)) })
  return styledXlsx({ name: 'JE', widths: [11.5, 17, 10.5, 13.5, 13.5], rows }, zip)
}

// The two tables below are built from a starting row, so each can be a file of its own or
// share one sheet with the other (combinedFile).
type Row = { n: number; cells: string[] }
type Part = { rows: Row[]; widths: number[]; merges: string[]; end: number }
const col = (i: number) => String.fromCharCode(65 + i)

// ---- To accrue ----------------------------------------------------------------------
// The page's "To accrue" table: the month, the months the estimate is made from, the usual
// month and the accrual. The notes the page shows under a line get a column of their own, last,
// so the amounts sit together and can be filtered.

export type AccrualLine = { location: string; utility: string; booked: number; before: (number | null)[]; usual: number | null; accrue: number | null; notes: string[] }
type AccrualNames = { month: string; before: { name: string; fpa: boolean }[] }

// `notes` is the Notes column, the one the combined sheet lets run over into the next.
function accrualPart(names: AccrualNames, lines: AccrualLine[], top: number): Part & { first: number; notes: number } {
  const usual = col(3 + names.before.length), accrue = col(4 + names.before.length), notes = 5 + names.before.length
  const heads = ['Location', 'Utility', names.month, ...names.before.map((b) => (b.fpa ? `${b.name} (FP&A)` : b.name)), 'Usual month', 'Accrue', 'Notes']
  const head = top + 4, first = head + 1, end = first + lines.length
  const widths = [30, 22, 12, ...names.before.map(() => 15), 13, 13, 45]
  const title = { n: top, cells: [text(`A${top}`, `Utilities to accrue, ${names.month}`, STYLE.bold)] }
  if (!lines.length) {
    return { rows: [title, { n: top + 1, cells: [text(`A${top + 1}`, 'Nothing to accrue: every utility with a bill in earlier months has one this month.', STYLE.muted)] }], widths, merges: [], end: top + 1, first, notes }
  }
  const rows = [
    title,
    { n: top + 1, cells: [text(`A${top + 1}`, 'Zero or negative, where there has been a bill in the months before. A line with no estimate is not in the total.', STYLE.muted)] },
    ...(names.before.some((b) => b.fpa) ? [{ n: top + 2, cells: [text(`A${top + 2}`, 'Months marked (FP&A) come from the FP&A model, where no emailed report covers them.', STYLE.muted)] }] : []),
    { n: head, cells: heads.map((h, i) => text(`${col(i)}${head}`, h, i < 2 || i === notes ? STYLE.bold : STYLE.boldRight)) },
    ...lines.map((l, i) => {
      const n = first + i
      return {
        n,
        cells: [
          text(`A${n}`, l.location),
          text(`B${n}`, l.utility),
          number(`C${n}`, l.booked, STYLE.red),
          // Blank, not zero, for a month with nothing to show, as on the page.
          ...l.before.flatMap((b, j) => (b === null ? [] : [number(`${col(3 + j)}${n}`, b, STYLE.mutedAmount)])),
          ...(l.usual === null ? [] : [number(`${usual}${n}`, l.usual, STYLE.amount)]),
          l.accrue === null ? text(`${accrue}${n}`, 'No estimate', STYLE.yellow) : number(`${accrue}${n}`, l.accrue, STYLE.boldAmount),
          ...(l.notes.length ? [text(`${col(notes)}${n}`, l.notes.join('; '), STYLE.muted)] : []),
        ],
      }
    }),
    // Summed by Excel, so the total follows an edited line; SUM skips "No estimate", as the page's total does.
    { n: end, cells: [text(`A${end}`, 'Total', STYLE.bold), number(`${accrue}${end}`, cents(lines.reduce((a, l) => a + (l.accrue ?? 0), 0)), STYLE.boldAmount, `SUM(${accrue}${first}:${accrue}${end - 1})`)] },
  ]
  return { rows, widths, merges: [], end, first, notes }
}

export function accrualsFile(names: AccrualNames, lines: AccrualLine[], zip: Zip): Uint8Array {
  const a = accrualPart(names, lines, 1)
  return styledXlsx({ name: 'To accrue', widths: a.widths, rows: a.rows, freeze: a.first }, zip)
}

// ---- Utilities by location ----------------------------------------------------------
// The page's grid with the month before beside each amount, the way the QuickBooks report has
// it. The red and yellow are the page's, so they're only on the month itself.

export type GridRow = { location: string; cells: { booked: number; prior: number | null; flagged: boolean; low: boolean }[] }
type GridNames = { month: string; prior: string }

function gridPart(names: GridNames, utilities: string[], grid: GridRow[], top: number): Part & { first: number } {
  // Two columns each from B: the month, then the one before.
  const now = (i: number) => col(1 + i * 2)
  const before = (i: number) => col(2 + i * 2)
  const groups = [...utilities, 'Total'], total = utilities.length
  const head = top + 3, sub = top + 4, first = top + 5
  const rows = [
    { n: top, cells: [text(`A${top}`, `Utilities by location, ${names.month} and ${names.prior}`, STYLE.bold)] },
    { n: top + 1, cells: [text(`A${top + 1}`, `For ${names.month}, red is zero or negative and yellow is unusually low.`, STYLE.muted)] },
    { n: head, cells: groups.map((u, i) => text(`${now(i)}${head}`, u, STYLE.boldCenter)) },
    { n: sub, cells: [text(`A${sub}`, 'Location', STYLE.bold), ...groups.flatMap((_, i) => [text(`${now(i)}${sub}`, names.month, STYLE.boldRight), text(`${before(i)}${sub}`, names.prior, STYLE.boldRight)])] },
    ...grid.map((r, i) => {
      const n = first + i
      const add = (at: (i: number) => string) => utilities.map((_, j) => `${at(j)}${n}`).join('+')
      const priors = r.cells.flatMap((c) => (c.prior === null ? [] : [c.prior]))
      return {
        n,
        cells: [
          text(`A${n}`, r.location),
          ...r.cells.flatMap((c, j) => [
            number(`${now(j)}${n}`, c.booked, c.flagged ? STYLE.red : c.low ? STYLE.yellow : STYLE.amount),
            // Blank, not zero, for a wash that wasn't open yet.
            ...(c.prior === null ? [] : [number(`${before(j)}${n}`, c.prior, STYLE.mutedAmount)]),
          ]),
          number(`${now(total)}${n}`, cents(r.cells.reduce((a, c) => a + c.booked, 0)), STYLE.boldAmount, add(now)),
          ...(priors.length ? [number(`${before(total)}${n}`, cents(priors.reduce((a, p) => a + p, 0)), STYLE.mutedAmount, add(before))] : []),
        ],
      }
    }),
  ]
  return {
    rows, widths: [30, ...groups.flatMap(() => [12, 12])], merges: groups.map((_, i) => `${now(i)}${head}:${before(i)}${head}`), end: first + grid.length - 1, first,
  }
}

export function gridFile(names: GridNames, utilities: string[], grid: GridRow[], zip: Zip): Uint8Array {
  const g = gridPart(names, utilities, grid, 1)
  return styledXlsx({ name: 'Utilities by location', widths: g.widths, rows: g.rows, freeze: g.first, merges: g.merges }, zip)
}

// ---- Both on one sheet --------------------------------------------------------------
// To accrue on top and the grid two rows under it. Nothing is frozen, since the two tables have
// different headers. The Notes column takes the grid's width there, and its text runs on into
// the empty cells beside it.

export function combinedFile(accruals: { names: AccrualNames; lines: AccrualLine[] }, utilities: { names: GridNames; utilities: string[]; grid: GridRow[] }, zip: Zip): Uint8Array {
  const a = accrualPart(accruals.names, accruals.lines, 1)
  const g = gridPart(utilities.names, utilities.utilities, utilities.grid, a.end + 3)
  const widths = Array.from({ length: Math.max(a.widths.length, g.widths.length) }, (_, i) =>
    i === a.notes && g.widths[i] ? g.widths[i] : Math.max(a.widths[i] ?? 0, g.widths[i] ?? 0))
  return styledXlsx({ name: 'Utility accruals', widths, rows: [...a.rows, ...g.rows], merges: g.merges }, zip)
}
