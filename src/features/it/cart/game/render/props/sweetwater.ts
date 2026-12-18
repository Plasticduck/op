// The Sweetwater track's own landmarks and buildings: the wind farm on the ridge (turbines whose
// blades sweep over the road, a blade on a lowboy), the roundup's giant rattlesnake and the county
// coliseum, the wartime airfield (hangars, silver trainers, the tower), and the gypsum pit
// (white benches, stockpiles, the wallboard plant).
// A track places one as 'sweetwater.<name>' (see ../propkit.ts for what a builder is handed).
import { BufferAttribute, BufferGeometry, Euler, Matrix4, Quaternion, Vector3 } from 'three'
import type { Batch, Tint } from '../batch'
import { door, flag, FOOT, footed, fplane, person, pick, plane, sbox, tone, tube, vehicle, walls, windows } from '../propkit'
import type { PropBuilder, PropCtx } from '../propkit'

const WHITE = '#f1f4f7'
const STEEL = '#8b949e'
const DARK = '#2a2e36'
const TYRE = '#1c1e24'
const RED = '#e02b2b'
const YELLOW = '#e8b417'
const SILVER = '#cfd5da'
const TIN = '#bfc5c9'
const STONE = '#b3a78c'
const GYP = '#fbfaf5'
const GYP_FACE = '#eeebe1'
const GYP_BED = '#cfc8b6'
// The pit's floor, a shade under its walls so the two do not run together.
const GYP_GROUND = '#e7e2d3'
const GYP_RUT = '#d3ccba'
const DIRT = '#a85f3a'
const CALICHE = '#d9cdb2'
const UPF = -Math.PI / 2

type V3 = [number, number, number]

/** The turn of a face that the oncoming drivers read. */
const against = (c: PropCtx): number => (-c.flow * Math.PI) / 2

function mx(x: number, y: number, z: number, s: number, rx = 0, ry = 0, rz = 0): Matrix4 {
  return new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz, 'YXZ')), new Vector3(s, s, s))
}

/** A solid from flat faces, each wound to face away from its own `mid`. */
function solid(faces: { pts: V3[]; mid: V3 }[]): BufferGeometry {
  const pos: number[] = []
  const nor: number[] = []
  const uv: number[] = []
  for (const f of faces) {
    const [a, b, c] = f.pts
    let nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1])
    let ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])
    let nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    const len = Math.hypot(nx, ny, nz) || 1
    nx /= len
    ny /= len
    nz /= len
    let cx = 0
    let cy = 0
    let cz = 0
    for (const p of f.pts) {
      cx += p[0] / f.pts.length
      cy += p[1] / f.pts.length
      cz += p[2] / f.pts.length
    }
    const flip = nx * (cx - f.mid[0]) + ny * (cy - f.mid[1]) + nz * (cz - f.mid[2]) < 0
    const ring = flip ? [...f.pts].reverse() : f.pts
    if (flip) {
      nx = -nx
      ny = -ny
      nz = -nz
    }
    for (let k = 1; k < ring.length - 1; k++) {
      for (const p of [ring[0], ring[k], ring[k + 1]]) {
        pos.push(p[0], p[1], p[2])
        nor.push(nx, ny, nz)
        uv.push(0.5, 1)
      }
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3))
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  return g
}

// A turbine blade one unit long, its root at the origin and its tip up +y: chord along x (the
// leading edge kept straight), thickness along z. Scale it by its length.
const BLADE_T = [0, 0.045, 0.2, 0.6, 1]
const BLADE_CHORD = [0.05, 0.05, 0.095, 0.052, 0.014]
const BLADE_THICK = [0.05, 0.05, 0.032, 0.016, 0.005]
const bladeGeos = new Map<string, BufferGeometry>()

function bladeAt(t: number): V3[] {
  let i = 0
  while (i < BLADE_T.length - 2 && t > BLADE_T[i + 1]) i++
  const u = (t - BLADE_T[i]) / (BLADE_T[i + 1] - BLADE_T[i])
  const ch = BLADE_CHORD[i] + (BLADE_CHORD[i + 1] - BLADE_CHORD[i]) * u
  const th = BLADE_THICK[i] + (BLADE_THICK[i + 1] - BLADE_THICK[i]) * u
  const cx = 0.025 - ch / 2
  return [
    [cx + ch / 2, t, 0],
    [cx + ch * 0.2, t, th / 2],
    [cx - ch / 2, t, 0],
    [cx + ch * 0.2, t, -th / 2],
  ]
}

/** The blade from t0 to t1 of its length (0 the root, 1 the tip). About 30 triangles for the whole of it. */
function bladeGeo(t0 = 0, t1 = 1): BufferGeometry {
  const key = `${t0}|${t1}`
  const had = bladeGeos.get(key)
  if (had) return had
  const ts = [t0, ...BLADE_T.filter((t) => t > t0 && t < t1), t1]
  const faces: { pts: V3[]; mid: V3 }[] = []
  const mid = (r: V3[]): V3 => [(r[0][0] + r[2][0]) / 2, r[0][1], 0]
  for (let i = 0; i < ts.length - 1; i++) {
    const a = bladeAt(ts[i])
    const b = bladeAt(ts[i + 1])
    const ma = mid(a)
    const mb = mid(b)
    const m: V3 = [(ma[0] + mb[0]) / 2, (ma[1] + mb[1]) / 2, 0]
    for (let k = 0; k < 4; k++) faces.push({ pts: [a[k], a[(k + 1) % 4], b[(k + 1) % 4], b[k]], mid: m })
  }
  const first = bladeAt(t0)
  const last = bladeAt(t1)
  faces.push({ pts: first, mid: [mid(first)[0], t0 + 0.05, 0] })
  faces.push({ pts: last, mid: [mid(last)[0], t1 - 0.05, 0] })
  const g = solid(faces)
  bladeGeos.set(key, g)
  return g
}

/**
 * A bow roof over a w by d block centred at (x, z): an arc of `n` slabs rising `rise` above the
 * eaves, its ridge along z, and the two end walls filled in under it.
 */
function archRoof(b: Batch, w: number, d: number, eaves: number, rise: number, x: number, z: number, roofTint: Tint, wallTint: Tint, n = 6): void {
  const half = w / 2 + 0.4
  const R = (half * half + rise * rise) / (2 * rise)
  const a0 = Math.asin(half / R)
  const at = (i: number): [number, number] => {
    const a = -a0 + (2 * a0 * i) / n
    return [Math.sin(a) * R, rise - R + Math.cos(a) * R]
  }
  const faces: { pts: V3[]; mid: V3 }[] = []
  for (let i = 0; i < n; i++) {
    const [x0, y0] = at(i)
    const [x1, y1] = at(i + 1)
    b.box(Math.hypot(x1 - x0, y1 - y0) + 0.2, 0.3, d + 1.2, x + (x0 + x1) / 2, eaves + (y0 + y1) / 2 + 0.1, z, roofTint, 0, 0, Math.atan2(y1 - y0, x1 - x0))
    faces.push({ pts: [[x0, 0, 0], [x1, 0, 0], [x1, y1, 0], [x0, y0, 0]], mid: [0, 0, -1] })
  }
  const end = solid(faces)
  b.add(end, mx(x, eaves, z + d / 2, 1), wallTint)
  b.add(end, mx(x, eaves, z - d / 2, 1, 0, Math.PI), wallTint)
  end.dispose()
}

/** A chain of round bars through a line of points, each lapped a little into the next so a bend shows no crack. */
function snake(b: Batch, pts: V3[], radius: (i: number) => number, tint: (i: number) => Tint, seg = 6): void {
  for (let i = 0; i < pts.length - 1; i++) {
    const p = pts[i]
    const q = pts[i + 1]
    const dx = q[0] - p[0]
    const dy = q[1] - p[1]
    const dz = q[2] - p[2]
    const len = Math.hypot(dx, dy, dz) || 1
    const lap = (radius(i) * 0.3) / len
    tube(b, p[0] - dx * lap, p[1] - dy * lap, p[2] - dz * lap, q[0] + dx * lap, q[1] + dy * lap, q[2] + dz * lap, radius(i), tint(i), seg)
  }
}

