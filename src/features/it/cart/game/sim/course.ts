// A course is what a kart drives on: a track (a closed centre line with a width) or a battle
// arena (a walled lot with obstacles). Both answer the same two questions: what is the ground
// like under this point, and where may a kart not go. No DOM, no three.js: this runs in Node.
import { TUNING } from '../tuning'
import { DT } from '../types'
import type { ArenaDef, GroundSample, HazardDef, Kart, Surface, TrackDef } from '../types'
import { clamp } from './mathx'

/** Metres between centre-line samples. */
export const SAMPLE_STEP = 1.5

export interface Pad {
  x: number
  z: number
  y: number
  yaw: number
  s: number
  lat: number
  /** Half length along the track and half width across it. */
  halfLen: number
  halfWid: number
}

/** A jump, as built: a wedge rising to its lip, and the stretch of missing road after it (if any). */
export interface RampSpot {
  /** Sample where the wedge starts and where its lip is (the lip is where karts leave the ground). */
  idx0: number
  idx1: number
  /** Metres along the lap of the lip. */
  s: number
  /** Length of the wedge and height of its lip, metres. */
  len: number
  height: number
  power: number
  /** Across the road, metres left of the centre line: from lat0 (right) to lat1 (left). */
  lat0: number
  lat1: number
  /**
   * Metres of missing road beyond the lip (0 for none), and the first sample where the road is back.
   * The samples flagged GAP are idx1+1 .. land-1, and the road is missing from each of them to the
   * next: from sample idx1+1 up to sample `land`.
   */
  gap: number
  land: number
  /** Height of the lip itself (the road there plus `height`). */
  lipY: number
  /**
   * How fast the lip throws a kart upward on level road, m/s. On a hill the road's own rise or
   * fall is added, so the flight is the same size against the slope; a slow kart on a ramp with
   * no gap gets less. `rampThrow` gives the figure for a kart.
   */
  vy: number
  /** With a gap: no kart leaves the lip rising slower than this, whatever the slope, m/s. 0 with no gap. */
  vyGap: number
  /** With a gap: no kart leaves the lip slower than this, m/s. 0 with no gap. */
  vMin: number
  /** Seconds in the air on level road, or on any steady slope. More than the power asks for where a long gap needs it. */
  air: number
  /** Metres past the lip a kart at each class's top speed comes down (Basic, Deluxe, Mighty Wash). */
  reach: [number, number, number]
}

export interface BoxSpot {
  x: number
  /** Where the box hangs: the ground there, or the path of a kart in flight if it is past a ramp's lip. */
  y: number
  z: number
  idx: number
  /** Metres above the road (0 for a box on the ground). */
  lift: number
}

export interface StartSpot {
  x: number
  z: number
  yaw: number
}

export interface HazardSpot {
  def: HazardDef
  /** Centre-line sample it lives at. */
  idx: number
  s: number
}

export interface Course {
  kind: 'track' | 'arena'
  track: TrackDef | null
  arena: ArenaDef | null
  /** Lap length in metres (0 for an arena). */
  length: number
  n: number
  px: Float32Array
  py: Float32Array
  pz: Float32Array
  /** Unit direction of travel. */
  tx: Float32Array
  tz: Float32Array
  /** Half the road's width. */
  hw: Float32Array
  /** Curvature, 1/m, positive turning left. */
  curv: Float32Array
  /** Rise per metre. */
  slope: Float32Array
  /** Bit 1: wall on the left. 2: wall on the right. 4: drop on the left. 8: drop on the right. 16: roofed. 32: a bridge. 64: no road (a jump's gap). */
  flags: Uint8Array
  /** 0 none, else 1 ice, 2 mud, 3 oil; with the lateral range in patchLo/patchHi (fractions -1..1). */
  patch: Uint8Array
  patchLo: Float32Array
  patchHi: Float32Array
  /** For each sample, 1 + the index of the ramp whose wedge runs from it to the next sample, or 0. */
  rampOf: Uint8Array
  margin: number
  minX: number
  maxX: number
  minZ: number
  maxZ: number
  starts: StartSpot[]
  boxes: BoxSpot[]
  pads: Pad[]
  ramps: RampSpot[]
  hazards: HazardSpot[]
  sample(x: number, z: number, hint: number, out: GroundSample): void
  /** Keep a kart inside the walls and fences. Returns how hard it hit (m/s into the wall), 0 for none. */
  constrain(k: Kart): number
  /** The point `lat` metres left of the centre line at sample i (fractional i allowed). */
  at(i: number, lat: number, out: { x: number; y: number; z: number; yaw: number }): void
  /** Sample index for a fraction of the lap. */
  indexAt(frac: number): number
}

