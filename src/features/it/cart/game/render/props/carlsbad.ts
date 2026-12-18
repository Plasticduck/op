import { BufferAttribute, BufferGeometry, Euler, Matrix4, Quaternion, Vector3 } from 'three'
import type { Batch } from '../batch'
import { cap, CROWD, door, FOOT, footed, frustum, gable, pennant, person, pick, plane, sbox, SKIN, tone, tube, vehicle, walls, windows, wire } from '../propkit'
import type { PropBuilder, PropCtx } from '../propkit'

// The Carlsbad track's own landmarks and buildings: the cavern's natural entrance with the bat
// flight, the amphitheatre that watches it, the old concrete flume over the Pecos, a potash mine,
// the reef's cliffs, what stands inside the cave, and the plants of the Chihuahuan Desert.
// A track places one as 'carlsbad.<name>' (see ../propkit.ts for what a builder is handed).

/** Reef limestone at dusk, band by band. */
const LIME = ['#cdb696', '#b99f80', '#d8c3a2', '#a98f74'] as const
const CONCRETE = '#b5ad9c'
const STEEL = '#7f8791'
const DARK = '#3a3f4a'
const PARK_BROWN = '#5a3a24'
const PARK_CREAM = '#f1e3c0'
/** A string of lights: mostly warm white, one in three a colour. */
const BULBS = ['#ffe9b0', '#ffe9b0', '#ff6b5a', '#ffe9b0', '#ffe9b0', '#6be08a', '#ffe9b0', '#ffe9b0', '#6bb8ff', '#ffd166'] as const
const UP = -Math.PI / 2

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t

const M4 = new Matrix4()
const QT = new Quaternion()
const PS = new Vector3()
const SC = new Vector3()
const EU = new Euler()

/** How many shapes of rock bed there are. */
const ROCKS = 6
const ROCK: (BufferGeometry | undefined)[] = []
/** The shadowed seam between two beds. */
const SEAM = '#4b3f46'

/** A repeatable number 0..1 for building the shared rock shapes (a prop's own come from c.r). */
function hash(k: number): number {
  const v = Math.sin(k * 127.1 + 311.7) * 43758.5453
  return v - Math.floor(v)
}

/**
 * One of the shapes a bed of rock is cut to: a prism one unit tall and about one across with
 * seven to nine uneven sides, battered, every face flat. `under` gives it an underside, for a
 * bed that overhangs. Built once and shared. 21 to 27 triangles, 28 to 36 with an underside.
 */
function rockGeo(kind: number, under: boolean): BufferGeometry {
  const v = ((kind % ROCKS) + ROCKS) % ROCKS
  const key = v * 2 + (under ? 1 : 0)
  const have = ROCK[key]
  if (have) return have
  const n = 7 + (v % 3)
  const foot: [number, number][] = []
  const head: [number, number][] = []
  for (let i = 0; i < n; i++) {
    const a = ((i + (hash(v * 31 + i) - 0.5) * 0.55) / n) * Math.PI * 2
    const rb = 0.5 * (0.82 + 0.34 * hash(v * 57 + i * 3 + 1))
    const rt = rb * (0.84 + 0.12 * hash(v * 91 + i * 5 + 2))
    const at = a + (hash(v * 13 + i * 7 + 3) - 0.5) * 0.12
    foot.push([Math.cos(a) * rb, Math.sin(a) * rb])
    head.push([Math.cos(at) * rt, Math.sin(at) * rt])
  }
  const pos: number[] = []
  const nor: number[] = []
  const uv: number[] = []
  // A triangle with a flat normal, wound so that it faces the way (ox, oy, oz) points.
  const tri = (p: number[], q: number[], r: number[], ox: number, oy: number, oz: number): void => {
    let nx = (q[1] - p[1]) * (r[2] - p[2]) - (q[2] - p[2]) * (r[1] - p[1])
    let ny = (q[2] - p[2]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[2] - p[2])
    let nz = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    const flip = nx * ox + ny * oy + nz * oz < 0
    const len = (Math.hypot(nx, ny, nz) || 1) * (flip ? -1 : 1)
    nx /= len
    ny /= len
    nz /= len
    for (const s of flip ? [p, r, q] : [p, q, r]) {
      pos.push(s[0], s[1], s[2])
      nor.push(nx, ny, nz)
      uv.push(0.5, s[1] + 0.5)
    }
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    const b0 = [foot[i][0], -0.5, foot[i][1]]
    const b1 = [foot[j][0], -0.5, foot[j][1]]
    const t0 = [head[i][0], 0.5, head[i][1]]
    const t1 = [head[j][0], 0.5, head[j][1]]
    const ox = b0[0] + b1[0]
    const oz = b0[2] + b1[2]
    tri(b0, b1, t1, ox, 0, oz)
    tri(b0, t1, t0, ox, 0, oz)
    tri([0, 0.5, 0], t0, t1, 0, 1, 0)
    if (under) tri([0, -0.5, 0], b0, b1, 0, -1, 0)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3))
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  ROCK[key] = g
  return g
}

/** One bed of rock, w by d at its foot and h thick, centred at (x, y, z), turned by ry. `kind` picks its outline (see rockGeo). */
function bed(b: Batch, w: number, h: number, d: number, x: number, y: number, z: number, tint: string, ry: number, shade = 0.2, kind = 0, under = false): void {
  b.add(rockGeo(kind, under), M4.compose(PS.set(x, y, z), QT.setFromEuler(EU.set(0, ry, 0)), SC.set(w, h, d)), tint, shade)
}

/**
 * A buttress of the reef: pale limestone in beds of uneven thickness, the hard ones standing
 * proud and the soft ones weathered back, a shadowed seam between each, from under the ground
 * to `h`, drawing in as it climbs. One outline for the whole buttress, so it reads as one rock.
 * `w` is along the prop's x, `d` along z; `thick` is about how thick a bed is. `wash` is lamp
 * light up its foot. About 50 triangles a bed.
 */
