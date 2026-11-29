// The company leaderboard, drawn the one way the game shows it: on the title's attract pages,
// on the LEADERBOARD screen and after a name is saved. A row is the rank, the name, the 7-digit
// score and how far the run got: its site plate (MW05) or a trophy for a run that beat the game.
// The row posted last from this page (for ten minutes, `leaderboard.mine`) sits on a blue bar,
// so whoever just played finds themselves on the attract pages; only the last, since on the
// break room's PC every row of the day was posted from it. The row just saved flashes, with the
// cursor.
//
// The rows' strings are made when the board changes (Leaderboard.version), never while drawing.
import type { LeaderEntry, LeaderScope, Leaderboard } from '../../contract'
import { measureText } from '../../engine/text'
import { PAL, stepRect } from '../../engine/ui'
import { LEVEL_META, RIVALS_META } from '../../levels/meta'
import { say } from '../title/kit'

type G = CanvasRenderingContext2D

export const SCOPE_NAME: Record<LeaderScope, string> = { week: 'THIS WEEK', all: 'ALL TIME' }
export const SCOPE_TOP: Record<LeaderScope, string> = { week: 'TOP 10 THIS WEEK', all: 'TOP 10 ALL TIME' }

/** One row of a board, ready to draw. */
export interface BoardRow {
  readonly id: string
  readonly rank: string
  readonly name: string
  readonly score: string
  /** The site plate of the furthest level (MW05), RIVAL for a run spent on Rival Row, or the trophy. */
  readonly reached: string
  readonly finished: boolean
  readonly mine: boolean
}

/** Pixels from one row's top to the next. Rows are scale 2: 14 px of capitals. */
export const ROW_PITCH = 19
/** How wide a board's rows are, rank to level. */
export const ROWS_W = 424
const RANK_R = 34
const NAME_X = 46
const SCORE_R = 348
const REACH_X = 364

const PLATES: Record<string, string> = { [RIVALS_META.id]: 'RIVAL' }
for (const m of LEVEL_META) PLATES[m.id] = m.site

/** How far a run got, as the board shows it. */
export function reachedLabel(level: string, finished: boolean): string {
  if (finished) return '{trophy}'
  return Object.prototype.hasOwnProperty.call(PLATES, level) ? PLATES[level] : level.toUpperCase().slice(0, 5)
}

/** A score as the game shows every score: seven digits. */
export function score7(n: number): string {
  const v = Math.max(0, Math.min(9_999_999, Math.floor(n) || 0))
  return String(v).padStart(7, '0')
}

function rowOf(e: LeaderEntry, i: number, mine: ReadonlySet<string>): BoardRow {
  return { id: e.id, rank: String(i + 1), name: e.name, score: score7(e.score), reached: reachedLabel(e.level, e.finished), finished: e.finished, mine: mine.has(e.id) }
}

/** Each board's rows, made again only when the board has changed. */
export interface BoardRows {
  rows(lb: Leaderboard, scope: LeaderScope): readonly BoardRow[]
}

export function createBoardRows(): BoardRows {
  const made: Record<LeaderScope, { v: number; of: Leaderboard | null; rows: BoardRow[] }> = {
    week: { v: -1, of: null, rows: [] },
    all: { v: -1, of: null, rows: [] },
  }
  return {
    rows(lb, scope) {
      const m = made[scope]
      if (m.v !== lb.version || m.of !== lb) {
        m.v = lb.version
        m.of = lb
        m.rows = lb.entries(scope).map((e, i) => rowOf(e, i, lb.mine))
      }
      return m.rows
    },
  }
}

const RANK_COLOR = [PAL.yellow[2], PAL.grey[5], PAL.wood[5]]
const BOB = [0, 1, 2, 1]

/**
 * The rows with their left edge at x and the first row's top at y. `hot` is the id of a row to
 * flash (the one just saved), `t` a tick count for the flash and the cursor's bob.
 */
export function drawRows(g: G, rows: readonly BoardRow[], x: number, y: number, t: number, hot = ''): void {
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]
    const ry = y + i * ROW_PITCH
    const lit = r.id === hot
    if (lit) stepRect(g, x - 8, ry - 3, ROWS_W + 16, ROW_PITCH + 1, 2, (t >> 3) & 1 ? PAL.blue[1] : PAL.brandBlue)
    else if (r.mine) stepRect(g, x - 8, ry - 3, ROWS_W + 16, ROW_PITCH + 1, 2, PAL.blue[0])
    if (lit) say(g, '{pointer}', x - 12 + BOB[(t >> 3) & 3], ry, 2, PAL.yellow[2], 'right', PAL.outline)
    say(g, r.rank, x + RANK_R, ry, 2, i < 3 ? RANK_COLOR[i] : PAL.blue[3], 'right', PAL.outline)
    say(g, r.name, x + NAME_X, ry, 2, lit ? PAL.yellow[2] : PAL.white, 'left', PAL.outline)
    say(g, r.score, x + SCORE_R, ry, 2, lit ? PAL.yellow[2] : PAL.white, 'right', PAL.outline)
    say(g, r.reached, x + REACH_X, ry, 2, r.finished ? PAL.yellow[2] : PAL.blue[3], 'left', PAL.outline)
  }
}

/** What a board with no rows says instead, centred on cx from y down: an invitation, or why it is empty. */
export function drawEmpty(g: G, lb: Leaderboard, scope: LeaderScope, cx: number, y: number): void {
  if (lb.state === 'loading' || lb.state === 'idle') {
    say(g, 'LOADING THE BOARD...', cx, y + 40, 2, PAL.blue[3], 'center', PAL.outline)
    return
  }
  if (lb.state === 'offline') {
    say(g, 'THE BOARD CANNOT BE', cx, y + 26, 2, PAL.white, 'center', PAL.outline)
    say(g, 'REACHED RIGHT NOW.', cx, y + 48, 2, PAL.white, 'center', PAL.outline)
    say(g, 'SCORES ARE KEPT AND SENT LATER.', cx, y + 80, 1, PAL.blue[3])
    return
  }
  say(g, scope === 'week' ? 'NO SCORES THIS WEEK YET.' : 'NO SCORES YET.', cx, y + 18, 2, PAL.white, 'center', PAL.outline)
  say(g, 'BE THE FIRST!', cx, y + 50, 3, PAL.yellow[2], 'center', PAL.outline)
  say(g, 'PLAY A RUN AND PUT YOUR NAME UP HERE.', cx, y + 92, 1, PAL.blue[3])
}

/** Left edge that centres the rows on cx. */
export function rowsLeft(cx: number): number {
  return Math.round(cx - ROWS_W / 2)
}

/** The widest a name can draw at the rows' scale, for checks: twelve of the widest letter. */
export function widestName(): number {
  return measureText('WWWWWWWWWWWW', 2)
}
