// Mighty Kart's shared contract: the shapes the simulation, the renderer, the menus and the
// network all agree on. Units: metres, seconds in tuning, ticks (1/60 s) in state timers.
// Axes: y is up; a heading (yaw) of 0 faces +z and grows turning LEFT, so forward is
// (sin yaw, cos yaw) and a kart's left is (cos yaw, -sin yaw). Across a track, `lat` is
// metres left of the centre line.
import type { SongId } from './audio/types'

export const TICK_HZ = 60
export const DT = 1 / TICK_HZ

export type CharId = 'maxx' | 'tilly' | 'bubbles' | 'dusty' | 'sunny' | 'muddy'
export const CHAR_IDS: readonly CharId[] = ['maxx', 'tilly', 'bubbles', 'dusty', 'sunny', 'muddy']

/** 0 Basic Wash, 1 Deluxe Wash, 2 Mighty Wash: faster karts and sharper CPU racers. */
export type SpeedClass = 0 | 1 | 2

export type ItemId = 'shine' | 'shine3' | 'slick' | 'suds' | 'suds3' | 'seeker' | 'wax' | 'mud' | 'bubble'

export type TrackId = 'lubbock' | 'midland' | 'hobbs' | 'waco' | 'carlsbad' | 'bigspring' | 'sweetwater' | 'dalhart'
export type ArenaId = 'vacuumlot' | 'mudpit'
export type CupId = 'suds' | 'shine'

export type ThemeId = 'plains' | 'oilpatch' | 'desert' | 'river' | 'cavern' | 'mesa' | 'windfarm' | 'snow' | 'lot'

export type Surface = 'road' | 'shoulder' | 'offroad' | 'ice' | 'mud' | 'oil' | 'boost'

// ---------------------------------------------------------------- track definitions

/** A control point of the centre line. The loop closes from the last point back to the first. */
export interface TrackPoint {
  x: number
  z: number
  /** Height of the road here (default 0). */
  y?: number
  /** Road width here, metres (default: the track's). */
  w?: number
}

/**
 * A jump. `node scripts/cart/track.mjs <track>` flies every ramp at every class and says what is
 * wrong with it; `--ramps at:power:gap` tries one without touching the track's file.
 */
export interface RampDef {
  /** Where the ramp's lip is, 0..1 along the lap. The wedge runs back from there (5 m + 2.5 m per unit of power). */
  at: number
  /**
   * How big a jump: seconds in the air are about 0.3 + 0.65 x power, so 1 is a second (a flight
   * a little longer than the kart's speed: 24, 29 and 34 m at the three classes, 3.7 m up), 0.6 a
   * hop of 0.7 s and 1.6 a huge one of 1.3 s that peaks 7 m up. Default 1; 0.4 to 2.2. It is the
   * same flight on a steady climb or descent as on the level: the lip throws a kart against the
   * slope it stands on.
   */
  power?: number
  /**
   * Metres of road missing beyond the lip (default 0: the road carries on under the jump). The
   * ground beside the road is missing too. Every kart that reaches the lip is thrown across,
   * however slowly it arrives; a long gap makes the flight bigger than `power` asks. 30 m at most.
   */
  gap?: number
  /** Across the road, -1 (right edge) .. 1 (left edge). Default the whole width. A narrow ramp is a choice: take it or drive round. Ignored with a gap. */
  lat?: [number, number]
}

/** A stretch of the lap, as fractions 0..1 of its length from the start line. */
export interface Stretch {
  from: number
  to: number
}

export interface PatchDef extends Stretch {
  kind: 'ice' | 'mud' | 'oil'
  /** Across the road, -1 (right edge) .. 1 (left edge). Default the whole width. */
  lat?: [number, number]
}

export type HazardKind =
  | 'tumbleweed' // rolls across the road
  | 'cow' // ambles across the road
  | 'prairiedog' // pops up out of a hole in the road
  | 'rattler' // coiled at the edge, strikes out
  | 'bat' // swoops across at windshield height
  | 'dustdevil' // wanders the road and spins a kart round
  | 'gust' // a side wind across a stretch (no body)
  | 'snowman' // sits in the road until hit

