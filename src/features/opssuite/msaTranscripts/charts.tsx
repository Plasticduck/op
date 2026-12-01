/* eslint-disable react-refresh/only-export-components -- SERIES_CSS ships with the charts that use it */
import { useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

// Inline-SVG charts for the MSA Transcripts dashboard. Two categorical series
// (validated light + dark against the card surfaces, same steps as Recharge
// Timing): slot 1 blue = pitch rate / volume, slot 2 orange = conversion.
export const SERIES_CSS = `
.mt-s1-stroke { stroke: #2a78d6 } .mt-s2-stroke { stroke: #eb6834 }
.mt-s1-fill { fill: #2a78d6 } .mt-s2-fill { fill: #eb6834 }
.mt-s1-bg { background: #2a78d6 } .mt-s2-bg { background: #eb6834 }
.dark .mt-s1-stroke { stroke: #3987e5 } .dark .mt-s2-stroke { stroke: #d95926 }
.dark .mt-s1-fill { fill: #3987e5 } .dark .mt-s2-fill { fill: #d95926 }
.dark .mt-s1-bg { background: #3987e5 } .dark .mt-s2-bg { background: #d95926 }
`

// Nice upper bound + ~4 gridlines.
function niceScale(max: number): number[] {
  if (max <= 0) return [0, 1]
  const raw = max / 4
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => s >= raw) ?? raw
  const ticks: number[] = []
  for (let v = 0; v <= max + step * 0.999; v += step) ticks.push(Math.round(v * 100) / 100)
  return ticks
}

function Tooltip({ leftPct, children }: { leftPct: number; children: ReactNode }) {
  return (
    <div
      className="pointer-events-none absolute top-2 z-10 w-52 rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-lg"
      style={{ left: `clamp(0px, calc(${leftPct}% - 104px), calc(100% - 208px))` }}
    >
      {children}
    </div>
  )
}

export function TipRow({ label, value, swatch }: { label: string; value: string; swatch?: 's1' | 's2' }) {
  return (
    <div className="flex items-center justify-between gap-2 text-ink-muted">
      <span className="flex items-center gap-1.5">
        {swatch && <span className={cn('inline-block h-0.5 w-3 rounded-full', swatch === 's1' ? 'mt-s1-bg' : 'mt-s2-bg')} />}
        {label}
      </span>
      <span className="tabular-nums text-ink">{value}</span>
    </div>
  )
}

export function Legend({ items }: { items: { label: string; s: 's1' | 's2' }[] }) {
  return (
    <div className="flex items-center gap-4 text-xs text-ink-muted">
      {items.map((i) => (
        <span key={i.label} className="flex items-center gap-1.5">
          <span className={cn('inline-block h-0.5 w-4 rounded-full', i.s === 's1' ? 'mt-s1-bg' : 'mt-s2-bg')} />
          {i.label}
        </span>
      ))}
    </div>
  )
}

// ---- Two rates over time, on one percent axis --------------------------------
export type RatePoint = { key: string; label: string; a: number | null; b: number | null; tip: ReactNode }

