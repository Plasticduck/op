import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react'
import { addDays, format, parseISO } from 'date-fns'
import { AlertTriangle, ChevronDown, ChevronRight, CloudRain, Loader2, RefreshCw, Settings2, CalendarX } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Modal } from '@/components/ui/Modal'
import { Field } from '@/components/forms/Field'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { cn } from '@/lib/utils'
import { useAuth } from '@/lib/auth'
import { useTheme } from '@/lib/theme'
import { useLocations } from '@/lib/locations'
import { fnErrorMessage } from '@/lib/fnError'
import {
  addClosure, closures as closuresQ, FAMILY_LABEL, laborPlan, MARKET_LABEL, removeClosure, saveSiteConfig, siteConfigHistory,
  siteNumberOf, type Closure, type DayPlan, type LaborPlan, type SiteConfig,
} from '@/lib/queries/laborPlan'

// Staffing guide on the Schedule page (Mighty Wash, planners only): forecast cars,
// the people each 30 minutes needs under the handoff's rules, hours to allot, and
// how Operator's schedule and iSolved's actual labor compare. It never writes a
// schedule; managers build shifts in the grid below.

const fmtDay = (d: Date) => format(d, 'yyyy-MM-dd')
const OPEN_KEY = 'schedule.staffingGuide.open'

// Validated categorical slots (light / dark): plan = blue, scheduled = orange,
// actual = aqua. Text never wears these; the legend and tables carry identity.
const SERIES = {
  light: { plan: '#257de0', sched: '#f47230', actual: '#00b894' },
  dark: { plan: '#338ced', sched: '#e76624', actual: '#00a888' },
}

const n0 = (v: number | null | undefined) => (v == null ? null : Math.round(v).toLocaleString())
const n1 = (v: number | null | undefined) => (v == null ? null : (Math.round(v * 10) / 10).toLocaleString())
const n2 = (v: number | null | undefined) => (v == null ? null : v.toFixed(2))
const signed = (v: number | null | undefined, digits = 0) =>
  v == null ? null : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(digits ? Math.round(v * 10) / 10 : Math.round(v)).toLocaleString()
const hourLabel = (hhmm: string) => {
  const h = Number(hhmm.slice(0, 2))
  const m = hhmm.slice(3, 5)
  return `${h % 12 || 12}${m !== '00' ? ':' + m : ''}${h < 12 ? 'a' : 'p'}`
}

function Missing({ why }: { why: string }) {
  return <span className="text-ink-subtle" title={why}>–</span>
}

