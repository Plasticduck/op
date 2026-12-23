import type { FlexSite } from '@/lib/queries/flexwashSales'

// Tips Import: FlexWash's tips per site per day, from its accounting report (tipAmount, in cents).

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
