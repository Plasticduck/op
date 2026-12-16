import { useMemo, useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import type { Category, Service, Site } from '@/lib/queries/subscriptions'
import { addMonths } from './schedule'
import { upcomingItems } from './upcoming'
import { costText, daysUntil, fmtDay, isLive, monthlyCost, monthLabel, usd, whenText } from './logic'
import { CategoryChip } from './parts'


export function UpcomingView({ services, categories, today, onOpen }: {
  services: Service[]
  categories: Category[]
  today: string
  onOpen: (id: string) => void
}) {
  const items = useMemo(() => upcomingItems(services, today), [services, today])
  const monthlyBills = services.filter((s) => isLive(s) && ['monthly', 'usage'].includes(s.billing_cycle)).reduce((t, s) => t + (s.cost ?? 0), 0)
  const months = useMemo(() => Array.from({ length: 12 }, (_, i) => addMonths(`${today.slice(0, 7)}-01`, i)), [today])
  const byMonth = months.map((m) => ({
    month: m,
    total: items.filter((x) => x.date.slice(0, 7) === m.slice(0, 7) && x.amount != null && x.label !== 'Ends').reduce((t, x) => t + (x.amount ?? 0), 0),
    count: items.filter((x) => x.date.slice(0, 7) === m.slice(0, 7)).length,
  }))
  const max = Math.max(1, ...byMonth.map((b) => b.total))
  const [hover, setHover] = useState<number | null>(null)
  const catOf = (id: string | null) => categories.find((c) => c.id === id) ?? null

  return (
    <div className="flex flex-col gap-6" data-testid="subs-upcoming">
      <section className="rounded-lg border border-border bg-card p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold text-ink">Renewal bills, next 12 months</h2>
          <span className="text-xs text-ink-muted">Quarterly, yearly and longer. Plus {usd(monthlyBills)} every month in monthly bills.</span>
        </div>
        <div className="relative mt-4 flex h-40 items-end gap-0.5" role="img" aria-label="Renewal bills by month">
          {byMonth.map((b, i) => (
            <div key={b.month} className="relative flex h-full flex-1 flex-col justify-end"
              onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0}>
              <div className={cn('w-full rounded-t bg-accent transition-opacity', hover !== null && hover !== i && 'opacity-50')}
                style={{ height: b.total ? `${Math.max(3, (b.total / max) * 100)}%` : '0%' }} />
              {hover === i && (
                <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 -translate-x-1/2 whitespace-nowrap rounded-md border border-border bg-card px-2.5 py-1.5 text-xs shadow-lg">
                  <div className="font-semibold text-ink">{monthLabel(b.month)}</div>
                  <div className="tabular-nums text-ink">{usd(b.total, false)}</div>
                  <div className="text-ink-muted">{b.count} date{b.count === 1 ? '' : 's'}</div>
                </div>
              )}
            </div>
          ))}
        </div>
        <div className="mt-1 flex gap-0.5 border-t border-border pt-1">
          {byMonth.map((b) => <span key={b.month} className="flex-1 text-center text-[10px] text-ink-muted">{monthLabel(b.month).split(' ')[0]}</span>)}
        </div>
      </section>

      {items.length === 0 ? (
        <p className="rounded-lg border border-border bg-card px-4 py-8 text-center text-sm text-ink-muted">Nothing renews, ends or bills in the next 12 months. Add renewal and end dates to see them here.</p>
      ) : months.map((m) => {
        const list = items.filter((x) => x.date.slice(0, 7) === m.slice(0, 7))
        if (!list.length) return null
        return (
          <section key={m} className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{monthLabel(m)}</h3>
            <ul className="flex flex-col divide-y divide-border rounded-lg border border-border bg-card">
              {list.map((x) => {
                const d = daysUntil(x.date, today)
                return (
                  <li key={`${x.svc.id}-${x.date}-${x.label}`}>
                    <button type="button" onClick={() => onOpen(x.svc.id)} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-left text-sm hover:bg-content">
                      <span className="w-28 shrink-0 tabular-nums text-ink">{fmtDay(x.date, false)}<span className={cn('block text-xs', d <= 7 ? 'text-danger' : 'text-ink-muted')}>{whenText(d)}</span></span>
                      <span className={cn('w-24 shrink-0 text-xs font-semibold', x.label === 'Cancel by' || x.label === 'Ends' ? 'text-warn' : 'text-ink-muted')}>{x.label}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-ink">{x.svc.name}</span>
                        <CategoryChip category={catOf(x.svc.category_id)} />
                      </span>
                      <span className="tabular-nums text-ink">{x.amount != null ? usd(x.amount) : x.svc.cost != null ? <span className="text-ink-muted">{costText(x.svc)}</span> : ''}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

type Row = { key: string; label: ReactNode; value: number; count: number }

function BarList({ title, rows, total, note }: { title: string; rows: Row[]; total: number; note?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
        {note && <span className="text-xs text-ink-muted">{note}</span>}
      </div>
      {rows.length === 0 ? <p className="text-sm text-ink-muted">Nothing with a cost yet.</p> : (
        <ul className="flex flex-col gap-2.5">
          {rows.map((r) => (
            <li key={r.key} className="flex flex-col gap-1">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 truncate text-ink">{r.label}</span>
                <span className="shrink-0 tabular-nums text-ink">{usd(r.value, false)}<span className="ml-1.5 text-xs text-ink-muted">{total ? `${Math.round((r.value / total) * 100)}%` : ''}</span></span>
              </div>
              <div className="h-2 w-full rounded-r bg-content">
                <div className="h-2 rounded-r bg-accent" style={{ width: `${Math.max(1, (r.value / max) * 100)}%` }} title={`${usd(r.value)} a year, ${r.count} subscription${r.count === 1 ? '' : 's'}`} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

// What the live subscriptions cost a year, by category, vendor and site. A subscription
// covering several sites is split evenly between them; every-site ones across all car wash
// sites (and HQ when it's picked too).
export function SpendView({ services, categories, sites }: {
  services: Service[]
  categories: Category[]
  sites: Site[]
}) {
  const live = services.filter((s) => isLive(s) && monthlyCost(s) != null)
  const yearly = (s: Service) => (monthlyCost(s) ?? 0) * 12
  const total = live.reduce((t, s) => t + yearly(s), 0)
  const group = (keyOf: (s: Service) => string[], labelOf: (k: string) => ReactNode, share = false) => {
    const m = new Map<string, Row>()
    for (const s of live) {
      const keys = keyOf(s)
      const each = share ? yearly(s) / Math.max(1, keys.length) : yearly(s)
      for (const k of keys) {
        const r = m.get(k) ?? { key: k, label: labelOf(k), value: 0, count: 0 }
        r.value += each
        r.count++
        m.set(k, r)
      }
    }
    return [...m.values()].sort((a, b) => b.value - a.value)
  }
  const byCategory = group((s) => [s.category_id ?? 'none'], (k) => k === 'none' ? 'No category' : <CategoryChip category={categories.find((c) => c.id === k)} />)
  const byVendor = group((s) => [s.vendor?.trim() || s.name], (k) => k).slice(0, 12)
  const siteNames = new Map(sites.map((x) => [x.id, x.name]))
  const hqId = sites.find((x) => x.hq)?.id
  const carWashIds = sites.filter((x) => !x.hq).map((x) => x.id)
  const bySite = group(
    (s) => (s.all_sites ? [...carWashIds, ...(hqId && s.location_ids.includes(hqId) ? [hqId] : [])] : s.location_ids.length ? s.location_ids : ['none']),
    (k) => (k === 'none' ? 'No site set' : siteNames.get(k) ?? 'A removed site'),
    true,
  )
  const oneTime = services.filter((s) => s.billing_cycle === 'one_time' && s.cost != null && s.status !== 'expired')

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2" data-testid="subs-spend">
      <BarList title="By category, per year" rows={byCategory} total={total} note={`${usd(total, false)} a year`} />
      <BarList title="Top vendors, per year" rows={byVendor} total={total} />
      <div className="lg:col-span-2">
        <BarList title="By site, per year" rows={bySite} total={total}
          note={`Shared costs split evenly; every-site ones across ${carWashIds.length} sites`} />
      </div>
      {oneTime.length > 0 && (
        <section className="rounded-lg border border-border bg-card p-4 lg:col-span-2">
          <h2 className="text-sm font-semibold text-ink">One-time purchases being tracked</h2>
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {oneTime.map((s) => (
              <li key={s.id} className="flex justify-between gap-3">
                <span className="text-ink">{s.name}{s.end_date ? <span className="text-ink-muted"> · ends {fmtDay(s.end_date)}</span> : null}</span>
                <span className="tabular-nums text-ink">{usd(s.cost ?? 0)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
