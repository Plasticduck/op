// Buildings any town can have: main-street shops, houses, a gas station, a church, a courthouse.
// A track places one as 'town.<name>' (see ../propkit.ts for what a builder is handed, and
// docs/mighty-kart/PROPS.md for the catalogue: sizes, costs, what `text` and `seed` do).
//
// Every building here stands BEHIND its origin: the origin is the middle of its front edge on
// the ground (awnings, steps and porches included), its front looks along +z at the road, and
// it runs back along -z. So a prop's `off` is the clear gap between the road and the building.
import type { Tint } from '../batch'
import { awning, beacon, bunting, cornice, CROWD, door, dome, fbox, flag, footed, fplane, fpos, frustum, gable, glass, hip, lightTower, pick, plane, prism, sbox, tone, tube, vehicle, walls, wedge, windows } from '../propkit'
import type { Face, PropBuilder, PropCtx } from '../propkit'

const BRICK = ['#a5503c', '#8f4a3a', '#b5654a', '#96584a', '#7d4638', '#b98a62', '#c9b08a'] as const
const STUCCO = ['#e9dcc3', '#d6c9b0', '#e3d3bb', '#cfc5b4', '#e8e0d0'] as const
const SIDING = ['#f1efe8', '#c9d6e3', '#e3c9c0', '#d6dcc3', '#e8d9a8', '#b9c6c9', '#e9e4d8'] as const
const ROOFS = ['#5b6470', '#6b5a45', '#8a4a3a', '#4a4f58', '#7a6a5a'] as const
const AWN = ['#c8322c', '#1f55c9', '#2f7d4f', '#e0a526', '#22262e', '#8a2f4f'] as const
const ADOBE = ['#c99a6b', '#b98556', '#d6a877', '#c18f66'] as const
const STONE = ['#d9d2c0', '#cfc6b2', '#e3dccb'] as const
const DOORS = ['#6b4a36', '#7a2f2a', '#2f5d4f', '#27405e', '#3a3f4a'] as const
const TRIM = '#efe9dc'
const CONCRETE = '#b9b6ac'
const TAR = '#4a4d55'
const STEEL = '#8b949e'
const SHOPS = ['HARDWARE', 'CAFE', 'DRUGS', 'BOOTS', 'BARBER', 'BAKERY', 'DRY GOODS', 'WESTERN WEAR', 'BOOKS', 'ANTIQUES', 'FLORIST', 'TIRES', 'JEWELRY', 'TACOS', 'SADDLERY', 'FABRICS', 'DONUTS', 'PHARMACY', 'MUSIC', 'BARBECUE'] as const

const UPF = -Math.PI / 2

/** A flat patch lying on the ground or a roof, w along x by d along z. 2 triangles. */
function flat(c: PropCtx, w: number, d: number, x: number, y: number, z: number, tint: Tint): void {
  plane(c.b, w, d, x, y, z, tint, 0, UPF)
}

/** The names a track gave, split on '|', topped up from `spare` so there are always `n`. */
function names(c: PropCtx, n: number, spare: readonly string[], k: number): string[] {
  const given = (c.text ?? '').split('|').map((s) => s.trim()).filter(Boolean)
  const out: string[] = []
  const start = Math.floor(c.r(k) * spare.length)
  for (let i = 0; i < n; i++) out.push(given[i] ?? spare[(start + i * 3) % spare.length])
  return out
}

/** A flat roof behind a parapet: tar, and a box or two of plant on it. */
function flatRoof(c: PropCtx, w: number, d: number, x: number, y: number, z: number, k: number): void {
  flat(c, w - 0.5, d - 0.5, x, y + 0.03, z, TAR)
  if (c.r(k) < 0.75) sbox(c.b, 1.6, 0.9, 1.3, x + (c.r(k + 1) - 0.5) * (w - 3), y + 0.45, z - d * 0.2, '#9aa3ad', 0.2)
  if (c.r(k + 2) < 0.4) c.b.cyl(0.18, 0.18, 1.1, x + (c.r(k + 3) - 0.5) * (w - 2), y + 0.55, z + d * 0.15, '#6a7385', 5)
}

/** A flagpole with a flag that waves. 12 m. */
function flagpole(c: PropCtx, x: number, z: number, h = 11): void {
  c.b.cyl(0.07, 0.11, h, x, h / 2, z, '#c9d2da', 5)
  c.b.ball(0.16, 0.16, 0.16, x, h + 0.1, z, '#e0a526')
  flag(c, x + 0.1, h - 0.3, z, 2.6, 1.6, (i, j) => (i < 2 && j < 2 ? '#1f3f8a' : j % 2 ? '#f4f6fa' : '#c8322c'), 0, 5, 4)
}

// ------------------------------------------------------------------ main street

/** One shopfront of a main-street block, its front wall at z = -1.5 (the awning reaches z = 0). Returns its height. */
function storefront(c: PropCtx, x: number, w: number, k: number, name: string): number {
  const b = c.b
  const d = 11
  const two = c.r(k + 1) < 0.72
  const h = two ? 7.4 + c.r(k + 2) * 1.6 : 4.9 + c.r(k + 2) * 0.9
  const brick = pick(c, BRICK, k + 3)
  const W = walls(b, w, h, d, brick, x, -1.5 - d / 2)
  const f = W.front
  const dark = tone(brick, 0.62)
  // The shopfront: a dark frame, a low bulkhead, two big panes and a door between them.
  fplane(b, f, w - 0.7, 3.1, 0, 1.6, dark, 0.03)
  const pane = (w - 0.7 - 1.5 - 0.5) / 2
  for (const s of [-1, 1]) {
    const [g, glows] = glass(c, k + 10 + s, 0.75)
    fplane(glows ? c.glow : b, f, pane, 1.95, s * (0.75 + 0.12 + pane / 2), 1.75, g, 0.07)
  }
  door(c, f, 0, 1.1, 2.35, pick(c, DOORS, k + 4), { pane: true, out: 0.06, frame: dark })
  // The sign over it.
  const bg = pick(c, ['#f1ead6', '#22262e', '#274060', '#6b1f1f', '#2f5d4f', '#f1ead6'] as const, k + 5)
  const light = bg === '#f1ead6'
  fbox(b, f, w - 0.9, 0.95, 0.14, 0, 3.85, tone(bg, 0.8))
  c.sign(name, w - 1.2, 0.75, f.x, 3.85, f.z + 0.16, { bg, fg: light ? pick(c, ['#8a1f1f', '#22262e', '#1f3f7a'] as const, k + 6) : '#f6e9c0' })
  const stripes = c.r(k + 7) < 0.5 ? Math.max(4, Math.round(w / 1.1)) : 1
  awning(b, f, 0, 3.3, w - 0.5, 1.5, 0.6, stripes > 1 ? [pick(c, AWN, k + 8), '#f4f1e6'] : pick(c, AWN, k + 8), stripes)
  // Upstairs.
  if (two) {
    const n = w > 8.6 ? 3 : 2
    windows(c, f, -w / 2 + 1.5, w / 2 - 1.5, 5.75, 1.0, 1.75, n, k + 20, { sill: true, lit: 0.45 })
    for (let i = 0; i < n; i++) fplane(b, f, 1.5, 0.3, -w / 2 + 1.5 + ((w - 3) * i) / (n - 1), 6.95, TRIM, 0.05)
  }
  cornice(b, f, w - 0.2, h + 0.25, pick(c, STONE, k + 9), 0.3, 0.42)
  for (const s of [-1, 1]) fbox(b, f, 0.36, h, 0.12, s * (w / 2 - 0.18), h / 2, tone(brick, 0.86))
  flatRoof(c, w, d, x, h - 0.35, -1.5 - d / 2, k + 30)
  // Round the back: a door and a small window, so it is not a blank box from the next street.
  door(c, W.back, w * 0.2, 1.0, 2.2, '#5a5f6a')
  windows(c, W.back, -w * 0.2, -w * 0.2, two ? 5.4 : 2.2, 0.9, 1.2, 1, k + 40)
  return h
}

const storefrontOne: PropBuilder = (c) => {
  const w = 8 + c.r(1) * 2.5
  storefront(c, 0, w, 100, names(c, 1, SHOPS, 2)[0])
}

/** Four shops in a row sharing their walls. text: 'HARDWARE|CAFE|DRUGS|BOOTS' names them left to right as you face them. */
const storefrontRow: PropBuilder = (c) => {
  const list = names(c, 4, SHOPS, 2)
  const ws = [0, 1, 2, 3].map((i) => 7.4 + c.r(10 + i) * 3)
  const total = ws.reduce((a, v) => a + v, 0)
  // Faced from the road, +x is to the right: the first name is leftmost.
  let x = -total / 2
  ws.forEach((w, i) => {
    storefront(c, x + w / 2, w, 100 + i * 60, list[i])
    x += w
  })
}

/** An old picture house: a tall brick front, a blade sign down it and a marquee over the doors. */
const theater: PropBuilder = (c) => {
  const b = c.b
  const name = c.text ?? 'RITZ'
  const w = 13
  const h = 12
  const d = 18
  const paint = pick(c, ['#d9c9a8', '#c9b08a', '#b5654a', '#e3d3bb'] as const, 1)
  const accent = pick(c, ['#b3261e', '#1f55c9', '#1f7a6a'] as const, 2)
  const W = walls(b, w, h, d, paint, 0, -2.6 - d / 2)
  const f = W.front
  // A stepped top and upright fins.
  fbox(b, f, 7, 1.6, 0.5, 0, h + 0.8, paint, -0.25, 0.1)
  fbox(b, f, 3.4, 1.2, 0.5, 0, h + 2.2, paint, -0.25)
  for (const u of [-5.6, -3.2, 3.2, 5.6]) fbox(b, f, 0.5, h - 4.4, 0.25, u, 4.4 + (h - 4.4) / 2, tone(paint, 0.82))
  fplane(b, f, w, 0.5, 0, h - 0.25, accent, 0.05)
  flatRoof(c, w, d, 0, h, -2.6 - d / 2, 5)
  // The marquee: a wedge-fronted canopy with lamps under it and the bill on both cheeks.
  sbox(b, 8.4, 1.3, 2.6, 0, 4.35, -1.3, '#f1ead6', 0.05)
  sbox(b, 8.7, 0.22, 2.8, 0, 5.05, -1.3, accent, 0)
  sbox(b, 8.7, 0.22, 2.8, 0, 3.65, -1.3, accent, 0)
  c.sign(`${name} THEATER`, 7.6, 0.95, 0, 4.35, 0.02, { bg: '#f1ead6', fg: '#22262e' })
  c.sign('NOW SHOWING', 2.3, 0.9, 4.22, 4.35, -1.3, { bg: '#f1ead6', fg: accent, ry: Math.PI / 2 })
  c.sign('NOW SHOWING', 2.3, 0.9, -4.22, 4.35, -1.3, { bg: '#f1ead6', fg: accent, ry: -Math.PI / 2 })
  for (let i = 0; i < 7; i++) plane(c.glow, 0.4, 0.4, -3.6 + i * 1.2, 3.52, -1.3, '#fff1b8', 0, Math.PI / 2)
  // The blade sign.
  fbox(b, f, 0.5, 7.2, 1.7, 0, 9.2, accent, 0)
  const letters = name.slice(0, 6).split('').join('\n')
  c.sign(letters, 1.5, 6.6, 0.27, 9.2, f.z + 0.85, { bg: tone(accent, 0.7), fg: '#fff1b8', ry: Math.PI / 2, px: 256 })
  c.sign(letters, 1.5, 6.6, -0.27, 9.2, f.z + 0.85, { bg: tone(accent, 0.7), fg: '#fff1b8', ry: -Math.PI / 2, px: 256 })
  // Doors, a ticket booth, poster cases.
  fplane(b, f, 8, 3.3, 0, 1.65, tone(paint, 0.55), 0.03)
  for (const u of [-2.6, 2.6]) {
    door(c, f, u - 0.6, 1.1, 2.4, '#5a2f22', { pane: true })
    door(c, f, u + 0.6, 1.1, 2.4, '#5a2f22', { pane: true })
  }
  fbox(b, f, 1.5, 2.6, 1.2, 0, 1.3, accent)
  const [g, glows] = glass(c, 9, 1)
  plane(glows ? c.glow : b, 1.1, 0.9, 0, 1.75, f.z + 1.24, g)
  for (const u of [-5.3, 5.3]) {
    fplane(b, f, 1.5, 2.1, u, 1.9, '#22262e', 0.05)
    fplane(c.dusk ? c.glow : b, f, 1.2, 1.8, u, 1.9, pick(c, ['#e0a526', '#5aa9d6', '#d86a1c'] as const, u + 9), 0.09)
  }
}

// ------------------------------------------------------------------ the highway strip

/** A filling station: a canopy over two pump islands, the store behind, a price sign by the road. text names the brand. */
const gasStation: PropBuilder = (c) => {
  const b = c.b
  const name = c.text ?? 'STAR FUEL'
  const col = pick(c, ['#c8322c', '#1f55c9', '#2f7d4f', '#d86a1c'] as const, 1)
  // The canopy: z 0 to -9.
  sbox(b, 16, 0.9, 9, 0, 5.55, -4.5, '#f4f6fa', 0.1)
  sbox(b, 16.2, 0.34, 9.2, 0, 5.3, -4.5, col, 0)
  c.sign(name, 6, 0.62, 0, 5.72, 0.02, { bg: '#f4f6fa', fg: col })
  c.sign(name, 6, 0.62, 0, 5.72, -9.02, { bg: '#f4f6fa', fg: col, ry: Math.PI })
  for (const x of [-6.2, 6.2]) for (const z of [-2.2, -6.8]) footed(b, 0.45, 5.1, 0.45, x, z, '#dfe3e8', 0.2)
  for (let i = 0; i < 6; i++) plane(c.glow, 1.3, 0.6, -5 + i * 2, 5.08, -4.5 + (i % 2 ? 1.6 : -1.6), '#fff8e0', 0, Math.PI / 2)
  // Two islands, two pumps on each.
  for (const z of [-2.2, -6.8]) {
    sbox(b, 12.4, 0.22, 1.3, 0, 0.11, z, CONCRETE, 0)
    for (const x of [-3, 3]) {
      sbox(b, 0.85, 1.55, 0.55, x, 1.0, z, '#f4f6fa', 0.15)
      sbox(b, 0.95, 0.3, 0.62, x, 1.9, z, col, 0)
      plane(c.dusk ? c.glow : b, 0.6, 0.4, x, 1.35, z + 0.29, c.dusk ? '#bfe6ff' : '#2a3347')
      plane(c.dusk ? c.glow : b, 0.6, 0.4, x, 1.35, z - 0.29, c.dusk ? '#bfe6ff' : '#2a3347', Math.PI)
      tube(b, x + 0.45, 1.6, z, x + 0.62, 0.7, z + 0.1, 0.04, '#22262e', 3)
      sbox(b, 0.3, 0.9, 0.3, x + 1.6, 0.67, z, '#ffd23a', 0)
    }
  }
  // The store: z -11 to -19.
  const W = walls(b, 14, 4.2, 8, pick(c, STUCCO, 2), 0, -15)
  fplane(b, W.front, 14, 0.9, 0, 3.75, col, 0.05)
  c.sign('FOOD MART', 5, 0.6, 0, 3.75, W.front.z + 0.12, { bg: col, fg: '#ffffff' })
  for (const u of [-4.4, 4.4]) {
    const [g, glows] = glass(c, u, 0.95)
    fplane(b, W.front, 4.4, 2.5, u, 1.75, '#3a3f4a', 0.04)
    fplane(glows ? c.glow : b, W.front, 4.1, 2.2, u, 1.8, g, 0.08)
  }
  door(c, W.front, 0, 1.9, 2.4, '#3a3f4a', { pane: true, frame: '#dfe3e8' })
  sbox(b, 14.4, 0.3, 8.4, 0, 4.3, -15, tone(col, 0.8), 0)
  flatRoof(c, 14, 8, 0, 4.45, -15, 6)
  sbox(b, 1.2, 1.3, 0.9, 5.6, 0.65, -10.5, '#e9edf2', 0.2)
  sbox(b, 1.0, 1.0, 0.8, -5.9, 0.5, -10.5, '#2f5d4f', 0.2)
  // The price sign, on the side the cars come from.
  const sx = -c.flow * 10.5
  footed(b, 0.4, 9.5, 0.4, sx, -1.2, '#dfe3e8', 0.2)
  sbox(b, 3.4, 4.4, 0.5, sx, 7.6, -1.2, '#f4f6fa', 0)
  for (const ry of [-Math.PI / 2, Math.PI / 2]) {
    const ox = sx + Math.sin(ry) * 0.27
    c.sign(name, 3.1, 1.5, ox, 8.9, -1.2, { bg: col, fg: '#ffffff', ry, px: 96 })
    c.sign('REGULAR 2.79\nDIESEL 3.19', 3.1, 2.3, ox, 6.85, -1.2, { bg: '#22262e', fg: '#ffd23a', ry, px: 128 })
  }
}

