// Runs a battle between six CPU karts in each arena and reports how it went: how long it
// lasted, who won, how the hits were made, and whether anyone got stuck.
//
//   node scripts/cart/battle.mjs [arena|all] [--class 1] [--seed 1] [--runs 3]
//
// Exit 1 if a battle does not finish inside its time, or nobody is ever hit.
import { args, openGame } from './lib/load.mjs'

const a = args()
const which = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'all'
const game = await openGame()
let failed = false
try {
  const { ARENAS } = await game.load('tracks/index.ts')
  const { buildArenaCourse } = await game.load('sim/course.ts')
  const { createRace, stepRace } = await game.load('sim/race.ts')
  const ids = which === 'all' ? Object.keys(ARENAS) : [which]
  const chars = ['maxx', 'tilly', 'bubbles', 'dusty', 'sunny', 'muddy']
  for (const id of ids) {
    const def = ARENAS[id]
    if (!def) {
      console.log(`no arena "${id}"`)
      failed = true
      continue
    }
    console.log(`\n${id}  "${def.title}"  ${def.halfW * 2} x ${def.halfD * 2} m, ${def.blocks.length} obstacles, ${def.itemBoxes.length} boxes`)
    for (let run = 0; run < Number(a.runs ?? 3); run++) {
      const race = createRace(
        { mode: 'battle', arena: id, speedClass: Number(a.class ?? 1), laps: 0, seed: Number(a.seed ?? 1) + run, racers: chars.map((char) => ({ char, control: 'cpu', slot: -1, name: char.toUpperCase() })) },
        buildArenaCourse(def),
        true,
      )
      const how = {}
      let rescues = 0
      let walls = 0
      while (!race.over && race.tick < 60 * 60 * 5) {
        stepRace(race)
        for (const e of race.events) if (e.t === 'hit') how[e.how] = (how[e.how] ?? 0) + 1
        for (const k of race.karts) {
          if (k.fx & 1024) rescues++
          if (k.fx & 128) walls++
          k.fx = 0
        }
      }
      const order = race.karts.slice().sort((x, y) => x.rank - y.rank)
      const hits = Object.values(how).reduce((s, n) => s + n, 0)
      console.log(`  run ${run + 1}: ${(race.raceTick / 60).toFixed(0)} s, winner ${order[0].char} (${order[0].balloons} left), hits ${JSON.stringify(how)}, wall knocks ${walls}, rescues ${rescues}${race.over ? '' : '  DID NOT END'}`)
      if (!race.over || hits === 0) failed = true
    }
  }
} finally {
  await game.close()
}
process.exit(failed ? 1 : 0)