export const WALL_L = 1
export const WALL_R = 2
export const DROP_L = 4
export const DROP_R = 8
export const ROOF = 16
export const BRIDGE = 32
/** The road itself is missing here (the gap of a jump): a kart on the ground falls. */
export const GAP = 64

/** How far outside the drawn wedge of a ramp over a gap a kart's middle may be and still ride it, metres (a kart is 2.3 m wide). */
export const GAP_RAMP_PAD = 1.2

const PATCH_SURFACE: Surface[] = ['road', 'ice', 'mud', 'oil']

export function newGroundSample(): GroundSample {
  return { y: 0, surface: 'road', idx: -1, s: 0, lat: 0, halfW: 8, slope: 0, tx: 0, tz: 1, hole: false, ramp: -1 }
}

export interface Flight {
  /** Metres past the lip where it comes down, seconds in the air, and the most it clears the road by. */
  dist: number
  time: number
  peak: number
}

/**
 * Where a kart that leaves a ramp's lip at `speed` (m/s, along the road) comes down, by the same
 * arithmetic the kart itself flies by. `top` is the class's top speed. A guide: a real kart also
 * gains a little from the lip's push.
 */
export function rampFlight(course: Course, r: RampSpot, speed: number, top: number, out: Flight): void {
  fly(course, r, speed, top, Infinity, out)
}

/**
 * How high a kart that left a ramp's lip at `speed` is when it has gone `dist` metres past it
 * (the height of the road there if it has already come down). For hanging things in a flight.
 */
export function rampHeightAt(course: Course, r: RampSpot, speed: number, top: number, dist: number): number {
  return fly(course, r, speed, top, dist, scratchFlight)
}

const scratchFlight: Flight = { dist: 0, time: 0, peak: 0 }

/** One flight, tick by tick as a kart flies it, until it lands or has gone `stopAt` metres. Returns its height then. */
function fly(course: Course, r: RampSpot, speed: number, top: number, stopAt: number, out: Flight): number {
  const n = course.n
  const step = course.length / n
  let v = Math.max(speed, r.vMin, 0.5)
  // The wedge's own slope throws a fast kart off a small ramp harder than the lip does.
  const before = (r.idx1 - 1 + n) % n
  let vy = Math.max(rampThrow(course, r, v, top), clamp((course.slope[before] + r.height / r.len) * v, -30, 14))
  // The lip's push: with the accelerator down the kart gathers speed through the flight.
  const vmax = Math.max(v, top * TUNING.jumpBoostPow)
  let y = r.lipY
  let d = 0
  let t = 0
  let peak = 0
  for (let i = 0; i < 900; i++) {
    if (v < vmax && i < TUNING.jumpBoostT) v = Math.min(vmax, v + Math.max(TUNING.accelMin, (vmax - v) * TUNING.accelK) * 3 * DT)
    vy -= TUNING.jumpGravity * DT
    y += vy * DT
    d += v * DT
    t += DT
    const fi = r.idx1 + d / step
    const i0 = Math.floor(fi) % n
    const ground = course.py[i0] + (course.py[(i0 + 1) % n] - course.py[i0]) * (fi - Math.floor(fi))
    if (y - ground > peak) peak = y - ground
    if (!(course.flags[i0] & GAP) && y <= ground) {
      y = ground
      break
    }
    if (d >= stopAt) break
  }
  out.dist = d
  out.time = t
  out.peak = peak
  return y
}