function strata(c: PropCtx, x: number, z: number, w: number, d: number, h: number, k: number, lit = 1, turn = c.r(k + 77) * 1.05, wash = 0, thick = 5.4): void {
  const n = Math.max(2, Math.round(h / Math.min(thick, Math.max(3.4, h / 4))))
  const kind = Math.floor(c.r(k + 79) * ROCKS)
  const lean = (c.r(k + 78) - 0.5) * 0.1
  let total = 0
  for (let i = 0; i < n; i++) total += 0.7 + c.r(k + i * 4 + 61) * 0.7
  let y = 0
  for (let i = 0; i < n; i++) {
    const each = (h * (0.7 + c.r(k + i * 4 + 61) * 0.7)) / total
    const gap = i === n - 1 ? 0 : Math.min(0.45, each * 0.1)
    const y0 = i === 0 ? -FOOT : y
    const y1 = y + each - gap
    y += each
    const t = i / Math.max(1, n - 1)
    const draw = 1 - 0.27 * t + (c.r(k + i * 4) - 0.5) * 0.07 + (i % 2 ? -0.045 : 0.025)
    const bx = x + lean * w * t + (c.r(k + i * 4 + 1) - 0.5) * w * 0.04
    const bz = z + (c.r(k + i * 4 + 2) - 0.5) * d * 0.04
    const ry = turn + (c.r(k + i * 4 + 3) - 0.5) * 0.12
    bed(c.b, w * draw, y1 - y0, d * draw, bx, (y0 + y1) / 2, bz, tone(LIME[(i * 3 + k) % LIME.length], lit), ry, i === 0 ? 0.3 : 0.16, kind)
    // Lamps at its foot: their light up the lowest beds, brightest at the ground and gone into
    // the dusk by the third, as a skin that glows.
    if (wash > 0 && i < WASH.length) {
      const yb = i === 0 ? 0.05 : y0
      bed(c.glow, w * draw * 1.012, y1 - yb, d * draw * 1.012, bx, (y1 + yb) / 2, bz, WASH[i][0], ry, -wash * WASH[i][1], kind)
    }
    if (i < n - 1) bed(c.b, w * draw * 0.86, gap + 0.3, d * draw * 0.86, bx, y1 + gap / 2, bz, SEAM, ry, 0, kind)
  }
}

/** Lamp light up a cliff, bed by bed from the ground: the colour at the bed's top, and how much brighter its foot is. */
const WASH: [string, number][] = [
  ['#8c684a', 0.8],
  ['#6c5650', 0.3],
  ['#5f5360', 0.14],
]

// ------------------------------------------------------------------ the natural entrance

/** One bat: two small dark triangles side by side, wings up. 2 triangles. */
function bat(b: Batch, x: number, y: number, z: number, ry: number, size: number, tint: string): void {
  const c = Math.cos(ry)
  const s = Math.sin(ry)
  for (const u of [-0.5, 0.5]) pennant(b, size, size * 0.55, x + u * size * c, y, z - u * size * s, tint, ry)
}

/**
 * The cavern's natural entrance: a cliff of bedded limestone across the road with the cave's
 * mouth through it, fangs of stone under its lip, and the evening bat flight spiralling up out
 * of it and away toward the river. It spans the road: place it a few metres before a cave
 * tunnel begins, with `off` 2 to 6. seed 1 is the plain way out at the far end: lower, no bats.
 * Three draw calls for the bats (two turning columns and the stream that leaves).
 */
const naturalEntrance: PropBuilder = (c) => {
  const b = c.b
  const hw = c.road?.halfW ?? 8
  const mid = (c.road ? c.road.off : 3) + hw
  const f = c.flow
  const exit = Math.abs(c.seed) % 2 === 1
  const m = hw + 3.2
  const lip = exit ? 9.2 : 8.8
  const top = exit ? 18 : 28
  // The lamps of the trail light the rock round the mouth: it is paler than the reef beyond.
  const lit = exit ? 1.1 : 1.22
  // Buttresses either side, overlapping into one wall, stepping down and back as they leave the mouth.
  const steps: [number, number, number, number, number][] = exit
    ? [[7.5, 17, 14, top, 0], [20, 16, 12, 13, 2.5], [32, 15, 11, 8.5, 5]]
    : [[7.5, 17, 15, top, 0], [20.5, 17, 14, 23, 2], [33, 16, 13, 17, 4.5], [45, 15, 12, 11, 7]]
  for (const s of [-1, 1]) {
    steps.forEach(([out, across, deep, h, back], i) => {
      const spin = 0.2 + c.r(i + (s > 0 ? 300 : 320)) * 0.65
      strata(c, f * back, mid + s * (m + out), deep, across, h + c.r(i + (s > 0 ? 40 : 60)) * 2.5, i * 7 + (s > 0 ? 3 : 11), i === 0 ? lit : 1 + (lit - 1) * 0.5, spin, exit ? 0 : i === 0 ? 0.9 : i === 1 ? 0.45 : 0)
    })
    // The face of the reef behind them, so no sky shows between.
    strata(c, f * 6.5, mid + s * (m + 27), 11, 60, (exit ? 10 : 18) + c.r(s > 0 ? 70 : 71) * 2, s > 0 ? 31 : 37, 1 + (lit - 1) * 0.4, 0)
    // A lamp in the rocks at the foot of each side, as the real trail is lit.
    c.glow.box(0.9, 0.35, 0.9, -f * 8.2, 0.3, mid + s * (m + 2.2), '#ffb45a')
  }
  // The lintel: beds of rock right across, over the mouth, drawing in to the crown.
  const beds = exit ? 2 : 4
  for (let i = 0; i < beds; i++) {
    const y0 = lerp(lip, top + 1.5, i / beds)
    const y1 = lerp(lip, top + 1.5, (i + 1) / beds)
    const shrink = 1 - 0.22 * (i / beds)
    const bz = mid + (c.r(i + 90) - 0.5) * 1.5
    const ry = (c.r(i + 100) - 0.5) * 0.1
    bed(b, 15.5 * shrink, y1 - y0 - 0.35, (m * 2 + 13) * shrink, 0, (y0 + y1) / 2 - 0.17, bz, tone(LIME[(i * 3 + 2) % LIME.length], lit * (i ? 1 : 0.92)), ry, 0.14, 3, i === 0)
    if (i < beds - 1) bed(b, 13.6 * shrink, 0.65, (m * 2 + 11) * shrink, 0, y1 - 0.17, bz, SEAM, ry, 0, 3)
  }
  // Fangs under the lip, clear of the karts.
  for (let i = -3; i <= 3; i++) {
    const len = 1.0 + c.r(i + 120) * 1.5
    b.cone(0.3 + c.r(i + 130) * 0.25, len, -f * (4.5 + c.r(i + 140) * 1.5), lip - len / 2 + 0.1, mid + i * (m / 4.2) + (c.r(i + 150) - 0.5), '#8c765f', 5, Math.PI)
  }

  // The mouth itself: a great column each side, lit from its foot, a corbel stepping in from each
  // head and a low bed across. They stand round the timber frame the cave puts up at its own
  // mouth (1.8 m outside its roof), which no natural entrance has: place the prop so that frame
  // is 3 m from its origin, on the cave's side.
  const tx = f * (exit ? -2.9 : 2.9)
  const low = 5.7
  for (const s of [-1, 1]) {
    const cz = mid + s * (hw + 2.7)
    const kind = s > 0 ? 1 : 4
    const spin = s * 0.5
    const drums: [number, number, number, string, string, number][] = [
      [4.3, -FOOT, 3.3, LIME[2], '#9a6a3c', 0.75],
      [3.4, 3.1, 5.2, LIME[0], '#7a5436', 0.26],
      [4.7, 5.0, lip + 0.6, LIME[1], '#5c4a44', 0.3],
    ]
    drums.forEach(([w, y0, y1, tint, amber, up], i) => {
      bed(b, w, y1 - y0, w, tx, (y0 + y1) / 2, cz, tone(tint, lit), spin + i * 0.7, 0.2, kind + i)
      const yb = Math.max(0.05, y0)
      bed(c.glow, w * 1.015, y1 - yb, w * 1.015, tx, (y1 + yb) / 2, cz, amber, spin + i * 0.7, -up, kind + i)
    })
    bed(b, 4.8, 1.5, 5.4, tx, low - 0.75, mid + s * (hw + 0.1), tone(LIME[3], lit), -s * 0.2, 0.1, 2, true)
    c.glow.box(0.7, 0.3, 0.7, tx - f * 2.6, 0.25, mid + s * (hw + 1.2), '#ffb45a')
  }
  bed(b, 5.2, lip + 0.5 - low, (hw + 2.7) * 2 + 4, tx, (low + lip + 0.5) / 2, mid, tone(LIME[3], lit * 0.9), 0.04, 0.12, 5, true)
  for (let i = -2; i <= 2; i++) {
    const len = 0.6 + c.r(i + 170) * 0.8
    b.cone(0.22 + c.r(i + 180) * 0.14, len, tx + (c.r(i + 190) - 0.5) * 2.6, low - len / 2 + 0.05, mid + i * (hw / 3.2) + (c.r(i + 200) - 0.5), '#8c765f', 5, Math.PI)
  }
  if (exit) return

  // The park's sign on a masonry foot, on the near side, turned to the cars.
  const sx = -f * 9.5
  const sz = mid - m - 4.5
  footed(b, 1.0, 1.3, 6.2, sx, sz, '#a08b72', 0.2)
  sbox(b, 0.24, 1.9, 5.8, sx, 2.3, sz, PARK_BROWN, 0)
  c.sign(c.text ?? 'NATURAL ENTRANCE', 5.5, 1.6, sx - f * 0.14, 2.3, sz, { ry: (-f * Math.PI) / 2, bg: PARK_BROWN, fg: PARK_CREAM, border: PARK_CREAM, px: 96 })

  // The bat flight: two columns turning at their own speeds over the mouth, and the stream that
  // peels off the top and heads for the river.
  const column = (count: number, r0: number, r1: number, y0: number, y1: number, turns: number, k: number) =>
    c.part((w) => {
      for (let i = 0; i < count; i++) {
        const t = (i + c.r(k + i)) / count
        const a = t * turns * Math.PI * 2 + c.r(k + i * 3 + 1) * 1.2
        const rad = lerp(r0, r1, t) * (0.72 + c.r(k + i * 3 + 2) * 0.5)
        bat(w, Math.cos(a) * rad, lerp(y0, y1, t) + (c.r(k + i * 5) - 0.5) * 3, Math.sin(a) * rad, -a, 0.42 + c.r(k + i * 7) * 0.34, i % 3 ? '#1c1426' : '#2a1f36')
      }
    })
  const where = c.world(-f * 13, 0, mid)
  const inner = column(200, 2.5, 10, 13, 48, 3.4, 200)
  const outer = column(180, 7, 21, 30, 78, 2.3, 900)
  for (const p of [inner, outer]) p.position.set(where[0], where[1], where[2])
  c.animate((t) => {
    inner.rotation.y = t * 0.62
    outer.rotation.y = t * 0.34 + 1
  })
  // Away toward the river (the world's -x here), whichever way the prop is turned.
  const far = c.local(c.x - 300, c.y, c.z + 90)
  const fx = far[0] + f * 13
  const fz = far[2] - mid
  c.sway(
    (w) => {
      for (let i = 0; i < 150; i++) {
        const t = (i + c.r(1500 + i)) / 150
        const spread = 4 + t * 26
        bat(w, -f * 13 + fx * t + (c.r(1700 + i) - 0.5) * spread, 74 + t * 24 + Math.sin(t * 9) * 4 + (c.r(1900 + i) - 0.5) * 8, mid + fz * t + (c.r(2100 + i) - 0.5) * spread, c.r(2300 + i) * 6, 0.5 + c.r(2500 + i) * 0.4, '#1c1426')
      }
    },
    (lx, _ly, lz) => [0, 0.5, 0, Math.round(lx * 0.4) + Math.round(lz * 0.4) * 1.7, 5.5],
  )
}

