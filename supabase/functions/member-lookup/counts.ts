// Active membership counts per site from both point-of-sale systems: member-lookup's
// mode 'active_counts', behind Operator AI's active_memberships tool.
//
// Converted sites keep billing their older members in SiteWatch while new members
// join in FlexWash, so one site can have active members in both, and they are
// different people: a site's count is the two added together.
//
// SiteWatch (DRB): there is no current-member list this app reads, so a plan counts
// as active when it was billed in the last monthly cycle: sold (ARM Plans Sold) or
// recharged (ARM Plans Recharged), not voided, from the same date last month through
// yesterday. A monthly plan bills once in that window, so each paid-up plan counts
// once, and one whose card has declined since its last bill drops out. A member who
// changed plans in the window is billed twice and counts twice. Bills that land on a
// SiteWatch site that isn't a store (HQ) are kept apart, so the company total is whole.
// FlexWash: its own count of memberships in active status (frozen ones are apart).
//
// Everything here is pure, so counts_test.ts can check it without either system.

// SiteWatch report-category branches (ITEMRPTCATEGORY.BRANCH); the same ones Recharge
// Timing and the MSA Sale Audit read.
export const BRANCH = { sold: '001004005', recharged: '001004006', terminated: '001004008' } as const

// deno-lint-ignore no-explicit-any
type Any = any

const pad = (n: number) => String(n).padStart(2, '0')

// Today's date in Central time, where every Mighty Wash billing day is counted.
export function centralToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(day + 'T00:00:00Z') + n * 86400_000).toISOString().slice(0, 10)
}

// The same date one month earlier, held to the end of a shorter month (Mar 31 -> Feb 28).
export function monthBefore(day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  const py = m === 1 ? y - 1 : y
  const pm = m === 1 ? 12 : m - 1
  const last = new Date(Date.UTC(py, pm, 0)).getUTCDate()
  return `${py}-${pad(pm)}-${pad(Math.min(d, last))}`
}

// The cycle: from the same date last month through yesterday. `before` is today,
// the first day not counted (today's billing isn't finished).
export function billingWindow(today: string): { start: string; end: string; before: string } {
  return { start: monthBefore(today), end: addDays(today, -1), before: today }
}

const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s)

