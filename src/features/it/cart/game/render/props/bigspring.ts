// Big Spring's own landmarks: the tall brick hotel downtown, the refinery beside the highway
// (its columns, its tank farm and the pipe bridges over the road), the rail yard's parked cars,
// the stone lookout on Scenic Mountain, the spring itself and the old stone amphitheatre in the
// park, the limestone-capped mesas, and the juniper and cholla that grow on them.
// A track places one as 'bigspring.<name>' (see ../propkit.ts for what a builder is handed).
//
// The buildings stand BEHIND their origin like the towns' (the origin is the middle of the front
// edge, `off` is the clear gap to the road); the mesa, the plants, the freight cars and the park
// sign stand ON it; the pipe bridge spans the road.
import type { Batch, Tint } from '../batch'
import { cornice, door, flag, footed, fplane, frustum, hip, person, pick, plane, sbox, SKIN, tone, tube, vehicle, walls, wedge, windows } from '../propkit'
import type { PropBuilder, PropCtx } from '../propkit'

const STEEL = '#8b949e'
const STEEL_D = '#5d6672'
const SILVER = '#c3ccd4'
const CONCRETE = '#b9b6ac'
const LIME = '#dccfae'
const LIME_D = '#bfae8a'
const LIME_L = '#ecdfc2'
const TIMBER = '#6b4a36'
const BUFF = '#c2a074'
const UPF = -Math.PI / 2

/** The turn of a face that the oncoming drivers read. */
const against = (c: PropCtx): number => (-c.flow * Math.PI) / 2

function flat(b: Batch, w: number, d: number, x: number, y: number, z: number, tint: Tint): void {
  plane(b, w, d, x, y, z, tint, 0, UPF)
}

// ------------------------------------------------------------------ downtown

/** Rows of sash windows, painted once for each shape of wall: the wall's own brick shows between them. */
const sashes = (cols: number, rows: number) => (g: CanvasRenderingContext2D, w: number, h: number) => {
  const cw = w / cols
  const ch = h / rows
  const glassTints = ['#7fa6c4', '#6b93b5', '#93b9d2', '#5f87aa', '#86aecb']
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const x = Math.round(i * cw + cw * 0.24)
      const y = Math.round(j * ch + ch * 0.18)
      const ww = Math.round(cw * 0.52)
      const hh = Math.round(ch * 0.6)
      g.fillStyle = '#f1e8d2'
      g.fillRect(x - 2, y - 2, ww + 4, hh + 5)
      g.fillStyle = glassTints[(i * 7 + j * 13 + cols) % 5]
      g.fillRect(x, y, ww, hh)
      if ((i * 3 + j * 5 + rows) % 4 === 0) {
        g.fillStyle = '#eadfc6'
        g.fillRect(x, y, ww, Math.round(hh * 0.45))
      }
      g.fillStyle = '#f1e8d2'
      g.fillRect(x, y + Math.round(hh * 0.5) - 1, ww, 2)
    }
  }
}

/**
 * The tall hotel: fifteen storeys of buff brick from the 1930s on a stone ground floor, stepping
 * back to a crown with the name in red letters on the roof, read from all four sides. It dwarfs
 * the rest of downtown. 26 x 21 x 62 m. text is its name (default CROSSROADS).
 */
const hotel: PropBuilder = (c) => {
  const b = c.b
  const name = c.text ?? 'CROSSROADS'
  const zc = -2.7 - 10
  const stone = '#e3d8c0'
  // The lobby block, the shaft, the crown and the plant room.
  const base = walls(b, 26, 7.4, 20, stone, 0, zc, 0, 0.1)
  const shaft = walls(b, 21.6, 46, 16, BUFF, 0, zc, 0, 0.22)
  const crown = walls(b, 15, 7.6, 11, tone(BUFF, 1.06), 0, zc, 46, 0.08)
  walls(b, 6.5, 3.2, 5, tone(BUFF, 0.9), 2.5, zc - 1.5, 53.6, 0.05)
  flat(b, 25.4, 19.4, 0, 7.43, zc, '#4a4d55')
  flat(b, 21, 15.4, 0, 46.03, zc, '#4a4d55')
  // Lighter piers up the corners, and stone bands where it steps back.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) sbox(b, 1.5, 46.4, 1.5, sx * 10.5, 23.2, zc + sz * 7.7, tone(BUFF, 1.12), 0.2)
  for (const f of [shaft.front, shaft.back]) cornice(b, f, 21.6, 46.5, stone, 0.45, 0.6)
  for (const f of [shaft.left, shaft.right]) cornice(b, f, 16, 46.5, stone, 0.45, 0.6)
  for (const f of [crown.front, crown.back]) cornice(b, f, 15, 53.9, stone, 0.4, 0.5)
  for (const f of [crown.left, crown.right]) cornice(b, f, 11, 53.9, stone, 0.4, 0.5)
  for (const f of [shaft.front, shaft.back]) fplane(b, f, 21.6, 0.5, 0, 9.4, stone, 0.05)
  // Eleven floors of sash windows on every side, two more in the crown.
  c.art('bs.sash7x11', 168, 330, sashes(7, 11), 18.2, 35, 0, 27.6, shaft.front.z + 0.07, 0)
  c.art('bs.sash7x11', 168, 330, sashes(7, 11), 18.2, 35, 0, 27.6, shaft.back.z - 0.07, Math.PI)
  c.art('bs.sash5x11', 120, 330, sashes(5, 11), 12.6, 35, shaft.right.x + 0.07, 27.6, zc, Math.PI / 2)
  c.art('bs.sash5x11', 120, 330, sashes(5, 11), 12.6, 35, shaft.left.x - 0.07, 27.6, zc, -Math.PI / 2)
  c.art('bs.sash5x2', 120, 60, sashes(5, 2), 13, 6, 0, 49.7, crown.front.z + 0.07, 0)
  c.art('bs.sash5x2', 120, 60, sashes(5, 2), 13, 6, 0, 49.7, crown.back.z - 0.07, Math.PI)
  c.art('bs.sash4x2', 96, 60, sashes(4, 2), 9.4, 6, crown.right.x + 0.07, 49.7, zc, Math.PI / 2)
  c.art('bs.sash4x2', 96, 60, sashes(4, 2), 9.4, 6, crown.left.x - 0.07, 49.7, zc, -Math.PI / 2)
  // The street front: tall lobby windows, the doors under a marquee.
  windows(c, base.front, -10.2, -5.2, 3.3, 3.2, 4.2, 2, 3, { frame: tone(stone, 0.7) })
  windows(c, base.front, 5.2, 10.2, 3.3, 3.2, 4.2, 2, 9, { frame: tone(stone, 0.7) })
  for (const f of [base.left, base.right]) windows(c, f, -7, 7, 3.6, 2.2, 3.4, 4, 21, { frame: tone(stone, 0.7) })
  door(c, base.front, 0, 3.4, 3.2, '#5a3a22', { pane: true, frame: tone(stone, 0.6) })
  sbox(b, 9, 0.7, 2.6, 0, 4.5, base.front.z + 1.3, '#22262e', 0)
  c.sign(`${name} HOTEL`, 8.6, 0.6, 0, 4.5, base.front.z + 2.62, { bg: '#22262e', fg: '#ffd23a' })
  for (let i = 0; i < 5; i++) plane(c.glow, 0.34, 0.34, -3.2 + i * 1.6, 4.13, base.front.z + 1.3, '#fff1b8', 0, Math.PI / 2)
  cornice(b, base.front, 26, 7.5, tone(stone, 0.92), 0.35, 0.45)
  // The roof sign: the name toward the street and away from it, HOTEL to each side.
  const top = 53.9
  for (const u of [-6, -2, 2, 6]) sbox(b, 0.18, 5.4, 0.18, u, top + 2.7, zc, STEEL_D, 0)
  for (const [z, ry] of [[zc + 5.3, 0], [zc - 5.3, Math.PI]] as const) {
    sbox(b, 14.4, 0.16, 0.16, 0, top + 0.5, z, STEEL_D, 0)
    c.sign(`${name}\nHOTEL`, 14, 5.2, 0, top + 3.3, z, { bg: 'none', fg: '#c8322c', border: '#fff6d8', px: 192, ry })
  }
  for (const [x, ry] of [[7.3, Math.PI / 2], [-7.3, -Math.PI / 2]] as const) c.sign('HOTEL', 10, 3, x, top + 2.2, zc, { bg: 'none', fg: '#c8322c', border: '#fff6d8', px: 128, ry })
  b.cyl(1.5, 1.5, 2.4, -3.6, top + 2.4, zc - 2, '#8a6a4a', 8)
  b.cone(1.7, 1.1, -3.6, top + 4.15, zc - 2, '#5b6470', 8)
  b.cyl(0.07, 0.1, 7, 2.5, top + 6.4, zc - 1.5, '#c9d2da', 5)
  c.glow.box(0.4, 0.4, 0.4, 2.5, top + 10, zc - 1.5, '#ff3a2a')
}