/** The share of a ramp's full throw a kart gets at this speed: all of it over a gap, less at a crawl otherwise. */
export function rampLift(r: RampSpot, speed: number, top: number): number {
  return r.gap > 0 ? 1 : clamp(speed / (top * TUNING.jumpFullSpeed), TUNING.jumpMinLift, 1)
}

/**
 * How fast a ramp's lip throws a kart upward, m/s, when it crosses it at `speed` along the road.
 * The road's own rise or fall there is part of it, so a ramp on a hill flies as it does on the
 * flat; over a gap it is never less than what carries the slowest kart across.
 */
export function rampThrow(course: Course, r: RampSpot, speed: number, top: number): number {
  const road = clamp(course.slope[r.idx1] * speed, -30, 14)
  const vy = road + r.vy * rampLift(r, speed, top)
  return r.gap > 0 ? Math.max(r.vyGap, vy) : vy
}

/** Height of a ramp's flight above its lip, `t` seconds after leaving it at full throw on level road. */
export function rampArc(r: RampSpot, t: number): number {
  return r.vy * t - 0.5 * TUNING.jumpGravity * t * t
}

function catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t
  const t3 = t2 * t
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
}

function inStretch(frac: number, from: number, to: number): boolean {
  return from <= to ? frac >= from && frac <= to : frac >= from || frac <= to
}

