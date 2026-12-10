import type { TunnelSide } from '@/lib/queries/miTunnel'

// A site's tunnel layout on the blank express tunnel template. Feet throughout, in the
// frame the Maintenance Inventory tunnel drawings use (lib/queries/miTunnel.ts): x along
// the tunnel from the entrance, y across it from the centerline (driver's side negative,
// drawn on top), x/y the center, w along x, h across. z is the height the side view draws.

export type ConfigItem = {
  id: string
  // Which palette entry it came from (catalog.tsx PRESETS).
  preset: string
  // The Maintenance Inventory shape kind it becomes (inventory/tunnel/shapes.tsx), or a
  // kind of this page's own where that drawing has none yet.
  kind: string
  label: string
  x_ft: number
  y_ft: number
  w_ft: number
  h_ft: number
  z_ft: number
  side: TunnelSide
}

export type Layout = { length_ft: number; width_ft: number; items: ConfigItem[] }

// Where a piece may stand. across: spans the tunnel wall to wall (arches, dryers, eyes).
// center: hangs over the middle (top brushes, curtains). wall: inside the tunnel on one
// side, which side set by where it's dropped. free: anywhere, the equipment room and
// vacuums included.
export type Place = 'across' | 'center' | 'wall' | 'free'

export const DEFAULT_LENGTH = 150
export const DEFAULT_WIDTH = 16
export const MIN_LENGTH = 40
export const MAX_LENGTH = 400
export const MAX_ITEMS = 400
// The template leaves width and clear height unspecified; the side view draws this.
export const CLEAR_HEIGHT_FT = 16
// Room on the sheet around the tunnel: before the entrance (prep, pay stations), after
// the exit, and beside it. The passenger side gets more, since the standard layout puts
// the equipment room and vacuums there.
export const APRON_FT = 20
export const OUTSIDE_DS_FT = 20
export const OUTSIDE_PS_FT = 34

export type Bounds = { minX: number; maxX: number; minY: number; maxY: number; half: number }

export function boundsOf(layout: Pick<Layout, 'length_ft' | 'width_ft'>): Bounds {
  const half = layout.width_ft / 2
  return { minX: -APRON_FT, maxX: layout.length_ft + APRON_FT, minY: -half - OUTSIDE_DS_FT, maxY: half + OUTSIDE_PS_FT, half }
}

export const snap = (v: number, step = 0.5) => Math.round(v / step) * step
export const clamp = (v: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)))
// Only float noise: centers sit on quarter feet when a length ends in a half.
const tidy = (v: number) => Math.round(v * 100) / 100

// Where a piece ends up when moved to (x, y): kept on the sheet, and held to its place.
export function placeAt(
  item: Pick<ConfigItem, 'w_ft' | 'h_ft' | 'side'>,
  place: Place,
  x: number,
  y: number,
  b: Bounds,
): Pick<ConfigItem, 'x_ft' | 'y_ft' | 'h_ft' | 'side'> {
  const nx = tidy(clamp(x, b.minX + item.w_ft / 2, b.maxX - item.w_ft / 2))
  if (place === 'across') return { x_ft: nx, y_ft: 0, h_ft: b.half * 2, side: 'both' }
  if (place === 'center') return { x_ft: nx, y_ft: 0, h_ft: item.h_ft, side: 'center' }
  if (place === 'wall') {
    const lim = b.half - item.h_ft / 2
    const ny = tidy(clamp(y, -lim, lim))
    const side: TunnelSide = ny < 0 ? 'ds' : ny > 0 ? 'ps' : item.side === 'ps' ? 'ps' : 'ds'
    return { x_ft: nx, y_ft: ny, h_ft: item.h_ft, side }
  }
  return { x_ft: nx, y_ft: tidy(clamp(y, b.minY + item.h_ft / 2, b.maxY - item.h_ft / 2)), h_ft: item.h_ft, side: 'outside' }
}

// "Wrap DS" on the passenger side reads "Wrap PS". Names someone typed are left alone.
export function relabelForSide(label: string, side: TunnelSide): string {
  const m = /^(.*) (DS|PS)( \d+)?$/.exec(label)
  if (!m || (side !== 'ds' && side !== 'ps')) return label
  return `${m[1]} ${side.toUpperCase()}${m[3] ?? ''}`
}

// The next free name for a piece: "Top brush", then "Top brush 2", "Top brush 3".
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function nextLabel(base: string, items: ReadonlyArray<Pick<ConfigItem, 'label'>>): string {
  let max = 0
  const re = new RegExp('^' + escapeRe(base) + '(?: (\\d+))?$')
  for (const i of items) {
    const m = re.exec(i.label)
    if (m) max = Math.max(max, m[1] ? Number(m[1]) : 1)
  }
  return max ? `${base} ${max + 1}` : base
}

// Whether the side view draws it: anything standing in the tunnel's footprint across,
// before the entrance and after the exit too. The equipment room and vacuums beside it aren't.
export function inSideView(item: Pick<ConfigItem, 'y_ft' | 'h_ft' | 'kind'>, half: number): boolean {
  if (item.kind === 'room' || item.kind === 'label') return false
  return Math.abs(item.y_ft) - item.h_ft / 2 < half
}

const SIDES: ReadonlySet<string> = new Set(['ds', 'ps', 'center', 'both', 'outside'])
const num = (v: unknown, lo: number, hi: number, dflt: number) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt
}

// Items as saved, made safe to draw: anything malformed is dropped, numbers kept in range.
export function cleanItems(raw: unknown): ConfigItem[] {
  if (!Array.isArray(raw)) return []
  const out: ConfigItem[] = []
  const seen = new Set<string>()
  for (const r of raw.slice(0, MAX_ITEMS)) {
    if (!r || typeof r !== 'object') continue
    const o = r as Record<string, unknown>
    const id = typeof o.id === 'string' && o.id && !seen.has(o.id) ? o.id : crypto.randomUUID()
    seen.add(id)
    out.push({
      id,
      preset: typeof o.preset === 'string' ? o.preset : 'equipment',
      kind: typeof o.kind === 'string' ? o.kind : 'equipment',
      label: typeof o.label === 'string' ? o.label.slice(0, 80) : '',
      x_ft: num(o.x_ft, -1000, 1000, 0),
      y_ft: num(o.y_ft, -1000, 1000, 0),
      w_ft: num(o.w_ft, 0.2, MAX_LENGTH, 4),
      h_ft: num(o.h_ft, 0.2, 200, 4),
      z_ft: num(o.z_ft, 0, 40, 4),
      side: typeof o.side === 'string' && SIDES.has(o.side) ? (o.side as TunnelSide) : 'outside',
    })
  }
  return out
}

export const sideName = (side: TunnelSide) =>
  side === 'ds' ? 'Driver side' : side === 'ps' ? 'Passenger side' : side === 'both' ? 'Wall to wall' : side === 'center' ? 'Center' : 'Outside the tunnel'
