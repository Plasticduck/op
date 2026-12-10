import type { PointerEvent as ReactPointerEvent, ReactNode, RefObject } from 'react'
import { cn } from '@/lib/utils'
import { drawSide, drawTop, isScenery, presetOf, toneOf } from './catalog'
import { placeLabels, type Label } from './labels'
import { toFeet } from './svgPoint'
import {
  boundsOf, CLEAR_HEIGHT_FT, inSideView, placeAt, relabelForSide, snap, type Bounds, type ConfigItem, type Layout,
} from './layout'

// The blank express tunnel template with the site's equipment on it: a title block, the
// top view and the side view, each with the template's dimension line and 5 ft ruler,
// and a footer. Both views are SVG in feet. The top view also has room around the tunnel
// for prep, the equipment room and the vacuums; the side view shows what stands in the
// tunnel, seen from the passenger side (driver's side pieces fainter, behind).

export type View = 'top' | 'side'

type Props = {
  layout: Layout
  editable: boolean
  selectedId: string | null
  onSelect: (id: string | null) => void
  showNames: boolean
  // A piece about to be placed (dragged from the palette, or picked and hovering).
  ghost: ConfigItem | null
  armed: boolean
  onArmedPoint: (view: View, x: number, y: number, click: boolean) => void
  onArmedLeave: () => void
  onChangeItem: (id: string, patch: Partial<ConfigItem>, record: boolean) => void
  onCheckpoint: () => void
  topRef: RefObject<SVGSVGElement | null>
  sideRef: RefObject<SVGSVGElement | null>
  site: string
  tunnel: string
  date: string | null
  zoom: number
  onZoom: (z: number) => void
}

const ZOOMS = [1, 1.5, 2] as const

const fmt = (n: number) => (Math.round(n * 10) / 10).toString()
const TEXT_HALO = 'stroke-card [paint-order:stroke]'

// Draw order: areas underneath, text on top.
const layer = (i: ConfigItem) => (i.kind === 'room' ? 0 : i.kind === 'label' ? 2 : 1)