export function StaffingGuide({ locationId, weeks }: { locationId: string; weeks: Date[] }) {
  const { locations } = useLocations()
  const site = siteNumberOf(locations.find((l) => l.id === locationId)?.name)
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem(OPEN_KEY) !== '0' } catch { return true }
  })
  const [weekIdx, setWeekIdx] = useState(0)
  const week = weeks[Math.min(weekIdx, weeks.length - 1)]
  const start = fmtDay(week)
  const end = fmtDay(addDays(week, 6))
  const [plan, setPlan] = useState<LaborPlan | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [dayIdx, setDayIdx] = useState<number | null>(null)
  const [showRules, setShowRules] = useState(false)
  const [showClosures, setShowClosures] = useState(false)

  const load = useCallback(async () => {
    if (site == null) return
    setLoading(true)
    setError(null)
    const { data, error: err } = await laborPlan(site, start, end)
    if (err || !data || data.error) {
      setError(await fnErrorMessage(err, data ?? null, 'Could not load the staffing guide.'))
      setPlan(null)
    } else {
      setPlan(data)
      const t = data.days.findIndex((d) => d.status === 'today')
      setDayIdx((cur) => (cur != null && cur < data.days.length ? cur : t >= 0 ? t : data.days.findIndex((d) => d.modeled && !d.closed)))
    }
    setLoading(false)
  }, [site, start, end])

  useEffect(() => {
    if (open) void load()
  }, [open, load])

  const toggle = () => {
    setOpen((o) => {
      try { localStorage.setItem(OPEN_KEY, o ? '0' : '1') } catch { /* ignore */ }
      return !o
    })
  }

  if (site == null) return null
  const day = plan && dayIdx != null && dayIdx >= 0 ? plan.days[dayIdx] : null

  return (
    <section className="rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <button type="button" onClick={toggle} className="flex items-center gap-2 text-left">
          {open ? <ChevronDown className="size-4 text-ink-muted" /> : <ChevronRight className="size-4 text-ink-muted" />}
          <span className="text-sm font-semibold text-ink">Staffing guide</span>
          <span className="text-xs text-ink-muted">
            MW{String(site).padStart(2, '0')}
            {plan?.rules && ` · ${plan.rules.family_label} · ${plan.rules.market_label}`}
          </span>
        </button>
        {open && (
          <div className="flex flex-wrap items-center gap-2">
            {weeks.length > 1 && (
              <div className="w-40">
                <Select aria-label="Week" value={String(weekIdx)} onChange={(e) => { setWeekIdx(Number(e.target.value)); setDayIdx(null) }} className="h-8 text-xs">
                  {weeks.map((w, i) => <option key={i} value={i}>Week of {format(w, 'MMM d')}</option>)}
                </Select>
              </div>
            )}
            <Button variant="secondary" size="sm" onClick={() => setShowClosures(true)}><CalendarX className="size-4" /> Closures</Button>
            <Button variant="secondary" size="sm" onClick={() => setShowRules(true)} disabled={!plan?.rules}><Settings2 className="size-4" /> Site rules</Button>
            <Button variant="secondary" size="sm" onClick={() => void load()} disabled={loading}>
              {loading ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />} Refresh
            </Button>
          </div>
        )}
      </div>

      {open && (
        <div className="flex flex-col gap-4 border-t border-border px-4 py-4">
          {error && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
          {!plan && loading && <p className="text-sm text-ink-muted">Building the forecast...</p>}
          {plan && (
            <>
              {plan.rules?.family === 'exclude' ? (
                <p className="text-sm text-ink-muted">
                  This site isn't modeled in the labor handoff{plan.rules.notes ? `: ${plan.rules.notes}` : '.'}
                </p>
              ) : (
                <>
                  <Tiles plan={plan} />
                  <WeekTable plan={plan} selected={dayIdx} onSelect={setDayIdx} />
                  {day && <DayDetail day={day} />}
                  {plan.week_warnings.length > 0 && <Callout tone="warn" title="This week's schedule" items={plan.week_warnings} />}
                  {(plan.rules?.flags?.length ?? 0) > 0 && (
                    <Callout tone="neutral" title="Open questions for this site (from the handoff)" items={plan.rules!.flags} />
                  )}
                  <p className="text-[11px] leading-relaxed text-ink-subtle">
                    Forecast: the 90 days before each day, same weekday, by hour; holidays, closures, bad-weather and
                    post-rain days left out. The requirement uses the normal-weather forecast. Weather effects are shown
                    but provisional (not approved). Cars: {plan.sources.cars} Actual hours: {plan.sources.actual_hours}{' '}
                    Schedule: {plan.sources.schedule}
                  </p>
                </>
              )}
            </>
          )}
        </div>
      )}

      {showRules && plan?.rules && (
        <SiteRulesModal site={site} current={plan.rules} onClose={() => setShowRules(false)} onSaved={() => { setShowRules(false); void load() }} />
      )}
      {showClosures && (
        <ClosuresModal site={site} from={start} to={end} onClose={() => setShowClosures(false)} onChanged={() => void load()} />
      )}
    </section>
  )
}

function Callout({ tone, title, items }: { tone: 'warn' | 'neutral'; title: string; items: string[] }) {
  return (
    <div className={cn('rounded-md border px-3 py-2', tone === 'warn' ? 'border-warn/30 bg-warn-soft/40' : 'border-border bg-content')}>
      <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
        {tone === 'warn' && <AlertTriangle className="size-3.5 text-warn" />}
        {title}
      </div>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-ink-muted">
        {items.map((t, i) => <li key={i}>{t}</li>)}
      </ul>
    </div>
  )
}

function Tile({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="min-w-0 rounded-md border border-border bg-content px-3 py-2">
      <div className="text-[11px] text-ink-muted">{label}</div>
      <div className="tabular text-lg font-semibold text-ink">{value}</div>
      {sub && <div className="truncate text-[11px] text-ink-subtle">{sub}</div>}
    </div>
  )
}

function Tiles({ plan }: { plan: LaborPlan }) {
  const t = plan.totals
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
      <Tile label="Forecast cars" value={n0(t.forecast_cars) ?? <Missing why="No usable history" />} sub="normal weather, this week" />
      <Tile label="Hours to allot" value={n1(t.allotted_hours)} sub="coverage + lunch relief" />
      <Tile label="Planned CPLH" value={n2(t.planned_cplh) ?? <Missing why="No forecast" />} sub="forecast cars / allotted hours" />
      <Tile
        label="Scheduled hours"
        value={n1(t.scheduled_net_hours) ?? <span className="text-sm font-normal text-ink-subtle">none in Operator</span>}
        sub={t.scheduled_gross_hours != null ? `${n1(t.scheduled_gross_hours)} with lunches` : 'net of unpaid lunches'}
      />
      <Tile
        label="Actual CPLH"
        value={n2(t.actual_cplh) ?? <Missing why="No iSolved hours yet for past days this week" />}
        sub={t.hours_days ? `${t.hours_days} day${t.hours_days === 1 ? '' : 's'} with iSolved hours` : 'iSolved, GM included'}
      />
    </div>
  )
}

