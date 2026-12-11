// Active membership counts per site from both point-of-sale systems: member-lookup's
// mode 'active_counts', behind Operator AI's active_memberships tool.
//
// Converted sites keep billing their older members in SiteWatch while new members
// join in FlexWash, so one site can have active members in both, and they are
// different people: a site's count is the two added together.
//
// SiteWatch (DRB): every membership event writes a SALEPASSES row carrying the pass's
// state after it: STATUS, EXPIRES (paid through), PLANTYPE and FIRSTSALESITE (the
// home site, where its recharges bill). A pass is active when its latest row has
// EXPIRES today or later and isn't an end. Status codes, matched against the sale
// line each row comes with and V_ARM_CUSTOMER_STATS (checked 2026-12-11):
//   0 wash redeemed, 1 sold, 3 recharged, 2/30 plan change (new plan in / old plan out),
//   7 cancelling (paid through EXPIRES, won't renew), 21 expired, 27 discontinued,
//   29 terminated, 110 card expiring, 120/140 card declined.
// One pass per customer (each vehicle is its own SiteWatch customer), so a customer
// is a membership. Every paid-up pass has a row in the last two months (none older
// were found), so only that span is read. SiteWatch's database is SQL dialect 1 on
// Firebird 2.5 (no window functions, no DATE type), so each customer's latest row is
// found with MAX over one fixed-width text key.
// FlexWash: its own count of memberships in active status (frozen ones are apart).
//
// Everything here is pure, so counts_test.ts can check it without either system.

// deno-lint-ignore no-explicit-any
type Any = any

export const STATUS = {
  ended: ['0021', '0027', '0029'], // expired, discontinued, terminated
  cancelling: '0007',
  declined: ['0120', '0140'],
} as const
const LOOKBACK_DAYS = 62
const PAST_DUE_DAYS = 31

const pad = (n: number) => String(n).padStart(2, '0')

// Today's date in Central time, where every Mighty Wash billing day is counted.
export function centralToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(day + 'T00:00:00Z') + n * 86400_000).toISOString().slice(0, 10)
}

const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s)

// Each customer's latest SALEPASSES row as one text key, newest sorting highest:
//   1-24 sale time | 25-36 sale id | 37-46 row seq | 47-56 EXPIRES | 57-60 STATUS
//   | 61-72 home site | 73-84 plan type
const KEY =
  "MAX(CAST(s.CREATED AS CHAR(24)) || LPAD(CAST(sp.SALEID AS VARCHAR(12)), 12, '0') || " +
  "LPAD(CAST(COALESCE(sp.SEQ, 0) AS VARCHAR(10)), 10, '0') || " +
  "COALESCE(SUBSTRING(CAST(sp.EXPIRES AS CHAR(24)) FROM 1 FOR 10), '1900-01-01') || " +
  "LPAD(CAST(COALESCE(sp.STATUS, 0) AS VARCHAR(4)), 4, '0') || " +
  "LPAD(CAST(COALESCE(sp.FIRSTSALESITE, sp.SITE) AS VARCHAR(12)), 12, '0') || " +
  "LPAD(CAST(COALESCE(sp.PLANTYPE, 0) AS VARCHAR(12)), 12, '0'))"
const EXP = 'SUBSTRING(x.K FROM 47 FOR 10)'
const ST = 'SUBSTRING(x.K FROM 57 FOR 4)'
const HOME = 'CAST(SUBSTRING(x.K FROM 61 FOR 12) AS INTEGER)'
const PT = 'CAST(SUBSTRING(x.K FROM 73 FOR 12) AS INTEGER)'
const list = (xs: readonly string[]) => xs.map((x) => `'${x}'`).join(', ')

