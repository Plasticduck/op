// Everything beyond the land: the sky's dome, the sun or the moon, clouds that drift, three
// bands of horizon at three distances, and whatever lives out there (birds, bats, a dust devil,
// turbines turning, red lamps blinking, lightning in a far storm). It rides with the camera, so
// none of it ever gets nearer; the nearer bands lag a little as the camera moves, which is all
// it takes to give them depth. The pictures are painted in skypaint.ts.
//
// Order of drawing, back to front: dome, stars and shooting star, sun, moon, clouds, far band,
// middle band and its lamps, near band, turbine blades, birds, blowing haze, and last a veil
// that takes the whole sky down to the cave's own gloom when the camera goes underground.
import { AdditiveBlending, BufferAttribute, BufferGeometry, ClampToEdgeWrapping, Color, CustomBlending, DoubleSide, DynamicDrawUsage, Group, LinearFilter, Mesh, MeshBasicMaterial, NoColorSpace, OneFactor, OneMinusSrcAlphaFactor, SRGBColorSpace } from 'three'
import type { Camera, Texture } from 'three'
import type { Course } from '../sim/course'
import { hash2, makeRng, smoothstep, TAU } from '../sim/mathx'
import { BAND_H, BAND_W, BAND_Y0, CLOUD_H, CLOUD_LOW, DEG, donePainting, MOON_HALO, paintClouds, paintDot, paintFlame, paintFlash, paintFunnel, paintHaze, paintHorizon, paintMoon, paintRotor, paintSky, paintStreak, paintSun, SKY_LOW, SUN_HALO } from './skypaint'
import type { Spot } from './skypaint'
import { toTexture } from './textures'
import type { Theme } from './themes'

export interface Backdrop {
  group: Group
  /**
   * Called every frame. `dark` is 0 in the open and 1 deep in a cave (the view dims its lights
   * by it; a backdrop may dim itself too).
   */
  update(time: number, dt: number, camera: Camera, dark: number): void
  dispose(): void
}

const RAD = Math.PI / 180
/** How far off each thing hangs, metres. All inside the camera's far plane; the order is what matters. */
const R_SKY = 1500
const R_CLOUD = 1450
const R_BAND = [1400, 1300, 1200]
const R_HAZE = 1120
const R_BIRD = 1000
const R_VEIL = 900
/** How much of the camera's own travel each band gives back: the far one hardly any, the near one most. */
const LAG = [0.025, 0.065, 0.13]

type Flock = 'cranes' | 'loose' | 'soar' | 'bats'
interface Life {
  flock: Flock
  birds: number
  colour: string
  /** Where they are: degrees round from the sun, degrees up. */
  bearing: number
  alt: number
  devil?: boolean
}

const LIFE: Record<Theme['sky']['scene'], Life> = {
  plains: { flock: 'cranes', birds: 11, colour: '#4a4438', bearing: 70, alt: 15, devil: true },
  oilpatch: { flock: 'loose', birds: 9, colour: '#2a1630', bearing: -26, alt: 12 },
  desert: { flock: 'soar', birds: 2, colour: '#3a3030', bearing: 110, alt: 17, devil: true },
  river: { flock: 'loose', birds: 8, colour: '#f6f8f4', bearing: -80, alt: 9 },
  cavern: { flock: 'bats', birds: 54, colour: '#1c1230', bearing: 0, alt: 0 },
  mesa: { flock: 'soar', birds: 2, colour: '#3c2a26', bearing: 140, alt: 16 },
  windfarm: { flock: 'soar', birds: 1, colour: '#3a3a34', bearing: -120, alt: 18 },
  snow: { flock: 'cranes', birds: 7, colour: '#5a6474', bearing: 100, alt: 13 },
  lot: { flock: 'loose', birds: 6, colour: '#1e1a3a', bearing: 30, alt: 11 },
}

