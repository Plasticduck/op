// Order Tracker's emails: the daily reminder (one per person, every order of theirs
// that has something due), the Monday overview for the CFO and AP, and the notice that
// a new order was logged.

import { fmtDay, type Item, type Order, orderNumber, type Overview, paymentName, poLabel, usd, type Why, whenText } from './logic.ts'

export const APP_URL = 'https://operator.washlyfe.com'
export const orderLink = (id: string) => `${APP_URL}/app/order-tracker?o=${id}`

export const esc = (s: unknown) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const WHY_TEXT: Record<Why, string> = {
  placed: 'the person who placed the order',
  cfo: 'CFO',
  ap: 'accounts payable',
  added: 'someone added to the order',
}

const wrap = (title: string, body: string, footer: string) => `
<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#111;max-width:600px;margin:0 auto;padding:24px;">
  <h2 style="margin:0 0 16px;font-size:20px;">${title}</h2>
  ${body}
  <p style="margin:24px 0 0;color:#888;font-size:12px;">${footer}</p>
</div>`

const button = (href: string, text: string) =>
  `<a href="${href}" style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;padding:8px 14px;border-radius:6px;font-size:13px;font-weight:600;">${esc(text)}</a>`

const meta = (o: Order) => [o.vendor, o.location_name, o.po_number ? poLabel(o.po_number) : 'No PO number yet'].filter(Boolean).map(esc).join(' &middot; ')

const color = (days: number) => (days < 0 ? '#b91c1c' : days <= 1 ? '#b45309' : '#111')

// A short subject for one reminder.
export function subjectFor(it: Item): string {
  const o = it.order
  const what = it.subject === 'payment'
    ? `${paymentName(o.payments.find((p) => `payment:${p.id}` === it.ref)!)} ${usd(it.amount ?? 0)} ${it.days < 0 ? 'past due' : it.days === 0 ? 'due today' : `due ${fmtDay(it.due_date)}`}`
    : it.subject === 'ship' ? (it.days < 0 ? 'ship date passed' : 'expected to ship today')
      : it.subject === 'delivery' ? (it.days < 0 ? 'delivery date passed' : `arrives ${fmtDay(it.due_date)}`)
        : (it.days < 0 ? 'install date passed' : `install ${fmtDay(it.due_date)}`)
  return `${orderNumber(o.number)} ${o.title}: ${what}`
}

export function reminderEmail(o: {
  name: string
  today: string
  items: Item[]
  why: Why[]
  overview: Overview | null
}): { subject: string; html: string } {
  const byOrder = new Map<string, Item[]>()
  for (const it of o.items) byOrder.set(it.order.id, [...(byOrder.get(it.order.id) ?? []), it])
  const cards = [...byOrder.values()].map((list) => {
    const ord = list[0].order
    return `
    <div style="border:1px solid #e5e7eb;border-radius:8px;padding:14px 16px;margin:0 0 12px;">
      <div style="font-size:15px;font-weight:700;">${esc(orderNumber(ord.number))} &middot; ${esc(ord.title)}</div>
      <div style="margin:2px 0 10px;font-size:13px;color:#666;">${meta(ord)}</div>
      <ul style="margin:0 0 12px;padding-left:18px;font-size:14px;">
        ${list.map((it) => `<li style="margin:0 0 6px;color:${color(it.days)};">${esc(it.line)}</li>`).join('')}
      </ul>
      ${button(orderLink(ord.id), 'Open order')}
    </div>`
  }).join('')

  const ov = o.overview
  const row = (x: { order: Order; payment: Order['payments'][number]; days: number }) =>
    `<tr><td style="padding:4px 10px 4px 0;">${esc(orderNumber(x.order.number))} ${esc(x.order.title)}</td><td style="padding:4px 10px 4px 0;">${esc(paymentName(x.payment))}</td><td style="padding:4px 10px 4px 0;text-align:right;">${esc(usd(x.payment.amount))}</td><td style="padding:4px 0;color:${color(x.days)};white-space:nowrap;">${esc(fmtDay(x.payment.due_date!))} (${esc(whenText(x.days))})</td></tr>`
  const table = (title: string, rows: string[]) => rows.length
    ? `<p style="margin:14px 0 4px;font-size:14px;font-weight:600;">${title}</p><table style="border-collapse:collapse;width:100%;font-size:13px;">${rows.join('')}</table>`
    : ''
  const weekly = ov ? `
    <div style="border:1px solid #e5e7eb;border-radius:8px;padding:14px 16px;margin:0 0 12px;background:#f9fafb;">
      <div style="font-size:15px;font-weight:700;">This week</div>
      <div style="margin:2px 0 0;font-size:14px;">${ov.open} open order${ov.open === 1 ? '' : 's'}, ${esc(usd(ov.balance))} still owed.</div>
      ${table('Past due', ov.late.map(row))}
      ${table('Due in the next 2 weeks', ov.dueSoon.map(row))}
      ${!ov.late.length && !ov.dueSoon.length ? '<p style="margin:10px 0 0;font-size:13px;color:#666;">Nothing is due in the next 2 weeks.</p>' : ''}
      <p style="margin:12px 0 0;">${button(`${APP_URL}/app/order-tracker`, 'Open Order Tracker')}</p>
    </div>` : ''

  const n = o.items.length
  const subject = n === 1 && !ov ? subjectFor(o.items[0])
    : n === 0 ? `Order Tracker: weekly overview for ${fmtDay(o.today)}`
      : `Order Tracker: ${n} reminder${n === 1 ? '' : 's'} for ${fmtDay(o.today)}`
  const roles = [...new Set(o.why)].map((w) => WHY_TEXT[w])
  const footer = `Sent from WashLyfe Operator's Order Tracker to ${esc(o.name)} as ${esc(roles.join(', '))}. Admins choose the CFO and accounts payable people under Reminder settings on the Order Tracker page; pausing reminders on an order stops them.`
  return {
    subject,
    html: wrap(n ? 'Order reminders' : 'Order Tracker weekly overview', `${weekly}${cards}`, footer),
  }
}

