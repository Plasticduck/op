import { useEffect, useState } from 'react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import type { AccountUser } from '@/lib/queries/account'
import { orderTracker } from '@/lib/queries/orderTracker'
import { Field, PeoplePicker } from './parts'

export function ReminderSettingsModal({ accountId, users, onClose }: { accountId: string; users: AccountUser[]; onClose: () => void }) {
  const [cfo, setCfo] = useState<string[]>([])
  const [ap, setAp] = useState<string[]>([])
  const [loaded, setLoaded] = useState(false)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    void orderTracker.settings(accountId).then(({ data }) => {
      setCfo(data?.cfo_ids ?? [])
      setAp(data?.ap_ids ?? [])
      setLoaded(true)
    })
  }, [accountId])

  const save = async () => {
    setSaving(true)
    const { error } = await orderTracker.saveSettings(accountId, cfo, ap)
    setSaving(false)
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: 'Saved.' })
  }

  return (
    <Modal open onClose={onClose} size="lg" title="Reminder settings"
      description="Who gets Order Tracker emails besides the person who placed each order and anyone added to it.">
      {!loaded ? <p className="text-sm text-ink-muted">Loading…</p> : (
        <div className="flex flex-col gap-5" data-testid="ot-settings">
          <Field label="CFO" hint="Gets every payment reminder, the new order email and the Monday overview.">
            <PeoplePicker users={users} value={cfo} onChange={setCfo} placeholder="Add the CFO…" testId="ot-settings-cfo" />
          </Field>
          <Field label="Accounts payable" hint="Same as the CFO: payment reminders, new orders and the Monday overview.">
            <PeoplePicker users={users} value={ap} onChange={setAp} placeholder="Add someone from AP…" testId="ot-settings-ap" />
          </Field>
          <div className="rounded-md bg-content px-4 py-3 text-sm text-ink-muted">
            <p className="font-medium text-ink">When reminders go out (8am Central)</p>
            <ul className="mt-1.5 list-disc space-y-1 pl-5">
              <li>Payments: a week before, 3 days before, the day before and the day they're due, then every 3 days until marked paid. To the person who placed the order, the CFO, AP and anyone added.</li>
              <li>Ship date: the day of, then every 3 days until marked shipped. Delivery and install: 3 days before, the day of, then every 3 days until marked. To the person who placed the order and anyone added (the CFO when no one is).</li>
              <li>Mondays: the CFO and AP get an overview of open orders, what's owed and what's due in the next 2 weeks.</li>
              <li>Each person gets one email a day with everything that's theirs, and a bell notification in Operator. Pausing reminders on an order stops them.</li>
            </ul>
          </div>
          {msg && <p className={msg.ok ? 'text-sm text-ok' : 'text-sm text-danger'} role="status">{msg.text}</p>}
          <div className="flex justify-end gap-2 border-t border-border pt-4">
            <Button variant="secondary" onClick={onClose}>Close</Button>
            <Button onClick={() => void save()} disabled={saving} data-testid="ot-settings-save">{saving ? 'Saving…' : 'Save'}</Button>
          </div>
        </div>
      )}
    </Modal>
  )
}
