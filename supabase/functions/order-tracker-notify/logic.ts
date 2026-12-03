// What Order Tracker reminds people about, and when (pure; tested in logic_test.ts).
//
// Payments: a week before, 3 days before, the day before and the day they're due,
// then every 3 days while unpaid. Ship date: the day of, then every 3 days until it's
// marked shipped. Delivery and install: 3 days before, the day of, then every 3 days
// until marked delivered / installed. A stage is sent once; if a run is missed, the
// next run sends the stage it's in, so nothing is skipped. Cancelled and closed
// orders, and orders with reminders paused, get none.

export type Payment = {
  id: string; kind: string; label: string | null; amount: number
  due_date: string | null; paid_date: string | null
}
export type Order = {
  id: string; account_id: string; number: number; title: string; status: string
  vendor: string | null; po_number: string | null; location_name: string | null
  ordered_by: string | null; ordered_by_name: string | null; notify_user_ids: string[]
  total: number; reminders_paused: boolean
  expected_ship_date: string | null; shipped_date: string | null
  expected_delivery_date: string | null; delivered_date: string | null
  install_date: string | null; installed_date: string | null
  carrier: string | null; tracking_number: string | null
  payments: Payment[]
}
export type Settings = { cfo_ids: string[]; ap_ids: string[] }

export type Why = 'placed' | 'cfo' | 'ap' | 'added'
export type Item = {
  order: Order
  ref: string           // payment:<id> | ship | delivery | install
  subject: 'payment' | 'ship' | 'delivery' | 'install'
  due_date: string
  stage: string         // d7 | d3 | d1 | d0 | late-<n>
  days: number          // days until due (negative = late)
  amount: number | null
  line: string          // "Deposit of $5,000.00 due Fri, Dec 5 (in 2 days)"
  recipients: Map<string, Why>
}

const PAYMENT_STAGES = [7, 3, 1, 0]
const DATE_STAGES = [3, 0]
const SHIP_STAGES = [0]
const LATE_EVERY = 3

export const orderNumber = (n: number) => `ORD-${n}`

export function usd(n: number): string {
  return (Number(n) || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' })
}

export function todayIn(tz = 'America/Chicago', at = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
}

export function hourIn(tz = 'America/Chicago', at = new Date()): number {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).format(at))
}

const utc = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)))
export const daysUntil = (due: string, today: string) => Math.round((utc(due) - utc(today)) / 86_400_000)

export function fmtDay(d: string): string {
  return new Date(utc(d) + 12 * 3_600_000).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
}

export function whenText(days: number): string {
  if (days === 0) return 'today'
  if (days === 1) return 'tomorrow'
  if (days > 1) return `in ${days} days`
  return days === -1 ? '1 day late' : `${-days} days late`
}

// The stage a thing is in, or null when it's too far out. `stages` run high to low.
export function stageFor(days: number, stages: number[]): string | null {
  if (days < 0) return `late-${Math.floor((-days - 1) / LATE_EVERY)}`
  let hit: number | null = null
  for (const s of stages) if (days <= s) hit = s
  return hit === null ? null : `d${hit}`
}

export function paymentName(p: Payment): string {
  const base = p.kind === 'deposit' ? 'Deposit' : p.kind === 'final' ? 'Final payment' : 'Payment'
  return p.label?.trim() ? `${base} (${p.label.trim()})` : base
}

const OPEN = new Set(['ordered', 'in_production', 'shipped', 'delivered', 'installed'])

