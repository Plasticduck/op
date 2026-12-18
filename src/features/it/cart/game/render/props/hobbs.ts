// The Hobbs track's own landmarks: the state line, the caprock's banded bluffs, the old air
// base (hangar, tower, sailplanes, a tow overhead, the runway's paint), a giant roadrunner, and
// the sand hills' own plants.
// A track places one as 'hobbs.<name>' (see ../propkit.ts for what a builder is handed).
import { ConeGeometry, CylinderGeometry, Euler, Matrix4, Quaternion, Vector3 } from 'three'
import type { BufferGeometry } from 'three'
import type { Batch, Tint } from '../batch'
import { dome, flag, flagWave, footed, fplane, frustum, pick, plane, sbox, tone, tube, walls, wedge, windows } from '../propkit'
import type { PropBuilder, PropCtx } from '../propkit'

const WHITE = '#f4f6fa'
const DARK = '#2a2e36'
const STONE = '#b9a58c'
const MUD = '#c99a6b'
const TURQ = '#2bb7b0'
const WOOD = '#6b4a36'
const CHILE = '#b3261e'
const NM_YELLOW = '#f7c81e'
const NM_RED = '#b3261e'
const TX_BLUE = '#1f3f8a'
const TX_RED = '#c8322c'
const CALICHE = '#efe4cd'
const PALE = '#e2bf9c'
const RED_BED = '#b65d3d'
const RED_BED2 = '#c4704c'
const TALUS = '#d19a6c'
const TIN = '#b4bac0'
const FONT = '"Arial Black", Impact, system-ui, sans-serif'
const UP = -Math.PI / 2

/** The turn of a face that the oncoming drivers read. */
const against = (c: PropCtx): number => (-c.flow * Math.PI) / 2

/** The road a spanning prop stands beside: its far post and its middle, along the prop's +z. */
function reach(c: PropCtx): { far: number; mid: number; hw: number; off: number } {
  const hw = c.road?.halfW ?? 8
  const off = c.road ? Math.max(1.5, c.road.off) : 6
  return { far: off * 2 + hw * 2, mid: off + hw, hw, off }
}

function words(g: CanvasRenderingContext2D, text: string, size: number, x: number, y: number, tint: string): void {
  g.font = `900 ${Math.round(size)}px ${FONT}`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = tint
  g.fillText(text, x, y)
}

function star(g: CanvasRenderingContext2D, x: number, y: number, r: number, tint: string): void {
  g.fillStyle = tint
  g.beginPath()
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 5
    const rr = k % 2 ? r * 0.4 : r
    if (k) g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr)
    else g.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr)
  }
  g.closePath()
  g.fill()
}

function paintNewMexico(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.fillStyle = NM_YELLOW
  g.fillRect(-4, -4, w + 8, h + 8)
  g.strokeStyle = NM_RED
  g.lineWidth = 7
  g.strokeRect(8, 8, w - 16, h - 16)
  words(g, 'WELCOME TO', h * 0.19, w / 2, h * 0.2, NM_RED)
  words(g, 'NEW MEXICO', h * 0.47, w / 2, h * 0.52, NM_RED)
  words(g, 'LAND OF ENCHANTMENT', h * 0.18, w / 2, h * 0.84, '#1d6f6a')
}

function paintTexas(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.fillStyle = WHITE
  g.fillRect(-4, -4, w + 8, h + 8)
  g.fillStyle = TX_BLUE
  g.fillRect(-4, -4, w * 0.24 + 4, h + 8)
  star(g, w * 0.12, h * 0.5, Math.min(w * 0.1, h * 0.36), WHITE)
  g.fillStyle = TX_RED
  g.fillRect(w * 0.24, h * 0.72, w * 0.76 + 4, h * 0.28 + 4)
  words(g, 'WELCOME TO', h * 0.16, w * 0.62, h * 0.14, TX_BLUE)
  words(g, 'TEXAS', h * 0.42, w * 0.62, h * 0.45, TX_RED)
  words(g, 'THE LONE STAR STATE', Math.min(h * 0.15, w * 0.052), w * 0.62, h * 0.86, WHITE)
}

/** A band of stepped diamonds in turquoise, chile red and cream, as on a woven blanket. */
function paintWeave(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.fillStyle = '#f3e6c8'
  g.fillRect(-4, -4, w + 8, h + 8)
  g.fillStyle = NM_RED
  g.fillRect(-4, -4, w + 8, h * 0.14 + 4)
  g.fillRect(-4, h * 0.86, w + 8, h * 0.14 + 4)
  for (let i = 0; i < 4; i++) {
    const cx = (i + 0.5) * (w / 4)
    for (let s = 0; s < 3; s++) {
      g.fillStyle = s === 1 ? NM_RED : s ? '#f3e6c8' : '#1f9c96'
      const half = (w / 8) * (1 - s * 0.34)
      const tall = h * 0.3 * (1 - s * 0.34)
      g.beginPath()
      g.moveTo(cx - half, h / 2)
      g.lineTo(cx, h / 2 - tall)
      g.lineTo(cx + half, h / 2)
      g.lineTo(cx, h / 2 + tall)
      g.closePath()
      g.fill()
    }
  }
}

/** The flags of the two states, as `flag` wants them (six patches across, two or three down). */
const FLAG_NM = (i: number, j: number): Tint => ((i === 2 || i === 3) && j === 1 ? '#c8322c' : '#f2c230')
const FLAG_TX = (i: number, j: number): Tint => (i < 2 ? TX_BLUE : j < 1 ? WHITE : TX_RED)

// ------------------------------------------------------------------ the state line

/**
 * The state line. SPANS the road (off 5 to 8): two adobe pylons with vigas and a turquoise
 * band, and between them a board the whole road wide, 10.6 m clear. The cars coming read
 * WELCOME TO NEW MEXICO, LAND OF ENCHANTMENT; the back reads WELCOME TO TEXAS. text 'TX' swaps
 * the two. A yellow line is painted across the road under it.
 */
