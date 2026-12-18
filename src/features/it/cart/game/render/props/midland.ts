// The Midland track's own landmarks: the Permian Basin's working machinery.
// A track places one as 'midland.<name>' (see ../propkit.ts for what a builder is handed).
//
//   rig         the drilling rig on its caliche pad, lit like a Christmas tree. BEHIND its origin, 46 x 37 x 50.
//   flare       a flare stack with a flame that burns. ON its origin, 28 m to the tip of the pipe. +1 draw call.
//   pipe_yard   racks of casing and drill pipe, an office, a forklift. BEHIND, 36 x 21. text is the yard's name.
//   pipe_rack   SPANS the road: a plant pipe bridge on steel bents, a sign hung under it facing the cars. text is the sign.
//   crusher     a caliche plant: hopper, screen tower, conveyors, two white stockpiles, a loader. ON, 34 x 18 x 10.
//   bench       27 m of quarry wall cut in three benches. BEHIND, for runs round a pit (count / step).
//   rail_cut    the railroad in the cut under a jump's gap or a bridge: two tracks and a freight that creeps back
//               and forth. Place it at the middle of the crossing, off 19 (out in the cut itself, beyond the
//               run-off: it stands on the cut's floor). An even seed adds the piers of an overpass not finished yet.
//   crane       a crawler crane, a bridge girder swinging on its hook. ON, its boom leaning 14 m toward the road.
//   tall_tower  the tallest tower of the Tall City, its crown lit. BEHIND, 25 x 23 x 118. text is on the crown.
//   frac_tanks  five red frac tanks side by side and a water hauler. BEHIND, 22 x 15.
//   stadium     town.stadium stood on a caliche terrace of its own, so rolling land never covers the field. BEHIND, 142 x 110.
import { Mesh, MeshBasicMaterial } from 'three'
import type { Material } from 'three'
import { Batch } from '../batch'
import type { Tint } from '../batch'
import { beacon, door, flag, footed, fplane, frustum, glass, lightTower, makeCtx, person, plane, sbox, tone, tube, vehicle, walls, wedge } from '../propkit'
import type { Face, PropBuilder, PropCtx } from '../propkit'
import { PROPS as TOWN } from './town'

const STEEL = '#8b949e'
const IRON = '#5a6270'
const DARK = '#2a2f3a'
const WHITE = '#eef0f2'
const RED = '#d9392b'
const YELLOW = '#f2c230'
const BLUE = '#1f55c9'
const RUST = '#8a4a2e'
const CONCRETE = '#b9b6ac'
const CALICHE = '#e4d7b6'
const PAD = '#d2c19a'
const LAMP = '#fff3c4'
const UPF = -Math.PI / 2

/** The turn of a face that the oncoming drivers read. */
const against = (c: PropCtx): number => (-c.flow * Math.PI) / 2

/** A four-legged lattice mast: legs that close in from `h0` to `h1` half-width, a girt and a diagonal on every face of every bay. */
function lattice(b: Batch, cx: number, cz: number, y0: number, y1: number, h0: number, h1: number, bays: number, tint: (bay: number) => Tint, leg = 0.21, lace = 0.09): void {
  const C: [number, number][] = [[1, 1], [-1, 1], [-1, -1], [1, -1]]
  for (let k = 0; k < bays; k++) {
    const ya = y0 + ((y1 - y0) * k) / bays
    const yb = y0 + ((y1 - y0) * (k + 1)) / bays
    const ha = h0 + ((h1 - h0) * k) / bays
    const hb = h0 + ((h1 - h0) * (k + 1)) / bays
    for (let f = 0; f < 4; f++) {
      const [ax, az] = C[f]
      const [bx, bz] = C[(f + 1) % 4]
      tube(b, cx + ax * ha, ya, cz + az * ha, cx + ax * hb, yb, cz + az * hb, leg, tint(k), 4)
      tube(b, cx + ax * hb, yb, cz + az * hb, cx + bx * hb, yb, cz + bz * hb, lace, tint(k), 3)
      const flip = (k + f) % 2 === 0
      tube(b, cx + (flip ? ax : bx) * ha, ya, cz + (flip ? az : bz) * ha, cx + (flip ? bx : ax) * hb, yb, cz + (flip ? bz : az) * hb, lace, tint(k), 3)
    }
  }
}

/** A window that is lit at dusk. */
function pane(c: PropCtx, f: Face, u: number, v: number, w: number, h: number, k: number, lit = 0.7): void {
  const [t, glows] = glass(c, k, lit)
  fplane(c.b, f, w + 0.2, h + 0.2, u, v, '#dfe3e8', 0.04)
  fplane(glows ? c.glow : c.b, f, w, h, u, v, t, 0.08)
}

/** A sign on two posts, facing the oncoming cars, its middle at (x, y, z). */
function roadSign(c: PropCtx, text: string, w: number, h: number, x: number, y: number, z: number, bg: string, fg: string, sub?: string): void {
  const ry = against(c)
  const back = c.flow * 0.14
  for (const u of [-w * 0.36, w * 0.36]) footed(c.b, 0.16, y + h / 2, 0.16, x + back, z + u, IRON, 0)
  sbox(c.b, 0.1, h + 0.16, w + 0.16, x + back * 0.5, y, z, tone(bg, 0.6), 0)
  c.sign(text, w, h, x - c.flow * 0.03, y, z, { ry, bg, fg, sub, border: fg, px: 96 })
}

// ------------------------------------------------------------------ the rig

/**
 * The drilling rig: a 40 m mast over its substructure on a raised caliche pad, the doghouse, the
 * V-door and catwalk with pipe racked either side, mud tanks and pumps, generators, the crew's
 * trailer, a light plant. Strip lights up every leg of the mast and a red lamp on the crown.
 * text is the rig's name on the sign by the road.
 */
