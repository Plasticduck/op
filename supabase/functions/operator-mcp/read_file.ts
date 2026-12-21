// A stored file as something Claude can read: the words in a PDF, Word, Excel, PowerPoint
// or text file. Long ones come in parts. Pictures are handled in files.ts; anything else
// can only be linked to.
//
// The libraries load only when a file needs them, so the other lookups stay quick.

export type Read = { text: string; note?: string }
export type Kind = 'pdf' | 'word' | 'excel' | 'powerpoint' | 'text' | 'image' | 'other'

// The same endings as the page's viewers (src/features/filelibrary/fileTypes.ts).
const KINDS: [Kind, string][] = [
  ['pdf', 'pdf'],
  ['word', 'docx docm dotx'],
  ['excel', 'xlsx xlsm xlsb xls ods csv tsv'],
  ['powerpoint', 'pptx pptm ppsx potx'],
  ['text', 'txt md log json xml yml yaml ini cfg conf html htm css js ts sql kml geojson'],
  ['image', 'png jpg jpeg jfif gif webp bmp avif heic heif hif'],
]
const BY_EXT = new Map(KINDS.flatMap(([kind, exts]) => exts.split(' ').map((e) => [e, kind] as const)))

export function kindOf(name: string, mime?: string | null): Kind {
  const ext = /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase()
  if (ext) return BY_EXT.get(ext) ?? 'other'
  const m = (mime ?? '').toLowerCase()
  return m === 'application/pdf' ? 'pdf' : m.startsWith('image/') ? 'image' : m.startsWith('text/') ? 'text' : 'other'
}

// What the function has the memory to open.
export const MAX_BYTES: Partial<Record<Kind, number>> = { pdf: 25e6, word: 20e6, excel: 10e6, powerpoint: 50e6, text: 10e6 }

export type Options = {
  // For a PDF, the page to start from. For anything else, which part (1 is the first).
  start?: number
  // One sheet of a workbook, by name.
  sheet?: string
  maxChars: number
  // How long to spend on a PDF before stopping and saying where to go on from.
  maxMs?: number
}

export async function readFile(bytes: Uint8Array, kind: Kind, o: Options): Promise<Read> {
  const start = Math.max(1, Math.floor(Number(o.start) || 1))
  if (kind === 'pdf') return await readPdf(bytes, start, o)
  const text =
    kind === 'word' ? await readWord(bytes) : kind === 'powerpoint' ? await readSlides(bytes) : kind === 'excel' ? await readSheets(bytes, o.sheet) : new TextDecoder().decode(bytes)
  if (!text.trim()) return { text: '', note: 'There are no words in this file to read.' }
  const parts = Math.ceil(text.length / o.maxChars)
  if (start > parts) throw new Error(`This file has ${parts} part${parts === 1 ? '' : 's'}.`)
  return {
    text: text.slice((start - 1) * o.maxChars, start * o.maxChars),
    note: parts === 1 ? undefined : `Part ${start} of ${parts}.${start < parts ? ` For the next part, call this again with start: ${start + 1}.` : ''}`,
  }
}

async function readPdf(bytes: Uint8Array, start: number, { maxChars, maxMs = 1200 }: Options): Promise<Read> {
  const { getDocumentProxy } = await import('npm:unpdf@3.1.0')
  let pdf
  try {
    pdf = await getDocumentProxy(bytes)
  } catch (e) {
    throw new Error(/password/i.test(String(e)) ? 'This PDF has a password, so it can only be opened in Operator.' : 'This PDF is damaged or not really a PDF.', { cause: e })
  }
  const pages = pdf.numPages
  if (start > pages) throw new Error(`This PDF has ${pages} page${pages === 1 ? '' : 's'}.`)
  const began = performance.now()
  const out: string[] = []
  let size = 0
  let words = 0
  let page = start
  for (; page <= pages; page++) {
    const p = await pdf.getPage(page)
    const { items } = await p.getTextContent()
    p.cleanup()
    let text = ''
    for (const i of items) if ('str' in i) text += i.str + (i.hasEOL ? '\n' : '')
    text = text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
    if (out.length && size + text.length > maxChars) break
    words += text.length
    text = text.length > maxChars ? `${text.slice(0, maxChars)}… (the rest of this page is too long to send)` : text
    out.push(`[Page ${page}]\n${text || '(no words on this page: a scan, a drawing or a picture)'}`)
    size += text.length
    if (performance.now() - began > maxMs) {
      page++
      break
    }
  }
  const last = page - 1
  if (!words && start === 1 && last === pages) return { text: '', note: `This PDF (${pages} page${pages === 1 ? '' : 's'}) is a scan or a drawing: it has no words to read, only pictures.` }
  return {
    text: out.join('\n\n'),
    note: start === 1 && last === pages ? undefined : `Pages ${start} to ${last} of ${pages}.${last < pages ? ` For the next pages, call this again with start: ${last + 1}.` : ''}`,
  }
}

