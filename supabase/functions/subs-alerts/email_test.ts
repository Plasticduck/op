import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1'
import { alertEmail, describe, detailRows, digestEmail, type Svc } from './email.ts'
import type { Planned } from './schedule.ts'

const svc = (o: Partial<Svc> = {}): Svc => ({
  id: '11111111-1111-4111-8111-111111111111', name: 'Spot AI cameras', vendor: 'Spot AI', vendor_website: 'https://www.spot.ai', category_name: 'Cameras & Video',
  description: null, plan: 'Enterprise', quantity: 312, unit_label: 'cameras', cost: 54600, payment_method: 'ACH invoice', gl_code: null,
  account_number: 'SPT-88412', contract_number: null, login_url: 'https://dashboard.spot.ai', login_username: 'it@mighty-wash.com', owner_name: 'Kevan Jowers',
  all_sites: true, site_names: [], support_phone: '(650) 555-0142', support_email: 'support@spot.ai', support_url: null, rep_name: null, rep_email: null, rep_phone: null,
  status: 'active', billing_cycle: 'annual', cycle_months: null, start_date: '2024-01-15', end_date: '2027-01-14', renewal_date: '2027-01-15',
  trial_end_date: null, term_months: 36, auto_renew: true, cancel_notice_days: 30, ...o,
})
const planned = (anchorDate: string, o: Partial<Planned['alert']> = {}): Planned => ({
  alert: { id: 'a1', anchor: 'key', days_before: 14, time: '08:00', ...o }, anchorDate, sendDate: anchorDate, time: '08:00',
})

Deno.test('a cancel-by alert says the deadline and what happens after it', () => {
  const d = describe(svc(), planned('2026-12-15'), '2026-12-01')
  assertEquals(d.subject, 'Spot AI cameras: cancel by Dec 15 (in 14 days) or it renews')
  assertStringIncludes(d.headline, 'Last day to cancel: Tue, Dec 15, 2026 (in 14 days)')
  assertStringIncludes(d.headline, 'renews by itself on Thu, Jan 14, 2027 for $54,600.00 a year')
})

Deno.test('an ending service, a trial and a set-date reminder', () => {
  const ends = svc({ name: 'Spectrum fiber, MW12', auto_renew: false, cancel_notice_days: null, end_date: '2027-01-31', billing_cycle: 'monthly', cost: 189.99 })
  assertEquals(describe(ends, planned('2027-01-31'), '2027-01-30').subject, 'Spectrum fiber, MW12: ends Jan 31 (tomorrow)')
  const trial = svc({ status: 'trial', trial_end_date: '2026-12-28', cancel_notice_days: null, end_date: null })
  assertStringIncludes(describe(trial, planned('2026-12-28'), '2026-12-28').headline, 'The trial ends Mon, Dec 28, 2026 (today). Then it bills $54,600.00 a year')
  assertEquals(describe(svc(), planned('2027-03-01', { anchor: 'date', send_on: '2027-03-01' }), '2027-03-01').subject, 'Reminder: Spot AI cameras')
})

Deno.test('the email has the details, escaped, a link and the note', () => {
  const s = svc({ vendor: 'Acme <script>alert(1)</script>', notes: null } as Partial<Svc>)
  const mail = alertEmail({ name: 'Kevan Jowers', today: '2026-12-01', items: [{ svc: s, planned: planned('2026-12-15', { note: 'Ask for the 3-year price' }) }] })
  assert(!mail.html.includes('<script>'), 'vendor text is escaped')
  assertStringIncludes(mail.html, 'Acme &lt;script&gt;')
  assertStringIncludes(mail.html, 'Ask for the 3-year price')
  assertStringIncludes(mail.html, 'https://operator.washlyfe.com/app/subscriptions?s=11111111-1111-4111-8111-111111111111')
  const labels = detailRows(s).map(([k]) => k)
  for (const k of ['Vendor', 'Cost', 'Notice to cancel', 'Term ends', 'Next renewal', 'Sites', 'Account number', 'Paid with', 'Sign in', 'Support']) {
    assert(labels.includes(k), `has ${k}`)
  }
  assert(!labels.includes('Account rep'), 'leaves out what is empty')
})

Deno.test('several alerts for one person become one email; a test says so', () => {
  const two = alertEmail({ name: 'K', today: '2026-12-01', items: [
    { svc: svc(), planned: planned('2026-12-15') },
    { svc: svc({ id: '22222222-2222-4222-8222-222222222222', name: 'DRB support' }), planned: planned('2026-12-20') },
  ] })
  assertEquals(two.subject, 'Subscriptions: 2 alerts for Dec 1')
  const test = alertEmail({ name: 'K', today: '2026-12-01', items: [{ svc: svc(), planned: planned('2026-12-15') }], test: true })
  assert(test.subject.startsWith('[Test] '))
  assertStringIncludes(test.html, 'This is a test')
})

Deno.test('the weekly overview', () => {
  const mail = digestEmail({
    name: 'K', today: '2026-12-14', active: 9, monthlyTotal: 14492,
    upcoming: [{ svc: svc(), kind: 'renews', date: '2027-01-14' }], attention: [{ svc: svc(), text: 'no cost entered' }],
  })
  assertEquals(mail.subject, 'Subscriptions this week: 1 coming up')
  assertStringIncludes(mail.html, '9 active subscriptions, about $14,492.00 a month ($173,904.00 a year)')
  assertStringIncludes(mail.html, 'Renews Jan 14')
  assertStringIncludes(mail.html, 'Needs attention')
})

Deno.test('several plan lines show as one Plans row', () => {
  const rows = detailRows(svc({ extra_lines: [{ plan: 'LPR add-on', quantity: 12, unit_label: 'cameras' }] }))
  const plans = rows.find(([k]) => k === 'Plans')
  assert(plans, 'has Plans')
  assertEquals(plans![1], 'Enterprise · 312 cameras<br>LPR add-on · 12 cameras')
  assert(!rows.some(([k]) => k === 'Plan' || k === 'Quantity'))
})
