// The Lubbock track's own landmarks: the windmills of the canyon rim (every wheel turning in one
// draw call), the university's hall and bell towers, the cotton gin and its fields, the caliche
// bluffs of Yellow House Canyon, the prairie dog town, stripping time at the turnrow and a
// fishing dock on the canyon lake.
// A track places one as 'lubbock.<name>' (see ../propkit.ts for what a builder is handed).
import { BufferAttribute, BufferGeometry, DoubleSide, Matrix4, Mesh, MeshLambertMaterial, PlaneGeometry } from 'three'
import { Batch } from '../batch'
import type { Tint } from '../batch'
import { cornice, flag, footed, fplane, frustum, gable, hip, person, pick, plane, prism, sbox, tone, tube, vehicle, walls, wedge, windows } from '../propkit'
import type { PropBuilder, PropCtx } from '../propkit'

const STEEL = '#aab3bc'
const GALV = '#c9d2da'
const TIMBER = '#7a5a3c'
const TIN = '#c3c9cf'
const BUFF = '#d8b784'
const BUFF2 = '#c9a672'
const STONE = '#efe6d0'
const TILE = '#b5482e'
const SOIL = '#8a5f3c'
const CALICHE = '#ece2c8'
const UPF = -Math.PI / 2

/** A flat patch lying on the ground, w along x by d along z. 2 triangles. */
function flat(c: PropCtx, w: number, d: number, x: number, y: number, z: number, tint: Tint): void {
  plane(c.b, w, d, x, y, z, tint, 0, UPF)
}

// ------------------------------------------------------------------ wheels that turn
//
// Every windmill wheel on the course is in ONE mesh: each vertex carries the hub it turns about,
// the axle's direction and its speed, and the vertex shader turns it. Forty wheels, one draw call.

interface Spinner {
  pos: number[]
  col: number[]
  hub: number[]
  axis: number[]
  spin: number[]
  mesh: Mesh
  /** The widest wheel so far: how far a vertex can be from where it rests. */
  far: number
}

function spinner(c: PropCtx): Spinner {
  const had = c.memo.get('lubbock.spin') as Spinner | undefined
  if (had) return had
  const time = { value: 0 }
  const mat = new MeshLambertMaterial({ vertexColors: true, flatShading: true, side: DoubleSide })
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSpinTime = time
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 hub;\nattribute vec3 axis;\nattribute vec2 spin;\nuniform float uSpinTime;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n{ vec3 rel = transformed - hub; float a = uSpinTime * spin.x + spin.y; float cs = cos( a ); float sn = sin( a ); transformed = hub + rel * cs + cross( axis, rel ) * sn + axis * dot( axis, rel ) * ( 1.0 - cs ); }',
      )
  }
  const mesh = new Mesh(new BufferGeometry(), mat)
  c.sink.group.add(mesh)
  const s: Spinner = { pos: [], col: [], hub: [], axis: [], spin: [], mesh, far: 0 }
  c.sink.disposables.push(mat, { dispose: () => s.mesh.geometry.dispose() })
  c.animate((t) => {
    time.value = t
  })
  c.memo.set('lubbock.spin', s)
  return s
}

/**
 * Shapes that turn about a hub at (hx, hy, hz) of the prop's own space, on an axle along the
 * prop's z. Build them where they rest. `rate` is radians a second.
 */
function spin(c: PropCtx, hx: number, hy: number, hz: number, reach: number, rate: number, phase: number, build: (b: Batch) => void): void {
  const s = spinner(c)
  const tmp = new Batch()
  build(tmp)
  const g = tmp.build()
  const p = g.getAttribute('position')
  const col = g.getAttribute('color')
  const idx = g.getIndex()!
  const hub = c.world(hx, hy, hz)
  const ax = Math.sin(c.yaw)
  const az = Math.cos(c.yaw)
  for (let i = 0; i < idx.count; i++) {
    const v = idx.getX(i)
    const w = c.world(p.getX(v), p.getY(v), p.getZ(v))
    s.pos.push(w[0], w[1], w[2])
    s.col.push(col.getX(v), col.getY(v), col.getZ(v))
    s.hub.push(hub[0], hub[1], hub[2])
    s.axis.push(ax, 0, az)
    s.spin.push(rate, phase)
  }
  g.dispose()
  s.far = Math.max(s.far, reach * c.scale)
  // Rebuilt as each wheel is added (a few dozen at most, once, while the course loads).
  const out = new BufferGeometry()
  out.setAttribute('position', new BufferAttribute(new Float32Array(s.pos), 3))
  out.setAttribute('color', new BufferAttribute(new Float32Array(s.col), 3))
  out.setAttribute('hub', new BufferAttribute(new Float32Array(s.hub), 3))
  out.setAttribute('axis', new BufferAttribute(new Float32Array(s.axis), 3))
  out.setAttribute('spin', new BufferAttribute(new Float32Array(s.spin), 2))
  out.computeBoundingSphere()
  if (out.boundingSphere) out.boundingSphere.radius += s.far
  s.mesh.geometry.dispose()
  s.mesh.geometry = out
}

let SAIL: PlaneGeometry | null = null
const M1 = new Matrix4()
const M2 = new Matrix4()

/** A windmill's wheel in the plane z = hz: `n` pitched sails between two rims, and its hub. About 130 triangles. */
function wheel(w: Batch, hx: number, hy: number, hz: number, R: number, n: number, sail: Tint, rim: Tint): void {
  SAIL ??= new PlaneGeometry(1, 1)
  const r0 = R * 0.3
  const len = R - r0
  const wide = ((Math.PI * 2 * R * 0.7) / n) * 0.8
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2
    // Each sail: pitched about its own length, then swung round to its place on the wheel.
    M1.makeRotationZ(-a)
    M2.makeTranslation(0, r0 + len / 2, 0)
    M1.multiply(M2)
    M2.makeRotationY(0.5)
    M1.multiply(M2)
    M2.makeScale(wide, len, 1)
    M1.multiply(M2)
    M2.makeTranslation(hx, hy, hz)
    M1.premultiply(M2)
    w.add(SAIL, M1, k % 6 === 0 ? tone(sail, 0.86) : sail)
  }
  const seg = 10
  for (let k = 0; k < seg; k++) {
    const a0 = (k / seg) * Math.PI * 2
    const a1 = ((k + 1) / seg) * Math.PI * 2
    tube(w, hx + Math.sin(a0) * R * 0.94, hy + Math.cos(a0) * R * 0.94, hz, hx + Math.sin(a1) * R * 0.94, hy + Math.cos(a1) * R * 0.94, hz, 0.035 + R * 0.008, rim, 3)
  }
  w.cyl(R * 0.1, R * 0.1, 0.3, hx, hy, hz, rim, 6, Math.PI / 2)
}