/** Points along the smooth curve through `ctl` (a Catmull-Rom), `n` to a span, ends included. */
function curve(ctl: V3[], n: number): V3[] {
  const out: V3[] = []
  const at = (i: number): V3 => ctl[Math.max(0, Math.min(ctl.length - 1, i))]
  for (let i = 0; i < ctl.length - 1; i++) {
    const p0 = at(i - 1)
    const p1 = at(i)
    const p2 = at(i + 1)
    const p3 = at(i + 2)
    for (let k = 0; k < n; k++) {
      const t = k / n
      const v: V3 = [0, 0, 0]
      for (let d = 0; d < 3; d++) v[d] = 0.5 * (2 * p1[d] + (p2[d] - p0[d]) * t + (2 * p0[d] - 5 * p1[d] + 4 * p2[d] - p3[d]) * t * t + (3 * p1[d] - p0[d] - 3 * p2[d] + p3[d]) * t * t * t)
      out.push(v)
    }
  }
  out.push(ctl[ctl.length - 1])
  return out
}

// ------------------------------------------------------------------ the wind farm

/**
 * A big turbine standing by the road with its rotor square across it, facing the cars: stood 18 m
 * or more from the edge, its blades sweep over the road 17 m up and more. 48 m to the hub, 34 m
 * blades. About 250 triangles and one draw call (the rotor).
 */
const bladeGate: PropBuilder = (c) => {
  const b = c.b
  const f = c.flow
  const H = 48
  const L = 34
  footed(b, 9.5, 0.35, 9.5, 0, 0, '#b9b6ac', 0.1)
  b.cyl(1.3, 2.35, H + 3, 0, (H - 3) / 2, 0, WHITE, 12)
  b.cyl(2.33, 2.4, 1.2, 0, 1.0, 0, '#aab2ba', 12)
  sbox(b, 1.3, 2.3, 0.3, 0, 1.75, 2.22, '#5d6672', 0)
  sbox(b, 2.2, 0.6, 1.5, 0, 0.3, 2.9, '#8b949e', 0)
  // The transformer on its own pad, and the crew's truck.
  footed(b, 3.2, 0.3, 2.6, f * 4.6, -1.6, '#b9b6ac', 0.1)
  sbox(b, 2.4, 2.0, 1.7, f * 4.6, 1.3, -1.6, '#4f7a5a', 0.12)
  if (c.r(5) < 0.6) vehicle(c, 'pickup', -f * 5.4, 2.6, f * 1.2, '#f4f6fa', 3)
  c.sign(String(1 + (Math.abs(c.seed) % 40)).padStart(2, '0'), 1.7, 1.1, 0, 6.4, 2.28, { bg: 'none', fg: '#4a525e' })
  // The nacelle, its rotor end toward the cars.
  sbox(b, 10.4, 3.5, 3.7, -f * 0.6, H + 1.3, 0, '#e4e9ee', 0.14)
  sbox(b, 3, 0.5, 2.4, f * 2.4, H + 3.3, 0, '#c9d2da', 0)
  tube(b, f * 3.6, H + 3.4, 0.6, f * 3.6, H + 5.2, 0.6, 0.06, STEEL, 3)
  c.glow.box(0.5, 0.5, 0.5, f * 3.6, H + 3.75, -0.7, '#ff4030')
  const rotor = c.part((w) => {
    w.ball(1.75, 1.75, 2.4, 0, 0, 0.3, WHITE, 1)
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2
      const ox = -Math.sin(a) * 1.2
      const oy = Math.cos(a) * 1.2
      w.add(bladeGeo(0, 0.93), mx(ox, oy, 0, L, 0, 0, a), '#f7f9fb')
      w.add(bladeGeo(0.93, 1), mx(ox, oy, 0, L, 0, 0, a), RED)
    }
  })
  rotor.position.set(...c.world(-f * 7.1, H + 1.3, 0))
  rotor.rotation.y = c.yaw - (f * Math.PI) / 2
  rotor.scale.setScalar(c.scale)
  rotor.rotateZ(c.r(3) * 6.28)
  const rate = 0.7 + c.r(2) * 0.25
  c.animate((_t, dt) => {
    rotor.rotateZ(rate * dt)
  })
}

/**
 * A turbine blade on its way up to the ridge: a tractor and a steerable dolly carrying it along
 * the road, an escort pickup ahead and one behind with OVERSIZE LOAD on its tailgate. 62 m long
 * along the road, nose the way the cars go: wants level ground. About 600 triangles.
 */
const bladeTruck: PropBuilder = (c) => {
  const b = c.b
  const f = c.flow
  const ry = (f * Math.PI) / 2
  const back = against(c)
  const cab = pick(c, ['#c8322c', '#1f55c9', '#2f7d4f'] as const, 1)
  const axle = (r: number, w: number, u: number) => b.cyl(r, r, w, f * u, r, 0, TYRE, 8, Math.PI / 2)
  // The caliche service road it is crawling along.
  plane(b, 74, 5.6, 0, 0.07, 0, CALICHE, 0, UPF)
  plane(b, 74, 0.5, 0, 0.09, 1.2, tone(CALICHE, 0.9), 0, UPF)
  plane(b, 74, 0.5, 0, 0.09, -1.2, tone(CALICHE, 0.9), 0, UPF)
  // The tractor: nose at u = 21.
  sbox(b, 8, 0.45, 1.2, f * 17, 1.0, 0, DARK, 0)
  sbox(b, 2.3, 1.5, 2.3, f * 19.8, 1.9, 0, cab, 0.1)
  sbox(b, 2.5, 2.7, 2.5, f * 17.4, 2.7, 0, cab, 0.12)
  sbox(b, 1.4, 0.9, 2.5, f * 16.0, 3.4, 0, tone(cab, 0.85), 0)
  plane(b, 2.0, 1.0, f * 18.66, 3.25, 0, '#3b4a5e', ry)
  for (const s of [-1, 1]) {
    plane(b, 1.2, 0.8, f * 17.6, 3.3, s * 1.26, '#3b4a5e', s > 0 ? 0 : Math.PI)
    b.cyl(0.1, 0.1, 3.0, f * 16.0, 3.3, s * 1.1, '#c9d2da', 5)
  }
  plane(b, 1.6, 1.0, f * 20.96, 1.9, 0, '#c9d2da', ry)
  sbox(b, 0.2, 0.34, 2.5, f * 21.0, 0.8, 0, '#c9d2da', 0)
  c.sign('OVERSIZE LOAD', 2.3, 0.4, f * 21.12, 0.8, 0, { ry, bg: '#f2c230', fg: '#1c1e24' })
  axle(0.55, 2.5, 19.6)
  axle(0.55, 2.6, 15.4)
  axle(0.55, 2.6, 14.1)
  // The blade: its root cradled over the tractor's rear axles, its tip far behind.
  sbox(b, 1.5, 1.5, 2.6, f * 14.4, 2.1, 0, YELLOW, 0.1)
  b.cyl(1.0, 1.0, 0.5, f * 13.3, 3.1, 0, '#8b949e', 10, 0, 0, Math.PI / 2)
  const blade = bladeGeo()
  b.add(blade, mx(f * 13.2, 3.1, 0, 32, 0, 0, ry), '#f4f6f8')
  // The dolly two thirds of the way down it.
  sbox(b, 4.6, 0.45, 2.4, -f * 7, 1.05, 0, DARK, 0)
  sbox(b, 1.3, 1.3, 2.6, -f * 7, 1.9, 0, YELLOW, 0.1)
  axle(0.55, 2.6, -5.8)
  axle(0.55, 2.6, -7.1)
  axle(0.55, 2.6, -8.4)
  tube(b, f * 12.5, 1.1, 0, -f * 5, 1.1, 0, 0.14, DARK, 4)
  flag(c, -f * 18.4, 3.6, 0.1, 0.9, 0.6, [RED], against(c) + Math.PI / 2, 2, 1, 0.25)
  // The escorts.
  for (const u of [28, -27]) {
    vehicle(c, 'pickup', f * u, 0, ry, '#f4f6fa', u)
    c.glow.box(0.3, 0.2, 1.3, f * (u + 0.5), 1.92, 0, '#ffb020')
  }
  sbox(b, 0.12, 0.95, 2.1, -f * 29.85, 1.55, 0, '#22262e', 0)
  c.sign('OVERSIZE\nLOAD', 2.0, 0.85, -f * 29.93, 1.55, 0, { ry: back, bg: '#f2c230', fg: '#1c1e24' })
  // A flagger at the roadside.
  person(b, -f * 22, 0, 2.6, '#ff8a3a', '#d9a066', back + 0.6)
  tube(b, -f * 22.4, 0.9, 2.9, -f * 22.4, 2.5, 2.9, 0.03, '#6a7385', 3)
  c.sign('SLOW', 0.6, 0.6, -f * 22.42, 2.5, 2.9, { ry: back, bg: '#ff8a3a', fg: '#1c1e24' })
}