/** A streamlined diner: bright metal, a ribbon of windows, its name in tall letters on the roof. */
const diner: PropBuilder = (c) => {
  const b = c.b
  const name = c.text ?? 'CACTUS CAFE'
  const col = pick(c, ['#c8322c', '#1f7a8a', '#1f55c9', '#d86a1c'] as const, 1)
  const steel = '#d3dae0'
  const zc = -5.4
  // The car: a long body with rounded ends.
  sbox(b, 15, 3.5, 6.2, 0, 2.05, zc, steel, 0.18)
  for (const s of [-1, 1]) b.cyl(3.1, 3.1, 3.5, s * 7.5, 2.05, zc, steel, 10)
  footed(b, 21.2, 0.3, 6.25, 0, zc, '#3a3f4a', 0)
  // The roof: a slab with a rolled edge, and two stripes round the body.
  sbox(b, 15.4, 0.5, 6.8, 0, 4.05, zc, '#eef1f4', 0)
  for (const s of [-1, 1]) b.cyl(3.4, 3.4, 0.5, s * 7.5, 4.05, zc, '#eef1f4', 10)
  const f: Face = { x: 0, z: zc + 3.1, ry: 0 }
  fplane(b, f, 15, 0.28, 0, 1.0, col, 0.04)
  fplane(b, f, 15, 0.18, 0, 3.55, col, 0.04)
  // The ribbon of windows, and the way in.
  for (let i = 0; i < 6; i++) {
    const u = -6.4 + i * 2.1 + (i > 2 ? 2.3 : 0)
    const [g, glows] = glass(c, i, 0.9)
    fplane(b, f, 1.95, 1.5, u, 2.35, '#8b949e', 0.04)
    fplane(glows ? c.glow : b, f, 1.75, 1.3, u, 2.35, g, 0.08)
  }
  sbox(b, 2.6, 3.3, 2.3, 0, 1.95, -1.15, steel, 0.15)
  sbox(b, 3.0, 0.3, 2.6, 0, 3.75, -1.2, col, 0)
  door(c, { x: 0, z: 0, ry: 0 }, 0, 1.3, 2.4, col, { pane: true, v: 0.3, frame: '#eef1f4' })
  sbox(b, 2.6, 0.3, 0.9, 0, 0.15, 0.4, CONCRETE, 0)
  // The sign: letters standing on a frame along the roof.
  for (const u of [-5.5, 0, 5.5]) sbox(b, 0.16, 1.2, 0.16, u, 4.9, zc + 1.2, STEEL, 0)
  sbox(b, 12.4, 0.14, 0.14, 0, 4.5, zc + 1.2, STEEL, 0)
  c.sign(name, 12, 1.9, 0, 5.6, zc + 1.3, { bg: 'none', fg: col, border: '#fff6d8', px: 128 })
  c.sign(name, 12, 1.9, 0, 5.6, zc + 1.1, { bg: 'none', fg: col, border: '#fff6d8', px: 128, ry: Math.PI })
  if (c.dusk) plane(c.glow, 12.6, 0.12, 0, 4.42, zc + 1.3, '#ff6a8a')
  b.cyl(0.3, 0.3, 1.6, 6.2, 5.1, zc - 1, '#9aa3ad', 6)
}

/** A motor court: a row of rooms under a walkway roof, the office at one end, a tall sign by the road. text names it. */
const motel: PropBuilder = (c) => {
  const b = c.b
  const name = c.text ?? 'PLAINSMAN'
  const paint = pick(c, STUCCO, 1)
  const col = pick(c, ['#1f8a8a', '#d86a1c', '#c8322c', '#1f55c9'] as const, 2)
  // The rooms: x -16 to 10, their doors at z = -8.
  const W = walls(b, 26, 3.3, 7, paint, -3, -11.5)
  sbox(b, 26.6, 0.3, 9.6, -3, 3.45, -10.4, tone(col, 0.9), 0)
  flat(c, 26.2, 9.2, -3, 3.62, -10.4, '#7a7f88')
  for (let i = 0; i < 6; i++) {
    const u = -10.8 + i * 4.33
    door(c, W.front, u - 0.9, 0.95, 2.1, col)
    windows(c, W.front, u + 0.75, u + 0.75, 1.75, 1.5, 1.2, 1, i, { lit: 0.6 })
    fbox(b, W.front, 0.7, 0.45, 0.4, u + 0.75, 0.75, '#c9d2da', 0, 0.2)
    if (i < 5) sbox(b, 0.16, 3.3, 0.16, W.front.x + u + 2.16, 1.65, -6.0, '#f4f6fa', 0)
  }
  sbox(b, 26, 0.16, 2.1, -3, 0.08, -6.95, CONCRETE, 0)
  // The office: taller, glass to the road, a pitched porch.
  const O = walls(b, 7, 4.3, 8, tone(paint, 0.95), 13.5, -10)
  const [g, glows] = glass(c, 30, 1)
  fplane(b, O.front, 4.2, 2.5, -0.9, 1.75, '#3a3f4a', 0.04)
  fplane(glows ? c.glow : b, O.front, 3.9, 2.2, -0.9, 1.8, g, 0.08)
  door(c, O.front, 2.3, 1.0, 2.2, col, { pane: true })
  gable(b, 7, 8, 4.3, 2.0, tone(col, 0.9), tone(paint, 0.95), 0.6, 13.5, -10)
  c.sign('OFFICE', 2.4, 0.6, 13.5, 3.6, -5.92, { bg: '#22262e', fg: '#ffd23a' })
  // The sign: two poles, the name on an arrow-ended board, MOTEL under it, a vacancy lamp.
  const sx = -c.flow * 14
  for (const dz of [-0.9, 0.9]) footed(b, 0.3, 11.5, 0.3, sx, -2 + dz, '#dfe3e8', 0.2)
  sbox(b, 0.5, 2.2, 5.6, sx, 10.2, -2, col, 0)
  sbox(b, 0.5, 2.0, 4.4, sx, 7.9, -2, '#f4f6fa', 0)
  sbox(b, 0.46, 0.8, 3.2, sx, 6.3, -2, '#22262e', 0)
  frustum(b, 0.5, 2.6, 1.4, sx, 11.3, -2, '#ffd23a', 0)
  for (const ry of [-Math.PI / 2, Math.PI / 2]) {
    const ox = sx + Math.sin(ry) * 0.27
    c.sign(name, 5.2, 1.7, ox, 10.2, -2, { bg: col, fg: '#fff6d8', ry, px: 96 })
    c.sign('MOTEL', 4.0, 1.6, ox, 7.9, -2, { bg: '#f4f6fa', fg: '#c8322c', ry, px: 96 })
    c.sign('VACANCY', 3.0, 0.6, ox, 6.3, -2, { bg: '#22262e', fg: c.dusk ? '#7dffb0' : '#8fd6a8', ry })
  }
  vehicle(c, 'car', -8, -3.2, Math.PI * 0.5 + 0.06, undefined, 40)
  vehicle(c, 'pickup', 3.5, -3.4, -Math.PI * 0.5, undefined, 41)
}

// ------------------------------------------------------------------ civic

/** A white country church: a gabled nave, a tower over the door, a steeple and a cross. */
const church: PropBuilder = (c) => {
  const b = c.b
  const paint = pick(c, ['#f4f1e8', '#efe9dc', '#e9e4d8', '#b5654a'] as const, 1)
  const roofT = pick(c, ROOFS, 2)
  const w = 9
  const d = 17
  const zc = -3 - d / 2
  const W = walls(b, w, 6, d, paint, 0, zc)
  gable(b, w, d, 6, 4.4, roofT, paint, 0.5, 0, zc)
  // The tower stands proud of the front, the steeple on it.
  const T = walls(b, 3.6, 12.5, 3.6, paint, 0, -2.6)
  fbox(b, T.front, 4.0, 0.3, 0.2, 0, 9.2, TRIM)
  for (const f of [T.front, T.left, T.right, T.back]) fplane(b, f, 1.5, 2.0, 0, 10.9, '#3a3f4a', 0.05)
  sbox(b, 4.2, 0.35, 4.2, 0, 12.6, -2.6, TRIM, 0)
  frustum(b, 3.4, 3.4, 7.5, 0, 12.75, -2.6, roofT, 0.04)
  sbox(b, 0.16, 1.9, 0.16, 0, 21.1, -2.6, '#e0a526', 0)
  sbox(b, 1.0, 0.16, 0.16, 0, 21.4, -2.6, '#e0a526', 0)
  // The door: double, with a pointed head; steps up to it.
  door(c, T.front, -0.52, 0.95, 2.6, pick(c, DOORS, 3), { v: 0.6 })
  door(c, T.front, 0.52, 0.95, 2.6, pick(c, DOORS, 3), { v: 0.6 })
  prism(b, 2.3, 1.0, 0.12, 0, 3.3, T.front.z + 0.08, TRIM)
  fplane(b, T.front, 0.9, 0.9, 0, 6.4, c.dusk ? '#ffc56e' : '#6a4a8a', 0.05)
  sbox(b, 3.4, 0.3, 1.0, 0, 0.15, -0.5, CONCRETE, 0)
  sbox(b, 3.0, 0.3, 0.6, 0, 0.45, -0.6, CONCRETE, 0)
  // Tall coloured windows down each side.
  const stained = ['#c8322c', '#1f55c9', '#e0a526', '#2f7d4f', '#8a2f8a'] as const
  for (const f of [W.left, W.right]) {
    for (let i = 0; i < 4; i++) {
      const u = -5.4 + i * 3.6
      fplane(b, f, 1.1, 3.0, u, 3.3, TRIM, 0.05)
      fplane(c.dusk ? c.glow : b, f, 0.8, 2.7, u, 3.3, c.dusk ? '#ffd98a' : pick(c, stained, i + f.ry), 0.09)
    }
  }
  sbox(b, 0.9, 2.4, 0.9, 3.2, 9.6, zc - 5, '#8f4a3a', 0.2)
}

/** A clock face, painted once for the whole course. */
function clockFace(c: PropCtx, size: number, lx: number, ly: number, lz: number, ry: number): void {
  c.art(
    'clock',
    128,
    128,
    (g, w, h) => {
      g.fillStyle = '#f6f1e0'
      g.beginPath()
      g.arc(w / 2, h / 2, w / 2 - 2, 0, Math.PI * 2)
      g.fill()
      g.strokeStyle = '#22262e'
      g.lineWidth = 6
      g.stroke()
      g.lineWidth = 5
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2
        g.beginPath()
        g.moveTo(w / 2 + Math.sin(a) * 46, h / 2 - Math.cos(a) * 46)
        g.lineTo(w / 2 + Math.sin(a) * 54, h / 2 - Math.cos(a) * 54)
        g.stroke()
      }
      g.lineCap = 'round'
      g.lineWidth = 7
      g.beginPath()
      g.moveTo(w / 2, h / 2)
      g.lineTo(w / 2 + 24, h / 2 - 14)
      g.stroke()
      g.lineWidth = 5
      g.beginPath()
      g.moveTo(w / 2, h / 2)
      g.lineTo(w / 2 - 8, h / 2 - 44)
      g.stroke()
    },
    size,
    size,
    lx,
    ly,
    lz,
    ry,
  )
}

/** The county courthouse on its square: three floors of stone, a columned porch, a clock tower under a dome. text is the county. */
const courthouse: PropBuilder = (c) => {
  const b = c.b
  const name = c.text ?? 'COUNTY'
  const stone = pick(c, ['#d6c7a6', '#c9b08a', '#b5654a', '#dcd3bf'] as const, 1)
  const trim = stone === '#b5654a' ? '#e3dccb' : tone(stone, 1.12)
  const roofT = pick(c, ['#5f7a6a', '#5b6470', '#7a4a3a'] as const, 2)
  const w = 28
  const d = 18
  const h = 11.5
  const zc = -4.6 - d / 2
  const W = walls(b, w, h, d, stone, 0, zc)
  sbox(b, w + 0.5, 1.2, d + 0.5, 0, 0.6, zc, tone(stone, 0.8), 0.1)
  sbox(b, w + 0.8, 0.5, d + 0.8, 0, h + 0.1, zc, trim, 0)
  hip(b, w + 0.4, d + 0.4, 2.6, 0, h + 0.35, zc, roofT, 0.5)
  // Windows: three floors, front and sides; the back gets two floors.
  for (let fl = 0; fl < 3; fl++) {
    const v = 2.7 + fl * 3.3
    for (const s of [-1, 1]) windows(c, W.front, s * 6.6, s * 12.4, v, 1.2, fl === 2 ? 1.7 : 2.1, 3, fl * 4 + s, { lit: 0.35, frame: trim })
    windows(c, W.left, -6, 6, v, 1.2, fl === 2 ? 1.7 : 2.1, 4, fl * 4 + 20, { lit: 0.3, frame: trim })
    windows(c, W.right, -6, 6, v, 1.2, fl === 2 ? 1.7 : 2.1, 4, fl * 4 + 40, { lit: 0.3, frame: trim })
    if (fl) windows(c, W.back, -11, 11, v, 1.2, 1.9, 6, fl * 4 + 60, { lit: 0.3, frame: trim })
  }
  for (const f of [W.front, W.left, W.right, W.back]) fplane(b, f, f === W.front || f === W.back ? w : d, 0.35, 0, 7.55, trim, 0.04)
  // The porch: steps, four columns two floors tall, the county's name, a pediment.
  const pz = W.front.z
  sbox(b, 10.4, 0.5, 4.6, 0, 0.25, pz + 2.3, CONCRETE, 0.05)
  sbox(b, 9.6, 0.5, 3.6, 0, 0.75, pz + 1.8, CONCRETE, 0.05)
  sbox(b, 9.0, 0.45, 2.8, 0, 1.22, pz + 1.4, trim, 0.05)
  sbox(b, 9.4, 8.6, 1.2, 0, 1.45 + 4.3, pz + 0.6, tone(stone, 0.96), 0.1)
  for (const u of [-3.6, -1.2, 1.2, 3.6]) {
    b.cyl(0.36, 0.44, 7.2, u, 5.05, pz + 2.3, trim, 7)
    sbox(b, 1.0, 0.3, 1.0, u, 8.8, pz + 2.3, trim, 0)
  }
  sbox(b, 9.6, 1.1, 2.9, 0, 9.5, pz + 1.45, trim, 0.05)
  c.sign(name, 8.8, 0.95, 0, 9.5, pz + 2.92, { bg: '#e9e2d0', fg: '#3a3428', sub: 'COURTHOUSE', px: 96 })
  prism(b, 10.2, 2.1, 3.0, 0, 10.05, pz + 1.45, trim)
  plane(b, 5.2, 0.9, 0, 10.75, pz + 2.97, tone(stone, 0.9))
  door(c, { x: 0, z: pz + 1.2, ry: 0 }, -0.75, 1.3, 3.0, '#5a3a22', { v: 1.45, pane: true })
  door(c, { x: 0, z: pz + 1.2, ry: 0 }, 0.75, 1.3, 3.0, '#5a3a22', { v: 1.45, pane: true })
  for (const u of [-2.9, 2.9]) windows(c, { x: 0, z: pz + 1.2, ry: 0 }, u, u, 6.6, 1.1, 2.0, 1, u, { frame: trim, lit: 0.6 })
  // The tower: square, a clock on every side, an eight-sided drum, the dome and its lantern.
  const ty = h + 1.6
  const T = walls(b, 6.4, 7.4, 6.4, stone, 0, zc, ty)
  sbox(b, 7.0, 0.4, 7.0, 0, ty + 7.5, zc, trim, 0)
  for (const f of [T.front, T.left, T.right, T.back]) {
    const [x, z] = fpos(f, 0, 0.1)
    clockFace(c, 3.0, x, ty + 5.0, z, f.ry)
    fplane(b, f, 1.2, 2.0, -1.5, ty + 1.9, '#3a3f4a', 0.05)
    fplane(b, f, 1.2, 2.0, 1.5, ty + 1.9, '#3a3f4a', 0.05)
  }
  b.cyl(2.9, 3.1, 2.4, 0, ty + 8.9, zc, trim, 8)
  dome(b, 3.2, 3.4, 0, ty + 10.1, zc, roofT, 10, 0.15)
  b.cyl(0.7, 0.8, 1.5, 0, ty + 14.0, zc, trim, 6)
  dome(b, 0.9, 0.9, 0, ty + 14.75, zc, roofT, 8)
  b.cyl(0.05, 0.05, 2.0, 0, ty + 16.4, zc, '#e0a526', 4)
  flagpole(c, 10.5, -2.5, 12)
}

