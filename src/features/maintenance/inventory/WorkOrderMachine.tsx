import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { Field } from '@/components/forms/Field'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { mi, type MachineState, type WoDetail, type WoSet } from '@/lib/queries/maintenanceInventory'
import { useMi } from './context'
import { errText } from './format'
import { EQUIPMENT_BASE, shortName, STATUS } from './equipment/format'
import { siteNumberIn, suggestMachines } from './machineMatch'
import { Card, ErrorNote } from './ui'
import { useSiteMachines } from './useSiteMachines'
import { MachineSelect, RunningPicker } from './WorkOrderDialog'

// The machine side of a work order: which one it's about, whether it's running, and (for
// work orders run in Operator) where the job stands.

type Wo = WoDetail['work_order']
const OPEN = ['open', 'in_progress', 'on_hold']
const WORD: Record<string, string> = { open: 'Open', in_progress: 'In progress', on_hold: 'On hold', done: 'Done', skipped: 'Skipped' }

export function WorkOrderMachine({ w, onChanged }: { w: Wo; onChanged: (d: WoDetail) => void }) {
  const { notify } = useMi()
  const [busy, setBusy] = useState(false)
  const [picking, setPicking] = useState(false)
  const [closing, setClosing] = useState(false)
  const open = OPEN.includes(w.status)
  const tookDown = !!w.equipment_id && (w.machine_state === 'broken' || w.machine_state === 'maintenance')
  const rows = useSiteMachines(open && !w.equipment_id && w.machine_state !== 'no_machine' && !w.unassigned_site ? w.location_id : null)
  const likely = rows ? suggestMachines(w.title, w.description, rows) : []

  const set = async (p: WoSet, said: string) => {
    setBusy(true)
    try {
      onChanged(await mi.setWorkOrder(w.id, p))
      notify(said)
      setClosing(false)
    } catch (e) {
      notify(errText(e), 'danger')
    } finally {
      setBusy(false)
    }
  }
  const setState = (v: MachineState) => void set({ machine_state: v }, v === 'running' ? 'Marked running.' : 'The machine now shows as down.')
  const status = w.asset_status ? STATUS[w.asset_status] : null

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card title="Machine" actions={open && (w.equipment_id || w.machine_state === 'no_machine') ? <Button size="sm" variant="ghost" onClick={() => setPicking(true)}>Change</Button> : undefined}>
        {w.equipment_id ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Link to={`${EQUIPMENT_BASE}/${w.equipment_id}`} className="font-medium text-accent hover:underline">{shortName(w.asset_name ?? '')}</Link>
              {status && <Badge tone={status.tone}>{status.label}</Badge>}
            </div>
            {open && (
              <div>
                <div className="mb-1 text-sm text-ink">Is it running?</div>
                <RunningPicker value={w.machine_state} onChange={setState} disabled={busy} />
                {tookDown && <p className="mt-1 text-xs text-ink-muted">It shows as down until this work order is closed.</p>}
              </div>
            )}
          </div>
        ) : w.machine_state === 'no_machine' ? (
          <p className="text-sm text-ink-muted">This one isn't about a machine.</p>
        ) : !open ? (
          <p className="text-sm text-ink-muted">No machine was named.</p>
        ) : (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-ink-muted">
              {w.unassigned_site ? 'It came in without a site. Pick the site and machine.' : likely.length ? 'No machine named yet. It looks like:' : 'No machine named yet.'}
            </p>
            <div className="flex flex-wrap gap-2">
              {likely.map((m) => <Button key={m.id} size="sm" disabled={busy} onClick={() => void set({ asset_id: m.id }, `Set to ${shortName(m.name)}.`)}>{shortName(m.name)}</Button>)}
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => setPicking(true)}>{w.unassigned_site ? 'Pick the site' : likely.length ? 'Another machine' : 'Pick the machine'}</Button>
              {!w.unassigned_site && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void set({ machine_state: 'no_machine' }, 'Marked as not about a machine.')}>Not a machine</Button>}
            </div>
          </div>
        )}
      </Card>

      <Card title="Status">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge tone={w.status === 'done' ? 'ok' : w.status === 'on_hold' ? 'warn' : w.status === 'in_progress' ? 'accent' : 'neutral'}>{WORD[w.status] ?? w.status}</Badge>
            {w.from_maintainx && <Badge tone="neutral">From MaintainX</Badge>}
          </div>
          {w.from_maintainx ? (
            <p className="text-sm text-ink-muted">Its status and priority are set in MaintainX and update here every hour. The machine is set here.</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                {open && <Button size="sm" disabled={busy} onClick={() => (tookDown ? setClosing(true) : void set({ status: 'done' }, 'Work order closed.'))}>Mark done</Button>}
                {open && w.status !== 'in_progress' && <Button size="sm" variant="secondary" disabled={busy} onClick={() => void set({ status: 'in_progress' }, 'Started.')}>Start</Button>}
                {open && w.status !== 'on_hold' && <Button size="sm" variant="secondary" disabled={busy} onClick={() => void set({ status: 'on_hold' }, 'On hold.')}>Put on hold</Button>}
                {!open && <Button size="sm" variant="secondary" disabled={busy} onClick={() => void set({ status: 'open' }, 'Open again.')}>Reopen</Button>}
              </div>
              {open && (
                <div className="w-40">
                  <Select aria-label="Priority" value={w.priority} disabled={busy} onChange={(e) => void set({ priority: e.target.value }, 'Priority changed.')}>
                    <option value="none">No priority</option>
                    <option value="low">Low priority</option>
                    <option value="medium">Medium priority</option>
                    <option value="high">High priority</option>
                  </Select>
                </div>
              )}
            </>
          )}
        </div>
      </Card>

      {picking && <MachineDialog w={w} onClose={() => setPicking(false)} onSaved={(d) => { setPicking(false); notify('Saved.'); onChanged(d) }} />}
      {closing && (
        <Modal open onClose={() => setClosing(false)} title={`Is ${shortName(w.asset_name ?? 'the machine')} running again?`} size="sm"
          description="This work order has it down. Closing it either way ends the job.">
          <div className="flex flex-col gap-2">
            <Button disabled={busy} onClick={() => void set({ status: 'done' }, 'Closed. The machine is running again.')}>{busy && <Loader2 className="size-4 animate-spin" />} Yes, it's running</Button>
            <Button variant="secondary" disabled={busy} onClick={() => void set({ status: 'done', still_down: true }, 'Closed. The machine still shows as down.')}>No, leave it down</Button>
            <Button variant="ghost" disabled={busy} onClick={() => setClosing(false)}>Cancel</Button>
          </div>
        </Modal>
      )}
    </div>
  )
}