/**
 * The wind farm's laydown yard: three blades on their cradles, two tower sections, a crawler
 * crane with its boom up, the site office and a crew truck, on a caliche pad. **Behind** its
 * origin: 46 wide, 26 deep, the boom 24 m tall. Wants level ground. About 330 triangles.
 */
const laydown: PropBuilder = (c) => {
  const b = c.b
  const f = c.flow
  plane(b, 46, 26, 0, 0.08, -13, CALICHE, 0, UPF)
  // Blades, root toward the oncoming cars, each on two yellow cradles.
  for (let k = 0; k < 3; k++) {
    const z = -4.5 - k * 4.6
    const x0 = -f * (17 - k * 1.5)
    b.add(bladeGeo(), mx(x0, 2.3, z, 30, 0, 0, (-f * Math.PI) / 2), k === 1 ? '#eef1f4' : '#f7f9fb')
    b.cyl(0.95, 0.95, 0.4, x0 - f * 0.2, 2.3, z, STEEL, 10, 0, 0, Math.PI / 2)
    for (const u of [1.6, 19]) sbox(b, 1.1, 1.6, 2.6, x0 + f * u, 0.8, z, YELLOW, 0.1)
  }
  // Tower sections on timbers, one banded with the red of an aviation top.
  for (const [x, z, len, tint] of [[-f * 13, -21, 15, WHITE], [f * 4.5, -21.5, 13, '#e6eaee']] as const) {
    b.cyl(2.0, 2.2, len, x, 2.5, z, tint, 12, 0, 0, Math.PI / 2)
    for (const u of [-len / 3, len / 3]) sbox(b, 0.5, 0.4, 5, x + u, 0.2, z, '#7d5a3c', 0)
  }
  // The crane: tracks, house, a lattice boom, the hook hanging over the blades.
  const cx = f * 15
  const cz = -18
  for (const s of [-1, 1]) sbox(b, 6.4, 1.1, 1.2, cx, 0.55, cz + s * 2.1, DARK, 0)
  sbox(b, 4.6, 2.2, 3.4, cx, 2.3, cz, YELLOW, 0.12)
  sbox(b, 1.6, 1.5, 1.4, cx - f * 1.2, 2.7, cz + 1.8, '#3b4a5e', 0)
  sbox(b, 1.4, 1.6, 3.2, cx + f * 2.6, 2.3, cz, '#3a3f4a', 0)
  const tipX = cx - f * 13
  const tipY = 24
  for (const s of [-1, 1]) tube(b, cx - f * 1.6, 3.2, cz + s * 0.7, tipX, tipY, cz + s * 0.2, 0.16, YELLOW, 4)
  for (const t of [0.2, 0.4, 0.6, 0.8]) {
    const x = cx - f * 1.6 + (tipX - cx + f * 1.6) * t
    const y = 3.2 + (tipY - 3.2) * t
    sbox(b, 0.14, 0.14, 1.5 - t, x, y, cz, YELLOW, 0)
  }
  tube(b, cx + f * 2.2, 3.6, cz, tipX, tipY, cz, 0.04, DARK, 3)
  tube(b, tipX, tipY, cz, tipX, 9.5, cz, 0.04, DARK, 3)
  sbox(b, 0.5, 0.9, 0.5, tipX, 9.0, cz, RED, 0)
  c.glow.box(0.4, 0.4, 0.4, tipX, tipY + 0.3, cz, '#ff4030')
  // The office, its sign toward the cars.
  const ox = f * 17.5
  const office = walls(b, 8, 2.9, 3.2, '#ece6d6', ox, -5.5)
  sbox(b, 8.4, 0.2, 3.6, ox, 3.0, -5.5, '#6a7385', 0)
  door(c, office.front, f * 2.4, 1.0, 2.1, '#3a5a8a')
  windows(c, office.front, -f * 2.6, f * 0.2, 1.6, 1.3, 1.0, 2, 4, { bars: true })
  c.sign(c.text ?? 'BLADE YARD', 6.2, 0.9, ox, 3.75, -3.86, { bg: '#1d3d6e', fg: '#f4f6fa', sub: 'NOLAN WIND' })
  vehicle(c, 'pickup', f * 6, -2.6, (f * Math.PI) / 2, '#f4f6fa', 2)
  person(b, f * 9.2, 0, -3.2, YELLOW, '#d9a066', against(c) + 0.4)
  person(b, -f * 4, 0, -2.4, '#ff8a3a', '#8a5a3a', against(c) - 0.5)
}

/**
 * The substation where the farm's lines gather: a fenced gravel yard, two transformers, the
 * steel bus gantries with their insulators, a control house. **Behind** its origin: 34 wide,
 * 22 deep, 11 m tall. About 300 triangles.
 */
const substation: PropBuilder = (c) => {
  const b = c.b
  const f = c.flow
  const W = 34
  const D = 22
  plane(b, W, D, 0, 0.08, -D / 2 - 0.5, '#bdb9ae', 0, UPF)
  // The fence: posts and two rails right round.
  const post = '#8b949e'
  const z0 = -0.5
  const z1 = -D - 0.5
  for (const y of [1.2, 2.3]) {
    tube(b, -W / 2, y, z0, W / 2, y, z0, 0.05, post, 3)
    tube(b, -W / 2, y, z1, W / 2, y, z1, 0.05, post, 3)
    for (const s of [-1, 1]) tube(b, (s * W) / 2, y, z0, (s * W) / 2, y, z1, 0.05, post, 3)
  }
  for (let k = 0; k <= 6; k++) {
    const x = -W / 2 + (W * k) / 6
    b.box(0.14, 2.5, 0.14, x, 1.25, z0, post)
    b.box(0.14, 2.5, 0.14, x, 1.25, z1, post)
  }
  c.sign('DANGER\nHIGH VOLTAGE', 2.6, 1.3, -f * 6, 1.75, z0 + 0.06, { bg: '#f2c230', fg: '#1c1e24', border: '#1c1e24' })
  c.sign('DANGER\nHIGH VOLTAGE', 2.6, 1.3, -f * (W / 2 + 0.06), 1.75, -8, { ry: against(c), bg: '#f2c230', fg: '#1c1e24', border: '#1c1e24' })
  // Transformers: a tank, cooling fins, three bushings.
  for (const x of [-7.5, 2.5]) {
    const z = -8
    footed(b, 4.6, 0.4, 3.6, x, z, '#b9b6ac', 0.1)
    sbox(b, 3.6, 3.0, 2.4, x, 1.9, z, '#6f8f7a', 0.14)
    for (const s of [-1, 1]) sbox(b, 3.2, 2.2, 0.5, x, 1.9, z + s * 1.5, '#5d7a68', 0.1)
    sbox(b, 1.2, 0.8, 1.2, x + 1.0, 3.8, z, '#7d868f', 0)
    for (let k = 0; k < 3; k++) {
      b.cyl(0.14, 0.2, 1.5, x - 1.2 + k * 1.2, 4.15, z, '#d8d2c2', 6)
      c.glow.box(0.12, 0.12, 0.12, x - 1.2 + k * 1.2, 4.95, z, '#dfe6ee')
    }
  }
  // The bus: two gantries of steel, a beam across each, strings of insulators, the wires between.
  for (const z of [-5, -16]) {
    for (const s of [-1, 1]) {
      const x = s * 12.5 - 2
      tube(b, x - 0.9, -1, z, x, 9.2, z, 0.14, STEEL, 4)
      tube(b, x + 0.9, -1, z, x, 9.2, z, 0.14, STEEL, 4)
    }
    sbox(b, 26.6, 0.4, 0.5, -2, 9.3, z, STEEL, 0)
    for (const u of [-9, 0, 9]) b.cyl(0.16, 0.16, 1.3, -2 + u, 8.45, z, '#7a4a3a', 6)
  }
  for (const u of [-9, 0, 9]) tube(b, -2 + u, 7.8, -5, -2 + u, 7.8, -16, 0.04, DARK, 3)
  for (const x of [-7.5, 2.5]) tube(b, x, 4.9, -8, x + 0.5, 7.8, -8, 0.04, DARK, 3)
  // The control house.
  const hx = f * 12
  const house = walls(b, 6, 3.2, 5, '#d8caa9', hx, -17)
  sbox(b, 6.5, 0.25, 5.5, hx, 3.3, -17, '#6a7385', 0)
  door(c, house.front, 0, 1.0, 2.1, '#5d6672')
  c.sign(c.text ?? 'RIDGE SUBSTATION', 5.2, 0.6, hx, 2.75, -14.44, { bg: '#f4f6fa', fg: '#1d3d6e' })
  c.glow.box(0.3, 0.3, 0.3, -2 - 13.4, 9.7, -5, '#ff4030')
}