const rig: PropBuilder = (c) => {
  const b = c.b
  const g = 1.1
  const zc = -21
  // The pad: caliche, raised, its edges running down into the ground.
  footed(b, 46, g, 37, 0, -18.5, PAD, 0.25)
  // Substructure: two boxes of steel with the cellar between, the floor across them.
  for (const s of [-1, 1]) {
    sbox(b, 3.2, 7, 11.5, s * 4.6, g + 3.5, zc, IRON, 0.3)
    for (const z of [-3.6, 0, 3.6]) plane(b, 0.25, 6.6, s * 6.22, g + 3.5, zc + z, STEEL, (s * Math.PI) / 2)
    plane(b, 2.6, 0.3, s * 4.6, g + 4.6, zc + 5.78, STEEL)
    plane(b, 2.6, 0.3, s * 4.6, g + 2.2, zc + 5.78, STEEL)
  }
  const F = g + 7.6
  sbox(b, 13.4, 0.6, 12.4, 0, F - 0.3, zc, STEEL, 0)
  // The blowout preventer down in the cellar.
  b.cyl(0.7, 0.7, 4.6, 0, g + 2.3, zc, RED, 7)
  b.cyl(1.0, 1.0, 0.5, 0, g + 3.2, zc, DARK, 7)
  // Wind walls round the back of the floor, a yellow rail along its front.
  sbox(b, 13.4, 3.2, 0.14, 0, F + 1.6, zc - 6.1, WHITE, 0.1)
  for (const s of [-1, 1]) sbox(b, 0.14, 3.2, 7, s * 6.6, F + 1.6, zc - 2.6, WHITE, 0.1)
  for (const s of [-1, 1]) tube(b, s * 6.6, F + 1.1, zc + 6.1, s * 1.5, F + 1.1, zc + 6.1, 0.06, YELLOW, 3)
  c.logo(5.4, 0, F + 1.7, zc - 6.0)
  // The doghouse, on legs beside the floor.
  const dx = -9.6
  for (const z of [-1.4, 1.4]) footed(b, 0.3, F, 0.3, dx - 1.8, zc + z, IRON, 0)
  const D = walls(b, 5.6, 2.9, 3.6, WHITE, dx, zc, F - 0.2)
  sbox(b, 6, 0.2, 4, dx, F + 2.8, zc, BLUE, 0)
  pane(c, D.front, 0, F + 1.4, 3.6, 1.1, 3, 1)
  // The mast.
  const top = F + 40
  lattice(b, 0, zc, F, top, 3.1, 1.15, 8, (k) => (k >= 6 ? RED : WHITE))
  sbox(b, 3.4, 1.3, 3.4, 0, top + 0.65, zc, RED, 0.1)
  for (const s of [-1, 1]) tube(b, s * 1.7, top + 1.3, zc + 1.7, s * 1.7, top + 2.3, zc + 1.7, 0.05, YELLOW, 3)
  tube(b, -1.7, top + 2.3, zc + 1.7, 1.7, top + 2.3, zc + 1.7, 0.05, YELLOW, 3)
  b.cyl(0.05, 0.07, 5, 0, top + 3.8, zc, '#c9d2da', 4)
  flag(c, 0, top + 6.2, zc, 3.4, 2, [RED, '#f4f6fa', BLUE], 0, 5, 3, 0.4)
  beacon(c, 0, top + 1.7, zc - 1.2, 0.7, '#ff3a2a', 1.8, 0.5, c.r(1))
  // The racking board, and the stands of pipe leaning in it.
  const rb = F + 26
  sbox(b, 5.2, 0.25, 3.4, 0, rb, zc + 2.9, IRON, 0)
  for (const s of [-1, 1]) tube(b, s * 2.6, rb + 1.1, zc + 1.4, s * 2.6, rb + 1.1, zc + 4.6, 0.05, YELLOW, 3)
  tube(b, -2.6, rb + 1.1, zc + 4.6, 2.6, rb + 1.1, zc + 4.6, 0.05, YELLOW, 3)
  for (let i = 0; i < 7; i++) tube(b, -1.5 + i * 0.5, F, zc + 1.7 + (i % 2) * 0.3, -1.5 + i * 0.5, rb + 1.6, zc + 2.2 + (i % 2) * 0.3, 0.11, i % 3 ? RUST : '#6f5a4a', 4)
  // The travelling block on its lines, the top drive and the pipe going down the hole.
  sbox(b, 1.2, 2.4, 1.1, 0, F + 15.5, zc, YELLOW, 0.1)
  sbox(b, 0.9, 2.6, 0.9, 0, F + 12.6, zc, RED, 0.1)
  tube(b, -0.3, F + 16.7, zc, -0.3, top, zc, 0.05, DARK, 3)
  tube(b, 0.3, F + 16.7, zc, 0.3, top, zc, 0.05, DARK, 3)
  tube(b, 0, F - 0.3, zc, 0, F + 11.4, zc, 0.13, STEEL, 4)
  // Strip lights up the legs, floodlights on the board and the crown.
  for (let k = 1; k <= 8; k++) {
    const t = k / 8.6
    const hf = 3.1 + (1.15 - 3.1) * t + 0.22
    const y = F + 40 * t
    for (const [sx, sz] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) tube(c.glow, sx * hf, y - 0.45, zc + sz * hf, sx * hf, y + 0.45, zc + sz * hf, 0.17, LAMP, 3)
  }
  for (const s of [-1, 1]) {
    plane(c.glow, 0.9, 0.6, s * 2, rb - 0.5, zc + 4.7, LAMP, 0, 0.5)
    plane(c.glow, 0.8, 0.5, s * 5.6, F + 3.4, zc + 6.0, LAMP, 0, 0.5)
  }
  // The V-door ramp and the catwalk, pipe racked on both sides of it.
  const rampLen = Math.hypot(F - g - 1.2, 7)
  sbox(b, 2.3, 0.3, rampLen, 0, (F + g + 1.2) / 2, zc + 9.6, STEEL, 0, 0, Math.atan2(F - g - 1.2, 7))
  sbox(b, 2.5, 1.2, 7.2, 0, g + 0.6, zc + 16.7, IRON, 0.2)
  for (const s of [-1, 1]) {
    for (const z of [-6.6, -2.4]) sbox(b, 8, 0.9, 0.35, s * 5.6, g + 0.45, z, IRON, 0)
    for (let i = 0; i < 9; i++) tube(b, s * (2.1 + i * 0.82), g + 1.06, -8.2, s * (2.1 + i * 0.82), g + 1.06, -0.9, 0.16, i % 4 === 3 ? '#6f5a4a' : RUST, 5)
    if (s < 0) for (let i = 0; i < 6; i++) tube(b, s * (2.5 + i * 0.82), g + 1.38, -8.0, s * (2.5 + i * 0.82), g + 1.38, -1.1, 0.16, RUST, 5)
  }
  // Mud: two long tanks with a walkway and the shaker, the flow line down from the floor, the pumps behind.
  for (const [x, tint] of [[12.4, BLUE], [17.2, tone(BLUE, 0.85)]] as const) {
    sbox(b, 4.2, 2.7, 13, x, g + 1.35, zc + 1.5, tint, 0.2)
    sbox(b, 2.6, 2.0, 5.4, x, g + 1.0, zc - 10.2, '#3f6fa8', 0.2)
    b.cyl(0.5, 0.5, 1.2, x, g + 2.6, zc - 9.4, STEEL, 6)
  }
  sbox(b, 9.2, 0.12, 1.2, 14.8, g + 2.82, zc + 1.5, STEEL, 0)
  tube(b, 10.3, g + 3.9, zc - 5, 10.3, g + 3.9, zc + 8, 0.05, YELLOW, 3)
  tube(b, 19.3, g + 3.9, zc - 5, 19.3, g + 3.9, zc + 8, 0.05, YELLOW, 3)
  sbox(b, 3, 1.3, 2.6, 12.4, g + 3.4, zc + 6.2, YELLOW, 0.15)
  tube(b, 1.2, g + 5.2, zc + 0.8, 11, g + 3.7, zc + 6.2, 0.22, STEEL, 4)
  // Power: two generator houses with their stacks, and the fuel tank.
  for (const x of [-13.2, -17.6]) {
    sbox(b, 3.2, 3.2, 9, x, g + 1.6, zc - 4, '#e3e6ea', 0.2)
    b.cyl(0.22, 0.22, 2.2, x, g + 4.2, zc - 6.5, DARK, 5)
    plane(b, 2.2, 1.6, x, g + 1.5, zc + 0.52, IRON)
  }
  b.cyl(1.25, 1.25, 7, -15.4, g + 1.6, zc - 13, '#c9d2da', 8, Math.PI / 2)
  // The crew's trailer, their pickups, a light plant.
  const tx = -15.5
  const T = walls(b, 11, 2.9, 3.4, '#f4f1e6', tx, -5.4, g + 0.5)
  sbox(b, 11.2, 0.14, 3.6, tx, g + 3.45, -5.4, STEEL, 0)
  sbox(b, 11, 0.5, 3, tx, g + 0.25, -5.4, DARK, 0)
  for (const u of [-3.6, 0.2, 3.8]) pane(c, T.front, u, g + 2.2, 1.3, 0.9, u * 3 + 20, 0.85)
  door(c, T.front, -1.8, 0.9, 2, IRON, { v: g + 0.5 })
  vehicle(c, 'pickup', 15.6, -3.2, Math.PI / 2, '#f4f6fa', 1, g)
  vehicle(c, 'pickup', 12, -8.6, 0.25, undefined, 2, g)
  lightTower(c, 21.5, -1.6, g + 9, -0.7, 3, 2)
  lightTower(c, -21.5, -30, g + 9, 2.4, 3, 2)
  person(b, 3.4, g, -3.4, YELLOW, '#e8b98a', 0.6)
  person(b, -2.6, F, zc + 4.6, '#ff8a3a', '#b9794f', 0.2)
  // Its name, by the road.
  roadSign(c, c.text ?? 'MIGHTY RIG 3', 6.4, 2.4, -c.flow * 21.4, g + 3.3, -3.2, BLUE, '#ffffff', 'MAXX DRILLING CO')
}

