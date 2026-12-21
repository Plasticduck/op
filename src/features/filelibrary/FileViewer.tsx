import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, Download, History, Loader2, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { dateTime, timeAgo } from '@/lib/format'
import { Button } from '@/components/ui/Button'
import type { LibFile, LibVersion } from '@/lib/queries/fileLibrary'
import { canPreview, extOf, fileSize, kindOf, KIND_COLOR, KIND_ICON, type FileKind } from './fileTypes'
import { DocxView, ImageView, MediaView, PdfView, SheetView, TextView, type ViewProps } from './viewers'
import { PptxView } from './PptxView'
import { downloadStored } from './download'
import { useLibrary } from './library'

// A file opened full screen, the way OneDrive shows one: the file in the middle, the arrows
// (or the arrow keys) to step through the folder, and its versions on the side.
export function FileViewer({
  file,
  siblings,
  where,
  userId,
  canEdit,
  versionsOpen,
  onVersionsOpen,
  onClose,
  onOpen,
  onChanged,
}: {
  file: LibFile
  siblings: LibFile[]
  where: string
  userId: string
  // Whether they can change this file: it can depend on the folder it's in.
  canEdit: boolean
  versionsOpen: boolean
  onVersionsOpen: (open: boolean) => void
  onClose: () => void
  onOpen: (f: LibFile) => void
  onChanged: () => void
}) {
  const { api } = useLibrary()
  const [viewing, setViewing] = useState<LibVersion | null>(null)
  const [failed, setFailed] = useState<{ path: string; why: string } | null>(null)
  const kind = kindOf(file.name, file.mime)
  const Icon = KIND_ICON[kind]
  const shown = viewing && viewing.file_id === file.id ? viewing : null
  const path = shown?.storage_path ?? file.storage_path
  const at = siblings.findIndex((f) => f.id === file.id)
  const prev = at > 0 ? siblings[at - 1] : null
  const next = at >= 0 && at < siblings.length - 1 ? siblings[at + 1] : null

  const go = useCallback(
    (f: LibFile | null) => {
      if (!f) return
      setViewing(null)
      onOpen(f)
    },
    [onOpen],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      if (e.key === 'Escape') {
        if (shown) setViewing(null)
        else onClose()
      } else if (e.key === 'ArrowLeft' && !e.altKey && !e.metaKey && !e.ctrlKey) go(prev)
      else if (e.key === 'ArrowRight' && !e.altKey && !e.metaKey && !e.ctrlKey) go(next)
    }
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [shown, prev, next, go, onClose])

  const fail = failed?.path === path ? failed.why : null
  const onFail = useCallback((why?: string) => setFailed({ path, why: why ?? "This file can't be shown here." }), [path])

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-shell text-ink-invert" role="dialog" aria-modal="true" aria-label={file.name}>
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-white/10 px-2 sm:px-3">
        <button type="button" onClick={onClose} aria-label="Close" className="rounded-md p-2 hover:bg-white/10">
          <ArrowLeft className="size-5" />
        </button>
        <Icon className={cn('size-5 shrink-0', KIND_COLOR[kind])} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{file.name}</p>
          <p className="truncate text-xs text-ink-invert/60">
            {where} · {fileSize(file.size)} · {timeAgo(file.updated_at)}
            {file.updated_by_name ? ` by ${file.updated_by_name}` : ''}
          </p>
        </div>
        <TopButton icon={History} label={`Versions (${file.version})`} active={versionsOpen} onClick={() => onVersionsOpen(!versionsOpen)} />
        <TopButton icon={Download} label="Download" onClick={() => void downloadStored(api, path, file.name)} />
      </header>

      {shown && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 bg-warn-soft px-4 py-2 text-sm text-ink">
          <span className="min-w-0 flex-1">
            You're looking at version {shown.version} from {dateTime(shown.created_at)}.
          </span>
          {canEdit && <RestoreButton file={file} version={shown} userId={userId} onDone={() => { setViewing(null); onChanged() }} />}
          <Button size="sm" variant="secondary" onClick={() => setViewing(null)}>
            Back to the current version
          </Button>
        </div>
      )}

      <div className="relative flex min-h-0 flex-1">
        <div className="relative min-w-0 flex-1">
          {fail || !canPreview(file.name, file.mime) ? (
            <NoPreview kind={kind} name={file.name} why={fail ?? noPreviewWhy(file.name)} onDownload={() => void downloadStored(api, path, file.name)} />
          ) : (
            <Viewer key={path} kind={kind} path={path} name={file.name} mime={file.mime} onFail={onFail} />
          )}
          {prev && <SideArrow side="left" label={`Previous: ${prev.name}`} onClick={() => go(prev)} />}
          {next && <SideArrow side="right" label={`Next: ${next.name}`} onClick={() => go(next)} />}
        </div>
        {versionsOpen && (
          <VersionsPanel
            file={file}
            userId={userId}
            canEdit={canEdit}
            viewing={shown}
            onView={(v) => setViewing(v.version === file.version ? null : v)}
            onClose={() => onVersionsOpen(false)}
            onChanged={() => {
              setViewing(null)
              onChanged()
            }}
          />
        )}
      </div>
    </div>
  )
}

function Viewer({ kind, ...p }: ViewProps & { kind: FileKind }) {
  switch (kind) {
    case 'pdf':
      return <PdfView {...p} />
    case 'image':
      return <ImageView {...p} />
    case 'heic':
      return <ImageView {...p} heic />
    case 'video':
      return <MediaView {...p} />
    case 'audio':
      return <MediaView {...p} audio />
    case 'text':
      return <TextView {...p} />
    case 'excel':
      return <SheetView {...p} />
    case 'word':
      return <DocxView {...p} />
    case 'powerpoint':
      return <PptxView {...p} />
    default:
      return <NoPreview kind={kind} name={p.name} why={noPreviewWhy(p.name)} />
  }
}

