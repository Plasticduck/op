import { useState, type FormEvent } from 'react'
import { Flag, Loader2, Pencil, Plus } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { acquisitions, type Group, type Step, type StepStatus } from '@/lib/queries/acquisitions'
import { cn } from '@/lib/utils'
import type { Timing } from './timeline'
import { areaCls, errorCls, labelCls, readDay, said } from './ui'

// One part of a phase: who has it, when it's due, and its steps to check off.
export function GroupCard({ group: g, days, dates, timing, setSteps, onChanged }: {
  group: Group
  days: string
  dates: string
  timing: Timing
  setSteps: (groupId: string, change: (steps: Step[]) => Step[]) => void
  onChanged: () => Promise<void>
}) {
  const [saving, setSaving] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [step, setStep] = useState<Step | null>(null)
  const [editing, setEditing] = useState(false)
  const [adding, setAdding] = useState<string | null>(null) // the new step as typed; null is closed
  const [addBusy, setAddBusy] = useState(false)
  const finished = g.steps.length > 0 && g.steps.every((s) => s.status !== 'open')

  const put = (s: Step) => setSteps(g.id, (all) => all.map((x) => (x.id === s.id ? s : x)))
  // Shows the check right away, and takes it back if it didn't save.
  const toggle = async (s: Step) => {
    const status: StepStatus = s.status === 'open' ? 'done' : 'open'
    setError(null)
    setSaving((all) => new Set(all).add(s.id))
    put({ ...s, status, markedAt: null, markedBy: null })
    try { put(await acquisitions.saveStep(s.id, { status })) } catch (e) { put(s); setError(said(e)) }
    setSaving((all) => { const next = new Set(all); next.delete(s.id); return next })
  }
  const add = async (e: FormEvent) => {
    e.preventDefault()
    const text = adding?.trim()
    if (!text) return
    setAddBusy(true)
    setError(null)
    try {
      const made = await acquisitions.addStep(g, text)
      setSteps(g.id, (all) => [...all, made])
      setAdding('')
    } catch (err) { setError(said(err)) }
    setAddBusy(false)
  }

  return (
    <section className={cn('rounded-md border bg-card', g.kind === 'review' ? 'border-accent' : 'border-border')}>
      <header className="flex items-start justify-between gap-3 px-5 pt-4">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 font-semibold text-ink">{g.kind === 'review' && <Flag className="size-4 shrink-0 text-accent" />}{g.title}</h3>
          <p className="mt-0.5 text-sm text-ink-muted">
            {[days, dates, g.owner].filter(Boolean).join(' · ')}
            {timing === 'late' && <span className="font-medium text-danger"> · Late</span>}
          </p>
        </div>
        <Button variant="ghost" size="icon" aria-label={`Change who and when for ${g.title}`} onClick={() => setEditing(true)}><Pencil className="size-4" /></Button>
      </header>
      <ul className="px-3 py-2">
        {g.steps.map((s) => (
          <li key={s.id} className="group/step flex items-start gap-1 rounded hover:bg-content">
            <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 px-2 py-2">
              <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-accent" checked={s.status !== 'open'} disabled={saving.has(s.id)} onChange={() => void toggle(s)} />
              <span className="min-w-0 text-sm">
                <span className={s.status === 'open' ? 'text-ink' : 'text-ink-muted line-through'}>{s.text}</span>
                {s.status !== 'open' && s.markedAt && (
                  <span className="block text-xs text-ink-muted">{s.status === 'skipped' ? 'Marked not needed' : 'Done'}{s.markedBy && ` by ${s.markedBy}`}, {format(parseISO(s.markedAt), "MMM d, yyyy 'at' h:mm a")}</span>
                )}
                {s.note && <span className="mt-1 block whitespace-pre-line rounded bg-warn-soft px-2 py-1 text-xs text-ink">{s.note}</span>}
              </span>
            </label>
            <Button variant="ghost" size="icon" aria-label={`Note or change: ${s.text}`} className="shrink-0" onClick={() => setStep(s)}><Pencil className="size-3.5" /></Button>
          </li>
        ))}
      </ul>
      <footer className="flex flex-col gap-3 px-5 pb-4">
        {error && <p className={errorCls} role="alert">{error}</p>}
        {adding != null && (
          <form onSubmit={(e) => void add(e)} className="flex flex-wrap gap-2">
            <div className="min-w-48 flex-1"><Input value={adding} onChange={(e) => setAdding(e.target.value)} maxLength={500} autoFocus placeholder="New step" aria-label={`New step for ${g.title}`} /></div>
            <Button type="submit" disabled={addBusy || !adding.trim()}>{addBusy && <Loader2 className="size-4 animate-spin" />}Add</Button>
            <Button type="button" variant="secondary" onClick={() => setAdding(null)}>Close</Button>
          </form>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {adding == null ? <Button variant="ghost" size="sm" className="-ml-3" onClick={() => setAdding('')}><Plus className="size-4" /> Add step</Button> : <span />}
          {g.milestone && <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-medium', finished ? 'bg-ok-soft text-ok' : 'bg-content text-ink-muted')}>{finished ? '' : 'Goal: '}{g.milestone}</span>}
        </div>
      </footer>
      {step && <StepEditor step={step} onClose={() => setStep(null)} onSaved={(s) => { put(s); setStep(null) }} onRemoved={(id) => { setSteps(g.id, (all) => all.filter((x) => x.id !== id)); setStep(null) }} />}
      {editing && <WhoWhenEditor group={g} onClose={() => setEditing(false)} onSaved={async () => { await onChanged(); setEditing(false) }} />}
    </section>
  )
}

function StepEditor({ step, onClose, onSaved, onRemoved }: { step: Step; onClose: () => void; onSaved: (s: Step) => void; onRemoved: (id: string) => void }) {
  const [text, setText] = useState(step.text)
  const [status, setStatus] = useState(step.status)
  const [note, setNote] = useState(step.note)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try { await work() } catch (e) { setError(said(e)); setBusy(false) }
  }
  const save = (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return setError('Enter the step.')
    void run(async () => onSaved(await acquisitions.saveStep(step.id, { text: text.trim(), status, note: note.trim() })))
  }
  return (
    <Modal open onClose={() => { if (!busy) onClose() }} title="Step">
      <form onSubmit={save} className="flex flex-col gap-4" noValidate>
        <label className="flex flex-col gap-1.5"><span className={labelCls}>Step</span><textarea className={areaCls} rows={2} value={text} onChange={(e) => setText(e.target.value)} maxLength={500} /></label>
        <label className="flex flex-col gap-1.5"><span className={labelCls}>Status</span>
          <Select value={status} onChange={(e) => setStatus(e.target.value as StepStatus)}><option value="open">Not done</option><option value="done">Done</option><option value="skipped">Not needed here</option></Select></label>
        <label className="flex flex-col gap-1.5"><span className={labelCls}>Notes</span><textarea className={areaCls} rows={4} value={note} onChange={(e) => setNote(e.target.value)} maxLength={4000} autoFocus /></label>
        {error && <p className={errorCls} role="alert">{error}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button type="button" variant="ghost" disabled={busy} onClick={() => { if (window.confirm('Delete this step and its notes?')) void run(async () => { await acquisitions.removeStep(step.id); onRemoved(step.id) }) }}>Delete step</Button>
          <div className="flex gap-2"><Button type="button" variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>{busy && <Loader2 className="size-4 animate-spin" />}Save</Button></div>
        </div>
      </form>
    </Modal>
  )
}

function WhoWhenEditor({ group: g, onClose, onSaved }: { group: Group; onClose: () => void; onSaved: () => Promise<void> }) {
  const [owner, setOwner] = useState(g.owner)
  const [milestone, setMilestone] = useState(g.milestone)
  const [from, setFrom] = useState(g.from?.toString() ?? '')
  const [to, setTo] = useState(g.to?.toString() ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const save = async (e: FormEvent) => {
    e.preventDefault()
    const a = readDay(from)
    const b = readDay(to)
    if (a === undefined || b === undefined) return setError('Enter each day as a whole number.')
    if (a != null && b != null && a > b) return setError('The first day is after the last day.')
    setBusy(true)
    setError(null)
    try {
      await acquisitions.saveGroup(g.id, { owner: owner.trim(), milestone: milestone.trim(), from: a, to: b })
      await onSaved()
    } catch (err) { setError(said(err)); setBusy(false) }
  }
  return (
    <Modal open onClose={() => { if (!busy) onClose() }} title={g.title} description="For this acquisition only.">
      <form onSubmit={(e) => void save(e)} className="flex flex-col gap-4" noValidate>
        <label className="flex flex-col gap-1.5"><span className={labelCls}>Who has it</span><Input value={owner} onChange={(e) => setOwner(e.target.value)} maxLength={120} /></label>
        <div className="grid grid-cols-2 gap-4">
          <label className="flex flex-col gap-1.5"><span className={labelCls}>First day</span><Input type="number" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="flex flex-col gap-1.5"><span className={labelCls}>Last day</span><Input type="number" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        </div>
        <p className="text-xs text-ink-muted">Counted from the takeover, which is Day 1. The day before it is 0.</p>
        <label className="flex flex-col gap-1.5"><span className={labelCls}>Goal</span><Input value={milestone} onChange={(e) => setMilestone(e.target.value)} maxLength={120} /></label>
        {error && <p className={errorCls} role="alert">{error}</p>}
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>{busy && <Loader2 className="size-4 animate-spin" />}Save</Button></div>
      </form>
    </Modal>
  )
}