function WeekTable({ plan, selected, onSelect }: { plan: LaborPlan; selected: number | null; onSelect: (i: number) => void }) {
  const t = plan.totals
  const miss = t.missing
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[860px] text-xs">
        <thead>
          <tr className="border-b border-border text-left text-[11px] text-ink-muted">
            <th className="py-1.5 pr-2 font-medium">Day</th>
            <th className="px-2 font-medium">Weather</th>
            <th className="px-2 text-right font-medium">Forecast cars</th>
            <th className="px-2 text-right font-medium">Peak people</th>
            <th className="px-2 text-right font-medium">Allot hrs</th>
            <th className="px-2 text-right font-medium">Planned CPLH</th>
            <th className="px-2 text-right font-medium">Sched hrs</th>
            <th className="px-2 text-right font-medium">Actual cars</th>
            <th className="px-2 text-right font-medium">Car var</th>
            <th className="px-2 text-right font-medium">Actual hrs</th>
            <th className="px-2 text-right font-medium">Hour var</th>
            <th className="px-2 text-right font-medium">Actual CPLH</th>
            <th className="pl-2 font-medium" />
          </tr>
        </thead>
        <tbody>
          {plan.days.map((d, i) => {
            const carVar = d.status === 'past' && d.actual.cars != null && d.forecast.cars != null ? d.actual.cars - d.forecast.cars : null
            const hourVar = d.status === 'past' && d.actual.hours != null ? d.actual.hours - d.plan.allotted : null
            const flagged = d.warnings.length > 0
            return (
              <tr
                key={d.date}
                onClick={() => onSelect(i)}
                className={cn('cursor-pointer border-b border-border/60 hover:bg-content', selected === i && 'bg-accent-soft/60 hover:bg-accent-soft/60')}
              >
                <td className="py-1.5 pr-2 whitespace-nowrap">
                  <span className="font-medium text-ink">{d.weekday} {format(parseISO(d.date), 'M/d')}</span>
                  {d.status === 'today' && <Badge tone="accent" className="ml-1.5">Today</Badge>}
                  {d.closed && <Badge tone="neutral" className="ml-1.5">Closed</Badge>}
                  {d.holiday && !d.closed && <Badge tone="warn" className="ml-1.5">{d.holiday}</Badge>}
                </td>
                <td className="px-2 whitespace-nowrap text-ink-muted">
                  {d.weather.conditions ? (
                    <span className="inline-flex items-center gap-1">
                      {d.weather.kind && <CloudRain className="size-3.5 text-warn" />}
                      {d.weather.conditions}
                      {d.weather.temp_max != null && ` ${Math.round(d.weather.temp_max)}°`}
                    </span>
                  ) : <Missing why={d.status === 'future' ? 'No forecast yet' : 'No weather on file'} />}
                </td>
                <td className="tabular px-2 text-right text-ink">
                  {d.forecast.cars != null ? (
                    <span title={`Middle half of past days: ${d.forecast.low} to ${d.forecast.upside} (${d.forecast.sample_days} days)`}>
                      {n0(d.forecast.cars)}
                      {d.weather.adjusted_cars != null && <span className="text-ink-subtle"> ({n0(d.weather.adjusted_cars)} wx)</span>}
                    </span>
                  ) : <Missing why="No usable history" />}
                </td>
                <td className="tabular px-2 text-right text-ink">{d.plan.peak || <Missing why="Not planned" />}</td>
                <td className="tabular px-2 text-right text-ink">{d.plan.allotted ? n1(d.plan.allotted) : <Missing why="Not planned" />}</td>
                <td className="tabular px-2 text-right text-ink">{n2(d.plan.planned_cplh) ?? <Missing why="No forecast" />}</td>
                <td className="tabular px-2 text-right text-ink">{d.scheduled ? n1(d.scheduled.net_hours) : <Missing why="Nothing scheduled in Operator" />}</td>
                <td className="tabular px-2 text-right text-ink">
                  {d.status === 'future' ? '' : d.actual.cars != null ? <>{n0(d.actual.cars)}{d.actual.partial && <span className="text-ink-subtle"> so far</span>}</> : <Missing why="No car counts" />}
                </td>
                <td className="tabular px-2 text-right text-ink">{signed(carVar) ?? ''}</td>
                <td className="tabular px-2 text-right text-ink">
                  {d.status === 'future' ? '' : d.actual.hours != null ? (
                    <span title={d.actual.gm_hours ? `${n1(d.actual.gm_hours)} GM hours included` : undefined}>{n1(d.actual.hours)}</span>
                  ) : <Missing why="No iSolved hours copied yet" />}
                </td>
                <td className="tabular px-2 text-right text-ink">{signed(hourVar, 1) ?? ''}</td>
                <td className="tabular px-2 text-right text-ink">{d.status === 'past' ? n2(d.actual.cplh) ?? '' : ''}</td>
                <td className="pl-2">{flagged && <AlertTriangle className="size-3.5 text-warn" aria-label={`${d.warnings.length} schedule warnings`} />}</td>
              </tr>
            )
          })}
          <tr className="text-ink">
            <td className="py-1.5 pr-2 font-semibold">Week</td>
            <td />
            <td className="tabular px-2 text-right font-semibold">{n0(t.forecast_cars) ?? ''}</td>
            <td />
            <td className="tabular px-2 text-right font-semibold">{n1(t.allotted_hours)}</td>
            <td className="tabular px-2 text-right font-semibold">{n2(t.planned_cplh) ?? ''}</td>
            <td className="tabular px-2 text-right font-semibold">{n1(t.scheduled_net_hours) ?? ''}</td>
            <td className="tabular px-2 text-right font-semibold" title={t.matched_days ? `${t.matched_days} past days with both a forecast and cars` : undefined}>{n0(t.actual_cars) ?? ''}</td>
            <td className="tabular px-2 text-right font-semibold">{signed(t.car_variance) ?? ''}</td>
            <td className="tabular px-2 text-right font-semibold">{n1(t.actual_hours) ?? ''}</td>
            <td className="tabular px-2 text-right font-semibold">{signed(t.hour_variance, 1) ?? ''}</td>
            <td className="tabular px-2 text-right font-semibold">{n2(t.actual_cplh) ?? ''}</td>
            <td />
          </tr>
        </tbody>
      </table>
      <p className="mt-1 text-[11px] text-ink-subtle">
        Variances are actual minus forecast and actual minus allotted, on past days that have both. The week's CPLH is
        total cars over total hours.
        {miss.actual_hours.length > 0 && ` No iSolved hours yet for ${miss.actual_hours.map((d) => format(parseISO(d), 'EEE M/d')).join(', ')}.`}
        {miss.actual_cars.length > 0 && ` No car counts for ${miss.actual_cars.map((d) => format(parseISO(d), 'EEE M/d')).join(', ')}.`}
        {miss.forecast.length > 0 && ` No forecast for ${miss.forecast.map((d) => format(parseISO(d), 'EEE M/d')).join(', ')}.`}
      </p>
    </div>
  )
}

