// The game's side of the company leaderboard (GameCtx.leaderboard). The page hands the game a
// LeaderboardApi (Supabase in the app, a fake on the dev page); this wraps it so that scenes can
// draw from a synchronous cache, never see a rejected promise, and keep working offline: a run
// that cannot be posted now is kept in localStorage and posted by a later refresh().
//
// The kept runs live in localStorage and nowhere else, because more than one game can hold them
// at once: two tabs on one PC, or a game left and opened again while a send is still out. Each
// change reads the stored list afresh and writes it back (added to, or taken from by the run's
// id), a send reads it afresh before each run, and only one tab sends at a time where the
// browser has locks. Each run carries an id of its own, made once and sent with every try, so a
// run that does get sent twice (an answer lost after the insert) is one row on the board.
import { BOARD_SIZE } from '../contract'
import type { LeaderEntry, LeaderScope, Leaderboard, LeaderboardApi, RunResult, SubmitOutcome } from '../contract'

export interface GameLeaderboard extends Leaderboard {
  /** Stop listening for changes (the shell calls it on destroy). */
  dispose(): void
}

export interface LeaderboardOpts {
  /** Whose queue: a run waiting to be posted is posted by the same login that played it. */
  userId: string
  now?: () => number
}

const QUEUE_KEY = 'smm.board.queue.v1.'
/** The Web Lock a tab holds while it sends the queue, per login like the queue itself. */
const LOCK_NAME = 'smm.board.queue.'
/** One name per device, not per login: the office PC is shared, its login is not who is playing. */
const NAME_KEY = 'smm.board.name.v1'
const MAX_QUEUE = 20
const DEFAULT_AGE = 60_000
/** After a change notice, fetch this long after the last one: a burst of them is one fetch. */
const WATCH_SETTLE = 500
/** How long the score posted last here stays "yours" on the board. */
const MINE_MS = 10 * 60_000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // Private mode or full: the name lives for this sitting only.
  }
}

function isRun(v: unknown): v is RunResult {
  const r = v as RunResult
  return !!r && typeof r.name === 'string' && typeof r.score === 'number' && typeof r.level === 'string' && typeof r.finished === 'boolean' && typeof r.seconds === 'number'
}

function isEntry(v: unknown): v is LeaderEntry {
  const e = v as LeaderEntry
  return !!e && typeof e.id === 'string' && typeof e.name === 'string' && Number.isFinite(e.score) && typeof e.level === 'string' && typeof e.at === 'string'
}

const hasId = (r: RunResult): r is RunResult & { id: string } => typeof r.id === 'string' && UUID.test(r.id)

/** Best first: higher score, then the earlier post (a tie never pushes an older entry down). */
function better(a: LeaderEntry, b: LeaderEntry): number {
  return b.score - a.score || (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)
}

function errCode(err: unknown): string {
  return typeof err === 'object' && err !== null && typeof (err as { code?: unknown }).code === 'string' ? (err as { code: string }).code : ''
}

/** A version 4 uuid. crypto.randomUUID needs a secure page (https, localhost); the dev page opened on a LAN address is not one. */
export function newRunId(): string {
  const c = globalThis.crypto as Crypto | undefined
  if (typeof c?.randomUUID === 'function') return c.randomUUID()
  const b = new Uint8Array(16)
  if (typeof c?.getRandomValues === 'function') c.getRandomValues(b)
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256)
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