/** A school: two floors of brick and tall windows, a stone doorway with its name, the gym, a bus. */
const school: PropBuilder = (c) => {
  const b = c.b
  const name = c.text ?? 'HIGH SCHOOL'
  const brick = pick(c, BRICK, 1)
  const stone = pick(c, STONE, 2)
  const w = 34
  const d = 12
  const h = 8.2
  const zc = -4 - d / 2
  const W = walls(b, w, h, d, brick, -6, zc)
  sbox(b, w + 0.4, 0.5, d + 0.4, -6, h + 0.1, zc, stone, 0)
  flatRoof(c, w, d, -6, h + 0.35, zc, 3)
  for (let fl = 0; fl < 2; fl++) {
    const v = 2.4 + fl * 3.7
    windows(c, W.front, -15, -5.2, v, 1.9, 2.2, 4, fl * 5, { bars: true, lit: 0.3 })
    windows(c, W.front, 5.2, 15, v, 1.9, 2.2, 4, fl * 5 + 2, { bars: true, lit: 0.3 })
    windows(c, W.left, -3.4, 3.4, v, 1.9, 2.2, 2, fl * 5 + 30, { lit: 0.3 })
    windows(c, W.back, -14, 14, v, 1.9, 2.2, 7, fl * 5 + 50, { lit: 0.3 })
  }
  fplane(b, W.front, w, 0.3, 0, 4.25, stone, 0.04)
  // The doorway: a stone bay standing forward, two floors tall.
  const E = walls(b, 7.6, h + 1.4, 1.6, stone, -6, W.front.z + 0.8)
  fplane(b, E.front, 5.2, 3.4, 0, 2.0, tone(stone, 0.7), 0.04)
  door(c, E.front, -1.2, 1.5, 2.7, '#3a3f4a', { pane: true, v: 0.3 })
  door(c, E.front, 1.2, 1.5, 2.7, '#3a3f4a', { pane: true, v: 0.3 })
  windows(c, E.front, 0, 0, 6.2, 3.6, 2.0, 1, 9, { bars: true, lit: 0.6 })
  c.sign(name, 6.6, 0.8, -6, h + 0.55, E.front.z + 0.06, { bg: '#e9e2d0', fg: '#3a3428' })
  sbox(b, 8.4, 0.3, 3.4, -6, 0.15, W.front.z + 2.3, CONCRETE, 0)
  // The gym: a taller hall with a low arched roof.
  const G = walls(b, 15, 9.5, 17, tone(brick, 0.94), 19, -6 - 8.5)
  gable(b, 15, 17, 9.5, 1.9, '#9aa3ad', tone(brick, 0.94), 0.3, 19, -6 - 8.5)
  windows(c, G.front, -4.6, 4.6, 7.2, 1.6, 1.5, 3, 70, { lit: 0.5 })
  door(c, G.front, 0, 2.4, 2.6, '#7a2f2a')
  windows(c, G.right, -6, 6, 7.2, 1.6, 1.5, 4, 80, { lit: 0.5 })
  flagpole(c, -14.5, -1.8, 11)
  vehicle(c, 'bus', 7.5, -2.4, Math.PI / 2, '#f0b323', 5)
}

/** A stone bank with a temple front. text is its name. */
const bank: PropBuilder = (c) => {
  const b = c.b
  const name = c.text ?? 'FIRST STATE BANK'
  const stone = pick(c, STONE, 1)
  const dark = tone(stone, 0.82)
  const w = 13
  const d = 15
  const h = 8.4
  const zc = -3.6 - d / 2
  const W = walls(b, w, h, d, stone, 0, zc)
  sbox(b, w + 0.6, 0.9, d + 0.6, 0, 0.45, zc, dark, 0.1)
  sbox(b, w + 0.7, 0.6, d + 0.7, 0, h + 0.2, zc, stone, 0)
  flatRoof(c, w, d, 0, h + 0.5, zc, 2)
  // Steps, four columns, the name across the frieze, a pediment.
  sbox(b, 11.6, 0.4, 3.6, 0, 0.2, -1.8, CONCRETE, 0.05)
  sbox(b, 10.8, 0.4, 2.9, 0, 0.6, -2.15, stone, 0.05)
  for (const u of [-4.2, -1.4, 1.4, 4.2]) {
    b.cyl(0.4, 0.5, 6.0, u, 3.8, -1.5, stone, 8)
    sbox(b, 1.15, 0.3, 1.15, u, 6.95, -1.5, stone, 0)
  }
  sbox(b, 10.8, 1.3, 3.2, 0, 7.75, -2.0, stone, 0.05)
  c.sign(name, 9.6, 0.85, 0, 7.75, -0.38, { bg: '#e6dfcc', fg: '#3a3428' })
  prism(b, 11.4, 2.2, 3.3, 0, 8.4, -2.0, stone)
  plane(b, 6, 0.9, 0, 9.0, -0.33, dark)
  // Bronze doors, tall windows with dark surrounds.
  door(c, W.front, -0.8, 1.4, 3.2, '#6a5226', { v: 0.8, pane: true, frame: dark })
  door(c, W.front, 0.8, 1.4, 3.2, '#6a5226', { v: 0.8, pane: true, frame: dark })
  for (const u of [-4.4, 4.4]) windows(c, W.front, u, u, 4.1, 1.6, 4.4, 1, u, { frame: dark, bars: true, lit: 0.7 })
  for (const f of [W.left, W.right]) windows(c, f, -5, 5, 4.3, 1.6, 4.4, 4, f.ry * 3, { frame: dark, bars: true, lit: 0.5 })
  // The drive-through lane on one side.
  sbox(b, 5, 0.35, 6, -9.2, 3.5, zc + 2, dark, 0)
  for (const z of [zc - 0.4, zc + 4.4]) sbox(b, 0.3, 3.4, 0.3, -11.4, 1.7, z, '#dfe3e8', 0.2)
  c.sign('DRIVE THRU', 3.2, 0.5, -9.2, 3.5, zc + 5.02, { bg: '#27405e', fg: '#ffffff' })
}

/** A fire station: red doors, one standing open with an engine's nose in it, a hose tower behind. text names it. */
const fireStation: PropBuilder = (c) => {
  const b = c.b
  const name = c.text ?? 'FIRE DEPT'
  const brick = pick(c, BRICK, 1)
  const stone = pick(c, STONE, 2)
  const w = 17
  const d = 15
  const h = 7
  const zc = -6 - d / 2
  const W = walls(b, w, h, d, brick, 0, zc)
  cornice(b, W.front, w, h + 0.2, stone, 0.3, 0.45)
  flatRoof(c, w, d, 0, h - 0.2, zc, 3)
  fplane(b, W.front, w - 1, 1.0, 0, 5.75, stone, 0.04)
  c.sign(name, 11, 0.8, 0, 5.75, W.front.z + 0.1, { bg: '#e6dfcc', fg: '#8a1f1f' })
  // Three bays: the middle one open.
  for (let i = 0; i < 3; i++) {
    const u = -5.2 + i * 5.2
    fplane(b, W.front, 4.4, 4.5, u, 2.25, stone, 0.04)
    if (i === 1) {
      fplane(b, W.front, 4.0, 4.3, u, 2.15, '#15171c', 0.07)
    } else {
      fplane(b, W.front, 4.0, 4.3, u, 2.15, '#c8322c', 0.07)
      const [g, glows] = glass(c, i, 0.5)
      fplane(glows ? c.glow : b, W.front, 3.4, 0.7, u, 3.2, g, 0.1)
      for (const v of [1.0, 2.1]) fplane(b, W.front, 4.0, 0.06, u, v, '#8a1f1f', 0.1)
    }
  }
  // The engine, half out of its bay.
  const ez = W.front.z - 1.4
  sbox(b, 2.5, 2.3, 6.4, 0, 1.75, ez, '#c8322c', 0.1)
  sbox(b, 2.54, 0.22, 6.44, 0, 1.25, ez, '#f4f6fa', 0)
  plane(b, 2.1, 0.8, 0, 2.3, ez + 3.21, '#3b4a5e')
  sbox(b, 2.56, 0.3, 0.2, 0, 0.65, ez + 3.25, '#c9d2da', 0)
  sbox(b, 1.4, 0.22, 0.4, 0, 3.0, ez + 2.4, '#1f55c9', 0)
  b.cyl(0.5, 0.5, 2.56, 0, 0.5, ez + 2.0, '#1c1e24', 8, 0, 0, Math.PI / 2)
  for (const s of [-1, 1]) plane(c.dusk ? c.glow : b, 0.36, 0.2, s * 0.85, 1.1, ez + 3.22, '#f6f1d2')
  flat(c, w - 1, 6, 0, 0.02, -3, CONCRETE)
  // The hose tower.
  const T = walls(b, 3.4, 13, 3.4, tone(brick, 0.92), w / 2 - 1.7, zc - d / 2 + 1.7)
  for (const f of [T.front, T.right]) fplane(b, f, 1.4, 2.2, 0, 11.2, '#3a3f4a', 0.05)
  sbox(b, 3.9, 0.4, 3.9, w / 2 - 1.7, 13.1, zc - d / 2 + 1.7, stone, 0)
  flagpole(c, -w / 2 - 1.5, -2, 10)
}

// ------------------------------------------------------------------ houses

/** A long, low brick ranch house under a hip roof, with a garage at one end. */
const houseRanch: PropBuilder = (c) => {
  const b = c.b
  const brick = pick(c, [...BRICK, ...STUCCO] as const, 1)
  const roofT = pick(c, ROOFS, 2)
  const flip = c.r(3) < 0.5 ? -1 : 1
  const zc = -2 - 4.5
  const W = walls(b, 17, 2.9, 9, brick, 0, zc)
  hip(b, 18.4, 10.4, 2.3, 0, 2.9, zc, roofT, 0.55)
  sbox(b, 18.2, 0.16, 10.2, 0, 2.92, zc, TRIM, 0)
  // The garage door, the front door set back under the eave, a picture window, bedrooms.
  fplane(b, W.front, 5.0, 2.3, flip * 5.6, 1.15, TRIM, 0.05)
  for (let i = 0; i < 3; i++) fplane(b, W.front, 4.8, 0.05, flip * 5.6, 0.6 + i * 0.6, tone(TRIM, 0.8), 0.09)
  door(c, W.front, flip * 1.4, 1.0, 2.1, pick(c, DOORS, 4), { pane: true })
  windows(c, W.front, -flip * 1.6, -flip * 1.6, 1.6, 2.4, 1.4, 1, 5, { bars: true, lit: 0.7 })
  windows(c, W.front, -flip * 5, -flip * 7, 1.7, 1.1, 1.1, 2, 6, { lit: 0.4 })
  windows(c, W.back, -6, 6, 1.7, 1.2, 1.1, 4, 7, { lit: 0.4 })
  windows(c, flip > 0 ? W.left : W.right, 0, 0, 1.7, 1.2, 1.1, 1, 8)
  sbox(b, 1.1, 1.9, 1.1, -flip * 3.4, 4.3, zc - 1, tone(brick, 0.85), 0.2)
  sbox(b, 2.4, 0.16, 1.2, flip * 1.4, 0.08, -1.4, CONCRETE, 0)
  flat(c, 5.2, 2.0, flip * 5.6, 0.02, -1.0, CONCRETE)
}

/** A bungalow: gable to the street, a deep porch on tapered posts. */
const houseBungalow: PropBuilder = (c) => {
  const b = c.b
  const paint = pick(c, SIDING, 1)
  const roofT = pick(c, ROOFS, 2)
  const trim = paint === '#f1efe8' ? '#c9d6e3' : TRIM
  const zc = -2.6 - 5
  const W = walls(b, 9, 3.2, 10, paint, 0, zc)
  sbox(b, 9.2, 0.5, 10.2, 0, 0.25, zc, '#8a8478', 0)
  gable(b, 9, 10, 3.2, 2.9, roofT, paint, 0.6, 0, zc)
  fplane(b, W.front, 1.0, 0.8, 0, 4.7, tone(paint, 0.7), 0.05)
  // The porch: a floor, a low gable of its own on three posts.
  sbox(b, 8.6, 0.45, 2.6, 0, 0.22, -1.3, '#9a8f80', 0.05)
  gable(b, 8.8, 2.7, 2.75, 1.5, roofT, paint, 0.3, 0, -1.3)
  for (const u of [-3.9, 0.9, 3.9]) {
    sbox(b, 0.6, 1.0, 0.6, u, 0.95, -0.4, '#8f4a3a', 0.1)
    frustum(b, 0.42, 0.42, 1.35, u, 1.45, -0.4, trim, 0.6)
  }
  sbox(b, 1.6, 0.22, 0.7, -1.5, 0.11, 0.0, CONCRETE, 0)
  door(c, W.front, -1.5, 1.0, 2.1, pick(c, DOORS, 3), { pane: true, v: 0.45, frame: trim })
  windows(c, W.front, 2.2, 2.2, 1.95, 1.9, 1.4, 1, 4, { bars: true, frame: trim, lit: 0.7 })
  for (const f of [W.left, W.right]) windows(c, f, -2.6, 2.6, 1.95, 1.1, 1.4, 2, f.ry + 5, { frame: trim })
  sbox(b, 0.9, 5.6, 0.7, 4.75, 2.8, zc + 1.5, '#8f4a3a', 0.15)
}

