// deno test --no-lock supabase/functions/order-tracker-notify/logic_test.ts
import { assert, assertEquals } from 'jsr:@std/assert@1'
import { collect, daysUntil, isMonday, type Order, overview, poLabel, stageFor } from './logic.ts'

const order = (o: Partial<Order> = {}): Order => ({
  id: 'o1', account_id: 'a', number: 1001, title: 'Conveyor', status: 'ordered',
  vendor: 'Sonny', po_number: 'PO-9', location_name: 'MW05',
  ordered_by: 'placer', ordered_by_name: 'Pat', notify_user_ids: [],
  total: 10000, reminders_paused: false,
  expected_ship_date: null, shipped_date: null, expected_delivery_date: null, delivered_date: null,
  install_date: null, installed_date: null, carrier: null, tracking_number: null,
  payments: [], ...o,
})
const settings = { cfo_ids: ['cfo'], ap_ids: ['ap1', 'ap2'] }
const TODAY = '2026-12-03'

Deno.test('stages: a week out, 3 days, the day before, the day of, then every 3 days late', () => {
  const s = [7, 3, 1, 0]
  assertEquals([8, 7, 5, 3, 2, 1, 0].map((d) => stageFor(d, s)), [null, 'd7', 'd7', 'd3', 'd3', 'd1', 'd0'])
  assertEquals([-1, -3, -4, -6, -7].map((d) => stageFor(d, s)), ['late-0', 'late-0', 'late-1', 'late-1', 'late-2'])
  assertEquals(stageFor(2, [0]), null)
})

Deno.test('daysUntil counts calendar days', () => {
  assertEquals(daysUntil('2026-12-05', TODAY), 2)
  assertEquals(daysUntil('2026-11-30', TODAY), -3)
  assertEquals(daysUntil('2027-01-01', '2026-12-31'), 1)
  assert(isMonday('2026-12-07'))
  assert(!isMonday(TODAY))
})

Deno.test('payments go to the placer, the CFO, AP and anyone added', () => {
  const o = order({ notify_user_ids: ['extra', 'ap1'], payments: [{ id: 'p1', kind: 'deposit', label: '50%', amount: 5000, due_date: '2026-12-05', paid_date: null }] })
  const [it] = collect([o], settings, TODAY)
  assertEquals(it.ref, 'payment:p1')
  assertEquals(it.stage, 'd3')
  assertEquals([...it.recipients.entries()], [['placer', 'placed'], ['cfo', 'cfo'], ['ap1', 'ap'], ['ap2', 'ap'], ['extra', 'added']])
  assert(it.line.startsWith('Deposit (50%) of $5,000.00 due Sat, Dec 5 (in 2 days)'), it.line)
})

Deno.test('paid, undated, far-off payments and paused or closed orders get nothing', () => {
  const pays = [
    { id: 'a', kind: 'payment', label: null, amount: 1, due_date: '2026-12-04', paid_date: '2026-12-01' },
    { id: 'b', kind: 'payment', label: null, amount: 1, due_date: null, paid_date: null },
    { id: 'c', kind: 'final', label: null, amount: 1, due_date: '2026-12-20', paid_date: null },
  ]
  assertEquals(collect([order({ payments: pays })], settings, TODAY).length, 0)
  const due = [{ id: 'd', kind: 'payment', label: null, amount: 1, due_date: TODAY, paid_date: null }]
  assertEquals(collect([order({ payments: due, reminders_paused: true })], settings, TODAY).length, 0)
  assertEquals(collect([order({ payments: due, status: 'cancelled' })], settings, TODAY).length, 0)
  assertEquals(collect([order({ payments: due, status: 'closed' })], settings, TODAY).length, 0)
  assertEquals(collect([order({ payments: due, status: 'installed' })], settings, TODAY).length, 1)
})

Deno.test('shipping reminders go to the placer and anyone added, not AP', () => {
  const [it] = collect([order({ expected_ship_date: '2026-12-01', notify_user_ids: ['extra'] })], settings, TODAY)
  assertEquals(it.subject, 'ship')
  assertEquals(it.stage, 'late-0')
  assertEquals([...it.recipients.keys()], ['placer', 'extra'])
  assert(it.line.includes("isn't marked shipped"))
})

Deno.test('with nobody on the order, the CFO hears about shipping', () => {
  const [it] = collect([order({ ordered_by: null, expected_delivery_date: '2026-12-06' })], settings, TODAY)
  assertEquals(it.subject, 'delivery')
  assertEquals(it.stage, 'd3')
  assertEquals([...it.recipients.entries()], [['cfo', 'cfo']])
})

Deno.test('ship, delivery and install stop once marked', () => {
  const o = order({
    status: 'shipped', expected_ship_date: '2026-11-20', shipped_date: '2026-11-21',
    expected_delivery_date: TODAY, delivered_date: null, install_date: TODAY,
  })
  assertEquals(collect([o], settings, TODAY).map((i) => i.subject), ['delivery', 'install'])
  const done = order({ status: 'installed', expected_delivery_date: TODAY, delivered_date: TODAY, install_date: TODAY, installed_date: TODAY })
  assertEquals(collect([done], settings, TODAY).length, 0)
})

Deno.test('PO label: adds "PO" only when the number does not say it', () => {
  assertEquals(['5512', 'PO-5512', 'po5512', 'P.O. 77', 'Polaris 9'].map(poLabel), ['PO 5512', 'PO-5512', 'po5512', 'P.O. 77', 'PO Polaris 9'])
})

Deno.test('overview: open orders, balance owed, due soon and late', () => {
  const a = order({ total: 1000, payments: [
    { id: 'p1', kind: 'deposit', label: null, amount: 400, due_date: '2026-11-01', paid_date: '2026-11-01' },
    { id: 'p2', kind: 'final', label: null, amount: 600, due_date: '2026-12-10', paid_date: null },
  ] })
  const b = order({ id: 'o2', number: 1002, total: 500, payments: [{ id: 'p3', kind: 'payment', label: null, amount: 500, due_date: '2026-12-01', paid_date: null }] })
  const c = order({ id: 'o3', number: 1003, status: 'cancelled', total: 9999 })
  const ov = overview([a, b, c], TODAY)
  assertEquals(ov.open, 2)
  assertEquals(ov.balance, 1100)
  assertEquals(ov.dueSoon.map((x) => x.payment.id), ['p2'])
  assertEquals(ov.late.map((x) => x.payment.id), ['p3'])
})
