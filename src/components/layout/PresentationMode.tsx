import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, X, Building2, Layers, Dot, Check, Sun, Moon, Pause, Play, ArrowUp, ArrowDown } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { Logo } from '@/components/ui/Logo'
import { useTheme } from '@/lib/theme'
import { usePresentationMode } from '@/lib/presentation'
import { useLocations, useManagedLocations } from '@/lib/locations'
import { useCompany } from '@/lib/company'
import { useSitePerformanceFeed } from '@/lib/useSitePerformanceFeed'
import { fetchTtafYtd, siteMetrics, siteNumber, type SiteMetrics, type SitePerformanceFeed, type TtafYtd } from '@/lib/queries/sitePerformance'
import { groupByRegions, resolveRegions, shortRegionLabel } from '@/lib/regions'
import { ratings, type SiteRating } from '@/lib/queries/ratings'
import { assets } from '@/lib/queries/assets'
import { fetchLubeStats, type LubeTotals } from '@/lib/queries/lube'
import { currency } from '@/lib/format'
import { cn } from '@/lib/utils'

type LocationRow = ReturnType<typeof useLocations>['locations'][number]
// A small line under a tile's number (a comparison, a breakdown). `roomy` lines
// only show where the tiles have height to spare (not on phones or short laptop
// screens), so the number never gets squeezed.
type TileSub = { text: ReactNode; tone?: string; roomy?: boolean }
type Selection =
  | { kind: 'all' }
  | { kind: 'region'; name: string }
  | { kind: 'site'; id: string }

// What the auto-scroll rotates through.
type Scope = 'sites' | 'regions' | 'all'
type Group = { region: string; locations: LocationRow[] }

const INTERVALS = [15, 30, 45, 60, 90, 120] as const
const fmtInterval = (s: number) => (s >= 60 ? (s % 60 === 0 ? `${s / 60}m` : `${(s / 60).toFixed(1)}m`) : `${s}s`)
const SCOPE_LABEL: Record<Scope, string> = { sites: 'Sites', regions: 'Regions', all: 'Full tour' }

// The ordered list of views the auto-scroll steps through for a given scope.
function buildRotation(scope: Scope, orderedSites: LocationRow[], groups: Group[]): Selection[] {
  const sites: Selection[] = orderedSites.map((l) => ({ kind: 'site', id: l.id }))
  const regions: Selection[] = groups.map((g) => ({ kind: 'region', name: g.region }))
  if (scope === 'regions') return regions.length ? regions : sites
  if (scope === 'all') return [{ kind: 'all' }, ...regions, ...sites]
  return sites
}
// Index of the current selection within a rotation (-1 if absent).
function rotIndex(s: Selection, rotation: Selection[]): number {
  return rotation.findIndex((r) =>
    r.kind === s.kind &&
    (r.kind === 'site' ? r.id === (s as { id: string }).id : r.kind === 'region' ? r.name === (s as { name: string }).name : true),
  )
}

// ---- formatters (null-safe, big-and-legible) ----
const num = (n: number | null | undefined) => (n == null ? '—' : Math.round(n).toLocaleString('en-US'))
const money = (n: number | null | undefined) => (n == null ? '—' : currency(n))
const dollars = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
// Short form for phone-width tiles: $43.5M, $1.88M, $829K.
function shortDollars(n: number): string {
  const a = Math.abs(n)
  const s = a >= 1e6 ? `$${(a / 1e6).toFixed(a >= 1e7 ? 1 : 2)}M` : a >= 1e3 ? `$${Math.round(a / 1e3)}K` : `$${Math.round(a)}`
  return n < 0 ? `-${s}` : s
}
// Whole dollars, shortened on a phone where a tile is too narrow for them.
function Dollars({ n }: { n: number }) {
  return (
    <>
      <span className="sm:hidden">{shortDollars(n)}</span>
      <span className="hidden sm:inline">{dollars(n)}</span>
    </>
  )
}
const pct = (n: number | null | undefined) => (n == null ? '—' : `${n.toFixed(1)}%`)

