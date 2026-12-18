// What every prop is built with: the sink the scenery of a course collects in, and the helpers
// a prop's builder uses. The props themselves are in props.ts (the first, shared set) and in
// props/<file>.ts (towns, trackside furniture, and each track's own landmarks).
//
// What a whole track's scenery costs to draw, whatever the number of props:
//   solid   1 draw call a 150 m square in view   every still, lit shape (see solidAt)
//   glow    1                                    every lamp and lit window
//   signs   1 a page                             every word and painted face (c.sign, c.art): one 1024 px sheet a page
//   logos   1                                    every Mighty Wash logo (c.logo)
//   wave    1 a square in view that has any      everything that flutters or bobs (c.sway): flags, bunting, crowds
// Only c.part() and c.panel() cost a draw call each: keep them for things that truly move.
import { BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, Euler, Group, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, Quaternion, SphereGeometry, Vector3 } from 'three'
import type { Material, Texture } from 'three'
import { Batch } from './batch'
import type { Tint } from './batch'
import type { Animated } from './coursemesh'
import { canvas, textTexture, toTexture } from './textures'
import type { TextOpts } from './textures'
import type { Theme } from './themes'

export interface PropSink {
  /** Still, lit scenery. */
  solid: Batch
  /** Things that glow whatever the light (crystals, lamps, windows at dusk). */
  glow: Batch
  group: Group
  animated: Animated[]
  disposables: { dispose(): void }[]
  theme: Theme
  logo: Texture | null
  /** One lit material shared by every moving part. */
  partMat: Material
  /** Every word and painted face of the course, on shared sheets (made on first use). */
  signs?: SignAtlas
  /** Every Mighty Wash logo of the course, in one mesh (made on first use). */
  logos?: QuadList
  /** Everything that flutters or bobs, in one mesh moved by its shader (made on first use). */
  wave?: WaveList
  /** Notes props leave for the next of their kind (a power pole remembers where the last one stood). */
  memo?: Map<string, unknown>
  /** The still scenery, cut into squares of the map: see `solidAt`. */
  cells?: Map<string, Batch>
}

const CELL = 150

/**
 * For the faces that lie a few centimetres proud of a wall (words, logos, lit windows): drawn a
 * hair nearer than they are, so far off, where the depth buffer cannot tell 5 cm, they do not
 * flicker against the wall behind them.
 */
const PROUD = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 } as const

/**
 * The batch a prop standing at (x, z) puts its still shapes in. The course is cut into 150 m
 * squares, each a mesh of its own, so the camera draws only the scenery in front of it and not
 * the whole track's every frame. (`sink.solid` is still there for whatever is not a prop.)
 */