// ------------------------------------------------------------------ the refinery

/** A fractionating column: a tall vessel on a skirt, square platforms up it, a ladder, its vapour line over the top and down. */
function column(c: PropCtx, x: number, z: number, r: number, h: number, decks: number, tint: Tint, band: Tint): void {
  const b = c.b
  b.cyl(r, r, h + 3, x, (h - 3) / 2, z, tint, 10)
  b.cyl(r * 0.3, r, r * 0.9, x, h + r * 0.45, z, tone(tint, 0.9), 10)
  // Its dark skirt, and the painted band under the head that tells one unit from the next.
  b.cyl(r * 1.07, r * 1.07, 3.4, x, 1.7, z, STEEL_D, 10)
  b.cyl(r * 1.03, r * 1.03, h * 0.045, x, h * 0.955, z, band, 10)
  for (let i = 0; i < decks; i++) {
    const y = h * (0.32 + (0.6 * i) / Math.max(1, decks - 1))
    sbox(b, r * 2 + 2.6, 0.18, r * 2 + 2.6, x, y, z, STEEL_D, 0, i * 0.5)
  }
  sbox(b, 0.55, h * 0.92, 0.12, x, h * 0.5, z + r + 0.08, STEEL_D, 0)
  const px = x + r + 1.5
  tube(b, x, h + r * 0.85, z, px, h + r * 0.85, z, 0.3, SILVER, 5)
  tube(b, px, h + r * 0.85, z, px, 5, z, 0.3, SILVER, 5)
}

/** A pressure sphere on six legs with a stair to its crown, on its +x side or (side -1) its -x side. */
function sphere(c: PropCtx, x: number, z: number, r: number, side: 1 | -1 = 1): void {
  const b = c.b
  b.ball(r, r, r, x, r + 1.6, z, '#f1f3f6', 1, c.r(7) * 3)
  b.cyl(r * 1.01, r * 1.01, 0.5, x, r + 1.6, z, '#c8322c', 10)
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2
    tube(b, x + Math.sin(a) * r * 0.82, -2, z + Math.cos(a) * r * 0.82, x + Math.sin(a) * r * 0.82, r + 1.2, z + Math.cos(a) * r * 0.82, 0.22, STEEL, 4)
  }
  sbox(b, 2.2, 0.16, 2.2, x, r * 2 + 1.7, z, STEEL_D, 0)
  tube(b, x + side * (r + 1.5), 0, z + 1, x + side * 0.6, r * 2 + 1.7, z + 1, 0.14, STEEL_D, 3)
}

/**
 * The refinery: three fractionating columns, the cracker in its steel frame, a heater and its
 * stack, two pressure spheres, a pipe rack along the front with the company's board, and a flare
 * that burns. The road runs round it. 62 x 36 x 60 m. text is the name on the board.
 */