// ---- Office files are zips of XML ------------------------------------------

const MAX_UNPACKED = 80e6

async function unzip(bytes: Uint8Array, want: RegExp): Promise<Map<string, string>> {
  const { unzipSync } = await import('npm:fflate@0.8.4')
  let total = 0
  try {
    const files = unzipSync(bytes, {
      filter: (f) => {
        if (!want.test(f.name)) return false
        total += f.originalSize
        if (total > MAX_UNPACKED) throw new Error('too big')
        return true
      },
    })
    return new Map(Object.entries(files).map(([name, data]) => [name, new TextDecoder().decode(data)]))
  } catch {
    throw new Error(total > MAX_UNPACKED ? 'This file is too big to read here.' : 'This file is damaged, has a password, or is an older format. It can still be opened in Operator.')
  }
}

const plain = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|quot|apos|amp);/gi, (all, e: string) => {
    const named: Record<string, string> = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }
    const key = e.toLowerCase()
    if (named[key]) return named[key]
    const n = key.startsWith('#x') ? parseInt(key.slice(2), 16) : parseInt(key.slice(1), 10)
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all
  })

// The words of a Word or PowerPoint part: a line per paragraph, a tab between table cells.
function words(xml: string, ns: 'w' | 'a'): string {
  const out: string[] = []
  const tag = new RegExp(`<${ns}:t(?: [^>]*)?>([^<]*)</${ns}:t>|<${ns}:(tab)/>|<${ns}:(br)(?: [^>]*)?/>|</${ns}:(p|tc|tr)>`, 'g')
  for (const m of xml.matchAll(tag)) {
    if (m[1] !== undefined) out.push(plain(m[1]))
    // A tab with settings is a tab stop in the paragraph's layout, not one that was typed.
    else if (m[2]) out.push('\t')
    else if (m[3] || m[4] === 'p') out.push('\n')
    // A cell ends with its paragraph's line break; the row carries on beside it.
    else if (out.at(-1) === '\n') out[out.length - 1] = m[4] === 'tc' ? '\t' : '\n'
    else if (out.at(-1) === '\t' && m[4] === 'tr') out[out.length - 1] = '\n'
  }
  return out.join('').replace(/\n{3,}/g, '\n\n').trim()
}

async function readWord(bytes: Uint8Array): Promise<string> {
  const files = await unzip(bytes, /^word\/(document|footnotes|endnotes)\.xml$/)
  const body = files.get('word/document.xml')
  if (body === undefined) throw new Error('This is not a Word file that can be read here.')
  const notes = ['word/footnotes.xml', 'word/endnotes.xml'].map((n) => words(files.get(n) ?? '', 'w')).filter(Boolean)
  return [words(body, 'w'), ...(notes.length ? [`Notes:\n${notes.join('\n')}`] : [])].join('\n\n')
}

async function readSlides(bytes: Uint8Array): Promise<string> {
  const files = await unzip(bytes, /^ppt\/slides\/slide\d+\.xml$/)
  const slides = [...files].map(([name, xml]) => ({ n: Number(/(\d+)\.xml$/.exec(name)![1]), xml })).sort((a, b) => a.n - b.n)
  if (!slides.length) throw new Error('This is not a PowerPoint file that can be read here.')
  if (!slides.some((s) => words(s.xml, 'a'))) return ''
  return slides.map((s) => `[Slide ${s.n}]\n${words(s.xml, 'a') || '(no words on this slide)'}`).join('\n\n')
}

const MAX_ROWS = 5000

async function readSheets(bytes: Uint8Array, only?: string): Promise<string> {
  const XLSX = await import('npm:xlsx@0.18.5')
  let book
  try {
    book = XLSX.read(bytes, { type: 'array', sheetRows: MAX_ROWS, cellFormula: false, cellHTML: false })
  } catch {
    throw new Error('This workbook is damaged or has a password.')
  }
  const names = only ? book.SheetNames.filter((n) => n.trim().toLowerCase() === only.trim().toLowerCase()) : book.SheetNames
  if (!names.length) throw new Error(`There is no sheet named "${only}". The sheets are: ${book.SheetNames.join(', ')}.`)
  let any = false
  const text = names.map((name) => {
    const sheet = book.Sheets[name]
    const csv = sheet ? XLSX.utils.sheet_to_csv(sheet, { blankrows: false }).replace(/,+$/gm, '').trim() : ''
    any ||= !!csv
    const cut = sheet?.['!fullref'] && sheet['!fullref'] !== sheet['!ref'] ? `\n(only the first ${MAX_ROWS.toLocaleString('en-US')} rows are shown)` : ''
    return `[Sheet: ${name}]\n${csv || '(empty)'}${cut}`
  }).join('\n\n')
  return any ? text : ''
}