// ------------------------------------------------------------------ the flare

/** A flare stack: a guyed pipe 28 m tall and the flame on its tip, burning. One draw call for the flame. */
const flare: PropBuilder = (c) => {
  const b = c.b
  const H = 28
  footed(b, 5, 0.3, 5, 0, 0, PAD, 0)
  b.cyl(0.3, 0.42, H + 3, 0, H / 2 - 1.5, 0, STEEL, 7)
  b.cyl(0.34, 0.34, 2.4, 0, H - 6, 0, RED, 7)
  b.cyl(0.34, 0.34, 2.4, 0, H - 11, 0, RED, 7)
  b.cyl(0.8, 0.45, 1.6, 0, H + 0.8, 0, DARK, 7)
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + 0.5
    tube(b, 0, H * 0.72, 0, Math.sin(a) * 11, -0.5, Math.cos(a) * 11, 0.035, '#c9d2da', 3)
  }
  // The knockout drum and the line in from the field.
  b.cyl(0.9, 0.9, 4.6, 3.4, 1.4, -1, '#c9d2da', 8, 0, 0, Math.PI / 2)
  for (const x of [2, 4.8]) footed(b, 0.3, 0.6, 1.4, x, -1, IRON, 0)
  tube(b, 0.4, 1.4, -1, 1.1, 1.4, -1, 0.16, YELLOW, 4)
  tube(b, 5.7, 1.4, -1, 5.7, 0.3, -12, 0.16, YELLOW, 4)
  // The flame: a mesh of its own that nothing lights, stretched and leaned by the wind.
  let m = c.memo.get('midland.flame') as Material | undefined
  if (!m) {
    m = new MeshBasicMaterial({ vertexColors: true })
    c.memo.set('midland.flame', m)
    c.sink.disposables.push(m)
  }
  const fb = new Batch()
  fb.ball(1.25, 1.1, 1.25, 0, 0.7, 0, '#fff3c0', 1)
  fb.cyl(0.75, 1.35, 3.0, 0, 2.4, 0, '#ffc23a', 7)
  fb.cone(0.95, 4.2, 0.25, 5.6, 0, '#ff7a1a', 6)
  fb.cone(0.5, 2.6, -0.5, 5.6, 0.2, '#ff9a2a', 5)
  const geo = fb.build()
  c.sink.disposables.push(geo)
  const flame = new Mesh(geo, m)
  flame.position.set(...c.world(0, H + 1.5, 0))
  flame.rotation.order = 'YXZ'
  flame.rotation.y = c.yaw
  c.sink.group.add(flame)
  const s = c.scale
  const p = c.r(2) * 6.28
  c.animate((t) => {
    const a = Math.sin(t * 9.1 + p)
    const k = Math.sin(t * 6.3 + p * 2) * 0.16 + Math.sin(t * 14.7 + p) * 0.08
    flame.scale.set(s * (1 + a * 0.09), s * (1 + k), s * (1 - a * 0.09))
    flame.rotation.z = 0.2 + Math.sin(t * 1.7 + p) * 0.12
    flame.rotation.x = Math.sin(t * 2.3 + p) * 0.08
  })
}

// ------------------------------------------------------------------ the pipe yard

function paintPipeEnds(tint: string): (g: CanvasRenderingContext2D, w: number, h: number) => void {
  return (g, w, h) => {
    g.fillStyle = '#17120e'
    g.fillRect(-3, -3, w + 6, h + 6)
    const rows = 4
    const r = h / rows / 2
    const cols = Math.ceil(w / (r * 2)) + 1
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const x = i * r * 2 + (j % 2 ? r : 0)
        const y = h - r - j * r * 1.92
        g.fillStyle = tint
        g.beginPath()
        g.arc(x, y, r * 0.96, 0, Math.PI * 2)
        g.fill()
        g.fillStyle = '#0d0a08'
        g.beginPath()
        g.arc(x, y, r * 0.66, 0, Math.PI * 2)
        g.fill()
      }
    }
  }
}

function paintPipeSides(tint: string): (g: CanvasRenderingContext2D, w: number, h: number) => void {
  return (g, w, h) => {
    const rows = 4
    for (let j = 0; j < rows; j++) {
      const y = (j * h) / rows
      const grad = g.createLinearGradient(0, y, 0, y + h / rows)
      grad.addColorStop(0, tone(tint, 0.55))
      grad.addColorStop(0.35, tone(tint, 1.25))
      grad.addColorStop(1, tone(tint, 0.5))
      g.fillStyle = grad
      g.fillRect(-3, y, w + 6, h / rows + 1)
    }
    g.fillStyle = 'rgba(0,0,0,0.35)'
    for (let x = w * 0.24; x < w; x += w * 0.26) g.fillRect(x, 0, 3, h)
  }
}

