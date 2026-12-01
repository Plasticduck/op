// deno test --no-lock supabase/functions/ask-operator/house_accounts_test.ts
import { assert, assertEquals, assertRejects } from 'jsr:@std/assert@1'
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { houseAccounts } from './house_accounts.ts'

// A stand-in client: records each body sent to drb-house-accounts and answers it.
function fakeClient(answer: (body: Record<string, unknown>) => { data?: unknown; error?: unknown }) {
  const sent: Record<string, unknown>[] = []
  const client = {
    functions: {
      invoke: (_fn: string, opts: { body: Record<string, unknown> }) => {
        sent.push(opts.body)
        return Promise.resolve({ data: null, error: null, ...answer(opts.body) })
      },
    },
  } as unknown as SupabaseClient
  return { client, sent }
}

const vehicle = (plate: string, visits = 2) => ({
  plate, vin: 'VIN' + plate, year: '2025', make: 'Chevrolet Trucks', model: 'Silverado 2500 HD Pickup',
  account: 'DEVON #ARI', visits, spent: 300, firstVisit: '2026-01-02', lastVisit: '2026-11-11',
  services: [{ name: 'Synth Oil Change P', count: 2 }, { name: 'Disposal Fee', count: 2 }],
  visitList: Array.from({ length: visits }, (_, i) => ({ date: `2026-0${i + 1}-01`, spent: 150, services: ['Synth Oil Change P', 'Disposal Fee'] })),
})

Deno.test('vehicles: needs a search', async () => {
  const { client, sent } = fakeClient(() => ({ data: {} }))
  await assertRejects(() => houseAccounts({ mode: 'vehicles', start: '2025-12-01', end: '2026-11-30', search: ' ' }, client), Error, 'needs search')
  assertEquals(sent.length, 0)
})

Deno.test('vehicles: asks for the vehicles action and trims each row', async () => {
  const { client, sent } = fakeClient(() => ({
    data: { ok: true, range: { start: '2025-12-01', end: '2026-11-30' }, search: 'devon', summary: { vehicles: 1, visits: 2, spent: 300 }, vehicles: [vehicle('726XNA-NM')], truncated: false, note: 'n' },
  }))
  const r = await houseAccounts({ mode: 'vehicles', start: '2025-12-01', end: '2026-11-30', search: 'devon' }, client)
  assertEquals(sent[0], { action: 'vehicles', start: '2025-12-01', end: '2026-11-30', search: 'devon', visits: false })
  const out = JSON.parse(r.text)
  assertEquals(r.rows, 1)
  assertEquals(out.vehicles[0].vehicle, 'Chevrolet Trucks Silverado 2500 HD Pickup')
  assertEquals(out.vehicles[0].services, 'Synth Oil Change P x2, Disposal Fee x2')
  assertEquals(out.vehicles[0].first_visit, '2026-01-02')
  assert(!('truncated' in out))
})

Deno.test('vehicles: earlier plates for the same VIN are listed', async () => {
  const v = { ...vehicle('XLD6993-TX'), otherPlates: ['26373-NM', 'YAM5D0V1-OK'] }
  const { client } = fakeClient(() => ({ data: { ok: true, summary: {}, vehicles: [v, vehicle('726XNA-NM')] } }))
  const out = JSON.parse((await houseAccounts({ mode: 'vehicles', start: '2025-12-01', end: '2026-11-30', search: 'devon' }, client)).text)
  assertEquals(out.vehicles[0].other_plates, '26373-NM, YAM5D0V1-OK')
  assert(!('other_plates' in out.vehicles[1]))
})

Deno.test('vehicles: visit lists stop once the answer gets long, and say so', async () => {
  const many = Array.from({ length: 400 }, (_, i) => vehicle(`P${i}`, 8))
  const { client } = fakeClient(() => ({ data: { ok: true, summary: {}, vehicles: many } }))
  const r = await houseAccounts({ mode: 'vehicles', start: '2025-12-01', end: '2026-11-30', search: 'devon', visits: true }, client)
  const out = JSON.parse(r.text)
  assertEquals(out.vehicles.length, 400)
  assert('visit_list' in out.vehicles[0])
  assert(!('visit_list' in out.vehicles[399]))
  assert(String(out.visit_lists_omitted).includes('narrower search'))
})

Deno.test('accounts: a search narrows the list and totals the matches', async () => {
  const acct = (name: string, revenue: number, priorRevenue: number, visits: number) =>
    ({ name, company: name.split(' ')[0], companyKey: name.split(' ')[0].toUpperCase(), revenue, priorRevenue, visits, priorVisits: 1, avgTicket: 10, lastVisit: '2026-11-01', pctChange: null, isNew: false, isLapsed: false })
  const { client, sent } = fakeClient(() => ({
    data: { ok: true, range: {}, priorRange: {}, summary: { totalRevenue: 1 }, accounts: [acct('DEVON #ARI', 100, 50, 3), acct('ACME CO', 900, 0, 9), acct('devon energy', 20, 0, 1)], note: 'Revenue note.' },
  }))
  const r = await houseAccounts({ mode: 'accounts', start: '2025-12-01', end: '2026-11-30', search: 'Devon' }, client)
  assertEquals(sent[0], { start: '2025-12-01', end: '2026-11-30' })
  const out = JSON.parse(r.text)
  assertEquals(out.accounts.map((a: { account: string }) => a.account), ['DEVON #ARI', 'devon energy'])
  assertEquals(out.matched, { accounts: 2, prior_accounts: 1, revenue: 120, prior_revenue: 50, tickets: 4, prior_tickets: 2 })
  assert(out.note.includes('voided'))
})

Deno.test('accounts: without a search, companies are rolled up', async () => {
  const acct = (name: string, key: string, revenue: number) =>
    ({ name, company: key, companyKey: key, revenue, priorRevenue: 0, visits: 1, priorVisits: 0, avgTicket: revenue, lastVisit: null, pctChange: null, isNew: true, isLapsed: false })
  const { client } = fakeClient(() => ({ data: { ok: true, summary: {}, accounts: [acct('DEVON #ARI', 'DEVON', 100), acct('DEVON ARI', 'DEVON', 50), acct('ACME', 'ACME', 120)] } }))
  const out = JSON.parse((await houseAccounts({ mode: 'accounts', start: '2026-01-01', end: '2026-01-31' }, client)).text)
  assertEquals(out.top_companies[0], { company: 'DEVON', accounts: 2, revenue: 150, prior_revenue: 0 })
})

Deno.test("errors carry the function's own message", async () => {
  const context = new Response(JSON.stringify({ error: 'bad_request', message: 'Pick a range of two years or less.' }), { status: 400 })
  const { client } = fakeClient(() => ({ error: { message: 'Edge Function returned a non-2xx status code', context } }))
  await assertRejects(() => houseAccounts({ mode: 'vehicles', start: '2020-01-01', end: '2026-11-30', search: 'devon' }, client), Error, 'two years or less')
})
