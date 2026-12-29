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
import { tipReportEmployees, type TipReportEmployee } from '@/lib/queries/isolved'
import { siteNumber } from '@/lib/queries/sitePerformance'
import { employeesCsv, employeesXlsx, KEY_HEADER, loadTips, plainDollars, SITE_HEADER, siteCode, siteValue, tipLines, TIPS_HEADER, tipsCsv, type SiteTips, type Split } from './tipsImport'

// Tips Import (/app/hr/tips-import): FlexWash's tips for the whole company or one site, and each
// employee's share, on iSolved's people, hours and wages. Nothing is saved in Operator yet; it's
// read from FlexWash and iSolved each time.

const ALL = 'all'
const day = (d: string) => format(parseISO(d), 'EEE, MMM d, yyyy')
const short = (d: string) => format(parseISO(d), 'MMM d, yyyy')
const money = (cents: number) => currency(cents / 100)

type Report = { scope: string; start: string; end: string; rows: SiteTips[]; people: TipReportEmployee[] | null; peopleError: string | null }

function save(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  URL.revokeObjectURL(a.href)
}

export default function TipsImportPage() {
  const locations = useManagedLocations()
  const [sites, setSites] = useState<FlexSite[] | null>(null)
  const [scope, setScope] = useState(ALL)
  const [start, setStart] = useState(() => format(startOfMonth(new Date()), 'yyyy-MM-dd'))
  const [end, setEnd] = useState(() => format(new Date(), 'yyyy-MM-dd'))
  const [report, setReport] = useState<Report | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [view, setView] = useState<'employees' | 'tips'>('employees')
  const [split, setSplit] = useState<Split>('equal')
  const [pool, setPool] = useState('') // one site's tip pool, as typed

  useEffect(() => { void flexwashSales.sites().then(setSites) }, [])

  const notOnFlexwash = useMemo(() => {
    if (!sites) return []
    const on = new Set(sites.map((s) => s.site_number))
    return locations.map((l) => siteNumber(l.name)).filter((n): n is number => n != null && !on.has(n)).sort((a, b) => a - b)
  }, [sites, locations])

  // The employees are for every site, so moving between sites keeps them.
  const pull = async (which: string, keep?: Report) => {
    if (!sites) return
    setScope(which)
    setBusy(true)
    setError(null)
    try {
      const from = keep?.start ?? start
      const to = keep?.end ?? end
      const [rows, staff] = await Promise.all([
        loadTips(which === ALL ? sites : sites.filter((s) => s.car_wash_id === which), from, to, flexwashSales.accounting),
        keep?.people
          ? { people: keep.people, peopleError: null }
          : tipReportEmployees(from, to).then(
            (people) => ({ people, peopleError: null }),
            (e) => ({ people: null, peopleError: e instanceof Error ? e.message : 'iSolved did not answer.' }),
          ),
      ])
      if (rows.every((r) => r.days.length > 0 && r.missing.length === r.days.length)) throw new Error('FlexWash did not answer. Try again in a minute.')
      setReport({ scope: which, start: from, end: to, rows, ...staff })
      setPool(which === ALL ? '' : (rows[0].cents / 100).toFixed(2))
    } catch (e) {
      setReport(null)
      setError(e instanceof Error ? e.message : 'The report did not load.')
    } finally {
      setBusy(false)
    }
  }

  const badDates = !start || !end || start > end
  const gaps = report?.rows.filter((r) => r.missing.length > 0) ?? []
  const total = report?.rows.reduce((a, r) => a + r.cents, 0) ?? 0
  const one = report && report.scope !== ALL ? report.rows[0] : null

  const typed = Math.round(Number(pool) * 100)
  const poolCents = one ? (pool.trim() && typed >= 0 ? typed : one.cents) : 0
  const pools = report?.rows.map((r) => ({ site: siteCode(r.site.site_number), cents: one ? poolCents : r.cents })) ?? []
  const lines = report?.people ? tipLines(report.people, pools, split) : []
  const noId = lines.filter((l) => !l.employeeId)
  const nobody = pools.filter((p) => p.cents > 0 && !lines.some((l) => l.site === p.site))
  const noSite = report?.people?.filter((p) => p.site === 'Unassigned') ?? []

  const fileName = (kind: string) => `${kind}-${one ? siteCode(one.site.site_number) : 'company'}-${report?.start}-to-${report?.end}`
  const downloadCsv = () => {
    if (!report) return
    if (view === 'tips') save(new Blob([tipsCsv(report.rows)], { type: 'text/csv' }), `${fileName('tips')}.csv`)
    else save(new Blob(['\uFEFF', employeesCsv(lines, report)], { type: 'text/csv' }), `${fileName('tip-pool')}-${split}.csv`)
  }
  const downloadExcel = async () => {
    if (report) save(await employeesXlsx(lines, report), `${fileName('tip-pool')}-${split}.xlsx`)
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Tips Import" subtitle="Tips from FlexWash, shared out over the employees in iSolved, for the whole company or one site." />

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
              {one && <Button variant="secondary" onClick={() => void pull(ALL, report)}>Entire company</Button>}
              {view === 'employees' && <Button variant="secondary" onClick={() => void downloadExcel()} disabled={!lines.length}>Download Excel</Button>}
              <Button variant="secondary" onClick={downloadCsv} disabled={view === 'employees' && !lines.length}>Download CSV</Button>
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
          <div className="flex flex-wrap items-end gap-3 border-t border-border px-4 py-3">
            <div className="flex rounded-md border border-border p-0.5" role="group" aria-label="Show">
              {([['employees', 'Employees'], ['tips', one ? 'Tips by day' : 'Tips by site']] as const).map(([v, label]) => (
                <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`rounded px-3 py-1.5 text-sm font-medium ${view === v ? 'bg-accent-soft text-accent' : 'text-ink-muted hover:text-ink'}`}>{label}</button>
              ))}
            </div>
            {view === 'employees' && report.people && (
              <>
                <label className="flex flex-col gap-1 text-xs font-medium text-ink-muted">
                  Split tips
                  <Select value={split} onChange={(e) => setSplit(e.target.value as Split)} className="h-9 w-40">
                    <option value="equal">Equal shares</option>
                    <option value="hours">By hours worked</option>
                  </Select>
                </label>
                {one && (
                  <label className="flex flex-col gap-1 text-xs font-medium text-ink-muted">
                    Tip pool ($)
                    <Input type="number" min="0" step="0.01" value={pool} onChange={(e) => setPool(e.target.value)} className="h-9 w-32" />
                  </label>
                )}
                {one && poolCents !== one.cents && <p className="pb-2 text-xs text-warn">Using the amount you typed. FlexWash has {money(one.cents)}.</p>}
              </>
            )}
          </div>
          {view === 'employees' && (
            report.people ? (
              <>
                {(noId.length > 0 || nobody.length > 0 || noSite.length > 0) && (
                  <div className="mx-4 mb-3 space-y-1 rounded-md bg-warn-soft px-3 py-2 text-sm text-warn" role="alert">
                    {noId.length > 0 && <p>No Employee ID in iSolved: {noId.map((l) => `${l.name} (${l.site})`).join(', ')}.</p>}
                    {nobody.length > 0 && <p>Tips with nobody to share them, because iSolved has no hours there: {nobody.map((p) => `${p.site} ${money(p.cents)}`).join(', ')}.</p>}
                    {noSite.length > 0 && <p>Not in this report, because their iSolved hours have no site: {noSite.map((p) => `${p.name} (${p.hours.toFixed(2)} hours)`).join(', ')}.</p>}
                  </div>
                )}
                <div className="overflow-x-auto border-t border-border">
                  <table className="w-full whitespace-nowrap text-sm">
                    <thead className="bg-content text-left text-xs text-ink-muted">
                      <tr>
                        <th className="px-4 py-2 font-medium">{SITE_HEADER}</th>
                        <th className="px-4 py-2 font-medium">Employee</th>
                        <th className="px-4 py-2 font-medium">{KEY_HEADER}</th>
                        {['Wage', 'Paid Hours', 'Labor Cost', TIPS_HEADER, 'Tip Share / Hour', 'Base Pay + Tips / Hour'].map((h) => <th key={h} className="px-4 py-2 text-right font-medium">{h}</th>)}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {lines.map((l) => (
                        <tr key={`${l.site}|${l.employeeId ?? l.name}`}>
                          <td className="px-4 py-2 tabular-nums text-ink">{siteValue(l.site)}</td>
                          <td className="px-4 py-2 text-ink">{l.name}</td>
                          <td className={`px-4 py-2 tabular-nums ${l.employeeId ? 'text-ink' : 'text-warn'}`}>{l.employeeId ?? 'Missing'}</td>
                          {[l.wage == null ? 'Not set' : currency(l.wage), l.hours.toFixed(2), l.laborCost == null ? 'Not set' : currency(l.laborCost), plainDollars(l.shareCents), currency(l.tipPerHour), l.payPerHour == null ? 'Not set' : currency(l.payPerHour)].map((v, i) => (
                            <td key={i} className="px-4 py-2 text-right tabular-nums text-ink">{v}</td>
                          ))}
                        </tr>
                      ))}
                      {lines.length === 0 && <tr><td colSpan={9} className="px-4 py-6 text-center text-ink-muted">iSolved has no hourly employees with hours {one ? 'at this site ' : ''}on these dates.</td></tr>}
                    </tbody>
                    {lines.length > 0 && (
                      <tfoot className="border-t border-border bg-content font-medium text-ink">
                        <tr>
                          <td className="px-4 py-2" colSpan={4}>Total, {lines.length} {lines.length === 1 ? 'line' : 'lines'}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{lines.reduce((a, l) => a + l.hours, 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{currency(lines.reduce((a, l) => a + (l.laborCost ?? 0), 0))}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{plainDollars(lines.reduce((a, l) => a + l.shareCents, 0))}</td>
                          <td colSpan={2} />
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
                <p className="border-t border-border px-4 py-3 text-xs text-ink-muted">
                  Employees, hours and wages are from iSolved: hourly staff only, paid time off left out, overtime at 1.5 times, at today's wage. Someone who worked at two sites has a line at each. {KEY_HEADER} is the iSolved Employee ID.
                </p>
              </>
            ) : <p className="border-t border-border px-4 py-6 text-sm text-danger" role="alert">The employees didn't load. {report.peopleError}</p>
          )}
          {view === 'tips' && <div className="overflow-x-auto border-t border-border">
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
                        <button type="button" onClick={() => void pull(r.site.car_wash_id, report)} className="font-medium text-accent hover:underline">{siteCode(r.site.site_number)}</button>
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
          </div>}
        </section>
      )}
    </div>
  )
}