export interface HazardDef {
  kind: HazardKind
  /** Where along the lap, 0..1. */
  at: number
  /** Across the road, -1..1 (default 0). For a gust: the push, -1 (to the right) .. 1. */
  lat?: number
  /** Length of the stretch a gust covers, as a fraction of the lap. */
  span?: number
  /** Seconds for one cycle (crossing, popping, gusting). */
  period?: number
  /** Offset into the cycle, 0..1, so two of a kind are out of step. */
  phase?: number
}

/** A prop built in render/props/<file>.ts, named `<file>.<name>` (e.g. 'town.gas_station', 'waco.suspension_tower'). */
export type NamedProp = `${string}.${string}`

export type PropKind =
  | NamedProp
  // every theme
  | 'billboard' | 'watertower' | 'fence' | 'pole' | 'sign' | 'grandstand' | 'tirewall' | 'arch'
  // plains and farms
  | 'windmill' | 'cotton' | 'elevator' | 'barn' | 'haybale' | 'mound'
  // oil patch
  | 'pumpjack' | 'tank' | 'derrick' | 'tower'
  // desert
  | 'yucca' | 'pricklypear' | 'mesquite' | 'rock' | 'butte' | 'skull'
  // river country
  | 'oak' | 'bluebonnets' | 'bridge' | 'silo'
  // caverns
  | 'stalagmite' | 'cavemouth' | 'crystal' | 'lantern'
  // wind farm
  | 'turbine'
  // snow
  | 'pine' | 'snowdrift' | 'cattle'
  // town
  | 'house' | 'shop' | 'vacuum' | 'cone' | 'lamp'

/** One prop, or a run of them, placed relative to the centre line. */
export interface PropDef {
  kind: PropKind
  /** Along the lap, 0..1. */
  at: number
  /** Metres from the road's edge: positive on the left side, negative on the right. */
  off: number
  /** Repeat this many times (default 1)... */
  count?: number
  /** ...this far apart along the lap (a fraction). */
  step?: number
  /** Size multiplier (default 1). */
  scale?: number
  /** Turn, radians, added to "facing the road". */
  turn?: number
  /** Words for a sign, billboard or water tower. */
  text?: string
  /** A seed for a prop that varies. */
  seed?: number
}

/** Scatter of small plants and rocks over the ground away from the road. */
export interface ScatterDef {
  kind: PropKind
  /** How many over the whole map. */
  count: number
  /** Nearest and farthest from the road's edge, metres. */
  near: number
  far: number
  scale?: [number, number]
}

export interface TrackDef {
  id: TrackId
  /** The Mighty Wash site, e.g. 'MW01'. */
  site: string
  city: string
  state: 'TX' | 'NM'
  /** The track's own name, capitals. */
  title: string
  /** One line for the cup screen. */
  blurb: string
  theme: ThemeId
  song: SongId
  /** Road width, metres. */
  width: number
  /** The centre line, in driving order. The start line is at the first point. */
  points: TrackPoint[]
  /** Rows of item boxes across the road. */
  itemRows: { at: number; count?: number }[]
  /** Boost strips on the road. `lat` -1..1 across it. */
  boosts: { at: number; lat?: number }[]
  /** Stretches with a solid barrier at the road's edge (bridges, tunnels, town streets). */
  walls?: (Stretch & { side?: 'left' | 'right' | 'both' })[]
  /**
   * Jumps. A ramp lies across the road at `at` (a fraction of the lap) and throws karts into the
   * air. With a `gap`, that many metres of road beyond its lip are missing (a river, a canyon, a
   * broken bridge): the ramp always throws a kart far enough to clear it.
   */
  ramps?: RampDef[]
  /** Stretches carried over a gap on a bridge: railed both sides, the ground and any water far below. */
  bridges?: Stretch[]
  /** Stretches where leaving the road means a fall (and a rescue) instead of rough ground. */
  drops?: (Stretch & { side?: 'left' | 'right' | 'both' })[]
  patches?: PatchDef[]
  hazards?: HazardDef[]
  props?: PropDef[]
  scatter?: ScatterDef[]
  /** Stretches roofed over (a cave, a covered bridge): the renderer builds the roof. */
  tunnels?: (Stretch & { kind: 'cave' | 'wash' })[]
  /** Water beside or under the road (the renderer draws it; the height of its surface). */
  water?: { y: number }
  /**
   * A river: the land is cut down to the water along this line of [x, z] points, `width` metres
   * wide. Needs `water`. Wherever the road meets it, the road must be on a bridge or over a jump's gap.
   */
  river?: { points: [number, number][]; width: number }
  /** Ponds and lakes as [x, z, radius]. Needs `water`. Keep them clear of the road and its run-off. */
  ponds?: [number, number, number][]
  /** How far off the road a kart may stray before the fence, metres (default 16). */
  margin?: number
}

