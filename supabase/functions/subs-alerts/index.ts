// subs-alerts — Supabase Edge Function (Deno).
// IT > Subscriptions' emails (migration 0291).
//
// POST { action: 'run', dryRun?, at? }                service role (cron, every 15 minutes)
//   1. Moves dates on that have gone by (schedule.ts rollForward): a renewal that renews by
//      itself moves to the next cycle, a term to the next term, a trial converts, something
//      that doesn't renew becomes expired. Each change is logged on the subscription.
//   2. Sends each subscription's alerts whose moment has come (schedule.ts dueAlerts) to its
//      people, one email per person per run. Each send is claimed in subs_alert_sends first
//      (a unique index), so an alert goes once per date per person even if runs overlap; a
//      failed send is marked ok = false and tried again on the next run, within the grace days.
//   3. On the digest weekday, once the default send time has come, the weekly overview to
//      the people on subs_settings.digest_user_ids.
//   dryRun: what would happen, nothing sent, saved or changed. at: run as if it were then.
// POST { action: 'test', service_id }                 a signed-in person who can open the page
//   Sends this subscription's alert email to the caller only, marked as a test.
// POST { action: 'preview', service_id }              same people; returns { subject, html }
//
// Secrets: RESEND_API_KEY (+ RESEND_FROM).

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { Resend } from 'npm:resend@4'
import {
  addDays, type Alert, alertTimeline, cancelBy, daysBetween, dueAlerts, keyDate, localNow, type Planned, rollForward, shownDate,
} from './schedule.ts'
import { alertEmail, digestEmail, type DigestRow, monthly, shortDay, type Svc } from './email.ts'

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
type Settings = { timezone: string; alerts_enabled: boolean; default_send_time: string; digest_user_ids: string[]; digest_weekday: number }
const DEFAULT_SETTINGS: Settings = { timezone: 'America/Chicago', alerts_enabled: true, default_send_time: '08:00', digest_user_ids: [], digest_weekday: 1 }
type Row = Svc & { account_id: string; alerts: Alert[]; alerts_paused: boolean; watcher_ids: string[]; watcher_emails: string[]; status: string }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function sendEmail(to: string, subject: string, html: string): Promise<{ ok: boolean; error?: string }> {
  const key = Deno.env.get('RESEND_API_KEY')
  if (!key) return { ok: false, error: 'no_key' }
  try {
    const { error } = await new Resend(key).emails.send({
      from: Deno.env.get('RESEND_FROM') ?? 'WashLyfe Operator <notifications@washlyfe.com>',
      to: [to], subject, html,
    })
    return error ? { ok: false, error: (error as Any).message ?? 'send_failed' } : { ok: true }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'send_failed' }
  }
}

const SELECT = '*, category:subs_categories(name)'

async function loadRows(svc: SupabaseClient, filter: (q: Any) => Any): Promise<Row[]> {
  const { data, error } = await filter(svc.from('subs_services').select(SELECT))
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as Any[]
  const locIds = [...new Set(rows.flatMap((r) => r.location_ids ?? []))]
  const { data: locs } = locIds.length ? await svc.from('locations').select('id, name, it_scope').in('id', locIds) : { data: [] }
  // HQ is the account's hidden Corporate location (migration 0293).
  const locName = new Map(((locs ?? []) as Any[]).map((l) => [l.id, l.it_scope === 'corporate' ? 'HQ' : l.name as string]))
  return rows.map((r) => ({
    ...r,
    cost: r.cost == null ? null : Number(r.cost),
    category_name: r.category?.name ?? null,
    site_names: ((r.location_ids ?? []) as string[]).map((id) => locName.get(id)).filter((n): n is string => !!n)
      .sort((a, b) => (a === 'HQ' ? -1 : b === 'HQ' ? 1 : a.localeCompare(b, undefined, { numeric: true }))),
    alerts: Array.isArray(r.alerts) ? r.alerts : [],
    watcher_ids: r.watcher_ids ?? [],
    watcher_emails: r.watcher_emails ?? [],
  }))
}