function noPreviewWhy(name: string): string {
  const ext = extOf(name)
  if (ext === 'doc' || ext === 'rtf' || ext === 'odt') return 'Older Word files can\'t be previewed here. Download it, or save it as .docx in Word.'
  if (ext === 'ppt' || ext === 'pps' || ext === 'odp') return 'Older PowerPoint files can\'t be previewed here. Download it, or save it as .pptx in PowerPoint.'
  return "There's no preview for this kind of file."
}

function NoPreview({ kind, name, why, onDownload }: { kind: FileKind; name: string; why: string; onDownload?: () => void }) {
  const Icon = KIND_ICON[kind]
  return (
    <div className="grid h-full place-items-center p-6">
      <div className="flex max-w-sm flex-col items-center gap-3 text-center">
        <Icon className={cn('size-14', KIND_COLOR[kind])} />
        <p className="break-all text-base font-medium">{name}</p>
        <p className="text-sm text-ink-invert/70">{why}</p>
        {onDownload && (
          <Button onClick={onDownload}>
            <Download className="size-4" /> Download
          </Button>
        )}
      </div>
    </div>
  )
}

function TopButton({ icon: Icon, label, onClick, active }: { icon: LucideIcon; label: string; onClick: () => void; active?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      className={cn('flex items-center gap-1.5 rounded-md px-2.5 py-2 text-sm hover:bg-white/10', active && 'bg-white/15')}
    >
      <Icon className="size-4" />
      <span className="hidden sm:inline">{label}</span>
    </button>
  )
}

function SideArrow({ side, label, onClick }: { side: 'left' | 'right'; label: string; onClick: () => void }) {
  const Icon = side === 'left' ? ChevronLeft : ChevronRight
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        'absolute top-1/2 z-10 hidden -translate-y-1/2 rounded-full bg-black/45 p-2 text-white shadow hover:bg-black/65 sm:block',
        side === 'left' ? 'left-3' : 'right-3',
      )}
    >
      <Icon className="size-6" />
    </button>
  )
}

const SOURCE_LABEL: Record<string, string> = {
  upload: 'Uploaded',
  office: 'Saved from Office',
  restore: 'Restored from an older version',
}

function VersionsPanel({
  file,
  userId,
  canEdit,
  viewing,
  onView,
  onClose,
  onChanged,
}: {
  file: LibFile
  userId: string
  canEdit: boolean
  viewing: LibVersion | null
  onView: (v: LibVersion) => void
  onClose: () => void
  onChanged: () => void
}) {
  const { api } = useLibrary()
  const [rows, setRows] = useState<{ fileId: string; version: number; list: LibVersion[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    void api.versions(file.id).then(({ data, error }) => {
      if (!live) return
      setRows({ fileId: file.id, version: file.version, list: data })
      setError(error)
    })
    return () => {
      live = false
    }
  }, [api, file.id, file.version])
  const list = rows?.fileId === file.id && rows.version === file.version ? rows.list : null
  const previewable = canPreview(file.name, file.mime)

  return (
    <aside className="absolute inset-0 z-20 flex flex-col bg-card text-ink lg:static lg:w-80 lg:border-l lg:border-border">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <h2 className="text-sm font-semibold">Version history</h2>
        <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-sm text-ink-muted hover:bg-content hover:text-ink">
          Close
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {error && <p className="p-4 text-sm text-danger">{error}</p>}
        {!list ? (
          <p className="flex items-center gap-2 p-4 text-sm text-ink-muted">
            <Loader2 className="size-4 animate-spin" /> Loading…
          </p>
        ) : (
          <ul>
            {list.map((v) => {
              const current = v.version === file.version
              const looking = viewing?.id === v.id || (current && !viewing)
              return (
                <li key={v.id} className={cn('border-b border-border px-4 py-3', looking && 'bg-accent-soft')}>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium">Version {v.version}</span>
                    {current && <span className="rounded bg-ok-soft px-1.5 py-0.5 text-[11px] font-medium text-ok">Current</span>}
                  </div>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    {dateTime(v.created_at)}
                    {v.created_by_name ? ` · ${v.created_by_name}` : ''}
                  </p>
                  <p className="text-xs text-ink-muted">
                    {SOURCE_LABEL[v.source] ?? v.source} · {fileSize(v.size)}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {previewable && !looking && (
                      <Button size="sm" variant="secondary" onClick={() => onView(v)}>
                        View
                      </Button>
                    )}
                    {canEdit && !current && <RestoreButton file={file} version={v} userId={userId} onDone={onChanged} />}
                    <Button size="sm" variant="ghost" onClick={() => void downloadStored(api, v.storage_path, file.name)}>
                      Download
                    </Button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </aside>
  )
}

function RestoreButton({ file, version, userId, onDone }: { file: LibFile; version: LibVersion; userId: string; onDone: () => void }) {
  const { api } = useLibrary()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <>
      <Button
        size="sm"
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          setError(null)
          const err = await api.restoreVersion(file, version, userId)
          setBusy(false)
          if (err) setError(err)
          else onDone()
        }}
      >
        {busy ? 'Restoring…' : 'Restore'}
      </Button>
      {error && <span className="basis-full text-xs text-danger">{error}</span>}
    </>
  )
}
