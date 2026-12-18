import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '@/lib/auth'
import { cartBoardReady, createCartBoardApi } from '@/lib/queries/cartScores'
import { createCartNet } from '@/lib/queries/cartNet'
import { CartGame } from './CartGame'

// The route /app/mighty-kart (IT, Mighty Wash only). Full-bleed (see
// AppShell.FULL_BLEED_PATTERNS): the game fills the page, and on phones leaves the bottom
// bar's strip free. Read docs/mighty-kart/NOTES.md first.

export default function MightyCartPage() {
  const { profile } = useAuth()
  // The game reads these once, when it starts.
  const net = useMemo(() => (profile ? createCartNet(profile.account_id) : undefined), [profile])
  // The leaderboard exists once its table does (migration 0300). Until that is known the game
  // waits a moment; without it the game simply has no board.
  const [board, setBoard] = useState<'checking' | 'yes' | 'no'>('checking')
  const api = useMemo(() => createCartBoardApi(), [])
  useEffect(() => {
    let live = true
    cartBoardReady()
      .then((ok) => live && setBoard(ok ? 'yes' : 'no'))
      .catch(() => live && setBoard('no'))
    return () => {
      live = false
    }
  }, [])

  if (!profile) return null
  return (
    <div className="h-full min-h-0 bg-shell pb-[calc(4rem+env(safe-area-inset-bottom))] lg:pb-0">
      {board !== 'checking' && <CartGame userId={profile.id} userName={profile.name.trim().split(/\s+/)[0]} board={board === 'yes' ? api : undefined} net={net} />}
    </div>
  )
}
