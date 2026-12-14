// The month-end utilities journal entry as an Excel file, laid out like the one accounting
// already books from (Kevan's JE.xlsx, 2026-12-14): a debit to the utility and a credit to
// Utilities Payable for each accrual, by location, with totals. The xlsx package can't write
// bold or fills, so the parts of the file are written here and it only does the zipping.

export type JournalLine = { gl: string; location: string | number; amount: number }

// The names on accounting's entry, shorter than the QuickBooks account names.
const ACCOUNTS: Record<string, string> = {
  70085: 'Phone', 70086: 'Internet', 70087: 'Pumping', 70088: 'Electric', 70089: 'Garbage', 70090: 'Gas', 70091: 'Water',
}
const PAYABLE = 'Utilities Payable'
const FIRST_ROW = 10

// Cell styles, as positions in STYLES' cellXfs.
const BOLD = 1, PLAIN = 2, DATE = 3, MONEY = 4
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00_);[Red]\\(&quot;$&quot;#,##0.00\\)"/></numFmts><fonts count="2"><font><sz val="11"/><color rgb="FF000000"/><name val="Aptos Narrow"/><family val="2"/></font><font><b/><sz val="11"/><color rgb="FF000000"/><name val="Aptos Narrow"/><family val="2"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFFF00"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="14" fontId="1" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const text = (at: string, v: string, style = PLAIN) => `<c r="${at}" s="${style}" t="inlineStr"><is><t>${escape(v)}</t></is></c>`
const number = (at: string, v: number, style = PLAIN, formula = '') => `<c r="${at}" s="${style}">${formula && `<f>${formula}</f>`}<v>${v}</v></c>`
const place = (at: string, v: string | number) => (typeof v === 'number' ? number(at, v) : text(at, v))

// The month's last day, the way Excel counts dates.
const monthEnd = (month: string) => Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0) / 86400000 + 25569

function sheet(month: string, lines: JournalLine[]): string {
  const rows: string[] = []
  const row = (n: number, ...cells: string[]) => rows.push(`<row r="${n}">${cells.join('')}</row>`)
  row(1, text('A1', 'MightyWash Operations', BOLD))
  row(2, text('A2', 'Month End Utilities Review/Accrual', BOLD))
  row(3, text('A3', 'As of the month end', BOLD), number('D3', monthEnd(month), DATE))
  row(9, ...['GL Account', 'Account Name', 'Location', 'Debit', 'Credit'].map((h, i) => text(`${'ABCDE'[i]}9`, h, BOLD)))
  let n = FIRST_ROW
  for (const l of lines) {
    row(n, number(`A${n}`, Number(l.gl)), text(`B${n}`, ACCOUNTS[l.gl] ?? l.gl), place(`C${n}`, l.location), number(`D${n}`, l.amount, MONEY))
    row(n + 1, text(`B${n + 1}`, PAYABLE), place(`C${n + 1}`, l.location), number(`E${n + 1}`, l.amount, MONEY))
    n += 2
  }
  // Summed by Excel, so the totals follow if someone edits a line before booking it.
  const total = Math.round(lines.reduce((a, l) => a + l.amount, 0) * 100) / 100
  const sum = (c: string) => number(`${c}${n + 2}`, total, MONEY, `SUM(${c}${FIRST_ROW}:${c}${n - 1})`)
  row(n + 2, sum('D'), sum('E'))
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:E${n + 2}"/><sheetViews><sheetView tabSelected="1" workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="14.5"/><cols><col min="1" max="1" width="11.5" customWidth="1"/><col min="2" max="2" width="17" customWidth="1"/><col min="3" max="3" width="10.5" customWidth="1"/><col min="4" max="5" width="13.5" customWidth="1"/></cols><sheetData>${rows.join('')}</sheetData><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>`
}

const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006'
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'

// `month` is YYYY-MM. `zip` is the xlsx package's CFB, passed in so this stays import-free.
export function journalFile(month: string, lines: JournalLine[], zip: Zip): Uint8Array {
  const parts: Record<string, string> = {
    '[Content_Types].xml': `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    '_rels/.rels': `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${HEAD}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${OFFICE}"><sheets><sheet name="JE" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${OFFICE}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': STYLES,
    'xl/worksheets/sheet1.xml': sheet(month, lines),
  }
  const file = zip.utils.cfb_new({ root: 'R' })
  for (const [path, xml] of Object.entries(parts)) zip.utils.cfb_add(file, `/${path}`, new TextEncoder().encode(xml))
  return new Uint8Array(zip.write(file, { fileType: 'zip', type: 'array', compression: true }))
}
export type Zip = {
  utils: { cfb_new: (o: { root: string }) => unknown; cfb_add: (file: unknown, path: string, content: Uint8Array) => unknown }
  write: (file: unknown, o: { fileType: 'zip'; type: 'array'; compression: boolean }) => ArrayLike<number>
}