// Two grouped queries (by home site, and by home site and plan for active passes),
// each well under SiteWatch's 1000-row cap, plus the plan names. The query endpoint
// refuses any text containing "SET", and PLAN is a reserved word, so neither appears.
export function countsSql(today: string): { sites: string; plans: string; planNames: string } {
  if (!isDay(today)) throw new Error('Bad date.')
  const since = addDays(today, -LOOKBACK_DAYS)
  const pastDue = addDays(today, -PAST_DUE_DAYS)
  const latest =
    `(SELECT sp.CUSTOMER, ${KEY} AS K FROM SALEPASSES sp JOIN SALE s ON s.SITE = sp.SITE AND s.OBJID = sp.SALEID ` +
    `WHERE s.LOGDATE >= '${since}' GROUP BY sp.CUSTOMER) x`
  const active = `${EXP} >= '${today}' AND ${ST} NOT IN (${list(STATUS.ended)})`
  return {
    sites:
      `SELECT ${HOME} AS HOME, ` +
      `SUM(CASE WHEN ${active} THEN 1 ELSE 0 END) AS ACTIVE, ` +
      `SUM(CASE WHEN ${EXP} >= '${today}' AND ${ST} = '${STATUS.cancelling}' THEN 1 ELSE 0 END) AS CANCELLING, ` +
      `SUM(CASE WHEN ${EXP} >= '${today}' AND ${ST} IN (${list(STATUS.declined)}) THEN 1 ELSE 0 END) AS DECLINED, ` +
      `SUM(CASE WHEN ${EXP} < '${today}' AND ${ST} IN (${list(STATUS.declined)}) THEN 1 ELSE 0 END) AS PASTDUE ` +
      `FROM ${latest} WHERE ${EXP} >= '${pastDue}' GROUP BY 1`,
    plans: `SELECT ${HOME} AS HOME, ${PT} AS PT, COUNT(*) AS N FROM ${latest} WHERE ${active} GROUP BY 1, 2`,
    planNames: 'SELECT p.OBJID, TRIM(p.NAME) FROM PLANTYPE p',
  }
}

export type SwSite = { store: number | null; name: string }

// SITELIST: SiteWatch's own site ids (SALE.SITE) to store numbers ("MightyWash 001" =
// store 1). OLD ("OLD MightyWash 003"), HQ and hub rows keep their name and no store.
export function parseSiteList(rows: Any[][]): Map<number, SwSite> {
  const m = new Map<number, SwSite>()
  for (const r of rows ?? []) {
    const id = Math.trunc(Number(r?.[0]) || 0)
    if (!id) continue
    const name = String(r?.[1] ?? '').trim()
    const mm = name.match(/^mighty\s*wash\s*0*(\d+)/i)
    const store = mm ? parseInt(mm[1], 10) : null
    m.set(id, { store: store && store > 0 ? store : null, name: name || `SiteWatch site ${id}` })
  }
  return m
}

export type DrbPlan = { plan: string; active: number }
export type DrbSite = {
  site_id: number
  store: number | null
  name: string
  active: number // paid up today and not ended (cancelling and declined-today included)
  cancelling: number // cancelled, paid through their expiry, won't renew
  declined_today: number // paid through today, card declined on the renewal
  past_due: number // expired in the last month while the card keeps declining; not active
  plans: DrbPlan[]
}

const num = (v: unknown) => Math.trunc(Number(v) || 0)

// One row per SiteWatch home site with an active or past-due pass.
export function drbBySite(siteMap: Map<number, SwSite>, siteRows: Any[][], planRows: Any[][] | null, planNameRows: Any[][] | null): DrbSite[] {
  const names = new Map<number, string>()
  for (const r of planNameRows ?? []) names.set(num(r?.[0]), String(r?.[1] ?? '').trim())
  const out = new Map<number, DrbSite>()
  for (const r of siteRows ?? []) {
    const id = num(r?.[0])
    if (!id) continue
    const info = siteMap.get(id)
    out.set(id, {
      site_id: id,
      store: info?.store ?? null,
      name: info?.name ?? `SiteWatch site ${id}`,
      active: num(r?.[1]),
      cancelling: num(r?.[2]),
      declined_today: num(r?.[3]),
      past_due: num(r?.[4]),
      plans: [],
    })
  }
  for (const r of planRows ?? []) {
    const s = out.get(num(r?.[0]))
    if (!s) continue
    const pt = num(r?.[1])
    s.plans.push({ plan: names.get(pt) || `Plan ${pt}`, active: num(r?.[2]) })
  }
  for (const s of out.values()) s.plans.sort((a, b) => b.active - a.active)
  return [...out.values()].filter((s) => s.active > 0 || s.past_due > 0)
}

