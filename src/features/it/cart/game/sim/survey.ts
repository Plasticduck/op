// A track's jumps and hills, tried out: each ramp is driven at every class (and at a crawl, and
// after a rescue, if it has a gap) on the real simulation, and everything that would make it a
// bad jump is listed. scripts/cart/track.mjs prints this and scripts/cart/test.mjs checks it.
// The game itself never loads this file.
import { TUNING } from '../tuning'
import { FX } from '../types'
import type { Kart, SpeedClass, TrackDef } from '../types'
import { BRIDGE, buildTrackCourse, GAP, newGroundSample, rampFlight, rampHeightAt, ROOF, WALL_L, WALL_R } from './course'
import type { Course, Flight, RampSpot } from './course'
import { placeKart } from './kart'
import { angleDiff, clamp } from './mathx'
import { createRace, stepRace } from './race'
import type { Race } from './race'

export interface FlightReport {
  cls: number
  /** The ramp threw the kart. */
  launched: boolean
  /** Speed over the lip, m/s. */
  speed: number
  /** Metres past the lip where it came down, seconds in the air, and the most it cleared the road by. */
  dist: number
  time: number
  peak: number
  /** Where across the road it came down (metres left of the centre line) and half the road's width there. */
  lat: number
  halfW: number
  /** How far across the road it moved between the lip and the landing, metres to the left. */
  drift: number
  onRoad: boolean
  /** It fell into the gap or off an edge. */
  fell: boolean
}

export interface RampReport {
  index: number
  /** The lip, as a fraction of the lap. */
  at: number
  spot: RampSpot
  /** The power its flight is worth (more than was asked for where a gap needs it). */
  flies: number
  /** One flight per class from the middle of the ramp, no steering in the air. */
  flights: FlightReport[]
  /** Gap ramps: every way of arriving that was tried got across. */
  cleared: boolean
  errors: string[]
  notes: string[]
}

export interface CrestReport {
  /** Where the kart left the ground, as a fraction of the lap. */
  at: number
  dist: number
  time: number
  peak: number
}

export interface HillReport {
  cls: number
  crests: CrestReport[]
  /** The steepest climb and the steepest way down it drove on the road with no boost on: the slope, where, and its speed there. */
  climb: { slope: number; at: number; speed: number }
  drop: { slope: number; at: number; speed: number }
  /** Landings that did not stick (the kart left the ground again within a few ticks). */
  bounces: number
  lapTicks: number
}

const g = newGroundSample()
const flight: Flight = { dist: 0, time: 0, peak: 0 }
const out = { x: 0, y: 0, z: 0, yaw: 0 }

function solo(def: TrackDef, course: Course, cls: number): Race {
  const race = createRace({ mode: 'race', track: def.id, speedClass: cls as SpeedClass, laps: 3, seed: 3, racers: [{ char: 'maxx', control: 'human', slot: 0, name: 'SURVEY' }] }, course, true)
  // No boxes, no animals: only the road is on trial.
  race.entities.length = 0
  race.phase = 'countdown'
  race.phaseT = TUNING.countdownT - 1
  stepRace(race)
  return race
}

/** Steer along the road toward a line `lat` metres left of its centre. */
function follow(course: Course, k: Kart, lat: number): number {
  const i = Math.max(0, k.idx)
  const d = angleDiff(k.yaw, Math.atan2(course.tx[i], course.tz[i]))
  return clamp(d * 2.5 - (k.lat - lat) * 0.1, -1, 1)
}

function put(course: Course, k: Kart, idx: number, lat: number, speed: number, turn = 0): void {
  const n = course.n
  course.at(((idx % n) + n) % n, lat, out)
  placeKart(course, k, out.x, out.z, out.yaw + turn)
  k.speed = speed
  k.spinT = 0
  k.rescueT = 0
  k.boostT = 0
  k.safeT = 0
}

interface Try {
  launched: boolean
  speed: number
  dist: number
  time: number
  peak: number
  lat: number
  /** Where across the road it left the lip. */
  latLip: number
  halfW: number
  onRoad: boolean
  fell: boolean
  /** It fell off the side of the road, not into the gap. */
  side: boolean
  /** Landed past the gap (or simply landed, with no gap). */
  across: boolean
}

/**
 * Drive one kart over one ramp. `from` is how many metres before the wedge it starts, `lat` its
 * lane, `speed` what it starts at, `gas` how hard it accelerates (negative: it brakes all the way).
 */