// How often the TTAF tile re-reads its stored numbers (the sync runs hourly).
const TTAF_REFRESH_MS = 15 * 60 * 1000

// Sum a metric across sites (nulls ignored); null when none reported.
function agg(ms: SiteMetrics[], key: keyof SiteMetrics, mode: 'sum' | 'avg'): number | null {
  const vals = ms.map((m) => m[key]).filter((v): v is number => v != null)
  if (!vals.length) return null
  const total = vals.reduce((a, b) => a + b, 0)
  return mode === 'sum' ? total : total / vals.length
}

function combine(feed: SitePerformanceFeed | null, locs: LocationRow[]): SiteMetrics {
  const ms = locs.map((l) => siteMetrics(feed, siteNumber(l.name)))
  return {
    cars: agg(ms, 'cars', 'sum'),
    sales: agg(ms, 'sales', 'sum'),
    rechargeMtd: agg(ms, 'rechargeMtd', 'sum'),
    carsPerHour: agg(ms, 'carsPerHour', 'avg'),
    conversion: agg(ms, 'conversion', 'avg'),
    conversionMtd: agg(ms, 'conversionMtd', 'avg'),
    churn: agg(ms, 'churn', 'avg'),
    churnCc: agg(ms, 'churnCc', 'avg'),
    laborPct: agg(ms, 'laborPct', 'avg'),
    laborPctMtd: agg(ms, 'laborPctMtd', 'avg'),
    plansSold: agg(ms, 'plansSold', 'sum'),
  }
}

// Seconds between Mighty Max's jumps, picked at random in this range each time so they
// don't land like clockwork: two to four jumps across a 15-second view.
const JUMP_EVERY_MS: [number, number] = [3000, 6000]

// Mighty Max at the progress bar's leading edge: he runs along it as the view counts
// down and jumps now and then (.max-jump in index.css). Its own state, so a jump
// doesn't re-render the page.
function Runner({ progress }: { progress: number }) {
  const [jumping, setJumping] = useState(false)
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let timer = 0
    const next = () => {
      const [lo, hi] = JUMP_EVERY_MS
      timer = window.setTimeout(() => {
        setJumping(true)
        next()
      }, lo + Math.random() * (hi - lo))
    }
    next()
    return () => window.clearTimeout(timer)
  }, [])
  return (
    <div
      className={cn('pointer-events-none absolute bottom-[3px] -translate-x-1/2', progress > 0 && 'transition-[left] duration-[120ms] ease-linear')}
      style={{ left: `${Math.max(0, Math.min(100, progress * 100))}%` }}
    >
      <img
        src="/mighty-max-running.gif"
        alt=""
        aria-hidden="true"
        data-testid="presentation-runner"
        className={cn('block h-11 w-auto select-none sm:h-16 xl:h-20', jumping && 'max-jump')}
        onAnimationEnd={() => setJumping(false)}
      />
    </div>
  )
}