const refinery: PropBuilder = (c) => {
  const b = c.b
  const name = c.text ?? 'CAPROCK REFINING'
  // The slab it all stands on.
  footed(b, 62, 0.25, 34, 0, -18, '#a8a49a', 0.05)
  // The pipe rack along the front: five frames, four lines.
  for (let i = 0; i < 5; i++) {
    const x = -26 + i * 13
    for (const z of [-2, -5]) tube(b, x, -1, z, x, 7.6, z, 0.16, STEEL_D, 4)
    for (const y of [4.6, 7.4]) tube(b, x, y, -1.6, x, y, -5.4, 0.13, STEEL_D, 4)
  }
  const lines: [number, number, number, string][] = [[4.95, -2.6, 0.3, SILVER], [4.9, -3.6, 0.24, '#e0a526'], [7.75, -2.8, 0.32, SILVER], [7.7, -4.2, 0.22, '#c8322c']]
  for (const [y, z, r, tint] of lines) tube(b, -29, y, z, 29, y, z, r, tint, 5)
  sbox(b, 20.4, 2.9, 0.16, 0, 9.9, -1.9, '#22262e', 0)
  c.sign(name, 20, 2.5, 0, 9.9, -1.8, { bg: '#f4f1e6', fg: '#1f3f8a', border: '#c8322c', px: 96 })
  for (const u of [-8, 8]) tube(b, u, 7.4, -2, u, 8.6, -2, 0.1, STEEL_D, 3)
  // The columns.
  column(c, -11, -13, 2.8, 44, 5, SILVER, '#c8322c')
  column(c, -2.5, -17.5, 2.1, 35, 4, '#b3bcc6', '#1f55c9')
  column(c, 5, -12, 1.5, 27, 3, '#cfd6dc', '#e0a526')
  // The cracker: a reactor and a regenerator hung in a frame of steel, a riser between them.
  const fx = 18
  const fz = -17
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) sbox(b, 0.5, 33, 0.5, fx + sx * 6, 13.5, fz + sz * 5.5, STEEL_D, 0.2)
  for (const y of [9, 19, 29.6]) {
    for (const sz of [-1, 1]) tube(b, fx - 6, y, fz + sz * 5.5, fx + 6, y, fz + sz * 5.5, 0.16, STEEL_D, 4)
    for (const sx of [-1, 1]) tube(b, fx + sx * 6, y, fz - 5.5, fx + sx * 6, y, fz + 5.5, 0.16, STEEL_D, 4)
  }
  for (const sx of [-1, 1]) {
    tube(b, fx + sx * 6, 0, fz + 5.5, fx - sx * 6, 9, fz + 5.5, 0.09, STEEL_D, 3)
    tube(b, fx + sx * 6, 9, fz + 5.5, fx - sx * 6, 19, fz + 5.5, 0.09, STEEL_D, 3)
  }
  b.cyl(3, 3, 10, fx - 1.6, 16, fz, '#b9c2c9', 10)
  b.cyl(3, 0.7, 4, fx - 1.6, 9, fz, '#a8b2bb', 10)
  b.cyl(1.2, 3, 2.2, fx - 1.6, 22.1, fz, '#a8b2bb', 10)
  b.cyl(2.4, 2.4, 7, fx + 3, 25.5, fz - 1, '#c9d2da', 8)
  b.cyl(0.8, 2.4, 1.6, fx + 3, 29.8, fz - 1, '#b3bcc6', 8)
  tube(b, fx - 1.6, 23, fz, fx - 1.6, 31.5, fz, 0.45, SILVER, 5)
  tube(b, fx - 1.6, 31.5, fz, fx + 3, 31.5, fz - 1, 0.45, SILVER, 5)
  tube(b, fx + 3, 22, fz - 1, fx + 3, 6, fz - 1, 0.4, SILVER, 5)
  tube(b, fx - 1.6, 7, fz, fx - 1.6, 0, fz, 0.5, '#8a4a32', 5)
  sbox(b, 13, 0.2, 12, fx, 29.7, fz, STEEL, 0)
  // Steam off the top of it.
  c.sway(
    (w) => {
      w.ball(1.6, 1.3, 1.6, fx + 3, 32.6, fz - 1, '#f4f6fa')
      w.ball(2.2, 1.7, 2.2, fx + 4.4, 34.8, fz - 1.4, '#eef1f4')
      w.ball(2.8, 2.0, 2.6, fx + 6.6, 37.2, fz - 1.6, '#e6eaee')
    },
    (lx, ly) => [0.5 + (ly - 32) * 0.22, 0.35, 0.25, lx * 0.6 + ly * 0.5, 0.9],
  )
  // The heater and its stack, at the back: a buff box on a dark plinth, the stack banded red and white.
  const hx = -21.5
  const hz = -28
  const heater = walls(b, 8, 8, 6.5, '#cdbf9f', hx, hz, 0, 0.15)
  fplane(b, heater.front, 8, 1.4, 0, 0.7, STEEL_D, 0.05)
  for (const u of [-2.4, 0, 2.4]) fplane(b, heater.front, 0.9, 0.9, u, 2.6, '#3a3f4a', 0.05)
  frustum(b, 8, 6.5, 3, hx, 8, hz, '#a89a7c', 0.3)
  b.cyl(0.85, 1.1, 27, hx, 23.5, hz, '#9aa3ad', 8)
  for (const [y, tint] of [[35.4, '#c8322c'], [33.2, '#f4f6fa'], [31, '#c8322c']] as const) b.cyl(0.92, 0.97, 2.2, hx, y, hz, tint, 8)
  // Two spheres, the big one out at the end the cars come from, and the control room.
  sphere(c, -23, -12.5, 5.2, -1)
  sphere(c, -8.5, -29, 4.6)
  const room = walls(b, 11, 3.8, 5, '#e3ddd0', 6.5, -28.5, 0, 0.12)
  windows(c, room.front, -3.6, 3.6, 2.2, 1.4, 1.1, 4, 31)
  sbox(b, 11.6, 0.3, 5.6, 6.5, 3.95, -28.5, '#5b6470', 0)
  // The flare: a thin guyed stack well clear of the rest, a pilot ring, the flame.
  const lx = 27
  const lz = -31
  const H = 54
  b.cyl(0.4, 0.55, H + 3, lx, (H - 3) / 2, lz, '#7d8794', 6)
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4
    tube(b, lx, H * 0.72, lz, lx + Math.sin(a) * 13, -1, lz + Math.cos(a) * 13, 0.05, STEEL, 3)
  }
  b.cyl(0.9, 0.5, 1.2, lx, H + 0.3, lz, '#3a3f4a', 6)
  c.glow.cone(0.75, 3.2, lx, H + 2.4, lz, '#ffd95a', 6)
  c.sway(
    (w) => {
      w.cone(1.35, 5.4, lx, H + 3.4, lz, '#ff8a1e', 6)
      w.cone(0.9, 3.4, lx + 0.5, H + 5.6, lz, '#ffb436', 5)
    },
    (_x, ly) => {
      const k = Math.max(0, (ly - H - 0.7) / 5)
      return [1.5 * k, 0.5 * k, 0.5 * k, ly * 1.7, 6.5]
    },
  )
  for (const [x, y, z] of [[-11, 47.4, -13], [hx, 36.8, hz], [fx - 1.6, 32.2, fz]] as const) c.glow.box(0.45, 0.45, 0.45, x, y, z, '#ff3a2a')
}

/**
 * Three storage tanks behind an earth bund: floating-roof tanks in white and cream, a stair up
 * each, the company's name round the middle one. 62 x 22 x 13 m. text is the name.
 */
const tankFarm: PropBuilder = (c) => {
  const b = c.b
  const name = c.text ?? 'CAPROCK'
  footed(b, 62, 1.1, 1.2, 0, -0.6, '#a8926e', 0.2)
  for (let i = 0; i < 3; i++) {
    const mid = i === 1
    const x = (i - 1) * 20.5
    const r = mid ? 8.6 : 7.2 + c.r(i + 3) * 1.2
    const h = mid ? 11.5 : 8.5 + c.r(i + 6) * 2.5
    const z = -3 - r
    const paint = pick(c, ['#eef1f4', '#e6dfcf', '#dfe6e2'] as const, i + 1)
    b.cyl(r, r, h + 3, x, (h - 3) / 2, z, paint, 12)
    b.cyl(r * 0.12, r * 0.98, 0.8, x, h + 0.4, z, tone(paint, 0.88), 12)
    b.cyl(r + 0.05, r + 0.05, 0.6, x, h - 0.8, z, mid ? '#1f55c9' : '#c8322c', 12)
    b.cyl(r + 0.05, r + 0.05, 0.5, x, 0.25, z, tone(paint, 0.7), 12)
    // The stair, and the rail round the roof's edge by its head.
    tube(b, x - 5.4, 0, z + r + 0.5, x + 1.5, h, z + r + 0.5, 0.2, STEEL, 3)
    sbox(b, 2.4, 0.14, 1.1, x + 2.4, h + 0.05, z + r + 0.3, STEEL_D, 0)
    if (mid) c.band(name, r + 0.08, Math.min(15, name.length * 2), 2.3, x, h * 0.52, z, { bg: 'none', fg: '#1f3f8a', px: 96 })
  }
  // The manifold along the foot of the bund.
  tube(b, -29, 0.5, 0.4, 29, 0.5, 0.4, 0.26, '#e0a526', 5)
  for (const x of [-20.5, 0, 20.5]) {
    tube(b, x, 0.5, 0.4, x, 1.6, -0.6, 0.2, '#e0a526', 4)
    b.cyl(0.3, 0.3, 0.14, x + 1.2, 0.95, 0.4, '#c8322c', 6, Math.PI / 2)
  }
}

