import { hash2 } from '../sim/mathx'
import type { ArenaBlock, ArenaDef } from '../types'

// The battle arenas. Six karts, three balloons each, last one with a balloon wins.
//
// What the rules read (sim/course.ts buildArenaCourse): halfW and halfD, `blocks` (boxes a kart
// and a shot bounce off), `patches`, `itemBoxes`, `starts`. A map is +x right and +z DOWN the page.
//
// How the CPU drivers cope (sim/ai.ts), which every choice below follows. Measured, not guessed:
// - They steer at full lock for a goal inside their turning circle (about 6 m at the 9 m/s they
//   slow to), so they circle it, and anything standing inside that circle gets driven into. A
//   block out in the open costs about one stall a battle for every 14 m of its outline, and three
//   stalls running is a rescue. So: big things stand AGAINST THE WALL (nothing is ever behind them,
//   and they cost nothing), and what stands in the open is small (a post, a kerbed island, one car).
// - Item boxes keep 12 m from the outer wall and 10 m or more from anything bigger than a post
//   or a stack of tyres.
// - Mud holds a Basic kart under the 12 m/s that clears a driver's count of stalls: nothing
//   stands in a mud patch or within 3 m of one.
// `node scripts/cart/battle.mjs` should show 2 rescues a run at the very most, and usually none.

/** A block with its look (render/arenamesh.ts draws it; the props are in render/props/arena.ts). */
type ArenaLook = ArenaBlock
/** A piece of scenery (its seed is the choice the scenery library reads, see docs/mighty-kart/PROPS.md). */
type ArenaScenery = NonNullable<ArenaDef['props']>[number]

const E = -Math.PI / 2 // a prop outside the east wall, turned to face the arena
const W = Math.PI / 2
const N = 0 // one north of the arena faces south, down the page
const S = Math.PI
/** Turned to face the middle of the arena from where it stands. */
const facing = (x: number, z: number) => Math.atan2(-x, -z)

// ------------------------------------------------------------------ THE VACUUM LOT
//
// The lot of a Mighty Wash after dark. North: the end of the wash tunnel, its mouth lit. South: the
// pylon sign and the street. Four vacuum canopies to drive under, one in each quarter; lamp
// islands round a middle that is all soap. The edges are safe and the middle pays.

const CANOPIES: [number, number][] = [[-33, -21], [33, -21], [-33, 21], [33, 21]]

/** The town past the lot's neighbours: houses and trees out to where the haze takes over, so no way you look stops at bare ground. */
function suburb(): ArenaScenery[] {
  const out: ArenaScenery[] = []
  const kinds = ['town.house_ranch', 'oak', 'town.house_bungalow', 'oak', 'town.house_two_story', 'mesquite', 'house', 'oak', 'town.mobile_home'] as const
  const n = 66
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + hash2(i, 7) * 0.07
    const r = 116 + hash2(i, 3) * 124
    const x = Math.round(Math.sin(a) * r * 1.15)
    const z = Math.round(Math.cos(a) * r)
    // The street and the town across it are there already, and so is the strip to the east.
    if (z > 36 && z < 104) continue
    if (x > 96 && x < 150 && Math.abs(z) < 34) continue
    const kind = kinds[i % kinds.length]
    out.push({ kind, x, z, turn: facing(x, z) + (hash2(i, 5) - 0.5) * 0.7, seed: i, scale: kind === 'oak' ? 1 + hash2(i, 9) * 0.5 : 1 })
  }
  return out
}

