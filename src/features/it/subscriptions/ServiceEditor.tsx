import { useMemo, useState } from 'react'
import { BellOff, Plus, Trash2, X } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/utils'
import type { AccountUser } from '@/lib/queries/account'
import { subscriptions, type Category, type Service, type ServiceInsert, type Site, type SubsSettings } from '@/lib/queries/subscriptions'
import { type Alert, alertTimeline, cancelBy, keyDate, localNow, monthsBetween, addDays, type ServiceDates } from './schedule'
import { type AlertRow, type Form, type LineRow, TEXT, type TextKey } from './form'
import {
  ANCHORS, CYCLES, fmtLongDay, fmtTime, KEY_TEXT, monthlyCost, newAlertId, STATUSES, usd, whenText, daysUntil,
} from './logic'
import { Field, PeoplePicker, Section } from './parts'
import { areaCls, inputCls, smallInputCls } from './styles'



const num = (s: string) => (s.trim() === '' ? null : Number(s))
const nul = (s: string) => (s.trim() ? s.trim() : null)
const isDate = (s: string) => !s || /^\d{4}-\d{2}-\d{2}$/.test(s)

function domainOf(v: string): string {
  const s = v.trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0]
  return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(s) ? s : ''
}

export function ServiceEditor({ service, prefill, accountId, meId, users, sites, categories, settings, vendors, attachFile, foundId, onClose, onSaved }: {
  service: Service | null
  prefill?: Partial<Form>
  accountId: string
  meId: string
  users: AccountUser[]
  sites: Site[]
  categories: Category[]
  settings: SubsSettings | null
  vendors: string[]
  attachFile?: File | null
  foundId?: string | null
  onClose: () => void
  onSaved: (id: string, note: string) => void
}) {
  const editing = !!service
  const tz = settings?.timezone ?? 'America/Chicago'
  const defaultTime = (settings?.default_send_time ?? '08:00').slice(0, 5)
  const [f, setF] = useState<Form>(() => {
    const base = Object.fromEntries(TEXT.map((k) => [k, ''])) as Record<TextKey, string>
    if (service) {
      for (const k of TEXT) base[k] = service[k] == null ? '' : String(service[k])
      return {
        ...base,
        auto_renew: service.auto_renew, all_sites: service.all_sites, location_ids: service.location_ids,
        watcher_ids: service.watcher_ids, watcher_emails: service.watcher_emails, alerts_paused: service.alerts_paused,
        extra_lines: service.extra_lines.map((l) => ({ key: newAlertId(), plan: l.plan ?? '', quantity: l.quantity != null ? String(l.quantity) : '', unit_label: l.unit_label ?? '' })),
        alerts: service.alerts.map((a) => ({
          id: a.id, anchor: a.anchor, days_before: String(a.days_before ?? 0), send_on: a.send_on ?? '', time: a.time, note: a.note ?? '', enabled: a.enabled !== false,
        })),
      }
    }
    const defaults = settings?.default_alerts?.length ? settings.default_alerts : [30, 14, 7, 1].map((d) => ({ anchor: 'key' as const, days_before: d }))
    return {
      ...base, status: 'active', billing_cycle: 'monthly', owner_id: meId,
      auto_renew: true, all_sites: false, location_ids: [], watcher_ids: [meId], watcher_emails: [], alerts_paused: false, extra_lines: [],
      alerts: defaults.map((d) => ({ id: newAlertId(), anchor: d.anchor, days_before: String(d.days_before), send_on: '', time: defaultTime, note: '', enabled: true })),
      ...prefill,
    }
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }))
  const now = localNow(tz)

  // The form's dates as the schedule rules read them, for the live previews.
  const dates: ServiceDates = useMemo(() => ({
    status: f.status, billing_cycle: f.billing_cycle, cycle_months: num(f.cycle_months),
    start_date: nul(f.start_date), end_date: nul(f.end_date), renewal_date: nul(f.renewal_date), trial_end_date: nul(f.trial_end_date),
    term_months: num(f.term_months), auto_renew: f.auto_renew, cancel_notice_days: num(f.cancel_notice_days),
  }), [f])
  const key = keyDate(dates, now.date)
  const cb = cancelBy(dates)
  const derivedTerm = f.start_date && f.end_date && f.end_date >= f.start_date ? monthsBetween(f.start_date, addDays(f.end_date, 1)) : null
  const perMonth = monthlyCost({ cost: num(f.cost), billing_cycle: f.billing_cycle, cycle_months: num(f.cycle_months) })
  const asAlerts: Alert[] = f.alerts.map((a) => ({
    id: a.id, anchor: a.anchor, days_before: Number(a.days_before) || 0, send_on: a.send_on || null, time: a.time, note: a.note, enabled: a.enabled,
  }))
  const timeline = new Map(alertTimeline(dates, asAlerts, now).map((p) => [p.alert.id, p]))

  const setLine = (key: string, patch: Partial<LineRow>) => set('extra_lines', f.extra_lines.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  const addLine = () => set('extra_lines', [...f.extra_lines, { key: newAlertId(), plan: '', quantity: '', unit_label: '' }])

  const setAlert = (id: string, patch: Partial<AlertRow>) => set('alerts', f.alerts.map((a) => (a.id === id ? { ...a, ...patch } : a)))
  const addAlert = (anchor: Alert['anchor'] = 'key', days = '7') =>
    set('alerts', [...f.alerts, { id: newAlertId(), anchor, days_before: days, send_on: anchor === 'date' ? now.date : '', time: defaultTime, note: '', enabled: true }])

  const save = async () => {
    setError(null)
    if (!f.name.trim()) return setError('Give the subscription a name.')
    const bad = (s: string, int = false, max = 10_000_000) => s.trim() !== '' && (!Number.isFinite(Number(s)) || Number(s) < 0 || Number(s) > max || (int && !Number.isInteger(Number(s))))
    if (bad(f.cost)) return setError('The cost must be a number, zero or more.')
    if ([f.quantity, ...f.extra_lines.map((l) => l.quantity)].some((q) => bad(q, true, 1_000_000) || q.trim() === '0')) return setError('Each quantity must be a whole number above zero.')
    if (f.billing_cycle === 'custom' && !(Number(f.cycle_months) >= 1 && Number(f.cycle_months) <= 120)) return setError('Say how many months one billing cycle is (1 to 120).')
    if (bad(f.cancel_notice_days, true, 730)) return setError('Notice to cancel must be a whole number of days, 730 or less.')
    if (f.term_months && (bad(f.term_months, true, 120) || f.term_months.trim() === '0')) return setError('The contract term must be 1 to 120 months.')
    if (![f.start_date, f.end_date, f.renewal_date, f.trial_end_date].every(isDate)) return setError('Check the dates.')
    if (f.start_date && f.end_date && f.end_date < f.start_date) return setError('The term end is before the start date.')
    if (/\d{5,}/.test(f.payment_method.replace(/[\s-]/g, ''))) return setError('For how it\'s paid, enter at most the last four digits of a card or account.')
    for (const a of f.alerts) {
      if (a.anchor === 'date' ? !a.send_on : !(Number(a.days_before) >= 0 && Number(a.days_before) <= 730 && Number.isInteger(Number(a.days_before)))) {
        return setError(a.anchor === 'date' ? 'Pick a day for each set-date alert.' : 'Alerts go 0 to 730 days before their date.')
      }
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(a.time)) return setError('Each alert needs a time.')
    }
    const term = num(f.term_months) ?? (derivedTerm && derivedTerm >= 1 && derivedTerm <= 120 ? derivedTerm : null)
    const row: Omit<ServiceInsert, 'account_id'> = {
      name: f.name.trim(),
      vendor: nul(f.vendor), vendor_website: nul(f.vendor_website),
      vendor_domain: nul(f.vendor_domain) ? domainOf(f.vendor_domain) || null : domainOf(f.vendor_website) || null,
      category_id: nul(f.category_id), status: f.status, description: nul(f.description), plan: nul(f.plan),
      quantity: num(f.quantity), unit_label: nul(f.unit_label), cost: num(f.cost),
      billing_cycle: f.billing_cycle, cycle_months: f.billing_cycle === 'custom' ? num(f.cycle_months) : null,
      payment_method: nul(f.payment_method), gl_code: nul(f.gl_code), account_number: nul(f.account_number), contract_number: nul(f.contract_number),
      login_url: nul(f.login_url), login_username: nul(f.login_username), owner_id: nul(f.owner_id),
      start_date: nul(f.start_date), end_date: nul(f.end_date), term_months: term, renewal_date: nul(f.renewal_date),
      trial_end_date: nul(f.trial_end_date), auto_renew: f.auto_renew, cancel_notice_days: num(f.cancel_notice_days),
      all_sites: f.all_sites, location_ids: f.all_sites ? f.location_ids.filter((id) => id === hq?.id) : f.location_ids,
      support_phone: nul(f.support_phone), support_email: nul(f.support_email), support_url: nul(f.support_url),
      rep_name: nul(f.rep_name), rep_email: nul(f.rep_email), rep_phone: nul(f.rep_phone), notes: nul(f.notes),
      watcher_ids: f.watcher_ids, watcher_emails: f.watcher_emails, alerts_paused: f.alerts_paused,
      extra_lines: f.extra_lines
        .filter((l) => l.plan.trim() || l.quantity.trim() || l.unit_label.trim())
        .map((l) => ({ plan: l.plan.trim().slice(0, 160), quantity: num(l.quantity), unit_label: l.unit_label.trim().slice(0, 60) })),
      alerts: asAlerts.map((a) => ({
        id: a.id, anchor: a.anchor, time: a.time, enabled: a.enabled !== false,
        ...(a.anchor === 'date' ? { send_on: a.send_on } : { days_before: a.days_before }),
        ...(a.note?.trim() ? { note: a.note.trim().slice(0, 1000) } : {}),
      })),
    }
    setSaving(true)
    if (editing) {
      const { error: e } = await subscriptions.update(service.id, row)
      setSaving(false)
      if (e) return setError(e.message)
      onSaved(service.id, `${row.name} was saved.`)
      return
    }
    const { data, error: e } = await subscriptions.create({
      ...row, account_id: accountId, source: foundId ? 'gmail' : attachFile ? 'receipt' : 'manual',
    })
    if (e || !data) { setSaving(false); return setError(e?.message ?? "Couldn't save it.") }
    let note = `${row.name} was added.`
    if (attachFile) {
      const up = await subscriptions.upload(accountId, data.id, attachFile, 'receipt')
      if (up.error) note += ` The receipt didn't attach (${up.error.message}); add it from the subscription.`
    }
    if (foundId) await subscriptions.setFound(foundId, { status: 'added', service_id: data.id })
    setSaving(false)
    onSaved(data.id, note)
  }

  const hq = sites.find((s) => s.hq)
  const carWashes = sites.filter((s) => !s.hq)
  const toggleSite = (id: string) => set('location_ids', f.location_ids.includes(id) ? f.location_ids.filter((x) => x !== id) : [...f.location_ids, id])
  const liveCats = categories.filter((c) => !c.archived || c.id === f.category_id)

  return (
    <Modal open onClose={onClose} size="xl" title={editing ? `Edit ${service.name}` : 'Add a subscription'}
      description={editing ? undefined : 'Everything about one service IT pays for. Only the name is required; fill in what you know.'}>
      <div className="flex flex-col gap-7" data-testid="subs-editor">
        {(attachFile || foundId) && !editing && (
          <p className="rounded-md bg-accent-soft px-3 py-2 text-sm text-ink">
            Filled in from {foundId ? 'your Gmail' : 'the receipt'}. Check each field before saving{attachFile ? '; the receipt is attached when you save' : ''}.
          </p>
        )}

        <Section title="The service">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Name" hint="What IT calls it, e.g. Spot AI cameras or Spectrum fiber, MW12">
              <input autoFocus value={f.name} onChange={(e) => set('name', e.target.value)} className={inputCls} data-testid="subs-name" />
            </Field>
            <Field label="Vendor">
              <input value={f.vendor} onChange={(e) => set('vendor', e.target.value)} list="subs-vendors" className={inputCls} />
              <datalist id="subs-vendors">{vendors.map((v) => <option key={v} value={v} />)}</datalist>
            </Field>
            <Field label="Category">
              <select value={f.category_id} onChange={(e) => set('category_id', e.target.value)} className={inputCls}>
                <option value="">No category</option>
                {liveCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            <Field label="Status">
              <select value={f.status} onChange={(e) => set('status', e.target.value)} className={inputCls}>
                {STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
            </Field>
            <Field label="What it's for" className="sm:col-span-2">
              <input value={f.description} onChange={(e) => set('description', e.target.value)} placeholder="One line, for someone who's never heard of it" className={inputCls} />
            </Field>
            {/* Plan lines: the first is plan / quantity / unit_label, the rest extra_lines. */}
            <div className="flex flex-col gap-2 sm:col-span-2" data-testid="subs-lines">
              <div className="hidden grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.5fr)_2.25rem] gap-3 sm:grid">
                {['Plan or tier', 'Quantity', 'Of'].map((h) => <span key={h} className="text-xs font-medium uppercase tracking-wide text-ink-muted">{h}</span>)}
              </div>
              {[{ key: 'first', plan: f.plan, quantity: f.quantity, unit_label: f.unit_label }, ...f.extra_lines].map((l, i) => {
                const change = (patch: Partial<LineRow>) => {
                  if (i > 0) return setLine(l.key, patch)
                  setF((p) => ({ ...p, ...(patch.plan !== undefined ? { plan: patch.plan } : {}), ...(patch.quantity !== undefined ? { quantity: patch.quantity } : {}), ...(patch.unit_label !== undefined ? { unit_label: patch.unit_label } : {}) }))
                }
                return (
                  <div key={l.key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2.25rem] gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.5fr)_2.25rem]">
                    <input aria-label={`Plan or tier, line ${i + 1}`} value={l.plan} onChange={(e) => change({ plan: e.target.value })} placeholder="Plan or tier" className={`${inputCls} col-span-3 sm:col-span-1`} data-testid={`subs-line-plan-${i}`} />
                    <input aria-label={`Quantity, line ${i + 1}`} inputMode="numeric" value={l.quantity} onChange={(e) => change({ quantity: e.target.value })} placeholder="Quantity" className={inputCls} data-testid={`subs-line-qty-${i}`} />
                    <input aria-label={`Of, line ${i + 1}`} value={l.unit_label} onChange={(e) => change({ unit_label: e.target.value })} placeholder="seats, cameras…" className={inputCls} data-testid={`subs-line-of-${i}`} />
                    {i > 0 ? (
                      <button type="button" onClick={() => set('extra_lines', f.extra_lines.filter((x) => x.key !== l.key))} aria-label={`Remove line ${i + 1}`}
                        className="flex h-10 items-center justify-center rounded-md text-ink-muted hover:bg-content hover:text-danger"><X className="size-4" /></button>
                    ) : <span />}
                  </div>
                )
              })}
              {f.extra_lines.length < 19 && (
                <button type="button" onClick={addLine} data-testid="subs-add-line"
                  className="inline-flex items-center gap-1 self-start text-sm font-medium text-accent hover:underline"><Plus className="size-4" /> Add line</button>
              )}
            </div>
          </div>
        </Section>

        <Section title="Cost and billing">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="Cost per billing cycle" hint={perMonth != null && f.billing_cycle !== 'monthly' ? `About ${usd(perMonth)} a month, ${usd(perMonth * 12)} a year` : perMonth != null ? `${usd(perMonth * 12)} a year` : 'All units, after discounts'}>
              <input inputMode="decimal" value={f.cost} onChange={(e) => set('cost', e.target.value)} placeholder="0.00" className={inputCls} data-testid="subs-cost" />
            </Field>
            <Field label="Bills">
              <select value={f.billing_cycle} onChange={(e) => set('billing_cycle', e.target.value)} className={inputCls}>
                {CYCLES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
              </select>
            </Field>
            {f.billing_cycle === 'custom' ? (
              <Field label="Every how many months"><input inputMode="numeric" value={f.cycle_months} onChange={(e) => set('cycle_months', e.target.value)} className={inputCls} /></Field>
            ) : (
              <Field label="Paid with" hint="Card brand and last four, or ACH / invoice. Never a whole card number.">
                <input value={f.payment_method} onChange={(e) => set('payment_method', e.target.value)} placeholder="Amex ending 1004" className={inputCls} />
              </Field>
            )}
            {f.billing_cycle === 'custom' && (
              <Field label="Paid with" hint="Last four only.">
                <input value={f.payment_method} onChange={(e) => set('payment_method', e.target.value)} placeholder="Amex ending 1004" className={inputCls} />
              </Field>
            )}
            <Field label="Account number"><input value={f.account_number} onChange={(e) => set('account_number', e.target.value)} className={inputCls} /></Field>
            <Field label="Contract number"><input value={f.contract_number} onChange={(e) => set('contract_number', e.target.value)} className={inputCls} /></Field>
            <Field label="GL code"><input value={f.gl_code} onChange={(e) => set('gl_code', e.target.value)} className={inputCls} /></Field>
          </div>
        </Section>

        <Section title="Dates and renewal">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="Started"><input type="date" value={f.start_date} onChange={(e) => set('start_date', e.target.value)} className={inputCls} /></Field>
            <Field label="Term ends" hint="The end of the contract, if it has one">
              <input type="date" value={f.end_date} onChange={(e) => set('end_date', e.target.value)} className={inputCls} data-testid="subs-end" />
            </Field>
            <Field label="Contract term, months" hint={!f.term_months && derivedTerm ? `About ${derivedTerm} from the dates` : 'Used to move a term on when it renews'}>
              <input inputMode="numeric" value={f.term_months} onChange={(e) => set('term_months', e.target.value)} placeholder={derivedTerm ? String(derivedTerm) : ''} className={inputCls} />
            </Field>
            <Field label="Next renewal or bill date"><input type="date" value={f.renewal_date} onChange={(e) => set('renewal_date', e.target.value)} className={inputCls} data-testid="subs-renewal" /></Field>
            <Field label="Notice to cancel, days" hint="How long before it renews you must cancel">
              <input inputMode="numeric" value={f.cancel_notice_days} onChange={(e) => set('cancel_notice_days', e.target.value)} placeholder="0" className={inputCls} />
            </Field>
            {(f.status === 'trial' || f.trial_end_date) && (
              <Field label="Trial ends"><input type="date" value={f.trial_end_date} onChange={(e) => set('trial_end_date', e.target.value)} className={inputCls} /></Field>
            )}
          </div>
          <label className="flex items-center gap-2 text-sm text-ink">
            <input type="checkbox" checked={f.auto_renew} onChange={(e) => set('auto_renew', e.target.checked)} className="size-4 accent-accent" />
            Renews by itself unless someone cancels it
          </label>
          <div className="rounded-md bg-content px-3 py-2 text-sm text-ink" data-testid="subs-key-preview">
            {key ? (
              <>Key date: <strong>{KEY_TEXT[key.kind]} {fmtLongDay(key.date)}</strong> ({whenText(daysUntil(key.date, now.date))}).{cb && key.kind !== 'cancel_by' ? ` Last day to cancel: ${fmtLongDay(cb)}.` : ''}</>
            ) : f.auto_renew && ['monthly', 'quarterly', 'usage'].includes(f.billing_cycle) && !f.end_date
              ? 'No key date: it renews every cycle with no notice needed. Add a term end or a notice period if it has one.'
              : 'No key date yet. Add a renewal or end date so alerts have something to count from.'}
          </div>
        </Section>

        <Section title="Sites">
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {hq && (
              <label className="flex items-center gap-2 text-sm font-medium text-ink">
                <input type="checkbox" checked={f.location_ids.includes(hq.id)} onChange={() => toggleSite(hq.id)} className="size-4 accent-accent" data-testid="subs-site-hq" />
                HQ
              </label>
            )}
            <label className="flex items-center gap-2 text-sm font-medium text-ink">
              <input type="checkbox" checked={f.all_sites} onChange={(e) => set('all_sites', e.target.checked)} className="size-4 accent-accent" />
              Every site
            </label>
          </div>
          {!f.all_sites && (
            <>
              <p className="text-xs text-ink-subtle">Or pick the sites it covers.</p>
              <div className="grid max-h-48 grid-cols-2 gap-x-4 gap-y-1.5 overflow-y-auto rounded-md border border-border p-3 sm:grid-cols-3 lg:grid-cols-4">
                {carWashes.map((s) => (
                  <label key={s.id} className="flex items-center gap-2 text-sm text-ink">
                    <input type="checkbox" checked={f.location_ids.includes(s.id)} onChange={() => toggleSite(s.id)} className="size-4 accent-accent" />
                    <span className="truncate">{s.name}</span>
                  </label>
                ))}
              </div>
            </>
          )}
        </Section>

        <Section title="Alerts and who gets them">
          <PeoplePicker users={users} ids={f.watcher_ids} emails={f.watcher_emails} testId="subs-watchers"
            onChange={(ids, emails) => setF((p) => ({ ...p, watcher_ids: ids, watcher_emails: emails }))} />
          <div className="flex flex-col gap-2" data-testid="subs-alerts">
            {f.alerts.length === 0 && <p className="text-sm text-ink-muted">No alerts. Add one to get an email before a date.</p>}
            {f.alerts.map((a) => {
              const t = timeline.get(a.id)
              const status = !a.enabled ? 'Off'
                : !t ? (a.anchor === 'date' ? 'Pick a day' : `No ${ANCHORS.find((x) => x.key === a.anchor)?.label.toLowerCase()} to count from yet`)
                  : t.state === 'scheduled' ? `Goes ${fmtLongDay(t.sendDate)} at ${fmtTime(t.time)}`
                    : t.state === 'due' ? 'Goes on the next run (within 15 minutes of saving)'
                      : t.state === 'skipped' ? 'Already past, so it won\'t go this time'
                        : 'Its date has gone by'
              return (
                <div key={a.id} className={cn('flex flex-col gap-2 rounded-md border border-border p-3', !a.enabled && 'opacity-60')}>
                  <div className="flex flex-wrap items-center gap-2 text-sm text-ink">
                    {a.anchor !== 'date' ? (
                      <>
                        <input aria-label="Days before" inputMode="numeric" value={a.days_before} onChange={(e) => setAlert(a.id, { days_before: e.target.value })} className={cn(smallInputCls, 'w-16')} />
                        <span>days before</span>
                      </>
                    ) : <span>On</span>}
                    <select aria-label="Counts from" value={a.anchor} onChange={(e) => setAlert(a.id, { anchor: e.target.value as Alert['anchor'], send_on: e.target.value === 'date' && !a.send_on ? now.date : a.send_on })} className={smallInputCls}>
                      {ANCHORS.map((x) => <option key={x.key} value={x.key} title={x.hint}>{x.key === 'date' ? 'a set date' : `the ${x.label.toLowerCase()}`}</option>)}
                    </select>
                    {a.anchor === 'date' && <input type="date" aria-label="Day" value={a.send_on} onChange={(e) => setAlert(a.id, { send_on: e.target.value })} className={smallInputCls} />}
                    <span>at</span>
                    <input type="time" step={900} aria-label="Time" value={a.time} onChange={(e) => setAlert(a.id, { time: e.target.value.slice(0, 5) })} className={smallInputCls} />
                    <label className="ml-auto flex items-center gap-1.5 text-xs text-ink-muted">
                      <input type="checkbox" checked={a.enabled} onChange={(e) => setAlert(a.id, { enabled: e.target.checked })} className="size-4 accent-accent" /> On
                    </label>
                    <button type="button" onClick={() => set('alerts', f.alerts.filter((x) => x.id !== a.id))} aria-label="Remove alert"
                      className="rounded-md p-1.5 text-ink-muted hover:bg-content hover:text-danger"><Trash2 className="size-4" /></button>
                  </div>
                  <input value={a.note} onChange={(e) => setAlert(a.id, { note: e.target.value })} placeholder="Note in the email (optional), e.g. Ask for the multi-site price" className={inputCls} />
                  <span className={cn('text-xs', t?.state === 'skipped' || !t ? 'text-ink-subtle' : 'text-ink-muted')}>{status}</span>
                </div>
              )
            })}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => addAlert('key', '7')}><Plus className="size-4" /> Add an alert</Button>
              <Button size="sm" variant="secondary" onClick={() => addAlert('date')}><Plus className="size-4" /> Reminder on a set date</Button>
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm text-ink">
            <input type="checkbox" checked={f.alerts_paused} onChange={(e) => set('alerts_paused', e.target.checked)} className="size-4 accent-accent" />
            <BellOff className="size-4 text-ink-muted" /> Pause this subscription's alerts
          </label>
        </Section>

        <Section title="Access and support">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Sign-in page"><input value={f.login_url} onChange={(e) => set('login_url', e.target.value)} placeholder="https://" className={inputCls} /></Field>
            <Field label="Signs in as" hint="The username or email only. Keep passwords in the password manager.">
              <input value={f.login_username} onChange={(e) => set('login_username', e.target.value)} className={inputCls} />
            </Field>
            <Field label="Vendor website"><input value={f.vendor_website} onChange={(e) => set('vendor_website', e.target.value)} placeholder="https://" className={inputCls} /></Field>
            <Field label="Vendor email domain" hint="So Find in Gmail knows this one is already here">
              <input value={f.vendor_domain} onChange={(e) => set('vendor_domain', e.target.value)} placeholder={domainOf(f.vendor_website) || 'vendor.com'} className={inputCls} />
            </Field>
            <Field label="Support phone"><input value={f.support_phone} onChange={(e) => set('support_phone', e.target.value)} className={inputCls} /></Field>
            <Field label="Support email"><input type="email" value={f.support_email} onChange={(e) => set('support_email', e.target.value)} className={inputCls} /></Field>
            <Field label="Support website" className="sm:col-span-2"><input value={f.support_url} onChange={(e) => set('support_url', e.target.value)} placeholder="https://" className={inputCls} /></Field>
            <Field label="Account rep"><input value={f.rep_name} onChange={(e) => set('rep_name', e.target.value)} className={inputCls} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Rep phone"><input value={f.rep_phone} onChange={(e) => set('rep_phone', e.target.value)} className={inputCls} /></Field>
              <Field label="Rep email"><input type="email" value={f.rep_email} onChange={(e) => set('rep_email', e.target.value)} className={inputCls} /></Field>
            </div>
            <Field label="Owner" hint="The person responsible for it">
              <select value={f.owner_id} onChange={(e) => set('owner_id', e.target.value)} className={inputCls}>
                <option value="">No one</option>
                {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </Field>
          </div>
        </Section>

        <Section title="Notes">
          <textarea rows={3} value={f.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Anything else worth knowing" className={areaCls} />
        </Section>

        {error && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{error}</p>}
        <div className="sticky bottom-0 -mx-5 -mb-4 flex justify-end gap-2 border-t border-border bg-card px-5 py-3">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void save()} disabled={saving} data-testid="subs-save">{saving ? 'Saving…' : editing ? 'Save changes' : 'Add subscription'}</Button>
        </div>
      </div>
    </Modal>
  )
}
