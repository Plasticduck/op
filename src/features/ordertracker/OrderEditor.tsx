import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import type { AccountUser } from '@/lib/queries/account'
import { orderTracker, type Order, type OrderItem } from '@/lib/queries/orderTracker'
import { CATEGORIES, lineTotal, PAYMENT_KINDS, round2, todayCentral, usd } from './logic'
import { areaCls, Field, inputCls, PeoplePicker, Section } from './parts'

type Site = { id: string; name: string }
type PayRow = { kind: string; label: string; amount: string; due_date: string }
type ItemRow = { description: string; model: string; qty: string; unit_cost: string }

const TEXT_FIELDS = [
  'title', 'category', 'location_id', 'date_placed', 'ordered_by', 'po_number', 'gl_code',
  'vendor', 'vendor_contact', 'vendor_email', 'vendor_phone', 'vendor_ref',
  'expected_ship_date', 'shipped_date', 'carrier', 'tracking_number', 'expected_delivery_date', 'delivered_date',
  'received_by', 'install_date', 'installed_date', 'warranty_until', 'notes',
] as const
type TextField = (typeof TEXT_FIELDS)[number]
type Form = Record<TextField, string> & { freight: string; tax: string; notify_user_ids: string[]; reminders_paused: boolean }

const blankItem = (): ItemRow => ({ description: '', model: '', qty: '1', unit_cost: '' })
const num = (s: string) => (s.trim() === '' ? 0 : Number(s))
const bad = (s: string) => s.trim() !== '' && (!Number.isFinite(Number(s)) || Number(s) < 0)

