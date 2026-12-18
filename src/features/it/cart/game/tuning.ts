// Every gameplay number in one place. Speeds m/s, accelerations m/s², times in seconds unless
// the name ends in T (ticks). Change these, then run `node scripts/cart/test.mjs`.
import type { CharId, CharStats, ItemId, SpeedClass } from './types'

export const CLASS_NAMES = ['BASIC WASH', 'DELUXE WASH', 'MIGHTY WASH'] as const

export const TUNING = {
  /** Top speed on the road by class. */
  topSpeed: [23, 28, 33] as const,
  /** How fast a kart closes on its top speed: speed gains (top - speed) * accelK per second. */
  accelK: 0.62,
  /** A floor under that, so the last few m/s do not take forever. */
  accelMin: 2.2,
  brake: 30,
  coast: 5,
  reverseTop: 9,
  /** Over the top speed (a boost just ended, rough ground): lose this fraction of the excess per second. */
  overDrag: 2.6,
  /** Rough ground overrides that with a harder pull. */
  roughDrag: 5.5,

  /** Turn rate at full lock, rad/s, at the speed where steering is sharpest. */
  turn: 1.75,
  /** Below this speed steering fades to nothing. */
  turnFadeSpeed: 6,
  /** How much turn rate is lost at top speed (0..1). */
  turnHighSpeedLoss: 0.3,
  /** Steering input smoothing, per second. */
  steerRate: 9,
  /** Sideways slide gained per unit of (turn rate * speed), and how fast grip kills it, per second. */
  slideGain: 0.16,
  grip: 6.5,

  /** Top-speed multipliers by surface. */
  shoulderMul: 0.86,
  roughMul: 0.5,
  mudPatchMul: 0.62,
  /** Grip multipliers. */
  iceGrip: 0.16,
  oilGrip: 0.1,
  iceTurn: 0.6,
  /** How much harder a turn throws a kart sideways on ice and on oil. */
  iceSlide: 2.2,
  oilSlide: 2.6,

  gravity: 34,
  hopSpeed: 4.4,
  /** Leaving the ground over a crest needs this much gap, metres. */
  airGap: 0.05,
  /** Hills: top speed lost per unit of slope climbing (and gained going down), with the slope counted up to hillMax. */
  hillTop: 0.45,
  hillMax: 0.3,
  /** Ground that rises more than this in one tick is a wall, not a slope (the side or the back of a ramp), metres. */
  stepUp: 0.7,

  /** In the air off a ramp or a crest a kart falls slower than in a hop (`gravity`), so the arc is long and low. */
  jumpGravity: 26,
  /** Seconds in the air off a ramp on level road or a steady slope: jumpAir0 + jumpAirK * power. */
  jumpAir0: 0.3,
  jumpAirK: 0.65,
  /** Below this fraction of the class's top speed a ramp throws a kart less high, down to jumpMinLift of the full throw. */
  jumpFullSpeed: 0.75,
  jumpMinLift: 0.45,
  /** How much of its steering a kart keeps in a ramp's flight. */
  jumpSteer: 0.2,
  /** In a flight a kart turns with the road under it, up to this rate (rad/s): enough for a bend of about 75 m radius. */
  jumpLean: 0.42,
  /** The lip's own push. */
  jumpBoostT: 40,
  jumpBoostPow: 1.12,
  /** A trick: the hop button pressed on the wedge or within this many ticks of leaving the lip... */
  trickWindowT: 12,
  /** ...pays this boost on landing. */
  trickBoostT: 54,
  trickBoostPow: 1.25,
  /** A ramp with a gap throws every kart at no less than a speed between these, set by the gap's length. */
  gapSpeedMin: 18,
  gapSpeedMax: 24,
  /** Over a gap a kart's nose stays within this of the road's direction, radians. */
  gapYaw: 0.22,
  /** A flight over a gap is planned to come down this far beyond the far edge, metres. */
  gapClear: 3.5,
  /** A rescue near a ramp sets the kart down this far before the wedge, metres. */
  rampRunUp: 24,

  /**
   * Drifting: slowest speed it holds at, turn rates (rad/s) steering out of / neutral / into the turn.
   * Set against the tracks' corners (half are wider than 54 m, the hairpins about 32 m, measured down
   * the middle of the road): at Deluxe speed neutral holds a 47 m bend, full in 19 m, full out 112 m.
   */
  driftMinSpeed: 11,
  driftTurnOut: 0.25,
  driftTurnMid: 0.6,
  driftTurnIn: 1.45,
  /** The outward slide of a drift as a fraction of speed. */
  driftSlide: 0.17,
  /** Charge per tick: base, plus this much more with the stick held into the turn. */
  driftChargeBase: 1,
  driftChargeIn: 0.55,
  /** Charge for blue sparks, then gold. */
  driftLevel1: 62,
  driftLevel2: 138,
  miniBoostT: [0, 34, 78] as const,
  miniBoostPow: 1.22,

  /** Item and pad boosts. */
  shineT: 96,
  shinePow: 1.36,
  padT: 60,
  padPow: 1.3,
  rocketT: 80,
  rocketPow: 1.32,
  /** The start: accelerator pressed this many ticks or fewer before GO earns the rocket start. */
  rocketWindowT: 24,
  draftBoostT: 70,
  draftPow: 1.18,
  /** Drafting: how close, how long (ticks), and how lined up (dot product of headings and of the offset). */
  draftNear: 3,
  draftFar: 13,
  draftNeedT: 80,

  kartRadius: 1.15,
  /** Karts push each other apart; this much of the closing speed is traded. */
  bumpRestitution: 0.45,
  wallSpeedKeep: 0.72,
  /** Rough-ground fence: how far past the road's edge a kart may go. */
  margin: 16,
  shoulder: 1.8,

  spinT: 66,
  /** Speed kept on a spin, per tick. */
  spinDrag: 0.955,
  safeT: 100,
  waxT: 60 * 8,
  waxPow: 1.26,
  mudT: 60 * 5,
  mudMul: 0.72,
  rescueT: 110,
  fallT: 38,
  rouletteT: 100,
  /** The roulette can be stopped early once it has spun this long. */
  rouletteMinT: 30,
  boxRespawnT: 60 * 3,
  boxRadius: 1.7,

  slickRadius: 1.25,
  slickLifeT: 60 * 90,
  sudsSpeedMul: 1.75,
  sudsRadius: 0.95,
  sudsBounces: 6,
  sudsLifeT: 60 * 10,
  seekerSpeedMul: 1.6,
  seekerLifeT: 60 * 14,
  orbitRadius: 2.3,

  /** Battle. */
  balloons: 3,
  battleTopSpeed: [19, 22, 25] as const,
  battleTimeT: 60 * 180,

  /** CPU racers: lateral grip they plan corners with (m/s²), by class. */
  aiCornerG: [15, 18, 21] as const,
  /** Their top speed against the class's, slowest racer to fastest. */
  aiPace: [0.9, 0.925, 0.95, 0.972, 0.992] as const,
  aiClassPace: [0.95, 0.985, 1.02] as const,
  /** Rubber band: at this many metres ahead of / behind the best human they are slowed / sped by the most. */
  bandRange: 170,
  bandSlow: 0.09,
  bandFast: 0.11,
  /**
   * Whoever leads a race, person or CPU, loses this much of their top speed once they are
   * leadRange metres clear of second place, and in proportion below that: level with second
   * it is nothing, so a close fight is a fair one and a runaway can be caught.
   */
  leadSlow: 0.05,
  leadRange: 50,

  countdownT: 60 * 3 + 30,
  introT: 60 * 4,
  /** After the last human finishes, the rest get this long before their places are worked out. */
  finishHoldT: 60 * 6,
} as const

