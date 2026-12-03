import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { AlertTriangle, BellOff, CheckCircle2, Download, FileText, Pencil, Plus, Trash2, Undo2, Upload } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { dateTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { AccountUser } from '@/lib/queries/account'
import { orderTracker, type Order, type OrderEvent, type OrderFile, type OrderPayment } from '@/lib/queries/orderTracker'
import {
  balanceOf, daysUntil, FILE_KINDS, flagsOf, fmtDay, nextPayment, orderNumber, paidOf, PAYMENT_KINDS, PAYMENT_METHODS,
  paymentName, round2, scheduledOf, STATUSES, statusMeta, todayCentral, usd, whenText,
} from './logic'
import { areaCls, Field, inputCls, Section, StatusPill } from './parts'

type Site = { id: string; name: string }

export function OrderDetail({ orderId, accountId, users, sites, onClose, onEdit, onChanged, onDeleted }: {
  orderId: string
  accountId: string
  users: AccountUser[]
  sites: Site[]
  onClose: () => void
  onEdit: (o: Order) => void
  onChanged: () => void
  onDeleted: (note: string) => void
}) {
  const [order, setOrder] = useState<Order | null>(null)
  const [files, setFiles] = useState<OrderFile[]>([])
  const [events, setEvents] = useState<OrderEvent[]>([])
  const [missing, setMissing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [action, setAction] = useState<null | 'shipped' | 'delivered' | 'installed' | 'add_payment' | 'delete'>(null)
  const today = todayCentral()

  const load = useCallback(async () => {
    const [{ data: o }, { data: fs }, { data: ev }] = await Promise.all([
      orderTracker.get(orderId), orderTracker.files(orderId), orderTracker.events(orderId),
    ])
    if (!o) { setMissing(true); return }
    setOrder(o)
    setFiles(fs ?? [])
    setEvents(ev ?? [])
  }, [orderId])
  useEffect(() => { void load() }, [load])

  // Every change reloads this order and tells the list.
  const run = async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
    setBusy(true)
    setError(null)
    const { error: e } = await fn()
    setBusy(false)
    if (e) { setError(e.message); return false }
    await load()
    onChanged()
    return true
  }

  if (missing) {
    return (
      <Modal open onClose={onClose} title="Order not found" size="sm">
        <p className="text-sm text-ink-muted">This order was deleted, or you can't open it.</p>
      </Modal>
    )
  }
  if (!order) {
    return <Modal open onClose={onClose} title="Loading…" size="sm"><p className="text-sm text-ink-muted">Loading the order…</p></Modal>
  }

  const flags = flagsOf(order, today)
  const paid = paidOf(order)
  const scheduled = scheduledOf(order)
  const unscheduled = round2(Number(order.total) - scheduled)
  const siteName = order.location?.name ?? 'Corporate / no single site'
  const userName = (id: string) => users.find((u) => u.id === id)?.name ?? 'Someone no longer here'
  const next = nextPayment(order)

  return (
    <Modal open onClose={onClose} size="xl" title={`${orderNumber(order.number)} · ${order.title}`}
      description={[order.vendor, siteName, `Placed ${fmtDay(order.date_placed)}`].filter(Boolean).join(' · ')}>
      <div className="flex flex-col gap-6" data-testid="ot-detail">
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill status={order.status} />
          <select aria-label="Status" value={order.status} disabled={busy} data-testid="ot-status"
            onChange={(e) => void run(() => orderTracker.update(order.id, { status: e.target.value }))}
            className="h-8 rounded-md border border-border bg-card px-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent">
            {STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
          {!order.shipped_date && order.status !== 'cancelled' && <Button size="sm" variant="secondary" onClick={() => setAction('shipped')}>Mark shipped</Button>}
          {!order.delivered_date && order.status !== 'cancelled' && <Button size="sm" variant="secondary" onClick={() => setAction('delivered')}>Mark delivered</Button>}
          {!order.installed_date && order.status !== 'cancelled' && <Button size="sm" variant="secondary" onClick={() => setAction('installed')}>Mark installed</Button>}
          <div className="ml-auto flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => onEdit(order)} data-testid="ot-edit"><Pencil className="size-4" /> Edit</Button>
            <Button size="sm" variant="ghost" onClick={() => setAction('delete')} aria-label="Delete order" title="Delete order"><Trash2 className="size-4" /></Button>
          </div>
        </div>

        {action === 'shipped' && (
          <DateAction title="Mark shipped" busy={busy} withText={[['carrier', 'Carrier', order.carrier ?? ''], ['tracking_number', 'Tracking number', order.tracking_number ?? '']]}
            onCancel={() => setAction(null)}
            onSave={async (date, t) => { if (await run(() => orderTracker.update(order.id, { shipped_date: date, carrier: t.carrier || null, tracking_number: t.tracking_number || null }))) setAction(null) }} />
        )}
        {action === 'delivered' && (
          <DateAction title="Mark delivered" busy={busy} withText={[['received_by', 'Received by', '']]}
            onCancel={() => setAction(null)}
            onSave={async (date, t) => { if (await run(() => orderTracker.update(order.id, { delivered_date: date, received_by: t.received_by || null }))) setAction(null) }} />
        )}
        {action === 'installed' && (
          <DateAction title="Mark installed" busy={busy} withText={[]}
            onCancel={() => setAction(null)}
            onSave={async (date) => { if (await run(() => orderTracker.update(order.id, { installed_date: date }))) setAction(null) }} />
        )}
        {action === 'delete' && (
          <div className="flex flex-col gap-3 rounded-md border border-danger/40 bg-danger-soft p-4">
            <p className="text-sm text-danger">Delete {orderNumber(order.number)} with its payments, files and activity log? This can't be undone. To keep the record, set the status to Cancelled or Closed instead.</p>
            <div className="flex gap-2">
              <Button size="sm" variant="danger" disabled={busy} data-testid="ot-delete-confirm"
                onClick={async () => {
                  setBusy(true)
                  const { error: e } = await orderTracker.remove(order.id)
                  setBusy(false)
                  if (e) return setError(e.message)
                  onDeleted(`${orderNumber(order.number)} was deleted.`)
                }}>Delete order</Button>
              <Button size="sm" variant="secondary" onClick={() => setAction(null)}>Keep it</Button>
            </div>
          </div>
        )}

        {error && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{error}</p>}

        {flags.length > 0 && (
          <ul className="flex flex-col gap-1.5" data-testid="ot-flags">
            {flags.map((fl, i) => (
              <li key={i} className={cn('flex items-start gap-2 rounded-md px-3 py-2 text-sm', fl.level === 'danger' ? 'bg-danger-soft text-danger' : 'bg-warn-soft text-warn')}>
                <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {fl.text}
              </li>
            ))}
          </ul>
        )}
        {order.reminders_paused && (
          <p className="flex items-center gap-2 rounded-md bg-content px-3 py-2 text-sm text-ink-muted">
            <BellOff className="size-4" /> Reminders are paused for this order.
            <button type="button" className="font-medium text-accent hover:underline" onClick={() => void run(() => orderTracker.update(order.id, { reminders_paused: false }))}>Turn them back on</button>
          </p>
        )}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Total" value={usd(Number(order.total))} />
          <Stat label="Paid" value={usd(paid)} />
          <Stat label="Balance" value={usd(balanceOf(order))} tone={balanceOf(order) > 0 ? undefined : 'ok'} />
          <Stat label="Next payment" value={next ? usd(Number(next.amount)) : '—'}
            sub={next ? (next.due_date ? `${fmtDay(next.due_date, false)} (${whenText(daysUntil(next.due_date, today))})` : 'No due date') : undefined}
            tone={next?.due_date && daysUntil(next.due_date, today) < 0 ? 'danger' : undefined} />
        </div>

        <Section title="Details">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-4">
            <Pair k="PO number" v={order.po_number || <span className="text-warn">Not set yet</span>} />
            <Pair k="Ordered by" v={order.ordered_by_name || 'Not set'} />
            <Pair k="Date placed" v={fmtDay(order.date_placed)} />
            <Pair k="Site" v={siteName} />
            <Pair k="Category" v={order.category || 'Not set'} />
            <Pair k="GL code" v={order.gl_code || 'Not set'} />
            <Pair k="Vendor" v={order.vendor || 'Not set'} />
            <Pair k="Vendor quote / order #" v={order.vendor_ref || 'Not set'} />
            <Pair k="Vendor contact" v={[order.vendor_contact, order.vendor_phone].filter(Boolean).join(' · ') || 'Not set'} />
            <Pair k="Contact email" v={order.vendor_email ? <a className="text-accent hover:underline" href={`mailto:${order.vendor_email}`}>{order.vendor_email}</a> : 'Not set'} />
            <Pair k="Also reminded" v={order.notify_user_ids.length ? order.notify_user_ids.map(userName).join(', ') : 'No one else'} />
            <Pair k="Warranty until" v={order.warranty_until ? fmtDay(order.warranty_until) : 'Not set'} />
          </dl>
          {order.notes && <p className="whitespace-pre-wrap rounded-md bg-content px-3 py-2 text-sm text-ink">{order.notes}</p>}
        </Section>

        <Section title="Equipment">
          {order.items.length === 0 ? <p className="text-sm text-ink-muted">No equipment lines. Edit the order to add them.</p> : (
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full min-w-[520px] text-sm">
                <thead className="bg-content text-left text-xs uppercase tracking-wide text-ink-muted">
                  <tr><th className="px-3 py-2 font-medium">Description</th><th className="px-3 py-2 font-medium">Model / part #</th><th className="px-3 py-2 text-right font-medium">Qty</th><th className="px-3 py-2 text-right font-medium">Unit cost</th><th className="px-3 py-2 text-right font-medium">Amount</th></tr>
                </thead>
                <tbody>
                  {order.items.map((it, i) => (
                    <tr key={i} className="border-t border-border">
                      <td className="px-3 py-2 text-ink">{it.description || <span className="text-ink-subtle">No description</span>}</td>
                      <td className="px-3 py-2 text-ink-muted">{it.model || '—'}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-ink">{it.qty}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-ink">{usd(Number(it.unit_cost))}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-ink">{usd(Number(it.qty) * Number(it.unit_cost))}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  {([['Subtotal', order.subtotal], ['Freight', order.freight], ['Tax', order.tax]] as const).map(([k, v]) => (
                    <tr key={k} className="border-t border-border text-ink-muted"><td colSpan={4} className="px-3 py-1.5 text-right">{k}</td><td className="px-3 py-1.5 text-right tabular-nums">{usd(Number(v))}</td></tr>
                  ))}
                  <tr className="border-t border-border font-semibold text-ink"><td colSpan={4} className="px-3 py-2 text-right">Total</td><td className="px-3 py-2 text-right tabular-nums">{usd(Number(order.total))}</td></tr>
                </tfoot>
              </table>
            </div>
          )}
        </Section>

        <Section title="Payments" action={<Button size="sm" variant="secondary" onClick={() => setAction('add_payment')} data-testid="ot-add-payment"><Plus className="size-4" /> Add payment</Button>}>
          {action === 'add_payment' && (
            <PaymentForm busy={busy} suggested={unscheduled > 0.005 ? unscheduled : null} hasPayments={order.payments.length > 0}
              onCancel={() => setAction(null)}
              onSave={async (p) => { if (await run(() => orderTracker.addPayment({ ...p, account_id: accountId, order_id: order.id }))) setAction(null) }} />
          )}
          {order.payments.length === 0 && action !== 'add_payment' && <p className="text-sm text-ink-muted">No payments scheduled. Add the deposit and later payments so reminders go out before each one.</p>}
          <ul className="flex flex-col gap-2" data-testid="ot-payments">
            {order.payments.map((p) => <PaymentRow key={p.id} p={p} today={today} busy={busy} run={run} />)}
          </ul>
          {order.payments.length > 0 && (
            <p className="text-sm text-ink-muted">
              Paid {usd(paid)} of {usd(Number(order.total))}. {unscheduled > 0.005 ? `${usd(unscheduled)} isn't on the schedule yet.` : unscheduled < -0.005 ? `The schedule is ${usd(-unscheduled)} more than the total.` : 'The schedule covers the total.'}
            </p>
          )}
        </Section>

        <Section title="Shipping, delivery and install">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-4">
            <Pair k="Expected to ship" v={dateWithLate(order.expected_ship_date, !order.shipped_date && ['ordered', 'in_production'].includes(order.status), today)} />
            <Pair k="Shipped" v={order.shipped_date ? fmtDay(order.shipped_date) : 'Not yet'} />
            <Pair k="Carrier" v={order.carrier || 'Not set'} />
            <Pair k="Tracking" v={order.tracking_number || 'Not set'} />
            <Pair k="Expected delivery" v={dateWithLate(order.expected_delivery_date, !order.delivered_date && ['ordered', 'in_production', 'shipped'].includes(order.status), today)} />
            <Pair k="Delivered" v={order.delivered_date ? `${fmtDay(order.delivered_date)}${order.received_by ? `, ${order.received_by}` : ''}` : 'Not yet'} />
            <Pair k="Install date" v={dateWithLate(order.install_date, !order.installed_date && order.status !== 'installed', today)} />
            <Pair k="Installed" v={order.installed_date ? fmtDay(order.installed_date) : 'Not yet'} />
          </dl>
        </Section>

        <FilesSection files={files} busy={busy} accountId={accountId} orderId={order.id} setBusy={setBusy} setError={setError}
          reload={async () => { await load(); onChanged() }} />

        <Section title="Activity">
          <NoteBox busy={busy} onAdd={(text) => run(() => orderTracker.addNote(accountId, order.id, text))} />
          <ul className="flex flex-col gap-3" data-testid="ot-activity">
            {events.map((e) => (
              <li key={e.id} className="flex flex-col gap-0.5 border-l-2 border-border pl-3">
                <span className="text-sm text-ink">{describe(e, sites)}</span>
                <span className="text-xs text-ink-subtle">{e.actor_name ?? 'Operator'} · {dateTime(e.at)}</span>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </Modal>
  )
}

function dateWithLate(d: string | null, pending: boolean, today: string): ReactNode {
  if (!d) return 'Not set'
  const days = daysUntil(d, today)
  if (pending && days < 0) return <span className="font-medium text-danger">{fmtDay(d)} ({whenText(days)})</span>
  return fmtDay(d)
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'ok' | 'danger' }) {
  return (
    <div className="rounded-lg border border-border bg-card p-3">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">{label}</div>
      <div className={cn('mt-0.5 text-lg font-semibold tabular-nums', tone === 'danger' ? 'text-danger' : tone === 'ok' ? 'text-ok' : 'text-ink')}>{value}</div>
      {sub && <div className={cn('text-xs', tone === 'danger' ? 'text-danger' : 'text-ink-muted')}>{sub}</div>}
    </div>
  )
}

function Pair({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">{k}</dt>
      <dd className="mt-0.5 break-words text-sm text-ink">{v}</dd>
    </div>
  )
}

function DateAction({ title, busy, withText, onSave, onCancel }: {
  title: string
  busy: boolean
  withText: [string, string, string][]
  onSave: (date: string, text: Record<string, string>) => void
  onCancel: () => void
}) {
  const [date, setDate] = useState(todayCentral())
  const [text, setText] = useState<Record<string, string>>(() => Object.fromEntries(withText.map(([k, , v]) => [k, v])))
  return (
    <div className="flex flex-col gap-3 rounded-md border border-border bg-content p-4">
      <h4 className="text-sm font-semibold text-ink">{title}</h4>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field label="Date"><input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        {withText.map(([k, label]) => (
          <Field key={k} label={label}><input className={inputCls} value={text[k] ?? ''} onChange={(e) => setText((p) => ({ ...p, [k]: e.target.value }))} maxLength={120} /></Field>
        ))}
      </div>
      <div className="flex gap-2">
        <Button size="sm" disabled={busy || !date} onClick={() => onSave(date, Object.fromEntries(Object.entries(text).map(([k, v]) => [k, v.trim()])))} data-testid="ot-date-save">Save</Button>
        <Button size="sm" variant="secondary" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  )
}

type PaymentDraft = { kind: string; label: string | null; amount: number; due_date: string | null }

function PaymentForm({ busy, suggested, hasPayments, initial, onSave, onCancel }: {
  busy: boolean
  suggested?: number | null
  hasPayments?: boolean
  initial?: PaymentDraft
  onSave: (p: PaymentDraft) => void
  onCancel: () => void
}) {
  const [kind, setKind] = useState(initial?.kind ?? (hasPayments ? 'payment' : 'deposit'))
  const [label, setLabel] = useState(initial?.label ?? '')
  const [amount, setAmount] = useState(initial ? String(initial.amount) : suggested ? suggested.toFixed(2) : '')
  const [due, setDue] = useState(initial?.due_date ?? '')
  const ok = Number(amount) > 0 && Number.isFinite(Number(amount))
  return (
    <div className="flex flex-col gap-3 rounded-md border border-border bg-content p-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="Type">
          <select className={inputCls} value={kind} onChange={(e) => setKind(e.target.value)}>
            {PAYMENT_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
          </select>
        </Field>
        <Field label="Note"><input className={inputCls} value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} placeholder="e.g. 50% down" /></Field>
        <Field label="Amount"><input inputMode="decimal" className={inputCls} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" data-testid="ot-payform-amount" /></Field>
        <Field label="Due"><input type="date" className={inputCls} value={due} onChange={(e) => setDue(e.target.value)} data-testid="ot-payform-due" /></Field>
      </div>
      <div className="flex gap-2">
        <Button size="sm" disabled={busy || !ok} onClick={() => onSave({ kind, label: label.trim() || null, amount: Number(amount), due_date: due || null })} data-testid="ot-payform-save">Save payment</Button>
        <Button size="sm" variant="secondary" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  )
}

function PaymentRow({ p, today, busy, run }: {
  p: OrderPayment
  today: string
  busy: boolean
  run: (fn: () => PromiseLike<{ error: { message: string } | null }>) => Promise<boolean>
}) {
  const [mode, setMode] = useState<null | 'pay' | 'edit' | 'remove'>(null)
  const [paidOn, setPaidOn] = useState(today)
  const [method, setMethod] = useState('ACH')
  const [ref, setRef] = useState('')
  const days = p.due_date ? daysUntil(p.due_date, today) : null
  const late = !p.paid_date && days !== null && days < 0
  const soon = !p.paid_date && days !== null && days >= 0 && days <= 7

  if (mode === 'edit') {
    return (
      <li>
        <PaymentForm busy={busy} initial={{ kind: p.kind, label: p.label, amount: Number(p.amount), due_date: p.due_date }}
          onCancel={() => setMode(null)}
          onSave={async (d) => { if (await run(() => orderTracker.updatePayment(p.id, d))) setMode(null) }} />
      </li>
    )
  }
  return (
    <li className={cn('flex flex-col gap-2 rounded-md border px-3 py-2.5', late ? 'border-danger/40' : soon ? 'border-warn/40' : 'border-border')}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium text-ink">{paymentName(p)}</span>
        <span className="tabular-nums text-ink">{usd(Number(p.amount))}</span>
        {p.paid_date ? (
          <span className="inline-flex items-center gap-1 text-sm text-ok">
            <CheckCircle2 className="size-4" /> Paid {fmtDay(p.paid_date)}{p.paid_by_name ? `, marked by ${p.paid_by_name}` : ''}{p.method ? ` · ${p.method}` : ''}{p.reference ? ` ${p.reference}` : ''}
          </span>
        ) : (
          <span className={cn('text-sm', late ? 'font-medium text-danger' : soon ? 'font-medium text-warn' : 'text-ink-muted')}>
            {p.due_date ? `Due ${fmtDay(p.due_date)} (${whenText(days!)})` : 'No due date'}
          </span>
        )}
        <div className="ml-auto flex items-center gap-1">
          {p.paid_date ? (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => orderTracker.updatePayment(p.id, { paid_date: null, method: null, reference: null }))}><Undo2 className="size-4" /> Mark unpaid</Button>
          ) : (
            <Button size="sm" variant="secondary" onClick={() => setMode('pay')} data-testid="ot-mark-paid">Mark paid</Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setMode('edit')} aria-label="Edit payment"><Pencil className="size-4" /></Button>
          <Button size="sm" variant="ghost" onClick={() => setMode('remove')} aria-label="Remove payment"><Trash2 className="size-4" /></Button>
        </div>
      </div>
      {mode === 'pay' && (
        <div className="flex flex-col gap-3 rounded-md bg-content p-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Paid on"><input type="date" className={inputCls} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} /></Field>
            <Field label="Method">
              <select className={inputCls} value={method} onChange={(e) => setMethod(e.target.value)}>
                {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </Field>
            <Field label="Check # or confirmation"><input className={inputCls} value={ref} onChange={(e) => setRef(e.target.value)} maxLength={80} /></Field>
          </div>
          <div className="flex gap-2">
            <Button size="sm" disabled={busy || !paidOn} data-testid="ot-paid-save"
              onClick={async () => { if (await run(() => orderTracker.updatePayment(p.id, { paid_date: paidOn, method, reference: ref.trim() || null }))) setMode(null) }}>Save</Button>
            <Button size="sm" variant="secondary" onClick={() => setMode(null)}>Cancel</Button>
          </div>
        </div>
      )}
      {mode === 'remove' && (
        <div className="flex flex-wrap items-center gap-2 rounded-md bg-danger-soft p-3 text-sm text-danger">
          Remove this payment from the schedule?
          <Button size="sm" variant="danger" disabled={busy} onClick={async () => { if (await run(() => orderTracker.removePayment(p.id))) setMode(null) }}>Remove</Button>
          <Button size="sm" variant="secondary" onClick={() => setMode(null)}>Keep</Button>
        </div>
      )}
    </li>
  )
}

function FilesSection({ files, busy, accountId, orderId, setBusy, setError, reload }: {
  files: OrderFile[]
  busy: boolean
  accountId: string
  orderId: string
  setBusy: (b: boolean) => void
  setError: (e: string | null) => void
  reload: () => Promise<void>
}) {
  const [kind, setKind] = useState('quote')
  const [removing, setRemoving] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const upload = async (list: FileList | null) => {
    if (!list?.length) return
    setBusy(true)
    setError(null)
    for (const file of Array.from(list)) {
      if (file.size > 25 * 1024 * 1024) { setError(`${file.name} is over 25 MB.`); continue }
      const { error } = await orderTracker.upload(accountId, orderId, file, kind)
      if (error) setError(`${file.name}: ${error.message}`)
    }
    if (input.current) input.current.value = ''
    setBusy(false)
    await reload()
  }
  const open = async (f: OrderFile, download = false) => {
    const url = await orderTracker.fileUrl(f.path, download ? f.name : undefined)
    if (url) window.open(url, '_blank', 'noopener')
  }
  return (
    <Section title="Files" action={
      <div className="flex items-center gap-2">
        <select aria-label="File type" value={kind} onChange={(e) => setKind(e.target.value)} className="h-8 rounded-md border border-border bg-card px-2 text-sm text-ink">
          {FILE_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
        </select>
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => input.current?.click()}><Upload className="size-4" /> Upload</Button>
        <input ref={input} type="file" multiple className="hidden" onChange={(e) => void upload(e.target.files)} data-testid="ot-file-input" />
      </div>
    }>
      {files.length === 0 ? <p className="text-sm text-ink-muted">Attach the quote, the PO, invoices, the contract, packing slips or photos.</p> : (
        <ul className="flex flex-col gap-1.5">
          {files.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <button type="button" onClick={() => void open(f)} className="inline-flex items-center gap-1.5 font-medium text-accent hover:underline"><FileText className="size-4" /> {f.name}</button>
              <span className="text-xs text-ink-subtle">{FILE_KINDS.find((k) => k.key === f.kind)?.label ?? 'Other'} · {f.uploaded_by_name ?? 'Someone'} · {fmtDay(f.created_at.slice(0, 10))}</span>
              <div className="ml-auto flex items-center gap-1">
                <Button size="sm" variant="ghost" onClick={() => void open(f, true)} aria-label={`Download ${f.name}`}><Download className="size-4" /></Button>
                {removing === f.id ? (
                  <>
                    <Button size="sm" variant="danger" disabled={busy} onClick={async () => {
                      setBusy(true)
                      const { error } = await orderTracker.removeFile(f)
                      setBusy(false)
                      setRemoving(null)
                      if (error) setError(error.message)
                      await reload()
                    }}>Remove</Button>
                    <Button size="sm" variant="secondary" onClick={() => setRemoving(null)}>Keep</Button>
                  </>
                ) : (
                  <Button size="sm" variant="ghost" onClick={() => setRemoving(f.id)} aria-label={`Remove ${f.name}`}><Trash2 className="size-4" /></Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

function NoteBox({ busy, onAdd }: { busy: boolean; onAdd: (text: string) => Promise<boolean> }) {
  const [text, setText] = useState('')
  return (
    <div className="flex flex-col gap-2">
      <textarea className={areaCls} rows={2} value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} placeholder="Add a note: a call with the vendor, a change in plans…" data-testid="ot-note" />
      <div><Button size="sm" variant="secondary" disabled={busy || !text.trim()} onClick={async () => { if (await onAdd(text.trim())) setText('') }}>Add note</Button></div>
    </div>
  )
}

const FIELD_LABEL: Record<string, string> = {
  title: 'Equipment', category: 'Category', status: 'Status', vendor: 'Vendor', vendor_contact: 'Vendor contact',
  vendor_email: 'Contact email', vendor_phone: 'Contact phone', vendor_ref: 'Vendor quote / order #', po_number: 'PO number',
  gl_code: 'GL code', location_id: 'Site', ordered_by_name: 'Ordered by', date_placed: 'Date placed', freight: 'Freight',
  tax: 'Tax', total: 'Total', expected_ship_date: 'Expected to ship', shipped_date: 'Shipped', carrier: 'Carrier',
  tracking_number: 'Tracking', expected_delivery_date: 'Expected delivery', delivered_date: 'Delivered', received_by: 'Received by',
  install_date: 'Install date', installed_date: 'Installed', warranty_until: 'Warranty until', cancelled_reason: 'Cancel reason',
}
const MONEY = new Set(['freight', 'tax', 'total'])
const DATES = new Set(['date_placed', 'expected_ship_date', 'shipped_date', 'expected_delivery_date', 'delivered_date', 'install_date', 'installed_date', 'warranty_until'])

type Change = { f: string; from?: unknown; to?: unknown }

function describe(e: OrderEvent, sites: Site[]): string {
  const d = (e.data ?? {}) as Record<string, unknown>
  const val = (f: string, v: unknown): string => {
    if (v === null || v === undefined || v === '') return 'blank'
    if (MONEY.has(f)) return usd(Number(v))
    if (DATES.has(f)) return fmtDay(String(v))
    if (f === 'status') return statusMeta(String(v)).label
    if (f === 'location_id') return sites.find((s) => s.id === v)?.name ?? 'another site'
    return String(v)
  }
  const pay = () => `${paymentName({ kind: String(d.kind ?? 'payment'), label: (d.label as string | null) ?? null })} of ${usd(Number(d.amount))}`
  switch (e.kind) {
    case 'created': return 'Logged the order'
    case 'note': return e.text ?? ''
    case 'emailed': return `${e.text ?? 'Email sent'}${Array.isArray(d.to) && d.to.length ? ` to ${(d.to as string[]).join(', ')}` : ''}`
    case 'reminder': return `Reminder emailed${Array.isArray(d.to) && d.to.length ? ` to ${(d.to as string[]).join(', ')}` : ''}: ${e.text ?? ''}`
    case 'payment_added': return `Added ${pay()}${d.due_date ? ` due ${fmtDay(String(d.due_date))}` : ''}`
    case 'payment_paid': return `Marked ${pay()} paid ${d.paid_date ? fmtDay(String(d.paid_date)) : ''}${d.method ? ` (${String(d.method)}${d.reference ? ` ${String(d.reference)}` : ''})` : ''}`
    case 'payment_unpaid': return `Marked ${pay()} unpaid`
    case 'payment_removed': return `Removed ${pay()}`
    case 'payment_updated': {
      const from = (d.from ?? {}) as Record<string, unknown>
      return `Changed a payment to ${pay()}${d.due_date ? ` due ${fmtDay(String(d.due_date))}` : ''} (was ${usd(Number(from.amount))}${from.due_date ? ` due ${fmtDay(String(from.due_date))}` : ''})`
    }
    case 'file_added': return `Added a file: ${String(d.name ?? '')}`
    case 'file_removed': return `Removed a file: ${String(d.name ?? '')}`
    case 'updated': {
      const changes = (Array.isArray(d.changes) ? d.changes : []) as Change[]
      return changes.map((c) => {
        if (c.f === 'items') return 'Edited the equipment list'
        if (c.f === 'notes') return 'Edited the notes'
        if (c.f === 'notify_user_ids') return 'Changed who else gets reminders'
        if (c.f === 'reminders_paused') return c.to ? 'Paused reminders' : 'Turned reminders back on'
        if (c.f === 'ordered_by_name') return `Ordered by: ${val(c.f, c.to)}`
        return `${FIELD_LABEL[c.f] ?? c.f}: ${val(c.f, c.from)} → ${val(c.f, c.to)}`
      }).join('. ')
    }
    default: return e.text ?? e.kind
  }
}
