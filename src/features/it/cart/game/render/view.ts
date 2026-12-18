// The picture: one three.js scene per course, the sky and light of its part of the country,
// the karts, the cameras (the chase seat, the track's introduction, the finish, the roadside
// cameras of the title screen), and every puff of dust.
import { Color, DirectionalLight, Fog, HemisphereLight, PerspectiveCamera, Scene, SRGBColorSpace, TextureLoader, Vector3, WebGLRenderer } from 'three'
import type { BufferGeometry, Texture } from 'three'
import { BRIDGE, DROP_L, DROP_R, GAP, newGroundSample, ROOF } from '../sim/course'
import type { Course } from '../sim/course'
import { angleDiff, clamp, lerp, makeRng } from '../sim/mathx'
import type { Race } from '../sim/race'
import { gustStrength } from '../sim/race'
import { ROSTER } from '../roster'
import { FX } from '../types'
import type { CharId, Kart } from '../types'
import { buildArenaMeshes } from './arenamesh'
import { buildBackdrop } from './backdrop'
import type { Backdrop } from './backdrop'
import { ART_PARTS, charArt, loadArtTextures } from './art'
import type { ArtSet } from './art'
import { buildCourseMeshes } from './coursemesh'
import type { Animated, CourseMeshes } from './coursemesh'
import { EntityViews, itemModels } from './entityview'
import { KartViews, TUMBLE } from './kartview'
import { Particles, SkidMarks } from './particles'
import type { EmitOpts } from './particles'
import { addProp, finishProps, newPropSink } from './props'
import type { PropSink } from './props'
import { THEMES } from './themes'
import type { Theme } from './themes'

export type CameraMode =
  | { kind: 'chase'; kart: number }
  /** The track's introduction before the countdown: scenic shots, then a swoop in behind the kart. `t` runs 0..1. */
  | { kind: 'intro'; kart: number; t: number }
  /** A kart that has finished, from a string of cameras around it. */
  | { kind: 'orbit'; kart: number }
  /** Television: roadside, crane, on-board and helicopter cameras on whoever leads (the title screen). */
  | { kind: 'tv'; kart: number }
  /** Dev tools: a camera put somewhere and pointed at something. */
  | { kind: 'free'; kart: number; pos: [number, number, number]; look: [number, number, number] }

/** What `View.fetch` brings in: the drivers' atlases and the logo (null if it could not be had). */
export interface ViewFiles {
  tex: Record<CharId, Texture>
  logo: Texture | null
}

const pose = { x: 0, y: 0, z: 0, yaw: 0 }
const out = { x: 0, y: 0, z: 0, yaw: 0 }
const g = newGroundSample()
const v3 = new Vector3()
const look = new Vector3()
const cA = new Color()
const cB = new Color()

const O_DUST: EmitOpts = { grow: 2.2, drag: 2.2 }
const O_STAR: EmitOpts = { gravity: 12, drag: 0.8 }
const O_SPARK: EmitOpts = { gravity: 14 }
const O_RISE: EmitOpts = { gravity: -2, drag: 2 }
const O_FALL: EmitOpts = { gravity: 16 }
const O_RING: EmitOpts = { grow: 10 }
const O_RING_SLOW: EmitOpts = { grow: 5 }
const O_FLAME: EmitOpts = { grow: -1.4, drag: 2.5 }
const O_CONFETTI: EmitOpts = { gravity: 5, drag: 1.6 }
const O_DROP: EmitOpts = { gravity: 15 }
const O_TRICK: EmitOpts = { gravity: 3, drag: 1.3, grow: -0.6 }
const TRICK_TINTS = [0xffd93a, 0xffffff, 0x8fe8ff]
const PARTY = [0xe02b2b, 0x1f6fd6, 0xffffff, 0xffd23a, 0x3ad1ff, 0x7dff9b]
const TV_ORDER = [0, 3, 1, 4, 2, 5]

/**
 * One scenic shot of the introduction. Either a flight in above the road toward sample `idx` (a
 * jump, a bridge, a cave mouth), or with `pan` a rise past a landmark standing beside the road
 * there, at (lx, ly, lz) on the road's `side`, which the camera turns to keep in view.
 */
interface IntroShot {
  idx: number
  pan: boolean
  side: number
  lx: number
  ly: number
  lz: number
}

/** How far before its place a fly-in starts and how far it travels, and the same for a pan; in samples. */
const FLY_FROM = 58
const FLY_RUN = 26
const PAN_FROM = 46
const PAN_RUN = 30

/** The big scenery every track may use, worth pointing a camera at. */
const SIGHTS = new Set(['watertower', 'elevator', 'barn', 'windmill', 'derrick', 'pumpjack', 'tower', 'turbine', 'butte', 'silo', 'cavemouth', 'grandstand', 'billboard', 'tank'])

/** How much a prop is worth a look in the introduction: most for the track's own landmarks ('waco.suspension_tower'). */
function sightWorth(kind: string, track: string): number {
  if (kind.startsWith(track + '.')) return 3
  if (SIGHTS.has(kind)) return 2
  // A building from the shared town set; not the small things of the roadside set.
  if (kind.startsWith('town.')) return 1.5
  return 0
}

function rnd(): number {
  return Math.random() - 0.5
}

function smooth(t: number): number {
  const u = clamp(t, 0, 1)
  return u * u * u * (u * (u * 6 - 15) + 10)
}

export class View {
  readonly renderer: WebGLRenderer
  readonly scene = new Scene()
  readonly camera = new PerspectiveCamera(64, 16 / 9, 0.3, 2400)
  readonly art: ArtSet
  private karts: KartViews
  private entities: EntityViews
  readonly particles: Particles
  private skids: SkidMarks
  private models: Record<string, BufferGeometry>
  private logo: Texture | null
  private artTex: Record<CharId, Texture>
  private theme: Theme = THEMES.plains
  private meshes: CourseMeshes | null = null
  private sink: PropSink | null = null
  private animated: Animated[] = []
  private backdrop: Backdrop | null = null
  private hemi = new HemisphereLight('#ffffff', '#888888', 1)
  private sun = new DirectionalLight('#ffffff', 2)
  private fog = new Fog('#ffffff', 100, 600)
  /** 1 wash tunnel, 2 cave, per centre-line sample. */
  private roofKind = new Uint8Array(0)
  private cave = 0
  private time = 0
  // The chase seat.
  private camYaw = 0
  private camY = 0
  private camDist = 6
  private camSlope = 0
  /** 0 on the road, 1 when the kart is well up in a flight: the seat rises over it and looks down at the landing. */
  private loft = 0
  private camReady = false
  private camKart = 0
  private fov = 64
  private kick = 0
  private shake = 0
  private dip = 0
  private dipV = 0
  // Which camera is live, and how long it has been.
  private lastKind = ''
  private modeT = 0
  private shot = -1
  private cutNow = false
  private introShots: [IntroShot, IntroShot] = [
    { idx: 0, pan: false, side: 1, lx: 0, ly: 0, lz: 0 },
    { idx: 0, pan: false, side: -1, lx: 0, ly: 0, lz: 0 },
  ]
  // Television.
  private tvN = 0
  private tvShot = 0
  private tvIndex = -1
  private tvUntil = 0
  private tvSide = 1
  private tvPos = new Vector3()
  private lookS = new Vector3()
  private coarse: boolean
  private dpr = 1
  private slowFrames = 0
  private fastFrames = 0
  private width = 1
  private height = 1
  /** Set by the app: the HUD wants to know when the camera is inside a wash tunnel. */
  inWash = false