function DayDetail({ day }: { day: DayPlan }) {
  const { resolved } = useTheme()
  const c = SERIES[resolved]
  return (
    <div className="flex flex-col gap-3 rounded-md border border-border p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="text-sm font-semibold text-ink">
          {format(parseISO(day.date), 'EEEE, MMM d')}
          <span className="ml-2 text-xs font-normal text-ink-muted">
            {day.plan.coverage_hours} coverage hours + {day.plan.lunch_relief} lunch relief = {day.plan.allotted} to allot
            {day.plan.upside_allotted !== day.plan.allotted && ` (${day.plan.upside_allotted} on a busy day)`}
          </span>
        </div>
      </div>
      {day.span.length > 0 && day.plan.slots.length > 0 ? (
        <>
          <PeopleChart day={day} colors={c} />
          {day.forecast.hourly && <CarsChart day={day} colors={c} />}
        </>
      ) : (
        <p className="text-xs text-ink-muted">{day.closed ? 'Closed.' : 'No staffing plan for this day.'}</p>
      )}
      {day.warnings.length > 0 && <Callout tone="warn" title="Schedule check" items={day.warnings} />}
      {day.notes.length > 0 && <Callout tone="neutral" title="Notes" items={day.notes} />}
    </div>
  )
}

function Legend({ items }: { items: { label: string; color: string; dash?: boolean; bar?: boolean }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-ink-muted">
      {items.map((it) => (
        <span key={it.label} className="inline-flex items-center gap-1.5">
          <svg width="18" height="10" aria-hidden>
            {it.bar ? (
              <rect x="5" y="1" width="8" height="9" rx="2" fill={it.color} />
            ) : (
              <line x1="1" y1="5" x2="17" y2="5" stroke={it.color} strokeWidth="2" strokeDasharray={it.dash ? '4 3' : undefined} />
            )}
          </svg>
          {it.label}
        </span>
      ))}
    </div>
  )
}

type Colors = { plan: string; sched: string; actual: string }
const W = 760
const PAD = { l: 28, r: 8, t: 8, b: 20 }