export function buildTrackCourse(def: TrackDef): Course {
  const pts = def.points
  const m = pts.length
  // Dense pass: the spline at 32 steps a span, with the distance run so far.
  const SUB = 32
  const dense = m * SUB
  const dx = new Float64Array(dense + 1)
  const dy = new Float64Array(dense + 1)
  const dz = new Float64Array(dense + 1)
  const dw = new Float64Array(dense + 1)
  const dl = new Float64Array(dense + 1)
  for (let i = 0; i <= dense; i++) {
    const seg = Math.floor(i / SUB) % m
    const t = (i % SUB) / SUB
    const a = pts[(seg - 1 + m) % m]
    const b = pts[seg]
    const c = pts[(seg + 1) % m]
    const d = pts[(seg + 2) % m]
    dx[i] = catmull(a.x, b.x, c.x, d.x, t)
    dz[i] = catmull(a.z, b.z, c.z, d.z, t)
    dy[i] = catmull(a.y ?? 0, b.y ?? 0, c.y ?? 0, d.y ?? 0, t)
    dw[i] = catmull(a.w ?? def.width, b.w ?? def.width, c.w ?? def.width, d.w ?? def.width, t)
    dl[i] = i === 0 ? 0 : dl[i - 1] + Math.hypot(dx[i] - dx[i - 1], dz[i] - dz[i - 1])
  }
  const length = dl[dense]
  const n = Math.max(32, Math.round(length / SAMPLE_STEP))
  const step = length / n

  const px = new Float32Array(n)
  const py = new Float32Array(n)
  const pz = new Float32Array(n)
  const hw = new Float32Array(n)
  let j = 0
  for (let i = 0; i < n; i++) {
    const want = i * step
    while (j < dense - 1 && dl[j + 1] < want) j++
    const span = dl[j + 1] - dl[j] || 1
    const t = (want - dl[j]) / span
    px[i] = dx[j] + (dx[j + 1] - dx[j]) * t
    py[i] = dy[j] + (dy[j + 1] - dy[j]) * t
    pz[i] = dz[j] + (dz[j + 1] - dz[j]) * t
    hw[i] = (dw[j] + (dw[j + 1] - dw[j]) * t) / 2
  }

  const tx = new Float32Array(n)
  const tz = new Float32Array(n)
  const slope = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const a = (i - 1 + n) % n
    const b = (i + 1) % n
    const ex = px[b] - px[a]
    const ez = pz[b] - pz[a]
    const len = Math.hypot(ex, ez) || 1
    tx[i] = ex / len
    tz[i] = ez / len
    slope[i] = (py[b] - py[a]) / len
  }
  // Curvature from the turn between neighbouring directions, then smoothed over a few samples.
  const raw = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const b = (i + 1) % n
    // cross(t_i, t_b) in our axes: positive when turning left (yaw grows).
    const cross = tz[i] * tx[b] - tx[i] * tz[b]
    const dot = tx[i] * tx[b] + tz[i] * tz[b]
    raw[i] = Math.atan2(cross, dot) / step
  }
  const curv = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    let sum = 0
    for (let k = -3; k <= 3; k++) sum += raw[(i + k + n) % n]
    curv[i] = sum / 7
  }

  const flags = new Uint8Array(n)
  const patch = new Uint8Array(n)
  const patchLo = new Float32Array(n).fill(-1)
  const patchHi = new Float32Array(n).fill(1)
  for (let i = 0; i < n; i++) {
    const frac = i / n
    for (const w of def.walls ?? []) {
      if (!inStretch(frac, w.from, w.to)) continue
      if (w.side !== 'right') flags[i] |= WALL_L
      if (w.side !== 'left') flags[i] |= WALL_R
    }
    for (const d of def.drops ?? []) {
      if (!inStretch(frac, d.from, d.to)) continue
      if (d.side !== 'right') flags[i] |= DROP_L
      if (d.side !== 'left') flags[i] |= DROP_R
    }
    for (const t of def.tunnels ?? []) if (inStretch(frac, t.from, t.to)) flags[i] |= ROOF | WALL_L | WALL_R
    for (const t of def.bridges ?? []) if (inStretch(frac, t.from, t.to)) flags[i] |= BRIDGE | WALL_L | WALL_R
    for (const p of def.patches ?? []) {
      if (!inStretch(frac, p.from, p.to)) continue
      patch[i] = p.kind === 'ice' ? 1 : p.kind === 'mud' ? 2 : 3
      patchLo[i] = p.lat ? p.lat[0] : -1
      patchHi[i] = p.lat ? p.lat[1] : 1
    }
  }

  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (let i = 0; i < n; i++) {
    minX = Math.min(minX, px[i])
    maxX = Math.max(maxX, px[i])
    minZ = Math.min(minZ, pz[i])
    maxZ = Math.max(maxZ, pz[i])
  }
  const margin = def.margin ?? TUNING.margin

  const indexAt = (frac: number) => ((Math.round(frac * n) % n) + n) % n

  const ramps: RampSpot[] = []
  /** Samples in each ramp's wedge. */
  const rampSteps: number[] = []
  const rampOf = new Uint8Array(n)

  const at: Course['at'] = (i, lat, out) => {
    const i0 = ((Math.floor(i) % n) + n) % n
    const i1 = (i0 + 1) % n
    const t = i - Math.floor(i)
    const ux = tx[i0] + (tx[i1] - tx[i0]) * t
    const uz = tz[i0] + (tz[i1] - tz[i0]) * t
    const len = Math.hypot(ux, uz) || 1
    // Left of the direction of travel (ux, uz) is (uz, -ux).
    out.x = px[i0] + (px[i1] - px[i0]) * t + (uz / len) * lat
    out.z = pz[i0] + (pz[i1] - pz[i0]) * t + (-ux / len) * lat
    out.y = py[i0] + (py[i1] - py[i0]) * t
    out.yaw = Math.atan2(ux, uz)
  }

  const sample: Course['sample'] = (x, z, hint, out) => {
    let best = -1
    let bestD = Infinity
    if (hint < 0 || hint >= n) {
      for (let i = 0; i < n; i += 3) {
        const d = (px[i] - x) * (px[i] - x) + (pz[i] - z) * (pz[i] - z)
        if (d < bestD) {
          bestD = d
          best = i
        }
      }
      hint = best
      bestD = Infinity
    }
    for (let k = -10; k <= 22; k++) {
      const i = (hint + k + n) % n
      const d = (px[i] - x) * (px[i] - x) + (pz[i] - z) * (pz[i] - z)
      if (d < bestD) {
        bestD = d
        best = i
      }
    }
    // Project onto the two segments that meet at the nearest sample and keep the closer.
    let i0 = best
    let t = 0
    let segD = Infinity
    for (let k = -1; k <= 0; k++) {
      const a = (best + k + n) % n
      const b = (a + 1) % n
      const ex = px[b] - px[a]
      const ez = pz[b] - pz[a]
      const l2 = ex * ex + ez * ez || 1
      const u = clamp(((x - px[a]) * ex + (z - pz[a]) * ez) / l2, 0, 1)
      const cx = px[a] + ex * u
      const cz = pz[a] + ez * u
      const d = (x - cx) * (x - cx) + (z - cz) * (z - cz)
      if (d < segD) {
        segD = d
        i0 = a
        t = u
      }
    }
    const i1 = (i0 + 1) % n
    const ux = tx[i0] + (tx[i1] - tx[i0]) * t
    const uz = tz[i0] + (tz[i1] - tz[i0]) * t
    const ul = Math.hypot(ux, uz) || 1
    const cx = px[i0] + (px[i1] - px[i0]) * t
    const cz = pz[i0] + (pz[i1] - pz[i0]) * t
    const lat = ((x - cx) * uz - (z - cz) * ux) / ul
    const halfW = hw[i0] + (hw[i1] - hw[i0]) * t
    out.idx = i0
    out.s = (i0 + t) * step
    out.lat = lat
    out.halfW = halfW
    out.y = py[i0] + (py[i1] - py[i0]) * t
    out.slope = slope[i0] + (slope[i1] - slope[i0]) * t
    out.tx = ux / ul
    out.tz = uz / ul
    const a = Math.abs(lat)
    const f = flags[i0]
    // A jump's gap takes the road and the ground beside it: there is no driving round.
    out.hole = (f & GAP) !== 0
    out.ramp = -1
    const ri = rampOf[i0]
    if (ri) {
      const r = ramps[ri - 1]
      // A ramp over a gap takes a kart whose wheels are on it, though its middle is a little outside.
      const pad = r.gap > 0 ? GAP_RAMP_PAD : 0
      if (lat >= r.lat0 - pad && lat <= r.lat1 + pad) {
        out.ramp = ri - 1
        out.y += (r.height * (((i0 - r.idx0 + n) % n) + t)) / rampSteps[ri - 1]
      }
    }
    if (a <= halfW) {
      const p = patch[i0]
      const frac = lat / halfW
      out.surface = p && frac >= patchLo[i0] && frac <= patchHi[i0] ? PATCH_SURFACE[p] : 'road'
    } else {
      out.surface = a <= halfW + TUNING.shoulder ? 'shoulder' : 'offroad'
      if (a > halfW + 0.7 && (lat > 0 ? f & DROP_L : f & DROP_R)) out.hole = true
    }
  }

  const constrain: Course['constrain'] = (k) => {
    const i = k.idx
    if (i < 0) return 0
    const f = flags[i]
    const left = k.lat > 0
    if (left ? f & DROP_L : f & DROP_R) return 0
    const wall = left ? f & WALL_L : f & WALL_R
    const limit = wall ? hw[i] - 0.55 : hw[i] + margin
    const over = Math.abs(k.lat) - limit
    if (over <= 0) return 0
    // Outward normal: the left normal on the left side, its opposite on the right.
    const side = left ? 1 : -1
    const ox = tz[i] * side
    const oz = -tx[i] * side
    k.x -= ox * over
    k.z -= oz * over
    const fx = Math.sin(k.yaw)
    const fz = Math.cos(k.yaw)
    // The kart's left is (fz, -fx).
    let vx = fx * k.speed + fz * k.slip
    let vz = fz * k.speed - fx * k.slip
    const vn = vx * ox + vz * oz
    if (vn <= 0) return 0
    vx -= 1.35 * vn * ox
    vz -= 1.35 * vn * oz
    k.speed = vx * fx + vz * fz
    k.slip = vx * fz - vz * fx
    if (vn > 3) k.speed *= TUNING.wallSpeedKeep
    // Turn the nose along the wall so a held accelerator slides instead of grinding.
    const along = fx * tx[i] + fz * tz[i] >= 0 ? 1 : -1
    const want = Math.atan2(tx[i] * along, tz[i] * along)
    let d = (want - k.yaw) % (Math.PI * 2)
    if (d > Math.PI) d -= Math.PI * 2
    else if (d < -Math.PI) d += Math.PI * 2
    k.yaw += d * Math.min(0.5, vn * 0.05)
    return vn
  }

  const course: Course = {
    kind: 'track',
    track: def,
    arena: null,
    length,
    n,
    px,
    py,
    pz,
    tx,
    tz,
    hw,
    curv,
    slope,
    flags,
    patch,
    patchLo,
    patchHi,
    rampOf,
    margin,
    minX: minX - margin - 60,
    maxX: maxX + margin + 60,
    minZ: minZ - margin - 60,
    maxZ: maxZ + margin + 60,
    starts: [],
    boxes: [],
    pads: [],
    ramps,
    hazards: [],
    sample,
    constrain,
    at,
    indexAt,
  }

  const flight: Flight = { dist: 0, time: 0, peak: 0 }
  for (const r of (def.ramps ?? []).slice(0, 250)) {
    const power = clamp(r.power ?? 1, 0.4, 2.2)
    const idx1 = indexAt(r.at)
    const steps = Math.max(3, Math.round((5 + power * 2.5) / step))
    const height = 0.9 + power * 0.7
    const gap = Math.max(0, r.gap ?? 0)
    const gapSamples = Math.round(gap / step)
    // Where the road is missing: walled in neither direction, simply not there.
    for (let k = 1; k <= gapSamples; k++) flags[(idx1 + k) % n] |= GAP
    const whole = gapSamples > 0 || !r.lat
    const lipY = py[idx1] + height
    const land = (idx1 + gapSamples + 1) % n
    // On level road a throw of vy from a lip `height` up lasts `air` seconds: vy = g air / 2 - height / air.
    const G = TUNING.jumpGravity
    let air = TUNING.jumpAir0 + TUNING.jumpAirK * power
    let vy = (G * air) / 2 - height / air
    let vyGap = 0
    let vMin = 0
    if (gapSamples > 0) {
      // The slowest kart, its nose as far off the road's line as a flight lets it be, must still be
      // above the far side when it has gone the gap and a margin over.
      const need = (gapSamples + 1) * step + TUNING.gapClear
      const along = Math.cos(TUNING.gapYaw) - 0.05
      vMin = clamp(need / (air * along), TUNING.gapSpeedMin, TUNING.gapSpeedMax)
      const t = need / (vMin * along)
      let far = -Infinity
      for (let k = -1; k <= 4; k++) far = Math.max(far, py[(land + k + n) % n])
      vyGap = (far + 0.6 - lipY + (G * t * t) / 2) / t
      // On level road the far side is level with the near one: what the gap's length alone asks for.
      vy = Math.max(vy, (0.6 - height + (G * t * t) / 2) / t)
      air = (vy + Math.sqrt(vy * vy + 2 * G * height)) / G
    }
    for (let k = 0; k < steps; k++) rampOf[(idx1 - steps + k + n) % n] = ramps.length + 1
    rampSteps.push(steps)
    const spot: RampSpot = {
      idx0: (idx1 - steps + n) % n,
      idx1,
      s: idx1 * step,
      len: steps * step,
      height,
      power,
      lat0: whole ? -hw[idx1] : Math.min(r.lat![0], r.lat![1]) * hw[idx1],
      lat1: whole ? hw[idx1] : Math.max(r.lat![0], r.lat![1]) * hw[idx1],
      gap: gapSamples > 0 ? gap : 0,
      land,
      lipY,
      vy,
      vyGap,
      vMin,
      air,
      reach: [0, 0, 0],
    }
    ramps.push(spot)
  }
  for (const r of ramps) {
    for (let c = 0; c < 3; c++) {
      rampFlight(course, r, TUNING.topSpeed[c], TUNING.topSpeed[c], flight)
      r.reach[c] = flight.dist
    }
  }

  // The grid: two staggered files behind the line, first place nearest it.
  const tmp = { x: 0, y: 0, z: 0, yaw: 0 }
  const ground = newGroundSample()
  for (let i = 0; i < 8; i++) {
    const back = 5 + i * 3.4
    const idx = n - back / step
    at(idx, (i % 2 === 0 ? 1 : -1) * hw[0] * 0.36, tmp)
    course.starts.push({ x: tmp.x, z: tmp.z, yaw: tmp.yaw })
  }
  for (const row of def.itemRows) {
    const count = row.count ?? 4
    const idx = indexAt(row.at)
    // A row past a ramp's lip hangs in the air where karts fly through it. The Deluxe Wash arc is
    // used for all three classes: over the first two thirds of a flight they are within a kart's
    // reach of one another.
    // Beside a narrow ramp the boxes stay on the ground, for whoever drove round.
    for (let c = 0; c < count; c++) {
      const frac = count === 1 ? 0 : (c / (count - 1)) * 2 - 1
      const lat = frac * hw[idx] * 0.68
      at(idx, lat, tmp)
      sample(tmp.x, tmp.z, idx, ground)
      let up = ground.y - tmp.y
      for (const r of ramps) {
        const d = ((idx - r.idx1 + n) % n) * step
        if (d <= 0 || d >= r.reach[1] || lat < r.lat0 - 0.5 || lat > r.lat1 + 0.5) continue
        up = Math.max(up, rampHeightAt(course, r, TUNING.topSpeed[1], TUNING.topSpeed[1], d) - tmp.y)
      }
      course.boxes.push({ x: tmp.x, y: tmp.y + up, z: tmp.z, idx, lift: up })
    }
  }
  for (const b of def.boosts) {
    const idx = indexAt(b.at)
    const lat = (b.lat ?? 0) * hw[idx] * 0.7
    at(idx, lat, tmp)
    course.pads.push({ x: tmp.x, y: tmp.y, z: tmp.z, yaw: tmp.yaw, s: idx * step, lat, halfLen: 4, halfWid: 1.9 })
  }
  for (const h of def.hazards ?? []) {
    const idx = indexAt(h.at)
    course.hazards.push({ def: h, idx, s: idx * step })
  }
  return course
}

