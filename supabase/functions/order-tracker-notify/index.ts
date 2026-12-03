// order-tracker-notify — Supabase Edge Function (Deno).
// Finance > Order Tracker's emails and bell notifications (migration 0275).
//
// POST { action: 'remind', dryRun?, force?, date?, to? }   service role (cron, 8am Central)
//   Each person's reminders for the day in one email, plus a bell per order: payments
//   coming due or late, ship / delivery / install dates (rules in logic.ts). Mondays the
//   CFO and AP also get an overview of what's owed. What went out is kept in
//   equipment_order_reminders (so nothing goes twice) and in each order's activity log.
//   dryRun: who would get what, nothing sent or saved. date: run as if it were that day.
//   to: send only to these addresses, saving nothing (tests). force: ignore the 8am check.
// POST { action: 'new_order', order_id, dryRun? }          a signed-in person who can open the page
//   Tells the CFO, AP and the people on a newly logged order (not the sender).
//
// The cron fires at 13:00 and 14:00 UTC; only the run at 8am Central sends, so it's
// one send whether it's CST or CDT. Secrets: RESEND_API_KEY (+ RESEND_FROM).

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { Resend } from 'npm:resend@4'
import { collect, hourIn, isMonday, type Item, type Order, orderNumber, overview, type Settings, todayIn, type Why } from './logic.ts'
import { newOrderEmail, reminderEmail } from './email.ts'

const ALLOWED_ORIGINS = new Set<string>([
  'https://operator.washlyfe.com',
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:4173',
])
function corsHeaders(origin: string | null): Record<string, string> {
  const allow = origin && ALLOWED_ORIGINS.has(origin) ? origin : 'https://operator.washlyfe.com'
  return {
    'Access-Control-Allow-Origin': allow,
    Vary: 'Origin',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  }
}

function jwtRole(auth: string): string | null {
  const t = auth.replace(/^Bearer\s+/i, '').split('.')
  if (t.length !== 3) return null
  try { return JSON.parse(atob(t[1].replace(/-/g, '+').replace(/_/g, '/'))).role ?? null } catch { return null }
}

// deno-lint-ignore no-explicit-any
type Any = any
type Person = { id: string; name: string; email: string; account_id: string }

const SELECT = '*, payments:equipment_order_payments(id, kind, label, amount, due_date, paid_date), location:locations(name)'
const toOrder = (r: Any): Order => ({
  ...r,
  location_name: r.location?.name ?? null,
  notify_user_ids: r.notify_user_ids ?? [],
  total: Number(r.total),
  payments: ((r.payments ?? []) as Any[]).map((p) => ({ ...p, amount: Number(p.amount) }))
    .sort((a, b) => String(a.due_date ?? '9999').localeCompare(String(b.due_date ?? '9999'))),
})

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function sendEmail(to: string[], subject: string, html: string): Promise<{ ok: boolean; id?: string; error?: string }> {
  const key = Deno.env.get('RESEND_API_KEY')
  if (!key) return { ok: false, error: 'no_key' }
  try {
    const { data, error } = await new Resend(key).emails.send({
      from: Deno.env.get('RESEND_FROM') ?? 'WashLyfe Operator <notifications@washlyfe.com>',
      to, subject, html,
    })
    return error ? { ok: false, error: (error as Any).message ?? 'send_failed' } : { ok: true, id: (data as Any)?.id }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'send_failed' }
  }
}

async function people(svc: SupabaseClient, ids: string[]): Promise<Map<string, Person>> {
  const m = new Map<string, Person>()
  const list = [...new Set(ids.filter(Boolean))]
  if (!list.length) return m
  const { data } = await svc.from('users').select('id, name, email, account_id').in('id', list)
  for (const u of (data ?? []) as Any[]) {
    if (u.email) m.set(u.id, { id: u.id, name: String(u.name ?? u.email), email: String(u.email).toLowerCase(), account_id: u.account_id })
  }
  return m
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin')
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(origin), 'Content-Type': 'application/json' } })
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(origin) })
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const url = Deno.env.get('SUPABASE_URL')!
  const svc = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const auth = req.headers.get('Authorization') ?? ''
  let body: Any = {}
  try { body = await req.json() } catch { /* empty */ }
  const isService = jwtRole(auth) === 'service_role'

  try {
    if (body.action === 'remind') {
      if (!isService) return json({ error: 'forbidden' }, 403)
      return json(await remind(svc, body))
    }
    if (body.action === 'new_order') {
      let callerId: string | null = null
      if (!isService) {
        const userClient = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } })
        const { data } = await userClient.auth.getUser()
        callerId = data.user?.id ?? null
        if (!callerId) return json({ error: 'unauthorized' }, 401)
        const { data: ok } = await svc.rpc('order_tracker_reader_for', { p_user: callerId })
        if (!ok) return json({ error: 'forbidden' }, 403)
      }
      return json(await newOrder(svc, String(body.order_id ?? ''), callerId, !!body.dryRun))
    }
    return json({ error: 'bad_request' }, 400)
  } catch (e) {
    console.error('[order-tracker-notify]', e)
    return json({ error: 'failed', message: e instanceof Error ? e.message : String(e) }, 500)
  }
})

