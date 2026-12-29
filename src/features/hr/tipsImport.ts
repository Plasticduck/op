import type { FlexSite } from '@/lib/queries/flexwashSales'
import type { TipReportEmployee } from '@/lib/queries/isolved'

// Tips Import: FlexWash's tips per site per day, from its accounting report (tipAmount, in cents),
// shared out over iSolved's employees to give the same report as FlexWash's own Tip Pool export.
// FlexWash's API doesn't have that report, and its people often have no payroll ID, so every
// employee line comes from iSolved.

export type TipDay = { date: string; cents: number | null } // null = FlexWash didn't give this day
export type SiteTips = { site: FlexSite; days: TipDay[]; cents: number; missing: string[] }
export type FetchAccounting = (carWashIds: string[], start: string, end: string) => Promise<unknown>

type Accounting = {
  accounting?: { carWash: { id: string }; payoutGroups?: { dates?: { date: string; accounting?: { tipAmount?: number } }[] }[] }[]
}

const DAY = 86_400_000
const at = (d: string) => Date.parse(`${d}T00:00:00Z`)
const iso = (t: number) => new Date(t).toISOString().slice(0, 10)
const range = (from: string, to: string) => {
  const out: string[] = []
  for (let t = at(from); t <= at(to); t += DAY) out.push(iso(t))
  return out
}

export const siteCode = (n: number) => `MW${String(n).padStart(2, '0')}`

// FlexWash fails now and then on a long range over many sites, so ask for a few sites and at most
// a month at a time. A piece that fails is asked again one site at a time. FlexWash also refuses
// any range holding a day with two card payouts ("Multiple Adyen payouts found for car wash 05 on
// date 2026-10-28"), so that day is stepped around. A day that can't be had stays null, never $0.
// Days before a site moved to FlexWash are left out.
export async function loadTips(sites: FlexSite[], start: string, end: string, fetch: FetchAccounting): Promise<SiteTips[]> {
  const months: [string, string][] = []
  for (let t = at(start); t <= at(end); t += 31 * DAY) months.push([iso(t), iso(Math.min(at(end), t + 30 * DAY))])
  const pieces: { ids: string[]; from: string; to: string }[] = []
  for (const [from, to] of months) {
    const on = sites.filter((s) => !s.start_date || s.start_date <= to).map((s) => s.car_wash_id)
    for (let i = 0; i < on.length; i += 4) pieces.push({ ids: on.slice(i, i + 4), from, to })
  }

  const got = new Map(sites.map((s) => [s.car_wash_id, new Map<string, number>()]))
  const read = async (ids: string[], from: string, to: string) => {
    const data = (await fetch(ids, from, to)) as Accounting | null
    for (const x of data?.accounting ?? []) {
      const days = got.get(String(x.carWash.id))
      for (const p of days ? x.payoutGroups ?? [] : []) {
        for (const d of p.dates ?? []) {
          const date = String(d.date).slice(0, 10)
          if (date >= from && date <= to) days!.set(date, (days!.get(date) ?? 0) + (Number(d.accounting?.tipAmount) || 0))
        }
      }
    }
  }
  const readOne = async (id: string, from: string, to: string): Promise<void> => {
    if (from > to) return
    try {
      await read([id], from, to)
    } catch (e) {
      const bad = /payouts.*(\d{4}-\d\d-\d\d)/i.exec(e instanceof Error ? e.message : '')?.[1]
      if (!bad || bad < from || bad > to) return
      await readOne(id, from, iso(at(bad) - DAY))
      await readOne(id, iso(at(bad) + DAY), to)
    }
  }
  let next = 0
  await Promise.all(Array.from({ length: Math.min(4, pieces.length) }, async () => {
    while (next < pieces.length) {
      const { ids, from, to } = pieces[next++]
      try {
        await read(ids, from, to)
      } catch {
        for (const id of ids) await readOne(id, from, to)
      }
    }
  }))

  return sites.map((site) => {
    const have = got.get(site.car_wash_id)!
    const first = site.start_date && site.start_date > start ? site.start_date : start
    const days = range(first, end).map((date) => ({ date, cents: have.get(date) ?? null }))
    return {
      site, days,
      cents: days.reduce((a, d) => a + (d.cents ?? 0), 0),
      missing: days.filter((d) => d.cents == null).map((d) => d.date),
    }
  })
}

// One line per site per day; a day FlexWash didn't give says so instead of 0.
export function tipsCsv(rows: SiteTips[]): string {
  const lines = rows.flatMap((r) => r.days.map((d) => `${siteCode(r.site.site_number)},${d.date},${d.cents == null ? 'Not available' : (d.cents / 100).toFixed(2)}`))
  return ['Site,Date,Tips', ...lines].join('\n')
}

