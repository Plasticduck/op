// A race or a battle: the karts, the things on the course, and the rules between them (bumps,
// items, hazards, laps, places). In a network game the host is the `authority` and runs all of
// it; a guest runs only its own kart's driving and takes the rest from the host.
import { BATTLE_ODDS, ITEM_IDS, ITEM_ODDS, STATS, TUNING } from '../tuning'
import { DT, FX } from '../types'
import type { Entity, EntityKind, HazardKind, ItemId, Kart, RaceEvent, RacePhase, RaceSetup } from '../types'
import { stepAi, newAi } from './ai'
import { newGroundSample, rampFlight, SAMPLE_STEP, WALL_L, WALL_R } from './course'
import type { Course, Flight } from './course'
import { boostKart, locateKart, newKart, placeKart, rescueKart, spinKart, stepKart } from './kart'
import type { KartEnv } from './kart'
import { angleDiff, clamp, makeRng } from './mathx'
import type { Rng } from './mathx'

/** Something the authority does to a kart's driving. Sent to whoever drives that kart. */
export type KartEffect =
  | { t: 'spin'; ticks: number }
  | { t: 'boost'; ticks: number; pow: number }
  | { t: 'slow'; mul: number }
  | { t: 'rescue' }

export interface Race {
  setup: RaceSetup
  course: Course
  karts: Kart[]
  entities: Entity[]
  nextId: number
  /** Ticks since the race was made. */
  tick: number
  phase: RacePhase
  /** Ticks in this phase. */
  phaseT: number
  /** Ticks since GO. */
  raceTick: number
  rng: Rng
  /** What happened this tick. */
  events: RaceEvent[]
  /** The class's top speed. */
  top: number
  /** CPU racers' planned speed at each centre-line sample. */
  plan: Float32Array
  /** Kart ids in finishing order so far. */
  finishOrder: number[]
  /** Ticks since the last human finished or went out (0 before). */
  holdT: number
  over: boolean
  /** True for a solo game and for a network host. */
  authority: boolean
  /** Effects on karts driven elsewhere, for the network to deliver (host only). */
  outbox: { kart: number; e: KartEffect }[]
}

const g = newGroundSample()
const tmp = { x: 0, y: 0, z: 0, yaw: 0 }

/** How long each hazard spins a kart, its size, and whether it is solid enough to stop one. */
const HAZARD: Record<HazardKind, { spin: number; r: number; period: number }> = {
  tumbleweed: { spin: 30, r: 1.2, period: 5 },
  cow: { spin: 66, r: 1.7, period: 13 },
  prairiedog: { spin: 50, r: 0.95, period: 4.5 },
  rattler: { spin: 58, r: 1.0, period: 4 },
  bat: { spin: 30, r: 1.1, period: 4.2 },
  dustdevil: { spin: 84, r: 1.9, period: 16 },
  gust: { spin: 0, r: 0, period: 6 },
  snowman: { spin: 40, r: 1.2, period: 10 },
}

export function createRace(setup: RaceSetup, course: Course, authority = true): Race {
  const rng = makeRng(setup.seed)
  const battle = setup.mode === 'battle'
  const top = battle ? TUNING.battleTopSpeed[setup.speedClass] : TUNING.topSpeed[setup.speedClass]
  const race: Race = {
    setup,
    course,
    karts: [],
    entities: [],
    nextId: 1,
    tick: 0,
    phase: 'intro',
    phaseT: 0,
    raceTick: 0,
    rng,
    events: [],
    top,
    plan: planSpeeds(course, top, setup.speedClass),
    finishOrder: [],
    holdT: 0,
    over: false,
    authority,
    outbox: [],
  }

  // CPU paces: the listed spread, dealt out by the seed unless the setup pins them.
  const paces = [...TUNING.aiPace]
  for (let i = paces.length - 1; i > 0; i--) {
    const j = rng.int(i + 1)
    const t = paces[i]
    paces[i] = paces[j]
    paces[j] = t
  }
  let dealt = 0
  setup.racers.forEach((r, i) => {
    const k = newKart(i, r.char, r.control, r.slot, r.name)
    const spot = course.starts[i % course.starts.length]
    placeKart(course, k, spot.x, spot.z, spot.yaw)
    if (r.control === 'cpu') {
      const pace = r.pace ?? paces[dealt++ % paces.length]
      k.ai = newAi(rng, pace * TUNING.aiClassPace[setup.speedClass])
    }
    if (battle) k.balloons = TUNING.balloons
    k.progress = course.kind === 'track' ? k.s - course.length : 0
    race.karts.push(k)
  })
  rankKarts(race)

  for (const b of course.boxes) spawn(race, 'box', b.x, b.y, b.z, -1).idx = b.idx
  course.hazards.forEach((h, i) => {
    if (h.def.kind === 'gust') return
    const e = spawn(race, 'hazard', 0, 0, 0, -1)
    e.a = i
    e.idx = h.idx
  })
  return race
}