/** A box-shaped obstacle of an arena, axis-aligned. */
export interface ArenaBlock {
  x: number
  z: number
  w: number
  d: number
  h: number
  kind: 'wall' | 'vacuum' | 'island' | 'crate' | 'tires'
  /**
   * What the renderer draws it as: an 'arena.<name>' prop the size of the block, stood on its
   * middle and turned by `turn`, with the prop's own seed and words. 'none' is drawn by a
   * neighbour; left out, it is a plain crate.
   */
  look?: string
  turn?: number
  seed?: number
  text?: string
}

export interface ArenaDef {
  id: ArenaId
  title: string
  blurb: string
  theme: ThemeId
  song: SongId
  /** Half the arena's size in x and z. */
  halfW: number
  halfD: number
  blocks: ArenaBlock[]
  itemBoxes: { x: number; z: number }[]
  /** Six starting places: x, z and heading. */
  starts: { x: number; z: number; yaw: number }[]
  patches?: { x: number; z: number; r: number; kind: 'mud' | 'oil' | 'ice' }[]
  props?: { kind: PropKind; x: number; z: number; scale?: number; turn?: number; text?: string; seed?: number }[]
}

export interface CupDef {
  id: CupId
  name: string
  tracks: TrackId[]
}

// ---------------------------------------------------------------- what the course answers

/** What the ground is like under a point. Filled in place to avoid garbage. */
export interface GroundSample {
  y: number
  surface: Surface
  /** Index of the nearest centre-line sample (pass it back as the next hint). -1 in an arena. */
  idx: number
  /** Metres along the lap. */
  s: number
  /** Metres left of the centre line. */
  lat: number
  /** Half the road's width here. */
  halfW: number
  /** Rise per metre driving forward along the track. */
  slope: number
  /** The track's direction here (unit). */
  tx: number
  tz: number
  /** True where the ground has gone (a drop, a jump's gap): a kart there falls. `y` is then the level the road would be at. */
  hole: boolean
  /** The ramp whose wedge is under this point (an index into the course's ramps; `y` includes its rise), or -1. */
  ramp: number
}

// ---------------------------------------------------------------- racers

export interface KartInput {
  /** -1 (right) .. 1 (left). */
  steer: number
  /** 0..1 */
  accel: number
  /** 0..1 */
  brake: number
  /** Hop and drift, held. */
  drift: boolean
  /** Use the item, held (edges are found by the simulation). */
  item: boolean
  /** Aim the item backwards (keyboard down, stick back). */
  back: boolean
}

export interface CharStats {
  /** Top speed multiplier. */
  top: number
  /** Acceleration multiplier. */
  accel: number
  /** Turn rate multiplier. */
  turn: number
  /** 1 is a middleweight; heavier shoves lighter. */
  weight: number
  /** How well it keeps speed off the road, 0..1 added to the rough-ground multiplier. */
  rough: number
}

export type Controller = 'human' | 'cpu' | 'remote'

