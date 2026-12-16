import { useEffect, useState } from 'react'
import { Download, ExternalLink, FileText, Loader2, TriangleAlert } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { useCompany } from '@/lib/company'
import { buildReportPdf } from '@/features/ask/reportPdf'
import type { ReportSpec } from '@/lib/queries/askOperator'

type Ready = { url: string; filename: string }

// The hand-off card for an AI-built report. Shows what the report contains and
// a button that renders the branded PDF on demand. Once built, the file stays on
// the card as a Save link and an Open link: browsers (Edge in particular) can
// block a download started by a script after the PDF is built, but never one
// the person clicks on a link themselves.
export function ReportCard({ spec }: { spec: ReportSpec }) {
  const { profile } = useAuth()
  const { name: accountName } = useCompany()
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState<Ready | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => () => {
    if (ready) URL.revokeObjectURL(ready.url)
  }, [ready])

  const tableCount = spec.sections?.filter((s) => s.type === 'table').length ?? 0
  const summary = [
    `${spec.sections?.length ?? 0} section${spec.sections?.length === 1 ? '' : 's'}`,
    tableCount > 0 ? `${tableCount} table${tableCount === 1 ? '' : 's'}` : null,
  ]
    .filter(Boolean)
    .join(' · ')

  const build = async () => {
    setBusy(true)
    setError(null)
    try {
      const { blob, filename } = await buildReportPdf(spec, {
        brandLogoUrl: profile?.brand_logo_url ?? null,
        accountName: accountName || undefined,
      })
      const file = { url: URL.createObjectURL(blob), filename }
      setReady(file)
      const a = document.createElement('a')
      a.href = file.url
      a.download = file.filename
      document.body.appendChild(a)
      a.click()
      a.remove()
    } catch (e) {
      console.error('Report PDF failed', e)
      setError(e instanceof Error && e.message ? e.message : 'Unknown error')
    } finally {
      setBusy(false)
    }
  }

  const pill =
    'inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] font-medium transition active:scale-95'

  return (
    <div className="rounded-2xl border border-border bg-gradient-to-b from-card to-content p-3.5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
          <FileText className="size-5" />
        </span>
        <div className="min-w-0 flex-1 basis-44">
          <div className="truncate text-[14px] font-semibold text-ink">{spec.title}</div>
          <div className="truncate text-[12px] text-ink-muted">
            {spec.subtitle ? `${spec.subtitle} · ` : ''}
            {summary}
          </div>
        </div>
        {ready ? (
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <a
              href={ready.url}
              target="_blank"
              rel="noopener"
              className={`${pill} border border-border bg-card text-ink hover:border-accent/40`}
            >
              <ExternalLink className="size-4" /> Open
            </a>
            <a href={ready.url} download={ready.filename} className={`${pill} bg-accent text-white hover:bg-accent-hover`}>
              <Download className="size-4" /> Save PDF
            </a>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => void build()}
            disabled={busy}
            className={`${pill} bg-accent text-white hover:bg-accent-hover disabled:opacity-60`}
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
            {busy ? 'Preparing…' : 'Download PDF'}
          </button>
        )}
      </div>
      {ready && (
        <p className="mt-2 text-[12px] text-ink-muted">
          PDF ready. If it didn't land in your Downloads, click Save PDF, or Open to view it in a new tab.
        </p>
      )}
      {error && (
        <p className="mt-2 flex items-start gap-1.5 text-[12px] text-danger">
          <TriangleAlert className="mt-px size-3.5 shrink-0" />
          <span>
            Couldn't build the PDF: {error}.{' '}
            <button type="button" onClick={() => void build()} className="font-medium underline">
              Try again
            </button>
          </span>
        </p>
      )}
    </div>
  )
}
