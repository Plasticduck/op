import { useEffect, useRef } from 'react'
import { Trophy } from 'lucide-react'
import { cn } from '@/lib/utils'
import { maxxLevelLabel, type LeaderScope } from '@/lib/queries/maxxScores'

// Pieces shared by the game page's Leaderboard panel and the Dashboard card. No game code here:
// the Dashboard imports this file.

const SCOPES: Array<{ key: LeaderScope; label: string }> = [
  { key: 'week', label: 'This week' },
  { key: 'all', label: 'All time' },
]

export function ScopeToggle({
  value,
  onChange,
  size = 'md',
  autoFocus = false,
}: {
  value: LeaderScope
  onChange: (scope: LeaderScope) => void
  size?: 'sm' | 'md'
  /** Focus the chosen side on mount (a dialog that has nothing else to focus first). */
  autoFocus?: boolean
}) {
  const chosen = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (autoFocus) chosen.current?.focus({ preventScroll: true })
    // Only on mount: switching sides later must not pull focus around.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <div role="group" aria-label="Which board" className="inline-flex shrink-0 gap-0.5 rounded-md border border-border bg-content p-0.5">
      {SCOPES.map((s) => (
        <button
          key={s.key}
          ref={s.key === value ? chosen : undefined}
          type="button"
          aria-pressed={s.key === value}
          onClick={() => onChange(s.key)}
          className={cn(
            'rounded font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
            size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-3 py-1 text-sm',
            s.key === value ? 'bg-card text-ink shadow-sm' : 'text-ink-muted hover:text-ink',
          )}
        >
          {s.label}
        </button>
      ))}
    </div>
  )
}

/** The furthest level the run reached, or a trophy when it beat the game. */
export function LevelTag({ level, finished, className }: { level: string; finished: boolean; className?: string }) {
  if (finished) {
    return (
      <span title="Beat the game" className={cn('inline-flex items-center gap-1 rounded bg-warn-soft px-1.5 py-px text-[11px] font-semibold text-warn', className)}>
        <Trophy className="size-3" aria-hidden />
        Finished
      </span>
    )
  }
  const label = maxxLevelLabel(level)
  return (
    <span title={`Reached ${label}`} className={cn('inline-flex items-center rounded bg-content px-1.5 py-px text-[11px] font-medium text-ink-muted ring-1 ring-inset ring-border', className)}>
      {label}
    </span>
  )
}

/** Rank 1 wears gold; the rest are plain numbers. */
export function RankMark({ rank, className }: { rank: number; className?: string }) {
  return (
    <span
      aria-label={`Rank ${rank}`}
      className={cn(
        'tabular inline-flex size-6 shrink-0 items-center justify-center rounded text-xs font-bold',
        rank === 1 ? 'bg-warn-soft text-warn' : 'text-ink-muted',
        className,
      )}
    >
      {rank}
    </span>
  )
}