export function buildArenaCourse(def: ArenaDef): Course {
  const empty = new Float32Array(0)
  const sample: Course['sample'] = (x, z, _hint, out) => {
    out.idx = -1
    out.s = 0
    out.lat = 0
    out.halfW = 0
    out.y = 0
    out.slope = 0
    out.tx = 0
    out.tz = 1
    out.hole = false
    out.ramp = -1
    out.surface = 'road'
    for (const p of def.patches ?? []) {
      if ((x - p.x) * (x - p.x) + (z - p.z) * (z - p.z) < p.r * p.r) {
        out.surface = p.kind
        break
      }
    }
  }

  const R = TUNING.kartRadius
  const constrain: Course['constrain'] = (k) => {
    let hit = 0
    const fx = Math.sin(k.yaw)
    const fz = Math.cos(k.yaw)
    let vx = fx * k.speed + fz * k.slip
    let vz = fz * k.speed - fx * k.slip
    const bounce = (ox: number, oz: number) => {
      const vn = vx * ox + vz * oz
      if (vn >= 0) return
      vx -= 1.4 * vn * ox
      vz -= 1.4 * vn * oz
      hit = Math.max(hit, -vn)
    }
    if (k.x > def.halfW - R) {
      k.x = def.halfW - R
      bounce(-1, 0)
    } else if (k.x < -def.halfW + R) {
      k.x = -def.halfW + R
      bounce(1, 0)
    }
    if (k.z > def.halfD - R) {
      k.z = def.halfD - R
      bounce(0, -1)
    } else if (k.z < -def.halfD + R) {
      k.z = -def.halfD + R
      bounce(0, 1)
    }
    for (const b of def.blocks) {
      // Nearest point of the box to the kart's centre.
      const nx = clamp(k.x, b.x - b.w / 2, b.x + b.w / 2)
      const nz = clamp(k.z, b.z - b.d / 2, b.z + b.d / 2)
      let ox = k.x - nx
      let oz = k.z - nz
      const d = Math.hypot(ox, oz)
      if (d >= R) continue
      if (d < 1e-4) {
        // Centre inside the box: leave by the nearest face.
        const toL = k.x - (b.x - b.w / 2)
        const toR = b.x + b.w / 2 - k.x
        const toB = k.z - (b.z - b.d / 2)
        const toF = b.z + b.d / 2 - k.z
        const least = Math.min(toL, toR, toB, toF)
        ox = least === toL ? -1 : least === toR ? 1 : 0
        oz = least === toB ? -1 : least === toF ? 1 : 0
        k.x += ox * (least + R)
        k.z += oz * (least + R)
      } else {
        ox /= d
        oz /= d
        k.x = nx + ox * R
        k.z = nz + oz * R
      }
      bounce(ox, oz)
    }
    if (hit > 0) {
      k.speed = vx * fx + vz * fz
      k.slip = vx * fz - vz * fx
      if (hit > 3) k.speed *= TUNING.wallSpeedKeep
    }
    return hit
  }

  return {
    kind: 'arena',
    track: null,
    arena: def,
    length: 0,
    n: 0,
    px: empty,
    py: empty,
    pz: empty,
    tx: empty,
    tz: empty,
    hw: empty,
    curv: empty,
    slope: empty,
    flags: new Uint8Array(0),
    patch: new Uint8Array(0),
    patchLo: empty,
    patchHi: empty,
    rampOf: new Uint8Array(0),
    margin: 0,
    minX: -def.halfW - 40,
    maxX: def.halfW + 40,
    minZ: -def.halfD - 40,
    maxZ: def.halfD + 40,
    starts: def.starts.map((s) => ({ ...s })),
    boxes: def.itemBoxes.map((b) => ({ x: b.x, y: 0, z: b.z, idx: -1, lift: 0 })),
    pads: [],
    ramps: [],
    hazards: [],
    sample,
    constrain,
    at: (_i, _lat, out) => {
      out.x = 0
      out.y = 0
      out.z = 0
      out.yaw = 0
    },
    indexAt: () => 0,
  }
}