const lotBlocks: ArenaLook[] = [
  // Against the wall: the wash building's exit, the pylon's island, parked cars, the two stations.
  { x: 0, z: -37, w: 26, d: 6, h: 7.6, kind: 'wall', look: 'arena.wash_exit', turn: N },
  { x: 0, z: 37.8, w: 10, d: 4.4, h: 0.4, kind: 'island', look: 'arena.pylon_island', turn: S },
  { x: -53.6, z: -15, w: 4.8, d: 7.6, h: 1.6, kind: 'crate', look: 'arena.parked_trio', turn: W, seed: 1 },
  { x: -53.6, z: 15, w: 4.8, d: 7.6, h: 1.6, kind: 'crate', look: 'arena.parked_trio', turn: W, seed: 2 },
  { x: 53.6, z: -15, w: 4.8, d: 7.6, h: 1.6, kind: 'crate', look: 'arena.parked_trio', turn: E, seed: 3 },
  { x: 53.6, z: 15, w: 4.8, d: 7.6, h: 1.6, kind: 'crate', look: 'arena.parked_trio', turn: E, seed: 4 },
  { x: -54.4, z: 0, w: 3.2, d: 9, h: 3, kind: 'wall', look: 'arena.vend_station', turn: W },
  { x: 54.4, z: 0, w: 3.2, d: 9, h: 3, kind: 'wall', look: 'arena.air_station', turn: E },
  // The canopies' columns (the canopy itself is scenery: karts drive under it).
  ...CANOPIES.flatMap(([x, z]): ArenaLook[] => [
    { x: x - 5, z, w: 1.3, d: 1.3, h: 4.6, kind: 'vacuum', look: 'none' },
    { x: x + 5, z, w: 1.3, d: 1.3, h: 4.6, kind: 'vacuum', look: 'none' },
  ]),
  // Lamp islands round the middle.
  { x: -16, z: -12, w: 2.4, d: 2.4, h: 0.4, kind: 'island', look: 'arena.lamp_island', seed: 1 },
  { x: 16, z: -12, w: 2.4, d: 2.4, h: 0.4, kind: 'island', look: 'arena.lamp_island', seed: 0 },
  { x: -16, z: 12, w: 2.4, d: 2.4, h: 0.4, kind: 'island', look: 'arena.lamp_island', seed: 0 },
  { x: 16, z: 12, w: 2.4, d: 2.4, h: 0.4, kind: 'island', look: 'arena.lamp_island', seed: 1 },
  // A car at the vacuums under two of the canopies (the two with no item box).
  { x: -31, z: -25, w: 2.2, d: 4.8, h: 1.6, kind: 'crate', look: 'arena.vac_car', turn: S, seed: 5 },
  { x: 31, z: 25, w: 2.2, d: 4.8, h: 1.6, kind: 'crate', look: 'arena.vac_car', turn: N, seed: 8 },
]