function planSpeeds(course: Course, top: number, cls: number): Float32Array {
  const n = course.n
  const plan = new Float32Array(n)
  if (!n) return plan
  const use = [0.74, 0.84, 0.93][cls]
  const cap = top * 1.12
  for (let i = 0; i < n; i++) {
    // The sharpest the road gets a little way ahead of here.
    let k = 0
    for (let j = 0; j <= 4; j++) k = Math.max(k, Math.abs(course.curv[(i + j) % n]))
    // The speed at which the turn it needs is `use` of the turn a kart has.
    const turn = TUNING.turn * use
    plan[i] = Math.min(cap, turn / (k + (turn * TUNING.turnHighSpeedLoss) / top + 1e-6))
  }
  // There is no braking in the air: from a ramp's lip to where the fastest kart comes down, the
  // speed has to be right already.
  const air = new Uint8Array(n)
  const step = course.length / n
  for (const r of course.ramps) {
    rampFlight(course, r, top * TUNING.padPow, top, flight)
    const to = Math.ceil(flight.dist / step) + 2
    for (let k = -2; k <= to; k++) air[(r.idx1 + k + n) % n] = 1
  }
  // Braking distance, worked backwards round the loop twice so it wraps.
  const brake = 20
  for (let pass = 0; pass < 2; pass++) {
    for (let i = n - 1; i >= 0; i--) {
      const next = plan[(i + 1) % n]
      plan[i] = Math.min(plan[i], air[i] ? next : Math.sqrt(next * next + 2 * brake * SAMPLE_STEP))
    }
  }
  return plan
}

const flight: Flight = { dist: 0, time: 0, peak: 0 }

function spawn(race: Race, kind: EntityKind, x: number, y: number, z: number, owner: number): Entity {
  const e: Entity = { id: race.nextId++, kind, x, y, z, vx: 0, vz: 0, yaw: 0, owner, age: 0, life: 0, a: 0, b: 0, c: 0, idx: -1, dead: false }
  race.entities.push(e)
  return e
}

/** Apply an effect to a kart driven here, or queue it for whoever does drive it. */
export function applyEffect(race: Race, k: Kart, e: KartEffect): void {
  if (k.control === 'remote') {
    if (race.authority) race.outbox.push({ kart: k.id, e })
    return
  }
  if (e.t === 'spin') spinKart(k, e.ticks)
  else if (e.t === 'boost') boostKart(k, e.ticks, e.pow)
  else if (e.t === 'slow') {
    k.speed *= e.mul
    k.drift = 0
    k.driftCharge = 0
    k.driftLevel = 0
  } else rescueKart(race.course, k)
}

/** Something hit a kart. Returns true if the thing that hit it is used up. */
export function hitKart(race: Race, k: Kart, by: number, how: EntityKind | 'wax' | 'mud' | 'hazard' | 'orbit', spin: number = TUNING.spinT): boolean {
  if (k.out || k.finished || k.rescueT > 0) return false
  if (k.waxT > 0) return true
  if (k.safeT > 0) return false
  if (k.shield) {
    k.shield = false
    k.safeT = 50
    k.fx |= FX.shieldPop
    return true
  }
  k.safeT = spin + TUNING.safeT
  k.fx |= FX.hit
  if (k.trailing) {
    k.trailing = false
    k.item = null
  }
  if (k.orbit > 0) k.orbit--
  applyEffect(race, k, { t: 'spin', ticks: spin })
  race.events.push({ t: 'hit', kart: k.id, by, how })
  if (race.setup.mode === 'battle') {
    k.balloons--
    k.fx |= FX.balloonPop
    if (by >= 0 && by !== k.id) race.karts[by].hits++
    if (k.balloons <= 0) {
      k.out = true
      k.speed = 0
      race.finishOrder.unshift(k.id)
      race.events.push({ t: 'out', kart: k.id, by })
    }
  }
  return true
}

function pickItem(race: Race, k: Kart): ItemId {
  const battle = race.setup.mode === 'battle'
  const racers = race.karts.length
  // Scale the place onto the six rows of the table, so a four-kart race still has a "last".
  const row = racers <= 1 ? 2 : Math.round(((k.rank - 1) / (racers - 1)) * (ITEM_ODDS.length - 1))
  const odds = battle ? BATTLE_ODDS : ITEM_ODDS[clamp(row, 0, ITEM_ODDS.length - 1)]
  let total = 0
  for (const o of odds) total += o
  let roll = race.rng.next() * total
  for (let i = 0; i < odds.length; i++) {
    roll -= odds[i]
    if (roll < 0) return ITEM_IDS[i]
  }
  return 'shine'
}

function fire(race: Race, k: Kart, kind: 'suds' | 'seeker', back: boolean): void {
  const fx = Math.sin(k.yaw)
  const fz = Math.cos(k.yaw)
  const dir = back ? -1 : 1
  const e = spawn(race, kind, k.x + fx * 2.7 * dir, k.y + 0.7, k.z + fz * 2.7 * dir, k.id)
  e.idx = k.idx
  e.yaw = back ? k.yaw + Math.PI : k.yaw
  if (kind === 'suds') {
    const v = back ? race.top * 0.95 : Math.max(race.top * TUNING.sudsSpeedMul, k.speed + 14)
    e.vx = fx * v * dir
    e.vz = fz * v * dir
    e.a = TUNING.sudsBounces
    e.life = TUNING.sudsLifeT
  } else {
    e.life = TUNING.seekerLifeT
    e.a = seekerTarget(race, k)
  }
}

