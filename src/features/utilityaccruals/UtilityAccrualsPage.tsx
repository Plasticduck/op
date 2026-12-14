import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { CheckCircle2, Download, ExternalLink, Info, Loader2, Mail, RefreshCw, TriangleAlert } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Select } from '@/components/ui/Select'
import { billedMonths, fpaMonths, monthBefore, siteKey, suggestAccruals, UTILITIES, type ParsedReport } from '@/lib/utilityAccruals'
import { utilityReports, type ReadReport, type UtilityReport } from '@/lib/queries/utilityReports'
import { fpa, type FpaSite } from '@/lib/queries/fpa'
import { downloadCsv } from '@/lib/csv'
import { EstimateVsFpa, ReportVsFpa } from './FpaChecks'
import { money, monthName, utilityName } from './format'

// Finance > Utility Accruals. The monthly QuickBooks report arrives by email; this shows its
// Utilities section by location, the bills that look missing (zero or negative), and what to
// accrue for each. The rules are in lib/utilityAccruals.ts. The FP&A model's closed months
// fill in history no report covers, can be picked as a month themselves, and are what the
// report and the estimates are tested against.

const INBOX = 'mwinvoices@washlyfe.com'
const SUBJECT = 'Report from MIGHTYWASH OPERATIONS, LLC'

// Closed months of the FP&A on offer, and how far back each needs history (a year of bills).
const FPA_CHOICES = 6
const FPA_MONTHS = FPA_CHOICES + 12

type Model = { months: ParsedReport[]; sites: FpaSite[] }

async function loadModel(): Promise<Model> {
  const version = await fpa.version()
  if (!version?.last_closed_month) return { months: [], sites: [] }
  let from = version.last_closed_month.slice(0, 7)
  for (let i = 1; i < FPA_MONTHS; i++) from = monthBefore(from)
  const [lines, sites] = await Promise.all([fpa.accountLines(UTILITIES.map((u) => u.gl), `${from}-01`), fpa.sites()])
  return { months: fpaMonths(lines), sites }
}

// A wash closed for the month, so a reader knows old bills aren't a guide and some have stopped.
function closedNote(sites: FpaSite[], location: string, month: string): string | null {
  const site = sites.find((x) => x.site_number === Number(siteKey(location)))
  if (!site?.closed_from || site.closed_from.slice(0, 7) > month) return null
  if (!site.reopen_date) return `Closed since ${monthName(site.closed_from, true)}`
  return site.reopen_date.slice(0, 7) > month ? `Closed since ${monthName(site.closed_from, true)}, reopens ${monthName(site.reopen_date, true)}` : null
}

const when = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
const size = (n: number | null) => (n == null ? '' : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)