/** A two-storey farmhouse: the roof ridge along the road, a porch right across the front, a brick chimney. */
const houseTwoStory: PropBuilder = (c) => {
  const b = c.b
  const paint = pick(c, SIDING, 1)
  const roofT = pick(c, ROOFS, 2)
  const zc = -2.4 - 4
  const W = walls(b, 9.5, 6.0, 8, paint, 0, zc)
  sbox(b, 9.7, 0.5, 8.2, 0, 0.25, zc, '#8a8478', 0)
  gable(b, 8, 9.5, 6.0, 2.6, roofT, paint, 0.5, 0, zc, Math.PI / 2)
  // The porch.
  sbox(b, 9.5, 0.45, 2.4, 0, 0.22, -1.2, '#9a8f80', 0.05)
  wedge(b, 10, 0.8, 2.7, 0, 3.0, -1.15, roofT)
  for (const u of [-4.4, -1.5, 1.5, 4.4]) sbox(b, 0.18, 2.6, 0.18, u, 1.75, -0.2, TRIM, 0)
  sbox(b, 9.2, 0.1, 0.1, 0, 1.35, -0.2, TRIM, 0)
  sbox(b, 1.8, 0.22, 0.7, 0, 0.11, 0.1, CONCRETE, 0)
  door(c, W.front, 0, 1.0, 2.15, pick(c, DOORS, 3), { pane: true, v: 0.45 })
  windows(c, W.front, -2.9, 2.9, 1.95, 1.1, 1.6, 2, 4, { bars: true, lit: 0.6 })
  windows(c, W.front, -2.9, 2.9, 4.7, 1.1, 1.5, 3, 5, { bars: true, lit: 0.5 })
  for (const f of [W.left, W.right]) {
    windows(c, f, -1.8, 1.8, 1.95, 1.0, 1.5, 2, f.ry + 6)
    windows(c, f, 0, 0, 4.7, 1.0, 1.4, 1, f.ry + 7)
    fplane(b, f, 0.8, 0.8, 0, 7.2, tone(paint, 0.7), 0.05)
  }
  sbox(b, 1.0, 9.6, 0.8, 5.1, 4.8, zc - 1, '#8f4a3a', 0.15)
  // A lean-to on the back.
  walls(b, 6, 2.8, 3, tone(paint, 0.96), -1.5, zc - 5.5)
  wedge(b, 6.4, 1.0, 3.4, -1.5, 2.8, zc - 5.5, roofT, Math.PI)
}

/** Round log ends poking out under an adobe parapet. 12 triangles each. */
function vigas(c: PropCtx, f: Face, u0: number, u1: number, v: number, n: number): void {
  for (let i = 0; i < n; i++) fbox(c.b, f, 0.22, 0.22, 0.7, u0 + ((u1 - u0) * i) / (n - 1), v, '#6b4a36', -0.1)
}

/** An adobe house: thick walls, a soft parapet, vigas, a turquoise door under a little portal. */
const houseAdobe: PropBuilder = (c) => {
  const b = c.b
  const mud = pick(c, ADOBE, 1)
  const blue = pick(c, ['#2f9a9a', '#3f7fbf', '#1f8a8a'] as const, 2)
  const zc = -2.2 - 4.5
  const W = walls(b, 11, 3.5, 9, mud, 1, zc, 0, 0.2)
  sbox(b, 11.4, 0.5, 9.4, 1, 3.6, zc, tone(mud, 1.05), 0.1)
  flat(c, 10.4, 8.4, 1, 3.87, zc, tone(mud, 0.8))
  // A lower wing to one side.
  const V = walls(b, 5, 2.8, 6, tone(mud, 0.96), -6.6, zc + 0.6, 0, 0.2)
  sbox(b, 5.4, 0.4, 6.4, -6.6, 2.9, zc + 0.6, mud, 0.1)
  vigas(c, W.front, -4.4, 4.4, 3.0, 6)
  vigas(c, V.front, -1.6, 1.6, 2.35, 3)
  // The portal: a flat roof on two posts over the door.
  sbox(b, 5.2, 0.28, 2.3, 1.6, 2.7, -1.15, tone(mud, 0.9), 0)
  for (const u of [-0.8, 4.0]) b.cyl(0.14, 0.16, 2.6, u, 1.3, -0.3, '#6b4a36', 6)
  door(c, W.front, 0.6, 1.0, 2.1, blue, { frame: tone(blue, 0.7) })
  windows(c, W.front, -3.2, -3.2, 1.7, 1.2, 1.2, 1, 3, { frame: blue, bars: true, lit: 0.7 })
  windows(c, W.front, 3.7, 3.7, 1.7, 0.9, 1.2, 1, 4, { frame: blue, lit: 0.5 })
  windows(c, V.front, 0, 0, 1.5, 1.1, 1.0, 1, 5, { frame: blue, bars: true })
  windows(c, W.right, 0, 0, 1.7, 1.0, 1.1, 1, 6, { frame: blue })
  // A string of chiles by the door, a beehive chimney on the roof.
  fplane(b, W.front, 0.22, 1.1, 1.75, 1.6, '#b3261e', 0.1)
  frustum(b, 1.0, 1.0, 1.5, 4.6, 3.85, zc - 2.5, mud, 0.5)
}

/** A single-wide mobile home, side on to the road: skirting, a little deck, a propane tank. */
const mobileHome: PropBuilder = (c) => {
  const b = c.b
  const paint = pick(c, ['#f1efe8', '#e8e0c8', '#d6dcc3', '#c9d6e3'] as const, 1)
  const band = pick(c, ['#1f8a8a', '#8a4a3a', '#5b6470', '#c8a23a'] as const, 2)
  const zc = -2 - 2.1
  footed(b, 16.6, 0.7, 4.0, 0, zc, '#8b8f96', 0)
  const W = walls(b, 16.8, 2.6, 4.2, paint, 0, zc, 0.7)
  sbox(b, 17.0, 0.18, 4.5, 0, 3.4, zc, '#c9d2da', 0)
  sbox(b, 16.4, 0.14, 3.2, 0, 3.52, zc, '#b9c2c9', 0)
  for (const f of [W.front, W.back]) fplane(b, f, 16.8, 0.4, 0, 1.25, band, 0.04)
  door(c, W.front, -1.6, 0.9, 2.0, tone(paint, 0.9), { pane: true, v: 0.75, frame: '#8b949e' })
  windows(c, W.front, -6, -6, 2.25, 1.7, 1.0, 1, 3, { frame: '#8b949e', lit: 0.7 })
  windows(c, W.front, 2.6, 6.2, 2.25, 1.2, 1.0, 2, 4, { frame: '#8b949e' })
  windows(c, W.back, -6, 6, 2.25, 1.2, 1.0, 4, 5, { frame: '#8b949e' })
  fbox(b, W.front, 0.7, 0.45, 0.5, 6.2, 1.55, '#c9d2da', 0, 0.2)
  // A deck and its steps, an awning over the door.
  sbox(b, 3.0, 0.14, 1.7, -1.6, 0.72, -1.1, '#8a6a4a', 0)
  for (const [u, z] of [[-3.0, -0.35], [-0.2, -0.35]]) sbox(b, 0.12, 1.7, 0.12, u, 0.85, z, '#7a5a3c', 0)
  sbox(b, 2.9, 0.08, 0.08, -1.6, 1.66, -0.35, '#7a5a3c', 0)
  sbox(b, 1.0, 0.4, 0.5, 0.4, 0.2, -1.0, '#8a6a4a', 0)
  awning(b, W.front, -1.6, 3.05, 2.6, 1.3, 0.35, '#c9d2da')
  // Propane, and an aerial.
  b.cyl(0.42, 0.42, 1.9, 6.5, 0.75, -0.9, '#f4f6fa', 8, 0, 0, Math.PI / 2)
  for (const u of [5.9, 7.1]) sbox(b, 0.1, 0.4, 0.5, u, 0.2, -0.9, '#8b949e', 0)
  b.cyl(0.03, 0.03, 2.6, -7.6, 4.7, zc, '#8b949e', 3)
  sbox(b, 1.2, 0.04, 0.04, -7.6, 5.7, zc, '#8b949e', 0)
}

// ------------------------------------------------------------------ farm town

/** A feed store: a tin shed behind a tall painted false front, a loading dock with sacks on it. text names it. */
const feedStore: PropBuilder = (c) => {
  const b = c.b
  const name = c.text ?? 'FEED & SEED'
  const metal = pick(c, ['#b9c2c9', '#c9bfa6', '#a8b3a0', '#b9a08a'] as const, 1)
  const front = pick(c, ['#e9dcc3', '#8a2f2a', '#f1efe8', '#2f5d4f'] as const, 2)
  const light = front === '#e9dcc3' || front === '#f1efe8'
  const w = 14
  const d = 18
  const zc = -4.0 - d / 2
  walls(b, w, 4.6, d, metal, 0, zc)
  gable(b, w, d, 4.6, 2.6, '#8b949e', metal, 0.4, 0, zc)
  // The false front, taller than the shed behind it.
  sbox(b, w + 0.8, 8.4, 0.5, 0, 4.2, -3.2, front, 0.14)
  sbox(b, w + 1.3, 0.4, 0.9, 0, 8.5, -3.2, tone(front, 0.75), 0)
  const f: Face = { x: 0, z: -2.95, ry: 0 }
  c.sign(name, 11.5, 2.1, 0, 6.7, f.z + 0.06, { bg: front, fg: light ? '#8a1f1f' : '#f6e9c0', px: 128 })
  // The dock, its roof on posts, steps at one end.
  sbox(b, w + 0.8, 1.1, 2.95, 0, 0.55, -1.48, '#8a6a4a', 0.2)
  sbox(b, w + 1.2, 0.16, 3.3, 0, 4.55, -1.5, '#8b949e', 0, 0, 0.08)
  for (const u of [-7, -2.4, 2.4, 7]) sbox(b, 0.2, 3.3, 0.2, u, 2.75, -0.2, '#7a5a3c', 0)
  for (let i = 0; i < 3; i++) sbox(b, 1.6, 0.37, 0.5, 8.6, 0.18 + i * 0.37, -0.6 - i * 0.5, '#8a6a4a', 0)
  // A big sliding door, a window, a small door.
  fplane(b, f, 3.8, 3.2, -1.5, 2.7, tone(front, 0.6), 0.04)
  fplane(b, f, 3.5, 2.9, -1.5, 2.6, '#7a2f2a', 0.08)
  fplane(b, f, 0.1, 2.9, -1.5, 2.6, '#5a1f1c', 0.11)
  windows(c, f, 3.3, 3.3, 2.9, 1.7, 1.3, 1, 3, { bars: true, lit: 0.8 })
  door(c, f, 5.6, 0.95, 2.1, '#5a3a22', { v: 1.1 })
  // Sacks, a bale, a drum.
  for (let i = 0; i < 5; i++) sbox(b, 0.9, 0.3, 0.55, -5.4 + (i % 2) * 0.25, 1.25 + i * 0.3, -1.0, i % 2 ? '#d9c9a0' : '#cdbb8e', 0, 0.1 * i)
  sbox(b, 1.2, 0.5, 0.6, -3.9, 1.35, -0.8, '#d9b24c', 0)
  b.cyl(0.3, 0.3, 0.9, 1.2, 1.55, -0.7, '#2f5d8a', 7)
}

/** The farmers' co-op: a tall tin headhouse, three steel bins fed from its top, the office and its sign. text names it. */
const coop: PropBuilder = (c) => {
  const b = c.b
  const name = c.text ?? 'FARMERS CO-OP'
  const tin = pick(c, ['#c3ccd3', '#b9c2c9', '#cfc9b8'] as const, 1)
  const zc = -9
  // The headhouse and its cap.
  const H = walls(b, 7.5, 24, 7.5, tin, -7, zc)
  gable(b, 7.5, 7.5, 24, 1.8, '#8b949e', tin, 0.3, -7, zc)
  walls(b, 3.4, 4.5, 3.4, tone(tin, 0.94), -7, zc, 25.2)
  gable(b, 3.4, 3.4, 29.7, 1.0, '#8b949e', tone(tin, 0.94), 0.2, -7, zc)
  for (let i = 0; i < 4; i++) fplane(b, H.front, 7.5, 0.08, 0, 4 + i * 5.5, tone(tin, 0.8), 0.04)
  windows(c, H.front, 0, 0, 21, 1.0, 1.2, 1, 2, { frame: '#8b949e' })
  windows(c, H.front, 0, 0, 3, 1.0, 1.2, 1, 3, { frame: '#8b949e', lit: 0.9 })
  c.sign('CO-OP', 6.2, 2.0, -7, 14, H.front.z + 0.08, { bg: 'none', fg: '#9a1f1f', border: '#f4f1e6', px: 128 })
  // Three bins: ribbed steel, cone roofs, a conveyor along their tops.
  for (let i = 0; i < 3; i++) {
    const x = 2.6 + i * 8
    // 3 m of each bin is under the ground, for a co-op on a slope.
    b.cyl(3.7, 3.7, 16, x, 5, zc, i % 2 ? '#c9d2da' : '#bfc8cf', 10)
    for (const y of [4.4, 8.8]) b.cyl(3.76, 3.76, 0.14, x, y, zc, '#9aa3ad', 10)
    b.cone(3.9, 2.3, x, 14.15, zc, '#aab3ba', 10)
    b.cyl(0.4, 0.4, 0.7, x, 15.5, zc, '#8b949e', 6)
    sbox(b, 0.5, 13, 0.12, x, 6.5, zc + 3.76, '#8b949e', 0)
  }
  sbox(b, 21.5, 0.9, 1.0, 9, 16.2, zc, tone(tin, 0.9), 0)
  tube(b, -3.3, 22, zc, -1.4, 16.4, zc, 0.35, '#8b949e', 5)
  tube(b, -3.3, 9, zc + 1, 0.4, 2, zc + 3.4, 0.22, '#8b949e', 4)
  // The office, with the scale out front.
  const O = walls(b, 10, 3.5, 7, pick(c, STUCCO, 4), -17.5, -4.5)
  sbox(b, 10.6, 0.3, 7.6, -17.5, 3.6, -4.5, '#8a4a3a', 0)
  flatRoof(c, 10, 7, -17.5, 3.72, -4.5, 5)
  door(c, O.front, 2.6, 1.0, 2.1, '#3a3f4a', { pane: true })
  windows(c, O.front, -3, 0, 1.8, 1.7, 1.3, 2, 6, { bars: true, lit: 0.8 })
  windows(c, O.right, 0, 0, 1.8, 1.7, 1.3, 1, 7)
  c.sign(name, 8.6, 0.95, -17.5, 4.35, -0.9, { bg: '#f1ead6', fg: '#2f5d4f' })
  sbox(b, 8.9, 1.15, 0.2, -17.5, 4.35, -1.02, '#8b949e', 0)
  for (const u of [-21, -14]) sbox(b, 0.16, 0.8, 0.16, u, 4.0, -1.02, '#8b949e', 0)
  flat(c, 9, 3.4, -4, 0.03, -2.2, '#8a8f96')
}

/** A cluster of corrugated grain bins with an auger between them. */
const grainBins: PropBuilder = (c) => {
  const b = c.b
  const sizes: [number, number, number, number][] = [
    [-6.5, -6.5, 4.4, 11],
    [3.2, -5.5, 3.4, 8.5],
    [9.6, -8.5, 2.6, 6.5],
  ]
  sizes.forEach(([x, z, r, h], i) => {
    b.cyl(r, r, h + 3, x, h / 2 - 1.5, z, i % 2 ? '#c9d2da' : '#bcc5cc', 10)
    for (let y = 3.2; y < h - 1; y += 3.2) b.cyl(r + 0.06, r + 0.06, 0.12, x, y, z, '#9aa3ad', 10)
    b.cone(r + 0.25, r * 0.55, x, h + r * 0.275, z, '#aab3ba', 10)
    b.cyl(0.3, 0.3, 0.5, x, h + r * 0.55 + 0.2, z, '#8b949e', 6)
    plane(b, 1.0, 1.8, x, 1.1, z + r + 0.05, '#8b949e')
    sbox(b, 0.45, h, 0.1, x + r * 0.7, h / 2, z + r * 0.72, '#8b949e', 0, -0.78)
  })
  tube(b, -1.5, 0.8, -1.5, 2.8, 9.6, -5.2, 0.24, '#d86a1c', 5)
  sbox(b, 1.4, 0.7, 1.0, -1.7, 0.5, -1.3, '#d86a1c', 0)
  b.cyl(0.3, 0.3, 0.3, -2.3, 0.3, -1.3, '#1c1e24', 7, 0, 0, Math.PI / 2)
}