export function createLeaderboard(api: LeaderboardApi | undefined, opts: LeaderboardOpts): GameLeaderboard {
  const now = opts.now ?? (() => Date.now())
  const queueKey = QUEUE_KEY + opts.userId
  const boards: Record<LeaderScope, LeaderEntry[]> = { week: [], all: [] }
  const mine = new Set<string>()
  let mineAt = -Infinity
  let state: Leaderboard['state'] = 'idle'
  let fetchedAt = -Infinity
  let busy = false
  let version = 0
  let disposed = false
  let name = (read(NAME_KEY) ?? '').slice(0, 24)
  /** A score was posted or removed while a fetch was out: what it brings back may be older than that. */
  let changed = false
  /** A change notice came while a fetch was out: fetch again once it lands. */
  let again = false
  /** Entries posted here while a fetch was out: kept in what it brings back. */
  let postedMeanwhile: LeaderEntry[] = []
  let settleTimer: ReturnType<typeof setTimeout> | undefined

  const bump = () => void version++

  /* The queue */

  /** The queue as last read or written here: all there is once localStorage has refused it. */
  let kept: RunResult[] = []
  let noStore = false

  function readQueue(): RunResult[] {
    if (noStore) return kept
    let raw: string | null
    try {
      raw = localStorage.getItem(queueKey)
    } catch {
      noStore = true
      return kept
    }
    let list: RunResult[]
    try {
      const v: unknown = JSON.parse(raw ?? '[]')
      list = Array.isArray(v) ? v.filter(isRun).slice(-MAX_QUEUE) : []
    } catch {
      list = []
    }
    // A run kept without an id gets one now, stored, so every tab takes it out by the same id.
    if (list.some((r) => !hasId(r))) {
      list = list.map((r) => (hasId(r) ? r : { ...r, id: newRunId() }))
      writeQueue(list)
    }
    kept = list
    return list
  }

  function writeQueue(list: RunResult[]): void {
    kept = list
    if (noStore) return
    try {
      if (list.length) localStorage.setItem(queueKey, JSON.stringify(list))
      else localStorage.removeItem(queueKey)
    } catch {
      // Private mode or full: the queue lives in this tab, for this sitting, from now on.
      noStore = true
    }
  }

  function keep(run: RunResult & { id: string }): void {
    const list = readQueue()
    if (!list.some((r) => r.id === run.id)) writeQueue([...list, run].slice(-MAX_QUEUE))
  }

  function takeOut(id: string): void {
    const list = readQueue()
    const left = list.filter((r) => r.id !== id)
    if (left.length !== list.length) writeQueue(left)
  }

  /** Another tab changed the queue: the counts on screen follow. */
  const onStorage = (e: StorageEvent) => {
    if (e.key === queueKey || e.key === null) bump()
  }
  const win = typeof window !== 'undefined' && typeof window.addEventListener === 'function' ? window : null
  win?.addEventListener('storage', onStorage)

  /** Post what is waiting, oldest first, one at a time, reading the stored queue before each. */
  async function sendKept(): Promise<void> {
    while (!disposed) {
      const run = readQueue()[0] as (RunResult & { id: string }) | undefined
      if (!run) return
      try {
        const entry = await api!.submit(run)
        if (isEntry(entry)) markMine(entry.id)
      } catch (err) {
        // A name the server refuses would be refused forever, and a run it already had is done:
        // drop either rather than block the rest. Anything else stops here and waits.
        const code = errCode(err)
        if (code !== 'name' && code !== 'posted') return
      }
      // Taken out even if this game was left meanwhile: the post went.
      takeOut(run.id)
      bump()
    }
  }

  /** Stops at the first failure that is not the name's fault. One tab at a time where the browser has locks; a tab that finds another sending leaves it to that one. */
  async function flush(): Promise<void> {
    if (!api || !readQueue().length) return
    const locks = typeof navigator !== 'undefined' ? (navigator as Navigator).locks : undefined
    if (!locks || typeof locks.request !== 'function') return sendKept()
    await locks.request(LOCK_NAME + opts.userId, { ifAvailable: true }, (lock) => (lock ? sendKept() : undefined))
  }

  /* The boards */

  function merged(list: unknown): LeaderEntry[] {
    const got = Array.isArray(list) ? list.filter(isEntry) : []
    for (const e of postedMeanwhile) if (!got.some((g) => g.id === e.id)) got.push(e)
    return got.sort(better).slice(0, BOARD_SIZE)
  }

  async function load(send: boolean): Promise<void> {
    busy = true
    again = false
    postedMeanwhile = []
    if (state === 'idle') state = 'loading'
    bump()
    if (send) {
      try {
        await flush()
      } catch {
        // flush() swallows its own failures; a lock the browser will not give is no failure either.
      }
    }
    // From here on, a change the fetch may have missed makes the next refresh() fetch again.
    changed = false
    try {
      const [week, all] = await Promise.all([api!.top('week', BOARD_SIZE), api!.top('all', BOARD_SIZE)])
      if (disposed) return
      boards.week = merged(week)
      boards.all = merged(all)
      state = 'ok'
    } catch {
      if (disposed) return
      // Kept what was shown before; the next refresh after maxAge tries again.
      state = 'offline'
    } finally {
      fetchedAt = changed ? -Infinity : now()
      postedMeanwhile = []
      busy = false
      bump()
      if (again && !disposed) settleThenFetch()
    }
  }

  /** Fetch the boards again soon, without sending the queue: every open tab hears every notice. */
  function settleThenFetch(): void {
    clearTimeout(settleTimer)
    settleTimer = setTimeout(() => {
      settleTimer = undefined
      if (disposed || !api) return
      if (busy) again = true
      else void load(false)
    }, WATCH_SETTLE)
  }

  const unwatch = api?.watch?.(() => {
    // A score landed or was removed somewhere: fetch, so TOP SCORE and the boards drop a removed
    // name even while nobody leaves the title, and any refresh() before then fetches too.
    fetchedAt = -Infinity
    changed = true
    settleThenFetch()
  })

  /** "Yours" is the score posted last from this page, for a while. */
  function markMine(id: string): void {
    mine.clear()
    mine.add(id)
    mineAt = now()
  }

  function expireMine(): void {
    if (mine.size && now() - mineAt >= MINE_MS) {
      mine.clear()
      bump()
    }
  }

  function rankIn(list: readonly LeaderEntry[], score: number): number | null {
    let r = 1
    for (const e of list) if (e.score >= score) r++
    return r <= BOARD_SIZE ? r : null
  }

  const lb: GameLeaderboard = {
    get available() {
      return !!api
    },
    get state() {
      return state
    },
    entries: (scope) => boards[scope],
    refresh(maxAgeMs = DEFAULT_AGE) {
      expireMine()
      if (!api || busy || disposed) return
      if (now() - fetchedAt < maxAgeMs) return
      void load(true)
    },
    qualifies(score) {
      if (!api || !(score > 0)) return false
      if (state !== 'ok') return true
      return rankIn(boards.week, score) !== null || rankIn(boards.all, score) !== null
    },
    rankFor(score) {
      if (!api || state !== 'ok' || !(score > 0)) return { week: null, all: null }
      return { week: rankIn(boards.week, score), all: rankIn(boards.all, score) }
    },
    async submit(run) {
      const out: SubmitOutcome = { entry: null, week: null, all: null, queued: false }
      if (!api) return out
      const clean = { ...run, id: hasId(run) ? run.id : newRunId(), score: Math.floor(run.score), seconds: Math.max(0, Math.round(run.seconds)) }
      try {
        const entry = await api.submit(clean)
        if (!isEntry(entry)) throw new Error('bad entry')
        // Remembered only once the board has it (or will): a refused name is never filled in for the next player.
        lb.lastName = clean.name
        markMine(entry.id)
        for (const scope of ['week', 'all'] as const) {
          const list = [...boards[scope].filter((e) => e.id !== entry.id), entry].sort(better)
          const at = list.indexOf(entry)
          boards[scope] = list.slice(0, BOARD_SIZE)
          out[scope] = at < BOARD_SIZE ? at + 1 : null
        }
        out.entry = entry
        // A fetch out now may have been answered before this landed: keep it in what that brings back.
        if (busy) postedMeanwhile.push(entry)
        changed = true
        // Others may have posted since the last fetch: look again soon.
        fetchedAt = -Infinity
        bump()
        return out
      } catch (err) {
        const code = errCode(err)
        if (code === 'name') return { ...out, refused: 'name' }
        lb.lastName = clean.name
        keep(clean)
        bump()
        return { ...out, queued: true, reason: code === 'limit' ? 'limit' : 'offline' }
      }
    },
    get lastName() {
      return name
    },
    set lastName(v: string) {
      name = v
      write(NAME_KEY, v || null)
    },
    mine,
    get queued() {
      return readQueue().length
    },
    get version() {
      return version
    },
    dispose() {
      disposed = true
      clearTimeout(settleTimer)
      win?.removeEventListener('storage', onStorage)
      unwatch?.()
    },
  }
  return lb
}

/** The board when the page gives none (tests, the text preview): never available. */
export function noLeaderboard(): GameLeaderboard {
  return createLeaderboard(undefined, { userId: '' })
}