function attempt(race: Race, r: RampSpot, from: number, lat: number, speed: number, gas: number, turn = 0, spin = false): Try {
  const course = race.course
  const n = course.n
  const step = course.length / n
  const k = race.karts[0]
  put(course, k, r.idx0 - Math.round(from / step), lat, speed, turn)
  const t: Try = { launched: false, speed: 0, dist: 0, time: 0, peak: 0, lat: 0, latLip: 0, halfW: 0, onRoad: false, fell: false, side: false, across: false }
  let airT = 0
  for (let i = 0; i < 60 * 30; i++) {
    k.input.accel = gas > 0 ? gas : 0
    k.input.brake = gas < 0 ? 1 : 0
    k.input.steer = k.grounded && turn === 0 ? follow(course, k, lat) : 0
    stepRace(race)
    const fx = k.fx
    k.fx = 0
    if (fx & (FX.fall | FX.rescue)) {
      t.fell = true
      // Off the side of the road (a cliff edge beside the flight), not into the gap.
      t.side = !(course.flags[Math.max(0, k.idx)] & GAP)
      break
    }
    if (fx & FX.jump) {
      t.launched = true
      t.speed = k.speed
      t.latLip = k.lat
      if (spin) k.spinT = 60
    }
    if (t.launched) {
      if (!k.grounded) {
        airT++
        course.sample(k.x, k.z, k.idx, g)
        t.peak = Math.max(t.peak, k.y - g.y)
        continue
      }
      let ds = k.s - r.s
      if (ds < 0) ds += course.length
      t.dist = ds
      t.time = airT / 60
      t.lat = k.lat
      t.halfW = course.hw[k.idx]
      t.onRoad = Math.abs(k.lat) <= t.halfW - 0.6 && !(course.flags[k.idx] & GAP)
      t.across = ds >= (((r.land - r.idx1 + n) % n) - 1) * step
      break
    }
    // Rolled back off the wedge, or wandered off: nothing to report.
    let before = r.s - k.s
    if (before < -course.length / 2) before += course.length
    if (before < -20) break
  }
  return t
}