export type FlexCount = { active: number; month_ago: number | null }

// FlexWash get-active-memberships-by-car-wash: one row per car wash asked for, in the
// order asked, with start.count and end.count (end = the day after the range, today).
export function flexByCarWash(resp: Any, asked: string[]): Map<string, FlexCount> {
  const rows: Any[] = Array.isArray(resp)
    ? resp
    : (Object.values(resp ?? {}).find((v) => Array.isArray(v)) as Any[] | undefined) ?? []
  const m = new Map<string, FlexCount>()
  rows.forEach((row, i) => {
    const id = String(row?.carWashId ?? row?.carWash?.id ?? asked[i] ?? '').trim()
    if (!id) return
    const end = row?.end?.count ?? row?.endCount ?? row?.count
    const start = row?.start?.count ?? row?.startCount
    if (end == null) return
    m.set(id, { active: num(end), month_ago: start == null ? null : num(start) })
  })
  return m
}

export type SiteCount = {
  site_number: number
  site: string
  total_active: number
  drb: Omit<DrbSite, 'site_id' | 'store' | 'name'> | null
  flexwash: (FlexCount & { car_wash_id: string }) | null
}

// The two systems side by side per store, keeping only the stores this person may see
// (allowed null = every store). SiteWatch sites that aren't a store come back apart.
export function mergeCounts(p: {
  labels: Map<number, string>
  drb: DrbSite[] | null
  flex: Map<string, FlexCount> | null
  flexSites: { site_number: number; car_wash_id: string }[]
  allowed: Set<number> | null
}): { sites: SiteCount[]; other_drb: DrbSite[]; totals: { drb: number | null; flexwash: number | null; combined: number } } {
  const ok = (n: number) => p.allowed == null || p.allowed.has(n)
  const sites = new Map<number, SiteCount>()
  const at = (n: number): SiteCount => {
    let s = sites.get(n)
    if (!s) {
      s = { site_number: n, site: p.labels.get(n) ?? `MW${pad(n)}`, total_active: 0, drb: null, flexwash: null }
      sites.set(n, s)
    }
    return s
  }
  const other: DrbSite[] = []
  for (const d of p.drb ?? []) {
    if (d.store == null) {
      if (p.allowed == null) other.push(d)
      continue
    }
    if (!ok(d.store)) continue
    const { site_id: _id, store: _store, name: _name, ...rest } = d
    const s = at(d.store)
    // Two SiteWatch ids for one store (an old and a new install) add together.
    s.drb = s.drb
      ? {
        active: s.drb.active + rest.active,
        cancelling: s.drb.cancelling + rest.cancelling,
        declined_today: s.drb.declined_today + rest.declined_today,
        past_due: s.drb.past_due + rest.past_due,
        plans: [...s.drb.plans, ...rest.plans].sort((a, b) => b.active - a.active),
      }
      : rest
  }
  for (const f of p.flexSites) {
    if (!ok(f.site_number)) continue
    const c = p.flex?.get(String(f.car_wash_id))
    if (!c) continue
    const s = at(f.site_number)
    s.flexwash = { car_wash_id: String(f.car_wash_id), ...c }
  }
  let drb = 0
  let flex = 0
  for (const s of sites.values()) {
    s.total_active = (s.drb?.active ?? 0) + (s.flexwash?.active ?? 0)
    drb += s.drb?.active ?? 0
    flex += s.flexwash?.active ?? 0
  }
  for (const o of other) drb += o.active
  return {
    sites: [...sites.values()].sort((a, b) => a.site_number - b.site_number),
    other_drb: other,
    totals: {
      drb: p.drb ? drb : null,
      flexwash: p.flex ? flex : null,
      combined: drb + flex,
    },
  }
}
