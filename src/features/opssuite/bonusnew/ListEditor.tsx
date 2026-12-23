import { useState } from 'react'
import { Eye, HelpCircle, Pencil, Plus } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Field } from '@/components/forms/Field'
import type { BonusDepartment, BonusMonth, BonusRequirement, RequirementInput, Reviewer } from '@/lib/queries/bonusNew'
import { inCharge } from './signers'

type Editing = { kind: 'requirement'; d: BonusDepartment; r: BonusRequirement | null } | { kind: 'department'; d: BonusDepartment }

const AREA = 'w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-accent'

// The requirements themselves, and who is in charge of each department.
export function ListEditor({ month, monthLabel, loadPeople, onSaveRequirement, onSaveDepartment }: {
  month: BonusMonth
  monthLabel: string
  loadPeople: () => Promise<Reviewer[]>
  onSaveRequirement: (r: RequirementInput) => Promise<void>
  onSaveDepartment: (id: string, reviewers: string[], note: string, openQuestion: string, guidance: string) => Promise<void>
}) {
  const [editing, setEditing] = useState<Editing | null>(null)
  const [people, setPeople] = useState<Reviewer[]>([])
  const editDepartment = (d: BonusDepartment) => {
    setEditing({ kind: 'department', d })
    if (!people.length) loadPeople().then(setPeople, () => {})
  }
  const active = month.requirements.filter((r) => !r.parked)
  const watched = active.filter((r) => r.checks.length > 0).length
  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-muted">
        Operator watches for problems on {watched} of these {active.length} requirements. The rest rely on the department to report a miss.
        {month.can_edit && ` Changes to the list start with ${monthLabel}; earlier months keep their wording.`}
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        {month.departments.map((d) => {
          const all = month.requirements.filter((r) => r.department_id === d.id)
          const parked = all.filter((r) => r.parked)
          return (
            <section key={d.id} className="rounded-md border border-border bg-card p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-ink">{d.name}</h2>
                  <p className="mt-0.5 text-xs text-ink-muted">In charge: {inCharge(d)}</p>
                </div>
                {month.can_edit && <Button size="sm" variant="secondary" onClick={() => editDepartment(d)}>Edit department</Button>}
              </div>
              {d.guidance && <p className="mt-1.5 text-xs text-ink">{d.guidance}</p>}
              {d.open_question && <Question text={d.open_question} />}
              <ul className="mt-3 divide-y divide-border">
                {all.filter((r) => !r.parked).map((r) => <Item key={r.id} r={r} canEdit={month.can_edit} onEdit={() => setEditing({ kind: 'requirement', d, r })} />)}
              </ul>
              {parked.length > 0 && (
                <div className="mt-3 rounded-md bg-content px-3 py-2">
                  <p className="text-xs font-medium text-ink">Not on the list</p>
                  <ul className="divide-y divide-border">
                    {parked.map((r) => <Item key={r.id} r={r} canEdit={month.can_edit} onEdit={() => setEditing({ kind: 'requirement', d, r })} />)}
                  </ul>
                </div>
              )}
              {month.can_edit && (
                <Button size="sm" variant="ghost" className="mt-2" onClick={() => setEditing({ kind: 'requirement', d, r: null })}>
                  <Plus className="size-4" /> Add a requirement
                </Button>
              )}
            </section>
          )
        })}
      </div>
      {editing?.kind === 'requirement' && (
        <RequirementForm d={editing.d} r={editing.r} monthLabel={monthLabel} onClose={() => setEditing(null)} onSave={onSaveRequirement} />
      )}
      {editing?.kind === 'department' && (
        <DepartmentForm d={editing.d} people={people} onClose={() => setEditing(null)} onSave={onSaveDepartment} />
      )}
    </div>
  )
}

function Question({ text }: { text: string }) {
  return (
    <p className="mt-1.5 flex items-start gap-1.5 text-xs text-warn">
      <HelpCircle className="mt-0.5 size-3 shrink-0" /> Still to decide: {text}
    </p>
  )
}

function Item({ r, canEdit, onEdit }: { r: BonusRequirement; canEdit: boolean; onEdit: () => void }) {
  return (
    <li className="flex items-start justify-between gap-2 py-2.5">
      <div className="min-w-0">
        <p className="text-sm text-ink">{r.text}</p>
        {r.detail && <p className="mt-0.5 text-xs text-ink-muted">{r.detail}</p>}
        {r.checks.length > 0 && !r.parked && <p className="mt-0.5 flex items-center gap-1 text-xs text-ink-muted"><Eye className="size-3 shrink-0" /> Operator watches this</p>}
        {r.open_question && <Question text={r.open_question} />}
      </div>
      {canEdit && (
        <Button size="icon" variant="ghost" className="shrink-0" onClick={onEdit} aria-label={`Edit: ${r.text}`}><Pencil className="size-4" /></Button>
      )}
    </li>
  )
}

