import { useCallback, useMemo, useRef, useState } from 'react'
import { Trophy } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { isSuperAdmin } from '@/lib/pageAccessLogic'
import { createMaxxLeaderboardApi } from '@/lib/queries/maxxScores'
import { MaxxGame } from './MaxxGame'
import { MaxxLeaderboardPanel } from './MaxxLeaderboardPanel'

// The route /app/super-mighty-maxx. Full-bleed (see AppShell.FULL_BLEED_PATTERNS): the
// game fills the page, and on phones leaves the bottom bar's strip free.

// Matches MaxxGame's own header buttons (dark header in both themes).
const headerButton =
  'inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-ink-invert-muted transition ' +
  'hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'

export default function SuperMightyMaxxPage() {
  const { profile } = useAuth()
  // The game reads it once, when it starts.
  const leaderboard = useMemo(() => createMaxxLeaderboardApi(), [])
  const [boardOpen, setBoardOpen] = useState(false)
  // The panel takes focus, which pauses a level in play (focus has left the game); closing it
  // hands focus back to whatever had it, usually the canvas, so the keys work again at once.
  const returnFocus = useRef<HTMLElement | null>(null)
  const openBoard = useCallback(() => {
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setBoardOpen(true)
  }, [])
  const closeBoard = useCallback(() => {
    setBoardOpen(false)
    const el = returnFocus.current
    returnFocus.current = null
    requestAnimationFrame(() => el?.focus({ preventScroll: true }))
  }, [])

  if (!profile) return null
  return (
    <div className="h-full min-h-0 bg-shell pb-[calc(4rem+env(safe-area-inset-bottom))] lg:pb-0">
      <MaxxGame
        userId={profile.id}
        leaderboard={leaderboard}
        // The game takes no input behind the panel; a controller's B or Menu closes it.
        covered={boardOpen}
        onCoveredBack={closeBoard}
        headerExtra={
          // Pressing it leaves focus where it was (the canvas), like the sound button beside it.
          <button type="button" className={headerButton} title="Leaderboard" onMouseDown={(e) => e.preventDefault()} onClick={openBoard}>
            <Trophy className="size-4" aria-hidden />
            {/* Only on wide screens: below that the label pushed the game's name out of the header. */}
            <span className="sr-only xl:not-sr-only">Leaderboard</span>
          </button>
        }
      />
      <MaxxLeaderboardPanel open={boardOpen} onClose={closeBoard} canModerate={profile.role === 'owner' || isSuperAdmin(profile.email)} />
    </div>
  )
}