/** A stack of pipe: `len` long, its pipes lying along x (or along z with `endOn`), on timber sills. 4 rows of 0.5 m pipe. */
function pipeStack(c: PropCtx, x: number, z: number, y: number, len: number, deep: number, tint: string, endOn: boolean): void {
  const b = c.b
  const h = 1.9
  const key = tint.slice(1)
  const w = endOn ? deep : len
  const d = endOn ? len : deep
  for (const s of [-0.34, 0, 0.34]) sbox(b, endOn ? deep + 0.6 : 0.3, 0.4, endOn ? 0.3 : deep + 0.6, x + (endOn ? 0 : s * len), y + 0.2, z + (endOn ? s * len : 0), '#6b5a45', 0)
  sbox(b, w, h, d, x, y + 0.4 + h / 2, z, tone(tint, 0.6), 0.25)
  const ends = paintPipeEnds(tint)
  const sides = paintPipeSides(tint)
  const cy = y + 0.4 + h / 2
  if (endOn) {
    c.art(`mid.pe${key}`, 256, 64, ends, w, h, x, cy, z + d / 2 + 0.03)
    c.art(`mid.pe${key}`, 256, 64, ends, w, h, x, cy, z - d / 2 - 0.03, Math.PI)
    for (const s of [-1, 1]) c.art(`mid.ps${key}`, 256, 64, sides, d, h, x + s * (w / 2 + 0.03), cy, z, (s * Math.PI) / 2)
  } else {
    c.art(`mid.ps${key}`, 256, 64, sides, w, h, x, cy, z + d / 2 + 0.03)
    c.art(`mid.ps${key}`, 256, 64, sides, w, h, x, cy, z - d / 2 - 0.03, Math.PI)
    for (const s of [-1, 1]) c.art(`mid.pe${key}`, 256, 64, ends, d, h, x + s * (w / 2 + 0.03), cy, z, (s * Math.PI) / 2)
  }
  // Uprights that keep the stack from rolling.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) sbox(b, 0.14, h + 0.9, 0.14, x + sx * (w / 2 + 0.12) * (endOn ? 1 : 0.7), y + (h + 0.9) / 2, z + sz * (d / 2 + 0.12) * (endOn ? 0.7 : 1), IRON, 0)
}

/** A pipe yard on a caliche pad: five stacks of casing and drill pipe, the office with its sign, a forklift with a lift of pipe, a yard light. text is the yard's name. */
const pipeYard: PropBuilder = (c) => {
  const b = c.b
  const g = 0.4
  footed(b, 36, g, 21, 0, -10.5, PAD, 0.2)
  const f = c.flow
  pipeStack(c, -f * 10.5, -5, g, 12, 3.2, RUST, false)
  pipeStack(c, -f * 10.5, -10.4, g, 12, 3.2, '#3f7a5a', false)
  pipeStack(c, f * 3.4, -6.4, g, 9, 5.4, '#7a4630', true)
  pipeStack(c, f * 9.6, -6.4, g, 9, 4.4, '#30343c', true)
  pipeStack(c, -f * 9.5, -16.6, g, 13, 3.2, '#9a5a36', false)
  // The office: a tin shed, its sign along the roof.
  const ox = f * 11
  const W = walls(b, 8.4, 3.3, 4.6, '#c9d0d6', ox, -16.8, g)
  sbox(b, 8.8, 0.22, 5, ox, g + 3.4, -16.8, '#7a2f2a', 0)
  pane(c, W.front, -2.2, g + 1.8, 1.6, 1.1, 5, 0.9)
  pane(c, W.front, 2.4, g + 1.8, 1.6, 1.1, 6, 0.9)
  door(c, W.front, 0.2, 1, 2.1, IRON, { v: g })
  sbox(b, 8.6, 1.5, 0.14, ox, g + 4.3, -14.9, '#7a2f2a', 0)
  c.sign(c.text ?? "TILLY'S PIPE & SUPPLY", 8.4, 1.3, ox, g + 4.3, -14.8, { bg: '#c8322c', fg: '#fff6d8', px: 96 })
  roadSign(c, c.text ?? "TILLY'S PIPE & SUPPLY", 5.6, 1.7, -f * 16.6, g + 3.4, -1.4, '#c8322c', '#fff6d8', 'CASING  TUBING  DRILL PIPE')
  // A forklift with a lift of pipe.
  const fx = -f * 1.2
  const fz = -13.6
  sbox(b, 1.5, 1.1, 2.6, fx, g + 0.85, fz, YELLOW, 0.15)
  sbox(b, 1.4, 0.9, 0.9, fx, g + 1.3, fz - 1.0, DARK, 0)
  for (const s of [-1, 1]) {
    sbox(b, 0.1, 1.3, 0.1, fx + s * 0.6, g + 2.0, fz - 0.4, DARK, 0)
    sbox(b, 0.12, 3.2, 0.12, fx + s * 0.5, g + 1.9, fz + 1.4, DARK, 0)
    b.cyl(0.36, 0.36, 0.3, fx + s * 0.7, g + 0.36, fz + 0.8, '#17181c', 7, 0, 0, Math.PI / 2)
    b.cyl(0.3, 0.3, 0.3, fx + s * 0.7, g + 0.3, fz - 0.9, '#17181c', 7, 0, 0, Math.PI / 2)
  }
  sbox(b, 1.3, 0.08, 1.3, fx, g + 2.68, fz - 0.4, YELLOW, 0)
  for (let i = 0; i < 3; i++) tube(b, fx - 4.4, g + 1.5 + (i % 2) * 0.3, fz + 1.75 + i * 0.3, fx + 4.4, g + 1.5 + (i % 2) * 0.3, fz + 1.75 + i * 0.3, 0.16, RUST, 5)
  person(b, fx + f * 3, g, fz - 2.2, '#ff8a3a', '#e8b98a', 1.2)
  vehicle(c, 'pickup', f * 14.6, -10.4, 0, '#f4f6fa', 3, g)
  lightTower(c, -f * 16.8, -19.6, g + 9.5, f * 0.7, 3, 2)
  // A pipe fence along the front.
  for (const s of [-1, 1]) {
    tube(b, s * 17.6, g + 1.3, -0.4, s * 4, g + 1.3, -0.4, 0.07, '#c9d2da', 3)
    for (let i = 0; i < 4; i++) sbox(b, 0.14, 1.4, 0.14, s * (4 + i * 4.5), g + 0.7, -0.4, '#c9d2da', 0)
  }
}

// ------------------------------------------------------------------ the pipe bridge

/**
 * Plant pipework carried over the road on two steel bents: four lines on a trussed rack, each
 * turning down into the ground beyond the road, lamps under it, and a sign hung on the side the
 * cars come from. text is the sign. Clear of the road by 7.4 m. Needs the road.
 */
