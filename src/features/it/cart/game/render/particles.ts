// Sparks, smoke, bubbles, snow, confetti: every puff in the game is one camera-facing quad in a
// single pool, drawn in one call from one painted sheet. Also here: the skid marks karts leave
// on the road, and the small pool of instances that karts and track things share.
import { BufferAttribute, BufferGeometry, CustomBlending, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Mesh, MeshBasicMaterial, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, UniformsLib, UniformsUtils } from 'three'
import type { Color, Material, Matrix4, Scene, Texture } from 'three'
import { canvas, toTexture } from './textures'

export type ParticleKind =
  | 'puff'
  | 'smoke'
  | 'spark'
  | 'streak'
  | 'bubble'
  | 'flake'
  | 'star'
  | 'glint'
  | 'splat'
  | 'drop'
  | 'chunk'
  | 'confetti'
  | 'flame'
  | 'ring'
  | 'foam'
  | 'shard'

interface Spec {
  /** Which square of the sheet, counted across then down. */
  cell: number
  /** Adds its light to what is behind it (fire, sparks) instead of covering it. */
  add: boolean
  /** Lies along the way it is moving, stretched by this many seconds of travel (0: faces the camera squarely). */
  stretch: number
  /** Goes by fading (true) or by shrinking (false). */
  fade: boolean
  /** Turns at up to this many radians a second, either way. */
  spin: number
}

const SPEC: Record<ParticleKind, Spec> = {
  puff: { cell: 0, add: false, stretch: 0, fade: false, spin: 0 },
  smoke: { cell: 1, add: false, stretch: 0, fade: true, spin: 1.2 },
  spark: { cell: 2, add: true, stretch: 0.045, fade: true, spin: 0 },
  streak: { cell: 3, add: false, stretch: 0.28, fade: true, spin: 0 },
  bubble: { cell: 4, add: false, stretch: 0, fade: false, spin: 0 },
  flake: { cell: 5, add: false, stretch: 0, fade: false, spin: 0 },
  star: { cell: 6, add: false, stretch: 0, fade: false, spin: 5 },
  glint: { cell: 7, add: true, stretch: 0, fade: true, spin: 2 },
  splat: { cell: 8, add: false, stretch: 0, fade: false, spin: 2 },
  drop: { cell: 9, add: false, stretch: 0.03, fade: true, spin: 0 },
  chunk: { cell: 10, add: false, stretch: 0, fade: false, spin: 7 },
  confetti: { cell: 11, add: false, stretch: 0, fade: false, spin: 9 },
  flame: { cell: 12, add: true, stretch: 0, fade: true, spin: 3 },
  ring: { cell: 13, add: true, stretch: 0, fade: true, spin: 0 },
  foam: { cell: 14, add: false, stretch: 0, fade: false, spin: 1 },
  shard: { cell: 15, add: false, stretch: 0, fade: false, spin: 10 },
}
const KINDS = Object.keys(SPEC) as ParticleKind[]
const KIND_INDEX = {} as Record<ParticleKind, number>
KINDS.forEach((k, i) => (KIND_INDEX[k] = i))

export interface EmitOpts {
  /** Size change per second, as a fraction of the starting size. */
  grow?: number
  /** Downward pull, m/s². Negative floats up. */
  gravity?: number
  /** Fraction of speed lost per second. */
  drag?: number
  /** Turn, radians a second (default: a random one of the kind's own). */
  spin?: number
}

const CAP = 1500
// x y z vx vy vz life max size grow gravity drag r g b kind rot spin
const STRIDE = 18
const GRID = 4

