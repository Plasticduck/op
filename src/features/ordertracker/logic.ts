import type { Order, OrderPayment } from '@/lib/queries/orderTracker'

// Order Tracker's page rules: statuses, what's paid and owed, and what needs a look.
// The reminder emails follow their own copy of these dates in
// supabase/functions/order-tracker-notify/logic.ts.

export const orderNumber = (n: number) => `ORD-${n}`

export const STATUSES = [
  { key: 'ordered', label: 'Ordered', cls: 'bg-accent-soft text-accent' },
  { key: 'in_production', label: 'In production', cls: 'bg-accent-soft text-accent' },
  { key: 'shipped', label: 'Shipped', cls: 'bg-warn-soft text-warn' },
  { key: 'delivered', label: 'Delivered', cls: 'bg-ok-soft text-ok' },
  { key: 'installed', label: 'Installed', cls: 'bg-ok-soft text-ok' },
  { key: 'closed', label: 'Closed', cls: 'bg-ink/10 text-ink-muted' },
  { key: 'cancelled', label: 'Cancelled', cls: 'bg-danger-soft text-danger' },
] as const
export type StatusKey = (typeof STATUSES)[number]['key']
export const statusMeta = (s: string) => STATUSES.find((x) => x.key === s) ?? STATUSES[0]
export const isOpen = (o: Pick<Order, 'status'>) => o.status !== 'closed' && o.status !== 'cancelled'

export const CATEGORIES = ['Equipment', 'Parts and supplies', 'Signage', 'Vehicle', 'IT and electronics', 'Construction', 'Other']
export const PAYMENT_KINDS = [
  { key: 'deposit', label: 'Deposit' },
  { key: 'payment', label: 'Payment' },
  { key: 'final', label: 'Final payment' },
] as const
export const PAYMENT_METHODS = ['ACH', 'Check', 'Wire', 'Credit card', 'Financing', 'Other']
export const FILE_KINDS = [
  { key: 'quote', label: 'Quote' },
  { key: 'po', label: 'Purchase order' },
  { key: 'invoice', label: 'Invoice' },
  { key: 'contract', label: 'Contract' },
  { key: 'receipt', label: 'Receipt' },
  { key: 'packing_slip', label: 'Packing slip' },
  { key: 'photo', label: 'Photo' },
  { key: 'other', label: 'Other' },
] as const

export const paymentName = (p: Pick<OrderPayment, 'kind' | 'label'>) => {
  const base = PAYMENT_KINDS.find((k) => k.key === p.kind)?.label ?? 'Payment'
  return p.label?.trim() ? `${base} (${p.label.trim()})` : base
}

// Today in Central, as the reminders count it.
export function todayCentral(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}
const utc = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)))
export const daysUntil = (due: string, today: string) => Math.round((utc(due) - utc(today)) / 86_400_000)

// Date-only values read as calendar days (no time zone shift).
export function fmtDay(d: string | null | undefined, withYear = true): string {
  if (!d) return ''
  return new Date(d.slice(0, 10) + 'T12:00:00').toLocaleDateString('en-US', withYear ? { month: 'short', day: 'numeric', year: 'numeric' } : { month: 'short', day: 'numeric' })
}
export function whenText(days: number): string {
  if (days === 0) return 'today'
  if (days === 1) return 'tomorrow'
  if (days > 1) return `in ${days} days`
  return days === -1 ? '1 day late' : `${-days} days late`
}

export const round2 = (n: number) => Math.round(n * 100) / 100
export const paidOf = (o: Order) => round2(o.payments.filter((p) => p.paid_date).reduce((s, p) => s + Number(p.amount), 0))
export const scheduledOf = (o: Order) => round2(o.payments.reduce((s, p) => s + Number(p.amount), 0))
export const balanceOf = (o: Order) => round2(Math.max(0, Number(o.total) - paidOf(o)))

// The first unpaid payment: dated ones by due date, then undated.
export function nextPayment(o: Order): OrderPayment | null {
  const open = o.payments.filter((p) => !p.paid_date)
  return open.find((p) => p.due_date) ?? open[0] ?? null
}

export type Flag = { level: 'danger' | 'warn'; text: string }

// Why an open order needs a look: late or soon payments, dates gone by, no PO.
export function flagsOf(o: Order, today: string): Flag[] {
  if (!isOpen(o)) return []
  const out: Flag[] = []
  for (const p of o.payments) {
    if (p.paid_date || !p.due_date) continue
    const d = daysUntil(p.due_date, today)
    if (d < 0) out.push({ level: 'danger', text: `${paymentName(p)} of ${usd(Number(p.amount))} was due ${fmtDay(p.due_date, false)} (${whenText(d)})` })
    else if (d <= 7) out.push({ level: 'warn', text: `${paymentName(p)} of ${usd(Number(p.amount))} due ${fmtDay(p.due_date, false)} (${whenText(d)})` })
  }
  const before = (s: StatusKey[]) => (s as string[]).includes(o.status)
  if (o.expected_ship_date && !o.shipped_date && before(['ordered', 'in_production']) && daysUntil(o.expected_ship_date, today) < 0) {
    out.push({ level: 'danger', text: `Was expected to ship ${fmtDay(o.expected_ship_date, false)}, not marked shipped` })
  }
  if (o.expected_delivery_date && !o.delivered_date && before(['ordered', 'in_production', 'shipped'])) {
    const d = daysUntil(o.expected_delivery_date, today)
    if (d < 0) out.push({ level: 'danger', text: `Was expected ${fmtDay(o.expected_delivery_date, false)}, not marked delivered` })
    else if (d <= 3) out.push({ level: 'warn', text: `Arriving ${fmtDay(o.expected_delivery_date, false)} (${whenText(d)})` })
  }
  if (o.install_date && !o.installed_date && o.status !== 'installed') {
    const d = daysUntil(o.install_date, today)
    if (d < 0) out.push({ level: 'danger', text: `Install was set for ${fmtDay(o.install_date, false)}, not marked installed` })
    else if (d <= 3) out.push({ level: 'warn', text: `Install ${fmtDay(o.install_date, false)} (${whenText(d)})` })
  }
  if (!o.po_number?.trim()) out.push({ level: 'warn', text: 'No PO number yet' })
  const unscheduled = round2(Number(o.total) - scheduledOf(o))
  if (Number(o.total) > 0 && unscheduled > 0.005 && !o.payments.some((p) => !p.paid_date)) {
    out.push({ level: 'warn', text: `${usd(unscheduled)} not on the payment schedule` })
  }
  return out
}

export function usd(n: number): string {
  return (Number(n) || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' })
}

export const lineTotal = (qty: number, unit: number) => round2((Number(qty) || 0) * (Number(unit) || 0))

// "PO 5512", or the number as typed when it already says PO.
export const poLabel = (po: string) => (/^p\.?o(?![a-z])/i.test(po.trim()) ? po.trim() : `PO ${po.trim()}`)