const VANES = ['#c8322c', '#1f55c9', '#f4f6fa', '#2f7d4f', '#e0a526', '#f4f6fa'] as const
const MAKERS = ['LLANO', 'DUSTY', 'PLAINS', 'MIGHTY', 'SUNNY', 'CAPROCK'] as const

/**
 * A farm windmill, its wheel turning. seed picks which: steel or timber tower, how tall, how
 * wide a wheel, the vane's paint; every third has a stock tank at its foot. Stands on its
 * origin, the wheel toward the road. 10 to 17 m at scale 1.
 */
const windmill: PropBuilder = (c) => {
  const b = c.b
  const k = Math.abs(c.seed)
  const timber = k % 4 === 3
  const H = 9.5 + ((k * 7) % 5) * 1.5 + c.r(1) * 1.2
  const R = 1.7 + ((k * 3) % 4) * 0.28
  const leg = timber ? TIMBER : STEEL
  const thick = timber ? 0.11 : 0.06
  const s0 = 0.9 + H * 0.085
  const s1 = 0.24
  const half = (y: number) => s0 + ((s1 - s0) * y) / H
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) tube(b, sx * half(-2.4), -2.4, sz * half(-2.4), sx * s1, H, sz * s1, thick, leg, 4)
  const bays = timber ? 3 : 4
  for (let i = 1; i <= bays; i++) {
    const y = (H * i) / (bays + 0.6)
    const y0 = (H * (i - 1)) / (bays + 0.6)
    const h1 = half(y)
    const h0 = half(y0)
    for (let f = 0; f < 4; f++) {
      const ca = [1, -1, -1, 1][f]
      const sa = [1, 1, -1, -1][f]
      const cb = [-1, -1, 1, 1][f]
      const sb = [1, -1, -1, 1][f]
      tube(b, ca * h1, y, sa * h1, cb * h1, y, sb * h1, thick * 0.6, leg, 3)
      // One brace a bay, leaning the other way on the next.
      if ((i + f) % 2) tube(b, ca * h0, y0, sa * h0, cb * h1, y, sb * h1, thick * 0.45, leg, 3)
      else tube(b, cb * h0, y0, sb * h0, ca * h1, y, sa * h1, thick * 0.45, leg, 3)
    }
  }
  sbox(b, 1.5, 0.08, 1.5, 0, H - 1.3, 0, timber ? tone(TIMBER, 1.15) : '#8b949e', 0)
  // The head: gearbox, the tail's boom and its vane.
  const hy = H + 0.3
  sbox(b, 0.42, 0.5, 0.95, 0, hy, 0.1, '#6a7385', 0.1)
  tube(b, 0, hy, 0, 0, hy + 0.1, -(R + 1.0), 0.05, leg, 3)
  const vane = pick(c, VANES, 2)
  sbox(b, 0.05, R * 0.85, R * 0.95, 0, hy + 0.1, -(R + 1.0), vane, 0)
  sbox(b, 0.07, R * 0.85, R * 0.16, 0, hy + 0.1, -(R + 1.0 + R * 0.44), vane === '#f4f6fa' ? '#c8322c' : '#f4f6fa', 0)
  if (c.scale >= 1.6) {
    const name = pick(c, MAKERS, 3)
    for (const s of [-1, 1]) c.sign(name, R * 0.8, R * 0.34, s * 0.04, hy + 0.1, -(R + 0.95), { ry: (s * Math.PI) / 2, bg: 'none', fg: vane === '#f4f6fa' ? '#22262e' : '#f4f6fa' })
  }
  // The pump rod down the middle, the well head, and for some a tank the mill keeps full.
  tube(b, 0, 0.6, 0, 0, H, 0, 0.025, '#6a7385', 3)
  b.cyl(0.14, 0.14, 1.5, 0, 0.1, 0, '#6a7385', 6)
  if (k % 3 === 0) {
    b.cyl(1.9, 1.9, 3.6, 3.3, -0.9, 0.6, GALV, 12)
    b.cyl(1.76, 1.76, 0.06, 3.3, 0.88, 0.6, '#4a90c2', 12)
    tube(b, 0, 1.0, 0, 1.6, 1.05, 0.3, 0.05, '#6a7385', 3)
  }
  const rate = (1.3 + c.r(4) * 1.5) * (timber ? 0.7 : 1)
  spin(c, 0, hy, 0.75, R, rate, c.r(5) * 6.28, (w) => wheel(w, 0, hy, 0.75, R, timber ? 12 : 18, timber ? '#d9c9a8' : GALV, timber ? TIMBER : '#8b949e'))
}

// ------------------------------------------------------------------ the university

/** An arched opening painted once: a stone surround, dark glass, a fanlight. */
function arch(c: PropCtx, w: number, h: number, lx: number, ly: number, lz: number, door = false): void {
  c.art(
    door ? 'lubbock.portal' : 'lubbock.arch',
    64,
    128,
    (g, pw, ph) => {
      const head = pw / 2
      const shape = (inset: number) => {
        g.beginPath()
        g.moveTo(inset, ph)
        g.lineTo(inset, head)
        g.arc(pw / 2, head, pw / 2 - inset, Math.PI, 0)
        g.lineTo(pw - inset, ph)
        g.closePath()
      }
      g.fillStyle = STONE
      shape(1)
      g.fill()
      g.fillStyle = door ? '#3b2a20' : '#31445c'
      shape(9)
      g.fill()
      g.strokeStyle = door ? '#6b4a36' : '#8fb0c9'
      g.lineWidth = 3
      g.beginPath()
      g.moveTo(pw / 2, 12)
      g.lineTo(pw / 2, ph)
      g.moveTo(9, head + 4)
      g.lineTo(pw - 9, head + 4)
      if (!door) {
        g.moveTo(9, ph * 0.68)
        g.lineTo(pw - 9, ph * 0.68)
      }
      g.stroke()
    },
    w,
    h,
    lx,
    ly,
    lz,
  )
}

/** A shade tree of the campus: a trunk and a round crown. 52 triangles. */
function elm(c: PropCtx, x: number, z: number, k: number): void {
  const h = 5.5 + c.r(k) * 2
  c.b.cyl(0.22, 0.34, h, x, h / 2 - 1, z, '#5a4636', 5)
  c.b.ball(2.6 + c.r(k + 1), 2.2, 2.6 + c.r(k + 2), x, h + 0.6, z, pick(c, ['#4f8a3c', '#5b9444', '#467f3a'] as const, k + 3), 0, c.r(k + 4) * 3)
  c.b.ball(1.8, 1.5, 1.9, x + 1.2, h - 0.5, z + 0.6, '#3f7a3c', 0, c.r(k + 5) * 3)
}

