// Mighty Kart's rules, checked in Node on the real simulation: driving, the drift and its
// boosts, hills, ramps and gaps, every item, walls and cliffs, laps and places, a battle's
// balloons.
//
//   node scripts/cart/test.mjs [--only <text>]
//
// Exit 1 if any check fails. The rules are tried on test tracks built here (an oval with long
// straights, with whatever a check needs added), so rebuilding a real track cannot break them;
// the real tracks are raced at the end and in track.mjs. Battles are in battle.mjs, two players
// over a network in net-check.mjs.
import { args, openGame } from './lib/load.mjs'

const a = args()
const game = await openGame()
let passed = 0
let failed = 0
const tests = []
const test = (name, fn) => tests.push([name, fn])
const near = (v, want, tol) => Math.abs(v - want) <= tol

/**
 * The test oval, about 843 m round. The start line is on a 280 m straight (120 m of it behind
 * the line, 160 m ahead). As fractions of the lap: straight to 0.19, a bend to 0.357, the back
 * straight to 0.69, a bend to 0.857, straight home. `ys` gives heights to the points in order.
 */
const oval = (extra = {}, firstStraight = null, ys = null) => {
  const pts = []
  const arc = (cx, cz, sx, sz) => {
    for (const deg of [45, 90, 135]) pts.push({ x: cx + sx * 45 * Math.cos((deg * Math.PI) / 180), z: cz + sz * 45 * Math.sin((deg * Math.PI) / 180) })
  }
  for (const p of firstStraight ?? [0, 40, 80, 120, 160].map((z) => ({ x: 0, z }))) pts.push(p)
  arc(45, 160, -1, 1)
  for (let z = 160; z >= -120; z -= 40) pts.push({ x: 90, z })
  arc(45, -120, 1, -1)
  for (const z of [-120, -80, -40]) pts.push({ x: 0, z })
  if (ys) pts.forEach((p, i) => (p.y = ys[i] ?? 0))
  return { id: 'lubbock', site: 'MW00', city: 'Testville', state: 'TX', title: 'TEST OVAL', blurb: '', theme: 'plains', song: 'lubbock', width: 16, points: pts, itemRows: [], boosts: [], ...extra }
}

const TEST = {
  /** Nothing on it, and room to slide about in. */
  flat: oval({ margin: 40, itemRows: [{ at: 0.3 }] }),
  /** A walled stretch, a cliff edge on the left of the back straight, then ice. */
  features: oval({ walls: [{ from: 0.03, to: 0.18 }], drops: [{ from: 0.4, to: 0.56, side: 'left' }], patches: [{ from: 0.58, to: 0.66, kind: 'ice' }] }),
  /** A plain ramp, a ramp over a gap, and a narrow ramp on the left half of the road. */
  jumps: oval({ ramps: [{ at: 0.08 }, { at: 0.45, gap: 14 }, { at: 0.93, power: 0.8, lat: [0, 0.9] }], itemRows: [{ at: 0.3 }, { at: 0.094, count: 3 }] }),
  /** Three sizes of ramp. */
  powers: oval({ ramps: [{ at: 0.08, power: 0.6 }, { at: 0.45, power: 1 }, { at: 0.93, power: 1.6 }] }),
  /** Three gaps: short, middling and long. */
  gaps: oval({ ramps: [{ at: 0.07, power: 0.6, gap: 8 }, { at: 0.45, power: 1, gap: 14 }, { at: 0.92, power: 1.4, gap: 26 }] }),
  /** A sharp crest on the first straight; on the back straight a 12% climb, a level top and a 12% drop. */
  hills: oval(
    {},
    [
      { x: 0, z: 0 },
      { x: 0, z: 40 },
      { x: 0, z: 70, y: 4 },
      { x: 0, z: 90, y: 8 },
      { x: 0, z: 98, y: 5.6 },
      { x: 0, z: 110, y: 2.5 },
      { x: 0, z: 130, y: 0.5 },
      { x: 0, z: 160 },
    ],
    [0, 0, 4, 8, 5.6, 2.5, 0.5, 0, 0, 0, 0, 0, 0, 5, 10, 15, 15, 10, 5, 2.5, 1, 0, 0, 0, 0],
  ),
}
// The back straight of `hills` climbs from 0.405 to 0.547 of the lap and drops from 0.594 on.
TEST.hillGaps = { ...TEST.hills, ramps: [{ at: 0.47, gap: 12 }, { at: 0.62, power: 0.8, gap: 10 }] }
/** The same two places with plain ramps: one on the climb, one on the way down. */
TEST.hillRamps = { ...TEST.hills, ramps: [{ at: 0.46 }, { at: 0.62 }] }

