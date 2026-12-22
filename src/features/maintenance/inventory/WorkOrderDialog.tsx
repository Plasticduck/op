import { useMemo, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Field } from '@/components/forms/Field'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { mi, type AssetRow, type MachineState } from '@/lib/queries/maintenanceInventory'
import { cn } from '@/lib/utils'
import { useMi } from './context'
import { errText } from './format'
import { shortName } from './equipment/format'
import { ErrorNote } from './ui'
import { useSiteMachines } from './useSiteMachines'

// Opening a work order, from anywhere in the module: the Work orders tab, a machine's page,
// the tunnel. With a machine on it, it asks whether the machine is running, and the answer
// becomes the machine's status everywhere (docs/maintenance-inventory/WORK_ORDERS.md).

const RUNNING: Array<{ value: Exclude<MachineState, 'no_machine'>; label: string; on: string }> = [
  { value: 'running', label: 'Running', on: 'border-ok bg-ok-soft text-ok' },
  { value: 'broken', label: 'Broken down', on: 'border-danger bg-danger-soft text-danger' },
  { value: 'maintenance', label: 'Down for maintenance', on: 'border-warn bg-warn-soft text-warn' },
]

export function RunningPicker({ value, onChange, disabled }: { value: MachineState | null; onChange: (v: Exclude<MachineState, 'no_machine'>) => void; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label="Is the machine running?" className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
      {RUNNING.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} disabled={disabled} onClick={() => onChange(o.value)}
          className={cn('min-h-11 rounded-md border px-2 py-1.5 text-sm font-medium transition disabled:opacity-60', value === o.value ? o.on : 'border-border bg-card text-ink-muted hover:text-ink')}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function MachineSelect({ id, rows, value, onChange, disabled }: { id?: string; rows: AssetRow[] | null; value: string; onChange: (id: string) => void; disabled?: boolean }) {
  const { machines, parts } = useMemo(() => {
    const all = rows ?? []
    const name = new Map(all.map((r) => [r.id, shortName(r.name)]))
    const by = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, undefined, { numeric: true })
    return {
      machines: all.filter((r) => !r.parent_id).map((r) => ({ id: r.id, label: shortName(r.name) })).sort(by),
      parts: all.filter((r) => r.parent_id).map((r) => ({ id: r.id, label: `${name.get(r.parent_id!) ?? 'Component'}: ${shortName(r.name)}` })).sort(by),
    }
  }, [rows])
  return (
    <Select id={id} aria-label={id ? undefined : 'Machine'} value={value} disabled={disabled || !rows} onChange={(e) => onChange(e.target.value)}>
      <option value="">{!rows ? 'Loading…' : rows.length ? 'No machine' : 'No machines logged at this site'}</option>
      {machines.length > 0 && <optgroup label="Machines">{machines.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</optgroup>}
      {parts.length > 0 && <optgroup label="Components">{parts.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</optgroup>}
    </Select>
  )
}

type Props = {
  // The machine it's about, when it's opened from one. Without it, the site and machine are picked here.
  asset?: { id: string; name: string; site: string; parts: Array<{ part_id: string; qty: number }> }
  site?: string
  onClose: () => void
  onCreated: (w: { id: string; number: number }) => void
}

export function WorkOrderDialog({ asset, site: startSite, onClose, onCreated }: Props) {
  const { refs } = useMi()
  const [title, setTitle] = useState('')
  const [details, setDetails] = useState('')
  const [priority, setPriority] = useState('medium')
  const [site, setSite] = useState(asset?.site ?? startSite ?? refs.sites[0]?.id ?? '')
  const [picked, setPicked] = useState('')
  const [state, setState] = useState<MachineState | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const rows = useSiteMachines(asset ? null : site)
  const machine = asset?.id ?? picked

  const create = async () => {
    setBusy(true)
    setError(null)
    try {
      // The machine's parts list goes on as suggestions.
      const parts = asset ? asset.parts : machine ? (await mi.assetDetail(machine)).bom?.map((b) => ({ part_id: b.part_id, qty: Number(b.qty_per) })) : undefined
      onCreated(await mi.createWorkOrder({ site, title: title.trim(), asset: machine || null, priority, description: details.trim() || undefined, parts, machineState: machine ? state : null }))
    } catch (e) {
      setError(errText(e))
      setBusy(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={asset ? `Work order for ${shortName(asset.name)}` : 'New work order'}>
      <div className="flex flex-col gap-3">
        <Field label="What needs doing" required>{(id) => <Input id={id} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Driver side motor is tripping" autoFocus />}</Field>
        {!asset && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Site">
              {(id) => <Select id={id} value={site} onChange={(e) => { setSite(e.target.value); setPicked(''); setState(null) }}>{refs.sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>}
            </Field>
            <Field label="Machine">{(id) => <MachineSelect id={id} rows={rows} value={picked} onChange={(v) => { setPicked(v); setState(null) }} />}</Field>
          </div>
        )}
        {machine && (
          <div>
            <div className="mb-1 text-sm font-medium text-ink">Is it running?</div>
            <RunningPicker value={state} onChange={setState} />
            <p className="mt-1 text-xs text-ink-muted">
              {state === 'broken' || state === 'maintenance' ? 'It shows as down on the tunnel and in Equipment until this work order is closed.' : 'This is what the tunnel and Equipment will show.'}
            </p>
          </div>
        )}
        <Field label="Details (optional)">
          {(id) => (
            <textarea id={id} rows={3} value={details} onChange={(e) => setDetails(e.target.value)}
              className="w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30" />
          )}
        </Field>
        <Field label="Priority">
          {(id) => (
            <Select id={id} value={priority} onChange={(e) => setPriority(e.target.value)}>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </Select>
          )}
        </Field>
        {error && <ErrorNote>{error}</ErrorNote>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button disabled={busy || !title.trim() || !site || (!!machine && !state)} onClick={() => void create()}>{busy && <Loader2 className="size-4 animate-spin" />} Create</Button>
        </div>
      </div>
    </Modal>
  )
}
