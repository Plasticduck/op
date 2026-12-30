import { useState, type FormEvent } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { areaCls, errorCls, labelCls, said } from './ui'

export type Field = { key: string; label: string; required?: boolean; long?: boolean; options?: readonly (readonly [string, string])[] }

// One row of the scorecard or the risks.
export function RowEditor<T extends Record<string, string>>({ title, row, fields, isNew, onClose, onSave, onRemove }: {
  title: string; row: T; fields: Field[]; isNew: boolean; onClose: () => void; onSave: (row: T) => Promise<void>; onRemove: () => Promise<void>
}) {
  const [values, setValues] = useState<T>(row)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try { await work() } catch (e) { setError(said(e)); setBusy(false) }
  }
  const save = (e: FormEvent) => {
    e.preventDefault()
    const empty = fields.find((f) => f.required && !values[f.key].trim())
    if (empty) return setError(`Enter "${empty.label}".`)
    void run(() => onSave(Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim()])) as T))
  }
  return (
    <Modal open onClose={() => { if (!busy) onClose() }} title={title}>
      <form onSubmit={save} className="flex flex-col gap-4" noValidate>
        {fields.map((f) => {
          const set = (e: { target: { value: string } }) => { setValues((v) => ({ ...v, [f.key]: e.target.value })); setError(null) }
          return (
            <label key={f.key} className="flex flex-col gap-1.5"><span className={labelCls}>{f.label}</span>
              {f.options ? <Select value={values[f.key]} onChange={set}>{f.options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
                : f.long ? <textarea className={areaCls} rows={3} value={values[f.key]} onChange={set} maxLength={1000} />
                : <Input value={values[f.key]} onChange={set} maxLength={200} />}
            </label>
          )
        })}
        {error && <p className={errorCls} role="alert">{error}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {isNew ? <span /> : <Button type="button" variant="ghost" disabled={busy} onClick={() => { if (window.confirm('Remove this row?')) void run(onRemove) }}>Remove</Button>}
          <div className="flex gap-2"><Button type="button" variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>{busy && <Loader2 className="size-4 animate-spin" />}Save</Button></div>
        </div>
      </form>
    </Modal>
  )
}