export function solidAt(sink: PropSink, x: number, z: number): Batch {
  const cells = (sink.cells ??= new Map())
  const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`
  let b = cells.get(key)
  if (!b) {
    b = new Batch()
    cells.set(key, b)
  }
  return b
}

export function newPropSink(theme: Theme, logo: Texture | null): PropSink {
  const partMat = new MeshLambertMaterial({ vertexColors: true, flatShading: true, side: DoubleSide })
  return { solid: new Batch(), glow: new Batch(), group: new Group(), animated: [], disposables: [partMat], theme, logo, partMat }
}

/** Bake the batches into meshes once every prop is in. */
export function finishProps(sink: PropSink): void {
  const still = [sink.solid, ...(sink.cells ? sink.cells.values() : [])].filter((b) => b.vertexCount)
  if (still.length) {
    const m = new MeshLambertMaterial({ vertexColors: true, flatShading: true })
    sink.disposables.push(m)
    for (const b of still) {
      const g = b.build()
      sink.disposables.push(g)
      sink.group.add(new Mesh(g, m))
    }
  }
  if (sink.glow.vertexCount) {
    const g = sink.glow.build()
    const m = new MeshBasicMaterial({ vertexColors: true, ...PROUD })
    sink.disposables.push(g, m)
    sink.group.add(new Mesh(g, m))
  }
  if (sink.signs) {
    for (const page of sink.signs.pages) {
      page.tex.needsUpdate = true
      if (!page.quads.count) continue
      const g = page.quads.build()
      sink.disposables.push(g)
      sink.group.add(new Mesh(g, page.mat))
    }
  }
  if (sink.logos?.count && sink.logo) {
    const g = sink.logos.build()
    const m = new MeshBasicMaterial({ map: sink.logo, alphaTest: 0.45, ...PROUD })
    sink.disposables.push(g, m)
    sink.group.add(new Mesh(g, m))
  }
  if (sink.wave?.count) {
    const wave = sink.wave
    sink.disposables.push(wave.mat)
    // Its vertices move in the shader, so each square's sphere is widened by its widest swing.
    for (const g of wave.buildSquares()) {
      sink.disposables.push(g)
      sink.group.add(new Mesh(g, wave.mat))
    }
    sink.animated.push({ update: (t) => (wave.time.value = t) })
  }
}

/** A moving part: a mesh of its own, built from coloured shapes around its own origin. */
export function part(sink: PropSink, build: (b: Batch) => void): Mesh {
  const b = new Batch()
  build(b)
  const g = b.build()
  sink.disposables.push(g)
  const m = new Mesh(g, sink.partMat)
  sink.group.add(m)
  return m
}

/** A flat textured panel (a sign's face). Lit by nothing: it reads the same at noon and at dusk. */
export function panel(sink: PropSink, w: number, h: number, tex: Texture, transparent = false): Mesh {
  const g = new PlaneGeometry(w, h)
  const m = new MeshBasicMaterial({ map: tex, transparent, alphaTest: transparent ? 0.4 : 0, side: DoubleSide })
  sink.disposables.push(g, m)
  const mesh = new Mesh(g, m)
  sink.group.add(mesh)
  return mesh
}

/**
 * Snow lies on what is being built: set from the theme by makeCtx, which runs before every
 * prop's builder, so the roofs, blocks and vehicles below can whiten their tops without each
 * builder asking.
 */
let snowy = false
const SNOW = '#f4f7fb'

/** A pitched roof over a w x d footprint, its ridge along z, eaves at height y. */
export function roof(b: Batch, w: number, d: number, y: number, rise: number, roofTint: string): void {
  const tint = snowy ? SNOW : roofTint
  const half = w / 2
  const slab = Math.hypot(half, rise) + 0.3
  const a = Math.atan2(rise, half)
  b.box(slab, 0.25, d + 0.6, -half / 2, y + rise / 2, 0, tint, 0, 0, a)
  b.box(slab, 0.25, d + 0.6, half / 2, y + rise / 2, 0, tint, 0, 0, -a)
}

// ------------------------------------------------------------------ more shapes
//
// Each adds to a Batch in the space the batch is in (a prop's own, after c.b; a part's own).
// Triangle costs are in the comments: count them, a track places hundreds of props.

const geos = new Map<string, BufferGeometry>()
function geo(key: string, make: () => BufferGeometry): BufferGeometry {
  let g = geos.get(key)
  if (!g) {
    g = make()
    geos.set(key, g)
  }
  return g
}

const M = new Matrix4()
const P = new Vector3()
const Q = new Quaternion()
const S = new Vector3()
const E = new Euler()
const UP = new Vector3(0, 1, 0)
const DIR = new Vector3()

function mat(x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0): Matrix4 {
  return M.compose(P.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz, 'YXZ')), S.set(sx, sy, sz))
}

type V3 = [number, number, number]

/** A solid from flat faces, each wound whichever way faces `out` from the middle. */
function faceted(faces: V3[][], middle: V3 = [0, 0.4, 0]): BufferGeometry {
  const pos: number[] = []
  const nor: number[] = []
  const uv: number[] = []
  for (const f of faces) {
    const [a, b, c] = f
    let nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1])
    let ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])
    let nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    const len = Math.hypot(nx, ny, nz) || 1
    nx /= len
    ny /= len
    nz /= len
    const flip = nx * (a[0] - middle[0]) + ny * (a[1] - middle[1]) + nz * (a[2] - middle[2]) < 0
    const ring = flip ? [...f].reverse() : f
    if (flip) {
      nx = -nx
      ny = -ny
      nz = -nz
    }
    for (let k = 1; k < ring.length - 1; k++) {
      for (const p of [ring[0], ring[k], ring[k + 1]]) {
        pos.push(p[0], p[1], p[2])
        nor.push(nx, ny, nz)
        uv.push(p[0] + 0.5, p[1])
      }
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3))
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  return g
}

/** A box, centred like Batch.box, a little darker toward its foot so a wall does not look like paper. 12 triangles. */
export function sbox(b: Batch, w: number, h: number, d: number, x: number, y: number, z: number, tint: Tint, shade = 0.14, ry = 0, rx = 0, rz = 0): void {
  b.add(
    geo('box', () => new BoxGeometry(1, 1, 1)),
    mat(x, y, z, w, h, d, rx, ry, rz),
    tint,
    shade,
  )
}

/**
 * A flat face, centred at (x, y, z), looking along +z turned by ry (and leaned back by rx).
 * Seen from its front only. 2 triangles: what windows, doors and trim are made of.
 */
export function plane(b: Batch, w: number, h: number, x: number, y: number, z: number, tint: Tint, ry = 0, rx = 0): void {
  b.add(
    geo('plane', () => new PlaneGeometry(1, 1)),
    mat(x, y, z, w, h, 1, rx, ry, 0),
    tint,
  )
}

/** A gable: a triangular block, w wide and d long, its foot at y and its ridge along z (turned by ry) `h` above. 8 triangles. */
export function prism(b: Batch, w: number, h: number, d: number, x: number, y: number, z: number, tint: Tint, ry = 0, shade = 0): void {
  b.add(
    geo('prism', () =>
      faceted([
        [[-0.5, 0, 0.5], [0, 1, 0.5], [0, 1, -0.5], [-0.5, 0, -0.5]],
        [[0.5, 0, 0.5], [0.5, 0, -0.5], [0, 1, -0.5], [0, 1, 0.5]],
        [[-0.5, 0, 0.5], [0.5, 0, 0.5], [0, 1, 0.5]],
        [[-0.5, 0, -0.5], [0, 1, -0.5], [0.5, 0, -0.5]],
        [[-0.5, 0, -0.5], [0.5, 0, -0.5], [0.5, 0, 0.5], [-0.5, 0, 0.5]],
      ]),
    ),
    mat(x, y, z, w, h, d, 0, ry, 0),
    tint,
    shade,
  )
}

/** A wedge: w wide, d deep, its foot at y, `h` tall at its back (-z) and sloping to nothing at its front (+z, turned by ry). 8 triangles. */
export function wedge(b: Batch, w: number, h: number, d: number, x: number, y: number, z: number, tint: Tint, ry = 0, shade = 0): void {
  b.add(
    geo('wedge', () =>
      faceted(
        [
          [[-0.5, 1, -0.5], [0.5, 1, -0.5], [0.5, 0, 0.5], [-0.5, 0, 0.5]],
          [[-0.5, 0, -0.5], [0.5, 0, -0.5], [0.5, 1, -0.5], [-0.5, 1, -0.5]],
          [[-0.5, 0, -0.5], [-0.5, 1, -0.5], [-0.5, 0, 0.5]],
          [[0.5, 0, -0.5], [0.5, 0, 0.5], [0.5, 1, -0.5]],
          [[-0.5, 0, -0.5], [0.5, 0, -0.5], [0.5, 0, 0.5], [-0.5, 0, 0.5]],
        ],
        [0, 0.3, -0.2],
      ),
    ),
    mat(x, y, z, w, h, d, 0, ry, 0),
    tint,
    shade,
  )
}

/**
 * A four-sided block that narrows upward: w by d at its foot (at y), `top` times that at its
 * head `h` above (0 for a point). Pyramids, pylons, flared bases. 12 triangles, 16 with a flat top.
 */
export function frustum(b: Batch, w: number, d: number, h: number, x: number, y: number, z: number, tint: Tint, top = 0, ry = 0, shade = 0): void {
  const ratio = Math.round(top * 100) / 100
  b.add(
    geo(`fru${ratio}`, () => new CylinderGeometry(ratio * Math.SQRT2 * 0.5, Math.SQRT2 * 0.5, 1, 4, 1).rotateY(Math.PI / 4)),
    mat(x, y + h / 2, z, w, h, d, 0, ry, 0),
    tint,
    shade,
  )
}

/**
 * A hip roof: w by d at its eaves (at y), rising `h` to a ridge along x that is `ridge` times
 * w long (0 for a pyramid). 8 triangles.
 */
export function hip(b: Batch, w: number, d: number, h: number, x: number, y: number, z: number, tint: Tint, ridge = 0.4, ry = 0): void {
  const k = Math.round(ridge * 20) / 40
  b.add(
    geo(`hip${k}`, () =>
      faceted([
        [[-0.5, 0, 0.5], [0.5, 0, 0.5], [k, 1, 0], [-k, 1, 0]],
        [[0.5, 0, -0.5], [-0.5, 0, -0.5], [-k, 1, 0], [k, 1, 0]],
        [[-0.5, 0, -0.5], [-0.5, 0, 0.5], [-k, 1, 0]],
        [[0.5, 0, 0.5], [0.5, 0, -0.5], [k, 1, 0]],
        [[-0.5, 0, -0.5], [0.5, 0, -0.5], [0.5, 0, 0.5], [-0.5, 0, 0.5]],
      ]),
    ),
    mat(x, y, z, w, h, d, 0, ry, 0),
    snowy ? SNOW : tint,
  )
}

/**
 * A whole gabled roof with its end walls: over a w by d footprint centred at (x, z), eaves at
 * y, the ridge `rise` above and along z (turned by ry). The slabs overhang by `over`. 32 triangles.
 */
export function gable(b: Batch, w: number, d: number, y: number, rise: number, roofTint: Tint, wallTint: Tint, over = 0.4, x = 0, z = 0, ry = 0): void {
  prism(b, w, rise, d, x, y, z, wallTint, ry)
  const half = w / 2
  const a = Math.atan2(rise, half)
  const slab = Math.hypot(half, rise) + over
  // Each slab runs from the ridge down past the eave: its middle is half its length down the slope.
  const mid = (slab / 2) * Math.cos(a)
  const cy = y + rise - (slab / 2) * Math.sin(a) + 0.1
  const c = Math.cos(ry)
  const s = Math.sin(ry)
  const top = snowy ? SNOW : roofTint
  b.box(slab, 0.2, d + over * 2, x - mid * c, cy, z + mid * s, top, ry, 0, a)
  b.box(slab, 0.2, d + over * 2, x + mid * c, cy, z - mid * s, top, ry, 0, -a)
}

/** A round dome, r wide and h tall, its foot at y. 4 triangles a side less the cap (10 sides: 70). */
export function dome(b: Batch, r: number, h: number, x: number, y: number, z: number, tint: Tint, seg = 10, shade = 0): void {
  b.add(
    geo(`dome${seg}`, () => new SphereGeometry(1, seg, 4, 0, Math.PI * 2, 0, Math.PI / 2)),
    mat(x, y, z, r, h, r),
    tint,
    shade,
  )
}

/** A bar from one point to another (a brace, a rail, a boom). 2 triangles a side, no ends. */
export function tube(b: Batch, ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number, tint: Tint, seg = 4): void {
  DIR.set(bx - ax, by - ay, bz - az)
  const len = DIR.length()
  if (len < 1e-4) return
  Q.setFromUnitVectors(UP, DIR.divideScalar(len))
  b.add(
    geo(`tube${seg}`, () => new CylinderGeometry(1, 1, 1, seg, 1, true)),
    M.compose(P.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), Q, S.set(r, len, r)),
    tint,
  )
}

/** A wire hanging between two points, drooping `sag` metres at its middle. 6 triangles a piece, `n` pieces. */
export function wire(b: Batch, ax: number, ay: number, az: number, bx: number, by: number, bz: number, sag: number, tint: Tint, r = 0.035, n = 4): void {
  let px = ax
  let py = ay
  let pz = az
  for (let k = 1; k <= n; k++) {
    const t = k / n
    const qx = ax + (bx - ax) * t
    const qy = ay + (by - ay) * t - sag * 4 * t * (1 - t)
    const qz = az + (bz - az) * t
    tube(b, px, py, pz, qx, qy, qz, r, tint, 3)
    px = qx
    py = qy
    pz = qz
  }
}

/** Dusk or night in this theme: the sun is low, so windows are lit and signs glow. */
export function isDusk(theme: Theme): boolean {
  const [x, y, z] = theme.sunDir
  return y / Math.hypot(x, y, z) < 0.6
}

// ------------------------------------------------------------------ shared sheets

/** Textured quads collecting for one mesh. */
export class QuadList {
  private pos: number[] = []
  private uv: number[] = []
  get count(): number {
    return this.pos.length / 12
  }
  /** Corners bottom-left, bottom-right, top-right, top-left as seen from the front; u0 v0 the bottom-left of its picture. */
  add(bl: V3, br: V3, tr: V3, tl: V3, u0: number, v0: number, u1: number, v1: number): void {
    this.pos.push(...bl, ...br, ...tr, ...tl)
    this.uv.push(u0, v0, u1, v0, u1, v1, u0, v1)
  }
  build(): BufferGeometry {
    const g = new BufferGeometry()
    const n = this.count
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3))
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2))
    const idx = n * 4 > 65535 ? new Uint32Array(n * 6) : new Uint16Array(n * 6)
    for (let i = 0; i < n; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6)
    g.setIndex(new BufferAttribute(idx, 1))
    g.computeBoundingSphere()
    return g
  }
}

export interface SheetCell {
  page: SheetPage
  u0: number
  v0: number
  u1: number
  v1: number
}

export interface SheetPage {
  g: CanvasRenderingContext2D
  tex: Texture
  mat: Material
  quads: QuadList
  /** Shelves: each a row of cells of one height. */
  shelves: { y: number; h: number; x: number }[]
  used: number
}

const SHEET = 1024
const GUTTER = 3

/**
 * Every word and painted face on a course shares these sheets, so a town of forty shop signs
 * is one draw call and one texture, not forty. The same words asked for twice are painted once.
 */
export class SignAtlas {
  pages: SheetPage[] = []
  private cells = new Map<string, SheetCell>()
  private sink: PropSink

  constructor(sink: PropSink) {
    this.sink = sink
  }

  /** A cell `pw` by `ph` pixels, painted once by `paint` (drawn with its top-left at 0, 0). */
  cell(key: string, pw: number, ph: number, paint: (g: CanvasRenderingContext2D, w: number, h: number) => void): SheetCell {
    const k = `${key}|${pw}|${ph}`
    const had = this.cells.get(k)
    if (had) return had
    pw = Math.min(pw, SHEET - GUTTER * 2)
    ph = Math.min(ph, SHEET - GUTTER * 2)
    let page: SheetPage | undefined
    let sx = 0
    let sy = 0
    for (const p of this.pages) {
      let shelf = p.shelves.find((s) => s.h === ph && s.x + pw + GUTTER * 2 <= SHEET)
      if (!shelf && p.used + ph + GUTTER * 2 <= SHEET) {
        shelf = { y: p.used, h: ph, x: 0 }
        p.shelves.push(shelf)
        p.used += ph + GUTTER * 2
      }
      if (shelf) {
        page = p
        sx = shelf.x + GUTTER
        sy = shelf.y + GUTTER
        shelf.x += pw + GUTTER * 2
        break
      }
    }
    if (!page) {
      const [cv, g] = canvas(SHEET, SHEET)
      const tex = toTexture(cv)
      const m = new MeshBasicMaterial({ map: tex, alphaTest: 0.5, ...PROUD })
      this.sink.disposables.push(tex, m)
      page = { g, tex, mat: m, quads: new QuadList(), shelves: [{ y: 0, h: ph, x: pw + GUTTER * 2 }], used: ph + GUTTER * 2 }
      this.pages.push(page)
      sx = GUTTER
      sy = GUTTER
    }
    const g = page.g
    g.save()
    g.beginPath()
    g.rect(sx - GUTTER, sy - GUTTER, pw + GUTTER * 2, ph + GUTTER * 2)
    g.clip()
    g.translate(sx, sy)
    paint(g, pw, ph)
    g.restore()
    const made: SheetCell = { page, u0: sx / SHEET, u1: (sx + pw) / SHEET, v1: 1 - sy / SHEET, v0: 1 - (sy + ph) / SHEET }
    this.cells.set(k, made)
    return made
  }
}

/** Words fitted to a w by h panel, as textures.ts fits them. `bg: 'none'` leaves the letters standing alone. */
export function paintWords(g: CanvasRenderingContext2D, w: number, h: number, text: string, o: TextOpts = {}): void {
  const clear = o.bg === 'none'
  if (!clear) {
    g.fillStyle = o.bg ?? '#1f55c9'
    g.fillRect(-GUTTER, -GUTTER, w + GUTTER * 2, h + GUTTER * 2)
  }
  if (o.border && !clear) {
    g.strokeStyle = o.border
    g.lineWidth = Math.max(2, Math.round(h * 0.07))
    g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, w - g.lineWidth, h - g.lineWidth)
  }
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const font = o.font ?? '900 100px "Arial Black", Impact, system-ui, sans-serif'
  const lines = text.split('\n')
  const rows = lines.length + (o.sub ? 0.7 : 0)
  let size = Math.floor((h * 0.8) / rows)
  g.font = font.replace('100px', `${size}px`)
  let widest = 0
  for (const l of lines) widest = Math.max(widest, g.measureText(l).width)
  if (widest > w * 0.9) size = Math.floor((size * w * 0.9) / widest)
  g.font = font.replace('100px', `${size}px`)
  const lh = size * 1.05
  const total = lh * lines.length + (o.sub ? size * 0.6 : 0)
  let y = h / 2 - total / 2 + lh / 2 + size * 0.04
  g.fillStyle = o.fg ?? '#ffffff'
  if (clear && o.border) {
    g.strokeStyle = o.border
    g.lineWidth = Math.max(2, size * 0.14)
    g.lineJoin = 'round'
  }
  for (const l of lines) {
    if (clear && o.border) g.strokeText(l, w / 2, y)
    g.fillText(l, w / 2, y)
    y += lh
  }
  if (o.sub) {
    g.font = font.replace('100px', `${Math.floor(size * 0.42)}px`).replace('900', '700')
    g.fillText(o.sub, w / 2, y - lh * 0.22)
  }
}

export interface SignOpts extends TextOpts {
  /** The face looks along the prop's +z turned by this (radians, growing to the left). */
  ry?: number
  /** Leaned back by this. */
  rx?: number
  /** Height of its picture in pixels (default 64, 96 with two lines). Its width follows its shape. */
  px?: number
  /** signPart only: how far apart its two faces stand (on either side of something this thick). */
  gap?: number
}

/**
 * Shapes that move in the shader: each vertex swings along its own `sway` vector as
 * sin(time * rate + phase). One mesh and one draw call for every flag and every fan.
 */
export class WaveList {
  private pos: number[] = []
  private nor: number[] = []
  private col: number[] = []
  private sway: number[] = []
  private beat: number[] = []
  /** The same, cut into squares of the map like the still scenery (see `at`). */
  private squares = new Map<string, WaveList>()
  /** The farthest any vertex here swings from where it rests. */
  private swing = 0
  readonly time = { value: 0 }
  readonly mat: Material
  /** Vertices in all, the squares' included. */
  get count(): number {
    let n = this.pos.length / 3
    for (const s of this.squares.values()) n += s.count
    return n
  }

  /**
   * The list for whatever stands at (x, z): one a square of the map, sharing this one's material
   * and clock, so the camera draws only the flags and crowds in front of it.
   */
  at(x: number, z: number): WaveList {
    const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`
    let s = this.squares.get(key)
    if (!s) {
      s = new WaveList(this)
      this.squares.set(key, s)
    }
    return s
  }

  /** One geometry a square (and one for whatever was pushed straight into this list), each with a sphere that holds its shapes at full swing. */
  buildSquares(): BufferGeometry[] {
    const out: BufferGeometry[] = []
    for (const s of [this, ...this.squares.values()]) {
      if (!s.pos.length) continue
      const g = s.build()
      if (g.boundingSphere) g.boundingSphere.radius += s.swing
      out.push(g)
    }
    return out
  }

  constructor(whole?: WaveList) {
    if (whole) {
      this.mat = whole.mat
      return
    }
    const m = new MeshLambertMaterial({ vertexColors: true, flatShading: true, side: DoubleSide })
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uWaveTime = this.time
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 sway;\nattribute vec2 beat;\nuniform float uWaveTime;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += sway * sin(uWaveTime * beat.y + beat.x);')
    }
    this.mat = m
  }

  /** One triangle soup vertex, all in the world. */
  push(x: number, y: number, z: number, nx: number, ny: number, nz: number, r: number, g: number, b: number, sx: number, sy: number, sz: number, phase: number, rate: number): void {
    this.pos.push(x, y, z)
    this.nor.push(nx, ny, nz)
    this.col.push(r, g, b)
    this.sway.push(sx, sy, sz)
    this.beat.push(phase, rate)
    const far = Math.hypot(sx, sy, sz)
    if (far > this.swing) this.swing = far
  }

  build(): BufferGeometry {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3))
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3))
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3))
    g.setAttribute('sway', new BufferAttribute(new Float32Array(this.sway), 3))
    g.setAttribute('beat', new BufferAttribute(new Float32Array(this.beat), 2))
    g.computeBoundingSphere()
    return g
  }
}

