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

// ---- Utilities by location ----------------------------------------------------------
// The page's grid, with the same red and yellow.

export type GridRow = { location: string; cells: { booked: number; flagged: boolean; low: boolean }[] }

export function gridFile(title: string, utilities: string[], grid: GridRow[], zip: Zip): Uint8Array {
  const col = (i: number) => String.fromCharCode(66 + i) // utilities start at B
  const last = col(utilities.length - 1), total = col(utilities.length)
  const rows = [
    { n: 1, cells: [text('A1', title, STYLE.bold)] },
    { n: 2, cells: [text('A2', 'Red is zero or negative. Yellow is unusually low.', STYLE.muted)] },
    { n: 4, cells: [text('A4', 'Location', STYLE.bold), ...[...utilities, 'Total'].map((u, i) => text(`${col(i)}4`, u, STYLE.boldRight))] },
    ...grid.map((r, i) => {
      const n = 5 + i
      return {
        n,
        cells: [
          text(`A${n}`, r.location),
          ...r.cells.map((c, j) => number(`${col(j)}${n}`, c.booked, c.flagged ? STYLE.red : c.low ? STYLE.yellow : STYLE.amount)),
          number(`${total}${n}`, cents(r.cells.reduce((a, c) => a + c.booked, 0)), STYLE.boldAmount, `SUM(B${n}:${last}${n})`),
        ],
      }
    }),
  ]
  return styledXlsx({ name: 'Utilities by location', widths: [30, ...utilities.map((u) => Math.max(12, u.length + 2)), 13], rows, freeze: 5 }, zip)
}