export function OrderEditor({ order, accountId, meId, users, sites, vendors, glCodes, onClose, onSaved }: {
  order: Order | null
  accountId: string
  meId: string
  users: AccountUser[]
  sites: Site[]
  vendors: string[]
  glCodes: string[]
  onClose: () => void
  onSaved: (id: string, note: string | null) => void
}) {
  const editing = !!order
  const [f, setF] = useState<Form>(() => {
    const base = Object.fromEntries(TEXT_FIELDS.map((k) => [k, ''])) as Record<TextField, string>
    if (!order) return { ...base, date_placed: todayCentral(), ordered_by: meId, freight: '', tax: '', notify_user_ids: [], reminders_paused: false }
    for (const k of TEXT_FIELDS) base[k] = String((order as Record<string, unknown>)[k] ?? '')
    return { ...base, freight: order.freight ? String(order.freight) : '', tax: order.tax ? String(order.tax) : '', notify_user_ids: order.notify_user_ids ?? [], reminders_paused: order.reminders_paused }
  })
  const [items, setItems] = useState<ItemRow[]>(() =>
    order?.items.length ? order.items.map((i) => ({ description: i.description ?? '', model: i.model ?? '', qty: String(i.qty ?? 1), unit_cost: String(i.unit_cost ?? '') })) : [blankItem()])
  const [pays, setPays] = useState<PayRow[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }))
  const subtotal = round2(items.reduce((s, i) => s + lineTotal(num(i.qty), num(i.unit_cost)), 0))
  const total = round2(subtotal + num(f.freight) + num(f.tax))
  const scheduled = round2(pays.reduce((s, p) => s + num(p.amount), 0))
  const left = round2(total - scheduled)

  const addPay = (kind: string, amount = '') => setPays((p) => [...p, { kind, label: '', amount, due_date: '' }])

  const save = async () => {
    setError(null)
    if (!f.title.trim()) return setError('Say what equipment was ordered.')
    if (!f.date_placed) return setError('Pick the date the order was placed.')
    if (items.some((i) => bad(i.qty) || bad(i.unit_cost)) || bad(f.freight) || bad(f.tax)) return setError('Quantities and amounts must be numbers, zero or more.')
    if (pays.some((p) => !(num(p.amount) > 0) || bad(p.amount))) return setError('Each payment needs an amount above zero.')
    const cleanItems: OrderItem[] = items
      .filter((i) => i.description.trim() || num(i.unit_cost))
      .map((i) => ({ description: i.description.trim(), ...(i.model.trim() ? { model: i.model.trim() } : {}), qty: num(i.qty), unit_cost: num(i.unit_cost) }))
    const nul = (s: string) => (s.trim() ? s.trim() : null)
    const row = {
      title: f.title.trim(),
      category: nul(f.category), location_id: nul(f.location_id), date_placed: f.date_placed, ordered_by: nul(f.ordered_by),
      po_number: nul(f.po_number), gl_code: nul(f.gl_code),
      vendor: nul(f.vendor), vendor_contact: nul(f.vendor_contact), vendor_email: nul(f.vendor_email), vendor_phone: nul(f.vendor_phone), vendor_ref: nul(f.vendor_ref),
      items: cleanItems, freight: num(f.freight), tax: num(f.tax),
      expected_ship_date: nul(f.expected_ship_date), carrier: nul(f.carrier), tracking_number: nul(f.tracking_number),
      expected_delivery_date: nul(f.expected_delivery_date), install_date: nul(f.install_date), warranty_until: nul(f.warranty_until),
      notes: nul(f.notes), notify_user_ids: f.notify_user_ids,
      ...(editing ? {
        shipped_date: nul(f.shipped_date), delivered_date: nul(f.delivered_date), received_by: nul(f.received_by),
        installed_date: nul(f.installed_date), reminders_paused: f.reminders_paused,
      } : {}),
    }
    setSaving(true)
    if (editing) {
      const { error: e } = await orderTracker.update(order.id, row)
      setSaving(false)
      if (e) return setError(e.message)
      return onSaved(order.id, null)
    }
    const { data, error: e } = await orderTracker.create({ ...row, account_id: accountId })
    if (e || !data) { setSaving(false); return setError(e?.message ?? 'Could not save the order.') }
    for (const p of pays) {
      const { error: pe } = await orderTracker.addPayment({
        account_id: accountId, order_id: data.id, kind: p.kind, label: p.label.trim() || null, amount: num(p.amount), due_date: p.due_date || null,
      })
      if (pe) { setSaving(false); return onSaved(data.id, `The order was saved, but a payment wasn't: ${pe.message}. Add it on the order.`) }
    }
    const { data: sent } = await orderTracker.notifyNew(data.id)
    setSaving(false)
    const to = ((sent as { to?: string[] } | null)?.to ?? []).length
    onSaved(data.id, to ? `Order saved. ${to} ${to === 1 ? 'person was' : 'people were'} emailed about it.` : 'Order saved.')
  }

  return (
    <Modal open onClose={onClose} size="xl" title={editing ? 'Edit order' : 'New order'}
      description={editing ? 'Changes are saved to the order and noted in its activity log.' : 'Log an order once it is placed. The CFO and accounts payable are emailed about it, and reminders go out as payments and dates come due.'}>
      <div className="flex flex-col gap-6" data-testid="ot-editor">
        <Section title="Order">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Equipment ordered" className="sm:col-span-2 lg:col-span-3">
              <input className={inputCls} value={f.title} onChange={(e) => set('title', e.target.value)} maxLength={200} placeholder="e.g. Tunnel conveyor replacement" data-testid="ot-title" />
            </Field>
            <Field label="Date placed"><input type="date" className={inputCls} value={f.date_placed} onChange={(e) => set('date_placed', e.target.value)} /></Field>
            <Field label="Ordered by">
              <select className={inputCls} value={f.ordered_by} onChange={(e) => set('ordered_by', e.target.value)}>
                <option value="">Not set</option>
                {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </Field>
            <Field label="Site">
              <select className={inputCls} value={f.location_id} onChange={(e) => set('location_id', e.target.value)}>
                <option value="">Corporate / no single site</option>
                {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
            <Field label="PO number"><input className={inputCls} value={f.po_number} onChange={(e) => set('po_number', e.target.value)} maxLength={80} data-testid="ot-po" /></Field>
            <Field label="Category">
              <select className={inputCls} value={f.category} onChange={(e) => set('category', e.target.value)}>
                <option value="">Not set</option>
                {[...new Set([...CATEGORIES, ...(f.category ? [f.category] : [])])].map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </Field>
            <Field label="GL code">
              <input className={inputCls} value={f.gl_code} onChange={(e) => set('gl_code', e.target.value)} list="ot-gl-codes" maxLength={120} />
              <datalist id="ot-gl-codes">{glCodes.map((g) => <option key={g} value={g} />)}</datalist>
            </Field>
          </div>
        </Section>

        <Section title="Vendor">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Vendor">
              <input className={inputCls} value={f.vendor} onChange={(e) => set('vendor', e.target.value)} list="ot-vendors" maxLength={160} data-testid="ot-vendor" />
              <datalist id="ot-vendors">{vendors.map((v) => <option key={v} value={v} />)}</datalist>
            </Field>
            <Field label="Vendor quote or order #"><input className={inputCls} value={f.vendor_ref} onChange={(e) => set('vendor_ref', e.target.value)} maxLength={80} /></Field>
            <Field label="Contact"><input className={inputCls} value={f.vendor_contact} onChange={(e) => set('vendor_contact', e.target.value)} maxLength={120} /></Field>
            <Field label="Contact email"><input type="email" className={inputCls} value={f.vendor_email} onChange={(e) => set('vendor_email', e.target.value)} maxLength={160} /></Field>
            <Field label="Contact phone"><input type="tel" className={inputCls} value={f.vendor_phone} onChange={(e) => set('vendor_phone', e.target.value)} maxLength={40} /></Field>
          </div>
        </Section>

        <Section title="Equipment and cost" action={
          <Button size="sm" variant="secondary" onClick={() => setItems((p) => [...p, blankItem()])}><Plus className="size-4" /> Add line</Button>
        }>
          <div className="flex flex-col gap-3">
            {items.map((it, i) => (
              <div key={i} className="grid grid-cols-[1fr_auto] gap-2 rounded-md border border-border p-3 sm:grid-cols-[2fr_1fr_80px_120px_110px_auto] sm:items-end sm:border-0 sm:p-0">
                <Field label="Description" className="col-span-2 sm:col-span-1">
                  <input className={inputCls} value={it.description} onChange={(e) => setItems((p) => p.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} maxLength={200} data-testid={`ot-item-desc-${i}`} />
                </Field>
                <Field label="Model / part #" className="col-span-2 sm:col-span-1">
                  <input className={inputCls} value={it.model} onChange={(e) => setItems((p) => p.map((x, j) => (j === i ? { ...x, model: e.target.value } : x)))} maxLength={80} />
                </Field>
                <Field label="Qty">
                  <input inputMode="decimal" className={inputCls} value={it.qty} onChange={(e) => setItems((p) => p.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} />
                </Field>
                <Field label="Unit cost">
                  <input inputMode="decimal" className={inputCls} value={it.unit_cost} onChange={(e) => setItems((p) => p.map((x, j) => (j === i ? { ...x, unit_cost: e.target.value } : x)))} placeholder="0.00" data-testid={`ot-item-cost-${i}`} />
                </Field>
                <div className="flex h-10 items-center justify-end text-sm font-medium tabular-nums text-ink">{usd(lineTotal(num(it.qty), num(it.unit_cost)))}</div>
                <button type="button" onClick={() => setItems((p) => (p.length > 1 ? p.filter((_, j) => j !== i) : [blankItem()]))} aria-label="Remove line"
                  className="inline-flex size-10 items-center justify-center rounded-md text-ink-muted hover:bg-content hover:text-danger">
                  <Trash2 className="size-4" />
                </button>
              </div>
            ))}
            <div className="ml-auto grid w-full max-w-xs grid-cols-[1fr_120px] items-center gap-x-3 gap-y-2 text-sm">
              <span className="text-right text-ink-muted">Subtotal</span><span className="text-right tabular-nums text-ink">{usd(subtotal)}</span>
              <span className="text-right text-ink-muted">Freight</span>
              <input inputMode="decimal" className={inputCls} value={f.freight} onChange={(e) => set('freight', e.target.value)} placeholder="0.00" data-testid="ot-freight" />
              <span className="text-right text-ink-muted">Tax</span>
              <input inputMode="decimal" className={inputCls} value={f.tax} onChange={(e) => set('tax', e.target.value)} placeholder="0.00" />
              <span className="text-right font-semibold text-ink">Total</span><span className="text-right font-semibold tabular-nums text-ink" data-testid="ot-total">{usd(total)}</span>
            </div>
          </div>
        </Section>

        {!editing && (
          <Section title="Payment schedule" action={
            <div className="flex flex-wrap gap-2">
              {!pays.length && <Button size="sm" variant="secondary" onClick={() => addPay('deposit')}><Plus className="size-4" /> Deposit</Button>}
              <Button size="sm" variant="secondary" onClick={() => addPay(pays.length ? 'payment' : 'deposit')} data-testid="ot-add-pay"><Plus className="size-4" /> Payment</Button>
              {left > 0.005 && pays.length > 0 && <Button size="sm" variant="secondary" onClick={() => addPay('final', left.toFixed(2))}>Add the rest ({usd(left)})</Button>}
            </div>
          }>
            {pays.length === 0 ? (
              <p className="text-sm text-ink-muted">Add the deposit and any later payments with their due dates. Reminders go out a week before each one, and you can add more on the order later.</p>
            ) : (
              <div className="flex flex-col gap-3">
                {pays.map((p, i) => (
                  <div key={i} className="grid grid-cols-2 gap-2 rounded-md border border-border p-3 sm:grid-cols-[150px_1fr_130px_160px_auto] sm:items-end sm:border-0 sm:p-0">
                    <Field label="Type">
                      <select className={inputCls} value={p.kind} onChange={(e) => setPays((x) => x.map((r, j) => (j === i ? { ...r, kind: e.target.value } : r)))}>
                        {PAYMENT_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
                      </select>
                    </Field>
                    <Field label="Note">
                      <input className={inputCls} value={p.label} onChange={(e) => setPays((x) => x.map((r, j) => (j === i ? { ...r, label: e.target.value } : r)))} placeholder="e.g. 50% down" maxLength={80} />
                    </Field>
                    <Field label="Amount">
                      <input inputMode="decimal" className={inputCls} value={p.amount} onChange={(e) => setPays((x) => x.map((r, j) => (j === i ? { ...r, amount: e.target.value } : r)))} placeholder="0.00" data-testid={`ot-pay-amount-${i}`} />
                    </Field>
                    <Field label="Due">
                      <input type="date" className={inputCls} value={p.due_date} onChange={(e) => setPays((x) => x.map((r, j) => (j === i ? { ...r, due_date: e.target.value } : r)))} data-testid={`ot-pay-due-${i}`} />
                    </Field>
                    <button type="button" onClick={() => setPays((x) => x.filter((_, j) => j !== i))} aria-label="Remove payment"
                      className="inline-flex size-10 items-center justify-center self-end rounded-md text-ink-muted hover:bg-content hover:text-danger">
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                ))}
                <p className="text-sm text-ink-muted">
                  Scheduled {usd(scheduled)} of {usd(total)}{left > 0.005 ? `, ${usd(left)} not scheduled yet` : left < -0.005 ? `, ${usd(-left)} more than the total` : ''}.
                </p>
              </div>
            )}
          </Section>
        )}

        <Section title="Shipping, delivery and install">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Expected ship date"><input type="date" className={inputCls} value={f.expected_ship_date} onChange={(e) => set('expected_ship_date', e.target.value)} /></Field>
            <Field label="Expected delivery"><input type="date" className={inputCls} value={f.expected_delivery_date} onChange={(e) => set('expected_delivery_date', e.target.value)} /></Field>
            <Field label="Install date"><input type="date" className={inputCls} value={f.install_date} onChange={(e) => set('install_date', e.target.value)} /></Field>
            <Field label="Carrier"><input className={inputCls} value={f.carrier} onChange={(e) => set('carrier', e.target.value)} maxLength={80} /></Field>
            <Field label="Tracking number"><input className={inputCls} value={f.tracking_number} onChange={(e) => set('tracking_number', e.target.value)} maxLength={120} /></Field>
            <Field label="Warranty until"><input type="date" className={inputCls} value={f.warranty_until} onChange={(e) => set('warranty_until', e.target.value)} /></Field>
            {editing && (
              <>
                <Field label="Shipped on"><input type="date" className={inputCls} value={f.shipped_date} onChange={(e) => set('shipped_date', e.target.value)} /></Field>
                <Field label="Delivered on"><input type="date" className={inputCls} value={f.delivered_date} onChange={(e) => set('delivered_date', e.target.value)} /></Field>
                <Field label="Received by"><input className={inputCls} value={f.received_by} onChange={(e) => set('received_by', e.target.value)} maxLength={120} /></Field>
                <Field label="Installed on"><input type="date" className={inputCls} value={f.installed_date} onChange={(e) => set('installed_date', e.target.value)} /></Field>
              </>
            )}
          </div>
        </Section>

        <Section title="People and reminders">
          <Field label="Also send reminders to" hint="The person who placed the order, the CFO and accounts payable always get them (Reminder settings).">
            <PeoplePicker users={users} value={f.notify_user_ids} onChange={(ids) => set('notify_user_ids', ids)} />
          </Field>
          {editing && (
            <label className="flex items-center gap-2 text-sm text-ink">
              <input type="checkbox" checked={f.reminders_paused} onChange={(e) => set('reminders_paused', e.target.checked)} className="size-4" />
              Pause reminders for this order
            </label>
          )}
        </Section>

        <Section title="Notes">
          <textarea className={areaCls} rows={3} value={f.notes} onChange={(e) => set('notes', e.target.value)} maxLength={4000} placeholder="Anything AP or the next person should know." />
        </Section>

        {error && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-border pt-4">
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={() => void save()} disabled={saving} data-testid="ot-save">{saving ? 'Saving…' : editing ? 'Save changes' : 'Save order'}</Button>
        </div>
      </div>
    </Modal>
  )
}
