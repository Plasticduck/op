import { siteNumber, type SitePerformanceFeed } from '@/lib/queries/sitePerformance'
import { OPEN_WO_STATUSES, type CcWorkOrder, type DailyCars, type MonthForecast } from '@/lib/queries/commandCenter'
import { KPI_KEYS, statusFor, type KpiKey, type Status, type Targets } from './targets'

// Dashboard - NEW's numbers, worked out from the loaded data (pure).
//
// Every window is complete days, Central time, ending yesterday: MTD runs from
// the 1st (none on the 1st itself), T30 is the 30 days before today. Today's
// partial day would read as a shortfall against the forecast, so it's left out.

export type Period = 'mtd' | 't30'
export type Trend = 'up' | 'down' | 'flat'
export type PeriodVal = { mtd: number | null; t30: number | null }
type Ratio = [number, number] | null // numerator, denominator (matched days)

const DAY = 86_400_000
const utc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))
export const addDays = (d: string, n: number) => new Date(utc(d) + n * DAY).toISOString().slice(0, 10)
const daysInMonth = (month: string) => new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate()

export function centralDate(at: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
}

export type Win = { start: string; end: string; days: string[] }
export type Windows = { today: string; yesterday: string; mtd: Win | null; t30: Win; all: Win }

function win(start: string, end: string): Win {
  const days: string[] = []
  for (let d = start; d <= end; d = addDays(d, 1)) days.push(d)
  return { start, end, days }
}

export function windowsFor(today: string): Windows {
  const yesterday = addDays(today, -1)
  const monthStart = today.slice(0, 8) + '01'
  const mtd = yesterday >= monthStart ? win(monthStart, yesterday) : null
  const t30 = win(addDays(yesterday, -29), yesterday)
  return { today, yesterday, mtd, t30, all: win(mtd && mtd.start < t30.start ? mtd.start : t30.start, yesterday) }
}

export const monthsIn = (w: Win) => [...new Set(w.days.map((d) => d.slice(0, 7)))]

// ---- Sites -----------------------------------------------------------------

export type Format = 'Express' | 'Flex/Interior' | 'Lube' | 'Other'
export const FORMATS: Format[] = ['Express', 'Flex/Interior', 'Lube', 'Other']
export const formatOf = (f: string | null | undefined): Format =>
  f === 'Express' || f === 'Flex/Interior' || f === 'Lube' ? f : 'Other'

export type SiteMeta = { n: number; code: string; name: string; region: string; format: Format; locationId: string | null }

// ---- The live feed, by site number ------------------------------------------

export type ChurnInfo = { total: number | null; vol: number | null; cc: number | null; prevTotal: number | null }
export type FeedSite = {
  conversionDaily: Map<string, number | null>
  conversionMtd: number | null
  hours: Map<string, number>
  unpaired: Map<string, number>
  unpairedHours: Map<string, number>
  churn: ChurnInfo | null
}
export type FeedIndex = { sites: Map<number, FeedSite>; churnMonth: string | null; churnPrevMonth: string | null }

const n0 = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

export function indexFeed(feed: SitePerformanceFeed | null): FeedIndex {
  const sites = new Map<number, FeedSite>()
  const get = (name: string) => {
    const n = siteNumber(name)
    if (n == null) return null
    let s = sites.get(n)
    if (!s) {
      s = { conversionDaily: new Map(), conversionMtd: null, hours: new Map(), unpaired: new Map(), unpairedHours: new Map(), churn: null }
      sites.set(n, s)
    }
    return s
  }
  for (const [name, days] of Object.entries(feed?.report?.sites ?? {})) {
    const s = get(name)
    if (!s) continue
    for (const d of days ?? []) {
      if (!d?.date) continue
      s.hours.set(d.date, Number(d.hours) || 0)
      s.unpaired.set(d.date, Number(d.unpaired_punches) || 0)
      s.unpairedHours.set(d.date, Number(d.unpaired_hours) || 0)
    }
  }
  for (const [name, r] of Object.entries(feed?.rinsed?.sites ?? {})) {
    const s = get(name)
    if (!s) continue
    s.conversionMtd = n0(r.avg_to_date)
    for (const d of r.days ?? []) if (d?.date) s.conversionDaily.set(d.date, n0(d.conversion_pct))
  }
  const churn = feed?.churn
  const whole = churn?.whole_site ?? {}
  const prev = churn?.prev_whole_site ?? {}
  const prevDrb = churn?.prev_drb ?? {}
  const byNum = <T,>(rec: Record<string, T>) => new Map(Object.entries(rec).map(([k, v]) => [siteNumber(k), v] as const))
  const wholeBy = byNum(whole)
  const prevBy = byNum(prev)
  const prevDrbBy = byNum(prevDrb)
  for (const [name, c] of Object.entries(churn?.sites ?? {})) {
    const s = get(name)
    if (!s) continue
    const n = siteNumber(name)
    const w = wholeBy.get(n)
    const vol = n0(w?.vol) ?? n0(c.voluntary_churn_pct)
    const cc = n0(w?.cc) ?? n0(c.cc_churn_pct)
    const total = n0(w?.total) ?? (vol != null && cc != null ? Math.round((vol + cc) * 10) / 10 : null)
    s.churn = { total, vol, cc, prevTotal: n0(prevBy.get(n)?.total) ?? n0(prevDrbBy.get(n)?.total) }
  }
  return { sites, churnMonth: churn?.month ?? null, churnPrevMonth: churn?.prev_month ?? null }
}