const stateLine: PropBuilder = (c) => {
  const b = c.b
  const { far, mid, hw } = reach(c)
  const texas = (c.text ?? 'NM').toUpperCase() === 'TX'
  for (const z of [0, far]) {
    footed(b, 5.4, 1.1, 5.4, 0, z, STONE)
    frustum(b, 4.6, 4.6, 12.2, 0, 1.1, z, MUD, 0.78, 0, 0.18)
    sbox(b, 4.0, 0.9, 4.0, 0, 13.75, z, tone(MUD, 1.07), 0)
    sbox(b, 2.6, 0.8, 2.6, 0, 14.6, z, tone(MUD, 1.07), 0)
    sbox(b, 3.95, 0.42, 3.95, 0, 10.6, z, TURQ, 0)
    for (const s of [-1, 1]) for (const u of [-1, 0, 1]) sbox(b, 0.9, 0.24, 0.24, s * 1.85, 12.5, z + u * 1.05, WOOD, 0)
    // A string of red chiles either side of the face the cars come to.
    for (const u of [-1, 1]) sbox(b, 0.24, 1.8, 0.24, -c.flow * 2.08, 8.3, z + u * 1.3, CHILE, 0)
    // A doorway let into the foot of it, in turquoise, and a woven band painted round its waist.
    plane(b, 1.5, 2.6, -c.flow * 2.32, 2.5, z, tone(TURQ, 0.7), against(c), 0.04)
    for (let k = 0; k < 4; k++) {
      const ry = (k * Math.PI) / 2
      c.art('hobbs.weave', 128, 48, paintWeave, 3.5, 1.3, Math.sin(ry) * 2.09, 6.2, z + Math.cos(ry) * 2.09, ry, 0.045)
    }
    b.cyl(0.06, 0.08, 4.6, 0, 17.2, z, '#c9d2da', 5)
  }
  flag(c, 0.08, 19.3, 0, 3.4, 2.1, texas ? FLAG_TX : FLAG_NM, 0, 6, texas ? 2 : 3, 0.4)
  flag(c, 0.08, 19.3, far, 3.4, 2.1, texas ? FLAG_NM : FLAG_TX, 0, 6, texas ? 3 : 2, 0.4)
  c.sway((w) => plane(w, 0.55, 0.55, 0.65, 18.3, (texas ? 0 : far) + 0.03, WHITE), flagWave(0.08, texas ? 0 : far, 3.4, 0, 0.4))
  // The board: a steel box between the pylons, a stepped crown over its middle.
  const bw = far - 3.4
  sbox(b, 0.5, 4.7, bw, 0, 12.95, mid, DARK, 0)
  sbox(b, 0.7, 0.9, bw * 0.42, 0, 15.7, mid, TURQ, 0)
  sbox(b, 0.7, 0.8, bw * 0.22, 0, 16.5, mid, tone(TURQ, 0.85), 0)
  for (const s of [-1, 1]) {
    // s = 1 is the face the cars come to.
    const nm = s > 0 !== texas
    c.art(nm ? 'hobbs.nm' : 'hobbs.tx', 800, 144, nm ? paintNewMexico : paintTexas, bw - 0.3, 4.4, -s * c.flow * 0.27, 12.95, mid, s * against(c))
  }
  // The line itself, across the road.
  c.art(
    'hobbs.line',
    256,
    16,
    (g, w, h) => {
      g.fillStyle = NM_YELLOW
      g.fillRect(-4, -4, w + 8, h + 8)
    },
    hw * 2,
    0.9,
    0,
    0.09,
    mid,
    against(c),
    UP,
  )
}

/**
 * WELCOME TO TEXAS, for the side of the road (off 17 or more): a board in the flag's colours on
 * a stone wall, a star standing on it, turned to meet the cars. Stands ON its origin.
 */
const texasSign: PropBuilder = (c) => {
  const b = c.b
  const ry = -c.flow * 1.0
  const sn = Math.sin(ry)
  const cs = Math.cos(ry)
  footed(b, 10.4, 1.2, 1.8, 0, 0, STONE, 0.14, ry)
  sbox(b, 9.4, 4.6, 0.34, 0, 3.5, 0, DARK, 0, ry)
  c.art('hobbs.txboard', 512, 248, paintTexas, 9.1, 4.3, sn * 0.19, 3.5, cs * 0.19, ry)
  for (const u of [-3.6, 3.6]) sbox(b, 0.3, 4.6, 0.3, u * cs - sn * 0.3, 2.3, -u * sn - cs * 0.3, '#8b949e', 0, ry)
  c.art('hobbs.star', 96, 96, (g, w, h) => star(g, w / 2, h * 0.53, w * 0.5, '#f2c230'), 2.6, 2.6, sn * 0.05, 7.0, cs * 0.05, ry)
  c.art('hobbs.star', 96, 96, (g, w, h) => star(g, w / 2, h * 0.53, w * 0.5, '#f2c230'), 2.6, 2.6, -sn * 0.05, 7.0, -cs * 0.05, ry + Math.PI)
}

// ------------------------------------------------------------------ the caprock

const SHAPES = new Map<string, BufferGeometry>()
const M4 = new Matrix4()
const PS = new Vector3()
const QT = new Quaternion()
const EU = new Euler()
const SC = new Vector3()

/**
 * One bed of a cliff: a six-sided ring with no top or bottom, r0 across at y0 and r1 at y1.
 * 12 triangles. Answers the radius it really stopped at (shapes are shared, so r1 is rounded):
 * start the next bed there and the two meet without a crack.
 */
