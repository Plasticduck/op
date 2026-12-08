import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, RefreshCw, SlidersHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Select } from '@/components/ui/Select'
import { useAuth } from '@/lib/auth'
import { useCompany } from '@/lib/company'
import { useLocations } from '@/lib/locations'
import { cn } from '@/lib/utils'
import { buildRegionIndex, fetchSitePerformance, siteNumber, type SitePerformanceFeed } from '@/lib/queries/sitePerformance'
import {
  fetchCarForecast, fetchCcWorkOrders, fetchDailyCars, fetchFpaSites, saveCommandCenterTargets,
  type CcWorkOrder, type DailyCars, type FpaSite, type MonthForecast,
} from '@/lib/queries/commandCenter'
import {
  addDays, buildRows, centralDate, FORMATS, formatOf, fmtShortDay, indexFeed, monthsIn, totalsRow, windowsFor,
  type Format, type Period, type SiteMeta, type Windows,
} from './logic'
import { KPI_KEYS, mergeTargets, targetText, type KpiKey, type Targets } from './targets'
import { KpiCellBody, Legend } from './parts'
import { extrasFor, KPI_META, TONE, type DrillCtx } from './display'
import { KpiAnalysisModal, KpiComparisonModal, SiteScorecardModal } from './Drilldowns'
import { TargetsModal } from './TargetsModal'

// Dashboard - NEW (/app/dashboard-new, Kevan only for now): every Mighty Wash
// site's key numbers on one screen, green / yellow / red against targets, with
// a scorecard per site, a trend per number and a ranking per column.

type Loaded = {
  windows: Windows
  feed: SitePerformanceFeed | null
  cars: DailyCars[]
  forecast: Map<number, Map<string, MonthForecast>>
  fpaSites: FpaSite[]
  workOrders: CcWorkOrder[]
  loadedAt: Date
  problems: string[]
}

const why = (r: PromiseSettledResult<unknown>) => (r.status === 'rejected' ? (r.reason instanceof Error ? r.reason.message : String(r.reason)) : '')