// People on the clock per 30 minutes: requirement (step), busy-day requirement
// (dashed), scheduled and actual. One unit, one axis.
function PeopleChart({ day, colors }: { day: DayPlan; colors: Colors }) {
  const H = 170
  const [hover, setHover] = useState<number | null>(null)
  const span = day.span
  const slotW = (W - PAD.l - PAD.r) / span.length
  const upBy = new Map(day.plan.slots.map((s, i) => [s.start, day.plan.upside[i]]))
  const slotBy = new Map(day.plan.slots.map((s) => [s.start, s]))
  const upside = span.map((s) => upBy.get(s) ?? null)
  const sched = day.scheduled?.headcount ?? null
  const actual = day.actual.headcount
  const max = Math.max(2, ...day.need.map((v) => v ?? 0), ...upside.map((v) => v ?? 0), ...(sched ?? []), ...(actual ?? [])) + 1
  const y = (v: number) => PAD.t + (H - PAD.t - PAD.b) * (1 - v / max)
  const step = (vals: (number | null)[]) => {
    let d = ''
    let pen = false
    vals.forEach((v, i) => {
      if (v == null) { pen = false; return }
      const x0 = PAD.l + i * slotW, x1 = x0 + slotW
      d += `${pen ? 'L' : 'M'}${x0.toFixed(1)},${y(v).toFixed(1)}L${x1.toFixed(1)},${y(v).toFixed(1)}`
      pen = true
    })
    return d
  }
  const ticks = Array.from({ length: max + 1 }, (_, i) => i).filter((v) => max <= 8 || v % 2 === 0)
  const showUpside = upside.some((v, i) => v != null && v !== day.need[i])
  const h = hover != null ? span[hover] : null
  const hs = h ? slotBy.get(h) : null
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-ink">People working, by half hour</span>
        <Legend
          items={[
            { label: 'Required', color: colors.plan },
            ...(showUpside ? [{ label: 'Busy day (75th pct.)', color: colors.plan, dash: true }] : []),
            ...(sched ? [{ label: 'Scheduled', color: colors.sched }] : []),
            ...(actual ? [{ label: day.actual.partial ? 'Actual so far' : 'Actual (iSolved)', color: colors.actual }] : []),
          ]}
        />
      </div>
      <div className="overflow-x-auto"><div className="relative min-w-[600px]">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="People required, scheduled and on the clock by half hour" onMouseLeave={() => setHover(null)}>
          {ticks.map((v) => (
            <g key={v}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} className="stroke-border" strokeWidth={1} />
              <text x={PAD.l - 6} y={y(v) + 3} textAnchor="end" className="fill-ink-subtle text-[10px]">{v}</text>
            </g>
          ))}
          {span.map((s, i) => s.endsWith(':00') && Number(s.slice(0, 2)) % 2 === 1 ? (
            <text key={s} x={PAD.l + i * slotW} y={H - 6} textAnchor="middle" className="fill-ink-subtle text-[10px]">{hourLabel(s)}</text>
          ) : null)}
          {hover != null && <line x1={PAD.l + (hover + 0.5) * slotW} x2={PAD.l + (hover + 0.5) * slotW} y1={PAD.t} y2={H - PAD.b} className="stroke-ink-subtle" strokeWidth={1} />}
          {showUpside && <path d={step(upside)} fill="none" stroke={colors.plan} strokeWidth={2} strokeDasharray="5 4" opacity={0.8} />}
          <path d={step(day.need)} fill="none" stroke={colors.plan} strokeWidth={2} />
          {sched && <path d={step(sched)} fill="none" stroke={colors.sched} strokeWidth={2} />}
          {actual && <path d={step(actual)} fill="none" stroke={colors.actual} strokeWidth={2} />}
          {span.map((s, i) => (
            <rect key={s} x={PAD.l + i * slotW} y={PAD.t} width={slotW} height={H - PAD.t - PAD.b} fill="transparent" onMouseEnter={() => setHover(i)} onClick={() => setHover(i)} />
          ))}
        </svg>
        {hover != null && h && (
          <div
            className="pointer-events-none absolute top-1 z-10 w-60 rounded-md border border-border bg-card p-2 text-[11px] shadow-lg"
            style={{ left: `${Math.min(70, Math.max(0, ((hover + 0.5) / span.length) * 100 - 12))}%` }}
          >
            <div className="font-semibold text-ink">{hourLabel(h)}{hs ? ` · ${hs.phase}` : ''}</div>
            <div className="mt-1 grid grid-cols-[1fr_auto] gap-x-3 text-ink-muted">
              <span>Required</span><span className="tabular text-ink">{day.need[hover] ?? '–'}</span>
              {showUpside && <><span>Busy day</span><span className="tabular text-ink">{upside[hover] ?? '–'}</span></>}
              {sched && <><span>Scheduled</span><span className="tabular text-ink">{sched[hover]}</span></>}
              {actual && <><span>Actual</span><span className="tabular text-ink">{actual[hover]}</span></>}
              {hs?.cars != null && <><span>Forecast cars this hour</span><span className="tabular text-ink">{hs.cars}</span></>}
            </div>
            {hs && hs.why.length > 0 && <div className="mt-1 text-ink-subtle">{hs.why.join('; ')}</div>}
            {hs?.unconfirmed && <div className="mt-1 text-warn">{hs.unconfirmed}</div>}
          </div>
        )}
      </div></div>
    </div>
  )
}