function bed(b: Batch, x: number, z: number, y0: number, y1: number, r0: number, r1: number, tint: Tint, ry: number, shade = 0): number {
  if (y1 - y0 < 0.02) return r0
  const ratio = Math.round((r1 / r0) * 50) / 50
  const key = `bed${ratio}`
  let g = SHAPES.get(key)
  if (!g) {
    g = new CylinderGeometry(ratio, 1, 1, 6, 1, true)
    SHAPES.set(key, g)
  }
  b.add(g, M4.compose(PS.set(x, (y0 + y1) / 2, z), QT.setFromEuler(EU.set(0, ry, 0)), SC.set(r0, y1 - y0, r0)), tint, shade)
  return r0 * ratio
}

/** The top of a stack of beds: a six-sided lid, a little crowned. 6 triangles. */
function lid(b: Batch, x: number, z: number, y: number, r: number, tint: Tint, ry: number): void {
  let g = SHAPES.get('lid')
  if (!g) {
    g = new ConeGeometry(1, 1, 6, 1, true)
    SHAPES.set('lid', g)
  }
  b.add(g, M4.compose(PS.set(x, y + 0.2, z), QT.setFromEuler(EU.set(0, ry, 0)), SC.set(r, 0.4, r)), tint)
}

/**
 * A headland of the caprock's edge: red beds under a white caliche cap, a pale band between,
 * a talus apron at its foot. Its top stands at one height above the sea whatever ground it is
 * on (text: that height in metres, default 32), so a row of them down a hill keeps its bands
 * level and grows taller as the road drops. About 44 m along the road and 26 m deep. Stands ON
 * its origin: off 34 or more beside road a kart can leave.
 */
const bluff: PropBuilder = (c) => {
  const b = c.b
  const rim = Number(c.text) || 32
  const H = Math.max(4, (rim - c.y) / c.scale)
  // The cliff is the top of it, 11 m at the most; everything under that is slope.
  const cliff = Math.min(11, H * 0.5)
  const talTop = H - cliff
  const n = 5
  for (let k = 0; k < n; k++) {
    const r = 6.5 + c.r(k + 1) * 5
    const x = (k - (n - 1) / 2) * 9.5 + (c.r(k + 6) - 0.5) * 3
    const z = -3 - c.r(k + 11) * 6 + (k % 2 ? 2.5 : 0)
    const ry = c.r(k + 16) * 3
    const top = H - (k === 2 ? 0 : c.r(k + 21) * Math.min(1.6, cliff * 0.12))
    // Bed on bed, each ring starting where the one under it stopped: slope, red bed, the pale
    // band, red again drawing in, and the cap of caliche standing a little out over it.
    let rr = bed(b, x, z, -3, talTop, r * 1.07 + (talTop + 3) * 0.9, r * 1.07, k % 2 ? TALUS : tone(TALUS, 0.95), ry, 0.1)
    rr = bed(b, x, z, talTop, H - cliff * 0.48, rr, r * 1.01, k % 2 ? RED_BED : RED_BED2, ry, 0.12)
    rr = bed(b, x, z, H - cliff * 0.48, H - cliff * 0.39, rr, r * 1.03, PALE, ry)
    rr = bed(b, x, z, H - cliff * 0.39, H - cliff * 0.2, rr, r * 0.95, k % 2 ? RED_BED2 : RED_BED, ry)
    rr = bed(b, x, z, H - cliff * 0.2, top, rr, r, CALICHE, ry)
    lid(b, x, z, top, rr, c.theme.ground, ry)
    // Scrub on its top.
    if (c.r(k + 26) < 0.7) b.ball(1.3, 0.7, 1.1, x + (c.r(k + 31) - 0.5) * r, top + 0.5, z + (c.r(k + 36) - 0.5) * r, '#6b8446', 0, ry)
  }
  // Blocks of the cap that have come down.
  for (let k = 0; k < 3; k++) {
    const s = 1.2 + c.r(k + 20) * 1.4
    b.ball(s * 1.3, s * 0.8, s, (c.r(k + 43) - 0.5) * 40, s * 0.3, 8 + talTop * 0.8 + c.r(k + 46) * 6, k ? RED_BED2 : CALICHE, 0, c.r(k + 49) * 3)
  }
}

/**
 * An outlier the caprock left behind: a column of the red beds under a cap of caliche wider
 * than its neck, two lesser spires at its foot. 16 m tall, 9 m across the ground. Stands ON its
 * origin, and wants a wall between it and the road: the inside of a hairpin.
 */
const pinnacle: PropBuilder = (c) => {
  const b = c.b
  const spire = (x: number, z: number, h: number, r: number, ry: number) => {
    let rr = bed(b, x, z, -3, h * 0.2, r * 2.1, r * 1.2, TALUS, ry, 0.1)
    rr = bed(b, x, z, h * 0.2, h * 0.54, rr, r * 0.96, RED_BED, ry, 0.12)
    rr = bed(b, x, z, h * 0.54, h * 0.61, rr, r, PALE, ry)
    rr = bed(b, x, z, h * 0.61, h * 0.83, rr, r * 0.76, RED_BED2, ry)
    // The underside of the cap, in its own shadow, and the cap.
    rr = bed(b, x, z, h * 0.83, h * 0.85, rr, r * 1.1, tone(RED_BED, 0.7), ry)
    rr = bed(b, x, z, h * 0.85, h, rr, r * 1.02, CALICHE, ry)
    lid(b, x, z, h, rr, c.theme.ground, ry)
  }
  spire(0, 0, 16, 4.3, c.r(1) * 3)
  spire(5.6, -2.6, 10, 2.7, c.r(2) * 3)
  spire(-4.6, 2.8, 6.5, 2.2, c.r(3) * 3)
  for (let k = 0; k < 3; k++) {
    const s = 0.9 + c.r(k + 4) * 0.9
    const a = c.r(k + 7) * 6.28
    b.ball(s * 1.3, s * 0.8, s, Math.cos(a) * 8, s * 0.3, Math.sin(a) * 8, k ? RED_BED2 : CALICHE, 0, a)
  }
}