/** sRGB bytes to the linear light the renderer works in. */
const LINEAR = new Float32Array(256)
for (let i = 0; i < 256; i++) {
  const c = i / 255
  LINEAR[i] = c < 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

/** The sheet: sixteen small pictures, white on clear, tinted by each particle's colour. */
function paintSheet(): Texture {
  const S = 128
  const [c, g] = canvas(S * GRID, S * GRID)
  const cell = (i: number, draw: () => void) => {
    g.save()
    g.beginPath()
    g.rect((i % GRID) * S, Math.floor(i / GRID) * S, S, S)
    g.clip()
    g.translate((i % GRID) * S + S / 2, Math.floor(i / GRID) * S + S / 2)
    draw()
    g.restore()
  }
  const radial = (r: number, stops: [number, number][], x = 0, y = 0) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r)
    for (const [at, a] of stops) gr.addColorStop(at, `rgba(255,255,255,${a})`)
    g.fillStyle = gr
    g.beginPath()
    g.arc(x, y, r, 0, Math.PI * 2)
    g.fill()
  }
  // A cheap repeatable scatter for the lumpy ones.
  let seed = 7
  const rnd = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  cell(0, () => radial(58, [[0, 0.95], [0.5, 0.7], [1, 0]]))
  cell(1, () => {
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2
      const d = i === 0 ? 0 : 22 + rnd() * 8
      radial(27 + rnd() * 8, [[0, 0.34], [0.55, 0.2], [1, 0]], Math.cos(a) * d, Math.sin(a) * d)
    }
  })
  cell(2, () => {
    g.scale(1, 0.34)
    radial(58, [[0, 1], [0.25, 0.95], [0.6, 0.4], [1, 0]])
  })
  cell(3, () => {
    g.scale(1, 0.34)
    radial(60, [[0, 0.95], [0.5, 0.6], [1, 0]])
  })
  cell(4, () => {
    const gr = g.createRadialGradient(-14, -16, 4, 0, 0, 54)
    gr.addColorStop(0, 'rgba(255,255,255,0.85)')
    gr.addColorStop(0.35, 'rgba(255,255,255,0.16)')
    gr.addColorStop(0.82, 'rgba(255,255,255,0.3)')
    gr.addColorStop(1, 'rgba(255,255,255,0.75)')
    g.fillStyle = gr
    g.beginPath()
    g.arc(0, 0, 54, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = 'rgba(255,255,255,0.98)'
    g.lineWidth = 5
    g.stroke()
    g.fillStyle = 'rgba(255,255,255,0.98)'
    g.beginPath()
    g.ellipse(-20, -24, 13, 7, -0.7, 0, Math.PI * 2)
    g.fill()
    g.beginPath()
    g.arc(22, 26, 4, 0, Math.PI * 2)
    g.fill()
  })
  cell(5, () => radial(56, [[0, 1], [0.45, 0.85], [1, 0]]))
  const pointed = (points: number, outer: number, inner: number) => {
    g.beginPath()
    for (let i = 0; i < points * 2; i++) {
      const r = i % 2 ? inner : outer
      const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r)
    }
    g.closePath()
  }
  cell(6, () => {
    g.lineJoin = 'round'
    g.fillStyle = '#ffffff'
    pointed(5, 54, 25)
    g.fill()
    // A darker rim, so a star reads against a pale sky.
    g.strokeStyle = 'rgba(150,150,150,0.9)'
    g.lineWidth = 5
    g.stroke()
  })
  cell(7, () => {
    radial(30, [[0, 1], [0.4, 0.5], [1, 0]])
    g.fillStyle = '#ffffff'
    pointed(4, 60, 7)
    g.fill()
  })
  cell(8, () => {
    g.fillStyle = '#ffffff'
    g.beginPath()
    for (let i = 0; i <= 20; i++) {
      const a = (i / 20) * Math.PI * 2
      const r = 30 + rnd() * 24
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r)
    }
    g.closePath()
    g.fill()
    for (let i = 0; i < 5; i++) {
      g.beginPath()
      g.arc((rnd() - 0.5) * 100, (rnd() - 0.5) * 100, 5 + rnd() * 5, 0, Math.PI * 2)
      g.fill()
    }
  })
  cell(9, () => {
    g.scale(1, 0.5)
    radial(56, [[0, 1], [0.55, 0.9], [0.8, 0.5], [1, 0]])
  })
  cell(10, () => {
    g.fillStyle = '#ffffff'
    g.beginPath()
    for (let i = 0; i <= 9; i++) {
      const a = (i / 9) * Math.PI * 2
      const r = 36 + rnd() * 20
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r)
    }
    g.closePath()
    g.fill()
    g.fillStyle = 'rgba(120,120,120,0.55)'
    g.beginPath()
    g.ellipse(8, 14, 30, 18, 0.4, 0, Math.PI * 2)
    g.fill()
  })
  cell(11, () => {
    g.fillStyle = '#ffffff'
    g.fillRect(-46, -26, 92, 52)
    g.fillStyle = 'rgba(160,160,160,0.6)'
    g.fillRect(-46, 4, 92, 22)
  })
  cell(12, () => {
    const gr = g.createRadialGradient(0, 14, 0, 0, 6, 56)
    gr.addColorStop(0, 'rgba(255,255,255,1)')
    gr.addColorStop(0.4, 'rgba(255,255,255,0.75)')
    gr.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = gr
    g.beginPath()
    g.moveTo(0, -58)
    g.bezierCurveTo(34, -18, 46, 16, 28, 40)
    g.bezierCurveTo(14, 58, -14, 58, -28, 40)
    g.bezierCurveTo(-46, 16, -34, -18, 0, -58)
    g.fill()
  })
  cell(13, () => {
    const gr = g.createRadialGradient(0, 0, 34, 0, 0, 60)
    gr.addColorStop(0, 'rgba(255,255,255,0)')
    gr.addColorStop(0.55, 'rgba(255,255,255,0.95)')
    gr.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = gr
    g.beginPath()
    g.arc(0, 0, 60, 0, Math.PI * 2)
    g.fill()
  })
  cell(14, () => {
    for (let i = 0; i < 12; i++) {
      const a = rnd() * Math.PI * 2
      const d = i < 3 ? rnd() * 12 : 16 + rnd() * 24
      const r = 10 + rnd() * 12
      const x = Math.cos(a) * d
      const y = Math.sin(a) * d
      g.fillStyle = 'rgba(255,255,255,0.92)'
      g.beginPath()
      g.arc(x, y, r, 0, Math.PI * 2)
      g.fill()
      g.strokeStyle = 'rgba(170,190,210,0.7)'
      g.lineWidth = 2.5
      g.stroke()
    }
  })
  cell(15, () => {
    g.fillStyle = '#ffffff'
    g.beginPath()
    g.moveTo(-40, 44)
    g.lineTo(4, -54)
    g.lineTo(46, 30)
    g.closePath()
    g.fill()
    g.fillStyle = 'rgba(150,170,190,0.55)'
    g.beginPath()
    g.moveTo(-40, 44)
    g.lineTo(4, -54)
    g.lineTo(0, 36)
    g.closePath()
    g.fill()
  })
  return toTexture(c)
}

