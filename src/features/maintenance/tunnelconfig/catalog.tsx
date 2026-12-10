/* eslint-disable react-refresh/only-export-components -- a registry of drawings, not a component module */
import type { ReactNode } from 'react'
import type { TunnelSide } from '@/lib/queries/miTunnel'
import { SHAPES } from '@/features/maintenance/inventory/tunnel/shapes'
import { boundsOf, nextLabel, placeAt, type ConfigItem, type Layout, type Place } from './layout'

// The equipment a site can drag onto its tunnel, from the express tunnel rendering: prep
// and pay, the entrance, brushes, arches, dryers, the equipment room and the vacuums.
// Each piece is drawn twice, in feet around its own center: from above (w along the
// tunnel, h across), reusing the Maintenance Inventory drawing of its kind where there is
// one, and from the side (w along, z up from the floor at y = 0), which is also its icon
// in the palette. Color comes from its group, so the drawings work in light and dark.

export type GroupId = 'prep' | 'entrance' | 'brushes' | 'arches' | 'dryers' | 'room' | 'vacuums' | 'other'
type Draw = (w: number, h: number, side: TunnelSide) => ReactNode
type Profile = (w: number, z: number) => ReactNode

export type Preset = {
  id: string
  label: string
  group: GroupId
  kind: string
  place: Place
  w: number
  h: number
  z: number
  side: Profile | null
  top?: Draw
  hint?: string
}

export const GROUPS: Array<{ id: GroupId; label: string; tone: string }> = [
  { id: 'prep', label: 'Prep and pay', tone: 'fill-warn-soft stroke-warn' },
  { id: 'entrance', label: 'Entrance and conveyor', tone: 'fill-card stroke-ink-muted' },
  { id: 'brushes', label: 'Brushes', tone: 'fill-accent-soft stroke-accent' },
  { id: 'arches', label: 'Arches and applicators', tone: 'fill-ok-soft stroke-ok' },
  { id: 'dryers', label: 'Dryers and exit', tone: 'fill-border stroke-ink' },
  { id: 'room', label: 'Equipment room', tone: 'fill-content stroke-ink' },
  { id: 'vacuums', label: 'Vacuums', tone: 'fill-content stroke-ink-muted' },
  { id: 'other', label: 'Areas and labels', tone: 'fill-content stroke-border-strong' },
]
export const toneOf = (group: GroupId) => GROUPS.find((g) => g.id === group)?.tone ?? GROUPS[1].tone

const SW = 0.18 // stroke width in feet, as the Maintenance Inventory drawings use
const along = (n: number, len: number) => Array.from({ length: n }, (_, k) => -len / 2 + (len / n) * (k + 0.5))
const box = (x: number, y: number, w: number, h: number, r = 0.2, dash?: string) => (
  <rect x={x} y={y} width={Math.max(0.05, w)} height={Math.max(0.05, h)} rx={r} strokeWidth={SW} strokeDasharray={dash} />
)
const line = (x1: number, y1: number, x2: number, y2: number, k = 1) => (
  <line x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={SW * k} fill="none" />
)

// ---- from the side ---------------------------------------------------------------------