/**
 * The university's main hall, Spanish Renaissance in buff brick under red tile: a long
 * three-storey block between gabled end pavilions, a carved stone portal and twin bell towers.
 * Stands BEHIND its origin. 64 x 22 x 31 m. text is the name over the door (default UNIVERSITY).
 */
const university: PropBuilder = (c) => {
  const b = c.b
  const zf = -4
  // The long block and its tile roof.
  const M = walls(b, 50, 11.4, 13, BUFF, 0, zf - 7.5)
  hip(b, 51.6, 14.6, 3.6, 0, 11.4, zf - 7.5, TILE, 0.74)
  cornice(b, M.front, 50, 11.5, STONE, 0.35, 0.4)
  fplane(b, M.front, 50, 0.9, 0, 0.45, tone(STONE, 0.92), 0.04)
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) arch(c, 2.2, 3.9, s * (9.6 + i * 3.9), 2.6, M.front.z + 0.08)
    windows(c, M.front, s * 9.6, s * 21.3, 6.5, 1.3, 1.9, 4, 3 + s, { frame: STONE })
    windows(c, M.front, s * 9.6, s * 21.3, 9.5, 1.3, 1.5, 4, 7 + s, { frame: STONE })
    // The end pavilions: a gable to the road, a tall arched window, a round one in the gable.
    const P = walls(b, 8.4, 12.6, 16, BUFF2, s * 28, zf - 7.5)
    gable(b, 8.4, 16, 12.6, 3.2, TILE, BUFF2, 0.5, s * 28, zf - 7.5)
    arch(c, 2.8, 6.2, s * 28, 5.4, P.front.z + 0.08)
    fplane(b, P.front, 8.4, 0.9, 0, 0.45, tone(STONE, 0.92), 0.04)
    fplane(b, P.front, 8.4, 0.3, 0, 9.6, STONE, 0.05)
    c.art(
      'lubbock.rose',
      64,
      64,
      (g, pw, ph) => {
        g.fillStyle = STONE
        g.beginPath()
        g.arc(pw / 2, ph / 2, pw / 2 - 1, 0, Math.PI * 2)
        g.fill()
        g.fillStyle = '#31445c'
        g.beginPath()
        g.arc(pw / 2, ph / 2, pw / 2 - 9, 0, Math.PI * 2)
        g.fill()
        g.strokeStyle = STONE
        g.lineWidth = 3
        for (let i = 0; i < 4; i++) {
          g.beginPath()
          g.moveTo(pw / 2 + Math.cos((i * Math.PI) / 4) * (pw / 2 - 9), ph / 2 + Math.sin((i * Math.PI) / 4) * (ph / 2 - 9))
          g.lineTo(pw / 2 - Math.cos((i * Math.PI) / 4) * (pw / 2 - 9), ph / 2 - Math.sin((i * Math.PI) / 4) * (ph / 2 - 9))
          g.stroke()
        }
      },
      1.9,
      1.9,
      s * 28,
      13.6,
      P.front.z + 0.08,
    )
    const side = s > 0 ? P.right : P.left
    windows(c, side, -5.5, 5.5, 6.5, 1.2, 1.9, 4, 20 + s, { frame: STONE })
    windows(c, side, -5.5, 5.5, 2.8, 1.2, 2.2, 4, 24 + s, { frame: STONE })

    // The bell towers: brick shafts, an open belfry, a tile cap and a finial.
    const tx = s * 7.4
    const tz = zf - 3.6
    const T = walls(b, 5.4, 21, 5.4, BUFF, tx, tz)
    for (const v of [7.5, 12.5, 17]) fplane(b, T.front, 0.9, 2.4, 0, v, '#31445c', 0.05)
    for (const v of [7.5, 12.5, 17]) fplane(b, T.front, 1.3, 0.3, 0, v - 1.45, STONE, 0.06)
    sbox(b, 6.0, 0.5, 6.0, tx, 21.2, tz, STONE, 0)
    sbox(b, 3.4, 4.4, 3.4, tx, 23.6, tz, '#3a2f2a', 0)
    for (const [ux, uz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) sbox(b, 1.0, 4.4, 1.0, tx + ux * 2.2, 23.6, tz + uz * 2.2, BUFF2, 0.1)
    b.cyl(0.5, 0.75, 1.1, tx, 23.4, tz, '#b08a3a', 6)
    sbox(b, 6.2, 0.6, 6.2, tx, 26.1, tz, STONE, 0)
    frustum(b, 6.0, 6.0, 3.6, tx, 26.4, tz, TILE, 0.16)
    b.cyl(0.12, 0.2, 1.6, tx, 30.6, tz, '#b08a3a', 5)
    b.ball(0.32, 0.32, 0.32, tx, 31.5, tz, '#e0a526')
    elm(c, s * 20, -1.2, 40 + s)
    elm(c, s * 35.5, -3, 50 + s)
  }
  // The portal between the towers: carved stone, a great door, the name over it.
  const C = walls(b, 9.4, 15, 4, STONE, 0, zf - 2)
  prism(b, 9.4, 3.2, 4, 0, 15, zf - 2, STONE)
  b.ball(0.5, 0.7, 0.5, 0, 18.5, zf - 2, '#e0a526')
  arch(c, 4.4, 6.6, 0, 3.6, C.front.z + 0.08, true)
  c.sign(c.text ?? 'UNIVERSITY', 8.2, 1.25, 0, 8.6, C.front.z + 0.09, { bg: STONE, fg: '#5a2a20', px: 96 })
  for (const u of [-3.6, 3.6]) pier(b, C, u, 12, 0.9, 5.4)
  arch(c, 1.6, 3.4, 0, 12, C.front.z + 0.08)
  // Steps, a walk to the road, flags.
  footed(b, 11, 0.5, 2.2, 0, zf + 1.1, '#cfc6b2', 0.1)
  footed(b, 13, 0.25, 1.2, 0, zf + 2.8, '#cfc6b2', 0.1)
  flat(c, 4, 0.6, 0, 0.06, -0.3, '#cfc6b2')
  for (const s of [-1, 1]) {
    b.cyl(0.07, 0.11, 12, s * 4.6, 6, -0.8, GALV, 5)
    flag(c, s * 4.6 + 0.1, 11.7, -0.8, 2.8, 1.7, s > 0 ? (i, j) => (i < 2 ? '#1f3f8a' : j < 2 ? '#f4f6fa' : '#c8322c') : ['#c8322c', '#f4f6fa', '#c8322c', '#f4f6fa'], 0, 6, 4)
  }
}