const pipeRack: PropBuilder = (c) => {
  const b = c.b
  const hw = c.road?.halfW ?? 8
  const off = c.road ? Math.max(2, c.road.off) : 3
  const far = off * 2 + hw * 2
  const mid = off + hw
  const lo = 8.6
  const hi = 10.4
  for (const z of [0, far]) {
    for (const x of [-1.6, 1.6]) footed(b, 0.42, hi + 0.2, 0.42, x, z, IRON, 0.2)
    sbox(b, 4.4, 0.36, 0.36, 0, lo, z, IRON, 0)
    sbox(b, 4.4, 0.36, 0.36, 0, hi, z, IRON, 0)
    tube(b, -1.6, 0.4, z, 1.6, lo - 0.3, z, 0.07, STEEL, 3)
    tube(b, 1.6, 0.4, z, -1.6, lo - 0.3, z, 0.07, STEEL, 3)
  }
  for (const x of [-1.6, 1.6]) {
    sbox(b, 0.26, 0.3, far, x, lo, mid, IRON, 0)
    sbox(b, 0.26, 0.3, far, x, hi, mid, IRON, 0)
    const n = Math.max(4, Math.round(far / 3.2))
    for (let i = 0; i < n; i++) tube(b, x, i % 2 ? hi : lo, (far * i) / n, x, i % 2 ? lo : hi, (far * (i + 1)) / n, 0.06, STEEL, 3)
  }
  for (let i = 1; i < 4; i++) sbox(b, 3.4, 0.2, 0.2, 0, lo, (far * i) / 4, IRON, 0)
  // The lines: two on the top tier, two inside the truss.
  const lines: [number, number, number, Tint][] = [
    [-0.9, hi + 0.55, 0.36, '#c9d2da'],
    [0.75, hi + 0.42, 0.24, YELLOW],
    [-0.6, lo + 0.5, 0.3, RUST],
    [0.8, lo + 0.44, 0.24, '#dfe3e8'],
  ]
  for (const [x, y, r, tint] of lines) {
    tube(b, x, y, -2.6, x, y, far + 2.6, r, tint, 6)
    tube(b, x, y, -2.6, x, -1, -3.6, r, tint, 6)
    tube(b, x, y, far + 2.6, x, -1, far + 3.6, r, tint, 6)
  }
  for (const z of [mid - hw * 0.5, mid + hw * 0.5]) {
    sbox(b, 0.5, 0.2, 0.9, 0, lo - 0.3, z, DARK, 0)
    plane(c.glow, 0.4, 0.8, 0, lo - 0.41, z, LAMP, 0, Math.PI / 2)
  }
  // The sign, on the side the cars come from.
  const text = c.text ?? 'LEASE ROAD'
  const sw = Math.min(11, hw * 1.5)
  const sx = -c.flow * 1.86
  sbox(b, 0.12, 2.0, sw + 0.3, sx + c.flow * 0.08, lo - 1.25, mid, DARK, 0)
  c.sign(text, sw, 1.8, sx, lo - 1.25, mid, { ry: against(c), bg: '#f2c230', fg: '#22262e', border: '#22262e', px: 96 })
  for (const s of [-1, 1]) tube(b, sx + c.flow * 0.08, lo - 0.3, mid + s * sw * 0.4, sx + c.flow * 0.26, lo, mid + s * sw * 0.4, 0.05, DARK, 3)
}

// ------------------------------------------------------------------ the caliche pit

/** A caliche plant: the feed hopper and crusher, a screen tower, conveyors out to two white stockpiles, a wheel loader. text goes on the tower. */
const crusher: PropBuilder = (c) => {
  const b = c.b
  // Stockpiles.
  b.cone(8, 7.4, -9.5, 2.9, -1.5, CALICHE, 9)
  b.cone(5.6, 5, 10.5, 1.9, 3.2, tone(CALICHE, 0.93), 8)
  b.cone(3.2, 2.6, 14.5, 0.9, -4.4, tone(CALICHE, 0.88), 7)
  // The screen tower.
  const sx = 1.5
  const sz = -2
  for (const [lx, lz] of [[-1.9, -1.5], [1.9, -1.5], [-1.9, 1.5], [1.9, 1.5]]) footed(b, 0.3, 6.4, 0.3, sx + lx, sz + lz, IRON, 0)
  tube(b, sx - 1.9, 0.3, sz + 1.5, sx + 1.9, 6, sz + 1.5, 0.06, STEEL, 3)
  tube(b, sx + 1.9, 0.3, sz + 1.5, sx - 1.9, 6, sz + 1.5, 0.06, STEEL, 3)
  sbox(b, 4.8, 2.8, 3.8, sx, 7.8, sz, '#4f6f8f', 0.2)
  wedge(b, 5.2, 1.1, 4.2, sx, 9.2, sz, '#3a4f66')
  c.sign(c.text ?? 'CALICHE PIT', 4.4, 1.2, sx, 7.9, sz + 1.93, { bg: YELLOW, fg: '#22262e' })
  c.sign(c.text ?? 'CALICHE PIT', 4.4, 1.2, sx, 7.9, sz - 1.93, { bg: YELLOW, fg: '#22262e', ry: Math.PI })
  plane(c.glow, 0.8, 0.5, sx - 1.6, 6.2, sz + 1.95, LAMP)
  plane(c.glow, 0.8, 0.5, sx + 1.6, 6.2, sz - 1.95, LAMP, Math.PI)
  // The feed hopper over the crusher.
  const hx = 13
  const hz = 1.4
  for (const [lx, lz] of [[-1.5, -1.3], [1.5, -1.3], [-1.5, 1.3], [1.5, 1.3]]) footed(b, 0.28, 3.4, 0.28, hx + lx, hz + lz, IRON, 0)
  sbox(b, 3.2, 2.2, 2.8, hx, 2.4, hz, '#3a4f66', 0.2)
  b.cyl(2.5, 1.2, 2.2, hx, 4.6, hz, YELLOW, 4, 0, Math.PI / 4)
  // Conveyors: hopper to tower, tower to each pile.
  const belt = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
    tube(b, ax, ay, az, bx, by, bz, 0.5, DARK, 4)
    tube(b, ax, ay + 0.4, az, bx, by + 0.4, bz, 0.32, tone(CALICHE, 0.85), 3)
    const mx = (ax + bx) / 2
    const mz = (az + bz) / 2
    const my = (ay + by) / 2
    footed(b, 0.22, my - 0.3, 0.22, mx - 0.5, mz, IRON, 0)
    footed(b, 0.22, my - 0.3, 0.22, mx + 0.5, mz, IRON, 0)
  }
  belt(hx - 1.4, 1.6, hz, sx + 2.2, 8.6, sz + 0.6)
  belt(sx - 2.2, 6.6, sz, -9.5, 8, -1.5)
  belt(sx + 1, 6.4, sz + 1.8, 10.5, 5.6, 3.2)
  // A wheel loader with a full bucket.
  const lx = -1.5
  const lz = 5.4
  sbox(b, 2.3, 1.3, 4.6, lx, 1.55, lz, YELLOW, 0.15, 1.2)
  sbox(b, 1.7, 1.5, 1.8, lx - 0.5, 2.9, lz + 0.2, '#27304a', 0, 1.2)
  sbox(b, 1.9, 0.12, 2, lx - 0.5, 3.7, lz + 0.2, YELLOW, 0, 1.2)
  for (const [u, w] of [[1.5, 1.2], [-1.5, 1.2], [1.5, -1.2], [-1.5, -1.2]]) b.cyl(0.85, 0.85, 0.7, lx + u * 0.36 + w * 0.93, 0.85, lz - u * 0.93 + w * 0.36, '#17181c', 8, 0, 1.2, Math.PI / 2)
  sbox(b, 2.9, 1.2, 1.3, lx + 2.9, 1.3, lz - 1.1, DARK, 0, 1.2)
  b.ball(1.3, 0.6, 0.6, lx + 2.9, 2.0, lz - 1.1, CALICHE, 0, 1.2)
  person(b, 6.5, 0, 6.4, YELLOW, '#b9794f', 2.6)
}

