import { useState, type FormEvent } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { acquisitions, type Acquisition } from '@/lib/queries/acquisitions'
import { errorCls, labelCls, said } from './ui'

// Starts an acquisition, or changes its name, people and Day 1.
export function DetailsEditor({ acquisition: a, onClose, onSaved, onRemoved }: {
  acquisition: Acquisition | null // null to start one
  onClose: () => void
  onSaved: (id: string) => void
  onRemoved: () => void
}) {
  const [name, setName] = useState(a?.name ?? '')
  const [town, setTown] = useState(a?.town ?? '')
  const [oldName, setOldName] = useState(a?.oldName ?? '')
  const [manager, setManager] = useState(a?.manager ?? '')
  const [dayOne, setDayOne] = useState(a?.dayOne ?? '')
  const [done, setDone] = useState(a?.done ?? false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try { await work() } catch (e) { setError(said(e)); setBusy(false) }
  }
  const save = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return setError('Enter a name for the acquisition.')
    const d = { name: name.trim(), town: town.trim(), oldName: oldName.trim(), manager: manager.trim(), dayOne: dayOne || null }
    void run(async () => {
      if (a) await acquisitions.saveDetails(a.id, { ...d, done })
      onSaved(a ? a.id : await acquisitions.start(d))
    })
  }
  const remove = () => {
    if (!a || !window.confirm(`Remove "${a.name}" and its checklist from this page?`)) return
    void run(async () => { await acquisitions.remove(a.id); onRemoved() })
  }

  return (
    <Modal open onClose={() => { if (!busy) onClose() }} title={a ? 'Acquisition details' : 'Start an acquisition'}
      description={a ? undefined : 'This makes a copy of the playbook to check off. Changes to the playbook later won\'t affect it.'}>
      <form onSubmit={save} className="flex flex-col gap-4" noValidate>
        <label className="flex flex-col gap-1.5"><span className={labelCls}>Name</span>
          <Input value={name} onChange={(e) => { setName(e.target.value); setError(null) }} maxLength={100} autoFocus={!a} placeholder="Site number or town" /></label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5"><span className={labelCls}>Town</span><Input value={town} onChange={(e) => setTown(e.target.value)} maxLength={100} /></label>
          <label className="flex flex-col gap-1.5"><span className={labelCls}>Name of the wash today</span><Input value={oldName} onChange={(e) => setOldName(e.target.value)} maxLength={100} /></label>
          <label className="flex flex-col gap-1.5"><span className={labelCls}>Project manager</span><Input value={manager} onChange={(e) => setManager(e.target.value)} maxLength={100} /></label>
          <label className="flex flex-col gap-1.5"><span className={labelCls}>Day 1 (the day we take over)</span><Input type="date" value={dayOne} onChange={(e) => setDayOne(e.target.value)} /></label>
        </div>
        <p className="text-xs text-ink-muted">Every due date is counted from Day 1. You can set or change it at any time.</p>
        {a && <label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" className="size-4 accent-accent" checked={done} onChange={(e) => setDone(e.target.checked)} /> This acquisition is finished</label>}
        {error && <p className={errorCls} role="alert">{error}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {a ? <Button type="button" variant="ghost" onClick={remove} disabled={busy}>Remove</Button> : <span />}
          <div className="flex gap-2">
            <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy && <Loader2 className="size-4 animate-spin" />}{a ? 'Save' : 'Start'}</Button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