/** A red sand dune of the shinnery country, low and wide, scrub oak in clumps on it. 8 to 12 m across. */
const dune: PropBuilder = (c) => {
  const b = c.b
  const sand = pick(c, ['#d99a62', '#d18d58', '#dfa66e'] as const, 1)
  const r1 = 7 + c.r(2) * 5
  const h1 = 1.5 + c.r(3) * 1.7
  dome(b, r1, h1 + 0.7, 0, -0.7, 0, sand, 8, 0.12)
  dome(b, r1 * 0.68, h1 * 0.7 + 0.7, r1 * 0.8, -0.7, (c.r(4) - 0.5) * 5, tone(sand, 0.95), 8, 0.12)
  for (let k = 0; k < 5; k++) {
    const a = c.r(k + 5) * 6.28
    const d = (0.25 + c.r(k + 10) * 0.6) * r1
    const y = (h1 + 0.7) * Math.sqrt(Math.max(0.05, 1 - (d / r1) ** 2)) - 0.75
    const s = 0.9 + c.r(k + 15) * 0.8
    b.ball(s * 1.2, s * 0.62, s, Math.cos(a) * d, y + s * 0.3, Math.sin(a) * d, pick(c, ['#5f7a3e', '#6b8446', '#566e3a', '#7a8a4a'] as const, k + 20), 0, a)
  }
}

/** A soaptree yucca, New Mexico's flower: a shaggy trunk, one or two heads of blades, a tall stalk of cream bells. 4 to 6 m. */
const soaptree: PropBuilder = (c) => {
  const b = c.b
  const two = c.r(1) < 0.3
  // The height of the middle of the head: the trunk under it is shaggy with dead blades.
  const h = 2.4 + c.r(2) * 1.7
  const bark = '#6f5a44'
  tube(b, 0, -1.5, 0, 0, h - 0.6, 0, 0.24, bark, 5)
  const heads: [number, number][] = two ? [[-0.85, h + 0.55], [0.8, h]] : [[(c.r(3) - 0.5) * 0.3, h]]
  heads.forEach(([hx, hy], n) => {
    if (two) tube(b, 0, h - 1.7, 0, hx, hy - 1.2, 0, 0.22, bark, 4)
    // Last year's blades, hanging in a thatch under the green ones: wider at the top.
    b.cyl(0.42, 0.25, 1.5, hx, hy - 1.05, 0, '#a08c62', 5)
    // The head is a ball of stiff blades standing out every way: no palm's arching fronds.
    b.ball(0.74, 0.68, 0.74, hx, hy, 0, '#869e62', 0, c.r(4 + n) * 3)
    for (let k = 0; k < 12; k++) {
      const a = k * 2.4 + c.r(k + 5 + n * 20) * 0.5
      const tilt = 0.25 + (k / 11) * 1.5 + (c.r(k + 18 + n * 20) - 0.5) * 0.2
      const sx = Math.sin(a) * Math.sin(tilt)
      const sy = Math.cos(tilt)
      const sz = Math.cos(a) * Math.sin(tilt)
      b.cone(0.17, 1.3, hx + sx * 0.95, hy + sy * 0.95, sz * 0.95, k % 2 ? '#9db574' : '#78935a', 3, Math.atan2(sz, sy), 0, -Math.asin(sx))
    }
    if (n === 0 || c.r(40) < 0.5) {
      // The stalk, twice the head's height again, and its plume of cream bells.
      tube(b, hx, hy + 0.5, 0, hx, hy + 2.5, 0, 0.05, '#9a9462', 3)
      b.ball(0.3, 0.5, 0.3, hx, hy + 2.5, 0, '#f4eccf')
      b.ball(0.2, 0.8, 0.2, hx, hy + 3.0, 0, '#fbf6e0')
    }
  })
}

// ------------------------------------------------------------------ the old air base

/** A sailplane, its nose along `dir` on x: long thin wings, a pod and a boom, a T tail. `roll` leans it onto a wingtip. About 140 triangles. */
function sailplane(b: Batch, ox: number, oy: number, oz: number, dir: number, stripe: Tint, roll: number): void {
  b.ball(1.75, 0.44, 0.38, ox + dir * 1.3, oy + 0.58, oz, WHITE)
  b.ball(0.85, 0.3, 0.3, ox + dir * 1.65, oy + 0.84, oz, '#3b6b8a')
  tube(b, ox + dir * 0.2, oy + 0.58, oz, ox - dir * 4.7, oy + 0.8, oz, 0.13, WHITE, 5)
  sbox(b, 0.9, 1.35, 0.08, ox - dir * 4.6, oy + 1.42, oz, stripe, 0)
  sbox(b, 0.62, 0.06, 2.9, ox - dir * 4.6, oy + 2.1, oz, WHITE, 0)
  sbox(b, 0.98, 0.09, 15.4, ox + dir * 0.4, oy + 0.98, oz, WHITE, 0, 0, roll)
  for (const s of [-1, 1]) sbox(b, 1.0, 0.1, 1.5, ox + dir * 0.4, oy + 0.98 - Math.sin(roll) * s * 6.95, oz + Math.cos(roll) * s * 6.95, stripe, 0, 0, roll)
  b.cyl(0.24, 0.24, 0.14, ox + dir * 0.7, oy + 0.22, oz, DARK, 7, Math.PI / 2)
}

const STRIPES = ['#e02b2b', '#1f6fd6', '#f2a81e', '#2bb7b0', '#e0661c'] as const

