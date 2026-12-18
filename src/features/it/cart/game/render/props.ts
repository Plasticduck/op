// The scenery: every prop a track can place by a plain name ('windmill', 'oak'). Still things
// go into one shared batch; the handful that move (windmills, pumpjacks, turbines) get meshes
// of their own. Towns and trackside furniture are in props/town.ts and props/side.ts; the
// catalogue of all of them is docs/mighty-kart/PROPS.md.
import type { BufferGeometry } from 'three'
import type { PropKind } from '../types'
import { hash2 } from '../sim/mathx'
import { Batch } from './batch'
import { awning, cornice, cow, crowd, door, flag, footed, fplane, gable, glass, isDusk, makeCtx, part as kitPart, pick, plane, sbox, solidAt, strung, tiers, tone, tube, walls, wedge, windows } from './propkit'
import type { PropBuilder, PropCtx, PropSink } from './propkit'
import { REGISTRY } from './props/index'

export { finishProps, newPropSink } from './propkit'
export type { PropSink } from './propkit'

const part = kitPart
const warned = new Set<string>()

/** Every prop built in this file, by its plain name (the prop sheet lists them; 'bridge' and 'cavemouth' are built by the course itself). */
export const BASE_PROPS: PropKind[] = [
  'billboard', 'watertower', 'fence', 'pole', 'sign', 'grandstand', 'tirewall', 'arch', 'cone', 'lamp',
  'windmill', 'cotton', 'elevator', 'barn', 'haybale', 'mound',
  'pumpjack', 'tank', 'derrick', 'tower',
  'yucca', 'pricklypear', 'mesquite', 'rock', 'butte', 'skull',
  'oak', 'bluebonnets', 'silo',
  'stalagmite', 'crystal', 'lantern',
  'turbine',
  'pine', 'snowdrift', 'cattle',
  'house', 'shop', 'vacuum',
]

/** One cow as a mesh of its own (the ones that wander across the road). */
export function cowGeometry(coat: string, patch: string): BufferGeometry {
  const b = new Batch()
  cow(b, 0, 0, 0, coat, patch)
  return b.build()
}

const SIDING = ['#e9dcc3', '#c9d6e3', '#e3c9c0', '#d6dcc3', '#f1efe8', '#e8d9a8'] as const
const ROOFS = ['#8a4a3a', '#5b6470', '#6b5a45', '#4a4f58'] as const
const LEAF = ['#3f7a3c', '#4a8a44', '#356b35', '#467f3a', '#3a7244'] as const

/**
 * The props of this file that are built with the kit (words on the shared sheet, crowds that
 * bob, wires that link up). Each stands on its origin and faces +z, as it always did.
 */
