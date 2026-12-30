export function ProgressBar({ finished, total }: { finished: number; total: number }) {
  const pct = total ? Math.floor((finished / total) * 100) : 0
  return (
    <span className="flex items-center gap-3 text-sm text-ink-muted">
      <span role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Steps finished" className="h-2 min-w-16 flex-1 overflow-hidden rounded-full bg-border">
        <span className="block h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
      </span>
      <span className="shrink-0 tabular-nums">{finished} of {total} steps</span>
    </span>
  )
}