/**
 * The bat flight amphitheatre: banks of stone benches in an arc, full of people watching the
 * sky, a ranger at the front, lamps and a sign. Its open side looks along +z (at the road):
 * `turn` it to look at the cave's mouth. 31 x 15 x 7.
 */
const amphitheater: PropBuilder = (c) => {
  const b = c.b
  const stone = '#bda689'
  const FOCUS = 7
  const ROWS = 4
  const seats: [number, number, number, number][] = []
  for (let bank = -2; bank <= 2; bank++) {
    const a = bank * 0.4
    for (let r = 0; r < ROWS; r++) {
      const rad = 9.5 + r * 1.3
      const w = 2 * rad * Math.tan(0.2) + 0.12
      const x = Math.sin(a) * rad
      const z = FOCUS - Math.cos(a) * rad
      const yTop = 0.55 * (r + 1)
      sbox(b, w, yTop + FOOT, 1.3, x, (yTop - FOOT) / 2, z, r % 2 ? stone : tone(stone, 0.92), 0.1, -a)
      const n = Math.floor(w / 1.15)
      for (let i = 0; i < n; i++) {
        if (c.r(bank * 31 + r * 7 + i * 3 + 400) > 0.66) continue
        const u = (i + 0.5 - n / 2) * 1.15
        seats.push([x + u * Math.cos(a), yTop, z + u * Math.sin(a), -a])
      }
    }
    // The wall behind the top row.
    const rad = 9.5 + ROWS * 1.3 + 0.2
    sbox(b, 2 * rad * Math.tan(0.2) + 0.3, 0.55 * ROWS + 1.1 + FOOT, 0.6, Math.sin(a) * rad, (0.55 * ROWS + 1.1 - FOOT) / 2, FOCUS - Math.cos(a) * rad, tone(stone, 0.8), 0.15, -a)
  }
  c.sway(
    (w) => {
      seats.forEach(([x, y, z, ry], i) => {
        cap(w, 0.54, 0.66, 0.36, x, y + 0.33, z, pick(c, CROWD, 500 + i * 3), ry)
        cap(w, 0.28, 0.28, 0.28, x, y + 0.82, z, pick(c, SKIN, 700 + i * 5), ry)
      })
    },
    (lx, _ly, lz) => {
      // Each of them keeps their own beat: find whose corner this is.
      let best = 0
      let bd = Infinity
      for (let i = 0; i < seats.length; i++) {
        const d = (seats[i][0] - lx) * (seats[i][0] - lx) + (seats[i][2] - lz) * (seats[i][2] - lz)
        if (d < bd) {
          bd = d
          best = i
        }
      }
      const q = c.r(900 + best)
      return [0, q < 0.5 ? 0.08 + q * 0.2 : 0.02, 0, q * 40, q < 0.5 ? 6 + q * 6 : 3]
    },
  )
  // The floor at the front, the ranger and the lectern.
  plane(b, 13, 7, 0, 0.04, FOCUS - 4.2, '#a8967c', 0, UP)
  person(b, 0.8, 0, FOCUS - 2.4, '#6f7a4a', SKIN[0], Math.PI, 1.75, '#4a5236')
  sbox(b, 0.7, 0.07, 0.7, 0.8, 1.78, FOCUS - 2.4, '#c9b48a', 0)
  sbox(b, 0.6, 1.1, 0.45, -0.6, 0.55, FOCUS - 2.2, '#6b4a2e', 0.1)
  // Lamps at the ends of the arc, low and warm so the bats are not dazzled.
  for (const s of [-1, 1]) {
    const x = s * 15.2
    b.cyl(0.08, 0.12, 3.4, x, 1.7, FOCUS - 6, DARK, 5)
    c.glow.box(0.5, 0.4, 0.5, x, 3.5, FOCUS - 6, '#ffbe6a')
  }
  const sx = c.flow * 14.5
  footed(b, 5.4, 0.9, 0.9, sx, FOCUS + 1.2, '#a08b72', 0.2)
  sbox(b, 5.0, 1.7, 0.22, sx, 1.75, FOCUS + 1.2, PARK_BROWN, 0)
  c.sign(c.text ?? 'BAT FLIGHT\nTONIGHT', 4.7, 1.45, sx, 1.75, FOCUS + 1.33, { bg: PARK_BROWN, fg: PARK_CREAM, border: PARK_CREAM, px: 96 })
}