/**
 * A pipe bridge over the road: two braced steel towers and a truss carrying four lines across,
 * two of them jumping up in an expansion loop over the middle, all four running down into the
 * ground at each end. A yellow board hangs on it facing the cars. Clear under it: 9.8 m.
 * text is the board's words. Spans: place with `off` 2 to 8.
 */
const pipeBridge: PropBuilder = (c) => {
  const b = c.b
  const hw = c.road?.halfW ?? 9
  const off = c.road ? Math.max(1.5, c.road.off) : 3
  const far = off * 2 + hw * 2
  const mid = off + hw
  const Y0 = 9.9
  const Y1 = 12.1
  const W = 1.9
  for (const z of [0, far]) {
    footed(b, 5, 0.7, 1.7, 0, z, CONCRETE, 0.1)
    for (const x of [-W, W]) sbox(b, 0.42, Y1, 0.42, x, Y1 / 2, z, STEEL_D, 0.2)
    for (let k = 0; k < 2; k++) {
      const y0 = 0.9 + k * 4.4
      tube(b, -W, y0, z, W, y0 + 4.4, z, 0.09, STEEL, 3)
      tube(b, W, y0, z, -W, y0 + 4.4, z, 0.09, STEEL, 3)
    }
    c.glow.box(0.36, 0.36, 0.36, 0, Y1 + 0.4, z, '#ffb020')
  }
  for (const x of [-W, W]) {
    for (const y of [Y0, Y1]) tube(b, x, y, -0.3, x, y, far + 0.3, 0.15, STEEL_D, 4)
    const n = Math.max(4, Math.round(far / 3.4))
    for (let i = 0; i < n; i++) tube(b, x, i % 2 ? Y0 : Y1, (far * i) / n, x, i % 2 ? Y1 : Y0, (far * (i + 1)) / n, 0.07, STEEL, 3)
  }
  for (let i = 0; i <= 4; i++) tube(b, -W, Y0, (far * i) / 4, W, Y0, (far * i) / 4, 0.1, STEEL_D, 3)
  const lines: [string, number][] = [[SILVER, 0.34], ['#e0a526', 0.26], ['#d9dee3', 0.3], ['#2f7d4f', 0.22]]
  lines.forEach(([tint, r], i) => {
    const x = -1.3 + i * 0.87
    const y = Y0 + 0.12 + r
    if (i === 1 || i === 2) {
      const a = mid - 2.6 - i * 0.5
      const e = mid + 2.6 + i * 0.5
      const up = Y1 + 1.2 + i * 0.7
      tube(b, x, y, -0.7, x, y, a, r, tint, 5)
      tube(b, x, y, a, x, up, a, r, tint, 5)
      tube(b, x, up, a, x, up, e, r, tint, 5)
      tube(b, x, up, e, x, y, e, r, tint, 5)
      tube(b, x, y, e, x, y, far + 0.7, r, tint, 5)
    } else tube(b, x, y, -0.7, x, y, far + 0.7, r, tint, 5)
    tube(b, x, y, -0.7, x, -1.5, -0.7, r, tint, 5)
    tube(b, x, y, far + 0.7, x, -1.5, far + 0.7, r, tint, 5)
  })
  // The board, facing the cars: on the side of the truss they come from.
  const ry = against(c)
  const words = c.text ?? pick(c, ['CAPROCK REFINING', 'NO SMOKING', 'HARD HAT AREA', 'UNIT 2'] as const, 1)
  sbox(b, 0.14, 1.9, 9.4, -c.flow * (W + 0.2), Y0 + 1.1, mid, '#22262e', 0)
  c.sign(words, 9.2, 1.7, -c.flow * (W + 0.29), Y0 + 1.1, mid, { ry, bg: '#f2c230', fg: '#15171c', border: '#15171c', px: 96 })
}

// ------------------------------------------------------------------ the rail yard

/**
 * Three freight cars standing on a siding: a boxcar, a tank car and a covered hopper, coupled.
 * Stands ON its origin, its length along the road, on the rails of a `side.rail_track` placed at
 * the same spot. 44 x 3 x 5.3 m. text is the railroad's name on the boxcar; seed re-orders and repaints.
 */
const freight: PropBuilder = (c) => {
  const b = c.b
  const name = c.text ?? 'WEST TEXAS & PACIFIC'
  const Y = 0.48
  const order = Math.floor(c.r(1) * 3)
  const tints = ['#8a3a26', '#2f5d8a', '#c8a23a', '#6a4a3a', '#7a2f2a'] as const
  for (let i = 0; i < 3; i++) {
    const kind = (i + order) % 3
    const x = (i - 1) * 14.7
    const tint = pick(c, tints, i + 2)
    for (const s of [-1, 1]) {
      sbox(b, 2.2, 0.7, 2.3, x + s * 4.6, Y + 0.75, 0, '#1c1e24', 0)
      sbox(b, 0.9, 0.24, 0.3, x + s * 7.1, Y + 1.0, 0, '#1c1e24', 0)
    }
    if (kind === 0) {
      sbox(b, 13.4, 3.4, 2.9, x, Y + 3.0, 0, tint, 0.15)
      sbox(b, 13.6, 0.2, 3.0, x, Y + 4.78, 0, tone(tint, 0.8), 0)
      for (const [z, ry] of [[1.46, 0], [-1.46, Math.PI]] as const) {
        plane(b, 2.6, 2.9, x, Y + 2.9, z, tone(tint, 0.8), ry)
        c.sign(name, 9.6, 1.0, x, Y + 4.0, z + (ry ? -0.02 : 0.02), { bg: 'none', fg: '#f4f1e6', ry })
      }
    } else if (kind === 1) {
      b.cyl(1.45, 1.45, 12.6, x, Y + 2.9, 0, '#22262e', 10, 0, 0, Math.PI / 2)
      b.cyl(0.5, 0.5, 0.7, x, Y + 4.5, 0, '#3a3f4a', 7)
      sbox(b, 13.6, 0.3, 2.4, x, Y + 1.35, 0, '#22262e', 0)
      b.cyl(1.47, 1.47, 0.5, x, Y + 2.9, 0, '#f2c230', 10, 0, 0, Math.PI / 2)
    } else {
      const grey = '#b9c2c9'
      sbox(b, 12.8, 2.4, 2.9, x, Y + 3.5, 0, grey, 0.15)
      for (const s of [-1, 1]) wedge(b, 2.9, 1.3, 3.2, x + s * 4.8, Y + 1.0, 0, grey, (-s * Math.PI) / 2)
      sbox(b, 6.4, 1.3, 2.8, x, Y + 1.65, 0, tone(grey, 0.85), 0)
      for (let k = 0; k < 5; k++) sbox(b, 0.14, 2.4, 3.0, x - 5.2 + k * 2.6, Y + 3.5, 0, tone(grey, 0.8), 0)
      sbox(b, 12, 0.2, 1.0, x, Y + 4.8, 0, tone(grey, 0.7), 0)
    }
  }
}

