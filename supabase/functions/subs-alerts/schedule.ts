// Subscription dates and the alert schedule (IT > Subscriptions, migration 0291).
//
// Pure: no Deno, Node or browser APIs beyond Intl, so the same file runs in the
// subs-alerts edge function and in the app. src/features/it/subscriptions/schedule.ts is
// a copy of this file; schedule_test.ts fails when the two differ.
//
// Dates are 'YYYY-MM-DD' strings in the account's time zone; times are 'HH:MM'.

export type Anchor = 'key' | 'renewal' | 'end' | 'cancel_by' | 'trial_end' | 'date'

export type Alert = {
  id: string
  anchor: Anchor
  days_before?: number
  send_on?: string | null
  time: string
  note?: string
  enabled?: boolean
}

export type ServiceDates = {
  status: string
  billing_cycle: string
  cycle_months: number | null
  start_date: string | null
  end_date: string | null
  renewal_date: string | null
  trial_end_date: string | null
  term_months: number | null
  auto_renew: boolean
  cancel_notice_days: number | null
}

// An alert whose moment was missed (the job was down, or the alert was added late) still
// goes out for this many days; after that it's skipped rather than sent stale.
export const GRACE_DAYS = 2

// ------------------------------------------------------------------ dates
const pad = (n: number) => String(n).padStart(2, '0')
const toDate = (d: string) => {
  const [y, m, day] = d.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, day))
}
const fromDate = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`

export function addDays(d: string, n: number): string {
  const x = toDate(d)
  x.setUTCDate(x.getUTCDate() + n)
  return fromDate(x)
}

// Calendar months, kept to the last day of a shorter month (Jan 31 + 1 = Feb 28).
export function addMonths(d: string, n: number): string {
  const [y, m, day] = d.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1 + n, 1))
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  first.setUTCDate(Math.min(day, last))
  return fromDate(first)
}

// b minus a, in days.
export function daysBetween(a: string, b: string): number {
  return Math.round((toDate(b).getTime() - toDate(a).getTime()) / 86_400_000)
}

// Whole months from a to b, to the nearest month (Jan 1 to Jan 1 next year = 12).
export function monthsBetween(a: string, b: string): number {
  const [ya, ma, da] = a.split('-').map(Number)
  const [yb, mb, db] = b.split('-').map(Number)
  return Math.round((yb - ya) * 12 + (mb - ma) + (db - da) / 30)
}

// The date and time now in a time zone, for comparing with alert moments.
export function localNow(timeZone: string, at: Date = new Date()): { date: string; time: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(at).map((p) => [p.type, p.value]),
  )
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` }
}

// ------------------------------------------------------------------ cycles
export const CYCLE_MONTHS: Record<string, number> = {
  monthly: 1, quarterly: 3, semiannual: 6, annual: 12, biennial: 24, triennial: 36, usage: 1, one_time: 0,
}

// Months in one billing cycle; 0 for a one-time purchase.
export function cycleMonths(s: Pick<ServiceDates, 'billing_cycle' | 'cycle_months'>): number {
  if (s.billing_cycle === 'custom') return s.cycle_months ?? 0
  return CYCLE_MONTHS[s.billing_cycle] ?? 0
}

// ------------------------------------------------------------------ the dates that matter
// The last day to cancel before it renews by itself: the notice period before the end of
// the term (or before the next renewal when there's no term end).
export function cancelBy(s: ServiceDates): string | null {
  if (!s.auto_renew || !s.cancel_notice_days) return null
  const base = s.end_date ?? s.renewal_date
  return base ? addDays(base, -s.cancel_notice_days) : null
}

export type KeyKind = 'trial_end' | 'cancel_by' | 'ends' | 'renews'
export type KeyDate = { kind: KeyKind; date: string }

// The one date someone needs to act on, which alerts on 'key' count back from:
// - a trial: the day it ends
// - it renews by itself with a notice period: the last day to cancel
// - it doesn't renew by itself (or was cancelled): the day it ends
// - it renews by itself: the end of the term, or the renewal for cycles of 6 months or
//   longer. Monthly and quarterly renewals that need no notice have no key date: they
//   just keep going, and a heads-up every month would be noise.
export function keyDate(s: ServiceDates, today: string): KeyDate | null {
  if (s.status === 'expired') return null
  if (s.status === 'trial' && s.trial_end_date && s.trial_end_date >= today) return { kind: 'trial_end', date: s.trial_end_date }
  if (s.status === 'cancelled') {
    const end = s.end_date ?? s.renewal_date
    return end ? { kind: 'ends', date: end } : null
  }
  const cb = cancelBy(s)
  if (cb) return { kind: 'cancel_by', date: cb }
  if (!s.auto_renew) {
    const end = s.end_date ?? s.renewal_date
    return end ? { kind: 'ends', date: end } : null
  }
  if (s.end_date) return { kind: 'renews', date: s.end_date }
  if (s.renewal_date && cycleMonths(s) >= 6) return { kind: 'renews', date: s.renewal_date }
  return null
}

// The date to show people: the key date, except that once the last day to cancel has gone
// by, it's the renewal itself (too late to cancel, but it still renews). Alerts keep
// counting from keyDate, so a passed deadline doesn't start a new round of emails.
export function shownDate(s: ServiceDates, today: string): (KeyDate & { tooLate?: boolean }) | null {
  const k = keyDate(s, today)
  if (k?.kind !== 'cancel_by' || k.date >= today) return k
  const base = s.end_date ?? s.renewal_date
  return base && base >= today ? { kind: 'renews', date: base, tooLate: true } : k
}

