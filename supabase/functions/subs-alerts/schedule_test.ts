import { assertEquals } from 'jsr:@std/assert@1'
import {
  addMonths, type Alert, alertTimeline, cancelBy, dueAlerts, keyDate, localNow, monthsBetween, rollForward, type ServiceDates, shownDate,
} from './schedule.ts'

const base: ServiceDates = {
  status: 'active', billing_cycle: 'annual', cycle_months: null, start_date: null, end_date: null,
  renewal_date: null, trial_end_date: null, term_months: null, auto_renew: true, cancel_notice_days: null,
}
const svc = (o: Partial<ServiceDates>): ServiceDates => ({ ...base, ...o })
const alert = (o: Partial<Alert>): Alert => ({ id: 'alert-1', anchor: 'key', days_before: 0, time: '08:00', ...o })

Deno.test('the app keeps an identical copy of this file', async () => {
  const here = await Deno.readTextFile(new URL('./schedule.ts', import.meta.url))
  const app = await Deno.readTextFile(new URL('../../../src/features/it/subscriptions/schedule.ts', import.meta.url))
  assertEquals(app, here, 'copy supabase/functions/subs-alerts/schedule.ts to src/features/it/subscriptions/schedule.ts')
})

Deno.test('months keep to the end of a shorter month', () => {
  assertEquals(addMonths('2026-01-31', 1), '2026-02-28')
  assertEquals(addMonths('2028-01-31', 1), '2028-02-29')
  assertEquals(addMonths('2026-11-15', 3), '2027-02-15')
  assertEquals(monthsBetween('2025-01-01', '2026-01-01'), 12)
  assertEquals(monthsBetween('2025-03-15', '2028-03-15'), 36)
})

Deno.test('time now in the account time zone', () => {
  // 14:05 UTC in December is 8:05 in Chicago (CST) and 7:05 in Denver.
  assertEquals(localNow('America/Chicago', new Date('2026-12-16T14:05:00Z')), { date: '2026-12-16', time: '08:05' })
  assertEquals(localNow('America/Denver', new Date('2026-12-16T14:05:00Z')), { date: '2026-12-16', time: '07:05' })
  // Just after midnight UTC is still the day before in Chicago.
  assertEquals(localNow('America/Chicago', new Date('2026-07-01T03:00:00Z')).date, '2026-06-30')
})

Deno.test('cancel-by counts back from the term end, else the renewal', () => {
  assertEquals(cancelBy(svc({ end_date: '2027-03-31', renewal_date: '2027-01-01', cancel_notice_days: 30 })), '2027-03-01')
  assertEquals(cancelBy(svc({ renewal_date: '2027-01-15', cancel_notice_days: 60 })), '2026-11-16')
  assertEquals(cancelBy(svc({ renewal_date: '2027-01-15', cancel_notice_days: 60, auto_renew: false })), null)
  assertEquals(cancelBy(svc({ renewal_date: '2027-01-15', cancel_notice_days: 0 })), null)
})

Deno.test('the key date', () => {
  const today = '2026-12-16'
  assertEquals(keyDate(svc({ status: 'trial', trial_end_date: '2027-01-05', renewal_date: '2027-01-05' }), today), { kind: 'trial_end', date: '2027-01-05' })
  assertEquals(keyDate(svc({ renewal_date: '2027-06-01', cancel_notice_days: 30 }), today), { kind: 'cancel_by', date: '2027-05-02' })
  assertEquals(keyDate(svc({ auto_renew: false, end_date: '2027-02-28' }), today), { kind: 'ends', date: '2027-02-28' })
  assertEquals(keyDate(svc({ auto_renew: false, renewal_date: '2027-02-01', billing_cycle: 'monthly' }), today), { kind: 'ends', date: '2027-02-01' })
  assertEquals(keyDate(svc({ renewal_date: '2027-06-01' }), today), { kind: 'renews', date: '2027-06-01' })
  assertEquals(keyDate(svc({ billing_cycle: 'monthly', renewal_date: '2027-01-01', end_date: '2028-12-31' }), today), { kind: 'renews', date: '2028-12-31' })
  // A monthly service that just keeps going has nothing to act on.
  assertEquals(keyDate(svc({ billing_cycle: 'monthly', renewal_date: '2027-01-01' }), today), null)
  assertEquals(keyDate(svc({ billing_cycle: 'quarterly', renewal_date: '2027-01-01' }), today), null)
  assertEquals(keyDate(svc({ status: 'cancelled', end_date: '2027-01-31', cancel_notice_days: 30 }), today), { kind: 'ends', date: '2027-01-31' })
  assertEquals(keyDate(svc({ status: 'expired', end_date: '2027-01-31' }), today), null)
})

Deno.test('after the last day to cancel, people see the renewal', () => {
  const s = svc({ end_date: '2027-01-14', renewal_date: '2027-01-15', cancel_notice_days: 30 }) // cancel by 2026-12-15
  assertEquals(shownDate(s, '2026-12-10'), { kind: 'cancel_by', date: '2026-12-15' })
  assertEquals(shownDate(s, '2026-12-16'), { kind: 'renews', date: '2027-01-14', tooLate: true })
  assertEquals(keyDate(s, '2026-12-16'), { kind: 'cancel_by', date: '2026-12-15' }) // alerts still count from the deadline
  assertEquals(dueAlerts(s, [alert({ days_before: 30 })], { date: '2026-12-16', time: '09:00' }).length, 0)
})