// Cars per hour: forecast and (for past days and today) actual, side by side.
function CarsChart({ day, colors }: { day: DayPlan; colors: Colors }) {
  const H = 120
  const [hover, setHover] = useState<number | null>(null)
  const first = Number(day.span[0].slice(0, 2))
  const last = Number(day.span[day.span.length - 1].slice(0, 2))
  const hours = Array.from({ length: last - first + 1 }, (_, i) => first + i)
  const fc = day.forecast.hourly ?? []
  const act = day.actual.hourly
  const max = Math.max(10, ...hours.map((h) => Math.max(fc[h] ?? 0, act?.[h] ?? 0)))
  const nice = Math.ceil(max / 10) * 10
  const y = (v: number) => PAD.t + (H - PAD.t - PAD.b) * (1 - v / nice)
  const groupW = (W - PAD.l - PAD.r) / hours.length
  const barW = act ? Math.max(3, (groupW - 6) / 2 - 1) : Math.max(3, groupW - 8)
  const bar = (x: number, v: number, color: string) => {
    const top = y(v), base = y(0)
    if (base - top < 0.5) return null
    const r = Math.min(4, barW / 2, base - top)
    return <path d={`M${x},${base}V${top + r}Q${x},${top} ${x + r},${top}H${x + barW - r}Q${x + barW},${top} ${x + barW},${top + r}V${base}Z`} fill={color} />
  }
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-ink">Cars per hour</span>
        <Legend items={[{ label: 'Forecast', color: colors.plan, bar: true }, ...(act ? [{ label: day.actual.partial ? 'Actual so far' : 'Actual', color: colors.actual, bar: true }] : [])]} />
      </div>
      <div className="overflow-x-auto"><div className="relative min-w-[600px]">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Forecast and actual cars per hour" onMouseLeave={() => setHover(null)}>
          {[0, nice / 2, nice].map((v) => (
            <g key={v}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} className="stroke-border" strokeWidth={1} />
              <text x={PAD.l - 6} y={y(v) + 3} textAnchor="end" className="fill-ink-subtle text-[10px]">{v}</text>
            </g>
          ))}
          {hours.map((h, i) => {
            const x0 = PAD.l + i * groupW + (act ? 3 : 4)
            return (
              <g key={h}>
                {bar(x0, fc[h] ?? 0, colors.plan)}
                {act && bar(x0 + barW + 2, act[h] ?? 0, colors.actual)}
                {h % 2 === 1 && <text x={PAD.l + (i + 0.5) * groupW} y={H - 6} textAnchor="middle" className="fill-ink-subtle text-[10px]">{hourLabel(String(h).padStart(2, '0') + ':00')}</text>}
                <rect x={PAD.l + i * groupW} y={PAD.t} width={groupW} height={H - PAD.t - PAD.b} fill="transparent" onMouseEnter={() => setHover(i)} onClick={() => setHover(i)} />
              </g>
            )
          })}
        </svg>
        {hover != null && (
          <div
            className="pointer-events-none absolute top-1 z-10 w-44 rounded-md border border-border bg-card p-2 text-[11px] shadow-lg"
            style={{ left: `${Math.min(76, Math.max(0, ((hover + 0.5) / hours.length) * 100 - 10))}%` }}
          >
            <div className="font-semibold text-ink">{hourLabel(String(hours[hover]).padStart(2, '0') + ':00')}</div>
            <div className="mt-1 grid grid-cols-[1fr_auto] gap-x-3 text-ink-muted">
              <span>Forecast</span><span className="tabular text-ink">{fc[hours[hover]] ?? 0}</span>
              {day.forecast.hourly_upside && <><span>Busy day</span><span className="tabular text-ink">{day.forecast.hourly_upside[hours[hover]]}</span></>}
              {act && <><span>Actual</span><span className="tabular text-ink">{act[hours[hover]] ?? 0}</span></>}
            </div>
          </div>
        )}
      </div></div>
    </div>
  )
}

// ---- site rules ------------------------------------------------------------------

type RulesForm = {
  family: string; market: string
  first_open: string; last_close: string; weekday_open: string; weekday_close: string; sunday_open: string; sunday_close: string
  sunday_prep_minutes: string; opening_min: string; third_at: string; core_from: string; core_until: string
  core_min: string; closing_min: string; sunday_min: string; extra_trigger: string; second_prep_trigger: string
  cars_per_person: string; max_people: string; gm_weekly_target: string
  flags: string; notes: string; effective_from: string; change_note: string
}
const t5 = (v: string | null | undefined) => (v ? v.slice(0, 5) : '')
const s = (v: number | null | undefined) => (v == null ? '' : String(v))

