// One kart's driving: throttle, steering, the hop and the drift, boosts, the ground under it,
// ramps and the flights off them. The race (race.ts) owns everything between karts: bumps,
// items, laps.
import { STATS, TUNING } from '../tuning'
import { DT, FX } from '../types'
import type { CharId, Controller, Kart, KartInput } from '../types'
import { GAP, newGroundSample, rampThrow } from './course'
import type { Course, RampSpot } from './course'
import { angleDiff, approach, clamp, lerp } from './mathx'

export function newInput(): KartInput {
  return { steer: 0, accel: 0, brake: 0, drift: false, item: false, back: false }
}

export function newKart(id: number, char: CharId, control: Controller, slot: number, name: string): Kart {
  return {
    id,
    char,
    control,
    slot,
    name,
    x: 0,
    y: 0,
    z: 0,
    vy: 0,
    yaw: 0,
    speed: 0,
    slip: 0,
    steer: 0,
    grounded: true,
    drift: 0,
    driftCharge: 0,
    driftLevel: 0,
    hopT: 0,
    jump: 0,
    jumpV: 0,
    trick: 0,
    rampOn: -1,
    slope: 0,
    boostT: 0,
    boostPow: 1,
    spinT: 0,
    safeT: 0,
    waxT: 0,
    mudT: 0,
    shield: false,
    draftT: 0,
    rescueT: 0,
    fallT: 0,
    stallT: 0,
    accelT: 0,
    safeIdx: 0,
    safeX: 0,
    safeZ: 0,
    item: null,
    itemN: 0,
    rouletteT: 0,
    rouletteItem: null,
    trailing: false,
    orbit: 0,
    itemHeld: false,
    driftHeld: false,
    surface: 'road',
    idx: -1,
    s: 0,
    lat: 0,
    lap: 0,
    maxLap: 0,
    gate: 3,
    progress: 0,
    rank: id + 1,
    finished: false,
    finishTick: 0,
    lapStart: 0,
    bestLap: 0,
    wrongT: 0,
    balloons: 0,
    out: false,
    hits: 0,
    fx: 0,
    ai: null,
    input: newInput(),
  }
}

const g = newGroundSample()
const spot = { x: 0, y: 0, z: 0, yaw: 0 }

function endJump(k: Kart): void {
  k.jump = 0
  k.jumpV = 0
  k.trick = 0
}

export function placeKart(course: Course, k: Kart, x: number, z: number, yaw: number): void {
  k.x = x
  k.z = z
  k.yaw = yaw
  k.speed = 0
  k.slip = 0
  k.vy = 0
  k.steer = 0
  k.drift = 0
  k.driftCharge = 0
  k.driftLevel = 0
  k.hopT = 0
  k.fallT = 0
  k.rampOn = -1
  k.slope = 0
  endJump(k)
  k.grounded = true
  course.sample(x, z, -1, g)
  k.y = g.y
  k.idx = g.idx
  k.safeIdx = g.idx
  k.safeX = x
  k.safeZ = z
  k.s = g.s
  k.lat = g.lat
  k.surface = g.surface
}

export function boostKart(k: Kart, ticks: number, pow: number): void {
  if (k.boostT <= 0 || pow >= k.boostPow) k.boostPow = pow
  if (ticks > k.boostT) k.boostT = ticks
  k.fx |= FX.boost
}

/** Spin a kart out. The caller has already checked shields, wax and safety. */
export function spinKart(k: Kart, ticks: number = TUNING.spinT): void {
  k.spinT = ticks
  k.drift = 0
  k.driftCharge = 0
  k.driftLevel = 0
  k.boostT = 0
  k.draftT = 0
  k.fx |= FX.spin
}

/**
 * The sample a rescue sets a kart down at, given the last one it stood on the road at: a little
 * back from there, but never on a ramp or in its gap. Short of a gap it goes back far enough for
 * a run at the ramp; if it had already crossed, it goes down on the far side.
 */