/** Each ramp of a track, tried out, with what is wrong with it. */
export function surveyRamps(def: TrackDef): RampReport[] {
  const course = buildTrackCourse(def)
  const n = course.n
  const step = course.length / n
  const reports: RampReport[] = []
  const races = [0, 1, 2].map((cls) => solo(def, course, cls))
  const frac = (i: number) => ((((i % n) + n) % n) / n).toFixed(3)
  const within = (i: number, from: number, len: number) => (i - from + 2 * n) % n <= len

  course.ramps.forEach((r, index) => {
    const errors: string[] = []
    const notes: string[] = []
    const flights: FlightReport[] = []
    let cleared = true
    const hw = course.hw[r.idx1]

    // The stretch that has to be clear: from the wedge to where the fastest kart, with a boost on, comes down.
    rampFlight(course, r, TUNING.topSpeed[2] * TUNING.shinePow, TUNING.topSpeed[2], flight)
    const far = Math.ceil(flight.dist / step) + 6
    const from = (r.idx0 - 3 + n) % n
    const zone = ((r.idx1 - from + n) % n) + far

    const narrow = r.lat0 > -hw + 0.5 || r.lat1 < hw - 0.5
    const mid = narrow ? (r.lat0 + r.lat1) / 2 : 0
    // The run at it starts where the road has straightened out, up to 80 m back: a kart arrives
    // at a ramp just after a bend the way it left the bend, not the way it would cut it flat out.
    let runIn = 6
    while (runIn < 80 && Math.abs(course.curv[(r.idx0 - Math.round(runIn / step) - 1 + 2 * n) % n]) < 1 / 160) runIn += step
    for (const cls of [0, 1, 2]) {
      const top = TUNING.topSpeed[cls]
      const t = attempt(races[cls], r, runIn, mid, top, 1)
      flights.push({ cls, launched: t.launched, speed: t.speed, dist: t.dist, time: t.time, peak: t.peak, lat: t.lat, halfW: t.halfW, drift: t.lat - t.latLip, onRoad: t.onRoad, fell: t.fell })
      const name = ['Basic', 'Deluxe', 'Mighty'][cls]
      if (!t.launched) {
        errors.push(`${name} Wash: the kart never left the lip (is there a crest or a wall just before the ramp?)`)
        cleared = false
        continue
      }
      if (t.fell || !t.across) {
        errors.push(r.gap > 0 ? `${name} Wash: the kart did not make it across` : `${name} Wash: the kart flew off the road and fell`)
        cleared = false
        continue
      }
      const off = t.lat - t.latLip
      if (Math.abs(off) > Math.max(1.5, t.halfW * 0.3)) errors.push(`${name} Wash: in the air a kart is carried ${Math.abs(off).toFixed(1)} m to the ${off > 0 ? 'left' : 'right'} across the road: the road bends too sharply here to fly straight`)
      else if (!t.onRoad) errors.push(`${name} Wash: the landing is off the road`)
      // The lanes either side, as CPU racers and people actually arrive.
      for (const side of [-0.55, 0.55]) {
        const lane = narrow ? mid + ((r.lat1 - r.lat0) / 2) * side : hw * side
        const s = attempt(races[cls], r, runIn, lane, top, 1)
        if (!s.launched) continue
        if (s.fell || !s.across) {
          errors.push(r.gap > 0 && !s.side ? `${name} Wash: a kart ${side > 0 ? 'left' : 'right'} of centre did not make it across` : `${name} Wash: a kart ${side > 0 ? 'left' : 'right'} of centre flew off the edge of the road and fell: there is a drop beside the flight`)
          if (r.gap > 0 && !s.side) cleared = false
        } else if (!s.onRoad) errors.push(`${name} Wash: a kart ${side > 0 ? 'left' : 'right'} of centre lands off the road (${Math.abs(s.lat).toFixed(1)} m out, road ${s.halfW.toFixed(1)} m)`)
      }
    }

    if (r.gap > 0) {
      // The promise: whoever reaches the lip going forward gets across. A crawl, the brakes on, a
      // standing start where a rescue sets a kart down, askew, spun in the air.
      const race = races[0]
      const runUp = TUNING.rampRunUp
      const tries: [string, Try][] = [
        ['at a crawl', attempt(race, r, -r.len + 2 * step, 0, 0, 0.12)],
        ['braking all the way up', attempt(race, r, Math.min(runIn, 30), 0, TUNING.topSpeed[0], -1)],
        ['from a standing start where a rescue sets it down', attempt(race, r, runUp, 0, 0, 1)],
        ['askew to the left', attempt(race, r, -r.len / 2, hw * 0.3, 12, 1, 0.9)],
        ['askew to the right', attempt(race, r, -r.len / 2, -hw * 0.3, 12, 1, -0.9)],
        ['spun out in the air', attempt(race, r, Math.min(runIn, 40), 0, TUNING.topSpeed[0], 1, 0, true)],
      ]
      for (const [how, t] of tries) {
        if (t.launched && !t.fell && t.across) continue
        // Braking up the ramp can stop a kart on it, and one askew can leave by its side: neither reached the lip.
        if (!t.launched && (how.startsWith('braking') || how.startsWith('askew'))) continue
        if (t.launched && t.side) {
          errors.push(`a kart ${how} clears the gap but falls off the side of the road: there is a drop beside the flight`)
          continue
        }
        errors.push(`a kart ${how} does not get across`)
        cleared = false
      }
      if (r.gap > 30) errors.push(`a ${r.gap} m gap is too long: keep gaps to 30 m`)
      const asked = TUNING.jumpAir0 + TUNING.jumpAirK * r.power
      if (r.air > asked + 0.04) notes.push(`the gap needs a bigger throw than power ${r.power}: it flies ${r.air.toFixed(2)} s, like power ${((r.air - TUNING.jumpAir0) / TUNING.jumpAirK).toFixed(1)}`)
    }

    // What may not be in the way.
    const wall0 = course.flags[from] & (WALL_L | WALL_R)
    // The ramp itself and its gap, with a little over.
    const body = ((r.land - from + n) % n) + 6
    let roof = false
    let bridge = false
    let wall = false
    let curv = 0
    for (let k = 0; k <= zone; k++) {
      const i = (from + k) % n
      const f = course.flags[i]
      if (f & ROOF) roof = true
      if (f & BRIDGE && k <= body) bridge = true
      if ((f & (WALL_L | WALL_R)) !== wall0) wall = true
      if (within(i, (r.idx0 - 8 + n) % n, ((r.idx1 - r.idx0 + n) % n) + 8)) curv = Math.max(curv, Math.abs(course.curv[i]))
    }
    if (roof) errors.push('a tunnel roof is over the ramp or its flight')
    if (bridge) errors.push('the ramp or its gap is on a bridge (a gap takes the place of a bridge)')
    if (wall) errors.push('a wall starts or stops beside the ramp or its flight: wall the whole stretch or none of it')
    if (curv > 1 / 60) notes.push(`the road is turning as it climbs the ramp (radius ${(1 / curv).toFixed(0)} m): karts leave the lip askew`)
    // The grid stands on the last 30 m before the line: it cannot stand on a wedge or over a gap.
    const grid = Math.round(30 / step)
    const solid = ((r.land - from + n) % n) + 1
    if (within((n - grid) % n, from, solid) || within(0, from, solid) || within(from, n - grid, grid)) errors.push('the start line and the grid are on the ramp or its gap')
    course.ramps.forEach((o, oi) => {
      if (oi === index) return
      const run = Math.round(TUNING.rampRunUp / step)
      if (within(o.idx0, (from - run + n) % n, zone + run) || within(o.idx1, (from - run + n) % n, zone + run)) errors.push(`ramp ${oi + 1} at ${frac(o.idx1)} is too close: leave ${TUNING.rampRunUp} m of run-up before a wedge and the whole flight after a lip`)
    })
    for (const h of course.hazards) {
      const reach = h.def.kind === 'dustdevil' ? Math.round(18 / step) : h.def.kind === 'gust' ? Math.round(((h.def.span ?? 0.05) * course.length) / step) : 2
      if (within(h.idx, (from - reach + n) % n, zone + (h.def.kind === 'gust' ? 0 : reach)) || (h.def.kind === 'gust' && within(from, h.idx, reach))) errors.push(`the ${h.def.kind} at ${frac(h.idx)} is on the ramp or under its flight`)
    }
    for (const p of course.pads) {
      const i = Math.round(p.s / step) % n
      if (course.flags[i] & GAP) errors.push(`the boost strip at ${frac(i)} is in the gap`)
      else if (within(i, r.idx1, Math.round(r.reach[0] / step)) && p.lat >= r.lat0 && p.lat <= r.lat1) notes.push(`the boost strip at ${frac(i)} is under the flight: nobody touches it`)
    }
    let lastRow = -1
    for (const b of course.boxes) {
      if (b.idx === lastRow || b.lift <= 0.05) continue
      const d = ((b.idx - r.idx1 + n) % n) * step
      if (d <= 0 || d >= r.reach[1]) continue
      lastRow = b.idx
      // How far over or under the row each class's kart passes.
      let worst = 0
      for (const f of flights) {
        if (!f.launched) continue
        worst = Math.max(worst, Math.abs(rampHeightAt(course, r, f.speed, TUNING.topSpeed[f.cls], d) - b.y))
      }
      if (worst > 2.4) errors.push(`the item row at ${frac(b.idx)} hangs out of reach of one class or another (${worst.toFixed(1)} m off its flight): move it nearer the lip`)
      else notes.push(`the item row at ${frac(b.idx)} hangs ${b.lift.toFixed(1)} m up in the flight`)
    }
    let steep = 0
    for (let k = 0; k <= zone; k++) steep = Math.max(steep, Math.abs(course.slope[(from + k) % n]))
    if (steep > 0.12) notes.push(`the road slopes ${(steep * 100).toFixed(0)}% under the jump: flights run long downhill and short uphill (see the figures)`)

    reports.push({ index, at: r.idx1 / n, spot: r, flies: (r.air - TUNING.jumpAir0) / TUNING.jumpAirK, flights, cleared, errors, notes })
  })
  return reports
}

