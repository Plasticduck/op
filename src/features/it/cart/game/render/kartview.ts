// The racers as you see them: the shared Mighty Wash kart in 3D with its driver as a flat
// cutout from the show's art (the frame picked by where the camera stands, as the consoles of
// the mid-90s did it), and Tilly, who is a truck and drives as herself. Also everything a kart
// does with its body (leaning, squashing, tumbling), what it carries, and what it throws up
// behind it.
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, ConeGeometry, DoubleSide, Euler, Group, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshPhongMaterial, PlaneGeometry, Quaternion, ShaderMaterial, SphereGeometry, Sprite, SpriteMaterial, TorusGeometry, Vector3 } from 'three'
import type { Camera, Scene, Texture } from 'three'
import type { CharArt, FaceId, SpriteFrame, ViewId } from '../art/types'
import { ROSTER, SHORT_NAME } from '../roster'
import { newGroundSample } from '../sim/course'
import type { Course } from '../sim/course'
import { angleDiff, clamp, lerp } from '../sim/mathx'
import type { Race } from '../sim/race'
import { TUNING } from '../tuning'
import { CHAR_IDS } from '../types'
import type { CharId, Kart } from '../types'
import type { ArtSet } from './art'
import { Batch } from './batch'
import { InstPool } from './particles'
import type { EmitOpts, Particles, SkidMarks } from './particles'
import { canvas, toTexture } from './textures'

/** How tall each driver's waist-up cutout stands in the kart, metres. */
export const DRIVER_HEIGHT: Record<CharId, number> = { maxx: 1.62, bubbles: 1.5, dusty: 1.5, sunny: 1.7, muddy: 1.45, tilly: 0 }
/** Where the driver's cutout is anchored, in the kart's own space. */
const SEAT = { y: 0.5, z: -0.28 }

const RED = '#e02b2b'
const WHITE = '#f6f6f2'
const BLUE = '#1f6fd6'
const DARK = '#22262e'
const CHROME = '#c9d1dc'
const TYRE = '#1b1d23'
const LAV = '#b7a2e6'
const LAV_D = '#8f79c6'
const CREAM = '#f3e8c4'

/** Wheels: x (left is +), axle height, z, width, radius. Front pair first. */
const KART_WHEELS = [
  [0.8, 0.33, 1.02, 0.32, 0.33],
  [-0.8, 0.33, 1.02, 0.32, 0.33],
  [0.86, 0.41, -0.98, 0.44, 0.41],
  [-0.86, 0.41, -0.98, 0.44, 0.41],
] as const
const TILLY_WHEELS = [
  [0.88, 0.47, 1.1, 0.36, 0.47],
  [-0.88, 0.47, 1.1, 0.36, 0.47],
  [0.88, 0.47, -1.04, 0.36, 0.47],
  [-0.88, 0.47, -1.04, 0.36, 0.47],
] as const
/** Where the exhausts end and which way they point (the kart has two, Tilly one). */
const KART_PIPES = [
  [0.33, 0.84, -1.7],
  [-0.33, 0.84, -1.7],
] as const
const TILLY_PIPES = [[-0.5, 0.38, -1.95]] as const

/** The mood a kart's driver shows, from what is happening to it. */
export function kartFace(k: Kart): FaceId {
  if (k.spinT > 0 || k.rescueT > 0 || k.mudT > 0 || k.out) return 'sad'
  if (k.waxT > 0 || k.driftLevel > 0) return 'bold'
  if (k.boostT > 0) return 'wow'
  return 'happy'
}

// ---------------------------------------------------------------- shapes

/** A cross-section of a lofted shape: at `p` along it, `w` wide and `h` high, centred on (x, y). */
export interface Ring {
  p: number
  w: number
  h: number
  x?: number
  y?: number
}

function finish(pos: number[], idx: number[]): BufferGeometry {
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('uv', new BufferAttribute(new Float32Array((pos.length / 3) * 2).fill(1), 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

/**
 * A smooth skin over a row of rounded cross-sections along z (`p` must rise). `power` 2 is an
 * ellipse, 4 and up a box with round corners.
 */
export function loft(rings: Ring[], seg = 14, power = 4, caps = true): BufferGeometry {
  const pos: number[] = []
  const idx: number[] = []
  const e = 2 / power
  const ring = (r: Ring) => {
    for (let j = 0; j < seg; j++) {
      const t = (j / seg) * Math.PI * 2
      const c = Math.cos(t)
      const s = Math.sin(t)
      pos.push((r.x ?? 0) + (Math.sign(c) * Math.pow(Math.abs(c), e) * r.w) / 2, (r.y ?? 0) + (Math.sign(s) * Math.pow(Math.abs(s), e) * r.h) / 2, r.p)
    }
  }
  for (const r of rings) ring(r)
  for (let i = 0; i + 1 < rings.length; i++) {
    for (let j = 0; j < seg; j++) {
      const a = i * seg + j
      const b = i * seg + ((j + 1) % seg)
      const c = (i + 1) * seg + ((j + 1) % seg)
      const d = (i + 1) * seg + j
      idx.push(a, b, d, b, c, d)
    }
  }
  if (caps) {
    for (const end of [0, rings.length - 1]) {
      const r = rings[end]
      const base = pos.length / 3
      ring(r)
      pos.push(r.x ?? 0, r.y ?? 0, r.p)
      const centre = base + seg
      for (let j = 0; j < seg; j++) {
        if (end === 0) idx.push(centre, base + ((j + 1) % seg), base + j)
        else idx.push(centre, base + j, base + ((j + 1) % seg))
      }
    }
  }
  return finish(pos, idx)
}

/**
 * A profile of [x, radius] points (listed counter-clockwise, the outside on the right of the
 * way round) swept about the x axis from angle a0 to a1. Angle 0 is straight up, a quarter
 * turn is forward (+z). A full turn makes a wheel; part of one, an arch with its ends closed.
 */
export function sweep(profile: [number, number][], a0: number, a1: number, seg: number): BufferGeometry {
  const pos: number[] = []
  const idx: number[] = []
  const full = Math.abs(a1 - a0) > Math.PI * 2 - 0.001
  const n = profile.length
  const rings = full ? seg : seg + 1
  const ring = (a: number) => {
    for (const [x, r] of profile) pos.push(x, r * Math.cos(a), r * Math.sin(a))
  }
  for (let s = 0; s < rings; s++) ring(a0 + ((a1 - a0) * s) / seg)
  for (let s = 0; s < seg; s++) {
    const s1 = full ? (s + 1) % seg : s + 1
    for (let k = 0; k < n; k++) {
      const k1 = (k + 1) % n
      const a = s * n + k
      const b = s * n + k1
      const c = s1 * n + k1
      const d = s1 * n + k
      idx.push(a, b, d, b, c, d)
    }
  }
  if (!full) {
    for (const end of [0, 1]) {
      const base = pos.length / 3
      ring(end ? a1 : a0)
      for (let k = 1; k + 1 < n; k++) {
        if (end) idx.push(base, base + k, base + k + 1)
        else idx.push(base, base + k + 1, base + k)
      }
    }
  }
  return finish(pos, idx)
}

function mat(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): Matrix4 {
  return new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz, 'YXZ')), new Vector3(sx, sy, sz))
}
/** Turns a shape lofted along z to run along x (its section's x then points backwards). */
const ALONG_X = mat(0, 0, 0, 0, Math.PI / 2)
/** Turns a shape lofted along z to stand up along y (its section's y then points backwards). */
const ALONG_Y = mat(0, 0, 0, -Math.PI / 2)
const ID = new Matrix4()

// ---------------------------------------------------------------- the sheet of decals

const DECAL_GRID = 4
const CELL_BADGE = 1
const CELL_TILLY = 2
const CELL_PLATE0 = 4

/** One small sheet for every kart: white (the plain paint), the Mighty Wash badge, and each racer's plate. */
function paintDecals(): Texture {
  const S = 128
  const [c, g] = canvas(S * DECAL_GRID, S * DECAL_GRID)
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, c.width, c.height)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.lineJoin = 'round'
  const origin = (cell: number) => {
    g.setTransform(1, 0, 0, 1, (cell % DECAL_GRID) * S, Math.floor(cell / DECAL_GRID) * S)
  }
  // The badge: a red M over a blue W in a shield.
  origin(CELL_BADGE)
  g.fillStyle = '#ffffff'
  g.strokeStyle = '#1f6fd6'
  g.lineWidth = 7
  g.beginPath()
  g.moveTo(20, 10)
  g.lineTo(108, 10)
  g.lineTo(114, 68)
  g.lineTo(96, 118)
  g.lineTo(32, 118)
  g.lineTo(14, 68)
  g.closePath()
  g.fill()
  g.stroke()
  g.font = '900 56px "Arial Black", Impact, sans-serif'
  g.fillStyle = '#e02b2b'
  g.fillText('M', 64, 42)
  g.fillStyle = '#1f6fd6'
  g.fillText('W', 64, 88)
  // Tilly's number plate. Twice as wide as tall on the truck, so drawn squeezed here.
  origin(CELL_TILLY)
  g.fillStyle = '#fbf4dc'
  g.fillRect(0, 0, S, S)
  g.strokeStyle = '#7a62b8'
  g.lineWidth = 12
  g.strokeRect(6, 8, S - 12, S - 16)
  g.save()
  g.translate(64, 68)
  g.scale(0.5, 1)
  g.font = '900 78px "Arial Black", Impact, sans-serif'
  g.fillStyle = '#5a3f9e'
  g.fillText('TILLY', 0, 0)
  g.restore()
  // A plate each: the racer's colour and number.
  CHAR_IDS.forEach((id, i) => {
    origin(CELL_PLATE0 + i)
    g.fillStyle = ROSTER[id].tint
    g.fillRect(0, 0, S, S)
    g.strokeStyle = '#ffffff'
    g.lineWidth = 10
    g.beginPath()
    g.roundRect(9, 9, S - 18, S - 18, 18)
    g.stroke()
    g.font = '900 92px "Arial Black", Impact, sans-serif'
    g.lineWidth = 12
    g.strokeStyle = '#15171c'
    g.strokeText(String(i + 1), 64, 70)
    g.fillStyle = '#ffffff'
    g.fillText(String(i + 1), 64, 70)
  })
  g.setTransform(1, 0, 0, 1, 0, 0)
  return toTexture(c)
}