function seekerTarget(race: Race, k: Kart): number {
  let best = -1
  if (race.setup.mode === 'race') {
    // The racer one place ahead.
    for (const o of race.karts) if (o.rank === k.rank - 1 && !o.finished) best = o.id
    return best
  }
  let bestD = Infinity
  const fx = Math.sin(k.yaw)
  const fz = Math.cos(k.yaw)
  for (const o of race.karts) {
    if (o === k || o.out) continue
    const dx = o.x - k.x
    const dz = o.z - k.z
    // Those in front count as nearer.
    const d = Math.hypot(dx, dz) * (dx * fx + dz * fz > 0 ? 1 : 2.5)
    if (d < bestD) {
      bestD = d
      best = o.id
    }
  }
  return best
}

function stepItem(race: Race, k: Kart, live: boolean): void {
  const press = k.input.item && !k.itemHeld
  k.itemHeld = k.input.item
  if (k.rouletteT > 0) {
    k.rouletteT--
    if (press && k.rouletteT < TUNING.rouletteT - TUNING.rouletteMinT) k.rouletteT = 0
    if (k.rouletteT === 0 && k.rouletteItem) {
      k.item = k.rouletteItem
      k.rouletteItem = null
      k.itemN = k.item === 'shine3' || k.item === 'suds3' ? 3 : 1
      k.fx |= FX.rouletteStop
      race.events.push({ t: 'item', kart: k.id, item: k.item })
    }
    return
  }
  if (k.item === 'suds3' && k.itemN === 0 && k.orbit === 0) k.item = null
  if (!live || k.out || k.finished) return
  if (k.trailing) {
    if (!k.input.item || k.spinT > 0) {
      const fx = Math.sin(k.yaw)
      const fz = Math.cos(k.yaw)
      const e = spawn(race, 'slick', k.x - fx * 2.6, k.y, k.z - fz * 2.6, k.id)
      e.idx = k.idx
      e.life = TUNING.slickLifeT
      // Let go in the air, it has to drop to the road first.
      e.b = k.grounded ? 1 : 0
      k.trailing = false
      k.item = null
      k.fx |= FX.itemUse
      race.events.push({ t: 'use', kart: k.id, item: 'slick' })
    }
    return
  }
  if (!press || !k.item || k.spinT > 0 || k.rescueT > 0) return
  const item = k.item
  k.fx |= FX.itemUse
  if (item !== 'slick') race.events.push({ t: 'use', kart: k.id, item })
  switch (item) {
    case 'shine':
      applyEffect(race, k, { t: 'boost', ticks: TUNING.shineT, pow: TUNING.shinePow })
      k.item = null
      break
    case 'shine3':
      applyEffect(race, k, { t: 'boost', ticks: TUNING.shineT, pow: TUNING.shinePow })
      if (--k.itemN <= 0) k.item = null
      break
    case 'slick':
      k.trailing = true
      break
    case 'suds':
      fire(race, k, 'suds', k.input.back)
      k.item = null
      break
    case 'suds3':
      if (k.itemN > 0) {
        // The first press sets the three circling; each press after sends one off.
        k.orbit = 3
        k.itemN = 0
      } else if (k.orbit > 0) {
        k.orbit--
        fire(race, k, 'suds', k.input.back)
        if (k.orbit === 0) k.item = null
      }
      break
    case 'seeker':
      fire(race, k, 'seeker', false)
      k.item = null
      break
    case 'wax':
      k.waxT = TUNING.waxT
      k.mudT = 0
      k.fx |= FX.waxOn
      k.item = null
      break
    case 'bubble':
      k.shield = true
      k.item = null
      break
    case 'mud': {
      k.item = null
      race.events.push({ t: 'mud', by: k.id })
      for (const o of race.karts) {
        if (o === k || o.out || o.finished) continue
        if (race.setup.mode === 'race' && o.progress <= k.progress) continue
        if (o.waxT > 0) continue
        if (o.shield) {
          o.shield = false
          o.fx |= FX.shieldPop
          continue
        }
        o.mudT = TUNING.mudT
        o.fx |= FX.mudded
        applyEffect(race, o, { t: 'slow', mul: 0.6 })
      }
      break
    }
  }
}

