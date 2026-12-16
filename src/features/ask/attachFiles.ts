// Gets a file someone attaches to an Operator AI question ready to send, on the
// device: photos become JPEGs no bigger than the model reads (1568 px on the long
// side), PDFs go as they are, and spreadsheets, Word files and text files become
// plain text, since the model reads PDFs and pictures but not .xlsx or .docx.
import type { AiAttachmentKind } from '@/lib/queries/askOperator'
import { shrinkPhoto } from '@/lib/shrinkPhoto'

export type PreparedFile = {
  blob: Blob
  // The file as the person picked it, which is what the model and the chip show.
  name: string
  kind: AiAttachmentKind
  type: string
  // Said on the chip, e.g. that only the first part of a long file is read.
  note?: string
}

export const MAX_ATTACHMENTS = 10
const MAX_BYTES = 20 * 1024 * 1024
// About 125,000 tokens: a whole workbook of a few thousand rows fits, and one
// question can't fill the model's reading on its own.
const MAX_TEXT_CHARS = 500_000
const LONG_SIDE = 1568

const SHEET = /\.(xlsx|xlsm|xlsb|xls|ods)$/i
const WORD = /\.docx$/i
const TEXT = /\.(csv|tsv|txt|md|json|log|xml)$/i
const PHOTO = /\.(jpe?g|png|gif|webp|heic|heif|hif|avif|bmp|tiff?)$/i
const MODEL_IMAGES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp'])

export const ACCEPT = 'image/*,.heic,.heif,.pdf,.xlsx,.xlsm,.xlsb,.xls,.ods,.csv,.tsv,.txt,.md,.json,.docx'

export class AttachError extends Error {}

// Said under the file's name on its chip, so they don't name it again.
const TOO_BIG = 'Over 20 MB. Attach a smaller copy, or only the pages that matter.'

export async function prepareFile(file: File): Promise<PreparedFile> {
  const name = file.name || 'file'
  if (file.type === 'application/pdf' || /\.pdf$/i.test(name)) {
    if (file.size > MAX_BYTES) throw new AttachError(TOO_BIG)
    return { blob: file, name, kind: 'pdf', type: 'application/pdf' }
  }
  if (file.type.startsWith('image/') || PHOTO.test(name)) return preparePhoto(file, name)
  if (SHEET.test(name)) return asText(name, await sheetText(file))
  if (WORD.test(name)) return asText(name, await wordText(file))
  if (file.type.startsWith('text/') || TEXT.test(name)) return asText(name, await file.text())
  if (/\.(doc|ppt|pptx|pages|numbers|key)$/i.test(name)) {
    throw new AttachError("Can't be read here. Save it as a PDF and attach that.")
  }
  throw new AttachError('Not a file Operator AI reads. Attach photos, PDFs, Excel, CSV, Word (.docx) or text.')
}

async function preparePhoto(file: File, name: string): Promise<PreparedFile> {
  let out: Blob = await shrinkPhoto(file, LONG_SIDE, { alwaysJpeg: true })
  // Browsers other than Safari can't open an iPhone's HEIC photos themselves, so
  // shrinkPhoto hands the file back unchanged. The tunnel photo reader decodes them.
  if (!MODEL_IMAGES.has(out.type)) out = await heicToJpeg(file)
  if (out.size > MAX_BYTES) throw new AttachError(TOO_BIG)
  return { blob: out, name, kind: 'image', type: out.type }
}

async function heicToJpeg(file: File): Promise<Blob> {
  const { decodeHeic, isHeic, releaseHeic } = await import('@/features/maintenance/inventory/tunnel/photos/heic')
  if (!(await isHeic(file))) throw new AttachError("Couldn't be opened as a photo.")
  let bitmap: ImageBitmap
  try {
    bitmap = await decodeHeic(file)
  } catch {
    throw new AttachError("Couldn't be opened. Try a JPEG copy of the photo.")
  } finally {
    releaseHeic()
  }
  try {
    const scale = Math.min(1, LONG_SIDE / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
    if (!blob) throw new AttachError("Couldn't be opened. Try a JPEG copy of the photo.")
    return blob
  } finally {
    bitmap.close()
  }
}

// Every sheet as CSV, as Excel shows the cells, each under its name.
async function sheetText(file: File): Promise<string> {
  const XLSX = await import('xlsx')
  let wb: import('xlsx').WorkBook
  try {
    wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' })
  } catch {
    throw new AttachError("Couldn't be opened as a spreadsheet.")
  }
  return wb.SheetNames
    .map((s) => `## Sheet: ${s}\n${XLSX.utils.sheet_to_csv(wb.Sheets[s], { blankrows: false }).trim()}`)
    .join('\n\n')
}

// The words of a Word file, paragraph by paragraph, with table cells split by tabs.
// A .docx is a zip; SheetJS's reader opens it.
async function wordText(file: File): Promise<string> {
  const { CFB } = await import('xlsx')
  let xml: string
  try {
    const zip = CFB.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' })
    // Found by its path from the root; without the leading slash it isn't.
    const doc = CFB.find(zip, '/word/document.xml')
    if (!doc?.content) throw new Error('no document.xml')
    xml = new TextDecoder().decode(new Uint8Array(doc.content as ArrayLike<number>))
  } catch {
    throw new AttachError("Couldn't be opened as a Word file. Save it as a PDF and attach that.")
  }
  return docxText(xml)
}

const XML_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

export function docxText(xml: string): string {
  return xml
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:(br|cr)\b[^>]*\/>/g, '\n')
    // A table row stays on one line: a cell's last paragraph ends in a tab, not a new line.
    .replace(/<\/w:p>(?:\s*<\/w:sdtContent>\s*<\/w:sdt>)?\s*<\/w:tc>/g, '\t')
    .replace(/<\/w:tc>/g, '\t')
    .replace(/<\/w:(p|tr)>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) => XML_ENTITIES[e])
    .replace(/&#(x?)([0-9a-f]+);/gi, (_, hex: string, n: string) => String.fromCodePoint(parseInt(n, hex ? 16 : 10)))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function asText(name: string, text: string): PreparedFile {
  if (!text.trim()) throw new AttachError("There's no text in it to read.")
  let note: string | undefined
  if (text.length > MAX_TEXT_CHARS) {
    const cut = text.lastIndexOf('\n', MAX_TEXT_CHARS)
    text = `${text.slice(0, cut > MAX_TEXT_CHARS * 0.9 ? cut : MAX_TEXT_CHARS)}\n\n[The file goes on past this point. Only the part above was attached.]`
    note = 'Long file: only the first part is read'
  }
  return { blob: new Blob([text], { type: 'text/plain' }), name, kind: 'text', type: 'text/plain', note }
}
