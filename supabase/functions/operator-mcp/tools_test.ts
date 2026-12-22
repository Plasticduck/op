// deno test --allow-env --no-lock --node-modules-dir=none supabase/functions/operator-mcp/tools_test.ts
import { assert, assertEquals, assertRejects } from 'jsr:@std/assert@1'
import { CONNECT_ACCOUNT } from '../_shared/connect.ts'
import type { DataAccess } from '../ask-operator/site_data.ts'
import { MAX_CHARS, fitRows, toolsFor, type Ctx } from './tools.ts'

// deno-lint-ignore no-explicit-any
type Any = any
const calls: { fn: string; body: Any }[] = []
const client = (rpc: Record<string, Any> = {}, fns: Record<string, Any> = {}, pageAccess: Any = { data: [], error: null }): Any => ({
  rpc: (name: string, args: Any) => {
    calls.push({ fn: `rpc:${name}`, body: args })
    return Promise.resolve(rpc[name] ?? { data: null, error: null })
  },
  functions: {
    invoke: (name: string, o: Any) => {
      calls.push({ fn: name, body: o?.body })
      return Promise.resolve({ data: fns[name] ?? {}, error: null })
    },
  },
  from: () => ({ select: () => ({ eq: () => Promise.resolve(pageAccess), maybeSingle: () => Promise.resolve({ data: { label: 'v9', last_closed_month: '2026-11-01', info: null } }) }) }),
})
const ctx = (over: Partial<DataAccess['profile']> = {}, access: Partial<DataAccess> = {}, email = 'kevan@washlyfe.com', userClient = client()): Ctx => ({
  svc: client(),
  userClient,
  uid: 'u1',
  email,
  access: {
    profile: { account_id: CONNECT_ACCOUNT, role: 'owner', role_category: null, location_ids: null, ...over },
    isManagerPlus: true,
    perfAvailable: true,
    allowedNumbers: null,
    flexAccess: { sites: [{ carWashId: '9', siteNumber: 17, label: 'Mighty Wash #17' }], all: true, noPay: false },
    ...access,
  },
})
const names = async (c: Ctx) => (await toolsFor(c)).map((t) => t.name)

Deno.test('the super admin gets every lookup, each described', async () => {
  const tools = await toolsFor(ctx())
  assertEquals(tools.map((t) => t.name), [
    'operator_guide', 'run_sql', 'get_site_performance', 'query_dashboard', 'hourly_cars', 'isolved_labor', 'isolved_on_the_clock',
    'active_memberships', 'house_accounts', 'document_files', 'read_document', 'staffing_plan', 'flexwash_endpoints', 'flexwash_describe', 'flexwash_call',
  ])
  for (const t of tools) assert(t.title && t.description.length > 30 && t.inputSchema.type === 'object' && /^[a-z_]{1,64}$/.test(t.name), t.name)
})

Deno.test('other logins get what Operator AI would give them', async () => {
  assert(!(await names(ctx({ role: 'manager' }, {}, 'someone@mighty-wash.com'))).includes('staffing_plan'))
  const office = await names(ctx({ role: 'manager', role_category: 'corporate_display' }))
  assert(!office.includes('isolved_labor') && !office.includes('staffing_plan'))
  assertEquals(await names(ctx({ role: 'employee', account_id: 'other' }, { isManagerPlus: false, perfAvailable: false, flexAccess: null })), ['operator_guide', 'run_sql', 'document_files', 'read_document'])
})

Deno.test("the Development page's files: only for its people", async () => {
  const dev = client({ dev_reader: { data: true, error: null } })
  const both = ['development_files', 'read_development_file']
  const has = async (c: Ctx) => (await names(c)).filter((n) => both.includes(n))
  assertEquals(await has(ctx({}, {}, 'kevan@washlyfe.com', dev)), both)
  assert((await (await toolsFor(ctx({}, {}, 'kevan@washlyfe.com', dev)))[0].run({}) as string).includes('development_files'))
  assertEquals(await has(ctx({}, {}, 'someone@mighty-wash.com')), [])
  assertEquals(await has(ctx({}, {}, 'x@x.com', client({ dev_reader: { data: null, error: { message: 'down' } } }))), [])
  assertEquals(await has(ctx({ role: 'manager', role_category: 'corporate_display' }, {}, 'o@x.com', dev)), [])
})