export interface Kart {
  /** Index in the race's kart list; never changes. */
  id: number
  char: CharId
  control: Controller
  /** Which local input slot drives it (humans), or -1. */
  slot: number
  /** The name shown over a remote or CPU racer. */
  name: string

  x: number
  y: number
  z: number
  vy: number
  yaw: number
  /** Forward speed, m/s (negative in reverse). */
  speed: number
  /** Sideways slide, m/s to the left. */
  slip: number
  /** Smoothed steering, -1..1. */
  steer: number
  grounded: boolean

  /** -1 right, 1 left, 0 not drifting. */
  drift: number
  /** Ticks into the drift's charge. */
  driftCharge: number
  /** 0 none, 1 blue sparks, 2 gold sparks. */
  driftLevel: number
  /** The hop that starts a drift: ticks left in the air by intent. */
  hopT: number
  /** Ticks in the air since a ramp threw it (0 at any other time: on the ground, in a hop, off a crest). */
  jump: number
  /** While a ramp with a gap carries it: the speed it cannot drop below until it is across (0 otherwise). */
  jumpV: number
  /** A trick called at a ramp's lip (the hop button): ticks since, 0 for none. It pays a boost on landing. */
  trick: number
  /** The ramp whose wedge it was on at the end of the last tick (an index into the course's ramps), or -1. */
  rampOn: number
  /** The road's rise per metre the way the kart is heading, as last driven (0 in the air). */
  slope: number
  boostT: number
  /** Top-speed multiplier of the running boost. */
  boostPow: number
  /** Spun out: ticks left with no control. */
  spinT: number
  /** Ticks of safety after a hit. */
  safeT: number
  /** Hot Wax ticks left. */
  waxT: number
  /** Mud Storm ticks left (slowed). */
  mudT: number
  /** A bubble shield is up. */
  shield: boolean
  /** Ticks of following in someone's draft. */
  draftT: number
  /** Being carried back to the track: ticks left. */
  rescueT: number
  /** Ticks the kart has been falling through a hole. */
  fallT: number
  /** Stalled at the start (ticks). */
  stallT: number
  /** Ticks the accelerator has been held without a break (for the start). */
  accelT: number
  /** The last centre-line sample it stood on the road at: where a rescue sets it down. */
  safeIdx: number
  /** Arena: the last safe spot. */
  safeX: number
  safeZ: number

  item: ItemId | null
  /** Uses left of a triple. */
  itemN: number
  /** The roulette is spinning: ticks left. */
  rouletteT: number
  /** What the roulette will land on. */
  rouletteItem: ItemId | null
  /** A slick held out behind. */
  trailing: boolean
  /** Suds balls circling the kart. */
  orbit: number
  itemHeld: boolean
  driftHeld: boolean

  /** Ground under the kart, as last sampled. */
  surface: Surface
  idx: number
  s: number
  lat: number
  /** The lap it is on: 0 on the grid behind the line, 1 once it has crossed it. */
  lap: number
  /** The highest lap reached (a kart that backs over the line does not start a new one). */
  maxLap: number
  /** Best progress mark this lap, for the lap count's honesty (0..3 quarters passed). */
  gate: number
  /** Metres raced: lap * length + s. */
  progress: number
  /** 1 is first. */
  rank: number
  finished: boolean
  /** Ticks at the finish, 0 until then. */
  finishTick: number
  /** Tick the current lap began. */
  lapStart: number
  bestLap: number
  /** Driving the wrong way: ticks. */
  wrongT: number

  /** Battle: balloons left. */
  balloons: number
  /** Battle: out of the game. */
  out: boolean
  /** Battle: hits landed. */
  hits: number

  /** Events the kart caused this tick, for sound and particles (cleared every tick). */
  fx: number
  ai: AiState | null
  input: KartInput
}