export default function UtilityAccrualsPage() {
  const [reports, setReports] = useState<ReadReport[] | null>(null)
  const [model, setModel] = useState<Model>({ months: [], sites: [] })
  const [modelError, setModelError] = useState<string | null>(null)
  const [month, setMonth] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    // Either one is worth showing without the other.
    await Promise.all([
      utilityReports.list().then(utilityReports.read).then(
        (r) => { setReports(r); setError(null) },
        (e) => setError(e instanceof Error ? e.message : 'Could not load the reports.'),
      ),
      loadModel().then(
        (m) => { setModel(m); setModelError(null) },
        () => setModelError("The FP&A couldn't be loaded, so this uses only the emailed reports. Refresh to try again."),
      ),
    ])
    setLoading(false)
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
    if (loading && !reports) return null
    const parsed = (reports ?? []).flatMap((r) => (r.parsed ? [r.parsed] : []))
    const emailed = new Set(parsed.map((p) => p.month))
    const months = [...new Set([...emailed, ...model.months.slice(0, FPA_CHOICES).map((m) => m.month)])].sort().reverse()
    const newest = [...emailed].sort().at(-1) ?? months[0]
    const pick = months.includes(month) ? month : newest
    // The newest report for the month, if it was sent more than once, else the FP&A's.
    const report = parsed.find((p) => p.month === pick) ?? model.months.find((m) => m.month === pick)
    if (!report) return null
    const { rows, months: before } = suggestAccruals(report, [...parsed, ...model.months])
    const flagged = rows.flatMap((r) => {
      const closed = closedNote(model.sites, r.location, report.month)
      return r.cells.filter((c) => c.flagged).map((c) => {
        const billed = billedMonths(model.months, report.month, r.location, c.gl)
        const notes = [
          ...(c.over > 0 ? [`Less ${money(c.over)} that ${monthName(monthBefore(report.month), true)} ran over`] : []),
          ...(billed !== null && billed < 10 ? [`Billed in ${billed} of the last 12 months`] : []),
        ]
        return { location: r.location, closed, notes, ...c }
      })
    })
    // Months that came from the model rather than a report.
    const filled = new Set(before.filter((m) => !parsed.some((p) => p.months.includes(m))))
    return { report, months, emailed, rows, before, filled, flagged, fromFpa: !emailed.has(report.month) }
  }, [reports, model, month, loading])

  const exportCsv = () => {
    if (!view) return
    downloadCsv(`utility-accruals-${view.report.month}.csv`, [
      ['Month', 'Location', 'Account', 'Utility', 'Booked', ...view.before.map((m) => monthName(m, true)), 'Usual month', 'Accrual', 'Notes'],
      ...view.flagged.map((f) => [
        view.report.month, f.location, f.gl, utilityName(f.gl), f.booked,
        ...view.before.map((m) => f.before.find((b) => b.month === m)?.amount ?? ''), f.usual ?? '', f.accrue ?? '', [f.closed, ...f.notes].filter(Boolean).join('. '),
      ]),
    ])
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title="Utility Accruals"
        subtitle="Missing utility bills by location, and what to accrue for them, from the monthly QuickBooks report and the FP&A model."
        actions={(
          <>
            {view && (
              <div className="w-56">
                <Select aria-label="Month" value={view.report.month} onChange={(e) => setMonth(e.target.value)}>
                  {view.months.map((m) => <option key={m} value={m}>{monthName(m)}{view.emailed.has(m) ? '' : ' (FP&A)'}</option>)}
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
      {modelError && <Note tone="warn">{modelError}</Note>}
      {view?.fromFpa && (
        <Note tone="info">
          {`This is ${monthName(view.report.month)} from the FP&A, after the books closed.`}
          {reports?.length === 0 && ` No report has come in yet. Email the Profit & Loss by location, as an Excel attachment, to ${INBOX} with the subject "${SUBJECT}" and that month takes over here.`}
        </Note>
      )}

      {reports?.length === 0 && !view && !loading && (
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
                <p className="text-xs text-ink-muted">Zero or negative, where there has been a bill in the months before.</p>
              </div>
              {view.flagged.length > 0 && <Button size="sm" variant="secondary" onClick={exportCsv}><Download className="size-4" /> CSV</Button>}
            </div>
            {view.flagged.length === 0 ? (
              <p className="flex items-center justify-center gap-2 px-4 py-8 text-sm text-ink-muted"><CheckCircle2 className="size-4 text-ok" /> Every utility with a bill in earlier months has one this month.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[940px] text-sm">
                  <thead className="bg-content text-left text-xs uppercase tracking-wide text-ink-muted">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Location</th>
                      <th className="px-3 py-2.5 font-medium">Utility</th>
                      <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium">{monthName(view.report.month, true)}</th>
                      {view.before.map((m) => (
                        <th key={m} className="whitespace-nowrap px-3 py-2.5 text-right font-medium">
                          {monthName(m, true)}
                          {view.filled.has(m) && !view.fromFpa && <span className="block text-[10px] font-normal normal-case tracking-normal text-ink-subtle">from FP&amp;A</span>}
                        </th>
                      ))}
                      <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium">Usual month</th>
                      <th className="px-4 py-2.5 text-right font-medium">Accrue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {view.flagged.map((f) => (
                      <tr key={f.location + f.gl} className="border-t border-border">
                        <td className="px-4 py-2 font-medium text-ink">
                          {f.location}
                          {f.closed && <span className="block text-xs font-normal text-warn">{f.closed}</span>}
                        </td>
                        <td className="px-3 py-2 text-ink-muted">
                          {utilityName(f.gl)}
                          {f.notes.map((n) => <span key={n} className="block text-xs text-ink-subtle">{n}</span>)}
                        </td>
                        <td className="px-3 py-2 text-right font-medium tabular-nums text-danger">{money(f.booked)}</td>
                        {view.before.map((m) => {
                          const b = f.before.find((x) => x.month === m)
                          return <td key={m} className="px-3 py-2 text-right tabular-nums text-ink-subtle">{b ? money(b.amount) : ''}</td>
                        })}
                        <td className="px-3 py-2 text-right tabular-nums text-ink-muted">{f.usual === null ? '' : money(f.usual)}</td>
                        <td className="px-4 py-2 text-right font-semibold tabular-nums text-ink">{f.accrue === null ? <span className="whitespace-nowrap text-xs font-medium text-warn">No estimate</span> : money(f.accrue)}</td>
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
            A usual month is the middle of the last three months, so one odd month doesn't throw it off. The accrual brings this month up to that: a negative is treated as last month's accrual reversed with no bill yet, so it takes the usual month plus the amount reversed, less whatever last month ran over.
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

          {!view.fromFpa && model.months.length > 0 && <ReportVsFpa report={view.report} model={model.months} />}
        </>
      )}

      {model.months.length > 0 && <EstimateVsFpa model={model.months} />}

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

      {loading && !view && (
        <div className="mt-10 flex items-center justify-center gap-2 text-sm text-ink-muted"><Loader2 className="size-5 animate-spin" /> Loading</div>
      )}
    </div>
  )
}

const TONES = {
  danger: 'border-danger/40 bg-danger-soft text-danger',
  warn: 'border-warn/40 bg-warn-soft text-ink',
  info: 'border-accent/30 bg-accent-soft text-ink',
}
function Note({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) {
  const Icon = tone === 'info' ? Info : TriangleAlert
  return (
    <div className={`mt-4 flex items-start gap-2 rounded-lg border px-4 py-3 text-sm ${TONES[tone]}`}>
      <Icon className="mt-0.5 size-4 shrink-0" /> <span>{children}</span>
    </div>
  )
}