// Three grouped queries, all well under SiteWatch's 1000-row cap. Lines are read the
// way Recharge Timing reads them (its count matches DRB's General Sales Report).
// The query endpoint refuses any text containing "SET", so none of this may.
export function countsSql(start: string, before: string): { lines: string; members: string; plans: string } {
  if (!isDay(start) || !isDay(before)) throw new Error('Bad billing window.')
  const from =
    'FROM SALEITEMS si ' +
    'JOIN SALE s ON s.SITE=si.SITE AND s.OBJID=si.SALEID ' +
    'JOIN ITEM it ON it.OBJID=si.ITEM ' +
    'JOIN ITEMRPTCATEGORY rc ON rc.OBJID=it.REPORTCATEGORY '
  const when = `s.LOGDATE>='${start}' AND s.LOGDATE<'${before}' AND si.FLAGS>=0`
  const billed = `rc.BRANCH IN ('${BRANCH.sold}','${BRANCH.recharged}')`
  return {
    lines:
      `SELECT s.SITE, rc.BRANCH, COUNT(*) ${from}` +
      `WHERE ${when} AND rc.BRANCH IN ('${BRANCH.sold}','${BRANCH.recharged}','${BRANCH.terminated}') GROUP BY 1, 2`,
    members:
      `SELECT s.SITE, COUNT(DISTINCT cc.CUSTOMER) ${from}` +
      `JOIN CUSTOMERCODE cc ON cc.OBJID=s.CUSTOMERCODE WHERE ${when} AND ${billed} GROUP BY 1`,
    plans: `SELECT s.SITE, TRIM(it.NAME), rc.BRANCH, COUNT(*) ${from}WHERE ${when} AND ${billed} GROUP BY 1, 2, 3`,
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

export type DrbPlan = { plan: string; sold: number; recharged: number }
export type DrbSite = {
  site_id: number
  store: number | null
  name: string
  active_memberships: number // sold + recharged in the window
  members: number // different customers billed
  sold: number
  recharged: number
  terminated: number
  plans: DrbPlan[]
}

const num = (v: unknown) => Math.trunc(Number(v) || 0)

// One row per SiteWatch site that billed or ended a plan in the window.
export function drbBySite(siteMap: Map<number, SwSite>, lineRows: Any[][], memberRows: Any[][], planRows: Any[][] | null): DrbSite[] {
  const out = new Map<number, DrbSite>()
  const at = (id: number): DrbSite => {
    let s = out.get(id)
    if (!s) {
      const info = siteMap.get(id)
      s = { site_id: id, store: info?.store ?? null, name: info?.name ?? `SiteWatch site ${id}`, active_memberships: 0, members: 0, sold: 0, recharged: 0, terminated: 0, plans: [] }
      out.set(id, s)
    }
    return s
  }
  for (const r of lineRows ?? []) {
    const id = num(r?.[0])
    if (!id) continue
    const branch = String(r?.[1] ?? '').trim()
    const n = num(r?.[2])
    const s = at(id)
    if (branch === BRANCH.sold) s.sold += n
    else if (branch === BRANCH.recharged) s.recharged += n
    else if (branch === BRANCH.terminated) s.terminated += n
  }
  for (const r of memberRows ?? []) {
    const id = num(r?.[0])
    if (id) at(id).members = num(r?.[1])
  }
  const plans = new Map<number, Map<string, DrbPlan>>()
  for (const r of planRows ?? []) {
    const id = num(r?.[0])
    const plan = String(r?.[1] ?? '').trim() || 'Unnamed plan'
    const branch = String(r?.[2] ?? '').trim()
    if (!id) continue
    const byName = plans.get(id) ?? new Map<string, DrbPlan>()
    plans.set(id, byName)
    const p = byName.get(plan) ?? { plan, sold: 0, recharged: 0 }
    byName.set(plan, p)
    if (branch === BRANCH.sold) p.sold += num(r?.[3])
    else if (branch === BRANCH.recharged) p.recharged += num(r?.[3])
  }
  for (const s of out.values()) {
    s.active_memberships = s.sold + s.recharged
    s.plans = [...(plans.get(s.site_id)?.values() ?? [])].sort((a, b) => b.sold + b.recharged - (a.sold + a.recharged))
  }
  return [...out.values()].filter((s) => s.active_memberships > 0 || s.terminated > 0)
}

export type FlexCount = { active: number; month_ago: number | null }

// FlexWash get-active-memberships-by-car-wash: one row per car wash asked for, in the
// order asked, with start.count and end.count (end = the day after the range, today).
export function flexByCarWash(resp: Any, asked: string[]): Map<string, FlexCount> {
  const list: Any[] = Array.isArray(resp)
    ? resp
    : (Object.values(resp ?? {}).find((v) => Array.isArray(v)) as Any[] | undefined) ?? []
  const m = new Map<string, FlexCount>()
  list.forEach((row, i) => {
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
        active_memberships: s.drb.active_memberships + rest.active_memberships,
        members: s.drb.members + rest.members,
        sold: s.drb.sold + rest.sold,
        recharged: s.drb.recharged + rest.recharged,
        terminated: s.drb.terminated + rest.terminated,
        plans: [...s.drb.plans, ...rest.plans],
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
    s.total_active = (s.drb?.active_memberships ?? 0) + (s.flexwash?.active ?? 0)
    drb += s.drb?.active_memberships ?? 0
    flex += s.flexwash?.active ?? 0
  }
  for (const o of other) drb += o.active_memberships
  const list = [...sites.values()].sort((a, b) => a.site_number - b.site_number)
  return {
    sites: list,
    other_drb: other,
    totals: {
      drb: p.drb ? drb : null,
      flexwash: p.flex ? flex : null,
      combined: drb + flex,
    },
  }
}