export function TunnelSheet(p: Props) {
  const { layout, editable, selectedId, showNames, ghost, armed } = p
  const b = boundsOf(layout)
  const L = layout.length_ft
  const items = [...layout.items].sort((a, c) => layer(a) - layer(c))

  // ---- dragging ----------------------------------------------------------------------
  // One pattern for moving and resizing: follow the pointer in the view's feet, record one
  // undo step once it has really moved.
  const drag = (e: ReactPointerEvent<SVGElement>, svg: SVGSVGElement | null, onMove: (dx: number, dy: number, step: number, at: { x: number; y: number }) => void) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const start = toFeet(svg, e.clientX, e.clientY)
    if (!start) return
    let moved = false
    const move = (ev: PointerEvent) => {
      const at = toFeet(svg, ev.clientX, ev.clientY)
      if (!at) return
      const dx = at.x - start.x
      const dy = at.y - start.y
      if (!moved) {
        if (Math.hypot(dx, dy) < 0.3) return
        moved = true
        p.onCheckpoint()
      }
      onMove(dx, dy, ev.altKey ? 0.1 : 0.5, at)
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  const moveTo = (item: ConfigItem, x: number, y: number, bounds: Bounds) => {
    const at = placeAt(item, presetOf(item.preset).place, x, y, bounds)
    return at.side !== item.side ? { ...at, label: relabelForSide(item.label, at.side) } : at
  }

  const onItemDown = (view: View, item: ConfigItem) => (e: ReactPointerEvent<SVGGElement>) => {
    if (armed) return // the click places the picked piece instead
    p.onSelect(item.id)
    if (!editable) { e.stopPropagation(); return }
    const svg = view === 'top' ? p.topRef.current : p.sideRef.current
    const ox = item.x_ft
    const oy = item.y_ft
    drag(e, svg, (dx, dy, step) => {
      p.onChangeItem(item.id, moveTo(item, snap(ox + dx, step), view === 'top' ? snap(oy + dy, step) : oy, b), false)
    })
  }

  // Stretch along the tunnel (e/w) or across it (n/s), the opposite edge staying put.
  // Pieces hanging in the middle stretch both ways from the centerline.
  const onHandleDown = (item: ConfigItem, edge: 'e' | 'w' | 'n' | 's') => (e: ReactPointerEvent<SVGRectElement>) => {
    const place = presetOf(item.preset).place
    // By how far the pointer has moved, not where it is, so grabbing a handle off its
    // edge doesn't make the piece jump.
    drag(e, p.topRef.current, (dx, dy, step) => {
      if (edge === 'e' || edge === 'w') {
        const fixed = edge === 'e' ? item.x_ft - item.w_ft / 2 : item.x_ft + item.w_ft / 2
        const w = Math.max(0.5, snap(item.w_ft + (edge === 'e' ? dx : -dx), step))
        const x = edge === 'e' ? fixed + w / 2 : fixed - w / 2
        p.onChangeItem(item.id, { w_ft: w, ...moveTo({ ...item, w_ft: w }, x, item.y_ft, b) }, false)
      } else if (place === 'center') {
        const h = snap(item.h_ft + 2 * (edge === 's' ? dy : -dy), step)
        p.onChangeItem(item.id, { h_ft: Math.max(0.5, Math.min(b.half * 2, h)) }, false)
      } else {
        const fixed = edge === 's' ? item.y_ft - item.h_ft / 2 : item.y_ft + item.h_ft / 2
        const max = place === 'wall' ? b.half * 2 : 200
        const h = Math.max(0.5, Math.min(max, snap(item.h_ft + (edge === 's' ? dy : -dy), step)))
        const y = edge === 's' ? fixed + h / 2 : fixed - h / 2
        p.onChangeItem(item.id, moveTo({ ...item, h_ft: h }, item.x_ft, y, b), false)
      }
    })
  }

  const onBackground = (view: View) => (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return
    if (!armed) { p.onSelect(null); return }
    const at = toFeet(view === 'top' ? p.topRef.current : p.sideRef.current, e.clientX, e.clientY)
    if (at) p.onArmedPoint(view, at.x, at.y, true)
  }
  const onHover = (view: View) => (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!armed) return
    const at = toFeet(view === 'top' ? p.topRef.current : p.sideRef.current, e.clientX, e.clientY)
    if (at) p.onArmedPoint(view, at.x, at.y, false)
  }

  // ---- shared pieces of both views -------------------------------------------------------
  const ticks = (y: number) => {
    const every = L <= 80 ? 5 : 10
    const out: ReactNode[] = []
    for (let x = 0; x <= L + 0.001; x += 5) {
      const major = x % 25 === 0
      out.push(<line key={`t${x}`} x1={x} x2={x} y1={y} y2={y + (major ? 1.4 : 0.8)} className="stroke-ink-muted" strokeWidth={0.12} />)
      if (x % every === 0) out.push(<text key={`l${x}`} x={x} y={y + 2.9} textAnchor="middle" fontSize={1.3} className="fill-ink-subtle">{x}</text>)
    }
    if (L % 5) out.push(<line key="tend" x1={L} x2={L} y1={y} y2={y + 1.4} className="stroke-ink-muted" strokeWidth={0.12} />)
    return out
  }
  const dimension = (y: number, wallY: number) => (
    <g className="stroke-ink" strokeWidth={0.14}>
      <line x1={0} x2={0} y1={y - 1.6} y2={wallY} className="stroke-ink-subtle" strokeWidth={0.1} />
      <line x1={L} x2={L} y1={y - 1.6} y2={wallY} className="stroke-ink-subtle" strokeWidth={0.1} />
      <line x1={0.2} x2={L - 0.2} y1={y} y2={y} />
      <path d={`M 0 ${y} l 2 -0.6 l 0 1.2 Z M ${L} ${y} l -2 -0.6 l 0 1.2 Z`} className="fill-ink" />
      <text x={L / 2} y={y - 1.1} textAnchor="middle" fontSize={2.2} fontWeight={700} className="fill-ink stroke-none">{fmt(L)} FT</text>
    </g>
  )
  const grid = (y1: number, y2: number) => {
    const out: ReactNode[] = []
    for (let x = 5; x < L; x += 5) {
      out.push(<line key={x} x1={x} x2={x} y1={y1} y2={y2} className={x % 25 === 0 ? 'stroke-border-strong' : 'stroke-border'} strokeWidth={x % 25 === 0 ? 0.12 : 0.07} />)
    }
    return out
  }
  const title = (i: ConfigItem) => <title>{`${i.label || presetOf(i.preset).label} · ${fmt(i.x_ft)} ft from the entrance`}</title>

  // ---- top view ----------------------------------------------------------------------
  const topBox = { x: b.minX - 3, y: b.minY - 10, w: b.maxX - b.minX + 6, h: b.maxY - b.minY + 13 }
  const selected = layout.items.find((i) => i.id === selectedId) ?? null

  const labels = placeLabels(items, b.half, showNames, selectedId)
  const LABEL_CLASS: Record<Label['tone'], string> = {
    text: 'fill-ink-muted',
    room: 'fill-ink-muted',
    name: cn('fill-ink', TEXT_HALO),
    picked: cn('fill-accent', TEXT_HALO),
  }
  const nameOf = (l: Label) => (
    <text
      key={l.id}
      {...(l.vertical ? { transform: `translate(${l.x} ${l.y}) rotate(-90)` } : { x: l.x, y: l.y })}
      textAnchor={l.anchor}
      dominantBaseline={l.baseline}
      fontSize={l.size}
      fontWeight={l.tone === 'text' || l.tone === 'room' ? 700 : l.tone === 'picked' ? 600 : 400}
      letterSpacing={l.tone === 'text' ? 0.15 : l.tone === 'room' ? 0.08 : undefined}
      strokeWidth={l.tone === 'name' || l.tone === 'picked' ? 0.4 : undefined}
      className={cn('pointer-events-none', LABEL_CLASS[l.tone])}
    >
      {l.text}
    </text>
  )

  const topItem = (i: ConfigItem, ghostly = false) => {
    const pr = presetOf(i.preset)
    const sel = i.id === selectedId
    return (
      <g
        key={ghostly ? 'ghost' : i.id}
        transform={`translate(${i.x_ft} ${i.y_ft})`}
        className={cn(toneOf(pr.group), ghostly ? 'pointer-events-none opacity-60' : editable && !armed ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer')}
        style={editable ? { touchAction: 'none' } : undefined}
        onPointerDown={ghostly ? undefined : onItemDown('top', i)}
      >
        {!ghostly && title(i)}
        {/* Thin pieces (eyes, arches) are easier to grab with some room around them. */}
        <rect x={-Math.max(i.w_ft, 1.6) / 2} y={-Math.max(i.h_ft, 1.6) / 2} width={Math.max(i.w_ft, 1.6)} height={Math.max(i.h_ft, 1.6)} className="fill-transparent stroke-none" />
        {i.kind === 'label' ? <rect x={-i.w_ft / 2} y={-i.h_ft / 2} width={i.w_ft} height={i.h_ft} rx={0.4} className={sel || ghostly ? 'fill-accent/5 stroke-accent' : 'fill-transparent stroke-none'} strokeWidth={0.12} strokeDasharray="0.5 0.4" /> : drawTop(i)}
        {sel && <rect x={-i.w_ft / 2 - 0.5} y={-i.h_ft / 2 - 0.5} width={i.w_ft + 1} height={i.h_ft + 1} rx={0.5} className="fill-none stroke-accent" strokeWidth={0.22} strokeDasharray="0.7 0.45" />}
      </g>
    )
  }

  const handles = (i: ConfigItem) => {
    const place = presetOf(i.preset).place
    const hs: Array<{ edge: 'e' | 'w' | 'n' | 's'; x: number; y: number; cursor: string }> = [
      { edge: 'w', x: i.x_ft - i.w_ft / 2 - 0.5, y: i.y_ft, cursor: 'cursor-ew-resize' },
      { edge: 'e', x: i.x_ft + i.w_ft / 2 + 0.5, y: i.y_ft, cursor: 'cursor-ew-resize' },
    ]
    if (place !== 'across') {
      hs.push({ edge: 'n', x: i.x_ft, y: i.y_ft - i.h_ft / 2 - 0.5, cursor: 'cursor-ns-resize' })
      hs.push({ edge: 's', x: i.x_ft, y: i.y_ft + i.h_ft / 2 + 0.5, cursor: 'cursor-ns-resize' })
    }
    return hs.map((h) => {
      const across = h.edge === 'e' || h.edge === 'w'
      return (
        <rect
          key={h.edge}
          x={h.x - (across ? 0.45 : 1)}
          y={h.y - (across ? 1 : 0.45)}
          width={across ? 0.9 : 2}
          height={across ? 2 : 0.9}
          rx={0.25}
          className={cn('fill-card stroke-accent', h.cursor)}
          strokeWidth={0.18}
          style={{ touchAction: 'none' }}
          onPointerDown={onHandleDown(i, h.edge)}
        >
          <title>Drag to resize</title>
        </rect>
      )
    })
  }

  // ---- side view ---------------------------------------------------------------------
  const H = CLEAR_HEIGHT_FT
  const sideBox = { x: topBox.x, y: -H - 8, w: topBox.w, h: H + 12 }
  const depth = (i: ConfigItem) => (i.side === 'ds' ? 0 : i.side === 'ps' ? 2 : 1)
  const sideItems = layout.items.filter((i) => inSideView(i, b.half)).sort((a, c) => depth(a) - depth(c))
  const sideItem = (i: ConfigItem, ghostly = false) => {
    const pr = presetOf(i.preset)
    if (isScenery(pr) || !pr.side) return null
    const sel = i.id === selectedId
    const z = Math.max(0.3, i.z_ft)
    return (
      <g
        key={ghostly ? 'ghost' : i.id}
        transform={`translate(${i.x_ft} 0)`}
        className={cn(toneOf(pr.group), i.side === 'ds' && 'opacity-45', ghostly ? 'pointer-events-none opacity-60' : editable && !armed ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer')}
        style={editable ? { touchAction: 'none' } : undefined}
        onPointerDown={ghostly ? undefined : onItemDown('side', i)}
      >
        {!ghostly && title(i)}
        <rect x={-Math.max(i.w_ft, 1.6) / 2} y={-z} width={Math.max(i.w_ft, 1.6)} height={z} className="fill-transparent stroke-none" />
        {drawSide(i)}
        {sel && <rect x={-i.w_ft / 2 - 0.5} y={-z - 0.5} width={i.w_ft + 1} height={z + 0.7} rx={0.4} className="fill-none stroke-accent" strokeWidth={0.22} strokeDasharray="0.7 0.45" />}
      </g>
    )
  }

  const empty = layout.items.length === 0

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3">
        <div>
          <div className="text-base font-bold tracking-wide text-ink">EXPRESS CAR WASH <span className="px-1 text-ink-subtle">|</span> TUNNEL TEMPLATE</div>
          <div className="mt-0.5 text-[11px] uppercase tracking-wide text-ink-muted">{fmt(L)} FT <span className="px-1">|</span> {p.site} <span className="px-1">|</span> {p.tunnel}</div>
        </div>
        <div className="flex items-center rounded-lg border border-border bg-content p-0.5 text-xs" role="group" aria-label="Zoom">
          {ZOOMS.map((z) => (
            <button
              key={z}
              type="button"
              aria-pressed={p.zoom === z}
              onClick={() => p.onZoom(z)}
              className={cn('h-7 rounded-md px-2.5 font-medium', p.zoom === z ? 'bg-card text-ink shadow-sm' : 'text-ink-muted hover:text-ink')}
            >
              {z === 1 ? 'Fit' : `${z * 100}%`}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto">
        <div className="min-w-[820px] px-3 pb-2" style={{ width: `${p.zoom * 100}%` }}>
          <div className="px-2 pt-4 text-xs font-bold uppercase tracking-wider text-ink">Top view</div>
          <svg
            ref={p.topRef}
            viewBox={`${topBox.x} ${topBox.y} ${topBox.w} ${topBox.h}`}
            className={cn('block w-full select-none', armed && 'cursor-crosshair')}
            onPointerDown={onBackground('top')}
            onPointerMove={onHover('top')}
            onPointerLeave={p.onArmedLeave}
            role="img"
            aria-label={`Top view of ${p.tunnel}`}
          >
            <rect x={b.minX} y={b.minY} width={b.maxX - b.minX} height={b.maxY - b.minY} rx={1} className="fill-content stroke-border" strokeWidth={0.18} strokeDasharray="1 0.8" />
            <text x={b.minX + 1.4} y={b.minY + 2.4} fontSize={1.3} fontWeight={600} letterSpacing={0.1} className="fill-ink-subtle">DRIVER SIDE</text>
            <text x={b.minX + 1.4} y={b.maxY - 1.4} fontSize={1.3} fontWeight={600} letterSpacing={0.1} className="fill-ink-subtle">PASSENGER SIDE</text>
            <g className="fill-none stroke-ink-subtle" strokeWidth={0.25}>
              <path d={`M ${b.minX + 2} 3 l 6 0 m -1.5 -1.2 l 1.5 1.2 l -1.5 1.2`} />
            </g>
            <text x={b.minX + 2} y={5.6} fontSize={1.2} className="fill-ink-subtle">Cars enter</text>

            <rect x={0} y={-b.half} width={L} height={b.half * 2} className="fill-card stroke-ink" strokeWidth={0.32} />
            {grid(-b.half, b.half)}
            <line x1={0} x2={L} y1={0} y2={0} className="stroke-border-strong" strokeWidth={0.1} strokeDasharray="1 0.8" />
            {dimension(b.minY - 5, -b.half)}
            {ticks(b.half)}

            {items.map((i) => topItem(i))}
            {labels.map(nameOf)}
            {ghost && topItem(ghost, true)}
            {selected && editable && !armed && handles(selected)}

            {empty && !ghost && (
              <text x={L / 2} y={0} textAnchor="middle" dominantBaseline="central" fontSize={2} className="pointer-events-none fill-ink-subtle">
                {editable ? 'Drag equipment here' : 'Nothing on this tunnel yet'}
              </text>
            )}
          </svg>

          <div className="px-2 pt-4 text-xs font-bold uppercase tracking-wider text-ink">Side view</div>
          <svg
            ref={p.sideRef}
            viewBox={`${sideBox.x} ${sideBox.y} ${sideBox.w} ${sideBox.h}`}
            className={cn('block w-full select-none', armed && 'cursor-crosshair')}
            onPointerDown={onBackground('side')}
            onPointerMove={onHover('side')}
            onPointerLeave={p.onArmedLeave}
            role="img"
            aria-label={`Side view of ${p.tunnel}`}
          >
            <rect x={b.minX} y={0} width={b.maxX - b.minX} height={1.2} className="fill-content" />
            <line x1={b.minX} x2={b.maxX} y1={0} y2={0} className="stroke-ink-muted" strokeWidth={0.18} />
            <rect x={0} y={-H} width={L} height={H} className="fill-card stroke-ink" strokeWidth={0.32} />
            {grid(-H, 0)}
            {dimension(-H - 4.5, -H)}
            {ticks(0)}
            {sideItems.map((i) => sideItem(i))}
            {ghost && inSideView(ghost, b.half) && sideItem(ghost, true)}
          </svg>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-x-6 gap-y-1 border-t border-border px-5 py-3 text-[10px] uppercase tracking-wide text-ink-muted sm:grid-cols-[1fr_auto_auto_auto]">
        <div><span className="font-semibold text-ink">Project / location:</span> {p.site}</div>
        <div><span className="font-semibold text-ink">Date:</span> {p.date ?? 'Not saved yet'}</div>
        <div><span className="font-semibold text-ink">Grid:</span> 5 ft</div>
        <div><span className="font-semibold text-ink">Sheet:</span> 1 of 1</div>
      </div>
    </div>
  )
}
