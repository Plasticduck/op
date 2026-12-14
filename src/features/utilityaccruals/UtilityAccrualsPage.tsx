import { useCallback, useEffect, useState } from 'react'
import { Download, ExternalLink, Loader2, Mail, RefreshCw, TriangleAlert } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { utilityReports, type UtilityReport } from '@/lib/queries/utilityReports'

// Finance > Utility Accruals. For now it lists the monthly reports as they arrive by email;
// Kevan is giving the rest of the instructions as we go.

const INBOX = 'mwinvoices@washlyfe.com'
const SUBJECT = 'Report from MIGHTYWASH OPERATIONS, LLC'

const when = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
const size = (n: number | null) => (n == null ? '' : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)

export default function UtilityAccrualsPage() {
  const [reports, setReports] = useState<UtilityReport[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setReports(await utilityReports.list())
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the reports.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const open = async (r: UtilityReport, download: boolean) => {
    // Opened before the link is ready, or the browser blocks the new tab.
    const tab = download ? null : window.open('', '_blank')
    try {
      const url = await utilityReports.fileUrl(r, download)
      if (tab) tab.location.href = url
      else window.location.assign(url)
      setError(null)
    } catch (e) {
      tab?.close()
      setError(e instanceof Error ? e.message : 'Could not open the file.')
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title="Utility Accruals"
        subtitle="Monthly utility reports, filed here as they arrive by email."
        actions={(
          <Button variant="secondary" onClick={() => void load()} disabled={loading}>
            {loading ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />} Refresh
          </Button>
        )}
      />

      {error && (
        <div className="mt-4 flex items-start gap-2 rounded-lg border border-danger/40 bg-danger-soft px-4 py-3 text-sm text-danger">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" /> {error}
        </div>
      )}

      {reports?.length === 0 && (
        <div className="mt-6 flex flex-col items-center rounded-xl border border-dashed border-border bg-card px-6 py-16 text-center">
          <div className="flex size-12 items-center justify-center rounded-full bg-accent-soft text-accent"><Mail className="size-6" /></div>
          <p className="mt-4 text-sm font-medium text-ink">No reports yet</p>
          <p className="mt-1 max-w-md text-sm text-ink-muted">
            Email the report as an attachment to <span className="font-medium text-ink">{INBOX}</span> with the subject <span className="font-medium text-ink">{SUBJECT}</span>. It shows up here a minute or two later.
          </p>
        </div>
      )}

      {reports && reports.length > 0 && (
        <section className="mt-6 overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[680px] text-sm">
            <thead className="border-b border-border bg-content text-left text-xs uppercase tracking-wide text-ink-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">Received</th>
                <th className="px-4 py-2.5 font-medium">Report</th>
                <th className="px-4 py-2.5 font-medium">Sent by</th>
                <th className="px-4 py-2.5"><span className="sr-only">Open the file</span></th>
              </tr>
            </thead>
            <tbody>
              {reports.map((r) => (
                <tr key={r.id} className="border-t border-border first:border-t-0">
                  <td className="whitespace-nowrap px-4 py-3 text-ink">{when(r.received_at)}</td>
                  <td className="px-4 py-3">
                    {r.file_path
                      ? <><span className="font-medium text-ink">{r.file_name}</span> <span className="text-xs text-ink-subtle">{size(r.file_size)}</span></>
                      : <span className="text-warn">The email had no report file attached</span>}
                  </td>
                  <td className="px-4 py-3 text-ink-muted">
                    {r.sender_name || r.sender_email}
                    {r.sender_name && r.sender_email && <div className="text-xs text-ink-subtle">{r.sender_email}</div>}
                  </td>
                  <td className="px-4 py-3">
                    {r.file_path && (
                      <div className="flex justify-end gap-2">
                        {r.content_type === 'application/pdf' && (
                          <Button size="sm" variant="secondary" onClick={() => void open(r, false)}><ExternalLink className="size-4" /> Open</Button>
                        )}
                        <Button size="sm" variant="secondary" onClick={() => void open(r, true)}><Download className="size-4" /> Download</Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {loading && !reports && (
        <div className="mt-10 flex items-center justify-center gap-2 text-sm text-ink-muted"><Loader2 className="size-5 animate-spin" /> Loading</div>
      )}
    </div>
  )
}