// ---- One site's row ------------------------------------------------------------

export type Cell = {
  value: PeriodVal // what the cell shows
  base: PeriodVal // forecast or allocation for the same days (cars, retail, labor)
  score: PeriodVal // what the color reads: the value, or % of base
  ratio: { mtd: Ratio; t30: Ratio } // score's parts, so totals add up right
  status: { mtd: Status; t30: Status }
  trend: Trend | null // MTD pace against T30
  note?: string // why there's no number
}

export type SiteSeries = {
  days: string[]
  cars: (number | null)[]
  carsFc: (number | null)[]
  retail: (number | null)[]
  retailFc: (number | null)[]
  hours: (number | null)[]
  alloc: (number | null)[]
  conversion: (number | null)[]
  unpaired: (number | null)[]
}

export type SiteRow = SiteMeta & {
  cells: Record<KpiKey, Cell>
  series: SiteSeries
  churn: ChurnInfo | null
  openWos: CcWorkOrder[]
  newWos: PeriodVal
  inFeed: boolean
}

export type BuildInput = {
  windows: Windows
  sites: SiteMeta[]
  feed: FeedIndex
  cars: DailyCars[]
  forecast: Map<number, Map<string, MonthForecast>>
  workOrders: CcWorkOrder[]
  targets: Targets
}