/** A stone pier on the portal's face. */
function pier(b: Batch, w: ReturnType<typeof walls>, u: number, top: number, wide: number, foot: number): void {
  sbox(b, wide, top - foot, 0.5, w.front.x + u, (top + foot) / 2, w.front.z + 0.25, tone(STONE, 0.94), 0.1)
}

// ------------------------------------------------------------------ cotton

/** White bolls down a row, painted once: a strip that lies along a row's flank. */
function bolls(c: PropCtx, len: number, lx: number, lz: number, s: number): void {
  c.art(
    'lubbock.bolls',
    256,
    32,
    (g, pw, ph) => {
      let seed = 7
      const rnd = () => {
        seed = (seed * 16807) % 2147483647
        return seed / 2147483647
      }
      g.fillStyle = '#fbfbf5'
      for (let i = 0; i < 74; i++) {
        const x = 3 + rnd() * (pw - 6)
        const y = 6 + rnd() * (ph - 13)
        g.fillRect(x, y, 2.4, 8)
      }
    },
    len,
    1.15,
    lx + s * 0.5,
    0.98,
    lz,
    (s * Math.PI) / 2,
    -0.82,
  )
}

/**
 * A cotton field ready to strip: sixteen rows running back from the road, white with bolls, on
 * a bed of red dirt. Stands BEHIND its origin. 56 x 46 m, 210 triangles. seed 1: half as deep.
 */
const cotton_field: PropBuilder = (c) => {
  const b = c.b
  const deep = Math.abs(c.seed) % 2 === 1 ? 24 : 44
  const zc = -1 - deep / 2
  footed(b, 56, 0.42, deep + 2, 0, zc, SOIL, 0.1)
  for (let i = 0; i < 16; i++) {
    const x = -26.25 + i * 3.5
    prism(b, 1.9, 0.95, deep, x, 0.4, zc, i % 2 ? '#4f7a3a' : '#577f3c', 0)
    bolls(c, deep, x, zc, 1)
    bolls(c, deep, x, zc, -1)
  }
}

/**
 * Round modules staged at the field's edge: six rolls of picked cotton in bright wrap.
 * Stands BEHIND its origin. 15 x 3 x 2.4 m. seed: yellow or pink wrap.
 */
const round_modules: PropBuilder = (c) => {
  const wrap = Math.abs(c.seed) % 2 ? '#e87aa8' : '#ecc53a'
  for (let i = 0; i < 5; i++) {
    const x = -5.6 + i * 2.6 + (i > 2 ? 1.0 : 0)
    c.b.cyl(1.18, 1.18, 2.3, x, 1.16, -1.6, wrap, 10, Math.PI / 2)
    c.b.cyl(0.98, 0.98, 2.42, x, 1.16, -1.6, '#f8f8f2', 10, Math.PI / 2)
  }
}

/**
 * The cotton gin: a long tin shed, the press room beside it, cyclones on a stand piped to the
 * roof, the module feeder with a module going in, bales on the dock, a burr pile and a pickup.
 * Stands BEHIND its origin. 52 x 20 x 15 m. text is the name on the shed (default CANYON RIM GIN).
 */
