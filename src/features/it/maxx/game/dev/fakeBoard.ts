// A leaderboard for the dev page, kept in localStorage, so the board, the name entry and the
// queue can be seen and checked without the app or Supabase. It answers like the app's
// (src/lib/queries/maxxScores.ts): best first, ties to the earlier post, 'week' from Monday
// 00:00 local time, rejects with { code: 'name' } or { code: 'limit' } the way the server does,
// and stores a run under its own id (a uuid), so a run sent again comes back as the entry it
// already has.
//
// The dev page's query parameter lb= picks how it behaves:
//   lb=local     (default) a working board
//   lb=off       no board at all (the game must ask no name and show no board)
//   lb=offline   every call fails (the game must queue and say so)
//   lb=slow      a working board that answers after 1.5 s
//   lb=refuse    the server refuses every name (code 'name')
//   lb=limit     the board answers but refuses every post as one too many in a row (code 'limit')
// lbseed=1 fills it with twelve made-up scores first; lbfresh=1 empties it first.
import type { LeaderEntry, LeaderScope, LeaderboardApi, RunResult } from '../contract'

const KEY = 'smm.dev.board.v1'
const SEED: Array<[string, number, string, boolean, number]> = [
  ['TINA R.', 412300, 'mw08', true, 3],
  ['MARCUS', 301250, 'mw07', false, 1],
  ['JO ANN', 254800, 'mw06', false, 9],
  ['DEV TEAM', 198700, 'mw05', false, 2],
  ['LUIS G.', 150400, 'mw05', false, 12],
  ['BETH', 99100, 'mw04', false, 0],
  ['O\'NEIL', 75000, 'mw03', false, 4],
  ['SAM-I', 52000, 'mw03', false, 20],
  ['KAY', 30500, 'mw02', false, 1],
  ['RAY B.', 22000, 'mw02', false, 15],
  ['ZED', 9000, 'mw01', false, 3],
  ['ANNA', 4200, 'mw01', false, 30],
]

export type FakeBoardMode = 'local' | 'off' | 'offline' | 'slow' | 'refuse' | 'limit'
export const FAKE_BOARD_MODES: readonly FakeBoardMode[] = ['local', 'off', 'offline', 'slow', 'refuse', 'limit']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The fake as the dev page keeps it (window.__maxxBoard): checks switch it mid-run, e.g. offline then back. */
export interface FakeBoard extends LeaderboardApi {
  mode: Exclude<FakeBoardMode, 'off'>
  /** Every entry it holds, best first. */
  all(): LeaderEntry[]
  /** How many submit() calls reached it, accepted or not. */
  readonly calls: number
}

function weekStart(now: Date): Date {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return d
}

function load(): LeaderEntry[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(v) ? (v as LeaderEntry[]) : []
  } catch {
    return []
  }
}

function store(list: LeaderEntry[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
  } catch {
    // The fake forgets; fine for a dev page.
  }
}

function fail(code: string): Error {
  return Object.assign(new Error(code), { code })
}

export function createFakeBoard(mode: FakeBoardMode, opts: { seed?: boolean; fresh?: boolean } = {}): FakeBoard | undefined {
  if (mode === 'off') return undefined
  if (opts.fresh) store([])
  if (opts.seed) {
    const now = Date.now()
    store(SEED.map(([name, score, level, finished, daysAgo], i) => ({ id: 'seed-' + i, name, score, level, finished, at: new Date(now - daysAgo * 86_400_000 - i * 60_000).toISOString() })))
  }
  const listeners = new Set<() => void>()
  const best = (a: LeaderEntry, b: LeaderEntry) => b.score - a.score || (a.at < b.at ? -1 : 1)
  let n = 0
  let calls = 0

  const board: FakeBoard = {
    mode,
    get calls() {
      return calls
    },
    all: () => load().sort(best),
    async top(scope: LeaderScope, limit: number) {
      await wait()
      if (board.mode === 'offline') throw fail('offline')
      const from = scope === 'week' ? weekStart(new Date()).toISOString() : ''
      return load()
        .filter((e) => e.at >= from)
        .sort(best)
        .slice(0, limit)
    },
    async submit(run: RunResult) {
      calls++
      await wait()
      if (board.mode === 'offline') throw fail('offline')
      if (board.mode === 'refuse') throw fail('name')
      if (board.mode === 'limit') throw fail('limit')
      const id = typeof run.id === 'string' && UUID.test(run.id) ? run.id : `dev-${Date.now()}-${n++}`
      const had = load().find((e) => e.id === id)
      if (had) return had
      const entry: LeaderEntry = { id, name: run.name, score: run.score, level: run.level, finished: run.finished, at: new Date().toISOString() }
      store([...load(), entry])
      for (const fn of listeners) fn()
      return entry
    },
    watch(onChange) {
      listeners.add(onChange)
      return () => listeners.delete(onChange)
    },
  }
  const wait = () => new Promise<void>((r) => setTimeout(r, board.mode === 'slow' ? 1500 : 30))
  return board
}