// ------------------------------------------------------------------ Scenic Mountain

const STRATA = ['#c98a6a', '#b9775a', '#d29a78'] as const

/** The beds of a rock face: thin courses of darker and paler stone, broken here and there, and a few joints down it. */
const beds = (g: CanvasRenderingContext2D, w: number, h: number): void => {
  const courses: [number, string, number][] = [[0.08, '#8f4f3a', 3], [0.3, '#d9a283', 2], [0.5, '#96553f', 5], [0.7, '#cf9678', 2], [0.86, '#874836', 3]]
  courses.forEach(([f, tint, t], i) => {
    g.fillStyle = tint
    let x = (i * 37) % 23
    while (x < w) {
      const len = 44 + ((x * 7 + i * 29) % 61)
      g.fillRect(x, Math.round(h * f) + ((x >> 5) % 2), Math.min(len, w - x), t)
      x += len + 2 + ((x * 5 + i * 3) % 5)
    }
  })
  g.fillStyle = '#7a4232'
  for (const [u, v0, v1] of [[0.13, 0, 0.5], [0.41, 0.3, 1], [0.58, 0, 0.3], [0.86, 0.5, 1]] as const) g.fillRect(Math.round(w * u), Math.round(h * v0), 2, Math.round(h * (v1 - v0)))
}

/**
 * A limestone-capped mesa for the middle distance: a long flat-topped bluff, red talus under a
 * band of cliff and a pale cap, juniper dotted up its slopes. Stands ON its origin, its length
 * along the road. About 150 x 80 x 38 m; seed re-rolls its shape. Give it room: `off` 60 or more.
 */
const mesa: PropBuilder = (c) => {
  const b = c.b
  const H = 30 + c.r(1) * 12
  const L = 96 + c.r(2) * 40
  const talus = c.theme.near
  const lobes = 3
  for (let i = 0; i < lobes; i++) {
    const x = (i - (lobes - 1) / 2) * (L / lobes)
    const z = (c.r(i + 3) - 0.5) * 22
    const R = 27 + c.r(i + 7) * 12
    const h = H * (0.9 + i * 0.045)
    const ry = c.r(i + 11) * 3
    // The talus runs on down into the ground: on a slope it never shows its underside.
    b.cyl(R * 0.8, R * 1.75, h * 0.62 + 8, x, h * 0.31 - 4, z, i % 2 ? talus : tone(talus, 0.93), 8, 0, ry)
    b.cyl(R * 0.72, R * 0.8, h * 0.3, x, h * 0.77, z, STRATA[i % 3], 8, 0, ry)
    b.cyl(R * 0.75, R * 0.73, h * 0.08, x, h * 0.96, z, LIME_L, 8, 0, ry)
    b.cyl(R * 0.74, R * 0.74, 0.9, x, h * 0.7, z, LIME, 8, 0, ry)
  }
  for (let k = 0; k < 6; k++) {
    const a = c.r(k + 20) * Math.PI * 2
    const d = 34 + c.r(k + 30) * 14
    const x = (c.r(k + 40) - 0.5) * L * 0.7 + Math.sin(a) * d
    const z = Math.cos(a) * d
    b.ball(2.6, 1.9, 2.6, x, H * 0.62 * Math.max(0.05, 1 - (d - 24) / 30) + 1, z, k % 2 ? '#4a6b3a' : '#3f5f38')
  }
}

/**
 * A length of bluff beside the road, where the mountain road is cut into the slope: a talus
 * apron, two ledges of red rock and a cap of pale limestone, a juniper holding on up top.
 * Stands BEHIND its origin; 27 m along the road, 12 deep, 8 to 13 m tall (seed). Made for runs:
 * `count` with `step` 26 m of the lap. Its rock runs 6 m into the ground, for the slope of a climb.
 */
const bluff: PropBuilder = (c) => {
  const b = c.b
  const H = 8 + c.r(1) * 5
  const talus = c.theme.near
  const lean = (c.r(2) - 0.5) * 0.06
  sbox(b, 27.4, 6, 6.4, 0, -3.2, -3.2, talus, 0)
  wedge(b, 27.4, 3.6, 6.4, 0, -0.25, -3.2, talus)
  sbox(b, 27, H * 0.46 + 6, 6.6, 0, (H * 0.46 - 6) / 2, -8.6, STRATA[1], 0.25, lean)
  const ux = (c.r(3) - 0.5) * 1.4
  sbox(b, 25.4, H * 0.3, 5.6, ux, H * 0.61, -9, STRATA[Math.floor(c.r(4) * 3) % 3], 0.2, -lean)
  // The beds of the rock, drawn on both ledges' faces.
  c.art('bs.beds', 256, 48, beds, 26.6, H * 0.4, Math.sin(lean) * 3.36, H * 0.26, -8.6 + Math.cos(lean) * 3.36, lean)
  c.art('bs.beds', 256, 48, beds, 25, H * 0.28, ux - Math.sin(lean) * 2.86, H * 0.61, -9 + Math.cos(lean) * 2.86, -lean)
  // The cap is broken in two: one length stands a little taller and further back than the other.
  const split = (c.r(10) - 0.5) * 8
  const tallLeft = c.r(11) < 0.5 ? 1 : -1
  const wa = 13.6 + split
  const wb = 27.2 - wa
  sbox(b, wa, H * 0.24, 6.4, -13.6 + wa / 2, H * 0.88, -8.7, LIME_L, 0.25, lean * 0.5)
  sbox(b, wb, H * 0.24, 6.4, 13.6 - wb / 2, H * 0.88, -8.7, tone(LIME_L, 0.96), 0.25, lean * 0.5)
  sbox(b, tallLeft > 0 ? wa - 1 : wb - 1, H * 0.11, 5.2, tallLeft > 0 ? -13.6 + wa / 2 : 13.6 - wb / 2, H * 1.055, -9.4, LIME, 0.2, -lean)
  sbox(b, 26.6, 0.5, 6.1, 0, H * 0.755, -8.75, tone(LIME_D, 0.8), 0, lean * 0.5)
  // A buttress standing out of the face, and the blocks fallen from it.
  const bx = (c.r(5) - 0.5) * 16
  sbox(b, 4.6, H * 0.7 + 6, 3, bx, (H * 0.7 - 6) / 2, -5.6, STRATA[0], 0.3, c.r(6) - 0.5)
  b.ball(2.1, 1.5, 1.8, bx + 6, 0.5, -1.6, STRATA[2], 0, c.r(7) * 3)
  sbox(b, 1.9, 1.5, 1.6, -bx * 0.8 - 3, 0.9, -2.6, LIME_D, 0.25, c.r(12) * 3, 0.3)
  sbox(b, 1.2, 1.0, 1.3, -bx * 0.8 - 0.6, 0.4, -1.2, STRATA[1], 0.25, c.r(13) * 3, 0, 0.25)
  b.ball(2.3, 1.6, 2.2, -bx * 0.6, H + 1.1, -8.4, '#3f5f38', 0, c.r(8) * 3)
  b.ball(1.5, 1.1, 1.5, -bx * 0.6 + 2.6, H + 0.7, -9.6, '#4a6b3a', 0, c.r(9) * 3)
}