/** A sailplane tied down on the grass, one wingtip on the ground, its nose the way the cars go. seed: its trim. Stands ON its origin: off 22 or more. */
const glider: PropBuilder = (c) => {
  const stripe = STRIPES[Math.abs(Math.floor(c.r(1) * 5 + c.seed)) % 5]
  sailplane(c.b, 0, 0, 0, c.flow, stripe, c.r(2) < 0.5 ? 0.115 : -0.115)
  // Tie-downs and a wing stand.
  c.b.cyl(0.05, 0.05, 0.5, c.flow * 0.4, 0.25, 3.2, '#8b949e', 4)
  c.b.cyl(0.05, 0.05, 0.5, c.flow * 0.4, 0.25, -3.2, '#8b949e', 4)
}

/**
 * The tow plane on the ground between flights: a yellow high-wing tug with a red tail, chocked,
 * its nose the way the cars go, a coil of tow rope by its wheel. 9 x 11 x 3.5 m. Stands ON its
 * origin: off 18 or more.
 */
const tug: PropBuilder = (c) => {
  const b = c.b
  const f = c.flow
  const yellow = '#f2c230'
  sbox(b, 4.4, 1.25, 1.1, f * 0.4, 1.75, 0, yellow, 0.15)
  tube(b, f * -1.8, 1.8, 0, f * -5.7, 2.0, 0, 0.36, yellow, 4)
  b.cyl(0.52, 0.6, 1.0, f * 3.0, 1.72, 0, '#3a3f4a', 7, 0, 0, Math.PI / 2)
  sbox(b, 0.1, 2.3, 0.2, f * 3.56, 1.72, 0, '#c9d2da', 0, 0, 0.5)
  sbox(b, 1.3, 0.62, 1.0, f * 0.7, 2.25, 0, '#27304a', 0)
  // The wing on top, its red band, and the struts that hold it.
  sbox(b, 1.75, 0.15, 11, f * 0.5, 2.68, 0, WHITE, 0)
  sbox(b, 0.5, 0.16, 11.05, f * 0.5, 2.69, 0, '#e02b2b', 0)
  for (const s of [-1, 1]) {
    tube(b, f * 0.6, 1.25, s * 0.5, f * 0.6, 2.62, s * 3.1, 0.05, '#3a3f4a', 3)
    tube(b, f * 1.0, 1.2, s * 0.5, f * 1.2, 0.36, s * 1.15, 0.06, '#3a3f4a', 3)
    b.cyl(0.36, 0.36, 0.22, f * 1.2, 0.36, s * 1.15, '#1c1e24', 7, Math.PI / 2)
    sbox(b, 0.3, 0.22, 0.4, f * 1.75, 0.11, s * 1.15, '#e02b2b', 0)
  }
  sbox(b, 1.0, 0.1, 3.5, f * -5.6, 2.05, 0, yellow, 0)
  sbox(b, 1.15, 1.45, 0.12, f * -5.7, 2.8, 0, '#e02b2b', 0)
  b.cyl(0.14, 0.14, 0.1, f * -5.6, 0.14, 0, '#1c1e24', 6, Math.PI / 2)
  tube(b, f * -5.6, 0.2, 0, f * -5.4, 1.75, 0, 0.04, '#3a3f4a', 3)
  b.cyl(0.5, 0.5, 0.16, f * -1.0, 0.08, 2.4, '#e9edf2', 7)
}

/**
 * A tow overhead: a yellow tug hauling a sailplane on a rope, circling 115 m out and 46 m up
 * round where it is placed, once in about 50 seconds. One draw call.
 */
const tow: PropBuilder = (c) => {
  const m = c.part((w) => {
    // The tug, its nose at +x.
    sbox(w, 5.4, 1.15, 1.05, 16.6, 0, 0, '#f2c230', 0.15)
    frustum(w, 1.0, 1.05, 3.2, 13.9, 0, 0, '#f2c230', 0.3)
    w.cyl(0.56, 0.62, 0.9, 19.7, 0, 0, '#3a3f4a', 7, 0, 0, Math.PI / 2)
    w.cyl(1.35, 1.35, 0.06, 20.2, 0, 0, '#aab2bb', 9, 0, 0, Math.PI / 2)
    sbox(w, 1.75, 0.14, 11.2, 17.2, 0.78, 0, WHITE, 0)
    sbox(w, 0.5, 0.15, 11.25, 17.2, 0.79, 0, '#e02b2b', 0)
    sbox(w, 1.4, 0.62, 0.95, 17.0, 0.5, 0, '#27304a', 0)
    sbox(w, 1.0, 0.1, 3.5, 12.0, 0.25, 0, '#f2c230', 0)
    sbox(w, 1.15, 1.45, 0.12, 11.9, 0.95, 0, '#e02b2b', 0)
    for (const s of [-1, 1]) {
      tube(w, 17.4, -0.4, s * 0.85, 17.7, -1.45, s * 1.05, 0.05, '#3a3f4a', 3)
      w.cyl(0.32, 0.32, 0.2, 17.7, -1.45, s * 1.05, '#1c1e24', 7, Math.PI / 2)
    }
    // The rope, and the sailplane on the end of it, a little low.
    tube(w, 11.4, 0, 0, -12.6, -1.25, 0, 0.04, '#e9edf2', 3)
    sailplane(w, -15.6, -2.0, 0, 1, '#e02b2b', 0)
  })
  m.scale.setScalar(c.scale)
  m.rotation.order = 'YXZ'
  const R = 115 * c.scale
  const up = 46 * c.scale
  const phase = c.r(2) * 6.28
  const cx = c.x
  const cy = c.y
  const cz = c.z
  c.animate((t) => {
    const a = phase + t * 0.125
    m.position.set(cx + Math.cos(a) * R, cy + up + Math.sin(t * 0.4) * 2.5, cz + Math.sin(a) * R)
    m.rotation.y = Math.atan2(-Math.cos(a), -Math.sin(a))
    m.rotation.x = 0.2
  })
}

