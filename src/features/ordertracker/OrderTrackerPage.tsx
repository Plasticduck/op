import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AlertTriangle, BellRing, Download, Plus } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { useAuth } from '@/lib/auth'
import { useLocations } from '@/lib/locations'
import { supabase } from '@/lib/supabase'
import { cn } from '@/lib/utils'
import { listUsers, type AccountUser } from '@/lib/queries/account'
import { invoiceVendors } from '@/lib/queries/invoiceVendors'
import { invoiceGlCodes } from '@/lib/queries/invoiceGlCodes'
import { orderTracker, type Order } from '@/lib/queries/orderTracker'
import {
  balanceOf, daysUntil, type Flag, flagsOf, fmtDay, isOpen, nextPayment, orderNumber, paidOf, paymentName, poLabel, round2, statusMeta, todayCentral, usd, whenText,
} from './logic'
import { inputCls, StatusPill } from './parts'
import { OrderEditor } from './OrderEditor'
import { OrderDetail } from './OrderDetail'
import { ReminderSettingsModal } from './ReminderSettingsModal'

type TabKey = 'attention' | 'open' | 'closed' | 'cancelled' | 'all'
const TABS: { key: TabKey; label: string; subtitle: string; empty: string }[] = [
  { key: 'attention', label: 'Needs attention', subtitle: 'Open orders with a payment late or due within a week, a ship, delivery or install date gone by, or no PO number.', empty: 'Nothing needs attention.' },
  { key: 'open', label: 'Open', subtitle: 'Every order that is not closed or cancelled.', empty: 'No open orders. Log one with New order.' },
  { key: 'closed', label: 'Closed', subtitle: 'Orders that are done: received, installed and paid.', empty: 'No closed orders.' },
  { key: 'cancelled', label: 'Cancelled', subtitle: 'Orders that were cancelled.', empty: 'No cancelled orders.' },
  { key: 'all', label: 'All', subtitle: 'Every order.', empty: 'No orders yet. Log one with New order.' },
]

const inTab = (key: TabKey, e: { o: Order; flags: Flag[] }) =>
  key === 'attention' ? e.flags.length > 0
    : key === 'open' ? isOpen(e.o)
      : key === 'all' ? true
        : e.o.status === key