/** How one point of a swaying shape moves: (dx, dy, dz) at full swing in the prop's own space, where in the cycle it starts, radians a second. */
export type Sway = [dx: number, dy: number, dz: number, phase: number, rate: number]

/**
 * What a prop's builder is handed. Build in the prop's own space: the origin on the ground,
 * y up, +z toward the road (a prop "faces the road" unless its track turns it), metres.
 */
export interface PropCtx {
  sink: PropSink
  /** Still, lit shapes. Already placed, turned and scaled: just add shapes in the prop's own space. */
  b: Batch
  /** Shapes that glow whatever the light. Placed the same way. */
  glow: Batch
  theme: Theme
  /** Where the prop stands in the world, its turn and its size. */
  x: number
  y: number
  z: number
  yaw: number
  scale: number
  /** Words for it, if its track gave any. */
  text?: string
  seed: number
  /**
   * The road beside the prop, when it stands on a track: half its width here, and how far the
   * prop is from its edge (metres, always positive) on which side (1 left of the direction of
   * travel, -1 right). Null in an arena. With the default turn, the road's centre line is
   * `road.off + road.halfW` metres away along the prop's own +z.
   */
  road: { halfW: number; off: number; side: 1 | -1 } | null
  /** A repeatable number 0..1 for this prop; different for each k. Never Math.random: a track looks the same every time. */
  r(k: number): number
  /** A point of the prop's own space, in the world: for placing a part() or a panel(), which are meshes of their own. */
  world(lx: number, ly: number, lz: number): [number, number, number]
  /** A moving part. Place it with `m.position.set(...c.world(x, y, z))`, `m.rotation.y = c.yaw`, `m.scale.setScalar(c.scale)`. */
  part(build: (b: Batch) => void): Mesh
  /** A sign's face, `w` by `h` metres in the world (multiply by c.scale yourself). Place it like a part. */
  panel(w: number, h: number, tex: Texture, transparent?: boolean): Mesh
  /** Words painted on a texture (disposed with the course). */
  words(text: string, opts?: TextOpts): Texture
  /** Called every frame: time in seconds, dt since the last frame. */
  animate(fn: (time: number, dt: number) => void): void