/** A redberry juniper: a low, dense, dark cedar on a twisted trunk. 4 x 4 x 3.4 m. */
const juniper: PropBuilder = (c) => {
  const b = c.b
  tube(b, 0, -0.5, 0, 0.2, 0.8, 0.1, 0.24, '#6b5a48', 4)
  b.ball(1.8, 1.2, 1.7, 0.1, 1.25, 0, '#3f5f38', 0, c.r(1) * 3)
  b.ball(1.35, 0.95, 1.3, -1.1, 0.95, 0.6, '#4a6b3a', 0, c.r(2) * 3)
  b.ball(1.2, 1.0, 1.15, 0.8, 2.0, -0.4, '#56794a', 0, c.r(3) * 3)
  b.ball(1.1, 0.75, 1.05, 0.7, 0.75, -1.1, '#39553a', 0, c.r(4) * 3)
}

/** A tree cholla: jointed arms on a short trunk, pale with spines, magenta blooms at the tips. 2.4 x 2.4 x 2.6 m. */
const cholla: PropBuilder = (c) => {
  const b = c.b
  const green = '#8a9c5a'
  tube(b, 0, -0.4, 0, 0, 1.1, 0, 0.16, '#6f7a4a', 5)
  const arms = 5
  for (let i = 0; i < arms; i++) {
    const a = (i / arms) * Math.PI * 2 + c.r(i) * 0.8
    const y0 = 0.6 + c.r(i + 5) * 0.5
    const len = 0.7 + c.r(i + 9) * 0.5
    const ex = Math.sin(a) * len
    const ez = Math.cos(a) * len
    tube(b, 0, y0, 0, ex, y0 + 0.3, ez, 0.1, green, 4)
    tube(b, ex, y0 + 0.3, ez, ex * 1.25, y0 + 1.15 + c.r(i + 13) * 0.4, ez * 1.25, 0.09, i % 2 ? '#a3b36a' : green, 4)
    if (i % 2 === 0) sbox(b, 0.16, 0.14, 0.16, ex * 1.25, y0 + 1.25 + c.r(i + 13) * 0.4, ez * 1.25, '#d6367a', 0)
  }
}

/** A park sign in the old style: two stone piers and a routed timber board. text is its words (default the state park's). */
const parkSign: PropBuilder = (c) => {
  const b = c.b
  const text = c.text ?? 'SCENIC MOUNTAIN\nSTATE PARK'
  const ry = -c.flow * 0.5
  const cs = Math.cos(ry)
  const sn = Math.sin(ry)
  for (const u of [-3.4, 3.4]) {
    footed(b, 1.3, 2.9, 1.3, u * cs, -u * sn, LIME, 0.2, ry)
    sbox(b, 1.6, 0.3, 1.6, u * cs, 3.05, -u * sn, LIME_D, 0, ry)
  }
  sbox(b, 5.8, 2.1, 0.3, 0, 1.75, 0, TIMBER, 0.1, ry)
  c.sign(text, 5.4, 1.8, sn * 0.17, 1.75, cs * 0.17, { ry, bg: '#5a3d2a', fg: '#f6e7c0', px: 128 })
}

/**
 * The lookout on the summit: a shelter of limestone piers and heavy timber under a low hipped
 * roof, built in the 1930s, a chimney at one end, a stone wall along its front, two telescopes,
 * the state flag, visitors at the wall and their pickups parked behind. A board gives the
 * mountain's name and height to the cars as they come. 22 x 20 x 11 m. text is the board's words.
 */