/**
 * Twenty-seven metres of quarry wall: three benches of pale caliche stepping up and back, drill
 * streaks down their faces, spoil heaped behind. For runs round a pit, 12 m of the lap apart on
 * the outside of a bend, 26 on a straight.
 */
const bench: PropBuilder = (c) => {
  const b = c.b
  const w = 27.5
  const run = 4.4
  const rise = 3.3 + c.r(1) * 0.9
  const tints = [CALICHE, tone(CALICHE, 0.95), tone(CALICHE, 0.9)]
  for (let k = 0; k < 3; k++) {
    const h = rise * (k + 1) + (k === 2 ? c.r(2) * 1.2 : 0)
    const z = -(k + 0.5) * run
    const kw = w - k * 0.8
    footed(b, kw, h, run, 0, z, tints[k], 0.3)
    const fz = z + run / 2 + 0.03
    const y0 = k * rise
    // Bedding: two thin darker beds along the face, and the streaks the drills left down it.
    plane(b, kw, 0.26, 0, y0 + rise * (0.32 + c.r(k + 3) * 0.1), fz, tone(tints[k], 0.8))
    plane(b, kw, 0.16, 0, y0 + rise * (0.7 + c.r(k + 6) * 0.1), fz, tone(tints[k], 0.86))
    for (let i = 0; i < 4; i++) plane(b, 0.3, rise * 0.92, -kw / 2 + 2 + (i + c.r(k * 4 + i + 10) * 0.7) * (kw / 4.4), y0 + rise * 0.5, fz + 0.01, tone(tints[k], 0.9))
  }
  // The topsoil the pit was dug through, and the spoil heaped behind, in the land's own colour.
  const soil = c.theme.ground
  const topH = rise * 3 + c.r(2) * 1.2
  sbox(b, w - 1.4, 0.7, run + 0.3, 0, topH + 0.25, -2.5 * run, soil, 0)
  wedge(b, w - 2, topH + 2.5, 13, 0, -2, -3 * run - 6.5, tone(soil, 0.92), Math.PI)
  // Rubble at its foot.
  b.ball(1.2, 0.8, 1, -w * 0.3 + c.r(20) * 4, 0.3, 0.9, tone(CALICHE, 0.92), 0, c.r(21) * 3)
  b.ball(0.8, 0.55, 0.7, w * 0.22 + c.r(22) * 4, 0.2, 1.3, CALICHE, 0, c.r(23) * 3)
}

// ------------------------------------------------------------------ the railroad in its cut

/** One freight car with its length along z, its wheels on rails at height y: a sand hopper, a tank car or a boxcar. */
function freightCar(w: Batch, kind: number, x: number, y: number, z: number, tint: string): void {
  for (const s of [-1, 1]) w.box(2.3, 0.7, 2.2, x, y + 0.75, z + s * 4.6, '#1c1e24')
  if (kind === 0) {
    sbox(w, 2.9, 2.5, 12.8, x, y + 3.45, z, tint, 0.15)
    sbox(w, 2.7, 1.2, 7.4, x, y + 1.6, z, tone(tint, 0.8), 0)
    for (let i = 0; i < 4; i++) sbox(w, 3.04, 2.5, 0.16, x, y + 3.45, z - 4.8 + i * 3.2, tone(tint, 0.78), 0)
    sbox(w, 1, 0.2, 12, x, y + 4.8, z, tone(tint, 0.65), 0)
  } else if (kind === 1) {
    w.cyl(1.45, 1.45, 12.6, x, y + 2.9, z, tint, 9, Math.PI / 2)
    w.cyl(0.5, 0.5, 0.7, x, y + 4.5, z, tone(tint, 0.8), 6)
    sbox(w, 2.4, 0.3, 13.6, x, y + 1.35, z, '#22262e', 0)
  } else {
    sbox(w, 2.9, 3.4, 13.4, x, y + 3.0, z, tint, 0.15)
    sbox(w, 3.0, 0.2, 13.6, x, y + 4.78, z, tone(tint, 0.8), 0)
    for (const s of [-1, 1]) plane(w, 2.6, 2.9, x + s * 1.46, y + 2.9, z, tone(tint, 0.8), (s * Math.PI) / 2)
  }
}

/**
 * The railroad down in the cut that a jump's gap or a bridge crosses: ballast, two tracks, and
 * seven freight cars (sand hoppers, tank cars) that creep back and forth along one of them. Place
 * it at the middle of the crossing with off 19: beyond the run-off (nothing is stood beside a
 * gap), out in the cut, which runs square to the road. It stands on the cut's floor and runs
 * under the road from there. An even seed adds the piers of an overpass that is not finished yet
 * (a gap's floor is 15 m under the road).
 */
const railCut: PropBuilder = (c) => {
  const b = c.b
  const hw = c.road?.halfW ?? 8
  const zc = (c.road?.off ?? 19) + hw
  // It stands on the cut's own floor, which rolls half a metre: the ballast is deep enough for that.
  const Y = 0.3
  const L = 156
  sbox(b, 12, 1.3, L, 0, Y - 0.35, zc, '#8a8680', 0)
  for (const x of [-3.3, 3.3]) {
    for (const s of [-0.72, 0.72]) sbox(b, 0.1, 0.16, L, x + s, Y + 0.4, zc, '#6a6460', 0)
    for (let z = -L / 2 + 1.5; z < L / 2; z += 3.6) plane(b, 2.6, 0.4, x, Y + 0.32, zc + z, '#4f3f30', 0, UPF)
  }
  const tints = ['#b9c2c9', '#22262e', '#8a3a26', '#c8a23a', '#22262e', '#6a7a8a', '#7a2f2a']
  const kinds = [0, 1, 0, 0, 1, 1, 2]
  const first = Math.floor(c.r(1) * 7)
  const side = c.seed % 2 ? 3.3 : -3.3
  c.sway(
    (w) => {
      for (let i = 0; i < 7; i++) freightCar(w, kinds[(i + first) % 7], side, Y + 0.48, zc + (i - 3) * 14.6, tints[(i + first * 2) % 7])
    },
    () => [0, 0, 20, 0, 0.21],
  )
  // A signal by the track, showing red down the cut both ways.
  sbox(b, 0.2, 5, 0.2, -5.6, Y + 2.5, zc - 26, DARK, 0)
  sbox(b, 0.7, 1.6, 0.5, -5.6, Y + 5.4, zc - 26, '#17181c', 0)
  plane(c.glow, 0.36, 0.36, -5.6, Y + 5.8, zc - 25.74, '#ff3a2a')
  plane(c.glow, 0.36, 0.36, -5.6, Y + 5.8, zc - 26.26, '#3bd27a', Math.PI)
  if (c.seed % 2 === 0) {
    // The overpass that will one day carry the road: a row of columns between the tracks, the
    // cap beam on them, bars standing out of the wet concrete.
    // (The road is 15 m above the floor of a gap's cut.)
    const top = 13.4
    for (const z of [-hw + 1.6, 0, hw - 1.6]) sbox(b, 1.1, top + 1, 1.1, 0, (top - 1) / 2, zc + z, CONCRETE, 0.25)
    sbox(b, 1.5, 1.2, hw * 2 + 1.4, 0, top + 0.1, zc, CONCRETE, 0.1)
    for (let i = 0; i < 7; i++) tube(b, 0.3 - (i % 2) * 0.6, top + 0.7, zc - hw + 1 + (i * (hw * 2 - 2)) / 6, 0.3 - (i % 2) * 0.6, top + 2, zc - hw + 1 + (i * (hw * 2 - 2)) / 6, 0.05, RUST, 3)
  }
}