// An arch seen from the side: its near leg, the header across the top, nozzles down the leg.
const gantry: Profile = (w, z) => {
  const leg = Math.min(w, 1.1)
  return (
    <>
      {box(-leg / 2, -z, leg, z, 0.15)}
      {box(-w / 2 - 0.4, -z, w + 0.8, 0.9, 0.15)}
      {along(Math.max(2, Math.floor((z - 2) / 1.6)), z - 2.4).map((y, k) => (
        <circle key={k} cx={leg / 2 + 0.35} cy={y - z / 2 - 0.4} r={0.22} strokeWidth={SW} />
      ))}
    </>
  )
}
const blasterSide: Profile = (w, z) => (
  <>
    {box(-w / 2, -z, 0.9, z, 0.15)}
    {box(w / 2 - 0.9, -z, 0.9, z, 0.15)}
    {box(-w / 2, -z, w, 0.9, 0.15)}
    {along(Math.max(2, Math.floor((z - 2) / 1.8)), z - 2.4).map((y, k) => (
      <path key={k} d={`M ${-w / 2 + 0.9} ${y - z / 2 - 0.4} l ${w * 0.35} 0.35 l ${-w * 0.35} 0.35 Z`} strokeWidth={SW} />
    ))}
  </>
)
const eyes: Profile = (_w, z) => (
  <>
    {box(-0.25, -z, 0.5, z, 0.1)}
    {box(-0.45, -2.6, 0.9, 0.9, 0.15)}
    {box(-0.45, -z + 0.3, 0.9, 0.9, 0.15)}
  </>
)
const brush: Profile = (w, z) => {
  const bw = w * 0.8
  return (
    <>
      {box(-0.2, -z, 0.4, 1, 0.1)}
      {box(-bw / 2, -z + 0.9, bw, z - 1.3, bw * 0.3)}
      {along(Math.max(3, Math.floor((z - 1.3) / 0.9)), z - 2).map((y, k) => (
        <g key={k}>{line(-bw / 2 + 0.3, y - z / 2 - 0.25, bw / 2 - 0.3, y - z / 2 - 0.25, 0.8)}</g>
      ))}
    </>
  )
}
const lowBrush: Profile = (w, z) => (
  <>
    {box(-w / 2, -z, w, z - 0.2, Math.min(z, w) * 0.35)}
    {along(Math.max(3, Math.floor(w / 0.8)), w - 0.8).map((x, k) => <g key={k}>{line(x, -z + 0.35, x, -0.55, 0.8)}</g>)}
  </>
)
// A top brush hangs across the tunnel: from the side, the end of its drum on its arms.
const topBrush: Profile = (w, z) => {
  const r = Math.max(0.8, w / 2)
  const cy = -Math.max(r + 1.5, z * 0.42)
  return (
    <>
      {box(-w / 2 - 0.6, -z, w + 1.2, 0.8, 0.15)}
      {line(-0.5, -z + 0.8, 0, cy, 1.4)}
      {line(0.5, -z + 0.8, 0, cy, 1.4)}
      <circle cx={0} cy={cy} r={r} strokeWidth={SW} />
      <circle cx={0} cy={cy} r={r * 0.4} strokeWidth={SW} fill="none" />
    </>
  )
}
const curtain: Profile = (w, z) => (
  <>
    {box(-w / 2 - 0.3, -z, w + 0.6, 0.8, 0.15)}
    {along(Math.max(4, Math.floor(w / 0.35)), w - 0.3).map((x, k) => <g key={k}>{line(x, -z + 0.8, x, -Math.min(2.5, z * 0.25), 0.7)}</g>)}
  </>
)
const low: Profile = (w, z) => box(-w / 2, -z, w, z, 0.15)
const roller: Profile = (w, z) => (
  <>
    {box(-w / 2, -z, w, z, 0.15)}
    {[-1, 0, 1].map((k) => <circle key={k} cx={k * w * 0.28} cy={-z / 2} r={Math.min(z, w) * 0.3} strokeWidth={SW} />)}
  </>
)
const dryer: Profile = (w, z) => {
  const leg = Math.min(w, 1)
  return (
    <>
      {box(-leg / 2, -z, leg, z, 0.15)}
      {box(-w / 2 - 0.3, -z, w + 0.6, 0.8, 0.15)}
      <circle cx={0} cy={-z + 2.4} r={1.3} strokeWidth={SW} />
      <path d={`M ${-0.6} ${-z + 3.5} L ${-1.4} ${-z + 6} L ${1.4} ${-z + 6} L ${0.6} ${-z + 3.5} Z`} strokeWidth={SW} />
    </>
  )
}
const kiosk: Profile = (w, z) => (
  <>
    {box(-w * 0.22, -z * 0.62, w * 0.44, z * 0.62, 0.1)}
    {box(-w / 2, -z, w, z * 0.42, 0.3)}
    {box(-w * 0.3, -z * 0.92, w * 0.6, z * 0.18, 0.1)}
  </>
)
const gate: Profile = (_w, z) => (
  <>
    {box(-0.6, -z, 1.2, z, 0.15)}
    {box(0.6, -z + 0.6, 4, 0.4, 0.2)}
  </>
)
const tank: Profile = (w, z) => (
  <>
    {box(-w / 2, -z, w, z, Math.min(w / 2, z / 5))}
    {line(-w / 2, -z * 0.82, w / 2, -z * 0.82, 0.7)}
  </>
)
const drum: Profile = (w, z) => (
  <>
    {box(-w / 2, -z, w, z, 0.2)}
    {line(-w / 2, -z * 0.66, w / 2, -z * 0.66, 0.7)}
    {line(-w / 2, -z * 0.33, w / 2, -z * 0.33, 0.7)}
  </>
)
const cart: Profile = (w, z) => (
  <>
    {box(-w / 2, -1.1, w, 0.5, 0.1)}
    <circle cx={-w / 2 + 0.6} cy={-0.4} r={0.4} strokeWidth={SW} />
    <circle cx={w / 2 - 0.6} cy={-0.4} r={0.4} strokeWidth={SW} />
    {box(-w * 0.3, -z, w * 0.6, z - 1.1, 0.3)}
  </>
)
const compressor: Profile = (w, z) => (
  <>
    {line(-w / 2 + 0.6, 0, -w / 2 + 0.6, -0.6)}
    {line(w / 2 - 0.6, 0, w / 2 - 0.6, -0.6)}
    {box(-w / 2, -z * 0.62, w, z * 0.62 - 0.6, z * 0.25)}
    {box(-w * 0.3, -z, w * 0.32, z * 0.38, 0.2)}
    <circle cx={w * 0.22} cy={-z * 0.8} r={z * 0.17} strokeWidth={SW} />
  </>
)
const rack: Profile = (w, z) => (
  <>
    {box(-w / 2, -z, w, z, 0.1, '0.5 0.3')}
    {[0.25, 0.45, 0.65].map((f) => <g key={f}>{box(-w / 2 + 0.3, -z * (1 - f) - 0.35, w - 0.6, 0.7, 0.35)}</g>)}
    {box(-w / 2 + 0.4, -z * 0.18, w * 0.3, z * 0.18, 0.1)}
  </>
)
const panel: Profile = (w, z) => (
  <>
    {box(-w / 2, -z, w, z - 1.2, 0.1)}
    {along(Math.max(3, Math.floor(w / 0.7)), w - 0.8).map((x, k) => <g key={k}>{box(x - 0.15, -z + 0.6, 0.3, z * 0.45, 0.1)}</g>)}
  </>
)
const pumps: Profile = (w, z) => (
  <>
    {box(-w / 2, -0.5, w, 0.5, 0.05)}
    {box(-w / 2 + 0.3, -z, w * 0.38, z - 0.5, 0.4)}
    {box(w * 0.04, -z * 0.85, w * 0.38, z * 0.85 - 0.5, 0.4)}
  </>
)
const turbine: Profile = (w, z) => (
  <>
    {box(-w / 2, -z * 0.55, w, z * 0.55, 0.2)}
    {box(-w * 0.2, -z, w * 0.4, z * 0.45, w * 0.15)}
  </>
)
const vacStation: Profile = (w, z) => (
  <>
    {box(-0.25, -z, 0.5, z, 0.1)}
    <path d={`M ${-w / 2} ${-z + 1.2} Q 0 ${-z - 0.8} ${w / 2} ${-z + 1.2}`} strokeWidth={SW * 2} fill="none" />
    <path d={`M ${-w / 2 + 0.3} ${-z + 1.3} q ${-0.4} ${z * 0.4} ${0.6} ${z * 0.55}`} strokeWidth={SW} fill="none" />
    <path d={`M ${w / 2 - 0.3} ${-z + 1.3} q ${0.4} ${z * 0.4} ${-0.6} ${z * 0.55}`} strokeWidth={SW} fill="none" />
  </>
)
const plain: Profile = (w, z) => box(-w / 2, -z, w, z, 0.3)

