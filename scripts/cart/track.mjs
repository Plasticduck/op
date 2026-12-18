// A track's vital numbers, its jumps and hills tried out, a map of it as a PNG, and a full race
// by CPU karts to prove it can be driven.
//
//   node scripts/cart/track.mjs <id|all> [--map out.png] [--race] [--class 0|1|2] [--laps 3] [--seed 1] [--scale 2]
//                                        [--ramps 0.3:1:0,0.62:1.2:14] [--where 1:0] [--quick]
//
// The report: lap length, tightest bend (radius at the centre line), steepest slope, any place
// where two parts of the road come closer than they should; then each ramp (where its lip is,
// how far and how high a kart flies at each class, whether its gap is cleared however a kart
// arrives) with everything wrong with it; then the hills (where a kart at each class leaves the
// ground over a crest, and what the slopes do to its speed). --quick leaves the hills out.
//
// --ramps tries jumps on a copy of the track without touching its file: at:power:gap for each,
// or at:power:gap:lat0:lat1 for a narrow one (see RampDef in game/types.ts).
//
// --where power[:gap] answers "where could a jump go?": it tries a ramp of that size every 1.25%
// of the lap and lists the stretches where the checker has no complaint (about 20 s a track).
//
// The map is seen from above, +x to the right and +z down the page. On it: ramps are yellow
// wedges darkening to an orange lip; a gap is dark blue right across; the three green lines
// after a lip are where a kart comes down at Basic, Deluxe and Mighty Wash.
//
// --race runs six CPU karts and prints each one's finish time, best lap, top speed and how often
// it was spun, stuck, rescued, or in the air. Exit 1 if a kart fails to finish or the track has
// an error.
import fs from 'node:fs'
import path from 'node:path'
import { PNG } from 'pngjs'
import { args, openGame } from './lib/load.mjs'

const a = args()
const which = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'all'
const game = await openGame()
let failed = false
const CLASSES = ['Basic ', 'Deluxe', 'Mighty']
/**
 * Slopes. A kart loses or gains 4.5% of its top speed for every 10% of slope, up to 30%. Past
 * STEEP it is noted; past MAX_SLOPE the track fails (the simulation still copes: tried to 45%).
 */