/** Reads a `picture` texture: the turn to linear light done here, after the card has smoothed it. */
const AS_PAINTED = `
#ifdef USE_MAP
	vec4 sampledDiffuseColor = texture2D( map, vMapUv );
	sampledDiffuseColor.rgb = mix( pow( sampledDiffuseColor.rgb * 0.9478672986 + 0.0521327014, vec3( 2.4 ) ), sampledDiffuseColor.rgb * 0.0773993808, vec3( lessThanEqual( sampledDiffuseColor.rgb, vec3( 0.04045 ) ) ) );
	diffuseColor *= sampledDiffuseColor;
#endif
`
function asPainted(shader: { fragmentShader: string }): void {
  shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', AS_PAINTED)
}

/**
 * A wall round the camera. `dome` bends it over into part of a sphere between two heights
 * (degrees); otherwise it stands straight, its height running even with the angle so a band
 * painted at DEG pixels a degree comes out square. u runs to the right on screen, `turns`
 * times round; v runs up. `tint` gives each corner a colour.
 */
function shell(R: number, lo: number, hi: number, segs: number, rows: number, turns: number, dome: boolean, tint?: (az: number, el: number, out: Color) => void): BufferGeometry {
  const n = (segs + 1) * (rows + 1)
  const pos = new Float32Array(n * 3)
  const uv = new Float32Array(n * 2)
  const col = tint ? new Float32Array(n * 3) : null
  const c = new Color()
  let k = 0
  for (let j = 0; j <= rows; j++) {
    const e = (lo + ((hi - lo) * j) / rows) * RAD
    for (let i = 0; i <= segs; i++, k++) {
      const a = (i / segs) * TAU
      const flat = dome ? Math.cos(e) : 1
      pos[k * 3] = Math.sin(a) * flat * R
      pos[k * 3 + 1] = dome ? Math.sin(e) * R : e * R
      pos[k * 3 + 2] = Math.cos(a) * flat * R
      uv[k * 2] = (1 - i / segs) * turns
      uv[k * 2 + 1] = j / rows
      if (col && tint) {
        tint(a, e, c)
        col[k * 3] = c.r
        col[k * 3 + 1] = c.g
        col[k * 3 + 2] = c.b
      }
    }
  }
  const idx = new Uint16Array(segs * rows * 6)
  let t = 0
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < segs; i++) {
      const a = j * (segs + 1) + i
      const b = a + segs + 1
      idx[t++] = a
      idx[t++] = a + 1
      idx[t++] = b
      idx[t++] = a + 1
      idx[t++] = b + 1
      idx[t++] = b
    }
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(pos, 3))
  geo.setAttribute('uv', new BufferAttribute(uv, 2))
  if (col) geo.setAttribute('color', new BufferAttribute(col, 3))
  geo.setIndex(new BufferAttribute(idx, 1))
  return geo
}

/** Room for n flat cards, each four corners with the whole picture on it. */
function cards(n: number, moving: boolean, tinted: boolean): { geo: BufferGeometry; pos: Float32Array; col: Float32Array | null } {
  const pos = new Float32Array(n * 12)
  const uv = new Float32Array(n * 8)
  const idx = new Uint16Array(n * 6)
  for (let i = 0; i < n; i++) {
    uv.set([0, 0, 1, 0, 1, 1, 0, 1], i * 8)
    idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6)
  }
  const geo = new BufferGeometry()
  const p = new BufferAttribute(pos, 3)
  if (moving) p.setUsage(DynamicDrawUsage)
  geo.setAttribute('position', p)
  geo.setAttribute('uv', new BufferAttribute(uv, 2))
  geo.setIndex(new BufferAttribute(idx, 1))
  const col = tinted ? new Float32Array(n * 12) : null
  if (col) geo.setAttribute('color', new BufferAttribute(col, 3))
  return { geo, pos, col }
}