/** A retired blade stood on end as the town's monument, 25 m. About 60 triangles. */
const bladeMonument: PropBuilder = (c) => {
  const b = c.b
  footed(b, 6.4, 1.3, 6.4, 0, 0, STONE, 0.14)
  sbox(b, 6.8, 0.25, 6.8, 0, 1.4, 0, tone(STONE, 1.08), 0)
  b.cyl(1.0, 1.25, 1.0, 0.4, 1.9, 0, '#8b949e', 10)
  b.add(bladeGeo(), mx(0, 2.3, 0, 24, 0, 0.5, 0.05), '#f4f6f8')
  c.sign(c.text ?? 'SWEETWATER', 5.6, 1.1, 0, 0.72, 3.24, { bg: '#22262e', fg: '#f4f6fa', sub: 'WIND ENERGY CAPITAL', px: 96 })
  for (const s of [-1, 1]) c.glow.box(0.4, 0.25, 0.4, s * 2.4, 1.65, 2.4, '#fff1b8')
}

// ------------------------------------------------------------------ the roundup

/**
 * The roundup's giant rattlesnake: a western diamondback coiled on a stone drum, reared up with
 * its mouth open and its rattle going. 15 m tall, 16 m across. About 1,000 triangles.
 */
const rattler: PropBuilder = (c) => {
  const b = c.b
  const f = c.flow
  b.cyl(7.6, 8.0, 5.2, 0, -0.4, 0, STONE, 14)
  b.cyl(7.9, 7.9, 0.3, 0, 2.25, 0, tone(STONE, 1.1), 14)
  const band = { bg: '#7a1f2a', fg: '#f2c230', px: 96 }
  c.band('RATTLESNAKE ROUNDUP', 7.86, 15, 1.4, 0, 1.2, 0, { ...band, ry: -f * 0.62 })
  c.band(c.text ?? 'SWEETWATER TEXAS', 7.86, 11, 1.4, 0, 1.2, 0, { ...band, ry: f * 1.05 })
  // The coil: loops laid one on another, then the neck swinging back over them.
  const N = 42
  const coil: V3[] = []
  for (let i = 0; i <= N; i++) {
    const s = i / N
    const a = s * 2.3 * Math.PI * 2 + 0.6
    const r = 5.5 - 1.0 * s
    coil.push([Math.cos(a) * r, 3.3 + 3.8 * s, Math.sin(a) * r])
  }
  const end = coil[N]
  const neck = curve([coil[N - 1], end, [end[0] - 0.5, end[1] + 1.2, end[2] - 2.6], [-2.9, 10.0, -3.6], [-0.8, 12.0, -3.0], [0.2, 13.3, -1.0], [0.2, 13.6, 1.4]], 3).slice(4)
  const body = [...coil, ...neck]
  const TAN = '#c4a25c'
  const BROWN = '#6e4a2a'
  snake(
    b,
    body,
    (i) => (i < N ? 1.05 : Math.max(0.78, 1.05 - (i - N) * 0.02)),
    (i) => (i % 3 === 1 ? BROWN : TAN),
    7,
  )
  // The tail, lifted, and the rattle on the end of it.
  const first = coil[0]
  const tail = curve([coil[1], first, [6.2, 3.3, 0.9], [6.9, 4.4, -1.0], [6.6, 6.2, -2.2], [6.0, 7.6, -2.4]], 2).slice(2)
  snake(
    b,
    tail,
    (i) => Math.max(0.36, 0.95 - i * 0.07),
    (i) => (i % 2 ? BROWN : TAN),
    6,
  )
  c.sway(
    (w) => {
      for (let k = 0; k < 5; k++) w.ball(0.5 - k * 0.05, 0.3, 0.5 - k * 0.05, 6.0 - k * 0.1, 7.9 + k * 0.5, -2.4, k % 2 ? '#bfae84' : '#dccfa6')
    },
    (_lx, ly) => {
      const k = Math.max(0, Math.min(1, (ly - 7.6) / 2.6))
      return [0.28 * k, 0, 0.12 * k, 0, 34]
    },
  )
  // The head, turned to meet the cars.
  const hy = -f * 0.5
  const cs = Math.cos(hy)
  const sn = Math.sin(hy)
  const hx = (lx: number, lz: number): number => 0.2 + lx * cs + lz * sn
  const hz = (lx: number, lz: number): number => 1.2 - lx * sn + lz * cs
  const box = (w: number, h: number, d: number, lx: number, y: number, lz: number, tint: Tint, rx = 0, shade = 0.1) => sbox(b, w, h, d, hx(lx, lz), y, hz(lx, lz), tint, shade, hy, rx)
  box(2.7, 1.25, 3.3, 0, 14.0, 1.5, TAN, -0.12)
  box(2.0, 0.95, 1.5, 0, 14.05, 3.6, TAN, -0.12)
  box(1.5, 0.3, 1.8, 0, 14.75, 1.3, BROWN, -0.12, 0)
  for (const s of [-1, 1]) {
    box(1.0, 0.36, 1.5, s * 1.0, 14.72, 1.9, BROWN, -0.12, 0)
    b.ball(0.34, 0.34, 0.2, hx(s * 1.36, 2.0), 14.2, hz(s * 1.36, 2.0), '#f2c230', 0, hy)
    box(0.12, 0.5, 0.1, s * 1.52, 14.2, 2.0, '#14161a', 0, 0)
    // Fangs.
    b.cone(0.17, 1.3, hx(s * 0.6, 4.0), 12.85, hz(s * 0.6, 4.0), '#f7f3e6', 5, Math.PI)
  }
  // The open mouth: its lining, the lower jaw dropped, the tongue.
  box(2.2, 0.12, 4.2, 0, 13.36, 2.2, '#d9607a', -0.12, 0)
  box(2.3, 0.5, 4.0, 0, 11.9, 1.6, TAN, 0.42)
  box(1.9, 0.1, 3.6, 0, 12.2, 1.65, '#d9607a', 0.42, 0)
  box(1.8, 1.4, 0.5, 0, 12.9, 0.1, '#b8475f', 0, 0)
  for (const s of [-1, 1]) box(0.14, 0.08, 1.9, s * 0.22, 12.0, 4.3, '#c81e3a', 0.2, 0)
}

/**
 * The county coliseum, home of the roundup: a long hall under a bow roof, a lobby with three
 * doors, the roundup's banner over them. **Behind** its origin: 54 wide, 37 deep, 15 tall.
 */