const lotScenery: ArenaScenery[] = [
  // In the lot.
  ...CANOPIES.map(([x, z], i): ArenaScenery => ({ kind: 'arena.canopy', x, z, seed: i })),
  { kind: 'side.wash_pylon', x: 0, z: 38, turn: W, text: 'EXPRESS $10' },
  { kind: 'side.tube_man', x: -16, z: -12, seed: 0 },
  { kind: 'side.tube_man', x: 16, z: 12, seed: 2 },
  // North, past the wall: cars waiting for the wash, the pay lane, the company's truck.
  { kind: 'side.wash_queue', x: -37, z: -46.5, turn: N, seed: 2 },
  { kind: 'side.pay_kiosk', x: -18, z: -50, turn: N },
  { kind: 'side.semi', x: 33, z: -47.5, turn: N, seed: 1 },
  { kind: 'side.parked_row', x: 38, z: -58, turn: N, seed: 3 },
  { kind: 'side.flagpole', x: -12.5, z: -45, turn: W, text: 'TX' },
  { kind: 'side.flagpole', x: 12.5, z: -45, turn: W, text: 'MW' },
  { kind: 'town.water_tower_ball', x: 62, z: -84, text: 'MIGHTY WASH' },
  { kind: 'billboard', x: -62, z: -70, turn: facing(-62, -70), text: 'MIGHTY WASH', scale: 1.3 },
  { kind: 'oak', x: -44, z: -72 },
  { kind: 'oak', x: 16, z: -96 },
  { kind: 'oak', x: -18, z: -98, scale: 1.2 },
  { kind: 'town.warehouse', x: -84, z: -52, turn: facing(-84, -52), text: 'SUPPLY CO' },
  // West: the crowd.
  { kind: 'side.grandstand', x: -65, z: 0, turn: W, text: 'MIGHTY KART' },
  { kind: 'side.bleachers', x: -62, z: -27, turn: W },
  { kind: 'side.bleachers', x: -62, z: 27, turn: W },
  { kind: 'side.jumbotron', x: -68, z: -44, turn: facing(-68, -44), text: 'BATTLE' },
  { kind: 'side.food_truck', x: -68, z: 44, turn: facing(-68, 44), text: 'TACOS', seed: 2 },
  { kind: 'side.tent', x: -76, z: 34, turn: W, text: 'SNO CONES', seed: 1 },
  { kind: 'side.spectators', x: -60, z: 42, turn: facing(-60, 42) },
  { kind: 'oak', x: -88, z: 20 },
  { kind: 'oak', x: -92, z: -18, scale: 1.15 },
  { kind: 'town.house_ranch', x: -104, z: 44, turn: W, seed: 2 },
  // East: the neighbours.
  { kind: 'town.gas_station', x: 75, z: -12, turn: E, text: "SUNNY'S FUEL", seed: 2 },
  { kind: 'town.car_lot', x: 76, z: 26, turn: E, text: "TILLY'S TRUCKS", seed: 1 },
  { kind: 'side.spectators', x: 60, z: -34, turn: facing(60, -34) },
  { kind: 'side.spectators', x: 60, z: 2, turn: E },
  { kind: 'oak', x: 100, z: -44 },
  { kind: 'town.strip_mall', x: 112, z: 4, turn: E, text: 'SUNSET PLAZA' },
  // South: the street, and the town across it.
  { kind: 'side.tube_man', x: -9.5, z: 44.5, seed: 1 },
  { kind: 'side.tube_man', x: 9.5, z: 44.5, seed: 0 },
  { kind: 'side.flag_row', x: -26, z: 44, turn: S },
  { kind: 'side.flag_row', x: 26, z: 44, turn: S },
  { kind: 'side.traffic_light', x: -16, z: 50, turn: N, seed: 2, text: 'MAIN ST' },
  { kind: 'side.traffic_light', x: 16, z: 68, turn: S, seed: 2, text: 'MAIN ST' },
  ...[-88, -60, -32, 32, 60, 88].map((x): ArenaScenery => ({ kind: 'side.street_lamp', x, z: 49.4, turn: N })),
  ...[-74, -46, 0, 46, 74].map((x): ArenaScenery => ({ kind: 'side.street_lamp', x, z: 68.6, turn: S })),
  { kind: 'side.car', x: -42, z: 55, turn: S, seed: 1 },
  { kind: 'side.pickup', x: -27, z: 55, turn: S, seed: 4 },
  { kind: 'side.suv', x: 52, z: 55, turn: S, seed: 6 },
  { kind: 'side.bus', x: 34, z: 63, turn: N },
  { kind: 'side.car', x: -58, z: 63, turn: N, seed: 9 },
  { kind: 'side.van', x: 78, z: 63, turn: N, seed: 2 },
  { kind: 'town.hotel', x: -92, z: 74, turn: S, text: 'PLAINS' },
  { kind: 'town.theater', x: -70, z: 74, turn: S, text: 'MAXX' },
  { kind: 'town.storefront_row', x: -42, z: 74, turn: S, text: 'BUBBLES SODA|BOOTS|CAFE|HARDWARE' },
  { kind: 'town.motel', x: -2, z: 74, turn: S, text: 'STARLITE' },
  { kind: 'town.diner', x: 36, z: 74, turn: S, text: "DUSTY'S DINER" },
  { kind: 'town.office_block', x: 66, z: 74, turn: S, seed: 1 },
  { kind: 'town.storefront_row', x: 100, z: 74, turn: S, text: 'DRUGS|BAKERY|RECORDS|BARBER', seed: 4 },
  { kind: 'town.office_tower', x: 30, z: 118, turn: S, seed: 1 },
  { kind: 'town.office_tower', x: -50, z: 124, turn: S, seed: 2 },
  { kind: 'town.church', x: 132, z: 60, turn: E },
  // The four corners: floodlights on the lot.
  ...[[-60.5, -44.5], [60.5, -44.5], [-60.5, 44.5], [60.5, 44.5]].map(([x, z]): ArenaScenery => ({ kind: 'side.floodlight', x, z, turn: facing(x, z) })),
  { kind: 'side.blimp', x: 0, z: 0, seed: 2 },
  ...suburb(),
]