export function rescueSpot(course: Course, safeIdx: number): number {
  const n = course.n
  const step = course.length / n
  const base = (safeIdx - 3 + n) % n
  for (const r of course.ramps) {
    if (r.gap > 0) {
      const start = (r.idx0 - Math.round(TUNING.rampRunUp / step) + 2 * n) % n
      const land = (r.land - start + n) % n
      if ((base - start + n) % n >= land + 4) continue
      const was = (safeIdx - start + n) % n
      return was >= land && was < land + 12 ? (r.land + 3) % n : start
    }
    // No gap: anywhere will do but the wedge itself.
    const from = (r.idx0 - 4 + n) % n
    if ((base - from + n) % n <= ((r.idx1 - from + n) % n) + 1) return from
  }
  return base
}

/** Lift a kart off wherever it is and set it down on the road. */
export function rescueKart(course: Course, k: Kart): void {
  if (course.kind === 'track') {
    const idx = rescueSpot(course, k.safeIdx)
    course.at(idx, 0, spot)
    k.idx = idx
  } else {
    spot.x = k.safeX
    spot.z = k.safeZ
    spot.y = 0
    spot.yaw = Math.atan2(-k.safeX, -k.safeZ)
  }
  k.x = spot.x
  k.z = spot.z
  k.yaw = spot.yaw
  k.y = spot.y + 7
  k.vy = 0
  k.speed = 0
  k.slip = 0
  k.drift = 0
  k.driftCharge = 0
  k.driftLevel = 0
  k.boostT = 0
  k.spinT = 0
  k.hopT = 0
  k.fallT = 0
  k.rampOn = -1
  k.slope = 0
  endJump(k)
  k.grounded = false
  k.rescueT = TUNING.rescueT
  k.fx |= FX.rescue
}

export interface KartEnv {
  course: Course
  /** The class's top speed. */
  top: number
  /** False until GO: karts hold still. */
  live: boolean
  /** A multiplier on this kart's top speed: a CPU's pace and rubber band, and the pull on whoever leads (people too). */
  pace: number
}

/** The lip of a ramp throws the kart into the air. Over a gap it throws every kart far enough, however it arrived. */
function launch(env: KartEnv, k: Kart, r: RampSpot): void {
  const course = env.course
  if (r.gap > 0) {
    if (k.speed < r.vMin) k.speed = r.vMin
    k.jumpV = r.vMin
    k.slip *= 0.3
    const along = Math.atan2(course.tx[r.idx1], course.tz[r.idx1])
    k.yaw = along + clamp(angleDiff(along, k.yaw), -TUNING.gapYaw, TUNING.gapYaw)
  } else if (k.speed < 1) {
    // Rolled off the end of a plain ramp: it just drops.
    return
  }
  // Its speed along the road is what the road's own slope lifts or drops it by.
  const fwd = k.speed * (Math.sin(k.yaw) * course.tx[r.idx1] + Math.cos(k.yaw) * course.tz[r.idx1])
  k.vy = Math.max(k.vy, rampThrow(course, r, Math.max(0, fwd), env.top))
  if (k.y < r.lipY) k.y = r.lipY
  k.grounded = false
  k.hopT = 0
  k.jump = 1
  if (k.drift !== 0) {
    // A drift carried up the ramp pays out as if let go at the lip.
    if (k.driftLevel > 0 && k.spinT === 0) {
      boostKart(k, TUNING.miniBoostT[k.driftLevel], TUNING.miniBoostPow)
      k.fx |= FX.miniBoost
    }
    k.drift = 0
    k.driftCharge = 0
    k.driftLevel = 0
  }
  if (k.spinT === 0) boostKart(k, TUNING.jumpBoostT, TUNING.jumpBoostPow)
  k.fx |= FX.jump
}

