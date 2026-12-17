// IT > Subscriptions' emails: an alert (one per person per run, every subscription of
// theirs with something due), the weekly overview and a test.

import { cancelBy, cycleMonths, daysBetween, keyDate, type KeyKind, type Planned, type ServiceDates } from './schedule.ts'

export const APP_URL = 'https://operator.washlyfe.com'
export const serviceLink = (id: string) => `${APP_URL}/app/subscriptions?s=${id}`

export type Svc = ServiceDates & {
  id: string
  name: string
  vendor: string | null
  vendor_website: string | null
  category_name: string | null
  description: string | null
  plan: string | null
  quantity: number | null
  unit_label: string | null
  extra_lines?: { plan: string; quantity: number | null; unit_label: string }[]
  cost: number | null
  payment_method: string | null
  gl_code: string | null
  account_number: string | null
  contract_number: string | null
  login_url: string | null
  login_username: string | null
  owner_name: string | null
  all_sites: boolean
  site_names: string[]
  support_phone: string | null
  support_email: string | null
  support_url: string | null
  rep_name: string | null
  rep_email: string | null
  rep_phone: string | null
}

export const esc = (s: unknown) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export const usd = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' })

const day = (d: string, opts: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', ...opts })
export const fmtDay = (d: string) => day(d, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
export const shortDay = (d: string) => day(d, { month: 'short', day: 'numeric' })

export function whenText(days: number): string {
  if (days === 0) return 'today'
  if (days === 1) return 'tomorrow'
  if (days === -1) return 'yesterday'
  return days > 0 ? `in ${days} days` : `${-days} days ago`
}

const CYCLE_WORDS: Record<string, string> = {
  monthly: 'a month', quarterly: 'a quarter', semiannual: 'every 6 months', annual: 'a year', biennial: 'every 2 years',
  triennial: 'every 3 years', usage: 'a month, by usage', one_time: 'one time',
}
export function costText(s: Pick<Svc, 'cost' | 'billing_cycle' | 'cycle_months'>): string {
  if (s.cost == null) return 'Not entered'
  const per = s.billing_cycle === 'custom' ? `every ${s.cycle_months} months` : CYCLE_WORDS[s.billing_cycle] ?? ''
  return `${usd(Number(s.cost))} ${per}`.trim()
}
export function monthly(s: Pick<Svc, 'cost' | 'billing_cycle' | 'cycle_months'>): number | null {
  const m = cycleMonths(s)
  return s.cost == null || !m ? null : Number(s.cost) / m
}

// What an alert is about: the kind of date and how to say it.
function kindOf(s: Svc, p: Planned, today: string): KeyKind | 'term_ends' | 'reminder' {
  switch (p.alert.anchor) {
    case 'key': return keyDate(s, today)?.kind ?? 'renews'
    case 'cancel_by': return 'cancel_by'
    case 'trial_end': return 'trial_end'
    case 'renewal': return s.auto_renew ? 'renews' : 'ends'
    case 'end': return s.auto_renew ? 'term_ends' : 'ends'
    default: return 'reminder'
  }
}

export function describe(s: Svc, p: Planned, today: string): { subject: string; headline: string; color: string } {
  const days = daysBetween(today, p.anchorDate)
  const when = whenText(days)
  const color = days <= 1 ? '#b91c1c' : days <= 7 ? '#b45309' : '#111'
  const renewsOn = s.end_date ?? s.renewal_date
  switch (kindOf(s, p, today)) {
    case 'cancel_by':
      return {
        subject: `${s.name}: cancel by ${shortDay(p.anchorDate)} (${when}) or it renews`,
        headline: `Last day to cancel: ${fmtDay(p.anchorDate)} (${when}). After that it renews by itself${renewsOn ? ` on ${fmtDay(renewsOn)}` : ''}${s.cost != null ? ` for ${costText(s)}` : ''}.`,
        color,
      }
    case 'ends':
      return {
        subject: `${s.name}: ends ${shortDay(p.anchorDate)} (${when})`,
        headline: `Ends ${fmtDay(p.anchorDate)} (${when}). It won't renew by itself, so renew it or plan for it to stop.`,
        color,
      }
    case 'term_ends':
      return {
        subject: `${s.name}: term ends ${shortDay(p.anchorDate)} (${when})`,
        headline: `The term ends ${fmtDay(p.anchorDate)} (${when}) and renews by itself${s.cost != null ? ` at ${costText(s)}` : ''}.`,
        color,
      }
    case 'trial_end':
      return {
        subject: `${s.name}: free trial ends ${shortDay(p.anchorDate)} (${when})`,
        headline: `The trial ends ${fmtDay(p.anchorDate)} (${when}).${s.auto_renew ? ` Then it bills${s.cost != null ? ` ${costText(s)}` : ''} unless it's cancelled.` : ' It stops then unless someone signs up.'}`,
        color,
      }
    case 'reminder':
      return { subject: `Reminder: ${s.name}`, headline: `Reminder for ${fmtDay(p.anchorDate)}.`, color: '#111' }
    default:
      return {
        subject: `${s.name}: renews ${shortDay(p.anchorDate)} (${when})`,
        headline: `Renews by itself ${fmtDay(p.anchorDate)} (${when})${s.cost != null ? ` for ${costText(s)}` : ''}.`,
        color,
      }
  }
}

const wrap = (title: string, body: string, footer: string) => `
<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#111;max-width:640px;margin:0 auto;padding:24px;">
  <h2 style="margin:0 0 16px;font-size:20px;">${esc(title)}</h2>
  ${body}
  <p style="margin:24px 0 0;color:#888;font-size:12px;">${footer}</p>
</div>`

const button = (href: string, text: string) =>
  `<a href="${href}" style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;padding:8px 14px;border-radius:6px;font-size:13px;font-weight:600;">${esc(text)}</a>`

const link = (href: string, text?: string) => `<a href="${esc(href)}" style="color:#2563eb;">${esc(text ?? href)}</a>`

// Everything someone needs to act on it, leaving out what isn't filled in.
export function detailRows(s: Svc): [string, string][] {
  const rows: [string, string | null | false][] = [
    ['Vendor', s.vendor && (s.vendor_website ? link(s.vendor_website, s.vendor) : esc(s.vendor))],
    ['Category', s.category_name && esc(s.category_name)],
    ...(s.extra_lines?.length
      ? [['Plans', [{ plan: s.plan ?? '', quantity: s.quantity, unit_label: s.unit_label ?? '' }, ...s.extra_lines]
        .map((l) => [l.plan, l.quantity != null ? `${l.quantity}${l.unit_label ? ` ${l.unit_label}` : ''}` : l.unit_label].filter(Boolean).join(' · '))
        .filter(Boolean).map(esc).join('<br>')] as [string, string]]
      : [['Plan', s.plan && esc(s.plan)], ['Quantity', s.quantity != null && esc(`${s.quantity}${s.unit_label ? ` ${s.unit_label}` : ''}`)]] as [string, string | null | false][]),
    ['Cost', esc(costText(s))],
    ['Per month', monthly(s) != null && s.billing_cycle !== 'monthly' && esc(usd(monthly(s)!))],
    ['Renews by itself', s.auto_renew ? 'Yes' : 'No'],
    ['Notice to cancel', s.cancel_notice_days ? esc(`${s.cancel_notice_days} days${cancelBy(s) ? ` (cancel by ${fmtDay(cancelBy(s)!)})` : ''}`) : false],
    ['Started', s.start_date && esc(fmtDay(s.start_date))],
    ['Term ends', s.end_date && esc(fmtDay(s.end_date))],
    ['Next renewal', s.renewal_date && esc(fmtDay(s.renewal_date))],
    ['Trial ends', s.trial_end_date && esc(fmtDay(s.trial_end_date))],
    ['Sites', s.all_sites ? esc(['Every site', ...s.site_names].join(' + ')) : s.site_names.length ? esc(s.site_names.join(', ')) : false],
    ['Account number', s.account_number && esc(s.account_number)],
    ['Contract number', s.contract_number && esc(s.contract_number)],
    ['Paid with', s.payment_method && esc(s.payment_method)],
    ['GL code', s.gl_code && esc(s.gl_code)],
    ['Owner', s.owner_name && esc(s.owner_name)],
    ['Sign in', s.login_url ? `${link(s.login_url)}${s.login_username ? ` as ${esc(s.login_username)}` : ''}` : s.login_username ? esc(s.login_username) : false],
    ['Support', [s.support_phone && esc(s.support_phone), s.support_email && link(`mailto:${s.support_email}`, s.support_email), s.support_url && link(s.support_url, 'website')].filter(Boolean).join(' &middot; ') || false],
    ['Account rep', [s.rep_name && esc(s.rep_name), s.rep_phone && esc(s.rep_phone), s.rep_email && link(`mailto:${s.rep_email}`, s.rep_email)].filter(Boolean).join(' &middot; ') || false],
  ]
  return rows.filter((r): r is [string, string] => !!r[1])
}

const table = (rows: [string, string][]) =>
  `<table style="border-collapse:collapse;width:100%;font-size:13px;margin:10px 0 12px;">${rows.map(([k, v]) =>
    `<tr><td style="padding:3px 12px 3px 0;color:#666;white-space:nowrap;vertical-align:top;">${esc(k)}</td><td style="padding:3px 0;">${v}</td></tr>`).join('')}</table>`

function card(s: Svc, lines: { headline: string; color: string; note?: string }[]): string {
  return `
  <div style="border:1px solid #e5e7eb;border-radius:8px;padding:14px 16px;margin:0 0 12px;">
    <div style="font-size:16px;font-weight:700;">${esc(s.name)}</div>
    ${s.description ? `<div style="margin:2px 0 0;font-size:13px;color:#666;">${esc(s.description)}</div>` : ''}
    <ul style="margin:10px 0 0;padding-left:18px;font-size:14px;">
      ${lines.map((l) => `<li style="margin:0 0 6px;color:${l.color};font-weight:600;">${esc(l.headline)}${l.note ? `<div style="font-weight:400;color:#111;margin-top:2px;">${esc(l.note)}</div>` : ''}</li>`).join('')}
    </ul>
    ${table(detailRows(s))}
    ${button(serviceLink(s.id), 'Open in Operator')}
  </div>`
}

export function alertEmail(o: { name: string; today: string; items: { svc: Svc; planned: Planned }[]; test?: boolean }): { subject: string; html: string } {
  const bySvc = new Map<string, { svc: Svc; planned: Planned[] }>()
  for (const it of o.items) {
    const e = bySvc.get(it.svc.id) ?? { svc: it.svc, planned: [] }
    e.planned.push(it.planned)
    bySvc.set(it.svc.id, e)
  }
  const cards = [...bySvc.values()].map(({ svc, planned }) =>
    card(svc, planned.map((p) => ({ ...describe(svc, p, o.today), note: p.alert.note || undefined })))).join('')
  const first = o.items[0]
  const subject = o.items.length === 1
    ? describe(first.svc, first.planned, o.today).subject
    : `Subscriptions: ${o.items.length} alerts for ${shortDay(o.today)}`
  const banner = o.test
    ? '<p style="margin:0 0 14px;padding:8px 12px;background:#eaf1ff;border-radius:6px;font-size:13px;">This is a test of this subscription\'s alert email. Nothing is due because of it.</p>'
    : ''
  return {
    subject: o.test ? `[Test] ${subject}` : subject,
    html: wrap('Subscription alert', `${banner}${cards}`,
      `Sent to ${esc(o.name)} from WashLyfe Operator, IT &gt; Subscriptions, because you're on this subscription's alert list. Change who gets it, or when, on the subscription.`),
  }
}

export type DigestRow = { svc: Svc; kind: KeyKind; date: string }

export function digestEmail(o: {
  name: string
  today: string
  upcoming: DigestRow[]
  active: number
  monthlyTotal: number
  attention: { svc: Svc; text: string }[]
}): { subject: string; html: string } {
  const kindText: Record<KeyKind, string> = { cancel_by: 'Cancel by', ends: 'Ends', renews: 'Renews', trial_end: 'Trial ends' }
  const rows = o.upcoming.map((r) => {
    const d = daysBetween(o.today, r.date)
    return `<tr>
      <td style="padding:5px 10px 5px 0;">${link(serviceLink(r.svc.id), r.svc.name)}<div style="color:#666;font-size:12px;">${esc([r.svc.vendor, r.svc.category_name].filter(Boolean).join(' · '))}</div></td>
      <td style="padding:5px 10px 5px 0;white-space:nowrap;color:${d <= 7 ? '#b91c1c' : '#111'};">${kindText[r.kind]} ${esc(shortDay(r.date))}<div style="color:#666;font-size:12px;">${esc(whenText(d))}</div></td>
      <td style="padding:5px 0;text-align:right;white-space:nowrap;">${esc(r.svc.cost != null ? costText(r.svc) : '')}</td>
    </tr>`
  }).join('')
  const attention = o.attention.length
    ? `<p style="margin:18px 0 4px;font-size:14px;font-weight:600;">Needs attention</p><ul style="margin:0;padding-left:18px;font-size:13px;">${o.attention.map((a) =>
      `<li style="margin:0 0 4px;">${link(serviceLink(a.svc.id), a.svc.name)}: ${esc(a.text)}</li>`).join('')}</ul>`
    : ''
  const body = `
    <p style="margin:0 0 14px;font-size:14px;">${o.active} active subscription${o.active === 1 ? '' : 's'}, about ${esc(usd(o.monthlyTotal))} a month (${esc(usd(o.monthlyTotal * 12))} a year).</p>
    <p style="margin:0 0 4px;font-size:14px;font-weight:600;">Coming up in the next 45 days</p>
    ${o.upcoming.length ? `<table style="border-collapse:collapse;width:100%;font-size:13px;">${rows}</table>` : '<p style="margin:0;font-size:13px;color:#666;">Nothing renews, ends or needs cancelling in the next 45 days.</p>'}
    ${attention}
    <p style="margin:18px 0 0;">${button(`${APP_URL}/app/subscriptions`, 'Open Subscriptions')}</p>`
  return {
    subject: `Subscriptions this week: ${o.upcoming.length ? `${o.upcoming.length} coming up` : 'nothing due soon'}`,
    html: wrap('Subscriptions: the week ahead', body,
      `Sent to ${esc(o.name)} from WashLyfe Operator, IT &gt; Subscriptions. Who gets this overview is set under Alert settings.`),
  }
}
