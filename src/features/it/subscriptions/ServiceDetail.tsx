import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  AlertTriangle, BellOff, BellRing, Copy, Download, ExternalLink, Eye, FileText, Pencil, RotateCcw, Send, Trash2, Upload, XCircle,
} from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { dateTime } from '@/lib/format'
import { fnErrorMessage } from '@/lib/fnError'
import { cn } from '@/lib/utils'
import type { AccountUser } from '@/lib/queries/account'
import { subscriptions, type Category, type Service, type SubsEvent, type SubsFile, type SubsSend, type SubsSettings } from '@/lib/queries/subscriptions'
import { addDays, addMonths, alertTimeline, cancelBy, cycleMonths, localNow, shownDate } from './schedule'
import {
  anchorLabel, costText, CYCLES, FILE_KINDS, flagsOf, planLines, fmtDay, fmtLongDay, fmtTime, KEY_TEXT, monthlyCost, sitesText, STATUSES,
  usd, whenText, daysUntil,
} from './logic'
import { CategoryChip, Field, Section, StatusPill } from './parts'
import { areaCls, inputCls } from './styles'

const FIELD_LABELS: Record<string, string> = {
  name: 'name', vendor: 'vendor', vendor_website: 'vendor website', vendor_domain: 'vendor email domain', category_id: 'category',
  status: 'status', description: 'description', plan: 'plan', quantity: 'quantity', unit_label: 'unit', extra_lines: 'plan lines', cost: 'cost',
  billing_cycle: 'billing cycle', cycle_months: 'months per cycle', payment_method: 'payment method', gl_code: 'GL code',
  account_number: 'account number', contract_number: 'contract number', login_url: 'sign-in page', login_username: 'sign-in name',
  owner_name: 'owner', start_date: 'start date', end_date: 'term end', term_months: 'contract term', renewal_date: 'next renewal',
  trial_end_date: 'trial end', auto_renew: 'renews by itself', cancel_notice_days: 'notice to cancel', all_sites: 'every site',
  location_ids: 'sites', support_phone: 'support phone', support_email: 'support email', support_url: 'support website',
  rep_name: 'account rep', rep_email: 'rep email', rep_phone: 'rep phone', notes: 'notes', watcher_ids: 'who gets alerts',
  watcher_emails: 'who gets alerts', alerts: 'alerts', alerts_paused: 'alerts paused',
}