const VERT = /* glsl */ `
attribute vec4 aPosSize;
attribute vec4 aVelRot;
attribute vec4 aColor;
attribute vec4 aCell;
varying vec2 vUv;
varying vec4 vColor;
varying float vAdd;
#include <fog_pars_vertex>
void main() {
  vec4 mvPosition = viewMatrix * vec4(aPosSize.xyz, 1.0);
  vec2 c = position.xy;
  vec2 off;
  if (aCell.w > 0.0) {
    // The way it crosses the screen, which for something coming at the camera is outward from the middle.
    vec3 vv = (viewMatrix * vec4(aVelRot.xyz, 0.0)).xyz;
    vec2 across = (mvPosition.xy * vv.z - vv.xy * mvPosition.z) / max(0.5, -mvPosition.z);
    float l = length(across);
    vec2 dir = l > 0.0001 ? across / l : vec2(1.0, 0.0);
    l = min(l, 10.0);
    off = dir * c.x * (aPosSize.w + aCell.w * l) + vec2(-dir.y, dir.x) * c.y * aPosSize.w;
  } else {
    float cs = cos(aVelRot.w);
    float sn = sin(aVelRot.w);
    off = vec2(c.x * cs - c.y * sn, c.x * sn + c.y * cs) * aPosSize.w;
  }
  mvPosition.xy += off;
  gl_Position = projectionMatrix * mvPosition;
  vUv = aCell.xy + (uv * 0.94 + 0.03) * ${(1 / GRID).toFixed(4)};
  vColor = aColor;
  // Thin air right at the lens: the chase seat flies through what the kart ahead of it burst
  // (an item box's bubbles a quarter of a second on), and one bubble there hid the whole kart.
  vColor.a *= smoothstep(1.0, 3.6, -mvPosition.z);
  vAdd = aCell.z;
  #include <fog_vertex>
}`

const FRAG = /* glsl */ `
uniform sampler2D map;
uniform float light;
varying vec2 vUv;
varying vec4 vColor;
varying float vAdd;
#include <fog_pars_fragment>
void main() {
  vec4 t = texture2D(map, vUv);
  float a = t.a * vColor.a;
  // Smoke and dust take the light of the place; fire and sparks make their own.
  vec3 col = t.rgb * vColor.rgb * mix(light, 1.0, vAdd);
  float fogged = 0.0;
  #ifdef USE_FOG
    fogged = smoothstep(fogNear, fogFar, vFogDepth);
    col = mix(col, fogColor, fogged * (1.0 - vAdd));
  #endif
  a *= 1.0 - fogged * vAdd;
  // Colour times cover, and cover left out for the ones that add: fire and smoke in one pass.
  gl_FragColor = vec4(linearToOutputTexel(vec4(col, 1.0)).rgb * a, a * (1.0 - vAdd));
}`

