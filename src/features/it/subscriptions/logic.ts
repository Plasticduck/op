// IT > Subscriptions: labels, money and what needs attention. The date rules live in
// schedule.ts (a copy of the subs-alerts function's, so the page and the emails agree).

import type { Service } from '@/lib/queries/subscriptions'
import { type Anchor, cancelBy, cycleMonths, daysBetween, type KeyDate, localNow, shownDate } from './schedule'

export const CYCLES = [
  { key: 'monthly', label: 'Monthly', per: 'a month' },
  { key: 'quarterly', label: 'Every 3 months', per: 'a quarter' },
  { key: 'semiannual', label: 'Every 6 months', per: 'every 6 months' },
  { key: 'annual', label: 'Yearly', per: 'a year' },
  { key: 'biennial', label: 'Every 2 years', per: 'every 2 years' },
  { key: 'triennial', label: 'Every 3 years', per: 'every 3 years' },
  { key: 'custom', label: 'Another number of months', per: '' },
  { key: 'usage', label: 'By usage (billed monthly)', per: 'a month, by usage' },
  { key: 'one_time', label: 'One time', per: 'one time' },
] as const

export const STATUSES = [
  { key: 'active', label: 'Active', cls: 'bg-ok-soft text-ok' },
  { key: 'trial', label: 'Trial', cls: 'bg-accent-soft text-accent' },
  { key: 'pending', label: 'Not started', cls: 'bg-content text-ink-muted' },
  { key: 'cancelled', label: 'Cancelled', cls: 'bg-warn-soft text-warn' },
  { key: 'expired', label: 'Ended', cls: 'bg-content text-ink-subtle' },
] as const
export const statusMeta = (s: string) => STATUSES.find((x) => x.key === s) ?? STATUSES[0]

export const ANCHORS: { key: Anchor; label: string; hint: string }[] = [
  { key: 'key', label: 'Key date', hint: 'Last day to cancel if it needs notice, else when it ends or renews' },
  { key: 'renewal', label: 'Next renewal', hint: 'The next renewal or bill date' },
  { key: 'end', label: 'Term end', hint: 'The end of the contract term' },
  { key: 'cancel_by', label: 'Last day to cancel', hint: 'The notice period before the term end' },
  { key: 'trial_end', label: 'Trial end', hint: 'When the free trial ends' },
  { key: 'date', label: 'A set date', hint: 'A one-off reminder on a day you pick' },
]
export const anchorLabel = (a: string) => ANCHORS.find((x) => x.key === a)?.label ?? a

export const FILE_KINDS = [
  { key: 'contract', label: 'Contract' },
  { key: 'invoice', label: 'Invoice' },
  { key: 'receipt', label: 'Receipt' },
  { key: 'quote', label: 'Quote' },
  { key: 'renewal_notice', label: 'Renewal notice' },
  { key: 'other', label: 'Other' },
] as const

export const TIME_ZONES = [
  { key: 'America/Chicago', label: 'Central' },
  { key: 'America/Denver', label: 'Mountain' },
  { key: 'America/Phoenix', label: 'Arizona' },
  { key: 'America/New_York', label: 'Eastern' },
  { key: 'America/Los_Angeles', label: 'Pacific' },
]

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

// ------------------------------------------------------------------ formatting
export const usd = (n: number, cents = true) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 })