/** A tin warehouse with roll-up doors and its name along the front. */
const warehouse: PropBuilder = (c) => {
  const b = c.b
  const name = c.text ?? 'SUPPLY CO'
  const tin = pick(c, ['#c9bfa6', '#b9c2c9', '#a8b3a0', '#d6dcc3', '#9aa9b8'] as const, 1)
  const band = pick(c, ['#1f55c9', '#8a2f2a', '#2f5d4f', '#d86a1c'] as const, 2)
  const w = 26
  const d = 18
  const zc = -1.6 - d / 2
  const W = walls(b, w, 6.6, d, tin, 0, zc)
  gable(b, d, w, 6.6, 1.7, '#9aa3ad', tin, 0.3, 0, zc, Math.PI / 2)
  fplane(b, W.front, w, 1.3, 0, 5.6, band, 0.04)
  c.sign(name, 13, 1.0, 0, 5.6, W.front.z + 0.08, { bg: band, fg: '#ffffff' })
  for (let i = 0; i < 3; i++) {
    const u = -8.4 + i * 6
    fplane(b, W.front, 4.4, 4.3, u, 2.15, '#8b949e', 0.04)
    fplane(b, W.front, 4.0, 4.1, u, 2.05, '#dfe3e8', 0.08)
    for (let k = 1; k < 5; k++) fplane(b, W.front, 4.0, 0.05, u, k * 0.82, '#aab3ba', 0.11)
  }
  door(c, W.front, 9.2, 1.0, 2.1, band)
  windows(c, W.front, 11.3, 11.3, 1.8, 1.2, 1.0, 1, 3, { lit: 0.8 })
  for (const u of [-11.6, -2.4, 6.6]) plane(c.glow, 0.5, 0.25, u, 4.7, W.front.z + 0.3, '#fff1b8', 0, Math.PI / 2)
  sbox(b, 1.2, 0.15, 1.2, -11.6, 0.08, -0.8, '#b08a5a', 0)
  sbox(b, 1.1, 0.9, 1.1, -11.6, 0.6, -0.8, '#c9a878', 0.15)
  for (const u of [5.4, 6.2]) b.cyl(0.3, 0.3, 0.9, u, 0.45, -0.7, u > 6 ? '#2f5d8a' : '#c8322c', 7)
}

// ------------------------------------------------------------------ the edge of town

/** A strip mall: six shops under one walkway, a tower at the end, its sign by the road. text: 'PLAZA NAME' or 'NAME|SHOP|SHOP|...'. */
const stripMall: PropBuilder = (c) => {
  const b = c.b
  const given = (c.text ?? '').split('|').map((s) => s.trim()).filter(Boolean)
  const plaza = given[0] ?? 'SUNSET PLAZA'
  const spare = ['PIZZA', 'NAILS', 'DONUTS', 'LAUNDRY', 'TAQUERIA', 'CELLULAR', 'BARBER', 'DOLLAR STORE', 'INSURANCE', 'PET SUPPLY', 'TAX SERVICE', 'VIDEO'] as const
  const start = Math.floor(c.r(1) * spare.length)
  const stucco = pick(c, STUCCO, 2)
  const w = 43.2
  const d = 12
  const zc = -2.8 - d / 2
  const W = walls(b, w, 5.2, d, stucco, 0, zc)
  flatRoof(c, w, d, 0, 5.0, zc, 3)
  sbox(b, w + 0.4, 0.3, 3.0, 0, 3.35, -1.4, TRIM, 0)
  const cols = ['#c8322c', '#1f55c9', '#2f7d4f', '#e0a526', '#8a2f8a', '#d86a1c', '#1f8a8a'] as const
  for (let i = 0; i < 6; i++) {
    const u = -18 + i * 7.2
    const col = cols[(i + Math.floor(c.r(4) * 7)) % cols.length]
    fplane(b, W.front, 6.8, 1.2, u, 4.3, col, 0.05)
    c.sign(given[i + 1] ?? spare[(start + i) % spare.length], 6.2, 0.85, u, 4.3, W.front.z + 0.12, { bg: col, fg: '#ffffff' })
    fplane(b, W.front, 6.6, 2.9, u, 1.5, '#3a3f4a', 0.04)
    const [g, glows] = glass(c, i, 0.85)
    fplane(glows ? c.glow : b, W.front, 4.6, 2.3, u - 0.8, 1.6, g, 0.08)
    door(c, W.front, u + 2.4, 1.0, 2.3, '#3a3f4a', { pane: true, out: 0.06, frame: '#8b949e' })
    sbox(b, 0.32, 3.2, 0.32, u - 3.6, 1.6, -0.25, TRIM, 0.1)
  }
  sbox(b, 0.32, 3.2, 0.32, 21.6, 1.6, -0.25, TRIM, 0.1)
  // The tower at the end.
  const T = walls(b, 7.6, 8.2, 7.6, tone(stucco, 0.95), 25.4, -2.4 - 3.8)
  hip(b, 8.6, 8.6, 2.4, 25.4, 8.2, -2.4 - 3.8, '#8a4a3a', 0)
  const [g, glows] = glass(c, 20, 0.9)
  fplane(b, T.front, 5.6, 3.0, 0, 1.6, '#3a3f4a', 0.04)
  fplane(glows ? c.glow : b, T.front, 5.2, 2.6, 0, 1.65, g, 0.08)
  c.sign(plaza, 6.6, 1.2, 25.4, 6.3, T.front.z + 0.08, { bg: '#22262e', fg: '#ffd23a', px: 96 })
  // The sign by the road, and a few cars.
  const sx = -c.flow * 25
  for (const dz of [-1.2, 1.2]) sbox(b, 0.3, 7.2, 0.3, sx, 3.6, -1.6 + dz, '#dfe3e8', 0.2)
  sbox(b, 0.5, 4.6, 3.4, sx, 6.2, -1.6, '#f4f6fa', 0)
  for (const ry of [-Math.PI / 2, Math.PI / 2]) {
    const ox = sx + Math.sin(ry) * 0.27
    c.sign(plaza, 3.1, 1.3, ox, 7.6, -1.6, { bg: '#22262e', fg: '#ffd23a', ry, px: 96 })
    for (let i = 0; i < 3; i++) c.sign(given[i + 1] ?? spare[(start + i) % spare.length], 3.1, 0.8, ox, 6.35 - i * 0.9, -1.6, { bg: cols[(i + Math.floor(c.r(4) * 7)) % cols.length], fg: '#ffffff', ry })
  }
}

/** A used car lot: a row of cars nose to the road under strings of pennants, the office behind, a tall sign. text names it. */
const carLot: PropBuilder = (c) => {
  const b = c.b
  const name = c.text ?? 'BIG COUNTRY AUTO'
  flat(c, 34, 20, 0, 0.03, -10, '#6a6d74')
  // The office.
  const O = walls(b, 9, 3.6, 6.5, pick(c, STUCCO, 1), 11, -16.5)
  sbox(b, 10.4, 0.3, 8.2, 11, 3.75, -16.2, '#f4f6fa', 0)
  const [g, glows] = glass(c, 2, 1)
  fplane(b, O.front, 6.2, 2.5, -1, 1.7, '#3a3f4a', 0.04)
  fplane(glows ? c.glow : b, O.front, 5.8, 2.1, -1, 1.75, g, 0.08)
  door(c, O.front, 3.3, 1.0, 2.2, '#3a3f4a', { pane: true })
  for (const u of [7.5, 14.5]) sbox(b, 0.14, 1.3, 0.14, u, 4.5, -15.2, STEEL, 0)
  c.sign(name, 8.4, 1.3, 11, 4.9, -15.15, { bg: '#c8322c', fg: '#ffe14a', px: 96 })
  c.sign(name, 8.4, 1.3, 11, 4.9, -15.25, { bg: '#c8322c', fg: '#ffe14a', px: 96, ry: Math.PI })
  // The stock.
  const kinds = ['car', 'pickup', 'suv', 'car', 'pickup', 'car', 'suv'] as const
  for (let i = 0; i < 4; i++) vehicle(c, kinds[(i + Math.floor(c.r(3) * 7)) % 7], -12.6 + i * 4.2, -3.6, (c.r(10 + i) - 0.5) * 0.08, undefined, 20 + i)
  for (let i = 0; i < 2; i++) vehicle(c, kinds[(i + 3 + Math.floor(c.r(3) * 7)) % 7], -11 + i * 5.2, -12, Math.PI / 2 + 1.0, undefined, 30 + i)
  // Poles with lamps, pennants strung between them and back to the office.
  for (const x of [-16, 0, 16]) {
    b.cyl(0.09, 0.13, 7, x, 3.5, -0.6, '#dfe3e8', 5)
    sbox(b, 1.6, 0.12, 0.4, x, 6.9, -0.6, '#3a3f4a', 0)
    plane(c.glow, 1.4, 0.3, x, 6.82, -0.6, '#fff8e0', 0, Math.PI / 2)
  }
  bunting(c, -16, 6.4, -0.6, 0, 6.4, -0.6, 1.0)
  bunting(c, 0, 6.4, -0.6, 16, 6.4, -0.6, 1.0)
  bunting(c, 0, 6.4, -0.6, 7.5, 4.6, -13.4, 0.9)
  // The sign.
  const sx = -c.flow * 16.8
  sbox(b, 0.4, 9, 0.4, sx, 4.5, -3.4, '#dfe3e8', 0.2)
  sbox(b, 0.5, 2.6, 5.4, sx, 9.2, -3.4, '#c8322c', 0)
  for (const ry of [-Math.PI / 2, Math.PI / 2]) c.sign(name, 5.0, 2.2, sx + Math.sin(ry) * 0.27, 9.2, -3.4, { bg: '#c8322c', fg: '#ffe14a', ry, px: 128 })
}

/** A drive-in: the kitchen under a slanted sign, a canopy over the stalls each side, cars pulled in. text names it. */
const driveIn: PropBuilder = (c) => {
  const b = c.b
  const name = c.text ?? 'SODA STOP'
  const col = pick(c, ['#c8322c', '#d86a1c', '#1f8a8a', '#1f55c9'] as const, 1)
  const K = walls(b, 8, 3.4, 6, '#f4f1e8', 0, -5.4)
  sbox(b, 9.4, 0.4, 7.4, 0, 3.6, -5.4, col, 0)
  const [g, glows] = glass(c, 2, 1)
  fplane(b, K.front, 6.4, 1.6, 0, 2.1, '#3a3f4a', 0.04)
  fplane(glows ? c.glow : b, K.front, 6.0, 1.3, 0, 2.1, g, 0.08)
  fplane(b, K.front, 8, 0.5, 0, 0.9, col, 0.04)
  door(c, K.right, 0, 0.9, 2.1, '#8b949e')
  // The sign: a board leaning back on the roof.
  sbox(b, 8.8, 2.2, 0.3, 0, 5.0, -4.6, '#fff6d8', 0, 0, -0.18)
  c.sign(name, 8.2, 1.8, 0, 5.02, -4.4, { bg: '#fff6d8', fg: col, rx: -0.18, px: 128 })
  frustum(b, 0.8, 0.8, 1.6, 4.9, 3.8, -4.8, '#ffd23a', 0.2)
  // Canopies each side, a menu post at every stall.
  for (const s of [-1, 1]) {
    sbox(b, 12.5, 0.3, 6.2, s * 10.3, 3.2, -3.8, '#f4f1e8', 0)
    fplane(b, { x: s * 10.3, z: -0.7, ry: 0 }, 12.5, 0.3, 0, 3.2, col, 0.02)
    for (const u of [4.4, 10.3, 16.2]) sbox(b, 0.22, 3.1, 0.22, s * u, 1.55, -6.0, '#dfe3e8', 0.1)
    for (let i = 0; i < 3; i++) {
      const x = s * (6.2 + i * 4.1)
      sbox(b, 0.12, 1.3, 0.12, x, 0.65, -5.6, '#8b949e', 0)
      sbox(b, 0.5, 0.7, 0.2, x, 1.5, -5.6, col, 0)
      plane(c.dusk ? c.glow : b, 0.38, 0.5, x, 1.52, -5.49, '#fff1b8')
    }
    if (c.dusk) plane(c.glow, 12, 0.2, s * 10.3, 3.03, -3.8, '#ff9a5a', 0, Math.PI / 2)
  }
  vehicle(c, 'car', -8.2, -3.0, Math.PI, undefined, 5)
  vehicle(c, 'pickup', 12.4, -2.8, Math.PI, undefined, 6)
  vehicle(c, 'suv', 8.2, -2.9, Math.PI, undefined, 7)
}

// ------------------------------------------------------------------ New Mexico

/** A trading post in adobe: a long portal on round posts, a stepped parapet with its name, turquoise woodwork. */
const adobeShop: PropBuilder = (c) => {
  const b = c.b
  const name = c.text ?? 'TRADING POST'
  const mud = pick(c, ADOBE, 1)
  const blue = pick(c, ['#2f9a9a', '#3f7fbf', '#1f8a8a'] as const, 2)
  const w = 15
  const d = 10
  const zc = -3 - d / 2
  const W = walls(b, w, 4.3, d, mud, 0, zc, 0, 0.2)
  sbox(b, w + 0.4, 0.5, d + 0.4, 0, 4.4, zc, tone(mud, 1.05), 0.1)
  flat(c, w - 0.6, d - 0.6, 0, 4.67, zc, tone(mud, 0.8))
  // The parapet steps up in the middle and carries the name.
  fbox(b, W.front, 8.4, 1.5, 0.7, 0, 5.4, mud, -0.6, 0.1)
  fbox(b, W.front, 4.2, 0.8, 0.7, 0, 6.5, mud, -0.6, 0.1)
  c.sign(name, 7.4, 1.0, 0, 5.35, W.front.z + 0.14, { bg: 'none', fg: '#5a2a1c', px: 96 })
  vigas(c, W.front, -6.6, 6.6, 3.85, 9)
  // The portal.
  sbox(b, w + 0.6, 0.3, 3.1, 0, 3.25, -1.5, tone(mud, 0.86), 0)
  for (let i = 0; i < 5; i++) {
    const u = -7 + i * 3.5
    b.cyl(0.16, 0.19, 3.1, u, 1.55, -0.35, '#6b4a36', 6)
    sbox(b, 1.1, 0.2, 0.26, u, 3.0, -0.35, '#6b4a36', 0)
  }
  sbox(b, w + 0.6, 0.2, 3.0, 0, 0.1, -1.5, '#b9a58a', 0)
  door(c, W.front, 0, 1.3, 2.3, blue, { frame: tone(blue, 0.7), pane: true })
  windows(c, W.front, -4.6, -4.6, 1.8, 2.2, 1.5, 1, 3, { frame: blue, bars: true, lit: 0.9 })
  windows(c, W.front, 4.6, 4.6, 1.8, 2.2, 1.5, 1, 4, { frame: blue, bars: true, lit: 0.9 })
  for (const u of [-1.2, 1.2, 6.4]) fplane(b, W.front, 0.24, 1.2, u, 1.9, '#b3261e', 0.1)
  // Pots and a bench.
  for (const u of [-6.2, -5.4, 2.6]) b.cyl(0.22, 0.3, 0.6, u, 0.5, -0.9, pick(c, ['#b3552e', '#2f9a9a', '#d9a066'] as const, u), 7)
  sbox(b, 2.0, 0.12, 0.5, 3.6, 0.65, -2.6, '#6b4a36', 0)
  windows(c, W.left, 0, 0, 1.8, 1.2, 1.2, 1, 5, { frame: blue })
  windows(c, W.right, 0, 0, 1.8, 1.2, 1.2, 1, 6, { frame: blue })
}

