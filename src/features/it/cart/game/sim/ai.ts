// The CPU racers. They drive with the same inputs a person has: steer for a point down the
// road, lift for the corners the speed plan marks, dodge what they notice, and use items
// with a little sense. In a battle they hunt for boxes, then for each other.
import type { AiState, Kart } from '../types'
import { arenaClear, SAMPLE_STEP } from './course'
import { hash2, angleDiff, clamp } from './mathx'
import type { Rng } from './mathx'
import { TUNING } from '../tuning'
import { applyEffect } from './race'
import type { Race } from './race'

const tmp = { x: 0, y: 0, z: 0, yaw: 0 }

export function newAi(rng: Rng, pace: number): AiState {
  return {
    lane: rng.range(-0.5, 0.5),
    laneT: 60 + rng.int(200),
    skill: clamp((pace - 0.88) / 0.14, 0, 1),
    itemT: 0,
    itemAge: 0,
    holdT: 0,
    tries: 0,
    stuckT: 0,
    reverseT: 0,
    revSteer: 0,
    target: -1,
    goalX: 0,
    goalZ: 0,
    goalT: 0,
    pace,
  }
}

export function stepAi(race: Race, k: Kart): void {
  const inp = k.input
  inp.drift = false
  inp.item = false
  inp.back = false
  if (race.course.kind === 'arena') stepBattle(race, k)
  else stepTrack(race, k)
}

/** Shared: back out when wedged against something; ask for a lift after three tries. */
function unstick(race: Race, k: Kart): boolean {
  const ai = k.ai!
  const inp = k.input
  if (ai.reverseT > 0) {
    ai.reverseT--
    inp.accel = 0
    inp.brake = 1
    inp.steer = ai.revSteer || (ai.lane > 0 ? -1 : 1)
    return true
  }
  const idle = Math.abs(k.speed) < 2.5 && k.spinT === 0 && k.rescueT === 0 && k.stallT === 0
  ai.stuckT = idle ? ai.stuckT + 1 : Math.max(0, ai.stuckT - 3)
  // Half its top speed, not a fixed figure: in mud on the slowest class a kart never reaches 12 m/s.
  if (ai.stuckT === 0 && k.speed > race.top * 0.5) ai.tries = 0
  if (ai.stuckT > 75) {
    ai.stuckT = 0
    if (++ai.tries >= 3) {
      ai.tries = 0
      applyEffect(race, k, { t: 'rescue' })
    } else {
      ai.reverseT = 48
      // In an arena, back out with the wheel the other way from where it was trying to go, so it
      // comes away pointing there. Backing out on the same lock brought it round to the same spot.
      ai.revSteer = race.course.kind === 'arena' && inp.steer !== 0 ? (inp.steer > 0 ? -1 : 1) : 0
    }
    return true
  }
  return false
}

