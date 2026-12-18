// Many small coloured shapes baked into one mesh: the scenery of a whole track is a handful of
// draw calls. Shapes are made from three's own primitives, moved into place and tinted per vertex.
import { BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, Euler, IcosahedronGeometry, Matrix3, Matrix4, Quaternion, SphereGeometry, Vector3 } from 'three'

const cache = new Map<string, BufferGeometry>()
function cached(key: string, make: () => BufferGeometry): BufferGeometry {
  let g = cache.get(key)
  if (!g) {
    g = make()
    cache.set(key, g)
  }
  return g
}

const v = new Vector3()
const nm = new Matrix3()
const col = new Color()
const m4 = new Matrix4()
const q = new Quaternion()
const e = new Euler()
const sc = new Vector3()
const ps = new Vector3()
const QUAD_UV = [0, 0, 1, 0, 1, 1, 0, 1]

export type Tint = string | number | Color

/**
 * A ribbon of quads built ring by ring (a road, a wall, a bank). Each vertex of a ring is
 * [x, y, z, u, v, r, g, b]; a ring listed left to right while moving forward faces up.
 */
export class Strip {
  pos: number[] = []
  uv: number[] = []
  col: number[] = []
  idx: number[] = []
  private prev = -1
  private prevCount = 0

  /** Start a fresh run: the next ring does not join the last. */
  cut(): void {
    this.prev = -1
  }

  /** True when the next ring will start a run of its own. */
  get isCut(): boolean {
    return this.prev < 0
  }

  /**
   * Add a cross-section. With `paired`, quads join only vertices 0-1, 2-3, ... (separate
   * faces); otherwise every neighbour. Repeat a vertex for a hard edge.
   */
  ring(verts: number[][], paired = false): void {
    const start = this.pos.length / 3
    for (const p of verts) {
      this.pos.push(p[0], p[1], p[2])
      this.uv.push(p[3], p[4])
      this.col.push(p[5], p[6], p[7])
    }
    if (this.prev >= 0 && this.prevCount === verts.length) {
      const stepJ = paired ? 2 : 1
      for (let j = 0; j + 1 < verts.length; j += stepJ) {
        const a0 = this.prev + j
        const b0 = this.prev + j + 1
        const a1 = start + j
        const b1 = start + j + 1
        this.idx.push(a0, b0, a1, b0, b1, a1)
      }
    }
    this.prev = start
    this.prevCount = verts.length
  }

  get empty(): boolean {
    return this.idx.length === 0
  }

  get triangles(): number {
    return this.idx.length / 3
  }

  build(): BufferGeometry {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3))
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2))
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3))
    g.setIndex(new BufferAttribute(this.pos.length / 3 > 65535 ? new Uint32Array(this.idx) : new Uint16Array(this.idx), 1))
    g.computeVertexNormals()
    g.computeBoundingSphere()
    return g
  }
}

/**
 * Loose textured quads, each with its own corner of a texture and its own tint: paint on the
 * road, signs cut from one sheet. Corners go near-left, near-right, far-right, far-left (that
 * order faces up for paint on the ground, and toward the viewer for a sign read left to right).
 */
export class Quads {
  private pos: number[] = []
  private uv: number[] = []
  private col: number[] = []
  private idx: number[] = []

  get empty(): boolean {
    return this.idx.length === 0
  }

  quad(a: ArrayLike<number>, b: ArrayLike<number>, c: ArrayLike<number>, d: ArrayLike<number>, u0: number, v0: number, u1: number, v1: number, r = 1, g = 1, bl = 1): this {
    const start = this.pos.length / 3
    this.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2])
    this.uv.push(u0, v0, u1, v0, u1, v1, u0, v1)
    for (let i = 0; i < 4; i++) this.col.push(r, g, bl)
    this.idx.push(start, start + 1, start + 2, start, start + 2, start + 3)
    return this
  }

  build(): BufferGeometry {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3))
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2))
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3))
    g.setIndex(new BufferAttribute(this.pos.length / 3 > 65535 ? new Uint32Array(this.idx) : new Uint16Array(this.idx), 1))
    g.computeVertexNormals()
    g.computeBoundingSphere()
    return g
  }
}

export class Batch {
  private pos: number[] = []
  private nor: number[] = []
  private col: number[] = []
  private uv: number[] = []
  private idx: number[] = []
  /** A transform applied on top of every shape added (set by `at`). */
  private base = new Matrix4()
  private hasBase = false

  get vertexCount(): number {
    return this.pos.length / 3
  }

  /** Everything added until the next call is placed at (x, y, z), turned by yaw and scaled. */
  at(x: number, y: number, z: number, yaw = 0, scale = 1): this {
    this.base.compose(ps.set(x, y, z), q.setFromEuler(e.set(0, yaw, 0)), sc.set(scale, scale, scale))
    this.hasBase = true
    return this
  }

  reset(): this {
    this.hasBase = false
    return this
  }

