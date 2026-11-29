import { Component, Fragment, useEffect, useState, type ErrorInfo, type ReactNode } from 'react'
import { Trash2 } from 'lucide-react'
import { format } from 'date-fns'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/utils'
import { formatMaxxScore, maxxBoardSource, maxxWeekStart, type LeaderScope, type MaxxBoardSource, type MaxxScore } from '@/lib/queries/maxxScores'
import { useMaxxBoard } from './useMaxxBoard'
import { LevelTag, RankMark, ScopeToggle } from './MaxxBoardBits'

// The game page's Leaderboard panel (the header button): the top 25 this week or of all time.
// Owners and the super admin also see which login posted each score and can remove one; the
// office PC may be signed in as anyone, so the typed name is what everyone else sees.

const LIMIT = 25

export function MaxxLeaderboardPanel({
  open,
  onClose,
  canModerate,
  source = maxxBoardSource,
}: {
  open: boolean
  onClose: () => void
  /** Owners and the super admin: the same people the table lets remove a score. */
  canModerate: boolean
  source?: MaxxBoardSource
}) {
  return (
    <Modal open={open} onClose={onClose} title="Leaderboard" description="Super Mighty Maxx, the top 25" size="lg">
      {/* Mounted only while open: the panel listens for new scores only while it is showing. */}
      {open && (
        <PanelBoundary>
          <PanelBody canModerate={canModerate && !!source.remove} source={source} />
        </PanelBoundary>
      )}
    </Modal>
  )
}

// Whatever throws in the panel costs the panel, not the page: the app's error page would replace
// the game behind it and end the run in progress.
class PanelBoundary extends Component<{ children: ReactNode }, { failed: boolean; attempt: number }> {
  state = { failed: false, attempt: 0 }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('The leaderboard panel failed', error, info.componentStack)
  }

  render() {
    if (!this.state.failed) return <Fragment key={this.state.attempt}>{this.props.children}</Fragment>
    return (
      <div className="flex flex-col items-center gap-3 rounded-md border border-dashed border-border px-4 py-8 text-center">
        <p className="text-sm text-ink-muted">The leaderboard didn't load. Try again, or close it and keep playing.</p>
        <Button variant="secondary" size="sm" onClick={() => this.setState((s) => ({ failed: false, attempt: s.attempt + 1 }))}>
          Try again
        </Button>
      </div>
    )
  }
}

// A date the browser cannot read ('infinity', the year 10000: Postgres can store them) is left
// blank: format() throws on one, and that would take down the page and the run in progress.
function dateOf(at: string): Date | null {
  const d = new Date(at)
  return Number.isNaN(d.getTime()) ? null : d
}

function when(at: string, scope: LeaderScope): string {
  const d = dateOf(at)
  if (!d) return ''
  if (scope === 'week') return format(d, 'EEE h:mm a')
  return format(d, d.getFullYear() === new Date().getFullYear() ? 'MMM d' : 'MMM d, yyyy')
}

function fullDate(at: string): string | undefined {
  const d = dateOf(at)
  return d ? format(d, 'MMM d, yyyy h:mm a') : undefined
}