export function newOrderEmail(o: {
  order: Order
  items: { description: string; model?: string; qty: number; unit_cost: number }[]
  placedBy: string
  datePlaced: string
  freight: number
  tax: number
}): { subject: string; html: string } {
  const ord = o.order
  const pairs: [string, string][] = [
    ['Vendor', ord.vendor || 'Not set'],
    ['Site', ord.location_name || 'Corporate / no single site'],
    ['PO number', ord.po_number || 'Not set yet'],
    ['Placed', `${fmtDay(o.datePlaced)} by ${ord.ordered_by_name || o.placedBy}`],
    ['Expected to ship', ord.expected_ship_date ? fmtDay(ord.expected_ship_date) : 'Not set'],
    ['Expected delivery', ord.expected_delivery_date ? fmtDay(ord.expected_delivery_date) : 'Not set'],
  ]
  const lines = o.items.map((i) => `<tr><td style="padding:4px 10px 4px 0;">${esc(i.description)}${i.model ? ` <span style="color:#666;">(${esc(i.model)})</span>` : ''}</td><td style="padding:4px 10px 4px 0;text-align:right;">${esc(i.qty)}</td><td style="padding:4px 0;text-align:right;">${esc(usd(Number(i.qty) * Number(i.unit_cost)))}</td></tr>`)
  const extras = ([['Freight', o.freight], ['Tax', o.tax]] as const).filter(([, v]) => Number(v) > 0)
    .map(([k, v]) => `<tr><td colspan="2" style="padding:4px 10px 4px 0;text-align:right;color:#666;">${k}</td><td style="padding:4px 0;text-align:right;">${esc(usd(v))}</td></tr>`)
  const pays = ord.payments.map((p) => `<li style="margin:0 0 4px;">${esc(paymentName(p))}: ${esc(usd(p.amount))}${p.paid_date ? ` (paid ${esc(fmtDay(p.paid_date))})` : p.due_date ? ` due ${esc(fmtDay(p.due_date))}` : ' (no due date yet)'}</li>`)
  const body = `
    <p style="margin:0 0 14px;font-size:14px;">${esc(o.placedBy)} logged a new order in Order Tracker.</p>
    <div style="font-size:16px;font-weight:700;">${esc(orderNumber(ord.number))} &middot; ${esc(ord.title)} &middot; ${esc(usd(ord.total))}</div>
    <table style="border-collapse:collapse;width:100%;font-size:14px;margin:10px 0 0;">
      ${pairs.map(([k, v]) => `<tr><td style="padding:3px 12px 3px 0;color:#666;white-space:nowrap;">${esc(k)}</td><td style="padding:3px 0;font-weight:600;">${esc(v)}</td></tr>`).join('')}
    </table>
    ${lines.length ? `<p style="margin:14px 0 4px;font-size:14px;font-weight:600;">Equipment</p><table style="border-collapse:collapse;width:100%;font-size:13px;">${lines.join('')}${extras.join('')}<tr><td colspan="2" style="padding:6px 10px 4px 0;text-align:right;font-weight:700;">Total</td><td style="padding:6px 0 4px;text-align:right;font-weight:700;">${esc(usd(ord.total))}</td></tr></table>` : ''}
    <p style="margin:14px 0 4px;font-size:14px;font-weight:600;">Payment schedule</p>
    ${pays.length ? `<ul style="margin:0;padding-left:18px;font-size:14px;">${pays.join('')}</ul>` : '<p style="margin:0;font-size:14px;color:#666;">No payments scheduled yet.</p>'}
    <p style="margin:18px 0 0;">${button(orderLink(ord.id), 'Open order')}</p>`
  return {
    subject: `New order: ${orderNumber(ord.number)} ${ord.title} (${usd(ord.total)})`,
    html: wrap('New order logged', body, 'Sent from WashLyfe Operator\'s Order Tracker. You\'ll get reminders as payments and dates on this order come due.'),
  }
}