type Decal = [start: number, cell: number]

/** A flat picture from the sheet: centred at (x, y, z), facing `yaw` (0 is forward) and tipped up by `pitch`. */
function decal(b: Batch, list: Decal[], cell: number, x: number, y: number, z: number, w: number, h: number, yaw: number, pitch = 0): void {
  const m = mat(x, y, z, -pitch, yaw)
  const p = (px: number, py: number): [number, number, number] => {
    const v = new Vector3(px, py, 0).applyMatrix4(m)
    return [v.x, v.y, v.z]
  }
  list.push([b.vertexCount, cell])
  b.quad(p(-w / 2, -h / 2), p(w / 2, -h / 2), p(w / 2, h / 2), p(-w / 2, h / 2), '#ffffff')
}

/** Point every vertex at the sheet's white square, and each decal at its own. */
function mapDecals(g: BufferGeometry, list: Decal[]): BufferGeometry {
  const uv = g.getAttribute('uv') as BufferAttribute
  const k = 1 / DECAL_GRID
  for (let i = 0; i < uv.count; i++) uv.setXY(i, k * 0.5, 1 - k * 0.5)
  const corner = [0, 0, 1, 0, 1, 1, 0, 1]
  for (const [start, cell] of list) {
    const cx = cell % DECAL_GRID
    const cy = Math.floor(cell / DECAL_GRID)
    for (let j = 0; j < 4; j++) {
      const u = 0.02 + corner[j * 2] * 0.96
      const v = 0.02 + corner[j * 2 + 1] * 0.96
      uv.setXY(start + j, (cx + u) * k, 1 - (cy + 1 - v) * k)
    }
  }
  uv.needsUpdate = true
  return g
}

// ---------------------------------------------------------------- the kart

function kartBody(char: CharId): BufferGeometry {
  const b = new Batch()
  const decals: Decal[] = []
  const racer = ROSTER[char].tint
  const plate = CELL_PLATE0 + CHAR_IDS.indexOf(char)
  const up = (rings: Ring[], y: number, x = 0): Ring[] => rings.map((r) => ({ ...r, x: (r.x ?? 0) + x, y: (r.y ?? 0) + y }))

  // The floor tray and the frame under everything.
  b.add(loft(up([{ p: -1.36, w: 0.8, h: 0.07 }, { p: -1.22, w: 1.04, h: 0.1 }, { p: 1.2, w: 1.0, h: 0.1 }, { p: 1.46, w: 0.66, h: 0.07 }], 0.25), 12, 5), ID, '#2a2f39')

  // The nose: a red wedge that droops to a rounded tip, a white stripe down its spine.
  const nose: Ring[] = [
    { p: 0.46, w: 0.74, h: 0.2, y: 0.38 },
    { p: 0.6, w: 0.86, h: 0.34, y: 0.44 },
    { p: 1.0, w: 0.84, h: 0.34, y: 0.44 },
    { p: 1.5, w: 0.7, h: 0.27, y: 0.4 },
    { p: 1.86, w: 0.5, h: 0.19, y: 0.355 },
    { p: 2.0, w: 0.3, h: 0.11, y: 0.33 },
  ]
  b.add(loft(nose, 16, 3.2), ID, RED)
  b.add(loft(nose.map((r) => ({ ...r, w: r.w * 0.3, y: (r.y ?? 0) + 0.014, p: r.p + (r.p > 1.9 ? 0.012 : 0) })), 10, 3.2), ID, WHITE)

  // Bumpers: bars that curl back round the wheels. Lofted along x, so a ring's x is "how far back".
  const bar = (z: number, y: number, halfW: number, thick: number, curl: number, tint: string) => {
    const s = z > 0 ? 1 : -1
    const rings: Ring[] = [-1, -0.9, -0.62, 0, 0.62, 0.9, 1].map((u) => {
      const end = Math.abs(u)
      const back = end > 0.95 ? curl : end > 0.8 ? curl * 0.42 : end > 0.5 ? curl * 0.1 : 0
      return { p: u * halfW, w: thick * (end > 0.95 ? 0.7 : 1), h: thick * (end > 0.95 ? 0.7 : 1), x: -(z - s * back), y }
    })
    b.add(loft(rings, 10, 2.4), ALONG_X, tint)
  }
  bar(1.92, 0.29, 0.98, 0.19, 0.34, WHITE)
  bar(-1.62, 0.34, 0.95, 0.11, 0.22, CHROME)
  for (const s of [1, -1]) b.box(0.06, 0.06, 0.34, s * 0.42, 0.32, -1.44, CHROME)

  for (const s of [1, -1]) {
    // Side pods, a blue flash along the top, the racer's number on the flank.
    b.add(loft(up([{ p: -0.6, w: 0.2, h: 0.18 }, { p: -0.46, w: 0.38, h: 0.3 }, { p: 0.38, w: 0.38, h: 0.3 }, { p: 0.62, w: 0.24, h: 0.2 }], 0.42, s * 0.68), 12, 4), ID, WHITE)
    b.add(loft(up([{ p: -0.5, w: 0.2, h: 0.05 }, { p: 0.46, w: 0.2, h: 0.05 }], 0.572, s * 0.68), 8, 3), ID, BLUE)
    decal(b, decals, plate, s * 0.876, 0.42, -0.04, 0.25, 0.25, (s * Math.PI) / 2)
    // Exhausts: up and back from the engine, opening into a megaphone.
    b.cyl(0.05, 0.05, 0.52, s * 0.31, 0.63, -1.36, CHROME, 8, -1.1)
    b.cyl(0.095, 0.052, 0.24, s * 0.33, 0.795, -1.69, CHROME, 10, -1.1)
    b.cyl(0.07, 0.07, 0.02, s * 0.333, 0.851, -1.8, '#15171c', 10, -1.1)
    // Stub axles and the steering arms.
    b.box(0.34, 0.05, 0.05, s * 0.6, 0.33, 1.02, '#3a404c')
  }

  // The seat: a bucket in blue with a white rim.
  b.add(loft(up([{ p: -0.64, w: 0.56, h: 0.1 }, { p: -0.5, w: 0.64, h: 0.12 }, { p: 0.02, w: 0.6, h: 0.1 }], 0.38), 12, 4), ID, BLUE)
  b.add(loft([{ p: 0.34, w: 0.58, h: 0.14, y: 0.56 }, { p: 0.7, w: 0.66, h: 0.15, y: 0.64 }, { p: 0.98, w: 0.58, h: 0.13, y: 0.72 }, { p: 1.07, w: 0.36, h: 0.09, y: 0.74 }], 12, 3.4), ALONG_Y, BLUE)
  b.add(loft([{ p: 0.98, w: 0.6, h: 0.15, y: 0.722 }, { p: 1.085, w: 0.4, h: 0.11, y: 0.742 }], 12, 3.4), ALONG_Y, WHITE)

  // The engine behind it: block, fins, a red cover, an air filter out to one side.
  b.box(0.5, 0.3, 0.42, 0, 0.47, -1.06, '#3a404c')
  for (let i = 0; i < 4; i++) b.box(0.42, 0.028, 0.36, 0, 0.65 + i * 0.05, -1.06, '#aab3c0')
  b.box(0.3, 0.07, 0.28, 0, 0.86, -1.06, RED)
  b.cyl(0.13, 0.13, 0.2, 0.4, 0.6, -1.02, CHROME, 10, 0, 0, Math.PI / 2)
  b.cyl(0.135, 0.135, 0.05, 0.4, 0.6, -1.02, RED, 10, 0, 0, Math.PI / 2)
  b.cyl(0.04, 0.04, 1.6, 0, 0.41, -0.98, CHROME, 8, 0, 0, Math.PI / 2)

  // The racer's plate over the rear bumper, and a pennant on a whip aerial.
  b.box(0.42, 0.42, 0.03, 0, 0.6, -1.71, WHITE)
  decal(b, decals, plate, 0, 0.6, -1.728, 0.38, 0.38, Math.PI)
  b.box(0.04, 0.26, 0.04, 0, 0.44, -1.68, CHROME)
  b.cyl(0.014, 0.02, 1.86, 0.76, 1.25, -1.5, CHROME, 5)
  b.ball(0.035, 0.035, 0.035, 0.76, 2.2, -1.5, CHROME, 1)
  const fa: [number, number, number] = [0.76, 2.16, -1.5]
  const fb: [number, number, number] = [0.76, 1.82, -1.5]
  const fc: [number, number, number] = [1.2, 1.99, -1.74]
  b.quad(fa, fb, fc, fc, racer)
  b.quad(fb, fa, fc, fc, racer)

  // The steering column, and the panel in front of the wheel with the badge on it.
  b.cyl(0.025, 0.025, 0.64, 0, 0.73, 0.48, DARK, 6, -0.852)
  b.box(0.52, 0.4, 0.03, 0, 0.735, 0.648, RED, 0, -0.6)
  b.box(0.46, 0.34, 0.05, 0, 0.74, 0.66, WHITE, 0, -0.6)
  decal(b, decals, CELL_BADGE, 0, 0.756, 0.684, 0.32, 0.32, 0, 0.6)
  return mapDecals(b.build(), decals)
}

/** The steering wheel, around its own centre, facing along z. */
function steeringWheel(): BufferGeometry {
  const b = new Batch()
  b.add(new TorusGeometry(0.19, 0.03, 6, 16), ID, DARK)
  for (let k = 0; k < 3; k++) b.box(0.035, 0.19, 0.02, Math.sin(k * 2.094) * 0.095, -Math.cos(k * 2.094) * 0.095, 0, '#59616f', 0, 0, k * 2.094)
  b.cyl(0.05, 0.05, 0.04, 0, 0, 0, RED, 8, Math.PI / 2)
  // A mark at the top, so a turn of the wheel shows.
  b.box(0.05, 0.04, 0.07, 0, 0.19, 0, WHITE)
  return b.build()
}