function stepTrack(race: Race, k: Kart): void {
  const ai = k.ai!
  const inp = k.input
  const course = race.course
  const n = course.n
  if (unstick(race, k)) return

  if (--ai.laneT <= 0) {
    ai.lane = race.rng.range(-0.6, 0.6)
    ai.laneT = 120 + race.rng.int(260)
  }
  const sp = Math.max(0, k.speed)
  const lookM = 7 + sp * 0.5
  const idx = Math.max(0, k.idx)
  const hw = course.hw[idx]
  // Hug the inside of whatever bend is coming.
  const bend = course.curv[(idx + Math.round((lookM * 1.5) / SAMPLE_STEP)) % n]
  let lane = ai.lane * 0.45 + clamp(bend * 20, -0.62, 0.62)

  // Things on the road ahead that it has noticed.
  for (const e of race.entities) {
    if (e.kind === 'box' || e.dead || e.idx < 0) continue
    if (e.kind === 'hazard' && !e.c) continue
    if ((e.kind === 'suds' || e.kind === 'seeker') && e.owner === k.id) continue
    const ahead = ((e.idx - idx + n) % n) * SAMPLE_STEP
    if (ahead < 1 || ahead > 26) continue
    if (hash2(e.id, k.id) > 0.5 + ai.skill * 0.45) continue
    const eLat = (e.x - course.px[e.idx]) * course.tz[e.idx] - (e.z - course.pz[e.idx]) * course.tx[e.idx]
    const mine = lane * hw
    if (Math.abs(eLat - mine) > 2.6) continue
    let to = eLat + (mine >= eLat ? 3 : -3)
    if (Math.abs(to) > hw * 0.85) to = eLat + (mine >= eLat ? -3 : 3)
    lane = to / hw
  }
  // A slower kart right ahead: pull out to pass.
  for (const o of race.karts) {
    if (o === k || o.out) continue
    const ahead = ((o.idx - idx + n) % n) * SAMPLE_STEP
    if (ahead < 1.5 || ahead > 11 || o.speed > k.speed - 0.5) continue
    const mine = lane * hw
    if (Math.abs(o.lat - mine) > 2.3) continue
    let to = o.lat + (mine >= o.lat ? 2.8 : -2.8)
    if (Math.abs(to) > hw * 0.85) to = o.lat + (mine >= o.lat ? -2.8 : 2.8)
    lane = to / hw
  }

  // A ramp ahead. One right across the road is simply taken, square on and well inside its
  // edges. A narrow one is a choice made a good way out and kept to: line up with its middle, or
  // pass well clear of its side.
  let edge = 0.84
  for (let ri = 0; ri < course.ramps.length; ri++) {
    const r = course.ramps[ri]
    const to = ((r.idx1 - idx + n) % n) * SAMPLE_STEP
    if (to > 60 + r.len && k.rampOn !== ri) continue
    const mid = (r.lat0 + r.lat1) / 2
    const half = (r.lat1 - r.lat0) / 2
    if (half >= hw - 0.5) {
      edge = 0.66
    } else {
      const roomL = hw - r.lat1
      const roomR = r.lat0 + hw
      const takes = hash2(k.id * 7 + ri, k.lap + 11) < 0.3 + ai.skill * 0.6 || Math.max(roomL, roomR) < 3.4 || k.rampOn === ri
      if (takes) lane = (mid + clamp(lane * hw - mid, -half * 0.5, half * 0.5)) / hw
      else if (Math.abs(lane * hw - mid) < half + 1.9) lane = (roomL > roomR || (roomL === roomR && lane >= mid / hw) ? r.lat1 + 1.9 : r.lat0 - 1.9) / hw
    }
    // The hop button at the lip is a trick. The better the racer, the more often it remembers.
    if (k.rampOn === ri && k.trick === 0 && to < 1 + sp * 0.07 && hash2(k.id * 13 + ri, k.lap + 5) < 0.15 + ai.skill * 0.75) inp.drift = true
  }

  course.at(idx + lookM / SAMPLE_STEP, clamp(lane, -edge, edge) * hw, tmp)
  const d = angleDiff(k.yaw, Math.atan2(tmp.x - k.x, tmp.z - k.z))
  inp.steer = clamp(d * 2.8, -1, 1)

  const plan = race.plan[(idx + Math.round((sp * 0.32) / SAMPLE_STEP)) % n] * (0.95 + ai.skill * 0.07)
  if (sp > plan + 6) {
    inp.accel = 0
    inp.brake = 1
  } else if (sp > plan + 1.5) {
    inp.accel = 0
    inp.brake = 0.2
  } else {
    inp.accel = 1
    inp.brake = 0
  }
  if (Math.abs(d) > 1.25 && sp > 10) {
    inp.accel = 0
    inp.brake = 0.7
  }
  if (k.control === 'cpu') itemTrack(race, k, Math.abs(bend))
}