  /** The sun is low in this theme: light the windows (put them in `glow`). */
  dusk: boolean
  /**
   * Which way the cars come from, along the prop's own x: 1 when they drive toward +x (the prop
   * is left of the road), -1 toward -x. A face a driver must read looks along -x * `flow`:
   * turn it by `ry = -flow * Math.PI / 2`. 1 in an arena.
   */
  flow: 1 | -1
  /** A world point in the prop's own space (the other way round from `world`). */
  local(wx: number, wy: number, wz: number): [number, number, number]
  /**
   * Words on a face `w` by `h` metres centred at (lx, ly, lz) of the prop's own space, on the
   * course's shared sheet: no draw call and no texture of its own. Seen from its front only.
   */
  sign(text: string, w: number, h: number, lx: number, ly: number, lz: number, opts?: SignOpts): void
  /**
   * A painted face, the same way: `paint` draws it once on a `pw` by `ph` pixel cell (the same
   * `key` anywhere on the course reuses the painting). Unpainted pixels are see-through.
   */
  art(key: string, pw: number, ph: number, paint: (g: CanvasRenderingContext2D, w: number, h: number) => void, w: number, h: number, lx: number, ly: number, lz: number, ry?: number, rx?: number): void
  /** The Mighty Wash logo, `w` metres wide (and w / 2.71 tall), centred at (lx, ly, lz). All of a course's logos are one draw call. */
  logo(w: number, lx: number, ly: number, lz: number, ry?: number): void
  /**
   * Shapes that flutter or bob with no draw call of their own. Build them in the prop's own
   * space; `how` is asked for each corner where it goes at full swing (see Sway). Corners at
   * the same place must get the same answer, or the shape tears.
   */
  sway(build: (b: Batch) => void, how: (lx: number, ly: number, lz: number) => Sway): void
  /**
   * Words for a part that moves: a mesh reading the same from both sides, `w` by `h` (in the
   * part's own metres), to hang on the part with `part.add(m)`. One draw call, no texture of its own.
   */
  signPart(text: string, w: number, h: number, opts?: SignOpts): Mesh
  /** Notes shared by every prop of the course: for props that link up with the last of their kind. */
  memo: Map<string, unknown>
  /**
   * Words bent round an upright cylinder of radius r standing at (lx, lz): `w` metres along its
   * skin and `h` tall, centred at height ly on the side that looks along +z turned by opts.ry.
   * On the shared sheet like `sign`. With `bg: 'none'` the letters sit straight on the tank's paint.
   */
  band(text: string, r: number, w: number, h: number, lx: number, ly: number, lz: number, opts?: SignOpts): void
  /** The Mighty Wash logo for a part that moves, `w` wide, reading the same from both sides (its two faces `gap` apart): hang it with `part.add(m)`. One draw call. */
  logoPart(w: number, gap?: number): Mesh
}

export type PropBuilder = (c: PropCtx) => void

/** The cell a sign's words are painted in, sized by the face's shape. */
function wordCell(sink: PropSink, text: string, w: number, h: number, o: SignOpts): SheetCell {
  const atlas = (sink.signs ??= new SignAtlas(sink))
  let ph = o.px ?? (text.includes('\n') || o.sub ? 96 : 64)
  let pw = Math.round((ph * w) / h / 4) * 4
  if (pw > 512) {
    ph = Math.max(16, Math.round((ph * 512) / pw / 4) * 4)
    pw = 512
  }
  pw = Math.max(16, pw)
  const key = `w:${text}|${o.bg ?? ''}|${o.fg ?? ''}|${o.sub ?? ''}|${o.border ?? ''}|${o.font ?? ''}`
  return atlas.cell(key, pw, ph, (g, cw, ch) => paintWords(g, cw, ch, text, o))
}

export function makeCtx(sink: PropSink, x: number, y: number, z: number, yaw: number, scale: number, text: string | undefined, seed: number, r: (k: number) => number, road: PropCtx['road'] = null): PropCtx {
  const sy = Math.sin(yaw)
  const cy = Math.cos(yaw)
  const world = (lx: number, ly: number, lz: number): V3 => [x + (lx * cy + lz * sy) * scale, y + ly * scale, z + (-lx * sy + lz * cy) * scale]
  /** A face's four corners in the world. */
  const corners = (w: number, h: number, lx: number, ly: number, lz: number, ry: number, rx: number): [V3, V3, V3, V3] => {
    const rxx = (Math.cos(ry) * w) / 2
    const rxz = (-Math.sin(ry) * w) / 2
    const ux = (Math.sin(rx) * Math.sin(ry) * h) / 2
    const uy = (Math.cos(rx) * h) / 2
    const uz = (Math.sin(rx) * Math.cos(ry) * h) / 2
    return [world(lx - rxx - ux, ly - uy, lz - rxz - uz), world(lx + rxx - ux, ly - uy, lz + rxz - uz), world(lx + rxx + ux, ly + uy, lz + rxz + uz), world(lx - rxx + ux, ly + uy, lz - rxz + uz)]
  }
  const put = (cell: SheetCell, w: number, h: number, lx: number, ly: number, lz: number, ry: number, rx: number) => {
    const [a, b, c, d] = corners(w, h, lx, ly, lz, ry, rx)
    cell.page.quads.add(a, b, c, d, cell.u0, cell.v0, cell.u1, cell.v1)
  }
  snowy = sink.theme.weather === 'snow'
  const ctx: PropCtx = {
    sink,
    b: sink.solid,
    glow: sink.glow,
    theme: sink.theme,
    x,
    y,
    z,
    yaw,
    scale,
    text,
    seed,
    road,
    r,
    world,
    part: (build) => part(sink, build),
    panel: (w, h, tex, transparent) => panel(sink, w, h, tex, transparent),
    words: (t, opts) => {
      const tex = textTexture(t, opts)
      sink.disposables.push(tex)
      return tex
    },
    animate: (fn) => {
      sink.animated.push({ update: fn })
    },
    dusk: isDusk(sink.theme),
    flow: road ? road.side : 1,
    local: (wx, wy, wz) => {
      const dx = (wx - x) / scale
      const dz = (wz - z) / scale
      return [dx * cy - dz * sy, (wy - y) / scale, dx * sy + dz * cy]
    },
    sign: (t, w, h, lx, ly, lz, o = {}) => put(wordCell(sink, t, w, h, o), w, h, lx, ly, lz, o.ry ?? 0, o.rx ?? 0),
    art: (key, pw, ph, paint, w, h, lx, ly, lz, ry = 0, rx = 0) => {
      const atlas = (sink.signs ??= new SignAtlas(sink))
      put(atlas.cell(`a:${key}`, pw, ph, paint), w, h, lx, ly, lz, ry, rx)
    },
    logo: (w, lx, ly, lz, ry = 0) => {
      if (!sink.logo) {
        ctx.sign('MIGHTY WASH', w, w / 2.71, lx, ly, lz, { ry, bg: '#f6f4ee', fg: '#e02b2b', px: 96 })
        return
      }
      const list = (sink.logos ??= new QuadList())
      const [a, b, c, d] = corners(w, w / 2.713, lx, ly, lz, ry, 0)
      list.add(a, b, c, d, 0, 0, 1, 1)
    },
    sway: (build, how) => {
      const list = (sink.wave ??= new WaveList()).at(x, z)
      const tmp = new Batch()
      build(tmp)
      const g = tmp.build()
      const p = g.getAttribute('position')
      const n = g.getAttribute('normal')
      const col = g.getAttribute('color')
      const idx = g.getIndex()!
      for (let i = 0; i < idx.count; i++) {
        const v = idx.getX(i)
        const lx = p.getX(v)
        const ly = p.getY(v)
        const lz = p.getZ(v)
        const w = world(lx, ly, lz)
        const [dx, dy, dz, phase, rate] = how(lx, ly, lz)
        const nx = n.getX(v)
        const nz = n.getZ(v)
        list.push(w[0], w[1], w[2], nx * cy + nz * sy, n.getY(v), -nx * sy + nz * cy, col.getX(v), col.getY(v), col.getZ(v), (dx * cy + dz * sy) * scale, dy * scale, (-dx * sy + dz * cy) * scale, phase, rate)
      }
      g.dispose()
    },
    signPart: (t, w, h, o = {}) => {
      const cell = wordCell(sink, t, w, h, o)
      const q = new QuadList()
      const e = (o.gap ?? 0) / 2
      q.add([-w / 2, -h / 2, e], [w / 2, -h / 2, e], [w / 2, h / 2, e], [-w / 2, h / 2, e], cell.u0, cell.v0, cell.u1, cell.v1)
      q.add([w / 2, -h / 2, -e], [-w / 2, -h / 2, -e], [-w / 2, h / 2, -e], [w / 2, h / 2, -e], cell.u0, cell.v0, cell.u1, cell.v1)
      const g = q.build()
      sink.disposables.push(g)
      const m = new Mesh(g, cell.page.mat)
      sink.group.add(m)
      return m
    },
    memo: (sink.memo ??= new Map()),
    band: (t, r, w, h, lx, ly, lz, o = {}) => {
      const cell = wordCell(sink, t, w, h, o)
      const arc = w / r
      const n = Math.max(2, Math.ceil(arc / 0.3))
      const mid = o.ry ?? 0
      for (let i = 0; i < n; i++) {
        const a0 = mid - arc / 2 + (arc * i) / n
        const a1 = mid - arc / 2 + (arc * (i + 1)) / n
        const u0 = cell.u0 + ((cell.u1 - cell.u0) * i) / n
        const u1 = cell.u0 + ((cell.u1 - cell.u0) * (i + 1)) / n
        const x0 = lx + Math.sin(a0) * r
        const z0 = lz + Math.cos(a0) * r
        const x1 = lx + Math.sin(a1) * r
        const z1 = lz + Math.cos(a1) * r
        cell.page.quads.add(world(x0, ly - h / 2, z0), world(x1, ly - h / 2, z1), world(x1, ly + h / 2, z1), world(x0, ly + h / 2, z0), u0, cell.v0, u1, cell.v1)
      }
    },
    logoPart: (w, gap = 0) => {
      const h = w / 2.713
      if (!sink.logo) return ctx.signPart('MIGHTY WASH', w, h, { bg: '#f6f4ee', fg: '#e02b2b', px: 96, gap })
      const q = new QuadList()
      const e = gap / 2
      q.add([-w / 2, -h / 2, e], [w / 2, -h / 2, e], [w / 2, h / 2, e], [-w / 2, h / 2, e], 0, 0, 1, 1)
      q.add([w / 2, -h / 2, -e], [-w / 2, -h / 2, -e], [-w / 2, h / 2, -e], [w / 2, h / 2, -e], 0, 0, 1, 1)
      const g = q.build()
      let m = ctx.memo.get('kit.logoMat') as Material | undefined
      if (!m) {
        m = new MeshBasicMaterial({ map: sink.logo, alphaTest: 0.45, ...PROUD })
        ctx.memo.set('kit.logoMat', m)
        sink.disposables.push(m)
      }
      sink.disposables.push(g)
      const mesh = new Mesh(g, m)
      sink.group.add(mesh)
      return mesh
    },
  }
  return ctx
}

