import { useCallback, useEffect, useState } from 'react'
import { maxxBoardSource, type LeaderScope, type MaxxBoardSource, type MaxxScore } from '@/lib/queries/maxxScores'

// The company board for the app's own views (the game page's Leaderboard panel, the Dashboard
// card). Kept live: a posted or removed score refetches, and so does coming back to the tab, in
// case the socket slept with the computer. No game code here: the Dashboard imports this.

const SETTLE_MS = 400
// The week rolls over at Monday 00:00 with nobody posting; a screen left open still catches up.
const STALE_MS = 5 * 60_000

export interface MaxxBoard {
  /** null until this scope's first answer. Kept through a failed refetch. */
  rows: MaxxScore[] | null
  /** The last fetch failed and there is nothing to show. */
  failed: boolean
  reload(): void
}

export function useMaxxBoard(scope: LeaderScope, limit: number, source: MaxxBoardSource = maxxBoardSource): MaxxBoard {
  const [boards, setBoards] = useState<Partial<Record<LeaderScope, MaxxScore[]>>>({})
  const [failed, setFailed] = useState<Partial<Record<LeaderScope, boolean>>>({})
  const [version, setVersion] = useState(0)
  const reload = useCallback(() => setVersion((v) => v + 1), [])

  useEffect(() => {
    let alive = true
    source.fetch(scope, limit).then(
      (rows) => {
        if (!alive) return
        setBoards((b) => ({ ...b, [scope]: rows }))
        setFailed((f) => ({ ...f, [scope]: false }))
      },
      () => {
        if (alive) setFailed((f) => ({ ...f, [scope]: true }))
      },
    )
    return () => {
      alive = false
    }
  }, [scope, limit, source, version])

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    // The game sends queued runs one after another: one refetch for the burst.
    const off = source.subscribe(() => {
      clearTimeout(timer)
      timer = setTimeout(reload, SETTLE_MS)
    })
    const onVisible = () => {
      if (document.visibilityState === 'visible') reload()
    }
    const every = setInterval(onVisible, STALE_MS)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      off()
      clearTimeout(timer)
      clearInterval(every)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [source, reload])

  const rows = boards[scope] ?? null
  return { rows, failed: !rows && !!failed[scope], reload }
}