/** Where a hazard is this tick. Sets the entity's place and its `c` (0 = harmless right now). */
function placeHazard(race: Race, e: Entity): void {
  const course = race.course
  const h = course.hazards[e.a]
  const def = h.def
  const spec = HAZARD[def.kind]
  const period = Math.max(30, Math.round((def.period ?? spec.period) * 60))
  const t0 = race.tick + Math.round((def.phase ?? 0) * period)
  const cycle = Math.floor(t0 / period)
  const t = (t0 % period) / period
  const hw = course.hw[h.idx]
  const lat0 = (def.lat ?? 0) * hw
  let idx = h.idx
  let lat = lat0
  let lift = 0
  let on = 1
  switch (def.kind) {
    case 'tumbleweed':
    case 'cow':
    case 'bat': {
      // Across the road and off the far side, then a rest out of sight; the other way next time.
      const cross = def.kind === 'cow' ? 0.8 : def.kind === 'bat' ? 0.4 : 0.62
      const dir = cycle % 2 === 0 ? 1 : -1
      const span = hw + (def.kind === 'bat' ? 3 : 7)
      if (t < cross) {
        const u = t / cross
        lat = (u * 2 - 1) * span * dir
        idx = h.idx + (def.kind === 'tumbleweed' ? u * 5 : 0)
        lift = def.kind === 'tumbleweed' ? 0.7 + Math.abs(Math.sin(u * 22)) * 0.9 : def.kind === 'bat' ? 1.3 + Math.sin(u * Math.PI) * -0.5 + 0.6 : 0
        e.yaw = dir
      } else {
        on = 0
        lat = span * dir
      }
      break
    }
    case 'prairiedog':
      on = t < 0.5 ? 1 : 0
      lift = on ? Math.min(1, Math.min(t, 0.5 - t) * 14) : 0
      break
    case 'rattler': {
      const side = (def.lat ?? 1) >= 0 ? 1 : -1
      const reach = t > 0.5 && t < 0.78 ? Math.sin(((t - 0.5) / 0.28) * Math.PI) : 0
      lat = side * (hw - 0.4 - reach * 4.2)
      lift = reach
      on = reach > 0.25 ? 1 : 0
      e.yaw = side
      break
    }
    case 'dustdevil': {
      const a = (t0 / period) * Math.PI * 2
      lat = Math.sin(a * 2.3) * hw * 0.72
      idx = h.idx + (Math.sin(a) * 16) / SAMPLE_STEP
      break
    }
    case 'snowman':
      // `b` counts down after it is knocked over.
      if (e.b > 0) {
        e.b--
        on = 0
      }
      break
    default:
      break
  }
  course.at(idx, lat, tmp)
  e.x = tmp.x
  e.z = tmp.z
  e.y = tmp.y + (def.kind === 'prairiedog' || def.kind === 'rattler' ? 0 : lift)
  if (def.kind === 'prairiedog' || def.kind === 'rattler') e.vx = lift
  e.c = on
}