// ------------------------------------------------------------------ building blocks
//
// What the towns and the trackside are made of, for a track's own landmarks to use too.

const TC = new Color()

/** A tint made lighter or darker: 1 leaves it, 0.8 is a shade darker. */
export function tone(tint: Tint, f: number): string {
  TC.set(tint as Color)
  TC.r = Math.min(1, TC.r * f)
  TC.g = Math.min(1, TC.g * f)
  TC.b = Math.min(1, TC.b * f)
  return `#${TC.getHexString()}`
}

/** One of a list, chosen by the prop's own repeatable number k. */
export function pick<T>(c: PropCtx, list: readonly T[], k: number): T {
  return list[Math.min(list.length - 1, Math.floor(c.r(k) * list.length))]
}

/**
 * A wall to put things on: the middle of its foot at (x, z), looking along +z turned by ry.
 * On it, `u` runs level along the wall (toward +x on a wall that looks along +z) and `v` is the
 * height; `out` is how far something stands proud of it.
 */
export interface Face {
  x: number
  z: number
  ry: number
}

export function fpos(f: Face, u: number, out: number): [number, number] {
  const c = Math.cos(f.ry)
  const s = Math.sin(f.ry)
  return [f.x + u * c + out * s, f.z - u * s + out * c]
}

/** A flat patch on a wall, w by h, centred at (u, v). 2 triangles. */
export function fplane(b: Batch, f: Face, w: number, h: number, u: number, v: number, tint: Tint, out = 0.06): void {
  const [x, z] = fpos(f, u, out)
  plane(b, w, h, x, v, z, tint, f.ry)
}

/** A block on a wall: w along it, h tall, d deep, centred at (u, v), its back `out` from the wall. 12 triangles. */
export function fbox(b: Batch, f: Face, w: number, h: number, d: number, u: number, v: number, tint: Tint, out = 0, shade = 0): void {
  const [x, z] = fpos(f, u, out + d / 2)
  sbox(b, w, h, d, x, v, z, tint, shade, f.ry)
}

export interface Walls {
  front: Face
  back: Face
  /** The wall on the +x side, and the one on the -x side. */
  right: Face
  left: Face
  w: number
  h: number
  d: number
}

/**
 * How far a block that stands on the ground also runs down into it. A prop is stood at the
 * height of the land under its origin only, so on a slope one end of a building hangs in the
 * air: with this what shows there is foundation, not daylight.
 */
export const FOOT = 3

/**
 * A block standing on the ground: w by d at (x, z), h tall, and `foot` more below the ground.
 * Shaded like `sbox`, the fade worked out so the part above the ground looks exactly as an
 * sbox of height h would. For plinths, slabs and piers. 12 triangles.
 */
export function footed(b: Batch, w: number, h: number, d: number, x: number, z: number, tint: Tint, shade = 0.14, ry = 0, foot = FOOT): void {
  sbox(b, w, h + foot, d, x, (h - foot) / 2, z, tint, Math.min(0.9, (shade * (h + foot)) / h), ry)
}

/**
 * A block of building, w by d on the ground at (x, z), from y up by h, and its four walls to put
 * things on. One that stands on the ground (y = 0) has a footing: see FOOT. 12 triangles.
 */
export function walls(b: Batch, w: number, h: number, d: number, tint: Tint, x = 0, z = 0, y = 0, shade = 0.14): Walls {
  if (y === 0) footed(b, w, h, d, x, z, tint, shade)
  else sbox(b, w, h, d, x, y + h / 2, z, tint, shade)
  // Under snow a flat roof is white: a slab a hand deep, a little proud of the walls.
  if (snowy && y + h >= 2.4) b.box(w + 0.16, 0.18, d + 0.16, x, y + h + 0.09, z, SNOW)
  return { front: { x, z: z + d / 2, ry: 0 }, back: { x, z: z - d / 2, ry: Math.PI }, right: { x: x + w / 2, z, ry: Math.PI / 2 }, left: { x: x - w / 2, z, ry: -Math.PI / 2 }, w, h, d }
}

const GLASS_DAY = ['#86aecb', '#6f9bbd', '#9cc0d8', '#7ba4c2']
const GLASS_LIT = ['#ffd98a', '#ffe7ae', '#ffc56e', '#fff0c8']
const GLASS_DARK = '#27304a'

/** Window glass for this light: by day it mirrors the sky; at dusk some are lit (returned as [tint, glows]). */
export function glass(c: PropCtx, k: number, lit = 0.5): [Tint, boolean] {
  if (!c.dusk) return [pick(c, GLASS_DAY, k), false]
  if (c.r(k + 311) < lit) return [pick(c, GLASS_LIT, k), true]
  return [GLASS_DARK, false]
}

export interface WinOpts {
  /** The frame round the glass (default off-white). */
  frame?: Tint
  /** Chance each is lit at dusk (default 0.5). */
  lit?: number
  /** A sill under it (12 triangles more). */
  sill?: boolean
  /** Glazing bars: a cross over the glass (4 triangles more). */
  bars?: boolean
  out?: number
}

/**
 * A row of `n` windows on a wall, each w by h, the first centred at u0 and the last at u1,
 * all at height v. `k` keeps their lit pattern apart from other rows. 4 triangles a window.
 */
