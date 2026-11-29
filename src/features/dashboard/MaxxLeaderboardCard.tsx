import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Gamepad2, Play } from 'lucide-react'
import { pageForPath, usePageVisible } from '@/components/layout/Sidebar'
import { cn } from '@/lib/utils'
import { formatMaxxScore, maxxBoardSource, type LeaderScope, type MaxxBoardSource } from '@/lib/queries/maxxScores'
// Not the game: these two import only the query module, so the Dashboard's chunk stays free of it.
import { useMaxxBoard } from '@/features/it/maxx/useMaxxBoard'
import { LevelTag, RankMark, ScopeToggle } from '@/features/it/maxx/MaxxBoardBits'

// Super Mighty Maxx's top 5 on the Dashboard: the reason to play again on the next break.
// Shown to the people the menu shows the game to: its role, Team page rules and super admin grants,
// and the menu item's Mighty Wash flag, which also keeps it off the public demo.

const GAME_PATH = '/app/super-mighty-maxx'
const GAME_PAGE = pageForPath(GAME_PATH)
const TOP = 5

export function MaxxDashboardCard() {
  const visible = usePageVisible()
  if (!GAME_PAGE || !visible(GAME_PAGE)) return null
  return <MaxxLeaderboardCard />
}

export function MaxxLeaderboardCard({ source = maxxBoardSource }: { source?: MaxxBoardSource }) {
  const [scope, setScope] = useState<LeaderScope>('week')
  const { rows, failed } = useMaxxBoard(scope, TOP, source)
  const label = scope === 'week' ? 'this week' : 'of all time'

  return (
    <section aria-labelledby="maxx-card-title" className="rounded-lg border border-border bg-card p-4">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 id="maxx-card-title" className="flex min-w-0 items-center gap-2 text-sm font-semibold text-ink">
          <Gamepad2 className="size-4 shrink-0 text-ink-muted" aria-hidden />
          <span className="truncate">Super Mighty Maxx</span>
          <span className="shrink-0 font-normal text-ink-muted">Top {TOP}</span>
        </h2>
        <div className="ml-auto flex items-center gap-2">
          <ScopeToggle size="sm" value={scope} onChange={setScope} />
          <Link
            to={GAME_PATH}
            className="inline-flex h-7 items-center gap-1.5 rounded-md bg-accent px-3 text-xs font-semibold text-white transition hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-card"
          >
            <Play className="size-3.5 fill-current" aria-hidden />
            Play
          </Link>
        </div>
      </header>

      <div className="mt-3">
        {failed ? (
          // Nothing alarming: it is a game. The hook tries again on its own.
          <p className="py-2 text-sm text-ink-muted">The leaderboard is taking a break. It will be back shortly.</p>
        ) : !rows ? (
          <ol aria-label="Loading the leaderboard" className="grid grid-cols-1 gap-2 lg:grid-cols-5">
            {Array.from({ length: TOP }, (_, i) => (
              // A loaded tile's height, so nothing below moves when the board comes in: its padding,
              // the rank line (and on wide screens the name and score lines) and its 2px of border.
              <li key={i} className="h-[calc(2.5rem+2px)] animate-pulse rounded-md bg-content lg:h-[calc(6.75rem+2px)]" />
            ))}
          </ol>
        ) : rows.length === 0 ? (
          <div className="flex items-center justify-center rounded-md border border-dashed border-border px-4 py-5 text-center lg:min-h-[calc(6.75rem+2px)]">
            <p className="text-sm font-medium text-ink">{scope === 'week' ? 'No scores yet this week.' : 'No scores yet.'} Be the first.</p>
          </div>
        ) : (
          <ol aria-label={`Top ${TOP} ${label}`} className="grid grid-cols-1 gap-2 lg:grid-cols-5">
            {rows.map((r, i) => (
              <li
                key={r.id}
                className={cn(
                  // Phones and tablets: one line each. Wide screens: a row of five tiles.
                  'grid grid-cols-[1.5rem_minmax(0,1fr)_auto_auto] items-center gap-x-3 rounded-md border px-3 py-2',
                  "[grid-template-areas:'rank_name_level_score']",
                  "lg:grid-cols-[auto_minmax(0,1fr)] lg:gap-y-1.5 lg:p-3 lg:[grid-template-areas:'rank_level''name_name''score_score']",
                  i === 0 ? 'border-warn/30 bg-warn-soft/40' : 'border-border',
                )}
              >
                <RankMark rank={i + 1} className="[grid-area:rank]" />
                <span className="truncate font-mono text-[13px] font-semibold text-ink [grid-area:name] lg:text-sm" title={r.name}>
                  {r.name}
                </span>
                <LevelTag level={r.level} finished={r.finished} className="justify-self-end [grid-area:level]" />
                {/* min-w: each line is a grid of its own, so the level tags line up only if the scores take the same room. */}
                <span className="tabular min-w-[4.75rem] text-right text-sm font-semibold text-ink [grid-area:score] lg:min-w-0 lg:text-left lg:text-xl">
                  {formatMaxxScore(r.score)}
                </span>
              </li>
            ))}
            {/* Wide screens: the open places, so a short board still reads as a top five to get on. */}
            {Array.from({ length: TOP - rows.length }, (_, i) => (
              <li
                key={`open-${i}`}
                aria-hidden
                className="hidden flex-col justify-between gap-1.5 rounded-md border border-dashed border-border p-3 text-ink-subtle lg:flex"
              >
                <span className="tabular inline-flex size-6 items-center justify-center text-xs font-bold">{rows.length + i + 1}</span>
                <span className="text-xs">Your name here</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  )
}