export function RateLines({ points, aName, bName }: { points: RatePoint[]; aName: string; bName: string }) {
  const [hover, setHover] = useState<number | null>(null)
  const n = points.length
  if (!n) return <p className="py-10 text-center text-sm text-ink-muted">No data in range.</p>
  const vals = points.flatMap((p) => [p.a, p.b]).filter((v): v is number => v != null)
  const ticks = niceScale(Math.max(10, ...vals))
  const top = ticks[ticks.length - 1]
  const W = 960, H = 260, padL = 44, padR = 96, padT = 14, padB = 28
  const plotW = W - padL - padR, plotH = H - padT - padB
  const x = (i: number) => (n === 1 ? padL + plotW / 2 : padL + (i * plotW) / (n - 1))
  const y = (v: number) => padT + plotH - (v / top) * plotH
  const slot = n === 1 ? plotW : plotW / (n - 1)

  // A line broken wherever a day has no value.
  const path = (k: 'a' | 'b') => {
    let d = ''
    let pen = false
    points.forEach((p, i) => {
      const v = p[k]
      if (v == null) { pen = false; return }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)} `
      pen = true
    })
    return d
  }
  // Direct labels at each line's last value, pushed apart when they'd touch.
  const last = (k: 'a' | 'b') => { for (let i = n - 1; i >= 0; i--) if (points[i][k] != null) return i; return -1 }
  const la = last('a'), lb = last('b')
  let ya = la >= 0 ? y(points[la].a!) : 0
  let yb = lb >= 0 ? y(points[lb].b!) : 0
  if (la >= 0 && lb >= 0 && Math.abs(ya - yb) < 16) {
    const mid = (ya + yb) / 2
    if (ya <= yb) { ya = mid - 8; yb = mid + 8 } else { ya = mid + 8; yb = mid - 8 }
  }
  const step = Math.max(1, Math.ceil(n / 10))
  const h = hover != null ? points[hover] : null

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={`${aName} and ${bName} by day`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} className="stroke-border" strokeWidth={1} />
            <text x={padL - 6} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill="currentColor" className="text-ink-subtle">{t}%</text>
          </g>
        ))}
        {/* Every step-th day plus the last, minus a regular label that would crowd the last one. */}
        {points.map((p, i) => (i === n - 1 || (i % step === 0 && n - 1 - i > step / 2)) && (
          <text key={p.key} x={x(i)} y={H - 8} textAnchor="middle" fontSize={11} fill="currentColor" className="text-ink-subtle">{p.label}</text>
        ))}
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + plotH} className="stroke-ink-subtle" strokeWidth={1} strokeDasharray="3 3" />}
        <path d={path('a')} fill="none" className="mt-s1-stroke" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        <path d={path('b')} fill="none" className="mt-s2-stroke" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {n <= 2 && points.map((p, i) => (
          <g key={p.key}>
            {p.a != null && <circle cx={x(i)} cy={y(p.a)} r={4} className="mt-s1-fill stroke-card" strokeWidth={2} />}
            {p.b != null && <circle cx={x(i)} cy={y(p.b)} r={4} className="mt-s2-fill stroke-card" strokeWidth={2} />}
          </g>
        ))}
        {h && (
          <>
            {h.a != null && <circle cx={x(hover!)} cy={y(h.a)} r={4.5} className="mt-s1-fill stroke-card" strokeWidth={2} />}
            {h.b != null && <circle cx={x(hover!)} cy={y(h.b)} r={4.5} className="mt-s2-fill stroke-card" strokeWidth={2} />}
          </>
        )}
        {la >= 0 && <text x={x(la) + 8} y={ya} dy="0.32em" fontSize={11} fontWeight={600} fill="currentColor" className="text-ink">{aName} {points[la].a!.toFixed(0)}%</text>}
        {lb >= 0 && <text x={x(lb) + 8} y={yb} dy="0.32em" fontSize={11} fontWeight={600} fill="currentColor" className="text-ink">{bName} {points[lb].b!.toFixed(0)}%</text>}
        {points.map((p, i) => (
          <rect key={p.key} x={x(i) - slot / 2} y={padT} width={slot} height={plotH} fill="transparent"
            onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onClick={() => setHover(hover === i ? null : i)} />
        ))}
      </svg>
      {h && hover != null && <Tooltip leftPct={(x(hover) / W) * 100}>{h.tip}</Tooltip>}
    </div>
  )
}

// ---- Volume by hour of day ---------------------------------------------------
export type HourBar = { hour: number; value: number; tip: ReactNode }
const hourLabel = (h: number) => (h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`)

export function HourBars({ bars, name }: { bars: HourBar[]; name: string }) {
  const [hover, setHover] = useState<number | null>(null)
  if (!bars.length) return <p className="py-10 text-center text-sm text-ink-muted">No data in range.</p>
  // Every hour between the first and last with any orders, so gaps show as gaps.
  const lo = Math.min(...bars.map((b) => b.hour)), hi = Math.max(...bars.map((b) => b.hour))
  const rows: HourBar[] = []
  for (let h = lo; h <= hi; h++) rows.push(bars.find((b) => b.hour === h) ?? { hour: h, value: 0, tip: null })
  const ticks = niceScale(Math.max(...rows.map((r) => r.value)))
  const top = ticks[ticks.length - 1] || 1
  const W = 960, H = 240, padL = 48, padR = 8, padT = 22, padB = 26
  const plotW = W - padL - padR, plotH = H - padT - padB
  const slot = plotW / rows.length
  const barW = Math.max(6, slot * 0.64)
  const y = (v: number) => padT + plotH - (v / top) * plotH
  const peak = rows.reduce((best, r, i) => (r.value > rows[best].value ? i : best), 0)
  const fmtAxis = (v: number) => (v >= 1000 ? `${Math.round(v / 100) / 10}k` : String(v))
  const h = hover != null ? rows[hover] : null

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={`${name} by hour of day`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} className="stroke-border" strokeWidth={1} />
            <text x={padL - 6} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill="currentColor" className="text-ink-subtle">{fmtAxis(t)}</text>
          </g>
        ))}
        {rows.map((r, i) => {
          const bx = padL + i * slot + (slot - barW) / 2
          const y0 = y(0), y1 = y(r.value)
          const bh = y0 - y1
          const rad = Math.min(4, bh, barW / 2)
          return (
            <g key={r.hour} opacity={hover == null || hover === i ? 1 : 0.45}>
              {bh > 0 && <path d={`M${bx},${y0} V${y1 + rad} Q${bx},${y1} ${bx + rad},${y1} H${bx + barW - rad} Q${bx + barW},${y1} ${bx + barW},${y1 + rad} V${y0} Z`} className="mt-s1-fill" />}
              <text x={bx + barW / 2} y={H - 8} textAnchor="middle" fontSize={11} fill="currentColor" className="text-ink-subtle">{hourLabel(r.hour)}</text>
              {i === peak && r.value > 0 && <text x={bx + barW / 2} y={y1 - 6} textAnchor="middle" fontSize={11} fontWeight={600} fill="currentColor" className="text-ink">{r.value.toLocaleString('en-US')}</text>}
              <rect x={padL + i * slot} y={padT} width={slot} height={plotH} fill="transparent"
                onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onClick={() => setHover(hover === i ? null : i)} />
            </g>
          )
        })}
      </svg>
      {h && hover != null && h.tip && <Tooltip leftPct={((padL + hover * slot + slot / 2) / W) * 100}>{h.tip}</Tooltip>}
    </div>
  )
}

// ---- Ranked horizontal bars (one hue) ----------------------------------------
export type BarItem = { key: string; label: string; value: number; right: string; title?: string }

export function BarList({ items, onPick, activeKey }: { items: BarItem[]; onPick?: (key: string) => void; activeKey?: string | null }) {
  if (!items.length) return <p className="py-6 text-center text-sm text-ink-muted">Nothing in range.</p>
  const max = Math.max(1, ...items.map((i) => i.value))
  return (
    <ul className="flex flex-col gap-2.5">
      {items.map((i) => {
        const body = (
          <>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className={cn('truncate', activeKey === i.key ? 'font-semibold text-accent' : 'text-ink')}>{i.label}</span>
              <span className="shrink-0 tabular-nums text-ink-muted">{i.right}</span>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-border/50">
              <div className="mt-s1-bg h-full rounded-full" style={{ width: `${Math.max(1.5, (i.value / max) * 100)}%` }} />
            </div>
          </>
        )
        return (
          <li key={i.key} title={i.title}>
            {onPick ? (
              <button type="button" onClick={() => onPick(i.key)} className="block w-full rounded-md text-left hover:bg-content/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                {body}
              </button>
            ) : body}
          </li>
        )
      })}
    </ul>
  )
}