/** Is there a kart within `reach` metres dead ahead (dir 1) or dead astern (dir -1)? */
function kartInLine(race: Race, k: Kart, dir: number, reach: number, width: number): boolean {
  const fx = Math.sin(k.yaw) * dir
  const fz = Math.cos(k.yaw) * dir
  for (const o of race.karts) {
    if (o === k || o.out || o.finished) continue
    const dx = o.x - k.x
    const dz = o.z - k.z
    const along = dx * fx + dz * fz
    if (along < 2 || along > reach) continue
    if (Math.abs(dx * fz - dz * fx) < width + along * 0.04) return true
  }
  return false
}

function itemTrack(race: Race, k: Kart, bend: number): void {
  const ai = k.ai!
  const inp = k.input
  if (k.trailing) {
    // Keep the slick out behind as cover until someone is on our tail, or a while has passed.
    ai.holdT--
    inp.item = ai.holdT > 0 && !kartInLine(race, k, -1, 9, 1.6)
    return
  }
  if (!k.item || k.rouletteT > 0) {
    ai.itemAge = 0
    ai.itemT = 0
    return
  }
  ai.itemAge++
  if (ai.itemT === 0) ai.itemT = 30 + race.rng.int(150)
  if (ai.itemAge < ai.itemT) return
  // Looked at every third of a second from then on; forced after eight seconds.
  if (ai.itemAge % 20 !== 0) return
  const forced = ai.itemAge > ai.itemT + 480
  let use = false
  switch (k.item) {
    case 'shine':
    case 'shine3':
      use = (bend < 0.012 && k.boostT === 0 && k.surface !== 'offroad') || forced
      break
    case 'slick':
      use = true
      ai.holdT = 50 + race.rng.int(200)
      break
    case 'suds':
      if (kartInLine(race, k, 1, 32, 1.2)) use = true
      else if (kartInLine(race, k, -1, 14, 1.4)) {
        use = true
        inp.back = true
      } else use = forced
      break
    case 'suds3':
      if (k.itemN > 0) use = true
      else if (kartInLine(race, k, 1, 32, 1.2)) use = true
      else if (kartInLine(race, k, -1, 14, 1.4)) {
        use = true
        inp.back = true
      } else use = forced
      break
    case 'seeker':
      use = k.rank > 1 || forced
      break
    case 'mud':
      use = k.rank > 1 || forced
      break
    case 'wax':
    case 'bubble':
      use = true
      break
  }
  if (use) {
    inp.item = true
    if (k.item !== 'suds3' && k.item !== 'shine3') {
      ai.itemAge = 0
      ai.itemT = 0
    } else {
      // Spread a triple out.
      ai.itemT = ai.itemAge + 30 + race.rng.int(60)
    }
  }
}