export const vacuumlot: ArenaDef = {
  id: 'vacuumlot',
  title: 'THE VACUUM LOT',
  blurb: 'Rows of vacuum canopies after dark. The middle is all soap.',
  theme: 'lot',
  song: 'battle',
  halfW: 56,
  halfD: 40,
  blocks: lotBlocks,
  itemBoxes: [
    // The middle, in the soap: the most boxes, and the most eyes on you.
    { x: 0, z: 0 },
    { x: 5, z: 0 },
    { x: -5, z: 0 },
    { x: 0, z: 5 },
    { x: 0, z: -5 },
    // Down the two avenues.
    { x: 0, z: -21 },
    { x: 0, z: 22 },
    { x: -22, z: 0 },
    { x: 22, z: 0 },
    { x: -41, z: 0 },
    { x: 41, z: 0 },
    // Under two of the canopies, and in the two far corners.
    { x: 33, z: -21 },
    { x: -33, z: 21 },
    { x: -43, z: -27 },
    { x: 43, z: 27 },
  ],
  // Each looks down a lane with 30 m of nothing in it: the lanes inside the north and south
  // walls, and either side of the oil in the long avenue.
  starts: [
    { x: -47, z: -31.5, yaw: Math.PI / 2 },
    { x: 47, z: 31.5, yaw: -Math.PI / 2 },
    { x: 47, z: -31.5, yaw: -Math.PI / 2 },
    { x: -47, z: 31.5, yaw: Math.PI / 2 },
    { x: -47, z: 7.5, yaw: Math.PI / 2 },
    { x: 47, z: -7.5, yaw: -Math.PI / 2 },
  ],
  patches: [
    // Soap from the tunnel: the middle, and the wet patch the cars drip at the exit.
    { x: 0, z: 0, r: 8, kind: 'ice' },
    { x: 0, z: -29, r: 4.5, kind: 'ice' },
    // Where the cars in line have dripped: one in each half of the long avenue.
    { x: -31, z: 0, r: 4, kind: 'oil' },
    { x: 31, z: 0, r: 4, kind: 'oil' },
  ],
  props: lotScenery,
}

// ------------------------------------------------------------------ MUDDY'S PIT
//
// Muddy's home: an old quarry he has filled with mud. He sits in a niche of the north face, a
// glob of mud the size of a house. Drains pour in from east and west; the way in is the haul
// road at the south. A wallow in the middle holds the most boxes and takes a third of your speed.

const pitBlocks: ArenaLook[] = [
  // The four corners are slumped banks behind retaining walls, each of a different junk.
  { x: -36.5, z: -36.5, w: 11, d: 11, h: 4, kind: 'wall', look: 'arena.mud_corner', turn: 0, seed: 0 },
  { x: 36.5, z: -36.5, w: 11, d: 11, h: 4, kind: 'wall', look: 'arena.mud_corner', turn: -Math.PI / 2, seed: 1 },
  { x: 36.5, z: 36.5, w: 11, d: 11, h: 4, kind: 'wall', look: 'arena.mud_corner', turn: Math.PI, seed: 2 },
  { x: -36.5, z: 36.5, w: 11, d: 11, h: 4, kind: 'wall', look: 'arena.mud_corner', turn: Math.PI / 2, seed: 3 },
  // Muddy's seat, the two drains, the gate.
  { x: 0, z: -38.5, w: 18, d: 7, h: 3, kind: 'wall', look: 'arena.muddy_throne', turn: N },
  { x: -39, z: -6, w: 6, d: 3.4, h: 3.2, kind: 'wall', look: 'arena.drain_pipe', turn: W, seed: 0 },
  { x: 39, z: 6, w: 6, d: 3.4, h: 3.2, kind: 'wall', look: 'arena.drain_pipe', turn: E, seed: 1 },
  { x: 0, z: 40, w: 10, d: 4, h: 3, kind: 'wall', look: 'arena.junk_gate', turn: S, text: "MUDDY'S PIT" },
  // Out in the open: two towers of tyres and two wrecks.
  { x: -17, z: -17, w: 2.4, d: 2.4, h: 2.8, kind: 'tires', look: 'arena.tyre_tower', seed: 0 },
  { x: 17, z: 17, w: 2.4, d: 2.4, h: 2.8, kind: 'tires', look: 'arena.tyre_tower', seed: 1 },
  { x: 17, z: -17, w: 2.2, d: 3.6, h: 1.2, kind: 'crate', look: 'arena.wreck', turn: 0, seed: 0 },
  { x: -17, z: 17, w: 2.2, d: 3.6, h: 1.2, kind: 'crate', look: 'arena.wreck', turn: Math.PI, seed: 1 },
]

/** The quarry's shape, shared with the renderer (render/arenamesh.ts): metres out from the wall. */
export const PIT_BANK = { ledge: 1.6, face1: 4.8, bench: 12, face2: 16.5, benchY: 9, rimY: 19 }

// The bench runs 5 to 12 m out from the wall (so at 47 to 54 from the middle), the rim from 17 m.
const BENCH = 47.5
const RIM = 61