/**
 * A rim overlook for the outside of a bend: a masonry terrace with a parapet round the far
 * side, a stone ramada roofed on timber vigas, coin telescopes, a pickup, people looking out
 * over the valley and two watching the race. Stands on its origin, the open side to the road:
 * behind a wall or barrier, or at `off` 20. 18 x 9 x 4.
 */
const overlook: PropBuilder = (c) => {
  const b = c.b
  const stone = '#b9a488'
  const T = 0.35
  footed(b, 18, T, 9, 0, -1.5, tone(stone, 0.86), 0.25)
  // The parapet: along the back and down both ends, with a coping.
  const wall = (w: number, d: number, x: number, z: number): void => {
    sbox(b, w, 1.0, d, x, T + 0.5, z, stone, 0.12)
    sbox(b, w + 0.14, 0.12, d + 0.14, x, T + 1.06, z, tone(stone, 1.12), 0)
  }
  wall(18, 0.5, 0, -5.75)
  wall(0.5, 6, -8.75, -3)
  wall(0.5, 6, 8.75, -3)
  // The ramada: four stone piers, a flat roof, the ends of its vigas showing.
  const rx = -4.2
  const rz = -2.6
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) sbox(b, 0.8, 2.9, 0.8, rx + sx * 2.9, T + 1.45, rz + sz * 1.7, tone(stone, 0.94), 0.15)
  sbox(b, 7.4, 0.4, 5, rx, T + 3.1, rz, '#c4a07a', 0.1)
  sbox(b, 7.7, 0.14, 5.3, rx, T + 3.36, rz, '#a8845f', 0)
  for (let i = 0; i < 7; i++) tube(b, rx - 3 + i, T + 2.98, rz - 2.9, rx - 3 + i, T + 2.98, rz + 2.9, 0.11, '#5a3a24', 4)
  c.glow.box(0.4, 0.16, 0.4, rx, T + 2.8, rz, '#ffcf8a')
  // A table under it.
  sbox(b, 2.6, 0.1, 0.9, rx, T + 0.78, rz, '#7a5436', 0)
  for (const s of [-1, 1]) sbox(b, 2.6, 0.08, 0.34, rx, T + 0.46, rz + s * 0.85, '#6b4a2e', 0)
  for (const s of [-1, 1]) sbox(b, 0.12, 0.74, 1.9, rx + s * 1.0, T + 0.37, rz, '#5a3a24', 0)
  // Coin telescopes on the parapet, and who came up to look.
  for (const x of [1.5, 5.6]) {
    b.cyl(0.07, 0.1, 1.3, x, T + 0.65, -5.0, '#5a6068', 5)
    sbox(b, 0.3, 0.3, 0.7, x, T + 1.42, -5.05, '#c9d2da', 0.1, 0, -0.25)
  }
  person(b, 1.5, T, -4.3, '#2f7d4f', SKIN[1], Math.PI, 1.72)
  person(b, 3.4, T, -4.9, '#e8c33a', SKIN[0], Math.PI + 0.3, 1.6)
  person(b, 6.6, T, -4.6, '#c8322c', SKIN[3], Math.PI - 0.4, 1.78)
  person(b, -5, T, -2.9, '#5aa9d6', SKIN[2], 0.4, 1.66)
  // Two at the front who would sooner watch the karts: they jump.
  c.sway(
    (w) => {
      person(w, -0.8, T, 2.2, '#ff8a3a', SKIN[4], 0.2, 1.7)
      person(w, 0.5, T, 2.4, '#9b5de5', SKIN[0], -0.1, 1.55)
    },
    (lx) => [0, 0.28, 0, lx < -0.15 ? 0 : 2.1, lx < -0.15 ? 5.2 : 6.1],
  )
  vehicle(c, 'pickup', 5.2, -0.6, Math.PI / 2 - 0.12, '#dfe3e8', 3, T)
  // A lamp at each front corner.
  for (const s of [-1, 1]) {
    b.cyl(0.08, 0.12, 3.4, s * 8.6, T + 1.7, 2.6, DARK, 5)
    c.glow.box(0.5, 0.4, 0.5, s * 8.6, T + 3.5, 2.6, '#ffbe6a')
  }
}

/** A brown park sign on a masonry foot, turned to meet the cars. text is its words (one or two lines). */
const parkSign: PropBuilder = (c) => {
  const b = c.b
  const ry = (-c.flow * Math.PI) / 2 + c.flow * 0.5
  const s = Math.sin(ry)
  const k = Math.cos(ry)
  footed(b, 5.6, 1.0, 1.0, 0, 0, '#a08b72', 0.2, ry)
  sbox(b, 5.2, 1.9, 0.24, 0, 1.95, 0, PARK_BROWN, 0, ry)
  c.sign(c.text ?? 'THE CAVERNS', 4.9, 1.6, s * 0.14, 1.95, k * 0.14, { ry, bg: PARK_BROWN, fg: PARK_CREAM, border: PARK_CREAM, px: 96 })
}

// ------------------------------------------------------------------ the flume

/**
 * The old concrete flume that carries the irrigation canal over the Pecos: four tall arches,
 * the trough along the top, and a string of coloured lights the length of it. It runs along the
 * prop's x (so beside a bridge it crosses the same river) and stands on the water wherever its
 * origin lands: its heights are measured from the river, world height 0. 139 x 7 x 21.
 */