/** A wheel one metre across and one wide, along x: fat tyre, tread you can see turn, a hub with spokes. */
function wheelGeo(truck: boolean): BufferGeometry {
  const b = new Batch()
  b.add(
    sweep(
      [
        [-0.36, 0.56],
        [0.36, 0.56],
        [0.5, 0.64],
        [0.5, 0.86],
        [0.4, 0.97],
        [0.2, 1],
        [-0.2, 1],
        [-0.4, 0.97],
        [-0.5, 0.86],
        [-0.5, 0.64],
      ],
      0,
      Math.PI * 2,
      18,
    ),
    ID,
    TYRE,
  )
  // Tread: blocks staggered left and right round the tyre.
  const lugs = truck ? 12 : 14
  for (let k = 0; k < lugs; k++) {
    const a = (k / lugs) * Math.PI * 2
    b.box(truck ? 0.4 : 0.34, 0.07, truck ? 0.2 : 0.16, k % 2 ? 0.2 : -0.2, Math.cos(a) * 0.985, Math.sin(a) * 0.985, '#3b404b', 0, a)
  }
  if (truck) {
    // Her hubcaps: cream domes with a ring.
    b.cyl(0.6, 0.6, 0.84, 0, 0, 0, CREAM, 14, 0, 0, Math.PI / 2)
    for (const s of [1, -1]) {
      b.ball(0.15, 0.42, 0.42, s * 0.42, 0, 0, '#fff6d8', 2)
      b.cyl(0.52, 0.52, 0.03, s * 0.43, 0, 0, '#d8c998', 14, 0, 0, Math.PI / 2)
    }
  } else {
    b.cyl(0.58, 0.58, 0.8, 0, 0, 0, WHITE, 14, 0, 0, Math.PI / 2)
    for (const s of [1, -1]) {
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2
        b.box(0.03, 0.3, 0.17, s * 0.4, Math.cos(a) * 0.33, Math.sin(a) * 0.33, '#4a5160', 0, a)
      }
      b.cyl(0.17, 0.17, 0.05, s * 0.42, 0, 0, RED, 8, 0, 0, Math.PI / 2)
    }
  }
  return b.build()
}

// ---------------------------------------------------------------- Tilly

/** Where her windshield (the eyes) and her grille (the smile) sit: centre, size, lean back. */
const TILLY_WIND = { y: 1.53, z: 0.815, w: 1.22, h: 0.72, lean: 0.19 }
const TILLY_GRILLE = { y: 0.8, z: 1.773, w: 0.84, h: 0.4 }

function tillyBody(): BufferGeometry {
  const b = new Batch()
  const decals: Decal[] = []
  // What is underneath, so daylight does not show through.
  b.box(1.3, 0.2, 3.1, 0, 0.44, 0, '#2a2433')
  // The tub: one rounded body from nose to tail.
  b.add(
    loft(
      [
        { p: -1.72, w: 1.2, h: 0.44, y: 0.82 },
        { p: -1.62, w: 1.42, h: 0.6, y: 0.82 },
        { p: 0.9, w: 1.44, h: 0.62, y: 0.82 },
        { p: 1.5, w: 1.42, h: 0.6, y: 0.8 },
        { p: 1.68, w: 1.3, h: 0.52, y: 0.79 },
        { p: 1.76, w: 1.1, h: 0.44, y: 0.78 },
      ],
      18,
      4.5,
    ),
    ID,
    LAV,
  )
  // The hood, rounded down toward the nose.
  b.add(loft([{ p: 0.7, w: 1.4, h: 0.3, y: 1.1 }, { p: 1.2, w: 1.38, h: 0.3, y: 1.08 }, { p: 1.52, w: 1.26, h: 0.24, y: 1.02 }, { p: 1.7, w: 1.0, h: 0.12, y: 0.96 }], 16, 3.6), ID, LAV)
  // The cab: lofted upward, so a ring's y is "how far back".
  b.add(
    loft(
      [
        { p: 1.0, w: 1.5, h: 1.3, y: -0.22 },
        { p: 1.5, w: 1.5, h: 1.26, y: -0.2 },
        { p: 1.95, w: 1.42, h: 1.1, y: -0.14 },
        { p: 2.1, w: 1.28, h: 0.92, y: -0.12 },
        { p: 2.17, w: 0.96, h: 0.6, y: -0.1 },
      ],
      24,
      7,
    ),
    ALONG_Y,
    LAV,
  )
  // The bed: a dark floor inside rolled rails.
  b.box(1.16, 0.04, 1.1, 0, 1.135, -1.04, LAV_D)
  for (const s of [1, -1]) b.add(loft(up2([{ p: -1.66, w: 0.14, h: 0.13 }, { p: -0.44, w: 0.14, h: 0.13 }], s * 0.64, 1.17), 8, 3), ID, LAV)
  b.add(loft(up2([{ p: -0.7, w: 0.14, h: 0.13 }, { p: 0.7, w: 0.14, h: 0.13 }], 1.63, 1.17), 8, 3), ALONG_X, LAV)

  // Bumpers: big, cream, round, wrapping the corners.
  const bumper = (z: number, y: number, thick: number) => {
    const s = z > 0 ? 1 : -1
    const rings: Ring[] = [-1, -0.94, -0.78, 0, 0.78, 0.94, 1].map((u) => {
      const end = Math.abs(u)
      const back = end > 0.97 ? 0.3 : end > 0.9 ? 0.16 : end > 0.7 ? 0.04 : 0
      return { p: u * 1.09, w: thick * (end > 0.97 ? 0.6 : 1), h: thick * (end > 0.97 ? 0.6 : 1), x: -(z - s * back), y }
    })
    b.add(loft(rings, 12, 2.6), ALONG_X, CREAM)
  }
  bumper(1.86, 0.5, 0.33)
  bumper(-1.82, 0.52, 0.3)

  for (const s of [1, -1]) {
    // Fenders: arches that bulge out over the wheels, and a running board between them.
    for (const [, wy, wz] of [TILLY_WHEELS[0], TILLY_WHEELS[2]]) {
      // The rear arches stop short behind the wheel: from the chase seat, above and behind her, a
      // full arch hid the tyres altogether, and her wheels turning are half her charm.
      b.add(
        sweep(
          [
            [-0.27, 0.53],
            [0.27, 0.53],
            [0.27, 0.6],
            [0.17, 0.69],
            [-0.17, 0.69],
            [-0.27, 0.6],
          ],
          wz < 0 ? -0.62 : -Math.PI / 2 - 0.06,
          Math.PI / 2 + 0.06,
          12,
        ),
        mat(s * 0.86, wy, wz),
        LAV,
      )
      // The dark of the wheel well behind the tyre.
      b.cyl(0.55, 0.55, 0.06, s * 0.7, wy + 0.04, wz, '#2a2433', 14, 0, 0, Math.PI / 2)
    }
    b.box(0.26, 0.07, 1.05, s * 0.84, 0.52, 0.03, LAV_D)
    // Headlights in cream bezels, an orange blinker under each.
    b.cyl(0.21, 0.21, 0.16, s * 0.54, 0.93, 1.67, CREAM, 14, Math.PI / 2)
    b.ball(0.16, 0.16, 0.07, s * 0.54, 0.93, 1.75, '#fffdf0', 2)
    b.ball(0.07, 0.05, 0.04, s * 0.5, 0.63, 1.72, '#ffab3d', 1)
    // Mirrors on stalks.
    b.box(0.2, 0.04, 0.04, s * 0.84, 1.4, 0.7, CREAM)
    b.ball(0.06, 0.13, 0.1, s * 0.97, 1.45, 0.72, CREAM, 2)
    // Tail lights, door handles.
    b.ball(0.07, 0.15, 0.06, s * 0.6, 0.86, -1.7, '#e0453a', 2)
    b.box(0.03, 0.045, 0.17, s * 0.755, 1.1, -0.12, CREAM)
    // Side glass in a cream frame (the cab narrows toward the roof).
    const x0 = s * 0.752
    const x1 = s * 0.716
    const glass = (z0: number, z1: number, y0: number, y1: number, out: number, tint: string) => {
      const lo: [number, number, number] = [x0 + s * out, y0, z0]
      const hi: [number, number, number] = [x1 + s * out, y1, z0]
      const lo2: [number, number, number] = [x0 + s * out, y0, z1]
      const hi2: [number, number, number] = [x1 + s * out, y1, z1]
      if (s > 0) b.quad(lo2, lo, hi, hi2, tint)
      else b.quad(lo, lo2, hi2, hi, tint)
    }
    glass(-0.24, 0.62, 1.24, 1.9, 0.008, CREAM)
    glass(-0.18, 0.56, 1.3, 1.84, 0.016, '#bfe3f5')
  }
  // The grille's cream surround, and trim round the windshield.
  b.box(0.06, 0.46, 0.05, 0.45, 0.8, 1.765, CREAM)
  b.box(0.06, 0.46, 0.05, -0.45, 0.8, 1.765, CREAM)
  b.box(0.96, 0.06, 0.05, 0, 1.02, 1.765, CREAM)
  const W = TILLY_WIND
  for (const dy of [-1, 1]) b.box(W.w + 0.1, 0.05, 0.03, 0, W.y + dy * (W.h / 2 + 0.01) * Math.cos(W.lean), W.z - dy * (W.h / 2 + 0.01) * Math.sin(W.lean), CREAM, 0, -W.lean)
  for (const dx of [-1, 1]) b.box(0.05, W.h + 0.06, 0.03, dx * (W.w / 2 + 0.025), W.y, W.z, CREAM, 0, -W.lean)
  // The back of the cab: a window in a cream frame.
  b.quad([0.5, 1.3, -0.438], [-0.5, 1.3, -0.438], [-0.47, 1.86, -0.424], [0.47, 1.86, -0.424], CREAM)
  b.quad([0.44, 1.36, -0.446], [-0.44, 1.36, -0.446], [-0.42, 1.8, -0.434], [0.42, 1.8, -0.434], '#a9c9e8')
  // The tailgate: an inset panel, a handle, her plate on the bumper.
  b.quad([0.46, 0.66, -1.726], [-0.46, 0.66, -1.726], [-0.46, 0.98, -1.726], [0.46, 0.98, -1.726], LAV_D)
  b.box(0.2, 0.04, 0.03, 0, 0.9, -1.735, CREAM)
  decal(b, decals, CELL_TILLY, 0, 0.52, -1.975, 0.5, 0.25, Math.PI)
  b.cyl(0.05, 0.05, 0.3, -0.5, 0.38, -1.8, CHROME, 8, Math.PI / 2)
  return mapDecals(b.build(), decals)
}