/** Card i: centre, the directions that are right and up on screen, half sizes, and a turn about its own middle. */
function card(pos: Float32Array, i: number, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, ux: number, uy: number, uz: number, hw: number, hh: number, roll: number): void {
  const c = Math.cos(roll)
  const s = Math.sin(roll)
  const ax = (rx * c + ux * s) * hw
  const ay = (ry * c + uy * s) * hw
  const az = (rz * c + uz * s) * hw
  const bx = (ux * c - rx * s) * hh
  const by = (uy * c - ry * s) * hh
  const bz = (uz * c - rz * s) * hh
  const o = i * 12
  pos[o] = cx - ax - bx
  pos[o + 1] = cy - ay - by
  pos[o + 2] = cz - az - bz
  pos[o + 3] = cx + ax - bx
  pos[o + 4] = cy + ay - by
  pos[o + 5] = cz + az - bz
  pos[o + 6] = cx + ax + bx
  pos[o + 7] = cy + ay + by
  pos[o + 8] = cz + az + bz
  pos[o + 9] = cx - ax + bx
  pos[o + 10] = cy - ay + by
  pos[o + 11] = cz - az + bz
}

/** A card facing the camera from a bearing and a height in the sky (radians), R away. */
function skyCard(pos: Float32Array, i: number, az: number, el: number, R: number, hw: number, hh: number, roll: number): void {
  const sa = Math.sin(az)
  const ca = Math.cos(az)
  const se = Math.sin(el)
  const ce = Math.cos(el)
  card(pos, i, sa * ce * R, se * R, ca * ce * R, -ca, 0, sa, -sa * se, ce, -ca * se, hw, hh, roll)
}

/** A card on a band's wall, where a painter's spot says. */
function wallCard(pos: Float32Array, i: number, s: Spot, twin: number, half: number, roll: number): void {
  const R = R_BAND[s.layer]
  const az = (1 - (s.x + twin * (BAND_W / 2)) / BAND_W) * TAU
  const y = ((BAND_Y0 - s.y) / DEG) * RAD * R
  card(pos, i, Math.sin(az) * R, y, Math.cos(az) * R, -Math.cos(az), 0, Math.sin(az), 0, 1, 0, half, half, roll)
}

