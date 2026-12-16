import { useState } from 'react'
import { CheckCircle2, ChevronDown, ChevronUp, CircleAlert, CircleMinus, Loader2, X } from 'lucide-react'
import { cn } from '@/lib/utils'

export type UploadRow = {
  id: string
  name: string
  status: 'waiting' | 'uploading' | 'done' | 'failed' | 'skipped'
  error?: string
}

// Uploads in progress and how each went, in the corner like OneDrive's.
export function UploadPanel({ rows, onClear }: { rows: UploadRow[]; onClear: () => void }) {
  const [small, setSmall] = useState(false)
  if (rows.length === 0) return null
  const working = rows.filter((r) => r.status === 'waiting' || r.status === 'uploading').length
  const failed = rows.filter((r) => r.status === 'failed').length
  const done = rows.filter((r) => r.status === 'done').length
  const title = working
    ? `Uploading ${Math.min(rows.length - working + 1, rows.length)} of ${rows.length}`
    : failed
      ? `${failed} ${failed === 1 ? 'upload' : 'uploads'} didn't finish`
      : `${done} ${done === 1 ? 'file' : 'files'} uploaded`

  return (
    <div className="fixed bottom-20 right-4 z-40 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-md border border-border bg-card shadow-xl lg:bottom-4">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2">
        {working ? (
          <Loader2 className="size-4 animate-spin text-accent" />
        ) : failed ? (
          <CircleAlert className="size-4 text-danger" />
        ) : (
          <CheckCircle2 className="size-4 text-ok" />
        )}
        <span className="flex-1 text-sm font-medium text-ink">{title}</span>
        <button type="button" onClick={() => setSmall((s) => !s)} aria-label={small ? 'Show uploads' : 'Hide uploads'} className="rounded p-1 text-ink-muted hover:text-ink">
          {small ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
        </button>
        {!working && (
          <button type="button" onClick={onClear} aria-label="Close" className="rounded p-1 text-ink-muted hover:text-ink">
            <X className="size-4" />
          </button>
        )}
      </div>
      {!small && (
        <ul className="max-h-64 overflow-y-auto py-1">
          {rows.map((r) => (
            <li key={r.id} className="flex items-start gap-2 px-3 py-1.5 text-sm">
              <span className="mt-0.5 shrink-0">
                {r.status === 'uploading' ? (
                  <Loader2 className="size-4 animate-spin text-accent" />
                ) : r.status === 'done' ? (
                  <CheckCircle2 className="size-4 text-ok" />
                ) : r.status === 'failed' ? (
                  <CircleAlert className="size-4 text-danger" />
                ) : r.status === 'skipped' ? (
                  <CircleMinus className="size-4 text-ink-subtle" />
                ) : (
                  <span className="block size-4 rounded-full border-2 border-border" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn('block truncate', r.status === 'skipped' ? 'text-ink-muted' : 'text-ink')} title={r.name}>
                  {r.name}
                </span>
                {r.error && <span className="block text-xs text-danger">{r.error}</span>}
                {r.status === 'skipped' && <span className="block text-xs text-ink-muted">Skipped</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