/** Advance one kart by a tick from its `input`. */
export function stepKart(env: KartEnv, k: Kart): void {
  const course = env.course
  const st = STATS[k.char]

  if (k.rescueT > 0) {
    k.rescueT--
    course.sample(k.x, k.z, k.idx, g)
    // Lowered the last stretch of the way; let go a little above the road.
    const want = g.y + 0.4 + 6.6 * (k.rescueT / TUNING.rescueT)
    k.y = want
    k.surface = g.surface
    k.idx = g.idx
    k.s = g.s
    k.lat = g.lat
    if (k.rescueT === 0) {
      k.grounded = false
      k.vy = 0
      k.safeT = Math.max(k.safeT, 90)
    }
    return
  }

  if (k.boostT > 0) k.boostT--
  if (k.stallT > 0) k.stallT--

  const inp = k.input
  let accel = clamp(inp.accel, 0, 1)
  let brake = clamp(inp.brake, 0, 1)
  let steerIn = clamp(inp.steer, -1, 1)
  let wantDrift = inp.drift
  k.accelT = accel > 0.5 ? k.accelT + 1 : 0
  if (!env.live) {
    accel = 0
    brake = 1
    steerIn = 0
    wantDrift = false
  }
  if (k.spinT > 0) {
    k.spinT--
    accel = 0
    brake = 0
    steerIn = 0
    wantDrift = false
    k.speed *= TUNING.spinDrag
    k.slip *= 0.9
  }
  if (k.stallT > 0) accel = 0

  k.steer = approach(k.steer, steerIn, TUNING.steerRate * DT)

  const flying = k.jump > 0
  if (flying) {
    k.jump++
    if (k.jumpV > 0) {
      // Over a gap: whatever hits it, it keeps the speed and the heading that carry it across.
      if (k.speed < k.jumpV) k.speed = k.jumpV
      k.slip *= 0.9
      if (k.idx >= 0) {
        // Its nose comes round to the road's line, so it comes down on the road and not beside it.
        const along = Math.atan2(course.tx[k.idx], course.tz[k.idx])
        k.yaw = along + clamp(angleDiff(along, k.yaw), -TUNING.gapYaw, TUNING.gapYaw) * 0.96
      }
    }
  }
  if (k.trick > 0) k.trick++

  const surf = k.surface
  const boosting = k.boostT > 0
  const wax = k.waxT > 0
  let top = env.top * st.top * env.pace
  // Hills: a little slower up, a little quicker down.
  if (k.grounded && k.slope !== 0) top *= 1 - clamp(k.slope, -TUNING.hillMax, TUNING.hillMax) * TUNING.hillTop
  let surfMul = 1
  let grip = TUNING.grip
  let turnMul = 1
  if (surf === 'shoulder') surfMul = TUNING.shoulderMul
  else if (surf === 'offroad') surfMul = TUNING.roughMul + st.rough
  else if (surf === 'mud') surfMul = TUNING.mudPatchMul
  else if (surf === 'ice') {
    grip *= TUNING.iceGrip
    turnMul = TUNING.iceTurn
  } else if (surf === 'oil') {
    grip *= TUNING.oilGrip
    turnMul = 0.5
  }
  if (boosting || wax) surfMul = Math.max(surfMul, 1)
  if (k.mudT > 0 && !wax) top *= TUNING.mudMul
  let vmax = top * surfMul
  if (wax) vmax *= TUNING.waxPow
  if (boosting) vmax = Math.max(vmax, top * k.boostPow)

  // Throttle, brake, coasting.
  const before = k.speed
  if (accel > 0 && k.speed < vmax) {
    const a = Math.max(TUNING.accelMin, (vmax - k.speed) * TUNING.accelK) * st.accel * accel * (boosting ? 3 : 1)
    k.speed = Math.min(vmax, k.speed + a * DT)
  }
  if (k.speed > vmax) {
    const drag = surf === 'offroad' && !boosting ? TUNING.roughDrag : TUNING.overDrag
    k.speed = Math.max(vmax, k.speed - Math.max((k.speed - vmax) * drag, 3) * DT)
  }
  if (brake > 0 && env.live) {
    if (k.speed > 0.4) k.speed = Math.max(0, k.speed - TUNING.brake * brake * DT)
    else if (accel === 0) k.speed = Math.max(-TUNING.reverseTop, k.speed - 12 * DT)
  } else if (accel === 0) {
    k.speed = approach(k.speed, 0, (env.live ? TUNING.coast : 40) * DT)
  }
  // In a ramp's flight there are no brakes and nothing to drag on: the kart keeps what it left the lip with.
  if (flying && k.speed < before) k.speed = before

  // The hop, and the drift it can start. On a ramp the same button calls a trick instead.
  const pressDrift = wantDrift && !k.driftHeld
  k.driftHeld = wantDrift
  if (pressDrift && k.spinT === 0) {
    if (k.rampOn >= 0 || (flying && k.jump <= TUNING.trickWindowT + 1)) {
      if (k.trick === 0) {
        k.trick = 1
        k.fx |= FX.trick
      }
    } else if (k.grounded && k.hopT === 0 && k.drift === 0) {
      // On top of the road's own rise or fall, so a hop is the same hop on a hill.
      k.vy += TUNING.hopSpeed
      k.grounded = false
      k.hopT = 1
      k.fx |= FX.hop
    }
  }
  if (k.drift !== 0) {
    if (!wantDrift || k.speed < TUNING.driftMinSpeed * 0.75 || k.spinT > 0) {
      if (k.driftLevel > 0 && !wantDrift && k.spinT === 0) {
        boostKart(k, TUNING.miniBoostT[k.driftLevel], TUNING.miniBoostPow)
        k.fx |= FX.miniBoost
      }
      k.drift = 0
      k.driftCharge = 0
      k.driftLevel = 0
    } else if (k.grounded) {
      const into = k.steer * k.drift
      k.driftCharge += TUNING.driftChargeBase + Math.max(0, into) * TUNING.driftChargeIn
      const level = k.driftCharge >= TUNING.driftLevel2 ? 2 : k.driftCharge >= TUNING.driftLevel1 ? 1 : 0
      if (level > k.driftLevel) {
        k.driftLevel = level
        k.fx |= FX.sparkUp
      }
    }
  }

  // Turning.
  const sp = Math.abs(k.speed)
  let yawRate: number
  if (k.drift !== 0) {
    const into = k.steer * k.drift
    const r = into >= 0 ? lerp(TUNING.driftTurnMid, TUNING.driftTurnIn, into) : lerp(TUNING.driftTurnMid, TUNING.driftTurnOut, -into)
    yawRate = k.drift * r * st.turn * turnMul
  } else {
    const fade = clamp(sp / TUNING.turnFadeSpeed, 0, 1)
    const hi = 1 - TUNING.turnHighSpeedLoss * clamp(sp / env.top, 0, 1)
    yawRate = k.steer * TUNING.turn * st.turn * fade * hi * turnMul * (k.speed < 0 ? -1 : 1)
    if (flying) {
      // Little steering in a flight, but the kart leans with a gentle bend in the road under it,
      // so a ramp on a curve still sets it down in its lane.
      yawRate *= TUNING.jumpSteer
      if (k.idx >= 0) yawRate += clamp(course.curv[k.idx] * k.speed, -TUNING.jumpLean, TUNING.jumpLean)
    } else if (!k.grounded) yawRate *= 0.55
  }
  if (k.spinT > 0) yawRate = 0
  k.yaw += yawRate * DT

  // Sliding: a drift holds the kart out wide; otherwise turning throws it outward and grip pulls it back.
  if (k.drift !== 0) {
    k.slip = lerp(k.slip, -k.drift * sp * TUNING.driftSlide, 0.1)
  } else {
    // On ice and oil the nose turns and the kart keeps going where it was going.
    k.slip -= yawRate * sp * TUNING.slideGain * (surf === 'ice' ? TUNING.iceSlide : surf === 'oil' ? TUNING.oilSlide : 1) * DT
    k.slip *= Math.max(0, 1 - grip * DT)
  }

  const fx = Math.sin(k.yaw)
  const fz = Math.cos(k.yaw)
  const x0 = k.x
  const z0 = k.z
  const lat0 = k.lat
  k.x += (fx * k.speed + fz * k.slip) * DT
  k.z += (fz * k.speed - fx * k.slip) * DT

  course.sample(k.x, k.z, k.idx, g)
  k.idx = g.idx
  k.lat = g.lat
  k.s = g.s
  const hit = course.constrain(k)
  if (hit > 0) {
    course.sample(k.x, k.z, k.idx, g)
    k.idx = g.idx
    k.lat = g.lat
    k.s = g.s
    if (hit > 4) {
      k.fx |= FX.wall
      if (hit > 9 && k.drift !== 0) {
        k.drift = 0
        k.driftCharge = 0
        k.driftLevel = 0
      }
    }
  }
  // Ground that stands up in front of the kart is a wall: the side of a ramp, or its lip from the
  // wrong side. Not the ramp before a gap: that one gathers in a kart that comes at its side,
  // rather than turn it away into the gap.
  const ramps = course.ramps
  if (!g.hole && g.y - k.y > (k.grounded ? TUNING.stepUp : TUNING.stepUp + 0.3) && k.fallT === 0 && !(g.ramp >= 0 && ramps[g.ramp].gap > 0)) {
    const r = g.ramp >= 0 ? ramps[g.ramp] : null
    const vx = fx * k.speed + fz * k.slip
    const vz = fz * k.speed - fx * k.slip
    if (r && (lat0 < r.lat0 || lat0 > r.lat1)) {
      // The side of a wedge: the kart slides along it, like along any wall.
      const away = lat0 < r.lat0 ? -1 : 1
      const al = vx * g.tx + vz * g.tz
      const into = -(vx * g.tz - vz * g.tx) * away
      k.x = x0 + g.tx * al * DT
      k.z = z0 + g.tz * al * DT
      // The road's left is (tz, -tx): what is left is the speed along the road and a nudge off the wedge.
      const nx = g.tx * al + g.tz * away * 1.2
      const nz = g.tz * al - g.tx * away * 1.2
      k.speed = nx * fx + nz * fz
      k.slip = nx * fz - nz * fx
      if (into > 4) {
        k.fx |= FX.wall
        k.speed *= TUNING.wallSpeedKeep
      }
      const want = Math.atan2(g.tx * (al >= 0 ? 1 : -1), g.tz * (al >= 0 ? 1 : -1))
      k.yaw += angleDiff(k.yaw, want) * Math.min(0.5, Math.max(0, into) * 0.05)
    } else {
      k.x = x0
      k.z = z0
      if (Math.abs(k.speed) > 5) k.fx |= FX.wall
      k.speed *= -0.3
      k.slip *= -0.3
    }
    course.sample(k.x, k.z, k.idx, g)
    k.idx = g.idx
    k.lat = g.lat
    k.s = g.s
  }
  // A kart falling into a gap or off an edge stays down there: the ground it fell from is a wall
  // to it now, so it drops out of sight rather than gliding on under the road.
  if (k.fallT > 0 && !g.hole && k.y < g.y - 1) {
    k.x = x0
    k.z = z0
    k.speed = 0
    k.slip = 0
    course.sample(k.x, k.z, k.idx, g)
    k.idx = g.idx
    k.lat = g.lat
    k.s = g.s
  }
  k.surface = g.surface

  // Off the lip of the ramp it was on a tick ago.
  if (k.rampOn >= 0 && g.ramp !== k.rampOn && !flying) {
    const r = ramps[k.rampOn]
    let ds = g.s - r.s
    if (ds < -course.length / 2) ds += course.length
    if (ds >= 0 && ds < 16) launch(env, k, r)
  }

  // Up and down: follow the ground, leave it over a crest or a hop, fall where it is gone.
  const wedge = g.ramp >= 0 ? ramps[g.ramp].height / ramps[g.ramp].len : 0
  const along = fx * g.tx + fz * g.tz
  // How fast the ground itself rises or falls under a kart moving over it here (its slide counts too).
  const rate = clamp((g.slope + wedge) * (along * k.speed + (fz * g.tx - fx * g.tz) * k.slip), -30, 14)
  if (k.jump === 1) {
    // Just thrown: this tick it only leaves the lip.
  } else if (k.grounded) {
    if (g.hole) {
      k.grounded = false
      if (k.vy > 0) k.vy = 0
    } else {
      const implied = (g.y - k.y) / DT
      const vy = k.vy - TUNING.jumpGravity * DT
      if (k.y + vy * DT > g.y + TUNING.airGap) {
        // The road fell away faster than a falling kart: it is flying.
        k.grounded = false
        k.vy = vy
        k.y += vy * DT
      } else {
        // Remembered as the launch speed if the road drops away next tick; capped so a bump is not
        // a rocket. Ground that steps up under the kart (the low side of a wedge, mounted from
        // beside it) lifts it without throwing it: only a slope it drives up gives it speed upward.
        const up = clamp(implied, -30, 14)
        k.vy = up > rate + 3 ? rate : up
        k.y = g.y
      }
    }
  } else {
    k.vy -= (k.hopT > 0 ? TUNING.gravity : TUNING.jumpGravity) * DT
    k.y += k.vy * DT
    if (g.hole) {
      // A ramp's flight cannot end in its own gap: at the worst the kart skims the far edge.
      if (k.jumpV > 0 && k.idx >= 0 && course.flags[k.idx] & GAP && k.y < g.y + 0.15) {
        k.y = g.y + 0.15
        if (k.vy < 0) k.vy = 0
      }
    } else if (k.y <= g.y && k.fallT === 0) {
      // It comes down at the speed the ground itself is moving under it, so a landing on a slope sticks.
      const flew = k.jump > 0
      if (k.vy - rate < -7 || flew) k.fx |= FX.land
      if (flew && k.trick > 0 && k.spinT === 0) {
        boostKart(k, TUNING.trickBoostT, TUNING.trickBoostPow)
        k.fx |= FX.miniBoost
      }
      endJump(k)
      k.y = g.y
      k.vy = rate
      k.grounded = true
      // Out of a hop, or out of a ramp's flight with the button still held: steering, it lands in a drift.
      if (k.hopT > 0 || flew) {
        k.hopT = 0
        if (wantDrift && Math.abs(k.steer) > 0.2 && k.speed > TUNING.driftMinSpeed && k.spinT === 0 && surf !== 'offroad') {
          k.drift = k.steer > 0 ? 1 : -1
          k.driftCharge = 0
          k.driftLevel = 0
          k.fx |= FX.driftStart
        }
      }
    }
  }
  k.slope = k.grounded ? g.slope * along : 0
  k.rampOn = g.ramp >= 0 && k.jump === 0 && k.y <= g.y + 1.2 ? g.ramp : -1
  if (k.trick > 0 && k.rampOn < 0 && k.jump === 0) k.trick = 0

  // Falling: below the level of the road where there is none. From there the only way back is a rescue.
  if (!k.grounded && (k.fallT > 0 || (g.hole && k.y < g.y - 1))) {
    k.fallT++
    if (k.fallT === 1) k.fx |= FX.fall
    if (k.y < g.y - 9 || k.fallT > TUNING.fallT + 40) rescueKart(course, k)
  } else {
    k.fallT = 0
    if (k.grounded && (g.surface === 'road' || g.surface === 'boost')) {
      k.safeIdx = g.idx
      k.safeX = k.x
      k.safeZ = k.z
    }
  }

  // Boost strips.
  if (k.grounded && course.pads.length) {
    for (const p of course.pads) {
      let ds = Math.abs(k.s - p.s)
      if (ds > course.length / 2) ds = course.length - ds
      if (ds < p.halfLen && Math.abs(k.lat - p.lat) < p.halfWid) {
        if (k.boostT < TUNING.padT - 12) boostKart(k, TUNING.padT, TUNING.padPow)
        else k.boostT = TUNING.padT
      }
    }
  }
}

/** A remote kart on the host: no driving, but the course still needs to know where it is. */
export function locateKart(course: Course, k: Kart): void {
  course.sample(k.x, k.z, k.idx, g)
  k.idx = g.idx
  k.lat = g.lat
  k.s = g.s
  k.surface = g.surface
}