const STEEP = 0.2
const MAX_SLOPE = 0.35
try {
  const { TRACKS } = await game.load('tracks/index.ts')
  const { buildTrackCourse, SAMPLE_STEP, GAP, ROOF } = await game.load('sim/course.ts')
  const { createRace, stepRace } = await game.load('sim/race.ts')
  const { surveyRamps, surveyHills } = await game.load('sim/survey.ts')
  const { TUNING } = await game.load('tuning.ts')
  const { FX } = await game.load('types.ts')
  const extra = String(a.ramps ?? '')
    .split(',')
    .filter(Boolean)
    .map((r) => r.split(':').map(Number))
    .map(([at, power, gap, lat0, lat1]) => ({ at, power: power || 1, gap: gap || 0, ...(lat1 !== undefined ? { lat: [lat0, lat1] } : {}) }))
  const ids = which === 'all' ? Object.keys(TRACKS) : [which]
  for (const id of ids) {
    if (!TRACKS[id]) {
      console.log(`no track "${id}"`)
      failed = true
      continue
    }
    const def = extra.length ? { ...TRACKS[id], ramps: [...(TRACKS[id].ramps ?? []), ...extra] } : TRACKS[id]
    const course = buildTrackCourse(def)
    const n = course.n
    const step = course.length / n
    let maxCurv = 0
    let maxAt = 0
    let maxSlope = 0
    let slopeAt = 0
    for (let i = 0; i < n; i++) {
      if (Math.abs(course.curv[i]) > maxCurv) {
        maxCurv = Math.abs(course.curv[i])
        maxAt = i
      }
      if (Math.abs(course.slope[i]) > maxSlope) {
        maxSlope = Math.abs(course.slope[i])
        slopeAt = i
      }
    }
    const minR = 1 / maxCurv
    let lo = Infinity
    let hi = -Infinity
    for (let i = 0; i < n; i++) {
      lo = Math.min(lo, course.py[i])
      hi = Math.max(hi, course.py[i])
    }
    console.log(`\n${id}  ${def.site} ${def.city}, ${def.state}  "${def.title}"${extra.length ? '  (with ramps from --ramps)' : ''}`)
    console.log(`  lap ${course.length.toFixed(0)} m, ${n} samples, width ${def.width} m`)
    console.log(`  tightest bend: radius ${minR.toFixed(1)} m at ${(maxAt / n).toFixed(3)} (inside edge ${(minR - course.hw[maxAt]).toFixed(1)} m)`)
    console.log(`  heights: ${lo.toFixed(1)} to ${hi.toFixed(1)} m; steepest slope: ${(maxSlope * 100).toFixed(0)}% at ${(slopeAt / n).toFixed(3)}`)
    if (maxSlope > MAX_SLOPE) {
      console.log(`  ERROR the road is steeper than ${MAX_SLOPE * 100}% there: ease it`)
      failed = true
    } else if (maxSlope > STEEP) console.log(`  note: steeper than ${STEEP * 100}% there: a kart loses a tenth of its speed or more on the way up`)
    if (minR - course.hw[maxAt] < 2) {
      console.log(`  ERROR the road folds over itself on the inside of that bend`)
      failed = true
    }
    // Two stretches of road that are not neighbours along the lap should keep apart.
    let nearest = Infinity
    let nearA = 0
    let nearB = 0
    const gapSamples = Math.ceil(80 / SAMPLE_STEP)
    for (let i = 0; i < n; i += 2) {
      for (let j = i + gapSamples; j < n; j += 2) {
        if (n - j + i < gapSamples) continue
        const d = Math.hypot(course.px[i] - course.px[j], course.pz[i] - course.pz[j]) - course.hw[i] - course.hw[j]
        if (d < nearest) {
          nearest = d
          nearA = i
          nearB = j
        }
      }
    }
    console.log(`  closest approach of two stretches: ${nearest.toFixed(1)} m between road edges (${(nearA / n).toFixed(3)} and ${(nearB / n).toFixed(3)})`)
    if (nearest < 6) {
      console.log(`  ERROR two stretches of road are closer than 6 m: karts and scenery will cross over`)
      failed = true
    } else if (nearest < 2 * course.margin) console.log(`  note: closer than twice the run-off (${2 * course.margin} m), so their rough ground overlaps`)

    // Jumps.
    const ramps = surveyRamps(def)
    console.log(ramps.length ? `  ramps: ${ramps.length}` : '  ramps: none')
    for (const r of ramps) {
      const s = r.spot
      const narrow = s.lat1 - s.lat0 < 2 * course.hw[s.idx1] - 1
      console.log(
        `   ${r.index + 1}. lip at ${r.at.toFixed(3)} (${(s.idx1 * step).toFixed(0)} m round), power ${s.power}: a wedge ${s.len.toFixed(1)} m long up to ${s.height.toFixed(2)} m` +
          (narrow ? `, across ${s.lat0.toFixed(1)} to ${s.lat1.toFixed(1)} m left of centre (road ${(-course.hw[s.idx1]).toFixed(1)} to ${course.hw[s.idx1].toFixed(1)})` : ', right across the road') +
          `; ${s.air.toFixed(2)} s in the air on the level`,
      )
      if (s.gap > 0) console.log(`      gap ${s.gap} m, the road back at ${(s.land / n).toFixed(3)}: no kart leaves the lip under ${s.vMin.toFixed(1)} m/s. ${r.cleared ? 'Cleared at every class, at a crawl, braking, from a standing start, askew and spun.' : 'NOT CLEARED'}`)
      for (const f of r.flights) {
        console.log(
          f.launched
            ? `      ${CLASSES[f.cls]} over the lip at ${f.speed.toFixed(1)} m/s: flies ${f.dist.toFixed(1)} m in ${f.time.toFixed(2)} s, ${f.peak.toFixed(1)} m up, carried ${Math.abs(f.drift).toFixed(1)} m ${f.drift >= 0 ? 'left' : 'right'} across the road, down ${Math.abs(f.lat).toFixed(1)} m ${f.lat >= 0 ? 'left' : 'right'} of centre (road ${f.halfW.toFixed(1)} m each side)${f.fell ? '  FELL' : f.onRoad ? '' : '  OFF THE ROAD'}`
            : `      ${CLASSES[f.cls]} never left the lip`,
        )
      }
      for (const e of r.errors) console.log(`      ERROR ${e}`)
      for (const e of r.notes) console.log(`      note: ${e}`)
      if (r.errors.length) failed = true
    }

    // Where else a ramp would fit: one tried at every 1.25% of the lap, beside the ramps already there.
    if (a.where) {
      const [p, gp] = String(a.where === true ? '1' : a.where).split(':').map(Number)
      const power = p || 1
      const gap = gp || 0
      const fits = []
      const why = new Map()
      const STEP = 0.0125
      for (let at = 0.05; at < 0.975; at += STEP) {
        const rep = surveyRamps({ ...def, ramps: [...(def.ramps ?? []), { at, power, gap }] }).at(-1)
        if (!rep.errors.length) fits.push(at)
        for (const e of rep.errors) {
          // The same complaint at different places and classes counts once.
          const key = e
            .replace(/^(Basic|Deluxe|Mighty) Wash: /, '')
            .replace(/\d+(\.\d+)?/g, 'N')
            .replace(/\b(left|right)\b/g, 'one side')
          why.set(key, (why.get(key) ?? 0) + 1)
        }
      }
      // Neighbouring places that fit are one stretch.
      const runs = []
      for (const at of fits) {
        const last = runs[runs.length - 1]
        if (last && at - last[1] < STEP * 1.5) last[1] = at
        else runs.push([at, at])
      }
      const what = `a power ${power} ramp${gap ? ` with a ${gap} m gap` : ''}`
      console.log(`  where ${what} fits (its lip, as a fraction of the lap): ${runs.length ? runs.map(([x, y]) => (y > x ? `${x.toFixed(3)} to ${y.toFixed(3)}` : x.toFixed(3))).join(', ') : 'nowhere'}`)
      const top = [...why.entries()].sort((x, y) => y[1] - x[1]).slice(0, 5)
      if (top.length) console.log(`   what rules out the rest, most often first:\n${top.map(([k]) => `    - ${k}`).join('\n')}`)
    }

    // Hills.
    if (!a.quick) {
      console.log('  hills, one lap down the middle at full throttle:')
      for (const cls of [0, 1, 2]) {
        const h = surveyHills(def, cls)
        const crests = h.crests.map((c) => `${c.at.toFixed(3)} (${c.time.toFixed(2)} s, ${c.dist.toFixed(0)} m, ${c.peak.toFixed(1)} m up)`)
        const hill = (x, word) => (Math.abs(x.slope) < 0.02 ? '' : `${word} ${(Math.abs(x.slope) * 100).toFixed(0)}% at ${x.at.toFixed(3)} taken at ${x.speed.toFixed(1)} m/s; `)
        console.log(`   ${CLASSES[cls]} (top ${TUNING.topSpeed[cls]} m/s) ${(h.lapTicks / 60).toFixed(1)} s; ${hill(h.climb, 'up')}${hill(h.drop, 'down')}${crests.length ? `leaves the ground over a crest at ${crests.join(', ')}` : 'never leaves the ground over a crest'}`)
        // The simulation has no ceiling: a kart thrown high in a tunnel goes through the roof that is drawn.
        for (const c of h.crests) if (course.flags[course.indexAt(c.at)] & ROOF && c.peak > 2) console.log(`   note: the crest at ${c.at.toFixed(3)} throws a kart ${c.peak.toFixed(1)} m up under a tunnel roof: ease the crest or move the tunnel`)
        if (h.bounces) console.log(`   note: ${h.bounces} time${h.bounces > 1 ? 's' : ''} it came down and left the ground again at once: two crests close together, or a bump in the road's heights`)
      }
    }

    if (a.map) {
      const file = path.resolve(ids.length > 1 ? String(a.map).replace(/\.png$/, `-${id}.png`) : String(a.map))
      drawMap(course, def, file, Number(a.scale ?? 2), GAP)
      console.log(`  map: ${file}`)
    }

    if (a.race) {
      const cls = Number(a.class ?? 1)
      const chars = ['maxx', 'tilly', 'bubbles', 'dusty', 'sunny', 'muddy']
      const setup = {
        mode: 'race',
        track: id,
        speedClass: cls,
        laps: Number(a.laps ?? 3),
        seed: Number(a.seed ?? 1),
        racers: chars.map((char) => ({ char, control: 'cpu', slot: -1, name: char.toUpperCase() })),
      }
      const race = createRace(setup, course, true)
      const stat = race.karts.map(() => ({ top: 0, spins: 0, rescues: 0, walls: 0, air: 0, jumps: 0, tricks: 0, falls: 0 }))
      const limit = 60 * 60 * 6
      let hitsBy = {}
      while (!race.over && race.tick < limit) {
        stepRace(race)
        for (const k of race.karts) {
          const s = stat[k.id]
          s.top = Math.max(s.top, k.speed)
          if (k.fx & FX.spin) s.spins++
          if (k.fx & FX.rescue) s.rescues++
          if (k.fx & FX.wall) s.walls++
          if (k.fx & FX.jump) s.jumps++
          if (k.fx & FX.trick) s.tricks++
          if (k.fx & FX.fall) s.falls++
          if (!k.grounded) s.air++
          k.fx = 0
        }
        for (const e of race.events) if (e.t === 'hit') hitsBy[e.how] = (hitsBy[e.how] ?? 0) + 1
      }
      const secs = (t) => (t / 60).toFixed(2)
      console.log(`  race, class ${cls} (top ${TUNING.topSpeed[cls]} m/s), ${setup.laps} laps:`)
      for (const k of race.karts.slice().sort((x, y) => x.rank - y.rank)) {
        const s = stat[k.id]
        console.log(
          `   ${k.rank}. ${k.char.padEnd(8)} ${k.finished ? secs(k.finishTick).padStart(7) + ' s' : 'DID NOT FINISH (lap ' + k.lap + ')'}  best lap ${secs(k.bestLap)}  pace ${k.ai.pace.toFixed(3)}  top ${s.top.toFixed(1)}  spins ${s.spins} walls ${s.walls} falls ${s.falls} rescues ${s.rescues} jumps ${s.jumps} tricks ${s.tricks} air ${s.air}`,
        )
        if (!k.finished) failed = true
      }
      console.log(`   hits: ${JSON.stringify(hitsBy)}`)
      // Every ramp that spans the road is taken by everyone, every lap, unless something knocked them off it.
      const whole = ramps.filter((r) => r.spot.lat1 - r.spot.lat0 >= 2 * course.hw[r.spot.idx1] - 1).length
      if (whole) {
        const want = whole * setup.laps
        const short = race.karts.filter((k) => stat[k.id].jumps < want - Math.max(1, Math.round(want * 0.25)))
        if (short.length) {
          console.log(`   ERROR ${short.map((k) => `${k.char} jumped ${stat[k.id].jumps} times`).join(', ')}: with ${whole} ramp${whole > 1 ? 's' : ''} right across the road it should be ${want} or more`)
          failed = true
        }
      }
    }
  }
} finally {
  await game.close()
}
process.exit(failed ? 1 : 0)

