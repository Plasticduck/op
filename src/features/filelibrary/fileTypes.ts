import {
  File as FileIcon,
  FileArchive,
  FileAudio,
  FileCode,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Presentation,
  type LucideIcon,
} from 'lucide-react'

// What a file is, by its extension (then its stored type), and so which viewer opens it.
export type FileKind =
  | 'pdf'
  | 'image'
  | 'heic'
  | 'video'
  | 'audio'
  | 'word'
  | 'excel'
  | 'powerpoint'
  | 'text'
  | 'archive'
  | 'other'

const BY_EXT: Record<string, FileKind> = {
  pdf: 'pdf',
  png: 'image', jpg: 'image', jpeg: 'image', jfif: 'image', gif: 'image', webp: 'image', bmp: 'image', svg: 'image', avif: 'image', ico: 'image',
  heic: 'heic', heif: 'heic', hif: 'heic',
  mp4: 'video', m4v: 'video', webm: 'video', mov: 'video', ogv: 'video',
  mp3: 'audio', wav: 'audio', m4a: 'audio', aac: 'audio', ogg: 'audio', oga: 'audio', flac: 'audio', opus: 'audio',
  docx: 'word', docm: 'word', dotx: 'word', doc: 'word', rtf: 'word', odt: 'word',
  xlsx: 'excel', xlsm: 'excel', xlsb: 'excel', xls: 'excel', ods: 'excel', csv: 'excel', tsv: 'excel',
  pptx: 'powerpoint', pptm: 'powerpoint', ppsx: 'powerpoint', potx: 'powerpoint', ppt: 'powerpoint', pps: 'powerpoint', odp: 'powerpoint',
  txt: 'text', md: 'text', log: 'text', json: 'text', xml: 'text', yml: 'text', yaml: 'text', ini: 'text', cfg: 'text',
  conf: 'text', html: 'text', htm: 'text', css: 'text', js: 'text', ts: 'text', sql: 'text', kml: 'text', geojson: 'text',
  zip: 'archive', '7z': 'archive', rar: 'archive', tar: 'archive', gz: 'archive',
}

export function extOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

export function kindOf(name: string, mime?: string | null): FileKind {
  const byExt = BY_EXT[extOf(name)]
  if (byExt) return byExt
  const m = (mime ?? '').toLowerCase()
  if (m === 'application/pdf') return 'pdf'
  if (/^image\/hei[cf]/.test(m)) return 'heic'
  if (m.startsWith('image/')) return 'image'
  if (m.startsWith('video/')) return 'video'
  if (m.startsWith('audio/')) return 'audio'
  if (m.startsWith('text/')) return 'text'
  return 'other'
}

// Formats the built-in viewers read. The rest of a kind (an old .doc or .ppt, say) still
// opens in its desktop app or downloads.
const VIEWABLE = new Set([
  'pdf', 'png', 'jpg', 'jpeg', 'jfif', 'gif', 'webp', 'bmp', 'svg', 'avif', 'ico', 'heic', 'heif', 'hif',
  'mp4', 'm4v', 'webm', 'mov', 'ogv', 'mp3', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'flac', 'opus',
  'docx', 'docm', 'dotx',
  'xlsx', 'xlsm', 'xlsb', 'xls', 'ods', 'csv', 'tsv',
  'pptx', 'pptm', 'ppsx', 'potx',
  'txt', 'md', 'log', 'json', 'xml', 'yml', 'yaml', 'ini', 'cfg', 'conf', 'html', 'htm', 'css', 'js', 'ts', 'sql', 'kml', 'geojson',
])

export function canPreview(name: string, mime?: string | null): boolean {
  const ext = extOf(name)
  if (ext) return VIEWABLE.has(ext)
  const k = kindOf(name, mime)
  return k === 'pdf' || k === 'image' || k === 'video' || k === 'audio' || k === 'text'
}

export const KIND_ICON: Record<FileKind, LucideIcon> = {
  pdf: FileText,
  image: FileImage,
  heic: FileImage,
  video: FileVideo,
  audio: FileAudio,
  word: FileText,
  excel: FileSpreadsheet,
  powerpoint: Presentation,
  text: FileCode,
  archive: FileArchive,
  other: FileIcon,
}

// The app colors people know these by, so a Word file reads as Word at a glance. Mid tones,
// since the app's dark theme is a class Tailwind's dark: variant doesn't follow.
export const KIND_COLOR: Record<FileKind, string> = {
  pdf: 'text-red-500',
  image: 'text-violet-500',
  heic: 'text-violet-500',
  video: 'text-pink-500',
  audio: 'text-teal-500',
  word: 'text-blue-600',
  excel: 'text-green-600',
  powerpoint: 'text-orange-500',
  text: 'text-slate-500',
  archive: 'text-amber-500',
  other: 'text-ink-muted',
}

export function fileSize(bytes: number | null | undefined): string {
  if (bytes == null) return ''
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let n = bytes / 1024
  let i = 0
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024
    i++
  }
  return `${n < 10 ? n.toFixed(1) : Math.round(n)} ${units[i]}`
}

// "Report (1).docx", "Report (2).docx"... the first name not already in `taken` (lowercase).
export function freeName(name: string, taken: Set<string>): string {
  if (!taken.has(name.toLowerCase())) return name
  const dot = name.lastIndexOf('.')
  const base = dot > 0 ? name.slice(0, dot) : name
  const ext = dot > 0 ? name.slice(dot) : ''
  for (let i = 1; ; i++) {
    const next = `${base} (${i})${ext}`
    if (!taken.has(next.toLowerCase())) return next
  }
}

// What Windows and the database refuse in a name.
export function badName(name: string): string | null {
  const n = name.trim()
  if (!n) return 'Enter a name.'
  if (/[/\\]/.test(n)) return "A name can't contain / or \\."
  if (n.length > 200) return 'That name is too long.'
  if (n === '.' || n === '..') return 'Pick another name.'
  return null
}