const flume: PropBuilder = (c) => {
  const b = c.b
  const base = -c.y / c.scale
  const ARCHES = 4
  const SPAN = 26
  const PIER = 5
  const D = 5.2
  const L = ARCHES * SPAN + (ARCHES + 1) * PIER
  const spring = base + 2.6
  const rise = 10.4
  const deck = spring + rise + 1.7
  const face = tone(CONCRETE, 0.96)
  const x0 = -L / 2
  for (let p = 0; p <= ARCHES; p++) {
    const px = x0 + PIER / 2 + p * (SPAN + PIER)
    sbox(b, PIER, deck - base + 5, D + 0.8, px, (deck + base - 5) / 2, 0, CONCRETE, 0.22)
    // A lamp low on each pier, and the wash of its light up the concrete.
    c.glow.box(0.5, 0.3, 0.3, px, spring + 0.6, D / 2 + 0.6, '#ffc27a')
    plane(b, PIER - 1.2, 6, px, spring + 4, D / 2 + 0.42, '#d9c7a4')
  }
  const K = 10
  const N = 9
  for (let a = 0; a < ARCHES; a++) {
    const ax = x0 + PIER + SPAN / 2 + a * (SPAN + PIER)
    // The wall above the arch, in steps hidden behind its ring.
    for (let j = 0; j < K; j++) {
      const u0 = (j / K) * 2 - 1
      const u1 = ((j + 1) / K) * 2 - 1
      const inner = Math.min(Math.abs(u0), Math.abs(u1))
      const y = spring + rise * Math.sqrt(1 - inner * inner) - 0.3
      if (deck - y > 0.05) sbox(b, SPAN / K + 0.02, deck - y, D, ax + ((u0 + u1) / 2) * (SPAN / 2), (deck + y) / 2, 0, face, 0)
    }
    // The ring of the arch.
    for (let j = 0; j < N; j++) {
      const t0 = (j / N) * Math.PI
      const t1 = ((j + 1) / N) * Math.PI
      const ax0 = ax - Math.cos(t0) * (SPAN / 2)
      const ay0 = spring + Math.sin(t0) * rise
      const ax1 = ax - Math.cos(t1) * (SPAN / 2)
      const ay1 = spring + Math.sin(t1) * rise
      sbox(b, Math.hypot(ax1 - ax0, ay1 - ay0) + 0.5, 1.2, D + 0.5, (ax0 + ax1) / 2, (ay0 + ay1) / 2, 0, '#c9c0ac', 0, 0, 0, Math.atan2(ay1 - ay0, ax1 - ax0))
    }
    // Where it has leaked for a hundred years: pale streaks down the face.
    plane(b, 0.7, 4.5 + c.r(a) * 2, ax + (c.r(a + 9) - 0.5) * 14, deck - 2.4, D / 2 + 0.3, '#e6dcc4')
  }
  // The trough: a floor, two walls, the canal's water between them.
  sbox(b, L + 14, 0.6, D + 1.6, 0, deck + 0.3, 0, CONCRETE, 0)
  for (const s of [-1, 1]) sbox(b, L + 14, 2.3, 0.5, 0, deck + 1.75, s * (D / 2 + 0.55), tone(CONCRETE, 1.04), 0.1)
  plane(b, L + 14, D + 0.5, 0, deck + 2.4, 0, c.theme.water ?? '#3a7f96', 0, UP)
  // Where it meets the banks: an abutment and the canal's earth bank beyond.
  for (const s of [-1, 1]) {
    sbox(b, 7, deck + 2.9 - base + 5, D + 3, s * (L / 2 + 3), (deck + 2.9 + base - 5) / 2, 0, tone(CONCRETE, 0.9), 0.2)
    frustum(b, 34, 22, deck + 2.6 - base + 4, s * (L / 2 + 22), base - 4, 0, c.theme.ground2, 0.42, 0, 0.2)
  }
  // The lights: posts along the wall nearest the road, a string swagged between them.
  const zl = D / 2 + 0.6
  const posts = 12
  const pitch = (L + 10) / posts
  for (let p = 0; p <= posts; p++) {
    const px = -(L + 10) / 2 + p * pitch
    tube(b, px, deck + 2.8, zl, px, deck + 5.6, zl, 0.05, DARK, 3)
    if (p === posts) break
    wire(b, px, deck + 5.5, zl, px + pitch, deck + 5.5, zl, 1.1, '#22262e', 0.02, 4)
    for (let i = 0; i < 5; i++) {
      const t = (i + 0.5) / 5
      c.glow.cone(0.22, 0.3, px + pitch * t, deck + 5.3 - 1.1 * 4 * t * (1 - t), zl, BULBS[(p * 5 + i) % BULBS.length], 4, Math.PI)
    }
  }
}

// ------------------------------------------------------------------ the potash mine

/**
 * A potash mine out on the flats: the headframe over the shaft with its two sheave wheels, the
 * hoist house, the mill and its conveyor, and the pale hill of tailings behind. text is the
 * name on the hoist house. 86 x 60 x 31.
 */