export default function PresentationMode() {
  const { active, exit } = usePresentationMode()
  const { resolved, setTheme } = useTheme()
  const dark = resolved === 'dark'
  const { activeLocation } = useLocations()
  const locations = useManagedLocations()
  const { settings } = useCompany()
  const { feed, error, refresh } = useSitePerformanceFeed(active)

  // Region groups when the account has regions configured; otherwise sites are
  // offered flat (no redundant "Other" bucket).
  const groups = useMemo(() => {
    const regs = resolveRegions(settings.regions)
    return regs.length ? groupByRegions(locations, regs) : []
  }, [locations, settings.regions])

  const [sel, setSel] = useState<Selection>({ kind: 'all' })
  const [autoplay, setAutoplay] = useState(true)
  const [scope, setScope] = useState<Scope>('sites')
  const [intervalSec, setIntervalSec] = useState(15)
  const [progress, setProgress] = useState(0)
  const startRef = useRef(0)
  const [pickerOpen, setPickerOpen] = useState(false)
  const pickerRef = useRef<HTMLDivElement>(null)
  const [now, setNow] = useState('')
  // Year-to-date TTAF, Google ratings, and open work-order counts.
  const [ttaf, setTtaf] = useState<TtafYtd | null>(null)
  const [ttafFailed, setTtafFailed] = useState(false)
  const [rmap, setRmap] = useState<Record<string, SiteRating>>({})
  const [dmap, setDmap] = useState<Record<string, number>>({})
  // Site 19 (MW19) is the DRB lube shop: its cars/sales/average-ticket come from
  // the lube-stats source, not the car-wash feed.
  const [lube, setLube] = useState<LubeTotals | null>(null)

  // All sites in number order, and the rotation the auto-scroll steps through.
  const orderedSites = useMemo(
    () => [...locations].sort((a, b) => (siteNumber(a.name) ?? 1e9) - (siteNumber(b.name) ?? 1e9)),
    [locations],
  )
  const rotation = useMemo(() => buildRotation(scope, orderedSites, groups), [scope, orderedSites, groups])
  const scopes: Scope[] = groups.length ? ['sites', 'regions', 'all'] : ['sites']

  // On enter: start auto-scroll and open on the active site (or the first site).
  useEffect(() => {
    if (!active) return
    setAutoplay(true)
    setSel(
      activeLocation?.managed
        ? { kind: 'site', id: activeLocation.id }
        : orderedSites[0]
          ? { kind: 'site', id: orderedSites[0].id }
          : { kind: 'all' },
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active])

  // Auto-scroll + progress: a light ticker drives the progress bar and advances
  // to the next view in the rotation when the interval elapses (wraps around).
  useEffect(() => {
    if (!active || !autoplay || rotation.length === 0) return
    startRef.current = Date.now()
    setProgress(0)
    const ms = intervalSec * 1000
    const id = setInterval(() => {
      const elapsed = Date.now() - startRef.current
      if (elapsed >= ms) {
        setSel((cur) => rotation[(rotIndex(cur, rotation) + 1) % rotation.length])
        startRef.current = Date.now()
        setProgress(0)
      } else {
        setProgress(elapsed / ms)
      }
    }, 120)
    return () => clearInterval(id)
  }, [active, autoplay, intervalSec, rotation])

  // Exit on Esc or Tab, per the spec (plus the on-screen button).
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); exit() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, exit])

  // Close the picker on outside click.
  useEffect(() => {
    if (!pickerOpen) return
    const onDown = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) setPickerOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [pickerOpen])

  // "Updated" clock, stamped only once the live feed actually arrives.
  useEffect(() => {
    if (!active || !feed) return
    setNow(new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))
  }, [active, feed])

  // Google ratings: loaded once per session. The GatherUp sync behind this is an
  // external call and ratings barely move intraday, so it is NOT refreshed on the
  // fast rotation cadence.
  useEffect(() => {
    if (!active || !locations.length) return
    let cancel = false
    ratings.fetch(locations.map((l) => l.id))
      .then((rats) => {
        if (cancel) return
        const r: Record<string, SiteRating> = {}
        for (const x of rats) r[x.location_id] = x
        setRmap(r)
      })
      .catch(() => {})
    return () => { cancel = true }
  }, [active, locations])

  // Year-to-date TTAF: one small read of the stored daily numbers, on entering and
  // then every 15 minutes (the sync behind it runs hourly).
  useEffect(() => {
    if (!active) return
    let cancel = false
    const load = () => {
      fetchTtafYtd()
        .then((t) => { if (!cancel) { setTtaf(t); setTtafFailed(false) } })
        .catch(() => { if (!cancel) setTtafFailed(true) })
    }
    load()
    const id = setInterval(load, TTAF_REFRESH_MS)
    return () => { cancel = true; clearInterval(id) }
  }, [active])

  // Whenever a site is selected or rotates back in, pull the latest live numbers:
  // re-pull the feed (TTL-gated, so it refetches at most ~once a minute) and
  // refresh the cheap open work-order counts.
  useEffect(() => {
    if (!active) return
    refresh()
    assets.downCounts().then(setDmap).catch(() => {})
  }, [sel, active, refresh])

  // Lube shop (MW19): pull today's DRB totals whenever the lube site is shown.
  useEffect(() => {
    if (!active || sel.kind !== 'site') return
    const loc = locations.find((l) => l.id === sel.id)
    if (!loc || siteNumber(loc.name) !== 19) return
    const today = new Date().toISOString().slice(0, 10)
    let cancel = false
    fetchLubeStats(today, today).then((s) => { if (!cancel) setLube(s.totals) }).catch(() => {})
    return () => { cancel = true }
  }, [active, sel, locations])

  const byId = useMemo(() => new Map(locations.map((l) => [l.id, l])), [locations])

  // Resolve the current selection into a title, subtitle, and metric set.
  const view = useMemo(() => {
    if (sel.kind === 'site') {
      const loc = byId.get(sel.id)
      if (loc) return { title: loc.name, subtitle: 'Single site', metrics: siteMetrics(feed, siteNumber(loc.name)), count: 1, locs: [loc] }
    }
    if (sel.kind === 'region') {
      const g = groups.find((x) => x.region === sel.name)
      const locs = g?.locations ?? []
      return { title: sel.name, subtitle: `${locs.length} ${locs.length === 1 ? 'site' : 'sites'}`, metrics: combine(feed, locs), count: locs.length, locs }
    }
    return { title: 'All Sites', subtitle: `${locations.length} ${locations.length === 1 ? 'site' : 'sites'}`, metrics: combine(feed, locations), count: locations.length, locs: locations }
  }, [sel, byId, groups, feed, locations])

  if (!active) return null

  const m = view.metrics
  const isRoll = view.count !== 1
  const selLocs = view.locs

  // TTAF year to date: each site's DRB and FlexWash added together (a converted
  // site has both while DRB still bills legacy members), summed over the
  // selection, against the same dates last year. Green when ahead, red when behind.
  const ttafRows = ttaf ? selLocs.map((l) => ttaf.sites.get(siteNumber(l.name) ?? -1)).filter((r) => r != null) : []
  const ttafDrb = ttafRows.reduce((a, r) => a + r.drb, 0)
  const ttafFlex = ttafRows.reduce((a, r) => a + r.flex, 0)
  const ttafNow = ttafDrb + ttafFlex
  const ttafLy = ttafRows.reduce((a, r) => a + r.drbLy + r.flexLy, 0)
  const ttafDiff = ttafNow - ttafLy
  const ttafCompared = ttafLy > 0
  const ttafTone = !ttafCompared || ttafDiff === 0 ? '' : ttafDiff > 0 ? 'text-ok' : 'text-danger'
  const ttafThrough = ttaf?.through ? parseISO(ttaf.through) : null
  const ttafLyYear = ttafThrough ? ttafThrough.getFullYear() - 1 : null
  const ttafSub: TileSub[] = []
  if (ttafRows.length && ttafCompared) {
    const Arrow = ttafDiff >= 0 ? ArrowUp : ArrowDown
    const sign = ttafDiff >= 0 ? '+' : '-'
    const p = Math.abs((ttafDiff / ttafLy) * 100)
    ttafSub.push({
      tone: ttafTone,
      text: <><Arrow className="size-[1em] shrink-0" aria-hidden="true" /><span className="truncate">{sign}<Dollars n={Math.abs(ttafDiff)} /> ({sign}{p.toFixed(p < 0.1 ? 2 : 1)}%)<span className="hidden sm:inline"> vs {ttafLyYear}</span></span></>,
    })
  } else if (ttafRows.length && ttafNow !== 0) {
    ttafSub.push({ text: <span className="truncate">No {ttafLyYear} sales to compare</span> })
  }
  if (ttafDrb !== 0 && ttafFlex !== 0) {
    ttafSub.push({ roomy: true, text: <span className="truncate">DRB {dollars(ttafDrb)} + FlexWash {dollars(ttafFlex)}</span> })
  }
  const ttafLabel = `TTAF YTD${isRoll ? ' (total)' : ''}${ttafThrough ? ` through ${format(ttafThrough, 'MMM d')}` : ''}`
  // Google Rating: the site's rating, or the average across the selection.
  const rVals = selLocs.map((l) => rmap[l.id]?.rating).filter((v): v is number => v != null)
  const ratingVal = rVals.length ? rVals.reduce((a, b) => a + b, 0) / rVals.length : null
  // Open Work Orders: open work orders (MaintainX-synced) across the selection.
  const downVal = selLocs.reduce((a, l) => a + (dmap[l.id] ?? 0), 0)
  // Churn = voluntary + credit-card churn combined (null only when both are).
  const churnCombined = m.churn == null && m.churnCc == null ? null : (m.churn ?? 0) + (m.churnCc ?? 0)

  // Feed-based tiles show a skeleton until the (slow) live feed arrives.
  const feedLoading = !feed && !error
  // Site 19 (lube shop) is single-site only: its cars = tickets, sales = net
  // sales, and the Recharge tile becomes Average Ticket, all from the lube feed.
  const isLubeSite = view.count === 1 && siteNumber(selLocs[0]?.name ?? '') === 19
  const avgTicket = lube && lube.tickets > 0 ? lube.net_sales / lube.tickets : null
  // Metric tiles. For a roll-up, cars/sales/recharge/open-WOs are totals and
  // cars-per-hour/conversion/churn/rating are averages. `dot` is an app status color.
  const tiles: { label: string; value: ReactNode; dot: string; tone?: string; feed?: boolean; loading?: boolean; sub?: TileSub[] }[] = [
    {
      label: ttafLabel,
      value: ttafRows.length ? <Dollars n={ttafNow} /> : '—',
      dot: 'bg-ok',
      tone: ttafTone,
      loading: !ttaf && !ttafFailed,
      sub: ttafSub,
    },
    { label: 'Google Rating', value: ratingVal != null ? `${ratingVal.toFixed(1)} ★` : '—', dot: 'bg-warn' },
    { label: isRoll ? 'Open Work Orders (total)' : 'Open Work Orders', value: String(downVal), dot: 'bg-accent' },
    { label: isRoll ? 'Cars today (total)' : 'Cars today', value: isLubeSite ? num(lube?.tickets ?? null) : num(m.cars), dot: 'bg-accent', feed: !isLubeSite },
    { label: isRoll ? 'Sales today (total)' : 'Sales today', value: isLubeSite ? money(lube?.net_sales ?? null) : money(m.sales), dot: 'bg-ok', feed: !isLubeSite },
    isLubeSite
      ? { label: 'Average Ticket', value: money(avgTicket), dot: 'bg-accent' }
      : { label: isRoll ? 'Recharge MTD (total)' : 'Recharge MTD', value: money(m.rechargeMtd), dot: 'bg-accent', feed: true },
    { label: isRoll ? 'Conversion (avg)' : 'Conversion', value: pct(m.conversion), dot: 'bg-warn', feed: true },
    { label: isRoll ? 'Churn (avg)' : 'Churn', value: pct(churnCombined), dot: 'bg-danger', feed: true },
    { label: isRoll ? 'Plans Sold (total)' : 'Plans Sold', value: num(m.plansSold), dot: 'bg-ok', feed: true },
  ]

  const pickBtn = (label: string, onClick: () => void, activeSel: boolean, icon?: ReactNode) => (
    <button
      key={label}
      type="button"
      onClick={() => { onClick(); setPickerOpen(false); setAutoplay(false) }}
      className={cn(
        'flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm transition',
        activeSel ? 'bg-content text-ink' : 'text-ink-muted hover:bg-content hover:text-ink',
      )}
    >
      {icon}
      <span className="truncate">{label}</span>
      {activeSel && <Check className="ml-auto size-4 shrink-0 text-accent" />}
    </button>
  )

  return (
    <div className="fixed inset-0 z-[70] flex flex-col overflow-hidden bg-content text-ink">
      {/* top bar (highest z so its dropdown overlays the content below) */}
      <div className="relative z-30 flex items-center justify-between gap-3 border-b border-border bg-card px-4 py-3 sm:gap-4 sm:px-10 sm:py-5">
        <Logo size="lg" className="w-24 sm:w-40" />
        <div className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-3">
          {/* auto-scroll scope: what the rotation steps through */}
          {scopes.length > 1 && (
            <button
              type="button"
              onClick={() => {
                const next = scopes[(scopes.indexOf(scope) + 1) % scopes.length]
                setScope(next)
                setSel(buildRotation(next, orderedSites, groups)[0] ?? { kind: 'all' })
                setAutoplay(true)
              }}
              title="Auto-scroll through"
              className="rounded-lg border border-border bg-card px-2.5 py-2 text-sm font-medium text-ink-muted hover:border-accent hover:text-ink sm:px-3 sm:py-2.5"
            >
              {SCOPE_LABEL[scope]}
            </button>
          )}
          {/* auto-scroll interval (click to cycle presets) */}
          <button
            type="button"
            onClick={() => setIntervalSec((s) => INTERVALS[(INTERVALS.indexOf(s as typeof INTERVALS[number]) + 1) % INTERVALS.length])}
            title="Auto-scroll interval"
            className="rounded-lg border border-border bg-card px-2.5 py-2 text-sm font-medium tabular-nums text-ink-muted hover:border-accent hover:text-ink sm:px-3 sm:py-2.5"
          >
            {fmtInterval(intervalSec)}
          </button>
          {/* auto-scroll pause / play, directly left of the site picker */}
          <button
            type="button"
            onClick={() => setAutoplay((v) => !v)}
            title={autoplay ? 'Pause auto-scroll' : 'Resume auto-scroll'}
            aria-label={autoplay ? 'Pause auto-scroll' : 'Resume auto-scroll'}
            className="rounded-lg border border-border bg-card p-2 text-ink-muted hover:border-accent hover:text-ink sm:p-2.5"
          >
            {autoplay ? <Pause className="size-5" /> : <Play className="size-5" />}
          </button>
          {/* site / region picker */}
          <div className="relative" ref={pickerRef}>
            <button
              type="button"
              onClick={() => setPickerOpen((v) => !v)}
              className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium text-ink hover:border-accent sm:px-4 sm:py-2.5"
            >
              <span className="max-w-[40vw] truncate">{view.title}</span>
              <ChevronDown className="size-4 shrink-0 text-ink-muted" />
            </button>
            {pickerOpen && (
              <div className="absolute right-0 z-40 mt-2 max-h-[70vh] w-72 overflow-y-auto rounded-lg border border-border bg-card p-1.5 shadow-lg">
                {pickBtn('All Sites', () => setSel({ kind: 'all' }), sel.kind === 'all', <Building2 className="size-4 shrink-0 text-ink-subtle" />)}
                {groups.length === 0 && locations.map((l) => pickBtn(l.name, () => setSel({ kind: 'site', id: l.id }), sel.kind === 'site' && sel.id === l.id, <Dot className="size-4 shrink-0 text-ink-subtle" />))}
                {groups.map((g) => (
                  <div key={g.region} className="mt-1">
                    <div className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-ink-subtle">{shortRegionLabel(g.region)}</div>
                    {pickBtn(`Entire ${shortRegionLabel(g.region)}`, () => setSel({ kind: 'region', name: g.region }), sel.kind === 'region' && sel.name === g.region, <Layers className="size-4 shrink-0 text-ink-subtle" />)}
                    {g.locations.map((l) => pickBtn(l.name, () => setSel({ kind: 'site', id: l.id }), sel.kind === 'site' && sel.id === l.id, <Dot className="size-4 shrink-0 text-ink-subtle" />))}
                  </div>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setTheme(dark ? 'light' : 'dark')}
            title={dark ? 'Light mode' : 'Dark mode'}
            aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="rounded-lg border border-border bg-card p-2 text-ink-muted hover:border-accent hover:text-ink sm:p-2.5"
          >
            {dark ? <Sun className="size-5" /> : <Moon className="size-5" />}
          </button>
          <button
            type="button"
            onClick={exit}
            title="Exit presentation (Esc)"
            aria-label="Exit presentation"
            className="rounded-lg border border-border bg-card p-2 text-ink-muted hover:border-accent hover:text-ink sm:p-2.5"
          >
            <X className="size-5" />
          </button>
        </div>
      </div>


      {/* headline (Mighty Wash logo centered, 30% larger than the dashboard logo) */}
      <div className="relative z-10 px-4 pt-4 sm:px-10 sm:pt-8">
        <img
          src="/mighty-max-in-flight.png"
          alt="Mighty Wash"
          className="pointer-events-none absolute left-1/2 top-0 hidden h-auto w-[374px] max-w-[70vw] -translate-x-1/2 sm:block sm:top-1"
        />
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-6xl">{view.title}</h1>
            <p className="mt-1 text-base text-ink-muted sm:text-lg">{view.subtitle}</p>
          </div>
          <div className="flex items-center gap-2 text-sm text-ink-muted">
            <span className="relative flex size-2.5">
              <span className={cn('absolute inline-flex h-full w-full rounded-full', error ? 'bg-danger' : feed ? 'bg-ok animate-ping opacity-75' : 'bg-warn')} />
              <span className={cn('relative inline-flex size-2.5 rounded-full', error ? 'bg-danger' : feed ? 'bg-ok' : 'bg-warn')} />
            </span>
            {error ? 'Live data unavailable' : !feed ? 'Loading site data...' : `Live, updated ${now}`}
          </div>
        </div>
      </div>

      {/* metric tiles — the grid fills the remaining height; rows split evenly and
          the numbers scale with the viewport so it always fits without scrolling. */}
      <div className="relative z-0 min-h-0 flex-1 px-4 py-2 sm:px-10 sm:py-4">
        <div className="grid h-full min-h-0 auto-rows-fr grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
          {tiles.map((t) => (
            <div key={t.label} className="flex min-h-0 flex-col justify-center overflow-hidden rounded-xl border border-border bg-card p-3 sm:p-6">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-ink-muted sm:text-sm">
                <span className={cn('size-2 shrink-0 rounded-full', t.dot)} />
                <span className="truncate">{t.label}</span>
              </div>
              {(t.feed && feedLoading) || t.loading ? (
                <div className="mt-2 h-[6vh] w-32 max-w-[60%] animate-pulse rounded-md bg-ink/10" />
              ) : (
                <>
                  <div className={cn('mt-1 font-bold tabular-nums leading-none text-[clamp(1rem,4.5vh,2rem)] sm:text-[clamp(1.5rem,7vh,4.5rem)]', t.tone || 'text-ink')}>{t.value}</div>
                  {t.sub?.map((s, i) => (
                    <div key={i} className={cn('mt-1 min-w-0 items-center gap-1 font-semibold tabular-nums leading-tight text-[clamp(0.65rem,1.8vh,0.85rem)] sm:mt-1.5 sm:text-[clamp(0.75rem,2.1vh,1.25rem)]',
                      s.roomy ? 'hidden [@media(min-width:640px)_and_(min-height:821px)]:flex' : 'flex',
                      s.tone || 'text-ink-muted')}>
                      {s.text}
                    </div>
                  ))}
                </>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Tall enough for Mighty Max to run along the bar without covering the tiles. */}
      <div className="relative z-0 flex min-h-11 items-end justify-center px-6 pb-1.5 pt-0.5 text-center text-[11px] text-ink-subtle sm:min-h-14 sm:px-10 xl:min-h-[4.5rem]">
        Press Esc or Tab, or tap the X, to exit presentation mode.
      </div>

      {/* auto-scroll progress: a subtle gray bar pinned to the bottom of the screen,
          with Mighty Max running at its leading edge. The step matches the 120 ms
          ticker so the motion is continuous; a reset (0) jumps back instead of
          sliding backwards across the screen. */}
      <div className="relative z-30 h-1.5 w-full shrink-0 bg-ink/10">
        <div
          className={cn('h-full bg-ink-subtle', progress > 0 && 'transition-[width] duration-[120ms] ease-linear')}
          style={{ width: `${Math.max(0, Math.min(100, progress * 100))}%` }}
        />
        <Runner progress={progress} />
      </div>
    </div>
  )
}