type Target = { id: string; title: string; description: string | null; location_id: string; equipment_id: string | null; unassigned_site: boolean; machine_state: MachineState | null; site_name: string }

// Pick the machine (and for one that came in without a site, the site) by hand.
export function MachineDialog({ w, onClose, onSaved }: { w: Target; onClose: () => void; onSaved: (d: WoDetail) => void }) {
  const { refs } = useMi()
  const guess = w.unassigned_site ? siteNumberIn(`${w.title} ${w.description ?? ''}`) : null
  const [site, setSite] = useState(() => (!w.unassigned_site ? w.location_id
    : refs.sites.find((s) => guess != null && Number(/\d+/.exec(s.name)?.[0]) === guess)?.id ?? ''))
  // Null until the person picks: the likely machine is offered first.
  const [picked, setPicked] = useState<string | null>(w.equipment_id)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const rows = useSiteMachines(site || null)
  const likely = rows ? suggestMachines(w.title, w.description, rows) : []
  const value = picked ?? (likely.length === 1 ? likely[0].id : '')

  const save = async (none: boolean) => {
    setBusy(true)
    setError(null)
    try {
      onSaved(await mi.setWorkOrder(w.id, {
        ...(site !== w.location_id ? { site_id: site } : {}),
        ...(none ? { asset_id: null, machine_state: 'no_machine' as const } : { asset_id: value || null }),
      }))
    } catch (e) {
      setError(errText(e))
      setBusy(false)
    }
  }
  return (
    <Modal open onClose={onClose} title="Which machine is this about?" description={w.title} size="sm">
      <div className="flex flex-col gap-3">
        {w.description && <p className="max-h-32 overflow-y-auto whitespace-pre-line rounded-md bg-content px-3 py-2 text-sm text-ink-muted">{w.description}</p>}
        {w.unassigned_site && (
          <Field label="Site" required>
            {(id) => (
              <Select id={id} value={site} onChange={(e) => { setSite(e.target.value); setPicked(null) }}>
                <option value="">Pick the site</option>
                {refs.sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            )}
          </Field>
        )}
        {site && <Field label="Machine">{(id) => <MachineSelect id={id} rows={rows} value={value} onChange={setPicked} />}</Field>}
        {error && <ErrorNote>{error}</ErrorNote>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" disabled={busy || !site} onClick={() => void save(true)}>Not a machine</Button>
          <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button disabled={busy || !site || (!value && !w.equipment_id && !w.unassigned_site)} onClick={() => void save(false)}>{busy && <Loader2 className="size-4 animate-spin" />} Save</Button>
        </div>
      </div>
    </Modal>
  )
}
