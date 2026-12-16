import type { Service } from '@/lib/queries/subscriptions'
import { addDays, addMonths, cycleMonths, shownDate } from './schedule'
import { isLive, KEY_TEXT } from './logic'

export type Item = { svc: Service; date: string; label: string; amount: number | null }

// Every dated thing in the next 12 months: key dates, and the bills of anything that
// renews every 3 months or longer (monthly bills are a steady total, said once).
export function upcomingItems(services: Service[], today: string): Item[] {
  const horizon = addDays(today, 365)
  const out: Item[] = []
  for (const s of services) {
    if (s.status === 'expired') continue
    const k = shownDate(s, today)
    if (k && k.date >= today && k.date <= horizon) out.push({ svc: s, date: k.date, label: KEY_TEXT[k.kind], amount: k.kind === 'renews' && cycleMonths(s) >= 3 ? s.cost : null })
    const m = cycleMonths(s)
    if (s.renewal_date && m >= 3 && s.cost != null && isLive(s) && s.auto_renew) {
      for (let i = 0, d = s.renewal_date; d <= horizon && i < 60; d = addMonths(s.renewal_date, m * ++i)) {
        if (d < today) continue
        if (out.some((x) => x.svc.id === s.id && x.date === d)) continue
        out.push({ svc: s, date: d, label: 'Bills', amount: s.cost })
      }
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.svc.name.localeCompare(b.svc.name))
}