const day = (d: string, opts: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', ...opts })
export const fmtDay = (d: string, withYear = true) => day(d, withYear ? { month: 'short', day: 'numeric', year: 'numeric' } : { month: 'short', day: 'numeric' })
export const fmtLongDay = (d: string) => day(d, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
export const monthLabel = (d: string) => day(d, { month: 'short', year: 'numeric' })

export function fmtTime(t: string): string {
  const [h, m] = t.split(':').map(Number)
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

export function whenText(days: number): string {
  if (days === 0) return 'today'
  if (days === 1) return 'tomorrow'
  if (days === -1) return 'yesterday'
  return days > 0 ? `in ${days} days` : `${-days} days ago`
}

export const todayIn = (tz: string) => localNow(tz).date
export const daysUntil = (d: string, today: string) => daysBetween(today, d)

// ------------------------------------------------------------------ money
type Money = Pick<Service, 'cost' | 'billing_cycle' | 'cycle_months'>

export function perText(s: Pick<Service, 'billing_cycle' | 'cycle_months'>): string {
  if (s.billing_cycle === 'custom') return `every ${s.cycle_months ?? '?'} months`
  return CYCLES.find((c) => c.key === s.billing_cycle)?.per ?? ''
}
export const costText = (s: Money) => (s.cost == null ? 'No cost entered' : `${usd(s.cost)} ${perText(s)}`.trim())

// What it costs per month, or null for a one-time purchase or no cost.
export function monthlyCost(s: Money): number | null {
  const m = cycleMonths(s)
  return s.cost == null || !m ? null : s.cost / m
}
export const yearlyCost = (s: Money) => {
  const m = monthlyCost(s)
  return m == null ? null : m * 12
}
// Counted in spend: running now (not cancelled, not ended, not yet started).
export const isLive = (s: Pick<Service, 'status'>) => s.status === 'active' || s.status === 'trial'
// Shown by default: everything except what has ended.
export const isCurrent = (s: Pick<Service, 'status'>) => s.status !== 'expired'

// ------------------------------------------------------------------ dates
export const KEY_TEXT: Record<KeyDate['kind'], string> = { cancel_by: 'Cancel by', ends: 'Ends', renews: 'Renews', trial_end: 'Trial ends' }

export function nextDateOf(s: Service, today: string): { label: string; date: string; days: number; tooLate: boolean; tone: 'danger' | 'warn' | 'muted' } | null {
  const k = shownDate(s, today)
  const date = k?.date ?? (isCurrent(s) ? s.renewal_date : null)
  if (!date) return null
  const days = daysUntil(date, today)
  const label = k ? KEY_TEXT[k.kind] : s.auto_renew ? 'Renews' : 'Ends'
  // A routine bill with nothing to act on stays quiet.
  if (!k) return { label, date, days, tooLate: false, tone: 'muted' }
  const urgent = k.kind === 'renews' ? 7 : 14
  return { label, date, days, tooLate: !!k.tooLate, tone: days < 0 ? 'muted' : days <= urgent ? (days <= 7 ? 'danger' : 'warn') : days <= 30 ? 'warn' : 'muted' }
}

export type Flag = { level: 'danger' | 'warn'; text: string }

// Needs attention: a date that needs acting on soon, or something missing that the
// alerts or the totals rely on.
export function flagsOf(s: Service, today: string): Flag[] {
  if (s.status === 'expired') return []
  const out: Flag[] = []
  const k = shownDate(s, today)
  if (k && k.date >= today) {
    const d = daysUntil(k.date, today)
    const lvl: Flag['level'] = d <= 7 ? 'danger' : 'warn'
    if (k.kind === 'cancel_by' && d <= 30) out.push({ level: lvl, text: `Last day to cancel is ${fmtDay(k.date, false)} (${whenText(d)})` })
    if (k.kind === 'ends' && d <= 30 && s.status !== 'cancelled') out.push({ level: lvl, text: `Ends ${fmtDay(k.date, false)} (${whenText(d)}) and won't renew by itself` })
    if (k.kind === 'trial_end' && d <= 14) out.push({ level: lvl, text: `Trial ends ${fmtDay(k.date, false)} (${whenText(d)})` })
    if (k.tooLate && d <= 30) out.push({ level: 'warn', text: `Too late to cancel: renews ${fmtDay(k.date, false)} (${whenText(d)})${s.cost != null ? ` for ${costText(s)}` : ''}` })
    else if (k.kind === 'renews' && d <= 14) out.push({ level: 'warn', text: `Renews ${fmtDay(k.date, false)} (${whenText(d)})${s.cost != null ? ` for ${costText(s)}` : ''}` })
  }
  if (s.cost == null && s.billing_cycle !== 'usage') out.push({ level: 'warn', text: 'No cost entered' })
  if (!s.end_date && !s.renewal_date && s.status !== 'cancelled' && s.billing_cycle !== 'usage') out.push({ level: 'warn', text: 'No renewal or end date' })
  if (s.status === 'cancelled' && !s.end_date && !s.renewal_date) out.push({ level: 'warn', text: 'Cancelled, but no date it stops' })
  const anyAlert = s.alerts.some((a) => a.enabled !== false)
  if (anyAlert && !s.alerts_paused && !s.watcher_ids.length && !s.watcher_emails.length) out.push({ level: 'warn', text: 'Alerts are set but no one gets them' })
  return out
}

export const cancelByOf = (s: Service) => cancelBy(s)

// HQ first, then the sites. "Every site" means every car wash; HQ is picked on its own.
// Every plan line, the first one included: "Enterprise · 312 cameras".
export function planLines(s: Pick<Service, 'plan' | 'quantity' | 'unit_label' | 'extra_lines'>): string[] {
  return [{ plan: s.plan ?? '', quantity: s.quantity, unit_label: s.unit_label ?? '' }, ...s.extra_lines]
    .map((l) => [l.plan?.trim(), l.quantity != null ? `${l.quantity}${l.unit_label ? ` ${l.unit_label}` : ''}` : l.unit_label?.trim()].filter(Boolean).join(' · '))
    .filter(Boolean)
}

export function sitesText(s: Pick<Service, 'all_sites' | 'location_ids'>, names: Map<string, string>, max = 3): string {
  const list = s.location_ids.map((id) => names.get(id) ?? 'A removed site')
    .sort((a, b) => (a === 'HQ' ? -1 : b === 'HQ' ? 1 : a.localeCompare(b, undefined, { numeric: true })))
  if (s.all_sites) return list.includes('HQ') ? 'Every site + HQ' : 'Every site'
  if (!list.length) return 'No site set'
  return list.length <= max ? list.join(', ') : `${list.slice(0, max).join(', ')} +${list.length - max}`
}

// ------------------------------------------------------------------ colors
// Dots and bars, readable on light and dark surfaces alike.
export const COLORS: Record<string, string> = {
  blue: '#3b82f6', sky: '#0ea5e9', cyan: '#06b6d4', teal: '#14b8a6', emerald: '#10b981', green: '#22c55e',
  lime: '#84cc16', yellow: '#eab308', amber: '#f59e0b', orange: '#f97316', red: '#ef4444', rose: '#f43f5e',
  pink: '#ec4899', fuchsia: '#d946ef', violet: '#8b5cf6', indigo: '#6366f1', slate: '#64748b', stone: '#a8a29e',
}
export const colorOf = (c: string | null | undefined) => COLORS[c ?? ''] ?? COLORS.slate

// The categories a new account starts with (Mighty Wash's came with migration 0291).
export const SUGGESTED_CATEGORIES = [
  ['Cameras & Video', 'blue', 'camera'], ['Security & Alarm', 'red', 'shield'], ['Internet & Networking', 'cyan', 'wifi'],
  ['Phones & Mobile', 'green', 'phone'], ['POS & Wash Systems', 'violet', 'store'], ['Payments & PCI', 'amber', 'credit-card'],
  ['Software & Licenses', 'indigo', 'app-window'], ['Cybersecurity & Backup', 'rose', 'lock'], ['Domains & Websites', 'teal', 'globe'],
  ['Digital Signage', 'orange', 'monitor'], ['Fleet & GPS', 'lime', 'truck'], ['Support & Warranties', 'slate', 'wrench'], ['Other', 'stone', 'tag'],
] as const

// A small random id for a new alert (the send ledger keys on it).
export const newAlertId = () => crypto.randomUUID()

export function csvEscape(v: unknown): string {
  const s = String(v ?? '')
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