const headframe: PropBuilder = (c) => {
  const b = c.b
  const tin = '#a9a59a'
  const rust = '#8a5a44'
  // The tailings: a long pale hill, salt left over from the ore.
  b.ball(34, 12, 20, 6, -1.5, -38, '#e6d6cc', 1, 0.3)
  b.ball(20, 8, 14, -22, -1, -30, '#dccabf', 1, 1.2)
  // The headframe: four legs, braced, a deck for the wheels, two backstays down to the hoist house.
  const H = 27
  const tx = -4
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    tube(b, tx + sx * 3, -2, sz * 3, tx + sx * 2, H, sz * 2, 0.22, STEEL, 4)
    for (const y of [7, 14, 21]) {
      const r = 3 - y / H
      tube(b, tx + sx * r, y, sz * r, tx - sx * r, y, sz * r, 0.1, STEEL, 3)
      tube(b, tx + sx * r, y, sz * r, tx + sx * r, y, -sz * r, 0.1, STEEL, 3)
    }
  }
  for (const y of [0, 7, 14]) {
    tube(b, tx - 2.9, y + 0.2, 3, tx + 2.6, y + 7, 2.8, 0.07, STEEL, 3)
    tube(b, tx + 2.9, y + 0.2, -3, tx - 2.6, y + 7, -2.8, 0.07, STEEL, 3)
  }
  sbox(b, 6, 0.5, 5.4, tx, H + 0.25, 0, DARK, 0)
  sbox(b, 6.4, 2.6, 5.8, tx, H + 2.4, 0, rust, 0.15)
  for (const z of [-1.3, 1.3]) {
    b.cyl(2.3, 2.3, 0.3, tx + 0.6, H + 2.6, z, '#2a2f3a', 12, Math.PI / 2)
    b.cyl(0.5, 0.5, 0.5, tx + 0.6, H + 2.6, z, '#c9d2da', 6, Math.PI / 2)
    tube(b, tx + 2.4, H + 3.6, z, 21, 5.5, z, 0.05, '#22262e', 3)
  }
  for (const z of [-2.2, 2.2]) tube(b, tx + 1.5, H, z, 18, -1, z * 1.6, 0.3, STEEL, 4)
  c.glow.box(0.5, 0.5, 0.5, tx, H + 4.2, 0, '#ff3a2a')
  for (const y of [7, 14, 21]) c.glow.box(0.4, 0.3, 0.4, tx + 2.6 - y / 20, y + 0.5, 2.9 - y / 20, '#ffe9b0')
  // The hoist house.
  const W = walls(b, 14, 7, 10, tin, 25, 0)
  gable(b, 10, 14, 7, 2.6, '#6a7078', tin, 0.5, 25, 0, Math.PI / 2)
  windows(c, W.front, -4.5, 4.5, 4.2, 1.4, 1.6, 4, 3, { lit: 0.8, frame: '#5a6068' })
  door(c, W.front, 5.2, 1.2, 2.3, rust)
  sbox(b, 9.4, 1.9, 0.14, 25, 8.6, 5.1, '#22262e', 0)
  c.sign(c.text ?? 'CAVERN CITY\nPOTASH', 9.1, 1.7, 25, 8.6, 5.2, { bg: '#f1e9d8', fg: '#8a2f24', px: 96 })
  // The mill: a tall tin block in steps, fed by a covered conveyor from the shaft.
  const M = walls(b, 13, 20, 12, tone(tin, 0.94), -26, -2)
  walls(b, 9, 9, 12, tin, -37, -2)
  sbox(b, 13.6, 0.5, 12.6, -26, 20.2, -2, '#6a7078', 0)
  sbox(b, 9.6, 0.5, 12.6, -37, 9.2, -2, '#6a7078', 0)
  windows(c, M.front, -4, 4, 15.5, 1.3, 1.5, 3, 5, { lit: 0.7, frame: '#5a6068' })
  windows(c, M.front, -4, 4, 9, 1.3, 1.5, 3, 6, { lit: 0.5, frame: '#5a6068' })
  tube(b, tx - 2, 3, 0, -20, 15, -1, 1.2, rust, 4)
  for (const u of [-9, -14]) tube(b, u, -2, -0.5, u, lerp(3, 15, (tx - 2 - u) / (tx + 18)) - 1, -0.5, 0.14, STEEL, 3)
  // A loadout bin on legs by the track, and a floodlight over the yard.
  b.cyl(3.2, 3.2, 7, -47, 9.5, 3, '#c9c3b4', 10)
  b.cone(3.2, 3, -47, 4.5, 3, '#b3ad9e', 10, Math.PI)
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) tube(b, -47 + sx * 2.6, -2, 3 + sz * 2.6, -47 + sx * 2.6, 7, 3 + sz * 2.6, 0.16, STEEL, 3)
  b.cyl(0.14, 0.22, 16, 12, 8, 9, STEEL, 5)
  sbox(b, 2.6, 1.1, 0.4, 12, 16.3, 9, DARK, 0)
  for (const u of [-0.8, 0, 0.8]) plane(c.glow, 0.6, 0.7, 12 + u, 16.3, 9.22, '#fff8e0')
}

// ------------------------------------------------------------------ the reef

/**
 * A stretch of the reef's escarpment: four towers of bedded limestone side by side along the
 * prop's x, on a skirt of fallen rock. seed changes their heights. 52 x 22 x 14 to 24.
 */
const reef: PropBuilder = (c) => {
  for (let i = 0; i < 4; i++) {
    const h = 11 + c.r(i + 1) * 9 + (i === 1 || i === 2 ? 3 : 0)
    strata(c, (i - 1.5) * 12.4, -2 + c.r(i + 9) * 4, 17, 14 + c.r(i + 5) * 4, h, i * 5 + 1)
  }
  // Fallen rock along its foot.
  frustum(c.b, 60, 24, 2.4 + FOOT, 0, -FOOT, 0.5, c.theme.ground2, 0.86, 0, 0.3)
  for (let i = 0; i < 5; i++) c.b.ball(1.6 + c.r(i + 30) * 1.4, 1.1 + c.r(i + 35), 1.5 + c.r(i + 40) * 1.2, (c.r(i + 45) - 0.5) * 50, 2.4, 9.5 + c.r(i + 50) * 2.5, LIME[i % LIME.length], 0, c.r(i + 55) * 3)
}

/** Boulders of the reef's limestone fallen by the road: two or three together. seed changes them. */
const boulder: PropBuilder = (c) => {
  const b = c.b
  b.ball(1.3 + c.r(1) * 0.9, 0.9 + c.r(2) * 0.6, 1.1 + c.r(3) * 0.8, 0, 0.4, 0, LIME[Math.floor(c.r(4) * LIME.length) % LIME.length], 0, c.r(5) * 3)
  b.ball(0.8, 0.55, 0.9, 1.3, 0.25, 0.5, LIME[3], 0, c.r(6) * 3)
  if (c.r(7) < 0.5) b.ball(0.6, 0.4, 0.5, -1.2, 0.15, -0.6, LIME[1], 0, c.r(8) * 3)
}

/** The prow at the end of the reef: one great sheer buttress on a long apron, a lower shoulder beside it. 60 x 44 x 52. */
const prow: PropBuilder = (c) => {
  const b = c.b
  strata(c, 0, 0, 26, 24, 52, 2)
  strata(c, -c.flow * 22, -3, 22, 20, 36, 7)
  strata(c, -c.flow * 40, -5, 18, 18, 24, 12)
  frustum(b, 90, 56, 12 + FOOT, -c.flow * 14, -FOOT, 0, c.theme.ground2, 0.6, 0, 0.3)
  frustum(b, 62, 42, 20 + FOOT, -c.flow * 6, -FOOT, 0, c.theme.ground, 0.5, 0, 0.3)
}

// ------------------------------------------------------------------ in the cave

/** Eight metres of the cave trail's handrail along the road, and a low lamp. For runs: `step` 8 m. 36 triangles. */
const trailRail: PropBuilder = (c) => {
  const b = c.b
  for (const x of [-4, 0]) tube(b, x, -0.3, 0, x, 1.05, 0, 0.05, '#aeb6bf', 3)
  tube(b, -4, 1.02, 0, 4, 1.02, 0, 0.04, '#c5ccd4', 3)
  tube(b, -4, 0.55, 0, 4, 0.55, 0, 0.03, '#aeb6bf', 3)
  const tint = ['#ffc86a', '#ffc86a', '#7df0d2', '#ffc86a', '#c79bff'][Math.abs(c.seed) % 5]
  tube(b, -2, -0.3, -0.25, -2, 0.5, -0.25, 0.07, DARK, 3)
  c.glow.box(0.3, 0.22, 0.3, -2, 0.6, -0.25, tint)
}