export function collect(orders: Order[], settings: Settings, today: string): Item[] {
  const items: Item[] = []
  for (const o of orders) {
    if (!OPEN.has(o.status) || o.reminders_paused) continue
    const people = (money: boolean): Map<string, Why> => {
      const m = new Map<string, Why>()
      const add = (id: string | null | undefined, why: Why) => { if (id && !m.has(id)) m.set(id, why) }
      add(o.ordered_by, 'placed')
      if (money) {
        for (const id of settings.cfo_ids) add(id, 'cfo')
        for (const id of settings.ap_ids) add(id, 'ap')
      }
      for (const id of o.notify_user_ids ?? []) add(id, 'added')
      // Nobody on a shipping reminder: the CFO hears about it instead.
      if (!m.size) for (const id of settings.cfo_ids) add(id, 'cfo')
      return m
    }
    const push = (subject: Item['subject'], ref: string, due: string, stages: number[], amount: number | null, what: (days: number) => string, money: boolean) => {
      const days = daysUntil(due, today)
      const stage = stageFor(days, stages)
      if (!stage) return
      items.push({ order: o, ref, subject, due_date: due, stage, days, amount, line: what(days), recipients: people(money) })
    }
    for (const p of o.payments) {
      if (p.paid_date || !p.due_date) continue
      push('payment', `payment:${p.id}`, p.due_date, PAYMENT_STAGES, Number(p.amount),
        (d) => `${paymentName(p)} of ${usd(Number(p.amount))} ${d < 0 ? 'was due' : 'due'} ${fmtDay(p.due_date!)} (${whenText(d)})`, true)
    }
    if (o.expected_ship_date && !o.shipped_date && (o.status === 'ordered' || o.status === 'in_production')) {
      push('ship', 'ship', o.expected_ship_date, SHIP_STAGES, null,
        (d) => d < 0
          ? `Was expected to ship ${fmtDay(o.expected_ship_date!)} (${whenText(d)}) and isn't marked shipped. Check with the vendor, then update the order.`
          : `Expected to ship today. Mark it shipped, with tracking, once the vendor confirms.`, false)
    }
    if (o.expected_delivery_date && !o.delivered_date && OPEN.has(o.status) && o.status !== 'delivered' && o.status !== 'installed') {
      push('delivery', 'delivery', o.expected_delivery_date, DATE_STAGES, null,
        (d) => d < 0
          ? `Was expected to arrive ${fmtDay(o.expected_delivery_date!)} (${whenText(d)}) and isn't marked delivered.`
          : `Expected to arrive ${fmtDay(o.expected_delivery_date!)} (${whenText(d)}). Make sure someone is there to receive it.`, false)
    }
    if (o.install_date && !o.installed_date && o.status !== 'installed') {
      push('install', 'install', o.install_date, DATE_STAGES, null,
        (d) => d < 0
          ? `Install was set for ${fmtDay(o.install_date!)} (${whenText(d)}) and isn't marked installed.`
          : `Install set for ${fmtDay(o.install_date!)} (${whenText(d)}).`, false)
    }
  }
  return items.sort((a, b) => a.days - b.days || a.order.number - b.order.number)
}

// The Monday overview for the CFO and AP: what's owed and coming due.
export type Overview = {
  open: number
  balance: number
  dueSoon: { order: Order; payment: Payment; days: number }[]
  late: { order: Order; payment: Payment; days: number }[]
}
export function overview(orders: Order[], today: string, horizon = 14): Overview {
  const out: Overview = { open: 0, balance: 0, dueSoon: [], late: [] }
  for (const o of orders) {
    if (!OPEN.has(o.status)) continue
    out.open++
    const paid = o.payments.filter((p) => p.paid_date).reduce((s, p) => s + Number(p.amount), 0)
    out.balance += Math.max(0, Number(o.total) - paid)
    for (const p of o.payments) {
      if (p.paid_date || !p.due_date) continue
      const days = daysUntil(p.due_date, today)
      if (days < 0) out.late.push({ order: o, payment: p, days })
      else if (days <= horizon) out.dueSoon.push({ order: o, payment: p, days })
    }
  }
  out.dueSoon.sort((a, b) => a.days - b.days)
  out.late.sort((a, b) => a.days - b.days)
  out.balance = Math.round(out.balance * 100) / 100
  return out
}

export const isMonday = (today: string) => new Date(utc(today)).getUTCDay() === 1

// "PO 5512", or the number as typed when it already says PO.
export const poLabel = (po: string) => (/^p\.?o(?![a-z])/i.test(po.trim()) ? po.trim() : `PO ${po.trim()}`)