const coliseum: PropBuilder = (c) => {
  const b = c.b
  const W = 52
  const D = 32
  const H = 8.5
  const wall = '#d8caa9'
  const zc = -4 - D / 2
  const wl = walls(b, W, H, D, wall, 0, zc)
  archRoof(b, W, D, H, 6, 0, zc, '#8a9ba8', tone(wall, 0.96), 8)
  for (const s of [-1, 1]) {
    for (let k = 0; k < 4; k++) sbox(b, 1.1, H, 0.8, s * (9.5 + k * 5.4), H / 2, -3.7, tone(wall, 0.86), 0.1)
    windows(c, wl.front, s * 12.2, s * 23, 5.6, 2.4, 1.5, 3, s + 2, { frame: '#8a7a5c' })
  }
  const lobby = walls(b, 22, 5.4, 3.6, '#c2ab80', 0, -2.4)
  sbox(b, 23.4, 0.35, 2.0, 0, 3.7, -0.4, '#7a1f2a', 0)
  for (const u of [-6.4, 0, 6.4]) door(c, lobby.front, u, 3.2, 3.0, '#3a2a1c', { pane: true })
  for (const u of [-9.6, -3.2, 3.2, 9.6]) sbox(b, 0.4, 3.6, 0.4, u, 1.8, 0.2, '#7a1f2a', 0)
  c.sign(c.text ?? 'NOLAN COUNTY COLISEUM', 30, 2.4, 0, H + 2.7, -3.9, { bg: 'none', fg: '#4a3320', px: 96 })
  c.sign('RATTLESNAKE ROUNDUP', 19, 2.3, 0, 7.0, -3.86, { bg: '#f2c230', fg: '#1c1e24', border: '#7a1f2a', sub: 'EVERY MARCH', px: 96 })
  c.sign('TICKETS', 3.2, 0.8, -6.4, 4.5, -0.55, { bg: '#f4f6fa', fg: '#7a1f2a' })
  c.sign('ARENA', 3.2, 0.8, 6.4, 4.5, -0.55, { bg: '#f4f6fa', fg: '#7a1f2a' })
}

// ------------------------------------------------------------------ the airfield

/**
 * A wartime hangar: corrugated walls under a bow roof, its doors rolled open on a trainer's
 * nose, a lean-to office. **Behind** its origin: 46 wide, 28 deep, 13.5 tall.
 */
const hangar: PropBuilder = (c) => {
  const b = c.b
  const W = 38
  const D = 26
  const H = 7.6
  const tin = pick(c, [TIN, '#c9c4b4', '#b7c0c6'] as const, 1)
  const zc = -1 - D / 2
  const wl = walls(b, W, H, D, tin, 0, zc)
  archRoof(b, W, D, H, 5.6, 0, zc, '#9aa3ab', tone(tin, 0.95), 8)
  // The doorway, dark inside, and the leaves rolled back to either side.
  fplane(b, wl.front, 24, 6.8, 0, 3.4, '#171a20', 0.05)
  for (const s of [-1, 1]) {
    fbx(b, wl.front, 6.2, 6.9, 0.3, s * 15.2, 3.45, tone(tin, 0.88), 0.1)
    windows(c, { x: wl.front.x, z: wl.front.z + 0.4, ry: 0 }, s * 13.4, s * 17, 4.6, 1.2, 1.0, 3, s + 3, { frame: '#6a7385' })
    sbox(b, 0.5, 7.0, 0.5, s * 12.1, 3.5, -0.75, '#e8b417', 0)
  }
  sbox(b, 26, 0.5, 0.6, 0, 7.05, -0.75, '#6a7385', 0)
  // What is inside: a trainer's nose and propeller in the light of the door.
  b.cyl(0.9, 0.9, 1.4, -4, 2.3, -2.2, SILVER, 9, Math.PI / 2)
  b.cyl(0.3, 0.3, 0.5, -4, 2.3, -1.3, RED, 6, Math.PI / 2)
  sbox(b, 0.26, 3.0, 0.08, -4, 2.3, -1.2, '#3a3f4a', 0, 0, 0, 0.5)
  sbox(b, 9, 0.2, 2.0, -4, 1.5, -3.6, SILVER, 0)
  c.sign(c.text ?? 'AVENGER FIELD', 20, 2.3, 0, H + 2.4, -0.88, { bg: '#1d3d6e', fg: '#f4f6fa', border: '#f2c230', px: 96 })
  // The lean-to on its downstream side.
  const lx = c.flow * (W / 2 + 3.6)
  const office = walls(b, 7.2, 3.6, 12, '#e3dccb', lx, -8)
  sbox(b, 7.8, 0.25, 12.8, lx, 3.75, -8, '#8a4a3a', 0)
  door(c, office.front, c.flow * -1.6, 1.1, 2.2, '#3a5a8a')
  windows(c, office.front, c.flow * 1.2, c.flow * 1.2, 2.0, 1.4, 1.1, 1, 9, { bars: true })
  c.sign('OPERATIONS', 3.6, 0.6, lx, 3.2, -1.92, { bg: '#f4f6fa', fg: '#1d3d6e' })
}

/** A block on a wall, like the kit's fbox but shaded. */
function fbx(b: Batch, f: { x: number; z: number; ry: number }, w: number, h: number, d: number, u: number, v: number, tint: Tint, out: number): void {
  sbox(b, w, h, d, f.x + u, v, f.z + out + d / 2, tint, 0.12, f.ry)
}

/**
 * A silver advanced trainer parked on the apron, nose toward the road (the track's `turn` swings
 * it): a radial engine, a long greenhouse canopy, yellow wingtips. 12.6 m span. About 170 triangles.
 */
const trainer: PropBuilder = (c) => {
  const b = c.b
  const p = 0.13
  const cp = Math.cos(p)
  const sp = Math.sin(p)
  const Y0 = 2.05
  /** A point t metres ahead of the wing along the fuselage and `up` above its axis. */
  const ay = (t: number, up = 0): number => Y0 + t * sp + up * cp
  const az = (t: number, up = 0): number => t * cp - up * sp
  const trim = pick(c, ['#f2c230', '#1f55c9', '#c8322c'] as const, 2)
  b.cyl(0.8, 0.26, 7.2, 0, ay(-1.9), az(-1.9), SILVER, 8, Math.PI / 2 - p)
  b.cyl(0.9, 0.9, 1.3, 0, ay(2.3), az(2.3), '#aeb6bd', 9, Math.PI / 2 - p)
  b.cyl(0.7, 0.92, 0.3, 0, ay(3.05), az(3.05), trim, 9, Math.PI / 2 - p)
  b.cone(0.3, 0.7, 0, ay(3.5), az(3.5), '#3a3f4a', 6, Math.PI / 2 - p)
  sbox(b, 0.24, 2.9, 0.08, 0, ay(3.35), az(3.35), '#2a2e36', 0, 0, -p, 0.6 + c.r(4))
  sbox(b, 0.86, 0.6, 3.3, 0, ay(-0.5, 0.92), az(-0.5, 0.92), '#3b4a5e', 0, 0, -p)
  sbox(b, 0.92, 0.07, 3.4, 0, ay(-0.5, 1.24), az(-0.5, 1.24), SILVER, 0, 0, -p)
  for (const t of [-1.6, -0.5, 0.6]) sbox(b, 0.94, 0.62, 0.08, 0, ay(t, 0.92), az(t, 0.92), SILVER, 0, 0, -p)
  // The wing, level, with painted tips; the tail.
  sbox(b, 10.2, 0.2, 2.3, 0, Y0 - 0.5, 0.4, SILVER, 0)
  for (const s of [-1, 1]) {
    sbox(b, 1.3, 0.2, 2.0, s * 5.7, Y0 - 0.5, 0.3, trim, 0)
    tube(b, s * 1.5, Y0 - 0.5, 0.6, s * 1.5, 0.5, 0.7, 0.09, STEEL, 4)
    b.cyl(0.46, 0.46, 0.3, s * 1.5, 0.46, 0.7, TYRE, 8, 0, 0, Math.PI / 2)
  }
  sbox(b, 4.2, 0.12, 1.25, 0, ay(-5.1, 0.25), az(-5.1, 0.25), SILVER, 0, 0, -p)
  sbox(b, 0.12, 1.55, 1.3, 0, ay(-5.2, 0.95), az(-5.2, 0.95), SILVER, 0, 0, -p)
  sbox(b, 0.14, 1.3, 0.5, 0, ay(-5.7, 0.9), az(-5.7, 0.9), trim, 0, 0, -p)
  sbox(b, 1.1, 0.95, 0.7, 0, ay(-3.2, 0.02), az(-3.2, 0.02), '#1d3d6e', 0, 0, -p)
  b.cyl(0.16, 0.16, 0.14, 0, 0.16, az(-5.3, -0.4), TYRE, 6, 0, 0, Math.PI / 2)
  tube(b, 0, 0.2, az(-5.3, -0.4), 0, ay(-5.2, -0.2), az(-5.2, -0.2), 0.05, STEEL, 3)
}