Deno.test('Documents: every login, unless Kevan blocked the page', async () => {
  const has = async (rows: Any, email = 'e@x.com', error: Any = null) => (await names(ctx({ role: 'employee' }, {}, email, client({}, {}, { data: rows, error })))).includes('document_files')
  const mine = (allowed: boolean) => ({ user_id: 'u1', allowed })
  const role = (allowed: boolean) => ({ user_id: null, allowed })
  assertEquals([await has([]), await has([mine(false)]), await has([role(false)]), await has([role(false), mine(true)]), await has([role(true), mine(false)])], [true, false, false, true, false])
  assertEquals([await has(null, 'e@x.com', { message: 'down' }), await has([mine(false)], 'kevan@washlyfe.com')], [false, true])
})

Deno.test('the guide names only the tools this person has', async () => {
  const run = async (c: Ctx) => await (await toolsFor(c))[0].run({}) as string
  const mine = await run(ctx({}, {}, undefined, client({ fpa_can_read: { data: true, error: null } })))
  for (const w of ['Today is', 'locations(', 'staffing_plan', 'flexwash_endpoints', 'FP&A MODEL', 'isolved_labor']) assert(mine.includes(w), w)
  const plain = await run(ctx({ role: 'employee', account_id: 'other' }, { isManagerPlus: false, perfAvailable: false, flexAccess: null }, 'e@x.com'))
  for (const w of ['staffing_plan', 'flexwash', 'FP&A', 'isolved_labor', 'get_site_performance:']) assert(!plain.includes(w), w)
  assert(mine.length < 60_000)
})

Deno.test('run_sql goes through the read-only function and keeps SiteWatch hours out', async () => {
  calls.length = 0
  const c = ctx({}, {}, undefined, client({ operator_ask_sql: { data: [{ n: 1 }], error: null } }))
  const sql = (await toolsFor(c)).find((t) => t.name === 'run_sql')!
  assertEquals(await sql.run({ query: '\n select 1 as n ' }), '[{"n":1}]')
  assertEquals(calls.filter((c) => c.fn !== 'rpc:dev_reader'), [{ fn: 'rpc:operator_ask_sql', body: { query: 'select 1 as n' } }])
  await assertRejects(() => sql.run({}), Error, 'Pass a query')
  const bad = (await toolsFor(ctx({}, {}, undefined, client({ operator_ask_sql: { data: null, error: { message: 'Only SELECT queries are allowed' } } })))).find((t) => t.name === 'run_sql')!
  await assertRejects(() => bad.run({ query: 'delete from users' }), Error, 'Only SELECT')
})

Deno.test('a manager sees only their sites in site performance and hourly cars', async () => {
  const feed = { fetched_at: 'now', report: { sites: { 'MightyWash 005': [{ date: '2026-12-20', cars: 100, sales: 5, hours: 10, labor_cost: 1 }], 'MightyWash 006': [{ date: '2026-12-20', cars: 200, sales: 5, hours: 10, labor_cost: 1 }] } } }
  const c = ctx({ role: 'manager' }, { allowedNumbers: new Set([5]) }, 'm@x.com', client({}, { 'site-performance': feed }))
  const tools = await toolsFor(c)
  const d = JSON.parse(await tools.find((t) => t.name === 'get_site_performance')!.run({}) as string)
  assertEquals(d.sites.map((s: Any) => s.number), [5])
  await assertRejects(() => tools.find((t) => t.name === 'hourly_cars')!.run({ start: '2026-12-01', end: '2026-12-01', sites: ['6'] }), Error, 'None of those sites')
})

Deno.test('long answers stay valid JSON and say what was left out', () => {
  assertEquals(fitRows([{ a: 1 }]), '[{"a":1}]')
  const rows = Array.from({ length: 1000 }, (_, i) => ({ i, t: 'x'.repeat(200) }))
  const text = fitRows(rows)
  assert(text.length <= MAX_CHARS)
  const d = JSON.parse(text)
  assert(d.rows.length > 100 && d.note.includes(`first ${d.rows.length} of 1000`))
})