function stepEntities(race: Race, live: boolean): void {
  const course = race.course
  const karts = race.karts
  const arena = course.arena
  for (const e of race.entities) {
    if (e.dead) continue
    e.age++
    if (e.life > 0 && e.age >= e.life) {
      e.dead = true
      continue
    }
    if (e.kind === 'box') {
      if (e.a > 0) {
        e.a--
        continue
      }
      if (!live) continue
      for (const k of karts) {
        if (k.out || k.rescueT > 0) continue
        const dx = k.x - e.x
        const dz = k.z - e.z
        if (dx * dx + dz * dz > (TUNING.boxRadius + 0.7) * (TUNING.boxRadius + 0.7) || Math.abs(k.y - e.y) > 3) continue
        e.a = TUNING.boxRespawnT
        k.fx |= FX.itemBox
        if (!k.item && k.rouletteT === 0 && !k.trailing && k.orbit === 0 && !k.finished) {
          k.rouletteT = TUNING.rouletteT
          k.rouletteItem = pickItem(race, k)
        }
        break
      }
      continue
    }
    if (e.kind === 'hazard') {
      placeHazard(race, e)
      if (!e.c || !live) continue
      const kind = course.hazards[e.a].def.kind
      const spec = HAZARD[kind]
      for (const k of karts) {
        const dx = k.x - e.x
        const dz = k.z - e.z
        const r = spec.r + 0.8
        if (dx * dx + dz * dz > r * r) continue
        if (k.y > e.y + (kind === 'bat' ? 1.5 : 2.8)) continue
        if (k.waxT > 0 && kind !== 'dustdevil') {
          if (kind === 'snowman') e.b = 600
          continue
        }
        if (hitKart(race, k, -1, 'hazard', spec.spin) && kind === 'snowman') e.b = 600
        else if (kind === 'snowman' && k.safeT > 0) e.b = 600
      }
      continue
    }
    if (e.kind === 'slick') {
      if (!e.b) {
        // Dropped from a kart in the air: it falls to the road, or into the gap if that is what is under it.
        e.y -= 14 * DT
        let floor = 0
        let hole = false
        if (course.kind === 'track') {
          course.sample(e.x, e.z, e.idx, g)
          e.idx = g.idx
          floor = g.y
          hole = g.hole
        }
        if (hole) {
          if (e.y < floor - 5) e.dead = true
        } else if (e.y <= floor) {
          e.y = floor
          e.b = 1
        }
        continue
      }
      if (!live) continue
      for (const k of karts) {
        if (k.out || (k.id === e.owner && e.age < 40) || !k.grounded) continue
        const dx = k.x - e.x
        const dz = k.z - e.z
        const r = TUNING.slickRadius + 0.85
        if (dx * dx + dz * dz > r * r) continue
        if (hitKart(race, k, e.owner, 'slick')) e.dead = true
        break
      }
      continue
    }

    // Shots: suds fly straight and bounce, seekers steer.
    if (e.kind === 'seeker') {
      const speed = race.top * TUNING.seekerSpeedMul
      const target = e.a >= 0 ? karts[e.a] : null
      const valid = !!target && !target.out && !target.finished
      let aimX = e.x + Math.sin(e.yaw) * 10
      let aimZ = e.z + Math.cos(e.yaw) * 10
      if (course.kind === 'track') {
        course.sample(e.x, e.z, e.idx, g)
        e.idx = g.idx
        const near = valid && (target.x - e.x) * (target.x - e.x) + (target.z - e.z) * (target.z - e.z) < 30 * 30
        if (near) {
          aimX = target.x
          aimZ = target.z
        } else {
          // Along the road, drifting across toward where the target is driving.
          const lat = clamp(valid ? target.lat : g.lat * 0.5, -g.halfW + 1.2, g.halfW - 1.2)
          course.at(g.idx + 9, g.lat + (lat - g.lat) * 0.5, tmp)
          aimX = tmp.x
          aimZ = tmp.z
        }
        // It keeps to the road, crosses a gap level, and climbs after a target that is in the air.
        const floor = g.y + 0.7
        const wantY = near && !target.grounded ? Math.max(floor, target.y + 0.5) : floor
        e.y += clamp(wantY - e.y, -16 * DT, 20 * DT)
        if (e.y < floor) e.y = floor
      } else if (valid) {
        aimX = target.x
        aimZ = target.z
      }
      const want = Math.atan2(aimX - e.x, aimZ - e.z)
      e.yaw += clamp(angleDiff(e.yaw, want), -5 * DT, 5 * DT)
      e.vx = Math.sin(e.yaw) * speed
      e.vz = Math.cos(e.yaw) * speed
      e.x += e.vx * DT
      e.z += e.vz * DT
      if (arena && hitsArena(course, e)) {
        e.dead = true
        continue
      }
    } else {
      e.x += e.vx * DT
      e.z += e.vz * DT
      if (course.kind === 'track') {
        course.sample(e.x, e.z, e.idx, g)
        e.idx = g.idx
        // Up a slope with the road; off a lip or a crest it comes down in its own time.
        const floor = g.y + 0.7
        e.y = e.y > floor ? Math.max(floor, e.y - 16 * DT) : floor
        const f = course.flags[g.idx]
        const wall = g.lat > 0 ? f & WALL_L : f & WALL_R
        const limit = wall ? g.halfW - 0.5 : g.halfW + course.margin - 0.6
        if (Math.abs(g.lat) > limit) {
          // Off the wall: turn back the part of its speed that heads outward.
          const side = g.lat > 0 ? 1 : -1
          const ox = g.tz * side
          const oz = -g.tx * side
          const vn = e.vx * ox + e.vz * oz
          if (vn > 0) {
            e.vx -= 2 * vn * ox
            e.vz -= 2 * vn * oz
            e.a--
            e.c = 1
          }
          const over = Math.abs(g.lat) - limit
          e.x -= ox * over
          e.z -= oz * over
        }
      } else if (arena) {
        if (bounceArena(course, e)) {
          e.a--
          e.c = 1
        }
      }
      if (e.a < 0) {
        e.dead = true
        continue
      }
    }
    if (!live) continue
    // A shot against a kart, a slick held out behind one, or its circling suds.
    for (const k of karts) {
      if (k.out) continue
      const own = k.id === e.owner
      if (own && e.age < (e.kind === 'seeker' ? 50 : 14)) continue
      const dx = k.x - e.x
      const dz = k.z - e.z
      const d2 = dx * dx + dz * dz
      if (!own && k.trailing) {
        const bx = k.x - Math.sin(k.yaw) * 2.6 - e.x
        const bz = k.z - Math.cos(k.yaw) * 2.6 - e.z
        if (bx * bx + bz * bz < 1.9 * 1.9) {
          k.trailing = false
          k.item = null
          e.dead = true
          break
        }
      }
      if (!own && k.orbit > 0 && d2 < (TUNING.orbitRadius + 1) * (TUNING.orbitRadius + 1)) {
        k.orbit--
        e.dead = true
        break
      }
      const r = TUNING.sudsRadius + 1.0
      if (d2 < r * r && Math.abs(k.y - e.y) < 2.6) {
        if (hitKart(race, k, e.owner, e.kind) || k.safeT > 0) e.dead = true
        break
      }
    }
    if (e.dead) continue
    // Shots break on slicks and on each other.
    for (const o of race.entities) {
      if (o === e || o.dead || (o.kind !== 'slick' && o.kind !== 'suds' && o.kind !== 'seeker')) continue
      const dx = o.x - e.x
      const dz = o.z - e.z
      if (dx * dx + dz * dz < 1.5 * 1.5) {
        o.dead = true
        e.dead = true
        break
      }
    }
  }
  // Circling suds knock into other karts.
  if (live) {
    for (const k of karts) {
      if (k.orbit <= 0 || k.out) continue
      for (const o of karts) {
        if (o === k || o.out) continue
        const dx = o.x - k.x
        const dz = o.z - k.z
        const r = TUNING.orbitRadius + 1.1
        if (dx * dx + dz * dz < r * r && Math.abs(o.y - k.y) < 2.6 && o.safeT === 0 && o.waxT === 0) {
          if (hitKart(race, o, k.id, 'orbit')) k.orbit--
        }
      }
    }
  }
  let w = 0
  for (const e of race.entities) if (!e.dead) race.entities[w++] = e
  race.entities.length = w
}