function up2(rings: Ring[], x: number, y: number): Ring[] {
  return rings.map((r) => ({ ...r, x, y }))
}

/** Her eyes and her smile: two flat panels in one mesh, cut from her sheet. */
function tillyFace(): BufferGeometry {
  const W = TILLY_WIND
  const G = TILLY_GRILLE
  const g = new BufferGeometry()
  const c = Math.cos(W.lean)
  const s = Math.sin(W.lean)
  const hy = (W.h / 2) * c
  const hz = (W.h / 2) * s
  // Top left, top right, bottom left, bottom right, as a PlaneGeometry lists them (seen from the front, where her left is on the right).
  const pos = [
    -W.w / 2, W.y + hy, W.z - hz + 0.012, W.w / 2, W.y + hy, W.z - hz + 0.012, -W.w / 2, W.y - hy, W.z + hz + 0.012, W.w / 2, W.y - hy, W.z + hz + 0.012,
    -G.w / 2, G.y + G.h / 2, G.z, G.w / 2, G.y + G.h / 2, G.z, -G.w / 2, G.y - G.h / 2, G.z, G.w / 2, G.y - G.h / 2, G.z,
  ]
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('uv', new BufferAttribute(new Float32Array(16), 2))
  g.setIndex([0, 2, 1, 2, 3, 1, 4, 6, 5, 6, 7, 5])
  return g
}

// ---------------------------------------------------------------- the small things

function shadowTexture(): Texture {
  const [c, g] = canvas(64, 128)
  g.filter = 'blur(7px)'
  g.fillStyle = 'rgba(0,0,0,0.62)'
  g.beginPath()
  g.roundRect(13, 16, 38, 96, 15)
  g.fill()
  g.filter = 'none'
  return toTexture(c)
}

/** A flame one metre long pointing back (-z) from its root, white hot at the pipe. */
function flameGeo(): BufferGeometry {
  const g = new ConeGeometry(0.5, 1, 10, 3, true)
  g.rotateX(-Math.PI / 2)
  g.translate(0, 0, -0.5)
  const p = g.getAttribute('position')
  const col = new Float32Array(p.count * 3)
  const hot = new Color('#fff0b8')
  const mid = new Color('#ff9a1e')
  const tip = new Color('#e8380c')
  const c = new Color()
  for (let i = 0; i < p.count; i++) {
    const u = clamp(-p.getZ(i), 0, 1)
    if (u < 0.3) c.copy(hot).lerp(mid, u / 0.3)
    else c.copy(mid).lerp(tip, (u - 0.3) / 0.7)
    c.multiplyScalar(0.8 - u * 0.62)
    col.set([c.r, c.g, c.b], i * 3)
  }
  g.setAttribute('color', new BufferAttribute(col, 3))
  return g
}

function balloonGeo(): BufferGeometry {
  const b = new Batch()
  b.sphere(0.33, 0, 0, 0, '#ffffff', 1.18)
  b.cone(0.055, 0.08, 0, -0.42, 0, '#ffffff', 6, Math.PI)
  b.box(0.014, 2.6, 0.014, 0, -1.76, 0, '#e8e8e8')
  return b.build()
}

