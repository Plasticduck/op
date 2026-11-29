import { supabase } from '@/lib/supabase'
// Types only: a value import from the game would pull its code into every page that shows the board.
import type { LeaderEntry, LeaderScope, LeaderboardApi, RunResult } from '@/features/it/maxx/game/contract'

// Super Mighty Maxx's company leaderboard (migrations 0260, 0261). The game posts a run's score when it
// makes the top 10 and a player types a name; the game's header panel and the Dashboard card read
// it. RLS: the same account, owner/manager/technician or a grant of the game's page; each person
// inserts only as themselves; owners and the super admin remove. Rows are never edited.

export type { LeaderScope }

/** A board row. userId is the login that posted it (the office PC's login, not who played). */
export type MaxxScore = LeaderEntry & { userId: string | null; seconds: number }

const COLS = 'id, name, score, level, finished, seconds, created_at, user_id'

type Row = { id: string; name: string; score: number; level: string; finished: boolean; seconds: number; created_at: string; user_id: string | null }

const toScore = (r: Row): MaxxScore => ({
  id: r.id,
  name: r.name,
  score: r.score,
  level: r.level,
  finished: r.finished,
  at: r.created_at,
  seconds: r.seconds,
  userId: r.user_id,
})

/** Monday 00:00 in the browser's local time: when "this week" starts (the game's fake board agrees). */
export function maxxWeekStart(now = new Date()): Date {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return d
}

/** Best first: the higher score, and on a tie the earlier post, so a tie never pushes an older entry down. */
export async function fetchMaxxBoard(scope: LeaderScope, limit: number): Promise<MaxxScore[]> {
  let q = supabase.from('maxx_scores').select(COLS)
  if (scope === 'week') {
    const start = maxxWeekStart()
    const end = new Date(start)
    end.setDate(end.getDate() + 7)
    // Before next Monday too: a row dated ahead (the database dates every post itself since 0261)
    // must never sit on this week's board for good.
    q = q.gte('created_at', start.toISOString()).lt('created_at', end.toISOString())
  }
  const { data, error } = await q
    .order('score', { ascending: false })
    .order('created_at', { ascending: true })
    .limit(Math.max(1, Math.min(100, Math.floor(limit) || 1)))
  if (error) throw error
  return ((data ?? []) as Row[]).map(toScore)
}

/** The logins' names for "posted by" (owners only: RLS lets managers and up read the account's users). */
export async function fetchMaxxPosters(userIds: string[]): Promise<Record<string, string>> {
  const ids = [...new Set(userIds)].filter(Boolean)
  if (!ids.length) return {}
  const { data, error } = await supabase.from('users').select('id, name').in('id', ids)
  if (error) throw error
  return Object.fromEntries(((data ?? []) as { id: string; name: string }[]).map((u) => [u.id, u.name]))
}

const LEVEL_OK = /^(mw0[1-8]|rivals)$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// The game keeps a run it could not send at the head of this device's queue and retries it
// before any other, dropping it only when its name is refused. A run the table refused for its
// numbers would be refused on every retry and hold up the runs behind it, so the numbers are
// kept inside the table's checks here and only the name can be refused.
function rowFor(run: RunResult) {
  const score = Number.isFinite(run.score) ? Math.floor(run.score) : 1
  const seconds = Number.isFinite(run.seconds) ? Math.round(run.seconds) : 0
  return {
    // The run's own id, the same on every try: a run an earlier try stored (its answer lost on the
    // way back) is then a duplicate key, never a second row.
    ...(run.id && UUID.test(run.id) ? { id: run.id } : {}),
    name: run.name,
    score: Math.min(9_999_999, Math.max(1, score)),
    level: LEVEL_OK.test(run.level) ? run.level : run.finished ? 'mw08' : 'mw01',
    finished: !!run.finished,
    seconds: Math.min(86_400, Math.max(0, seconds)),
  }
}

type DbError = { code?: string; message?: string; details?: string }

function coded(message: string, code: 'name' | 'limit' | 'posted'): Error {
  return Object.assign(new Error(message), { code })
}