function hitsArena(course: Course, e: Entity): boolean {
  const def = course.arena!
  if (Math.abs(e.x) > def.halfW - 0.5 || Math.abs(e.z) > def.halfD - 0.5) return true
  for (const b of def.blocks) {
    if (Math.abs(e.x - b.x) < b.w / 2 + 0.5 && Math.abs(e.z - b.z) < b.d / 2 + 0.5) return true
  }
  return false
}

function bounceArena(course: Course, e: Entity): boolean {
  const def = course.arena!
  let hit = false
  const R = 0.6
  if (e.x > def.halfW - R && e.vx > 0) {
    e.vx = -e.vx
    hit = true
  } else if (e.x < -def.halfW + R && e.vx < 0) {
    e.vx = -e.vx
    hit = true
  }
  if (e.z > def.halfD - R && e.vz > 0) {
    e.vz = -e.vz
    hit = true
  } else if (e.z < -def.halfD + R && e.vz < 0) {
    e.vz = -e.vz
    hit = true
  }
  for (const b of def.blocks) {
    const px = Math.abs(e.x - b.x) - (b.w / 2 + R)
    const pz = Math.abs(e.z - b.z) - (b.d / 2 + R)
    if (px >= 0 || pz >= 0) continue
    // Inside: leave by the shallower side.
    if (px > pz) {
      const side = e.x > b.x ? 1 : -1
      if (e.vx * side < 0) e.vx = -e.vx
      e.x = b.x + side * (b.w / 2 + R)
    } else {
      const side = e.z > b.z ? 1 : -1
      if (e.vz * side < 0) e.vz = -e.vz
      e.z = b.z + side * (b.d / 2 + R)
    }
    hit = true
  }
  return hit
}

function addVel(k: Kart, dvx: number, dvz: number): void {
  const fx = Math.sin(k.yaw)
  const fz = Math.cos(k.yaw)
  k.speed += dvx * fx + dvz * fz
  k.slip += dvx * fz - dvz * fx
}

function collideKarts(race: Race): void {
  const karts = race.karts
  const R2 = TUNING.kartRadius * 2
  for (let i = 0; i < karts.length; i++) {
    const a = karts[i]
    if (a.out || a.rescueT > 0) continue
    for (let j = i + 1; j < karts.length; j++) {
      const b = karts[j]
      if (b.out || b.rescueT > 0) continue
      const aLocal = a.control !== 'remote'
      const bLocal = b.control !== 'remote'
      if (!aLocal && !bLocal) continue
      let dx = b.x - a.x
      let dz = b.z - a.z
      const d2 = dx * dx + dz * dz
      if (d2 >= R2 * R2 || Math.abs(a.y - b.y) > 1.8) continue
      const d = Math.sqrt(d2) || 0.001
      dx /= d
      dz /= d
      const over = R2 - d
      const wa = STATS[a.char].weight * (a.waxT > 0 ? 3 : 1)
      const wb = STATS[b.char].weight * (b.waxT > 0 ? 3 : 1)
      // The lighter kart gives more ground. A kart driven elsewhere gives none here.
      const shareA = !bLocal ? 1 : !aLocal ? 0 : wb / (wa + wb)
      const shareB = !aLocal ? 1 : !bLocal ? 0 : wa / (wa + wb)
      a.x -= dx * over * shareA
      a.z -= dz * over * shareA
      b.x += dx * over * shareB
      b.z += dz * over * shareB
      const avx = Math.sin(a.yaw) * a.speed + Math.cos(a.yaw) * a.slip
      const avz = Math.cos(a.yaw) * a.speed - Math.sin(a.yaw) * a.slip
      const bvx = Math.sin(b.yaw) * b.speed + Math.cos(b.yaw) * b.slip
      const bvz = Math.cos(b.yaw) * b.speed - Math.sin(b.yaw) * b.slip
      const closing = (avx - bvx) * dx + (avz - bvz) * dz
      if (closing > 0) {
        const jn = closing * (1 + TUNING.bumpRestitution)
        if (aLocal) addVel(a, -dx * jn * shareA, -dz * jn * shareA)
        if (bLocal) addVel(b, dx * jn * shareB, dz * jn * shareB)
        if (closing > 2.5) {
          a.fx |= FX.bump
          b.fx |= FX.bump
        }
      }
      if (race.authority) {
        if (a.waxT > 0 && b.waxT === 0) hitKart(race, b, a.id, 'wax')
        else if (b.waxT > 0 && a.waxT === 0) hitKart(race, a, b.id, 'wax')
      }
    }
  }
}

/** Slipstream: sit in another kart's wake long enough and it slings you past. */
function stepDraft(race: Race, k: Kart): void {
  if (k.boostT > 0 || k.speed < race.top * 0.72 || !k.grounded) {
    k.draftT = Math.max(0, k.draftT - 2)
    return
  }
  const fx = Math.sin(k.yaw)
  const fz = Math.cos(k.yaw)
  let inWake = false
  for (const o of race.karts) {
    if (o === k || o.out) continue
    const dx = o.x - k.x
    const dz = o.z - k.z
    const along = dx * fx + dz * fz
    if (along < TUNING.draftNear || along > TUNING.draftFar) continue
    if (Math.abs(dx * fz - dz * fx) > 1.7) continue
    if (Math.sin(o.yaw) * fx + Math.cos(o.yaw) * fz < 0.9) continue
    inWake = true
    break
  }
  if (!inWake) {
    k.draftT = Math.max(0, k.draftT - 2)
    return
  }
  if (++k.draftT >= TUNING.draftNeedT) {
    k.draftT = 0
    boostKart(k, TUNING.draftBoostT, TUNING.draftPow)
  }
}