export function ServiceDetail({ serviceId, accountId, users, siteNames, categories, settings, onClose, onEdit, onChanged, onDeleted }: {
  serviceId: string
  accountId: string
  users: AccountUser[]
  siteNames: Map<string, string>
  categories: Category[]
  settings: SubsSettings | null
  onClose: () => void
  onEdit: (s: Service) => void
  onChanged: () => void
  onDeleted: (note: string) => void
}) {
  const [s, setS] = useState<Service | null>(null)
  const [files, setFiles] = useState<SubsFile[]>([])
  const [events, setEvents] = useState<SubsEvent[]>([])
  const [sends, setSends] = useState<SubsSend[]>([])
  const [missing, setMissing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [action, setAction] = useState<null | 'renewed' | 'cancel' | 'delete'>(null)
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null)
  const tz = settings?.timezone ?? 'America/Chicago'
  const now = localNow(tz)
  const today = now.date

  const load = useCallback(async () => {
    const [{ data: row }, { data: fs }, { data: ev }, { data: sd }] = await Promise.all([
      subscriptions.get(serviceId), subscriptions.files(serviceId), subscriptions.events(serviceId), subscriptions.sends(serviceId),
    ])
    if (!row) { setMissing(true); return }
    setS(row)
    setFiles(fs ?? [])
    setEvents(ev ?? [])
    setSends(sd ?? [])
  }, [serviceId])
  useEffect(() => { void load() }, [load])

  const run = async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
    setBusy(true)
    setError(null)
    const { error: e } = await fn()
    setBusy(false)
    if (e) { setError(e.message); return false }
    await load()
    onChanged()
    return true
  }

  if (missing) {
    return (
      <Modal open onClose={onClose} title="Subscription not found" size="sm">
        <p className="text-sm text-ink-muted">It was deleted, or you can't open it.</p>
      </Modal>
    )
  }
  if (!s) return <Modal open onClose={onClose} title="Loading…" size="sm"><p className="text-sm text-ink-muted">Loading…</p></Modal>

  const category = categories.find((c) => c.id === s.category_id) ?? null
  const userName = (id: string) => users.find((u) => u.id === id)?.name ?? 'Someone no longer here'
  const flags = flagsOf(s, today)
  const key = shownDate(s, today)
  const cb = cancelBy(s)
  const perMonth = monthlyCost(s)
  const timeline = alertTimeline(s, s.alerts, now)
  const costChanges = events.flatMap((e) => (e.kind === 'updated'
    ? ((e.data as { changes?: { f: string; from?: unknown; to?: unknown }[] })?.changes ?? []).filter((c) => c.f === 'cost').map((c) => ({ at: e.at, by: e.actor_name, from: c.from, to: c.to }))
    : []))

  const testAlert = async () => {
    setBusy(true)
    setError(null)
    const { data, error: e } = await subscriptions.testAlert(s.id)
    setBusy(false)
    if (e || !(data as { ok?: boolean })?.ok) {
      setError(await fnErrorMessage(e, data as { message?: string } | null, "Couldn't send the test."))
      return
    }
    setNotice(`A test alert was emailed to ${(data as { to?: string }).to}.`)
    void load()
  }
  const showPreview = async () => {
    setBusy(true)
    const { data, error: e } = await subscriptions.previewAlert(s.id)
    setBusy(false)
    if (e || !data) return setError(await fnErrorMessage(e, null, "Couldn't build the preview."))
    setPreview(data)
  }

  const kv = (label: string, value: ReactNode) => (value === null || value === undefined || value === '' ? null : (
    <div key={label} className="flex flex-col gap-0.5">
      <dt className="text-xs font-medium uppercase tracking-wide text-ink-muted">{label}</dt>
      <dd className="break-words text-sm text-ink">{value}</dd>
    </div>
  ))
  const ext = (href: string, text?: string) => (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent hover:underline">
      {text ?? href.replace(/^https?:\/\//, '').replace(/\/$/, '')} <ExternalLink className="size-3" />
    </a>
  )

  return (
    <Modal open onClose={onClose} size="xl" title={s.name} description={[s.vendor, s.plan].filter(Boolean).join(' · ') || undefined}>
      <div className="flex flex-col gap-6" data-testid="subs-detail">
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill status={s.status} />
          <CategoryChip category={category} />
          {s.alerts_paused && <span className="inline-flex items-center gap-1 text-xs text-ink-muted"><BellOff className="size-3.5" /> Alerts paused</span>}
          <div className="ml-auto flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => onEdit(s)} data-testid="subs-edit"><Pencil className="size-4" /> Edit</Button>
            {s.status !== 'cancelled' && s.status !== 'expired' && <Button size="sm" variant="secondary" onClick={() => setAction('renewed')}><RotateCcw className="size-4" /> Renewed</Button>}
            {s.status !== 'cancelled' && s.status !== 'expired'
              ? <Button size="sm" variant="secondary" onClick={() => setAction('cancel')}><XCircle className="size-4" /> Cancelled it</Button>
              : <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run(() => subscriptions.update(s.id, { status: 'active' }))}>Make active again</Button>}
            <Button size="sm" variant="ghost" onClick={() => setAction('delete')} aria-label="Delete subscription" title="Delete"><Trash2 className="size-4" /></Button>
          </div>
        </div>

        {action === 'renewed' && <RenewedForm s={s} today={today} busy={busy} onCancel={() => setAction(null)}
          onSave={async (patch) => { if (await run(() => subscriptions.update(s.id, patch))) { setAction(null); setNotice('Saved. The alerts now count from the new dates.') } }} />}
        {action === 'cancel' && <CancelForm s={s} today={today} busy={busy} onCancel={() => setAction(null)}
          onSave={async (until) => { if (await run(() => subscriptions.update(s.id, { status: 'cancelled', end_date: until, auto_renew: false }))) setAction(null) }} />}
        {action === 'delete' && (
          <div className="flex flex-col gap-3 rounded-md border border-danger/40 bg-danger-soft p-4">
            <p className="text-sm text-danger">Delete {s.name} with its files and activity log? This can't be undone. To keep the record, mark it cancelled instead.</p>
            <div className="flex gap-2">
              <Button size="sm" variant="danger" disabled={busy} data-testid="subs-delete-confirm" onClick={async () => {
                setBusy(true)
                const { error: e } = await subscriptions.remove(s.id)
                setBusy(false)
                if (e) return setError(e.message)
                onDeleted(`${s.name} was deleted.`)
              }}>Delete</Button>
              <Button size="sm" variant="secondary" onClick={() => setAction(null)}>Keep it</Button>
            </div>
          </div>
        )}

        {error && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{error}</p>}
        {notice && <p className="rounded-md bg-ok-soft px-3 py-2 text-sm text-ok" role="status">{notice}</p>}
        {flags.length > 0 && (
          <ul className="flex flex-col gap-1.5">
            {flags.map((fl, i) => (
              <li key={i} className={cn('flex items-start gap-2 rounded-md px-3 py-2 text-sm', fl.level === 'danger' ? 'bg-danger-soft text-danger' : 'bg-warn-soft text-warn')}>
                <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {fl.text}
              </li>
            ))}
          </ul>
        )}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Fact label="Cost" value={s.cost != null ? usd(s.cost) : 'Not entered'} sub={s.cost != null ? CYCLES.find((c) => c.key === s.billing_cycle)?.label : undefined} />
          <Fact label="Per year" value={perMonth != null ? usd(perMonth * 12) : '—'} sub={perMonth != null ? `${usd(perMonth)} a month` : s.billing_cycle === 'one_time' ? 'One-time purchase' : undefined} />
          <Fact label={key ? (key.tooLate ? 'Renews' : KEY_TEXT[key.kind]) : 'Key date'} value={key ? fmtDay(key.date) : 'None'} sub={key ? `${whenText(daysUntil(key.date, today))}${key.tooLate ? ', too late to cancel' : ''}` : 'Nothing to act on'}
            tone={key && daysUntil(key.date, today) <= 7 && daysUntil(key.date, today) >= 0 ? 'danger' : undefined} />
          <Fact label="Sites" value={s.all_sites || s.location_ids.length <= 1 ? sitesText(s, siteNames) : `${s.location_ids.length} sites`} sub={!s.all_sites && s.location_ids.length > 1 ? sitesText(s, siteNames, 3) : undefined} />
        </div>

        {s.description && <p className="text-sm text-ink-muted">{s.description}</p>}

        <Section title="Details">
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            {kv('Vendor', s.vendor && (s.vendor_website ? ext(s.vendor_website, s.vendor) : s.vendor))}
            {s.extra_lines.length > 0 && kv('Plans', <span className="flex flex-col">{planLines(s).map((l) => <span key={l}>{l}</span>)}</span>)}
            {!s.extra_lines.length && kv('Plan', s.plan)}
            {!s.extra_lines.length && kv('Quantity', s.quantity != null ? `${s.quantity}${s.unit_label ? ` ${s.unit_label}` : ''}${s.cost != null && s.quantity > 1 ? ` (${usd(s.cost / s.quantity)} each)` : ''}` : null)}
            {kv('Cost', costText(s))}
            {kv('Paid with', s.payment_method)}
            {kv('GL code', s.gl_code)}
            {kv('Account number', s.account_number && <CopyText text={s.account_number} />)}
            {kv('Contract number', s.contract_number && <CopyText text={s.contract_number} />)}
            {kv('Started', s.start_date && fmtDay(s.start_date))}
            {kv('Term ends', s.end_date && `${fmtDay(s.end_date)}${s.term_months ? ` (${s.term_months}-month term)` : ''}`)}
            {kv('Next renewal', s.renewal_date && fmtDay(s.renewal_date))}
            {kv('Trial ends', s.trial_end_date && fmtDay(s.trial_end_date))}
            {kv('Renews by itself', s.auto_renew ? 'Yes' : 'No')}
            {kv('Notice to cancel', s.cancel_notice_days ? `${s.cancel_notice_days} days${cb ? `, so cancel by ${fmtDay(cb)}` : ''}` : null)}
            {kv('Cancelled on', s.cancelled_on && fmtDay(s.cancelled_on))}
            {kv('Sites', sitesText(s, siteNames, 50))}
            {kv('Owner', s.owner_name)}
            {kv('Sign in', s.login_url ? <span>{ext(s.login_url)}{s.login_username ? <span className="text-ink-muted"> as {s.login_username}</span> : null}</span> : s.login_username)}
            {kv('Support', (s.support_phone || s.support_email || s.support_url) && (
              <span className="flex flex-col">
                {s.support_phone && <a href={`tel:${s.support_phone}`} className="text-accent hover:underline">{s.support_phone}</a>}
                {s.support_email && <a href={`mailto:${s.support_email}`} className="text-accent hover:underline">{s.support_email}</a>}
                {s.support_url && ext(s.support_url)}
              </span>
            ))}
            {kv('Account rep', (s.rep_name || s.rep_phone || s.rep_email) && (
              <span className="flex flex-col">
                {s.rep_name && <span>{s.rep_name}</span>}
                {s.rep_phone && <a href={`tel:${s.rep_phone}`} className="text-accent hover:underline">{s.rep_phone}</a>}
                {s.rep_email && <a href={`mailto:${s.rep_email}`} className="text-accent hover:underline">{s.rep_email}</a>}
              </span>
            ))}
          </dl>
          {s.notes && <p className="whitespace-pre-wrap rounded-md bg-content px-3 py-2 text-sm text-ink">{s.notes}</p>}
        </Section>

        <Section title="Alerts" action={
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void showPreview()}><Eye className="size-4" /> Preview email</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void testAlert()} data-testid="subs-test"><Send className="size-4" /> Send me a test</Button>
          </div>
        }>
          <div className="flex flex-wrap items-center gap-1.5 text-sm">
            <span className="text-ink-muted">Goes to:</span>
            {s.watcher_ids.length + s.watcher_emails.length === 0 ? <span className="text-warn">No one yet. Add people with Edit.</span> : (
              <>
                {s.watcher_ids.map((id) => <span key={id} className="rounded-full bg-content px-2.5 py-0.5 text-xs font-medium text-ink">{userName(id)}</span>)}
                {s.watcher_emails.map((e) => <span key={e} className="rounded-full bg-content px-2.5 py-0.5 text-xs font-medium text-ink">{e}</span>)}
              </>
            )}
          </div>
          {s.alerts.length === 0 ? <p className="text-sm text-ink-muted">No alerts set.</p> : (
            <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
              {s.alerts.map((a) => {
                const t = timeline.find((x) => x.alert.id === a.id)
                const what = a.anchor === 'date' ? `On ${a.send_on ? fmtDay(a.send_on) : '?'}` : `${a.days_before} day${a.days_before === 1 ? '' : 's'} before the ${anchorLabel(a.anchor).toLowerCase()}`
                const when = a.enabled === false ? 'Off'
                  : s.alerts_paused ? 'Paused'
                    : !t ? 'No date to count from'
                      : t.state === 'scheduled' ? `${fmtLongDay(t.sendDate)}, ${fmtTime(t.time)}`
                        : t.state === 'due' ? 'Going out now'
                          : t.state === 'skipped' ? 'Missed: set after its time' : 'Date has passed'
                return (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                    <span className="flex items-center gap-2 text-ink"><BellRing className="size-4 text-ink-muted" /> {what} at {fmtTime(a.time)}{a.note ? <span className="text-ink-muted">: {a.note}</span> : null}</span>
                    <span className={cn('text-xs', t?.state === 'scheduled' && a.enabled !== false && !s.alerts_paused ? 'font-medium text-ink' : 'text-ink-muted')}>{when}</span>
                  </li>
                )
              })}
            </ul>
          )}
          {sends.length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer text-ink-muted">Sent so far ({sends.length})</summary>
              <ul className="mt-2 flex flex-col gap-1">
                {sends.map((x) => (
                  <li key={x.id} className="flex flex-wrap gap-x-2 text-xs text-ink-muted">
                    <span className="tabular-nums">{dateTime(x.sent_at)}</span>
                    <span>{x.kind === 'test' ? 'Test' : x.kind === 'digest' ? 'Weekly overview' : `Alert for ${x.anchor_date ? fmtDay(x.anchor_date) : ''}`}</span>
                    <span>to {x.recipient}</span>
                    {!x.ok && <span className="text-danger">failed{x.error ? `: ${x.error}` : ''}</span>}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </Section>

        {costChanges.length > 0 && (
          <Section title="Price history">
            <ul className="flex flex-col gap-1 text-sm">
              {costChanges.map((c, i) => (
                <li key={i} className="flex flex-wrap gap-x-2">
                  <span className="text-ink-muted">{fmtDay(c.at.slice(0, 10))}</span>
                  <span className="text-ink">{c.from == null ? 'None' : usd(Number(c.from))} to {c.to == null ? 'none' : usd(Number(c.to))}</span>
                  {c.from != null && c.to != null && Number(c.from) > 0 && (
                    <span className={Number(c.to) > Number(c.from) ? 'text-danger' : 'text-ok'}>
                      ({Number(c.to) > Number(c.from) ? '+' : ''}{(((Number(c.to) - Number(c.from)) / Number(c.from)) * 100).toFixed(1)}%)
                    </span>
                  )}
                  {c.by && <span className="text-ink-muted">by {c.by}</span>}
                </li>
              ))}
            </ul>
          </Section>
        )}

        <Files s={s} accountId={accountId} files={files} busy={busy} onError={setError} onChanged={() => void load()} />

        <Activity s={s} accountId={accountId} events={events} categories={categories} onAdded={() => void load()} />
      </div>
      {preview && (
        <Modal open onClose={() => setPreview(null)} size="xl" title="Alert email preview" description={`Subject: ${preview.subject}`}>
          <iframe title="Alert email" srcDoc={preview.html} sandbox="" className="h-[70vh] w-full rounded-md border border-border bg-white" />
        </Modal>
      )}
    </Modal>
  )
}

function Fact({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'danger' }) {
  return (
    <div className="rounded-lg border border-border bg-content px-3 py-2.5">
      <div className="text-xs font-medium uppercase tracking-wide text-ink-muted">{label}</div>
      <div className={cn('mt-0.5 text-lg font-semibold tabular-nums', tone === 'danger' ? 'text-danger' : 'text-ink')}>{value}</div>
      {sub && <div className="text-xs text-ink-muted">{sub}</div>}
    </div>
  )
}

function CopyText({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="font-mono text-sm">{text}</span>
      <button type="button" aria-label="Copy" title="Copy" className="rounded p-0.5 text-ink-muted hover:bg-content hover:text-ink"
        onClick={() => { void navigator.clipboard?.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500) }}>
        <Copy className="size-3.5" />
      </button>
      {done && <span className="text-xs text-ok">Copied</span>}
    </span>
  )
}

// It was renewed by hand (or the dates moved): the new term end, renewal and price.
function RenewedForm({ s, today, busy, onCancel, onSave }: {
  s: Service
  today: string
  busy: boolean
  onCancel: () => void
  onSave: (patch: { end_date?: string | null; renewal_date?: string | null; cost?: number | null; status?: string }) => void
}) {
  const months = cycleMonths(s)
  const nextEnd = s.end_date ? addDays(addMonths(addDays(s.end_date, 1), s.term_months ?? 12), -1) : ''
  const nextRenewal = s.renewal_date && months ? addMonths(s.renewal_date, months) : ''
  const [end, setEnd] = useState(nextEnd)
  const [renewal, setRenewal] = useState(nextRenewal)
  const [cost, setCost] = useState(s.cost != null ? String(s.cost) : '')
  const bad = cost.trim() !== '' && (!Number.isFinite(Number(cost)) || Number(cost) < 0)
  return (
    <div className="flex flex-col gap-3 rounded-md border border-border bg-content p-4">
      <p className="text-sm font-medium text-ink">Renewed: the new dates and price</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {s.end_date && <Field label="Term now ends"><input type="date" value={end} onChange={(e) => setEnd(e.target.value)} className={inputCls} /></Field>}
        <Field label="Next renewal"><input type="date" value={renewal} min={today} onChange={(e) => setRenewal(e.target.value)} className={inputCls} /></Field>
        <Field label="Cost per cycle"><input inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} className={inputCls} /></Field>
      </div>
      <div className="flex gap-2">
        <Button size="sm" disabled={busy || bad} onClick={() => onSave({
          ...(s.end_date ? { end_date: end || null } : {}), renewal_date: renewal || null, cost: cost.trim() ? Number(cost) : null,
          ...(s.status === 'pending' || s.status === 'trial' ? { status: 'active' } : {}),
        })}>Save</Button>
        <Button size="sm" variant="secondary" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  )
}