/**
 * Something the cave has grown, for the floor beside the road (`off` 0.8 to 2). seed picks:
 * 0 tall stalagmites, 1 a popcorn dome, 2 a drapery lit from behind, 3 two columns into the
 * wall, 4 a bed of glowing crystal. Each has its own lamp. 60 to 110 triangles.
 */
const formation: PropBuilder = (c) => {
  const b = c.b
  const rock = ['#d9c7a6', '#cbb694', '#e3d3b4'] as const
  const lamp = (x: number, z: number, tint: string) => c.glow.box(0.42, 0.24, 0.42, x, 0.22, z, tint)
  switch (Math.abs(c.seed) % 5) {
    case 0:
      b.cone(0.75, 4.4, 0, 2.0, -0.3, rock[0], 7)
      b.cone(0.5, 2.9, 1.1, 1.3, -0.1, rock[1], 6)
      b.cone(0.42, 2.0, -1.0, 0.9, 0.1, rock[2], 6)
      b.cone(0.3, 1.2, 0.4, 0.5, 0.5, rock[1], 5)
      lamp(-0.3, 0.75, '#ffb45a')
      break
    case 1:
      b.ball(1.5, 0.9, 1.3, 0, 0.5, -0.3, rock[1], 1, c.r(1) * 3)
      b.ball(1.05, 0.8, 0.95, 0.1, 1.5, -0.3, rock[0], 0, c.r(2) * 3)
      b.ball(0.65, 0.6, 0.6, 0, 2.35, -0.3, rock[2], 0, c.r(3) * 3)
      b.cone(0.22, 0.9, 0, 3.1, -0.3, rock[0], 5)
      lamp(1.3, 0.6, '#7df0d2')
      break
    case 2:
      for (let i = 0; i < 6; i++) {
        const x = -2 + i * 0.8
        const h = 2.6 + c.r(i + 1) * 1.6
        sbox(c.glow, 0.78, h, 0.1, x, 0.5 + h / 2, -0.5 + Math.sin(i * 1.3) * 0.25, i % 2 ? '#c8702c' : '#e0903c', 0.55, Math.sin(i * 1.9) * 0.5)
      }
      sbox(b, 5.2, 0.6, 1.0, 0, 0.25, -0.5, rock[1], 0.2)
      break
    case 3:
      b.cyl(0.55, 0.95, 4.6, -0.9, 2.0, -0.4, rock[0], 7)
      b.cyl(0.4, 0.75, 4.2, 0.8, 1.8, -0.7, rock[1], 7)
      b.ball(1.3, 0.5, 1.0, 0, 0.2, -0.3, rock[2], 0, c.r(1) * 3)
      lamp(0, 0.7, '#c79bff')
      break
    default: {
      const tint = pick(c, ['#5af2e0', '#c77dff', '#7dff9b'] as const, 1)
      for (let i = 0; i < 6; i++) {
        const a = c.r(i + 2) * 6.28
        const lean = 0.15 + c.r(i + 9) * 0.5
        c.glow.cone(0.2 + c.r(i + 20) * 0.16, 1.2 + c.r(i + 30) * 1.5, (c.r(i + 40) - 0.5) * 2.6, 0.75, -0.3 + (c.r(i + 50) - 0.5) * 0.9, i % 2 ? tint : tone(tint, 0.75), 5, Math.cos(a) * lean, 0, -Math.sin(a) * lean)
      }
      b.ball(1.7, 0.4, 1.0, 0, 0.12, -0.3, rock[1], 0, c.r(1) * 3)
    }
  }
}

/** A still green pool behind a rimstone dam, lit from under the water, a few small stalagmites round it. `off` 1 to 1.6. 7 x 2.4. */
const pool: PropBuilder = (c) => {
  const b = c.b
  sbox(b, 7.2, 0.5 + 0.6, 2.5, 0, -0.05, -0.2, '#cdbb9a', 0.2)
  plane(c.glow, 6.6, 1.9, 0, 0.52, -0.2, '#1fae8c', 0, UP)
  plane(c.glow, 3.4, 0.9, -0.6, 0.53, -0.3, '#5be3b6', 0, UP)
  b.cone(0.3, 1.5, -3.2, 1.1, -0.6, '#d9c7a6', 5)
  b.cone(0.22, 1.0, 3.1, 0.9, 0.2, '#cbb694', 5)
  b.cone(0.2, 0.8, 2.2, 0.8, -0.9, '#e3d3b4', 5)
}

/**
 * A chandelier of stalactites over the road, soda straws among them lit from inside. Stands at
 * the road's edge (`off` 0.5 to 2) and hangs over its middle. seed picks the light: amber,
 * green, violet. About 90 triangles.
 */
const chandelier: PropBuilder = (c) => {
  const b = c.b
  const mid = (c.road ? c.road.off + c.road.halfW : 9) + (c.r(1) - 0.5) * 3
  const tint = ['#ffc86a', '#6ff0c8', '#c79bff'][Math.abs(c.seed) % 3]
  for (let i = 0; i < 11; i++) {
    const a = c.r(i + 2) * 6.28
    const rad = c.r(i + 12) * 4
    const len = 3.2 + c.r(i + 22) * 2.2 - rad * 0.4
    b.cone(0.35 + c.r(i + 32) * 0.45, len, Math.cos(a) * rad, 10.8 - len / 2, mid + Math.sin(a) * rad, i % 2 ? '#bfa98a' : '#a8937a', 5, Math.PI)
  }
  for (let i = 0; i < 9; i++) {
    const a = c.r(i + 50) * 6.28
    const rad = 0.5 + c.r(i + 60) * 3.4
    const len = 3.6 + c.r(i + 70) * 1.6 - rad * 0.3
    c.glow.cone(0.17, len, Math.cos(a) * rad, 10.6 - len / 2, mid + Math.sin(a) * rad, i % 3 ? tint : tone(tint, 0.7), 4, Math.PI)
  }
  // Flecks of the same light caught in the roof all round it.
  for (let i = 0; i < 16; i++) {
    const a = c.r(i + 90) * 6.28
    const rad = 3 + c.r(i + 110) * 7
    plane(c.glow, 0.2, 0.2, Math.cos(a) * rad * 1.5, 7.3 + c.r(i + 130) * 0.9 - rad * 0.12, mid + Math.sin(a) * rad * 0.8, tint, 0, Math.PI / 2)
  }
}

// ------------------------------------------------------------------ lights

/**
 * A post of the riverwalk's string lights. Place a run with `count` and `step` (8 to 16 m
 * apart): each strings its bulbs back to the post before it in the run, as power poles do.
 * About 90 triangles a post with its string.
 */