export function buildBackdrop(theme: Theme, course: Course): Backdrop {
  const group = new Group()
  const stuff: { dispose(): void }[] = []
  const keep = <T extends { dispose(): void }>(d: T): T => {
    stuff.push(d)
    return d
  }
  const spec = theme.sky
  const life = LIFE[spec.scene]
  const seed = course.n * 7 + 3
  const rng = makeRng(seed)
  const sunAz = Math.atan2(theme.sunDir[0], theme.sunDir[2])
  const midX = (course.minX + course.maxX) / 2
  const midZ = (course.minZ + course.maxZ) / 2

  /**
   * A painted picture with see-through parts. It goes to the card as the canvas holds it
   * (colour already multiplied by its own opacity, and not yet turned to linear light), and
   * `flat` blends it that way: so a soft edge is smoothed exactly as the canvas would smooth
   * it. The usual route smooths after the turn to linear light, and every soft edge gets a
   * bright or a dark line round it.
   */
  /** Every canvas painted for this sky: let go of when the sky is, or a phone holds each one until it next clears out memory. */
  const painted: HTMLCanvasElement[] = []
  const paint = (c: HTMLCanvasElement, wraps = false): Texture => {
    painted.push(c)
    return keep(toTexture(c, wraps))
  }
  const picture = (c: HTMLCanvasElement, wraps: boolean): Texture => {
    const t = paint(c, wraps)
    t.wrapT = ClampToEdgeWrapping
    t.premultiplyAlpha = true
    t.colorSpace = NoColorSpace
    return t
  }
  const flat = (map: Texture, tinted = false) => {
    const m = keep(new MeshBasicMaterial({ map, fog: false, depthWrite: false, transparent: true, side: DoubleSide, forceSinglePass: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, vertexColors: tinted }))
    m.onBeforeCompile = asPainted
    return m
  }
  /** A picture of light on black, added to what is behind it. */
  const light = (c: HTMLCanvasElement, tinted = false) =>
    keep(new MeshBasicMaterial({ map: paint(c), fog: false, depthWrite: false, transparent: true, side: DoubleSide, forceSinglePass: true, blending: AdditiveBlending, vertexColors: tinted }))
  const add = (geo: BufferGeometry, mat: MeshBasicMaterial, order: number, parent: Group | Mesh = group): Mesh => {
    const m = new Mesh(keep(geo), mat)
    m.renderOrder = order
    m.frustumCulled = false
    parent.add(m)
    return m
  }

  // ---- the dome
  const skyTex = paint(paintSky(theme, sunAz))
  skyTex.generateMipmaps = false
  skyTex.minFilter = LinearFilter
  add(shell(R_SKY, SKY_LOW, 90, 32, 12, 1, true), keep(new MeshBasicMaterial({ map: skyTex, side: DoubleSide, fog: false, depthWrite: false })), -30)

  // ---- stars, and now and then one that falls
  let shooter: Mesh | null = null
  let shooterPos: Float32Array | null = null
  if (spec.stars) {
    const n = Math.round(280 * spec.stars)
    const st = cards(n + 1, false, true)
    const tint = new Color()
    for (let i = 0; i < n; i++) {
      const az = rng.next() * TAU
      const el = Math.asin(rng.range(Math.sin(5 * RAD), Math.sin(86 * RAD)))
      const toSun = Math.max(0, Math.cos(az - sunAz)) ** 2 * (1 - smoothstep(12 * RAD, 50 * RAD, el))
      const b = smoothstep(4 * RAD, 30 * RAD, el) * (0.3 + 0.7 * rng.next() ** 2) * (1 - 0.85 * toSun)
      const k = rng.next()
      tint.setRGB(k < 0.2 ? 1 : 0.86, 0.9, k > 0.7 ? 1 : 0.84).multiplyScalar(b)
      // Round, every one: a star wider than it is tall is a dash in the sky.
      const size = (0.16 + 0.3 * rng.next() ** 3) * RAD * R_SKY
      skyCard(st.pos, i, az, el, R_SKY - 20, size, size, 0)
      for (let v = 0; v < 4; v++) st.col!.set([tint.r, tint.g, tint.b], (i * 4 + v) * 3)
    }
    // The evening star, low in the afterglow.
    skyCard(st.pos, n, sunAz - 17 * RAD, 12.5 * RAD, R_SKY - 20, 0.62 * RAD * R_SKY, 0.62 * RAD * R_SKY, 0)
    for (let v = 0; v < 4; v++) st.col!.set([1, 0.97, 0.88], (n * 4 + v) * 3)
    add(st.geo, light(paintDot('#ffffff', 0.12), true), -29)
    const sh = cards(1, true, false)
    shooterPos = sh.pos
    shooter = add(sh.geo, light(paintStreak()), -29)
    shooter.visible = false
  }

  // ---- sun and moon
  const veiled = spec.scene === 'snow'
  if (spec.sunAlt > -1) {
    const s = cards(1, false, false)
    const half = Math.tan(((spec.sunSize * SUN_HALO) / 2) * RAD) * R_SKY
    skyCard(s.pos, 0, sunAz, spec.sunAlt * RAD, R_SKY - 30, half, half, 0)
    // A sun behind the snow cloud is drawn over the cloud, as the pale place it makes in it.
    add(s.geo, flat(picture(paintSun(theme), false)), veiled ? -25 : -28)
  }
  if (spec.moon) {
    const m = cards(1, false, false)
    const half = Math.tan(((spec.moon.size * MOON_HALO) / 2) * RAD) * R_SKY
    // The lit side faces the sun. The moon hangs `bearing` to the sun's right, so the sun is
    // to the moon's left and below it: on the picture (x to the right, y down) that way is
    // (-sin bearing, moon's height above the sun), and paintMoon turns its lit right side to it.
    const tilt = Math.atan2(spec.moon.alt - spec.sunAlt, -Math.sin(spec.moon.bearing * RAD) * 90)
    skyCard(m.pos, 0, sunAz - spec.moon.bearing * RAD, spec.moon.alt * RAD, R_SKY - 30, half, half, 0)
    add(m.geo, flat(picture(paintMoon(spec.moon.phase, tilt), false)), -28)
  }

  // ---- clouds: half the way round, painted once and repeated, so they can be sharp
  const cloudTex = picture(paintClouds(theme, seed), true)
  const sx = Math.sin(sunAz) * Math.cos(Math.max(0, spec.sunAlt) * RAD)
  const sy = Math.sin(Math.max(0, spec.sunAlt) * RAD)
  const sz = Math.cos(sunAz) * Math.cos(Math.max(0, spec.sunAlt) * RAD)
  const away = spec.cloudAway ? new Color(spec.cloudAway) : null
  const cloudGeo = shell(R_CLOUD, CLOUD_LOW, CLOUD_LOW + CLOUD_H / DEG, 48, 6, 2, true, away ? (az, el, out) => {
    // Lit where they stand toward the low sun, cooler and dimmer round the other side.
    const d = Math.sin(az) * Math.cos(el) * sx + Math.sin(el) * sy + Math.cos(az) * Math.cos(el) * sz
    out.setRGB(1, 1, 1).lerp(away, 1 - smoothstep(-0.55, 0.8, d))
  } : undefined)
  add(cloudGeo, flat(cloudTex, !!away), -26)

  // ---- the horizon, three deep
  const hz = paintHorizon(theme, seed, sunAz)
  donePainting()
  const bandLo = -(BAND_H - BAND_Y0) / DEG
  const bandHi = BAND_Y0 / DEG
  const bands = [hz.far, hz.mid, hz.near].map((c, i) => add(shell(R_BAND[i], bandLo, bandHi, 48, 1, i === 2 ? 2 : 1, false), flat(picture(c, true)), -24 + i * 4))

  // Red lamps on everything tall, all blinking together as a wind farm's do; and gas flares.
  const lamps = (spots: Spot[], glow: () => HTMLCanvasElement, size: number, order: number): MeshBasicMaterial | null => {
    if (!spots.length) return null
    const q = cards(spots.length, false, false)
    for (let i = 0; i < spots.length; i++) wallCard(q.pos, i, spots[i], 0, spots[i].r * size * RAD * R_BAND[spots[i].layer] / DEG, 0)
    const mat = light(glow())
    add(q.geo, mat, order, bands[spots[0].layer])
    return mat
  }
  const beaconMat = lamps(hz.beacons, () => paintDot('#ff3b30'), 1.5, -19)
  const flameMat = lamps(hz.flames, paintFlame, 2.4, -19)
  // Lightning in the far storm: drawn over the far band and under the nearer two, so the mesas
  // in front of the storm stand dark against it.
  let flashMat: MeshBasicMaterial | null = null
  if (hz.flash) {
    const q = cards(1, false, false)
    wallCard(q.pos, 0, hz.flash, 0, (hz.flash.r / DEG) * RAD * R_BAND[0], 0)
    flashMat = light(paintFlash())
    flashMat.opacity = 0
    add(q.geo, flashMat, -23, bands[0])
  }

  // Turbine blades, turning. One mesh for each band that has them, its cards rewritten every frame.
  interface Rotors {
    mesh: Mesh
    pos: Float32Array
    spots: Spot[]
    twins: number
  }
  const rotors: Rotors[] = []
  for (const layer of [1, 2] as const) {
    const spots = hz.rotors.filter((s) => s.layer === layer)
    if (!spots.length) continue
    const twins = layer === 2 ? 2 : 1
    const q = cards(spots.length * twins, true, false)
    const mat = flat(picture(paintRotor(layer === 2 ? '#fbfcfd' : '#eef2f4'), false))
    rotors.push({ mesh: add(q.geo, mat, layer === 2 ? -15 : -19, bands[layer]), pos: q.pos, spots, twins })
  }
  const turn = (time: number) => {
    for (let n = 0; n < rotors.length; n++) {
      const set = rotors[n]
      let i = 0
      for (let k = 0; k < set.spots.length; k++) {
        const s = set.spots[k]
        const half = (s.r / DEG) * RAD * R_BAND[s.layer]
        // Big rotors turn slower; none of them in step.
        const a = -time * (26 / (s.r + 8)) + k * 2.4
        for (let t = 0; t < set.twins; t++) wallCard(set.pos, i++, s, t, half, a + t)
      }
      set.mesh.geometry.attributes.position.needsUpdate = true
    }
  }
  turn(0)

  // ---- a dust devil walking along the horizon
  let devil: Mesh | null = null
  let devilTex: Texture | null = null
  const devilAz = sunAz - (life.bearing + 60) * RAD
  if (life.devil) {
    const rows = 9
    const segs = 10
    const top = 0.9 * RAD * R_BAND[1]
    const tall = 6.5 * RAD * R_BAND[1]
    const n = (segs + 1) * (rows + 1)
    const pos = new Float32Array(n * 3)
    const uv = new Float32Array(n * 2)
    const thin = new Float32Array(n * 4)
    const idx = new Uint16Array(segs * rows * 6)
    for (let j = 0, k = 0; j <= rows; j++) {
      const t = j / rows
      // A little skirt of dust kicked out at the foot.
      const rad = top * (0.2 + 0.8 * t ** 1.6 + 0.3 * Math.exp(-t * 9))
      const lean = Math.sin(t * 2.4) * top * 0.9
      for (let i = 0; i <= segs; i++, k++) {
        const a = (i / segs) * TAU
        pos.set([lean + Math.cos(a) * rad, t * tall, Math.sin(a) * rad], k * 3)
        uv.set([(i / segs) * 2, t], k * 2)
        // It is turned to face the camera every frame (its z along the line of sight), so the
        // skin can thin to nothing where it turns edge on: a column of dust has no outline.
        const face = Math.abs(Math.sin(a)) ** 0.9
        // The picture's colour is already multiplied by its opacity, and the card's colour is
        // multiplied in as linear light: so the colour takes the thinning as linear light too.
        thin.set([face ** 2.2, face ** 2.2, face ** 2.2, face], k * 4)
      }
    }
    for (let j = 0, t = 0; j < rows; j++) {
      for (let i = 0; i < segs; i++) {
        const a = j * (segs + 1) + i
        const b = a + segs + 1
        idx.set([a, a + 1, b, a + 1, b + 1, b], t)
        t += 6
      }
    }
    const geo = new BufferGeometry()
    geo.setAttribute('position', new BufferAttribute(pos, 3))
    geo.setAttribute('uv', new BufferAttribute(uv, 2))
    geo.setAttribute('color', new BufferAttribute(thin, 4))
    geo.setIndex(new BufferAttribute(idx, 1))
    const dust = new Color(theme.fog).lerp(new Color(theme.ground), 0.45)
    devilTex = picture(paintFunnel(`#${dust.getHexString()}`), true)
    devil = add(geo, flat(devilTex, true), -19, bands[1])
  }

  // ---- birds (or bats): two thin wings each, flapped by moving their tips
  const birds = life.birds
  const wing = new Float32Array(birds * 18)
  const wingGeo = new BufferGeometry()
  const wingAttr = new BufferAttribute(wing, 3)
  wingAttr.setUsage(DynamicDrawUsage)
  wingGeo.setAttribute('position', wingAttr)
  const flockMesh = add(wingGeo, keep(new MeshBasicMaterial({ color: life.colour, fog: false, depthWrite: false, transparent: true, opacity: 0.88, side: DoubleSide, forceSinglePass: true })), -13)
  const bird = (i: number, az: number, el: number, span: number, flap: number, roll: number) => {
    const sa = Math.sin(az)
    const ca = Math.cos(az)
    const se = Math.sin(el)
    const ce = Math.cos(el)
    const cx = sa * ce * R_BIRD
    const cy = se * R_BIRD
    const cz = ca * ce * R_BIRD
    const c = Math.cos(roll)
    const s = Math.sin(roll)
    // Across the wings, and up through the back.
    const ax = -ca * c - sa * se * s
    const ay = ce * s
    const az2 = sa * c - ca * se * s
    const bx = ca * s - sa * se * c
    const by = ce * c
    const bz = -sa * s - ca * se * c
    const w = span * 0.5 * RAD * R_BIRD
    const t = w * 0.2
    const fw = Math.cos(flap) * w
    const fh = Math.sin(flap) * w
    const o = i * 18
    for (let side = 0; side < 2; side++) {
      const d = side ? 1 : -1
      const p = o + side * 9
      wing[p] = cx + bx * t * 0.7
      wing[p + 1] = cy + by * t * 0.7
      wing[p + 2] = cz + bz * t * 0.7
      wing[p + 3] = cx - bx * t
      wing[p + 4] = cy - by * t
      wing[p + 5] = cz - bz * t
      wing[p + 6] = cx + ax * fw * d + bx * fh
      wing[p + 7] = cy + ay * fw * d + by * fh
      wing[p + 8] = cz + az2 * fw * d + bz * fh
    }
  }
  const roostAz = hz.roost ? (1 - hz.roost.x / BAND_W) * TAU : 0
  const roostEl = hz.roost ? ((BAND_Y0 - hz.roost.y) / DEG) * RAD : 0
  const flockAz = sunAz - life.bearing * RAD
  const fly = (time: number) => {
    if (life.flock === 'cranes') {
      // A V going steadily one way round the sky.
      const lead = flockAz + time * 0.9 * RAD
      const el = (life.alt + Math.sin(time * 0.11) * 2) * RAD
      for (let i = 0; i < birds; i++) {
        const k = Math.ceil(i / 2)
        const side = i % 2 ? 1 : -1
        bird(i, lead - k * 1.15 * RAD, el + side * k * 0.42 * RAD + Math.sin(time * 0.7 + i) * 0.1 * RAD, 1.25, Math.sin(time * 5.2 + i * 0.9) * 0.6 + 0.12, 0)
      }
    } else if (life.flock === 'loose') {
      // A scatter of birds going home, each to its own beat.
      const lead = flockAz - time * 1.5 * RAD
      for (let i = 0; i < birds; i++) {
        const h = hash2(i, 5)
        const g = hash2(i, 11)
        const beat = time * (7 + h * 3) + i * 1.7
        // A few beats, then a glide.
        const glide = Math.sin(time * 0.9 + i * 2.1) > 0.55
        bird(i, lead + (h - 0.5) * 9 * RAD + Math.sin(time * 0.3 + i) * 0.5 * RAD, (life.alt + (g - 0.5) * 4.4 + Math.sin(time * 0.5 + i * 1.3) * 0.5) * RAD, 0.8 + g * 0.3, glide ? 0.16 : Math.sin(beat) * 0.7 + 0.1, 0)
      }
    } else if (life.flock === 'soar') {
      // Hawks and vultures on a thermal: wings held up in a shallow V, banking round and round.
      for (let i = 0; i < birds; i++) {
        const th = time * (0.3 + i * 0.07) + i * 2.3
        const el = (life.alt + i * 2.5 + Math.sin(th) * 1.5) * RAD
        bird(i, flockAz + i * 4 * RAD + (Math.cos(th) * 3.6 * RAD) / Math.cos(el) + time * 0.12 * RAD, el, 1.5 + 0.4 * Math.sin(th), 0.22 + Math.sin(time * 1.3 + i) * 0.04, Math.cos(th) * 0.5)
      }
    } else {
      // Bats out of the cave's mouth: one wavering ribbon up and across the afterglow.
      for (let i = 0; i < birds; i++) {
        const s = (time * 0.05 + i / birds + hash2(i, 3) * 0.02) % 1
        const thin = smoothstep(0, 0.06, s) * (1 - smoothstep(0.82, 1, s))
        const az = roostAz + s * 42 * RAD + Math.sin(s * 9 + time * 0.6 + i) * 2.4 * RAD * s
        const el = roostEl + (0.6 + 17 * s ** 0.75 + Math.sin(s * 7 - time * 0.8 + i * 1.7) * 1.7 * s) * RAD
        bird(i, az, el, (0.62 - 0.26 * s) * thin, Math.sin(time * 17 + i * 2.4) * 0.8, Math.sin(time * 3 + i) * 0.4)
      }
    }
    wingAttr.needsUpdate = true
  }
  fly(0)

  // ---- dust or snow blowing along the ground out there
  let hazeTex: Texture | null = null
  if (spec.haze) {
    hazeTex = picture(paintHaze(theme.fog), true)
    hazeTex.repeat.set(4, 1)
    const mat = flat(hazeTex)
    mat.color.setRGB(spec.haze, spec.haze, spec.haze, SRGBColorSpace)
    mat.opacity = spec.haze
    add(shell(R_HAZE, -4, 7, 32, 1, 1, false), mat, -12)
  }

  // ---- and the dark
  const veil = add(shell(R_VEIL, -90, 90, 16, 8, 1, true), keep(new MeshBasicMaterial({ color: theme.caveFog ?? theme.fog, fog: false, depthWrite: false, transparent: true, opacity: 0, side: DoubleSide, forceSinglePass: true })), -2)
  veil.visible = false
  const veilMat = veil.material as MeshBasicMaterial

  return {
    group,
    update: (time, _dt, camera, dark) => {
      const cam = camera.position
      group.position.copy(cam)
      const ox = cam.x - midX
      const oz = cam.z - midZ
      for (let i = 0; i < 3; i++) bands[i].position.set(-ox * LAG[i], -cam.y * LAG[i], -oz * LAG[i])
      cloudTex.offset.x = (time * spec.drift) / 180
      if (hazeTex) hazeTex.offset.x = time * 0.012
      turn(time)
      fly(time)
      flockMesh.visible = dark < 0.9

      if (beaconMat) {
        const p = Math.sin((time * TAU) / 2.4)
        beaconMat.opacity = p > 0 ? p * p * (3 - 2 * p) : 0
      }
      if (flameMat) flameMat.opacity = 0.72 + 0.2 * Math.sin(time * 23) * Math.sin(time * 7.3) + 0.08 * Math.sin(time * 41)
      if (flashMat) {
        // Lightning: some five-second spells have one, a double flicker somewhere in the spell.
        const spell = Math.floor(time / 5.3)
        const h = hash2(spell, 17)
        const t = time - spell * 5.3 - h * 4.6
        flashMat.opacity = h > 0.42 || t < 0 || t > 0.42 ? 0 : t < 0.06 ? 1 : t < 0.13 ? 0.15 : t < 0.2 ? 0.8 : (0.42 - t) * 2.4
      }
      if (devil && devilTex) {
        const az = devilAz + Math.sin(time * 0.021) * 0.5
        const R = R_BAND[1] - 30
        devil.position.set(Math.sin(az) * R, -0.4 * RAD * R, Math.cos(az) * R)
        devil.rotation.set(0, az, Math.sin(time * 0.5) * 0.07)
        devilTex.offset.x = -time * 0.8
      }
      if (shooter && shooterPos) {
        // A shooting star: now and then, over in under a second.
        const spell = Math.floor(time / 6.5)
        const h = hash2(spell, 29)
        const t = (time - spell * 6.5 - h * 5) / 0.75
        shooter.visible = h < 0.5 && t > 0 && t < 1
        if (shooter.visible) {
          const g = hash2(spell, 31)
          const az = sunAz + Math.PI + (g - 0.5) * 3.4 + t * 0.2 * (g < 0.5 ? 1 : -1)
          const el = (20 + hash2(spell, 37) * 16 - t * 7) * RAD
          const len = 4.5 * RAD * R_SKY * Math.min(1, t * 5)
          skyCard(shooterPos, 0, az, el, R_SKY - 25, len, 0.3 * RAD * R_SKY, g < 0.5 ? Math.PI + 0.55 : -0.55)
          shooter.geometry.attributes.position.needsUpdate = true
          ;(shooter.material as MeshBasicMaterial).opacity = Math.sin(Math.PI * t)
        }
      }
      veil.visible = dark > 0.004
      // Not quite all of it: from deep inside, the mouth still shows a little dusk.
      veilMat.opacity = Math.min(0.93, dark)
    },
    dispose: () => {
      group.clear()
      for (const d of stuff) d.dispose()
      for (const c of painted) c.width = c.height = 0
    },
  }
}