export function windows(c: PropCtx, f: Face, u0: number, u1: number, v: number, w: number, h: number, n: number, k = 0, o: WinOpts = {}): void {
  const frame = o.frame ?? '#efe9dc'
  const out = o.out ?? 0.05
  for (let i = 0; i < n; i++) {
    const u = n === 1 ? (u0 + u1) / 2 : u0 + ((u1 - u0) * i) / (n - 1)
    fplane(c.b, f, w + 0.24, h + 0.24, u, v, frame, out)
    const [tint, glows] = glass(c, k * 13 + i * 7 + 5, o.lit)
    fplane(glows ? c.glow : c.b, f, w, h, u, v, tint, out + 0.04)
    if (o.bars) {
      fplane(c.b, f, 0.08, h, u, v, frame, out + 0.08)
      fplane(c.b, f, w, 0.08, u, v, frame, out + 0.08)
    }
    if (o.sill) fbox(c.b, f, w + 0.36, 0.12, 0.2, u, v - h / 2 - 0.16, frame)
  }
}

/** A door on a wall, its foot at height v (default the ground). 4 triangles, 6 with a pane. */
export function door(c: PropCtx, f: Face, u: number, w: number, h: number, tint: Tint, o: { frame?: Tint; pane?: boolean; v?: number; out?: number } = {}): void {
  const v = o.v ?? 0
  const out = o.out ?? 0.05
  fplane(c.b, f, w + 0.24, h + 0.12, u, v + (h + 0.12) / 2, o.frame ?? '#efe9dc', out)
  fplane(c.b, f, w, h, u, v + h / 2, tint, out + 0.04)
  if (o.pane) {
    const [g, glows] = glass(c, Math.round(u * 7) + 77, 0.6)
    fplane(glows ? c.glow : c.b, f, w * 0.62, h * 0.4, u, v + h * 0.68, g, out + 0.08)
  }
}

/**
 * A sloping awning on a wall: w along it, its top edge at height v on the wall, reaching
 * `depth` out and dropping `drop`. With `stripes` it is cut into that many strips taking the
 * tints in turn. 8 triangles a strip.
 */
export function awning(b: Batch, f: Face, u: number, v: number, w: number, depth: number, drop: number, tints: Tint | readonly Tint[], stripes = 1): void {
  const list = Array.isArray(tints) ? (tints as readonly Tint[]) : [tints as Tint]
  const n = Math.max(1, stripes)
  const sw = w / n
  for (let i = 0; i < n; i++) {
    const [x, z] = fpos(f, u - w / 2 + sw * (i + 0.5), depth / 2)
    wedge(b, sw, drop, depth, x, v - drop, z, list[i % list.length], f.ry)
  }
}

/** A moulding along a wall at height v (its top): a ledge and a darker band under it. 14 triangles. */
export function cornice(b: Batch, f: Face, w: number, v: number, tint: Tint, depth = 0.3, h = 0.36): void {
  fbox(b, f, w + depth * 2, h, depth, 0, v - h / 2, tint, 0)
  fplane(b, f, w, 0.2, 0, v - h - 0.16, tone(tint, 0.78), 0.05)
}

/** A flat pennant, point down: w across its top edge (centred at x, y, z) and h long, facing +z turned by ry. 1 triangle. */
export function pennant(b: Batch, w: number, h: number, x: number, y: number, z: number, tint: Tint, ry = 0): void {
  b.add(
    geo('pennant', () => {
      const g = new BufferGeometry()
      g.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, 0, 0, 0, -1, 0, 0.5, 0, 0]), 3))
      g.setAttribute('normal', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3))
      g.setAttribute('uv', new BufferAttribute(new Float32Array([0, 1, 0.5, 1, 1, 1]), 2))
      return g
    }),
    mat(x, y, z, w, h, 1, 0, ry, 0),
    tint,
  )
}

/** The colours of a string of pennants. */
export const BUNT = ['#e02b2b', '#f4f6fa', '#1f6fd6', '#f2c230', '#f4f6fa', '#3bb273'] as const

/**
 * A string of pennants from one point to another (in the prop's own space), drooping `sag`
 * at its middle and fluttering. No draw call of its own. 1 triangle a pennant and 30 for the line.
 */
export function bunting(c: PropCtx, ax: number, ay: number, az: number, bx: number, by: number, bz: number, sag = 0.8, tints: readonly Tint[] = BUNT, every = 0.8, size = 0.75): void {
  wire(c.b, ax, ay, az, bx, by, bz, sag, '#e9edf2', 0.025, 5)
  const dx = bx - ax
  const dz = bz - az
  const len = Math.hypot(dx, dz) || 1
  const n = Math.max(1, Math.floor(len / every))
  const ry = Math.atan2(-dz, dx)
  const nx = dz / len
  const nz = -dx / len
  const lineY = (t: number) => ay + (by - ay) * t - sag * 4 * t * (1 - t)
  c.sway(
    (w) => {
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n
        pennant(w, every * 0.78, size, ax + dx * t, lineY(t) - 0.02, az + dz * t, tints[i % tints.length], ry)
      }
    },
    (lx, ly, lz) => {
      const t = ((lx - ax) * dx + (lz - az) * dz) / (len * len)
      const k = Math.min(1, Math.max(0, (lineY(t) - ly) / size))
      return [nx * 0.3 * k, 0, nz * 0.3 * k, t * len * 1.7, 6.5]
    },
  )
}

/**
 * A floodlight mast at (x, z): a pole `h` tall with a rack of `cols` by `rows` lamps looking
 * along +z turned by ry. The lamps glow. About 70 triangles with 4 by 3.
 */
export function lightTower(c: PropCtx, x: number, z: number, h: number, ry = 0, cols = 4, rows = 3): void {
  const b = c.b
  b.cyl(0.16, 0.34, h, x, h / 2, z, '#9aa3ad', 6)
  const f: Face = { x, z, ry }
  const rw = cols * 0.9 + 0.3
  const rh = rows * 0.8 + 0.3
  fbox(b, f, rw, rh, 0.35, 0, h + rh / 2 - 0.4, '#3a3f4a', 0.1)
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) fplane(c.glow, f, 0.66, 0.56, (i - (cols - 1) / 2) * 0.9, h - 0.4 + 0.55 + j * 0.8, '#fff8e0', 0.47)
}

/**
 * A lamp that blinks: a small glowing block at a point of the prop's own space, lit for the
 * first `duty` of every `period` seconds. A draw call of its own while it is lit.
 */
export function beacon(c: PropCtx, lx: number, ly: number, lz: number, size = 0.6, tint = '#ff3a2a', period = 1.6, duty = 0.5, phase = 0): void {
  let g = c.memo.get('kit.beaconGeo') as BufferGeometry | undefined
  if (!g) {
    g = new BoxGeometry(1, 1, 1)
    c.memo.set('kit.beaconGeo', g)
    c.sink.disposables.push(g)
  }
  let m = c.memo.get(`kit.beacon${tint}`) as Material | undefined
  if (!m) {
    m = new MeshBasicMaterial({ color: tint })
    c.memo.set(`kit.beacon${tint}`, m)
    c.sink.disposables.push(m)
  }
  const mesh = new Mesh(g, m)
  mesh.position.set(...c.world(lx, ly, lz))
  mesh.rotation.y = c.yaw
  mesh.scale.setScalar(size * c.scale)
  c.sink.group.add(mesh)
  c.animate((t) => {
    const at = (t / period + phase) % 1
    mesh.visible = at < duty
  })
}

/** A box with no back (-z) and no underside, for things that sit against something: w, h, d centred at (x, y, z). 8 triangles. */
export function cap(b: Batch, w: number, h: number, d: number, x: number, y: number, z: number, tint: Tint, ry = 0, shade = 0): void {
  b.add(
    geo('cap', () =>
      faceted(
        [
          [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]],
          [[-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5]],
          [[-0.5, -0.5, -0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [-0.5, 0.5, -0.5]],
          [[0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5]],
        ],
        [0, 0, 0],
      ),
    ),
    mat(x, y, z, w, h, d, 0, ry, 0),
    tint,
    shade,
  )
}

/** How a flag hoisted at (x, z) and flying w metres along +x turned by ry moves: still at the hoist, rippling toward the fly. */
export function flagWave(x: number, z: number, w: number, ry = 0, amp = 0.35): (lx: number, ly: number, lz: number) => Sway {
  const cs = Math.cos(ry)
  const sn = Math.sin(ry)
  return (lx, _ly, lz) => {
    const u = Math.max(0, ((lx - x) * cs - (lz - z) * sn) / w)
    return [sn * amp * u, 0, cs * amp * u, -u * 5 + x + z, 5.5]
  }
}

/**
 * A flag that waves, hoisted with its top corner at (x, y, z) and flying w along +x turned by
 * ry, h deep. `tints` gives the colour of patch (i across from the hoist, j down), or a list
 * taken as stripes from the top. No draw call of its own. 2 triangles a patch (nx by ny, 6 by 3).
 */
