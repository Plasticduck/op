import { useEffect, useState } from 'react'
import { AlertCircle, FileSpreadsheet, FileText, Loader2, X } from 'lucide-react'
import { askAttachments, type AiAttachment, type AiAttachmentKind } from '@/lib/queries/askOperator'
import { cn } from '@/lib/utils'

// A file in the composer, from the moment it's picked until the question goes.
export type DraftFile = {
  id: string
  name: string
  status: 'working' | 'ready' | 'error'
  kind?: AiAttachmentKind
  // The photo on this device, for its tile.
  preview?: string
  note?: string
  error?: string
  att?: AiAttachment
}

const isSheet = (name: string) => /\.(xlsx|xlsm|xlsb|xls|ods|csv|tsv)$/i.test(name)
function label(name: string, kind?: AiAttachmentKind): string {
  if (kind === 'pdf' || /\.pdf$/i.test(name)) return 'PDF'
  if (/\.(xlsx|xlsm|xlsb|xls|ods)$/i.test(name)) return 'Excel'
  if (/\.(csv|tsv)$/i.test(name)) return 'CSV'
  if (/\.docx$/i.test(name)) return 'Word'
  return kind === 'image' ? 'Photo' : 'Text'
}

function FileIcon({ name }: { name: string }) {
  const Icon = isSheet(name) ? FileSpreadsheet : FileText
  return (
    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
      <Icon className="size-4.5" />
    </span>
  )
}

// What's attached to the question being written, each with a way to take it off.
// One row that scrolls sideways, so ten files don't push the conversation off a
// phone's screen; the padding leaves room for the remove buttons that stick out.
export function DraftChips({ files, onRemove }: { files: DraftFile[]; onRemove: (id: string) => void }) {
  if (!files.length) return null
  return (
    <ul className="scrollbar-slim flex gap-2 overflow-x-auto pb-1.5 pl-1 pr-3 pt-2" aria-label="Attached files">
      {files.map((f) => (
        <li key={f.id} className="relative shrink-0" title={f.error ?? f.note ?? f.name}>
          {f.preview && f.status !== 'error' ? (
            <div className="relative size-14 overflow-hidden rounded-xl border border-border bg-content">
              <img src={f.preview} alt={f.name} className="size-full object-cover" />
              {f.status === 'working' && (
                <span className="absolute inset-0 grid place-items-center bg-card/60">
                  <Loader2 className="size-4 animate-spin text-accent" />
                </span>
              )}
            </div>
          ) : (
            <div className={cn(
              'flex min-h-14 items-center gap-2 rounded-xl border py-1.5 pl-1.5 pr-4',
              f.status === 'error' ? 'w-64 border-danger/40 bg-danger-soft' : 'w-48 border-border bg-content',
            )}>
              {f.status === 'error' ? (
                <span className="grid size-9 shrink-0 place-items-center rounded-lg text-danger"><AlertCircle className="size-4.5" /></span>
              ) : f.status === 'working' ? (
                <span className="grid size-9 shrink-0 place-items-center"><Loader2 className="size-4 animate-spin text-accent" /></span>
              ) : (
                <FileIcon name={f.name} />
              )}
              <span className="min-w-0">
                <span className="block truncate text-[12.5px] font-medium text-ink">{f.name}</span>
                {/* A phone can't hover for the rest, so an error gets two lines. */}
                <span className={cn('block text-[11px] leading-snug', f.status === 'error' ? 'line-clamp-2 text-danger' : 'truncate text-ink-subtle')}>
                  {f.status === 'error' ? f.error : f.status === 'working' ? 'Getting it ready…' : f.note ?? label(f.name, f.kind)}
                </span>
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={() => onRemove(f.id)}
            aria-label={`Remove ${f.name}`}
            className="absolute -right-1.5 -top-1.5 grid size-5 place-items-center rounded-full bg-ink text-ink-invert shadow ring-2 ring-card transition hover:bg-ink-muted"
          >
            <X className="size-3" />
          </button>
        </li>
      ))}
    </ul>
  )
}

// The files a question was sent with, each opening the stored copy. Photos sent
// from this page show from the device until their links arrive.
export function SentFiles({ files, previews }: { files: AiAttachment[]; previews?: Record<string, string> }) {
  const [links, setLinks] = useState<Record<string, string>>({})
  const paths = files.map((f) => f.path).join('\n')
  useEffect(() => {
    let live = true
    askAttachments.links(paths ? paths.split('\n') : [])
      .then((l) => { if (live) setLinks(l) })
      .catch(() => { /* the tiles still show; they just don't open */ })
    return () => { live = false }
  }, [paths])

  return (
    <ul className="flex flex-wrap justify-end gap-2">
      {files.map((f) => {
        const href = links[f.path]
        const photo = f.kind === 'image' ? previews?.[f.path] ?? href : undefined
        const body = photo ? (
          <img src={photo} alt={f.name} className="size-24 rounded-2xl border border-border object-cover" />
        ) : f.kind === 'image' ? (
          <span className="block size-24 rounded-2xl border border-border bg-content" />
        ) : (
          <span className="flex max-w-60 items-center gap-2 rounded-2xl border border-border bg-card py-1.5 pl-1.5 pr-3">
            <FileIcon name={f.name} />
            <span className="min-w-0 text-left">
              <span className="block truncate text-[12.5px] font-medium text-ink">{f.name}</span>
              <span className="block text-[11px] text-ink-subtle">{label(f.name, f.kind)}</span>
            </span>
          </span>
        )
        return (
          <li key={f.path}>
            {href ? (
              <a href={href} target="_blank" rel="noreferrer" title={`Open ${f.name}`} className="block transition hover:opacity-90">{body}</a>
            ) : body}
          </li>
        )
      })}
    </ul>
  )
}