/**
 * The field's control tower, the wartime kind: a clapboard block, a second floor set back, a
 * glass cab under a red roof, a walkway round it, steps up the side. 8 square, 15 m tall.
 */
const controlTower: PropBuilder = (c) => {
  const b = c.b
  const board = '#ece6d6'
  const w1 = walls(b, 7.6, 4.2, 7.6, board, 0, 0)
  const w2 = walls(b, 6.2, 3.8, 6.2, board, 0, 0, 4.2)
  sbox(b, 8.0, 0.25, 8.0, 0, 4.3, 0, '#6a7385', 0)
  sbox(b, 7.6, 0.25, 7.6, 0, 8.1, 0, '#6a7385', 0)
  for (const s of [-1, 1]) {
    for (const t of [-1, 1]) tube(b, s * 3.7, 8.2, t * 3.7, s * 3.7, 9.2, t * 3.7, 0.05, '#3a3f4a', 3)
    tube(b, s * 3.7, 9.2, -3.7, s * 3.7, 9.2, 3.7, 0.04, '#3a3f4a', 3)
    tube(b, -3.7, 9.2, s * 3.7, 3.7, 9.2, s * 3.7, 0.04, '#3a3f4a', 3)
  }
  sbox(b, 4.6, 2.5, 4.6, 0, 9.45, 0, '#7fa6c4', 0)
  for (const s of [-1, 1]) for (const t of [-1, 1]) sbox(b, 0.24, 2.6, 0.24, s * 2.3, 9.5, t * 2.3, board, 0)
  sbox(b, 5.8, 0.3, 5.8, 0, 10.85, 0, '#b33a2e', 0)
  b.cone(3.6, 1.4, 0, 11.7, 0, '#b33a2e', 4, 0, Math.PI / 4)
  tube(b, 0, 12.3, 0, 0, 15.2, 0, 0.06, STEEL, 3)
  c.glow.box(0.5, 0.5, 0.5, 0, 12.6, 0, '#5dff9a')
  for (const face of [w1.front, w1.left, w1.right]) windows(c, face, -2, 2, 2.4, 1.4, 1.4, 2, 1, { bars: true })
  for (const face of [w2.front, w2.left, w2.right, w2.back]) windows(c, face, -1.6, 1.6, 6.2, 1.5, 1.3, 2, 2, { bars: true })
  door(c, w1.back, 0, 1.1, 2.2, '#3a5a8a')
  // Steps up the downstream side.
  const sx = c.flow * 4.4
  for (let k = 0; k < 6; k++) sbox(b, 1.2, 0.2, 0.9, sx, 0.6 + k * 0.7, 2.6 - k * 0.95, '#8a7a66', 0)
  c.sign(c.text ?? 'AVENGER FIELD', 5.6, 0.9, 0, 7.55, 3.14, { bg: '#1d3d6e', fg: '#f4f6fa' })
  c.sign('TOWER', 3.0, 0.8, -c.flow * 3.84, 3.5, 0, { ry: against(c), bg: '#1d3d6e', fg: '#f4f6fa' })
}

/** A runway edge light on a stub: `seed` even white, odd blue. 24 triangles. */
const runwayLight: PropBuilder = (c) => {
  c.b.box(0.16, 0.4, 0.16, 0, 0.2, 0, '#e8b417')
  c.glow.box(0.26, 0.22, 0.26, 0, 0.5, 0, Math.abs(c.seed) % 2 ? '#4aa3ff' : '#fff3c0')
}

// ------------------------------------------------------------------ the gypsum pit

interface Rock {
  /** The benches' tops, alternating, and their faces. */
  top: [Tint, Tint]
  face: Tint
  bed: Tint
  bed2: Tint
  /** What lies on the rim. */
  cap: Tint
  /** The faces are painted unlit: white rock in the shade of its own wall would go grey. */
  bright: boolean
}

const GYPSUM: Rock = { top: ['#ffffff', GYP], face: '#f4f1e8', bed: GYP_BED, bed2: '#e1dccd', cap: DIRT, bright: true }
const REDBED: Rock = { top: ['#c0764c', '#b56a42'], face: '#a85a36', bed: '#8a472b', bed2: '#cf9468', cap: '#9a9450', bright: false }

/** Three benches of rock stepping back and up 13 m, 30 m along the road, bedded, rubble at the foot, a cedar or two on the rim. */
function benches(c: PropCtx, rock: Rock): void {
  const b = c.b
  const lines = rock.bright ? c.glow : b
  let top = 0
  let z = 0
  for (let k = 0; k < 3; k++) {
    const foot = top
    top += 3.9 + c.r(k) * 1.2
    const depth = k === 2 ? 13 : 6 + c.r(k + 5) * 1.4
    for (const s of [-1, 1]) {
      const jog = (c.r(k * 2 + (s > 0 ? 11 : 12)) - 0.5) * 1.6
      const w = 15.4
      const zf = z - jog
      footed(b, w, top, depth + 2, s * 7.5, zf - depth / 2 - 1, rock.top[k % 2], 0.2)
      if (rock.bright) {
        // (Down to the footing as well: on a climb the low end of a wall shows it.)
        const low = k === 0 ? -FOOT : foot
        plane(c.glow, w, top - low, s * 7.5, (top + low) / 2, zf + 0.02, rock.face)
        plane(c.glow, w, 1.1, s * 7.5, foot + 0.55, zf + 0.04, tone(rock.face, 0.93))
        // Its two ends, unlit as well: lit, they show as grey slivers where one half is jogged past the other.
        const zc = zf - depth / 2 - 1
        plane(c.glow, depth + 2, top + FOOT, s * 15.22, (top - FOOT) / 2, zc, tone(rock.face, 0.9), (s * Math.PI) / 2)
        plane(c.glow, depth + 2, top + FOOT, -s * 0.22, (top - FOOT) / 2, zc, tone(rock.face, 0.9), (-s * Math.PI) / 2)
      }
      plane(lines, w, 0.3, s * 7.5, top - 1.3 - c.r(k + s + 20) * 0.8, zf + 0.06, rock.bed)
      plane(lines, w, 0.16, s * 7.5, top - 2.9, zf + 0.06, rock.bed2)
    }
    z -= depth
  }
  // The rim: overburden and what grows in it.
  sbox(b, 30.6, 0.9, 9, 0, top + 0.45, z + 4.5, rock.cap, 0)
  if (c.r(30) < 0.7) cedarAt(b, -8 + c.r(31) * 16, top + 0.9, z + 5, 1.2, c.r(32))
  if (c.r(37) < 0.5) cedarAt(b, -12 + c.r(38) * 24, top + 0.9, z + 3, 0.9, c.r(39))
  // Rubble where a face has come down.
  b.ball(1.5, 0.9, 1.2, -9 + c.r(33) * 18, 0.3, 1.0, rock.top[0], 0, c.r(34) * 3)
  b.ball(0.9, 0.6, 0.8, -11 + c.r(35) * 22, 0.2, 1.8, rock.top[1], 0, c.r(36) * 3)
}

/**
 * 30 m of the pit's wall: three white benches stepping back and up 13 m. **Behind** its origin;
 * made for runs round the pit (overlap them on the outside of a bend), `scale` for where the
 * road is climbing out. About 250 triangles.
 */
const quarryWall: PropBuilder = (c) => benches(c, GYPSUM)

/** The same in the red beds of the breaks, grass and cedar on top: the sides of a gully. **Behind** its origin. */
const redBank: PropBuilder = (c) => benches(c, REDBED)