// ---- from above (where the Maintenance Inventory drawing has nothing for it) -----------

const correlator: Draw = (w, h) => (
  <>
    {box(-w / 2, -h / 2, w, h, 0.2)}
    {along(Math.max(3, Math.floor(w / 1.2)), w - 0.8).map((x, k) => <g key={k}>{line(x - 0.5, h / 2 - 0.3, x + 0.5, -h / 2 + 0.3)}</g>)}
  </>
)
const wheelBlaster: Draw = (w, h) => (
  <>
    {box(-w / 2, -h / 2, w, h, 0.3)}
    {along(3, w - 1).map((x, k) => <circle key={k} cx={x} cy={0} r={Math.min(h, 1) * 0.3} strokeWidth={SW} />)}
  </>
)
const mitter: Draw = (w, h) => (
  <>
    {box(-w / 2, -h / 2, w, h, 0.3, '0.5 0.3')}
    {along(Math.max(4, Math.floor(w / 0.5)), w - 0.4).map((x, k) => <g key={k}>{line(x, -h / 2 + 0.4, x, h / 2 - 0.4, 0.8)}</g>)}
  </>
)
const dryerTop: Draw = (w, h) => (
  <>
    {box(-w / 2, -h / 2, w, h, 0.4, '0.8 0.5')}
    {[-h / 2 + 2.2, 0, h / 2 - 2.2].map((y, k) => (
      <g key={k}>
        <circle cx={0} cy={y} r={Math.min(1.5, w / 2 - 0.2)} strokeWidth={SW} />
        {line(-0.9, y, 0.9, y, 0.8)}
        {line(0, y - 0.9, 0, y + 0.9, 0.8)}
      </g>
    ))}
  </>
)
const rockerTop: Draw = (w, h) => (
  <>
    {box(-w / 2, -h / 2, w, h, h / 2)}
    {along(5, w - h * 0.6).map((x, k) => <g key={k}>{line(x, -h * 0.3, x, h * 0.3, 0.8)}</g>)}
  </>
)
const round: Draw = (w, h) => (
  <>
    <circle cx={0} cy={0} r={Math.min(w, h) / 2} strokeWidth={SW} />
    <circle cx={0} cy={0} r={Math.min(w, h) * 0.18} strokeWidth={SW} fill="none" />
  </>
)
const kioskTop: Draw = (w, h) => (
  <>
    {box(-w / 2, -h / 2, w, h, 0.4)}
    {box(-w * 0.3, -h / 2 + 0.3, w * 0.6, h * 0.3, 0.1)}
  </>
)
const gateTop: Draw = (w, h) => (
  <>
    <circle cx={0} cy={-h / 2 + 0.6} r={0.6} strokeWidth={SW} />
    {box(-w * 0.2, -h / 2 + 1.1, w * 0.4, h - 1.3, 0.1)}
  </>
)
const compressorTop: Draw = (w, h) => (
  <>
    {box(-w / 2, -h / 2, w, h, h / 2)}
    <circle cx={w * 0.2} cy={0} r={h * 0.3} strokeWidth={SW} />
  </>
)
const rackTop: Draw = (w, h) => (
  <>
    {box(-w / 2, -h / 2, w, h, 0.2)}
    {[-0.25, 0, 0.25].map((f) => <g key={f}>{line(-w / 2 + 0.3, f * h, w / 2 - 0.3, f * h, 2)}</g>)}
  </>
)
const pumpsTop: Draw = (w, h) => (
  <>
    {box(-w / 2, -h / 2, w, h, 0.3)}
    <circle cx={-w * 0.22} cy={0} r={Math.min(w, h) * 0.26} strokeWidth={SW} />
    <circle cx={w * 0.22} cy={0} r={Math.min(w, h) * 0.26} strokeWidth={SW} />
  </>
)
const vacStationTop: Draw = (w, h) => (
  <>
    <circle cx={0} cy={0} r={Math.min(w, h) / 2} strokeWidth={SW} strokeDasharray="0.5 0.3" />
    <circle cx={0} cy={0} r={0.4} strokeWidth={SW} />
  </>
)
const plainTop: Draw = (w, h) => box(-w / 2, -h / 2, w, h, 0.5)