/**
 * The air base's hangar, as the army left it in 1942: tin walls under a bowstring roof, tall
 * sliding doors standing open on the dark inside, lean-to offices down both sides, its name
 * across the gable (text, default HOBBS ARMY AIR FIELD). 54 x 30 x 13 m. Stands BEHIND its
 * origin: off 20 or more.
 */
const hangar: PropBuilder = (c) => {
  const b = c.b
  const W = 42
  const D = 30
  const eave = 7
  const zc = -D / 2
  const tin = pick(c, [TIN, '#bfc4c8', '#aab3b8'] as const, 1)
  const roofT = '#8f8a84'
  const body = walls(b, W, eave, D, tin, 0, zc)
  // The gable under the bow of the roof, in steps the roof hides.
  sbox(b, 36, 1.7, D, 0, eave + 0.85, zc, tin, 0)
  sbox(b, 24, 2.4, D, 0, eave + 2.9, zc, tin, 0)
  sbox(b, 12, 1.4, D, 0, eave + 4.8, zc, tin, 0)
  // The roof: six slabs along an arc, 6 m of rise over the 42 m.
  const R = (21 * 21 + 36) / 12
  const yc = eave + 6 - R
  const a1 = Math.asin(21.6 / R)
  for (let k = 0; k < 6; k++) {
    const a = -a1 + ((k + 0.5) * 2 * a1) / 6
    b.box((2 * a1 * R) / 6 + 0.3, 0.3, D + 1.4, Math.sin(a) * R, yc + Math.cos(a) * R, zc, k % 2 ? roofT : tone(roofT, 0.93), 0, 0, -a)
  }
  // The doors: the dark of the inside, four tall leaves run back to the sides, their track over them.
  fplane(b, body.front, 23, 6.2, 0, 3.1, '#1b2028', 0.06)
  for (const [u, w] of [[-13.6, 4.6], [-17.8, 4.2], [13.6, 4.6], [17.8, 4.2]]) {
    fplane(b, body.front, w, 6.2, u, 3.1, Math.abs(u) > 15 ? '#7f97a3' : '#8ea6b1', 0.1 + (Math.abs(u) > 15 ? 0 : 0.12))
    fplane(b, body.front, w - 1.6, 1.3, u, 4.6, '#56697a', 0.24)
  }
  sbox(b, W - 1, 0.45, 0.5, 0, 6.5, 0.2, '#5a6470', 0)
  // A sailplane's nose and one wing just inside the door.
  b.ball(1.5, 0.42, 0.36, 4.5, 0.62, -1.2, WHITE, 0, 0.5)
  sbox(b, 9, 0.09, 0.95, 3.4, 1.0, -2.6, WHITE, 0, 0.5)
  c.sign(c.text ?? 'HOBBS ARMY AIR FIELD', 24, 1.7, 0, 8.6, 0.09, { bg: 'none', fg: '#20242b', px: 96 })
  c.sign('1942', 5, 1.3, 0, 10.6, 0.09, { bg: 'none', fg: '#20242b' })
  // The offices, lean-to against each side, and a strip of orange and white squares on their eaves.
  for (const s of [-1, 1]) {
    const lean = walls(b, 6, 3.7, 22, tone(tin, 0.94), s * (W / 2 + 3), zc + 2)
    wedge(b, 22.6, 1.3, 6.6, s * (W / 2 + 3), 3.7, zc + 2, roofT, (s * Math.PI) / 2)
    windows(c, lean.front, -1.4, 1.4, 2.0, 1.2, 1.3, 2, 3 + s, { bars: true })
    windows(c, s > 0 ? lean.right : lean.left, -8, 8, 2.0, 1.3, 1.3, 5, 7 + s, { bars: true })
    c.art(
      'hobbs.checks',
      256,
      32,
      (g, w, h) => {
        for (let i = 0; i < 8; i++) {
          g.fillStyle = i % 2 ? '#f4f6fa' : '#f2761e'
          g.fillRect(i * (w / 8) - (i ? 0 : 4), -4, w / 8 + 4, h + 8)
        }
      },
      6,
      0.75,
      s * (W / 2 + 3),
      3.25,
      zc + 2 + 11.06,
    )
  }
  // A wind tee on the roof's crown.
  b.cyl(0.07, 0.07, 2.2, 0, eave + 7.1, -3, '#8b949e', 4)
  sbox(b, 3.4, 0.5, 0.5, 0, eave + 8.3, -3, '#f2761e', 0, 0.5)
  sbox(b, 0.5, 0.5, 2.6, -0.9, eave + 8.3, -2.5, '#f2761e', 0, 0.5)
}

/**
 * The air base's control tower: a timber frame with a boarded stair, a railed walk, a glass cab
 * with its panes leaning out, a strip of orange and white squares, a beacon and a mast. 17 m.
 * text is on the walk's skirt (default HOBBS TOWER). Stands ON its origin: off 20 or more.
 */