/** The row an earlier try of this run stored. */
async function storedRun(id: string): Promise<MaxxScore> {
  const { data, error } = await supabase.from('maxx_scores').select(COLS).eq('id', id).maybeSingle()
  if (error) throw error
  // Stored, then removed before this try asked (an Admin): it is not posted again.
  if (!data) throw coded('That score was posted already and has been removed since.', 'posted')
  return toScore(data as Row)
}

/**
 * Post a run as the signed-in login (account_id and user_id come from the column defaults, the
 * time from the database). Rejects with code 'name' when the name check refuses it, 'limit' after
 * too many posts in a row, and 'posted' when an earlier try of the run was stored and is gone
 * now; a run an earlier try stored resolves with that row. Any other failure rejects as it came,
 * and the game keeps the run to send later.
 */
export async function postMaxxScore(run: RunResult): Promise<MaxxScore> {
  const row = rowFor(run)
  const { data, error } = await supabase.from('maxx_scores').insert(row).select(COLS).single()
  if (error) {
    const e = error as DbError
    const message = e.message ?? ''
    // unique_violation on the key: the same run, sent before.
    if (e.code === '23505' && row.id) return storedRun(row.id)
    // check_violation (maxx_scores_name_check): rowFor() keeps the other checks from failing.
    if (e.code === '23514' && !/(score|level|seconds)_check/i.test(message)) throw coded('That name is not allowed on the board.', 'name')
    if (e.code === 'P0001' && /too many scores in a row/i.test(message)) throw coded('Too many scores in a row. Try again in a couple of minutes.', 'limit')
    throw error
  }
  return toScore(data as Row)
}

/** Remove a score (owners and the super admin). Its errors are worded for a person. */
export async function deleteMaxxScore(id: string): Promise<void> {
  const { data, error } = await supabase.from('maxx_scores').delete().eq('id', id).select('id')
  if (error) {
    throw new Error(/fetch|network/i.test(error.message) ? "Couldn't reach the server. Check the connection and try again." : "Couldn't remove it. Try again.")
  }
  // RLS turns a delete someone may not make into one that removes nothing. The panel offers it only
  // to those it allows, so the likely reason is another Admin removing it first.
  if (!data?.length) throw new Error('Nothing was removed. It may already be gone, or this login cannot remove scores.')
}

let channelSeq = 0

/**
 * Call onChange when a score is posted or removed. One channel per subscriber, each with a name
 * of its own: the game, its header panel and the Dashboard card can all listen on one page.
 */
export function subscribeMaxxScores(onChange: () => void): () => void {
  const name = `maxx-scores-${++channelSeq}-${Date.now().toString(36)}`
  const ch = supabase
    .channel(name)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'maxx_scores' }, () => onChange())
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'maxx_scores' }, () => onChange())
    .subscribe()
  return () => {
    void supabase.removeChannel(ch)
  }
}

/** What the game page hands the game (MaxxGame's `leaderboard`). Make it once and keep it. */
export function createMaxxLeaderboardApi(): LeaderboardApi {
  return {
    top: async (scope, limit) =>
      (await fetchMaxxBoard(scope, limit)).map(({ id, name, score, level, finished, at }) => ({ id, name, score, level, finished, at })),
    submit: async (run) => {
      const { id, name, score, level, finished, at } = await postMaxxScore(run)
      return { id, name, score, level, finished, at }
    },
    watch: subscribeMaxxScores,
  }
}

/** Where the app's board views read from: the database, or a stand-in on a dev page. */
export interface MaxxBoardSource {
  fetch(scope: LeaderScope, limit: number): Promise<MaxxScore[]>
  subscribe(onChange: () => void): () => void
  posters?(userIds: string[]): Promise<Record<string, string>>
  remove?(id: string): Promise<void>
}

export const maxxBoardSource: MaxxBoardSource = {
  fetch: fetchMaxxBoard,
  subscribe: subscribeMaxxScores,
  posters: fetchMaxxPosters,
  remove: deleteMaxxScore,
}

export function formatMaxxScore(score: number): string {
  return score.toLocaleString('en-US')
}

/** 'mw05' as MW05, 'rivals' as Rival Row. */
export function maxxLevelLabel(level: string): string {
  if (level === 'rivals') return 'Rival Row'
  return /^mw0[1-8]$/.test(level) ? level.toUpperCase() : level
}