const REDS = ['#b0623c', '#9c5232', '#c27a50', '#a85a36'] as const

// (The track's own props are sized here and placed at scale 1: the camera that opens a race
// goes to the biggest-scaled one, and that must be the rattlesnake, not a rock.)
function rocks(c: PropCtx, k: number): void {
  const b = c.b
  b.ball((1.4 + c.r(1) * 0.9) * k, (0.9 + c.r(2) * 0.7) * k, (1.2 + c.r(3) * 0.8) * k, 0, 0.4 * k, 0, pick(c, REDS, 4), 0, c.r(5) * 3)
  b.ball(0.8 * k, 0.55 * k, 0.9 * k, 1.3 * k, 0.25 * k, 0.5 * k, pick(c, REDS, 6), 0, c.r(7) * 3)
  if (c.r(8) < 0.4) b.ball(1.1 * k, 0.4 * k, 0.8 * k, -1.2 * k, 0.15 * k, -0.6 * k, pick(c, REDS, 9), 0, c.r(10) * 3)
}

/** Red sandstone boulders, 5 m across. 40 to 60 triangles. */
const boulder: PropBuilder = (c) => rocks(c, 1.5)

/** The same fallen from a gully's wall, 9 m across and 4 m tall. */
const bigBoulder: PropBuilder = (c) => rocks(c, 2.6)

/**
 * A mesa of the Callahan Divide: red talus, a cliff band, a pale caprock ledge, grass and cedar
 * on its flat top. 19 to 29 m tall, 50 to 95 m across its foot. About 330 triangles.
 */
const mesa: PropBuilder = (c) => {
  const b = c.b
  const h = 19 + c.r(1) * 10
  const w = 17 + c.r(2) * 10
  const turn = c.r(3)
  // Each tier turned a little from the one under it, and a slumped shoulder, so it is no layer cake.
  b.cyl(w * 1.5, w * 1.75, 5, 0, -2.5, 0, '#c0714a', 9, 0, turn)
  b.cyl(w * 1.0, w * 1.5, h * 0.44, 0, h * 0.22, 0, '#c0714a', 9, 0, turn)
  b.cyl(w * 0.5, w * 0.95, h * 0.5, w * 0.72, h * 0.25, w * 0.3, '#b56a42', 7, 0, turn + 1)
  b.cyl(w * 0.88, w * 0.97, h * 0.38, 0, h * 0.61, 0, '#aa5c3a', 7, 0, turn + 0.5)
  b.cyl(w * 0.93, w * 0.93, 0.7, 0, h * 0.8, 0, '#e8d2b0', 7, 0, turn + 0.5)
  b.cyl(w * 0.82, w * 0.9, h * 0.2, 0, h * 0.9, 0, '#b8693f', 8, 0, turn + 0.9)
  b.cyl(w * 0.83, w * 0.83, 0.3, 0, h + 0.1, 0, '#a6a258', 8, 0, turn + 0.9)
  for (let k = 0; k < 4; k++) {
    const a = c.r(10 + k) * 6.28
    const d = w * 0.6 * c.r(20 + k)
    cedarAt(b, Math.cos(a) * d, h + 0.1, Math.sin(a) * d, 1 + c.r(30 + k) * 0.6, c.r(40 + k))
  }
}

/**
 * The pit's floor: 26 m of white gypsum laid over the run-off, 15.5 m back from its origin, with
 * a haul road's tracks in it. **Behind** its origin; only for a LEVEL stretch of road.
 */
const gypFloor: PropBuilder = (c) => {
  const b = c.b
  plane(b, 26, 15.5, 0, 0.13, -7.75, GYP_GROUND, 0, UPF)
  plane(b, 26, 0.7, 0, 0.15, -5.2 - c.r(1) * 0.6, GYP_RUT, 0, UPF)
  plane(b, 26, 0.7, 0, 0.15, -7.4 - c.r(1) * 0.6, GYP_RUT, 0, UPF)
  if (c.r(2) < 0.5) b.ball(0.7, 0.45, 0.6, -8 + c.r(3) * 16, 0.2, -11 - c.r(4) * 3, GYP, 0, c.r(5) * 3)
}

/**
 * The middle of the pit's floor: a white disc 40 m across, for the inside of the hairpin where
 * the straight slabs of `gyp_floor` would lap onto the road. Stands ON its origin, on level land.
 */
const gypYard: PropBuilder = (c) => {
  c.b.cyl(20, 20, 0.04, 0, 0.11, 0, GYP_GROUND, 20)
}

/**
 * Stockpiles of crushed gypsum under a stacker conveyor, and a wheel loader working them. 30 m
 * across, 9 m tall. About 230 triangles.
 */
const gypPile: PropBuilder = (c) => {
  const b = c.b
  b.cone(7.4, 7.4, 0, 3.0, 0, GYP, 10)
  b.cone(5.0, 4.8, 7.4, 1.9, -2.6, GYP_FACE, 9)
  b.cone(3.8, 3.4, -6.6, 1.4, 2.6, GYP, 8)
  // The stacker: an inclined belt on trestles, a hood at its head.
  tube(b, -15, 1.4, -5.5, -0.6, 8.4, -0.4, 0.55, '#7d868f', 4)
  sbox(b, 1.8, 1.4, 1.6, -0.4, 8.6, -0.3, YELLOW, 0.1)
  for (const t of [0.3, 0.68]) {
    const x = -15 + 14.4 * t
    const z = -5.5 + 5.1 * t
    const y = 1.4 + 7 * t
    for (const s of [-1, 1]) tube(b, x + s * 0.2, y, z + s * 0.5, x + s * 1.2, -1, z + s * 1.6, 0.1, '#5d6672', 3)
  }
  sbox(b, 2.4, 2.2, 2.2, -15.4, 1.1, -5.7, '#5d6672', 0.1)
  // The loader, bucket up.
  const lx = 10.5
  const lz = 5.5
  const ly = 0.75
  const ry = 0.7 + c.r(1)
  const cs = Math.cos(ry)
  const sn = Math.sin(ry)
  const px = (u: number, v: number): number => lx + u * cs + v * sn
  const pz = (u: number, v: number): number => lz - u * sn + v * cs
  const box = (w: number, h: number, d: number, u: number, y: number, v: number, tint: Tint) => sbox(b, w, h, d, px(u, v), y, pz(u, v), tint, 0.1, ry)
  box(2.3, 1.3, 2.6, 0, 1.6, -1.5, YELLOW)
  box(2.1, 1.0, 2.2, 0, 1.4, 1.2, YELLOW)
  box(1.5, 1.4, 1.5, 0, 2.9, -0.5, '#3b4a5e')
  box(1.7, 0.12, 1.7, 0, 3.66, -0.5, YELLOW)
  for (const s of [-1, 1]) {
    for (const v of [-1.6, 1.4]) b.cyl(ly + 0.1, ly + 0.1, 0.7, px(s * 1.25, v), ly + 0.1, pz(s * 1.25, v), TYRE, 9, Math.PI / 2, ry + Math.PI / 2)
    tube(b, px(s * 0.8, 1.6), 2.0, pz(s * 0.8, 1.6), px(s * 0.8, 3.9), 3.5, pz(s * 0.8, 3.9), 0.14, YELLOW, 4)
  }
  box(2.8, 1.1, 1.3, 0, 3.6, 4.4, '#3a3f4a')
  b.ball(1.2, 0.5, 0.6, px(0, 4.4), 4.2, pz(0, 4.4), GYP, 0, ry)
}