const controlTower: PropBuilder = (c) => {
  const b = c.b
  const top = 9.4
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    tube(b, sx * 2.5, -2, sz * 2.5, sx * 1.9, top, sz * 1.9, 0.16, '#8a6a4a', 4)
  }
  for (let k = 0; k < 3; k++) {
    const y0 = 0.3 + k * 3.0
    const r0 = 2.45 - k * 0.19
    const r1 = 2.45 - (k + 1) * 0.19
    tube(b, -r0, y0, r0, r1, y0 + 3, r1, 0.07, '#7a5a3c', 3)
    tube(b, r0, y0, -r0, -r1, y0 + 3, -r1, 0.07, '#7a5a3c', 3)
    tube(b, r0, y0, r0, r1, y0 + 3, -r1, 0.07, '#7a5a3c', 3)
    tube(b, -r0, y0, -r0, -r1, y0 + 3, r1, 0.07, '#7a5a3c', 3)
  }
  footed(b, 2.2, top, 2.2, 0, 0, '#e9e4d6', 0.2)
  const checks = (g: CanvasRenderingContext2D, w: number, h: number) => {
    for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) {
      g.fillStyle = (i + j) % 2 ? '#f4f6fa' : '#f2761e'
      g.fillRect(i * (w / 4) - (i ? 0 : 4), j * (h / 2) - (j ? 0 : 4), w / 4 + 4, h / 2 + 4)
    }
  }
  for (let k = 0; k < 4; k++) {
    const ry = (k * Math.PI) / 2
    c.art('hobbs.towerchecks', 128, 64, checks, 2.2, 1.1, Math.sin(ry) * 1.12, 8.2, Math.cos(ry) * 1.12, ry)
  }
  plane(b, 0.9, 2.0, 0, 1.0, 1.12, '#5a4632')
  // The walk and its rail.
  sbox(b, 6.0, 0.3, 6.0, 0, top + 0.15, 0, '#d9d2c0', 0)
  for (const s of [-1, 1]) {
    sbox(b, 6.0, 0.08, 0.08, 0, top + 1.3, s * 2.95, WHITE, 0)
    sbox(b, 0.08, 0.08, 6.0, s * 2.95, top + 1.3, 0, WHITE, 0)
    for (const u of [-1, 1]) sbox(b, 0.08, 1.0, 0.08, s * 2.95, top + 0.8, u * 2.95, WHITE, 0)
  }
  // The cab: glass leaning out under a wide flat roof.
  frustum(b, 3.3, 3.3, 2.5, 0, top + 0.3, 0, '#7fb2cc', 1.28, 0, 0.2)
  sbox(b, 3.4, 0.7, 3.4, 0, top + 0.65, 0, '#e9e4d6', 0)
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) tube(b, sx * 1.66, top + 1.0, sz * 1.66, sx * 2.1, top + 2.8, sz * 2.1, 0.07, WHITE, 3)
  sbox(b, 5.0, 0.3, 5.0, 0, top + 2.95, 0, '#e9e4d6', 0.1)
  sbox(b, 5.2, 0.16, 5.2, 0, top + 3.15, 0, '#f2761e', 0)
  // A beacon, a mast, an anemometer's arm.
  b.cyl(0.3, 0.36, 0.6, 1.2, top + 3.5, 1.2, '#3a3f4a', 6)
  sbox(c.glow, 0.5, 0.36, 0.5, 1.2, top + 3.95, 1.2, '#b8ffd0', 0)
  b.cyl(0.04, 0.07, 4.2, -1.3, top + 5.3, -1.0, '#c9d2da', 4)
  sbox(b, 1.4, 0.06, 0.06, -1.3, top + 6.6, -1.0, '#c9d2da', 0)
  const text = c.text ?? 'HOBBS TOWER'
  c.sign(text, 5.2, 0.8, 0, top - 0.35, 3.02, { bg: '#e9e4d6', fg: '#20242b' })
  c.sign(text, 5.2, 0.8, -c.flow * 3.02, top - 0.35, 0, { bg: '#e9e4d6', fg: '#20242b', ry: against(c) })
  sbox(b, 6.0, 0.9, 6.0, 0, top - 0.35, 0, '#d9d2c0', 0)
}

/**
 * The runway's paint, laid flat on the road: place at off 2 to 4 on a LEVEL straight. text
 * picks it: 'KEYS' the threshold's bars, 'AIM' the two aiming blocks, 'LIGHTS' a run of edge
 * lamps down both sides for 60 m, 'APRON' 18 m of concrete from the road's edge back across the
 * run-off on the prop's own side, anything else a runway's number ('9', '27', '9R').
 */
const runway: PropBuilder = (c) => {
  const { mid, hw, off } = reach(c)
  const what = (c.text ?? 'KEYS').toUpperCase()
  const ry = against(c)
  if (what === 'LIGHTS') {
    for (let k = 0; k < 6; k++) {
      const x = -25 + k * 10
      for (const z of [off - 0.9, off + hw * 2 + 0.9]) {
        sbox(c.b, 0.14, 0.34, 0.14, x, 0.17, z, '#5a6470', 0)
        sbox(c.glow, 0.24, 0.16, 0.24, x, 0.42, z, k % 3 === 2 ? '#ffd27a' : '#f4fbff', 0)
      }
    }
    return
  }
  if (what === 'APRON') {
    // A concrete apron from the road's edge back across the run-off, a taxi line down its middle.
    c.art(
      'hobbs.apron',
      128,
      144,
      (g, w, h) => {
        g.fillStyle = '#b3ad9e'
        g.fillRect(-4, -4, w + 8, h + 8)
        g.strokeStyle = '#8f8a7d'
        g.lineWidth = 2
        for (let x = w / 4; x < w; x += w / 4) g.strokeRect(x, -6, 0.01, h + 12)
        for (let y = h / 4; y < h; y += h / 4) g.strokeRect(-6, y, w + 12, 0.01)
        g.fillStyle = '#e8b820'
        g.fillRect(w / 2 - 2.5, -4, 5, h + 8)
        g.fillStyle = '#a39d8e'
        g.fillRect(-4, -4, 7, h + 8)
        g.fillRect(w - 3, -4, 7, h + 8)
      },
      18,
      17.4,
      0,
      0.045,
      off - 9.1,
      0,
      UP,
    )
    return
  }
  if (what === 'KEYS') {
    c.art(
      'hobbs.keys',
      256,
      64,
      (g, w, h) => {
        g.fillStyle = '#f4f2ea'
        for (let i = 0; i < 8; i++) {
          const x = (i + (i < 4 ? 0.14 : 0.34)) * (w / 8)
          g.fillRect(x, 2, (w / 8) * 0.52, h - 4)
        }
      },
      hw * 2 - 2.4,
      11,
      0,
      0.05,
      mid,
      ry,
      UP,
    )
    return
  }
  if (what === 'AIM') {
    c.art(
      'hobbs.aim',
      128,
      64,
      (g, w, h) => {
        g.fillStyle = '#f4f2ea'
        g.fillRect(w * 0.1, 2, w * 0.2, h - 4)
        g.fillRect(w * 0.7, 2, w * 0.2, h - 4)
      },
      hw * 2 - 2.4,
      13,
      0,
      0.05,
      mid,
      ry,
      UP,
    )
    return
  }
  c.sign(what, what.length > 1 ? 9 : 5, 10, 0, 0.05, mid, { bg: 'none', fg: '#f4f2ea', ry, rx: UP, px: 128 })
}