Deno.test('an alert goes at its time, within the grace days, before its date', () => {
  const s = svc({ auto_renew: false, end_date: '2027-01-15' })
  const a = [alert({ days_before: 14, time: '08:30' })] // 2027-01-01 08:30
  assertEquals(dueAlerts(s, a, { date: '2027-01-01', time: '08:15' }).length, 0)
  const due = dueAlerts(s, a, { date: '2027-01-01', time: '08:30' })
  assertEquals(due.map((d) => [d.anchorDate, d.sendDate]), [['2027-01-15', '2027-01-01']])
  assertEquals(dueAlerts(s, a, { date: '2027-01-03', time: '07:00' }).length, 1) // missed: still sent 2 days on
  assertEquals(dueAlerts(s, a, { date: '2027-01-04', time: '07:00' }).length, 0) // too stale
  assertEquals(dueAlerts(s, [alert({ days_before: 0 })], { date: '2027-01-16', time: '09:00' }).length, 0) // the date has gone by
  assertEquals(dueAlerts(s, [alert({ days_before: 14, enabled: false })], { date: '2027-01-01', time: '09:00' }).length, 0)
  assertEquals(dueAlerts({ ...s, status: 'expired' }, a, { date: '2027-01-01', time: '09:00' }).length, 0)
})

Deno.test('a subscription added late gets only the alerts still ahead', () => {
  const s = svc({ auto_renew: false, end_date: '2026-12-26' }) // 10 days out
  const a = [30, 14, 7, 1].map((d) => alert({ id: `alert-${d}`, days_before: d }))
  assertEquals(dueAlerts(s, a, { date: '2026-12-16', time: '08:00' }).length, 0) // 30 and 14 were 20 and 4 days ago
  assertEquals(dueAlerts(s, a, { date: '2026-12-19', time: '08:00' }).map((d) => d.alert.id), ['alert-7'])
  const line = alertTimeline(s, a, { date: '2026-12-16', time: '08:00' })
  assertEquals(line.map((l) => [l.alert.id, l.state]), [['alert-30', 'skipped'], ['alert-14', 'skipped'], ['alert-7', 'scheduled'], ['alert-1', 'scheduled']])
})

Deno.test('a set-date alert', () => {
  const s = svc({})
  const a = [alert({ anchor: 'date', send_on: '2027-03-01', time: '09:00', note: 'Ask for the multi-site price' })]
  assertEquals(dueAlerts(s, a, { date: '2027-03-01', time: '08:59' }).length, 0)
  assertEquals(dueAlerts(s, a, { date: '2027-03-01', time: '09:00' })[0].anchorDate, '2027-03-01')
  assertEquals(dueAlerts(s, a, { date: '2027-03-02', time: '06:00' }).length, 1)
  assertEquals(dueAlerts(s, a, { date: '2027-03-05', time: '06:00' }).length, 0)
})

Deno.test('renewals move on by whole cycles from the first date', () => {
  const r = rollForward(svc({ billing_cycle: 'monthly', renewal_date: '2026-08-31' }), '2026-12-16')
  assertEquals(r?.patch, { renewal_date: '2026-12-31' })
  const q = rollForward(svc({ billing_cycle: 'quarterly', renewal_date: '2026-12-15' }), '2026-12-16')
  assertEquals(q?.patch, { renewal_date: '2027-03-15' })
  assertEquals(rollForward(svc({ renewal_date: '2026-12-16' }), '2026-12-16'), null) // due today: not past yet
  assertEquals(rollForward(svc({ billing_cycle: 'one_time', renewal_date: '2026-01-01' }), '2026-12-16'), null)
})

Deno.test('a term that renews by itself moves on by the term', () => {
  const r = rollForward(svc({ start_date: '2025-01-01', end_date: '2025-12-31' }), '2026-01-05')
  assertEquals(r?.patch, { end_date: '2026-12-31', term_months: 12 })
  const three = rollForward(svc({ start_date: '2023-07-01', end_date: '2026-06-30', billing_cycle: 'monthly' }), '2026-12-16')
  assertEquals(three?.patch, { end_date: '2029-06-30', term_months: 36 })
  const set = rollForward(svc({ end_date: '2026-11-30', term_months: 24 }), '2026-12-16')
  assertEquals(set?.patch, { end_date: '2028-11-30' })
})

Deno.test('things end, trials convert, pending starts', () => {
  assertEquals(rollForward(svc({ auto_renew: false, end_date: '2026-12-01' }), '2026-12-16')?.patch, { status: 'expired' })
  assertEquals(rollForward(svc({ auto_renew: false, end_date: '2026-12-31' }), '2026-12-16'), null)
  assertEquals(rollForward(svc({ status: 'cancelled', end_date: '2026-12-01' }), '2026-12-16')?.patch, { status: 'expired' })
  assertEquals(rollForward(svc({ status: 'cancelled', end_date: '2026-12-31' }), '2026-12-16'), null)
  assertEquals(rollForward(svc({ status: 'trial', trial_end_date: '2026-12-10', auto_renew: true }), '2026-12-16')?.patch, { status: 'active' })
  assertEquals(rollForward(svc({ status: 'trial', trial_end_date: '2026-12-10', auto_renew: false }), '2026-12-16')?.patch, { status: 'expired' })
  assertEquals(rollForward(svc({ status: 'pending', start_date: '2026-12-15' }), '2026-12-16')?.patch, { status: 'active' })
  assertEquals(rollForward(svc({ status: 'expired', auto_renew: false, end_date: '2020-01-01' }), '2026-12-16'), null)
})