export class Particles {
  private scene: Scene
  private mesh: Mesh
  private geo: InstancedBufferGeometry
  private mat: ShaderMaterial
  private tex: Texture
  private d = new Float32Array(CAP * STRIDE)
  private n = 0
  private aPos: InstancedBufferAttribute
  private aVel: InstancedBufferAttribute
  private aCol: InstancedBufferAttribute
  private aCell: InstancedBufferAttribute

  constructor(scene: Scene) {
    this.scene = scene
    this.tex = paintSheet()
    const geo = (this.geo = new InstancedBufferGeometry())
    geo.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3))
    geo.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2))
    geo.setIndex([0, 1, 2, 0, 2, 3])
    const attr = (name: string) => {
      const a = new InstancedBufferAttribute(new Float32Array(CAP * 4), 4)
      a.setUsage(DynamicDrawUsage)
      geo.setAttribute(name, a)
      return a
    }
    this.aPos = attr('aPosSize')
    this.aVel = attr('aVelRot')
    this.aCol = attr('aColor')
    this.aCell = attr('aCell')
    geo.instanceCount = 0
    this.mat = new ShaderMaterial({
      uniforms: UniformsUtils.merge([UniformsLib.fog, { map: { value: null }, light: { value: 1 } }]),
      vertexShader: VERT,
      fragmentShader: FRAG,
      fog: true,
      transparent: true,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      blendSrcAlpha: OneFactor,
      blendDstAlpha: OneMinusSrcAlphaFactor,
    })
    this.mat.uniforms.map.value = this.tex
    this.mesh = new Mesh(geo, this.mat)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 6
    this.mesh.visible = false
    scene.add(this.mesh)
  }

  emit(kind: ParticleKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, color: number, o?: EmitOpts): void {
    // Full: one at random gives way.
    const i = this.n < CAP ? this.n++ : Math.floor(Math.random() * CAP)
    const d = this.d
    const b = i * STRIDE
    const spec = SPEC[kind]
    d[b] = x
    d[b + 1] = y
    d[b + 2] = z
    d[b + 3] = vx
    d[b + 4] = vy
    d[b + 5] = vz
    d[b + 6] = life
    d[b + 7] = life
    d[b + 8] = size
    d[b + 9] = o?.grow ?? 0
    d[b + 10] = o?.gravity ?? 0
    d[b + 11] = o?.drag ?? 0
    d[b + 12] = LINEAR[(color >> 16) & 255]
    d[b + 13] = LINEAR[(color >> 8) & 255]
    d[b + 14] = LINEAR[color & 255]
    d[b + 15] = KIND_INDEX[kind]
    d[b + 16] = spec.spin ? Math.random() * 6.283 : 0
    d[b + 17] = o?.spin ?? (spec.spin ? (Math.random() * 2 - 1) * spec.spin : 0)
  }

  update(dt: number): void {
    const d = this.d
    const P = this.aPos.array as Float32Array
    const V = this.aVel.array as Float32Array
    const C = this.aCol.array as Float32Array
    const U = this.aCell.array as Float32Array
    let i = 0
    while (i < this.n) {
      const b = i * STRIDE
      d[b + 6] -= dt
      if (d[b + 6] <= 0) {
        // Fill the hole with the last one.
        this.n--
        if (i !== this.n) d.copyWithin(b, this.n * STRIDE, this.n * STRIDE + STRIDE)
        continue
      }
      const drag = Math.max(0, 1 - d[b + 11] * dt)
      d[b + 3] *= drag
      d[b + 4] = d[b + 4] * drag - d[b + 10] * dt
      d[b + 5] *= drag
      d[b] += d[b + 3] * dt
      d[b + 1] += d[b + 4] * dt
      d[b + 2] += d[b + 5] * dt
      d[b + 16] += d[b + 17] * dt
      const spec = SPEC[KINDS[d[b + 15]]]
      const age = 1 - d[b + 6] / d[b + 7]
      // Pop in fast, then go (by fading or by shrinking) over the last stretch.
      const out = age > 0.6 ? (1 - age) / 0.4 : 1
      const pop = Math.min(1, age * 10 + 0.35)
      const size = d[b + 8] * (1 + d[b + 9] * age * d[b + 7]) * (spec.fade ? 1 : out) * pop
      const o = i * 4
      P[o] = d[b]
      P[o + 1] = d[b + 1]
      P[o + 2] = d[b + 2]
      P[o + 3] = size
      V[o] = d[b + 3]
      V[o + 1] = d[b + 4]
      V[o + 2] = d[b + 5]
      V[o + 3] = d[b + 16]
      C[o] = d[b + 12]
      C[o + 1] = d[b + 13]
      C[o + 2] = d[b + 14]
      C[o + 3] = spec.fade ? out : 1
      U[o] = (spec.cell % GRID) / GRID
      U[o + 1] = 1 - (Math.floor(spec.cell / GRID) + 1) / GRID
      U[o + 2] = spec.add ? 1 : 0
      U[o + 3] = spec.stretch
      i++
    }
    this.geo.instanceCount = this.n
    this.mesh.visible = this.n > 0
    if (this.n > 0) {
      this.upload(this.aPos)
      this.upload(this.aVel)
      this.upload(this.aCol)
      this.upload(this.aCell)
    }
  }

  private upload(a: InstancedBufferAttribute): void {
    a.clearUpdateRanges()
    a.addUpdateRange(0, this.n * 4)
    a.needsUpdate = true
  }

  /** How bright the place is (1 outside, less in a cave): smoke, dust and snow follow it, fire does not. */
  set light(v: number) {
    this.mat.uniforms.light.value = v
  }

  /** How many are alive (for the dev tools). */
  get count(): number {
    return this.n
  }

  clear(): void {
    this.n = 0
    this.geo.instanceCount = 0
    this.mesh.visible = false
  }

  dispose(): void {
    this.scene.remove(this.mesh)
    this.geo.dispose()
    this.mat.dispose()
    this.tex.dispose()
  }
}