// ------------------------------------------------------------------ the roadrunner

/**
 * A roadrunner three storeys tall on a stone plinth, at full stretch the way the cars go: the
 * town's roadside giant. text is on the plinth (default HOBBS). 16 x 4.6 x 13 m. Stands ON its
 * origin: off 20 or more.
 */
const roadrunner: PropBuilder = (c) => {
  const b = c.b
  const f = c.flow
  // The bird is drawn at two thirds of its size and blown up by K, standing on the plinth's top.
  const K = 1.5
  const y0 = 2.4
  const brown = '#94704a'
  const dark = '#5c4330'
  const cream = '#efe2c4'
  const leg = '#7d8894'
  footed(b, 9.0, y0, 4.2, 0, 0, STONE)
  sbox(b, 9.4, 0.3, 4.6, 0, y0 - 0.12, 0, tone(STONE, 0.86), 0)
  const text = c.text ?? 'HOBBS'
  for (const s of [-1, 1]) c.sign(text, 7.4, 1.5, 0, 1.2, s * 2.11, { bg: TURQ, fg: '#ffffff', sub: 'ROADRUNNER COUNTRY', ry: s > 0 ? 0 : Math.PI })
  const T = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number, tint: Tint, seg: number) =>
    tube(b, f * ax * K, y0 + ay * K, az * K, f * bx * K, y0 + by * K, bz * K, r * K, tint, seg)
  const B = (sx: number, sy: number, sz: number, x: number, y: number, z: number, tint: Tint, detail = 0) => b.ball(sx * K, sy * K, sz * K, f * x * K, y0 + y * K, z * K, tint, detail)
  // The standing leg and the one thrown forward.
  T(-0.2, 3.1, 0.3, -1.0, 1.7, 0.3, 0.13, leg, 5)
  T(-1.0, 1.7, 0.3, 0.1, 0.08, 0.3, 0.11, leg, 5)
  T(0.3, 3.1, -0.3, 1.5, 2.2, -0.3, 0.13, leg, 5)
  T(1.5, 2.2, -0.3, 2.3, 1.0, -0.3, 0.11, leg, 5)
  for (const [tx, tz] of [[0.9, 0], [0.6, 0.45], [0.6, -0.45], [-0.5, 0]]) {
    T(0.1, 0.08, 0.3, 0.1 + tx, 0.08, 0.3 + tz, 0.07, leg, 3)
    T(2.3, 1.0, -0.3, 2.3 + tx * 0.8, 0.75, -0.3 + tz, 0.07, leg, 3)
  }
  // The body: brown over a pale belly, a wing folded on each side.
  B(2.0, 1.0, 0.85, 0, 3.75, 0, brown, 1)
  B(1.7, 0.7, 0.75, 0.25, 3.35, 0, cream, 1)
  for (const s of [-1, 1]) {
    B(1.35, 0.62, 0.2, -0.3, 3.95, s * 0.78, dark)
    for (let k = 0; k < 3; k++) B(0.16, 0.12, 0.05, -0.9 + k * 0.6, 4.05, s * 0.97, cream)
  }
  // The tail, long and cocked up, white at its tips.
  for (const s of [-1, 0, 1]) {
    const drop = Math.abs(s) * 0.25
    T(-1.5, 3.9, s * 0.15, -4.7, 5.9 - drop, s * 0.55, 0.2, s ? dark : brown, 4)
    T(-4.7, 5.9 - drop, s * 0.55, -5.2, 6.2 - drop, s * 0.62, 0.2, cream, 4)
  }
  // The neck stretched out, the head, the shaggy crest, the beak.
  T(1.4, 4.0, 0, 2.7, 5.5, 0, 0.34, brown, 6)
  T(1.5, 3.75, 0, 2.75, 5.2, 0, 0.3, cream, 6)
  B(0.8, 0.52, 0.48, 3.05, 5.75, 0, brown, 1)
  for (let k = 0; k < 4; k++) T(3.1 - k * 0.2, 6.1, 0, 2.5 - k * 0.3, 7.0 - k * 0.12, 0, 0.09, dark, 3)
  b.cone(0.2 * K, 1.7 * K, f * 4.5 * K, y0 + 5.7 * K, 0, '#3a3f4a', 5, 0, 0, (-f * Math.PI) / 2)
  for (const s of [-1, 1]) {
    B(0.15, 0.15, 0.06, 3.3, 5.9, s * 0.44, WHITE)
    B(0.08, 0.08, 0.05, 3.34, 5.9, s * 0.48, '#15171c')
    // The bare skin behind the eye, blue running to orange.
    B(0.2, 0.09, 0.04, 2.95, 5.92, s * 0.46, '#4aa3d6')
    B(0.14, 0.08, 0.04, 2.68, 5.9, s * 0.42, '#f2761e')
  }
}

export const PROPS: Record<string, PropBuilder> = {
  state_line: stateLine,
  texas_sign: texasSign,
  bluff,
  pinnacle,
  dune,
  soaptree,
  glider,
  tug,
  tow,
  hangar,
  control_tower: controlTower,
  runway,
  roadrunner,
}