const SHIELD_VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
void main() {
  #ifdef USE_INSTANCING
    mat4 mm = modelMatrix * instanceMatrix;
  #else
    mat4 mm = modelMatrix;
  #endif
  vec4 wp = mm * vec4(position, 1.0);
  vN = normalize(mat3(mm) * normal);
  vV = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`
const SHIELD_FRAG = /* glsl */ `
uniform float time;
varying vec3 vN;
varying vec3 vV;
void main() {
  vec3 n = normalize(vN);
  float f = 1.0 - abs(dot(n, normalize(vV)));
  float rim = pow(f, 2.4);
  // Soap film: colours that slide over the skin.
  vec3 film = 0.5 + 0.5 * cos(6.2831 * (vec3(0.0, 0.33, 0.67) + n.y * 0.9 + n.x * 0.6 + time * 0.22));
  vec3 col = mix(vec3(0.72, 0.9, 1.0), film, 0.5);
  float a = 0.05 + rim * 0.8;
  float hl = pow(max(dot(n, normalize(vec3(0.35, 0.85, -0.3))), 0.0), 60.0) + 0.5 * pow(max(dot(n, normalize(vec3(-0.5, -0.3, -0.6))), 0.0), 90.0);
  col += hl;
  a += hl * 0.85;
  gl_FragColor = vec4(col, min(a, 0.96));
  #include <colorspace_fragment>
}`

function nameTag(name: string, tint: string): Texture {
  const [c, g] = canvas(256, 64)
  g.font = '900 34px "Arial Black", Impact, system-ui, sans-serif'
  const w = Math.min(244, g.measureText(name).width + 40)
  g.fillStyle = 'rgba(16,20,30,0.82)'
  g.strokeStyle = tint
  g.lineWidth = 5
  g.beginPath()
  g.roundRect(128 - w / 2, 8, w, 44, 22)
  g.fill()
  g.stroke()
  // The pointer under it.
  g.fillStyle = tint
  g.beginPath()
  g.moveTo(118, 52)
  g.lineTo(138, 52)
  g.lineTo(128, 63)
  g.closePath()
  g.fill()
  g.fillStyle = '#ffffff'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(name, 128, 31, 220)
  const t = toTexture(c)
  t.generateMipmaps = false
  return t
}

// ---------------------------------------------------------------- one kart on screen

/** How a kart goes over when it is hit: set by what hit it. */
export const TUMBLE = { spin: 0, flip: 1, launch: 2, roll: 3, whirl: 4, bonk: 5 } as const
/** A trick's flourish in the air: once round to the side it is steering, or a back flip with the wheel straight. */
const TRICK = { left: 0, right: 1, flip: 2 } as const
/** Seconds a flourish takes. */
const TRICK_TIME = 0.5
/** A kart turns head over heels about this height, its middle, not about the road under it. */
const FLIP_AXIS = 0.62

interface KV {
  char: CharId
  tilly: boolean
  root: Group
  tilt: Group
  body: Mesh
  bodyMat: MeshPhongMaterial
  driver: Mesh | null
  driverMat: MeshBasicMaterial | null
  art: CharArt | null
  scalePx: number
  frameKey: number
  face: Mesh | null
  faceId: FaceId | ''
  held: Mesh
  heldKey: string
  heldPop: number
  slick: Mesh
  tag: Sprite | null
  /** The name painted on the tag: if the kart's name stops being this (a person left, a CPU took over), the tag goes. */
  tagName: string
  px: number
  py: number
  pz: number
  pyaw: number
  cx: number
  cy: number
  cz: number
  cyaw: number
  driftVis: number
  spinFrom: number
  lastSpinT: number
  tumble: number
  tumbleAge: number
  tumbleDown: boolean
  hitHow: number
  hitAge: number
  pitch: number
  roll: number
  /** Squash (below 1) and stretch (above), on a spring. */
  sq: number
  sqV: number
  /** The nose lifting on a boost, radians, on a spring. */
  wheelie: number
  wheelieV: number
  wasGround: boolean
  wasBoost: boolean
  airVy: number
  wheelSpin: number
  /** A trick called and waiting for the kart to leave the ground: seconds it will still wait. */
  trickArm: number
  /** How far through a trick's flourish the kart is, 0..1 (1: none going on). */
  trickU: number
  /** Which flourish: one of TRICK. */
  trickKind: number
  /** A flourish was done in this flight: the landing squashes harder. */
  tricked: boolean
  /** Leftovers of each steady effect's rate, so a slow frame emits as much as a fast one. */
  acc: Float32Array
}

const g = newGroundSample()
const m4 = new Matrix4()
const v3 = new Vector3()
const v3b = new Vector3()
const sc = new Vector3()
const q4 = new Quaternion()
const eu = new Euler(0, 0, 0, 'YXZ')
const euX = new Euler(0, 0, 0, 'XYZ')
const colA = new Color()
const WHITE_C = new Color(1, 1, 1)
/** The same three the HUD shows. */
const BALLOON_TINTS = [new Color('#e02b2b'), new Color('#1f6fd6'), new Color('#ffd23a')]

const O_SMOKE: EmitOpts = { grow: 2.4, drag: 1.5, gravity: -0.6 }
const O_DUST: EmitOpts = { grow: 2.2, drag: 1.2, gravity: -0.3 }
const O_SPARK: EmitOpts = { gravity: 17, drag: 0.6 }
const O_FLAME: EmitOpts = { grow: -1.6, drag: 2 }
const O_DROP: EmitOpts = { gravity: 15 }
const O_CHUNK: EmitOpts = { gravity: 18 }
const O_FLOAT: EmitOpts = { gravity: -1.5, drag: 1 }
const O_STILL: EmitOpts = { drag: 2 }
const O_DRIP: EmitOpts = { gravity: 12 }
const WAX_TINTS = [0xfff2a8, 0xffd23a, 0xffffff, 0xff9a3a]

function rnd(): number {
  return Math.random() - 0.5
}

/** Up and down again over 0..1, and a soft start and stop over the same. */
function arc(a: number): number {
  return 4 * a * (1 - a)
}
function ease(a: number): number {
  return a * a * (3 - 2 * a)
}

function setFrameUv(geo: BufferGeometry, f: SpriteFrame, W: number, H: number, flip: boolean, at = 0): void {
  const uv = geo.getAttribute('uv') as BufferAttribute
  const u0 = f.x / W
  const u1 = (f.x + f.w) / W
  const v1 = 1 - f.y / H
  const v0 = 1 - (f.y + f.h) / H
  const l = flip ? u1 : u0
  const r = flip ? u0 : u1
  uv.setXY(at, l, v1)
  uv.setXY(at + 1, r, v1)
  uv.setXY(at + 2, l, v0)
  uv.setXY(at + 3, r, v0)
  uv.needsUpdate = true
}

export class KartViews {
  private scene: Scene
  private art: ArtSet
  private tex: Record<CharId, Texture>
  private particles: Particles
  private skids: SkidMarks
  private models: Record<string, BufferGeometry>
  private views: KV[] = []
  private course: Course | null = null
  private decals = paintDecals()
  private bodyGeo = new Map<CharId, BufferGeometry>()
  private wheelGeoK = wheelGeo(false)
  private wheelGeoT = wheelGeo(true)
  private steerGeo = steeringWheel()
  private shadowTex = shadowTexture()
  private shadowGeo = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
  private ballGeo = new SphereGeometry(1, 20, 14)
  private flameGeoK = flameGeo()
  private balloonGeoK = balloonGeo()
  private wheelMat = new MeshLambertMaterial({ vertexColors: true })
  private partMat = new MeshLambertMaterial({ vertexColors: true })
  private itemMat = new MeshPhongMaterial({ vertexColors: true, shininess: 70, specular: '#555555', emissive: '#3a4048' })
  private shadowMat = new MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  private shieldMat = new ShaderMaterial({ uniforms: { time: { value: 0 } }, vertexShader: SHIELD_VERT, fragmentShader: SHIELD_FRAG, transparent: true, depthWrite: false })
  private flameMat = new MeshBasicMaterial({ vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, fog: false })
  private balloonMat = new MeshPhongMaterial({ vertexColors: true, shininess: 90, specular: '#888888' })
  private wheels: InstPool
  private wheelsT: InstPool
  private steers: InstPool
  private shadows: InstPool
  private shields: InstPool
  private flames: InstPool
  private orbits: InstPool
  private balloons: InstPool
  /** How bright the world is (1 outside, less in a cave): flat cutouts follow it. */
  light = 1
  /** The colour of this country's dust. */
  dust = 0xc9b48a
  /** Snow on the ground here: the karts kick it up. */
  snow = false
  /** Per centre-line sample: 1 inside the wash tunnel, 2 in a cave. */
  roofKind = new Uint8Array(0)

  constructor(scene: Scene, art: ArtSet, tex: Record<CharId, Texture>, particles: Particles, skids: SkidMarks, models: Record<string, BufferGeometry>) {
    this.scene = scene
    this.art = art
    this.tex = tex
    this.particles = particles
    this.skids = skids
    this.models = models
    this.wheels = new InstPool(scene, this.wheelGeoK, this.wheelMat, 24, true)
    // Room for six of her: in a network game everyone may pick Tilly.
    this.wheelsT = new InstPool(scene, this.wheelGeoT, this.wheelMat, 24, true)
    this.steers = new InstPool(scene, this.steerGeo, this.partMat, 6)
    this.shadows = new InstPool(scene, this.shadowGeo, this.shadowMat, 8, false, 2)
    this.shields = new InstPool(scene, this.ballGeo, this.shieldMat, 8, false, 5)
    this.flames = new InstPool(scene, this.flameGeoK, this.flameMat, 28, false, 5)
    this.orbits = new InstPool(scene, models.suds, this.itemMat, 20)
    this.balloons = new InstPool(scene, this.balloonGeoK, this.balloonMat, 20, true)
  }

  setKarts(race: Race): void {
    this.clear()
    this.course = race.course
    let people = 0
    for (const k of race.karts) if (k.control !== 'cpu') people++
    for (const k of race.karts) this.views.push(this.make(k, people > 1))
    this.capture(race.karts)
    this.capture(race.karts)
  }

  private make(k: Kart, named: boolean): KV {
    const tilly = k.char === 'tilly'
    const root = new Group()
    const tilt = new Group()
    tilt.rotation.order = 'YXZ'
    root.add(tilt)
    let geo = this.bodyGeo.get(k.char)
    if (!geo) {
      geo = tilly ? tillyBody() : kartBody(k.char)
      this.bodyGeo.set(k.char, geo)
    }
    const bodyMat = new MeshPhongMaterial({ vertexColors: true, map: this.decals, shininess: 60, specular: '#3c3c3c' })
    const body = new Mesh(geo, bodyMat)
    tilt.add(body)
    this.scene.add(root)

    let driver: Mesh | null = null
    let driverMat: MeshBasicMaterial | null
    let face: Mesh | null = null
    const art = this.art[k.char]
    if (tilly) {
      // Her eyes are her windshield and her smile is her grille, straight off her sheet.
      driverMat = new MeshBasicMaterial({ map: this.tex.tilly })
      face = new Mesh(tillyFace(), driverMat)
      body.add(face)
    } else {
      driverMat = new MeshBasicMaterial({ map: this.tex[k.char], transparent: true, premultipliedAlpha: true, alphaTest: 0.08, side: DoubleSide })
      driver = new Mesh(new PlaneGeometry(1, 1), driverMat)
      driver.renderOrder = 3
      this.scene.add(driver)
    }

    // What it carries: on a kart it rides behind the engine, on Tilly in her bed.
    const held = new Mesh(this.models.token, this.itemMat)
    held.visible = false
    tilt.add(held)
    const slick = new Mesh(this.models.slickTrail, this.itemMat)
    slick.position.set(0, 0.03, -2.6)
    slick.visible = false
    root.add(slick)

    // A tag for each other person. On a guest's machine the CPU racers are 'remote' too: they are
    // told apart by carrying their character's own name, and get no tag.
    let tag: Sprite | null = null
    if (named && k.control === 'remote' && k.name && k.name !== SHORT_NAME[k.char]) {
      tag = new Sprite(new SpriteMaterial({ map: nameTag(k.name, ROSTER[k.char].tint), transparent: true, depthWrite: false, fog: false }))
      tag.renderOrder = 7
      this.scene.add(tag)
    }
    return {
      char: k.char,
      tilly,
      root,
      tilt,
      body,
      bodyMat,
      driver,
      driverMat,
      art: art ?? null,
      scalePx: art && !tilly ? DRIVER_HEIGHT[k.char] / art.bust.front.h : 0,
      frameKey: -1,
      face,
      faceId: '',
      held,
      heldKey: '',
      heldPop: 0,
      slick,
      tag,
      tagName: k.name,
      px: k.x,
      py: k.y,
      pz: k.z,
      pyaw: k.yaw,
      cx: k.x,
      cy: k.y,
      cz: k.z,
      cyaw: k.yaw,
      driftVis: 0,
      spinFrom: 0,
      lastSpinT: 0,
      tumble: 0,
      tumbleAge: 999,
      tumbleDown: true,
      hitHow: 0,
      hitAge: 999,
      pitch: 0,
      roll: 0,
      sq: 1,
      sqV: 0,
      wheelie: 0,
      wheelieV: 0,
      wasGround: true,
      wasBoost: false,
      airVy: 0,
      wheelSpin: 0,
      trickArm: 0,
      trickU: 1,
      trickKind: 0,
      tricked: false,
      acc: new Float32Array(10),
    }
  }

  /** Remember where every kart is after a simulation tick, so frames between ticks can blend. */
  capture(karts: Kart[]): void {
    for (let i = 0; i < karts.length && i < this.views.length; i++) {
      const k = karts[i]
      const v = this.views[i]
      // A kart moved a long way in one tick was put there (a rescue, a network jump): do not blend.
      const jump = Math.abs(k.x - v.cx) + Math.abs(k.z - v.cz) > 12
      v.px = jump ? k.x : v.cx
      v.py = jump ? k.y : v.cy
      v.pz = jump ? k.z : v.cz
      v.pyaw = jump ? k.yaw : v.cyaw
      v.cx = k.x
      v.cy = k.y
      v.cz = k.z
      v.cyaw = k.yaw
      if (!k.grounded) v.airVy = k.vy
      v.hitAge++
      v.tumbleAge++
      if (k.spinT > v.lastSpinT) {
        v.spinFrom = k.spinT
        v.tumble = v.hitAge < 30 ? v.hitHow : TUMBLE.spin
        v.tumbleAge = 0
        v.tumbleDown = false
      }
      v.lastSpinT = k.spinT
    }
  }

  /** What hit a kart, so it goes over the right way (one of TUMBLE). */
  hit(kart: number, how: number): void {
    const v = this.views[kart]
    if (!v) return
    v.hitHow = how
    v.hitAge = 0
    // The word can come a moment after the spin itself (a network game): change it while it is young.
    if (v.tumbleAge < 12) v.tumble = how
  }

  /**
   * A trick was called (the kart's FX.trick bit, which reaches every machine in a network game).
   * The flourish itself starts when the kart is off the ground: at once in a flight, at the lip if
   * the button came on the wedge.
   */
  trick(kart: number): void {
    const v = this.views[kart]
    if (v) v.trickArm = 0.75
  }

  /** The blended position of kart i, for the camera. */
  pose(i: number, alpha: number, out: { x: number; y: number; z: number; yaw: number }): void {
    const v = this.views[i]
    out.x = lerp(v.px, v.cx, alpha)
    out.y = lerp(v.py, v.cy, alpha)
    out.z = lerp(v.pz, v.cz, alpha)
    out.yaw = v.pyaw + angleDiff(v.pyaw, v.cyaw) * alpha
  }

  /** How many of a steady effect to emit this frame at `rate` a second. */
  private due(v: KV, slot: number, rate: number, dt: number): number {
    const a = v.acc[slot] + rate * dt
    const n = Math.floor(a)
    v.acc[slot] = a - n
    return n > 6 ? 6 : n
  }

  update(race: Race, alpha: number, camera: Camera, time: number, dt: number): void {
    const karts = race.karts
    const cam = camera.position
    const top = race.top
    this.shieldMat.uniforms.time.value = time
    this.wheels.begin()
    this.wheelsT.begin()
    this.steers.begin()
    this.shadows.begin()
    this.shields.begin()
    this.flames.begin()
    this.orbits.begin()
    this.balloons.begin()
    for (let i = 0; i < karts.length && i < this.views.length; i++) {
      const k = karts[i]
      const v = this.views[i]
      const x = lerp(v.px, v.cx, alpha)
      const y = lerp(v.py, v.cy, alpha)
      const z = lerp(v.pz, v.cz, alpha)
      const yaw = v.pyaw + angleDiff(v.pyaw, v.cyaw) * alpha
      // A kart that is safe after a hit blinks.
      const blink = k.safeT > 0 && k.spinT === 0 && k.rescueT === 0 && Math.floor(time * 14) % 2 === 0
      const shown = !k.out && !blink
      v.root.visible = shown
      if (v.driver) v.driver.visible = shown
      if (v.tag) v.tag.visible = !k.out
      if (k.out) {
        this.skids.lift(i * 2)
        this.skids.lift(i * 2 + 1)
        continue
      }
      const sp = Math.abs(k.speed)
      const speedFrac = clamp(sp / top, 0, 1.3)

      // ---- springs: the hop's stretch, the landing's squash, the boost's wheelie
      if (!k.grounded && v.wasGround) v.sqV += 1.7
      if (k.grounded && !v.wasGround) {
        v.sqV -= clamp(-v.airVy * 0.14, 0.7, 3.2) + (v.tricked ? 1.3 : 0)
        v.tricked = false
      }
      v.wasGround = k.grounded
      const boosting = k.boostT > 0
      if (boosting && !v.wasBoost) v.wheelieV -= 3.4
      v.wasBoost = boosting
      for (let left = Math.min(dt, 0.1); left > 0; left -= 1 / 120) {
        const h = Math.min(left, 1 / 120)
        v.sqV += (-(v.sq - 1) * 230 - v.sqV * 15) * h
        v.sq += v.sqV * h
        v.wheelieV += (-(v.wheelie - (boosting ? -0.055 : 0)) * 110 - v.wheelieV * 11) * h
        v.wheelie += v.wheelieV * h
      }
      v.sq = clamp(v.sq, 0.62, 1.32)
      v.wheelie = clamp(v.wheelie, -0.42, 0.12)

      // ---- going over when hit
      let spinYaw = 0
      let tPitch = 0
      let tRoll = 0
      let lift = 0
      if (k.spinT > 0 && v.spinFrom > 0) {
        const u = clamp(1 - (k.spinT - alpha) / v.spinFrom, 0, 1)
        const e = 1 - (1 - u) * (1 - u)
        let a = 1
        switch (v.tumble) {
          case TUMBLE.flip:
            a = Math.min(1, u / 0.8)
            lift = 1.5 * arc(a)
            tPitch = Math.PI * 2 * ease(a)
            spinYaw = e * 0.6 * (i % 2 ? 1 : -1) * (1 - a)
            break
          case TUMBLE.launch:
            a = Math.min(1, u / 0.85)
            lift = 2.8 * arc(a)
            tRoll = Math.PI * 4 * ease(a)
            spinYaw = Math.PI * 2 * e
            break
          case TUMBLE.roll:
            a = Math.min(1, u / 0.75)
            lift = 1.0 * arc(a)
            tRoll = (i % 2 ? 1 : -1) * Math.PI * 2 * ease(a)
            break
          case TUMBLE.whirl:
            spinYaw = Math.PI * 6 * u
            lift = 1.4 * Math.sin(Math.PI * u)
            tRoll = Math.sin(u * 22) * 0.16
            tPitch = Math.cos(u * 17) * 0.1
            break
          case TUMBLE.bonk:
            a = Math.min(1, u / 0.5)
            lift = 0.6 * arc(a)
            spinYaw = Math.PI * 2 * e
            tRoll = Math.sin(u * Math.PI * 3) * 0.16 * (1 - u)
            break
          default:
            spinYaw = e * Math.PI * 4
            tRoll = Math.sin(u * Math.PI * 4) * 0.11 * (1 - u)
        }
        if (a >= 1 && !v.tumbleDown) {
          v.tumbleDown = true
          if (v.tumble !== TUMBLE.spin && v.tumble !== TUMBLE.whirl) v.sqV -= 2.4
        }
      }

      // ---- a trick's flourish: once round, or head over heels, while it is in the air
      let fYaw = 0
      let fPitch = 0
      let fRoll = 0
      if (k.spinT > 0 || k.rescueT > 0) {
        // Hit in the middle of one: the tumble is the show now.
        v.trickArm = 0
        v.trickU = 1
      } else if (v.trickArm > 0) {
        if (!k.grounded) {
          v.trickArm = 0
          v.trickU = 0
          v.trickKind = k.steer > 0.25 ? TRICK.left : k.steer < -0.25 ? TRICK.right : TRICK.flip
          v.tricked = true
          v.sqV += 1.5
        } else v.trickArm -= dt
      }
      if (v.trickU < 1) {
        // Hurried to its end if the road comes up first.
        v.trickU = Math.min(1, v.trickU + (dt / TRICK_TIME) * (k.grounded ? 3 : 1))
        const u = v.trickU
        const e = ease(u)
        if (v.trickKind === TRICK.flip) fPitch = -Math.PI * 2 * e
        else {
          const dir = v.trickKind === TRICK.left ? 1 : -1
          fYaw = dir * Math.PI * 2 * e
          // Banked into the turn and nose up in the middle of it, like a board in a half-pipe.
          fRoll = -dir * Math.sin(Math.PI * u) * 0.42
          fPitch = -Math.sin(Math.PI * u) * 0.22
        }
        lift += 0.35 * arc(u)
      }

      // ---- where it stands and how it leans
      v.driftVis = lerp(v.driftVis, k.drift * 0.46, Math.min(1, dt * 9))
      const slippery = k.grounded && (k.surface === 'ice' || k.surface === 'oil') && sp > 4
      const wobble = slippery ? Math.sin(time * 9.5 + i * 2) * 0.09 + Math.sin(time * 23 + i) * 0.03 : 0
      const visYaw = yaw + v.driftVis + spinYaw + wobble + fYaw
      const dx = v.cx - v.px
      const dz = v.cz - v.pz
      const run = Math.hypot(dx, dz)
      const wantPitch = run > 0.05 ? -Math.atan2(v.cy - v.py, run) : 0
      v.pitch = lerp(v.pitch, clamp(wantPitch, -0.6, 0.6), Math.min(1, dt * 10))
      // Into the bend, and well over in a drift.
      const lean = -(k.steer * 0.085 * speedFrac + k.drift * 0.14) + (slippery ? Math.sin(time * 13 + i) * 0.05 : 0)
      v.roll = lerp(v.roll, lean, Math.min(1, dt * 8))
      const pitch = v.pitch + v.wheelie + tPitch + fPitch
      const roll = v.roll + tRoll + fRoll
      const shiver = boosting ? Math.sin(time * 60) * 0.012 : Math.sin(time * 38 + i) * 0.006 * (0.3 + speedFrac)
      const hover = k.rescueT > 0 ? Math.sin(time * 5) * 0.12 : 0
      v.root.position.set(x, y + lift + hover, z)
      v.root.rotation.y = visYaw
      // The wheelie turns about the back axle, not the middle of the kart.
      // A flip turns about the kart's middle, so the tilt's own origin (on the road) swings round it.
      const flipping = v.trickU < 1 && v.trickKind === TRICK.flip
      v.tilt.position.y = shiver + Math.sin(-v.wheelie) * 0.98 + (flipping ? FLIP_AXIS * (1 - Math.cos(fPitch)) : 0)
      v.tilt.position.z = flipping ? -FLIP_AXIS * Math.sin(fPitch) : 0
      v.tilt.rotation.set(pitch, 0, roll)
      const sq = v.sq
      const wide = 1 / Math.sqrt(sq)
      v.body.scale.set(wide, sq, wide)
      v.body.position.y = (1 - sq) * 0.28
      v.root.updateMatrixWorld(true)
      const tw = v.tilt.matrixWorld

      // ---- wheels, steering wheel
      v.wheelSpin += (k.speed / 0.38) * dt
      // Hot Wax gilds it, mud dulls it.
      const wax = k.waxT > 0
      const waxPulse = 0.5 + 0.5 * Math.sin(time * 9 + i)
      if (wax) {
        v.bodyMat.color.setRGB(1.15, 0.92 + waxPulse * 0.08, 0.42)
        v.bodyMat.emissive.setRGB(0.3 + waxPulse * 0.22, 0.17 + waxPulse * 0.14, 0.0)
        colA.setRGB(1.5, 1.15, 0.45)
      } else {
        v.bodyMat.emissive.setRGB(0, 0, 0)
        if (k.mudT > 0) {
          v.bodyMat.color.set('#9a7650')
          colA.set('#8a6a48')
        } else {
          v.bodyMat.color.setRGB(1, 1, 1)
          colA.copy(WHITE_C)
        }
      }
      if (shown) {
        const spots = v.tilly ? TILLY_WHEELS : KART_WHEELS
        const pool = v.tilly ? this.wheelsT : this.wheels
        const splay = 1 + (wide - 1) * 0.6
        for (let w = 0; w < 4; w++) {
          const s = spots[w]
          eu.set(v.wheelSpin, w < 2 ? k.steer * 0.42 : 0, 0)
          m4.compose(v3.set(s[0] * splay, s[1], s[2]), q4.setFromEuler(eu), sc.set(s[3], s[4], s[4]))
          m4.premultiply(tw)
          pool.put(m4, colA)
        }
        if (!v.tilly) {
          euX.set(0.719, 0, -k.steer * 1.5)
          m4.compose(v3.set(0, 0.965, 0.2), q4.setFromEuler(euX), sc.set(1, 1, 1))
          m4.premultiply(tw)
          this.steers.put(m4)
        }
      }

      // ---- the shadow: on the ground under it, smaller the higher it flies
      const course = this.course
      let groundY = y
      let groundPitch = v.pitch
      let hole = false
      if (course) {
        course.sample(x, z, k.idx, g)
        hole = g.hole
        const along = Math.sin(visYaw) * g.tx + Math.cos(visYaw) * g.tz
        if (!k.grounded || lift > 0) {
          groundY = Math.min(g.y, y)
          groundPitch = -Math.atan(g.slope * along)
        }
      }
      if (shown && !hole && k.rescueT === 0) {
        const upBy = Math.max(0, y + lift - groundY)
        const sh = 1 / (1 + upBy * 0.2)
        eu.set(groundPitch, visYaw, 0)
        m4.compose(v3.set(x, groundY + 0.05, z), q4.setFromEuler(eu), sc.set((v.tilly ? 3.3 : 3.1) * sh, 1, (v.tilly ? 5.2 : 5.0) * sh))
        this.shadows.put(m4)
      }

      // ---- what it has: a shield, circling suds, a slick on a line, balloons, the thing on the rack
      if (shown && (k.shield || k.rescueT > 0)) {
        const r = k.rescueT > 0 ? 2.5 : 2.05 + Math.sin(time * 5) * 0.05
        m4.compose(v3.set(x, y + lift + hover + 1.0, z), q4.identity(), sc.set(r, r * 0.96, r))
        this.shields.put(m4)
      }
      for (let o = 0; o < k.orbit; o++) {
        const a = time * 4.2 + (o * Math.PI * 2) / 3
        eu.set(time * 5 + o, a, 0)
        m4.compose(v3.set(x + Math.sin(a) * TUNING.orbitRadius, y + 0.75 + Math.sin(time * 6 + o * 2) * 0.1, z + Math.cos(a) * TUNING.orbitRadius), q4.setFromEuler(eu), sc.set(0.86, 0.86, 0.86))
        this.orbits.put(m4)
        if (Math.random() < dt * 14) this.particles.emit('foam', x + Math.sin(a) * TUNING.orbitRadius, y + 0.7, z + Math.cos(a) * TUNING.orbitRadius, rnd(), 0.4, rnd(), 0.4, 0.4, 0xffffff, O_STILL)
      }
      v.slick.visible = k.trailing
      for (let bI = 0; bI < k.balloons; bI++) {
        v3.set((bI - 1) * 0.5 + Math.sin(time * 2 + bI) * 0.08, (v.tilly ? 4.0 : 3.75) + Math.sin(time * 2.6 + bI * 2) * 0.1 + (bI === 1 ? 0.26 : 0), -1.0).applyMatrix4(v.root.matrixWorld)
        eu.set(Math.sin(time * 1.7 + bI) * 0.08, visYaw, (bI - 1) * -0.16 + Math.sin(time * 2.2 + bI) * 0.05)
        m4.compose(v3, q4.setFromEuler(eu), sc.set(1, 1, 1))
        if (shown) this.balloons.put(m4, BALLOON_TINTS[bI % 3])
      }
      this.hold(v, k, time, dt)

      // ---- flames from the pipes on a boost
      const pipes = v.tilly ? TILLY_PIPES : KART_PIPES
      if (boosting && shown) {
        const power = clamp(k.boostT / 30, 0.45, 1)
        for (let pi = 0; pi < pipes.length; pi++) {
          const p = pipes[pi]
          for (let layer = 0; layer < 2; layer++) {
            const wdt = (layer ? 0.2 : 0.36) * (v.tilly ? 1.2 : 1)
            const len = (layer ? 0.7 : 1.25) * power * (0.75 + Math.random() * 0.5)
            eu.set(v.tilly ? 0 : 0.16, 0, 0)
            m4.compose(v3.set(p[0], p[1], p[2]), q4.setFromEuler(eu), sc.set(wdt, wdt, len))
            m4.premultiply(tw)
            this.flames.put(m4)
          }
        }
      }

      // ---- the driver
      const face = kartFace(k)
      if (v.face && v.art?.parts && v.faceId !== face) {
        v.faceId = face
        setFrameUv(v.face.geometry, v.art.parts.windshield[face], v.art.width, v.art.height, false, 0)
        setFrameUv(v.face.geometry, v.art.parts.grille[face], v.art.width, v.art.height, false, 4)
      }
      const l = this.light
      if (v.driver && v.art && v.driverMat) {
        // Which side of the driver the camera sees: 0 is face on, PI is from behind.
        const toCam = Math.atan2(cam.x - x, cam.z - z)
        const rel = angleDiff(visYaw, toCam)
        const a = Math.abs(rel)
        let view: ViewId
        if (a < 0.4) view = 'front'
        else if (a < 1.18) view = v.art.bust.front34 ? 'front34' : a < 0.8 ? 'front' : 'side'
        else if (a < 1.96) view = 'side'
        else if (a < 2.75) view = v.art.bust.back34 ? 'back34' : a < 2.3 ? 'side' : 'back'
        else view = 'back'
        // The sheets face screen-right; a camera on the kart's left sees it facing screen-left.
        const flip = rel > 0 && view !== 'front' && view !== 'back'
        const f = v.art.bust[view] ?? v.art.bust.back
        const key = (view === 'front' ? 0 : view === 'front34' ? 2 : view === 'side' ? 4 : view === 'back34' ? 6 : 8) + (flip ? 1 : 0)
        if (key !== v.frameKey) {
          v.frameKey = key
          setFrameUv(v.driver.geometry, f, v.art.width, v.art.height, flip)
        }
        // A flat cutout cannot really lean: seen end on a lean is a turn of the picture, seen
        // side on it is the picture getting shorter.
        const cb = Math.cos(rel)
        const sb = Math.sin(rel)
        const turn = roll * cb + pitch * sb
        const tall = cb * cb * Math.cos(pitch) + sb * sb * Math.cos(roll)
        const bob = Math.sin(time * 11 + i * 1.7) * 0.014 * speedFrac + (v.char === 'bubbles' ? 0.12 + Math.sin(time * 3 + i) * 0.04 : 0)
        const w = f.w * v.scalePx * (1 + (wide - 1) * 0.5)
        const h = f.h * v.scalePx * tall * (0.5 + sq * 0.5)
        // The seat, in the world, with the body's lean.
        v3.set(0, SEAT.y + bob, SEAT.z).applyMatrix4(tw)
        const ax = ((flip ? f.w - f.ax : f.ax) / f.w - 0.5) * w
        const ay = (0.5 - f.ay / f.h) * h
        const ct = Math.cos(turn)
        const st = Math.sin(turn)
        // The anchor's place on the turned picture, measured from its middle.
        const ox = ax * ct - ay * st
        const oy = ax * st + ay * ct
        const ry = toCam
        v.driver.scale.set(w, h, 1)
        v.driver.rotation.set(0, ry, turn)
        v.driver.position.set(v3.x - Math.cos(ry) * ox, v3.y - oy, v3.z + Math.sin(ry) * ox)
        if (wax) v.driverMat.color.setRGB(1.0, 0.9 + waxPulse * 0.1, 0.62 + waxPulse * 0.2)
        else if (k.mudT > 0) v.driverMat.color.setRGB(0.72 * l, 0.6 * l, 0.48 * l)
        else v.driverMat.color.setRGB(l, l, l)
      } else if (v.driverMat) {
        v.driverMat.color.setRGB(l, l, l)
      }

      if (v.tag) {
        const d = Math.hypot(cam.x - x, cam.y - y, cam.z - z)
        const s = clamp(d * 0.16, 2.2, 12)
        v.tag.position.set(x, y + lift + (v.tilly ? 2.7 : 2.6) + s * 0.16, z)
        v.tag.scale.set(s, s * 0.25, 1)
        v.tag.visible = d < 160 && k.name === v.tagName
      }

      // ---- what it throws up
      const near = (cam.x - x) * (cam.x - x) + (cam.z - z) * (cam.z - z) < 110 * 110
      if (near && k.rescueT === 0) this.trails(v, k, i, race, x, y, z, yaw, visYaw, dt)
      else {
        this.skids.lift(i * 2)
        this.skids.lift(i * 2 + 1)
      }
    }
    this.wheels.end()
    this.wheelsT.end()
    this.steers.end()
    this.shadows.end()
    this.shields.end()
    this.flames.end()
    this.orbits.end()
    this.balloons.end()
    this.skids.update(dt)
  }

  /** The item on the rack: which model, and a little life in it. */
  private hold(v: KV, k: Kart, time: number, dt: number): void {
    let key = ''
    if (k.rouletteT > 0) key = 'token'
    else if (k.item && !k.trailing && k.orbit === 0) {
      if (k.item === 'shine3') key = k.itemN >= 3 ? 'shine3' : k.itemN === 2 ? 'shine2' : 'shine'
      else if (k.item === 'slick') key = 'soap'
      else if (k.item === 'seeker') key = 'sponge'
      else if (k.item === 'suds3') key = k.itemN > 0 ? 'suds3' : ''
      else key = k.item
    }
    if (key !== v.heldKey) {
      v.heldKey = key
      v.heldPop = 0
      if (key && this.models[key]) v.held.geometry = this.models[key]
    }
    v.held.visible = !!key && !!this.models[key]
    if (!v.held.visible) return
    v.heldPop = Math.min(1, v.heldPop + dt * 5)
    // Pops up a little past its size and settles.
    const p = v.heldPop
    const pop = 1 + 2.2 * Math.pow(p - 1, 3) + 1.2 * Math.pow(p - 1, 2)
    const spinning = key === 'token'
    // Big, and (on a kart) hung out behind the bumper, where the chase camera sees it against the
    // road and not against the engine: what a kart holds has to read at a glance on a phone.
    const s = (v.tilly ? 1.0 : 0.9) * Math.max(0.05, pop)
    v.held.scale.setScalar(s)
    if (v.tilly) v.held.position.set(0, 1.56 + Math.sin(time * 3.1) * 0.03, -1.04)
    else v.held.position.set(0, 0.76 + Math.sin(time * 3.1) * 0.05, -2.28)
    v.held.rotation.set(0, spinning ? time * 14 : key === 'sponge' ? Math.PI + Math.sin(time * 5) * 0.3 : time * 1.6, key === 'sponge' ? Math.sin(time * 16) * 0.08 : 0)
  }

  /** The steady effects: what a kart throws up while it drifts, boosts or leaves the road. */
  private trails(v: KV, k: Kart, i: number, race: Race, x: number, y: number, z: number, yaw: number, visYaw: number, dt: number): void {
    const P = this.particles
    const fx = Math.sin(yaw)
    const fz = Math.cos(yaw)
    const sp = Math.abs(k.speed)
    // The way it is really moving, which in a drift is not the way it points.
    const vx = fx * k.speed + fz * k.slip
    const vz = fz * k.speed - fx * k.slip
    const vl = Math.hypot(vx, vz) || 1
    const spots = v.tilly ? TILLY_WHEELS : KART_WHEELS
    const sy = Math.sin(visYaw)
    const cy = Math.cos(visYaw)
    const wash = k.idx >= 0 && k.idx < this.roofKind.length && this.roofKind[k.idx] === 1
    const rough = k.surface === 'offroad' || k.surface === 'shoulder' || k.surface === 'mud'
    const drifting = k.drift !== 0 && k.grounded
    const sliding = k.grounded && k.spinT > 0 && sp > 3
    const revving = race.phase === 'countdown' && k.accelT > 0
    for (let w = 0; w < 2; w++) {
      // The rear wheels' contact patches, in the world.
      const s = spots[2 + w]
      const wx = x + cy * s[0] + sy * s[2]
      const wz = z - sy * s[0] + cy * s[2]
      const slot = i * 2 + w
      if ((drifting || sliding) && k.surface !== 'ice') {
        this.skids.mark(slot, wx, y + 0.035, wz, vx / vl, vz / vl, s[3] * 0.42, rough ? 0.2 : 0.03, rough ? 0.3 : 0.5)
      } else this.skids.lift(slot)

      if (drifting) {
        for (let n = this.due(v, w, 20, dt); n > 0; n--) P.emit('smoke', wx + rnd() * 0.3, y + 0.2, wz + rnd() * 0.3, vx * 0.12 + rnd(), 0.7 + Math.random() * 0.6, vz * 0.12 + rnd(), 0.5, 0.55, this.snow ? 0xffffff : 0xe2e2e2, O_SMOKE)
        if (k.driftLevel > 0) {
          const gold = k.driftLevel > 1
          // Out from under the tyre and away from the turn, in an arc.
          const ox = cy * -k.drift
          const oz = -sy * -k.drift
          for (let n = this.due(v, 2 + w, gold ? 80 : 55, dt); n > 0; n--) {
            const hot = Math.random() < 0.25
            P.emit('spark', wx, y + 0.12, wz, vx * 0.35 + ox * (2 + Math.random() * 4) - fx * 3 + rnd() * 3, 2.5 + Math.random() * (gold ? 6 : 4.5), vz * 0.35 + oz * (2 + Math.random() * 4) - fz * 3 + rnd() * 3, 0.26 + Math.random() * 0.2, gold ? 0.2 : 0.16, hot ? 0xffffff : gold ? (Math.random() < 0.5 ? 0xffb52e : 0xffe066) : Math.random() < 0.5 ? 0x4aa8ff : 0x8fd2ff, O_SPARK)
          }
        }
      } else if (sliding || revving) {
        for (let n = this.due(v, w, revving ? 16 : 26, dt); n > 0; n--) P.emit('smoke', wx + rnd() * 0.4, y + 0.2, wz + rnd() * 0.4, rnd() * 2 - fx * (revving ? 2 : 0), 0.8, rnd() * 2 - fz * (revving ? 2 : 0), 0.5, 0.6, 0xdedede, O_SMOKE)
      }

      if (k.grounded && sp > 6) {
        if (wash) {
          // Through the wash: water off the tyres.
          for (let n = this.due(v, 4 + w, 44, dt); n > 0; n--) {
            if (n % 4 === 0) P.emit('smoke', wx + rnd() * 0.4, y + 0.3, wz + rnd() * 0.4, vx * 0.55 + rnd(), 1.2, vz * 0.55 + rnd(), 0.5, 0.7, 0xbfe3ff, O_DUST)
            else P.emit('drop', wx, y + 0.2, wz, vx * 0.8 + rnd() * 4, 2.5 + Math.random() * 4.5, vz * 0.8 + rnd() * 4, 0.5, 0.24 + Math.random() * 0.18, Math.random() < 0.5 ? 0x6fc4ff : 0xffffff, O_DROP)
          }
        } else if (rough) {
          const mud = k.surface === 'mud'
          for (let n = this.due(v, 4 + w, this.snow || mud ? 26 : 20, dt); n > 0; n--) {
            if (this.snow) {
              if (Math.random() < 0.5) P.emit('chunk', wx, y + 0.15, wz, vx * 0.2 + rnd() * 4, 2 + Math.random() * 4, vz * 0.2 + rnd() * 4, 0.6, 0.12 + Math.random() * 0.12, 0xffffff, O_CHUNK)
              else P.emit('smoke', wx + rnd() * 0.5, y + 0.25, wz + rnd() * 0.5, vx * 0.1 + rnd() * 2, 1 + Math.random(), vz * 0.1 + rnd() * 2, 0.6, 0.8, 0xffffff, O_DUST)
            } else if (mud) P.emit('chunk', wx, y + 0.15, wz, vx * 0.2 + rnd() * 4, 2 + Math.random() * 4.5, vz * 0.2 + rnd() * 4, 0.6, 0.14 + Math.random() * 0.14, 0x5a3a22, O_CHUNK)
            else P.emit('smoke', wx + rnd() * 0.5, y + 0.25, wz + rnd() * 0.5, vx * 0.1 + rnd() * 2, 0.8 + Math.random(), vz * 0.1 + rnd() * 2, 0.7 + Math.random() * 0.3, 0.75, this.dust, O_DUST)
          }
        } else if (this.snow && sp > 12) {
          for (let n = this.due(v, 4 + w, 9, dt); n > 0; n--) P.emit('smoke', wx, y + 0.15, wz, vx * 0.15 + rnd(), 0.7, vz * 0.15 + rnd(), 0.4, 0.4, 0xffffff, O_DUST)
        }
      }
    }

    const pipes = v.tilly ? TILLY_PIPES : KART_PIPES
    if (k.boostT > 0) {
      for (let n = this.due(v, 6, 46, dt); n > 0; n--) {
        const p = pipes[n % pipes.length]
        v3b.set(p[0], p[1], p[2] - 0.3).applyMatrix4(v.tilt.matrixWorld)
        P.emit('flame', v3b.x, v3b.y, v3b.z, vx * 0.6 - fx * 4 + rnd() * 1.5, 0.4 + rnd() * 1.2, vz * 0.6 - fz * 4 + rnd() * 1.5, 0.14 + Math.random() * 0.1, 0.36, Math.random() < 0.5 ? 0xff7a1a : 0xffc23a, O_FLAME)
      }
      // Lines of speed streaming past.
      for (let n = this.due(v, 7, 55, dt); n > 0; n--) {
        const side = (Math.random() < 0.5 ? 1 : -1) * (1.5 + Math.random() * 2.2)
        const ahead = -3 + Math.random() * 9
        P.emit('streak', x + fx * ahead + fz * side, y + 0.3 + Math.random() * 2.4, z + fz * ahead - fx * side, vx * 0.8, 0, vz * 0.8, 0.16, 0.15, 0xffffff)
      }
    } else if (k.input.accel > 0.5 && sp < 9 && race.phase !== 'intro') {
      // Pulling away: a few puffs from the pipes.
      for (let n = this.due(v, 6, 9, dt); n > 0; n--) {
        const p = pipes[n % pipes.length]
        v3b.set(p[0], p[1], p[2] - 0.1).applyMatrix4(v.tilt.matrixWorld)
        P.emit('smoke', v3b.x, v3b.y, v3b.z, -fx * 1.5 + rnd(), 0.8, -fz * 1.5 + rnd(), 0.5, 0.3, 0xcfcfcf, O_SMOKE)
      }
    }

    // In another kart's wake: the air comes back at you in lines.
    if (k.draftT > 12 && k.boostT === 0) {
      const pull = clamp(k.draftT / TUNING.draftNeedT, 0.2, 1)
      for (let n = this.due(v, 8, 60 * pull, dt); n > 0; n--) {
        const side = (Math.random() < 0.5 ? 1 : -1) * (0.7 + Math.random() * 1.0)
        const ahead = 2 + Math.random() * 7
        P.emit('streak', x + fx * ahead + fz * side, y + 0.35 + Math.random() * 1.6, z + fz * ahead - fx * side, vx * 0.7, 0, vz * 0.7, 0.2, 0.13, 0xdff1ff)
      }
    }
    if (wash && sp > 3) {
      for (let n = this.due(v, 9, 30, dt); n > 0; n--) P.emit('bubble', x + rnd() * 5, y + Math.random() * 3.5, z + rnd() * 5, rnd() * 2, 0.5 + Math.random() * 2, rnd() * 2, 0.9, 0.3 + Math.random() * 0.5, 0xffffff, O_FLOAT)
    }
    if (k.waxT > 0) {
      if (Math.random() < dt * 30) P.emit('glint', x + rnd() * 2.6, y + 0.3 + Math.random() * 2, z + rnd() * 2.6, vx * 0.8, 0.4, vz * 0.8, 0.32, 0.5 + Math.random() * 0.5, WAX_TINTS[Math.floor(Math.random() * 4)])
      if (Math.random() < dt * 16) P.emit('star', x - fx * 1.6 + rnd() * 1.4, y + 0.5 + Math.random() * 1.2, z - fz * 1.6 + rnd() * 1.4, rnd() * 2, 1.4, rnd() * 2, 0.6, 0.34, Math.random() < 0.5 ? 0xffd23a : 0xfff2a8)
    }
    if (k.mudT > 0 && Math.random() < dt * 12) P.emit('splat', x + rnd() * 1.4, y + 1.2, z + rnd() * 1.4, rnd() * 2, 1, rnd() * 2, 0.5, 0.4, 0x5a3a22, O_DRIP)
    if (k.grounded && k.surface === 'ice' && sp > 8 && Math.random() < dt * 14) P.emit('glint', x + rnd() * 1.6, y + 0.15, z + rnd() * 1.6, 0, 0.3, 0, 0.3, 0.3, 0xdff6ff)
    if (k.shield && Math.random() < dt * 5) P.emit('bubble', x + rnd() * 3, y + 0.4 + Math.random() * 2, z + rnd() * 3, rnd(), 0.8, rnd(), 0.7, 0.22, 0xffffff, O_FLOAT)
  }

  clear(): void {
    for (const v of this.views) {
      this.scene.remove(v.root)
      v.bodyMat.dispose()
      if (v.driver) {
        this.scene.remove(v.driver)
        v.driver.geometry.dispose()
      }
      v.driverMat?.dispose()
      v.face?.geometry.dispose()
      if (v.tag) {
        this.scene.remove(v.tag)
        v.tag.material.map?.dispose()
        v.tag.material.dispose()
      }
    }
    this.views = []
    this.skids.clear()
  }

  dispose(): void {
    this.clear()
    for (const p of [this.wheels, this.wheelsT, this.steers, this.shadows, this.shields, this.flames, this.orbits, this.balloons]) p.dispose()
    for (const geo of this.bodyGeo.values()) geo.dispose()
    for (const d of [this.decals, this.wheelGeoK, this.wheelGeoT, this.steerGeo, this.shadowTex, this.shadowGeo, this.ballGeo, this.flameGeoK, this.balloonGeoK, this.wheelMat, this.partMat, this.itemMat, this.shadowMat, this.shieldMat, this.flameMat, this.balloonMat]) d.dispose()
  }
}