/** Light, quick and easily shoved; middleweights; heavy, fast and slow to get going. */
export const STATS: Record<CharId, CharStats> = {
  bubbles: { top: 0.975, accel: 1.22, turn: 1.1, weight: 0.7, rough: 0.06 },
  sunny: { top: 0.985, accel: 1.15, turn: 1.06, weight: 0.8, rough: 0.02 },
  maxx: { top: 1.0, accel: 1.0, turn: 1.0, weight: 1.0, rough: 0.0 },
  dusty: { top: 0.995, accel: 1.04, turn: 1.0, weight: 1.0, rough: 0.12 },
  tilly: { top: 1.03, accel: 0.84, turn: 0.93, weight: 1.45, rough: 0.05 },
  muddy: { top: 1.025, accel: 0.88, turn: 0.95, weight: 1.3, rough: 0.1 },
}

export const ITEM_IDS: readonly ItemId[] = ['shine', 'shine3', 'slick', 'suds', 'suds3', 'seeker', 'wax', 'mud', 'bubble']

/**
 * The roulette's odds by place (first to sixth), in the order of ITEM_IDS. The leader draws
 * the least of it: mostly a slick, seldom a boost or a shield, so a lead is not also armoured.
 * Second place draws the seeker more than anyone, since the seeker goes for the racer ahead.
 * The back of the pack draws the big equalisers.
 */
export const ITEM_ODDS: readonly (readonly number[])[] = [
  // shine shine3 slick suds suds3 seeker wax mud bubble
  [4, 0, 60, 28, 0, 0, 0, 0, 8],
  [18, 2, 19, 23, 8, 18, 0, 0, 12],
  [20, 8, 15, 18, 12, 17, 2, 0, 8],
  [18, 14, 8, 10, 14, 20, 8, 3, 5],
  [14, 20, 4, 6, 12, 18, 14, 8, 4],
  [10, 24, 0, 4, 10, 14, 22, 14, 2],
]
export const BATTLE_ODDS: readonly number[] = [10, 0, 20, 30, 14, 14, 6, 0, 6]

export const ITEM_NAMES: Record<ItemId, string> = {
  shine: 'TIRE SHINE',
  shine3: 'TRIPLE SHINE',
  slick: 'SOAP SLICK',
  suds: 'SUDS SHOT',
  suds3: 'TRIPLE SUDS',
  seeker: 'SEEKER SPONGE',
  wax: 'HOT WAX',
  mud: 'MUD STORM',
  bubble: 'BUBBLE SHIELD',
}

/** Points for first to sixth in a Grand Prix race. */
export const GP_POINTS = [10, 7, 5, 3, 2, 1] as const

export function classTop(c: SpeedClass): number {
  return TUNING.topSpeed[c]
}