function useSaver(onClose: () => void) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const save = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not save.')
      setBusy(false)
    }
  }
  return { busy, error, save }
}

function RequirementForm({ d, r, monthLabel, onClose, onSave }: {
  d: BonusDepartment
  r: BonusRequirement | null
  monthLabel: string
  onClose: () => void
  onSave: (r: RequirementInput) => Promise<void>
}) {
  const [text, setText] = useState(r?.text ?? '')
  const [detail, setDetail] = useState(r?.detail ?? '')
  const [question, setQuestion] = useState(r?.open_question ?? '')
  const [onList, setOnList] = useState(!r?.parked)
  const { busy, error, save } = useSaver(onClose)
  return (
    <Modal open onClose={onClose} title={r ? 'Edit requirement' : 'Add a requirement'} description={d.name}>
      <div className="space-y-4">
        <Field label="Requirement" required>
          {(id) => <textarea id={id} rows={3} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} className={AREA} />}
        </Field>
        <Field label="More detail">
          {(id) => <textarea id={id} rows={2} maxLength={1000} value={detail} onChange={(e) => setDetail(e.target.value)} className={AREA} />}
        </Field>
        <Field label="Still to decide" hint="Clear this once it's settled.">
          {(id) => <textarea id={id} rows={2} maxLength={1000} value={question} onChange={(e) => setQuestion(e.target.value)} className={AREA} />}
        </Field>
        <label className="flex items-start gap-2 text-sm text-ink">
          <input type="checkbox" className="mt-0.5 size-4" checked={onList} onChange={(e) => setOnList(e.target.checked)} />
          <span>GMs have to meet this, starting {monthLabel}</span>
        </label>
        {r && !r.parked && !onList && (
          <p className="text-xs text-warn">This takes it off the list from {monthLabel} on, along with anything already marked for it in those months.</p>
        )}
        {error && <p className="text-sm text-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button disabled={busy || !text.trim()} onClick={() => void save(() => onSave({ id: r?.id ?? null, departmentId: d.id, text, detail, openQuestion: question, onList }))}>Save</Button>
        </div>
      </div>
    </Modal>
  )
}

function DepartmentForm({ d, people, onClose, onSave }: {
  d: BonusDepartment
  people: Reviewer[]
  onClose: () => void
  onSave: (id: string, reviewers: string[], note: string, openQuestion: string, guidance: string) => Promise<void>
}) {
  const [picked, setPicked] = useState<string[]>(d.reviewers)
  const [note, setNote] = useState(d.reviewer_note)
  const [question, setQuestion] = useState(d.open_question)
  const [guidance, setGuidance] = useState(d.guidance)
  const { busy, error, save } = useSaver(onClose)
  return (
    <Modal open onClose={onClose} title={d.name} description="Whoever is in charge can mark this department only. They also need this page turned on for them in Team.">
      <div className="space-y-4">
        <ul className="max-h-64 overflow-y-auto rounded-md border border-border">
          {people.map((p) => (
            <li key={p.id}>
              <label className="flex items-center gap-2 px-3 py-2 text-sm text-ink hover:bg-content">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={picked.includes(p.id)}
                  onChange={(e) => setPicked(e.target.checked ? [...picked, p.id] : picked.filter((x) => x !== p.id))}
                />
                {p.name}
              </label>
            </li>
          ))}
          {people.length === 0 && <li className="px-3 py-2 text-sm text-ink-muted">Loading people...</li>}
        </ul>
        <Field label="Anyone without a login">
          {(id) => <Input id={id} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />}
        </Field>
        <Field label="Guidance" hint="Shown to whoever marks this department.">
          {(id) => <textarea id={id} rows={3} maxLength={1000} value={guidance} onChange={(e) => setGuidance(e.target.value)} className={AREA} />}
        </Field>
        <Field label="Still to decide" hint="Clear this once it's settled.">
          {(id) => <textarea id={id} rows={2} maxLength={1000} value={question} onChange={(e) => setQuestion(e.target.value)} className={AREA} />}
        </Field>
        {error && <p className="text-sm text-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button disabled={busy} onClick={() => void save(() => onSave(d.id, picked, note, question, guidance))}>Save</Button>
        </div>
      </div>
    </Modal>
  )
}