/** A crawler crane, its lattice boom leaning toward the road and a concrete bridge girder swinging on its hook. */
const crane: PropBuilder = (c) => {
  const b = c.b
  for (const s of [-1, 1]) {
    sbox(b, 1.2, 1.2, 7.8, s * 2.4, 0.5, 0, '#22262e', 0)
    sbox(b, 1.3, 0.2, 7.4, s * 2.4, 1.15, 0, '#3a3f4a', 0)
  }
  sbox(b, 4.4, 0.6, 5.2, 0, 1.3, 0, '#3a3f4a', 0)
  sbox(b, 3.8, 2.5, 6.6, 0, 2.9, -0.8, YELLOW, 0.18)
  sbox(b, 4, 1.7, 1.5, 0, 2.6, -4.7, DARK, 0)
  sbox(b, 1.4, 1.8, 2, c.flow * -1.5, 3.0, 3.2, '#27304a', 0)
  sbox(b, 1.5, 0.12, 2.1, c.flow * -1.5, 3.95, 3.2, YELLOW, 0)
  // The boom: four chords closing to the tip, laced.
  const fy = 3.4
  const fz = 2.2
  const len = 36
  const a = 1.19
  const ty = fy + Math.sin(a) * len
  const tz = fz + Math.cos(a) * len
  const n = 9
  for (let k = 0; k < n; k++) {
    const t0 = k / n
    const t1 = (k + 1) / n
    const w0 = 0.9 - 0.55 * Math.abs(t0 - 0.35)
    const w1 = 0.9 - 0.55 * Math.abs(t1 - 0.35)
    const y0 = fy + (ty - fy) * t0
    const y1 = fy + (ty - fy) * t1
    const z0 = fz + (tz - fz) * t0
    const z1 = fz + (tz - fz) * t1
    for (const s of [-1, 1]) {
      tube(b, s * w0, y0 + w0 * 0.4, z0 - w0 * 0.9, s * w1, y1 + w1 * 0.4, z1 - w1 * 0.9, 0.09, YELLOW, 3)
      tube(b, s * w0, y0 - w0 * 0.4, z0 + w0 * 0.9, s * w1, y1 - w1 * 0.4, z1 + w1 * 0.9, 0.09, YELLOW, 3)
      tube(b, s * w0, y0 + w0 * 0.4, z0 - w0 * 0.9, s * w1, y1 - w1 * 0.4, z1 + w1 * 0.9, 0.05, YELLOW, 3)
    }
    tube(b, -w0, y0 + w0 * 0.4, z0 - w0 * 0.9, w1, y1 + w1 * 0.4, z1 - w1 * 0.9, 0.05, YELLOW, 3)
  }
  // The gantry behind the house and the pendants up to the tip.
  tube(b, 0, 4, -3.4, 0, 9.5, -5.6, 0.14, YELLOW, 4)
  tube(b, 0, 9.5, -5.6, 0, 3.6, -5.2, 0.1, DARK, 3)
  for (const s of [-0.5, 0.5]) tube(b, s, 9.5, -5.6, s, ty, tz, 0.045, DARK, 3)
  c.glow.box(0.5, 0.5, 0.5, 0, ty + 0.6, tz, '#ff3a2a')
  if (c.dusk) plane(c.glow, 1, 0.6, 0, 4.3, 2.3, LAMP, 0, 0.4)
  // The load: hoist line, hook, slings and the girder, all swinging together like a slow pendulum.
  const gy = Math.max(9, ty - 21)
  const drop = ty - gy
  c.sway(
    (w) => {
      tube(w, 0, ty, tz, 0, gy + 4.2, tz, 0.05, DARK, 3)
      sbox(w, 0.7, 1, 0.5, 0, gy + 3.8, tz, YELLOW, 0)
      for (const s of [-1, 1]) tube(w, 0, gy + 3.3, tz, s * 5.4, gy + 1.5, tz, 0.045, DARK, 3)
      sbox(w, 15, 0.3, 0.9, 0, gy + 1.35, tz, CONCRETE, 0)
      sbox(w, 15, 1.1, 0.32, 0, gy + 0.7, tz, tone(CONCRETE, 0.9), 0)
      sbox(w, 15, 0.3, 0.9, 0, gy, tz, CONCRETE, 0)
    },
    (_lx, ly) => {
      const k = Math.min(1, Math.max(0, (ty - ly) / drop))
      return [0.5 * k, 0, 0.9 * k, 0, 0.55]
    },
  )
}

// ------------------------------------------------------------------ the Tall City

/**
 * The tallest tower of the Tall City: a dark glass shaft between pale stone fins on a stone
 * podium, a setback crown with its name in lights and a mast. text is the name on the crown.
 */