export function flag(c: PropCtx, x: number, y: number, z: number, w: number, h: number, tints: readonly Tint[] | ((i: number, j: number) => Tint), ry = 0, nx = 6, ny = 3, amp = 0.35): void {
  const cs = Math.cos(ry)
  const sn = Math.sin(ry)
  const at = typeof tints === 'function' ? tints : (_i: number, j: number) => tints[j % tints.length]
  c.sway((wb) => {
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < ny; j++) {
        const u = (w / nx) * (i + 0.5)
        plane(wb, w / nx, h / ny, x + u * cs, y - (h / ny) * (j + 0.5), z - u * sn, at(i, j), ry)
      }
    }
  }, flagWave(x, z, w, ry, amp))
}

/** A cow standing at (x, z) on ground y, facing +z turned by yaw. 108 triangles. */
export function cow(b: Batch, x: number, z: number, yaw: number, coat: Tint, patch: Tint, y = 0): void {
  const cs = Math.cos(yaw)
  const sn = Math.sin(yaw)
  const px = (lx: number, lz: number) => x + lx * cs + lz * sn
  const pz = (lx: number, lz: number) => z - lx * sn + lz * cs
  // Barrel, shoulders and rump, a neck carried low, the head, four legs, a tail.
  sbox(b, 0.86, 0.82, 1.9, px(0, 0), y + 1.22, pz(0, 0), coat, 0.18, yaw)
  sbox(b, 0.9, 0.5, 0.75, px(0.02, -0.25), y + 1.36, pz(0.02, -0.25), patch, 0, yaw)
  sbox(b, 0.5, 0.55, 0.6, px(0, 1.1), y + 1.3, pz(0, 1.1), coat, 0.1, yaw, 0.5)
  sbox(b, 0.46, 0.44, 0.62, px(0, 1.5), y + 1.2, pz(0, 1.5), patch, 0, yaw, 0.25)
  sbox(b, 0.9, 0.08, 0.08, px(0, 1.36), y + 1.47, pz(0, 1.36), '#e3dccb', 0, yaw)
  for (const [lx, lz] of [[0.28, 0.7], [-0.28, 0.7], [0.28, -0.72], [-0.28, -0.72]]) sbox(b, 0.2, 0.84, 0.2, px(lx, lz), y + 0.42, pz(lx, lz), lz > 0 ? coat : patch, 0, yaw)
  sbox(b, 0.07, 0.7, 0.07, px(0, -1.0), y + 1.2, pz(0, -1.0), coat, 0, yaw, -0.25)
}

/** Shirts in a crowd, and faces. */
export const CROWD = ['#e02b2b', '#1f6fd6', '#f2c230', '#f4f6fa', '#3bb273', '#ff8a3a', '#9b5de5', '#22262e', '#ff6fa8', '#5ad1e6'] as const
export const SKIN = ['#e8b98a', '#b9794f', '#f1cfa8', '#8a5a3a', '#d9a066'] as const

/** Somebody standing at (x, y, z), `tall` metres, facing +z turned by ry. 36 triangles. */
export function person(b: Batch, x: number, y: number, z: number, shirt: Tint, skin: Tint, ry = 0, tall = 1.7, pants: Tint = '#2e3440'): void {
  sbox(b, 0.34, tall * 0.47, 0.22, x, y + tall * 0.235, z, pants, 0, ry)
  sbox(b, 0.48, tall * 0.37, 0.26, x, y + tall * 0.655, z, shirt, 0.1, ry)
  sbox(b, 0.25, tall * 0.16, 0.25, x, y + tall * 0.92, z, skin, 0, ry)
}

/** Car paint, the colours of a real car park. */
export const CAR_PAINT = ['#c8322c', '#1f55c9', '#f4f6fa', '#22262e', '#9aa3ad', '#e8c33a', '#2f7d4f', '#7d5a3c', '#d86a1c', '#5aa9d6', '#7a1f2a', '#dfe3e8'] as const

export type VehicleKind = 'car' | 'pickup' | 'suv' | 'van' | 'bus' | 'semi' | 'tractor'

/**
 * A parked vehicle: its middle at (x, z), on the ground at y, its nose along +z turned by ry.
 * car 4.4 m long (116 triangles), pickup 5.5 (150), suv 4.7 (116), van 5.6 (104), bus 10.5 (140),
 * semi 20 with its trailer (330: the trailer's sides are left blank for a logo), tractor 4 (230).
 */