/** Side winds: a pure function of the clock, so every machine in a network game agrees. */
function stepGusts(race: Race, k: Kart): void {
  const course = race.course
  for (const h of course.hazards) {
    if (h.def.kind !== 'gust') continue
    const period = Math.round((h.def.period ?? HAZARD.gust.period) * 60)
    const t = ((race.raceTick + Math.round((h.def.phase ?? 0) * period)) % period) / period
    if (t > 0.55) continue
    const span = (h.def.span ?? 0.05) * course.length
    let ds = k.s - h.s
    if (ds < 0) ds += course.length
    if (ds > span) continue
    const strength = Math.sin((t / 0.55) * Math.PI)
    k.slip += (h.def.lat ?? 1) * strength * 16 * DT * (k.grounded ? 1 : 0.5)
  }
}

/** Whether a gust is blowing at this tick, 0..1, for the renderer and the sound. */
export function gustStrength(race: Race, hazardIndex: number): number {
  const h = race.course.hazards[hazardIndex]
  const period = Math.round((h.def.period ?? HAZARD.gust.period) * 60)
  const t = ((race.raceTick + Math.round((h.def.phase ?? 0) * period)) % period) / period
  return t > 0.55 ? 0 : Math.sin((t / 0.55) * Math.PI)
}

function stepProgress(race: Race, k: Kart, prevS: number): void {
  const L = race.course.length
  if (k.finished || k.rescueT > 0) return
  const s = k.s
  const q = s / L
  // Quarter gates, in order, keep a lap honest.
  if (k.gate === 0 && q >= 0.2 && q < 0.5) k.gate = 1
  else if (k.gate === 1 && q >= 0.45 && q < 0.75) k.gate = 2
  else if (k.gate === 2 && q >= 0.7) k.gate = 3
  if (prevS > L * 0.75 && s < L * 0.25) {
    // Over the line, forwards.
    if (k.gate === 3) {
      k.lap++
      k.gate = 0
      if (k.lap > k.maxLap) {
        k.maxLap = k.lap
        if (k.lap > 1) {
          const ticks = race.raceTick - k.lapStart
          if (!k.bestLap || ticks < k.bestLap) k.bestLap = ticks
          race.events.push({ t: 'lap', kart: k.id, lap: k.lap, ticks })
          k.fx |= k.lap === race.setup.laps ? FX.finalLap | FX.lap : FX.lap
        }
        k.lapStart = race.raceTick
        if (k.lap > race.setup.laps) {
          k.finished = true
          k.finishTick = race.raceTick
          race.finishOrder.push(k.id)
          k.fx |= FX.finish
          race.events.push({ t: 'finish', kart: k.id, rank: race.finishOrder.length, ticks: race.raceTick })
        }
      }
    }
  } else if (prevS < L * 0.25 && s > L * 0.75) {
    // Backed over the line.
    k.lap--
    k.gate = 3
  }
  k.progress = (k.lap - 1) * L + s

  const fx = Math.sin(k.yaw)
  const fz = Math.cos(k.yaw)
  const i = k.idx
  const ahead = fx * race.course.tx[i] + fz * race.course.tz[i]
  k.wrongT = ahead < -0.35 && k.speed > 4 ? k.wrongT + 1 : 0
}

// Places are worked out every tick: one list and one comparison, made once, serve every race.
const rankOrder: Kart[] = []
let rankFinish: number[] = []
let rankBattle = false

function byPlace(a: Kart, b: Kart): number {
  if (rankBattle) {
    if (a.out !== b.out) return a.out ? 1 : -1
    if (a.out && b.out) return rankFinish.indexOf(a.id) - rankFinish.indexOf(b.id)
    return b.balloons - a.balloons || b.hits - a.hits || a.id - b.id
  }
  if (a.finished !== b.finished) return a.finished ? -1 : 1
  if (a.finished && b.finished) return a.finishTick - b.finishTick || rankFinish.indexOf(a.id) - rankFinish.indexOf(b.id)
  return b.progress - a.progress || a.id - b.id
}

export function rankKarts(race: Race): void {
  const karts = race.karts
  rankBattle = race.setup.mode === 'battle'
  rankFinish = race.finishOrder
  rankOrder.length = 0
  for (let i = 0; i < karts.length; i++) rankOrder.push(karts[i])
  rankOrder.sort(byPlace)
  for (let i = 0; i < rankOrder.length; i++) rankOrder[i].rank = i + 1
  // Nothing is kept hold of between ticks.
  rankOrder.length = 0
}

/** Begin the countdown now (the intro was skipped or has run its time). */
export function startCountdown(race: Race): void {
  if (race.phase !== 'intro') return
  race.phase = 'countdown'
  race.phaseT = 0
}

