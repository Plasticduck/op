// What a regular Mighty Wash manager (a store login or a site's manager, not a
// Regional Manager, Executive or Finance) may see of iSolved labor. Kevan's rules,
// 2026-12-30: who is on the clock and labor hours for their own site; pay only for
// people based at that site; never a Regional Manager's or anyone coded to Corporate,
// and never another site's managers. Salaried pay (the GM's) is hidden too, as it is
// from Regional Managers. These hold whatever page grants the login has.
//
// "Their site" means one site: a login assigned to several gets the hours for those
// sites and nobody's pay, since there's no telling which one is theirs.

// deno-lint-ignore no-explicit-any
type Any = any

const MW_ACCOUNT = '54f3e299-1f61-4ed2-9921-3d02160b72e6'

export type SiteManager = {
  sites: Set<string> // iSolved site labels (MW05), which are the location names
  showPay: boolean
  regionalManagers: Set<string> // names, lowercase
}

const nameKey = (s: unknown) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase()

export function siteManagerFrom(siteNames: string[], regionalManagers: string[]): SiteManager {
  const sites = new Set(siteNames.map((n) => n.trim()).filter((n) => /^MW\d+$/.test(n) || n === 'Spotless'))
  return { sites, showPay: sites.size === 1, regionalManagers: new Set(regionalManagers.map(nameKey)) }
}

// The person's limits, or null when they aren't a regular manager. Throws when it
// can't tell, so a failed lookup never reads as "no limits".
export async function siteManagerOf(svc: Any, who: { id?: string; email?: string }): Promise<SiteManager | null> {
  let q = svc.from('users').select('role, role_category, location_ids').eq('account_id', MW_ACCOUNT)
  q = who.id ? q.eq('id', who.id) : q.ilike('email', String(who.email ?? '').replace(/[\\%_]/g, '\\$&'))
  const { data: u, error } = await q.maybeSingle()
  if (error) throw new Error('Could not check your access: ' + error.message)
  if (!u || u.role !== 'manager' || u.role_category) return null
  const ids = (u.location_ids ?? []) as string[]
  const [locs, rms] = await Promise.all([
    ids.length ? svc.from('locations').select('name').eq('account_id', MW_ACCOUNT).in('id', ids) : Promise.resolve({ data: [], error: null }),
    svc.from('users').select('name').eq('account_id', MW_ACCOUNT).eq('role_category', 'regional_manager'),
  ])
  if (locs.error || rms.error) throw new Error('Could not check your access: ' + (locs.error ?? rms.error).message)
  return siteManagerFrom((locs.data ?? []).map((l: Any) => String(l.name)), (rms.data ?? []).map((r: Any) => String(r.name)))
}

// home: the site iSolved has the person coded to, which is not always where they punched.
export function canSeePay(m: SiteManager, p: { home: string | undefined; salaried: boolean; name: string }): boolean {
  return m.showPay && !p.salaried && !!p.home && m.sites.has(p.home) && !m.regionalManagers.has(nameKey(p.name))
}

type LiveEmp = { employeeNumber: string; name: string; salaried: boolean; onClock: boolean; siteDayCost: number; siteWeekCost: number }
type LiveSite<E> = { site: string; clockedIn: number; weekHours: number; weekCost: number; weekCostSalary: number; weekCostHourly: number; weekPTO: number; employeeCount: number; employees: E[] }

// On the Clock for a regular manager: their sites only, with the cost of anyone whose
// pay they can't see taken out of that person's row and out of every total.
export function managerLive<E extends LiveEmp>(all: LiveSite<E>[], m: SiteManager, homeOf: (employeeNumber: string) => string | undefined) {
  const round = (n: number) => Math.round(n * 100) / 100
  const sites = all.filter((s) => m.sites.has(s.site)).map((s) => {
    const employees = s.employees.map((e) => {
      const payHidden = !canSeePay(m, { home: homeOf(e.employeeNumber), salaried: e.salaried, name: e.name })
      return payHidden ? { ...e, siteDayCost: 0, siteWeekCost: 0, payHidden } : { ...e, payHidden }
    })
    const hourly = round(employees.reduce((a, e) => a + e.siteWeekCost, 0))
    return { ...s, employees, weekCost: hourly, weekCostHourly: hourly, weekCostSalary: 0 }
  })
  const people = sites.flatMap((s) => s.employees)
  const sum = (k: 'weekHours' | 'weekCost' | 'weekPTO') => round(sites.reduce((a, s) => a + s[k], 0))
  return {
    sites,
    totals: {
      clockedIn: new Set(people.filter((e) => e.onClock).map((e) => e.employeeNumber)).size,
      weekHours: sum('weekHours'), weekCost: sum('weekCost'), weekCostSalary: 0, weekCostHourly: sum('weekCost'), weekPTO: sum('weekPTO'),
      employees: new Set(people.map((e) => e.employeeNumber)).size,
      sites: sites.length,
    },
  }
}