/** A ladder leaning on a wall. 60 triangles. */
function ladder(c: PropCtx, x: number, z: number, y0: number, y1: number): void {
  const lean = 1.1
  for (const s of [-0.3, 0.3]) tube(c.b, x + s, y0, z + lean, x + s, y1 + 0.9, z - 0.1, 0.05, '#8a6a4a', 4)
  const n = 4
  for (let i = 0; i < n; i++) {
    const t = (i + 0.7) / (n + 0.4)
    tube(c.b, x - 0.3, y0 + (y1 + 0.9 - y0) * t, z + lean - (lean + 0.1) * t, x + 0.3, y0 + (y1 + 0.9 - y0) * t, z + lean - (lean + 0.1) * t, 0.04, '#8a6a4a', 3)
  }
}

/** A pueblo: three tiers of adobe rooms stepping back, ladders between them, an oven out front. */
const pueblo: PropBuilder = (c) => {
  const b = c.b
  const mud = pick(c, ADOBE, 1)
  const tiers: [number, number, number, number, number, number][] = [
    [0, -2.5 - 6.5, 20, 13, 0, 3.5],
    [-2, -2.5 - 8.5, 13, 9, 3.5, 3.2],
    [-3.5, -2.5 - 10, 7, 6, 6.7, 3.0],
  ]
  tiers.forEach(([x, z, w, d, y, h], i) => {
    const tint = tone(mud, 1 - i * 0.04)
    const W = walls(b, w, h, d, tint, x, z, y, 0.2)
    sbox(b, w + 0.3, 0.4, d + 0.3, x, y + h + 0.05, z, tone(tint, 1.06), 0.1)
    flat(c, w - 0.5, d - 0.5, x, y + h + 0.27, z, tone(mud, 0.78))
    vigas(c, W.front, -w / 2 + 1.2, w / 2 - 1.2, y + h - 0.55, Math.max(3, Math.round(w / 2.2)))
    const n = Math.max(1, Math.round(w / 5))
    for (let k = 0; k < n; k++) {
      const u = -w / 2 + (w / n) * (k + 0.5)
      if ((k + i) % 2) fplane(b, W.front, 0.9, 1.8, u, y + 0.95, '#3a2a1c', 0.05)
      else {
        const [g, glows] = glass(c, i * 5 + k, 0.7)
        fplane(b, W.front, 1.0, 1.0, u, y + 1.8, '#2f9a9a', 0.05)
        fplane(glows ? c.glow : b, W.front, 0.74, 0.74, u, y + 1.8, glows ? g : '#3a2a1c', 0.09)
      }
    }
    fplane(b, W.right, 0.8, 0.8, 0, y + 1.8, '#3a2a1c', 0.05)
    fplane(b, W.left, 0.8, 0.8, 0, y + 1.8, '#3a2a1c', 0.05)
  })
  ladder(c, 6.5, -2.5, 0, 3.5)
  ladder(c, 1.5, -6.5, 3.9, 6.7)
  // The horno, and firewood.
  dome(b, 1.2, 1.3, 7.5, 0, -1.3, tone(mud, 0.95), 8, 0.2)
  plane(b, 0.5, 0.5, 7.5, 0.45, -0.12, '#2a1c14')
  for (let i = 0; i < 4; i++) b.cyl(0.1, 0.1, 1.0, 5.2 + (i % 2) * 0.1, 0.12 + Math.floor(i / 2) * 0.2, -0.9 + (i % 2) * 0.22, '#7a5a3c', 5, 0, 0, Math.PI / 2)
}

/** An adobe mission church: two bell towers, a curved gable between them, a walled yard. */
const mission: PropBuilder = (c) => {
  const b = c.b
  const mud = pick(c, [...ADOBE, '#e9dcc3'] as const, 1)
  const w = 9
  const d = 19
  const zc = -5 - d / 2
  const W = walls(b, w, 7.5, d, mud, 0, zc, 0, 0.2)
  sbox(b, w + 0.3, 0.4, d + 0.3, 0, 7.55, zc, tone(mud, 1.05), 0.1)
  flat(c, w - 0.5, d - 0.5, 0, 7.77, zc, tone(mud, 0.8))
  // The front: a stepped gable with a cross.
  fbox(b, W.front, 6.4, 2.0, 0.9, 0, 8.5, mud, -0.8, 0.1)
  fbox(b, W.front, 3.4, 1.3, 0.9, 0, 10.1, mud, -0.8, 0.1)
  sbox(b, 0.18, 1.7, 0.18, 0, 11.6, W.front.z - 0.35, '#5a3a22', 0)
  sbox(b, 1.0, 0.18, 0.18, 0, 11.8, W.front.z - 0.35, '#5a3a22', 0)
  // The towers.
  for (const s of [-1, 1]) {
    const T = walls(b, 3.3, 11, 3.3, tone(mud, 0.97), s * 5.4, W.front.z - 0.9, 0, 0.2)
    for (const f of [T.front, T.left, T.right, T.back]) fplane(b, f, 1.1, 1.8, 0, 9.2, '#2a1c14', 0.05)
    plane(b, 0.5, 0.6, s * 5.4, 9.0, T.front.z + 0.09, '#b98a3a')
    sbox(b, 3.6, 0.35, 3.6, s * 5.4, 11.1, W.front.z - 0.9, tone(mud, 1.05), 0)
    dome(b, 1.5, 1.4, s * 5.4, 11.25, W.front.z - 0.9, tone(mud, 0.92), 8, 0.2)
    sbox(b, 0.12, 0.9, 0.12, s * 5.4, 13.0, W.front.z - 0.9, '#5a3a22', 0)
    sbox(b, 0.5, 0.12, 0.12, s * 5.4, 13.1, W.front.z - 0.9, '#5a3a22', 0)
  }
  // The door, a round window over it, buttresses down the sides.
  door(c, W.front, -0.7, 1.3, 3.2, '#5a3a22', { frame: '#3a2a1c' })
  door(c, W.front, 0.7, 1.3, 3.2, '#5a3a22', { frame: '#3a2a1c' })
  b.cyl(0.9, 0.9, 0.12, 0, 5.6, W.front.z + 0.04, c.dusk ? '#8a5a2a' : '#3a2a1c', 8, Math.PI / 2)
  plane(c.dusk ? c.glow : b, 1.0, 1.0, 0, 5.6, W.front.z + 0.12, c.dusk ? '#ffc56e' : '#3f7fbf', Math.PI / 4)
  for (const f of [W.left, W.right]) {
    for (const u of [-6, 0, 6]) {
      const [x, z] = fpos(f, u, 0.6)
      wedge(b, 1.4, 5.5, 1.2, x, 0, z, tone(mud, 0.94), f.ry)
    }
    windows(c, f, -3, 3, 5.2, 0.8, 1.6, 2, f.ry, { frame: '#5a3a22', lit: 0.8 })
  }
  // The yard wall and its gate.
  for (const s of [-1, 1]) {
    sbox(b, 5.4, 1.5, 0.6, s * 5.3, 0.75, -0.3, tone(mud, 0.98), 0.2)
    sbox(b, 0.8, 2.2, 0.8, s * 2.2, 1.1, -0.3, tone(mud, 0.98), 0.2)
  }
}

// ------------------------------------------------------------------ downtown

/** Lit windows scattered over a tall face at dusk. 2 triangles each. */
function litWindows(c: PropCtx, f: Face, w: number, y0: number, y1: number, n: number, k: number, floor = 3.5): void {
  if (!c.dusk) return
  const colsN = Math.max(2, Math.floor(w / 2.4))
  for (let i = 0; i < n; i++) {
    const u = (Math.floor(c.r(k + i * 3) * colsN) + 0.5) * (w / colsN) - w / 2
    const v = y0 + Math.floor(c.r(k + i * 3 + 1) * Math.floor((y1 - y0) / floor)) * floor + floor * 0.55
    fplane(c.glow, f, (w / colsN) * 0.62, floor * 0.5, u, v, pick(c, ['#ffd98a', '#ffe7ae', '#ffc56e', '#fff0c8'] as const, k + i), 0.12)
  }
}

/** Glass strips up a face with a floor band across them at every storey: reads as a grid of windows. */
function gridFace(c: PropCtx, f: Face, w: number, y0: number, y1: number, strips: number, glassT: Tint, bandT: Tint, floor = 3.5): void {
  const sw = (w / strips) * 0.62
  for (let i = 0; i < strips; i++) fplane(c.b, f, sw, y1 - y0, (i + 0.5) * (w / strips) - w / 2, (y0 + y1) / 2, glassT, 0.05)
  for (let y = y0 + floor; y < y1 - 0.5; y += floor) fplane(c.b, f, w, floor * 0.3, 0, y, bandT, 0.08)
}

/** An office tower, 45 to 75 m: stone and glass, a podium at its foot, plant and a mast on top. seed picks one of three styles; text goes on its crown. */
const officeTower: PropBuilder = (c) => {
  const b = c.b
  const style = Math.floor(c.r(1) * 3 + c.seed) % 3
  const h = 45 + c.r(2) * 30
  const w = 15 + c.r(3) * 5
  const d = w * (0.8 + c.r(4) * 0.2)
  const zc = -2 - d / 2
  const stone = pick(c, ['#d9d2c0', '#c9bfa6', '#b9b3a4', '#c9a58a', '#e3dccb'] as const, 5)
  const gl = c.dusk ? '#232c44' : pick(c, ['#4f7fa6', '#3d6f9c', '#5d8aa8', '#3f6a78'] as const, 6)
  let top: number
  if (style === 0) {
    // Stone piers and glass between them.
    const W = walls(b, w, h, d, stone, 0, zc, 0, 0.2)
    for (const f of [W.front, W.back, W.left, W.right]) {
      const fw = f === W.front || f === W.back ? w : d
      gridFace(c, f, fw - 1.6, 5.5, h - 2.5, 5, gl, tone(stone, 0.93))
      litWindows(c, f, fw - 1.6, 5.5, h - 2.5, f === W.back ? 6 : 12, f.ry * 9 + 20)
    }
    sbox(b, w + 0.6, 1.0, d + 0.6, 0, h + 0.3, zc, tone(stone, 1.05), 0)
    sbox(b, w * 0.5, 4, d * 0.5, 0, h + 2.8, zc, tone(stone, 0.85), 0.2)
    top = h + 4.8
  } else if (style === 1) {
    // A glass slab with white bands.
    const W = walls(b, w, h, d * 0.8, gl, 0, zc, 0, 0.25)
    for (let y = 6; y < h; y += 7) sbox(b, w + 0.3, 0.9, d * 0.8 + 0.3, 0, y, zc, '#e9edf2', 0)
    for (const s of [-1, 1]) sbox(b, 0.8, h + 1.5, d * 0.8 + 0.5, s * (w / 2 + 0.2), (h + 1.5) / 2, zc, '#e9edf2', 0.15)
    for (const f of [W.front, W.back]) litWindows(c, f, w - 1, 6, h - 1, 14, f.ry * 9 + 20, 3.5)
    sbox(b, w * 0.6, 3.2, d * 0.5, 0, h + 1.6, zc, '#8b949e', 0.2)
    top = h + 3.2
  } else {
    // Setbacks and a crown.
    const steps: [number, number, number][] = [
      [1, 0, 0.55],
      [0.8, 0.55, 0.3],
      [0.56, 0.85, 0.15],
    ]
    for (const [k, y0, part] of steps) {
      const W = walls(b, w * k, h * part, d * k, stone, 0, zc, h * y0, 0.18)
      sbox(b, w * k + 0.5, 0.7, d * k + 0.5, 0, h * (y0 + part), zc, tone(stone, 1.06), 0)
      for (const f of [W.front, W.back, W.left, W.right]) {
        const fw = (f === W.front || f === W.back ? w : d) * k
        gridFace(c, f, fw - 1.4, h * y0 + (y0 ? 1 : 5.5), h * (y0 + part) - 1.2, Math.max(2, Math.round(5 * k)), gl, tone(stone, 0.92))
        litWindows(c, f, fw - 1.4, h * y0 + (y0 ? 1 : 5.5), h * (y0 + part) - 1.2, Math.round(8 * k), f.ry * 9 + y0 * 50)
      }
    }
    frustum(b, w * 0.4, d * 0.4, 5, 0, h + 0.3, zc, '#5f7a6a', 0.15)
    top = h + 5.3
  }
  // The podium and the way in.
  const P = walls(b, w + 2, 5, d + 2, tone(stone, 0.88), 0, zc, 0, 0.15)
  const [g, glows] = glass(c, 9, 0.9)
  fplane(b, P.front, w - 2, 3.6, 0, 2.0, '#2a2f3a', 0.04)
  fplane(glows ? c.glow : b, P.front, w - 3, 3.0, 0, 2.1, g, 0.08)
  sbox(b, 6, 0.3, 2.0, 0, 3.9, -1.0, '#dfe3e8', 0)
  door(c, P.front, 0, 2.2, 2.6, '#3a3f4a', { frame: '#dfe3e8', out: 0.1 })
  if (c.text) {
    c.sign(c.text, w * 0.8, 2.4, 0, h - 2.2, zc + (style === 1 ? d * 0.4 : d / 2) + 0.16, { bg: 'none', fg: c.dusk ? '#fff1b8' : '#f4f6fa', border: '#22262e', px: 128 })
  }
  b.cyl(0.08, 0.14, 9, w * 0.12, top + 4.5, zc, '#c9d2da', 4)
  c.glow.box(0.5, 0.5, 0.5, w * 0.12, top + 9.2, zc, '#ff3a2a')
}

/** A five-floor office block with ribbon windows. text goes over the door. */
const officeBlock: PropBuilder = (c) => {
  const b = c.b
  const w = 24
  const d = 16
  const floors = 4 + Math.floor(c.r(1) * 3)
  const h = floors * 3.6 + 1.2
  const zc = -2 - d / 2
  const skin = pick(c, ['#d6c9b0', '#c9d0d6', '#b98a62', '#e3dccb', '#9aa9b8'] as const, 2)
  const W = walls(b, w, h, d, skin, 0, zc, 0, 0.16)
  sbox(b, w + 0.4, 0.5, d + 0.4, 0, h + 0.1, zc, tone(skin, 0.85), 0)
  flatRoof(c, w, d, 0, h + 0.35, zc, 3)
  sbox(b, 5, 2.2, 4, 5, h + 1.4, zc - 2, '#9aa3ad', 0.2)
  const gl = c.dusk ? '#232c44' : pick(c, ['#4f7fa6', '#3d6f9c', '#5d8aa8'] as const, 4)
  for (let fl = 0; fl < floors; fl++) {
    const v = 2.6 + fl * 3.6
    for (const f of [W.front, W.back, W.left, W.right]) {
      const fw = f === W.front || f === W.back ? w : d
      fplane(b, f, fw - 1.2, 1.7, 0, v, gl, 0.05)
      if (c.dusk) for (let k = 0; k < 3; k++) if (c.r(fl * 11 + k * 3 + f.ry * 7) < 0.5) fplane(c.glow, f, fw / 6, 1.5, ((k - 1) * fw) / 3.4 + (c.r(fl + k) - 0.5) * 2, v, '#ffe2a0', 0.09)
    }
  }
  for (const s of [-1, 1]) fbox(b, W.front, 0.5, h, 0.3, s * 3.6, h / 2, tone(skin, 0.9))
  sbox(b, 7.6, 0.35, 2.2, 0, 3.6, -1.1, '#dfe3e8', 0)
  door(c, W.front, 0, 2.4, 2.6, '#3a3f4a', { frame: '#dfe3e8', out: 0.09, pane: true })
  if (c.text) c.sign(c.text, 7, 0.9, 0, 4.4, -1.95 + 0.1, { bg: '#22262e', fg: '#f4f6fa' })
}

