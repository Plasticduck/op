import { supabase } from '@/lib/supabase'
// Types only: a value import from the game would pull its code into every page that shows the board.
import type { BoardKind, BoardRow, CartBoardApi, CartRun } from '@/features/it/cart/game/board'
import type { CharId } from '@/features/it/cart/game/types'

// Mighty Kart's company leaderboard (migration 0300). The game posts a Grand Prix under a typed
// name: the cup's result and the time of each of its races. RLS: the same account,
// owner/manager/technician or a grant of the game's page; each person inserts only as
// themselves; owners and the super admin remove. Rows are never edited.

type Row = { id: string; name: string; kind: string; course: string; speed_class: number; racer: string; ms: number; points: number; created_at: string }
type Failure = { code?: string; message: string }
type Answer<T> = { data: T | null; error: Failure | null }

// cart_scores is not in database.types.ts until 0300 is applied and the types are regenerated;
// until then the table is reached through this narrow view of the client. Swap it for
// supabase.from('cart_scores') once the generated types have it.
interface Query extends PromiseLike<Answer<Row[]>> {
  select(cols: string): Query
  eq(col: string, value: string | number): Query
  order(col: string, opts?: { ascending: boolean }): Query
  limit(n: number): Query
  insert(rows: object[]): PromiseLike<Answer<null>>
}
const table = (): Query => (supabase as unknown as { from(name: string): Query }).from('cart_scores')

const COLS = 'id, name, kind, course, speed_class, racer, ms, points, created_at'

const toRow = (r: Row): BoardRow => ({ id: r.id, name: r.name, char: r.racer as CharId, speedClass: r.speed_class, ms: r.ms, points: r.points, at: r.created_at })

/** Best first: a track's fastest races, or a cup's most points with ties to the quicker. */
export async function fetchCartBoard(kind: BoardKind, course: string, limit: number): Promise<BoardRow[]> {
  let q = table().select(COLS).eq('kind', kind).eq('course', course)
  q = kind === 'cup' ? q.order('points', { ascending: false }).order('ms', { ascending: true }) : q.order('ms', { ascending: true })
  const { data, error } = await q.order('created_at', { ascending: true }).limit(Math.max(1, Math.min(50, Math.floor(limit) || 1)))
  if (error) throw error
  return (data ?? []).map(toRow)
}

/**
 * Post results as the signed-in login (account_id and user_id come from the column defaults,
 * the time from the database). Rejects with code 'name' when the name check refuses it. A run
 * an earlier try already stored (the same id) counts as posted.
 */
export async function postCartRuns(runs: CartRun[]): Promise<void> {
  if (!runs.length) return
  const rows = runs.map((r) => ({
    id: r.id,
    name: r.name,
    kind: r.kind,
    course: r.course,
    speed_class: r.speedClass,
    racer: r.char,
    ms: Math.min(3_600_000, Math.max(45_000, Math.round(r.ms))),
    points: r.kind === 'cup' ? Math.min(40, Math.max(0, Math.round(r.points))) : 0,
  }))
  const { error } = await table().insert(rows)
  if (!error) return
  // unique_violation on the key: sent before, its answer lost on the way back.
  if (error.code === '23505') return
  // check_violation on the name: the only check a real run can fail (the numbers are kept in range above).
  if (error.code === '23514' && /name/i.test(error.message)) throw Object.assign(new Error('That name is not allowed on the board.'), { code: 'name' })
  throw error
}

/** True once the board's table exists (migration 0300 applied) and this login may read it. */
export async function cartBoardReady(): Promise<boolean> {
  const { error } = await table().select('id').limit(1)
  return !error
}

/** What the game page hands the game (CartGame's `board`). Make it once and keep it. */
export function createCartBoardApi(): CartBoardApi {
  return { top: fetchCartBoard, submit: postCartRuns }
}