function drawMap(course, def, file, scale, GAP) {
  const pad = 40
  const minX = Math.min(...course.px) - pad
  const maxX = Math.max(...course.px) + pad
  const minZ = Math.min(...course.pz) - pad
  const maxZ = Math.max(...course.pz) + pad
  const W = Math.ceil((maxX - minX) * scale)
  const H = Math.ceil((maxZ - minZ) * scale)
  const png = new PNG({ width: W, height: H })
  const put = (x, y, r, g, b) => {
    x |= 0
    y |= 0
    if (x < 0 || y < 0 || x >= W || y >= H) return
    const o = (y * W + x) * 4
    png.data[o] = r
    png.data[o + 1] = g
    png.data[o + 2] = b
    png.data[o + 3] = 255
  }
  // Seen from above: +x to the right, +z down the page (the other way up is a mirror image).
  const sx = (x) => (x - minX) * scale
  const sy = (z) => (z - minZ) * scale
  const dot = (x, z, rad, r, g, b) => {
    for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) if (dx * dx + dy * dy <= rad * rad) put(sx(x) + dx, sy(z) + dy, r, g, b)
  }
  for (let i = 0; i < W * H; i++) {
    png.data[i * 4] = 214
    png.data[i * 4 + 1] = 200
    png.data[i * 4 + 2] = 160
    png.data[i * 4 + 3] = 255
  }
  const n = course.n
  const step = course.length / n
  const out = { x: 0, y: 0, z: 0, yaw: 0 }
  // Drawn at four places between one sample and the next, so a wedge and a gap have clean ends.
  for (let i = 0; i < n; i++) {
    const hw = course.hw[i]
    const f = course.flags[i]
    const ri = course.rampOf[i]
    const r = ri ? course.ramps[ri - 1] : null
    for (let sub = 0; sub < 4; sub++) {
      const fi = i + sub / 4
      for (let l = -hw - course.margin; l <= hw + course.margin; l += 0.4) {
        const on = Math.abs(l) <= hw
        if (!on && (i % 2 || sub) && !(f & GAP)) continue
        course.at(fi, l, out)
        let c = on ? [90 - course.py[i] * 2, 90 - course.py[i] * 2, 100] : [190, 178, 140]
        if (on && course.patch[i] && l / hw >= course.patchLo[i] && l / hw <= course.patchHi[i]) c = course.patch[i] === 1 ? [170, 220, 240] : course.patch[i] === 2 ? [120, 80, 50] : [30, 30, 40]
        if (on && f & 16) c = [60, 60, 120]
        // A gap takes the road and the ground beside it.
        if (f & GAP) c = on ? [18, 28, 80] : [60, 80, 130]
        if (r && l >= r.lat0 && l <= r.lat1) {
          const u = (((i - r.idx0 + n) % n) + sub / 4) / ((r.idx1 - r.idx0 + n) % n)
          c = [255, 225 - 115 * u, 40]
        }
        put(sx(out.x), sy(out.z), ...c)
      }
    }
    if (f & 1) {
      course.at(i, hw, out)
      dot(out.x, out.z, 1, 230, 60, 60)
    }
    if (f & 2) {
      course.at(i, -hw, out)
      dot(out.x, out.z, 1, 230, 60, 60)
    }
    if (f & 4) {
      course.at(i, hw + 2, out)
      dot(out.x, out.z, 1, 40, 120, 230)
    }
    if (f & 8) {
      course.at(i, -hw - 2, out)
      dot(out.x, out.z, 1, 40, 120, 230)
    }
  }
  // Each ramp's lip in red, and where a kart at each class comes down: pale green (Basic) to dark (Mighty).
  for (const r of course.ramps) {
    for (let l = r.lat0; l <= r.lat1; l += 0.3) {
      course.at(r.idx1, l, out)
      dot(out.x, out.z, 1, 235, 40, 20)
    }
    for (let c = 0; c < 3; c++) {
      const fi = r.idx1 + r.reach[c] / step
      for (let l = r.lat0; l <= r.lat1; l += 0.3) {
        course.at(fi, l, out)
        dot(out.x, out.z, 0, [150, 80, 0][c], [255, 210, 130][c], [150, 80, 0][c])
      }
    }
  }
  // Start line and direction ticks every tenth of the lap.
  for (let t = 0; t < 10; t++) {
    const i = Math.round((t / 10) * n) % n
    for (let l = -course.hw[i]; l <= course.hw[i]; l += 0.3) {
      course.at(i, l, out)
      dot(out.x, out.z, t === 0 ? 2 : 0, 255, 255, 255)
    }
    course.at(i + 4, 0, out)
    dot(out.x, out.z, 2, 255, 220, 0)
  }
  // Item boxes: pale blue on the ground, white-ringed where they hang in a flight.
  for (const b of course.boxes) {
    if (b.lift > 0.5) dot(b.x, b.z, 4, 255, 255, 255)
    dot(b.x, b.z, 3, 80, 200, 255)
  }
  for (const p of course.pads) dot(p.x, p.z, 3, 255, 140, 0)
  for (const h of course.hazards) {
    course.at(h.idx, (h.def.lat ?? 0) * course.hw[h.idx], out)
    dot(out.x, out.z, 3, 255, 0, 200)
  }
  for (const p of def.props ?? []) {
    for (let c = 0; c < (p.count ?? 1); c++) {
      const i = course.indexAt(p.at + c * (p.step ?? 0))
      const side = p.off >= 0 ? 1 : -1
      course.at(i, side * (course.hw[i] + Math.abs(p.off)), out)
      dot(out.x, out.z, 2, 30, 130, 40)
    }
  }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, PNG.sync.write(png))
}