function CancelForm({ s, today, busy, onCancel, onSave }: { s: Service; today: string; busy: boolean; onCancel: () => void; onSave: (until: string | null) => void }) {
  const [until, setUntil] = useState(s.end_date ?? s.renewal_date ?? today)
  return (
    <div className="flex flex-col gap-3 rounded-md border border-border bg-content p-4">
      <p className="text-sm text-ink">Mark {s.name} cancelled. Its alerts count down to the day service stops, then it moves to Ended.</p>
      <Field label="Service runs until" className="max-w-xs"><input type="date" value={until} onChange={(e) => setUntil(e.target.value)} className={inputCls} /></Field>
      <div className="flex gap-2">
        <Button size="sm" disabled={busy} onClick={() => onSave(until || null)}>Mark cancelled</Button>
        <Button size="sm" variant="secondary" onClick={onCancel}>Keep it</Button>
      </div>
    </div>
  )
}

function Files({ s, accountId, files, busy, onError, onChanged }: {
  s: Service
  accountId: string
  files: SubsFile[]
  busy: boolean
  onError: (m: string) => void
  onChanged: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [kind, setKind] = useState('contract')
  const [uploading, setUploading] = useState(false)
  const upload = async (list: FileList | null) => {
    if (!list?.length) return
    setUploading(true)
    for (const file of Array.from(list)) {
      if (file.size > 25 * 1024 * 1024) { onError(`${file.name} is over 25 MB.`); continue }
      const { error } = await subscriptions.upload(accountId, s.id, file, kind)
      if (error) onError(`${file.name}: ${error.message}`)
    }
    setUploading(false)
    if (input.current) input.current.value = ''
    onChanged()
  }
  const open = async (f: SubsFile, download: boolean) => {
    const url = await subscriptions.fileUrl(f.path, download ? f.name : undefined)
    if (url) window.open(url, '_blank', 'noopener')
  }
  return (
    <Section title="Files" action={
      <div className="flex items-center gap-2">
        <select aria-label="Kind of file" value={kind} onChange={(e) => setKind(e.target.value)} className="h-8 rounded-md border border-border bg-card px-2 py-0 text-sm text-ink">
          {FILE_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
        </select>
        <Button size="sm" variant="secondary" disabled={busy || uploading} onClick={() => input.current?.click()}><Upload className="size-4" /> {uploading ? 'Uploading…' : 'Upload'}</Button>
        <input ref={input} type="file" multiple className="hidden" onChange={(e) => void upload(e.target.files)} />
      </div>
    }>
      {files.length === 0 ? <p className="text-sm text-ink-muted">No files. Add the contract, invoices or renewal notices.</p> : (
        <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
          {files.map((f) => (
            <li key={f.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <FileText className="size-4 shrink-0 text-ink-muted" />
              <button type="button" onClick={() => void open(f, false)} className="min-w-0 flex-1 truncate text-left text-ink hover:underline">{f.name}</button>
              <span className="hidden text-xs text-ink-muted sm:inline">{FILE_KINDS.find((k) => k.key === f.kind)?.label} · {fmtDay(f.created_at.slice(0, 10))}{f.uploaded_by_name ? ` · ${f.uploaded_by_name}` : ''}</span>
              <button type="button" onClick={() => void open(f, true)} aria-label={`Download ${f.name}`} className="rounded p-1 text-ink-muted hover:bg-content hover:text-ink"><Download className="size-4" /></button>
              <button type="button" aria-label={`Remove ${f.name}`} className="rounded p-1 text-ink-muted hover:bg-content hover:text-danger"
                onClick={async () => { const { error } = await subscriptions.removeFile(f); if (error) onError(error.message); onChanged() }}>
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

function Activity({ s, accountId, events, categories, onAdded }: { s: Service; accountId: string; events: SubsEvent[]; categories: Category[]; onAdded: () => void }) {
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const show = (f: string, v: unknown): string => {
    if (v === null || v === undefined || v === '') return 'empty'
    if (f === 'cost') return usd(Number(v))
    if (f === 'category_id') return categories.find((c) => c.id === v)?.name ?? 'a removed category'
    if (f === 'status') return STATUSES.find((x) => x.key === v)?.label ?? String(v)
    if (f === 'billing_cycle') return CYCLES.find((x) => x.key === v)?.label.toLowerCase() ?? String(v)
    if (typeof v === 'boolean') return v ? 'yes' : 'no'
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return fmtDay(v)
    return String(v)
  }
  const describe = (e: SubsEvent): string => {
    const d = e.data as { changes?: { f: string; from?: unknown; to?: unknown }[]; source?: string }
    switch (e.kind) {
      case 'created': return d?.source === 'gmail' ? 'Added from Gmail' : d?.source === 'receipt' ? 'Added from a receipt' : 'Added'
      case 'updated': return (d?.changes ?? []).map((c) => ('from' in c
        ? `Changed ${FIELD_LABELS[c.f] ?? c.f} from ${show(c.f, c.from)} to ${show(c.f, c.to)}`
        : `Changed ${FIELD_LABELS[c.f] ?? c.f}`)).filter((x, i, all) => all.indexOf(x) === i).join('. ')
      case 'file_added': return `Added ${(e.data as { name?: string }).name ?? 'a file'}`
      case 'file_removed': return `Removed ${(e.data as { name?: string }).name ?? 'a file'}`
      default: return e.text ?? e.kind
    }
  }
  return (
    <Section title="Activity">
      <div className="flex gap-2">
        <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note: a call with the vendor, a quote, a decision…" className={areaCls} />
        <Button size="sm" className="shrink-0 self-end whitespace-nowrap" disabled={saving || !note.trim()} onClick={async () => {
          setSaving(true)
          const { error } = await subscriptions.addNote(accountId, s.id, note.trim().slice(0, 4000))
          setSaving(false)
          if (!error) { setNote(''); onAdded() }
        }}>Add note</Button>
      </div>
      <ul className="flex flex-col gap-2.5">
        {events.map((e) => (
          <li key={e.id} className="flex flex-col gap-0.5 text-sm">
            <span className={cn('text-ink', e.kind === 'note' && 'whitespace-pre-wrap rounded-md bg-content px-3 py-2')}>{describe(e)}</span>
            <span className="text-xs text-ink-muted">{dateTime(e.at)} · {e.actor_name ?? 'Operator'}</span>
          </li>
        ))}
      </ul>
    </Section>
  )
}