function go(race: Race): void {
  race.phase = 'racing'
  race.phaseT = 0
  race.raceTick = 0
  race.events.push({ t: 'go' })
  for (const k of race.karts) {
    if (k.control === 'remote') continue
    k.lapStart = 0
    if (k.ai) {
      if (race.rng.next() < 0.2 + k.ai.skill * 0.55) {
        boostKart(k, TUNING.rocketT, TUNING.rocketPow)
        k.fx |= FX.rocket
      }
    } else if (k.accelT > 0 && k.accelT <= TUNING.rocketWindowT) {
      boostKart(k, TUNING.rocketT, TUNING.rocketPow)
      k.fx |= FX.rocket
    }
  }
}

/** The pull on a CPU racer's speed from where the people are. */
function band(race: Race, k: Kart, bestHuman: number): number {
  if (race.setup.mode !== 'race' || bestHuman === -Infinity) return 1
  const gap = bestHuman - k.progress
  const cls = race.setup.speedClass
  if (gap > 0) return 1 + TUNING.bandFast * [0.6, 0.85, 1][cls] * clamp(gap / TUNING.bandRange, 0, 1)
  return 1 - TUNING.bandSlow * [1.3, 1, 0.8][cls] * clamp(-gap / TUNING.bandRange, 0, 1)
}

/**
 * The pull on whoever leads a race, person or CPU: a little off the top speed, more the further
 * clear of second place. `first` and `second` are the two furthest along of those still racing.
 */
function leadDrag(race: Race, k: Kart, first: number, second: number): number {
  if (race.setup.mode !== 'race' || second === -Infinity || k.finished || k.out || k.progress < first) return 1
  return 1 - TUNING.leadSlow * clamp((first - second) / TUNING.leadRange, 0, 1)
}

const env: KartEnv = { course: null as unknown as Course, top: 0, live: false, pace: 1 }

export function stepRace(race: Race): void {
  race.events.length = 0
  race.outbox.length = 0
  race.tick++
  race.phaseT++
  if (race.phase === 'intro') {
    if (race.phaseT >= TUNING.introT) startCountdown(race)
  } else if (race.phase === 'countdown') {
    if (race.phaseT >= TUNING.countdownT) go(race)
  } else {
    race.raceTick++
  }
  const live = race.phase === 'racing' || race.phase === 'finished'
  const course = race.course
  const track = course.kind === 'track'
  const karts = race.karts

  let bestHuman = -Infinity
  let first = -Infinity
  let second = -Infinity
  for (const k of karts) {
    if (k.safeT > 0) k.safeT--
    if (k.waxT > 0) k.waxT--
    if (k.mudT > 0) k.mudT--
    if (k.control !== 'cpu' && !k.finished && k.progress > bestHuman) bestHuman = k.progress
    if (k.finished || k.out) continue
    if (k.progress > first) {
      second = first
      first = k.progress
    } else if (k.progress > second) second = k.progress
  }

  env.course = course
  env.top = race.top
  env.live = live
  for (const k of karts) {
    if (k.control === 'remote') {
      if (race.authority) {
        const prevS = k.s
        locateKart(course, k)
        if (track && live) stepProgress(race, k, prevS)
      }
      continue
    }
    if (k.out) continue
    // A person's kart drives itself home once it has finished.
    if (k.finished && !k.ai) k.ai = newAi(race.rng, 0.95)
    if (k.ai && live) stepAi(race, k)
    env.pace = k.control === 'cpu' && k.ai ? k.ai.pace * band(race, k, bestHuman) : 1
    if (live) env.pace *= leadDrag(race, k, first, second)
    const prevS = k.s
    stepKart(env, k)
    if (live) {
      if (track) {
        stepDraft(race, k)
        stepGusts(race, k)
        if (race.authority) stepProgress(race, k, prevS)
      }
    }
  }
  collideKarts(race)

  if (!race.authority) return
  for (const k of karts) stepItem(race, k, live)
  stepEntities(race, live)
  rankKarts(race)

  if (!live || race.over) return
  // The end: every person home (or out), then a short hold for the rest.
  let people = 0
  let peopleLeft = 0
  let alive = 0
  let left = 0
  for (const k of karts) {
    if (k.control !== 'cpu') people++
    if (k.control !== 'cpu' && !k.finished && !k.out) peopleLeft++
    if (!k.out) alive++
    if (!k.out && !k.finished) left++
  }
  const battle = race.setup.mode === 'battle'
  // With nobody at the wheel (the title screen's race, the tests) it runs until everyone is home.
  const done = battle ? alive <= 1 || (people > 0 && peopleLeft === 0) || race.raceTick >= TUNING.battleTimeT : people > 0 ? peopleLeft === 0 : left === 0
  if (done) {
    if (race.phase !== 'finished') {
      race.phase = 'finished'
      race.phaseT = 0
    }
    race.holdT++
    const allHome = karts.every((k) => k.finished || k.out)
    if (race.holdT >= (battle ? 90 : TUNING.finishHoldT) || (allHome && race.holdT > 90)) {
      race.over = true
      race.events.push({ t: 'over' })
    }
  }
}

/** Final places, first to last, as kart ids. */
export function finalOrder(race: Race): number[] {
  // A guest in a network game has the host's places already; it lacks what it takes to work them out.
  if (race.authority) rankKarts(race)
  return race.karts
    .slice()
    .sort((a, b) => a.rank - b.rank)
    .map((k) => k.id)
}