/** True if the straight line between two points in an arena is clear of blocks. */
export function arenaClear(def: ArenaDef, x0: number, z0: number, x1: number, z1: number, pad = 1.2): boolean {
  for (const b of def.blocks) {
    const minX = b.x - b.w / 2 - pad
    const maxX = b.x + b.w / 2 + pad
    const minZ = b.z - b.d / 2 - pad
    const maxZ = b.z + b.d / 2 + pad
    // Slab test of the segment against the padded box.
    let t0 = 0
    let t1 = 1
    const dx = x1 - x0
    const dz = z1 - z0
    let ok = true
    for (let axis = 0; axis < 2 && ok; axis++) {
      const o = axis === 0 ? x0 : z0
      const d = axis === 0 ? dx : dz
      const lo = axis === 0 ? minX : minZ
      const hi = axis === 0 ? maxX : maxZ
      if (Math.abs(d) < 1e-6) {
        if (o < lo || o > hi) ok = false
      } else {
        let a = (lo - o) / d
        let b2 = (hi - o) / d
        if (a > b2) {
          const s = a
          a = b2
          b2 = s
        }
        t0 = Math.max(t0, a)
        t1 = Math.min(t1, b2)
        if (t0 > t1) ok = false
      }
    }
    if (ok) return false
  }
  return true
}
