import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Download, Loader2 } from 'lucide-react'
import { format, parseISO, startOfMonth } from 'date-fns'
import { PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { currency } from '@/lib/format'
import { useManagedLocations } from '@/lib/locations'
import { flexwashSales, type FlexSite } from '@/lib/queries/flexwashSales'
import { siteNumber } from '@/lib/queries/sitePerformance'
import { loadTips, siteCode, tipsCsv, type SiteTips } from './tipsImport'

// Tips Import (/app/hr/tips-import): FlexWash's tips for the whole company or one site.
// Nothing is saved in Operator yet; it's read from FlexWash each time.

const ALL = 'all'
const day = (d: string) => format(parseISO(d), 'EEE, MMM d, yyyy')
const short = (d: string) => format(parseISO(d), 'MMM d, yyyy')
const money = (cents: number) => currency(cents / 100)

type Report = { scope: string; start: string; end: string; rows: SiteTips[] }

export default function TipsImportPage() {
  const locations = useManagedLocations()
  const [sites, setSites] = useState<FlexSite[] | null>(null)
  const [scope, setScope] = useState(ALL)
  const [start, setStart] = useState(() => format(startOfMonth(new Date()), 'yyyy-MM-dd'))
  const [end, setEnd] = useState(() => format(new Date(), 'yyyy-MM-dd'))
  const [report, setReport] = useState<Report | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { void flexwashSales.sites().then(setSites) }, [])

  const notOnFlexwash = useMemo(() => {
    if (!sites) return []
    const on = new Set(sites.map((s) => s.site_number))
    return locations.map((l) => siteNumber(l.name)).filter((n): n is number => n != null && !on.has(n)).sort((a, b) => a - b)
  }, [sites, locations])

  const pull = async (which: string) => {
    if (!sites) return
    setScope(which)
    setBusy(true)
    setError(null)
    try {
      const rows = await loadTips(which === ALL ? sites : sites.filter((s) => s.car_wash_id === which), start, end, flexwashSales.accounting)
      if (rows.every((r) => r.days.length > 0 && r.missing.length === r.days.length)) throw new Error('FlexWash did not answer. Try again in a minute.')
      setReport({ scope: which, start, end, rows })
    } catch (e) {
      setReport(null)
      setError(e instanceof Error ? e.message : 'The report did not load.')
    } finally {
      setBusy(false)
    }
  }

  const download = () => {
    if (!report) return
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([tipsCsv(report.rows)], { type: 'text/csv' }))
    a.download = `tips-${report.scope === ALL ? 'company' : siteCode(report.rows[0].site.site_number)}-${report.start}-to-${report.end}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const badDates = !start || !end || start > end
  const gaps = report?.rows.filter((r) => r.missing.length > 0) ?? []
  const total = report?.rows.reduce((a, r) => a + r.cents, 0) ?? 0
  const one = report && report.scope !== ALL ? report.rows[0] : null

  return (
    <div className="space-y-4">
      <PageHeader title="Tips Import" subtitle="Tips from FlexWash, for the whole company or one site." />

      <section className="rounded-md border border-border bg-card p-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-muted">
            Report for
            <Select value={scope} onChange={(e) => setScope(e.target.value)} className="h-9 w-48" disabled={!sites}>
              <option value={ALL}>Entire company</option>
              {sites?.map((s) => <option key={s.car_wash_id} value={s.car_wash_id}>{siteCode(s.site_number)}</option>)}
            </Select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-muted">
            From
            <Input type="date" value={start} max={end} onChange={(e) => setStart(e.target.value)} className="h-9 w-40" />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-muted">
            To
            <Input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} className="h-9 w-40" />
          </label>
          <Button onClick={() => void pull(scope)} disabled={busy || !sites?.length || badDates}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />} {busy ? 'Importing...' : 'Import from FlexWash'}
          </Button>
        </div>
        {notOnFlexwash.length > 0 && (
          <p className="mt-3 text-xs text-ink-muted">
            {sites!.length} sites are on FlexWash. Not included: {notOnFlexwash.map(siteCode).join(', ')}.
          </p>
        )}
        {sites?.length === 0 && <p className="mt-3 text-sm text-ink-muted">No FlexWash sites are set up for this company.</p>}
        {error && <p className="mt-3 text-sm text-danger" role="alert">{error}</p>}
      </section>

      {report && !busy && (
        <section className="rounded-md border border-border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-ink">
                {one ? siteCode(one.site.site_number) : 'Entire company'}, {short(report.start)} to {short(report.end)}
              </h2>
              <p className="mt-0.5 text-2xl font-semibold tabular-nums text-ink">{money(total)}</p>
              {total === 0 && gaps.length === 0 && <p className="text-xs text-ink-muted">FlexWash has no tips for these dates.</p>}
            </div>
            <div className="flex gap-2">
              {one && <Button variant="secondary" onClick={() => void pull(ALL)}>Entire company</Button>}
              <Button variant="secondary" onClick={download}>Download CSV</Button>
            </div>
          </div>
          {gaps.length > 0 && (
            <p className="mx-4 mb-3 flex items-start gap-2 rounded-md bg-warn-soft px-3 py-2 text-sm text-warn" role="alert">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>
                FlexWash couldn't report some days, so the total leaves them out:{' '}
                {gaps.map((r) => `${siteCode(r.site.site_number)} (${r.missing.length <= 3 ? r.missing.map((d) => format(parseISO(d), 'MMM d')).join(', ') : `${r.missing.length} days`})`).join('; ')}.
              </span>
            </p>
          )}
          <div className="overflow-x-auto border-t border-border">
            <table className="w-full text-sm">
              <thead className="bg-content text-left text-xs text-ink-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">{one ? 'Day' : 'Site'}</th>
                  {!one && <th className="px-4 py-2 text-right font-medium">Days with tips</th>}
                  <th className="px-4 py-2 text-right font-medium">Tips</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {one
                  ? one.days.map((d) => (
                    <tr key={d.date}>
                      <td className="px-4 py-2 text-ink">{day(d.date)}</td>
                      <td className={`px-4 py-2 text-right tabular-nums ${d.cents == null ? 'text-warn' : 'text-ink'}`}>{d.cents == null ? 'Not available' : money(d.cents)}</td>
                    </tr>
                  ))
                  : report.rows.map((r) => (
                    <tr key={r.site.car_wash_id}>
                      <td className="px-4 py-2">
                        <button type="button" onClick={() => void pull(r.site.car_wash_id)} className="font-medium text-accent hover:underline">{siteCode(r.site.site_number)}</button>
                        {r.site.start_date && r.site.start_date > report.start && <span className="ml-1 text-xs text-ink-muted"> on FlexWash since {short(r.site.start_date)}</span>}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums text-ink-muted">{r.days.filter((d) => d.cents).length}</td>
                      <td className={`px-4 py-2 text-right tabular-nums ${r.missing.length ? 'text-warn' : 'text-ink'}`}>{!r.days.length ? '' : r.missing.length === r.days.length ? "Couldn't load" : money(r.cents)}</td>
                    </tr>
                  ))}
                {one && one.days.length === 0 && (
                  <tr><td colSpan={2} className="px-4 py-6 text-center text-ink-muted">This site wasn't on FlexWash yet on these dates.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}
