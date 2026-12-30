import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeft, Check, Handshake, Loader2, Pencil } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import { acquisitions, type Acquisition, type Group, type Step } from '@/lib/queries/acquisitions'
import { cn } from '@/lib/utils'
import { DetailsEditor } from './DetailsEditor'
import { GroupCard } from './GroupCard'
import { NotesList } from './NotesList'
import { PhaseNav } from './PhaseNav'
import { ProgressBar } from './ProgressBar'
import { RisksTable, ScorecardTable } from './GuideTables'
import { datesLabel, daysLabel, openSteps, progress, timing, whereNow } from './timeline'

const VIEWS = [['checklist', 'Checklist'], ['scorecard', 'Scorecard'], ['risks', 'Risks']] as const

// One acquisition: its checklist by phase, its scorecard and its risks.
export function AcquisitionView({ id, canEdit, onClose }: { id: string; canEdit: boolean; onClose: () => void }) {
  const [params, setParams] = useSearchParams()
  const [data, setData] = useState<{ a: Acquisition | null; groups: Group[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)

  const load = useCallback(async () => {
    try {
      const [list, groups] = await Promise.all([acquisitions.list(), acquisitions.groups(id)])
      setData({ a: list.find((x) => x.id === id) ?? null, groups })
      setError(null)
    } catch {
      setError("This acquisition couldn't be loaded.")
    }
  }, [id])
  useEffect(() => { void load() }, [load])
  // Several people work from this at once: catch up when someone comes back to the tab.
  useEffect(() => {
    const back = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [load])

  const backLink = <button type="button" onClick={onClose} className="flex w-fit items-center gap-1.5 rounded-sm text-sm font-medium text-accent hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"><ArrowLeft className="size-4" /> All acquisitions</button>
  if (error && !data) return <div className="flex flex-col gap-4">{backLink}<EmptyState icon={Handshake} title={error} action={<Button variant="secondary" onClick={() => void load()}>Try again</Button>} /></div>
  if (!data) return <p className="flex items-center gap-2 text-sm text-ink-muted" role="status"><Loader2 className="size-4 animate-spin" /> Loading</p>
  const { a, groups } = data
  if (!a) return <div className="flex flex-col gap-4">{backLink}<EmptyState icon={Handshake} title="This acquisition isn't here anymore" /></div>

  const today = new Date()
  const phases = [...new Set(groups.map((g) => g.phase))].map((n) => {
    const own = groups.filter((g) => g.phase === n)
    return { n, own, first: own[0], ...progress(own), late: own.some((g) => timing(g, a.dayOne, today) === 'late') }
  })
  const view = VIEWS.find(([k]) => k === params.get('view'))?.[0] ?? 'checklist'
  // Opens on the first phase with something left to do.
  const phase = phases.find((p) => String(p.n) === params.get('phase')) ?? phases.find((p) => p.finished < p.total) ?? phases.at(-1)
  const go = (next: Record<string, string>) => setParams({ a: id, ...next }, { replace: true })

  const due = groups.map((g) => ({ g, when: timing(g, a.dayOne, today) })).filter((x) => x.when === 'late' || x.when === 'now')
    .sort((x, y) => Number(y.when === 'late') - Number(x.when === 'late') || (x.g.to ?? 0) - (y.g.to ?? 0))

  const setSteps = (groupId: string, change: (steps: Step[]) => Step[]) =>
    setData((d) => d && { ...d, groups: d.groups.map((g) => (g.id === groupId ? { ...g, steps: change(g.steps) } : g)) })

  return (
    <div className="flex flex-col gap-5">
      {backLink}
      <header className="flex flex-col gap-4 rounded-md border border-border bg-card px-5 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-tight text-ink">{a.name}</h1>
            <p className="mt-1 text-sm text-ink-muted">{[a.town, a.oldName && `was ${a.oldName}`].filter(Boolean).join(', ')}</p>
          </div>
          {canEdit && <Button variant="secondary" size="sm" onClick={() => setEditing(true)}><Pencil className="size-3.5" /> Details</Button>}
        </div>
        <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
          {([['Today', a.done ? 'Finished' : whereNow(a.dayOne, today)], ['Day 1', a.dayOne ? datesLabel(a.dayOne, 1, 1) + `, ${a.dayOne.slice(0, 4)}` : 'Not set'], ['Project manager', a.manager || 'Not set']] as const).map(([k, v]) => (
            <div key={k} className="flex gap-2"><dt className="text-ink-muted">{k}</dt><dd className="font-medium text-ink">{v}</dd></div>
          ))}
        </dl>
        <ProgressBar {...progress(groups)} />
      </header>

      {!a.dayOne && !a.done && (
        <p className="rounded-md bg-warn-soft px-4 py-3 text-sm text-ink" role="status">
          Set Day 1 to see due dates. {canEdit ? <button type="button" className="font-medium text-accent hover:underline" onClick={() => setEditing(true)}>Set it now</button> : 'An Admin can set it.'}
        </p>
      )}
      {error && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{error}</p>}

      <div role="tablist" aria-label="Acquisition" className="flex gap-6 border-b border-border">
        {VIEWS.map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={view === key} onClick={() => go(key === 'checklist' ? {} : { view: key })}
            className={cn('-mb-px border-b-2 pb-2 pt-1 text-sm font-medium transition', view === key ? 'border-accent text-ink' : 'border-transparent text-ink-muted hover:text-ink')}>{label}</button>
        ))}
      </div>

      {view === 'scorecard' && <ScorecardTable rows={a.targets} results canEdit onSave={async (targets) => { await acquisitions.saveGuide(id, { targets }); await load() }} />}
      {view === 'risks' && <RisksTable rows={a.risks} tracking canEdit onSave={async (risks) => { await acquisitions.saveGuide(id, { risks }); await load() }} />}

      {view === 'checklist' && phase && (
        <>
          {!a.done && due.length > 0 && (
            <section aria-label="Due now" className="rounded-md border border-border bg-card px-5 py-4">
              <h2 className="text-sm font-semibold text-ink">Due now</h2>
              <ul className="mt-2 divide-y divide-border">
                {due.map(({ g, when }) => (
                  <li key={g.id}>
                    <button type="button" onClick={() => go({ phase: String(g.phase) })} className="flex w-full flex-wrap items-baseline gap-x-3 gap-y-0.5 rounded-sm py-1.5 text-left text-sm hover:text-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                      <span className="font-medium">{g.title}</span>
                      <span className="text-ink-muted">{openSteps(g)} left{g.owner && `, ${g.owner}`}</span>
                      <span className={cn('ml-auto', when === 'late' ? 'font-medium text-danger' : 'text-ink-muted')}>{when === 'late' ? 'Late, was due ' : 'Due '}{datesLabel(a.dayOne, g.to ?? g.from, g.to ?? g.from)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="grid items-start gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
            <PhaseNav
              current={String(phase.n)}
              onOpen={(n) => go({ phase: n })}
              phases={phases.map((p) => ({
                key: String(p.n), stage: p.first.phaseStage, title: p.first.phaseTitle, hint: `${p.finished} of ${p.total}`,
                badge: p.total > 0 && p.finished === p.total
                  ? <Check className="mt-0.5 size-4 shrink-0 text-ok" aria-label="Finished" />
                  : <span className={cn('shrink-0 text-xs font-normal tabular-nums leading-5', p.late ? 'font-medium text-danger' : 'text-ink-muted')}>{p.finished}/{p.total}</span>,
              }))}
            />
            <div className="flex min-w-0 flex-col gap-4">
              <div>
                <h2 className="text-lg font-semibold text-ink">{phase.first.phaseTitle}</h2>
                {phase.first.phasePurpose && <p className="mt-1 max-w-prose text-sm text-ink-muted">{phase.first.phasePurpose}</p>}
              </div>
              {phase.own.map((g) => g.kind === 'notes'
                ? <NotesList key={g.id} title={g.title} items={g.notes} />
                : <GroupCard key={g.id} group={g} days={daysLabel(g.from, g.to)} dates={datesLabel(a.dayOne, g.from, g.to)} timing={a.done ? null : timing(g, a.dayOne, today)} setSteps={setSteps} onChanged={load} />)}
            </div>
          </div>
        </>
      )}

      {editing && <DetailsEditor acquisition={a} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); void load() }} onRemoved={onClose} />}
    </div>
  )
}