  private constructor(canvas: HTMLCanvasElement, art: ArtSet, tex: Record<CharId, Texture>, logo: Texture | null) {
    this.coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
    this.renderer = new WebGLRenderer({ canvas, antialias: !this.coarse, powerPreference: 'high-performance', alpha: false })
    this.renderer.outputColorSpace = SRGBColorSpace
    this.dpr = Math.min(typeof devicePixelRatio === 'number' ? devicePixelRatio : 1, this.coarse ? 1.5 : 2)
    this.art = art
    this.logo = logo
    this.artTex = tex
    this.scene.fog = this.fog
    this.scene.add(this.hemi, this.sun)
    this.particles = new Particles(this.scene)
    this.skids = new SkidMarks(this.scene)
    this.models = itemModels()
    this.karts = new KartViews(this.scene, art, tex, this.particles, this.skids, this.models)
    this.entities = new EntityViews(this.scene, this.particles, this.models)
  }

  /** How many pictures `fetch` waits for: it calls `onFile` once as each one settles, for the loading screen. */
  static readonly FILES = ART_PARTS + 1

  /** The pictures the view is made from. Nothing here needs WebGL or holds the page up. */
  static async fetch(onFile?: () => void): Promise<ViewFiles> {
    const [tex, logo] = await Promise.all([
      loadArtTextures(onFile),
      new TextureLoader()
        .loadAsync('/mighty-wash-logo.png')
        .then((t) => {
          t.colorSpace = SRGBColorSpace
          t.anisotropy = 4
          return t
        })
        .catch(() => null)
        .finally(onFile),
    ])
    return { tex, logo }
  }

  /** The view itself, from its pictures: the renderer and every model, built in one go. Throws without WebGL. */
  static make(canvas: HTMLCanvasElement, files: ViewFiles): View {
    return new View(canvas, charArt(), files.tex, files.logo)
  }

