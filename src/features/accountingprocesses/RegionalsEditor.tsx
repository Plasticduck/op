import { useState, type FormEvent } from 'react'
import { Loader2, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { vendorApprovals, type Regional } from '@/lib/queries/vendorApprovals'

// Who the approval guide means by "Regional": one person per region.
export function RegionalsEditor({ regionals, onClose, onSaved }: { regionals: Regional[]; onClose: () => void; onSaved: (message: string) => void }) {
  const [rows, setRows] = useState(regionals)
  const [touched, setTouched] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const edited = () => { setTouched(true); setError(null) }
  const change = (id: string, patch: Partial<Regional>) => {
    edited()
    setRows((all) => all.map((r) => (r.id === id ? { ...r, ...patch } : r)))
  }
  const close = () => {
    if (saving) return
    if (touched && !window.confirm('Close without saving your changes?')) return
    onClose()
  }
  const save = async (e: FormEvent) => {
    e.preventDefault()
    // A row added and left blank is ignored.
    const kept = rows.map((r) => ({ id: r.id, region: r.region.trim(), name: r.name.trim() })).filter((r) => r.region || r.name)
    if (kept.some((r) => !r.region || !r.name)) return setError('Each row needs a region and a name.')
    if (new Set(kept.map((r) => r.region.toLowerCase())).size < kept.length) return setError('A region can only be listed once.')
    setSaving(true)
    setError(null)
    try {
      await vendorApprovals.saveRegionals(regionals, kept)
      onSaved('Saved the regionals.')
    } catch (err) {
      setError(err instanceof Error ? err.message : "That couldn't be saved. Try again.")
      setSaving(false)
    }
  }

  return (
    <Modal open onClose={close} title="Edit regionals">
      <form onSubmit={(e) => void save(e)} className="flex flex-col gap-4" noValidate>
        <ul className="flex flex-col gap-2">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center gap-2">
              <div className="w-28 shrink-0">
                <Input value={r.region} onChange={(e) => change(r.id, { region: e.target.value })} aria-label="Region" placeholder="Region" maxLength={60} />
              </div>
              <div className="min-w-0 flex-1">
                <Input value={r.name} onChange={(e) => change(r.id, { name: e.target.value })} aria-label={`Regional for ${r.region || 'this region'}`} placeholder="Name" maxLength={80} />
              </div>
              <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${r.region || 'this region'}`}
                onClick={() => { edited(); setRows((all) => all.filter((x) => x.id !== r.id)) }}>
                <Trash2 className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
        <div>
          <Button type="button" variant="secondary" size="sm" onClick={() => setRows((all) => [...all, { id: crypto.randomUUID(), region: '', name: '' }])}>
            <Plus className="size-4" /> Add a region
          </Button>
        </div>
        {error && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={close} disabled={saving}>Cancel</Button>
          <Button type="submit" disabled={saving}>{saving && <Loader2 className="size-4 animate-spin" />}Save</Button>
        </div>
      </form>
    </Modal>
  )
}
