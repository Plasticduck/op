import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AlertTriangle, BellOff, BellRing, Download, FolderTree, Mail, Plus, Receipt } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { useAuth } from '@/lib/auth'
import { isSuperAdmin } from '@/lib/pageAccessLogic'
import { supabase } from '@/lib/supabase'
import { cn } from '@/lib/utils'
import { listUsers, type AccountUser } from '@/lib/queries/account'
import { subscriptions, type Category, type Extracted, type Found, type Service, type Site, type SubsSettings } from '@/lib/queries/subscriptions'
import { keyDate, shownDate } from './schedule'
import {
  costText, csvEscape, CYCLES, daysUntil, flagsOf, fmtDay, isCurrent, isLive, KEY_TEXT, monthlyCost, nextDateOf, planLines, sitesText, STATUSES,
  todayIn, usd, whenText,
} from './logic'
import { CategoryChip, StatCard, StatusPill } from './parts'
import { inputCls } from './styles'
import { ServiceEditor } from './ServiceEditor'
import { prefillFrom } from './form'
import { ServiceDetail } from './ServiceDetail'
import { AlertSettingsModal, CategoriesModal } from './SettingsModals'
import { ReceiptReader } from './ReceiptReader'
import { SpendView, UpcomingView } from './SpendView'
import { GmailPanel } from './GmailPanel'

type Tab = 'list' | 'upcoming' | 'spend' | 'found'
type StatusFilter = 'current' | 'attention' | 'all' | (typeof STATUSES)[number]['key']
type Editing = { service: Service | null; prefill?: ReturnType<typeof prefillFrom>; file?: File | null; foundId?: string | null }