const gin: PropBuilder = (c) => {
  const b = c.b
  const tin = pick(c, [TIN, '#b9c2c9', '#cfd3d6'] as const, 1)
  const roofT = '#8f989f'
  // The gin stand's shed, ridge along the road.
  const G = walls(b, 30, 8.6, 14, tin, -3, -10)
  gable(b, 14, 30, 8.6, 3.2, roofT, tin, 0.4, -3, -10, Math.PI / 2)
  for (let i = 0; i < 9; i++) fplane(b, G.front, 0.08, 8.6, -13.2 + i * 3.3, 4.3, tone(tin, 0.84), 0.04)
  fplane(b, G.front, 5.2, 5.0, 8.5, 2.5, '#3a3f4a', 0.05)
  fplane(b, G.front, 4.8, 0.3, 8.5, 5.2, '#e0a526', 0.07)
  sbox(b, 16.6, 2.5, 0.16, -5.8, 6.3, G.front.z + 0.1, '#22262e', 0)
  c.sign(c.text ?? 'CANYON RIM GIN', 16.2, 2.2, -5.8, 6.3, G.front.z + 0.2, { bg: '#f4f6fa', fg: '#1f4f8a', px: 96 })
  for (const u of [-11, -6.5, -2]) fplane(b, G.front, 1.6, 1.2, u, 2.6, '#31445c', 0.05)
  // Ridge vents.
  for (const u of [-11, -3, 5]) sbox(b, 2.2, 0.9, 1.4, u, 12.1, -10, roofT, 0.1)
  // The press room and the bale dock.
  const P = walls(b, 11, 6, 11, tone(tin, 0.94), 17.5, -9.5)
  wedge(b, 11.6, 1.6, 11.6, 17.5, 6, -9.5, roofT, 0)
  fplane(b, P.front, 4, 3.6, 0, 1.8, '#3a3f4a', 0.05)
  footed(b, 11, 1.0, 3.4, 17.5, -2.3, '#b9b6ac', 0.1)
  for (let i = 0; i < 3; i++) {
    const x = 14.2 + i * 3.3
    sbox(b, 2.9, 1.5 + (i % 2) * 0.75, 1.5, x, 1.75 + (i % 2) * 0.37, -2.3, '#f3f1e8', 0.06)
    for (const u of [-0.9, 0, 0.9]) plane(b, 0.12, 1.5 + (i % 2) * 0.75, x + u, 1.75 + (i % 2) * 0.37, -1.54, '#b08a58')
  }
  // Cyclones on their stand, each piped back to the roof.
  for (let i = 0; i < 3; i++) {
    const x = -21
    const z = -4.5 - i * 4
    for (const [ux, uz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) tube(b, x + ux * 1.3, -2, z + uz * 1.3, x + ux * 1.3, 8, z + uz * 1.3, 0.08, '#6a7385', 3)
    b.cyl(1.45, 1.45, 3.2, x, 11.2, z, GALV, 9)
    b.cyl(1.45, 0.3, 3.6, x, 7.8, z, tone(GALV, 0.92), 9)
    b.cyl(0.5, 1.45, 0.7, x, 13.15, z, tone(GALV, 0.86), 9)
    tube(b, x, 13.4, z, x, 14.6, z, 0.32, GALV, 5)
    tube(b, x, 14.6, z, -14, 12.4, z - 1.5, 0.32, GALV, 5)
  }
  b.ball(4.4, 1.7, 3.6, -22, 0.2, -17, '#b99a66', 0, c.r(3) * 3)
  // The module feeder: an open shed, a module under a tarp on its way in.
  for (const [ux, uz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) footed(b, 0.3, 5.2, 0.3, -3 + ux * 5.5, -1.2 - 2.2 + uz * 2.0, '#6a7385', 0.1)
  sbox(b, 12, 0.22, 5.2, -3, 5.3, -3.2, roofT, 0, 0, 0.06)
  sbox(b, 9.4, 2.3, 2.5, -4.2, 1.45, -3.2, '#f6f5ee', 0.08)
  sbox(b, 9.6, 0.16, 2.7, -4.2, 2.66, -3.2, pick(c, ['#1f55c9', '#2f7d4f', '#c8322c', '#e0a526'] as const, 4), 0)
  footed(b, 11, 0.3, 3.2, -3.6, -3.2, '#8b8e96', 0.1)
  for (let i = 0; i < 5; i++) flat(c, 0.7 + c.r(10 + i), 0.5 + c.r(20 + i) * 0.6, -14 + c.r(30 + i) * 26, 0.05, -0.9 - c.r(40 + i) * 0.8, '#f8f8f2')
  vehicle(c, 'pickup', 10, -2.6, Math.PI / 2 + 0.2, undefined, 5)
}

// ------------------------------------------------------------------ the canyon

/**
 * A ledge of the canyon's wall: red beds under a pale cap of caliche, broken into blocks, a
 * lower bench in front of it. Stands ON its origin with its TOP at the origin's height and its
 * face toward +z, and runs 11 m down: stand it where the land falls away in front (just past a
 * rim's run-off, turned by PI to face the canyon) and the slope shows as much of it as it clears.
 * 32 x 12 m.
 */
const bluff: PropBuilder = (c) => {
  const b = c.b
  const red = pick(c, ['#a9683f', '#b3744a', '#9f6240'] as const, 1)
  const tan = pick(c, ['#c99a66', '#d2a672', '#c08f5c'] as const, 2)
  const turf = tone(c.theme.ground, 0.96)
  let x = -16
  // Blocks of unequal width, each turned its own way and set forward or back; one in five has
  // slipped a metre or two. Every bed is battered (wider at its foot), so no face stands plumb
  // like a wall and the foot spreads into the slope.
  for (let i = 0; x < 14.5 && i < 7; i++) {
    const w = Math.min(4.4 + c.r(10 + i) * 5.2, 16.4 - x)
    const slump = c.r(15 + i) < 0.2 ? 1.1 + c.r(16 + i) * 1.3 : 0
    const top = 0.3 - c.r(20 + i) * 0.7 - slump
    const front = 1.0 + c.r(30 + i) * 3.4 + slump
    const ry = (c.r(40 + i) - 0.5) * 0.5
    const cx = x + w / 2
    const zc = front - 3.1
    const cap = 0.6 + c.r(45 + i) * 0.5
    // The rim ledge: turf, the white cap standing a little proud, tan beds, two red beds below.
    sbox(b, w + 0.5, 0.2, 6.4, cx, top - 0.1, zc, turf, 0, ry)
    sbox(b, w + 0.5, cap, 6.4, cx, top - 0.2 - cap / 2, zc, i % 3 ? CALICHE : tone(CALICHE, 0.93), 0.08, ry)
    frustum(b, w + 0.5, 6.6, 2.4, cx, top - 2.6 - cap, zc, i % 2 ? tone(tan, 0.94) : tan, 0.9, ry, 0.1)
    frustum(b, w + 1.3, 7.8, 3.0, cx, top - 5.6 - cap, zc + 0.3, i % 2 ? red : tone(red, 0.93), 0.86, ry, 0.12)
    frustum(b, w + 2.6, 10.4, 5.6, cx, top - 11.2 - cap, zc + 0.9, i % 2 ? tone(red, 0.86) : tone(red, 0.8), 0.8, ry, 0.2)
    // Most have a bench a few metres below and further out, with a thinner white bed of its own.
    if (c.r(48 + i) < 0.75) {
      const low = top - 4.2 - c.r(50 + i) * 2.2
      const out = front + 3.2 + c.r(60 + i) * 2.4
      const bw = w * (0.55 + c.r(65 + i) * 0.4)
      const bx = cx + (c.r(66 + i) - 0.5) * (w - bw)
      sbox(b, bw, 0.5, 5.2, bx, low - 0.25, out - 2.6, tone(CALICHE, 0.95), 0.08, -ry)
      frustum(b, bw + 2.2, 8.4, 7.5, bx, low - 8, out - 2.2, i % 2 ? tone(red, 0.9) : red, 0.7, -ry, 0.22)
      // A block that came off the cap and stopped on the bench.
      if (i % 2 === 0) sbox(b, 1.3 + c.r(70 + i), 0.9 + c.r(73 + i) * 0.6, 1.2 + c.r(76 + i), bx + (c.r(80 + i) - 0.5) * bw * 0.5, low + 0.4, out - 2.4, i % 4 ? CALICHE : tan, 0.1, c.r(90 + i) * 3, 0.2, (c.r(95 + i) - 0.5) * 0.5)
    }
    x += w - 0.3
  }
}

/**
 * A cottonwood of the canyon floor: a pale leaning trunk, two limbs, a tall bright crown.
 * Stands ON its origin. 9 x 9 x 13 m at scale 1, 96 triangles.
 */
const cottonwood: PropBuilder = (c) => {
  const b = c.b
  const h = 6 + c.r(1) * 2.5
  const lean = (c.r(2) - 0.5) * 1.6
  const bark = '#b9ab94'
  tube(b, 0, -1.5, 0, lean, h, 0, 0.42, bark, 5)
  tube(b, lean * 0.6, h * 0.6, 0, lean + 2.4, h + 1.2, 1.0, 0.2, bark, 4)
  tube(b, lean * 0.5, h * 0.5, 0, lean - 2.2, h + 0.6, -0.8, 0.2, bark, 4)
  const leaf = pick(c, ['#7fa83e', '#8ab446', '#76a03c', '#9bb84a'] as const, 3)
  b.ball(3.4 + c.r(4), 3.0, 3.2 + c.r(5), lean, h + 2.6, 0, leaf, 0, c.r(6) * 3)
  b.ball(2.5, 2.1, 2.4, lean + 2.6, h + 1.8, 1.1, tone(leaf, 0.9), 0, c.r(7) * 3)
  b.ball(2.3, 1.9, 2.4, lean - 2.4, h + 1.2, -0.9, tone(leaf, 1.08), 0, c.r(8) * 3)
  b.ball(2.2, 1.6, 2.2, lean + 0.4, h + 4.6, -0.3, tone(leaf, 1.12), 0, c.r(9) * 3)
}

const FUR = '#c9965a'
const FUR2 = '#ecd4a6'

/** One prairie dog standing up, its feet at (x, y, z), facing +z turned by ry. 44 triangles. */
function dog(b: Batch, x: number, y: number, z: number, ry = 0, s = 1): void {
  const cs = Math.cos(ry)
  const sn = Math.sin(ry)
  b.cyl(0.17 * s, 0.25 * s, 0.62 * s, x, y + 0.31 * s, z, FUR, 5)
  b.ball(0.2 * s, 0.19 * s, 0.21 * s, x + sn * 0.03 * s, y + 0.76 * s, z + cs * 0.03 * s, FUR)
  plane(b, 0.2 * s, 0.34 * s, x + sn * 0.24 * s, y + 0.3 * s, z + cs * 0.24 * s, FUR2, ry)
  plane(b, 0.09 * s, 0.07 * s, x + sn * 0.23 * s, y + 0.75 * s, z + cs * 0.23 * s, '#3a2a1c', ry)
}

/**
 * The prairie dog town: a patch of bare ground behind a low rock wall, a dozen mounds, dogs
 * that pop up and down in their holes and sentries that stand watch, and the town's sign on
 * two posts. Stands BEHIND its origin. 34 x 15 x 6 m. text is the sign (default PRAIRIE DOG TOWN).
 */
const dog_town: PropBuilder = (c) => {
  const b = c.b
  flat(c, 34, 14, 0, 0.06, -7.6, '#c7a473')
  for (let i = 0; i < 7; i++) {
    if (i === 3) continue
    sbox(b, 4.3, 0.75, 0.6, -14.4 + i * 4.8, 0.3, -0.5, i % 2 ? '#b9b0a0' : '#a8a092', 0.12)
    sbox(b, 4.5, 0.14, 0.75, -14.4 + i * 4.8, 0.72, -0.5, CALICHE, 0)
  }
  const holes: [number, number][] = []
  for (let i = 0; i < 10; i++) {
    const x = -13.6 + (i % 5) * 6.8 + (c.r(i) - 0.5) * 3
    const z = -3.6 - Math.floor(i / 5) * 5.4 - c.r(i + 20) * 3
    holes.push([x, z])
    frustum(b, 3.8, 3.8, 0.7, x, 0, z, i % 2 ? '#b98f5c' : '#ad8452', 0.3, c.r(i + 30) * 1.5)
    flat(c, 0.9, 0.9, x, 0.72, z, '#3a2a1c')
    // Every third hole has a sentry standing beside it.
    if (i % 3 === 1) dog(b, x + 1.7, 0.05, z + 0.6, c.r(i + 40) * 6, 1.7)
  }
  c.sway(
    (w) => {
      holes.forEach(([x, z], i) => {
        if (i % 3 !== 1) dog(w, x, -0.1, z, c.flow * -0.9 + (c.r(i + 60) - 0.5), 1.7)
      })
    },
    (lx, _ly, lz) => {
      let best = 0
      let bd = Infinity
      holes.forEach(([x, z], i) => {
        const d = (lx - x) * (lx - x) + (lz - z) * (lz - z)
        if (d < bd) {
          bd = d
          best = i
        }
      })
      return [0, 0.72, 0, best * 2.1, 1.1 + (best % 4) * 0.35]
    },
  )
  // The sign over the gap in the wall, swung to meet the cars.
  const ry = -c.flow * 0.62
  const cs = Math.cos(ry)
  const sn = Math.sin(ry)
  const zs = -3.4
  for (const u of [-5.6, 5.6]) footed(b, 0.36, 5.6, 0.36, u * cs, zs - u * sn, TIMBER, 0.15, ry)
  sbox(b, 11.8, 1.9, 0.2, 0, 4.8, zs, '#5a4030', 0, ry)
  const words = c.text ?? 'PRAIRIE DOG TOWN'
  c.sign(words, 11.2, 1.5, sn * 0.12, 4.8, zs + cs * 0.12, { bg: '#f1e4c2', fg: '#5a2a20', border: '#5a2a20', px: 96, ry })
  c.sign(words, 11.2, 1.5, -sn * 0.12, 4.8, zs - cs * 0.12, { bg: '#f1e4c2', fg: '#5a2a20', border: '#5a2a20', px: 96, ry: ry + Math.PI })
  dog(b, -3.2 * cs, 5.75, zs + 3.2 * sn, ry, 1.6)
  dog(b, 3.4 * cs, 5.75, zs - 3.4 * sn, ry + 0.4, 1.4)
}

/**
 * A dust storm coming: a brown wall of boiling cloud across the horizon, as they roll in off the
 * plains in spring. Stands ON its origin, its face to the road. 560 x 120 m, painted the way
 * the sky's own clouds are: put it 300 m or more from the road. 2 triangles.
 */
const dust_wall: PropBuilder = (c) => {
  const haze = c.theme.fog
  c.art(
    'lubbock.dust',
    896,
    192,
    (g, pw, ph) => {
      let seed = 41
      const rnd = () => {
        seed = (seed * 16807) % 2147483647
        return seed / 2147483647
      }
      // Heads of cloud from the back row forward, each lit from the upper left and solid on down to the ground.
      for (let row = 0; row < 3; row++) {
        const n = 13 + row * 4
        for (let i = 0; i < n; i++) {
          const x = ((i + 0.2 + rnd() * 0.6) / n) * pw
          // It tails off to nothing at either end.
          const edge = Math.min(1, x / 210, (pw - x) / 210)
          const r = (34 - row * 8) * (0.8 + rnd() * 0.55) * (0.35 + 0.65 * edge)
          const y = ph - (ph - 46 - row * 38 - rnd() * 22) * (0.06 + 0.94 * edge * edge)
          const grad = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r * 1.05)
          grad.addColorStop(0, ['#e8c79c', '#deb888', '#d3aa78'][row])
          grad.addColorStop(0.6, ['#c49662', '#b98a58', '#ad7e4e'][row])
          grad.addColorStop(1, ['#a67645', '#9d6e40', '#94663c'][row])
          g.fillStyle = grad
          g.beginPath()
          g.arc(x, y, r, 0, Math.PI * 2)
          g.fill()
          g.fillStyle = ['#a67645', '#9d6e40', '#94663c'][row]
          g.fillRect(x - r, y + r * 0.55, r * 2, ph)
        }
      }
      // Its foot is lost in the dust it raises.
      g.globalCompositeOperation = 'source-atop'
      const foot = g.createLinearGradient(0, ph * 0.45, 0, ph)
      foot.addColorStop(0, 'rgba(201, 164, 118, 0)')
      foot.addColorStop(1, haze)
      g.fillStyle = foot
      g.fillRect(0, 0, pw, ph)
      g.globalCompositeOperation = 'source-over'
    },
    560,
    120,
    0,
    56,
    0,
  )
}

/**
 * A marker post for a road's open edge: white, a red band, a reflector toward the cars.
 * Stands ON its origin. 1.1 m. Place a run with count.
 */
const edge_post: PropBuilder = (c) => {
  sbox(c.b, 0.16, 1.5, 0.16, 0, 0.35, 0, '#f4f6fa', 0)
  sbox(c.b, 0.18, 0.22, 0.18, 0, 0.82, 0, '#e02b2b', 0)
  plane(c.glow, 0.12, 0.12, -c.flow * 0.09, 0.98, 0, '#ffd23a', (-c.flow * Math.PI) / 2)
}

/**
 * The big prairie dog: a roadside statue in a cowboy hat, standing on a stone plinth with a
 * name plate. Stands ON its origin, facing the road. 4 x 4 x 8 m at scale 1.
 * text is the plate (default DUSTY'S COUSINS).
 */
const big_dog: PropBuilder = (c) => {
  const b = c.b
  footed(b, 3.6, 1.3, 3.6, 0, 0, '#cfc6b2', 0.14)
  sbox(b, 3.9, 0.2, 3.9, 0, 1.38, 0, CALICHE, 0)
  c.sign(c.text ?? "DUSTY'S COUSINS", 3.2, 0.8, 0, 0.72, 1.82, { bg: '#5a4030', fg: '#f1e4c2' })
  b.cyl(1.0, 1.42, 3.5, 0, 3.2, 0, FUR, 9)
  b.ball(1.42, 0.7, 1.42, 0, 1.75, 0, FUR, 1)
  b.ball(0.9, 1.5, 0.5, 0, 3.2, 0.82, FUR2, 0)
  b.ball(1.1, 1.0, 1.12, 0, 5.6, 0.12, FUR, 1)
  b.ball(0.56, 0.46, 0.56, 0, 5.42, 1.0, FUR2, 0)
  b.ball(0.17, 0.14, 0.14, 0, 5.56, 1.52, '#2a1c14', 0)
  for (const s of [-1, 1]) {
    b.ball(0.13, 0.16, 0.1, s * 0.46, 5.92, 0.98, '#2a1c14', 0)
    b.ball(0.24, 0.24, 0.14, s * 0.92, 6.25, -0.05, tone(FUR, 0.85), 0)
    tube(b, s * 0.95, 4.2, 0.4, s * 0.4, 3.55, 1.25, 0.22, FUR, 5)
    b.ball(0.26, 0.2, 0.26, s * 0.36, 3.5, 1.32, tone(FUR, 0.8), 0)
    b.ball(0.5, 0.28, 0.7, s * 0.7, 1.62, 1.0, tone(FUR, 0.8), 0)
  }
  plane(b, 0.26, 0.2, 0, 5.2, 1.5, '#f6f1e0')
  tube(b, 0, 1.9, -1.2, 0.5, 1.7, -2.5, 0.2, tone(FUR, 0.8), 5)
  // The hat.
  b.cyl(1.55, 1.55, 0.1, 0, 6.5, 0.1, '#6b4a2e', 12)
  b.cyl(0.72, 0.86, 0.95, 0, 7.0, 0.1, '#6b4a2e', 9)
  b.cyl(0.88, 0.88, 0.16, 0, 6.66, 0.1, '#c8322c', 9)
}

/**
 * A shade elm, the yard and windbreak tree of the plains towns. Stands ON its origin.
 * 6 x 6 x 9 m, 52 triangles. Place a run with count for a windbreak.
 */
const elm_tree: PropBuilder = (c) => {
  elm(c, 0, 0, 1)
}

/** A wheel lying on its axle along x. */
function tyre(b: Batch, r: number, w: number, x: number, z: number, hub: Tint): void {
  b.cyl(r, r, w, x, r, z, '#1c1e24', 8, 0, 0, Math.PI / 2)
  b.cyl(r * 0.45, r * 0.45, w + 0.06, x, r, z, hub, 5, 0, 0, Math.PI / 2)
}

/**
 * Stripping time at the turnrow: a cotton stripper nosing out of the rows with its basket full,
 * a tractor and boll buggy tipping into the module builder, a finished module under its tarp and
 * two hands. Stands BEHIND its origin. 34 x 18 x 5.6 m. text is the name on the module builder
 * (default RIM ROCK FARMS).
 */
const harvest: PropBuilder = (c) => {
  const b = c.b
  const paint = pick(c, ['#c8452c', '#2c6fb5', '#c8452c'] as const, 1)
  const cream = '#efe6d0'
  const lint = '#f8f8f2'
  const mesh = '#9aa3a0'
  // The turnrow: packed dirt along the field's edge, lint blown about on it.
  flat(c, 34, 8, 0, 0.05, -4.4, '#b08a5e')
  for (let i = 0; i < 6; i++) flat(c, 0.6 + c.r(10 + i), 0.4 + c.r(20 + i) * 0.5, -15 + c.r(30 + i) * 30, 0.07, -0.8 - c.r(40 + i) * 6.4, lint)
  // A finished module under its tarp.
  sbox(b, 9.4, 2.3, 2.5, -11.6, 1.2, -3.2, lint, 0.08)
  sbox(b, 9.6, 0.16, 2.7, -11.6, 2.42, -3.2, pick(c, ['#1f55c9', '#2f7d4f', '#e0a526'] as const, 2), 0)
  // The module builder: an open steel box on two wheels, the tamper's bridge across it.
  const mx = 0
  const mz = -3.4
  sbox(b, 9.6, 2.7, 2.8, mx, 1.95, mz, '#e0b23a', 0.14)
  sbox(b, 9.2, 0.3, 2.4, mx, 3.4, mz, lint, 0)
  for (let i = 0; i < 5; i++) sbox(b, 0.12, 2.7, 2.9, mx - 4.0 + i * 2.0, 1.95, mz, '#b98f24', 0)
  for (const s of [-1, 1]) {
    tyre(b, 0.55, 0.4, mx - 2.6, mz + s * 1.6, cream)
    sbox(b, 0.22, 2.0, 0.22, mx + 1.4, 4.3, mz + s * 1.5, '#6a7385', 0)
  }
  sbox(b, 0.4, 0.3, 3.4, mx + 1.4, 5.3, mz, '#6a7385', 0)
  tube(b, mx + 1.4, 5.2, mz, mx + 1.4, 3.9, mz, 0.12, '#c9d2da', 4)
  sbox(b, 1.8, 0.24, 2.0, mx + 1.4, 3.8, mz, '#3a3f4a', 0)
  sbox(b, 1.1, 1.2, 1.0, mx + 1.4, 4.7, mz + 2.1, '#e0b23a', 0.1)
  plane(b, 0.9, 0.6, mx + 1.4, 4.9, mz + 2.62, '#3b4a5e')
  c.sign(c.text ?? 'RIM ROCK FARMS', 6.4, 0.95, mx - 1.2, 2.2, mz + 1.43, { bg: 'none', fg: '#22262e' })
  // The tractor and its boll buggy, the basket tipped up over the builder's side.
  vehicle(c, 'tractor', 8.2, -3.6, -Math.PI / 2, '#2f7d4f', 3)
  const bx = 12.9
  const bz = -3.6
  for (const s of [-1, 1]) tyre(b, 0.75, 0.5, bx, bz + s * 1.5, cream)
  sbox(b, 0.4, 0.3, 3.2, bx, 0.75, bz, '#3a3f4a', 0)
  tube(b, bx, 0.9, bz, 10.2, 0.8, bz, 0.08, '#3a3f4a', 4)
  for (const [ux, uz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) tube(b, bx + ux * 0.9, 0.8, bz + uz * 1.1, bx + ux * 1.5, 2.2, bz + uz * 1.2, 0.07, '#6a7385', 3)
  sbox(b, 3.6, 2.0, 2.7, bx, 3.2, bz, mesh, 0.16)
  sbox(b, 3.7, 0.16, 2.8, bx, 2.2, bz, paint, 0)
  sbox(b, 3.7, 0.16, 2.8, bx, 4.2, bz, paint, 0)
  b.ball(1.6, 0.6, 1.2, bx, 4.3, bz, lint, 0, c.r(5) * 3)
  // The stripper, coming out of the rows toward the road.
  const sx = 7.5
  const sz = -13
  for (const s of [-1, 1]) {
    tyre(b, 1.0, 0.75, sx + s * 1.65, sz + 1.3, cream)
    tyre(b, 0.6, 0.5, sx + s * 1.3, sz - 2.3, cream)
  }
  sbox(b, 2.9, 1.5, 5.2, sx, 2.0, sz - 0.3, paint, 0.14)
  frustum(b, 2.4, 2.2, 1.7, sx, 2.75, sz + 1.7, '#3b4a5e', 0.82)
  sbox(b, 2.3, 0.14, 2.1, sx, 4.52, sz + 1.7, cream, 0)
  sbox(b, 3.2, 2.3, 3.2, sx, 3.9, sz - 1.5, mesh, 0.16)
  sbox(b, 3.3, 0.18, 3.3, sx, 2.8, sz - 1.5, paint, 0)
  sbox(b, 3.3, 0.18, 3.3, sx, 5.0, sz - 1.5, paint, 0)
  b.ball(1.5, 0.55, 1.5, sx, 5.1, sz - 1.5, lint, 0, c.r(6) * 3)
  tube(b, sx + 1.25, 2.7, sz + 0.3, sx + 1.25, 5.3, sz + 0.3, 0.09, '#3a3f4a', 4)
  // Its header: a bar across six rows, a snout between each pair.
  sbox(b, 6.8, 0.9, 1.2, sx, 0.9, sz + 3.5, tone(paint, 0.88), 0.12)
  tube(b, sx - 3.3, 1.45, sz + 3.5, sx + 3.3, 1.45, sz + 3.5, 0.16, cream, 5)
  for (let i = 0; i < 5; i++) sbox(b, 0.42, 0.6, 1.3, sx - 2.72 + i * 1.36, 0.5, sz + 4.5, i % 2 ? cream : '#3a3f4a', 0.1, 0, 0.25)
  // Two hands: one waving the buggy in, one by the module with a clipboard.
  person(b, 5.4, 0, -1.4, '#c8322c', '#e8b98a', -1.2)
  person(b, -6.2, 0, -1.1, '#1f55c9', '#b9794f', 0.5, 1.75)
}

/**
 * A fishing dock on a canyon lake: a plank walk out from the bank to a square deck on posts, a
 * rowboat tied up, somebody fishing off the end and a cooler. Stands ON its origin, which is the
 * middle of the deck: put the origin a few metres out in the water and the walk runs back toward
 * the road into the bank. 6 x 17 x 3 m above the water.
 */
const dock: PropBuilder = (c) => {
  const b = c.b
  const plank = '#a98a62'
  const post = '#6b5540'
  // The land's height under water is a quarter metre below the surface.
  const deck = 0.95
  sbox(b, 1.6, 0.14, 13, 0, deck, 8.4, plank, 0.05)
  sbox(b, 5.4, 0.14, 4.2, 0, deck, 0, tone(plank, 1.05), 0.05)
  for (const [ux, uz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) footed(b, 0.24, deck + 0.5, 0.24, ux * 2.5, uz * 1.9, post, 0.3)
  for (const z of [5, 9, 13]) for (const s of [-1, 1]) footed(b, 0.2, deck + 0.02, 0.2, s * 0.7, z, post, 0.3)
  // A rail down one side of the deck.
  tube(b, -2.5, deck + 1.0, -1.9, -2.5, deck + 1.0, 1.9, 0.05, post, 3)
  tube(b, -2.5, deck + 1.0, -1.9, 2.5, deck + 1.0, -1.9, 0.05, post, 3)
  // The angler, a rod out over the water, a cooler and a bucket.
  person(b, 0.6, deck + 0.07, -1.3, pick(c, ['#c8322c', '#e0a526', '#2f7d4f'] as const, 1), '#e8b98a', Math.PI)
  tube(b, 0.85, deck + 1.2, -1.5, 1.4, deck + 2.6, -4.6, 0.025, '#22262e', 3)
  sbox(b, 0.7, 0.45, 0.45, -1.2, deck + 0.3, -1.0, '#1f55c9', 0.05)
  sbox(b, 0.72, 0.08, 0.47, -1.2, deck + 0.56, -1.0, '#f4f6fa', 0)
  // The rowboat, afloat beside the deck.
  const hull = pick(c, ['#c8322c', '#2f7d4f', '#1f55c9'] as const, 2)
  sbox(b, 1.3, 0.5, 2.6, 4.0, 0.42, 0.4, hull, 0.2, 0.2)
  frustum(b, 1.3, 1.3, 0.5, 4.0 + Math.sin(0.2) * 1.75, 0.17, 0.4 + Math.cos(0.2) * 1.75, hull, 0.45, 0.2 + Math.PI / 4, 0.2)
  sbox(b, 1.1, 0.06, 2.4, 4.0, 0.62, 0.4, '#efe6d0', 0, 0.2)
  sbox(b, 1.24, 0.07, 0.3, 4.0, 0.68, 0.2, plank, 0, 0.2)
  tube(b, 3.3, 0.6, 0.6, 2.6, deck, 1.2, 0.02, '#efe6d0', 3)
}

export const PROPS: Record<string, PropBuilder> = { windmill, university, cotton_field, round_modules, gin, bluff, cottonwood, dog_town, big_dog, dust_wall, edge_post, elm: elm_tree, harvest, dock }
