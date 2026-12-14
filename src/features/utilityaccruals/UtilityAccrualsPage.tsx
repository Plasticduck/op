import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { CheckCircle2, Download, ExternalLink, Loader2, Mail, RefreshCw, TriangleAlert } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Select } from '@/components/ui/Select'
import { suggestAccruals, UTILITIES } from '@/lib/utilityAccruals'
import { utilityReports, type ReadReport, type UtilityReport } from '@/lib/queries/utilityReports'
import { downloadCsv } from '@/lib/csv'

// Finance > Utility Accruals. The monthly QuickBooks report arrives by email; this shows its
// Utilities section by location, the bills that look missing (zero or negative), and what to
// accrue for each. The rules are in lib/utilityAccruals.ts.

const INBOX = 'mwinvoices@washlyfe.com'
const SUBJECT = 'Report from MIGHTYWASH OPERATIONS, LLC'

const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const monthName = (m: string, short = false) => new Date(`${m}-15T12:00:00`).toLocaleDateString('en-US', { month: short ? 'short' : 'long', year: 'numeric' })
const monthBefore = (m: string) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5) - 2, 15)).toISOString().slice(0, 7)
const when = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
const size = (n: number | null) => (n == null ? '' : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)
const utilityName = (gl: string) => UTILITIES.find((u) => u.gl === gl)?.name ?? gl