async function newOrder(svc: SupabaseClient, orderId: string, callerId: string | null, dryRun: boolean) {
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) throw new Error('order_id is required')
  const { data: row } = await svc.from('equipment_orders').select(SELECT).eq('id', orderId).maybeSingle()
  if (!row) throw new Error('order not found')
  const caller = callerId ? (await people(svc, [callerId])).get(callerId) : null
  if (caller && caller.account_id !== row.account_id) throw new Error('order not found')
  const order = toOrder(row)
  const { data: s } = await svc.from('order_tracker_settings').select('cfo_ids, ap_ids').eq('account_id', order.account_id).maybeSingle()
  const ids = [order.ordered_by, ...(s?.cfo_ids ?? []), ...(s?.ap_ids ?? []), ...order.notify_user_ids]
    .filter((id): id is string => !!id && id !== callerId)
  const who = [...(await people(svc, ids)).values()].filter((p) => p.account_id === order.account_id)
  const mail = newOrderEmail({
    order, items: Array.isArray(row.items) ? row.items : [], placedBy: caller?.name ?? order.ordered_by_name ?? 'Someone',
    datePlaced: row.date_placed, freight: Number(row.freight), tax: Number(row.tax),
  })
  if (dryRun) return { dryRun: true, to: who.map((p) => p.email), subject: mail.subject }
  if (!who.length) return { ok: true, to: [] }
  const sent = await sendEmail(who.map((p) => p.email), mail.subject, mail.html)
  await svc.from('notifications').insert(who.map((p) => ({
    user_id: p.id, kind: 'order_tracker',
    payload: { order_id: order.id, number: orderNumber(order.number), text: `New order ${orderNumber(order.number)}: ${order.title}` },
  })))
  await svc.from('equipment_order_events').insert({
    account_id: order.account_id, order_id: order.id, kind: 'emailed',
    text: sent.ok ? 'New order email sent' : `New order email failed: ${sent.error}`,
    data: { to: who.map((p) => p.name), ok: sent.ok },
  })
  return { ok: sent.ok, to: who.map((p) => p.email), error: sent.error }
}

