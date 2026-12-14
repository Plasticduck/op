// The rules behind the Commissions page, for both point-of-sale systems. Pure, so
// logic_test.ts can check them without FlexWash or SiteWatch.
//
// A commission belongs to one NEW membership: the salesperson on the sale earns it, and
// it becomes payable on the member's first PAID recharge (a later day than the sale).
// Nothing later pays again. Kevan's rules (2026-12-14): a member who had a paid plan
// before doesn't count, special deals pay the same as the plan they're on, MVP pays its
// own rate, and a SiteWatch sale belongs to the register login.
//
// FlexWash (checked against its line items, 2026-12-14):
//   - Sales come from the new-membership orders report, which lists paid sales only. Line
//     items also carry signups whose card was declined, and those aren't sales.
//   - Recharges are paid membershipBilling orders. About half of the line items FlexWash
//     classes as a recharge are declined attempts, so line items can't be used for this.
//   - A sale and its recharge are matched on the vehicle's id. The plate changes on some
//     members, and a recharge can post at a different car wash than the sale.
//   - FlexWash calls a member new when they're new to FlexWash. About 3 in 10 had a paid
//     plan in SiteWatch before their site moved over, so each sale is looked up there too.
//
// SiteWatch:
//   - SALEPASSES STATUS 1 is a new pass, 2 a plan change and 3 a recharge (status list in
//     member-lookup/counts.ts). Only ARM Plans Sold (001004005) counts; website signups
//     sit in another category and have no salesperson.
//   - The register login is the Wash Sales employee on the ticket (EMPROLE 101), as on the
//     MSA Sale Audit. Tickets rung under the kiosk's login belong to nobody.
//   - Each vehicle is its own customer, and its plate is a customer code, "ABC1234-TX".
// SiteWatch's query endpoint caps a result at 1,000 rows and refuses SQL commands in the text.

// deno-lint-ignore no-explicit-any
type Any = any

export type Tier = 'Mighty' | 'Super Shine' | 'Wonder' | 'MVP' | 'Other'
export type Sale = {
  sys: 'flexwash' | 'sitewatch'
  store: number | null
  site: string
  seller: string | null // null = nobody is on the sale (kiosk, system account)
  tier: Tier
  plan: string
  day: string
  first: string | null // first paid recharge
  returning: boolean // had a paid plan before, so no commission
  key?: string | null // FlexWash vehicle, to match recharges
}
export type SwSite = { store: number | null; name: string }

const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s)
const squash = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim()

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(day + 'T00:00:00Z') + n * 86400_000).toISOString().slice(0, 10)
}

export const siteLabel = (store: number) => `Mighty Wash #${store}`

