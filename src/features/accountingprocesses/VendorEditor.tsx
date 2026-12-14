import { useId, useState, type FormEvent } from 'react'
import { Loader2, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { vendorApprovals, type VendorApproval } from '@/lib/queries/vendorApprovals'
import { addNames, splitNames } from './approvers'

// Adds a vendor to the approval guide, or changes one: its name, who approves it, its notes.
// Most vendors have one set of approvers. Some split by what was bought (maintenance to one
// person, safety to another), so there can be more sets, each saying what it's for.

// `typing` is what is in the add box and not a name yet.
type Group = { key: number; for: string; names: string[]; typing: string }

const labelCls = 'text-sm font-medium text-ink'
const areaCls = 'w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-accent'

export function VendorEditor({ vendor, names, onClose, onSaved }: {
  vendor: VendorApproval | null // null to add one
  names: string[]
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const id = useId()
  const [name, setName] = useState(vendor?.vendor ?? '')
  const [notes, setNotes] = useState(vendor?.notes ?? '')
  const [groups, setGroups] = useState<Group[]>(() => {
    const from = vendor?.approvers.length ? vendor.approvers : [{ for: '', names: [] }]
    return from.map((g, key) => ({ key, for: g.for, names: g.names, typing: '' }))
  })
  const [nextKey, setNextKey] = useState(groups.length)
  const [touched, setTouched] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const edited = () => { setTouched(true); setError(null) }
  const change = (key: number, patch: Partial<Group>) => {
    edited()
    setGroups((all) => all.map((g) => (g.key === key ? { ...g, ...patch } : g)))
  }
  const add = (g: Group) => change(g.key, { names: addNames(g.names, splitNames(g.typing)), typing: '' })
  const split = groups.length > 1

  const close = () => {
    if (saving) return
    if (touched && !window.confirm('Close without saving your changes?')) return
    onClose()
  }

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return setError('Enter the vendor name.')
    // A name typed but not added yet still counts.
    const filled = groups.map((g) => ({ for: g.for.trim(), names: addNames(g.names, splitNames(g.typing)) }))
    const empty = filled.find((g) => g.for && !g.names.length)
    if (empty) return setError(`Add an approver for "${empty.for}", or clear it.`)
    setSaving(true)
    setError(null)
    try {
      await vendorApprovals.save(vendor?.id ?? null, { vendor: name, notes, approvers: filled.filter((g) => g.names.length) })
      onSaved(vendor ? `Saved ${name.trim()}.` : `Added ${name.trim()}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : "That couldn't be saved. Try again.")
      setSaving(false)
    }
  }

  return (
    <Modal open onClose={close} title={vendor ? 'Edit vendor' : 'Add vendor'}>
      <form onSubmit={(e) => void save(e)} className="flex flex-col gap-5" noValidate>
        <label className="flex flex-col gap-1.5">
          <span className={labelCls}>Vendor</span>
          <Input value={name} onChange={(e) => { setName(e.target.value); edited() }} maxLength={120} autoFocus={!vendor} />
        </label>

        <fieldset className="flex flex-col gap-3">
          <legend className={`${labelCls} mb-1.5`}>Approvers</legend>
          {groups.map((g) => (
            <div key={g.key} className={split ? 'flex flex-col gap-3 rounded-md border border-border p-3' : 'flex flex-col gap-3'}>
              {(split || g.for) && (
                <div className="flex items-end gap-2">
                  <label className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <span className="text-xs font-medium text-ink-muted">What they approve</span>
                    <Input value={g.for} onChange={(e) => change(g.key, { for: e.target.value })} maxLength={60} placeholder="Safety, uniforms, #19… (blank for everything)" />
                  </label>
                  {split && (
                    <Button type="button" variant="ghost" size="icon" aria-label={`Remove this set of approvers${g.for ? `: ${g.for}` : ''}`}
                      onClick={() => { edited(); setGroups((all) => all.filter((x) => x.key !== g.key)) }}>
                      <X className="size-4" />
                    </Button>
                  )}
                </div>
              )}
              {g.names.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {g.names.map((n) => (
                    <li key={n} className="flex items-center gap-1 rounded-full bg-accent-soft py-1 pl-3 pr-1 text-sm text-ink">
                      {n}
                      <button type="button" aria-label={`Remove ${n}`} onClick={() => change(g.key, { names: g.names.filter((x) => x !== n) })}
                        className="rounded-full p-1 text-ink-muted hover:bg-card hover:text-danger focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                        <X className="size-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex gap-2">
                <div className="min-w-0 flex-1">
                  <Input
                    value={g.typing}
                    list={`${id}-names`}
                    aria-label="Add an approver"
                    placeholder="Add an approver"
                    maxLength={120}
                    onChange={(e) => change(g.key, { typing: e.target.value })}
                    // Enter adds the name instead of saving the whole form.
                    onKeyDown={(e) => { if (e.key === 'Enter' && g.typing.trim()) { e.preventDefault(); add(g) } }}
                  />
                </div>
                <Button type="button" variant="secondary" disabled={!g.typing.trim()} onClick={() => add(g)}><Plus className="size-4" /> Add</Button>
              </div>
            </div>
          ))}
          <datalist id={`${id}-names`}>{names.map((n) => <option key={n} value={n} />)}</datalist>
          <div>
            <button type="button" className="rounded-sm text-sm font-medium text-accent hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent" onClick={() => { edited(); setGroups((all) => [...all, { key: nextKey, for: '', names: [], typing: '' }]); setNextKey((k) => k + 1) }}>
              Add different approvers for some items
            </button>
          </div>
        </fieldset>

        <label className="flex flex-col gap-1.5">
          <span className={labelCls}>Notes</span>
          <textarea className={areaCls} rows={2} value={notes} onChange={(e) => { setNotes(e.target.value); edited() }} maxLength={500} />
        </label>

        {error && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{error}</p>}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-ink-muted">
            {vendor?.updatedBy && `Last changed by ${vendor.updatedBy}, ${new Date(vendor.updatedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`}
          </p>
          <div className="ml-auto flex gap-2">
            <Button type="button" variant="secondary" onClick={close} disabled={saving}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving && <Loader2 className="size-4 animate-spin" />}{vendor ? 'Save' : 'Add vendor'}</Button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