// ---- the palette -----------------------------------------------------------------------

const P = (id: string, label: string, group: GroupId, kind: string, place: Place, w: number, h: number, z: number, side: Profile | null, extra: Partial<Preset> = {}): Preset =>
  ({ id, label, group, kind, place, w, h, z, side, ...extra })

export const PRESETS: Preset[] = [
  P('pay_station', 'Pay station', 'prep', 'pay_station', 'free', 3, 2.5, 6, kiosk, { top: kioskTop }),
  P('gate_arm', 'Gate arm', 'prep', 'gate_arm', 'free', 1.2, 10, 4, gate, { top: gateTop }),
  P('bug_prep', 'Bug prep unit', 'prep', 'prep_unit', 'free', 5, 3.5, 5, cart),
  P('prep_guns', 'Prep gun station', 'prep', 'prep_unit', 'free', 4, 3, 6, kiosk),

  P('correlator', 'Correlator', 'entrance', 'correlator', 'wall', 14, 4, 0.6, low, { top: correlator, hint: 'Tire guide rails onto the conveyor' }),
  P('conveyor', 'Conveyor', 'entrance', 'conveyor', 'wall', 130, 1.6, 0.8, low),
  P('roller_up', 'Roller up', 'entrance', 'roller_up', 'wall', 6, 3, 1, roller, { hint: 'Entrance roller' }),
  P('photo_eyes', 'Photo eyes', 'entrance', 'photo_eye', 'across', 1, 16, 5, eyes),
  P('truck_sensor', 'Truck bed sensor', 'entrance', 'sensor', 'across', 1, 16, 7, eyes),
  P('wheel_blaster', 'Wheel blaster', 'entrance', 'wheel_blaster', 'wall', 6, 1.6, 1.5, low, { top: wheelBlaster, hint: 'Low wheel and tire cleaner' }),

  P('wrap', 'Wrap', 'brushes', 'wrap', 'wall', 5, 5, 8, brush),
  P('side_brush', 'Side brush', 'brushes', 'side_brush', 'wall', 4, 4, 7, brush),
  P('rocker_brush', 'Rocker brush', 'brushes', 'side_brush', 'wall', 5, 2.5, 2.5, lowBrush, { top: rockerTop, hint: 'Low side brush' }),
  P('wheel_brush', 'Wheel brush', 'brushes', 'wheel_brush', 'wall', 4, 2.2, 2, lowBrush),
  P('top_brush', 'Top brush', 'brushes', 'top_brush', 'center', 3.5, 13, 13, topBrush),
  P('mitter', 'Mitter curtain', 'brushes', 'mitter', 'center', 4, 13, 12, curtain, { top: mitter }),
  P('short_brush', 'Short brush', 'brushes', 'short_brush', 'center', 2.5, 9, 12, topBrush),

  P('presoak_arch', 'Presoak arch', 'arches', 'arch', 'across', 1.5, 16, 12, gantry),
  P('hp_arch', 'High pressure arch', 'arches', 'blaster', 'across', 3, 16, 12, blasterSide),
  P('foam_arch', 'Triple foam arch', 'arches', 'arch', 'across', 1.5, 16, 12, gantry),
  P('rinse_arch', 'Rinse arch', 'arches', 'arch', 'across', 1.5, 16, 12, gantry),
  P('protect_arch', 'Protectant arch', 'arches', 'arch', 'across', 1.5, 16, 12, gantry),
  P('spot_free_arch', 'Spot free rinse arch', 'arches', 'arch', 'across', 1.5, 16, 12, gantry),
  P('tire_shine', 'Tire shine', 'arches', 'tire_shine', 'wall', 3, 1.6, 1.5, low),

  P('dryer', 'Dryer', 'dryers', 'blower', 'across', 4, 16, 13, dryer, { top: dryerTop, hint: 'One dryer arch with its producers' }),
  P('roller_down', 'Roller down', 'dryers', 'roller_down', 'wall', 6, 3, 1, roller, { hint: 'Exit roller' }),

  P('chem_panel', 'Chemical panel', 'room', 'equipment', 'free', 6, 1.5, 7, panel, { top: rackTop, hint: 'Chemical dispensing panel' }),
  P('chem_drum', 'Chemical drum', 'room', 'equipment', 'free', 2, 2, 3, drum, { top: round }),
  P('air_comp', 'Air compressor', 'room', 'equipment', 'free', 6, 2.5, 4.5, compressor, { top: compressorTop }),
  P('ro_system', 'R.O. system', 'room', 'equipment', 'free', 6, 2.5, 6, rack, { top: rackTop }),
  P('ro_tank', 'R.O. storage tank', 'room', 'equipment', 'free', 4, 4, 8, tank, { top: round }),
  P('softener', 'Water softener', 'room', 'equipment', 'free', 2, 2, 6, tank, { top: round }),
  P('brine_tank', 'Brine tank', 'room', 'equipment', 'free', 3, 3, 4, tank, { top: round }),
  P('water_heater', 'Water heater', 'room', 'equipment', 'free', 2.5, 2.5, 6, tank, { top: round }),
  P('pump_station', 'Pump station', 'room', 'equipment', 'free', 6, 3, 4, pumps, { top: pumpsTop, hint: 'High pressure pump station' }),
  P('hydraulic_unit', 'Hydraulic unit', 'room', 'equipment', 'free', 4, 3, 4, plain, { top: plainTop, hint: 'Hydraulic power unit' }),
  P('equipment_room', 'Equipment room', 'room', 'room', 'free', 40, 17, 0, null, { hint: 'An area to put the room\'s equipment in' }),

  P('vac_producer', 'Vacuum producer', 'vacuums', 'vacuum', 'free', 6, 4, 6, turbine),
  P('vac_separator', 'Vacuum separator', 'vacuums', 'vacuum', 'free', 3, 3, 7, tank, { top: round }),
  P('vac_station', 'Vacuum station', 'vacuums', 'vac_station', 'free', 4, 4, 10, vacStation, { top: vacStationTop }),
  P('vacuum_area', 'Vacuum area', 'vacuums', 'room', 'free', 30, 13, 0, null),

  P('equipment', 'Other equipment', 'other', 'equipment', 'free', 4, 4, 5, plain, { top: plainTop }),
  P('area', 'Area', 'other', 'room', 'free', 20, 12, 0, null),
  P('text', 'Text', 'other', 'label', 'free', 12, 2, 0, null, { hint: 'A name on the floor, such as WASH' }),
]