export function anchorDate(s: ServiceDates, anchor: Anchor, today: string): string | null {
  switch (anchor) {
    case 'key': return keyDate(s, today)?.date ?? null
    case 'renewal': return s.renewal_date
    case 'end': return s.end_date
    case 'cancel_by': return cancelBy(s)
    case 'trial_end': return s.trial_end_date
    default: return null
  }
}

// ------------------------------------------------------------------ alerts
export type Planned = {
  alert: Alert
  anchorDate: string   // the date it counts back from (a 'date' alert: its own day)
  sendDate: string
  time: string
}

export function planOf(s: ServiceDates, alert: Alert, today: string): Planned | null {
  if (alert.enabled === false) return null
  if (alert.anchor === 'date') {
    return alert.send_on ? { alert, anchorDate: alert.send_on, sendDate: alert.send_on, time: alert.time } : null
  }
  const a = anchorDate(s, alert.anchor, today)
  if (!a) return null
  return { alert, anchorDate: a, sendDate: addDays(a, -Math.max(0, alert.days_before ?? 0)), time: alert.time }
}

// Alerts to send now: their moment has come, no more than GRACE_DAYS ago, and the date
// they warn about hasn't gone by. An expired subscription sends nothing.
export function dueAlerts(s: ServiceDates, alerts: Alert[], now: { date: string; time: string }): Planned[] {
  if (s.status === 'expired') return []
  const out: Planned[] = []
  for (const alert of alerts) {
    const p = planOf(s, alert, now.date)
    if (!p) continue
    if (alert.anchor !== 'date' && p.anchorDate < now.date) continue
    if (`${p.sendDate} ${p.time}` > `${now.date} ${now.time}`) continue
    if (daysBetween(p.sendDate, now.date) > GRACE_DAYS) continue
    out.push(p)
  }
  return out
}

export type UpcomingState = 'scheduled' | 'due' | 'skipped' | 'past'

// Every alert with when it goes (or why it won't), soonest first, for the page.
export function alertTimeline(s: ServiceDates, alerts: Alert[], now: { date: string; time: string }): (Planned & { state: UpcomingState })[] {
  const out: (Planned & { state: UpcomingState })[] = []
  for (const alert of alerts) {
    const p = planOf(s, alert, now.date)
    if (!p) continue
    const moment = `${p.sendDate} ${p.time}`
    let state: UpcomingState
    if (s.status === 'expired' || (alert.anchor !== 'date' && p.anchorDate < now.date)) state = 'past'
    else if (moment > `${now.date} ${now.time}`) state = 'scheduled'
    else if (daysBetween(p.sendDate, now.date) <= GRACE_DAYS) state = 'due'
    else state = 'skipped'
    out.push({ ...p, state })
  }
  return out.sort((a, b) => `${a.sendDate} ${a.time}`.localeCompare(`${b.sendDate} ${b.time}`))
}

// ------------------------------------------------------------------ moving on by itself
export type Roll = { patch: Partial<ServiceDates>; notes: string[] }

// What changes on its own once a date has gone by (subs-alerts runs this daily):
// - a renewal date in the past moves on by whole billing cycles when it renews by itself
// - a term end in the past moves on by the term (term_months, or worked out from the start
//   and end dates, or a year), when it renews by itself
// - a trial that ended becomes active if it renews by itself, or expired if not
// - something that doesn't renew by itself, or was cancelled, becomes expired once it ends
export function rollForward(s: ServiceDates, today: string): Roll | null {
  const patch: Partial<ServiceDates> = {}
  const notes: string[] = []
  if (s.status === 'expired') return null

  if (s.status === 'cancelled') {
    const end = s.end_date ?? s.renewal_date
    if (end && end < today) {
      patch.status = 'expired'
      notes.push(`Cancelled, and service ended on ${end}.`)
    }
    return notes.length ? { patch, notes } : null
  }

  let status = s.status
  if (status === 'trial' && s.trial_end_date && s.trial_end_date < today) {
    status = s.auto_renew ? 'active' : 'expired'
    patch.status = status
    notes.push(s.auto_renew ? `Trial ended on ${s.trial_end_date}; now active.` : `Trial ended on ${s.trial_end_date}.`)
    if (status === 'expired') return { patch, notes }
  }

  if (!s.auto_renew) {
    const end = s.end_date ?? s.renewal_date
    if ((status === 'active' || status === 'pending') && end && end < today) {
      patch.status = 'expired'
      notes.push(`Ended on ${end}. It doesn't renew by itself.`)
    }
    return notes.length ? { patch, notes } : null
  }

  if (status === 'pending' && s.start_date && s.start_date <= today) {
    patch.status = 'active'
    notes.push(`Started on ${s.start_date}; now active.`)
  }

  const months = cycleMonths(s)
  if (s.renewal_date && s.renewal_date < today && months > 0) {
    let k = 1
    let next = addMonths(s.renewal_date, months)
    while (next < today && k < 1200) next = addMonths(s.renewal_date, months * ++k)
    patch.renewal_date = next
    notes.push(`Renewed by itself on ${s.renewal_date}; next renewal ${next}.`)
  }

  if (s.end_date && s.end_date < today) {
    const derived = s.start_date ? monthsBetween(s.start_date, addDays(s.end_date, 1)) : 0
    const term = s.term_months ?? (derived >= 1 && derived <= 120 ? derived : 12)
    const termStart = addDays(s.end_date, 1)
    let k = 1
    let end = addDays(addMonths(termStart, term), -1)
    while (end < today && k < 120) end = addDays(addMonths(termStart, term * ++k), -1)
    patch.end_date = end
    if (s.term_months == null) patch.term_months = term
    notes.push(`The term renewed by itself on ${termStart}; it now runs to ${end} (${term} month${term === 1 ? '' : 's'}).`)
  }

  return notes.length ? { patch, notes } : null
}