// A seller's name as both systems should show it, so one person's sales add up. Kiosk and
// system accounts aren't people: nobody is paid for those.
export function sellerName(raw: unknown): string | null {
  const n = squash(raw).replace(/ #\d+$/, '')
  if (!n || /\bxpt\b|kiosk|^flexwash admin$/i.test(n)) return null
  return n
}

// The plan's tier by its name, whatever deal it was sold on ("$10 FTM MIGHTY Sld" is a
// Mighty). MVP has its own rate, even when the name also says Mighty.
export function tierOfPlan(plan: unknown): Tier {
  const n = squash(plan).toLowerCase()
  if (/\bmvp\b/.test(n)) return 'MVP'
  if (n.includes('mighty')) return 'Mighty'
  if (n.includes('super')) return 'Super Shine'
  if (n.includes('wonder')) return 'Wonder'
  const group = n.match(/^special group ([msw])$/)?.[1]
  return group ? GROUP[group] : 'Other'
}
const GROUP: Record<string, Tier> = { m: 'Mighty', s: 'Super Shine', w: 'Wonder' }

// ---- FlexWash ---------------------------------------------------------------------

// FlexWash's localizedInsertedAt, "M/D/YYYY h:mm AM".
export function flexDay(s: unknown): string | null {
  const m = String(s ?? '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
  return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : null
}

// The end of the vehicle's id: 48 bits is plenty to tell a few thousand apart, and the
// page sends these back to every recharge call.
const vehicleKey = (v: Any): string | null => (v?.id ? String(v.id).slice(-12) : null)

// What it takes to find a FlexWash member in SiteWatch. Stays on the server.
export type Member = { plate: string; phone: string; name: string }

export function flexMember(order: Any): Member {
  return {
    plate: String(order?.vehicles?.[0]?.licensePlate ?? '').toUpperCase().replace(/[^A-Z0-9]/g, ''),
    phone: lastTen(order?.customer?.phoneNumber),
    name: squash(order?.customer?.name),
  }
}

export function flexSale(order: Any, storeOf: Map<string, number>): Sale | null {
  const day = flexDay(order?.localizedInsertedAt)
  if (!day) return null
  const store = storeOf.get(String(order.carWash?.id ?? '')) ?? null
  const plan = squash(order.package?.name)
  return {
    sys: 'flexwash',
    store,
    site: store ? siteLabel(store) : squash(order.carWash?.name) || 'Unknown site',
    seller: sellerName(order.employee?.name),
    tier: tierOfPlan(plan),
    plan,
    day,
    first: null,
    returning: false,
    key: vehicleKey(order.vehicles?.[0]),
  }
}

// Earliest paid recharge after each sale, filled in a page of orders at a time so no more
// than one page is ever held. Keyed "vehicle|sale day".
export class FirstRecharges {
  private days = new Map<string, string[]>()
  readonly found = new Map<string, string>()
  constructor(vehicles: [string, string][]) {
    for (const [key, saleDay] of vehicles) {
      const list = this.days.get(key)
      if (list) list.push(saleDay)
      else this.days.set(key, [saleDay])
    }
  }
  add(orders: Any[]) {
    for (const o of orders) {
      const day = flexDay(o?.localizedInsertedAt)
      if (!day) continue
      for (const v of o.vehicles ?? []) {
        const key = vehicleKey(v)
        for (const saleDay of (key && this.days.get(key)) || []) {
          if (day <= saleDay) continue
          const k = `${key}|${saleDay}`
          const had = this.found.get(k)
          if (!had || day < had) this.found.set(k, day)
        }
      }
    }
  }
}

// ---- SiteWatch --------------------------------------------------------------------

export const SITELIST_SQL = 'SELECT sl.ID, TRIM(sl.SITENAME) FROM SITELIST sl'

const dayText = (c: string) => `SUBSTRING(CAST(${c} AS CHAR(24)) FROM 1 FOR 10)`

// A paid plan line on a pass event: sold, changed or recharged for more than $0. A pass
// that was only ever free, or declined, doesn't make someone a returning member.
const paidLine = (p: string, i: string) =>
  `JOIN SALEITEMS ${i} ON ${i}.SITE=${p}.SITE AND ${i}.SALEID=${p}.SALEID AND ${i}.SEQ=${p}.ITEMSEQ AND ${i}.AMT>0 AND ${i}.FLAGS>=0`

// One row per new pass sold from `start` through `end`. `half` (0 or 1) keeps every other
// site, for a day too busy for one answer.
export function sitewatchSql(start: string, end: string, half?: 0 | 1): string {
  if (!isDay(start) || !isDay(end)) throw new Error('Bad date.')
  return (
    `SELECT s.SITE, sp.CUSTOMER, SUBSTRING(CAST(s.CREATED AS CHAR(24)) FROM 1 FOR 19) AS RUNG, ${dayText('s.LOGDATE')} AS SOLD, ` +
    `TRIM(it.NAME) AS ITEM, ` +
    `(SELECT MIN(TRIM(e.FIRSTNAME) || ' ' || TRIM(e.LASTNAME)) FROM SALEEMPLOYEES se JOIN EMPLOYEE e ON e.OBJID=se.EMPLOYEE ` +
    `WHERE se.SITE=s.SITE AND se.SALEID=s.OBJID AND se.EMPROLE=101) AS LOGIN, ` +
    `(SELECT MIN(${dayText('s2.LOGDATE')}) FROM SALEPASSES p2 JOIN SALE s2 ON s2.SITE=p2.SITE AND s2.OBJID=p2.SALEID ` +
    `WHERE p2.CUSTOMER=sp.CUSTOMER AND p2.STATUS=3 AND s2.LOGDATE>s.LOGDATE) AS RECHARGED, ` +
    `CASE WHEN EXISTS(SELECT 1 FROM SALEPASSES p3 JOIN SALE s3 ON s3.SITE=p3.SITE AND s3.OBJID=p3.SALEID ${paidLine('p3', 'i3')} ` +
    `WHERE p3.CUSTOMER=sp.CUSTOMER AND p3.STATUS IN (1, 2, 3) AND s3.LOGDATE<s.LOGDATE) THEN 1 ELSE 0 END AS BEFORE ` +
    `FROM SALEPASSES sp JOIN SALE s ON s.SITE=sp.SITE AND s.OBJID=sp.SALEID ` +
    `JOIN SALEITEMS si ON si.SITE=sp.SITE AND si.SALEID=sp.SALEID AND si.SEQ=sp.ITEMSEQ AND si.FLAGS>=0 ` +
    `JOIN ITEM it ON it.OBJID=si.ITEM ` +
    `JOIN ITEMRPTCATEGORY rc ON rc.OBJID=it.REPORTCATEGORY AND rc.BRANCH STARTING WITH '001004005' ` +
    `WHERE s.LOGDATE>='${start}' AND s.LOGDATE<'${addDays(end, 1)}' AND sp.STATUS=1` +
    (half == null ? '' : ` AND MOD(s.SITE, 2)=${half}`)
  )
}

// SiteWatch's own site ids to store numbers ("MightyWash 001" = store 1). HQ and the hub
// keep their name and have no store.
export function parseSites(rows: Any[][]): Map<number, SwSite> {
  const m = new Map<number, SwSite>()
  for (const r of rows ?? []) {
    const id = Number(r?.[0])
    const name = squash(r?.[1])
    if (!id) continue
    const store = Number(name.match(/^mighty\s*wash\s*0*(\d+)/i)?.[1] ?? 0)
    m.set(id, { store: store || null, name })
  }
  return m
}

type Answer = { rows: Any[][]; row_count?: number; truncated?: boolean }
const CAP = 1000

// Every row for a window. A full answer may have lost rows, so it's read again in halves:
// fewer days, then (for one day; the busiest of 2026 had 821 sales) half the sites.
export async function readWindow(run: (sql: string) => Promise<Answer>, start: string, end: string): Promise<Any[][]> {
  const full = (a: Answer) => a.truncated === true || (a.rows?.length ?? 0) >= CAP
  const a = await run(sitewatchSql(start, end))
  if (!full(a)) return a.rows ?? []
  if (start === end) {
    const halves = [await run(sitewatchSql(start, end, 0)), await run(sitewatchSql(start, end, 1))]
    if (halves.some(full)) throw new Error(`Too many SiteWatch sales on ${start} to read.`)
    return halves.flatMap((h) => h.rows ?? [])
  }
  const days = Math.round((Date.parse(end) - Date.parse(start)) / 86400_000)
  const mid = addDays(start, Math.floor(days / 2))
  return [...(await readWindow(run, start, mid)), ...(await readWindow(run, addDays(mid, 1), end))]
}

// Every membership sold, with returning members marked. One customer is one vehicle: a
// pass ended and sold again the same day is one sale, the last one rung.
export function sitewatchSales(rows: Any[][], sites: Map<number, SwSite>): Sale[] {
  const last = new Map<string, Any[]>()
  for (const r of rows) {
    const k = `${r[1]}|${r[3]}`
    const had = last.get(k)
    if (!had || String(r[2]) > String(had[2])) last.set(k, r)
  }
  return [...last.values()].map((r) => {
    const site = sites.get(Number(r[0]))
    return {
      sys: 'sitewatch',
      store: site?.store ?? null,
      site: site?.store ? siteLabel(site.store) : site?.name || `SiteWatch site ${r[0]}`,
      seller: sellerName(r[5]),
      tier: tierOfPlan(r[4]),
      plan: squash(r[4]),
      day: String(r[3]),
      first: r[6] ? String(r[6]) : null,
      returning: Number(r[7]) > 0,
    }
  })
}

// ---- FlexWash members with a paid SiteWatch plan before -----------------------------

const lastTen = (s: unknown) => {
  const d = String(s ?? '').replace(/\D/g, '')
  return d.length >= 10 ? d.slice(-10) : ''
}

// SiteWatch refuses a query with an SQL command anywhere in its text, and a plate could
// spell one. Those plates are never sent: the sale counts as not checked.
const COMMAND = /SET|DROP|ALTER|INSERT|UPDATE|DELETE|CREATE|GRANT|REVOKE|MERGE|EXEC|TRUNC|COMMIT|SELECT|UNION/
export const canCheck = (plate: string) => /^[A-Z0-9]{3,12}$/.test(plate) && !COMMAND.test(plate)

export const PLATES_PER_QUERY = 150

// Who SiteWatch has on these plates, and when each first paid for a plan.
export function historySql(plates: string[]): string {
  if (!plates.length || plates.length > PLATES_PER_QUERY || !plates.every(canCheck)) throw new Error('Bad plates.')
  return (
    `SELECT cc.CODE, (SELECT MIN(${dayText('s.LOGDATE')}) FROM SALEPASSES p JOIN SALE s ON s.SITE=p.SITE AND s.OBJID=p.SALEID ${paidLine('p', 'i')} ` +
    `WHERE p.CUSTOMER=cc.CUSTOMER AND p.STATUS IN (1, 2, 3)) AS FIRSTPAID, c.MAINPHONE, c.FIRSTNAME, c.LASTNAME ` +
    // LEFT keeps Firebird starting from the plate index instead of reading every customer.
    `FROM CUSTOMERCODE cc LEFT JOIN CUSTOMER c ON c.OBJID=cc.CUSTOMER ` +
    `WHERE ${plates.map((p) => `cc.CODE STARTING WITH '${p}-'`).join(' OR ')}`
  )
}

const words = (s: unknown) =>
  squash(s).toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 1 && !['jr', 'sr', 'ii', 'iii', 'iv'].includes(w))

// Plates move between owners, so the same plate alone isn't enough: the phone or a name has
// to match as well. Of 527 plates found, 472 did.
function samePerson(m: Member, r: Any[]): boolean {
  if (m.phone && m.phone === lastTen(r[2])) return true
  const theirs = new Set([...words(r[3]), ...words(r[4])])
  return words(m.name).some((w) => theirs.has(w))
}

// Marks the sales whose member paid for a SiteWatch plan before the day of the sale.
export function markReturning(sales: { sale: Sale; member: Member }[], rows: Any[][]): void {
  const byPlate = new Map<string, Any[][]>()
  for (const r of rows) {
    if (!r[1]) continue
    const plate = String(r[0]).split('-')[0].trim()
    const list = byPlate.get(plate)
    if (list) list.push(r)
    else byPlate.set(plate, [r])
  }
  for (const { sale, member } of sales) {
    if ((byPlate.get(member.plate) ?? []).some((r) => String(r[1]) < sale.day && samePerson(member, r))) sale.returning = true
  }
}