const BY_ID = new Map(PRESETS.map((p) => [p.id, p]))
export const presetOf = (id: string): Preset => BY_ID.get(id) ?? BY_ID.get('equipment')!

// Areas and text are scenery: no height, no side view.
export const isScenery = (p: Preset) => p.kind === 'room' || p.kind === 'label'

export function drawTop(item: Pick<ConfigItem, 'preset' | 'kind' | 'w_ft' | 'h_ft' | 'side'>): ReactNode {
  const p = presetOf(item.preset)
  if (p.top) return p.top(item.w_ft, item.h_ft, item.side)
  const shape = SHAPES[item.kind] ?? SHAPES.equipment
  return shape.draw(item.w_ft, item.h_ft, {}, item.side)
}

export function drawSide(item: Pick<ConfigItem, 'preset' | 'w_ft' | 'z_ft'>): ReactNode {
  const p = presetOf(item.preset)
  return p.side ? p.side(item.w_ft, Math.max(0.3, item.z_ft)) : null
}

// The palette's picture of a preset: its side view, squeezed to fit a square.
export function PresetIcon({ preset, className }: { preset: Preset; className?: string }) {
  if (!preset.side) {
    return (
      <svg viewBox="-6 -6 12 12" className={className} aria-hidden>
        {preset.kind === 'label'
          ? <text x={0} y={0.5} textAnchor="middle" dominantBaseline="middle" fontSize={7} fontWeight={700} className="fill-ink-muted stroke-none">T</text>
          : <rect x={-5} y={-3.5} width={10} height={7} rx={0.8} strokeWidth={0.5} strokeDasharray="1.2 0.8" className={toneOf(preset.group)} />}
      </svg>
    )
  }
  const w = Math.min(Math.max(preset.w, 1.2), 9)
  const z = Math.min(Math.max(preset.z, 1.2), 13)
  const span = Math.max(w + 1.6, z + 1.2, 6)
  return (
    <svg viewBox={`${-span / 2} ${-span + 0.4} ${span} ${span}`} className={className} aria-hidden>
      <g className={toneOf(preset.group)}>{preset.side(w, z)}</g>
      <line x1={-span / 2} x2={span / 2} y1={0.05} y2={0.05} strokeWidth={0.25} className="stroke-border-strong" />
    </svg>
  )
}

