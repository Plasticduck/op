import type { CharId } from './types'

export interface CharInfo {
  name: string
  /** One line for the select screen. */
  blurb: string
  /** What the racer shouts when picked. */
  call: string
  /** What it is like to drive: shown as bars, each 1 to 5 (the numbers behind them are STATS in tuning.ts). */
  speed: number
  accel: number
  handling: number
  /** How hard it is to shove. */
  heft: number
  /** How well it keeps its speed off the road. */
  offroad: number
  weight: 'LIGHT' | 'MEDIUM' | 'HEAVY'
  /** The card's colour on the select screen. */
  tint: string
}

export const ROSTER: Record<CharId, CharInfo> = {
  maxx: { name: 'MIGHTY MAXX', blurb: 'The hero. Good at everything.', call: 'STAY MIGHTY!', speed: 3, accel: 3, handling: 3, heft: 3, offroad: 1, weight: 'MEDIUM', tint: '#e02b2b' },
  tilly: { name: 'TILLY', blurb: 'Drives herself. Fast, and hard to shove.', call: 'BEEP BEEP!', speed: 5, accel: 1, handling: 2, heft: 5, offroad: 2, weight: 'HEAVY', tint: '#9a84cf' },
  bubbles: { name: 'BUBBLES', blurb: 'Light as air. Quick off the line.', call: 'POP POP!', speed: 2, accel: 5, handling: 5, heft: 1, offroad: 3, weight: 'LIGHT', tint: '#4fb3e8' },
  dusty: { name: 'DUSTY', blurb: 'At home in the dirt. Rough ground barely slows him.', call: 'DIG IN!', speed: 3, accel: 3, handling: 3, heft: 3, offroad: 5, weight: 'MEDIUM', tint: '#d9944a' },
  sunny: { name: 'SUNNY', blurb: 'A roadrunner. Nimble and eager.', call: 'ZIP ZIP!', speed: 2, accel: 4, handling: 4, heft: 2, offroad: 2, weight: 'LIGHT', tint: '#f2b632' },
  muddy: { name: 'MUDDY', blurb: 'The villain. Heavy, fast and a little slippery.', call: 'GET DIRTY!', speed: 4, accel: 2, handling: 2, heft: 4, offroad: 4, weight: 'HEAVY', tint: '#7a4b2a' },
}

export const SHORT_NAME: Record<CharId, string> = { maxx: 'MAXX', tilly: 'TILLY', bubbles: 'BUBBLES', dusty: 'DUSTY', sunny: 'SUNNY', muddy: 'MUDDY' }