async function settingsFor(svc: SupabaseClient, accounts: string[]): Promise<Map<string, Settings>> {
  const m = new Map<string, Settings>()
  if (!accounts.length) return m
  const { data } = await svc.from('subs_settings').select('*').in('account_id', accounts)
  for (const s of (data ?? []) as Any[]) {
    m.set(s.account_id, {
      timezone: s.timezone ?? DEFAULT_SETTINGS.timezone,
      alerts_enabled: s.alerts_enabled !== false,
      default_send_time: String(s.default_send_time ?? '08:00').slice(0, 5),
      digest_user_ids: s.digest_user_ids ?? [],
      digest_weekday: s.digest_weekday ?? 1,
    })
  }
  return m
}

type Person = { id: string | null; name: string; email: string }

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin')
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(origin), 'Content-Type': 'application/json' } })
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(origin) })
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const svc = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const auth = req.headers.get('Authorization') ?? ''
  let body: Any = {}
  try { body = await req.json() } catch { /* empty */ }

  try {
    if (body.action === 'run') {
      if (jwtRole(auth) !== 'service_role') return json({ error: 'forbidden' }, 403)
      return json(await run(svc, body))
    }
    if (body.action === 'test' || body.action === 'preview') {
      const { data: u } = await svc.auth.getUser(auth.replace(/^Bearer\s+/i, ''))
      if (!u?.user) return json({ error: 'unauthorized' }, 401)
      const { data: ok } = await svc.rpc('subs_reader_for', { p_user: u.user.id })
      if (!ok) return json({ error: 'forbidden' }, 403)
      const { data: me } = await svc.from('users').select('id, name, email, account_id').eq('id', u.user.id).maybeSingle()
      if (!me?.email) return json({ error: 'forbidden' }, 403)
      const id = String(body.service_id ?? '')
      if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'bad_request', message: 'service_id is required.' }, 400)
      const [row] = await loadRows(svc, (q) => q.eq('id', id).eq('account_id', me.account_id))
      if (!row) return json({ error: 'not_found' }, 404)
      const st = (await settingsFor(svc, [me.account_id])).get(me.account_id) ?? DEFAULT_SETTINGS
      return json(await testOrPreview(svc, row, st, { id: me.id, name: me.name ?? me.email, email: String(me.email).toLowerCase() }, body.action === 'test'))
    }
    return json({ error: 'bad_request' }, 400)
  } catch (e) {
    console.error('[subs-alerts]', e)
    return json({ error: 'failed', message: e instanceof Error ? e.message : String(e) }, 500)
  }
})

// The alert this subscription would send next (or one on its key date), sent to the caller.
async function testOrPreview(svc: SupabaseClient, row: Row, st: Settings, me: Person, send: boolean) {
  const now = localNow(st.timezone)
  const line = alertTimeline(row, row.alerts, now).filter((p) => p.state === 'scheduled' || p.state === 'due')
  let planned: Planned | undefined = line[0]
  if (!planned) {
    const key = keyDate(row, now.date)
    const date = key?.date ?? row.end_date ?? row.renewal_date ?? addDays(now.date, 14)
    planned = { alert: { id: 'test', anchor: key ? 'key' : 'date', days_before: 0, time: st.default_send_time, send_on: date }, anchorDate: date, sendDate: now.date, time: st.default_send_time }
  }
  const mail = alertEmail({ name: me.name, today: now.date, items: [{ svc: row, planned }], test: true })
  if (!send) return { subject: mail.subject, html: mail.html }
  const res = await sendEmail(me.email, mail.subject, mail.html)
  await svc.from('subs_alert_sends').insert({
    account_id: row.account_id, service_id: row.id, kind: 'test', anchor_date: planned.anchorDate, recipient: me.email, ok: res.ok, error: res.error ?? null,
  })
  await svc.from('subs_events').insert({
    account_id: row.account_id, service_id: row.id, actor_id: me.id, actor_name: me.name, kind: 'test_sent',
    text: res.ok ? `Test alert emailed to ${me.name}` : `Test alert to ${me.name} failed: ${res.error}`,
  })
  return { ok: res.ok, to: me.email, error: res.error }
}

