import type { ReactNode } from 'react'
import { Select } from '@/components/ui/Select'
import { cn } from '@/lib/utils'

export type NavPhase = { key: string; stage: string; title: string; hint?: string; badge?: ReactNode }

// The phases down the side, under their part of the timeline; a picker on small screens.
export function PhaseNav({ phases, current, onOpen }: { phases: NavPhase[]; current: string; onOpen: (key: string) => void }) {
  return (
    <>
      <label className="flex flex-col gap-1 text-xs font-medium text-ink-muted lg:hidden">
        Phase
        <Select value={current} onChange={(e) => onOpen(e.target.value)}>
          {phases.map((p, i) => <option key={p.key} value={p.key}>{i + 1}. {p.title}{p.hint ? ` (${p.hint})` : ''}</option>)}
        </Select>
      </label>
      <nav aria-label="Phases" className="sticky top-4 hidden rounded-md border border-border bg-card p-1.5 lg:block">
        <ol>
          {phases.map((p, i) => (
            <li key={p.key}>
              {p.stage && p.stage !== phases[i - 1]?.stage && <p className={cn('px-2.5 pb-1 text-xs font-medium text-ink-muted', i ? 'pt-3' : 'pt-1.5')}>{p.stage}</p>}
              <button type="button" aria-current={p.key === current ? 'step' : undefined} onClick={() => onOpen(p.key)}
                className={cn('flex w-full items-start gap-3 rounded px-2.5 py-2 text-left text-sm transition focus:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                  p.key === current ? 'bg-accent-soft font-medium text-accent' : 'text-ink hover:bg-content')}>
                <span className="w-3 shrink-0 text-right tabular-nums">{i + 1}</span>
                <span className="min-w-0 flex-1">{p.title}</span>
                {p.badge}
              </button>
            </li>
          ))}
        </ol>
      </nav>
    </>
  )
}