// ---------------------------------------------------------------- skid marks

const SKID_QUADS = 1100
/** Marks shorter than this are not worth a quad. */
const SKID_STEP = 0.45

/**
 * The rubber a drifting kart lays down: a ring of flat quads, the oldest overwritten. Each
 * trail (a kart's rear wheel) joins its last point to its new one.
 */
export class SkidMarks {
  private scene: Scene
  private mesh: Mesh
  private geo = new BufferGeometry()
  private mat: MeshBasicMaterial
  private pos = new Float32Array(SKID_QUADS * 12)
  private col = new Float32Array(SKID_QUADS * 16)
  private next = 0
  private used = 0
  private fadeT = 0
  // Per trail: on, the last centre, the last two edge points.
  private trail = new Float32Array(64 * 10)

  constructor(scene: Scene) {
    this.scene = scene
    const idx = new Uint16Array(SKID_QUADS * 6)
    for (let q = 0; q < SKID_QUADS; q++) idx.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4 + 1, q * 4 + 3, q * 4 + 2], q * 6)
    const p = new BufferAttribute(this.pos, 3)
    const c = new BufferAttribute(this.col, 4)
    p.setUsage(DynamicDrawUsage)
    c.setUsage(DynamicDrawUsage)
    this.geo.setAttribute('position', p)
    this.geo.setAttribute('color', c)
    this.geo.setIndex(new BufferAttribute(idx, 1))
    this.mat = new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })
    this.mesh = new Mesh(this.geo, this.mat)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 1
    this.mesh.visible = false
    scene.add(this.mesh)
  }

  /**
   * A wheel is marking the ground at (x, y, z), travelling along (dx, dz) (unit). `shade` is
   * 0..1 grey and `alpha` how heavy the mark is.
   */
  mark(slot: number, x: number, y: number, z: number, dx: number, dz: number, halfWidth: number, shade: number, alpha: number): void {
    const t = this.trail
    const o = slot * 10
    // Across the direction of travel.
    const lx = x + dz * halfWidth
    const lz = z - dx * halfWidth
    const rx = x - dz * halfWidth
    const rz = z + dx * halfWidth
    if (!t[o]) {
      t[o] = 1
    } else {
      const ex = x - t[o + 1]
      const ez = z - t[o + 3]
      const d2 = ex * ex + ez * ez
      if (d2 < SKID_STEP * SKID_STEP) return
      // A jump (a rescue, a hop): do not draw a line across the map.
      if (d2 < 36) {
        const q = this.next
        this.next = (this.next + 1) % SKID_QUADS
        this.used = Math.min(SKID_QUADS, this.used + 1)
        const p = this.pos
        const c = this.col
        const a = q * 12
        p[a] = t[o + 4]
        p[a + 1] = t[o + 5]
        p[a + 2] = t[o + 6]
        p[a + 3] = t[o + 7]
        p[a + 4] = t[o + 8]
        p[a + 5] = t[o + 9]
        p[a + 6] = lx
        p[a + 7] = y
        p[a + 8] = lz
        p[a + 9] = rx
        p[a + 10] = y
        p[a + 11] = rz
        for (let k = 0; k < 4; k++) {
          const b = q * 16 + k * 4
          c[b] = shade
          c[b + 1] = shade
          c[b + 2] = shade
          c[b + 3] = alpha
        }
        this.geo.getAttribute('position').needsUpdate = true
        this.geo.getAttribute('color').needsUpdate = true
        this.mesh.visible = true
      }
    }
    t[o + 1] = x
    t[o + 2] = y
    t[o + 3] = z
    t[o + 4] = lx
    t[o + 5] = y
    t[o + 6] = lz
    t[o + 7] = rx
    t[o + 8] = y
    t[o + 9] = rz
  }

  /** How bright the place is (1 outside): unlit rubber on a cave's dark road would show pale. */
  set light(v: number) {
    this.mat.color.setScalar(v)
  }

  /** The wheel has stopped marking: its next mark starts a new line. */
  lift(slot: number): void {
    this.trail[slot * 10] = 0
  }

  /** Old rubber wears away. */
  update(dt: number): void {
    if (!this.used) return
    this.fadeT += dt
    if (this.fadeT < 0.5) return
    this.fadeT = 0
    const c = this.col
    let any = false
    for (let i = 3; i < SKID_QUADS * 16; i += 4) {
      if (c[i] > 0.004) {
        c[i] *= 0.965
        any = true
      } else c[i] = 0
    }
    this.geo.getAttribute('color').needsUpdate = true
    if (!any) {
      this.used = 0
      this.mesh.visible = false
    }
  }

  clear(): void {
    this.pos.fill(0)
    this.col.fill(0)
    this.trail.fill(0)
    this.next = 0
    this.used = 0
    this.geo.getAttribute('position').needsUpdate = true
    this.geo.getAttribute('color').needsUpdate = true
    this.mesh.visible = false
  }

  dispose(): void {
    this.scene.remove(this.mesh)
    this.geo.dispose()
    this.mat.dispose()
  }
}