// A new piece of a preset, centered on (x, y), held to its place, and named after the
// ones already there ("Wrap PS 2").
export function newItem(p: Preset, x: number, y: number, layout: Layout): ConfigItem {
  const start = { w_ft: p.w, h_ft: p.place === 'across' ? layout.width_ft : p.h, side: (y < 0 ? 'ds' : 'ps') as TunnelSide }
  const at = placeAt(start, p.place, x, y, boundsOf(layout))
  const base = p.place === 'wall' ? `${p.label} ${at.side.toUpperCase()}` : p.label
  return { id: crypto.randomUUID(), preset: p.id, kind: p.kind, label: nextLabel(base, layout.items), w_ft: p.w, z_ft: p.z, ...at }
}

// The standard express tunnel, laid out as the rendering shows it on a 150 ft tunnel: prep
// and pay before the entrance, wash, rinse and protect, dryers, exit, with the equipment
// room and vacuums beside it on the passenger side. A start each site drags to match.
type Row = [preset: string, label: string, x: number, y: number, extra?: { w_ft?: number; h_ft?: number }]
const STANDARD: Row[] = [
  ['pay_station', 'Pay station', -15, -11],
  ['gate_arm', 'Gate arm', -9, -10.5],
  ['prep_guns', 'Prep guns', -14, 11],
  ['bug_prep', 'Bug prep', -8, 11],
  ['correlator', 'Correlator', -6, -3, { w_ft: 12 }],
  ['conveyor', 'Conveyor', 65, -3],
  ['roller_up', 'Roller up', 2, -3],
  ['photo_eyes', 'Entrance eyes', 6, 0],
  ['truck_sensor', 'Truck bed sensor', 9, 0],
  ['presoak_arch', 'Presoak arch', 13, 0],
  ['wheel_blaster', 'Wheel blaster DS', 17, -6.2],
  ['wheel_blaster', 'Wheel blaster PS', 17, 6.2],
  ['hp_arch', 'High pressure arch', 22, 0],
  ['wheel_brush', 'Wheel brush DS', 27, -6.3],
  ['wheel_brush', 'Wheel brush PS', 27, 6.3],
  ['wrap', 'Wrap DS', 32, -4.6],
  ['wrap', 'Wrap PS', 35, 4.6],
  ['mitter', 'Mitter curtain', 41, 0],
  ['top_brush', 'Top brush', 47, 0],
  ['side_brush', 'Side brush DS', 53, -5.8],
  ['side_brush', 'Side brush PS', 53, 5.8],
  ['rocker_brush', 'Rocker brush DS', 59, -6.5],
  ['rocker_brush', 'Rocker brush PS', 59, 6.5],
  ['wrap', 'Wrap DS 2', 65, -4.6],
  ['wrap', 'Wrap PS 2', 68, 4.6],
  ['top_brush', 'Top brush 2', 74, 0],
  ['foam_arch', 'Triple foam arch', 79, 0],
  ['protect_arch', 'Protectant arch', 84, 0],
  ['tire_shine', 'Tire shine DS', 89, -6.6],
  ['tire_shine', 'Tire shine PS', 89, 6.6],
  ['rinse_arch', 'Rinse arch', 94, 0],
  ['spot_free_arch', 'Spot free rinse arch', 98, 0],
  ['dryer', 'Dryer', 106, 0],
  ['dryer', 'Dryer 2', 112, 0],
  ['dryer', 'Dryer 3', 118, 0],
  ['dryer', 'Dryer 4', 124, 0],
  ['roller_down', 'Roller down', 129, -3],
  ['text', 'ENTRANCE', 5, -25.5],
  ['text', 'WASH', 50, -25.5],
  ['text', 'RINSE AND PROTECT', 90, -25.5, { w_ft: 20 }],
  ['text', 'DRYERS', 115, -25.5],
  ['text', 'EXIT', 140, -25.5],
  ['equipment_room', 'Equipment room', 56, 31.5, { h_ft: 18 }],
  ['chem_panel', 'Chemical panel', 41, 25.8],
  ['chem_drum', 'Chemical drum', 39, 29.5],
  ['chem_drum', 'Chemical drum 2', 41.5, 29.5],
  ['chem_drum', 'Chemical drum 3', 44, 29.5],
  ['ro_system', 'R.O. system', 51, 26],
  ['ro_tank', 'R.O. storage tank', 58.5, 27],
  ['softener', 'Water softener', 63, 26],
  ['softener', 'Water softener 2', 65.5, 26],
  ['brine_tank', 'Brine tank', 64.5, 30.5],
  ['water_heater', 'Water heater', 71, 26.5],
  ['air_comp', 'Air compressor', 46, 36.5],
  ['air_comp', 'Air compressor 2', 54, 36.5],
  ['pump_station', 'Pump station', 63, 36.5],
  ['hydraulic_unit', 'Hydraulic unit', 71, 36.5],
  ['vacuum_area', 'Vacuums', 116, 31],
  ['vac_producer', 'Vacuum producer', 107, 31],
  ['vac_producer', 'Vacuum producer 2', 115, 31],
  ['vac_separator', 'Vacuum separator', 122, 31],
  ['vac_station', 'Vacuum station', 127.5, 31],
]

// On a tunnel that isn't 150 ft, everything past the entrance moves in proportion and the
// conveyor stretches with it; prep before the entrance stays where it is.
export function standardItems(layout: Pick<Layout, 'length_ft' | 'width_ft'>): ConfigItem[] {
  const b = boundsOf(layout)
  const k = layout.length_ft / 150
  return STANDARD.map(([id, label, x0, y, extra]) => {
    const p = presetOf(id)
    const x = x0 > 0 ? x0 * k : x0
    const w = id === 'conveyor' ? Math.round(p.w * k) : extra?.w_ft ?? p.w
    const h = p.place === 'across' ? layout.width_ft : extra?.h_ft ?? p.h
    const at = placeAt({ w_ft: w, h_ft: h, side: y < 0 ? 'ds' : 'ps' }, p.place, x, y, b)
    return { id: crypto.randomUUID(), preset: p.id, kind: p.kind, label, w_ft: w, z_ft: p.z, ...at }
  })
}
