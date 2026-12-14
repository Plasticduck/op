// A small Excel writer for exports that need to look like something: bold, fills and column
// widths, which the xlsx package can't write. The parts of the file are written here and the
// package's CFB only zips them, passed in so this stays import-free and loads on demand.

// Cell styles, as positions in STYLES' cellXfs.
export const STYLE = { bold: 1, plain: 2, date: 3, dollars: 4, boldRight: 5, amount: 6, boldAmount: 7, red: 8, yellow: 9, muted: 10, boldCenter: 11, mutedAmount: 12 } as const
type Style = (typeof STYLE)[keyof typeof STYLE]

const font = (color: string, bold = false) => `<font>${bold ? '<b/>' : ''}<sz val="11"/><color rgb="FF${color}"/><name val="Aptos Narrow"/><family val="2"/></font>`
const fill = (color: string) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${color}"/><bgColor indexed="64"/></patternFill></fill>`
type Xf = { num?: number; font?: number; fill?: number; align?: 'right' | 'center' }
const xf = (o: Xf) =>
  `<xf numFmtId="${o.num ?? 0}" fontId="${o.font ?? 0}" fillId="${o.fill ?? 0}" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"${o.align ? ` applyAlignment="1"><alignment horizontal="${o.align}"/></xf>` : '/>'}`

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
// Red and yellow are the app's danger and warn colors (src/index.css). Number format 14 is
// Excel's own short date and 4 is #,##0.00.
const STYLES = `${HEAD}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00_);[Red]\\(&quot;$&quot;#,##0.00\\)"/></numFmts><fonts count="5">${font('000000')}${font('000000', true)}${font('B91C1C', true)}${font('B45309', true)}${font('64748B')}</fonts><fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fill('FFFF00')}${fill('FEE2E2')}${fill('FEF3C7')}</fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="13">${([
  {}, { font: 1 }, {}, { num: 14, font: 1, fill: 2 }, { num: 164 }, { font: 1, align: 'right' }, { num: 4 }, { num: 4, font: 1 }, { num: 4, font: 2, fill: 3 }, { num: 4, font: 3, fill: 4 }, { font: 4 }, { font: 1, align: 'center' }, { num: 4, font: 4 },
] as Xf[]).map(xf).join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// `at` is the cell, such as D10.
export const text = (at: string, v: string, style: Style = STYLE.plain) => `<c r="${at}" s="${style}" t="inlineStr"><is><t>${escape(v)}</t></is></c>`
// With a formula, `v` is what shows until Excel works it out.
export const number = (at: string, v: number, style: Style = STYLE.plain, formula = '') => `<c r="${at}" s="${style}">${formula && `<f>${formula}</f>`}<v>${v}</v></c>`

const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006'

// One sheet. Rows and the cells in them go in order; `freeze` is the first row that scrolls,
// with column A held in place beside it, and `merges` are ranges such as B4:C4.
export function styledXlsx(o: { name: string; widths: number[]; rows: { n: number; cells: string[] }[]; freeze?: number; merges?: string[] }, zip: Zip): Uint8Array {
  const pane = o.freeze ? `<pane xSplit="1" ySplit="${o.freeze - 1}" topLeftCell="B${o.freeze}" activePane="bottomRight" state="frozen"/>` : ''
  const merges = o.merges?.length ? `<mergeCells count="${o.merges.length}">${o.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''
  const parts: Record<string, string> = {
    '[Content_Types].xml': `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    '_rels/.rels': `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${HEAD}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${OFFICE}"><sheets><sheet name="${escape(o.name)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${OFFICE}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': STYLES,
    'xl/worksheets/sheet1.xml': `${HEAD}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView tabSelected="1" workbookViewId="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="14.5"/><cols>${o.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${o.rows.map((r) => `<row r="${r.n}">${r.cells.join('')}</row>`).join('')}</sheetData>${merges}<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>`,
  }
  const file = zip.utils.cfb_new({ root: 'R' })
  for (const [path, xml] of Object.entries(parts)) zip.utils.cfb_add(file, `/${path}`, new TextEncoder().encode(xml))
  return new Uint8Array(zip.write(file, { fileType: 'zip', type: 'array', compression: true }))
}
export type Zip = {
  utils: { cfb_new: (o: { root: string }) => unknown; cfb_add: (file: unknown, path: string, content: Uint8Array) => unknown }
  write: (file: unknown, o: { fileType: 'zip'; type: 'array'; compression: boolean }) => ArrayLike<number>
}