const stringLights: PropBuilder = (c) => {
  const b = c.b
  const H = 5.4
  tube(b, 0, -0.5, 0, 0, H, 0, 0.07, DARK, 4)
  c.glow.box(0.3, 0.3, 0.3, 0, H + 0.1, 0, '#fff1b8')
  const here = c.world(0, H, 0)
  const last = c.memo.get('carlsbad.string') as { p: [number, number, number]; seed: number } | undefined
  if (last && c.seed === last.seed + 1) {
    const gap = Math.hypot(last.p[0] - here[0], last.p[2] - here[2])
    if (gap > 4 && gap < 30 * c.scale) {
      const a = c.local(last.p[0], last.p[1], last.p[2])
      const sag = gap * 0.075
      wire(b, a[0], a[1], a[2], 0, H, 0, sag, '#22262e', 0.02, 4)
      const n = Math.max(3, Math.round(gap / 1.9))
      for (let i = 1; i < n; i++) {
        const t = i / n
        c.glow.cone(0.17, 0.24, lerp(a[0], 0, t), lerp(a[1], H, t) - sag * 4 * t * (1 - t) - 0.2, lerp(a[2], 0, t), BULBS[(c.seed * 3 + i) % BULBS.length], 4, Math.PI)
      }
    }
  }
  c.memo.set('carlsbad.string', { p: here, seed: c.seed })
}

// ------------------------------------------------------------------ what grows there

/** An ocotillo: a spray of long thorny canes from one root, a flame of red flowers at the tips. 5 m. */
const ocotillo: PropBuilder = (c) => {
  const b = c.b
  const n = 6 + Math.floor(c.r(1) * 3)
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + c.r(i + 2) * 0.6
    const lean = 0.16 + c.r(i + 20) * 0.3
    const len = 3.4 + c.r(i + 40) * 1.8
    const ex = Math.sin(a) * Math.sin(lean) * len
    const ey = Math.cos(lean) * len
    const ez = Math.cos(a) * Math.sin(lean) * len
    tube(b, 0, -0.2, 0, ex * 0.4, ey * 0.5, ez * 0.4, 0.07, '#6d7a52', 3)
    tube(b, ex * 0.4, ey * 0.5, ez * 0.4, ex, ey, ez, 0.05, '#7a8a5a', 3)
    if (c.r(i + 60) < 0.8) tube(b, ex, ey, ez, ex * 1.07, ey + 0.5, ez * 1.07, 0.1, '#ff5a2a', 3)
  }
}

/** A sotol: a round head of narrow grey leaves and a tall flower stalk. 4.5 m. */
const sotol: PropBuilder = (c) => {
  const b = c.b
  for (let i = 0; i < 14; i++) {
    const a = (i / 7) * Math.PI * 2 + c.r(i + 2) * 0.5
    const low = i < 7
    const tilt = (low ? 1.15 : 0.5) + c.r(i + 12) * 0.3
    b.cone(0.09, low ? 1.5 : 1.3, Math.sin(a) * (low ? 0.5 : 0.22), low ? 0.5 : 0.85, Math.cos(a) * (low ? 0.5 : 0.22), i % 2 ? '#9db088' : '#84977a', 3, Math.cos(a) * tilt, 0, -Math.sin(a) * tilt)
  }
  if (c.r(30) < 0.7) {
    tube(b, 0, 0.6, 0, 0.12, 3.2, 0.08, 0.05, '#9a865a', 3)
    tube(b, 0.12, 3.0, 0.08, 0.2, 4.6, 0.12, 0.15, '#d9c58a', 4)
  }
}

/** A tree cholla: a woody trunk and jointed arms, yellow fruit at their ends. 2.4 m. */
const cholla: PropBuilder = (c) => {
  const b = c.b
  const green = '#7c9a62'
  tube(b, 0, -0.2, 0, 0.04, 1.2, 0, 0.16, '#6a7a4c', 4)
  const arms = 4 + Math.floor(c.r(1) * 3)
  for (let i = 0; i < arms; i++) {
    const a = (i / arms) * Math.PI * 2 + c.r(i + 2) * 0.8
    const y0 = 0.6 + c.r(i + 12) * 0.6
    const reach = 0.45 + c.r(i + 22) * 0.4
    const ex = Math.sin(a) * reach
    const ez = Math.cos(a) * reach
    const ey = y0 + 0.5 + c.r(i + 32) * 0.5
    tube(b, 0.03, y0, 0, ex, ey, ez, 0.12, green, 4)
    tube(b, ex, ey, ez, ex * 1.3, ey + 0.6, ez * 1.3, 0.1, tone(green, 1.1), 4)
    if (c.r(i + 42) < 0.6) b.cone(0.11, 0.22, ex * 1.3, ey + 0.7, ez * 1.3, i % 2 ? '#e0c84a' : '#d6368a', 4)
  }
}

/** A creosote bush: thin dark stems under a loose olive crown. The commonest thing in this desert. 2 m. */
const creosote: PropBuilder = (c) => {
  const b = c.b
  for (let i = 0; i < 3; i++) tube(b, 0, 0, 0, (c.r(i + 1) - 0.5) * 1.6, 0.9 + c.r(i + 5) * 0.5, (c.r(i + 9) - 0.5) * 1.6, 0.03, '#5a4a36', 3)
  b.ball(1.1 + c.r(13) * 0.4, 0.55, 1.0 + c.r(14) * 0.4, 0, 1.05, 0, '#6f7f3e', 0, c.r(15) * 3)
  b.ball(0.7, 0.42, 0.8, 0.5, 1.4, -0.2, '#7f8f48', 0, c.r(16) * 3)
}

/** A cottonwood of the river bottom: a pale furrowed trunk, heavy limbs, a tall crown gone gold. 13 m. */
const cottonwood: PropBuilder = (c) => {
  const b = c.b
  const gold = pick(c, ['#b99a3c', '#a8923a', '#c4a646', '#8f9440'] as const, 1)
  b.cyl(0.45, 0.8, 5.5, 0, 2.2, 0, '#8a7a66', 6)
  const limbs: [number, number, number][] = [[2.6, 8.2, 0.8], [-2.4, 8.6, -1.0], [0.5, 9.4, -2.2], [-0.4, 8.0, 2.4]]
  limbs.forEach(([lx, ly, lz], k) => {
    tube(b, 0, 4.6, 0, lx, ly, lz, 0.24, '#8a7a66', 4)
    b.ball(2.6 + c.r(k + 3) * 0.8, 2.3 + c.r(k + 7) * 0.6, 2.5 + c.r(k + 11) * 0.8, lx * 1.1, ly + 1.2, lz * 1.1, k % 2 ? gold : tone(gold, 0.86), 0, c.r(k + 20) * 3)
  })
  b.ball(3.2, 2.6, 3.0, 0, 11, 0, tone(gold, 1.08), 1, c.r(30) * 3)
}

export const PROPS: Record<string, PropBuilder> = {
  natural_entrance: naturalEntrance,
  amphitheater,
  overlook,
  park_sign: parkSign,
  flume,
  headframe,
  reef,
  prow,
  boulder,
  trail_rail: trailRail,
  formation,
  pool,
  chandelier,
  string_lights: stringLights,
  ocotillo,
  sotol,
  cholla,
  creosote,
  cottonwood,
}