// "Lubbock" from "6506 82nd Street, Lubbock, Texas, 79424".
const cityOf = (address: string | null) => {
  const parts = (address ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  return parts.length >= 3 ? parts[parts.length - 3] : parts[1] ?? ''
}

const fmtTime = (d: Date) =>
  d.toLocaleString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

export default function CommandCenterPage() {
  const { profile } = useAuth()
  const { locations } = useLocations()
  const { settings, reload } = useCompany()
  const targets = useMemo(() => mergeTargets(settings.commandCenterTargets), [settings.commandCenterTargets])

  const [data, setData] = useState<Loaded | null>(null)
  const [loading, setLoading] = useState(true)
  const [period, setPeriod] = useState<Period>('mtd')
  const [region, setRegion] = useState('')
  const [format, setFormat] = useState<Format | ''>('')
  const [desc, setDesc] = useState(false)
  const [scorecard, setScorecard] = useState<number | null>(null)
  const [analysis, setAnalysis] = useState<{ n: number; kpi: KpiKey } | null>(null)
  const [compare, setCompare] = useState<KpiKey | null>(null)
  const [targetsOpen, setTargetsOpen] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    const windows = windowsFor(centralDate())
    const months = monthsIn(windows.all)
    const [feed, cars, forecast, fpaSites, workOrders] = await Promise.allSettled([
      fetchSitePerformance(),
      fetchDailyCars(windows.all.start, windows.all.end),
      fetchCarForecast(months),
      fetchFpaSites(),
      fetchCcWorkOrders(`${addDays(windows.all.start, -1)}T00:00:00Z`),
    ])
    const problems = [
      feed.status === 'rejected' && `Site Performance feed (conversion, churn, labor, clock errors): ${why(feed)}`,
      cars.status === 'rejected' && `Daily car counts: ${why(cars)}`,
      forecast.status === 'rejected' && `FP&A forecast: ${why(forecast)}`,
      fpaSites.status === 'rejected' && `FP&A site list (formats): ${why(fpaSites)}`,
      workOrders.status === 'rejected' && `Work orders: ${why(workOrders)}`,
    ].filter((x): x is string => !!x)
    setData({
      windows,
      feed: feed.status === 'fulfilled' ? feed.value : null,
      cars: cars.status === 'fulfilled' ? cars.value : [],
      forecast: forecast.status === 'fulfilled' ? forecast.value : new Map(),
      fpaSites: fpaSites.status === 'fulfilled' ? fpaSites.value : [],
      workOrders: workOrders.status === 'fulfilled' ? workOrders.value : [],
      loadedAt: new Date(),
      problems,
    })
    setLoading(false)
  }, [])

  useEffect(() => { void load() }, [load])

  const regionIndex = useMemo(() => buildRegionIndex(locations, settings.regions), [locations, settings.regions])

  const built = useMemo(() => {
    if (!data) return null
    const feed = indexFeed(data.feed)
    const fpaBy = new Map(data.fpaSites.map((s) => [s.site, s]))
    const sites: SiteMeta[] = []
    for (const l of locations) {
      if (!/^MW\d+$/i.test(l.name.trim())) continue
      const n = siteNumber(l.name)
      if (n == null) continue
      const fpa = fpaBy.get(n)
      // Closed and not-yet-open sites have nothing to manage day to day.
      if (fpa?.status && /^(closed|pre-opening)/i.test(fpa.status)) continue
      sites.push({
        n,
        code: `#${String(n).padStart(2, '0')}`,
        name: fpa?.name?.trim() || cityOf(l.address) || l.name,
        region: regionIndex.regionForNumber(n),
        format: formatOf(fpa?.format),
        locationId: l.id,
      })
    }
    const rows = buildRows({ windows: data.windows, sites, feed, cars: data.cars, forecast: data.forecast, workOrders: data.workOrders, targets })
      // A site with no numbers anywhere (not open yet, or not reporting) stays off.
      .filter((r) => r.inFeed || r.series.cars.some((v) => v != null) || r.openWos.length > 0)
    return { rows, feed }
  }, [data, locations, regionIndex, targets])

  const visible = useMemo(() => {
    const rows = (built?.rows ?? []).filter((r) => (!region || r.region === region) && (!format || r.format === format))
    return rows.sort((a, b) => (desc ? b.n - a.n : a.n - b.n))
  }, [built, region, format, desc])

  const totals = useMemo(() => totalsRow(visible, targets), [visible, targets])
  const regionOptions = useMemo(() => regionIndex.order.filter((r) => built?.rows.some((x) => x.region === r)), [regionIndex, built])
  const formatOptions = useMemo(() => FORMATS.filter((f) => built?.rows.some((x) => x.format === f)), [built])

  const ctx: DrillCtx | null = data && built
    ? { windows: data.windows, period, targets, churnMonth: built.feed.churnMonth, churnPrevMonth: built.feed.churnPrevMonth, totals }
    : null

  const saveTargets = async (t: Targets) => {
    if (!profile) return 'Not signed in.'
    const { error } = await saveCommandCenterTargets(profile.account_id, t)
    if (error) return error.message
    await reload()
    return null
  }

  const w = data?.windows
  const periodNote = w
    ? `MTD ${w.mtd ? `${fmtShortDay(w.mtd.start)} to ${fmtShortDay(w.mtd.end)}` : 'starts tomorrow'} · T30 ${fmtShortDay(w.t30.start)} to ${fmtShortDay(w.t30.end)} · complete days, Central time`
    : ''
  const updated = data?.feed?.fetched_at ? new Date(data.feed.fetched_at) : data?.loadedAt
  const byN = (n: number) => built?.rows.find((r) => r.n === n) ?? null
  const scoreRow = scorecard != null ? byN(scorecard) : null
  const analysisRow = analysis ? byN(analysis.n) : null
  const totalExtras = {
    churnMonth: built?.feed.churnMonth ?? null,
    churnPrevMonth: built?.feed.churnPrevMonth ?? null,
    prevChurn: (() => {
      const xs = visible.map((r) => r.churn?.prevTotal).filter((v): v is number => v != null)
      return xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null
    })(),
    newWos: {
      mtd: visible.some((r) => r.newWos.mtd != null) ? visible.reduce((a, r) => a + (r.newWos.mtd ?? 0), 0) : null,
      t30: visible.reduce((a, r) => a + (r.newWos.t30 ?? 0), 0),
    },
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Dashboard - NEW</h1>
          <p className="mt-1 text-sm text-ink-muted">Every site's key numbers on one screen. Tap a site, a number or a column for more.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {updated && <span className="text-xs text-ink-muted">Last updated {fmtTime(updated)}</span>}
          <Button variant="secondary" size="sm" onClick={() => void load()} disabled={loading} aria-label="Refresh">
            <RefreshCw className={cn('size-4', loading && 'animate-spin')} /> Refresh
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setTargetsOpen(true)} data-testid="cc-targets">
            <SlidersHorizontal className="size-4" /> Targets
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-card p-3">
        <div className="w-44">
          <Select value={region} onChange={(e) => setRegion(e.target.value)} aria-label="Region" data-testid="cc-region">
            <option value="">All regions</option>
            {regionOptions.map((r) => <option key={r} value={r}>{r}</option>)}
          </Select>
        </div>
        <div className="w-40">
          <Select value={format} onChange={(e) => setFormat(e.target.value as Format | '')} aria-label="Format" data-testid="cc-format">
            <option value="">All formats</option>
            {formatOptions.map((f) => <option key={f} value={f}>{f}</option>)}
          </Select>
        </div>
        <div className="inline-flex rounded-md border border-border p-0.5" role="group" aria-label="Period">
          {([['mtd', 'Month to Date (MTD)'], ['t30', 'Trailing 30 Days (T30)']] as [Period, string][]).map(([p, label]) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              aria-pressed={period === p}
              data-testid={`cc-period-${p}`}
              className={cn('rounded px-3 py-1.5 text-sm font-medium transition', period === p ? 'bg-accent text-white' : 'text-ink-muted hover:text-ink')}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="ml-auto"><Legend /></div>
      </div>

      {data?.problems.length ? (
        <div className="rounded-md border border-warn/30 bg-warn-soft px-3 py-2 text-sm text-warn">
          <div className="font-medium">Some numbers couldn't load:</div>
          <ul className="mt-0.5 list-disc pl-5 text-xs">{data.problems.map((p) => <li key={p}>{p}</li>)}</ul>
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-md border border-border bg-card">
        <table className="w-full min-w-[1120px] border-separate border-spacing-0 text-sm" data-testid="cc-table">
          <thead>
            <tr className="bg-shell text-ink-invert">
              <th className="sticky left-0 z-10 w-44 rounded-tl-md bg-shell px-3 py-2.5 text-left">
                <button type="button" onClick={() => setDesc((d) => !d)} className="inline-flex items-center gap-1 font-semibold" aria-label="Sort by site">
                  Site {desc ? <ArrowDown className="size-4" /> : <ArrowUp className="size-4" />}
                </button>
              </th>
              {KPI_KEYS.map((k, i) => (
                <th key={k} className={cn('px-1 py-2', i === KPI_KEYS.length - 1 && 'rounded-tr-md')}>
                  <button type="button" onClick={() => setCompare(k)} className="w-full rounded px-1 py-0.5 hover:bg-white/10" data-testid={`cc-col-${k}`} title={`Compare every site on ${KPI_META[k].title}`}>
                    <div className="font-semibold">{KPI_META[k].title}</div>
                    <div className="text-[11px] font-normal opacity-75">({targetText(k, targets)})</div>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading && !built ? (
              Array.from({ length: 8 }, (_, i) => (
                <tr key={i}>
                  <td className="sticky left-0 bg-card px-3 py-3"><div className="h-4 w-28 animate-pulse rounded bg-content" /></td>
                  {KPI_KEYS.map((k) => <td key={k} className="p-1"><div className="h-[62px] animate-pulse rounded-md bg-content" /></td>)}
                </tr>
              ))
            ) : visible.length === 0 ? (
              <tr><td colSpan={KPI_KEYS.length + 1} className="px-3 py-10 text-center text-sm text-ink-muted">No sites match these filters.</td></tr>
            ) : (
              <>
                <tr className="bg-content/60" data-testid="cc-totals">
                  <td className="sticky left-0 z-[1] border-b border-border bg-content px-3 py-2">
                    <div className="font-semibold text-ink">{region || format ? 'Sites in view' : 'All sites'}</div>
                    <div className="text-xs text-ink-muted">{visible.length} site{visible.length === 1 ? '' : 's'}</div>
                  </td>
                  {KPI_KEYS.map((k) => (
                    <td key={k} className="border-b border-border p-1">
                      <button type="button" onClick={() => setCompare(k)} className={cn('w-full rounded-md px-2 py-2 text-center', TONE[totals[k].status[period]])}>
                        <KpiCellBody kpi={k} cell={totals[k]} period={period} extras={totalExtras} />
                      </button>
                    </td>
                  ))}
                </tr>
                {visible.map((r) => (
                  <tr key={r.n} data-testid={`cc-row-${r.n}`}>
                    <td className="sticky left-0 z-[1] border-b border-border bg-card px-3 py-2">
                      <button type="button" onClick={() => setScorecard(r.n)} className="group text-left" data-testid={`cc-site-${r.n}`}>
                        <div className="flex items-baseline gap-2">
                          <span className="text-base font-bold text-ink group-hover:text-accent">{r.code}</span>
                          <span className="truncate text-sm text-ink group-hover:text-accent">{r.name}</span>
                        </div>
                        <div className="text-[11px] text-ink-muted">{r.region} · {r.format}</div>
                      </button>
                    </td>
                    {KPI_KEYS.map((k) => (
                      <td key={k} className="border-b border-border p-1">
                        <button
                          type="button"
                          onClick={() => setAnalysis({ n: r.n, kpi: k })}
                          className={cn('w-full rounded-md px-2 py-2 text-center transition hover:ring-2 hover:ring-accent/40', TONE[r.cells[k].status[period]])}
                          data-testid={`cc-cell-${r.n}-${k}`}
                        >
                          <KpiCellBody kpi={k} cell={r.cells[k]} period={period} extras={ctx ? extrasFor(r, ctx) : totalExtras} />
                        </button>
                      </td>
                    ))}
                  </tr>
                ))}
              </>
            )}
          </tbody>
        </table>
      </div>
      {periodNote && <p className="text-xs text-ink-muted">{periodNote}. Arrows compare the MTD pace with the last 30 days (churn: with the month before).</p>}

      {ctx && scoreRow && (
        <SiteScorecardModal row={scoreRow} ctx={ctx} onClose={() => setScorecard(null)} onPickKpi={(k) => { setScorecard(null); setAnalysis({ n: scoreRow.n, kpi: k }) }} />
      )}
      {ctx && analysis && analysisRow && (
        <KpiAnalysisModal row={analysisRow} kpi={analysis.kpi} ctx={ctx} onClose={() => setAnalysis(null)} onOpenSite={() => { setAnalysis(null); setScorecard(analysisRow.n) }} />
      )}
      {ctx && compare && (
        <KpiComparisonModal kpi={compare} rows={visible} ctx={ctx} onClose={() => setCompare(null)} onPickSite={(n) => { setCompare(null); setAnalysis({ n, kpi: compare }) }} />
      )}
      {targetsOpen && <TargetsModal targets={targets} onClose={() => setTargetsOpen(false)} onSave={saveTargets} />}
    </div>
  )
}