const BUILT: Record<string, PropBuilder> = {
  /** A roadside billboard: the Mighty Wash logo, or text. Lit from its catwalk. */
  billboard: (c) => {
    const b = c.b
    for (const u of [-3.4, 3.4]) {
      footed(b, 0.5, 6.2, 0.5, u, -0.2, '#5a5148', 0.2)
      tube(b, u, 5.4, -0.3, u, 0, -2.6, 0.1, '#5a5148', 4)
      tube(b, u, 9.6, -0.2, u, 5.4, -0.9, 0.07, '#5a5148', 3)
    }
    sbox(b, 10.6, 5.2, 0.3, 0, 7.6, 0, '#f6f4ee', 0)
    sbox(b, 11.0, 0.32, 0.5, 0, 10.3, 0, '#1f6fd6', 0)
    sbox(b, 11.0, 0.32, 0.5, 0, 4.9, 0, '#e02b2b', 0)
    sbox(b, 10.8, 0.1, 1.1, 0, 4.7, 0.7, '#6a7385', 0)
    for (const u of [-3.4, 0, 3.4]) {
      tube(b, u, 4.75, 1.1, u, 5.15, 1.7, 0.04, '#3a3f4a', 3)
      c.glow.box(0.6, 0.14, 0.22, u, 5.2, 1.7, '#fff1b8')
    }
    if (!c.text || c.text === 'MIGHTY WASH') c.logo(9.8, 0, 7.6, 0.17)
    else c.sign(c.text, 10, 4.6, 0, 7.6, 0.17, { bg: '#f6f4ee', fg: '#e02b2b', px: 192 })
  },

  /** The classic four-legged water tower, the town's name round its tank. 25 m. */
  watertower: (c) => {
    const b = c.b
    const steel = '#9aa3ad'
    for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      // Each leg starts 2.4 m under the ground, on the same line: a tower on a slope still stands on all four.
      tube(b, sx * 3.32, -2.4, sz * 3.32, sx * 2.3, 18, sz * 2.3, 0.24, steel, 5)
      for (const y of [6, 12]) {
        const r0 = 3.2 - (0.9 * y) / 18
        tube(b, sx * r0, y, sz * r0, -sx * r0, y, sz * r0, 0.08, steel, 3)
        tube(b, sx * r0, y, sz * r0, sx * r0, y, -sz * r0, 0.08, steel, 3)
      }
      tube(b, sx * 3.2, 0.2, sz * 3.2, -sx * 2.9, 6, sz * 2.9, 0.04, steel, 3)
      tube(b, sx * 2.9, 6, sz * 2.9, sx * 2.6, 12, -sz * 2.6, 0.04, steel, 3)
    }
    b.cyl(0.5, 0.5, 20, 0, 8, 0, '#8b949e', 6)
    b.cyl(4.6, 2.2, 1.6, 0, 17.2, 0, '#dfe5ea', 14)
    b.cyl(4.6, 4.6, 5, 0, 20.5, 0, '#eef1f4', 14)
    b.cyl(5.1, 5.1, 0.14, 0, 18.1, 0, steel, 14)
    b.cyl(0.2, 4.6, 2, 0, 24, 0, '#c9d2da', 14)
    b.cyl(4.75, 4.75, 0.5, 0, 22.4, 0, '#1f6fd6', 14)
    const name = c.text ?? 'MIGHTY WASH'
    const w = Math.min(4.6 * 1.45, name.length * 1.35)
    // A driver sees the tower from up the road long before he is level with it: the name is swung 35 degrees to meet the cars.
    const ry = -c.flow * 0.6
    c.band(name, 4.67, w, 1.9, 0, 20.3, 0, { bg: 'none', fg: '#e02b2b', px: 96, ry })
    c.band(name, 4.67, w, 1.9, 0, 20.3, 0, { bg: 'none', fg: '#e02b2b', px: 96, ry: ry + Math.PI })
    c.glow.box(0.3, 0.3, 0.3, 0, 25.1, 0, '#ff3a2a')
  },

  /** A power pole. A run of them (count and step) is strung with wires, each to the one before it. */
  pole: (c) => {
    const b = c.b
    b.cyl(0.14, 0.2, 9.5, 0, 4.75, 0, '#6b5340', 6)
    sbox(b, 0.18, 0.18, 2.6, 0, 8.6, 0, '#6b5340', 0)
    for (const z of [-1.1, 1.1]) sbox(b, 0.12, 0.26, 0.12, 0, 8.82, z, '#c9d2da', 0)
    strung(c, 'pole', [[0, 8.95, -1.1], [0, 8.95, 1.1]], 110, 2.0, 0.03, '#22262e')
  },

  /** A yellow sign on a post, facing the road. text is what it says. */
  sign: (c) => {
    sbox(c.b, 0.16, 2.6, 0.16, 0, 1.3, -0.06, '#8b949e', 0)
    sbox(c.b, 3.14, 1.54, 0.1, 0, 2.9, 0, '#22262e', 0)
    c.sign(c.text ?? 'SLOW', 3.0, 1.4, 0, 2.9, 0.06, { bg: '#f2c230', fg: '#22262e', border: '#22262e', px: 96 })
  },

  /** A covered stand of fans, every one of them bobbing. The logo on the roof's edge, or text. */
  grandstand: (c) => {
    const b = c.b
    const w = 16
    const rows = 5
    footed(b, w, 0.9, 7.6, 0, -2.8, '#aab1ba', 0.15)
    fplane(b, { x: 0, z: 1.0, ry: 0 }, w, 0.5, 0, 0.5, '#e02b2b', 0.03)
    tiers(b, w, rows, 0, 0.9, 0.9, 0.8, 1.4, '#b9c0c9')
    crowd(c, -w / 2 + 0.4, w / 2 - 0.4, 0.9, 0.9, rows, 0.8, 1.4, 10, 0.82, 1.08)
    for (const u of [-7.8, 0, 7.8]) {
      footed(b, 0.3, 9.2, 0.3, u, -6.5, '#6a7385', 0.15)
      tube(b, u, 9.1, -6.5, u, 8.0, 1.9, 0.11, '#6a7385', 4)
      tube(b, u, 6.2, -6.5, u, 8.75, -3, 0.07, '#6a7385', 3)
    }
    sbox(b, w + 0.8, 0.2, 9.4, 0, 8.7, -2.3, '#1f6fd6', 0, 0, 0.12)
    sbox(b, w + 0.8, 0.8, 0.22, 0, 7.75, 2.3, '#f4f6fa', 0)
    if (c.text) c.sign(c.text, 9, 0.66, 0, 7.75, 2.43, { bg: '#f4f6fa', fg: '#e02b2b' })
    else for (const u of [-5, 0, 5]) c.logo(1.9, u, 7.75, 2.43)
    // The back wall comes right down to the ground (and into it): nobody sees the tiers from behind.
    footed(b, w, 9.1, 0.2, 0, -6.7, '#1a5fbf', 0.1)
    for (const s of [-1, 1]) wedge(b, 1.4, 0.9, 2.2, s * (w / 2 + 0.7), 0, 0.2, '#9aa1aa', Math.PI)
  },

  /** A feather banner on a pole, fluttering toward the road. seed picks red or blue. */
  arch: (c) => {
    c.b.cyl(0.1, 0.13, 7, 0, 3.5, 0, '#c9d2da', 6)
    const tint = Math.abs(c.seed) % 2 ? '#e02b2b' : '#1f6fd6'
    flag(c, 0, 6.9, 0.1, 2.2, 1.3, [tint, '#f4f6fa', tint], -Math.PI / 2, 4, 3, 0.3)
  },

  /** A live oak: a short thick trunk, heavy limbs, a wide dark crown. */
  oak: (c) => {
    const b = c.b
    b.cyl(0.5, 0.85, 2.8, 0, 1.4, 0, '#5a4636', 7)
    const limbs: [number, number, number][] = [[2.8, 4.3, 0.6], [-2.7, 4.4, -0.8], [0.4, 4.6, -2.4], [-0.3, 4.5, 2.3]]
    for (const [lx, ly, lz] of limbs) tube(b, 0, 2.4, 0, lx, ly, lz, 0.26, '#5a4636', 5)
    b.ball(4.4, 2.3, 4.0, 0, 6.0, 0, pick(c, LEAF, 1), 1, c.r(2) * 3)
    for (let k = 0; k < limbs.length; k++) {
      const [lx, ly, lz] = limbs[k]
      b.ball(2.5 + c.r(k + 3) * 0.7, 1.6 + c.r(k + 7) * 0.4, 2.4 + c.r(k + 11) * 0.7, lx * 1.1, ly + 0.5, lz * 1.1, pick(c, LEAF, k + 15), 0, c.r(k + 20) * 3)
    }
    b.ball(4.0, 0.8, 3.6, 0, 4.5, 0, '#2c5a2e', 0, c.r(30))
  },

  /** A mesquite: several thin leaning stems under a low, lacy crown. Grey-green under snow. */
  mesquite: (c) => {
    const b = c.b
    const leaf = c.theme.weather === 'snow' ? '#7f8f86' : '#6f8f4e'
    const stems: [number, number, number][] = [[0.9, 1.9, 0.2], [-0.8, 1.8, 0.5], [0.1, 2.0, -0.9]]
    for (const [lx, ly, lz] of stems) {
      tube(b, 0, 0, 0, lx * 0.5, ly * 0.55, lz * 0.5, 0.13, '#5a4636', 4)
      tube(b, lx * 0.5, ly * 0.55, lz * 0.5, lx, ly, lz, 0.09, '#5a4636', 4)
    }
    b.ball(1.5, 0.7, 1.3, 0.9, 2.3, 0.2, leaf, 0, c.r(1) * 3)
    b.ball(1.3, 0.6, 1.2, -0.9, 2.2, 0.6, tone(leaf, 0.88), 0, c.r(2) * 3)
    b.ball(1.2, 0.6, 1.3, 0.1, 2.5, -1.0, tone(leaf, 1.08), 0, c.r(3) * 3)
    b.ball(1.0, 0.45, 1.0, 0, 2.0, 0, tone(leaf, 0.8), 0, c.r(4) * 3)
  },

  /** A pine, four skirts of needles; snow on its boughs where the theme is snow. */
  pine: (c) => {
    const b = c.b
    const snow = c.theme.weather === 'snow'
    const green = pick(c, ['#2f5f46', '#2a5540', '#35684a'] as const, 1)
    b.cyl(0.22, 0.32, 1.8, 0, 0.9, 0, '#5a4636', 6)
    for (let k = 0; k < 4; k++) {
      const rad = 2.3 - k * 0.5
      const y = 2.3 + k * 1.45
      b.cone(rad, 2.5, 0, y, 0, k % 2 ? tone(green, 0.9) : green, 7, 0, c.r(k) * 2)
      if (snow) b.cone(rad * 0.74, 1.2, 0, y + 0.75, 0, '#f4f7fb', 7, 0, c.r(k) * 2)
    }
  },

  /** A few head of cattle: Herefords and black Angus, standing about. */
  cattle: (c) => {
    for (let k = 0; k < 4; k++) {
      const hereford = c.r(k) < 0.5
      cow(c.b, (c.r(k + 10) - 0.5) * 9, (c.r(k + 20) - 0.5) * 7, c.r(k + 30) * 6.28, hereford ? '#8a3a26' : '#22262e', hereford ? '#f4f6fa' : '#22262e')
    }
  },

  /** A small frame house: a gable to the road, a porch, a chimney. */
  house: (c) => {
    const b = c.b
    const paint = pick(c, SIDING, 1)
    const roofT = pick(c, ROOFS, 2)
    const W = walls(b, 8, 3.4, 7, paint, 0, 0)
    sbox(b, 8.2, 0.4, 7.2, 0, 0.2, 0, '#8a8478', 0)
    gable(b, 8, 7, 3.4, 2.3, roofT, paint, 0.5)
    fplane(b, W.front, 0.9, 0.7, 0, 4.6, tone(paint, 0.7), 0.05)
    door(c, W.front, -1.6, 1.0, 2.1, pick(c, ['#6b4a36', '#7a2f2a', '#2f5d4f', '#27405e'] as const, 3), { pane: true, v: 0.3 })
    windows(c, W.front, 1.8, 1.8, 2.0, 1.7, 1.3, 1, 4, { bars: true, lit: 0.7 })
    for (const f of [W.left, W.right]) windows(c, f, -1.6, 1.6, 2.0, 1.0, 1.3, 2, f.ry + 5)
    windows(c, W.back, -2, 2, 2.0, 1.0, 1.3, 2, 9)
    // The porch: a slab, a lean-to roof on two posts.
    sbox(b, 8, 0.3, 2, 0, 0.15, 4.4, '#b9b3a4', 0)
    wedge(b, 4.4, 0.6, 2.0, -1.6, 2.9, 4.45, roofT)
    for (const u of [-3.6, 0.4]) sbox(b, 0.14, 2.6, 0.14, u, 1.6, 5.2, '#efe9dc', 0)
    sbox(b, 0.8, 2.6, 0.7, 2.6, 5.0, -1.5, '#8f4a3a', 0.15)
  },

  /** A single-storey shop: glass to the road, a striped awning, text on its sign. */
  shop: (c) => {
    const b = c.b
    const paint = pick(c, ['#d6c9b0', '#c0b6a6', '#b9c6c9', '#b5654a', '#a5503c'] as const, 1)
    const col = pick(c, ['#e02b2b', '#1f6fd6', '#3bb273', '#e0a526'] as const, 2)
    const W = walls(b, 13, 4.8, 8, paint, 0, 0)
    cornice(b, W.front, 13, 5.05, '#8b7a66', 0.3, 0.4)
    plane(b, 12.5, 7.5, 0, 4.83, 0, '#4a4d55', 0, -Math.PI / 2)
    sbox(b, 1.6, 0.8, 1.3, 3, 5.2, -1.5, '#9aa3ad', 0.2)
    fplane(b, W.front, 11.6, 2.9, 0, 1.55, tone(paint, 0.6), 0.03)
    for (const u of [-3.4, 3.4]) {
      const [g, glows] = glass(c, u, 0.8)
      fplane(glows ? c.glow : b, W.front, 4.4, 2.1, u, 1.7, g, 0.07)
    }
    door(c, W.front, 0, 1.2, 2.4, '#3a3f4a', { pane: true, out: 0.06, frame: tone(paint, 0.6) })
    awning(b, W.front, 0, 3.4, 12.4, 1.6, 0.6, [col, '#f4f1e6'], 10)
    if (c.text) {
      sbox(b, 8.4, 0.95, 0.14, 0, 4.1, 4.07, '#22262e', 0)
      c.sign(c.text, 8.2, 0.8, 0, 4.1, 4.15, { bg: '#f6f4ee', fg: '#22262e' })
    }
    door(c, W.back, 2, 1.0, 2.1, '#5a5f6a')
  },

  /** A red barn with white trim, its doors crossed, a silo at its side. */
  barn: (c) => {
    const b = c.b
    const red = pick(c, ['#a8322a', '#8f2a24', '#b03a2e'] as const, 1)
    const W = walls(b, 9, 5, 12, red, 0, 0)
    gable(b, 9, 12, 5, 3.3, '#5b6470', red, 0.5)
    for (const f of [W.front, W.back]) {
      fplane(b, f, 3.4, 3.8, 0, 1.9, '#f4f6fa', 0.04)
      fplane(b, f, 3.0, 3.5, 0, 1.75, tone(red, 0.72), 0.08)
      fplane(b, f, 0.1, 3.5, 0, 1.75, '#f4f6fa', 0.11)
      fplane(b, f, 1.3, 1.3, 0, 6.3, '#f4f6fa', 0.04)
      fplane(b, f, 1.0, 1.0, 0, 6.3, '#3a2a22', 0.08)
    }
    for (const f of [W.left, W.right]) windows(c, f, -3.6, 3.6, 2.6, 0.9, 0.9, 3, f.ry, { frame: '#f4f6fa', lit: 0.2 })
    sbox(b, 9.2, 0.3, 12.2, 0, 4.9, 0, '#f4f6fa', 0)
    b.cyl(1.6, 1.6, 11, 7, 3.5, -2, '#c9d2da', 10)
    for (const y of [3, 6]) b.cyl(1.65, 1.65, 0.12, 7, y, -2, '#9aa3ad', 10)
    b.cyl(0.2, 1.6, 1.4, 7, 9.7, -2, '#9aa3ad', 10)
  },
}

