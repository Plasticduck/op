import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { fmtShortDay } from './logic'
import { STATUS_LABEL, type Status } from './targets'

// Dashboard - NEW's two charts, inline SVG/HTML in Operator's tokens: a daily
// trend (one series, with the forecast, allocation or target as a reference
// line) and a ranking of every site on one KPI. One series each, so no legend
// box; the title names what's plotted and the reference line is labeled.

function useWidth<T extends HTMLElement>(fallback: number) {
  const ref = useRef<T>(null)
  const [w, setW] = useState(fallback)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.floor(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

// A clean axis top and ~4 ticks for values up to `max`.
function niceTicks(max: number): number[] {
  if (!(max > 0)) return [0, 1]
  const raw = max / 4
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw
  const ticks: number[] = []
  for (let v = 0; v <= max + step * 0.001; v += step) ticks.push(Math.round(v * 1000) / 1000)
  if (ticks[ticks.length - 1] < max) ticks.push(Math.round((ticks[ticks.length - 1] + step) * 1000) / 1000)
  return ticks
}

const compact = (v: number) => (v >= 10_000 ? `${Math.round(v / 1000)}K` : v >= 1000 ? `${(v / 1000).toFixed(1).replace(/\.0$/, '')}K` : String(Math.round(v * 10) / 10))

export type TrendProps = {
  days: string[]
  values: (number | null)[]
  reference?: { label: string; values: (number | null)[] }
  format: (v: number) => string
  kind?: 'bar' | 'line'
  height?: number
  label: string // what's plotted, for screen readers
}

export function TrendChart({ days, values, reference, format, kind = 'bar', height = 200, label }: TrendProps) {
  const [ref, width] = useWidth<HTMLDivElement>(560)
  const [hover, setHover] = useState<number | null>(null)
  const n = days.length
  const has = values.some((v) => v != null)
  if (!n || !has) {
    return <div ref={ref} className="flex h-24 items-center justify-center rounded-md border border-dashed border-border text-sm text-ink-muted">No daily numbers for this yet.</div>
  }
  const pad = { l: 40, r: 12, t: 18, b: 22 }
  const plotW = width - pad.l - pad.r
  const plotH = height - pad.t - pad.b
  const max = Math.max(0, ...values.map((v) => v ?? 0), ...(reference?.values ?? []).map((v) => v ?? 0))
  const ticks = niceTicks(max)
  const top = ticks[ticks.length - 1] || 1
  const y = (v: number) => pad.t + plotH - (v / top) * plotH
  const band = plotW / n
  const cx = (i: number) => pad.l + band * i + band / 2
  const barW = Math.max(2, Math.min(24, band - 2))

  const bar = (i: number, v: number) => {
    const h = Math.max(0, y(0) - y(v))
    const x = cx(i) - barW / 2
    const r = Math.min(4, barW / 2, h)
    const yt = y(v)
    return `M${x},${y(0)} V${yt + r} Q${x},${yt} ${x + r},${yt} H${x + barW - r} Q${x + barW},${yt} ${x + barW},${yt + r} V${y(0)} Z`
  }
  const linePath = (vals: (number | null)[]) => {
    let d = ''
    let pen = false
    vals.forEach((v, i) => {
      if (v == null) { pen = false; return }
      d += `${pen ? 'L' : 'M'}${cx(i)},${y(v)} `
      pen = true
    })
    return d
  }
  // The reference steps across each day's band, so a month change shows as a step.
  const refPath = (() => {
    if (!reference) return ''
    let d = ''
    let pen = false
    reference.values.forEach((v, i) => {
      if (v == null) { pen = false; return }
      const x0 = pad.l + band * i
      d += `${pen ? 'L' : 'M'}${x0},${y(v)} L${x0 + band},${y(v)} `
      pen = true
    })
    return d
  })()
  const refLabelW = reference ? reference.label.length * 5.6 : 0
  const lastIdx = values.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0).pop() ?? -1
  const tipLeft = hover == null ? 0 : Math.min(Math.max(cx(hover) - 70, 0), width - 150)

  return (
    <div ref={ref} className="relative w-full select-none" onMouseLeave={() => setHover(null)}>
      <svg width={width} height={height} role="img" aria-label={label} className="block">
        {ticks.map((tk) => (
          <g key={tk}>
            <line x1={pad.l} x2={width - pad.r} y1={y(tk)} y2={y(tk)} stroke="currentColor" className="text-border" strokeWidth={1} />
            <text x={pad.l - 6} y={y(tk) + 3} textAnchor="end" className="fill-ink-subtle text-[10px]">{compact(tk)}</text>
          </g>
        ))}
        {hover != null && <line x1={cx(hover)} x2={cx(hover)} y1={pad.t} y2={y(0)} stroke="currentColor" className="text-ink-subtle" strokeWidth={1} />}
        {kind === 'bar'
          ? values.map((v, i) => v != null && v > 0 && (
              <path key={i} d={bar(i, v)} fill="currentColor" className={cn('text-accent', hover != null && hover !== i && 'opacity-60')} />
            ))
          : <path d={linePath(values)} fill="none" stroke="currentColor" className="text-accent" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
        {kind === 'line' && lastIdx >= 0 && hover == null && (
          <circle cx={cx(lastIdx)} cy={y(values[lastIdx]!)} r={4} fill="currentColor" stroke="var(--color-card, #fff)" strokeWidth={2} className="text-accent" />
        )}
        {kind === 'line' && hover != null && values[hover] != null && (
          <circle cx={cx(hover)} cy={y(values[hover]!)} r={4} fill="currentColor" stroke="var(--color-card, #fff)" strokeWidth={2} className="text-accent" />
        )}
        {reference && (
          <>
            <path d={refPath} fill="none" stroke="currentColor" className="text-ink-muted" strokeWidth={1.5} strokeDasharray="5 4" />
            {/* Labeled in the corner, clear of the bars and the line. */}
            <line x1={width - pad.r - refLabelW - 24} x2={width - pad.r - refLabelW - 6} y1={7} y2={7} stroke="currentColor" className="text-ink-muted" strokeWidth={1.5} strokeDasharray="5 4" />
            <text x={width - pad.r} y={10} textAnchor="end" className="fill-ink-muted text-[10px] font-medium">{reference.label}</text>
          </>
        )}
        {[0, Math.floor((n - 1) / 2), n - 1].filter((v, i, a) => a.indexOf(v) === i).map((i) => (
          <text key={i} x={cx(i)} y={height - 6} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'} className="fill-ink-subtle text-[10px]">{fmtShortDay(days[i])}</text>
        ))}
        {days.map((d, i) => (
          <rect key={d} x={pad.l + band * i} y={pad.t} width={band} height={plotH} fill="transparent" onMouseEnter={() => setHover(i)} onTouchStart={() => setHover(i)} />
        ))}
      </svg>
      {hover != null && (
        <div className="pointer-events-none absolute top-0 z-10 w-[150px] rounded-md border border-border bg-card px-2.5 py-1.5 text-xs shadow-md" style={{ left: tipLeft }}>
          <div className="font-medium text-ink">{fmtShortDay(days[hover])}</div>
          <div className="tabular-nums text-ink">{values[hover] == null ? 'No data' : format(values[hover]!)}</div>
          {reference && reference.values[hover] != null && (
            <div className="tabular-nums text-ink-muted">{reference.label}: {format(reference.values[hover]!)}</div>
          )}
        </div>
      )}
    </div>
  )
}

export type RankRow = { key: string; label: string; value: number | null; display: string; status: Status; sub?: string }

const BAR_TONE: Record<Status, string> = { ok: 'bg-ok', warn: 'bg-warn', danger: 'bg-danger', none: 'bg-ink-subtle' }

// Every site on one KPI, best first. Bars carry the status color and its word
// rides in the tooltip and the screen-reader text; the value sits at the tip.
export function RankChart({ rows, target, onPick }: { rows: RankRow[]; target?: { value: number; label: string }; onPick?: (key: string) => void }) {
  const shown = rows.filter((r) => r.value != null)
  const max = Math.max(1, ...shown.map((r) => r.value!), target?.value ?? 0) * 1.08
  return (
    <div className="relative">
      {target && (
        <div className="pointer-events-none absolute inset-y-0 left-[132px] right-14" aria-hidden>
          <div className="absolute inset-y-0 border-l border-dashed border-ink-muted" style={{ left: `${(target.value / max) * 100}%` }}>
            <span className="absolute -top-0.5 left-1 whitespace-nowrap text-[10px] font-medium text-ink-muted">{target.label}</span>
          </div>
        </div>
      )}
      <ul className="flex flex-col gap-1.5 pt-4">
        {shown.map((r) => (
          <li key={r.key}>
            <button
              type="button"
              onClick={() => onPick?.(r.key)}
              title={`${r.label}: ${r.display} (${STATUS_LABEL[r.status]})${r.sub ? `, ${r.sub}` : ''}`}
              className="group flex w-full items-center gap-2 rounded-md text-left hover:bg-content"
            >
              <span className="w-[124px] shrink-0 truncate pl-1 text-xs text-ink">{r.label}</span>
              <span className="relative h-4 flex-1">
                <span className={cn('absolute inset-y-0 left-0 rounded-r-[4px]', BAR_TONE[r.status])} style={{ width: `${Math.max(0.5, (r.value! / max) * 100)}%` }} />
              </span>
              <span className="w-12 shrink-0 text-right text-xs font-medium tabular-nums text-ink">{r.display}</span>
              <span className="sr-only">{STATUS_LABEL[r.status]}</span>
            </button>
          </li>
        ))}
      </ul>
      {rows.length > shown.length && (
        <p className="mt-3 text-xs text-ink-muted">No number for: {rows.filter((r) => r.value == null).map((r) => r.label).join(', ')}</p>
      )}
    </div>
  )
}