/** An old brick hotel, six floors, its name in tall letters on the roof and a water tank behind them. */
const hotel: PropBuilder = (c) => {
  const b = c.b
  const name = c.text ?? 'PLAINS'
  const brick = pick(c, BRICK, 1)
  const stone = pick(c, STONE, 2)
  const w = 17
  const d = 15
  const h = 23
  const zc = -2 - d / 2
  const W = walls(b, w, h, d, brick, 0, zc, 0, 0.18)
  // A stone ground floor with shop windows and a marquee.
  walls(b, w + 0.3, 4.6, d + 0.3, stone, 0, zc, 0, 0.1)
  const base: Face = { x: 0, z: W.front.z + 0.15, ry: 0 }
  for (const u of [-5.6, 5.6]) {
    const [g, glows] = glass(c, u, 0.9)
    fplane(b, base, 4.4, 3.0, u, 1.9, tone(stone, 0.6), 0.04)
    fplane(glows ? c.glow : b, base, 4.0, 2.6, u, 1.9, g, 0.08)
  }
  door(c, base, 0, 2.4, 2.8, '#5a3a22', { pane: true, frame: tone(stone, 0.6) })
  sbox(b, 5.4, 0.5, 2.0, 0, 3.6, -1.0, '#22262e', 0)
  c.sign('HOTEL', 4.6, 0.42, 0, 3.6, 0.02, { bg: '#22262e', fg: '#ffd23a' })
  for (let i = 0; i < 4; i++) plane(c.glow, 0.3, 0.3, -1.8 + i * 1.2, 3.33, -1.0, '#fff1b8', 0, Math.PI / 2)
  // Five floors of windows.
  for (let fl = 0; fl < 5; fl++) {
    const v = 6.8 + fl * 3.4
    windows(c, W.front, -6.4, 6.4, v, 1.1, 1.8, 5, fl * 3, { lit: 0.45, sill: fl === 0 })
    windows(c, W.left, -4.6, 4.6, v, 1.1, 1.8, 3, fl * 3 + 40, { lit: 0.4 })
    windows(c, W.right, -4.6, 4.6, v, 1.1, 1.8, 3, fl * 3 + 80, { lit: 0.4 })
  }
  cornice(b, W.front, w, h + 0.3, stone, 0.4, 0.5)
  for (const f of [W.left, W.right]) cornice(b, f, d, h + 0.3, stone, 0.4, 0.5)
  flatRoof(c, w, d, 0, h - 0.2, zc, 5)
  // The roof sign and the tank.
  for (const u of [-6, -2, 2, 6]) sbox(b, 0.16, 3.6, 0.16, u, h + 1.8, zc + 4, STEEL, 0)
  sbox(b, 13, 0.14, 0.14, 0, h + 1.2, zc + 4, STEEL, 0)
  c.sign(`${name}\nHOTEL`, 12.6, 4.2, 0, h + 3.3, zc + 4.1, { bg: 'none', fg: '#c8322c', border: '#fff6d8', px: 192 })
  c.sign(`${name}\nHOTEL`, 12.6, 4.2, 0, h + 3.3, zc + 3.9, { bg: 'none', fg: '#c8322c', border: '#fff6d8', px: 192, ry: Math.PI })
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) sbox(b, 0.16, 2.6, 0.16, -4 + x * 1.1, h + 1.3, zc - 3.5 + z * 1.1, STEEL, 0)
  b.cyl(1.7, 1.7, 2.6, -4, h + 3.9, zc - 3.5, '#8a6a4a', 9)
  b.cone(1.9, 1.2, -4, h + 5.8, zc - 3.5, '#5b6470', 9)
}

/** A Friday-night football stadium: the field, the home stand and its press box, the visitors' side, a scoreboard and four light towers. text is the team. */
const stadium: PropBuilder = (c) => {
  const b = c.b
  const team = c.text ?? 'BULLDOGS'
  const col = pick(c, ['#8a1f1f', '#1f3f8a', '#1f6a3a', '#5a2a8a', '#d86a1c'] as const, 1)
  const zf = -52
  // The running track and the field: painted once, laid flat.
  flat(c, 124, 62, 0, 0.04, zf, '#a5503c')
  c.art(
    'gridiron',
    512,
    256,
    (g, w, h) => {
      g.fillStyle = '#3d8a3f'
      g.fillRect(0, 0, w, h)
      for (let i = 0; i < 10; i++) {
        g.fillStyle = i % 2 ? '#357d38' : '#43964a'
        g.fillRect(46 + i * 42, 0, 42, h)
      }
      g.fillStyle = col
      g.fillRect(4, 4, 42, h - 8)
      g.fillRect(w - 46, 4, 42, h - 8)
      g.strokeStyle = '#f4f6fa'
      g.lineWidth = 3
      g.strokeRect(4, 4, w - 8, h - 8)
      g.lineWidth = 2
      for (let i = 0; i <= 10; i++) {
        g.beginPath()
        g.moveTo(46 + i * 42, 4)
        g.lineTo(46 + i * 42, h - 4)
        g.stroke()
      }
      g.beginPath()
      g.arc(w / 2, h / 2, 22, 0, Math.PI * 2)
      g.stroke()
    },
    110,
    49,
    0,
    0.08,
    zf,
    0,
    UPF,
  )
  // The seats, painted with a crowd, laid on each stand's slope.
  const crowd = (key: string, tint: string, full: number) => (g: CanvasRenderingContext2D, w: number, h: number) => {
    g.fillStyle = '#9aa3ad'
    g.fillRect(0, 0, w, h)
    for (let row = 0; row < 12; row++) {
      g.fillStyle = row % 2 ? '#aab3ba' : '#8b949e'
      g.fillRect(0, row * (h / 12), w, h / 12 - 2)
      for (let s = 0; s < 64; s++) {
        const v = Math.abs(Math.sin(row * 91.7 + s * 37.3 + key.length) * 43758.5) % 1
        if (v > full) continue
        g.fillStyle = v < full * 0.55 ? tint : CROWD[Math.floor(v * 97) % CROWD.length]
        g.fillRect(s * (w / 64) + 1, row * (h / 12) + 1, w / 64 - 2, h / 12 - 5)
      }
    }
  }
  const stand = (z: number, ry: number, w: number, rise: number, depth: number, key: string, tint: string, full: number) => {
    const s = ry === 0 ? 1 : -1
    wedge(b, w, rise, depth, 0, 1.2, z, '#7d868f', ry)
    footed(b, w, 1.2, depth, 0, z, '#8b949e', 0.1)
    const slope = Math.hypot(rise, depth)
    c.art(key, 512, 128, crowd(key, tint, full), w - 1, slope - 0.4, 0, 1.2 + rise / 2 + 0.1, z + s * 0.08, ry, -(Math.PI / 2 - Math.atan2(rise, depth)))
    for (let i = 0; i < 5; i++) footed(b, 0.5, rise + 1.2, 0.5, -w / 2 + 3 + (i * (w - 6)) / 4, z - s * (depth / 2 - 0.3), '#6a7385', 0.1)
    sbox(b, w, 1.0, 0.2, 0, rise + 1.7, z - s * (depth / 2), '#dfe3e8', 0)
  }
  // Home: the far side, facing the road. Visitors: the near side, seen from behind.
  stand(zf - 39, 0, 84, 12, 16, 'crowdHome', col, 0.85)
  stand(zf + 37, Math.PI, 56, 7, 11, 'crowdAway', '#f4f6fa', 0.55)
  c.sign(`HOME OF THE ${team}`, 30, 2.4, 0, 5.4, zf + 42.62, { bg: col, fg: '#f4f6fa', px: 96 })
  // The press box on top of the home stand.
  const P = walls(b, 26, 3.4, 4.4, '#f4f6fa', 0, zf - 46.5, 13.4)
  sbox(b, 26.6, 0.3, 5.2, 0, 17.0, zf - 46.5, col, 0)
  const [g, glows] = glass(c, 3, 1)
  fplane(glows ? c.glow : b, P.front, 24.6, 1.4, 0, 15.4, g, 0.06)
  c.sign(team, 12, 1.1, 0, 13.95, P.front.z + 0.08, { bg: col, fg: '#f4f6fa' })
  // Goal posts.
  for (const s of [-1, 1]) {
    const x = s * 56
    b.cyl(0.14, 0.14, 3.2, x, 1.6, zf, '#f2c230', 5)
    tube(b, x, 3.2, zf - 2.8, x, 3.2, zf + 2.8, 0.1, '#f2c230', 4)
    for (const dz of [-2.8, 2.8]) b.cyl(0.08, 0.08, 6.4, x, 6.4, zf + dz, '#f2c230', 4)
  }
  // The scoreboard, beyond one end zone, turned to the field and the road.
  const sx = c.flow * 70
  for (const u of [-3.4, 3.4]) footed(b, 0.5, 9, 0.5, sx + u * 0.7, zf - 6 + c.flow * u * 0.7, '#6a7385', 0.1)
  const sry = -c.flow * (Math.PI / 4)
  sbox(b, 11, 5.6, 0.6, sx, 9.2, zf - 6, '#22262e', 0, sry)
  const fx = sx + Math.sin(sry) * 0.34
  const fz = zf - 6 + Math.cos(sry) * 0.34
  c.sign(team, 10, 1.5, fx, 10.9, fz, { bg: col, fg: '#f4f6fa', ry: sry, px: 96 })
  c.sign('HOME 21   GUEST 14', 10, 1.6, fx, 9.1, fz, { bg: '#15171c', fg: '#ffb84a', ry: sry, px: 96 })
  c.sign('MIGHTY WASH', 10, 1.1, fx, 7.5, fz, { bg: '#f4f6fa', fg: '#e02b2b', ry: sry })
  // Four light towers.
  for (const sxx of [-1, 1]) {
    lightTower(c, sxx * 50, zf - 50, 30, sxx * -0.5, 5, 3)
    lightTower(c, sxx * 46, zf + 45, 26, Math.PI + sxx * 0.5, 5, 3)
  }
  // The gate and ticket booth, on the road side.
  sbox(b, 4, 3.0, 3, -c.flow * 34, 1.5, -2.2, '#f4f6fa', 0.15)
  sbox(b, 4.6, 0.3, 3.6, -c.flow * 34, 3.15, -2.2, col, 0)
  c.sign('TICKETS', 3.2, 0.6, -c.flow * 34, 2.4, -0.68, { bg: col, fg: '#f4f6fa' })
  plane(c.dusk ? c.glow : b, 1.6, 0.8, -c.flow * 34, 1.5, -0.68, c.dusk ? '#ffe7ae' : '#3b4a5e')
}

// ------------------------------------------------------------------ on the skyline

/**
 * A name round a tank: on the side to the road and on the far side. A driver sees a tower from
 * up the road long before he is level with it, so the name is swung 35 degrees to meet the cars.
 */
function tankName(c: PropCtx, name: string, r: number, y: number, h: number, fg: string): void {
  const w = Math.min(r * 1.45, name.length * h * 0.72)
  const ry = -c.flow * 0.6
  c.band(name, r + 0.06, w, h, 0, y, 0, { bg: 'none', fg, px: 96, ry })
  c.band(name, r + 0.06, w, h, 0, y, 0, { bg: 'none', fg, px: 96, ry: ry + Math.PI })
}

/** A modern water tower: a ball on a single flared stem. text is painted round it. 38 m. */
const waterTowerBall: PropBuilder = (c) => {
  const b = c.b
  const paint = pick(c, ['#eef1f4', '#dfe9f1', '#f1efe8', '#cfe3ea'] as const, 1)
  const fg = pick(c, ['#c8322c', '#1f55c9', '#22262e', '#2f5d4f'] as const, 2)
  b.cyl(2.2, 3.6, 3.5, 0, 1.75, 0, paint, 12)
  tube(b, 0, -3, 0, 0, 0.02, 0, 3.6, paint, 12)
  b.cyl(1.7, 2.2, 20, 0, 13.5, 0, paint, 12)
  b.cyl(5.2, 1.7, 5, 0, 26, 0, paint, 12)
  b.sphere(7.4, 0, 31.5, 0, paint, 0.82)
  b.cyl(7.46, 7.46, 0.5, 0, 28.6, 0, fg, 16)
  plane(b, 1.0, 2.0, 0, 1.2, 3.42, '#8b949e', 0, -0.39)
  tankName(c, c.text ?? 'MIGHTY WASH', 7.4, 31.6, 2.6, fg)
  b.cyl(0.05, 0.05, 2.5, 0, 38.6, 0, '#8b949e', 3)
  c.glow.box(0.4, 0.4, 0.4, 0, 39.9, 0, '#ff3a2a')
}

/** The classic water tower: a banded tank on six braced legs, a catwalk round it, a riser up the middle. 33 m. */
const waterTowerLegs: PropBuilder = (c) => {
  const b = c.b
  const paint = pick(c, ['#eef1f4', '#cfd8de', '#d9e6ea', '#e9e4d8'] as const, 1)
  const fg = pick(c, ['#c8322c', '#1f55c9', '#22262e', '#8a2f2a'] as const, 2)
  const steel = tone(paint, 0.75)
  const n = 6
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + 0.26
    const a2 = ((i + 1) / n) * Math.PI * 2 + 0.26
    // Each leg starts 2.5 m under the ground, on the same line: on a slope the tower still stands on all six.
    tube(b, Math.sin(a) * 7.42, -2.5, Math.cos(a) * 7.42, Math.sin(a) * 5.2, 22.5, Math.cos(a) * 5.2, 0.3, steel, 5)
    for (const y of [7.5, 15]) {
      const r = 7.2 - (2 * y) / 22.5
      tube(b, Math.sin(a) * r, y, Math.cos(a) * r, Math.sin(a2) * r, y, Math.cos(a2) * r, 0.12, steel, 3)
    }
    tube(b, Math.sin(a) * 7.2, 0.3, Math.cos(a) * 7.2, Math.sin(a2) * 6.5, 7.5, Math.cos(a2) * 6.5, 0.06, steel, 3)
    tube(b, Math.sin(a2) * 6.5, 7.5, Math.cos(a2) * 6.5, Math.sin(a) * 5.9, 15, Math.cos(a) * 5.9, 0.06, steel, 3)
  }
  b.cyl(0.9, 0.9, 23.5, 0, 9.25, 0, steel, 8)
  b.cyl(5.6, 1.2, 3.2, 0, 21.6, 0, tone(paint, 0.9), 14)
  b.cyl(5.6, 5.6, 5.6, 0, 26, 0, paint, 14)
  b.cyl(6.3, 6.3, 0.16, 0, 23.3, 0, steel, 14)
  b.cyl(6.3, 6.3, 0.08, 0, 24.3, 0, steel, 14)
  b.cone(5.8, 2.6, 0, 30.1, 0, tone(paint, 0.88), 14)
  b.cyl(0.3, 0.3, 0.8, 0, 31.6, 0, steel, 6)
  b.cyl(5.66, 5.66, 0.4, 0, 28.4, 0, fg, 14)
  tankName(c, c.text ?? 'MIGHTY WASH', 5.6, 26.2, 2.2, fg)
  c.glow.box(0.4, 0.4, 0.4, 0, 32.2, 0, '#ff3a2a')
}