const pitScenery: ArenaScenery[] = [
  // On the bench half way up the quarry face: the ones who came to watch, and what was left there.
  { kind: 'side.bleachers', x: -BENCH - 1, z: 16, turn: W },
  { kind: 'side.bleachers', x: BENCH + 1, z: -16, turn: E },
  { kind: 'side.spectators', x: -BENCH - 1, z: -22, turn: W },
  { kind: 'side.spectators', x: BENCH + 1, z: 25, turn: E },
  { kind: 'side.spectators', x: -22, z: BENCH + 1, turn: S },
  { kind: 'side.spectators', x: 24, z: BENCH + 1, turn: S },
  { kind: 'side.spectators', x: 22, z: -BENCH - 1, turn: N },
  { kind: 'arena.excavator', x: 50.5, z: -30, turn: Math.PI * 0.94 },
  { kind: 'arena.junk_car', x: -50.5, z: -33, turn: 0.2, seed: 1 },
  { kind: 'arena.junk_car', x: -35, z: 50.5, turn: 1.5, seed: 2 },
  { kind: 'arena.junk_car', x: 38, z: 50.5, turn: -1.4, seed: 3 },
  { kind: 'arena.drum_fire', x: -BENCH, z: 2, seed: 1 },
  { kind: 'arena.drum_fire', x: BENCH, z: -3, seed: 2 },
  { kind: 'arena.drum_fire', x: -12, z: BENCH, seed: 3 },
  { kind: 'arena.drum_fire', x: 12, z: BENCH, seed: 4 },
  { kind: 'arena.drum_fire', x: -30, z: -BENCH, seed: 5 },
  { kind: 'arena.drum_fire', x: 30, z: -BENCH, seed: 6 },
  { kind: 'arena.mud_sign', x: -BENCH, z: -10, turn: W, text: 'NO\nWASHING', seed: 0, scale: 1.25 },
  { kind: 'arena.mud_sign', x: BENCH, z: 13, turn: E, text: 'STAY\nDIRTY', seed: 1, scale: 1.25 },
  { kind: 'arena.mud_sign', x: 36, z: -BENCH, turn: N, text: 'MUD IS\nGOOD', seed: 2, scale: 1.25 },
  { kind: 'arena.mud_sign', x: -36, z: -BENCH, turn: N, text: 'KEEP\nOUT', seed: 3, scale: 1.25 },
  { kind: 'arena.mud_sign', x: -31, z: BENCH, turn: S, text: 'SOAP\nSTINKS', seed: 4, scale: 1.25 },
  { kind: 'arena.mud_sign', x: 33, z: BENCH, turn: S, text: 'DIRT\nRULES', seed: 5, scale: 1.25 },
  { kind: 'rock', x: -51, z: 31, scale: 1.6 },
  { kind: 'rock', x: 51, z: 7, scale: 1.4 },
  { kind: 'rock', x: 12, z: -51, scale: 1.8 },
  { kind: 'rock', x: -47, z: -47, scale: 1.7 },
  { kind: 'rock', x: 47.5, z: 46.5, scale: 1.5 },
  { kind: 'skull', x: -8.5, z: 46.5, turn: S },
  { kind: 'skull', x: 8.5, z: 46.5, turn: S },
  // Drains in the top of the upper face, pouring down it onto the bench.
  { kind: 'arena.cliff_pipe', x: -29, z: -RIM + 1.5, turn: N, seed: 0 },
  { kind: 'arena.cliff_pipe', x: RIM - 1.5, z: 33, turn: E, seed: 1 },
  { kind: 'arena.cliff_pipe', x: -RIM + 1.5, z: 36, turn: W, seed: 2 },
  { kind: 'arena.cliff_pipe', x: 27, z: RIM - 1.5, turn: S, seed: 3 },
  // On the rim: lights, fence, what the quarry left behind.
  ...[[-RIM - 1, -RIM - 1], [RIM + 1, -RIM - 1], [-RIM - 1, RIM + 1], [RIM + 1, RIM + 1]].map(([x, z]): ArenaScenery => ({ kind: 'side.floodlight', x, z, turn: facing(x, z) })),
  ...[-46, -23, 23, 46].map((t): ArenaScenery => ({ kind: 'arena.rim_fence', x: t, z: -RIM, turn: N, seed: t })),
  ...[-46, -23, 23, 46].map((t): ArenaScenery => ({ kind: 'arena.rim_fence', x: t, z: RIM, turn: S, seed: t + 1 })),
  ...[-46, -23, 0, 23, 46].map((t): ArenaScenery => ({ kind: 'arena.rim_fence', x: -RIM, z: t, turn: W, seed: t + 2 })),
  ...[-46, -23, 0, 23, 46].map((t): ArenaScenery => ({ kind: 'arena.rim_fence', x: RIM, z: t, turn: E, seed: t + 3 })),
  { kind: 'arena.mud_sign', x: -59, z: 57, turn: facing(-59, 57), text: "MUDDY'S\nPIT", seed: 6, scale: 3.4 },
  { kind: 'billboard', x: 70, z: -72, turn: facing(70, -72), text: 'MIGHTY WASH', scale: 1.5 },
  { kind: 'pumpjack', x: 82, z: 30, turn: E, seed: 1 },
  { kind: 'pumpjack', x: -84, z: -34, turn: W, seed: 2 },
  { kind: 'windmill', x: -80, z: 26, seed: 1 },
  { kind: 'tank', x: 80, z: -30, turn: E },
  { kind: 'derrick', x: 112, z: 78 },
  { kind: 'mesquite', x: -74, z: -68, scale: 1.3 },
  { kind: 'mesquite', x: 76, z: 60, scale: 1.2 },
  { kind: 'mesquite', x: 40, z: -74, scale: 1.4 },
  { kind: 'mesquite', x: -30, z: 76, scale: 1.3 },
  { kind: 'mesquite', x: 88, z: -4, scale: 1.1 },
  { kind: 'mesquite', x: -90, z: 0, scale: 1.2 },
  { kind: 'yucca', x: 70, z: 12 },
  { kind: 'yucca', x: -70, z: -12 },
  { kind: 'yucca', x: 8, z: -78 },
  { kind: 'pricklypear', x: -60, z: 72 },
  { kind: 'pricklypear', x: 56, z: -78 },
  { kind: 'skull', x: RIM + 3, z: -40, turn: E },
  { kind: 'skull', x: -RIM - 3, z: 44, turn: W },
  { kind: 'arena.junk_car', x: 78, z: 78, turn: 2.2, seed: 4 },
  { kind: 'arena.junk_car', x: -80, z: -80, turn: 0.4, seed: 5 },
  // At the top of the haul road to the south: the way in.
  { kind: 'arena.mud_sign', x: -10, z: 92, turn: S, text: 'THIS WAY\nTO THE MUD', seed: 7, scale: 1.6 },
  { kind: 'side.pickup', x: 2.5, z: 97, turn: W - 0.15, seed: 7 },
  { kind: 'arena.drum_fire', x: -7.5, z: 90, seed: 7 },
  { kind: 'arena.drum_fire', x: 7.5, z: 90, seed: 8 },
]