const lookout: PropBuilder = (c) => {
  const b = c.b
  const text = c.text ?? 'SCENIC MOUNTAIN\nELEV 2811 FT'
  const zc = -7.5
  footed(b, 17, 0.4, 10, 0, zc, LIME_D, 0.1)
  for (const x of [-7.2, -2.4, 2.4, 7.2]) {
    for (const z of [zc - 3.9, zc + 3.9]) {
      sbox(b, 1.15, 3.0, 1.15, x, 1.9, z, x * z > 0 ? LIME : LIME_L, 0.2)
      sbox(b, 0.34, 0.5, 0.34, x, 3.6, z, TIMBER, 0)
    }
  }
  for (const z of [zc - 3.9, zc + 3.9]) sbox(b, 16.4, 0.45, 0.5, 0, 3.95, z, TIMBER, 0)
  for (const x of [-7.2, 7.2]) sbox(b, 0.5, 0.45, 8.3, x, 3.95, zc, TIMBER, 0)
  hip(b, 18.6, 11.4, 2.5, 0, 4.15, zc, '#6f5a48', 0.5)
  sbox(b, 18.2, 0.16, 11, 0, 4.2, zc, tone(TIMBER, 0.8), 0)
  // The chimney, at the end the cars leave by.
  footed(b, 2.2, 7.4, 1.8, c.flow * 8.4, zc, LIME, 0.25)
  sbox(b, 2.5, 0.35, 2.1, c.flow * 8.4, 7.55, zc, LIME_D, 0)
  // The low wall along the front, a gap in its middle.
  for (const x of [-7, 7]) footed(b, 9, 0.9, 0.7, x, -0.6, LIME, 0.2)
  for (const x of [-11.6, -2.4, 2.4, 11.6]) sbox(b, 1.0, 1.25, 1.0, x, 0.62, -0.6, LIME_L, 0.15)
  // A table inside, telescopes at the wall, people.
  sbox(b, 2.6, 0.12, 1.0, -2, 1.2, zc, TIMBER, 0)
  for (const dz of [-0.8, 0.8]) sbox(b, 2.6, 0.1, 0.36, -2, 0.85, zc + dz, TIMBER, 0)
  for (const x of [-5.2, 5.6]) {
    b.cyl(0.07, 0.1, 1.3, x, 0.65, -1.6, STEEL_D, 5)
    sbox(b, 0.3, 0.3, 0.75, x, 1.4, -1.5, SILVER, 0, 0.3)
  }
  const shirts = ['#c8322c', '#1f6fd6', '#f2c230', '#f4f6fa', '#3bb273'] as const
  const folk: [number, number, number][] = [[-5.2, -2.3, 0], [-4.1, -1.9, 0.4], [4.4, -1.8, -0.3], [9, -2, 0.2], [-0.4, zc + 0.3, 1.2]]
  folk.forEach(([x, z, ry], i) => person(b, x, z < zc + 2 && z > zc - 2 ? 0.4 : 0, z, shirts[i % 5], pick(c, SKIN, i + 3), ry, 1.62 + (i % 3) * 0.08))
  // The Texas flag.
  const fx = -c.flow * 11.6
  b.cyl(0.07, 0.11, 10.5, fx, 5.25, -3.2, '#c9d2da', 5)
  b.ball(0.16, 0.16, 0.16, fx, 10.6, -3.2, '#e0a526')
  flag(c, fx + 0.1, 10.2, -3.2, 3.3, 2.2, (i, j) => (i < 2 ? '#1f3f8a' : j < 2 ? '#f4f6fa' : '#c8322c'), 0, 6, 4)
  // The board, at the end the cars come from, turned to meet them.
  const sx = -c.flow * 13.4
  const ry = against(c) * 0.72
  const cs = Math.cos(ry)
  const sn = Math.sin(ry)
  for (const u of [-2.6, 2.6]) footed(b, 0.9, 3.4, 0.9, sx + u * cs, -1.4 - u * sn, LIME, 0.2, ry)
  sbox(b, 4.6, 2.3, 0.26, sx, 2.1, -1.4, TIMBER, 0.1, ry)
  c.sign(text, 4.3, 2.0, sx + sn * 0.15, 2.1, -1.4 + cs * 0.15, { ry, bg: '#5a3d2a', fg: '#f6e7c0', px: 128 })
  // Pickups behind.
  vehicle(c, 'pickup', -4.5, zc - 9.4, Math.PI / 2, undefined, 1)
  vehicle(c, 'suv', 3, zc - 9.8, -Math.PI / 2 + 0.2, undefined, 2)
}

// ------------------------------------------------------------------ the park

/** A cottonwood: a pale trunk, a tall loose crown of bright leaves. */
function cottonwood(c: PropCtx, x: number, z: number, h: number, k: number): void {
  const b = c.b
  tube(b, x, -1, z, x + 0.3, h * 0.5, z, 0.34, '#b9ab94', 5)
  tube(b, x + 0.3, h * 0.5, z, x - 0.9, h * 0.72, z + 0.5, 0.2, '#b9ab94', 4)
  b.ball(h * 0.3, h * 0.24, h * 0.28, x + 0.4, h * 0.8, z, '#7fae5a', 0, c.r(k) * 3)
  b.ball(h * 0.24, h * 0.2, h * 0.24, x - 1.6, h * 0.66, z + 0.8, '#6f9f4f', 0, c.r(k + 1) * 3)
  b.ball(h * 0.2, h * 0.18, h * 0.2, x + 1.7, h * 0.6, z - 0.7, '#8fbb62', 0, c.r(k + 2) * 3)
}

/** A cottonwood standing alone, for the park's shade: 9 to 12 m tall (seed). Stands ON its origin. */
const cottonwoodTree: PropBuilder = (c) => cottonwood(c, 0, 0, 9 + c.r(1) * 3, 5)

/**
 * A picnic shelter as the park was given in the 1930s: four limestone piers under a low timber
 * roof, a stone table and its benches, a cooler, somebody come to watch the race. Stands ON its
 * origin. 8 x 6.2 x 4.5 m.
 */
const picnic: PropBuilder = (c) => {
  const b = c.b
  footed(b, 7.4, 0.2, 5.8, 0, 0, LIME_D, 0.05)
  for (const x of [-2.9, 2.9]) for (const z of [-2.1, 2.1]) sbox(b, 0.85, 2.6, 0.85, x, 1.5, z, x * z > 0 ? LIME : LIME_L, 0.2)
  for (const z of [-2.1, 2.1]) sbox(b, 7, 0.32, 0.4, 0, 2.95, z, TIMBER, 0)
  hip(b, 8, 6.2, 1.5, 0, 3.1, 0, '#6f5a48', 0.5)
  sbox(b, 2.6, 0.16, 1.0, 0, 1.0, 0, LIME_L, 0)
  sbox(b, 0.6, 0.72, 0.5, 0, 0.56, 0, LIME, 0.1)
  for (const dz of [-0.95, 0.95]) sbox(b, 2.6, 0.12, 0.36, 0, 0.66, dz, TIMBER, 0)
  sbox(b, 0.7, 0.42, 0.44, -0.7, 1.29, 0.1, pick(c, ['#1f6fd6', '#c8322c', '#3bb273'] as const, 2), 0.1)
  person(b, 2.1, 0.2, 2.6, pick(c, ['#f2c230', '#f4f6fa', '#ff8a3a'] as const, 3), pick(c, SKIN, 4), 0.3, 1.68)
  person(b, 1.2, 0.2, 2.8, pick(c, ['#c8322c', '#1f6fd6', '#9b5de5'] as const, 5), pick(c, SKIN, 6), -0.2, 1.2)
}

/**
 * The big spring: a pool of clear water in a basin of limestone under a ledged bluff, the water
 * running from a crack in the rock, cottonwoods over it, a rail and a stone marker out front.
 * 34 x 30 x 12 m. text is the marker's words.
 */
