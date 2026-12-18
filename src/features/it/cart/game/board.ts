// The company leaderboard's contract: what the game posts and what the page (or a dev
// stand-in) answers. Two boards: the fastest race on each track, and the best Grand Prix.
import type { CharId, SpeedClass } from './types'

export type BoardKind = 'race' | 'cup'

export interface CartRun {
  /** A uuid made once per result, so a retry never posts it twice. */
  id: string
  name: string
  kind: BoardKind
  /** A track id for a race, a cup id for a Grand Prix. */
  course: string
  speedClass: SpeedClass
  char: CharId
  /** The race's time, or the cup's four race times added up, in milliseconds. */
  ms: number
  /** Grand Prix points; 0 for a race. */
  points: number
}

export interface BoardRow {
  id: string
  name: string
  char: CharId
  speedClass: number
  ms: number
  points: number
  at: string
}

export interface CartBoardApi {
  /** Best first: a track's fastest times, or a cup's most points (ties by time). */
  top(kind: BoardKind, course: string, limit: number): Promise<BoardRow[]>
  /** Post results under one name. Rejects with `code: 'name'` if the name is refused. */
  submit(runs: CartRun[]): Promise<void>
}

/** Letters, digits, spaces, dot, dash and apostrophe, 1 to 12 long: what a name on the board may be. */
export function cleanName(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9 .'-]/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 12)
    .trim()
}

export function runId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  // An old browser: a random v4 the long way.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : (r & 3) | 8).toString(16)
  })
}