export function addProp(sink: PropSink, kind: PropKind, x: number, y: number, z: number, yaw: number, scale = 1, text?: string, seed = 0, road: PropCtx['road'] = null): void {
  // Still shapes go in the batch of the square of the map the prop stands in.
  const b = solidAt(sink, x, z)
  const glow = sink.glow
  const theme = sink.theme
  const r = (k: number) => hash2(Math.round(x * 3.1) + k * 17 + seed, Math.round(z * 2.7) - k * 5)
  b.at(x, y, z, yaw, scale)
  glow.at(x, y, z, yaw, scale)
  const sy = Math.sin(yaw)
  const cy = Math.cos(yaw)
  /** A prop-local point in the world. */
  const world = (lx: number, ly: number, lz: number): [number, number, number] => [x + (lx * cy + lz * sy) * scale, y + ly * scale, z + (-lx * sy + lz * cy) * scale]

  // A prop built with the kit: one of this file's, or one from the files in props/
  // ('town.gas_station', 'waco.suspension_tower').
  const build = BUILT[kind] ?? REGISTRY[kind]
  if (build) {
    const ctx = makeCtx(sink, x, y, z, yaw, scale, text, seed, r, road)
    ctx.b = b
    build(ctx)
    b.reset()
    glow.reset()
    return
  }

  switch (kind) {
    // ------------------------------------------------------------ everywhere
    case 'fence':
      b.box(0.18, 1.3, 0.18, -1.6, 0.65, 0, '#6b5a45')
      b.box(3.4, 0.08, 0.06, 0, 1.1, 0, '#8a7a66')
      b.box(3.4, 0.08, 0.06, 0, 0.7, 0, '#8a7a66')
      b.box(3.4, 0.08, 0.06, 0, 0.3, 0, '#8a7a66')
      break
    case 'tirewall':
      // Two stacks of three tyres, the middle one painted: each tyre a band standing proud of
      // the dark core, so the gaps between them read, and a hole down the top.
      for (let s = 0; s < 2; s++) {
        const x = s * 1.12
        tube(b, x, 0, 0, x, 0.9, 0, 0.47, '#101216', 8)
        for (let t = 0; t < 3; t++) tube(b, x, 0.02 + t * 0.3, 0, x, 0.28 + t * 0.3, 0, 0.55, t === 1 ? (s ? '#e02b2b' : '#f4f6fa') : '#22262e', 8)
        b.cyl(0.55, 0.55, 0.02, x, 0.9, 0, '#2a2e36', 8)
        b.cyl(0.3, 0.3, 0.02, x, 0.905, 0, '#0c0d10', 6)
      }
      break
    case 'cone':
      b.box(0.5, 0.06, 0.5, 0, 0.03, 0, '#ff6a1a')
      b.cyl(0.05, 0.2, 0.7, 0, 0.4, 0, '#ff6a1a', 6)
      b.cyl(0.11, 0.15, 0.14, 0, 0.42, 0, '#f4f6fa', 6)
      break
    case 'lamp':
      b.cyl(0.1, 0.16, 7, 0, 3.5, 0, '#3a3f4a', 6)
      b.box(0.14, 0.14, 1.8, 0, 6.9, 0.8, '#3a3f4a')
      glow.box(0.5, 0.18, 0.8, 0, 6.8, 1.5, '#fff1b8')
      break

    // ------------------------------------------------------------ plains and farms
    case 'windmill': {
      for (const [lx, lz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) b.box(0.14, 10.2, 0.14, lx * 0.75, 5, lz * 0.75, '#9aa3ad', 0, lz * 0.1, -lx * 0.1)
      for (let h = 2; h < 10; h += 2.6) b.box(1.9 - h * 0.13, 0.08, 1.9 - h * 0.13, 0, h, 0, '#8b949e')
      b.cyl(1.8, 1.8, 0.9, 3.4, 0.45, 1, '#8b949e', 12)
      b.cyl(1.65, 1.65, 0.1, 3.4, 0.86, 1, '#4a90c2', 12)
      const wheel = part(sink, (w) => {
        for (let k = 0; k < 14; k++) {
          const a = (k / 14) * Math.PI * 2
          w.box(0.5, 1.5, 0.05, Math.sin(a) * 1.25, Math.cos(a) * 1.25, 0, '#c9d2da', 0, 0.3, -a)
        }
        w.cyl(0.25, 0.25, 0.3, 0, 0, 0, '#8b949e', 8, Math.PI / 2)
      })
      wheel.position.set(...world(0, 10.4, 0.5))
      wheel.rotation.y = yaw
      wheel.scale.setScalar(scale)
      b.box(0.06, 1.3, 2.0, 0, 10.5, -1.5, '#e02b2b')
      const rate = 1.6 + r(3) * 1.6
      sink.animated.push({ update: (_t, dt) => wheel.rotateZ(rate * dt) })
      break
    }
    case 'cotton': {
      // A patch of rows running away from the road.
      for (let row = 0; row < 7; row++) {
        const rx = -9 + row * 3
        b.box(1.5, 0.3, 26, rx, 0.12, -13, '#6f5a3a')
        b.box(1.0, 0.55, 26, rx, 0.45, -13, '#5d7a3c')
        for (let c = 0; c < 9; c++) b.box(0.55, 0.45, 0.55, rx + (r(row * 9 + c) - 0.5) * 0.6, 0.85, -1.5 - c * 2.8 + (r(c + row * 3) - 0.5), '#fbfbf7')
      }
      break
    }
    case 'elevator': {
      for (let k = 0; k < 4; k++) {
        // 3 m of every silo is under the ground, for an elevator on a slope.
        b.cyl(3.2, 3.2, 27, -5.1 + k * 3.4, 10.5, 0, k % 2 ? '#e3ded2' : '#d6d0c2', 10)
        b.cyl(0.5, 3.2, 1.4, -5.1 + k * 3.4, 24.7, 0, '#c9c3b4', 10)
      }
      b.box(13.6, 3.2, 4, 0, 26.6, 0, '#cfc9ba')
      b.box(3.4, 9, 3.6, -8.4, 28.5, 0, '#d9d3c5')
      b.box(3.8, 0.5, 4, -8.4, 33.2, 0, '#9a968e')
      b.box(8, 8, 6, 9.5, 1, 0, '#b9b3a4')
      gable(b, 8, 6, 5, 1.6, '#8a4a3a', '#b9b3a4', 0.3, 9.5, 0)
      break
    }
    case 'haybale':
      b.cyl(0.85, 0.85, 1.3, 0, 0.85, 0, '#d9b24c', 10, Math.PI / 2, r(1) * 3)
      b.cyl(0.6, 0.6, 1.34, 0, 0.85, 0, '#c49a3a', 10, Math.PI / 2, r(1) * 3)
      break
    case 'mound': {
      b.cyl(0.5, 1.5, 0.5, 0, 0.25, 0, '#a47c4c', 9)
      b.cyl(0.32, 0.32, 0.06, 0, 0.5, 0, '#3a2a1c', 8)
      if (r(2) < 0.55) {
        // One of Dusty's cousins keeping watch.
        b.cyl(0.2, 0.26, 0.6, 0.05, 0.8, 0, '#d9a066', 7)
        b.ball(0.22, 0.2, 0.22, 0.05, 1.2, 0.03, '#d9a066')
        b.box(0.08, 0.08, 0.05, 0.05, 1.2, 0.24, '#5a3a2a')
      }
      break
    }

    // ------------------------------------------------------------ oil patch
    case 'pumpjack': {
      const paint = seed % 2 ? '#d9392b' : '#f2c230'
      b.box(1.6, 2.4, 6.4, 0, -0.8, 0, '#55504a')
      b.box(0.3, 4.6, 0.3, 0.5, 2.5, 0.6, '#2a2f3a', 0, 0.14)
      b.box(0.3, 4.6, 0.3, -0.5, 2.5, 0.6, '#2a2f3a', 0, 0.14)
      b.box(0.3, 4.6, 0.3, 0, 2.5, -0.2, '#2a2f3a', 0, -0.2)
      b.box(1.4, 1.6, 1.8, 0, 1.2, -2.3, '#3a3f4a')
      b.cyl(0.1, 0.1, 3.2, 0, 1.6, 3.1, '#c9d2da', 6)
      const beam = part(sink, (w) => {
        w.box(0.4, 0.5, 6.6, 0, 0, 0.2, paint)
        w.box(0.5, 1.9, 0.9, 0, -0.55, 3.5, paint)
        w.box(0.46, 1.5, 0.5, 0, -0.4, 3.95, paint)
        w.box(0.9, 1.2, 1.3, 0, -0.5, -2.9, '#2a2f3a')
      })
      beam.position.set(...world(0, 4.9, 0.3))
      beam.rotation.order = 'YXZ'
      beam.rotation.y = yaw
      beam.scale.setScalar(scale)
      const phase = r(4) * 6
      const rate = 1.1 + r(5) * 0.5
      sink.animated.push({ update: (t) => (beam.rotation.x = Math.sin(t * rate + phase) * 0.3) })
      break
    }
    case 'tank':
      for (let k = 0; k < 3; k++) {
        b.cyl(2.1, 2.1, 5.2, -4.6 + k * 4.6, 2.6, 0, k === 1 ? '#d9cdb0' : '#c9bb98', 10)
        b.cyl(0.3, 2.1, 0.5, -4.6 + k * 4.6, 5.45, 0, '#b3a684', 10)
      }
      b.box(11.6, 0.12, 0.9, 0, 5.6, 2.2, '#6a7385')
      b.box(0.12, 5.6, 0.12, 5.9, 2.8, 2.5, '#6a7385')
      b.box(14, 3.5, 6.4, 0, -1.25, 0, '#8b7a5a')
      break
    case 'derrick': {
      for (const [lx, lz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) b.box(0.3, 30.5, 0.3, lx * 1.9, 15, lz * 1.9, '#d9392b', 0, lz * 0.085, -lx * 0.085)
      for (let h = 3; h < 30; h += 4.5) {
        const w = 6.2 - h * 0.17
        b.box(w, 0.16, w, 0, h, 0, h % 9 < 4.5 ? '#f4f6fa' : '#d9392b')
      }
      b.box(2, 1.6, 2, 0, 30.6, 0, '#2a2f3a')
      b.box(9, 5.4, 7, 0, -0.3, 0, '#55504a')
      b.box(4, 2.6, 2.6, 6, 1.3, 1.5, '#3f6fa8')
      glow.box(0.4, 0.4, 0.4, 0, 31.7, 0, '#ff5a3a')
      break
    }
    case 'tower': {
      const h = 34 + r(6) * 26
      const w = 9 + r(7) * 5
      const glassTint = ['#3d6f9c', '#5a86ad', '#2f5578'][Math.floor(r(8) * 3)]
      // The tower runs 4 m into the ground: on a hillside it has a basement, not a gap.
      b.box(w, h + 4, w, 0, h / 2 - 2, 0, glassTint)
      for (let fl = 3; fl < h - 1; fl += 3) b.box(w + 0.16, 0.5, w + 0.16, 0, fl, 0, '#dfe8f0')
      b.box(w * 0.5, 3, w * 0.5, 0, h + 1.5, 0, '#6a7385')
      // Lit windows scattered up the faces at dusk.
      if (isDusk(theme)) for (let k = 0; k < 16; k++) glow.box(1.2, 1.0, 0.1, (r(k + 20) - 0.5) * (w - 2), 2 + Math.floor(r(k + 40) * ((h - 4) / 3)) * 3 + 1.6, w / 2 + 0.06, '#ffd98a')
      break
    }

    // ------------------------------------------------------------ desert
    case 'yucca': {
      for (let k = 0; k < 11; k++) {
        const a = (k / 11) * Math.PI * 2 + r(k) * 0.4
        const tilt = 0.5 + r(k + 11) * 0.5
        b.cone(0.09, 1.3, Math.sin(a) * 0.36, 0.55, Math.cos(a) * 0.36, '#6f8f56', 4, Math.cos(a) * tilt, 0, -Math.sin(a) * tilt)
      }
      b.cyl(0.04, 0.06, 2.3, 0, 1.6, 0, '#8a8a5a', 5)
      // The bloom: one tall cluster and a few bells standing off it.
      b.ball(0.2, 0.62, 0.2, 0, 2.5, 0, '#fbf6e0')
      for (let k = 0; k < 3; k++) b.ball(0.15, 0.19, 0.15, (r(k + 30) - 0.5) * 0.46, 2.1 + k * 0.33, (r(k + 40) - 0.5) * 0.46, '#f4eccf')
      break
    }
    case 'pricklypear': {
      const pads: [number, number, number, number][] = [[0, 0.5, 0, 0.55], [0.5, 1.0, 0.1, 0.42], [-0.45, 1.05, -0.1, 0.4], [0.15, 1.6, 0, 0.34], [-0.7, 0.5, 0.2, 0.38]]
      pads.forEach(([px, py, pz, rad], k) => {
        b.ball(rad, rad * 1.15, rad * 0.28, px, py, pz, k % 2 ? '#5f9a5a' : '#4f8a52', 0, r(k) * 1.2)
        if (r(k + 9) < 0.6) b.ball(0.1, 0.13, 0.1, px + 0.1, py + rad * 1.1, pz, '#d9366a')
      })
      break
    }
    case 'rock': {
      const [dark, light] = theme.boulder ?? [theme.near, theme.far]
      b.ball(1.3 + r(1) * 0.8, 0.8 + r(2) * 0.6, 1.1 + r(3) * 0.8, 0, 0.45, 0, dark, 0, r(4) * 3)
      b.ball(0.7, 0.5, 0.8, 1.2, 0.3, 0.5, light, 0, r(5) * 3)
      break
    }
    case 'butte': {
      const h = 14 + r(1) * 12
      const w = 11 + r(2) * 9
      const tones = [theme.near, theme.far, theme.near]
      b.cyl(w * 0.95, w * 1.35, h * 0.35, 0, h * 0.175, 0, tones[0], 7, 0, r(3))
      // Its apron carries on down under the ground, so a butte on a slope never shows its underside.
      b.cyl(w * 1.35, w * 1.6, 5, 0, -2.5, 0, tones[0], 7, 0, r(3))
      b.cyl(w * 0.8, w * 0.92, h * 0.4, 0, h * 0.55, 0, tones[1], 7, 0, r(3))
      b.cyl(w * 0.74, w * 0.8, h * 0.25, 0, h * 0.875, 0, tones[2], 7, 0, r(3))
      b.cyl(w * 0.76, w * 0.76, 0.5, 0, h * 0.74, 0, '#f1dcc0', 7, 0, r(3))
      break
    }
    case 'skull':
      b.box(0.14, 1.5, 0.14, 0, 0.75, 0, '#6b5a45')
      b.box(0.5, 0.6, 0.3, 0, 1.75, 0.05, '#f1ebdc')
      b.box(0.3, 0.4, 0.3, 0, 1.4, 0.1, '#f1ebdc')
      b.cone(0.08, 0.9, 0.6, 1.95, 0, '#e3dccb', 5, 0, 0, -1.2)
      b.cone(0.08, 0.9, -0.6, 1.95, 0, '#e3dccb', 5, 0, 0, 1.2)
      break

    // ------------------------------------------------------------ river country
    case 'bluebonnets':
      for (let k = 0; k < 20; k++) {
        const px = (r(k) - 0.5) * 7
        const pz = (r(k + 50) - 0.5) * 7
        b.cone(0.17, 0.62, px, 0.42, pz, k % 3 ? '#3d4fd6' : '#4a5fe0', 4, 0, r(k + 9) * 2)
        b.cone(0.07, 0.2, px, 0.8, pz, '#f4f6fa', 4, 0, r(k + 9) * 2)
      }
      break
    case 'silo':
      b.cyl(2.4, 2.4, 15, 0, 5.5, 0, '#c9d2da', 12)
      b.ball(2.4, 1.5, 2.4, 0, 13, 0, '#9aa3ad', 1)
      b.box(0.5, 13, 0.5, 2.5, 6.5, 0, '#8b949e')
      break
    case 'bridge':
      break

    // ------------------------------------------------------------ caverns
    case 'stalagmite':
      b.cone(0.7, 2.8 + r(1) * 2.2, 0, 1.4 + r(1) * 1.1, 0, theme.far, 6)
      b.cone(0.4, 1.5, 0.8, 0.75, 0.3, theme.near, 5)
      b.cone(0.3, 1.0, -0.6, 0.5, -0.5, theme.far, 5)
      break
    case 'cavemouth':
      break
    case 'crystal': {
      const tint = ['#5af2e0', '#c77dff', '#7dff9b', '#ffd166'][Math.floor(r(1) * 4)]
      glow.cone(0.35, 1.9, 0, 0.9, 0, tint, 5, 0, 0, 0.2)
      glow.cone(0.25, 1.3, 0.5, 0.6, 0.2, tint, 5, 0.3, 0, -0.5)
      glow.cone(0.22, 1.1, -0.45, 0.5, -0.1, tint, 5, -0.2, 0, 0.6)
      b.ball(0.9, 0.35, 0.9, 0, 0.1, 0, theme.near)
      break
    }
    case 'lantern':
      b.box(0.14, 2.4, 0.14, 0, 1.2, 0, '#5a4636')
      b.box(0.9, 0.1, 0.14, 0.4, 2.4, 0, '#5a4636')
      glow.box(0.34, 0.5, 0.34, 0.8, 2.0, 0, '#ffc86a')
      b.box(0.42, 0.08, 0.42, 0.8, 2.3, 0, '#2a2f3a')
      break

    // ------------------------------------------------------------ wind farm
    case 'turbine': {
      const h = 38
      b.cyl(0.7, 1.4, h, 0, h / 2, 0, '#f1f4f7', 10)
      b.box(1.6, 1.6, 4.2, 0, h + 0.5, -0.6, '#e3e8ed')
      const rotor = part(sink, (w) => {
        w.ball(0.9, 0.9, 1.1, 0, 0, 0, '#f1f4f7')
        for (let k = 0; k < 3; k++) {
          const a = (k / 3) * Math.PI * 2
          w.box(1.3, 17, 0.25, Math.sin(a) * 8.8, Math.cos(a) * 8.8, 0, '#f7f9fb', 0, 0, -a)
          w.box(0.7, 3, 0.26, Math.sin(a) * 16.4, Math.cos(a) * 16.4, 0, '#d9392b', 0, 0, -a)
        }
      })
      rotor.position.set(...world(0, h + 0.5, 1.9))
      rotor.rotation.y = yaw
      rotor.scale.setScalar(scale)
      const rate = 0.9 + r(2) * 0.5
      rotor.rotateZ(r(3) * 6)
      sink.animated.push({ update: (_t, dt) => rotor.rotateZ(rate * dt) })
      break
    }

    // ------------------------------------------------------------ snow country
    case 'snowdrift':
      b.ball(3.2 + r(1) * 2, 0.9, 2.2 + r(2), 0, 0.1, 0, '#f6f9fc', 1, r(3) * 3)
      break

    // ------------------------------------------------------------ town
    case 'vacuum': {
      b.box(0.3, 3.6, 0.3, 0, 1.8, 0, '#1f6fd6')
      b.box(3.6, 0.25, 0.3, 0, 3.6, 0, '#1f6fd6')
      b.box(5, 0.16, 3.4, 0, 3.9, 0, '#e02b2b')
      b.cyl(0.45, 0.45, 1.1, 0, 0.9, 0.55, '#c9d2da', 8)
      b.cyl(0.06, 0.06, 2.2, 1.5, 2.5, 0, '#22262e', 5)
      b.cyl(0.06, 0.06, 2.2, -1.5, 2.5, 0, '#22262e', 5)
      b.box(0.3, 0.14, 0.2, 1.5, 1.4, 0, '#f2c230')
      b.box(0.3, 0.14, 0.2, -1.5, 1.4, 0, '#f2c230')
      break
    }
    default:
      if (!warned.has(kind)) {
        warned.add(kind)
        console.warn(`[cart] no prop called "${kind}"`)
      }
  }
  b.reset()
  glow.reset()
}