function stepBattle(race: Race, k: Kart): void {
  const ai = k.ai!
  const inp = k.input
  const def = race.course.arena!
  if (unstick(race, k)) return
  // A kart touching a block stands inside that block's usual margin, where every line from it
  // reads as blocked: lines that start at the kart are checked with a little less than its own radius.
  const pad = TUNING.kartRadius - 0.1

  const armed = !!k.item && k.rouletteT === 0
  ai.goalT--
  const gx = ai.goalX - k.x
  const gz = ai.goalZ - k.z
  if (ai.goalT <= 0 || gx * gx + gz * gz < 9) {
    ai.goalT = 50 + race.rng.int(70)
    ai.target = -1
    if (armed || k.waxT > 0 || k.orbit > 0) {
      let bestD = Infinity
      for (const o of race.karts) {
        if (o === k || o.out) continue
        const d = Math.hypot(o.x - k.x, o.z - k.z) * (arenaClear(def, k.x, k.z, o.x, o.z, pad) ? 1 : 2)
        if (d < bestD) {
          bestD = d
          ai.target = o.id
        }
      }
    }
    if (ai.target < 0) {
      // A box that is there, the nearer the better, with some whim.
      let bestD = Infinity
      for (const e of race.entities) {
        if (e.kind !== 'box' || e.a > 0) continue
        const d = Math.hypot(e.x - k.x, e.z - k.z) * (0.7 + race.rng.next() * 0.6)
        if (d < bestD && d > 3) {
          bestD = d
          ai.goalX = e.x
          ai.goalZ = e.z
        }
      }
    }
  }
  const target = ai.target >= 0 ? race.karts[ai.target] : null
  if (target && !target.out) {
    ai.goalX = target.x
    ai.goalZ = target.z
  }

  // Steer for the goal, or for the best corner to go round if something is in the way.
  let ax = ai.goalX
  let az = ai.goalZ
  if (!arenaClear(def, k.x, k.z, ax, az, pad)) {
    let best = Infinity
    for (const b of def.blocks) {
      for (let c = 0; c < 4; c++) {
        const wx = b.x + (c & 1 ? 1 : -1) * (b.w / 2 + 3.2)
        const wz = b.z + (c & 2 ? 1 : -1) * (b.d / 2 + 3.2)
        if (Math.abs(wx) > def.halfW - 2 || Math.abs(wz) > def.halfD - 2) continue
        if (!arenaClear(def, k.x, k.z, wx, wz, pad)) continue
        const cost = Math.hypot(wx - k.x, wz - k.z) + Math.hypot(ai.goalX - wx, ai.goalZ - wz) * 1.2
        if (cost < best) {
          best = cost
          ax = wx
          az = wz
        }
      }
    }
  }
  // A slick right in front: swerve.
  const fx = Math.sin(k.yaw)
  const fz = Math.cos(k.yaw)
  let swerve = 0
  for (const e of race.entities) {
    if (e.kind !== 'slick') continue
    const dx = e.x - k.x
    const dz = e.z - k.z
    const along = dx * fx + dz * fz
    const side = dx * fz - dz * fx
    if (along > 1 && along < 9 && Math.abs(side) < 2) swerve = side > 0 ? -0.9 : 0.9
  }
  const d = angleDiff(k.yaw, Math.atan2(ax - k.x, az - k.z))
  inp.steer = clamp(d * 2.6 + swerve, -1, 1)
  inp.accel = 1
  inp.brake = 0
  if (Math.abs(d) > 1.1 && k.speed > 9) {
    inp.accel = 0
    inp.brake = 0.5
  }
  // Close to where it is going and pointing well off it: slow right down and turn, or it circles
  // the spot at its turning circle until it hits something.
  if (Math.hypot(ax - k.x, az - k.z) < 13 && Math.abs(d) > 0.6 && k.speed > 4.5) {
    inp.accel = 0
    inp.brake = 0.6
  }

  if (k.trailing) {
    ai.holdT--
    inp.item = ai.holdT > 0 && !kartInLine(race, k, -1, 8, 1.8)
    return
  }
  if (!armed) {
    ai.itemAge = 0
    return
  }
  ai.itemAge++
  if (ai.itemAge < 25 || ai.itemAge % 10 !== 0) return
  const clear = !!target && arenaClear(def, k.x, k.z, target.x, target.z, 0.4)
  switch (k.item) {
    case 'suds':
      if (kartInLine(race, k, 1, 30, 1.1) && clear) inp.item = true
      else if (kartInLine(race, k, -1, 12, 1.3)) {
        inp.item = true
        inp.back = true
      }
      break
    case 'suds3':
      if (k.itemN > 0) inp.item = true
      else if (kartInLine(race, k, 1, 30, 1.1) && clear) inp.item = true
      break
    case 'seeker':
      if (clear && Math.abs(d) < 0.6) inp.item = true
      break
    case 'slick':
      if (kartInLine(race, k, -1, 12, 2) || ai.itemAge > 300) {
        inp.item = true
        ai.holdT = 8
      }
      break
    case 'shine':
    case 'shine3':
      if (Math.abs(d) < 0.3) inp.item = true
      break
    default:
      inp.item = true
  }
  if (inp.item) ai.itemAge = 15
  // Never sit on an item for ever.
  if (ai.itemAge > 60 * 14) inp.item = true
}
