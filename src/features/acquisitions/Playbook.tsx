import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowDown, ArrowUp, BookOpenCheck, ChevronLeft, ChevronRight, CircleHelp, Loader2, Pencil, Plus } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import { Select } from '@/components/ui/Select'
import { useAuth } from '@/lib/auth'
import { isSuperAdmin } from '@/lib/pageAccessLogic'
import { acquisitionPlaybook, type Phase } from '@/lib/queries/acquisitions'
import { cn } from '@/lib/utils'
import { PhaseEditor } from './PhaseEditor'

// The acquisitions playbook: the phases down the side, one open at a time, edited in place.
export function Playbook() {
  const { profile } = useAuth()
  const canEdit = isSuperAdmin(profile?.email) || profile?.role === 'owner'
  const [params, setParams] = useSearchParams()
  const [phases, setPhases] = useState<Phase[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [editing, setEditing] = useState<Phase | 'new' | null>(null)
  const [moving, setMoving] = useState(false)

  const load = useCallback(async () => {
    try {
      setPhases(await acquisitionPlaybook.list())
      setError(null)
    } catch {
      setError("The playbook couldn't be loaded.")
    }
  }, [])
  useEffect(() => { void load() }, [load])

  if (error) return <EmptyState icon={BookOpenCheck} title={error} action={<Button variant="secondary" onClick={() => void load()}>Try again</Button>} />
  if (!phases) return <p className="flex items-center gap-2 text-sm text-ink-muted" role="status"><Loader2 className="size-4 animate-spin" /> Loading</p>

  const at = Math.max(0, phases.findIndex((p) => p.id === params.get('phase')))
  const phase = phases[at] as Phase | undefined
  const undecided = phases.reduce((n, p) => n + p.questions.length, 0)
  const open = (id: string) => { setNotice(null); setParams({ phase: id }, { replace: true }) }

  // Lands halfway between its new neighbors, so only this phase changes.
  const move = async (by: -1 | 1) => {
    if (!phase) return
    const near = phases[at + by].sort
    const far = phases[at + 2 * by]?.sort ?? near + 2 * by
    setMoving(true)
    setNotice(null)
    try {
      await acquisitionPlaybook.move(phase.id, (near + far) / 2)
      setParams({ phase: phase.id }, { replace: true })
      await load()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "The phase wasn't moved.")
    } finally {
      setMoving(false)
    }
  }

  return (
    <section aria-labelledby="playbook-title" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="playbook-title" className="text-base font-semibold text-ink">Acquisitions Playbook</h2>
          <p className="mt-0.5 text-sm text-ink-muted">
            {phases.length} {phases.length === 1 ? 'phase' : 'phases'}{undecided > 0 && `, ${undecided} ${undecided === 1 ? 'question' : 'questions'} still to decide`}
          </p>
        </div>
        {canEdit && <Button variant="secondary" onClick={() => { setNotice(null); setEditing('new') }}><Plus className="size-4" /> Add phase</Button>}
      </div>

      {notice && <p className="rounded-md bg-accent-soft px-3 py-2 text-sm text-ink" role="status">{notice}</p>}

      {!phase ? (
        <EmptyState icon={BookOpenCheck} title="No phases yet" description={canEdit ? 'Add the first phase to start the playbook.' : undefined} />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-muted lg:hidden">
            Phase
            <Select value={phase.id} onChange={(e) => open(e.target.value)}>
              {phases.map((p, i) => <option key={p.id} value={p.id}>{i + 1}. {p.title}</option>)}
            </Select>
          </label>
          <nav aria-label="Phases" className="sticky top-4 hidden rounded-md border border-border bg-card p-1.5 lg:block">
            <ol>
              {phases.map((p, i) => (
                <li key={p.id}>
                  <button
                    type="button"
                    aria-current={p.id === phase.id ? 'step' : undefined}
                    onClick={() => open(p.id)}
                    className={cn('flex w-full items-center gap-3 rounded px-2.5 py-2 text-left text-sm transition focus:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                      p.id === phase.id ? 'bg-accent-soft font-medium text-accent' : 'text-ink hover:bg-content')}
                  >
                    <span className="w-4 shrink-0 text-right tabular-nums">{i + 1}</span>
                    <span className="min-w-0 flex-1">{p.title}</span>
                    {p.questions.length > 0 && (
                      <span className="shrink-0 rounded-full bg-warn-soft px-1.5 text-xs font-medium tabular-nums text-warn" title={`${p.questions.length} still to decide`}>{p.questions.length}</span>
                    )}
                  </button>
                </li>
              ))}
            </ol>
          </nav>

          <article className="rounded-md border border-border bg-card">
            <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
              <div className="min-w-0 flex-1 basis-64">
                <p className="text-xs font-medium text-ink-muted">Phase {at + 1} of {phases.length}</p>
                <h3 className="mt-0.5 text-lg font-semibold text-ink">{phase.title}</h3>
                {phase.purpose && <p className="mt-1 max-w-prose whitespace-pre-line text-sm text-ink-muted">{phase.purpose}</p>}
                <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-1 text-sm">
                  {([['Led by', phase.ledBy], ['How long', phase.timing]] as const).map(([k, v]) => (
                    <div key={k} className="flex gap-2"><dt className="text-ink-muted">{k}</dt><dd className={v ? 'font-medium text-ink' : 'text-ink-subtle'}>{v || 'Not set'}</dd></div>
                  ))}
                </dl>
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
                  <h4 className="flex items-center gap-2 text-sm font-semibold text-warn"><CircleHelp className="size-4" /> Still to decide</h4>
                  <ul className="mt-2 list-disc space-y-1 pl-6 text-sm text-ink">{phase.questions.map((q, i) => <li key={i}>{q}</li>)}</ul>
                </div>
              )}
              {phase.sections.length > 0
                ? (
                  <div className="grid gap-x-8 gap-y-6 md:grid-cols-2">
                    {phase.sections.map((s, i) => (
                      <div key={i}>
                        <h4 className="text-sm font-semibold text-ink">{s.title}</h4>
                        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-ink marker:text-ink-subtle">{s.items.map((t, j) => <li key={j}>{t}</li>)}</ul>
                      </div>
                    ))}
                  </div>
                )
                : <p className="text-sm text-ink-muted">Nothing written for this phase yet.</p>}
            </div>

            <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-3">
              <p className="text-xs text-ink-muted">
                {phase.updatedBy ? `Last changed by ${phase.updatedBy}, ${new Date(phase.updatedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}` : 'Starting outline'}
              </p>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" disabled={at === 0} onClick={() => open(phases[at - 1].id)}><ChevronLeft className="size-4" /> Back</Button>
                <Button variant="secondary" size="sm" disabled={at === phases.length - 1} onClick={() => open(phases[at + 1].id)}>Next <ChevronRight className="size-4" /></Button>
              </div>
            </footer>
          </article>
        </div>
      )}

      {editing && (
        <PhaseEditor
          phase={editing === 'new' ? null : editing}
          sortIfNew={(phases.at(-1)?.sort ?? 0) + 1}
          onClose={() => setEditing(null)}
          onDone={async (message, id) => {
            setEditing(null)
            await load()
            setParams(id ? { phase: id } : {}, { replace: true })
            setNotice(message)
          }}
        />
      )}
    </section>
  )
}