export default function OrderTrackerPage() {
  const { profile } = useAuth()
  const { locations } = useLocations()
  const [orders, setOrders] = useState<Order[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [users, setUsers] = useState<AccountUser[]>([])
  const [vendors, setVendors] = useState<string[]>([])
  const [glCodes, setGlCodes] = useState<string[]>([])
  const [tab, setTab] = useState<TabKey | null>(null)
  const [query, setQuery] = useState('')
  const [site, setSite] = useState('')
  const [editing, setEditing] = useState<Order | 'new' | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [searchParams, setSearchParams] = useSearchParams()
  const today = todayCentral()

  const load = useCallback(async () => {
    const { data, error } = await orderTracker.list()
    setLoadError(error ? error.message : null)
    setOrders(data)
    setLoaded(true)
  }, [])

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    void load()
    void listUsers().then(({ data }) => setUsers(((data as AccountUser[] | null) ?? []).slice().sort((a, b) => a.name.localeCompare(b.name))))
    void invoiceVendors.list().then(({ data }) => setVendors(((data as { name: string }[] | null) ?? []).map((v) => v.name)))
    void invoiceGlCodes.list().then(({ data }) => setGlCodes(((data as { code: string }[] | null) ?? []).map((g) => g.code)))
    const soon = () => { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => void load(), 400) }
    const ch = supabase
      .channel('order-tracker')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'equipment_orders' }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'equipment_order_payments' }, soon)
      .subscribe()
    return () => { void supabase.removeChannel(ch); if (timer.current) clearTimeout(timer.current) }
  }, [load])

  // ?o=<id> opens an order, as the email and bell links do.
  useEffect(() => {
    const o = searchParams.get('o')
    if (!o) return
    setOpenId(o)
    const next = new URLSearchParams(searchParams)
    next.delete('o')
    setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams])

  const enriched = useMemo(() => orders.map((o) => ({ o, flags: flagsOf(o, today), next: nextPayment(o) })), [orders, today])
  const counts = useMemo(() => Object.fromEntries(TABS.map((t) => [t.key, enriched.filter((e) => inTab(t.key, e)).length])) as Record<TabKey, number>, [enriched])
  const activeKey: TabKey = tab ?? (counts.attention ? 'attention' : 'open')
  const active = TABS.find((t) => t.key === activeKey)!

  const filtered = enriched.filter((e) => {
    if (!inTab(activeKey, e)) return false
    if (site === 'none' ? e.o.location_id !== null : site && e.o.location_id !== site) return false
    const q = query.trim().toLowerCase()
    if (q && ![orderNumber(e.o.number), e.o.title, e.o.vendor, e.o.po_number, e.o.vendor_ref, e.o.ordered_by_name, e.o.location?.name, e.o.tracking_number,
      ...e.o.items.map((i) => `${i.description} ${i.model ?? ''}`)].some((v) => (v ?? '').toLowerCase().includes(q))) return false
    return true
  })

  const stats = useMemo(() => {
    const open = orders.filter(isOpen)
    let soon = 0
    let late = 0
    for (const o of open) for (const p of o.payments) {
      if (p.paid_date || !p.due_date) continue
      const d = daysUntil(p.due_date, today)
      if (d < 0) late += Number(p.amount)
      else if (d <= 14) soon += Number(p.amount)
    }
    return { open: open.length, balance: round2(open.reduce((s, o) => s + balanceOf(o), 0)), soon: round2(soon), late: round2(late) }
  }, [orders, today])

  const exportCsv = () => {
    const head = ['Order', 'Equipment', 'Status', 'Vendor', 'Vendor ref', 'PO number', 'GL code', 'Category', 'Site', 'Ordered by', 'Date placed',
      'Total', 'Paid', 'Balance', 'Next payment', 'Next payment due', 'Expected ship', 'Shipped', 'Expected delivery', 'Delivered', 'Install date', 'Installed', 'Carrier', 'Tracking']
    const esc = (v: unknown) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
    const lines = filtered.map(({ o, next }) => [
      orderNumber(o.number), o.title, statusMeta(o.status).label, o.vendor, o.vendor_ref, o.po_number, o.gl_code, o.category, o.location?.name ?? 'Corporate',
      o.ordered_by_name, o.date_placed, Number(o.total).toFixed(2), paidOf(o).toFixed(2), balanceOf(o).toFixed(2),
      next ? `${paymentName(next)} ${Number(next.amount).toFixed(2)}` : '', next?.due_date ?? '',
      o.expected_ship_date, o.shipped_date, o.expected_delivery_date, o.delivered_date, o.install_date, o.installed_date, o.carrier, o.tracking_number,
    ].map(esc).join(','))
    const blob = new Blob([[head.join(','), ...lines].join('\r\n')], { type: 'text/csv' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `order-tracker-${activeKey}-${today}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 30_000)
  }

  const shipCell = (o: Order) => {
    if (o.installed_date) return `Installed ${fmtDay(o.installed_date, false)}`
    if (o.delivered_date) return `Delivered ${fmtDay(o.delivered_date, false)}`
    if (o.shipped_date) return o.expected_delivery_date ? `Shipped, arriving ${fmtDay(o.expected_delivery_date, false)}` : `Shipped ${fmtDay(o.shipped_date, false)}`
    if (o.expected_ship_date) return `Ships ${fmtDay(o.expected_ship_date, false)}`
    return 'No ship date'
  }
  const nextCell = (next: Order['payments'][number] | null) => {
    if (!next) return <span className="text-ink-muted">Nothing due</span>
    const d = next.due_date ? daysUntil(next.due_date, today) : null
    return (
      <div>
        <div className="tabular-nums text-ink">{usd(Number(next.amount))} <span className="text-xs text-ink-muted">{paymentName(next)}</span></div>
        <div className={cn('text-xs', d !== null && d < 0 ? 'font-medium text-danger' : d !== null && d <= 7 ? 'font-medium text-warn' : 'text-ink-muted')}>
          {next.due_date ? `${fmtDay(next.due_date, false)} (${whenText(d!)})` : 'No due date'}
        </div>
      </div>
    )
  }

  const sites = useMemo(() => locations.map((l) => ({ id: l.id, name: l.name })), [locations])

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Order Tracker</h1>
          <p className="mt-1 text-sm text-ink-muted">{active.subtitle}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setSettingsOpen(true)} data-testid="ot-settings-open"><BellRing className="size-4" /> Reminder settings</Button>
          <Button onClick={() => setEditing('new')} data-testid="ot-new"><Plus className="size-4" /> New order</Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard label="Open orders" value={String(stats.open)} />
        <StatCard label="Balance owed" value={usd(stats.balance)} />
        <StatCard label="Due in 2 weeks" value={usd(stats.soon)} />
        <StatCard label="Past due" value={usd(stats.late)} tone={stats.late > 0 ? 'danger' : undefined} />
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-border" role="tablist">
        {TABS.map((t) => {
          const isActive = t.key === activeKey
          return (
            <button key={t.key} type="button" role="tab" aria-selected={isActive} onClick={() => setTab(t.key)}
              className={cn('-mb-px flex items-center gap-2 border-b-2 pb-2 pt-1 text-sm font-medium transition',
                isActive ? 'border-accent text-ink' : 'border-transparent text-ink-muted hover:text-ink')}>
              {t.label}
              <span className={cn('inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-semibold',
                t.key === 'attention' && counts.attention > 0 ? 'bg-danger text-white' : isActive ? 'bg-accent text-white' : 'bg-ink/10 text-ink-muted')}>
                {counts[t.key]}
              </span>
            </button>
          )
        })}
      </div>

      <div className="grid grid-cols-1 items-end gap-4 rounded-lg border border-border bg-card p-4 md:grid-cols-[2fr_1fr_auto]">
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium uppercase tracking-wide text-ink-muted">Search</span>
          <input type="text" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Order #, equipment, vendor, PO, person…" className={inputCls} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium uppercase tracking-wide text-ink-muted">Site</span>
          <select value={site} onChange={(e) => setSite(e.target.value)} className={inputCls}>
            <option value="">All sites</option>
            <option value="none">Corporate / no single site</option>
            {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <div className="flex gap-2">
          <button type="button" onClick={() => { setQuery(''); setSite('') }}
            className="h-10 rounded-md border border-border bg-card px-4 text-sm font-medium text-ink-muted transition hover:bg-content hover:text-ink">Clear</button>
          <button type="button" onClick={exportCsv} disabled={!filtered.length}
            className="inline-flex h-10 items-center gap-1.5 rounded-md border border-border bg-card px-4 text-sm font-medium text-ink-muted transition hover:bg-content hover:text-ink disabled:opacity-50">
            <Download className="size-4" /> CSV
          </button>
        </div>
      </div>

      {notice && (
        <p className="flex items-center justify-between gap-3 rounded-md bg-ok-soft px-3 py-2 text-sm text-ok" role="status">
          {notice}
          <button type="button" onClick={() => setNotice(null)} className="text-xs font-medium underline">Dismiss</button>
        </p>
      )}
      {loadError && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">Couldn't load orders: {loadError}</p>}

      {/* Phones: cards */}
      <div className="flex flex-col gap-3 md:hidden" data-testid="ot-cards">
        {!loaded ? <p className="py-8 text-center text-sm text-ink-muted">Loading…</p>
          : filtered.length === 0 ? <p className="rounded-lg border border-border bg-card px-4 py-8 text-center text-sm text-ink-muted">{active.empty}</p>
            : filtered.map(({ o, flags, next }) => (
              <button key={o.id} type="button" onClick={() => setOpenId(o.id)}
                className={cn('flex flex-col gap-1.5 rounded-lg border bg-card p-4 text-left transition hover:bg-content', flags.some((f) => f.level === 'danger') ? 'border-danger/40' : 'border-border')}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-ink-muted">{orderNumber(o.number)}{o.po_number ? ` · ${poLabel(o.po_number)}` : ''}</span>
                  <StatusPill status={o.status} />
                </div>
                <div className="font-medium text-ink">{o.title}</div>
                <div className="text-sm text-ink-muted">{[o.vendor, o.location?.name].filter(Boolean).join(' · ') || 'No vendor yet'}</div>
                <div className="flex items-end justify-between gap-2 text-sm">
                  {nextCell(next)}
                  <span className="text-right">
                    <span className="block font-semibold tabular-nums text-ink">{usd(Number(o.total))}</span>
                    <span className="block text-xs text-ink-muted">{usd(balanceOf(o))} owed</span>
                  </span>
                </div>
                {flags.length > 0 && <span className={cn('mt-1 inline-flex items-center gap-1 text-xs font-medium', flags.some((f) => f.level === 'danger') ? 'text-danger' : 'text-warn')}><AlertTriangle className="size-3.5" /> {flags[0].text}{flags.length > 1 ? ` (+${flags.length - 1})` : ''}</span>}
              </button>
            ))}
      </div>

      {/* Larger screens: table */}
      <div className="hidden overflow-x-auto rounded-lg border border-border bg-card md:block">
        <table className="w-full min-w-[1000px] text-sm" data-testid="ot-table">
          <thead className="border-b border-border bg-content text-left text-xs uppercase tracking-wide text-ink-muted">
            <tr>
              <th className="px-4 py-3 font-medium">Order</th>
              <th className="px-4 py-3 font-medium">Site</th>
              <th className="px-4 py-3 font-medium">PO #</th>
              <th className="px-4 py-3 font-medium">Placed</th>
              <th className="px-4 py-3 text-right font-medium">Total</th>
              <th className="px-4 py-3 text-right font-medium">Owed</th>
              <th className="px-4 py-3 font-medium">Next payment</th>
              <th className="px-4 py-3 font-medium">Shipping</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {!loaded ? (
              <tr><td colSpan={9} className="px-4 py-8 text-center text-sm text-ink-muted">Loading…</td></tr>
            ) : filtered.length === 0 ? (
              <tr><td colSpan={9} className="px-4 py-8 text-center text-sm text-ink-muted">{active.empty}</td></tr>
            ) : filtered.map(({ o, flags, next }) => (
              <tr key={o.id} onClick={() => setOpenId(o.id)} className="cursor-pointer border-t border-border align-top hover:bg-content">
                <td className="px-4 py-3">
                  <div className="font-medium text-ink">{o.title}</div>
                  <div className="text-xs text-ink-muted">{orderNumber(o.number)}{o.vendor ? ` · ${o.vendor}` : ''}</div>
                  {flags.length > 0 && (
                    <div className={cn('mt-1 flex items-center gap-1 text-xs font-medium', flags.some((f) => f.level === 'danger') ? 'text-danger' : 'text-warn')}>
                      <AlertTriangle className="size-3.5 shrink-0" /> {flags[0].text}{flags.length > 1 ? ` (+${flags.length - 1} more)` : ''}
                    </div>
                  )}
                </td>
                <td className="px-4 py-3 text-ink-muted">{o.location?.name ?? 'Corporate'}</td>
                <td className="px-4 py-3 text-ink-muted">{o.po_number || <span className="text-warn">None</span>}</td>
                <td className="whitespace-nowrap px-4 py-3 text-ink-muted">{fmtDay(o.date_placed)}</td>
                <td className="px-4 py-3 text-right tabular-nums text-ink">{usd(Number(o.total))}</td>
                <td className="px-4 py-3 text-right tabular-nums text-ink">{usd(balanceOf(o))}</td>
                <td className="px-4 py-3">{isOpen(o) ? nextCell(next) : <span className="text-ink-muted">—</span>}</td>
                <td className="px-4 py-3 text-ink-muted">{shipCell(o)}</td>
                <td className="px-4 py-3"><StatusPill status={o.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && profile && (
        <OrderEditor
          order={editing === 'new' ? null : editing}
          accountId={profile.account_id}
          meId={profile.id}
          users={users}
          sites={sites}
          vendors={vendors}
          glCodes={glCodes}
          onClose={() => setEditing(null)}
          onSaved={(id, note) => { setEditing(null); setNotice(note); void load(); setOpenId(id) }}
        />
      )}
      {openId && profile && !editing && (
        <OrderDetail
          key={openId}
          orderId={openId}
          accountId={profile.account_id}
          users={users}
          sites={sites}
          onClose={() => setOpenId(null)}
          onEdit={(o) => setEditing(o)}
          onChanged={() => void load()}
          onDeleted={(note) => { setOpenId(null); setNotice(note); void load() }}
        />
      )}
      {settingsOpen && profile && <ReminderSettingsModal accountId={profile.account_id} users={users} onClose={() => setSettingsOpen(false)} />}
    </div>
  )
}

function StatCard({ label, value, tone }: { label: string; value: string; tone?: 'danger' }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <div className="text-xs font-medium uppercase tracking-wide text-ink-muted">{label}</div>
      <div className={cn('mt-1 text-2xl font-semibold tabular-nums', tone === 'danger' ? 'text-danger' : 'text-ink')}>{value}</div>
    </div>
  )
}
