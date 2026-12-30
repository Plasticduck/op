import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowDown, ArrowUp, BookOpenCheck, CircleHelp, Flag, Loader2, Pencil, Plus } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import { acquisitionPlaybook, type Guide, type Phase } from '@/lib/queries/acquisitions'
import { cn } from '@/lib/utils'
import { RisksTable, ScorecardTable } from './GuideTables'
import { NotesList } from './NotesList'
import { PhaseEditor } from './PhaseEditor'
import { PhaseNav } from './PhaseNav'
import { daysLabel } from './timeline'

const VIEWS = [['phases', 'Phases'], ['scorecard', 'Scorecard targets'], ['risks', 'Risks']] as const

// The master playbook. Each new acquisition starts as a copy of it.
export function Playbook({ canEdit }: { canEdit: boolean }) {
  const [params, setParams] = useSearchParams()
  const [data, setData] = useState<{ phases: Phase[]; guide: Guide } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [editing, setEditing] = useState<Phase | 'new' | null>(null)
  const [moving, setMoving] = useState(false)

  const load = useCallback(async () => {
    try {
      const [phases, guide] = await Promise.all([acquisitionPlaybook.list(), acquisitionPlaybook.guide()])
      setData({ phases, guide })
      setError(null)
    } catch {
      setError("The playbook couldn't be loaded.")
    }
  }, [])
  useEffect(() => { void load() }, [load])

  if (error) return <EmptyState icon={BookOpenCheck} title={error} action={<Button variant="secondary" onClick={() => void load()}>Try again</Button>} />
  if (!data) return <p className="flex items-center gap-2 text-sm text-ink-muted" role="status"><Loader2 className="size-4 animate-spin" /> Loading</p>

  const { phases, guide } = data
  const go = (next: Record<string, string>) => setParams({ tab: 'playbook', ...next }, { replace: true })
  const view = VIEWS.find(([k]) => k === params.get('view'))?.[0] ?? 'phases'
  const at = Math.max(0, phases.findIndex((p) => p.id === params.get('phase')))
  const phase = phases[at] as Phase | undefined

  // Lands halfway between its new neighbors, so only this phase changes.
  const move = async (by: -1 | 1) => {
    if (!phase) return
    const near = phases[at + by].sort
    const far = phases[at + 2 * by]?.sort ?? near + 2 * by
    setMoving(true)
    setNotice(null)
    try {
      await acquisitionPlaybook.move(phase.id, (near + far) / 2)
      go({ phase: phase.id })
      await load()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "The phase wasn't moved.")
    } finally {
      setMoving(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex rounded-md border border-border p-0.5" role="group" aria-label="Show">
          {VIEWS.map(([k, label]) => (
            <button key={k} type="button" aria-pressed={view === k} onClick={() => { setNotice(null); go(k === 'phases' ? {} : { view: k }) }}
              className={cn('rounded px-3 py-1.5 text-sm font-medium', view === k ? 'bg-accent-soft text-accent' : 'text-ink-muted hover:text-ink')}>{label}</button>
          ))}
        </div>
        {canEdit && view === 'phases' && <Button variant="secondary" onClick={() => { setNotice(null); setEditing('new') }}><Plus className="size-4" /> Add phase</Button>}
      </div>
      <p className="text-sm text-ink-muted">Each new acquisition starts as a copy of this. Changes here don't affect acquisitions already under way.</p>
      {notice && <p className="rounded-md bg-accent-soft px-3 py-2 text-sm text-ink" role="status">{notice}</p>}

      {view === 'scorecard' && <ScorecardTable rows={guide.targets} canEdit={canEdit} onSave={async (targets) => { await acquisitionPlaybook.saveGuide({ targets }); await load() }} />}
      {view === 'risks' && <RisksTable rows={guide.risks} canEdit={canEdit} onSave={async (risks) => { await acquisitionPlaybook.saveGuide({ risks }); await load() }} />}

      {view === 'phases' && (!phase ? (
        <EmptyState icon={BookOpenCheck} title="No phases yet" description={canEdit ? 'Add the first phase to start the playbook.' : undefined} />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
          <PhaseNav current={phase.id} onOpen={(id) => { setNotice(null); go({ phase: id }) }}
            phases={phases.map((p) => ({ key: p.id, stage: p.stage, title: p.title, badge: p.questions.length > 0 && <span className="shrink-0 rounded-full bg-warn-soft px-1.5 text-xs font-medium tabular-nums leading-5 text-warn" title={`${p.questions.length} still to decide`}>{p.questions.length}</span> }))} />
          <article className="rounded-md border border-border bg-card">
            <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
              <div className="min-w-0 flex-1 basis-64">
                <h2 className="text-lg font-semibold text-ink">{phase.title}</h2>
                <p className="mt-0.5 text-sm text-ink-muted">{[phase.timing, phase.ledBy && `Led by ${phase.ledBy}`].filter(Boolean).join(' · ')}</p>
                {phase.purpose && <p className="mt-2 max-w-prose whitespace-pre-line text-sm text-ink">{phase.purpose}</p>}
              </div>
              {canEdit && (
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="icon" aria-label="Move this phase earlier" disabled={moving || at === 0} onClick={() => void move(-1)}><ArrowUp className="size-4" /></Button>
                  <Button variant="ghost" size="icon" aria-label="Move this phase later" disabled={moving || at === phases.length - 1} onClick={() => void move(1)}><ArrowDown className="size-4" /></Button>
                  <Button variant="secondary" size="sm" onClick={() => { setNotice(null); setEditing(phase) }}><Pencil className="size-3.5" /> Edit</Button>
                </div>
              )}
            </header>
            <div className="flex flex-col gap-6 px-5 py-5">
              {phase.questions.length > 0 && (
                <div className="rounded-md bg-warn-soft px-4 py-3">
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-warn"><CircleHelp className="size-4" /> Still to decide</h3>
                  <ul className="mt-2 list-disc space-y-1 pl-6 text-sm text-ink">{phase.questions.map((q, i) => <li key={i}>{q}</li>)}</ul>
                </div>
              )}
              {phase.sections.map((s, i) => s.kind === 'notes' ? <NotesList key={i} title={s.title} items={s.items} /> : (
                <div key={i}>
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">{s.kind === 'review' && <Flag className="size-4 text-accent" />}{s.title}</h3>
                  <p className="text-sm text-ink-muted">{[daysLabel(s.from, s.to), s.owner, s.milestone && `Goal: ${s.milestone}`].filter(Boolean).join(' · ')}</p>
                  <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-ink marker:text-ink-subtle">{s.items.map((t, j) => <li key={j}>{t}</li>)}</ul>
                </div>
              ))}
              {!phase.sections.length && <p className="text-sm text-ink-muted">Nothing written for this phase yet.</p>}
            </div>
            {phase.updatedBy && <footer className="border-t border-border px-5 py-3 text-xs text-ink-muted">Last changed by {phase.updatedBy}, {new Date(phase.updatedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</footer>}
          </article>
        </div>
      ))}

      {editing && (
        <PhaseEditor phase={editing === 'new' ? null : editing} sortIfNew={(phases.at(-1)?.sort ?? 0) + 1} onClose={() => setEditing(null)}
          onDone={async (message, id) => { setEditing(null); await load(); go(id ? { phase: id } : {}); setNotice(message) }} />
      )}
    </div>
  )
}