  static async create(canvas: HTMLCanvasElement): Promise<View> {
    return View.make(canvas, await View.fetch())
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, Math.floor(width))
    this.height = Math.max(1, Math.floor(height))
    this.renderer.setPixelRatio(this.dpr)
    this.renderer.setSize(this.width, this.height, false)
    this.camera.aspect = this.width / this.height
    this.camera.updateProjectionMatrix()
  }

  // ---------------------------------------------------------------- building a course

  setCourse(course: Course): void {
    this.clearCourse()
    const themeId = course.track?.theme ?? course.arena?.theme ?? 'plains'
    const theme = (this.theme = THEMES[themeId])
    this.fog.color.set(theme.fog)
    this.fog.near = theme.fogNear
    this.fog.far = theme.fogFar
    this.hemi.color.set(theme.skyLight)
    this.hemi.groundColor.set(theme.groundLight)
    this.hemi.intensity = theme.ambient
    this.sun.color.set(theme.sun)
    this.sun.intensity = theme.sunPower
    this.sun.position.set(...theme.sunDir).normalize().multiplyScalar(100)
    this.renderer.setClearColor(theme.fog)
    this.backdrop = buildBackdrop(theme, course)
    this.scene.add(this.backdrop.group)

    const sink = (this.sink = newPropSink(theme, this.logo))
    if (course.kind === 'track') {
      this.meshes = buildCourseMeshes(course, theme, this.logo)
      this.placeProps(course, sink, this.meshes)
      const def = course.track!
      this.roofKind = new Uint8Array(course.n)
      for (const t of def.tunnels ?? []) {
        const i0 = course.indexAt(t.from)
        const count = (course.indexAt(t.to) - i0 + course.n) % course.n
        for (let k = 0; k <= count; k++) this.roofKind[(i0 + k) % course.n] = t.kind === 'wash' ? 1 : 2
      }
      this.pickIntroShots(course, this.meshes)
    } else {
      this.meshes = buildArenaMeshes(course, theme, sink)
      this.roofKind = new Uint8Array(0)
    }
    finishProps(sink)
    this.scene.add(this.meshes.group, sink.group)
    this.animated = [...this.meshes.animated, ...sink.animated]
    this.karts.dust = this.dust()
    this.karts.snow = theme.weather === 'snow'
    this.entities.dust = theme.weather === 'snow' ? 0xffffff : this.dust()
    this.karts.roofKind = this.roofKind
    this.cave = 0
    this.camReady = false
  }

  private placeProps(course: Course, sink: PropSink, meshes: CourseMeshes): void {
    const def = course.track!
    const n = course.n
    const flat = course.margin + 2
    for (const p of def.props ?? []) {
      const count = p.count ?? 1
      for (let c = 0; c < count; c++) {
        const i = course.indexAt(p.at + c * (p.step ?? 0.01))
        const side = p.off >= 0 ? 1 : -1
        const dist = Math.abs(p.off)
        course.at(i, side * (course.hw[i] + dist), out)
        // The run-off is at the road's own height, except where there is none: beside a jump's gap
        // the ground is gone (nothing can stand there), and on a cliff side it is far below.
        const f = course.flags[i]
        // (The cliff's face starts 0.7 m outside the road's edge: a post nearer than that is on the brink.)
        const cliff = (f & (side > 0 ? DROP_L : DROP_R)) !== 0 && !(f & (ROOF | BRIDGE)) && dist > 0.7
        if (dist <= flat && f & GAP) continue
        const y = dist <= flat && !cliff ? out.y : meshes.heightAt(out.x, out.z)
        if (cliff && def.water && y <= def.water.y) continue
        // Facing the road: from the prop toward the centre line.
        const yaw = Math.atan2(-side * course.tz[i], side * course.tx[i]) + (p.turn ?? 0)
        addProp(sink, p.kind, out.x, y, out.z, yaw, p.scale ?? 1, p.text, (p.seed ?? 0) + c, { halfW: course.hw[i], off: dist, side })
      }
    }
    const rng = makeRng(n * 31 + 7)
    for (const s of def.scatter ?? []) {
      let placed = 0
      for (let tries = 0; tries < s.count * 6 && placed < s.count; tries++) {
        const i = rng.int(n)
        if (course.flags[i] & ROOF) continue
        const side = rng.next() < 0.5 ? 1 : -1
        const dist = rng.range(s.near, s.far)
        course.at(i, side * (course.hw[i] + dist), out)
        // Not on some other stretch of the road.
        let clear = true
        for (let j = 0; j < n; j += 5) {
          const d = Math.hypot(course.px[j] - out.x, course.pz[j] - out.z)
          if (d < course.hw[j] + Math.min(dist, s.near) * 0.9) {
            clear = false
            break
          }
        }
        if (!clear) continue
        // Nothing is scattered in the air beside a bridge or a gap, and beside a cliff it stands at the foot.
        const f = course.flags[i]
        if (dist <= flat && f & (BRIDGE | GAP)) continue
        const cliff = (f & (side > 0 ? DROP_L : DROP_R)) !== 0 && dist > 0.7
        const y = dist <= flat && !cliff ? out.y : meshes.heightAt(out.x, out.z)
        // Nothing grows in a river or a pond (heightAt never reads lower than just under the surface).
        if (def.water && (dist > flat || cliff) && y <= def.water.y) continue
        const scale = s.scale ? rng.range(s.scale[0], s.scale[1]) : 1
        addProp(sink, s.kind, out.x, y, out.z, rng.next() * Math.PI * 2, scale, undefined, tries, { halfW: course.hw[i], off: dist, side })
        placed++
      }
    }
  }

  /**
   * Two things worth a look before the race. One is the best landmark standing by the road (the
   * track's own first), which the camera rises past; the other a jump, a bridge or a cave mouth,
   * which it flies in toward. Failing either, another of the same, or a stretch of plain road.
   */
  private pickIntroShots(course: Course, meshes: CourseMeshes): void {
    const n = course.n
    const def = course.track!
    // The camera keeps above the road for the whole of a shot: none of that way may be roofed over,
    // and the grid's own stretch is left for the last shot.
    const clear = (i: number, back: number): boolean => {
      if (i < n * 0.09 || i > n * 0.96) return false
      for (let k = 0; k <= back; k++) if (course.flags[(i - k + n) % n] & ROOF) return false
      return true
    }
    const apart = (a: number, b: number) => Math.min((a - b + n) % n, (b - a + n) % n)
    const picked: IntroShot[] = []
    const far = (i: number) => picked.every((s) => apart(s.idx, i) > n * 0.14)

    const sights: { i: number; side: number; dist: number; worth: number }[] = []
    for (const p of def.props ?? []) {
      const dist = Math.abs(p.off)
      const worth = sightWorth(p.kind, def.id) * Math.min(2, p.scale ?? 1)
      // Not what stands over the road itself, nor what is too far off to fill the picture.
      if (worth <= 0 || dist < 5 || dist > 80) continue
      sights.push({ i: course.indexAt(p.at), side: p.off >= 0 ? 1 : -1, dist, worth })
    }
    sights.sort((a, b) => b.worth - a.worth || a.dist - b.dist)
    const pan = (): boolean => {
      for (const s of sights) {
        if (!clear(s.i, PAN_FROM + 2) || !far(s.i)) continue
        course.at(s.i, s.side * (course.hw[s.i] + s.dist), out)
        picked.push({ idx: s.i, pan: true, side: s.side, lx: out.x, ly: meshes.heightAt(out.x, out.z) + 5, lz: out.z })
        return true
      }
      return false
    }

    const feats: number[] = []
    for (const r of course.ramps) feats.push(r.idx1)
    for (let i = 1; i < n; i++) {
      if (course.flags[i] & BRIDGE && !(course.flags[i - 1] & BRIDGE)) {
        feats.push((i + 14) % n)
        break
      }
    }
    for (const t of def.tunnels ?? []) if (t.kind === 'cave') feats.push(course.indexAt(t.from))
    const plain = [0.34, 0.67, 0.5, 0.8, 0.2].map((f) => course.indexAt(f))
    const fly = (from: number[]): boolean => {
      for (const i of from) {
        if (!clear(i, FLY_FROM + 2) || !far(i)) continue
        picked.push({ idx: i, pan: false, side: picked.length ? -1 : 1, lx: 0, ly: 0, lz: 0 })
        return true
      }
      return false
    }

    // The thing to drive over or into is chosen first (a track has few of those), then a landmark
    // well away from it; two of either if the other is not to be had, and plain road last of all.
    const feat = fly(feats)
    if (!pan() && !(feat && fly(feats))) fly(plain)
    if (picked.length < 2 && !pan()) fly(plain)
    while (picked.length < 2) picked.push({ idx: course.indexAt(picked.length ? 0.67 : 0.34), pan: false, side: picked.length ? -1 : 1, lx: 0, ly: 0, lz: 0 })
    // The landmark makes the opening picture.
    const first = picked[1].pan && !picked[0].pan ? 1 : 0
    this.introShots = [picked[first], picked[1 - first]]
  }

  private clearCourse(): void {
    if (this.meshes) {
      this.scene.remove(this.meshes.group)
      this.meshes.dispose()
      this.meshes = null
    }
    if (this.sink) {
      this.scene.remove(this.sink.group)
      for (const d of this.sink.disposables) d.dispose()
      this.sink = null
    }
    if (this.backdrop) {
      this.scene.remove(this.backdrop.group)
      this.backdrop.dispose()
      this.backdrop = null
    }
    this.animated = []
    this.entities.clear()
    this.particles.clear()
    this.skids.clear()
  }

  // ---------------------------------------------------------------- a race on it

  setRace(race: Race): void {
    this.karts.setKarts(race)
    this.entities.clear()
    this.particles.clear()
    this.camReady = false
    this.lastKind = ''
    this.tvIndex = -1
    this.shake = 0
    this.dip = 0
    this.dipV = 0
    this.kick = 0
  }

  /** Call after every simulation tick. */
  capture(race: Race): void {
    // What hit whom this tick decides how each one goes over.
    for (const e of race.events) {
      if (e.t !== 'hit') continue
      let how: number = TUMBLE.spin
      if (e.how === 'suds' || e.how === 'orbit') how = TUMBLE.flip
      else if (e.how === 'seeker') how = TUMBLE.launch
      else if (e.how === 'wax') how = TUMBLE.roll
      else if (e.how === 'hazard') {
        // Which hazard: the one it is touching.
        const k = race.karts[e.kart]
        let best = 100
        how = TUMBLE.bonk
        for (const en of race.entities) {
          if (en.kind !== 'hazard') continue
          const d = (en.x - k.x) * (en.x - k.x) + (en.z - k.z) * (en.z - k.z)
          if (d < best) {
            best = d
            const kind = race.course.hazards[en.a].def.kind
            how = kind === 'dustdevil' ? TUMBLE.whirl : kind === 'cow' || kind === 'snowman' ? TUMBLE.flip : TUMBLE.bonk
          }
        }
      }
      this.karts.hit(e.kart, how)
    }
    this.karts.capture(race.karts)
  }

  /** Bursts for the one-off things that happened to a kart this tick (its `fx` bits). */
  fx(k: Kart): void {
    const P = this.particles
    const f = k.fx
    if (!f) return
    const mine = k.id === this.camKart
    const fx = Math.sin(k.yaw)
    const fz = Math.cos(k.yaw)
    const bx = k.x - fx * 1.5
    const bz = k.z - fz * 1.5
    const snow = this.theme.weather === 'snow'
    if (f & FX.hop) for (let i = 0; i < 4; i++) P.emit('puff', bx + rnd() * 1.4, k.y + 0.15, bz + rnd() * 1.4, rnd() * 2, 0.6, rnd() * 2, 0.3, 0.45, snow ? 0xffffff : this.dust(), O_DUST)
    if (f & FX.land) {
      // A ring of dust kicked out from under it.
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2
        P.emit('smoke', k.x + Math.sin(a) * 0.9, k.y + 0.2, k.z + Math.cos(a) * 0.9, Math.sin(a) * 5, 0.8, Math.cos(a) * 5, 0.5, 0.8, snow ? 0xffffff : this.dust(), O_DUST)
      }
      if (this.inWash && mine) for (let i = 0; i < 10; i++) P.emit('drop', k.x + rnd() * 1.6, k.y + 0.2, k.z + rnd() * 1.6, rnd() * 7, 3 + Math.random() * 3, rnd() * 7, 0.5, 0.16, 0xdff3ff, O_DROP)
      if (mine) this.dipV -= 3.2
    }
    if (f & FX.jump) {
      // The lip kicks up what lay on it: a low cloud left hanging there, and grit thrown on after the kart.
      const col = snow ? 0xffffff : this.dust()
      for (let i = 0; i < 10; i++) P.emit('smoke', bx + fz * rnd() * 2.6 + rnd(), k.y - 0.1 + Math.random() * 0.4, bz - fx * rnd() * 2.6 + rnd(), fx * k.speed * 0.3 + rnd() * 3, 1.2 + Math.random() * 2.4, fz * k.speed * 0.3 + rnd() * 3, 0.75, 0.9 + Math.random() * 0.5, col, O_DUST)
      for (let i = 0; i < 8; i++) P.emit('chunk', bx + fz * rnd() * 2 + rnd() * 0.6, k.y + 0.1, bz - fx * rnd() * 2 + rnd() * 0.6, fx * k.speed * 0.75 + rnd() * 5, 2.5 + Math.random() * 4, fz * k.speed * 0.75 + rnd() * 5, 0.6, 0.12 + Math.random() * 0.08, col, O_FALL)
    }
    if (f & FX.trick) {
      this.karts.trick(k.id)
      // A ring of stars bursts out round the kart and is carried along with it for a moment.
      const vx = fx * k.speed * 0.96
      const vz = fz * k.speed * 0.96
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2
        const ca = Math.cos(a)
        const sa = Math.sin(a)
        // (fz, -fx) is the kart's left.
        P.emit('star', k.x + fz * ca * 1.2, k.y + 1 + sa * 1.2, k.z - fx * ca * 1.2, vx + fz * ca * 6, k.vy * 0.6 + sa * 6, vz - fx * ca * 6, 0.7, i % 2 ? 0.8 : 0.6, TRICK_TINTS[i % 3], O_TRICK)
      }
      P.emit('ring', k.x, k.y + 1, k.z, vx, k.vy * 0.6, vz, 0.32, 1.1, 0xfff2a8, O_RING)
    }
    if (f & (FX.hit | FX.spin)) {
      for (let i = 0; i < 12; i++) P.emit('star', k.x + rnd(), k.y + 1.3, k.z + rnd(), rnd() * 11, 4 + Math.random() * 6, rnd() * 11, 0.8, 0.3 + Math.random() * 0.2, i % 3 ? 0xffd93a : 0xffffff, O_STAR)
      P.emit('ring', k.x, k.y + 1.1, k.z, 0, 0, 0, 0.28, 1.2, 0xfff2a8, O_RING)
      if (mine) this.shake = Math.max(this.shake, 0.55)
    }
    if (f & FX.itemBox) for (let i = 0; i < 6; i++) P.emit('glint', k.x + rnd() * 2.4, k.y + 0.6 + Math.random() * 1.6, k.z + rnd() * 2.4, fx * k.speed * 0.8, 1, fz * k.speed * 0.8, 0.35, 0.7, i % 2 ? 0xfff2a8 : 0x8fe8ff)
    if (f & FX.shieldPop) {
      for (let i = 0; i < 14; i++) P.emit(i % 2 ? 'bubble' : 'shard', k.x + rnd() * 2.5, k.y + 0.5 + Math.random() * 2, k.z + rnd() * 2.5, rnd() * 10, 2 + Math.random() * 5, rnd() * 10, 0.6, 0.3 + Math.random() * 0.3, i % 4 ? 0xffffff : 0x9fe2ff, i % 2 ? O_RISE : O_FALL)
      P.emit('ring', k.x, k.y + 1, k.z, 0, 0, 0, 0.3, 2, 0xbfeaff, O_RING)
    }
    if (f & FX.balloonPop) {
      const tint = cA.set(ROSTER[k.char].tint).getHex()
      for (let i = 0; i < 12; i++) P.emit('confetti', k.x - fx + rnd(), k.y + 3 + rnd(), k.z - fz + rnd(), rnd() * 9, 2 + Math.random() * 5, rnd() * 9, 0.9, 0.22, i % 3 ? tint : 0xffffff, O_CONFETTI)
      P.emit('ring', k.x - fx, k.y + 3.1, k.z - fz, 0, 0, 0, 0.25, 0.8, 0xffffff, O_RING)
    }
    if (f & FX.sparkUp) {
      const col = k.driftLevel > 1 ? 0xffb52e : 0x4aa8ff
      for (let i = 0; i < 14; i++) P.emit('spark', bx + rnd() * 1.6, k.y + 0.25, bz + rnd() * 1.6, rnd() * 9, 3 + Math.random() * 5, rnd() * 9, 0.35, 0.2, i % 4 ? col : 0xffffff, O_SPARK)
      P.emit('glint', bx, k.y + 0.5, bz, 0, 0, 0, 0.25, 1.6, col)
    }
    if (f & FX.miniBoost) {
      // The level has been spent by now: a long boost was a gold one.
      const col = k.boostT > 50 ? 0xffb52e : 0x4aa8ff
      for (let i = 0; i < 16; i++) P.emit('spark', bx + rnd(), k.y + 0.4, bz + rnd(), -fx * 9 + rnd() * 10, 1 + Math.random() * 5, -fz * 9 + rnd() * 10, 0.4, 0.22, i % 3 ? col : 0xffffff, O_SPARK)
    }
    if (f & (FX.boost | FX.rocket)) {
      P.emit('ring', bx, k.y + 0.7, bz, -fx * 4, 0, -fz * 4, 0.3, 0.9, 0xffc46a, O_RING)
      const n = f & FX.rocket ? 14 : 7
      for (let i = 0; i < n; i++) P.emit('flame', bx + rnd() * 0.8, k.y + 0.6 + rnd() * 0.5, bz + rnd() * 0.8, -fx * 7 + rnd() * 4, rnd() * 3, -fz * 7 + rnd() * 4, 0.35, 0.8, i % 2 ? 0xff8a1a : 0xffd23a, O_FLAME)
      if (f & FX.rocket) for (let i = 0; i < 8; i++) P.emit('smoke', bx + rnd() * 1.6, k.y + 0.3, bz + rnd() * 1.6, -fx * 3 + rnd() * 3, 1, -fz * 3 + rnd() * 3, 0.7, 0.9, 0xe2e2e2, O_DUST)
      if (mine) this.kick = 8
    }
    if (f & FX.waxOn) {
      for (let i = 0; i < 22; i++) P.emit(i % 2 ? 'star' : 'glint', k.x + rnd() * 2, k.y + 0.6 + Math.random() * 1.6, k.z + rnd() * 2, rnd() * 10, 2 + Math.random() * 8, rnd() * 10, 0.9, 0.34 + Math.random() * 0.3, i % 3 ? 0xffd23a : 0xfff2a8, O_STAR)
      P.emit('ring', k.x, k.y + 1, k.z, 0, 0, 0, 0.35, 1.6, 0xffd23a, O_RING)
    }
    if (f & FX.mudded) {
      for (let i = 0; i < 12; i++) P.emit('splat', k.x + rnd() * 2, k.y + 0.8 + Math.random() * 1.5, k.z + rnd() * 2, rnd() * 6, 3 + Math.random() * 4, rnd() * 6, 0.8, 0.7, 0x5a3a22, O_FALL)
      for (let i = 0; i < 8; i++) P.emit('chunk', k.x + rnd() * 2, k.y + 1.5, k.z + rnd() * 2, rnd() * 9, 2 + Math.random() * 5, rnd() * 9, 0.7, 0.22, 0x6b4226, O_FALL)
      if (mine) this.shake = Math.max(this.shake, 0.25)
    }
    if (f & (FX.wall | FX.bump)) {
      for (let i = 0; i < 7; i++) P.emit('spark', k.x + rnd() * 1.6, k.y + 0.6, k.z + rnd() * 1.6, rnd() * 11, 2 + Math.random() * 4, rnd() * 11, 0.3, 0.16, i % 2 ? 0xfff2c2 : 0xffffff, O_SPARK)
      if (mine && f & FX.wall) this.shake = Math.max(this.shake, 0.16)
    }
    if (f & FX.rescue) for (let i = 0; i < 10; i++) P.emit('bubble', k.x + rnd() * 2.6, k.y + rnd() * 2, k.z + rnd() * 2.6, rnd() * 2, 1 + Math.random() * 2, rnd() * 2, 0.9, 0.3 + Math.random() * 0.3, 0xffffff, O_RISE)
    if (f & FX.itemUse) P.emit('ring', bx, k.y + 0.9, bz, 0, 0, 0, 0.22, 0.5, 0xffffff, O_RING_SLOW)
    if (f & FX.rouletteStop) for (let i = 0; i < 5; i++) P.emit('glint', bx + rnd() * 1.2, k.y + 1 + rnd() * 0.8, bz + rnd() * 1.2, fx * k.speed, 0.5, fz * k.speed, 0.3, 0.6, 0xfff2a8)
    if (f & FX.lap) for (let i = 0; i < 8; i++) P.emit('glint', k.x + rnd() * 3, k.y + 0.5 + Math.random() * 2, k.z + rnd() * 3, fx * k.speed * 0.7, 1, fz * k.speed * 0.7, 0.4, 0.8, 0xffffff)
    if (f & FX.finish) {
      for (let i = 0; i < 44; i++) P.emit('confetti', k.x + fx * 5 + rnd() * 9, k.y + 3 + Math.random() * 4, k.z + fz * 5 + rnd() * 9, fx * k.speed * 0.5 + rnd() * 6, 1 + Math.random() * 4, fz * k.speed * 0.5 + rnd() * 6, 1.6 + Math.random(), 0.22 + Math.random() * 0.1, PARTY[i % PARTY.length], O_CONFETTI)
    }
    if (f & FX.fall && mine) this.shake = Math.max(this.shake, 0.2)
  }

  private dust(): number {
    return cA.set(this.theme.ground).lerp(cB.set('#ffffff'), 0.25).getHex()
  }

  /** Gusts: streaks across the road where one is blowing. */
  private gusts(race: Race, dt: number): void {
    const P = this.particles
    const course = race.course
    for (let h = 0; h < course.hazards.length; h++) {
      const hz = course.hazards[h]
      if (hz.def.kind !== 'gust') continue
      const s = gustStrength(race, h)
      if (s < 0.1 || Math.random() > dt * 60 * s) continue
      const span = (hz.def.span ?? 0.05) * course.length
      const dir = hz.def.lat ?? 1
      const i = hz.idx + (Math.random() * span) / 1.5
      course.at(i, (Math.random() * 2 - 1) * (course.hw[hz.idx] + 6), out)
      const ii = ((Math.floor(i) % course.n) + course.n) % course.n
      // Blown along the left normal (tz, -tx), or against it.
      P.emit('streak', out.x, out.y + 0.4 + Math.random() * 2.5, out.z, course.tz[ii] * dir * 22, 0, -course.tx[ii] * dir * 22, 0.5, 0.2, 0xffffff)
      if (Math.random() < 0.3) P.emit('smoke', out.x, out.y + 0.3, out.z, course.tz[ii] * dir * 14, 0.5, -course.tx[ii] * dir * 14, 0.7, 0.8, this.dust(), O_DUST)
    }
  }

  private weather(dt: number): void {
    const w = this.theme.weather
    if (w === 'none' || this.cave > 0.5 || this.inWash) return
    const P = this.particles
    const c = this.camera.position
    if (w === 'snow') {
      const n = Math.round(dt * 150)
      for (let i = 0; i < n; i++) P.emit('flake', c.x + rnd() * 70, c.y + 4 + Math.random() * 16, c.z + rnd() * 70, 2 + rnd() * 2, -5 - Math.random() * 3, rnd() * 2, 2.6, 0.16 + Math.random() * 0.16, 0xffffff)
    } else if (Math.random() < dt * (w === 'dust' ? 16 : 9)) {
      P.emit('flake', c.x + rnd() * 80, c.y - 1 + Math.random() * 9, c.z + rnd() * 80, 6 + rnd() * 3, rnd(), 2 + rnd() * 2, 3, w === 'dust' ? 0.13 : 0.1, w === 'dust' ? 0xe6d2a8 : 0xfffbe0)
    }
  }

  // ---------------------------------------------------------------- the cameras

  /** A camera riding with the kart: `back` metres behind, `side` to its left, `up` above (into v3). */
  private ride(back: number, side: number, up: number): void {
    const fx = Math.sin(this.camYaw)
    const fz = Math.cos(this.camYaw)
    v3.set(pose.x - fx * back + fz * side, this.camY + up, pose.z - fz * back - fx * side)
  }

  /** Keep a camera (v3) out of the scenery: near the road, and above the ground. */
  private keepClear(course: Course, hint: number, beside: number, above: number): void {
    course.sample(v3.x, v3.z, hint, g)
    const limit = g.halfW + beside
    if (Math.abs(g.lat) > limit) {
      // Back toward the centre line along the track's left normal (tz, -tx).
      const over = g.lat - Math.sign(g.lat) * limit
      v3.x -= g.tz * over
      v3.z += g.tx * over
    }
    if (!g.hole && v3.y < g.y + above) v3.y = g.y + above
  }

  private aim(mode: CameraMode, race: Race, alpha: number, dt: number): void {
    const cam = this.camera
    const k = race.karts[clamp(mode.kart, 0, race.karts.length - 1)]
    const course = race.course
    this.karts.pose(k.id, alpha, pose)
    this.camKart = k.id
    const top = race.top
    const speedFrac = clamp(Math.abs(k.speed) / top, 0, 1.4)
    if (!this.camReady) {
      this.camYaw = pose.yaw
      this.camY = pose.y
      this.camDist = 6
      this.camSlope = 0
      this.loft = 0
      this.fov = 62
      this.lookS.set(pose.x, pose.y + 1, pose.z)
    }
    if (mode.kind !== this.lastKind) {
      this.lastKind = mode.kind
      this.modeT = 0
      this.shot = -1
      this.cutNow = true
      this.tvIndex = -1
      this.tvUntil = 0
    } else this.modeT += dt
    const roof = k.idx >= 0 && k.idx < this.roofKind.length ? this.roofKind[k.idx] : 0
    let wantFov: number
    let fovRate = 5
    // Cut: put the camera there at once. Otherwise ease toward v3 at this rate.
    let cut = !this.camReady
    let ease = 14

    if (mode.kind === 'free') {
      v3.set(...mode.pos)
      look.set(...mode.look)
      wantFov = 55
      cut = true
    } else if (mode.kind === 'intro' && this.introShot(clamp(mode.t, 0, 1), course)) {
      wantFov = 50
      cut = true
      fovRate = 100
    } else if (mode.kind === 'chase' || mode.kind === 'intro') {
      // The chase seat. Follow the way the kart travels, a touch behind the turn, and swing out wide in a drift.
      const boosting = k.boostT > 0
      const air = !k.grounded && k.rescueT === 0
      const follow = k.spinT > 0 ? 0 : k.rescueT > 0 ? 2 : 5
      this.camYaw += angleDiff(this.camYaw, pose.yaw + k.drift * 0.3) * Math.min(1, dt * follow)
      course.sample(pose.x, pose.z, k.idx, g)
      // A flight (off a ramp, over a crest; a hop is too low to count): the seat goes up with the
      // kart at once, hangs above it on the way down, and eases back once it has landed.
      // (It starts up on the wedge itself, or the lip would be past before the seat had moved.)
      // (Not under a roof: there is no room above the kart there.)
      const wedge = !roof && k.grounded && g.ramp >= 0 && k.speed > 8
      const high = roof ? 0 : wedge ? 0.6 : air && k.fallT === 0 ? clamp((pose.y - g.y - 0.7) / 2.4, 0, 1) : 0
      this.loft += (high - this.loft) * Math.min(1, dt * (high > this.loft ? 9 : k.grounded ? 3.6 : 2.4))
      // The further the kart has dropped away below the seat, the harder the seat follows: it hangs
      // a metre or two above a falling kart, however long the fall (off a ramp at the top of a hill,
      // say), and never so far that the kart is a speck on the road below.
      const behind = this.camY - pose.y
      const yRate = wedge ? 18 : k.grounded ? lerp(9, 5, this.loft) : this.loft > 0.05 ? (behind < 0 ? 14 : 3 + behind * 8) : 3.2
      this.camY = lerp(this.camY, pose.y, Math.min(1, dt * yRate))
      const hang = Math.max(0, this.camY - pose.y)
      const fx = Math.sin(this.camYaw)
      const fz = Math.cos(this.camYaw)
      // Up a hill the seat sinks toward the road behind and looks up it; down one, the other way.
      const slope = k.grounded ? clamp(g.slope * (fx * g.tx + fz * g.tz), -0.45, 0.45) : this.camSlope
      this.camSlope = lerp(this.camSlope, slope, Math.min(1, dt * 3))
      // Back and wide on a boost and in the air; in close under a roof.
      this.camDist = lerp(this.camDist, 6.0 - speedFrac * 0.3 + (boosting ? 1.3 : 0) + (air ? 0.9 : 0) - (roof ? 0.4 : 0), Math.min(1, dt * 3.5))
      const dist = this.camDist
      const height = 2.6 - (roof ? 0.3 : 0)
      const loft = this.loft
      // (The rise over a kart in flight gives way to the hang on its way down: the two never add up.)
      v3.set(pose.x - fx * dist, this.camY + height + Math.max(0, loft * 1.4 - hang * 0.6) - this.camSlope * dist * 0.55 + this.dip, pose.z - fz * dist)
      this.keepClear(course, k.idx, 30, 1.0)
      // In a flight the view tips down past the kart, to the road it is coming down on.
      const ahead = 5 + loft * 4
      look.set(pose.x + fx * ahead, lerp(this.camY, pose.y, 0.55 + loft * 0.3) + 1.25 - loft * 1.5 + this.camSlope * 4 + this.dip * 0.35, pose.z + fz * ahead)
      wantFov = 57 + speedFrac * 9 + (boosting ? 9 : 0) + loft * 4 + this.kick
      if (mode.kind === 'intro') {
        // The last shot of the introduction: from high beside the grid, round and down into the seat.
        // It starts no further forward than the kart itself: from ahead of it, the legs of the
        // start gantry stood between the camera and whoever is on the front row.
        const from = course.kind === 'track' ? 0.58 : 0.45
        const e = smooth((mode.t - from) / (1 - from))
        const a = pose.yaw + Math.PI * (1 - e) * 0.46
        const r = lerp(24, dist, e)
        v3.set(pose.x - Math.sin(a) * r, pose.y + lerp(9.5, height, e), pose.z - Math.cos(a) * r)
        this.keepClear(course, k.idx, 16, 2)
        look.set(pose.x + fx * 5 * e, pose.y + 1.25, pose.z + fz * 5 * e)
        wantFov = lerp(48, 57, e)
        fovRate = 100
        cut = true
      }
    } else if (mode.kind === 'orbit') {
      wantFov = this.finishShot(k, race, roof, dt)
      ease = 10
    } else {
      wantFov = this.tvShotAim(k, race, roof, dt)
      ease = 100
    }
    // A cut between the finish's or television's cameras is a new camera: its lens is its own from the first frame.
    const newLens = this.cutNow && (mode.kind === 'orbit' || mode.kind === 'tv')
    if (cut || this.cutNow) cam.position.copy(v3)
    else cam.position.lerp(v3, Math.min(1, dt * ease))
    this.camReady = true
    this.cutNow = false

    // The landing's dip, the boost's kick, a hit's shake.
    for (let left = Math.min(dt, 0.1); left > 0; left -= 1 / 120) {
      const h = Math.min(left, 1 / 120)
      this.dipV += (-this.dip * 120 - this.dipV * 13) * h
      this.dip += this.dipV * h
    }
    this.dip = clamp(this.dip, -0.9, 0.4)
    this.kick *= Math.max(0, 1 - dt * 3)
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt)
      const s = this.shake * this.shake * 3.4
      look.x += rnd() * s
      look.y += rnd() * s + Math.sin(this.time * 55) * s * 0.4
      look.z += rnd() * s
    }
    cam.lookAt(look)
    this.fov = newLens ? wantFov : lerp(this.fov, wantFov, Math.min(1, dt * fovRate))
    // Tall screens (a phone held upright) need a wider view to see the road's edges.
    const tall = this.camera.aspect < 1.2 ? lerp(1.35, 1, clamp((this.camera.aspect - 0.5) / 0.7, 0, 1)) : 1
    if (Math.abs(cam.fov - this.fov * tall) > 0.05) {
      cam.fov = this.fov * tall
      cam.updateProjectionMatrix()
    }

    // In a cave the day goes out; in the wash the lamps keep it bright.
    this.inWash = roof === 1
    this.cave = lerp(this.cave, roof === 2 ? 1 : 0, Math.min(1, dt * 2.5))
    const th = this.theme
    const dark = this.cave
    this.fog.color.set(th.fog).lerp(cB.set(th.caveFog ?? th.fog), dark)
    this.fog.near = lerp(th.fogNear, 14, dark)
    this.fog.far = lerp(th.fogFar, 150, dark)
    const light = lerp(1, th.caveLight ?? 1, dark)
    this.hemi.intensity = th.ambient * light
    this.sun.intensity = th.sunPower * lerp(1, 0.08, dark)
    this.karts.light = lerp(1, 0.62, dark)
    this.particles.light = lerp(1, 0.5, dark)
    this.skids.light = lerp(1, 0.12, dark)
  }

  /**
   * The scenic part of the introduction: a camera flying in above the road toward each of two
   * places on the track. Sets v3 and look and returns true while it lasts (false once it is the
   * swoop's turn).
   */
  private introShot(t: number, course: Course): boolean {
    if (course.kind !== 'track') {
      if (t >= 0.45) return false
      // An arena: a slow turn high above it.
      const def = course.arena!
      const u = t / 0.45
      const a = 0.7 + u * 0.7
      const r = Math.max(def.halfW, def.halfD) * 1.15
      v3.set(Math.sin(a) * r, 22 - u * 4, Math.cos(a) * r)
      look.set(0, 0, 0)
      return true
    }
    if (t >= 0.58) return false
    const second = t >= 0.3
    const u = second ? (t - 0.3) / 0.28 : t / 0.3
    const s = this.introShots[second ? 1 : 0]
    const n = course.n
    if (s.pan) {
      // Along the far side of the road and rising, turning to hold the landmark as it comes up.
      const i = s.idx - PAN_FROM + u * PAN_RUN
      course.at(i, -s.side * course.hw[((Math.floor(i) % n) + n) % n] * 0.6, out)
      v3.set(out.x, out.y + 5 + u * 3.5, out.z)
      course.at(s.idx + 6, 0, out)
      look.set(lerp(out.x, s.lx, 0.7), lerp(out.y + 1, s.ly, 0.7), lerp(out.z, s.lz, 0.7))
    } else {
      const i = s.idx - FLY_FROM + u * FLY_RUN
      course.at(i, s.side * course.hw[((Math.floor(i) % n) + n) % n] * (0.8 - u * 0.55), out)
      v3.set(out.x, out.y + 8 - u * 2.8, out.z)
      course.at(s.idx + 2 + u * 6, 0, out)
      look.set(out.x, out.y + 2, out.z)
    }
    return true
  }

  /**
   * A camera riding along with a kart (v3) is carried over any item box in its way, so it never
   * passes through one: it starts up a third of a second before the box and comes down behind it.
   * Likewise over any other kart that comes within a few metres of it.
   */
  private overBoxes(race: Race, k: Kart): void {
    const fx = Math.sin(k.yaw)
    const fz = Math.cos(k.yaw)
    const reach = Math.max(5, Math.abs(k.speed) * 0.36)
    const ents = race.entities
    let lift = 0
    for (let i = 0; i < ents.length; i++) {
      const e = ents[i]
      // (A box somebody has just taken is not there to see.)
      if (e.kind !== 'box' || e.a > 0) continue
      const dx = e.x - v3.x
      const dz = e.z - v3.z
      const ahead = dx * fx + dz * fz
      if (ahead < -3 || ahead > reach || Math.abs(dx * fz - dz * fx) > 2.3) continue
      const need = e.y + 3.1 - v3.y
      if (need <= 0 || v3.y < e.y - 1.5) continue
      const near = ahead > 0 ? 1 - ahead / reach : 1 + ahead / 3
      lift = Math.max(lift, need * clamp(near * 2.2, 0, 1))
    }
    // Another kart coming by where the camera rides would fill the lens, or pass through it: up
    // high enough to see the one it is following over that kart's roof.
    const karts = race.karts
    for (let i = 0; i < karts.length; i++) {
      const o = karts[i]
      if (o === k || o.out) continue
      const d = Math.hypot(o.x - v3.x, o.z - v3.z)
      const need = o.y + 4.2 - v3.y
      if (d > 5.5 || need <= 0 || v3.y < o.y - 1.5) continue
      lift = Math.max(lift, need * clamp((1 - d / 5.5) * 2.5, 0, 1))
    }
    v3.y += lift
  }

  /** The finish: front on, alongside, from a crane behind, then circling. Returns the lens. */
  private finishShot(k: Kart, race: Race, roof: number, dt: number): number {
    const course = race.course
    this.camYaw += angleDiff(this.camYaw, pose.yaw) * Math.min(1, dt * 4)
    this.camY = lerp(this.camY, pose.y, Math.min(1, dt * 6))
    const shot = roof ? 4 : Math.floor(this.modeT / 3.6) % 4
    if (shot !== this.shot) {
      this.shot = shot
      this.cutNow = true
    }
    const u = (this.modeT % 3.6) / 3.6
    let fov: number
    look.set(pose.x, pose.y + 1.1, pose.z)
    if (shot === 0) {
      // Front on and low: the winner's face.
      this.ride(-7.5 + u * 1.5, 2.8 - u * 1.2, 1.25 + u * 0.4)
      fov = 44
    } else if (shot === 1) {
      this.ride(-1.5 - u * 2, -7.5, 1.7)
      fov = 46
    } else if (shot === 2) {
      this.ride(7.5 - u * 2, 3 - u * 3, 5 - u * 1.5)
      look.y += 0.6
      fov = 52
    } else if (shot === 3) {
      const a = this.camYaw + 2.2 + u * 3.2
      v3.set(pose.x + Math.sin(a) * 7.5, pose.y + 2.4 + Math.sin(u * 3.14) * 1.2, pose.z + Math.cos(a) * 7.5)
      fov = 50
    } else {
      // Under a roof there is only room behind it.
      this.ride(6, 0, 2.3)
      look.set(pose.x + Math.sin(this.camYaw) * 4, pose.y + 1.2, pose.z + Math.cos(this.camYaw) * 4)
      fov = 62
    }
    this.keepClear(course, k.idx, shot === 4 ? -1.5 : 2.5, 0.9)
    // (Not under a roof: there the camera is in the kart's own wake, and there is no room above.)
    if (shot !== 4) this.overBoxes(race, k)
    return fov
  }

  /** Television. Cuts between cameras as the leader goes by. Returns the lens. */
  private tvShotAim(k: Kart, race: Race, roof: number, dt: number): number {
    const course = race.course
    this.camYaw += angleDiff(this.camYaw, pose.yaw) * Math.min(1, dt * 4)
    this.camY = lerp(this.camY, pose.y, Math.min(1, dt * 6))
    if (course.kind !== 'track') {
      // An arena: one high camera that drifts round it.
      const def = course.arena!
      const a = this.time * 0.12
      const r = Math.max(def.halfW, def.halfD) + 6
      v3.set(Math.sin(a) * r, 24, Math.cos(a) * r)
      this.lookS.lerp(look.set(pose.x * 0.5, 0, pose.z * 0.5), Math.min(1, dt * 2))
      look.copy(this.lookS)
      return 52
    }
    const n = course.n
    const fixed = this.tvShot <= 2
    const ahead = (this.tvIndex - k.idx + n) % n
    const gone = fixed && ahead > n * 0.5 && n - ahead > (this.tvShot === 1 ? 10 : 22)
    const lost = fixed && ahead <= n * 0.5 && ahead > 110
    if (this.tvIndex < 0 || this.time > this.tvUntil || gone || lost || (roof && this.tvShot !== 3)) {
      this.cutNow = true
      this.tvN++
      let shot = roof ? 3 : TV_ORDER[this.tvN % TV_ORDER.length]
      const lead = shot === 1 ? 24 : shot === 2 ? 44 : 38 + Math.floor(Math.random() * 18)
      let idx = (k.idx + lead) % n
      // A camera on a post cannot stand in a tunnel, nor see into one.
      if (shot <= 2) for (let j = 0; j <= lead; j += 4) if (course.flags[(k.idx + j) % n] & ROOF) shot = 3
      this.tvSide = Math.random() < 0.5 ? 1 : -1
      if (shot === 0) {
        course.at(idx, this.tvSide * (course.hw[idx] + 4.5), out)
        this.tvPos.set(out.x, Math.max(out.y, this.meshes?.heightAt(out.x, out.z) ?? out.y) + 2.4 + Math.random() * 3.5, out.z)
        this.tvUntil = this.time + 9
      } else if (shot === 1) {
        // Low at the very edge of the road: any further out and the picture is mostly shoulder.
        course.at(idx, this.tvSide * (course.hw[idx] + 0.4), out)
        this.tvPos.set(out.x, out.y + 0.7, out.z)
        this.tvUntil = this.time + 7
      } else if (shot === 2) {
        course.at(idx, this.tvSide * (course.hw[idx] + 9), out)
        this.tvPos.set(out.x, Math.max(out.y, this.meshes?.heightAt(out.x, out.z) ?? out.y) + 12, out.z)
        this.tvUntil = this.time + 9
      } else {
        idx = k.idx
        this.tvUntil = this.time + (shot === 4 ? 5.5 : 4.6)
      }
      this.tvShot = shot
      this.tvIndex = idx
      this.lookS.set(pose.x, pose.y + 1, pose.z)
    }
    const shot = this.tvShot
    look.set(pose.x, pose.y + 1, pose.z)
    let fov: number
    if (shot <= 2) {
      v3.copy(this.tvPos)
      // The operator follows a little late, and zooms to keep the kart a steady size.
      this.lookS.lerp(look, Math.min(1, dt * 9))
      look.copy(this.lookS)
      const d = v3.distanceTo(look)
      // (The low one opens long, on the kart far down the road, and widens as it whips past. It is
      // tipped up a little while the kart is far off, so the road is the lower third of the picture
      // and not half of it.)
      if (shot === 1) look.y += d * 0.06
      fov = shot === 1 ? clamp(1150 / (d + 10), 22, 72) : clamp((shot === 2 ? 1500 : 2000) / (d + 18), shot === 2 ? 26 : 20, 58)
    } else if (shot === 3) {
      // On board, behind.
      this.ride(5.4, 0, 2.2 - (roof ? 0.3 : 0))
      look.set(pose.x + Math.sin(this.camYaw) * 6, this.camY + 1.2, pose.z + Math.cos(this.camYaw) * 6)
      fov = 66
    } else if (shot === 4) {
      // From the air.
      this.ride(15, this.tvSide * 5, 20)
      look.set(pose.x + Math.sin(this.camYaw) * 8, pose.y, pose.z + Math.cos(this.camYaw) * 8)
      fov = 44
    } else {
      // On the nose, looking back at who is chasing; high enough to clear a kart that happens to be there.
      this.ride(-7, this.tvSide * 2.4, 2.9)
      this.keepClear(course, k.idx, 1.5, 0.9)
      fov = 52
    }
    return fov
  }

  /**
   * The start gantry's lamps, from the race's own clock: a red one more at each of the three
   * beeps, all green on GO, dark a second later. The same ticks as the beeps and the HUD's own
   * lights (app.ts `sounds`, Hud.tsx `StartLights`): change one and change them all.
   */
  private startLamps(race: Race): void {
    const meshes = this.meshes
    if (!meshes || !meshes.lamps) return
    if (race.phase === 'countdown') {
      const t = race.phaseT
      meshes.lamps(t < 30 ? 0 : t < 90 ? 1 : t < 150 ? 2 : 3, false)
    } else meshes.lamps(0, race.phase === 'racing' && race.raceTick <= 60)
  }

  /** Draw a frame. `alpha` is how far between the last two simulation ticks this frame falls. */
  frame(race: Race, alpha: number, dt: number, mode: CameraMode): void {
    this.time += dt
    for (let i = 0; i < this.animated.length; i++) this.animated[i].update(this.time, dt)
    this.startLamps(race)
    this.aim(mode, race, alpha, dt)
    this.karts.update(race, alpha, this.camera, this.time, dt)
    this.entities.sync(race, this.time, dt)
    this.gusts(race, dt)
    this.weather(dt)
    this.particles.update(dt)
    this.backdrop?.update(this.time, dt, this.camera, this.cave)
    this.renderer.render(this.scene, this.camera)
    this.adapt(dt)
  }

  /**
   * Drop the resolution a notch when fifty frames come slow before nine hundred come fast. It is
   * never raised again: a device that could not keep up once would only bounce between the two.
   */
  private adapt(dt: number): void {
    if (dt > 1 / 40) this.slowFrames++
    else if (dt < 1 / 55) this.fastFrames++
    if (this.slowFrames > 50) {
      this.slowFrames = 0
      this.fastFrames = 0
      if (this.dpr > 0.7) {
        this.dpr = Math.max(0.7, this.dpr - 0.25)
        this.resize(this.width, this.height)
      }
    } else if (this.fastFrames > 900) {
      this.fastFrames = 0
      this.slowFrames = 0
    }
  }

  stats(): { calls: number; triangles: number; dpr: number } {
    return { calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles, dpr: this.dpr }
  }

  dispose(): void {
    this.clearCourse()
    this.karts.dispose()
    this.entities.dispose()
    this.particles.dispose()
    this.skids.dispose()
    for (const k in this.models) this.models[k].dispose()
    this.logo?.dispose()
    for (const id in this.artTex) this.artTex[id as CharId].dispose()
    this.renderer.dispose()
  }
}
