import { useState, type FormEvent } from 'react'
import { ArrowDown, ArrowUp, Loader2, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { acquisitionPlaybook, type Phase } from '@/lib/queries/acquisitions'

// Adds a phase to the playbook, or changes one. Lists are typed or pasted one item per line.

type Section = { key: number; title: string; text: string }

const lines = (text: string) => text.split('\n').map((l) => l.replace(/^\s*[-*•]\s+/, '').trim()).filter(Boolean)
const labelCls = 'text-sm font-medium text-ink'
const areaCls = 'w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-accent'
const rows = (text: string) => Math.min(12, Math.max(3, text.split('\n').length + 1))

export function PhaseEditor({ phase, sortIfNew, onClose, onDone }: {
  phase: Phase | null // null to add one
  sortIfNew: number
  onClose: () => void
  onDone: (message: string, id: string | null) => Promise<void>
}) {
  const [title, setTitle] = useState(phase?.title ?? '')
  const [purpose, setPurpose] = useState(phase?.purpose ?? '')
  const [ledBy, setLedBy] = useState(phase?.ledBy ?? '')
  const [timing, setTiming] = useState(phase?.timing ?? '')
  const [questions, setQuestions] = useState((phase?.questions ?? []).join('\n'))
  const [sections, setSections] = useState<Section[]>(() =>
    (phase?.sections ?? [{ title: '', items: [] }]).map((s, key) => ({ key, title: s.title, text: s.items.join('\n') })))
  const [nextKey, setNextKey] = useState(sections.length)
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const edit = (set: (v: string) => void) => (e: { target: { value: string } }) => { set(e.target.value); setTouched(true); setError(null) }
  const change = (next: (all: Section[]) => Section[]) => { setSections(next); setTouched(true); setError(null) }
  const patch = (key: number, p: Partial<Section>) => change((all) => all.map((s) => (s.key === key ? { ...s, ...p } : s)))
  const swap = (i: number, j: number) => change((all) => all.map((s, k) => (k === i ? all[j] : k === j ? all[i] : s)))

  const close = () => {
    if (busy) return
    if (touched && !window.confirm('Close without saving your changes?')) return
    onClose()
  }

  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (e) {
      setError(e instanceof Error ? e.message : "That couldn't be saved. Try again.")
      setBusy(false)
    }
  }

  const save = (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return setError('Enter a name for the phase.')
    const filled = sections.map((s) => ({ title: s.title.trim(), items: lines(s.text) })).filter((s) => s.title || s.items.length)
    const unnamed = filled.find((s) => !s.title)
    if (unnamed) return setError(`Enter a heading for the list that starts with "${unnamed.items[0]}".`)
    void run(async () => {
      const id = await acquisitionPlaybook.save(phase, {
        title: title.trim(), purpose: purpose.trim(), ledBy: ledBy.trim(), timing: timing.trim(), sections: filled, questions: lines(questions),
      }, sortIfNew)
      await onDone(phase ? `Saved ${title.trim()}.` : `Added ${title.trim()}.`, id)
    })
  }

  const remove = () => {
    if (!phase || !window.confirm(`Delete the phase "${phase.title}" and everything in it?`)) return
    void run(async () => {
      await acquisitionPlaybook.remove(phase.id)
      await onDone(`Deleted ${phase.title}.`, null)
    })
  }

  return (
    <Modal open onClose={close} title={phase ? 'Edit phase' : 'Add phase'} size="lg">
      <form onSubmit={save} className="flex flex-col gap-5" noValidate>
        <label className="flex flex-col gap-1.5">
          <span className={labelCls}>Phase</span>
          <Input value={title} onChange={edit(setTitle)} maxLength={100} autoFocus={!phase} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className={labelCls}>What this phase is for</span>
          <textarea className={areaCls} rows={2} value={purpose} onChange={edit(setPurpose)} maxLength={1000} />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className={labelCls}>Led by</span>
            <Input value={ledBy} onChange={edit(setLedBy)} maxLength={120} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className={labelCls}>How long</span>
            <Input value={timing} onChange={edit(setTiming)} maxLength={120} />
          </label>
        </div>
        <label className="flex flex-col gap-1.5">
          <span className={labelCls}>Still to decide</span>
          <textarea className={areaCls} rows={rows(questions)} value={questions} onChange={edit(setQuestions)} placeholder="One question per line" />
          <span className="text-xs text-ink-muted">Remove a question here once it's settled, and write the answer in the phase.</span>
        </label>

        <fieldset className="flex flex-col gap-3">
          <legend className={`${labelCls} mb-1.5`}>Lists</legend>
          {sections.map((s, i) => (
            <div key={s.key} className="flex flex-col gap-2 rounded-md border border-border p-3">
              <div className="flex items-center gap-1">
                <div className="min-w-0 flex-1">
                  <Input value={s.title} onChange={(e) => patch(s.key, { title: e.target.value })} maxLength={100} placeholder="Heading" aria-label="List heading" />
                </div>
                <Button type="button" variant="ghost" size="icon" aria-label={`Move ${s.title || 'this list'} up`} disabled={i === 0} onClick={() => swap(i, i - 1)}><ArrowUp className="size-4" /></Button>
                <Button type="button" variant="ghost" size="icon" aria-label={`Move ${s.title || 'this list'} down`} disabled={i === sections.length - 1} onClick={() => swap(i, i + 1)}><ArrowDown className="size-4" /></Button>
                <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${s.title || 'this list'}`} onClick={() => change((all) => all.filter((x) => x.key !== s.key))}><X className="size-4" /></Button>
              </div>
              <textarea className={areaCls} rows={rows(s.text)} value={s.text} onChange={(e) => patch(s.key, { text: e.target.value })} placeholder="One item per line" aria-label={`Items under ${s.title || 'this heading'}`} />
            </div>
          ))}
          <div>
            <Button type="button" variant="secondary" size="sm" onClick={() => { change((all) => [...all, { key: nextKey, title: '', text: '' }]); setNextKey((k) => k + 1) }}><Plus className="size-4" /> Add list</Button>
          </div>
        </fieldset>

        {error && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{error}</p>}

        <div className="flex flex-wrap items-center justify-between gap-3">
          {phase ? <Button type="button" variant="ghost" onClick={remove} disabled={busy}>Delete phase</Button> : <span />}
          <div className="flex gap-2">
            <Button type="button" variant="secondary" onClick={close} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy && <Loader2 className="size-4 animate-spin" />}{phase ? 'Save' : 'Add phase'}</Button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