/** One lap at full throttle down the middle of the road: where the hills throw a kart, and what they do to its speed. */
export function surveyHills(def: TrackDef, cls: number): HillReport {
  const course = buildTrackCourse(def)
  const n = course.n
  const race = solo(def, course, cls)
  const k = race.karts[0]
  put(course, k, 2, 0, 0)
  const rep: HillReport = { cls, crests: [], climb: { slope: 0, at: 0, speed: 0 }, drop: { slope: 0, at: 0, speed: 0 }, bounces: 0, lapTicks: 0 }
  let cur: CrestReport | null = null
  let s0 = 0
  let sinceLand = 99
  let steady = 0
  let ticks = 0
  // The first tick takes it over the line it was put down beyond.
  stepRace(race)
  const lap = k.lap
  for (; ticks < 60 * 60 * 4 && k.lap < lap + 1; ticks++) {
    k.input.accel = 1
    k.input.brake = 0
    k.input.steer = k.grounded ? follow(course, k, 0) : 0
    stepRace(race)
    const fx = k.fx
    k.fx = 0
    if (fx & FX.rescue) {
      cur = null
      continue
    }
    // Speeds count once it has been on the road, on its wheels and without a boost for two seconds.
    steady = k.grounded && k.rescueT === 0 && k.surface === 'road' && k.boostT === 0 && k.spinT === 0 ? steady + 1 : 0
    if (steady > 120) {
      const slope = course.slope[k.idx]
      if (slope > rep.climb.slope) rep.climb = { slope, at: k.idx / n, speed: k.speed }
      if (slope < rep.drop.slope) rep.drop = { slope, at: k.idx / n, speed: k.speed }
    }
    sinceLand++
    if (!k.grounded && k.rescueT === 0 && k.jump === 0) {
      if (!cur) {
        if (sinceLand < 5) rep.bounces++
        cur = { at: k.idx / n, dist: 0, time: 0, peak: 0 }
        s0 = k.s
      }
      course.sample(k.x, k.z, k.idx, g)
      cur.peak = Math.max(cur.peak, k.y - g.y)
      cur.time += 1 / 60
    } else if (cur) {
      let d = k.s - s0
      if (d < 0) d += course.length
      cur.dist = d
      if (cur.time > 0.1) rep.crests.push(cur)
      cur = null
      sinceLand = 0
    }
  }
  rep.lapTicks = ticks
  return rep
}