export interface AiState {
  /** Where across the road it likes to be, -1..1. */
  lane: number
  laneT: number
  /** 0..1, how good. */
  skill: number
  /** Ticks until it uses its item. */
  itemT: number
  /** Ticks it has held the item it has now. */
  itemAge: number
  /** Ticks left holding a slick out behind. */
  holdT: number
  /** Times in a row it has been stuck; three and it asks for a rescue. */
  tries: number
  /** Stuck detection. */
  stuckT: number
  reverseT: number
  /** The wheel while backing out, -1 or 1; 0 leaves it to the lane it favours. */
  revSteer: number
  /** Battle: who it hunts, kart id or -1. */
  target: number
  /** Battle: where it is heading. */
  goalX: number
  goalZ: number
  goalT: number
  /** This racer's own top-speed trim. */
  pace: number
}

/** Bits of Kart.fx. */
export const FX = {
  hop: 1,
  land: 2,
  driftStart: 4,
  sparkUp: 8,
  miniBoost: 16,
  boost: 32,
  bump: 64,
  wall: 128,
  spin: 256,
  fall: 512,
  rescue: 1024,
  lap: 2048,
  itemBox: 4096,
  itemUse: 8192,
  hit: 16384,
  rocket: 32768,
  shieldPop: 65536,
  balloonPop: 131072,
  finish: 262144,
  finalLap: 524288,
  rouletteStop: 1048576,
  waxOn: 2097152,
  mudded: 4194304,
  /** Thrown off a ramp's lip (comes with `boost`; the landing is `land`, and `miniBoost` too if a trick paid off). */
  jump: 8388608,
  /** A trick was called at a ramp's lip. The landing that pays it is `land` with `miniBoost`. */
  trick: 16777216,
} as const

// ---------------------------------------------------------------- things on the course

export type EntityKind = 'slick' | 'suds' | 'seeker' | 'box' | 'hazard'

export interface Entity {
  id: number
  kind: EntityKind
  x: number
  y: number
  z: number
  vx: number
  vz: number
  yaw: number
  /** Kart id of whoever made it, or -1. */
  owner: number
  /** Ticks alive. */
  age: number
  /** Ticks left; 0 means until something ends it. */
  life: number
  /** slick: 0. suds: bounces left. seeker: target kart id. box: ticks until it is back (0 = there). hazard: index into the course's hazards. */
  a: number
  /** hazard: its phase in ticks. seeker: centre-line index hint. slick: 1 once it lies on the road (0 while it drops from a kart in the air). */
  b: number
  /** hazard: a state flag (popped up, struck out, knocked over). */
  c: number
  idx: number
  dead: boolean
}

export type RaceMode = 'race' | 'battle'
export type RacePhase = 'intro' | 'countdown' | 'racing' | 'finished'

export interface RaceSetup {
  mode: RaceMode
  track?: TrackId
  arena?: ArenaId
  speedClass: SpeedClass
  laps: number
  seed: number
  /** In grid order, first place first. A pace trims a CPU racer's top speed (default: dealt out by the seed). */
  racers: { char: CharId; control: Controller; slot: number; name: string; pace?: number }[]
}

/** A thing that happened, for the HUD, the sound and the network. */
export type RaceEvent =
  | { t: 'hit'; kart: number; by: number; how: EntityKind | 'wax' | 'mud' | 'hazard' | 'orbit' }
  | { t: 'item'; kart: number; item: ItemId }
  | { t: 'use'; kart: number; item: ItemId }
  | { t: 'lap'; kart: number; lap: number; ticks: number }
  | { t: 'finish'; kart: number; rank: number; ticks: number }
  | { t: 'out'; kart: number; by: number }
  | { t: 'mud'; by: number }
  | { t: 'go' }
  | { t: 'over' }

export interface SaveData {
  v: 1
  /** Best trophy per cup and class: 0 none, 1 bronze, 2 silver, 3 gold. Key `${cup}.${class}`. */
  trophies: Record<string, number>
  /** Best race time per track in ticks (any class). */
  best: Record<string, number>
  lastChar: CharId
  lastClass: SpeedClass
  music: number
  sfx: number
  muted: boolean
  /** Phones: the kart accelerates by itself. */
  autoAccel: boolean
  lastName: string
}