  add(geo: BufferGeometry, m: Matrix4, tint: Tint, shade = 0): this {
    const p = geo.getAttribute('position')
    const n = geo.getAttribute('normal')
    const t = geo.getAttribute('uv')
    const start = this.pos.length / 3
    const full = this.hasBase ? m4.multiplyMatrices(this.base, m) : m
    nm.getNormalMatrix(full)
    col.set(tint as Color)
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(full)
      this.pos.push(v.x, v.y, v.z)
      if (n) {
        v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize()
        this.nor.push(v.x, v.y, v.z)
      } else this.nor.push(0, 1, 0)
      // A touch of built-in shading top to bottom keeps flat colours from looking like paper.
      const k = shade ? 1 - shade * (1 - (t ? t.getY(i) : 1)) : 1
      this.col.push(col.r * k, col.g * k, col.b * k)
      if (t) this.uv.push(t.getX(i), t.getY(i))
      else this.uv.push(0, 0)
    }
    const index = geo.getIndex()
    if (index) for (let i = 0; i < index.count; i++) this.idx.push(start + index.getX(i))
    else for (let i = 0; i < p.count; i++) this.idx.push(start + i)
    return this
  }

  private place(x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0): Matrix4 {
    return new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz, 'YXZ')), new Vector3(sx, sy, sz))
  }

  /** A box of size (w, h, d) centred at (x, y, z). */
  box(w: number, h: number, d: number, x: number, y: number, z: number, tint: Tint, ry = 0, rx = 0, rz = 0): this {
    return this.add(
      cached('box', () => new BoxGeometry(1, 1, 1)),
      this.place(x, y, z, w, h, d, rx, ry, rz),
      tint,
    )
  }

  /** An upright cylinder (or a cone frustum) standing with its centre at (x, y, z). */
  cyl(rTop: number, rBot: number, h: number, x: number, y: number, z: number, tint: Tint, seg = 8, rx = 0, ry = 0, rz = 0): this {
    const ratio = Math.round((rTop / (rBot || 0.0001)) * 100) / 100
    return this.add(
      cached(`cyl${seg}_${ratio}`, () => new CylinderGeometry(ratio, 1, 1, seg, 1)),
      this.place(x, y, z, rBot || 0.0001, h, rBot || 0.0001, rx, ry, rz),
      tint,
    )
  }

  cone(r: number, h: number, x: number, y: number, z: number, tint: Tint, seg = 7, rx = 0, ry = 0, rz = 0): this {
    return this.add(
      cached(`cone${seg}`, () => new ConeGeometry(1, 1, seg, 1)),
      this.place(x, y, z, r, h, r, rx, ry, rz),
      tint,
    )
  }

  /** A faceted ball; (sx, sy, sz) are its radii. */
  ball(sx: number, sy: number, sz: number, x: number, y: number, z: number, tint: Tint, detail = 0, ry = 0): this {
    return this.add(
      cached(`ico${detail}`, () => new IcosahedronGeometry(1, detail)),
      this.place(x, y, z, sx, sy, sz, 0, ry, 0),
      tint,
    )
  }

  /** A smooth ball. */
  sphere(r: number, x: number, y: number, z: number, tint: Tint, sy = 1): this {
    return this.add(
      cached('sph', () => new SphereGeometry(1, 12, 8)),
      this.place(x, y, z, r, r * sy, r),
      tint,
    )
  }

  /** A raw quad from four corners (counter-clockwise seen from its front), placed by `at` like every other shape. */
  quad(a: [number, number, number], b: [number, number, number], c: [number, number, number], d: [number, number, number], tint: Tint): this {
    const start = this.pos.length / 3
    col.set(tint as Color)
    const corners = [a, b, c, d]
    for (let i = 0; i < 4; i++) {
      v.set(corners[i][0], corners[i][1], corners[i][2])
      if (this.hasBase) v.applyMatrix4(this.base)
      this.pos.push(v.x, v.y, v.z)
      this.col.push(col.r, col.g, col.b)
      this.uv.push(QUAD_UV[i * 2], QUAD_UV[i * 2 + 1])
    }
    // The normal from the corners as placed: a to b crossed with a to d.
    const p = this.pos
    const o = start * 3
    const ux = p[o + 3] - p[o]
    const uy = p[o + 4] - p[o + 1]
    const uz = p[o + 5] - p[o + 2]
    const wx = p[o + 9] - p[o]
    const wy = p[o + 10] - p[o + 1]
    const wz = p[o + 11] - p[o + 2]
    v.set(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx).normalize()
    for (let i = 0; i < 4; i++) this.nor.push(v.x, v.y, v.z)
    this.idx.push(start, start + 1, start + 2, start, start + 2, start + 3)
    return this
  }

  build(): BufferGeometry {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3))
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3))
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3))
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2))
    const count = this.pos.length / 3
    g.setIndex(new BufferAttribute(count > 65535 ? new Uint32Array(this.idx) : new Uint16Array(this.idx), 1))
    g.computeBoundingSphere()
    return g
  }
}
