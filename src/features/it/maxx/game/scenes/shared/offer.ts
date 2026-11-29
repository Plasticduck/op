// A run's score offered to the company leaderboard. A run is the Session from one resetSession()
// to the next, and it is offered where it ends: game over, the end of the ending, END RUN on the
// map, and NEW GAME on the title over a run someone walked away from. Each of those scenes asks
// runToOffer() and then shows the name entry (when the score makes the board, or the board is
// unknown) or says kindly that it did not (notOnBoard()).
import type { GameCtx, Leaderboard, RunResult, Session } from '../../contract'
import { LEVEL_META, RIVALS_META } from '../../levels/meta'
import { score7 } from './board'

/** The board's columns take these (the table's check: mw01..mw08 or rivals). */
const BOARD_LEVELS: ReadonlySet<string> = new Set([...LEVEL_META.map((m) => m.id), RIVALS_META.id])
const MAX_SCORE = 9_999_999
const MAX_SECONDS = 86_400

// The runs already offered, by their session: a run must never be offered twice, whichever way
// the scenes are left. A run is told apart by its score, its time and how far it got.
const offered = new WeakMap<Session, string>()
const markOf = (s: Session) => `${Math.floor(s.score)}|${s.playTicks}|${s.reached}|${s.finished}`

/**
 * The run in the session as the board would take it (name still to come), or null when there is
 * nothing to offer: no board on this page, no score, a run that never entered a real level (the
 * sandbox), or a run already offered.
 */
export function runToOffer(game: GameCtx): RunResult | null {
  const lb = game.leaderboard
  const s = game.session
  if (!lb || !lb.available) return null
  const score = Math.min(MAX_SCORE, Math.floor(s.score))
  if (!(score >= 1) || !BOARD_LEVELS.has(s.reached)) return null
  if (offered.get(s) === markOf(s)) return null
  const ticks = Number.isFinite(s.playTicks) ? Math.max(0, s.playTicks) : 0
  return { name: '', score, level: s.reached, finished: s.finished === true, seconds: Math.min(MAX_SECONDS, Math.round(ticks / 60)) }
}

/** This session's run has been offered: runToOffer() says null for it from now on. */
export function markOffered(game: GameCtx): void {
  offered.set(game.session, markOf(game.session))
}

/**
 * Why a score is not on the board, kindly, in two lines: the score was below every board's
 * tenth place. The week's tenth is the lower of the two. [] when the boards are not known.
 */
export function notOnBoard(lb: Leaderboard): readonly [string, string] | null {
  const week = lb.entries('week')
  if (lb.state !== 'ok' || week.length === 0) return null
  return ['NOT ON THE BOARD THIS TIME.', `THIS WEEK'S TOP 10 STARTS AT ${score7(week[week.length - 1].score)}.`]
}

/** Where a score would land, as one line ('#3 THIS WEEK   #8 ALL TIME'), '' when unknown. */
export function rankLine(week: number | null, all: number | null): string {
  const parts: string[] = []
  if (week) parts.push(`#${week} THIS WEEK`)
  if (all) parts.push(`#${all} ALL TIME`)
  return parts.join('   ')
}