/** A quarry haul truck, loaded: nose the way the cars go. 9.6 m long, 5.6 m tall. About 130 triangles. */
const haulTruck: PropBuilder = (c) => {
  const b = c.b
  const f = c.flow
  sbox(b, 8.6, 0.9, 3.2, 0, 2.3, 0, '#3a3f4a', 0)
  sbox(b, 6.4, 2.3, 4.6, -f * 1.0, 3.9, 0, YELLOW, 0.16)
  sbox(b, 2.8, 0.3, 4.6, f * 3.4, 5.1, 0, YELLOW, 0)
  b.ball(2.7, 1.0, 2.0, -f * 1.0, 5.05, 0, GYP, 0)
  sbox(b, 1.7, 1.7, 1.8, f * 3.2, 3.6, 1.0, YELLOW, 0.1)
  plane(b, 1.5, 0.8, f * 4.06, 3.85, 1.0, '#3b4a5e', (f * Math.PI) / 2)
  plane(b, 1.3, 0.8, f * 3.2, 3.85, 1.91, '#3b4a5e', 0)
  sbox(b, 1.5, 1.7, 3.4, f * 4.4, 2.5, 0, tone(YELLOW, 0.82), 0.1)
  plane(b, 2.4, 1.0, f * 5.16, 2.6, 0, '#2a2e36', (f * Math.PI) / 2)
  for (const u of [3.0, -2.6]) {
    for (const s of [-1, 1]) {
      b.cyl(1.45, 1.45, 1.1, f * u, 1.45, s * 1.75, TYRE, 10, Math.PI / 2)
      b.cyl(0.6, 0.6, 1.16, f * u, 1.45, s * 1.75, YELLOW, 6, Math.PI / 2)
    }
  }
  for (let k = 0; k < 4; k++) sbox(b, 0.1, 0.08, 0.7, f * 4.2, 1.3 + k * 0.5, 2.0, STEEL, 0)
}

/**
 * The wallboard plant: a long board shed with its docks, the mill tower, three silos, two stacks
 * breathing steam, a belt climbing from the stockpile, pallets of board in the yard. **Behind**
 * its origin: 66 wide, 28 deep, 36 tall. About 560 triangles.
 */
const gypsumPlant: PropBuilder = (c) => {
  const b = c.b
  const skin = '#dfe2e0'
  const roofTint = '#8f9aa3'
  // The yard it stands in, white with dust like the rest of the pit.
  plane(b, 84, 42, 0, 0.1, -19, GYP_GROUND, 0, UPF)
  // The board line: a long shed, a blue band with the name.
  const shed = walls(b, 44, 9, 16, skin, -8, -14)
  sbox(b, 44.8, 0.3, 16.8, -8, 9.15, -14, roofTint, 0)
  sbox(b, 40, 1.6, 4.4, -8, 10.0, -14, tone(skin, 0.92), 0.1)
  sbox(b, 40.6, 0.25, 5, -8, 10.9, -14, roofTint, 0)
  fplane(b, shed.front, 44, 1.5, 0, 7.4, '#1f55c9', 0.06)
  c.sign(c.text ?? 'GYPSUM WORKS', 17, 1.3, -8, 7.4, -5.9, { bg: '#1f55c9', fg: '#f4f6fa', px: 96 })
  for (const u of [-16, -9, -2]) {
    door(c, shed.front, u, 4.4, 4.4, '#9aa3ad', { frame: '#5d6672' })
    sbox(b, 5, 1.2, 1.6, -8 + u, 0.6, -5.2, '#b9b6ac', 0.1)
  }
  windows(c, shed.front, 6, 19, 3.4, 2.0, 1.4, 4, 1, { frame: '#5d6672' })
  fplane(b, shed.back, 44, 1.5, 0, 7.4, '#1f55c9', 0.06)
  windows(c, shed.back, -18, 18, 3.4, 2.0, 1.4, 7, 2, { frame: '#5d6672' })
  // The mill.
  const mill = walls(b, 10, 25, 10, '#d2d6d4', 22, -13)
  sbox(b, 10.8, 0.4, 10.8, 22, 25.2, -13, roofTint, 0)
  sbox(b, 4, 3, 4, 22, 26.9, -13, '#c5cace', 0.1)
  for (const face of [mill.front, mill.back]) for (const v of [6, 12, 18]) windows(c, face, -2.6, 2.6, v, 1.6, 1.8, 2, v, { frame: '#5d6672' })
  fplane(b, mill.front, 10, 1.2, 0, 22.6, '#1f55c9', 0.06)
  // Silos and stacks behind.
  for (let k = 0; k < 3; k++) {
    b.cyl(3.1, 3.1, 21, 8 + k * 6.6, 7.5, -24.5, k % 2 ? '#e6e9e8' : '#d6dad8', 10)
    b.cone(3.2, 1.6, 8 + k * 6.6, 18.8, -24.5, roofTint, 10)
  }
  for (const [sx, sh] of [[-14, 34], [-9.5, 30]] as const) {
    b.cyl(0.75, 1.0, sh + 3, sx, (sh - 3) / 2, -24, '#c9cdd0', 8)
    b.cyl(0.8, 0.8, 1.6, sx, sh - 2.4, -24, RED, 8)
    c.sway(
      (w) => {
        w.ball(1.6, 1.3, 1.6, sx + 0.8, sh + 1.6, -24, '#fbfcfd')
        w.ball(2.3, 1.7, 2.2, sx + 3.0, sh + 3.6, -24.4, '#f4f6f8')
        w.ball(2.9, 1.9, 2.6, sx + 6.4, sh + 5.2, -24.8, '#eef1f4')
      },
      (lx) => [0.5, 0.35, 0, lx * 0.4, 0.9],
    )
  }
  // The belt from the stockpile to the top of the mill.
  b.cone(6.2, 5.6, 32, 2.2, -4.6, GYP, 9)
  tube(b, 32, 5.2, -5.2, 24.5, 23.4, -11, 0.7, '#7d868f', 4)
  for (const t of [0.35, 0.7]) tube(b, 32 - 7.5 * t, 5.2 + 18.2 * t, -5.2 - 5.8 * t, 32 - 7.5 * t + 1.5, -1, -5.2 - 5.8 * t + 1, 0.12, '#5d6672', 3)
  // The yard: board on pallets, a forklift's worth.
  for (let k = 0; k < 5; k++) {
    const x = 4 + (k % 3) * 3.4
    const z = -2.2 - Math.floor(k / 3) * 2.4
    sbox(b, 2.8, 1.3 + (k % 2) * 0.6, 1.5, x, 0.65 + (k % 2) * 0.3, z, k % 2 ? '#e9ecef' : '#d9e3f0', 0.1)
  }
  vehicle(c, 'semi', -22, -2.4, (c.flow * Math.PI) / 2, '#22262e', 4)
}

// ------------------------------------------------------------------ what grows there

function cedarAt(b: Batch, x: number, y: number, z: number, s: number, r: number): void {
  const leaf = r < 0.33 ? '#4d6b3c' : r < 0.66 ? '#3f5c36' : '#56703f'
  b.cyl(0.14 * s, 0.22 * s, 1.2 * s, x, y + 0.5 * s, z, '#5d4630', 5)
  b.ball(1.7 * s, 1.25 * s, 1.6 * s, x, y + 1.5 * s, z, leaf, 0, r * 6)
  b.ball(1.15 * s, 1.1 * s, 1.2 * s, x + 0.3 * s, y + 2.5 * s, z - 0.2 * s, tone(leaf, 1.1), 0, r * 9)
  b.ball(0.6 * s, 0.8 * s, 0.6 * s, x + 0.1 * s, y + 3.4 * s, z, tone(leaf, 1.18), 0, r * 4)
}

/** A cedar (the redberry juniper of the Callahan Divide): a dark, round-shouldered bush of a tree, 4 to 6 m. About 80 triangles. */
const cedar: PropBuilder = (c) => {
  cedarAt(c.b, 0, -0.2, 0, 1.05 + c.r(1) * 0.65, c.r(2))
}

export const PROPS: Record<string, PropBuilder> = {
  blade_gate: bladeGate,
  blade_truck: bladeTruck,
  blade_monument: bladeMonument,
  laydown,
  substation,
  rattler,
  coliseum,
  hangar,
  trainer,
  control_tower: controlTower,
  runway_light: runwayLight,
  quarry_wall: quarryWall,
  red_bank: redBank,
  boulder,
  big_boulder: bigBoulder,
  mesa,
  gyp_floor: gypFloor,
  gyp_yard: gypYard,
  gyp_pile: gypPile,
  haul_truck: haulTruck,
  gypsum_plant: gypsumPlant,
  cedar,
}