function SiteRulesModal({ site, current, onClose, onSaved }: { site: number; current: SiteConfig; onClose: () => void; onSaved: () => void }) {
  const { profile } = useAuth()
  const [f, setF] = useState<RulesForm>(() => ({
    family: current.family, market: current.market,
    first_open: t5(current.first_open), last_close: t5(current.last_close),
    weekday_open: t5(current.weekday_open), weekday_close: t5(current.weekday_close),
    sunday_open: t5(current.sunday_open), sunday_close: t5(current.sunday_close),
    sunday_prep_minutes: s(current.sunday_prep_minutes), opening_min: s(current.opening_min), third_at: t5(current.third_at),
    core_from: t5(current.core_from), core_until: t5(current.core_until), core_min: s(current.core_min), closing_min: s(current.closing_min),
    sunday_min: s(current.sunday_min), extra_trigger: s(current.extra_trigger), second_prep_trigger: s(current.second_prep_trigger),
    cars_per_person: s(current.cars_per_person), max_people: s(current.max_people), gm_weekly_target: s(current.gm_weekly_target),
    flags: (current.flags ?? []).join('\n'), notes: current.notes ?? '',
    effective_from: format(new Date(), 'yyyy-MM-dd'), change_note: '',
  }))
  const [history, setHistory] = useState<SiteConfig[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    void siteConfigHistory(site).then(({ data }) => setHistory((data as SiteConfig[] | null) ?? []))
  }, [site])
  const set = (k: keyof RulesForm) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }))
  const num = (v: string) => (v.trim() === '' ? null : Number(v))
  const time = (v: string) => (v.trim() === '' ? null : v)

  const save = async () => {
    if (!profile?.account_id) return
    if (!f.change_note.trim()) { setErr('Say what changed and who approved it.'); return }
    const req = ['first_open', 'last_close', 'weekday_open', 'weekday_close', 'sunday_open', 'sunday_close', 'core_from'] as const
    if (req.some((k) => !/^\d{2}:\d{2}$/.test(f[k]))) { setErr('Times are HH:MM (24-hour).'); return }
    setBusy(true)
    setErr(null)
    const { error } = await saveSiteConfig({
      account_id: profile.account_id,
      site_number: site,
      family: f.family,
      original_class: current.original_class,
      market: f.market,
      first_open: f.first_open, last_close: f.last_close, weekday_open: f.weekday_open, weekday_close: f.weekday_close,
      sunday_open: f.sunday_open, sunday_close: f.sunday_close,
      sunday_prep_minutes: num(f.sunday_prep_minutes) ?? 60,
      opening_min: num(f.opening_min) ?? 2,
      third_at: time(f.third_at),
      core_from: f.core_from,
      core_until: time(f.core_until),
      core_min: num(f.core_min) ?? 2,
      closing_min: num(f.closing_min) ?? 2,
      sunday_min: num(f.sunday_min),
      extra_trigger: num(f.extra_trigger),
      second_prep_trigger: num(f.second_prep_trigger),
      cars_per_person: num(f.cars_per_person),
      max_people: num(f.max_people) ?? 6,
      gm_weekly_target: num(f.gm_weekly_target) ?? 45,
      old_rm_min: current.old_rm_min, old_rm_avg: current.old_rm_avg, old_rm_max: current.old_rm_max,
      flags: f.flags.split('\n').map((x) => x.trim()).filter(Boolean),
      notes: f.notes,
      effective_from: f.effective_from,
      approved_by: profile.email ?? null,
      change_note: f.change_note.trim(),
    })
    setBusy(false)
    if (error) { setErr(error.message); return }
    onSaved()
  }

  const timeField = (label: string, k: keyof RulesForm, hint?: string) => (
    <Field label={label} hint={hint}>{(id) => <Input id={id} value={f[k]} onChange={set(k)} placeholder="HH:MM" />}</Field>
  )
  const numField = (label: string, k: keyof RulesForm, hint?: string) => (
    <Field label={label} hint={hint}>{(id) => <Input id={id} inputMode="decimal" value={f[k]} onChange={set(k)} />}</Field>
  )
  return (
    <Modal open onClose={onClose} title={`Site rules · MW${String(site).padStart(2, '0')}`} size="xl"
      description="A save adds a new version from its effective date; earlier versions stay as they were. Leave a trigger blank when it isn't confirmed.">
      <div className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto pr-1">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Scheduling family">{(id) => (
            <Select id={id} value={f.family} onChange={set('family')}>
              {Object.entries(FAMILY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          )}</Field>
          <Field label="Market">{(id) => (
            <Select id={id} value={f.market} onChange={set('market')}>
              {Object.entries(MARKET_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          )}</Field>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {timeField('Earliest opener', 'first_open')}
          {timeField('Latest closer', 'last_close')}
          {timeField('Customer open (Mon-Sat)', 'weekday_open')}
          {timeField('Customer close (Mon-Sat)', 'weekday_close')}
          {timeField('Sunday open', 'sunday_open')}
          {timeField('Sunday close', 'sunday_close')}
          {numField('Sunday prep (minutes)', 'sunday_prep_minutes')}
          {numField('Sunday minimum people', 'sunday_min')}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {numField('Openers', 'opening_min')}
          {timeField('Third person at (QC)', 'third_at')}
          {timeField('Core / MSA / booth from', 'core_from')}
          {timeField('Booth until (larger non-QC)', 'core_until')}
          {numField('Core people', 'core_min')}
          {numField('Closers', 'closing_min')}
          {numField('Max people', 'max_people')}
          {numField('GM weekly hours', 'gm_weekly_target')}
          {numField('+1 at cars/hour', 'extra_trigger')}
          {numField('Second prep at cars/hour (QC)', 'second_prep_trigger')}
          {numField('Cars per person (larger non-QC)', 'cars_per_person')}
          <Field label="Effective from">{(id) => <Input id={id} type="date" value={f.effective_from} onChange={set('effective_from')} />}</Field>
        </div>
        <Field label="Open questions (one per line)">{(id) => (
          <textarea id={id} value={f.flags} onChange={set('flags')} rows={3} className="w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-ink" />
        )}</Field>
        <Field label="Notes">{(id) => <Input id={id} value={f.notes} onChange={set('notes')} />}</Field>
        <Field label="What changed, and who approved it" required>{(id) => <Input id={id} value={f.change_note} onChange={set('change_note')} />}</Field>
        {err && <p className="text-sm text-danger">{err}</p>}
        {history.length > 0 && (
          <div>
            <div className="text-xs font-semibold text-ink">Versions</div>
            <ul className="mt-1 space-y-0.5 text-xs text-ink-muted">
              {history.map((h) => (
                <li key={h.id}>
                  From {h.effective_from}: {FAMILY_LABEL[h.family] ?? h.family}, core {h.core_min}, closers {h.closing_min}
                  {h.change_note ? ` · ${h.change_note}` : ''}{h.approved_by ? ` · ${h.approved_by}` : ''}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button onClick={() => void save()} disabled={busy}>{busy && <Loader2 className="size-4 animate-spin" />} Save new version</Button>
      </div>
    </Modal>
  )
}

// ---- closures ----------------------------------------------------------------------

function ClosuresModal({ site, from, to, onClose, onChanged }: { site: number; from: string; to: string; onClose: () => void; onChanged: () => void }) {
  const { profile } = useAuth()
  const [rows, setRows] = useState<Closure[]>([])
  const [date, setDate] = useState(from)
  const [scope, setScope] = useState<'site' | 'all'>('site')
  const [reason, setReason] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const rangeFrom = useMemo(() => fmtDay(addDays(parseISO(from), -30)), [from])
  const rangeTo = useMemo(() => fmtDay(addDays(parseISO(to), 60)), [to])
  const load = useCallback(async () => {
    const { data } = await closuresQ(rangeFrom, rangeTo)
    setRows(((data as Closure[] | null) ?? []).filter((r) => r.site_number == null || r.site_number === site))
  }, [rangeFrom, rangeTo, site])
  useEffect(() => { void load() }, [load])

  const add = async () => {
    if (!profile?.account_id || !reason.trim()) { setErr('Give a reason.'); return }
    setBusy(true)
    setErr(null)
    const { error } = await addClosure({ account_id: profile.account_id, date, site_number: scope === 'site' ? site : null, reason: reason.trim(), confirmed_by: profile.email ?? null })
    setBusy(false)
    if (error) { setErr(error.message.includes('duplicate') ? 'That day is already closed.' : error.message); return }
    setReason('')
    await load()
    onChanged()
  }
  const remove = async (id: string) => {
    const { error } = await removeClosure(id)
    if (error) { setErr(error.message); return }
    await load()
    onChanged()
  }
  return (
    <Modal open onClose={onClose} title="Closures" size="md"
      description="Confirmed closed days are the only days the forecast is zero. They're also left out of the history behind every forecast.">
      <div className="flex flex-col gap-3">
        <ul className="divide-y divide-border rounded-md border border-border text-sm">
          {rows.length === 0 && <li className="px-3 py-2 text-ink-muted">None from {rangeFrom} to {rangeTo}.</li>}
          {rows.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2 px-3 py-2">
              <span className="text-ink">
                {format(parseISO(r.date), 'EEE MMM d, yyyy')} · {r.site_number == null ? 'all sites' : `MW${String(r.site_number).padStart(2, '0')}`}
                <span className="block text-xs text-ink-muted">{r.reason}{r.confirmed_by ? ` · ${r.confirmed_by}` : ''}</span>
              </span>
              <Button variant="ghost" size="sm" onClick={() => void remove(r.id)}>Remove</Button>
            </li>
          ))}
        </ul>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[auto_auto_1fr]">
          <Field label="Date">{(id) => <Input id={id} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
          <Field label="Where">{(id) => (
            <Select id={id} value={scope} onChange={(e) => setScope(e.target.value as 'site' | 'all')}>
              <option value="site">MW{String(site).padStart(2, '0')} only</option>
              <option value="all">All sites</option>
            </Select>
          )}</Field>
          <Field label="Reason">{(id) => <Input id={id} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Christmas Day: closed" />}</Field>
        </div>
        {err && <p className="text-sm text-danger">{err}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Done</Button>
          <Button onClick={() => void add()} disabled={busy}>{busy && <Loader2 className="size-4 animate-spin" />} Add closure</Button>
        </div>
      </div>
    </Modal>
  )
}