export function trendOf(cur: number | null, base: number | null): Trend | null {
  if (cur == null || base == null) return null
  if (base === 0) return cur === 0 ? 'flat' : 'up'
  const r = (cur - base) / Math.abs(base)
  return Math.abs(r) <= 0.02 ? 'flat' : r > 0 ? 'up' : 'down'
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
const pct = (r: Ratio) => (r && r[1] > 0 ? (r[0] / r[1]) * 100 : null)

function cell(kpi: KpiKey, t: Targets, value: PeriodVal, opts: { base?: PeriodVal; score?: PeriodVal; ratio?: { mtd: Ratio; t30: Ratio }; trend?: Trend | null; note?: string } = {}): Cell {
  const score = opts.score ?? value
  return {
    value,
    base: opts.base ?? { mtd: null, t30: null },
    score,
    ratio: opts.ratio ?? { mtd: null, t30: null },
    status: { mtd: statusFor(kpi, score.mtd, t), t30: statusFor(kpi, score.t30, t) },
    trend: opts.trend ?? null,
    note: opts.note,
  }
}

export function cplhFor(format: Format, t: Targets): number | null {
  if (format === 'Express') return t.cplh.express > 0 ? t.cplh.express : null
  if (format === 'Flex/Interior') return t.cplh.flex > 0 ? t.cplh.flex : null
  return null
}

export function buildRows(input: BuildInput): SiteRow[] {
  const { windows, feed, targets: t } = input
  const carsBy = new Map<number, Map<string, DailyCars>>()
  for (const c of input.cars) {
    const m = carsBy.get(c.site) ?? new Map<string, DailyCars>()
    m.set(c.date, c)
    carsBy.set(c.site, m)
  }
  const wins: [Period, Win | null][] = [['mtd', windows.mtd], ['t30', windows.t30]]

  return input.sites.map((meta) => {
    const f = feed.sites.get(meta.n)
    const daily = carsBy.get(meta.n) ?? new Map<string, DailyCars>()
    const fc = input.forecast.get(meta.n)
    const fcDay = (d: string, k: 'cars' | 'retail') => {
      const v = fc?.get(d.slice(0, 7))?.[k]
      return v == null ? null : v / daysInMonth(d.slice(0, 7))
    }
    const cplh = cplhFor(meta.format, t)

    // Cars and retail: totals over the days with data; % of forecast over the
    // days that also have a forecast.
    const countKpi = (kpi: 'cars' | 'retail') => {
      const value: PeriodVal = { mtd: null, t30: null }
      const base: PeriodVal = { mtd: null, t30: null }
      const ratio: { mtd: Ratio; t30: Ratio } = { mtd: null, t30: null }
      const perDay: PeriodVal = { mtd: null, t30: null }
      for (const [p, w] of wins) {
        if (!w) continue
        let sum = 0, days = 0, num = 0, den = 0
        for (const d of w.days) {
          const row = daily.get(d)
          const v = row ? (kpi === 'cars' ? row.cars : row.retail) : null
          if (v == null) continue
          sum += v; days++
          const fv = fcDay(d, kpi)
          if (fv != null) { num += v; den += fv }
        }
        if (days) { value[p] = sum; perDay[p] = sum / days }
        if (den > 0) { base[p] = den; ratio[p] = [num, den] }
      }
      const note = value.t30 == null && value.mtd == null
        ? kpi === 'retail' ? "SiteWatch doesn't split retail from member washes" : 'No daily car counts'
        : base.t30 == null && base.mtd == null ? 'No forecast in the FP&A model' : undefined
      return cell(kpi, t, value, { base, ratio, score: { mtd: pct(ratio.mtd), t30: pct(ratio.t30) }, trend: trendOf(perDay.mtd, perDay.t30), note })
    }

    // Labor: average hours a day (days with hours) against the allocation those
    // days' cars earn at the format's cars per labor hour target.
    const labor = (() => {
      const value: PeriodVal = { mtd: null, t30: null }
      const base: PeriodVal = { mtd: null, t30: null }
      const ratio: { mtd: Ratio; t30: Ratio } = { mtd: null, t30: null }
      for (const [p, w] of wins) {
        if (!w || !f) continue
        const hrs: number[] = []
        const alloc: number[] = []
        let num = 0, den = 0
        for (const d of w.days) {
          const h = f.hours.get(d)
          if (!h || h <= 0) continue
          hrs.push(h)
          const c = daily.get(d)?.cars
          if (cplh && c != null && c > 0) { const a = c / cplh; alloc.push(a); num += h; den += a }
        }
        value[p] = mean(hrs)
        base[p] = mean(alloc)
        if (den > 0) ratio[p] = [num, den]
      }
      const note = !f ? 'Not in the live labor feed'
        : value.t30 == null && value.mtd == null ? 'No labor hours'
        : !cplh ? `No allocation for ${meta.format} sites` : undefined
      return cell('labor', t, value, { base, ratio, score: { mtd: pct(ratio.mtd), t30: pct(ratio.t30) }, trend: trendOf(value.mtd, value.t30), note })
    })()

    // Conversion: the feed's month-to-date figure; T30 averages the daily rates.
    const conversion = (() => {
      if (!f) return cell('conversion', t, { mtd: null, t30: null }, { note: 'No conversion in the live feed' })
      const avg = (w: Win | null) => {
        if (!w) return null
        const xs = w.days.map((d) => f.conversionDaily.get(d)).filter((v): v is number => v != null)
        return mean(xs)
      }
      const mtd = windows.mtd ? (f.conversionMtd ?? avg(windows.mtd)) : null
      const t30 = avg(windows.t30)
      const value = { mtd: mtd == null ? null : Math.round(mtd * 10) / 10, t30: t30 == null ? null : Math.round(t30 * 10) / 10 }
      return cell('conversion', t, value, { trend: trendOf(value.mtd, value.t30), note: value.mtd == null && value.t30 == null ? 'No conversion in the live feed' : undefined })
    })()

    const churnInfo = f?.churn ?? null
    const churn = cell('churn', t, { mtd: churnInfo?.total ?? null, t30: churnInfo?.total ?? null }, {
      trend: trendOf(churnInfo?.total ?? null, churnInfo?.prevTotal ?? null),
      note: churnInfo?.total == null ? 'No churn for this site' : undefined,
    })

    // Work orders: open now; the pace is new ones a day, MTD against T30.
    const mine = meta.locationId ? input.workOrders.filter((w) => w.location_id === meta.locationId) : []
    const openWos = mine.filter((w) => OPEN_WO_STATUSES.includes(w.status))
    const createdDays = mine.map((w) => centralDate(new Date(w.created_at)))
    const newIn = (w: Win | null) => (w ? createdDays.filter((d) => d >= w.start && d <= w.end).length : null)
    const newWos: PeriodVal = { mtd: newIn(windows.mtd), t30: newIn(windows.t30) }
    const workOrders = cell('workOrders', t, { mtd: openWos.length, t30: openWos.length }, {
      trend: trendOf(
        newWos.mtd != null && windows.mtd ? newWos.mtd / windows.mtd.days.length : null,
        newWos.t30 != null ? newWos.t30 / windows.t30.days.length : null,
      ),
      note: meta.locationId ? undefined : 'No Operator location',
    })

    // Clock errors: unpaired punches still showing in the period.
    const clockErrors = (() => {
      if (!f) return cell('clockErrors', t, { mtd: null, t30: null }, { note: 'Not in the live labor feed' })
      const value: PeriodVal = { mtd: null, t30: null }
      const perDay: PeriodVal = { mtd: null, t30: null }
      for (const [p, w] of wins) {
        if (!w) continue
        const days = w.days.filter((d) => f.unpaired.has(d))
        if (!days.length) continue
        value[p] = days.reduce((a, d) => a + (f.unpaired.get(d) ?? 0), 0)
        perDay[p] = value[p]! / days.length
      }
      return cell('clockErrors', t, value, { trend: trendOf(perDay.mtd, perDay.t30) })
    })()

    const cells: Record<KpiKey, Cell> = {
      conversion, churn, cars: countKpi('cars'), retail: countKpi('retail'), labor, workOrders, clockErrors,
    }
    const days = windows.all.days
    const series: SiteSeries = {
      days,
      cars: days.map((d) => daily.get(d)?.cars ?? null),
      carsFc: days.map((d) => fcDay(d, 'cars')),
      retail: days.map((d) => daily.get(d)?.retail ?? null),
      retailFc: days.map((d) => (daily.get(d)?.retail == null ? null : fcDay(d, 'retail'))),
      hours: days.map((d) => { const h = f?.hours.get(d); return h && h > 0 ? h : null }),
      alloc: days.map((d) => { const c = daily.get(d)?.cars; return cplh && c ? c / cplh : null }),
      conversion: days.map((d) => f?.conversionDaily.get(d) ?? null),
      unpaired: days.map((d) => (f && f.unpaired.has(d) ? f.unpaired.get(d)! : null)),
    }
    return { ...meta, cells, series, churn: churnInfo, openWos, newWos, inFeed: !!f }
  })
}

// ---- The all-sites row ------------------------------------------------------------

// Sums for counts, hours and allocation; averages for the percentages (each site
// counts once); % of forecast and allocation from the summed matched days.
export function totalsRow(rows: SiteRow[], t: Targets): Record<KpiKey, Cell> {
  const out = {} as Record<KpiKey, Cell>
  for (const kpi of KPI_KEYS) {
    const cells = rows.map((r) => r.cells[kpi])
    const agg = (how: 'sum' | 'mean', pick: (c: Cell) => number | null) => {
      const xs = cells.map(pick).filter((v): v is number => v != null)
      if (!xs.length) return null
      const s = xs.reduce((a, b) => a + b, 0)
      return how === 'sum' ? s : Math.round((s / xs.length) * 10) / 10
    }
    const per = (how: 'sum' | 'mean', pick: (c: Cell, p: Period) => number | null): PeriodVal => ({ mtd: agg(how, (c) => pick(c, 'mtd')), t30: agg(how, (c) => pick(c, 't30')) })
    const ratioSum = (p: Period): Ratio => {
      let a = 0, b = 0
      for (const c of cells) if (c.ratio[p]) { a += c.ratio[p]![0]; b += c.ratio[p]![1] }
      return b > 0 ? [a, b] : null
    }
    if (kpi === 'conversion' || kpi === 'churn') {
      const value = per('mean', (c, p) => c.value[p])
      out[kpi] = cell(kpi, t, value, { trend: kpi === 'conversion' ? trendOf(value.mtd, value.t30) : null })
    } else if (kpi === 'cars' || kpi === 'retail' || kpi === 'labor') {
      const ratio = { mtd: ratioSum('mtd'), t30: ratioSum('t30') }
      const value = per('sum', (c, p) => c.value[p])
      out[kpi] = cell(kpi, t, value, { base: per('sum', (c, p) => c.base[p]), ratio, score: { mtd: pct(ratio.mtd), t30: pct(ratio.t30) } })
    } else {
      const value = per('sum', (c, p) => c.value[p])
      // Thresholds are per site, so the summed count carries no color.
      out[kpi] = { ...cell(kpi, t, value), status: { mtd: 'none', t30: 'none' } }
    }
  }
  return out
}

// ---- Display ------------------------------------------------------------------------

export function fmtKpi(kpi: KpiKey, v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—'
  switch (kpi) {
    case 'conversion':
    case 'churn': return `${v.toFixed(1)}%`
    case 'labor': return v.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
    default: return Math.round(v).toLocaleString('en-US')
  }
}

export const fmtPct = (v: number | null) => (v == null ? '—' : `${Math.round(v)}%`)

export function fmtShortDay(d: string): string {
  return new Date(utc(d) + 12 * 3_600_000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
}

export function monthName(month: string | null): string {
  if (!month) return ''
  return new Date(utc(month.slice(0, 7) + '-01') + 12 * 3_600_000).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })
}