const spring: PropBuilder = (c) => {
  const b = c.b
  const text = c.text ?? 'THE BIG SPRING'
  const pz = -13
  // The bluff behind: three ledges stepping back, the top one overhanging, a dark crack under it.
  footed(b, 30, 3.2, 9, 0, pz - 12.5, LIME_D, 0.25, 0.05)
  sbox(b, 26, 2.6, 7.5, -1, 4.5, pz - 13.4, '#c9b592', 0.2, -0.04)
  sbox(b, 28.5, 1.5, 9.4, 0.5, 6.5, pz - 12.6, LIME, 0.15, 0.03)
  sbox(b, 17, 2.2, 6.5, 4, 8.3, pz - 14.5, '#c2ad88', 0.2, 0.1)
  plane(b, 5.2, 2.2, -2.2, 1.5, pz - 7.93, '#2a2622')
  // The pool, a hand above the bank inside its rim of rock: shallow and pale at its edge, deep in the middle.
  b.cyl(9.6, 9.6, 0.5, -1, -0.07, pz, '#3f9aa6', 12)
  b.cyl(6.4, 6.4, 0.5, -2, -0.05, pz - 1, '#2a7f96', 10)
  b.cyl(3.6, 3.6, 0.5, 5.5, -0.06, pz + 2.5, '#3f9aa6', 8)
  // Light on the water, drifting.
  c.sway(
    (w) => {
      for (let k = 0; k < 7; k++) plane(w, 1.6 + c.r(k + 50) * 1.6, 0.16, -1 + (c.r(k + 60) - 0.5) * 12, 0.215, pz + (c.r(k + 70) - 0.5) * 11, '#c9f1ee', c.r(k + 80) * 3, UPF)
    },
    (lx, _y, lz) => [0.5, 0, 0.2, lx * 0.9 + lz * 0.7, 0.8],
  )
  // Water down the rock from the crack.
  plane(b, 0.9, 1.5, -2.2, 0.9, pz - 7.9, '#bfe9ea')
  // The basin's rim of limestone blocks.
  const n = 13
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + 0.2
    if (Math.cos(a) < -0.86) continue
    const r = 10.2 + c.r(i + 5) * 1.6
    b.ball(1.3 + c.r(i + 20) * 1.1, 0.55 + c.r(i + 30) * 0.6, 1.1 + c.r(i + 40) * 0.8, -1 + Math.sin(a) * r, 0.2, pz + Math.cos(a) * r * 0.92, i % 3 ? LIME : LIME_L, 0, c.r(i) * 3)
  }
  cottonwood(c, -13.5, pz - 2, 11, 90)
  cottonwood(c, 12.5, pz - 4.5, 9, 94)
  // Reeds at the water's edge.
  for (let k = 0; k < 6; k++) {
    const a = 0.9 + k * 0.32
    tube(b, -1 + Math.sin(a) * 9.3, 0, pz + Math.cos(a) * 8.6, -1 + Math.sin(a) * 9.5, 1.3 + c.r(k + 44) * 0.6, pz + Math.cos(a) * 8.8, 0.07, '#6f8f3f', 3)
  }
  // A timber rail along the front, the marker in its gap.
  for (const s of [-1, 1]) {
    for (const u of [3, 7.5, 12]) sbox(b, 0.2, 1.1, 0.2, s * u, 0.55, -1, TIMBER, 0)
    sbox(b, 9.4, 0.14, 0.12, s * 7.5, 0.95, -1, TIMBER, 0)
    sbox(b, 9.4, 0.14, 0.12, s * 7.5, 0.55, -1, TIMBER, 0)
  }
  footed(b, 3.6, 1.9, 0.9, 0, -1.1, LIME, 0.2)
  c.sign(text, 3.2, 0.8, 0, 1.3, -0.62, { bg: '#4a4038', fg: '#f1dfb0' })
  person(b, 4.6, 0, -3.6, '#f2c230', SKIN[1], Math.PI, 1.7)
  person(b, 5.5, 0, -3.8, '#1f6fd6', SKIN[0], Math.PI - 0.3, 1.2)
}

/**
 * The stone amphitheatre: six curved rows of limestone seats climbing a bank round a stage, a
 * stone wall behind the top row, a few people on the seats. Seen from the road you look past the
 * stage up the rows. 40 x 24 x 7 m. text is the board's words.
 */
const amphitheatre: PropBuilder = (c) => {
  const b = c.b
  const text = c.text ?? 'CITY PARK\nAMPHITHEATER'
  const oz = -5
  const rows = 6
  const segs = 7
  const span = 2.5
  const RISE = 1.25
  for (let r = 0; r < rows; r++) {
    const rad = 8.5 + r * 2.1
    const top = 0.7 + r * RISE
    for (let s = 0; s < segs; s++) {
      const a = -span / 2 + (span * (s + 0.5)) / segs
      const len = 2 * rad * Math.tan(span / segs / 2) + 0.5
      sbox(b, len, top + 3, 2.2, Math.sin(a) * rad, (top - 3) / 2, oz - Math.cos(a) * rad, (r + s) % 2 ? LIME : LIME_L, 0.3, -a)
    }
  }
  // The wall round the top row.
  const wr = 8.5 + rows * 2.1
  for (let s = 0; s < segs; s++) {
    const a = -span / 2 + (span * (s + 0.5)) / segs
    sbox(b, 2 * wr * Math.tan(span / segs / 2) + 0.5, 11.2, 0.8, Math.sin(a) * wr, 2.6 + (rows - 1) * RISE - 5.6, oz - Math.cos(a) * wr, LIME_D, 0.3, -a)
  }
  // The stage and its two stone pylons.
  footed(b, 12, 0.7, 5, 0, oz + 1, LIME_D, 0.15)
  for (const s of [-1, 1]) {
    footed(b, 1.6, 4.2, 1.6, s * 6.6, oz + 1.5, LIME, 0.25)
    sbox(b, 1.9, 0.3, 1.9, s * 6.6, 4.35, oz + 1.5, LIME_D, 0)
  }
  // People on the seats, looking at the road.
  const shirts = ['#c8322c', '#1f6fd6', '#f2c230', '#f4f6fa', '#3bb273', '#ff8a3a'] as const
  for (let k = 0; k < 9; k++) {
    const r = 1 + Math.floor(c.r(k + 3) * (rows - 1))
    const a = (c.r(k + 13) - 0.5) * span * 0.86
    const rad = 8.5 + r * 2.1
    const x = Math.sin(a) * rad
    const z = oz - Math.cos(a) * rad
    const y = 0.7 + r * RISE
    sbox(b, 0.5, 0.62, 0.34, x, y + 0.31, z, shirts[k % 6], 0.1, -a)
    sbox(b, 0.26, 0.26, 0.26, x, y + 0.78, z, pick(c, SKIN, k + 23), 0, -a)
  }
  // Its board by the road, turned to meet the cars.
  const sx = -c.flow * 15
  const ry = against(c) * 0.6
  const cs = Math.cos(ry)
  const sn = Math.sin(ry)
  for (const u of [-2.4, 2.4]) footed(b, 0.8, 2.6, 0.8, sx + u * cs, -1.2 - u * sn, LIME, 0.2, ry)
  sbox(b, 4.2, 1.8, 0.24, sx, 1.7, -1.2, TIMBER, 0.1, ry)
  c.sign(text, 3.9, 1.5, sx + sn * 0.14, 1.7, -1.2 + cs * 0.14, { ry, bg: '#5a3d2a', fg: '#f6e7c0', px: 128 })
}

export const PROPS: Record<string, PropBuilder> = {
  hotel,
  refinery,
  tank_farm: tankFarm,
  pipe_bridge: pipeBridge,
  freight,
  mesa,
  bluff,
  juniper,
  cholla,
  park_sign: parkSign,
  lookout,
  spring,
  amphitheatre,
  cottonwood: cottonwoodTree,
  picnic,
}