export const mudpit: ArenaDef = {
  id: 'mudpit',
  title: "MUDDY'S PIT",
  blurb: "Muddy's quarry. His wallow takes a third of your speed.",
  theme: 'lot',
  song: 'battle',
  halfW: 42,
  halfD: 42,
  blocks: pitBlocks,
  itemBoxes: [
    // The wallow.
    { x: 0, z: 0 },
    { x: 4.5, z: 0 },
    { x: -4.5, z: 0 },
    { x: 0, z: 4.5 },
    { x: 0, z: -4.5 },
    // Round it, on firm ground.
    { x: -26, z: -9 },
    { x: 26, z: -9 },
    { x: -26, z: 9 },
    { x: 26, z: 9 },
    { x: -9, z: 26 },
    { x: 9, z: 26 },
    { x: -9, z: -22 },
    { x: 9, z: -22 },
  ],
  // Each looks at the wallow past a tower or a wreck, with nothing in its own way.
  starts: [
    { x: -34, z: -12.5, yaw: Math.PI / 2 },
    { x: 34, z: 12.5, yaw: -Math.PI / 2 },
    { x: 34, z: -12.5, yaw: -Math.PI / 2 },
    { x: -34, z: 12.5, yaw: Math.PI / 2 },
    { x: -12.5, z: 35, yaw: Math.PI },
    { x: 12.5, z: 35, yaw: Math.PI },
  ],
  patches: [
    { x: 0, z: 0, r: 9, kind: 'mud' },
    // What the two drains pour out.
    { x: -31.5, z: -6, r: 4.5, kind: 'oil' },
    { x: 31.5, z: 6, r: 4.5, kind: 'oil' },
    // Under Muddy's seat, and inside the gate.
    { x: 0, z: -20, r: 5.5, kind: 'mud' },
    { x: 0, z: 21, r: 5.5, kind: 'mud' },
    { x: -24, z: 24, r: 4.5, kind: 'mud' },
    { x: 24, z: -24, r: 4.5, kind: 'mud' },
  ],
  props: pitScenery,
}