export function vehicle(c: PropCtx, kind: VehicleKind, x: number, z: number, ry = 0, paint?: Tint, k = 0, y = 0): void {
  const b = c.b
  const cs = Math.cos(ry)
  const sn = Math.sin(ry)
  const col = paint ?? pick(c, CAR_PAINT, k + 900)
  const dark = '#1c1e24'
  const chrome = '#c9d2da'
  const gl = c.dusk ? '#1d2434' : '#3b4a5e'
  const lamp = '#f6f1d2'
  const tail = '#c81e1e'
  // A roof panel: under snow it is white and a little deeper.
  const top = snowy ? SNOW : col
  const lid = snowy ? 0.13 : 0.08
  /** A point of the vehicle's own space (lx to its left, lz ahead) in the prop's. */
  const px = (lx: number, lz: number) => x + lx * cs + lz * sn
  const pz = (lx: number, lz: number) => z - lx * sn + lz * cs
  const box = (w: number, h: number, d: number, lx: number, ly: number, lz: number, tint: Tint, shade = 0.1) => sbox(b, w, h, d, px(lx, lz), y + ly, pz(lx, lz), tint, shade, ry)
  const axle = (r: number, w: number, lz: number, seg = 7) => b.cyl(r, r, w, px(0, lz), y + r, pz(0, lz), dark, seg, 0, ry, Math.PI / 2)
  const wheel = (r: number, w: number, lx: number, lz: number, seg = 9) => {
    b.cyl(r, r, w, px(lx, lz), y + r, pz(lx, lz), dark, seg, 0, ry, Math.PI / 2)
    b.cyl(r * 0.45, r * 0.45, w + 0.06, px(lx, lz), y + r, pz(lx, lz), chrome, 5, 0, ry, Math.PI / 2)
  }
  /** A flat patch on the vehicle: facing ahead (0), behind (PI), or a side. */
  const patch = (w: number, h: number, lx: number, ly: number, lz: number, tint: Tint, turn = 0, into: Batch = b) => plane(into, w, h, px(lx, lz), y + ly, pz(lx, lz), tint, ry + turn)
  const lights = (half: number, ly: number, front: number, rear: number) => {
    for (const s of [-1, 1]) {
      patch(0.34, 0.16, s * half, ly, front + 0.01, lamp, 0)
      patch(0.3, 0.16, s * half, ly, rear - 0.01, tail, Math.PI)
    }
  }
  switch (kind) {
    case 'car':
      box(1.8, 0.52, 4.4, 0, 0.6, 0, col)
      frustum(b, 1.7, 2.5, 0.56, px(0, -0.3), y + 0.86, pz(0, -0.3), gl, 0.72, ry)
      box(1.26, lid, 1.84, 0, 1.44, -0.3, top, 0)
      box(1.86, 0.16, 0.12, 0, 0.44, 2.2, chrome, 0)
      box(1.86, 0.16, 0.12, 0, 0.44, -2.2, chrome, 0)
      axle(0.33, 1.9, 1.35)
      axle(0.33, 1.9, -1.35)
      lights(0.62, 0.68, 2.2, -2.2)
      break
    case 'pickup':
      box(1.92, 0.6, 5.5, 0, 0.78, 0, col)
      frustum(b, 1.84, 2.0, 0.66, px(0, 0.55), y + 1.08, pz(0, 0.55), gl, 0.86, ry)
      box(1.62, lid, 1.76, 0, 1.76, 0.55, top, 0)
      // The bed: a dark floor let into the top of the body, and a tailgate.
      plane(b, 1.6, 2.2, px(0, -1.55), y + 1.09, pz(0, -1.55), tone(col, 0.35), ry, -Math.PI / 2)
      box(1.96, 0.2, 0.14, 0, 0.5, 2.76, chrome, 0)
      box(1.96, 0.2, 0.14, 0, 0.5, -2.76, chrome, 0)
      patch(1.2, 0.3, 0, 0.82, 2.76, dark, 0)
      axle(0.4, 2.0, 1.75)
      axle(0.4, 2.0, -1.7)
      lights(0.74, 0.86, 2.75, -2.75)
      break
    case 'suv':
      box(1.9, 0.62, 4.7, 0, 0.74, 0, col)
      frustum(b, 1.82, 3.2, 0.62, px(0, -0.5), y + 1.05, pz(0, -0.5), gl, 0.88, ry)
      box(1.64, lid, 2.86, 0, 1.7, -0.5, top, 0)
      box(1.94, 0.18, 0.12, 0, 0.5, 2.36, chrome, 0)
      box(1.94, 0.18, 0.12, 0, 0.5, -2.36, chrome, 0)
      axle(0.38, 2.0, 1.45)
      axle(0.38, 2.0, -1.45)
      lights(0.7, 0.84, 2.35, -2.35)
      break
    case 'van':
      box(2.0, 1.7, 5.6, 0, 1.25, 0, col)
      if (snowy) box(1.9, 0.12, 5.4, 0, 2.16, 0, SNOW, 0)
      patch(1.7, 0.6, 0, 1.6, 2.81, gl, 0)
      patch(1.0, 0.5, 1.01, 1.6, 2.0, gl, Math.PI / 2)
      patch(1.0, 0.5, -1.01, 1.6, 2.0, gl, -Math.PI / 2)
      box(2.04, 0.2, 0.12, 0, 0.5, 2.82, dark, 0)
      axle(0.38, 2.06, 1.8)
      axle(0.38, 2.06, -1.7)
      lights(0.76, 0.8, 2.8, -2.8)
      break
    case 'bus':
      box(2.4, 2.1, 9.0, 0, 1.6, -0.75, col)
      if (snowy) box(2.3, 0.12, 8.8, 0, 2.71, -0.75, SNOW, 0)
      box(2.2, 1.0, 1.5, 0, 1.05, 4.5, col)
      box(2.44, 0.14, 9.04, 0, 1.2, -0.75, dark, 0)
      patch(2.0, 0.8, 0, 2.05, 3.76, gl, 0)
      for (const s of [-1, 1]) patch(8.0, 0.62, s * 1.21, 2.0, -0.8, gl, (s * Math.PI) / 2)
      box(2.44, 0.22, 0.14, 0, 0.6, 5.25, dark, 0)
      axle(0.5, 2.46, 3.6, 8)
      axle(0.5, 2.46, -3.4, 8)
      lights(0.8, 1.0, 5.26, -5.26)
      break
    case 'semi': {
      // The tractor ahead (z 2.6 to 8.8), the trailer behind (z -11.2 to 2.8).
      box(1.1, 0.3, 6.4, 0, 0.95, 5.6, dark, 0)
      box(2.1, 1.15, 2.1, 0, 1.75, 7.7, col)
      box(2.4, 2.3, 1.9, 0, 2.3, 5.75, col)
      box(2.4, 2.9, 1.5, 0, 2.6, 4.05, tone(col, 0.9))
      wedge(b, 2.3, 0.7, 1.9, px(0, 5.75), y + 3.45, pz(0, 5.75), tone(col, 0.9), ry)
      patch(2.0, 0.85, 0, 2.95, 6.71, gl, 0)
      for (const s of [-1, 1]) {
        patch(1.1, 0.7, s * 1.21, 2.95, 5.8, gl, (s * Math.PI) / 2)
        b.cyl(0.09, 0.09, 2.9, px(s * 1.12, 4.95), y + 3.3, pz(s * 1.12, 4.95), chrome, 5)
        b.cyl(0.34, 0.34, 1.5, px(s * 1.0, 5.3), y + 0.8, pz(s * 1.0, 5.3), chrome, 7, Math.PI / 2, ry)
      }
      patch(1.5, 0.9, 0, 1.75, 8.76, chrome, 0)
      box(2.3, 0.3, 0.16, 0, 0.75, 8.8, chrome, 0)
      axle(0.52, 2.4, 7.6, 8)
      axle(0.52, 2.5, 3.9, 8)
      axle(0.52, 2.5, 2.75, 8)
      box(2.6, 2.9, 14.0, 0, 2.75, -4.2, '#f1f3f6', 0.08)
      if (snowy) box(2.5, 0.12, 13.8, 0, 4.26, -4.2, SNOW, 0)
      box(2.64, 0.16, 14.04, 0, 1.24, -4.2, '#8b949e', 0)
      box(0.16, 1.2, 0.16, 0.9, 0.6, 1.2, '#6a7385', 0)
      box(0.16, 1.2, 0.16, -0.9, 0.6, 1.2, '#6a7385', 0)
      axle(0.52, 2.6, -9.3, 8)
      axle(0.52, 2.6, -10.5, 8)
      patch(2.3, 2.6, 0, 2.75, -11.21, '#dfe3e8', Math.PI)
      patch(0.06, 2.6, 0, 2.75, -11.22, '#8b949e', Math.PI)
      patch(2.3, 0.5, 0, 0.9, -11.21, '#c81e1e', Math.PI)
      lights(0.75, 1.5, 8.82, -11.24)
      break
    }
    case 'tractor': {
      box(0.8, 0.55, 2.3, 0, 0.95, 0.9, dark, 0)
      box(0.95, 0.75, 2.2, 0, 1.55, 0.95, col)
      patch(0.7, 0.55, 0, 1.55, 2.06, dark, 0)
      box(1.4, 1.25, 1.5, 0, 2.3, -0.75, gl, 0)
      box(1.56, 0.12, 1.7, 0, 2.99, -0.75, '#f4f6fa', 0)
      for (const s of [-1, 1]) {
        wheel(0.86, 0.52, s * 0.98, -0.85, 10)
        box(0.6, 0.1, 1.5, s * 0.98, 1.8, -0.85, col, 0)
        box(0.1, 1.3, 0.1, s * 0.68, 2.3, -0.02, col, 0)
      }
      axle(0.46, 1.8, 1.55, 8)
      b.cyl(0.06, 0.06, 1.3, px(0.3, 1.2), y + 2.5, pz(0.3, 1.2), dark, 5)
      box(1.0, 0.4, 0.3, 0, 0.9, 2.25, dark, 0)
      break
    }
  }
}

/** Stepped tiers: `rows` of them, each `rise` up and `run` back, w wide, their front foot at (x, y0, z0). 12 triangles a row. */
export function tiers(b: Batch, w: number, rows: number, x: number, y0: number, z0: number, rise: number, run: number, tint: Tint): void {
  for (let r = 0; r < rows; r++) sbox(b, w, rise * (r + 1), run, x, y0 + (rise * (r + 1)) / 2, z0 - run * (r + 0.5), tint, 0.1)
}

/**
 * A crowd on tiers, every one of them bobbing on their own beat: no draw call of their own.
 * 16 triangles a person.
 */
export function crowd(c: PropCtx, x0: number, x1: number, y0: number, z0: number, rows: number, rise: number, run: number, k: number, fill = 0.85, pitch = 1.1): void {
  const n = Math.floor((x1 - x0) / pitch)
  c.sway(
    (w) => {
      for (let row = 0; row < rows; row++) {
        for (let i = 0; i < n; i++) {
          if (c.r(k + row * 31 + i * 7) > fill) continue
          const x = x0 + pitch * (i + 0.5)
          const y = y0 + rise * (row + 1)
          const z = z0 - run * (row + 0.5)
          cap(w, 0.54, 0.66, 0.36, x, y + 0.33, z, pick(c, CROWD, k + row * 17 + i * 3))
          cap(w, 0.28, 0.28, 0.28, x, y + 0.82, z, pick(c, SKIN, k + row + i * 5))
        }
      }
    },
    (lx, _ly, lz) => {
      const i = Math.floor((lx - x0) / pitch)
      const row = Math.round((z0 - lz) / run - 0.5)
      const q = c.r(k + 500 + row * 13 + i * 3)
      const lively = q < 0.72
      return [0, lively ? 0.1 + q * 0.22 : 0.02, 0, q * 40 + lx * 0.25, lively ? 7 + q * 5 : 3]
    },
  )
}

/** Where the last pole or tower of a kind stood, so the next can string its wires back to it. */
interface Strung {
  pts: [number, number, number][]
  seed: number
}

/**
 * Wires from this prop back to the last one placed under the same `key`: `pts` are where they
 * fasten, in the prop's own space. Only the next of the same run is joined: its seed must be
 * the last one's plus one, which is what a track's `count` and `step` give (so two runs never
 * join across the map; poles placed one by one are strung by giving them seeds that count up).
 * Nothing is strung if the last one is nearer than 6 m or farther than `maxGap`. 24 triangles a wire.
 */
export function strung(c: PropCtx, key: string, pts: [number, number, number][], maxGap: number, sag: number, r: number, tint: string): void {
  const here = pts.map((p) => c.world(p[0], p[1], p[2]))
  const last = c.memo.get(key) as Strung | undefined
  if (last && last.pts.length === here.length && c.seed === last.seed + 1) {
    const gap = Math.hypot(last.pts[0][0] - here[0][0], last.pts[0][2] - here[0][2])
    if (gap > 6 && gap < maxGap * c.scale) {
      // Join like to like: whichever way round keeps the wires from crossing.
      const a0 = c.local(...last.pts[0])
      const an = c.local(...last.pts[last.pts.length - 1])
      const crossed = Math.hypot(a0[0] - pts[0][0], a0[2] - pts[0][2]) > Math.hypot(an[0] - pts[0][0], an[2] - pts[0][2])
      pts.forEach((p, i) => {
        const from = c.local(...last.pts[crossed ? pts.length - 1 - i : i])
        wire(c.b, from[0], from[1], from[2], p[0], p[1], p[2], (sag * gap) / (maxGap * c.scale), tint, r, 4)
      })
    }
  }
  const now: Strung = { pts: here, seed: c.seed }
  c.memo.set(key, now)
}