export default function UtilityAccrualsPage() {
  const [reports, setReports] = useState<ReadReport[] | null>(null)
  const [month, setMonth] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setReports(await utilityReports.read(await utilityReports.list()))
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

  const view = useMemo(() => {
    const parsed = (reports ?? []).flatMap((r) => (r.parsed ? [r.parsed] : []))
    const months = [...new Set(parsed.map((p) => p.month))].sort().reverse()
    // The newest report for the month, if it was sent more than once.
    const report = parsed.find((p) => p.month === (months.includes(month) ? month : months[0]))
    if (!report) return null
    const { rows, months: before } = suggestAccruals(report, parsed)
    const flagged = rows.flatMap((r) => r.cells.filter((c) => c.flagged).map((c) => ({ location: r.location, ...c })))
    return { report, months, rows, before, flagged }
  }, [reports, month])

  const exportCsv = () => {
    if (!view) return
    downloadCsv(`utility-accruals-${view.report.month}.csv`, [
      ['Month', 'Location', 'Account', 'Utility', 'Booked', ...view.before.map((m) => monthName(m, true)), 'Usual month', 'Accrual'],
      ...view.flagged.map((f) => [
        view.report.month, f.location, f.gl, utilityName(f.gl), f.booked,
        ...view.before.map((m) => f.before.find((b) => b.month === m)?.amount ?? ''), f.usual ?? '', f.accrue ?? '',
      ]),
    ])
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title="Utility Accruals"
        subtitle="Missing utility bills by location, and what to accrue for them, from the monthly QuickBooks report."
        actions={(
          <>
            {view && (
              <div className="w-44">
                <Select aria-label="Month" value={view.report.month} onChange={(e) => setMonth(e.target.value)}>
                  {view.months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
                </Select>
              </div>
            )}
            <Button variant="secondary" onClick={() => void load()} disabled={loading}>
              {loading ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />} Refresh
            </Button>
          </>
        )}
      />

      {error && <Note tone="danger">{error}</Note>}

      {reports?.length === 0 && (
        <div className="mt-6 flex flex-col items-center rounded-xl border border-dashed border-border bg-card px-6 py-16 text-center">
          <div className="flex size-12 items-center justify-center rounded-full bg-accent-soft text-accent"><Mail className="size-6" /></div>
          <p className="mt-4 text-sm font-medium text-ink">No reports yet</p>
          <p className="mt-1 max-w-md text-sm text-ink-muted">
            Email the Profit &amp; Loss by location, as an Excel attachment, to <span className="font-medium text-ink">{INBOX}</span> with the subject <span className="font-medium text-ink">{SUBJECT}</span>. It shows up here a minute or two later.
          </p>
        </div>
      )}

      {view && (
        <>
          {view.report.mismatches.length > 0 && (
            <Note tone="danger">{`These locations don't add up to the report's own utilities total, so check them against the file: ${view.report.mismatches.join(', ')}.`}</Note>
          )}
          {view.before.length < 3 && (
            <Note tone="warn">
              {view.before.length === 0
                ? 'No earlier months are available, so nothing can be estimated yet.'
                : `The estimates below use only ${view.before.map((m) => monthName(m)).join(' and ')}. Three earlier months work better.`}
              {` Email the same report for ${monthName(monthBefore(view.before.at(-1) ?? view.report.month))} to add to the history.`}
            </Note>
          )}

          {/* What to accrue */}
          <section className="mt-6 overflow-hidden rounded-xl border border-border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
              <div>
                <h2 className="text-sm font-semibold text-ink">To accrue for {monthName(view.report.month)}</h2>
                <p className="text-xs text-ink-muted">Zero or negative on the report, where there has been a bill in the months before.</p>
              </div>
              {view.flagged.length > 0 && <Button size="sm" variant="secondary" onClick={exportCsv}><Download className="size-4" /> CSV</Button>}
            </div>
            {view.flagged.length === 0 ? (
              <p className="flex items-center justify-center gap-2 px-4 py-8 text-sm text-ink-muted"><CheckCircle2 className="size-4 text-ok" /> Every utility with a bill in earlier months has one this month.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-sm">
                  <thead className="bg-content text-left text-xs uppercase tracking-wide text-ink-muted">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Location</th>
                      <th className="px-3 py-2.5 font-medium">Utility</th>
                      <th className="px-3 py-2.5 text-right font-medium">{monthName(view.report.month, true)}</th>
                      {view.before.map((m) => <th key={m} className="px-3 py-2.5 text-right font-medium">{monthName(m, true)}</th>)}
                      <th className="px-3 py-2.5 text-right font-medium">Usual month</th>
                      <th className="px-4 py-2.5 text-right font-medium">Accrue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {view.flagged.map((f) => (
                      <tr key={f.location + f.gl} className="border-t border-border">
                        <td className="px-4 py-2 font-medium text-ink">{f.location}</td>
                        <td className="px-3 py-2 text-ink-muted">{utilityName(f.gl)}</td>
                        <td className="px-3 py-2 text-right font-medium tabular-nums text-danger">{money(f.booked)}</td>
                        {view.before.map((m) => {
                          const b = f.before.find((x) => x.month === m)
                          return <td key={m} className="px-3 py-2 text-right tabular-nums text-ink-subtle">{b ? money(b.amount) : ''}</td>
                        })}
                        <td className="px-3 py-2 text-right tabular-nums text-ink-muted">{f.usual === null ? '' : money(f.usual)}</td>
                        <td className="px-4 py-2 text-right font-semibold tabular-nums text-ink">{f.accrue === null ? <span className="text-xs font-medium text-warn">No estimate</span> : money(f.accrue)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-border bg-content font-semibold text-ink">
                      <td className="px-4 py-2.5" colSpan={4 + view.before.length}>Total</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{money(view.flagged.reduce((a, f) => a + (f.accrue ?? 0), 0))}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </section>
          <p className="mt-2 text-xs text-ink-subtle">
            A usual month is the middle of the last three months, so one odd month doesn't throw it off. The accrual brings this month up to that: a negative is treated as last month's accrual reversed with no bill yet, so it takes the usual month plus the amount reversed.
          </p>

          {/* Everything on the report */}
          <section className="mt-6 overflow-hidden rounded-xl border border-border bg-card">
            <h2 className="border-b border-border px-4 py-3 text-sm font-semibold text-ink">Utilities by location, {monthName(view.report.month)}</h2>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] text-sm">
                <thead className="bg-content text-left text-xs uppercase tracking-wide text-ink-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Location</th>
                    {UTILITIES.map((u) => <th key={u.gl} className="px-3 py-2.5 text-right font-medium">{u.name}</th>)}
                    <th className="px-4 py-2.5 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {view.rows.map((r) => (
                    <tr key={r.location} className="border-t border-border">
                      <td className="whitespace-nowrap px-4 py-2 font-medium text-ink">{r.location}</td>
                      {r.cells.map((c) => (
                        <td key={c.gl} className={`px-3 py-2 text-right tabular-nums ${c.flagged ? 'bg-danger-soft font-medium text-danger' : c.booked === 0 ? 'text-ink-subtle' : 'text-ink-muted'}`}>{money(c.booked)}</td>
                      ))}
                      <td className="px-4 py-2 text-right font-medium tabular-nums text-ink">{money(r.booked)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {reports && reports.length > 0 && (
        <section className="mt-6 overflow-x-auto rounded-xl border border-border bg-card">
          <h2 className="border-b border-border px-4 py-3 text-sm font-semibold text-ink">Reports received</h2>
          <table className="w-full min-w-[680px] text-sm">
            <tbody>
              {reports.map(({ report: r, parsed, problem }) => (
                <tr key={r.id} className="border-t border-border first:border-t-0">
                  <td className="whitespace-nowrap px-4 py-3 text-ink">{when(r.received_at)}</td>
                  <td className="px-4 py-3">
                    {r.file_name && <div><span className="font-medium text-ink">{r.file_name}</span> <span className="text-xs text-ink-subtle">{size(r.file_size)}</span></div>}
                    {parsed && <div className="text-xs text-ink-muted">{monthName(parsed.month)}, {parsed.locations.length} locations</div>}
                    {problem && <div className="text-xs text-warn">{problem}</div>}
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

function Note({ tone, children }: { tone: 'danger' | 'warn'; children: ReactNode }) {
  return (
    <div className={`mt-4 flex items-start gap-2 rounded-lg border px-4 py-3 text-sm ${tone === 'danger' ? 'border-danger/40 bg-danger-soft text-danger' : 'border-warn/40 bg-warn-soft text-ink'}`}>
      <TriangleAlert className="mt-0.5 size-4 shrink-0" /> <span>{children}</span>
    </div>
  )
}