export default function SubscriptionsPage() {
  const { profile } = useAuth()
  const [params, setParams] = useSearchParams()
  const [services, setServices] = useState<Service[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [settings, setSettings] = useState<SubsSettings | null>(null)
  const [users, setUsers] = useState<AccountUser[]>([])
  const [allSites, setAllSites] = useState<Site[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [status, setStatus] = useState<StatusFilter>('current')
  const [site, setSite] = useState('')
  const [editing, setEditing] = useState<Editing | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [modal, setModal] = useState<null | 'categories' | 'settings' | 'receipt'>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [foundCount, setFoundCount] = useState(0)
  const tab = (['list', 'upcoming', 'spend', 'found'].includes(params.get('tab') ?? '') ? params.get('tab') : 'list') as Tab
  const tz = settings?.timezone ?? 'America/Chicago'
  const today = todayIn(tz)

  const setTab = (t: Tab) => {
    const next = new URLSearchParams(params)
    if (t === 'list') next.delete('tab')
    else next.set('tab', t)
    setParams(next, { replace: true })
  }

  const load = useCallback(async () => {
    const [{ data, error }, { data: cats }] = await Promise.all([subscriptions.list(), subscriptions.categories()])
    setLoadError(error ? error.message : null)
    setServices(data)
    setCategories(cats ?? [])
    setLoaded(true)
  }, [])
  const accountId = profile?.account_id
  const loadSettings = useCallback(async () => {
    if (!accountId) return
    const { data } = await subscriptions.settings(accountId)
    setSettings(data)
  }, [accountId])

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    void load()
    void loadSettings()
    void subscriptions.sites().then(({ data }) => setAllSites(data ?? []))
    void listUsers().then(({ data }) => setUsers(((data as AccountUser[] | null) ?? []).slice().sort((a, b) => a.name.localeCompare(b.name))))
    void subscriptions.found().then(({ data }) => setFoundCount(data.filter((f) => f.status === 'new' && f.is_subscription).length))
    const soon = () => { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => void load(), 400) }
    const ch = supabase
      .channel('subscriptions-page')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'subs_services' }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'subs_categories' }, soon)
      .subscribe()
    return () => { void supabase.removeChannel(ch); if (timer.current) clearTimeout(timer.current) }
  }, [load, loadSettings])

  // ?s=<id> opens a subscription, as the alert emails link.
  useEffect(() => {
    const s = params.get('s')
    if (!s) return
    setOpenId(s)
    const next = new URLSearchParams(params)
    next.delete('s')
    setParams(next, { replace: true })
  }, [params, setParams])

  const siteNames = useMemo(() => new Map(allSites.map((l) => [l.id, l.name])), [allSites])
  // HQ first, then the sites in number order.
  const sites = useMemo(() => [...allSites].sort((a, b) => Number(b.hq) - Number(a.hq) || a.name.localeCompare(b.name, undefined, { numeric: true })), [allSites])
  const hqId = sites.find((s) => s.hq)?.id
  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories])
  const vendors = useMemo(() => [...new Set(services.map((s) => s.vendor?.trim()).filter((v): v is string => !!v))].sort(), [services])
  const usage = useMemo(() => {
    const m = new Map<string, number>()
    for (const s of services) if (s.category_id) m.set(s.category_id, (m.get(s.category_id) ?? 0) + 1)
    return m
  }, [services])

  const enriched = useMemo(() => services.map((s) => ({ s, flags: flagsOf(s, today), next: nextDateOf(s, today) })), [services, today])
  const attentionCount = enriched.filter((e) => e.flags.length).length

  const filtered = enriched.filter(({ s, flags }) => {
    if (status === 'current' && !isCurrent(s)) return false
    if (status === 'attention' && !flags.length) return false
    if (status !== 'current' && status !== 'attention' && status !== 'all' && s.status !== status) return false
    if (category === 'none' ? s.category_id : category && s.category_id !== category) return false
    if (site === 'none' ? s.all_sites || s.location_ids.length > 0 : site === hqId ? !s.location_ids.includes(site) : site && !s.all_sites && !s.location_ids.includes(site)) return false
    const q = query.trim().toLowerCase()
    if (q && ![s.name, s.vendor, s.plan, ...s.extra_lines.map((l) => l.plan), s.account_number, s.contract_number, s.description, s.owner_name, s.notes, catById.get(s.category_id ?? '')?.name]
      .some((v) => (v ?? '').toLowerCase().includes(q))) return false
    return true
  }).sort((a, b) => {
    // Soonest date that needs acting on first; nothing dated last.
    const da = a.next && a.next.days >= 0 ? a.next.date : '9999'
    const db = b.next && b.next.days >= 0 ? b.next.date : '9999'
    return da.localeCompare(db) || a.s.name.localeCompare(b.s.name)
  })

  const stats = useMemo(() => {
    const live = services.filter(isLive)
    const perMonth = live.reduce((t, s) => t + (monthlyCost(s) ?? 0), 0)
    const soon = services.filter((s) => { const k = shownDate(s, today); return k && k.date >= today && daysUntil(k.date, today) <= 30 })
    return { live: live.length, perMonth, soon: soon.length }
  }, [services, today])

  const exportCsv = () => {
    const head = ['Name', 'Vendor', 'Category', 'Status', 'Plans', 'Quantity (first line)', 'Unit (first line)', 'Cost', 'Billing', 'Per month', 'Per year', 'Started', 'Term ends',
      'Next renewal', 'Renews by itself', 'Notice to cancel (days)', 'Key date', 'Key date is', 'Sites', 'Account number', 'Contract number', 'Paid with',
      'GL code', 'Owner', 'Support phone', 'Support email', 'Sign-in page', 'Alerts go to']
    const userName = (id: string) => users.find((u) => u.id === id)?.name ?? ''
    const lines = filtered.map(({ s }) => {
      const k = keyDate(s, today)
      const m = monthlyCost(s)
      return [s.name, s.vendor, catById.get(s.category_id ?? '')?.name, STATUSES.find((x) => x.key === s.status)?.label, planLines(s).join('; '), s.quantity, s.unit_label,
        s.cost?.toFixed(2), CYCLES.find((c) => c.key === s.billing_cycle)?.label, m?.toFixed(2), m != null ? (m * 12).toFixed(2) : '', s.start_date, s.end_date,
        s.renewal_date, s.auto_renew ? 'Yes' : 'No', s.cancel_notice_days, k?.date, k ? KEY_TEXT[k.kind] : '', sitesText(s, siteNames, 999), s.account_number,
        s.contract_number, s.payment_method, s.gl_code, s.owner_name, s.support_phone, s.support_email, s.login_url,
        [...s.watcher_ids.map(userName), ...s.watcher_emails].join('; ')].map(csvEscape).join(',')
    })
    const blob = new Blob([[head.join(','), ...lines].join('\r\n')], { type: 'text/csv' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `subscriptions-${today}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 30_000)
  }

  const fromExtracted = (x: Extracted, file: File | null, foundId: string | null = null) => {
    setModal(null)
    setEditing({ service: null, prefill: prefillFrom(x, categories), file, foundId })
  }
  const onAddFound = (f: Found) => fromExtracted(f.data, null, f.id)

  const dateCell = (n: ReturnType<typeof nextDateOf>) => !n ? <span className="text-ink-muted">No date</span> : (
    <div>
      <div className="text-ink">{n.label} {fmtDay(n.date, false)}</div>
      <div className={cn('text-xs', n.tone === 'danger' ? 'font-medium text-danger' : n.tone === 'warn' ? 'font-medium text-warn' : 'text-ink-muted')}>{whenText(n.days)}{n.tooLate ? ', too late to cancel' : ''}</div>
    </div>
  )
  const alertCell = (s: Service) => {
    const on = s.alerts.filter((a) => a.enabled !== false).length
    const people = s.watcher_ids.length + s.watcher_emails.length
    if (s.alerts_paused) return <span className="inline-flex items-center gap-1 text-xs text-ink-muted"><BellOff className="size-3.5" /> Paused</span>
    if (!on) return <span className="text-xs text-ink-subtle">None</span>
    return (
      <span className="flex flex-col whitespace-nowrap text-xs text-ink-muted">
        <span className="inline-flex items-center gap-1"><BellRing className="size-3.5" /> {on} alert{on === 1 ? '' : 's'}</span>
        <span className={people ? '' : 'text-warn'}>to {people} {people === 1 ? 'person' : 'people'}</span>
      </span>
    )
  }

  const TABS: { key: Tab; label: string; count?: number; hot?: boolean }[] = [
    { key: 'list', label: 'Subscriptions', count: services.filter(isCurrent).length },
    { key: 'upcoming', label: 'Coming up', count: stats.soon || undefined },
    { key: 'spend', label: 'Spend' },
    { key: 'found', label: 'Found in Gmail', count: foundCount || undefined, hot: foundCount > 0 },
  ]

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Subscriptions</h1>
          <p className="mt-1 text-sm text-ink-muted">Every service IT pays for on a schedule: what it costs, when it renews or ends, and who gets a heads-up before it does.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setModal('settings')} data-testid="subs-settings-open"><BellRing className="size-4" /> Alert settings</Button>
          <Button variant="secondary" onClick={() => setModal('categories')} data-testid="subs-categories-open"><FolderTree className="size-4" /> Categories</Button>
          <Button variant="secondary" onClick={() => setModal('receipt')} data-testid="subs-receipt-open"><Receipt className="size-4" /> From a receipt</Button>
          <Button onClick={() => setEditing({ service: null })} data-testid="subs-new"><Plus className="size-4" /> Add subscription</Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard label="Active" value={String(stats.live)} sub={`${services.filter((s) => s.status === 'trial').length} on trial`} />
        <StatCard label="Per month" value={usd(stats.perMonth, false)} sub="Everything active, spread monthly" />
        <StatCard label="Per year" value={usd(stats.perMonth * 12, false)} />
        <StatCard label="Due in 30 days" value={String(stats.soon)} sub={attentionCount ? `${attentionCount} need attention` : 'Nothing needs attention'} tone={attentionCount ? 'warn' : undefined} />
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-border" role="tablist">
        {TABS.map((t) => {
          const active = t.key === tab
          return (
            <button key={t.key} type="button" role="tab" aria-selected={active} onClick={() => setTab(t.key)} data-testid={`subs-tab-${t.key}`}
              className={cn('-mb-px flex items-center gap-2 border-b-2 pb-2 pt-1 text-sm font-medium transition', active ? 'border-accent text-ink' : 'border-transparent text-ink-muted hover:text-ink')}>
              {t.key === 'found' && <Mail className="size-4" />}{t.label}
              {t.count !== undefined && (
                <span className={cn('inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-semibold', t.hot ? 'bg-accent text-white' : active ? 'bg-accent text-white' : 'bg-ink/10 text-ink-muted')}>{t.count}</span>
              )}
            </button>
          )
        })}
      </div>

      {notice && (
        <p className="flex items-center justify-between gap-3 rounded-md bg-ok-soft px-3 py-2 text-sm text-ok" role="status">
          {notice}
          <button type="button" onClick={() => setNotice(null)} className="text-xs font-medium underline">Dismiss</button>
        </p>
      )}
      {loadError && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">Couldn't load subscriptions: {loadError}</p>}

      {tab === 'list' && (
        <>
          <div className="grid grid-cols-1 items-end gap-4 rounded-lg border border-border bg-card p-4 md:grid-cols-[2fr_1fr_1fr_1fr_auto]">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium uppercase tracking-wide text-ink-muted">Search</span>
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, vendor, account number…" className={inputCls} data-testid="subs-search" />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium uppercase tracking-wide text-ink-muted">Category</span>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
                <option value="">All categories</option>
                {categories.filter((c) => !c.archived || usage.get(c.id)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                <option value="none">No category</option>
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium uppercase tracking-wide text-ink-muted">Status</span>
              <select value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)} className={inputCls}>
                <option value="current">All but ended</option>
                <option value="attention">Needs attention ({attentionCount})</option>
                {STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                <option value="all">Everything</option>
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium uppercase tracking-wide text-ink-muted">Site</span>
              <select value={site} onChange={(e) => setSite(e.target.value)} className={inputCls}>
                <option value="">All sites</option>
                {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                <option value="none">No site set</option>
              </select>
            </label>
            <button type="button" onClick={exportCsv} disabled={!filtered.length}
              className="inline-flex h-10 items-center gap-1.5 rounded-md border border-border bg-card px-4 text-sm font-medium text-ink-muted transition hover:bg-content hover:text-ink disabled:opacity-50">
              <Download className="size-4" /> CSV
            </button>
          </div>

          {loaded && services.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-card px-4 py-10 text-center">
              <p className="text-sm text-ink">No subscriptions yet.</p>
              <p className="max-w-md text-sm text-ink-muted">Add them one at a time, fill one in from a receipt or invoice, or let Find in Gmail look through your receipts for them.</p>
              <div className="flex flex-wrap justify-center gap-2">
                <Button onClick={() => setEditing({ service: null })}><Plus className="size-4" /> Add subscription</Button>
                <Button variant="secondary" onClick={() => setModal('receipt')}><Receipt className="size-4" /> From a receipt</Button>
                <Button variant="secondary" onClick={() => setTab('found')}><Mail className="size-4" /> Find in Gmail</Button>
              </div>
            </div>
          ) : (
            <>
              {/* Phones: cards */}
              <div className="flex flex-col gap-3 md:hidden" data-testid="subs-cards">
                {!loaded ? <p className="py-8 text-center text-sm text-ink-muted">Loading…</p>
                  : filtered.length === 0 ? <p className="rounded-lg border border-border bg-card px-4 py-8 text-center text-sm text-ink-muted">Nothing matches.</p>
                    : filtered.map(({ s, flags, next }) => (
                      <button key={s.id} type="button" onClick={() => setOpenId(s.id)}
                        className={cn('flex flex-col gap-1.5 rounded-lg border bg-card p-4 text-left transition hover:bg-content', flags.some((f) => f.level === 'danger') ? 'border-danger/40' : 'border-border')}>
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-medium text-ink">{s.name}</span>
                          <StatusPill status={s.status} />
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-muted">
                          <CategoryChip category={catById.get(s.category_id ?? '')} />
                          {s.vendor && <span>{s.vendor}</span>}
                        </div>
                        <div className="flex items-end justify-between gap-2 text-sm">
                          {dateCell(next)}
                          <span className="text-right tabular-nums text-ink">{costText(s)}</span>
                        </div>
                        {flags.length > 0 && <span className={cn('inline-flex items-center gap-1 text-xs font-medium', flags.some((f) => f.level === 'danger') ? 'text-danger' : 'text-warn')}><AlertTriangle className="size-3.5" /> {flags[0].text}{flags.length > 1 ? ` (+${flags.length - 1})` : ''}</span>}
                      </button>
                    ))}
              </div>

              {/* Larger screens: table */}
              <div className="hidden overflow-x-auto rounded-lg border border-border bg-card md:block">
                <table className="w-full min-w-[1000px] text-sm" data-testid="subs-table">
                  <thead className="border-b border-border bg-content text-left text-xs uppercase tracking-wide text-ink-muted">
                    <tr>
                      <th className="px-4 py-3 font-medium">Subscription</th>
                      <th className="px-4 py-3 font-medium">Category</th>
                      <th className="px-4 py-3 font-medium">Sites</th>
                      <th className="px-4 py-3 text-right font-medium">Cost</th>
                      <th className="px-4 py-3 font-medium">Next date</th>
                      <th className="px-4 py-3 font-medium">Alerts</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {!loaded ? (
                      <tr><td colSpan={7} className="px-4 py-8 text-center text-sm text-ink-muted">Loading…</td></tr>
                    ) : filtered.length === 0 ? (
                      <tr><td colSpan={7} className="px-4 py-8 text-center text-sm text-ink-muted">Nothing matches.</td></tr>
                    ) : filtered.map(({ s, flags, next }) => {
                      const m = monthlyCost(s)
                      return (
                        <tr key={s.id} onClick={() => setOpenId(s.id)} className="cursor-pointer border-t border-border align-top hover:bg-content">
                          <td className="px-4 py-3">
                            <div className="font-medium text-ink">{s.name}</div>
                            <div className="text-xs text-ink-muted">{[s.vendor, s.plan].filter(Boolean).join(' · ')}{s.extra_lines.length ? ` +${s.extra_lines.length} more` : ''}</div>
                            {flags.length > 0 && (
                              <div className={cn('mt-1 flex items-center gap-1 text-xs font-medium', flags.some((f) => f.level === 'danger') ? 'text-danger' : 'text-warn')}>
                                <AlertTriangle className="size-3.5 shrink-0" /> {flags[0].text}{flags.length > 1 ? ` (+${flags.length - 1} more)` : ''}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3"><CategoryChip category={catById.get(s.category_id ?? '')} /></td>
                          <td className="max-w-48 px-4 py-3 text-ink-muted">{sitesText(s, siteNames)}</td>
                          <td className="px-4 py-3 text-right">
                            <div className="tabular-nums text-ink">{s.cost != null ? usd(s.cost) : <span className="text-ink-subtle">None</span>}</div>
                            <div className="text-xs text-ink-muted">{s.cost != null ? CYCLES.find((c) => c.key === s.billing_cycle)?.label : ''}{m != null && s.billing_cycle !== 'monthly' ? ` · ${usd(m)}/mo` : ''}</div>
                          </td>
                          <td className="px-4 py-3">{dateCell(next)}</td>
                          <td className="px-4 py-3">{alertCell(s)}</td>
                          <td className="px-4 py-3"><StatusPill status={s.status} /></td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}

      {tab === 'upcoming' && <UpcomingView services={services} categories={categories} today={today} onOpen={setOpenId} />}
      {tab === 'spend' && <SpendView services={services} categories={categories} sites={sites} />}
      {tab === 'found' && (
        <GmailPanel categories={categories} isSuperAdmin={isSuperAdmin(profile?.email)} onAdd={onAddFound} onCountChange={setFoundCount} />
      )}

      {editing && profile && (
        <ServiceEditor
          service={editing.service}
          prefill={editing.prefill}
          attachFile={editing.file}
          foundId={editing.foundId}
          accountId={profile.account_id}
          meId={profile.id}
          users={users}
          sites={sites}
          categories={categories}
          settings={settings}
          vendors={vendors}
          onClose={() => setEditing(null)}
          onSaved={(id, note) => {
            const wasFound = !!editing.foundId
            setEditing(null)
            setNotice(note)
            void load()
            if (wasFound) void subscriptions.found().then(({ data }) => setFoundCount(data.filter((f) => f.status === 'new' && f.is_subscription).length))
            if (!wasFound) setOpenId(id)
          }}
        />
      )}
      {openId && profile && !editing && (
        <ServiceDetail
          key={openId}
          serviceId={openId}
          accountId={profile.account_id}
          users={users}
          siteNames={siteNames}
          categories={categories}
          settings={settings}
          onClose={() => setOpenId(null)}
          onEdit={(s) => setEditing({ service: s })}
          onChanged={() => void load()}
          onDeleted={(note) => { setOpenId(null); setNotice(note); void load() }}
        />
      )}
      {modal === 'categories' && profile && (
        <CategoriesModal accountId={profile.account_id} categories={categories} counts={usage} onClose={() => setModal(null)} onChanged={() => void load()} />
      )}
      {modal === 'settings' && profile && (
        <AlertSettingsModal accountId={profile.account_id} settings={settings} users={users} onClose={() => setModal(null)}
          onSaved={() => { setModal(null); setNotice('Alert settings saved.'); void loadSettings() }} />
      )}
      {modal === 'receipt' && <ReceiptReader onClose={() => setModal(null)} onRead={(x, file) => fromExtracted(x, file)} />}
    </div>
  )
}