// ---------------------------------------------------------------- shared instances

/**
 * One shape drawn many times in one call (every wheel in the race, every item box on the
 * track). Filled afresh each frame: `begin`, a `put` for each one, `end`.
 */
export class InstPool {
  readonly mesh: InstancedMesh
  private scene: Scene
  private cap: number
  private n = 0
  private tinted: boolean

  constructor(scene: Scene, geo: BufferGeometry, mat: Material, cap: number, tinted = false, order = 0) {
    this.scene = scene
    this.cap = cap
    this.tinted = tinted
    this.mesh = new InstancedMesh(geo, mat, cap)
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    // They move every frame: a bounding sphere worked out once would cull them wrongly.
    this.mesh.frustumCulled = false
    this.mesh.count = 0
    this.mesh.visible = false
    this.mesh.renderOrder = order
    if (tinted) {
      const col = new InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3)
      col.setUsage(DynamicDrawUsage)
      this.mesh.instanceColor = col
    }
    scene.add(this.mesh)
  }

  begin(): void {
    this.n = 0
  }

  /** Add one. Returns false if the pool is full (it is simply not drawn). */
  put(m: Matrix4, tint?: Color): boolean {
    if (this.n >= this.cap) return false
    this.mesh.setMatrixAt(this.n, m)
    if (this.tinted && tint) this.mesh.setColorAt(this.n, tint)
    this.n++
    return true
  }

  end(): void {
    this.mesh.count = this.n
    this.mesh.visible = this.n > 0
    if (this.n > 0) {
      this.mesh.instanceMatrix.needsUpdate = true
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true
    }
  }

  dispose(): void {
    this.scene.remove(this.mesh)
    this.mesh.dispose()
  }
}