async function remind(svc: SupabaseClient, body: Any) {
  const dryRun = !!body.dryRun
  const testTo: string[] = Array.isArray(body.to) ? body.to.map((x: unknown) => String(x).toLowerCase()).filter((x: string) => x.includes('@')) : []
  if (!dryRun && !body.force && !testTo.length && hourIn() !== 8) return { skipped: 'not_8am_central' }
  const today = typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : todayIn()
  const record = !dryRun && !testTo.length

  const { data: rows, error } = await svc.from('equipment_orders').select(SELECT).not('status', 'in', '(closed,cancelled)')
  if (error) throw new Error(error.message)
  const orders = ((rows ?? []) as Any[]).map(toOrder)
  const accounts = [...new Set(orders.map((o) => o.account_id))]
  const { data: settingsRows } = accounts.length
    ? await svc.from('order_tracker_settings').select('account_id, cfo_ids, ap_ids').in('account_id', accounts)
    : { data: [] }
  const settingsOf = new Map<string, Settings>(((settingsRows ?? []) as Any[]).map((s) => [s.account_id, { cfo_ids: s.cfo_ids ?? [], ap_ids: s.ap_ids ?? [] }]))

  const { data: sentRows } = orders.length
    ? await svc.from('equipment_order_reminders').select('account_id, order_id, ref, due_date, stage')
      .in('account_id', accounts).gte('sent_on', new Date(Date.now() - 400 * 86_400_000).toISOString().slice(0, 10))
    : { data: [] }
  const sentKey = (account: string, order: string | null, ref: string, due: string, stage: string) => `${account}|${order ?? ''}|${ref}|${due}|${stage}`
  const already = new Set(((sentRows ?? []) as Any[]).map((r) => sentKey(r.account_id, r.order_id, r.ref, r.due_date, r.stage)))

  type Plan = { person: Person; items: Item[]; why: Why[]; weekly: ReturnType<typeof overview> | null }
  const results: Any[] = []
  for (const account of accounts) {
    const settings = settingsOf.get(account) ?? { cfo_ids: [], ap_ids: [] }
    const mine = orders.filter((o) => o.account_id === account)
    const due = collect(mine, settings, today).filter((it) => !already.has(sentKey(account, it.order.id, it.ref, it.due_date, it.stage)))
    const weeklyDue = isMonday(today) && !already.has(sentKey(account, null, 'weekly', today, 'weekly'))
    const ov = weeklyDue ? overview(mine, today) : null
    const weekly = ov && ov.open > 0 ? ov : null
    const ids = [...due.flatMap((it) => [...it.recipients.keys()]), ...(weekly ? [...settings.cfo_ids, ...settings.ap_ids] : [])]
    const who = await people(svc, ids)

    const plans = new Map<string, Plan>()
    const planFor = (id: string): Plan | null => {
      const p = who.get(id)
      if (!p || p.account_id !== account) return null
      if (!plans.has(id)) plans.set(id, { person: p, items: [], why: [], weekly: null })
      return plans.get(id)!
    }
    for (const it of due) {
      for (const [id, why] of it.recipients) {
        const plan = planFor(id)
        if (plan) { plan.items.push(it); plan.why.push(why) }
      }
    }
    if (weekly) {
      for (const id of settings.cfo_ids) { const p = planFor(id); if (p) { p.weekly = weekly; p.why.push('cfo') } }
      for (const id of settings.ap_ids) { const p = planFor(id); if (p) { p.weekly = weekly; p.why.push('ap') } }
    }

    const sentTo = new Map<Item, string[]>()
    let weeklySent: string[] = []
    for (const plan of plans.values()) {
      const mail = reminderEmail({ name: plan.person.name, today, items: plan.items, why: plan.why, overview: plan.weekly })
      const entry: Any = { account, to: plan.person.email, subject: mail.subject, items: plan.items.map((i) => i.line), weekly: !!plan.weekly }
      if (dryRun) { results.push(entry); continue }
      const res = await sendEmail(testTo.length ? testTo : [plan.person.email], mail.subject, mail.html)
      results.push({ ...entry, ...res })
      await sleep(600)
      if (!res.ok || !record) continue
      for (const it of plan.items) sentTo.set(it, [...(sentTo.get(it) ?? []), plan.person.name])
      if (plan.weekly) weeklySent = [...weeklySent, plan.person.name]
      const orderIds = [...new Set(plan.items.map((i) => i.order.id))]
      if (orderIds.length) {
        await svc.from('notifications').insert(orderIds.map((oid) => {
          const its = plan.items.filter((i) => i.order.id === oid)
          return {
            user_id: plan.person.id, kind: 'order_tracker',
            payload: { order_id: oid, number: orderNumber(its[0].order.number), text: `${orderNumber(its[0].order.number)}: ${its[0].line}${its.length > 1 ? ` (+${its.length - 1} more)` : ''}` },
          }
        }))
      }
    }

    if (!record) continue
    // Saved only once someone actually got it, so a failed send is tried again.
    for (const [it, names] of sentTo) {
      await svc.from('equipment_order_reminders').insert({
        account_id: account, order_id: it.order.id, ref: it.ref, due_date: it.due_date, stage: it.stage, sent_on: today, recipients: names,
      })
      await svc.from('equipment_order_events').insert({
        account_id: account, order_id: it.order.id, kind: 'reminder', text: it.line,
        data: { ref: it.ref, stage: it.stage, due_date: it.due_date, to: names },
      })
    }
    if (weeklySent.length) {
      await svc.from('equipment_order_reminders').insert({
        account_id: account, order_id: null, ref: 'weekly', due_date: today, stage: 'weekly', sent_on: today, recipients: weeklySent,
      })
    }
  }
  return { ok: true, today, dryRun, test: testTo.length > 0, emails: results }
}