async function run(svc: SupabaseClient, body: Any) {
  const dryRun = !!body.dryRun
  const at = typeof body.at === 'string' && !Number.isNaN(Date.parse(body.at)) ? new Date(body.at) : new Date()
  const rows = await loadRows(svc, (q) => q.neq('status', 'expired'))
  const accounts = [...new Set(rows.map((r) => r.account_id))]
  const { data: digestAccounts } = await svc.from('subs_settings').select('account_id').neq('digest_user_ids', '{}')
  for (const d of (digestAccounts ?? []) as Any[]) if (!accounts.includes(d.account_id)) accounts.push(d.account_id)
  const settings = await settingsFor(svc, accounts)
  const report: Any[] = []

  for (const account of accounts) {
    const st = settings.get(account) ?? DEFAULT_SETTINGS
    const now = localNow(st.timezone, at)
    const mine = rows.filter((r) => r.account_id === account)

    // 1. Dates that have gone by.
    for (const r of mine) {
      const roll = rollForward(r, now.date)
      if (!roll) continue
      report.push({ account, service: r.name, roll: roll.notes })
      if (dryRun) { Object.assign(r, roll.patch); continue }
      const { error } = await svc.from('subs_services').update(roll.patch).eq('id', r.id)
      if (error) { report.push({ account, service: r.name, error: error.message }); continue }
      Object.assign(r, roll.patch)
      await svc.from('subs_events').insert({ account_id: account, service_id: r.id, kind: 'auto', text: roll.notes.join(' ') })
    }

    // 2. Alerts.
    const due = st.alerts_enabled
      ? mine.filter((r) => !r.alerts_paused && r.status !== 'expired').flatMap((r) => dueAlerts(r, r.alerts, now).map((p) => ({ svc: r, planned: p })))
      : []
    const people = await peopleFor(svc, account, [...new Set([...due.flatMap((d) => d.svc.watcher_ids), ...st.digest_user_ids])])
    const byEmail = new Map<string, { person: Person; items: { svc: Row; planned: Planned; claim?: string }[] }>()
    for (const d of due) {
      const to: Person[] = [
        ...d.svc.watcher_ids.map((id) => people.get(id)).filter((p): p is Person => !!p),
        ...d.svc.watcher_emails.map((e) => ({ id: null, name: e, email: e.toLowerCase() })),
      ]
      for (const p of to) {
        const entry = byEmail.get(p.email) ?? { person: p, items: [] }
        if (!entry.items.some((it) => it.svc.id === d.svc.id && it.planned.alert.id === d.planned.alert.id)) entry.items.push({ ...d })
        byEmail.set(p.email, entry)
      }
    }

    const sentNames = new Map<string, string[]>()
    for (const { person, items } of byEmail.values()) {
      // Claim each alert for this person; one already claimed went out before.
      const mineToSend: typeof items = []
      for (const it of items) {
        if (dryRun) { mineToSend.push(it); continue }
        const { data, error } = await svc.from('subs_alert_sends').insert({
          account_id: account, service_id: it.svc.id, kind: 'alert', alert_key: it.planned.alert.id,
          anchor_date: it.planned.anchorDate, recipient: person.email,
        }).select('id').single()
        if (error) {
          if (error.code !== '23505') report.push({ account, to: person.email, service: it.svc.name, error: error.message })
          continue
        }
        mineToSend.push({ ...it, claim: data.id })
      }
      if (!mineToSend.length) continue
      const mail = alertEmail({ name: person.name, today: now.date, items: mineToSend })
      if (dryRun) { report.push({ account, to: person.email, subject: mail.subject, alerts: mineToSend.length }); continue }
      const res = await sendEmail(person.email, mail.subject, mail.html)
      report.push({ account, to: person.email, subject: mail.subject, ok: res.ok, error: res.error })
      if (!res.ok) {
        await svc.from('subs_alert_sends').update({ ok: false, error: res.error ?? 'send_failed' }).in('id', mineToSend.map((i) => i.claim!))
      } else {
        for (const it of mineToSend) {
          const k = `${it.svc.id}|${it.planned.alert.id}|${it.planned.anchorDate}`
          sentNames.set(k, [...(sentNames.get(k) ?? []), person.name])
        }
      }
      await sleep(600)
    }
    for (const [k, names] of sentNames) {
      const [serviceId, alertId, anchor] = k.split('|')
      const it = due.find((d) => d.svc.id === serviceId && d.planned.alert.id === alertId)!
      const a = it.planned.alert
      const what = a.anchor === 'date' ? `Reminder for ${shortDay(anchor)}` : `${a.days_before ? `${a.days_before}-day` : 'Day-of'} alert for ${shortDay(anchor)}`
      await svc.from('subs_events').insert({
        account_id: account, service_id: serviceId, kind: 'alert_sent', text: `${what} emailed to ${names.join(', ')}`,
        data: { alert_id: alertId, anchor_date: anchor, to: names },
      })
    }

    // 3. The weekly overview.
    const weekday = new Date(`${now.date}T12:00:00Z`).getUTCDay()
    if (st.alerts_enabled && st.digest_user_ids.length && weekday === st.digest_weekday && now.time >= st.default_send_time) {
      const live = mine.filter((r) => r.status !== 'expired')
      const upcoming: DigestRow[] = live.map((r) => ({ svc: r, key: shownDate(r, now.date) }))
        .filter((x) => x.key && x.key.date >= now.date && daysBetween(now.date, x.key.date) <= 45)
        .map((x) => ({ svc: x.svc, kind: x.key!.kind, date: x.key!.date }))
        .sort((a, b) => a.date.localeCompare(b.date))
      const active = live.filter((r) => r.status === 'active' || r.status === 'trial')
      const monthlyTotal = active.reduce((sum, r) => sum + (monthly(r) ?? 0), 0)
      const attention = live.flatMap((r) => attentionOf(r, now.date).map((text) => ({ svc: r, text })))
      for (const id of st.digest_user_ids) {
        const p = people.get(id)
        if (!p) continue
        const mail = digestEmail({ name: p.name, today: now.date, upcoming, active: active.length, monthlyTotal, attention })
        if (dryRun) { report.push({ account, to: p.email, subject: mail.subject, digest: true }); continue }
        const { data: claim, error } = await svc.from('subs_alert_sends').insert({
          account_id: account, kind: 'digest', anchor_date: now.date, recipient: p.email,
        }).select('id').single()
        if (error) continue
        const res = await sendEmail(p.email, mail.subject, mail.html)
        if (!res.ok) await svc.from('subs_alert_sends').update({ ok: false, error: res.error ?? 'send_failed' }).eq('id', claim.id)
        report.push({ account, to: p.email, subject: mail.subject, digest: true, ok: res.ok, error: res.error })
        await sleep(600)
      }
    }
  }
  return { ok: true, dryRun, at: at.toISOString(), report }
}

// The account's logins with an email, by id.
async function peopleFor(svc: SupabaseClient, account: string, ids: string[]): Promise<Map<string, Person>> {
  const m = new Map<string, Person>()
  if (!ids.length) return m
  const { data } = await svc.from('users').select('id, name, email, account_id').in('id', ids)
  for (const u of (data ?? []) as Any[]) {
    if (u.email && u.account_id === account) m.set(u.id, { id: u.id, name: String(u.name ?? u.email), email: String(u.email).toLowerCase() })
  }
  return m
}

// The weekly overview's "Needs attention" list. The page has the fuller list (logic.ts flagsOf).
function attentionOf(r: Row, today: string): string[] {
  const out: string[] = []
  const cb = cancelBy(r)
  if (cb && cb >= today && daysBetween(today, cb) <= 30) out.push(`last day to cancel is ${shortDay(cb)}`)
  if (r.cost == null && r.billing_cycle !== 'usage') out.push('no cost entered')
  if (!r.end_date && !r.renewal_date && r.billing_cycle !== 'usage') out.push('no renewal or end date')
  if (r.alerts.length && !r.watcher_ids.length && !r.watcher_emails.length) out.push('has alerts but no one to send them to')
  return out
}