try {
  const { TRACKS, ARENAS } = await game.load('tracks/index.ts')
  const { buildTrackCourse, buildArenaCourse, GAP, newGroundSample } = await game.load('sim/course.ts')
  const { createRace, stepRace, hitKart, applyEffect } = await game.load('sim/race.ts')
  const { placeKart, rescueKart, rescueSpot } = await game.load('sim/kart.ts')
  const { surveyRamps, surveyHills } = await game.load('sim/survey.ts')
  const { TUNING, STATS, ITEM_IDS, ITEM_ODDS } = await game.load('tuning.ts')
  const { FX } = await game.load('types.ts')

  const chars = ['maxx', 'tilly', 'bubbles', 'dusty', 'sunny', 'muddy']
  /** A race with kart 0 driven by the test and the rest standing still unless `cpu`. `track` is a test track's name, a real track's id, or a definition. */
  const open = (track = 'flat', { cpu = false, cls = 1, mode = 'race', arena, racers = 6, authority = true, seed = 5 } = {}) => {
    const def = typeof track === 'string' ? (TEST[track] ?? TRACKS[track]) : track
    const course = mode === 'battle' ? buildArenaCourse(ARENAS[arena ?? 'vacuumlot']) : buildTrackCourse(def)
    const race = createRace(
      { mode, track: def.id, arena: arena ?? 'vacuumlot', speedClass: cls, laps: 3, seed, racers: chars.slice(0, racers).map((char, i) => ({ char, control: i === 0 ? 'human' : cpu ? 'cpu' : 'remote', slot: i === 0 ? 0 : -1, name: char })) },
      course,
      authority,
    )
    // Straight to GO.
    race.phase = 'countdown'
    race.phaseT = TUNING.countdownT - 1
    stepRace(race)
    return race
  }
  const run = (race, ticks, input = {}) => {
    const k = race.karts[0]
    let fx = 0
    for (let i = 0; i < ticks; i++) {
      Object.assign(k.input, { steer: 0, accel: 1, brake: 0, drift: false, item: false, back: false }, typeof input === 'function' ? input(i, k) : input)
      stepRace(race)
      fx |= k.fx
      for (const o of race.karts) o.fx = 0
    }
    return fx
  }
  /** An input that keeps the test's kart along the road (`lane` metres left of its middle), so a long run is a run on the road. Hands off in the air. */
  const follow = (race, lane = 0) => (_i, k) => {
    const c = race.course
    const d = Math.atan2(c.tx[k.idx], c.tz[k.idx]) - k.yaw
    return { steer: k.grounded ? Math.max(-1, Math.min(1, Math.atan2(Math.sin(d), Math.cos(d)) * 2.5 - (k.lat - lane) * 0.08)) : 0 }
  }
  const spot = { x: 0, y: 0, z: 0, yaw: 0 }
  /** Set kart `i` on the road at sample `idx` (fractions of a sample allowed), `lat` metres left of centre, at `speed`, its nose turned by `turn`. */
  const put = (race, i, idx, { lat = 0, speed = 0, turn = 0 } = {}) => {
    const c = race.course
    const k = race.karts[i]
    c.at(((idx % c.n) + c.n) % c.n, lat, spot)
    const s = k.s
    placeKart(c, k, spot.x, spot.z, spot.yaw + turn)
    // Its `s` is left as it was: the race works out for itself that it has moved (and crossed the line).
    k.s = s
    Object.assign(k, { speed, spinT: 0, rescueT: 0, boostT: 0, safeT: 0, fx: 0 })
    return k
  }
  const at = (race, frac) => race.course.indexAt(frac)
  /** Put kart `i` on the road `metres` ahead of kart 0, at rest. */
  const ahead = (race, i, metres, lat = 0) => put(race, i, race.karts[0].idx + metres / 1.5, { lat })
  const stepM = (race) => race.course.length / race.course.n
  /** Samples from a ramp's lip to where its road is back. */
  const gapLen = (race, r) => (r.land - r.idx1 + race.course.n) % race.course.n

  /**
   * Drive kart 0 at ramp `ri`: set down `from` metres before the wedge (negative: that far up
   * it) in lane `lat`, and driven until it has landed, fallen, or 25 s are up. On the ground its
   * input is `ground` (default: full throttle, keeping its lane), in the air `air` (default:
   * hands off). Either may be a function of the kart. `mid(k, tick)` runs every tick in the air.
   */
  const jump = (race, ri, { from = 40, lat = 0, speed = null, turn = 0, ground = null, air = null, mid = null, boost = 0, ticks = 60 * 25 } = {}) => {
    const c = race.course
    const r = c.ramps[ri]
    const k = put(race, 0, r.idx0 - from / stepM(race), { lat, speed: speed ?? race.top, turn })
    if (boost) Object.assign(k, { boostT: 200, boostPow: boost })
    const onGround = ground ?? follow(race, lat)
    const inAir = air ?? { steer: 0 }
    const drive = (_n, kk) => {
      const inp = kk.grounded ? onGround : inAir
      return typeof inp === 'function' ? inp(0, kk) : inp
    }
    const res = { launched: false, landed: false, fell: false, rescued: false, air: 0, dist: 0, peak: 0, fx: 0, lip: 0, lat: 0, onRoad: false, across: false, yaw0: 0, yaw1: 0, skim: 0 }
    let tick = 0
    for (let i = 0; i < ticks; i++) {
      const fx = run(race, 1, drive)
      res.fx |= fx
      if (fx & FX.fall) res.fell = true
      if (fx & FX.rescue) res.rescued = true
      if (res.fell || res.rescued) break
      if (fx & FX.jump) {
        res.launched = true
        res.lip = k.speed
        res.yaw0 = k.yaw
      }
      if (!res.launched) continue
      if (!k.grounded) {
        res.air++
        res.peak = Math.max(res.peak, k.y - c.py[k.idx])
        res.yaw1 = k.yaw
        // Held up at the level of the road over a gap: the last resort, not a flight.
        if (c.flags[k.idx] & GAP && k.y - c.py[k.idx] < 0.3) res.skim++
        if (mid) mid(k, tick++)
        continue
      }
      res.landed = true
      res.dist = (k.s - r.s + c.length) % c.length
      res.lat = k.lat
      res.onRoad = Math.abs(k.lat) < c.hw[k.idx] && !(c.flags[k.idx] & GAP)
      res.across = (k.idx - r.idx1 + c.n) % c.n >= gapLen(race, r) - 1
      break
    }
    return res
  }

  // ---------------------------------------------------------------- driving

  test('a kart reaches its top speed in a few seconds and holds it', () => {
    // Alone on the road: with others left behind on the grid it would be a leader, and held back.
    const race = open('flat', { racers: 1 })
    run(race, 60 * 2, follow(race))
    const at2 = race.karts[0].speed
    run(race, 60 * 4, follow(race))
    const top = TUNING.topSpeed[1] * STATS.maxx.top
    return [at2 > top * 0.6 && near(race.karts[0].speed, top, 0.8), `2 s: ${at2.toFixed(1)}, 6 s: ${race.karts[0].speed.toFixed(1)} of ${top}`]
  })

  test('the three classes are three speeds', () => {
    const tops = [0, 1, 2].map((cls) => {
      const race = open('flat', { cls })
      run(race, 60 * 7, follow(race))
      return race.karts[0].speed
    })
    return [tops[0] < tops[1] - 3 && tops[1] < tops[2] - 3, tops.map((t) => t.toFixed(1)).join(' < ')]
  })

  test('light racers pull away quicker, heavy ones end up faster', () => {
    const speedAt = (char, ticks) => {
      const race = open()
      race.karts[0].char = char
      run(race, ticks, follow(race))
      return race.karts[0].speed
    }
    return [speedAt('bubbles', 60) > speedAt('tilly', 60) + 1 && speedAt('tilly', 60 * 9) > speedAt('bubbles', 60 * 9) + 0.8, `1 s: bubbles ${speedAt('bubbles', 60).toFixed(1)} tilly ${speedAt('tilly', 60).toFixed(1)}; 9 s: ${speedAt('bubbles', 540).toFixed(1)} ${speedAt('tilly', 540).toFixed(1)}`]
  })

  test('braking stops the kart, then it backs up', () => {
    const race = open()
    run(race, 60 * 4)
    run(race, 60 * 1, { accel: 0, brake: 1 })
    const stopped = race.karts[0].speed
    run(race, 60 * 2, { accel: 0, brake: 1 })
    return [stopped <= 0.5 && race.karts[0].speed < -4, `after braking ${stopped.toFixed(1)}, then ${race.karts[0].speed.toFixed(1)}`]
  })

  test('a hop while steering starts a drift; holding it charges blue then gold; letting go boosts', () => {
    const race = open()
    const k = race.karts[0]
    run(race, 60 * 4)
    const fx = run(race, 30, { steer: 1, drift: true })
    const drifting = k.drift === 1
    let blueAt = 0
    let goldAt = 0
    for (let i = 0; i < 200 && !goldAt; i++) {
      run(race, 1, { steer: 1, drift: true })
      if (!blueAt && k.driftLevel === 1) blueAt = i
      if (k.driftLevel === 2) goldAt = i
    }
    const fx2 = run(race, 2, { steer: 0, drift: false })
    return [drifting && fx & FX.hop && fx & FX.driftStart && blueAt > 20 && goldAt > blueAt && k.boostT > 40 && !!(fx2 & FX.miniBoost), `drift ${drifting ? 1 : 0}, blue after ${blueAt} ticks, gold after ${goldAt}, boost ${k.boostT} ticks`]
  })

  test('a drift turns tighter steering into it than out of it', () => {
    const turned = (steer) => {
      const race = open()
      const k = race.karts[0]
      run(race, 60 * 4)
      run(race, 24, { steer: 1, drift: true })
      const yaw = k.yaw
      run(race, 40, { steer, drift: true })
      return k.yaw - yaw
    }
    const tight = turned(1)
    const wide = turned(-1)
    return [tight > wide * 2 && wide > 0, `into ${tight.toFixed(2)} rad, out ${wide.toFixed(2)} rad in 40 ticks`]
  })

  test('letting go of a drift too soon gives nothing', () => {
    const race = open()
    run(race, 60 * 4)
    run(race, 40, { steer: 1, drift: true })
    run(race, 2)
    return [race.karts[0].boostT === 0, `boost ${race.karts[0].boostT}`]
  })

  test('rough ground halves the speed; a boost carries across it', () => {
    const race = open()
    const k = race.karts[0]
    run(race, 60 * 3)
    // Onto the rough, still pointing down the road.
    put(race, 0, k.idx, { lat: race.course.hw[k.idx] + 8, speed: k.speed })
    run(race, 60 * 2)
    const rough = k.speed
    k.boostT = 90
    k.boostPow = TUNING.shinePow
    run(race, 60)
    return [rough < TUNING.topSpeed[1] * 0.62 && k.speed > TUNING.topSpeed[1] * 1.1, `rough ${rough.toFixed(1)}, boosted on rough ${k.speed.toFixed(1)}`]
  })

  test('the gas pressed just before GO is a rocket start; held all along is not', () => {
    const start = (heldTicks) => {
      const race = createRace({ mode: 'race', track: 'lubbock', speedClass: 1, laps: 3, seed: 2, racers: [{ char: 'maxx', control: 'human', slot: 0, name: 'x' }] }, buildTrackCourse(TEST.flat), true)
      race.phase = 'countdown'
      race.phaseT = 0
      const k = race.karts[0]
      for (let i = 0; i < TUNING.countdownT + 2; i++) {
        k.input.accel = i >= TUNING.countdownT - heldTicks ? 1 : 0
        stepRace(race)
      }
      return k.boostT
    }
    const good = start(10)
    const lazy = start(TUNING.countdownT)
    return [good > 40 && lazy === 0, `pressed 10 ticks before: boost ${good}; held throughout: ${lazy}`]
  })

  test('a walled stretch keeps a kart on the road', () => {
    const race = open('features')
    const c = race.course
    const k = put(race, 0, at(race, 0.07), { speed: 20, turn: 0.9 })
    let worst = -Infinity
    for (let t = 0; t < 120; t++) {
      run(race, 1, { steer: 1 })
      worst = Math.max(worst, Math.abs(k.lat) - c.hw[k.idx])
    }
    return [worst < 0, `closest to the edge: ${(-worst).toFixed(2)} m inside`]
  })

  test('off a cliff edge a kart falls and is set back on the road', () => {
    const race = open('features')
    const c = race.course
    // Aimed left, at the drop.
    const k = put(race, 0, at(race, 0.48), { speed: 22, turn: 1.2 })
    let fell = false
    let rescued = false
    for (let t = 0; t < 400; t++) {
      const fx = run(race, 1, { accel: rescued ? 0 : 1 })
      if (fx & FX.fall) fell = true
      if (fx & FX.rescue) rescued = true
    }
    return [fell && rescued && k.rescueT === 0 && k.grounded && Math.abs(k.lat) < c.hw[k.idx], `fell ${fell}, rescued ${rescued}, back at lat ${k.lat.toFixed(1)}`]
  })

  test('ice lets go of a turning kart', () => {
    const slide = (frac) => {
      const race = open('features')
      const k = put(race, 0, at(race, frac), { speed: 26 })
      let most = 0
      for (let t = 0; t < 40; t++) {
        run(race, 1, { steer: 1 })
        most = Math.max(most, Math.abs(k.slip))
      }
      return most
    }
    const ice = slide(0.6)
    const dry = slide(0.9)
    return [ice > dry * 1.6, `sideways slide on ice ${ice.toFixed(1)} m/s, on dry road ${dry.toFixed(1)}`]
  })

  // ---------------------------------------------------------------- hills

  test('a climb slows a kart a little and the way down speeds it up', () => {
    const race = open('hills')
    const k = put(race, 0, at(race, 0.38), { speed: race.top })
    let up = 0
    let down = 0
    let steepUp = 0
    let steepDown = 0
    for (let t = 0; t < 60 * 20 && k.idx < at(race, 0.69); t++) {
      run(race, 1, follow(race))
      const slope = race.course.slope[k.idx]
      // The last reading on each slope: by then the kart has settled to it.
      if (slope > 0.1 && k.grounded) {
        up = k.speed
        steepUp = slope
      }
      if (slope < -0.1 && k.grounded) {
        down = k.speed
        steepDown = slope
      }
    }
    const top = TUNING.topSpeed[1]
    return [up < top * 0.97 && up > top * 0.88 && down > top * 1.03 && down < top * 1.12, `top ${top}; up ${(steepUp * 100).toFixed(0)}% at ${up.toFixed(1)}, down ${(-steepDown * 100).toFixed(0)}% at ${down.toFixed(1)}`]
  })

  test('a sharp crest throws a fast kart, and it comes down once and stays down', () => {
    const reps = [0, 1, 2].map((cls) => surveyHills(TEST.hills, cls))
    const ok = reps.every((r) => r.bounces === 0) && reps[2].crests.length >= 1 && reps[2].crests[0].time > 0.25
    return [ok, reps.map((r) => `class ${r.cls}: ${r.crests.map((c) => `${c.time.toFixed(2)} s, ${c.dist.toFixed(0)} m, ${c.peak.toFixed(1)} m up`).join('; ') || 'stays down'} (${r.bounces} bounces)`).join(' | ')]
  })

  test('a kart running down a steady hill stays on the ground', () => {
    const race = open('hills', { cls: 2 })
    // From the level top, over the brow and down the 12%.
    const k = put(race, 0, at(race, 0.56), { speed: race.top })
    let air = 0
    let ticks = 0
    for (let t = 0; t < 60 * 6 && k.idx < at(race, 0.69); t++) {
      run(race, 1, follow(race))
      ticks++
      if (!k.grounded) air++
    }
    return [air === 0 && ticks > 60, `${air} of ${ticks} ticks in the air on the way down`]
  })

  test('a hop is the same hop on a hill as on the flat', () => {
    const hop = (track, frac) => {
      const race = open(track)
      const k = put(race, 0, at(race, frac), { speed: 26 })
      run(race, 20, follow(race))
      run(race, 1, { drift: true })
      let air = 1
      while (!k.grounded && air < 200) {
        run(race, 1)
        air++
      }
      return air
    }
    const flat = hop('flat', 0.45)
    const up = hop('hills', 0.45)
    const down = hop('hills', 0.61)
    return [Math.abs(up - flat) <= 4 && Math.abs(down - flat) <= 4 && flat > 8, `ticks in the air: flat ${flat}, uphill ${up}, downhill ${down}`]
  })

  // ---------------------------------------------------------------- ramps

  test('a kart climbs the wedge, flies off its lip for about a second and lands with a thump', () => {
    const race = open('jumps')
    const c = race.course
    const r = c.ramps[0]
    const k = put(race, 0, r.idx0 - 40 / stepM(race), { speed: race.top })
    let climbed = 0
    while (k.grounded && (r.idx1 - k.idx + c.n) % c.n < 200) {
      run(race, 1, follow(race))
      if (k.grounded) climbed = Math.max(climbed, k.y - c.py[k.idx])
    }
    const res = jump(race, 0)
    const ok = near(climbed, r.height, 0.5) && res.launched && res.landed && near(res.air / 60, 0.95, 0.12) && res.peak > 2.5 && res.dist > 22 && res.fx & FX.land && res.fx & FX.boost && res.onRoad
    return [ok, `climbed ${climbed.toFixed(2)} m of ${r.height.toFixed(2)}; ${(res.air / 60).toFixed(2)} s in the air, ${res.dist.toFixed(1)} m, ${res.peak.toFixed(1)} m up, thump ${!!(res.fx & FX.land)}`]
  })

  test('the more power, the bigger the flight; the faster the class, the longer', () => {
    const times = [0, 1, 2].map((ri) => jump(open('powers'), ri).air / 60)
    const dists = [0, 1, 2].map((cls) => jump(open('powers', { cls }), 1).dist)
    const ok = near(times[0], 0.69, 0.1) && near(times[1], 0.95, 0.1) && near(times[2], 1.34, 0.12) && dists[0] < dists[1] - 3 && dists[1] < dists[2] - 3
    return [ok, `power 0.6, 1, 1.6: ${times.map((t) => t.toFixed(2)).join(', ')} s; power 1 at each class: ${dists.map((d) => d.toFixed(0)).join(', ')} m`]
  })

  test('a kart that dawdles over a plain ramp gets a small hop, not the full throw', () => {
    const slow = jump(open('powers'), 1, { from: 10, speed: 6, ground: { accel: 0.2 } })
    const fast = jump(open('powers'), 1)
    return [slow.launched && slow.landed && slow.air < fast.air * 0.7 && slow.peak < fast.peak * 0.75, `at a dawdle ${(slow.air / 60).toFixed(2)} s and ${slow.peak.toFixed(1)} m up; at speed ${(fast.air / 60).toFixed(2)} s and ${fast.peak.toFixed(1)} m`]
  })

  test('steering is mostly locked in the air', () => {
    const res = jump(open('powers'), 1, { air: { steer: 1 } })
    const race = open()
    const k = race.karts[0]
    run(race, 60 * 3)
    const yaw = k.yaw
    run(race, res.air, { steer: 1 })
    const ground = Math.abs(k.yaw - yaw)
    const air = Math.abs(res.yaw1 - res.yaw0)
    return [res.launched && air < 0.35 && air > 0.02 && ground > air * 3, `full lock for ${res.air} ticks: ${air.toFixed(2)} rad in the air, ${ground.toFixed(2)} rad on the road`]
  })

  test('there are no brakes in the air', () => {
    const res = jump(open('powers'), 1, { air: { accel: 0, brake: 1 } })
    const free = jump(open('powers'), 1, { air: { accel: 0 } })
    return [res.landed && near(res.dist, free.dist, 0.5) && res.dist > 24, `braking all the way through the flight: ${res.dist.toFixed(1)} m; coasting: ${free.dist.toFixed(1)} m`]
  })

  test('the hop button at the lip is a trick: it pays a boost on landing; a plain jump pays none', () => {
    const fly = (trick) => {
      const race = open('powers')
      const k = race.karts[0]
      let pressed = false
      const res = jump(race, 1, {
        ground: (_i, kk) => {
          const press = trick && kk.rampOn >= 0 && !pressed
          if (press) pressed = true
          return { ...follow(race)(0, kk), drift: press }
        },
      })
      return { res, boost: k.boostT, speed: k.speed }
    }
    const plain = fly(false)
    const trick = fly(true)
    // The button on a ramp is no hop.
    const ok = trick.res.fx & FX.trick && trick.res.fx & FX.miniBoost && !(trick.res.fx & FX.hop) && trick.boost >= TUNING.trickBoostT - 1 && plain.boost === 0 && !(plain.res.fx & FX.trick) && !(plain.res.fx & FX.miniBoost)
    return [ok, `boost on landing: with the trick ${trick.boost} ticks, without ${plain.boost}`]
  })

  test('the trick can still be called just after the lip, but not half way through the flight', () => {
    const fly = (when) => {
      const race = open('powers')
      const res = jump(race, 1, { air: (_i, k) => ({ steer: 0, drift: k.jump === when }) })
      return { res, boost: race.karts[0].boostT }
    }
    const early = fly(6)
    const late = fly(30)
    return [early.boost > 40 && !!(early.res.fx & FX.trick) && late.boost === 0 && !(late.res.fx & FX.trick), `called 6 ticks out: boost ${early.boost}; 30 ticks out: boost ${late.boost}`]
  })

  test('a drift carried up a ramp pays out at the lip and the kart flies straight', () => {
    const race = open('powers')
    const k = race.karts[0]
    const r = race.course.ramps[1]
    const res = jump(race, 1, { from: 0, speed: race.top })
    // The same again, set drifting with gold sparks just before the wedge.
    put(race, 0, r.idx0 - 1, { speed: race.top })
    Object.assign(k, { drift: 1, driftLevel: 2, driftCharge: 200, driftHeld: true })
    let fx = 0
    let yaw0 = null
    let turned = 0
    for (let t = 0; t < 200; t++) {
      fx |= run(race, 1, { steer: 0.2, drift: true })
      if (k.jump > 0) {
        yaw0 ??= k.yaw
        turned = Math.abs(k.yaw - yaw0)
      } else if (yaw0 !== null) break
    }
    return [res.launched && fx & FX.jump && fx & FX.miniBoost && k.drift === 0 && turned < 0.2, `launched ${!!(fx & FX.jump)}, drift paid ${!!(fx & FX.miniBoost)}, turned ${turned.toFixed(2)} rad in the air`]
  })

  test('the back of a lip is a wall, and so is the side of a wedge', () => {
    const race = open('jumps')
    const c = race.course
    const r = c.ramps[0]
    // Backing into the lip from beyond it.
    const k = put(race, 0, r.idx1 + 5, { speed: -8 })
    let top = 0
    for (let t = 0; t < 120; t++) {
      run(race, 1, { accel: 0, brake: 1 })
      top = Math.max(top, k.y - c.py[k.idx])
    }
    const behind = (k.idx - r.idx1 + c.n) % c.n < 40
    // Driving at the high side of the narrow ramp from the road beside it.
    const n = c.ramps[2]
    const o = put(race, 0, n.idx1 - 2, { lat: n.lat0 - 2.5, speed: 10, turn: 0.9 })
    let side = 0
    let fx = 0
    for (let t = 0; t < 40; t++) {
      fx |= run(race, 1, { accel: 1 })
      side = Math.max(side, o.y - c.py[o.idx])
    }
    return [top < 0.3 && behind && side < 0.3 && !(fx & FX.jump), `backing into the lip it rose ${top.toFixed(2)} m; driving at the wedge's side it rose ${side.toFixed(2)} m`]
  })

  test('a narrow ramp is a choice: on it a kart flies, beside it the kart drives on', () => {
    const race = open('jumps')
    const r = race.course.ramps[2]
    const on = jump(race, 2, { from: 20, lat: (r.lat0 + r.lat1) / 2 })
    const beside = jump(open('jumps'), 2, { from: 20, lat: r.lat0 - 3, ticks: 150 })
    return [on.launched && on.landed && on.onRoad && !beside.launched && !beside.fell, `on it: flew ${on.dist.toFixed(0)} m; beside it: launched ${beside.launched}`]
  })

  test('the low side of a wedge lifts a kart onto it without throwing it', () => {
    // Into the side of the narrow ramp from the road beside it, at every point along it and at three angles.
    let worst = 0
    let longest = 0
    let runs = 0
    let flew = 0
    const nominal = Math.round((TUNING.jumpAir0 + TUNING.jumpAirK * 0.8) * 60)
    for (let back = -1; back <= 7; back++) {
      for (const turn of [0.15, 0.3, 0.5]) {
        const race = open('jumps')
        const c = race.course
        const r = c.ramps[2]
        const k = put(race, 0, r.idx0 - back, { lat: r.lat0 - 1.2, speed: 26, turn })
        let air = 0
        let jumped = false
        for (let t = 0; t < 110; t++) {
          if (run(race, 1, { steer: 0 }) & FX.jump) jumped = true
          if (!k.grounded) {
            air++
            // A kart the lip did not throw has no business above the lip.
            if (!jumped) worst = Math.max(worst, k.y - c.py[k.idx] - r.height)
          }
        }
        runs++
        if (jumped) flew++
        longest = Math.max(longest, air)
      }
    }
    return [worst < 0.6 && longest <= nominal + 5 && flew > 3 && flew < runs, `${runs} ways onto it: ${flew} went on to fly off the lip; nothing else rose more than ${Math.max(0, worst).toFixed(2)} m over the lip; longest time in the air ${longest} ticks (a flight is ${nominal})`]
  })

  test('a ramp on a hill flies as it does on the flat, and the course knows where each class comes down', () => {
    const out = []
    let ok = true
    for (const [track, ris] of [
      ['powers', [0, 1, 2]],
      ['hillRamps', [0, 1]],
    ]) {
      for (const ri of ris) {
        for (const cls of [0, 1, 2]) {
          const race = open(track, { cls })
          const r = race.course.ramps[ri]
          const res = jump(race, ri)
          const want = TUNING.jumpAir0 + TUNING.jumpAirK * r.power
          if (!res.landed || !near(res.air / 60, want, 0.1) || !near(res.dist, r.reach[cls], 3)) ok = false
          if (cls === 1) out.push(`${track} ${ri + 1} (${(race.course.slope[r.idx1] * 100).toFixed(0)}%): ${(res.air / 60).toFixed(2)} s, ${res.dist.toFixed(0)} m (reckoned ${r.reach[1].toFixed(0)})`)
        }
      }
    }
    return [ok, out.join('; ')]
  })

  test('the button held through a flight lands the kart in a drift if it is steering, and straight if it is not', () => {
    const land = (steer) => {
      const race = open('powers')
      const k = race.karts[0]
      const res = jump(race, 1, {
        ground: (_i, kk) => ({ ...follow(race)(0, kk), drift: kk.rampOn >= 0 }),
        air: { steer, drift: true },
      })
      return { res, drift: k.drift, boost: k.boostT }
    }
    const turning = land(0.8)
    const straight = land(0)
    const ok = turning.res.landed && turning.drift === 1 && turning.res.fx & FX.driftStart && turning.boost > 40 && straight.res.landed && straight.drift === 0 && !(straight.res.fx & FX.driftStart)
    return [ok, `steering left: drift ${turning.drift}, trick boost ${turning.boost}; hands off: drift ${straight.drift}`]
  })

  // ---------------------------------------------------------------- gaps

  test('a kart that drives round a ramp into its gap falls, and is set down with a run-up that carries it across', () => {
    const race = open('gaps')
    const c = race.course
    const r = c.ramps[1]
    const k = put(race, 0, r.idx0 - 6, { lat: c.hw[r.idx1] + 2.6, speed: 16 })
    let fell = false
    let rescued = false
    for (let t = 0; t < 300 && !rescued; t++) {
      const fx = run(race, 1, { accel: 0.6 })
      if (fx & FX.fall) fell = true
      if (fx & FX.rescue) rescued = true
    }
    const back = ((r.idx0 - k.idx + c.n) % c.n) * stepM(race)
    // Now only the accelerator: no steering, as a new player might.
    let launched = false
    let fellAgain = false
    for (let t = 0; t < 60 * 12 && (!launched || !k.grounded); t++) {
      const fx = run(race, 1, { accel: 1 })
      if (fx & FX.jump) launched = true
      if (fx & (FX.fall | FX.rescue) && k.rescueT === 0) fellAgain = true
    }
    const across = (k.idx - r.idx1 + c.n) % c.n >= gapLen(race, r)
    return [fell && rescued && near(back, TUNING.rampRunUp, 2) && launched && !fellAgain && across && k.grounded, `fell ${fell}, set down ${back.toFixed(0)} m before the wedge, then launched ${launched} and across ${across}`]
  })

  test('a kart that falls into a gap drops out of sight in it: it does not glide on under the far side', () => {
    const g = newGroundSample()
    let under = 0
    let falls = 0
    // Round the ramp on the rough at three speeds, the fastest with a boost on; and into the gap backwards from the far side.
    for (const [speed, boost, far] of [
      [14, 0, false],
      [28, 0, false],
      [44, TUNING.shinePow, false],
      [-9, 0, true],
    ]) {
      const race = open('gaps', { cls: 2 })
      const c = race.course
      const r = c.ramps[1]
      const k = far ? put(race, 0, r.land + 6, { speed }) : put(race, 0, r.idx0 - 6, { lat: c.hw[r.idx1] + 2.6, speed })
      if (boost) Object.assign(k, { boostT: 300, boostPow: boost })
      for (let t = 0; t < 400; t++) {
        const fx = run(race, 1, far ? { accel: 0, brake: 1 } : { accel: 1 })
        if (fx & FX.fall) falls++
        if (fx & FX.rescue) break
        if (k.fallT > 0) {
          c.sample(k.x, k.z, k.idx, g)
          if (!g.hole && k.y < g.y - 1) under++
        }
      }
    }
    return [falls === 4 && under === 0, `${falls} of 4 fell; ticks spent under solid ground: ${under}`]
  })

  test('a ramp over a gap carries every kart that reaches its lip: any racer, any class, however it arrives', () => {
    // Every way of getting to the lip that could leave a kart short.
    const ways = {
      'flat out': {},
      'at a crawl': { from: -4, speed: 0, ground: { accel: 0.1 } },
      'from a stop on the wedge': { from: -2, speed: 0 },
      'from where a rescue sets it down': { from: TUNING.rampRunUp, speed: 0 },
      'from where a rescue sets it down, with no steering': { from: TUNING.rampRunUp, speed: 0, ground: { steer: 0 } },
      'barely moving': { from: 6, speed: 3, ground: { accel: 0.03 } },
      'brakes on in the air': { air: { accel: 0, brake: 1 } },
      'full left lock': { air: { steer: 1 } },
      'full right lock': { air: { steer: -1 } },
      'askew to the left': { from: -5, lat: 1, speed: 9, turn: 0.8, ground: { steer: 0 } },
      'askew to the right': { from: -5, lat: -1, speed: 9, turn: -0.8, ground: { steer: 0 } },
      'along the left edge': { lat: 7.2 },
      'along the right edge': { lat: -7.2 },
      'half off the left edge of the road': { lat: 8.9 },
      'in at the side of the wedge from the left shoulder': { from: -3, lat: 10.4, speed: 14, turn: -0.6, ground: { steer: 0 } },
      'in at the side of the wedge from the right shoulder': { from: -3, lat: -10.4, speed: 14, turn: 0.6, ground: { steer: 0 } },
      'spun out at the lip': { mid: (k, t) => t === 0 && (k.spinT = 66) },
      'hit by a mud storm in the air': { mid: (k, t) => t === 8 && ((k.mudT = 300), (k.speed *= 0.6)) },
      'stopped dead in the air': { mid: (k, t) => t === 12 && ((k.speed = 0), (k.slip = 6)) },
      'knocked straight down in the air': { mid: (k, t) => t === 6 && (k.vy = -40) },
      'with a boost on': { boost: TUNING.shinePow },
      'backing over the lip, nose to the rear': { from: -5, speed: -6, turn: Math.PI, ground: { steer: 0, accel: 0, brake: 1 } },
      'in a hop as it reaches the wedge': { from: 3, ground: { steer: 0, drift: true } },
      'shoved hard sideways in the air': { mid: (k, t) => t === 2 && (k.slip = 14) },
    }
    let runs = 0
    const bad = []
    // Runs that needed the last resort (held up at road level to the far edge), and runs that came down off the road.
    const skims = {}
    let wide = 0
    const check = (track, cls, char, ri, how, opts) => {
      const race = open(track, { cls })
      race.karts[0].char = char
      const res = jump(race, ri, opts)
      runs++
      if (!res.launched || !res.landed || res.fell || res.rescued || !res.across) bad.push(`${track} ramp ${ri + 1} class ${cls} ${char} ${how}: launched ${res.launched} landed ${res.landed} fell ${res.fell}`)
      if (res.skim) skims[how] = (skims[how] ?? 0) + 1
      // (One that left from beside the road comes down beside it.)
      if (!res.onRoad && !/shoulder|half off/.test(how)) wide++
    }
    for (const cls of [0, 1, 2]) for (const char of chars) for (const ri of [0, 1, 2]) for (const [how, opts] of Object.entries(ways)) check('gaps', cls, char, ri, how, opts)
    // And with the far side higher than the lip, and lower.
    for (const cls of [0, 2]) for (const char of ['tilly', 'bubbles']) for (const ri of [0, 1]) for (const [how, opts] of Object.entries(ways)) check('hillGaps', cls, char, ri, how, opts)
    // Only a kart knocked out of the sky needs holding up, and it is: every other arrival flies the gap on its own arc.
    const held = Object.keys(skims).filter((how) => how !== 'knocked straight down in the air')
    return [bad.length === 0 && held.length === 0 && wide === 0 && skims['knocked straight down in the air'] > 0, bad.length ? `${bad.length} of ${runs} fell short: ${bad.slice(0, 4).join('; ')}` : `${runs} jumps, all across and down on the road; held up to the far edge: ${JSON.stringify(skims)}`]
  })

  test('two karts that collide over a gap both get across', () => {
    const bad = []
    let bumps = 0
    for (const cls of [0, 1, 2]) {
      for (const ri of [0, 1, 2]) {
        const race = open('gaps', { cls })
        const c = race.course
        const r = c.ramps[ri]
        const o = race.karts[1]
        o.control = 'cpu'
        // Ten ticks out, a second kart is in the air right in front of the first, going a third of its speed.
        const res = jump(race, ri, {
          mid: (k, t) => {
            if (t !== 10) return
            Object.assign(o, { x: k.x + Math.sin(k.yaw) * 1.9, z: k.z + Math.cos(k.yaw) * 1.9, y: k.y, vy: k.vy, yaw: k.yaw, speed: k.speed * 0.3, slip: 0, grounded: false, jump: k.jump, jumpV: k.jumpV, idx: k.idx, rampOn: -1, fallT: 0 })
          },
        })
        let bumped = !!(res.fx & FX.bump)
        let oFell = false
        for (let t = 0; t < 240 && !(o.grounded && o.jump === 0 && (o.idx - r.idx1 + c.n) % c.n >= gapLen(race, r)); t++) {
          const fx = run(race, 1)
          if (o.fx & (FX.fall | FX.rescue) || o.rescueT > 0) oFell = true
          bumped ||= !!(fx & FX.bump)
        }
        const oAcross = o.grounded && (o.idx - r.idx1 + c.n) % c.n >= gapLen(race, r)
        if (bumped) bumps++
        if (!res.across || res.fell || oFell || !oAcross) bad.push(`class ${cls} ramp ${ri + 1}: first across ${res.across}, second across ${oAcross}`)
      }
    }
    // Where both are already at the slowest a gap lets a kart fly, they only nudge: no bump is heard.
    return [bad.length === 0 && bumps >= 6, bad.length ? bad.join('; ') : `nine meetings in the air (${bumps} hard enough to hear), eighteen karts across`]
  })

  test('a rescue never sets a kart down on a ramp or in its gap, and past a gap it sets it down on the far side', () => {
    const bad = []
    for (const track of ['gaps', 'jumps', 'hillGaps']) {
      const race = open(track)
      const c = race.course
      const k = race.karts[0]
      const run0 = Math.round(TUNING.rampRunUp / stepM(race))
      for (const r of c.ramps) {
        for (let d = -run0 - 12; d <= gapLen(race, r) + 12; d++) {
          const safe = (r.idx1 + d + c.n) % c.n
          const spotIdx = rescueSpot(c, safe)
          const half = Math.floor(c.n / 2)
          const rel = ((spotIdx - r.idx1 + 2 * c.n + half) % c.n) - half
          const onWedge = rel > -(r.len / stepM(race)) - 1 && rel <= 0
          const inGap = r.gap > 0 && rel > 0 && rel < gapLen(race, r) + 1
          const shortRun = r.gap > 0 && rel <= 0 && rel > -(r.len / stepM(race)) - run0 + 1
          if (onWedge || inGap || shortRun) bad.push(`${track}: last safe at lip${d >= 0 ? '+' : ''}${d} gives lip${rel >= 0 ? '+' : ''}${rel}`)
          if (r.gap > 0 && d >= gapLen(race, r) && rel < gapLen(race, r)) bad.push(`${track}: a kart that had crossed (lip+${d}) is set down before the gap`)
        }
      }
      // And really dropped there: it comes to rest on the road.
      for (const r of c.ramps) {
        for (const d of [-6, -1, 0, 2, gapLen(race, r), gapLen(race, r) + 1]) {
          k.safeIdx = (r.idx1 + d + c.n) % c.n
          rescueKart(c, k)
          let again = false
          for (let t = 0; t < 260; t++) {
            const fx = run(race, 1, { accel: 0 })
            if (t > 2 && fx & (FX.fall | FX.rescue)) again = true
          }
          if (again || !k.grounded) bad.push(`${track}: dropped from lip${d >= 0 ? '+' : ''}${d}, it fell again`)
        }
      }
    }
    return [bad.length === 0, bad.length ? `${bad.length}: ${bad.slice(0, 3).join('; ')}` : 'every spot from a run-up before each ramp to beyond its gap']
  })

  test('a kart that backs into a gap from the far side falls and is set down on the far side', () => {
    const race = open('gaps')
    const c = race.course
    const r = c.ramps[1]
    const k = put(race, 0, r.land + 6, { speed: 0 })
    let fell = false
    for (let t = 0; t < 400 && k.rescueT === 0; t++) if (run(race, 1, { accel: 0, brake: 1 }) & FX.fall) fell = true
    run(race, 200, { accel: 0 })
    const beyond = (k.idx - r.idx1 + c.n) % c.n
    return [fell && k.grounded && beyond >= gapLen(race, r) && beyond < gapLen(race, r) + 10, `fell ${fell}; set down ${((beyond - gapLen(race, r)) * stepM(race)).toFixed(0)} m past the far edge`]
  })

  test("a guest's own kart in a network game jumps a gap just the same", () => {
    const race = open('gaps', { authority: false })
    const res = jump(race, 1)
    const slow = jump(race, 1, { from: -4, speed: 0, ground: { accel: 0.1 } })
    return [res.launched && res.across && !res.fell && slow.launched && slow.across && !slow.fell, `flat out: across ${res.across}; at a crawl: across ${slow.across}`]
  })

  // ---------------------------------------------------------------- CPU racers and ramps

  test('CPU racers take a ramp that spans the road every lap, jump the gap, and some call the trick', () => {
    const out = []
    let ok = true
    for (const cls of [0, 1, 2]) {
      const course = buildTrackCourse(TEST.jumps)
      const race = createRace({ mode: 'race', track: 'lubbock', speedClass: cls, laps: 3, seed: 21 + cls, racers: chars.map((char) => ({ char, control: 'cpu', slot: -1, name: char })) }, course, true)
      const jumps = chars.map(() => [0, 0, 0])
      let falls = 0
      let tricks = 0
      let knocks = 0
      while (!race.over && race.tick < 60 * 60 * 5) {
        stepRace(race)
        for (const k of race.karts) {
          if (k.fx & FX.jump && !k.finished) {
            let best = 0
            course.ramps.forEach((r, i) => {
              if ((k.idx - r.idx1 + course.n) % course.n < (k.idx - course.ramps[best].idx1 + course.n) % course.n) best = i
            })
            jumps[k.id][best]++
          }
          if (k.fx & FX.fall) falls++
          if (k.fx & FX.trick) tricks++
          // The only walls on this track are the sides and backs of the ramps.
          if (k.fx & FX.wall) knocks++
          k.fx = 0
        }
      }
      const whole = jumps.every((j) => j[0] >= 3 && j[1] >= 3)
      const narrow = jumps.reduce((s, j) => s + j[2], 0)
      const home = race.karts.every((k) => k.finished)
      if (!home || !whole || falls > 1 || tricks === 0 || narrow === 0 || narrow >= 18 || knocks > 2) ok = false
      out.push(`class ${cls}: home ${home}, plain ${jumps.map((j) => j[0]).join('')}, gap ${jumps.map((j) => j[1]).join('')}, narrow ${narrow} of 18, falls ${falls}, tricks ${tricks}, knocks on a ramp's side ${knocks}`)
    }
    return [ok, out.join(' | ')]
  })

  test('CPU racers never plan to brake in the air', () => {
    const race = open('jumps', { cpu: true, cls: 2 })
    const c = race.course
    let bad = 0
    for (const r of c.ramps) {
      const to = Math.ceil(r.reach[2] / stepM(race))
      for (let i = 0; i < to; i++) if (race.plan[(r.idx1 + i) % c.n] > race.plan[(r.idx1 + i + 1) % c.n] + 1e-3) bad++
    }
    return [bad === 0, `${bad} samples under a flight where the plan asks for less speed than the one before`]
  })

  // ---------------------------------------------------------------- items

  test('driving through a box spins the roulette and hands over an item', () => {
    const race = open()
    const k = race.karts[0]
    const box = race.entities.find((e) => e.kind === 'box')
    Object.assign(k, { x: box.x, z: box.z, y: box.y, idx: box.idx })
    run(race, 2, { accel: 0 })
    const spinning = k.rouletteT > 0
    run(race, TUNING.rouletteT + 2, { accel: 0 })
    return [spinning && !!k.item && box.a > 0, `spinning ${spinning}, got ${k.item}, box away ${box.a} ticks`]
  })

  test('the item button stops the roulette early', () => {
    const race = open()
    const k = race.karts[0]
    k.rouletteT = TUNING.rouletteT
    k.rouletteItem = 'bubble'
    run(race, TUNING.rouletteMinT + 4, { accel: 0 })
    run(race, 2, { accel: 0, item: true })
    return [k.item === 'bubble' && k.rouletteT === 0, `item ${k.item}`]
  })

  test('the leader never draws the big equalisers; the back marker often does', () => {
    return [ITEM_ODDS[0][ITEM_IDS.indexOf('mud')] === 0 && ITEM_ODDS[0][ITEM_IDS.indexOf('wax')] === 0 && ITEM_ODDS[0][ITEM_IDS.indexOf('seeker')] === 0 && ITEM_ODDS[5][ITEM_IDS.indexOf('mud')] + ITEM_ODDS[5][ITEM_IDS.indexOf('wax')] >= 30, 'the table']
  })

  const give = (race, item) => {
    const k = race.karts[0]
    k.item = item
    k.itemN = item === 'shine3' || item === 'suds3' ? 3 : 1
    k.rouletteT = 0
    return k
  }
  const press = (race, extra = {}) => {
    run(race, 1, { item: true, ...extra })
    run(race, 1, { item: false, ...extra })
  }

  test('a row of boxes past a lip hangs in the flight, and a kart in the air picks one up', () => {
    const got = [0, 1, 2].map((cls) => {
      const race = open('jumps', { cls })
      const res = jump(race, 0)
      return !!(res.fx & FX.itemBox) && race.karts[0].rouletteT > 0
    })
    const c = buildTrackCourse(TEST.jumps)
    const row = c.boxes.filter((b) => b.lift > 0.5)
    const ground = c.boxes.filter((b) => b.lift === 0)
    return [got.every(Boolean) && row.length === 3 && ground.length === 4 && row.every((b) => b.lift > 2 && b.lift < 5), `picked up in the air at each class: ${got.join(', ')}; the row hangs ${row.map((b) => b.lift.toFixed(1)).join(', ')} m up`]
  })

  test('tire shine boosts; a triple boosts three times', () => {
    const race = open()
    run(race, 60 * 4)
    const k = give(race, 'shine')
    press(race)
    const one = k.boostT > 60 && k.item === null
    give(race, 'shine3')
    press(race)
    press(race)
    const left = k.itemN
    press(race)
    return [one && left === 1 && k.item === null, `single ${one}, left after two ${left}, then ${k.item}`]
  })

  test('a soap slick trails while held, drops on release, and spins whoever hits it', () => {
    const race = open()
    run(race, 60 * 3)
    const k = give(race, 'slick')
    run(race, 20, { item: true })
    const trailing = k.trailing
    run(race, 2)
    const slick = race.entities.find((e) => e.kind === 'slick')
    const dropped = !!slick && !k.trailing && k.item === null
    // Another kart drives onto it.
    const o = race.karts[1]
    Object.assign(o, { x: slick.x, z: slick.z, y: slick.y, grounded: true, safeT: 0 })
    run(race, 3)
    const spun = race.outbox.length > 0 || o.safeT > 0
    return [trailing && dropped && spun && !race.entities.includes(slick), `trailing ${trailing}, dropped ${dropped}, victim made safe for ${o.safeT} ticks`]
  })

  test('a slick let go in the air drops to the road; let go over a gap it is gone', () => {
    const drop = (track, ri, when) => {
      const race = open(track)
      const k = race.karts[0]
      Object.assign(k, { item: 'slick', trailing: true, itemHeld: true })
      let slick = null
      let sawAir = false
      jump(race, ri, {
        ground: (_i, kk) => ({ ...follow(race)(0, kk), item: true }),
        air: (_i, kk) => ({ steer: 0, item: kk.jump < when }),
        mid: () => {
          slick ??= race.entities.find((e) => e.kind === 'slick') ?? null
          if (slick && !slick.b) sawAir = true
        },
      })
      run(race, 90)
      return { slick, sawAir, there: !!slick && race.entities.includes(slick), c: race.course }
    }
    const road = drop('powers', 1, 30)
    const gap = drop('gaps', 2, 20)
    const onRoad = road.there && road.slick.b === 1 && near(road.slick.y, road.c.py[road.slick.idx], 0.3)
    return [road.sawAir && onRoad && gap.sawAir && !gap.there, `over the road: fell ${road.sawAir} and lies on it ${onRoad}; over the gap: still there ${gap.there}`]
  })

  test('a suds shot flies ahead and hits the kart in front', () => {
    const race = open()
    run(race, 30)
    const o = ahead(race, 1, 22, race.karts[0].lat)
    give(race, 'suds')
    press(race, { accel: 0 })
    let hit = false
    for (let t = 0; t < 60 && !hit; t++) {
      stepRace(race)
      hit = race.events.some((e) => e.t === 'hit' && e.kart === 1 && e.how === 'suds')
    }
    return [hit && o.safeT > 0, `hit ${hit}`]
  })

  test('held back, a suds shot goes out behind', () => {
    const race = open()
    run(race, 30)
    const k = give(race, 'suds')
    press(race, { accel: 0, back: true })
    const shot = race.entities.find((e) => e.kind === 'suds')
    const fx = Math.sin(k.yaw)
    const fz = Math.cos(k.yaw)
    return [!!shot && shot.vx * fx + shot.vz * fz < 0, shot ? 'flying backwards' : 'no shot']
  })

  test('a suds shot bounces off a wall', () => {
    const race = open('features')
    put(race, 0, at(race, 0.07), { turn: 0.7 })
    give(race, 'suds')
    press(race, { accel: 0 })
    const shot = race.entities.find((e) => e.kind === 'suds')
    const before = shot.a
    for (let t = 0; t < 50; t++) stepRace(race)
    return [shot.a < before && !shot.dead, `bounces left ${before} then ${shot.a}`]
  })

  test('a suds shot goes up a ramp, over its gap and hits a kart on the far side; it passes under a kart in the air', () => {
    const race = open('gaps')
    const c = race.course
    const r = c.ramps[1]
    put(race, 0, r.idx0 - 14)
    const o = put(race, 1, r.land + 12)
    give(race, 'suds')
    press(race, { accel: 0 })
    const shot = race.entities.find((e) => e.kind === 'suds')
    let hit = false
    let lowest = Infinity
    let highest = 0
    for (let t = 0; t < 90 && !hit; t++) {
      stepRace(race)
      if (race.entities.includes(shot)) {
        lowest = Math.min(lowest, shot.y - c.py[shot.idx])
        highest = Math.max(highest, shot.y - c.py[shot.idx])
      }
      hit = race.events.some((e) => e.t === 'hit' && e.kart === 1 && e.how === 'suds')
    }
    // A kart well up in its flight is out of a shot's way.
    const race2 = open()
    run(race2, 30)
    const up = ahead(race2, 1, 22, race2.karts[0].lat)
    up.y += 3.6
    up.grounded = false
    give(race2, 'suds')
    press(race2, { accel: 0 })
    let hit2 = false
    for (let t = 0; t < 60; t++) {
      stepRace(race2)
      hit2 ||= race2.events.some((e) => e.t === 'hit' && e.kart === 1)
    }
    return [hit && o.safeT > 0 && lowest > 0.3 && highest > r.height && !hit2, `across the gap: hit ${hit}, flew between ${lowest.toFixed(1)} and ${highest.toFixed(1)} m over the road's level; under a flying kart: hit ${hit2}`]
  })

  test('triple suds circle as a shield, then fire one at a time', () => {
    const race = open()
    run(race, 30)
    const k = give(race, 'suds3')
    press(race, { accel: 0 })
    const circling = k.orbit
    press(race, { accel: 0 })
    const shots = race.entities.filter((e) => e.kind === 'suds').length
    // A shot from behind is eaten by one of the two still circling.
    const o = race.karts[1]
    race.entities.push({ id: race.nextId++, kind: 'suds', x: k.x - Math.sin(k.yaw) * 6, y: k.y, z: k.z - Math.cos(k.yaw) * 6, vx: Math.sin(k.yaw) * 30, vz: Math.cos(k.yaw) * 30, yaw: k.yaw, owner: o.id, age: 30, life: 600, a: 3, b: 0, c: 0, idx: k.idx, dead: false })
    run(race, 20, { accel: 0 })
    return [circling === 3 && shots === 1 && k.orbit === 1 && k.spinT === 0, `circling ${circling}, fired ${shots}, left after blocking ${k.orbit}`]
  })

  test('a seeker sponge follows the road round a bend to the racer ahead', () => {
    const race = open()
    put(race, 0, at(race, 0.13))
    const o = ahead(race, 1, 90, 3)
    o.progress = 1000
    race.karts[0].rank = 2
    o.rank = 1
    give(race, 'seeker')
    press(race, { accel: 0 })
    let hit = false
    for (let t = 0; t < 60 * 6 && !hit; t++) {
      o.progress = 1000
      stepRace(race)
      hit = race.events.some((e) => e.t === 'hit' && e.kart === 1 && e.how === 'seeker')
    }
    return [hit, hit ? 'caught it round the bend' : 'never arrived']
  })

  test('a seeker sponge crosses a gap after its target, and climbs after one that is in the air', () => {
    const race = open('gaps')
    const c = race.course
    const r = c.ramps[1]
    put(race, 0, r.idx0 - 20)
    const o = put(race, 1, r.land + 30, { lat: 2 })
    o.progress = 5000
    race.karts[0].rank = 2
    o.rank = 1
    give(race, 'seeker')
    press(race, { accel: 0 })
    let hit = false
    for (let t = 0; t < 60 * 4 && !hit; t++) {
      o.progress = 5000
      stepRace(race)
      hit = race.events.some((e) => e.t === 'hit' && e.kart === 1 && e.how === 'seeker')
    }
    // The target hangs 3.6 m up, as at the top of a flight.
    const race2 = open()
    run(race2, 30)
    const up = ahead(race2, 1, 60, 0)
    up.y += 3.6
    up.grounded = false
    up.progress = 5000
    race2.karts[0].rank = 2
    up.rank = 1
    give(race2, 'seeker')
    press(race2, { accel: 0 })
    let hit2 = false
    for (let t = 0; t < 60 * 3 && !hit2; t++) {
      up.progress = 5000
      stepRace(race2)
      hit2 = race2.events.some((e) => e.t === 'hit' && e.kart === 1 && e.how === 'seeker')
    }
    return [hit && hit2, `across the gap: ${hit}; up after a flying kart: ${hit2}`]
  })

  test('a slick held out behind stops a seeker', () => {
    const race = open()
    run(race, 60)
    const k = race.karts[0]
    k.item = 'slick'
    k.trailing = true
    race.entities.push({ id: race.nextId++, kind: 'seeker', x: k.x - Math.sin(k.yaw) * 9, y: k.y, z: k.z - Math.cos(k.yaw) * 9, vx: 0, vz: 0, yaw: k.yaw, owner: 1, age: 60, life: 600, a: 0, b: 0, c: 0, idx: k.idx, dead: false })
    run(race, 30, { item: true })
    return [k.spinT === 0 && !k.trailing && !race.entities.some((e) => e.kind === 'seeker'), `spun ${k.spinT > 0}, slick gone ${!k.trailing}`]
  })

  test('hot wax shrugs off a hit, speeds the kart up and spins whoever it bumps', () => {
    const race = open()
    run(race, 60 * 3)
    const k = give(race, 'wax')
    const before = k.speed
    press(race)
    run(race, 90)
    const after = k.speed
    const faster = after > before * 1.15
    const shrugged = hitKart(race, k, 1, 'suds') && k.spinT === 0
    const o = ahead(race, 1, 2.0, k.lat)
    o.safeT = 0
    run(race, 4)
    return [faster && shrugged && o.safeT > 0, `speed ${before.toFixed(1)} to ${after.toFixed(1)}, bumped kart safe for ${o.safeT}`]
  })

  test('a mud storm slows everyone ahead and nobody behind', () => {
    const race = open()
    run(race, 30)
    give(race, 'mud')
    ahead(race, 1, 50)
    ahead(race, 3, 80)
    race.karts[3].shield = true
    run(race, 2, { accel: 0 })
    press(race, { accel: 0 })
    return [race.karts[1].mudT > 0 && race.karts[2].mudT === 0 && race.karts[3].mudT === 0 && !race.karts[3].shield, `ahead ${race.karts[1].mudT}, behind ${race.karts[2].mudT}, shielded ${race.karts[3].mudT}`]
  })

  test('a bubble shield soaks up one hit, and only one', () => {
    const race = open()
    run(race, 30)
    const k = give(race, 'bubble')
    press(race, { accel: 0 })
    const up = k.shield
    hitKart(race, k, 1, 'suds')
    const held = k.spinT === 0 && !k.shield
    k.safeT = 0
    hitKart(race, k, 1, 'suds')
    return [up && held && k.spinT > 0, `up ${up}, first hit absorbed ${held}, second spins ${k.spinT > 0}`]
  })

  test('a kart that has just been hit cannot be hit again at once', () => {
    const race = open()
    run(race, 30)
    const k = race.karts[0]
    hitKart(race, k, 1, 'suds')
    run(race, TUNING.spinT + 5)
    const again = hitKart(race, k, 1, 'suds')
    return [!again && k.spinT === 0, `second hit landed: ${again}`]
  })

  test('a kart hit in the air over a gap still lands on the far side, spun', () => {
    const race = open('gaps')
    const k = race.karts[0]
    let spun = false
    const res = jump(race, 1, {
      mid: (kk, t) => {
        if (t === 10) spun = hitKart(race, kk, 1, 'suds')
        if (t === 20) applyEffect(race, kk, { t: 'slow', mul: 0.6 })
      },
    })
    return [spun && res.across && !res.fell && k.spinT > 0, `hit ${spun}, across ${res.across}, still spinning on landing ${k.spinT > 0}`]
  })

  test('a kart in flight passes over an animal on the road; one on the ground is spun by it', () => {
    const race = open(oval({ hazards: [{ kind: 'snowman', at: 0.1 }] }))
    const c = race.course
    const idx = c.hazards[0].idx
    const o = put(race, 1, idx)
    o.y += 3.6
    o.grounded = false
    let high = false
    for (let t = 0; t < 10; t++) {
      stepRace(race)
      high ||= race.events.some((e) => e.t === 'hit' && e.kart === 1)
    }
    put(race, 1, idx)
    let low = false
    for (let t = 0; t < 10; t++) {
      stepRace(race)
      low ||= race.events.some((e) => e.t === 'hit' && e.kart === 1 && e.how === 'hazard')
    }
    return [!high && low, `3.6 m up: hit ${high}; on the road: hit ${low}`]
  })

  test('tucked in behind another kart, the slipstream slings you', () => {
    const race = open()
    run(race, 60 * 4, follow(race))
    const k = race.karts[0]
    let boosted = false
    for (let t = 0; t < TUNING.draftNeedT + 30 && !boosted; t++) {
      const o = ahead(race, 1, 7, k.lat)
      o.yaw = k.yaw
      run(race, 1, follow(race))
      boosted = k.boostT > 0
    }
    return [boosted, `boost ${k.boostT}`]
  })

  test('a heavy kart shoves a light one further than it is shoved', () => {
    const race = open()
    run(race, 30)
    const k = race.karts[0]
    k.char = 'tilly'
    race.karts[1].char = 'bubbles'
    race.karts[1].control = 'cpu'
    const o = ahead(race, 1, 1.6, k.lat)
    const x0 = k.x
    const z0 = k.z
    const ox = o.x
    const oz = o.z
    o.input.accel = 0
    race.phase = 'countdown'
    stepRace(race)
    const moved = Math.hypot(k.x - x0, k.z - z0)
    const shoved = Math.hypot(o.x - ox, o.z - oz)
    return [shoved > moved * 1.5, `truck moved ${moved.toFixed(2)} m, bubble ${shoved.toFixed(2)} m`]
  })

  // ---------------------------------------------------------------- races

  test('six CPU karts race three laps of every track and all finish', () => {
    const slow = []
    for (const id of Object.keys(TRACKS)) {
      const race = createRace({ mode: 'race', track: id, speedClass: 2, laps: 3, seed: 11, racers: chars.map((char) => ({ char, control: 'cpu', slot: -1, name: char })) }, buildTrackCourse(TRACKS[id]), true)
      while (!race.over && race.tick < 60 * 60 * 5) stepRace(race)
      if (!race.karts.every((k) => k.finished)) slow.push(id)
    }
    return [slow.length === 0, slow.length ? `not everyone finished: ${slow.join(', ')}` : `${Object.keys(TRACKS).length} tracks`]
  })

  test('a lap counts only once the whole way round, and backing over the line undoes it', () => {
    const race = open()
    const k = race.karts[0]
    run(race, 60 * 3)
    const first = k.lap
    // Reverse back across the line.
    put(race, 0, 2)
    run(race, 60 * 3, { accel: 0, brake: 1 })
    const backed = k.lap
    run(race, 60 * 4)
    return [first === 1 && backed === 0 && k.lap === 1 && k.maxLap === 1, `over the line ${first}, backed over it ${backed}, forward again ${k.lap}`]
  })

  test('laps and places count across jumps: a lap of ramps is a lap', () => {
    const race = open('jumps')
    const k = race.karts[0]
    let jumps = 0
    let fell = false
    // Kept left of the middle, so it meets the narrow ramp square on.
    const drive = follow(race, 3)
    for (let t = 0; t < 60 * 100 && k.lap < 3; t++) {
      const fx = run(race, 1, drive)
      if (fx & FX.jump) jumps++
      if (fx & FX.fall) fell = true
    }
    return [k.lap === 3 && jumps >= 4 && !fell && k.bestLap > 0 && k.rank === 1, `lap ${k.lap} after ${jumps} jumps, best lap ${(k.bestLap / 60).toFixed(1)} s, place ${k.rank}`]
  })

  test('the rubber band speeds CPU karts behind the player and slows those ahead', () => {
    const pace = (gap) => {
      const race = open('flat', { cpu: true })
      const k = race.karts[0]
      run(race, 60 * 8)
      const o = race.karts[1]
      let sum = 0
      let n = 0
      for (let t = 0; t < 60 * 10; t++) {
        k.progress = o.progress + gap
        Object.assign(k.input, { accel: 0 })
        stepRace(race)
        k.progress = o.progress + gap
        if (o.boostT === 0 && o.spinT === 0 && o.surface === 'road' && o.mudT === 0) {
          sum += o.speed
          n++
        }
      }
      return sum / Math.max(1, n)
    }
    const behind = pace(160)
    const ahead2 = pace(-160)
    return [behind > ahead2 * 1.06, `chasing ${behind.toFixed(1)} m/s, leading ${ahead2.toFixed(1)} m/s`]
  })

  test('whoever leads is held back a little, more the further clear they are; second place is not', () => {
    // The player's own kart at full speed down the road, the rest put `gap` metres behind it
    // (or, for `chaser`, one of them that far ahead).
    const pace = (gap, chaser = false) => {
      const race = open('flat')
      const k = race.karts[0]
      const steer = follow(race)
      let sum = 0
      let n = 0
      for (let t = 0; t < 60 * 14; t++) {
        const place = () => race.karts.forEach((o, i) => i > 0 && (o.progress = k.progress + (chaser && i === 1 ? gap : chaser ? -300 : -gap)))
        place()
        Object.assign(k.input, { accel: 1, brake: 0, drift: false, item: false, back: false }, steer(0, k))
        stepRace(race)
        place()
        if (t > 60 * 6 && k.boostT === 0 && k.surface === 'road' && Math.abs(race.course.curv[k.idx]) < 0.002) {
          sum += k.speed
          n++
        }
      }
      return sum / Math.max(1, n)
    }
    const level = pace(0)
    const half = pace(TUNING.leadRange / 2)
    const clear = pace(TUNING.leadRange * 3)
    const second = pace(TUNING.leadRange * 3, true)
    const ok = near(clear / level, 1 - TUNING.leadSlow, 0.008) && half < level && half > clear && near(second / level, 1, 0.005)
    return [ok, `level with second ${level.toFixed(2)} m/s, ${TUNING.leadRange / 2} m clear ${half.toFixed(2)}, well clear ${clear.toFixed(2)}, running second ${second.toFixed(2)}`]
  })

  test('first place draws the least: mostly a slick, seldom a boost or a shield, and less of both than second', () => {
    const share = (row, id) => ITEM_ODDS[row][ITEM_IDS.indexOf(id)] / ITEM_ODDS[row].reduce((a, b) => a + b, 0)
    const ok = share(0, 'slick') >= 0.5 && share(0, 'shine') + share(0, 'bubble') <= 0.15 && share(0, 'shine') < share(1, 'shine') && share(0, 'bubble') < share(1, 'bubble') && share(1, 'seeker') > share(2, 'seeker') - 0.01
    return [ok, `first: slick ${(share(0, 'slick') * 100).toFixed(0)}%, boost ${(share(0, 'shine') * 100).toFixed(0)}%, shield ${(share(0, 'bubble') * 100).toFixed(0)}%; second: seeker ${(share(1, 'seeker') * 100).toFixed(0)}%`]
  })

  // ---------------------------------------------------------------- the track checker

  test('the track checker passes good ramps and reports their flights', () => {
    const reps = [...surveyRamps(TEST.jumps), ...surveyRamps(TEST.gaps), ...surveyRamps(TEST.hillGaps), ...surveyRamps(TEST.powers)]
    const errors = reps.flatMap((r) => r.errors)
    const flown = reps.every((r) => r.flights.length === 3 && r.flights.every((f) => f.launched && f.dist > 8 && f.onRoad && !f.fell) && r.cleared)
    return [errors.length === 0 && flown, errors.length ? errors.slice(0, 3).join('; ') : `${reps.length} ramps, no complaints`]
  })

  test('the track checker refuses a ramp in a sharp bend, under a roof, on a bridge, by a wall end, or too near another', () => {
    const cases = {
      'in a bend': [oval({ ramps: [{ at: 0.27 }] }), /bend|turning/],
      'at the start of a bend': [oval({ ramps: [{ at: 0.192 }] }), /bend|off the road/],
      'a gap in a bend': [oval({ ramps: [{ at: 0.76, gap: 12 }] }), /bend|turning|off the road/],
      'under a tunnel': [oval({ ramps: [{ at: 0.1 }], tunnels: [{ from: 0.11, to: 0.14, kind: 'cave' }] }), /tunnel/],
      'on a bridge': [oval({ ramps: [{ at: 0.5, gap: 10 }], bridges: [{ from: 0.47, to: 0.55 }] }), /bridge/],
      'where a wall starts': [oval({ ramps: [{ at: 0.5 }], walls: [{ from: 0.51, to: 0.6 }] }), /wall/],
      'too near another ramp': [oval({ ramps: [{ at: 0.45 }, { at: 0.5 }] }), /too close/],
      'on the grid': [oval({ ramps: [{ at: 0.99 }] }), /start line/],
      'with an animal on it': [oval({ ramps: [{ at: 0.5 }], hazards: [{ kind: 'cow', at: 0.51 }] }), /cow/],
      'with a gap too long': [oval({ ramps: [{ at: 0.42, gap: 44 }] }), /too long/],
    }
    const missed = []
    for (const [name, [def, want]] of Object.entries(cases)) {
      const errors = surveyRamps(def).flatMap((r) => r.errors)
      if (!errors.some((e) => want.test(e))) missed.push(`${name} (${errors.length ? errors[0] : 'no complaint'})`)
    }
    // A wall along the whole of a jump is fine.
    const walled = surveyRamps(oval({ ramps: [{ at: 0.5, gap: 12 }], walls: [{ from: 0.4, to: 0.66 }] })).flatMap((r) => r.errors)
    return [missed.length === 0 && walled.length === 0, missed.length ? `not refused: ${missed.join('; ')}` : walled.length ? `a walled jump was refused: ${walled[0]}` : `${Object.keys(cases).length} bad ramps refused, a walled one allowed`]
  })

  // ---------------------------------------------------------------- battle

  test('in a battle a hit pops a balloon, and the third puts a kart out', () => {
    const race = open('flat', { mode: 'battle', arena: 'vacuumlot' })
    const o = race.karts[1]
    const start = o.balloons
    for (let n = 0; n < 3; n++) {
      o.safeT = 0
      hitKart(race, o, 0, 'suds')
    }
    return [start === 3 && o.balloons === 0 && o.out && race.karts[0].hits === 3, `balloons ${start} to ${o.balloons}, out ${o.out}`]
  })

  test('a battle ends when one kart is left, and that kart wins', () => {
    const race = open('flat', { mode: 'battle', arena: 'mudpit', cpu: true })
    for (const k of race.karts.slice(1, 5)) {
      k.balloons = 0
      k.out = true
      race.finishOrder.unshift(k.id)
    }
    const last = race.karts[5]
    last.balloons = 0
    last.out = true
    race.finishOrder.unshift(last.id)
    for (let t = 0; t < 200 && !race.over; t++) stepRace(race)
    return [race.over && race.karts[0].rank === 1, `over ${race.over}, place ${race.karts[0].rank}`]
  })

  test('in an arena nothing leaves the lot or passes through an island', () => {
    const race = open('flat', { mode: 'battle', arena: 'vacuumlot', cpu: true })
    const def = ARENAS.vacuumlot
    let bad = 0
    for (let t = 0; t < 60 * 40; t++) {
      race.karts[0].input.accel = 1
      race.karts[0].input.steer = Math.sin(t / 40)
      stepRace(race)
      for (const k of race.karts) {
        if (Math.abs(k.x) > def.halfW || Math.abs(k.z) > def.halfD) bad++
        for (const b of def.blocks) if (Math.abs(k.x - b.x) < b.w / 2 - 0.3 && Math.abs(k.z - b.z) < b.d / 2 - 0.3) bad++
      }
    }
    return [bad === 0, `${bad} kart-ticks out of bounds`]
  })

  for (const [name, fn] of tests) {
    if (a.only && !name.includes(String(a.only))) continue
    let ok = false
    let detail = ''
    try {
      ;[ok, detail] = fn()
    } catch (err) {
      detail = err && err.stack ? err.stack.split('\n').slice(0, 3).join(' | ') : String(err)
    }
    if (ok) passed++
    else failed++
    console.log(`${ok ? '  ok  ' : 'FAILED'} ${name}${detail ? `  (${detail})` : ''}`)
  }
} finally {
  await game.close()
}
console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