/** A standpipe: one tall painted cylinder with its name near the top. 30 m. */
const waterTowerStand: PropBuilder = (c) => {
  const b = c.b
  const paint = pick(c, ['#eef1f4', '#d9e6ea', '#e9e4d8', '#bfd6e3'] as const, 1)
  const fg = pick(c, ['#1f55c9', '#c8322c', '#22262e', '#2f5d4f'] as const, 2)
  b.cyl(5.6, 5.6, 3.8, 0, -1.1, 0, CONCRETE, 16)
  b.cyl(5, 5, 27, 0, 14.3, 0, paint, 16)
  dome(b, 5, 2.0, 0, 27.8, 0, tone(paint, 0.9), 16)
  b.cyl(5.05, 5.05, 0.5, 0, 26.8, 0, fg, 16)
  b.cyl(5.05, 5.05, 0.5, 0, 19.2, 0, fg, 16)
  tankName(c, c.text ?? 'MIGHTY WASH', 5, 23, 2.6, fg)
  sbox(b, 0.6, 27, 0.14, 3.6, 14.3, 3.56, '#8b949e', 0, 0.79)
  plane(b, 1.0, 2.0, 0, 1.8, 5.06, '#6a7385')
  b.cyl(0.05, 0.05, 2, 0, 30.6, 0, '#8b949e', 3)
  c.glow.box(0.4, 0.4, 0.4, 0, 31.7, 0, '#ff3a2a')
}

/** An old tin water tank under a witch's-hat roof on a four-legged tower. 19 m. */
const waterTowerOld: PropBuilder = (c) => {
  const b = c.b
  const tin = pick(c, ['#b9c2c9', '#a8a39a', '#c3b8a0'] as const, 1)
  const steel = '#6a7385'
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    tube(b, sx * 3.69, -2.5, sz * 3.69, sx * 2.0, 12, sz * 2.0, 0.16, steel, 4)
    for (const y of [4, 8]) {
      const r = 3.4 - (1.4 * y) / 12
      tube(b, sx * r, y, sz * r, -sx * r, y, sz * r, 0.07, steel, 3)
      tube(b, sx * r, y, sz * r, sx * r, y, -sz * r, 0.07, steel, 3)
    }
    tube(b, sx * 3.4, 0.2, sz * 3.4, -sx * 2.95, 4, sz * 2.95, 0.04, steel, 3)
    tube(b, sx * 2.95, 4, sz * 2.95, sx * 2.5, 8, -sz * 2.5, 0.04, steel, 3)
  }
  b.cyl(0.35, 0.35, 14.5, 0, 4.75, 0, steel, 6)
  sbox(b, 5.4, 0.3, 5.4, 0, 12.1, 0, '#7a5a3c', 0)
  b.cyl(2.7, 2.7, 4.2, 0, 14.35, 0, tin, 12)
  for (const y of [13.2, 14.8, 16.1]) b.cyl(2.76, 2.76, 0.1, 0, y, 0, tone(tin, 0.7), 12)
  b.cone(3.2, 2.6, 0, 17.75, 0, tone(tin, 0.82), 12)
  b.ball(0.2, 0.2, 0.2, 0, 19.1, 0, steel)
  if (c.text) tankName(c, c.text, 2.7, 14.6, 1.1, '#22262e')
}

/** A guyed radio mast, red and white, with a blinking lamp on top and a hut at its foot. 90 m. */
const radioMast: PropBuilder = (c) => {
  const b = c.b
  const h = 90
  for (let i = 0; i < 9; i++) sbox(b, 1.1, 10, 1.1, 0, 5 + i * 10, 0, i % 2 ? '#f4f6fa' : '#d9392b', 0.1)
  for (let i = 1; i < 9; i++) sbox(b, 1.5, 0.15, 1.5, 0, i * 10, 0, '#8b949e', 0)
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + 0.5
    // The guys run on 4 m under the ground and their anchors with them: the land 46 m out is rarely at the mast's height.
    for (const [top, out] of [[86, 46], [52, 34]]) tube(b, 0, top, 0, Math.sin(a) * out * (1 + 4 / top), -4, Math.cos(a) * out * (1 + 4 / top), 0.045, '#9aa3ad', 3)
    footed(b, 1.2, 0.6, 1.2, Math.sin(a) * 46, Math.cos(a) * 46, CONCRETE, 0, 0, 5)
  }
  for (const [y, s] of [[70, 1], [62, -1]] as const) {
    b.cyl(1.1, 1.1, 0.4, s * 0.9, y, 0.6, '#dfe3e8', 8, Math.PI / 2 - 0.2)
  }
  c.glow.box(0.5, 0.5, 0.5, 0, 45, 0.7, '#ff3a2a')
  beacon(c, 0, h + 0.6, 0, 1.1, '#ff3a2a', 1.8, 0.45, c.r(1))
  // The transmitter hut.
  const W = walls(b, 4.4, 2.8, 3.4, '#e9e4d8', 4.6, 0)
  sbox(b, 4.8, 0.25, 3.8, 4.6, 2.9, 0, '#8b949e', 0)
  door(c, W.front, -0.8, 0.9, 2.0, '#5b6470')
  fbox(b, W.front, 0.9, 0.6, 0.5, 1.0, 1.9, '#c9d2da')
}

/**
 * A highway overpass across the road: a deck on abutments and columns with banked approaches
 * running away on both sides, a truck crossing, and a guide sign on its rail for the drivers
 * below. Place it with `off` the gap you want between the road's edge and the abutment (3 or more).
 */
const overpass: PropBuilder = (c) => {
  const b = c.b
  const hw = c.road?.halfW ?? 9
  const off = c.road ? Math.max(2, c.road.off) : 4
  const far = off * 2 + hw * 2
  const mid = far / 2
  const clear = 6.6
  const dw = 12
  const concrete = '#c3c0b6'
  const ground = tone(c.theme.ground, 0.92)
  // The deck and its rails.
  sbox(b, dw, 1.3, far + 2, 0, clear + 0.65, mid, concrete, 0.12)
  for (const s of [-1, 1]) {
    sbox(b, 0.4, 0.9, far + 62, s * (dw / 2 - 0.2), clear + 1.75, mid, '#dcd9cf', 0)
    tube(b, s * (dw / 2 - 0.2), clear + 2.45, -1, s * (dw / 2 - 0.2), clear + 2.45, far + 1, 0.06, '#8b949e', 3)
  }
  flat(c, dw - 1, far + 2, 0, clear + 1.32, mid, '#55575f')
  flat(c, 0.2, far + 2, 0, clear + 1.34, mid, '#e8c33a')
  // Abutments, and two columns each side of the road under a cap.
  for (const z of [-0.6, far + 0.6]) footed(b, dw + 1, clear, 1.2, 0, z, concrete, 0.2)
  for (const z of [off * 0.5, far - off * 0.5]) {
    if (off < 3) continue
    for (const x of [-3.4, 3.4]) b.cyl(0.55, 0.55, clear + 1.8, x, (clear - 3.2) / 2, z, concrete, 8)
    sbox(b, dw - 1.6, 0.7, 1.3, 0, clear - 0.35, z, concrete, 0.1)
  }
  // The banks: earth ramps with the road up their backs.
  const run = 30
  const slope = Math.atan2(clear + 1.3, run)
  for (const [z, ry] of [[-1.2 - run / 2, Math.PI], [far + 1.2 + run / 2, 0]] as const) {
    wedge(b, dw + 6, clear + 1.3, run, 0, 0, z, ground, ry)
    plane(b, dw - 1, Math.hypot(run, clear + 1.3), 0, (clear + 1.3) / 2 + 0.06, z, '#55575f', ry, -(Math.PI / 2 - slope))
  }
  // Traffic on it, a lamp at each end.
  vehicle(c, 'pickup', -2.6, mid + 2, 0, undefined, 3, clear + 1.32)
  vehicle(c, 'car', 2.6, mid - 5, Math.PI, undefined, 4, clear + 1.32)
  for (const z of [1, far - 1]) {
    b.cyl(0.09, 0.12, 6, dw / 2 - 0.2, clear + 5.2, z, '#9aa3ad', 5)
    c.glow.box(0.9, 0.16, 0.4, dw / 2 - 0.9, clear + 8.1, z, '#fff1b8')
  }
  // The sign the drivers below read.
  const ry = (-c.flow * Math.PI) / 2
  const sx = -c.flow * (dw / 2 + 0.12)
  sbox(b, 0.2, 2.9, 9.4, sx, clear + 1.7, mid, '#3a3f4a', 0)
  c.sign(c.text ?? 'LOOP 289', 9, 2.5, sx - c.flow * 0.12, clear + 1.7, mid, { bg: '#1f6b45', fg: '#ffffff', border: '#ffffff', ry, px: 128 })
}

/** A town's welcome sign: stone piers, a painted board, the name large. text is the town. */
const welcomeSign: PropBuilder = (c) => {
  const b = c.b
  const name = c.text ?? 'MIGHTY WASH'
  const stone = pick(c, ['#b9a58a', '#a5503c', '#c9bfa6'] as const, 1)
  const board = pick(c, ['#1f4f3a', '#27405e', '#6b1f1f', '#f1ead6'] as const, 2)
  const light = board === '#f1ead6'
  footed(b, 11, 0.9, 1.4, 0, -0.8, stone, 0.15)
  for (const s of [-1, 1]) {
    footed(b, 1.4, 4.4, 1.4, s * 5.2, -0.8, stone, 0.15)
    sbox(b, 1.7, 0.3, 1.7, s * 5.2, 4.5, -0.8, tone(stone, 1.1), 0)
    c.glow.box(0.4, 0.5, 0.4, s * 5.2, 4.95, -0.8, '#fff1b8')
  }
  sbox(b, 9.2, 3.3, 0.4, 0, 2.7, -0.8, board, 0)
  for (const [z, ry] of [[-0.58, 0], [-1.02, Math.PI]] as const) {
    c.sign('WELCOME TO', 5.4, 0.7, 0, 3.75, z, { bg: board, fg: light ? '#6b1f1f' : '#ffd98a', ry })
    c.sign(name, 8.6, 1.5, 0, 2.6, z, { bg: board, fg: light ? '#22262e' : '#ffffff', ry, px: 96 })
    c.sign('HOME OF MIGHTY WASH', 6.4, 0.5, 0, 1.45, z, { bg: board, fg: light ? '#1f55c9' : '#9fd0ff', ry })
  }
  for (const u of [-3.4, -1.2, 1.4, 3.6]) c.b.ball(0.5, 0.35, 0.45, u, 1.0, -0.2, pick(c, ['#4f8a52', '#5f9a5a', '#d9366a', '#e8c33a'] as const, u))
}

/** The bandstand on the courthouse square: eight posts, a pointed roof, a lamp inside. */
const gazebo: PropBuilder = (c) => {
  const b = c.b
  const roofT = pick(c, ROOFS, 1)
  const z = -4
  b.cyl(3.6, 3.8, 3.8, 0, -1.1, z, '#e9e4d8', 8)
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8
    const a2 = ((i + 1) / 8) * Math.PI * 2 + Math.PI / 8
    b.cyl(0.11, 0.11, 2.9, Math.sin(a) * 3.2, 2.25, z + Math.cos(a) * 3.2, TRIM, 5)
    if (i !== 7) tube(b, Math.sin(a) * 3.2, 1.6, z + Math.cos(a) * 3.2, Math.sin(a2) * 3.2, 1.6, z + Math.cos(a2) * 3.2, 0.05, TRIM, 3)
  }
  b.cyl(3.9, 3.9, 0.25, 0, 3.75, z, TRIM, 8)
  b.cone(4.2, 2.2, 0, 4.95, z, roofT, 8)
  b.cyl(0.6, 0.6, 0.6, 0, 6.1, z, TRIM, 8)
  b.cone(0.8, 0.9, 0, 6.85, z, roofT, 8)
  c.glow.box(0.3, 0.3, 0.3, 0, 3.3, z, '#fff1b8')
  sbox(b, 1.6, 0.27, 0.6, 0, 0.13, z + 4.1, '#e9e4d8', 0)
  sbox(b, 1.6, 0.27, 0.5, 0, 0.4, z + 3.75, '#e9e4d8', 0)
}

/** A railroad depot: long and low under a wide hipped roof, the agent's bay window, the station's name on its ends. */
const depot: PropBuilder = (c) => {
  const b = c.b
  const name = c.text ?? 'MIGHTY WASH'
  const paint = pick(c, ['#d9b56a', '#b5654a', '#c9bfa6', '#8fa88a'] as const, 1)
  const trim = pick(c, ['#6b2f22', '#2f5d4f', '#5a3a22'] as const, 2)
  const w = 24
  const d = 7
  const zc = -3.4 - d / 2
  footed(b, w + 6, 0.5, d + 6.4, 0, zc, '#8a8478', 0.1)
  const W = walls(b, w, 3.6, d, paint, 0, zc, 0.5)
  for (const f of [W.front, W.back]) fplane(b, f, w, 1.0, 0, 1.0, trim, 0.04)
  hip(b, w + 6, d + 6, 3.0, 0, 4.0, zc, '#5b6470', 0.72)
  sbox(b, w + 5.6, 0.16, d + 5.6, 0, 4.05, zc, trim, 0)
  for (let i = 0; i < 6; i++) {
    const u = -w / 2 + 0.2 + (i * (w - 0.4)) / 5
    for (const f of [W.front, W.back]) {
      const [x, z] = fpos(f, u, 1.3)
      wedge(b, 0.2, 1.2, 2.6, x, 2.85, z, trim, f.ry)
    }
  }
  // The bay, doors, windows, a freight door.
  const B = walls(b, 3.2, 3.6, 1.2, paint, 2, W.front.z + 0.6, 0.5)
  windows(c, B.front, -0.8, 0.8, 2.6, 0.9, 1.5, 2, 3, { frame: trim, lit: 0.9 })
  door(c, W.front, -2.4, 1.0, 2.2, trim, { v: 0.5, pane: true })
  windows(c, W.front, 5.6, 9.4, 2.6, 1.0, 1.6, 2, 4, { frame: trim, bars: true })
  windows(c, W.front, -5.4, -5.4, 2.6, 1.0, 1.6, 1, 5, { frame: trim, bars: true })
  fplane(b, W.front, 2.8, 2.7, -9.2, 1.9, trim, 0.05)
  fplane(b, W.front, 2.4, 2.5, -9.2, 1.8, tone(trim, 0.7), 0.09)
  for (const [f, s] of [[W.left, -1], [W.right, 1]] as const) {
    c.sign(name, 5.4, 0.8, s * (w / 2 + 0.08), 3.4, zc, { bg: '#f4f1e6', fg: '#22262e', ry: (s * Math.PI) / 2 })
    windows(c, f, 0, 0, 2.3, 1.0, 1.3, 1, s + 8, { frame: trim })
  }
  c.sign(name, 5.4, 0.8, 9, 5.6, zc + 2.6, { bg: '#f4f1e6', fg: '#22262e', rx: -0.75 })
  // A baggage cart on the platform.
  sbox(b, 2.4, 0.14, 1.2, -7, 1.2, -1.2, '#7a5a3c', 0)
  for (const u of [-7.8, -6.2]) b.cyl(0.4, 0.4, 1.3, u, 0.9, -1.2, '#5a3a22', 8, Math.PI / 2)
  sbox(b, 0.9, 0.6, 0.7, -7.2, 1.6, -1.2, '#8a4a3a', 0.1)
}

export const PROPS: Record<string, PropBuilder> = {
  storefront: storefrontOne,
  storefront_row: storefrontRow,
  theater,
  hotel,
  gas_station: gasStation,
  diner,
  drive_in: driveIn,
  motel,
  strip_mall: stripMall,
  car_lot: carLot,
  church,
  courthouse,
  school,
  bank,
  fire_station: fireStation,
  gazebo,
  depot,
  house_ranch: houseRanch,
  house_bungalow: houseBungalow,
  house_two_story: houseTwoStory,
  house_adobe: houseAdobe,
  mobile_home: mobileHome,
  feed_store: feedStore,
  coop,
  grain_bins: grainBins,
  warehouse,
  adobe_shop: adobeShop,
  pueblo,
  mission,
  office_tower: officeTower,
  office_block: officeBlock,
  stadium,
  water_tower_ball: waterTowerBall,
  water_tower_legs: waterTowerLegs,
  water_tower_stand: waterTowerStand,
  water_tower_old: waterTowerOld,
  radio_mast: radioMast,
  overpass,
  welcome_sign: welcomeSign,
}