function PanelBody({ canModerate, source }: { canModerate: boolean; source: MaxxBoardSource }) {
  const [scope, setScope] = useState<LeaderScope>('week')
  const { rows, failed, reload } = useMaxxBoard(scope, LIMIT, source)
  const [posters, setPosters] = useState<Record<string, string>>({})
  const [confirming, setConfirming] = useState<string | null>(null)
  const [removing, setRemoving] = useState(false)
  const [removeError, setRemoveError] = useState<string | null>(null)
  // Removed here: hidden at once, before the refetch says so.
  const [gone, setGone] = useState<ReadonlySet<string>>(() => new Set())

  const shown = rows?.filter((r) => !gone.has(r.id)) ?? null

  const missing = canModerate && source.posters ? [...new Set((rows ?? []).map((r) => r.userId).filter((id): id is string => !!id && !(id in posters)))] : []
  const missingKey = missing.join(',')
  useEffect(() => {
    if (!missingKey || !source.posters) return
    let alive = true
    source.posters(missingKey.split(',')).then(
      (found) => {
        if (!alive) return
        // A login that no longer exists is remembered as unknown, so it is not asked for again.
        setPosters((p) => ({ ...p, ...Object.fromEntries(missingKey.split(',').map((id) => [id, found[id] ?? ''])) }))
      },
      () => {
        if (alive) setPosters((p) => ({ ...p, ...Object.fromEntries(missingKey.split(',').map((id) => [id, ''])) }))
      },
    )
    return () => {
      alive = false
    }
  }, [missingKey, source])

  const askRemove = (id: string) => {
    setConfirming(id)
    setRemoveError(null)
  }
  const remove = async (row: MaxxScore) => {
    if (!source.remove || removing) return
    setRemoving(true)
    setRemoveError(null)
    try {
      await source.remove(row.id)
      setGone((g) => new Set(g).add(row.id))
      setConfirming(null)
      reload()
    } catch (err) {
      setRemoveError(err instanceof Error && err.message ? err.message : "Couldn't remove it. Try again.")
      // Someone else may have removed it first: show the board as it is now.
      reload()
    } finally {
      setRemoving(false)
    }
  }

  const cols = canModerate ? 7 : 5

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ScopeToggle
          value={scope}
          onChange={(s) => {
            setScope(s)
            setConfirming(null)
          }}
          autoFocus
        />
        <p className="text-xs text-ink-muted">
          {scope === 'week' ? `Since Monday, ${format(maxxWeekStart(), 'MMMM d')}` : 'Every score posted'}
        </p>
      </div>

      {failed ? (
        <div className="flex flex-col items-center gap-3 rounded-md border border-dashed border-border px-4 py-8 text-center">
          <p className="text-sm text-ink-muted">The leaderboard didn't load. Check the connection and try again.</p>
          <Button variant="secondary" size="sm" onClick={reload}>
            Try again
          </Button>
        </div>
      ) : !shown ? (
        <ul aria-label="Loading the leaderboard" className="flex flex-col gap-2 py-1">
          {Array.from({ length: 6 }, (_, i) => (
            <li key={i} className="h-7 animate-pulse rounded bg-content" />
          ))}
        </ul>
      ) : shown.length === 0 ? (
        <div className="rounded-md border border-dashed border-border px-4 py-8 text-center">
          <p className="text-sm font-medium text-ink">{scope === 'week' ? 'No scores yet this week.' : 'No scores yet.'}</p>
          <p className="mt-1 text-sm text-ink-muted">Be the first. A run that makes the top 10 asks for a name when it ends.</p>
        </div>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-[11px] font-semibold uppercase tracking-wider text-ink-subtle">
              <th scope="col" className="w-8 pb-2 font-semibold">
                <span className="sr-only">Rank</span>#
              </th>
              <th scope="col" className="pb-2 font-semibold">Name</th>
              <th scope="col" className="numeric pb-2 text-right font-semibold">Score</th>
              <th scope="col" className="hidden pb-2 pl-4 font-semibold sm:table-cell">Level</th>
              <th scope="col" className="hidden pb-2 pl-2 font-semibold sm:table-cell">{scope === 'week' ? 'When' : 'Date'}</th>
              {canModerate && (
                <>
                  <th scope="col" className="hidden pb-2 pl-2 font-semibold sm:table-cell" title="The login that was signed in when the score was saved">
                    Posted by
                  </th>
                  <th scope="col" className="w-9 pb-2">
                    <span className="sr-only">Remove</span>
                  </th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => {
              const poster = r.userId ? posters[r.userId] : ''
              const posterText = r.userId && poster === undefined ? '...' : poster || 'Unknown'
              const open = confirming === r.id
              return (
                <Fragment key={r.id}>
                  <tr className={cn('border-b border-border last:border-0', open && 'border-b-0 bg-danger-soft/40')}>
                    <td className="py-2 align-top sm:align-middle">
                      <RankMark rank={i + 1} />
                    </td>
                    <td className="min-w-0 py-2 pr-2">
                      <div className="truncate font-mono text-[13px] font-semibold text-ink">{r.name}</div>
                      {/* Phones: the level and the date under the name instead of columns of their own. */}
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted sm:hidden">
                        <LevelTag level={r.level} finished={r.finished} />
                        <span>{when(r.at, scope)}</span>
                        {canModerate && <span>by {posterText}</span>}
                      </div>
                    </td>
                    <td className="numeric py-2 text-right align-top font-semibold text-ink sm:align-middle">{formatMaxxScore(r.score)}</td>
                    <td className="hidden py-2 pl-4 sm:table-cell">
                      <LevelTag level={r.level} finished={r.finished} />
                    </td>
                    <td className="hidden whitespace-nowrap py-2 pl-2 text-xs text-ink-muted sm:table-cell" title={fullDate(r.at)}>
                      {when(r.at, scope)}
                    </td>
                    {canModerate && (
                      <>
                        <td className="hidden max-w-[9rem] truncate py-2 pl-2 text-xs text-ink-muted sm:table-cell">{posterText}</td>
                        <td className="py-1 pl-1 text-right align-top sm:align-middle">
                          <button
                            type="button"
                            onClick={() => (open ? setConfirming(null) : askRemove(r.id))}
                            aria-label={`Remove ${r.name}'s score`}
                            aria-expanded={open}
                            className="rounded-md p-1.5 text-ink-subtle transition hover:bg-danger-soft hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                          >
                            <Trash2 className="size-4" aria-hidden />
                          </button>
                        </td>
                      </>
                    )}
                  </tr>
                  {open && (
                    <tr className="border-b border-border bg-danger-soft/40">
                      <td colSpan={cols} className="px-2 pb-3 pt-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm text-ink">
                            Remove <span className="font-mono font-semibold">{r.name}</span>, {formatMaxxScore(r.score)}, from the board for everyone? This can't be undone.
                          </p>
                          <div className="ml-auto flex shrink-0 gap-2">
                            <Button variant="secondary" size="sm" onClick={() => setConfirming(null)} disabled={removing}>
                              Cancel
                            </Button>
                            <Button variant="danger" size="sm" onClick={() => void remove(r)} disabled={removing}>
                              {removing ? 'Removing...' : 'Remove'}
                            </Button>
                          </div>
                        </div>
                        {removeError && <p className="mt-2 text-sm text-danger">{removeError}</p>}
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      )}

      <p className="text-xs text-ink-subtle">
        A run's score is saved when it makes the top 10 and the player types a name. The week starts Monday at midnight.
        {canModerate && ' You can remove any score that should not be on the board.'}
      </p>
    </div>
  )
}