const tallTower: PropBuilder = (c) => {
  const b = c.b
  const w = 22
  const d = 20
  const h = 92
  const zc = -2.5 - d / 2
  const stone = '#d9d2c0'
  const gl = c.dusk ? '#1d2742' : '#3d6f9c'
  const P = walls(b, w + 3, 8, d + 3, tone(stone, 0.9), 0, zc, 0, 0.2)
  const S = walls(b, w, h, d, gl, 0, zc, 0, 0.3)
  const [lobby, lit] = glass(c, 1, 1)
  fplane(lit ? c.glow : b, P.front, w - 4, 4.6, 0, 3.2, lobby, 0.07)
  sbox(b, 8, 0.4, 2.6, 0, 5.9, -1.3, '#efe9dc', 0)
  door(c, P.front, 0, 2.6, 3, '#3a3f4a', { frame: '#efe9dc', out: 0.12 })
  const faces: [Face, number][] = [[S.front, w], [S.back, w], [S.left, d], [S.right, d]]
  for (const [f, fw] of faces) {
    for (let i = 0; i <= 5; i++) fplane(b, f, 0.7, h - 8, -fw / 2 + 0.35 + (i * (fw - 0.7)) / 5, 8 + (h - 8) / 2, stone, 0.08)
    fplane(b, f, fw, 1.4, 0, h - 0.7, stone, 0.1)
    if (!c.dusk) continue
    // Offices with the lights still on, more of them low down.
    const slot = (fw - 0.7) / 5
    for (let k = 0; k < 34; k++) {
      const col = Math.floor(c.r(k * 3 + f.ry * 11 + 40) * 5)
      const floor = Math.floor(Math.pow(c.r(k * 5 + f.ry * 7 + 90), 1.3) * 22)
      fplane(c.glow, f, slot - 1.1, 2.2, -fw / 2 + 0.35 + slot * (col + 0.5), 10.6 + floor * 3.6, k % 5 ? '#ffd98a' : '#fff0c8', 0.06)
    }
  }
  // The crown: a setback block, a band of light under its cornice, the name on three sides.
  const cw = w * 0.74
  const cd = d * 0.74
  const C = walls(b, cw, 13, cd, tone(stone, 0.95), 0, zc, h, 0.15)
  sbox(b, cw + 1, 0.8, cd + 1, 0, h + 13.2, zc, stone, 0)
  const name = c.text ?? 'TALL CITY'
  for (const [f, fw] of [[C.front, cw], [C.left, cd], [C.right, cd]] as [Face, number][]) {
    fplane(c.dusk ? c.glow : b, f, fw - 0.6, 0.5, 0, h + 12.2, c.dusk ? '#ffd98a' : '#c9d2da', 0.06)
    const [x, z] = [f.x + Math.sin(f.ry) * 0.12, f.z + Math.cos(f.ry) * 0.12]
    c.sign(name, fw - 0.8, 6.4, x, h + 6.6, z, { ry: f.ry, bg: 'none', fg: c.dusk ? '#ffe9a8' : '#f4f6fa', border: '#22262e', px: 128 })
  }
  frustum(b, cw * 0.5, cd * 0.5, 6, 0, h + 13.6, zc, '#5f7a6a', 0.3)
  b.cyl(0.1, 0.2, 14, 0, h + 26, zc, '#c9d2da', 4)
  beacon(c, 0, h + 33.2, zc, 0.8, '#ff3a2a', 2.2, 0.5, c.r(3))
}

// ------------------------------------------------------------------ a frac job

/** Five red frac tanks side by side on a caliche pad, their manifold along the front, a water hauler backed up to them. */
const fracTanks: PropBuilder = (c) => {
  const b = c.b
  const g = 0.35
  footed(b, 23, g, 15.5, 0, -7.8, PAD, 0.2)
  for (let i = 0; i < 5; i++) {
    const x = -8 + i * 4
    const tint = i === 3 ? '#b03a2e' : '#c8322c'
    sbox(b, 2.7, 3, 11, x, g + 1.9, -8.4, tint, 0.22)
    wedge(b, 2.7, 1.6, 2.6, x, g + 0.4, -1.6, tint, 0)
    for (let k = 0; k < 4; k++) plane(b, 0.1, 2.9, x + 1.36, g + 1.9, -12.4 + k * 2.6, tone(tint, 0.75), Math.PI / 2)
    b.cyl(0.42, 0.42, 0.12, x, g + 3.42, -5, DARK, 6)
    tube(b, x - 1.25, g + 3.4, -13.6, x - 1.25, g + 4.3, -13.6, 0.04, YELLOW, 3)
    tube(b, x - 1.25, g + 4.3, -13.6, x - 1.25, g + 4.3, -3.4, 0.04, YELLOW, 3)
    b.cyl(0.32, 0.32, 0.36, x + 1.1, g + 0.32, -13, '#17181c', 6, 0, 0, Math.PI / 2)
    tube(b, x, g + 0.7, -0.3, x, g + 0.7, 0.5, 0.12, STEEL, 4)
  }
  tube(b, -9.6, g + 0.7, 0.5, 9.6, g + 0.7, 0.5, 0.2, YELLOW, 5)
  c.sign('FRAC WATER', 2.4, 0.7, 0, g + 2.6, -2.88 + 0.03, { bg: '#f4f6fa', fg: '#c8322c', rx: 0 })
  // The water hauler: a tractor and a bright steel tank.
  const tx = -c.flow * 14.6
  const col = '#1f55c9'
  sbox(b, 2.3, 2.3, 2.2, tx, g + 2.1, -3.4, col, 0.15)
  sbox(b, 2.2, 1.2, 1.8, tx, g + 1.5, -1.5, col, 0.15)
  plane(b, 1.9, 0.8, tx, g + 2.7, -2.28, '#1d2434')
  sbox(b, 1.1, 0.3, 12.4, tx, g + 0.95, -8.6, DARK, 0)
  b.cyl(1.2, 1.2, 9.4, tx, g + 2.35, -10.2, '#c9d2da', 9, Math.PI / 2)
  for (const z of [-1.4, -4.6, -12.4, -13.7]) b.cyl(0.5, 0.5, 2.4, tx, g + 0.5, z, '#17181c', 7, 0, 0, Math.PI / 2)
  for (const s of [-1, 1]) b.cyl(0.08, 0.08, 2.6, tx + s * 1.1, g + 3.4, -4.4, '#c9d2da', 4)
}

// ------------------------------------------------------------------ Friday night

/**
 * The Friday-night stadium (town.stadium, text the team) on a terrace of packed caliche 1.8 m
 * high: the land beyond a road's run-off rolls a metre or two, and a field laid flat on it is
 * half buried. Steps up from the road at the gate.
 */
const stadium: PropBuilder = (c) => {
  const lift = 1.8
  footed(c.b, 142, lift, 110, 0, -55.5, PAD, 0.3)
  for (let i = 0; i < 4; i++) sbox(c.b, 9, lift - i * 0.45, 0.6, -c.flow * 34, (lift - i * 0.45) / 2, 0.3 + i * 0.6, CONCRETE, 0)
  const y = c.y + lift * c.scale
  const up = makeCtx(c.sink, c.x, y, c.z, c.yaw, c.scale, c.text, c.seed, c.r, c.road)
  up.b = c.b
  c.b.at(c.x, y, c.z, c.yaw, c.scale)
  c.glow.at(c.x, y, c.z, c.yaw, c.scale)
  TOWN.stadium(up)
  c.b.at(c.x, c.y, c.z, c.yaw, c.scale)
  c.glow.at(c.x, c.y, c.z, c.yaw, c.scale)
}

export const PROPS: Record<string, PropBuilder> = {
  stadium,
  rig,
  flare,
  pipe_yard: pipeYard,
  pipe_rack: pipeRack,
  crusher,
  bench,
  rail_cut: railCut,
  crane,
  tall_tower: tallTower,
  frac_tanks: fracTanks,
}