export type Split = 'equal' | 'hours'
export type TipLine = TipReportEmployee & {
  shareCents: number
  tipPerHour: number
  payPerHour: number | null // base pay (overtime included) + tips, per hour
}

// Whole cents that always add back up to the pool: the odd cents go to the largest remainders.
export function splitPool(cents: number, weights: number[]): number[] {
  const total = weights.reduce((a, w) => a + w, 0)
  if (total <= 0) return weights.map(() => 0)
  const exact = weights.map((w) => (cents * w) / total)
  const out = exact.map(Math.floor)
  const order = exact.map((x, i) => [x - out[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1])
  const odd = cents - out.reduce((a, c) => a + c, 0)
  for (let k = 0; k < odd; k++) out[order[k][1]]++
  return out
}

// Each site's pool goes to the people who worked at that site.
export function tipLines(people: TipReportEmployee[], pools: { site: string; cents: number }[], split: Split): TipLine[] {
  return pools.flatMap(({ site, cents }) => {
    const here = people.filter((p) => p.site === site)
    const shares = splitPool(cents, here.map((p) => (split === 'hours' ? p.hours : 1)))
    return here.map((p, i) => {
      const tipPerHour = shares[i] / 100 / p.hours
      return { ...p, shareCents: shares[i], tipPerHour, payPerHour: p.laborCost == null ? null : p.laborCost / p.hours + tipPerHour }
    })
  })
}

// The downloads have the columns Kevan asked for: FlexWash's own, with the period in front and
// three named for the import (2026-12-29), so the names and order must not change. LaborValue1 is
// the site as two digits (01), Key is the iSolved Employee ID, and E_Charged Tips_Dollars is the
// tip share as a plain number. Tip Wage and Top Up stay empty, as in FlexWash's export, until
// there is a rule for them.
export type Period = { start: string; end: string }
export const SITE_HEADER = 'LaborValue1'
export const KEY_HEADER = 'Key'
export const TIPS_HEADER = 'E_Charged Tips_Dollars'
export const siteValue = (site: string) => site.replace(/^MW/, '') // MW01 is 01
export const plainDollars = (cents: number) => (cents / 100).toFixed(2) // no $ or commas
const HEADERS = ['Period Start', 'Period End', SITE_HEADER, 'Employee', KEY_HEADER, 'Wage', 'Tip Wage', 'Paid Hours', 'Labor Cost', TIPS_HEADER, 'Tip Share / Hour', 'Base Pay + Tips / Hour', 'Top Up']
const cells = (l: TipLine, { start, end }: Period): (string | number | null)[] => [
  start, end, siteValue(l.site), l.name, l.employeeId, l.wage, 'Not set', l.hours, l.laborCost, l.shareCents / 100, l.tipPerHour, l.payPerHour, null,
]
const HOURS = HEADERS.indexOf('Paid Hours')
const TIPS = HEADERS.indexOf(TIPS_HEADER)

export function employeesCsv(lines: TipLine[], period: Period): string {
  const text = (v: string | number | null, i: number) => (v == null ? '' : typeof v === 'string' ? v : `${i === HOURS || i === TIPS ? '' : '$'}${v.toFixed(2)}`)
  return [HEADERS, ...lines.map((l) => cells(l, period).map(text))].map((r) => r.map((c) => `"${c.replaceAll('"', '""')}"`).join(',')).join('\r\n')
}

// Excel drops leading zeros when it opens a CSV, so this file holds the sites and IDs as text.
// Every cell sits on the right, as Kevan asked (2026-12-29). This library can't write alignment, so
// text gets a number format that fills the space in front of it; the values are untouched.
export async function employeesXlsx(lines: TipLine[], period: Period): Promise<Blob> {
  const XLSX = await import('xlsx')
  const ws = XLSX.utils.aoa_to_sheet([HEADERS, ...lines.map((l) => cells(l, period))])
  for (const [ref, c] of Object.entries(ws)) {
    if (ref.startsWith('!')) continue
    const { c: col, r } = XLSX.utils.decode_cell(ref)
    if (c.t === 's') c.z = 'General;General;General;* @'
    // Real dates, as Excel's day count (1970-01-01 is day 25569), so no time zone can shift them.
    if (r > 0 && col < 2) Object.assign(c, { t: 'n', v: at(c.v) / DAY + 25569, z: 'yyyy-mm-dd' })
    else if (c.t === 'n') c.z = col === TIPS ? '0.00' : col === HOURS ? '#,##0.00' : '$#,##0.00'
  }
  ws['!cols'] = HEADERS.map((h) => ({ wch: h === 'Employee' ? 28 : Math.max(h.length + 3, 12) }))
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Tip Pool')
  return new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })])
}
