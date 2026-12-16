import { useState } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/utils'
import type { AccountUser } from '@/lib/queries/account'
import { subscriptions, type Category, type DefaultAlert, type SubsSettings } from '@/lib/queries/subscriptions'
import { ANCHORS, COLORS, colorOf, SUGGESTED_CATEGORIES, TIME_ZONES, WEEKDAYS } from './logic'
import { CategoryIcon, Field, PeoplePicker, Section } from './parts'
import { ICONS } from './icons'
import { inputCls, smallInputCls } from './styles'

export function CategoriesModal({ accountId, categories, counts, onClose, onChanged }: {
  accountId: string
  categories: Category[]
  counts: Map<string, number>
  onClose: () => void
  onChanged: () => void
}) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  const [draft, setDraft] = useState({ name: '', color: 'blue', icon: 'tag' })
  const live = categories.filter((c) => !c.archived)
  const list = showArchived ? categories : live

  const run = async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
    setBusy(true)
    setError(null)
    const { error: e } = await fn()
    setBusy(false)
    if (e) setError(e.message.includes('subs_categories_name_unq') ? 'There is already a category with that name.' : e.message)
    onChanged()
    return !e
  }
  const move = async (c: Category, dir: -1 | 1) => {
    const i = live.findIndex((x) => x.id === c.id)
    const other = live[i + dir]
    if (!other) return
    // Spread the order out first so two rows never share a number.
    setBusy(true)
    await Promise.all(live.map((x, n) => subscriptions.updateCategory(x.id, { sort: (n + 1) * 10 })))
    await subscriptions.updateCategory(c.id, { sort: (i + dir + 1) * 10 })
    await subscriptions.updateCategory(other.id, { sort: (i + 1) * 10 })
    setBusy(false)
    onChanged()
  }
  const addSuggested = () => run(async () => {
    const have = new Set(categories.map((c) => c.name.toLowerCase()))
    for (const [i, [name, color, icon]] of SUGGESTED_CATEGORIES.entries()) {
      if (have.has(name.toLowerCase())) continue
      const { error: e } = await subscriptions.addCategory({ account_id: accountId, name, color, icon, sort: (i + 1) * 10 })
      if (e) return { error: e }
    }
    return { error: null }
  })

  return (
    <Modal open onClose={onClose} size="lg" title="Categories" description="Group subscriptions the way IT thinks about them. Archived categories stay on the subscriptions that use them.">
      <div className="flex flex-col gap-4" data-testid="subs-categories">
        {error && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{error}</p>}
        {live.length === 0 && (
          <div className="flex flex-col items-start gap-2 rounded-md bg-content p-4 text-sm text-ink">
            No categories yet.
            <Button size="sm" disabled={busy} onClick={() => void addSuggested()}>Add the suggested car wash categories</Button>
          </div>
        )}
        <ul className="flex flex-col gap-2">
          {list.map((c) => {
            const used = counts.get(c.id) ?? 0
            return (
              <li key={c.id} className={cn('flex flex-wrap items-center gap-2 rounded-md border border-border p-2', c.archived && 'opacity-60')}>
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full" style={{ background: `${colorOf(c.color)}22`, color: colorOf(c.color) }}>
                  <CategoryIcon icon={c.icon} className="size-4" />
                </span>
                <input defaultValue={c.name} aria-label="Name" className={cn(smallInputCls, 'min-w-40 flex-1')}
                  onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== c.name) void run(() => subscriptions.updateCategory(c.id, { name: v })) }} />
                <select aria-label="Color" value={c.color} onChange={(e) => void run(() => subscriptions.updateCategory(c.id, { color: e.target.value }))} className={smallInputCls}>
                  {Object.keys(COLORS).map((k) => <option key={k} value={k}>{k}</option>)}
                </select>
                <select aria-label="Icon" value={c.icon} onChange={(e) => void run(() => subscriptions.updateCategory(c.id, { icon: e.target.value }))} className={smallInputCls}>
                  {Object.keys(ICONS).map((k) => <option key={k} value={k}>{k}</option>)}
                </select>
                <span className="w-16 text-right text-xs text-ink-muted">{used} in use</span>
                {!c.archived && (
                  <>
                    <button type="button" aria-label="Move up" disabled={busy} onClick={() => void move(c, -1)} className="rounded p-1 text-ink-muted hover:bg-content hover:text-ink disabled:opacity-40"><ArrowUp className="size-4" /></button>
                    <button type="button" aria-label="Move down" disabled={busy} onClick={() => void move(c, 1)} className="rounded p-1 text-ink-muted hover:bg-content hover:text-ink disabled:opacity-40"><ArrowDown className="size-4" /></button>
                  </>
                )}
                {used > 0 || c.archived ? (
                  <button type="button" disabled={busy} onClick={() => void run(() => subscriptions.updateCategory(c.id, { archived: !c.archived }))}
                    className="rounded px-2 py-1 text-xs font-medium text-ink-muted hover:bg-content hover:text-ink">{c.archived ? 'Restore' : 'Archive'}</button>
                ) : (
                  <button type="button" aria-label={`Delete ${c.name}`} disabled={busy} onClick={() => void run(() => subscriptions.removeCategory(c.id))}
                    className="rounded p-1 text-ink-muted hover:bg-content hover:text-danger"><Trash2 className="size-4" /></button>
                )}
              </li>
            )
          })}
        </ul>
        {categories.some((c) => c.archived) && (
          <button type="button" onClick={() => setShowArchived((v) => !v)} className="self-start text-xs font-medium text-ink-muted hover:text-ink">
            {showArchived ? 'Hide archived' : `Show archived (${categories.filter((c) => c.archived).length})`}
          </button>
        )}
        <Section title="Add a category">
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Name" className="min-w-48 flex-1">
              <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. Car wash apps" className={inputCls} data-testid="subs-cat-name" />
            </Field>
            <Field label="Color">
              <select value={draft.color} onChange={(e) => setDraft({ ...draft, color: e.target.value })} className={inputCls}>
                {Object.keys(COLORS).map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
            </Field>
            <Field label="Icon">
              <select value={draft.icon} onChange={(e) => setDraft({ ...draft, icon: e.target.value })} className={inputCls}>
                {Object.keys(ICONS).map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
            </Field>
            <Button disabled={busy || !draft.name.trim()} data-testid="subs-cat-add" onClick={async () => {
              const sort = ((live[live.length - 1]?.sort ?? 0) + 10)
              if (await run(() => subscriptions.addCategory({ account_id: accountId, name: draft.name.trim(), color: draft.color, icon: draft.icon, sort }))) {
                setDraft({ name: '', color: draft.color, icon: 'tag' })
              }
            }}><Plus className="size-4" /> Add</Button>
          </div>
        </Section>
      </div>
    </Modal>
  )
}

export function AlertSettingsModal({ accountId, settings, users, onClose, onSaved }: {
  accountId: string
  settings: SubsSettings | null
  users: AccountUser[]
  onClose: () => void
  onSaved: () => void
}) {
  const [tz, setTz] = useState(settings?.timezone ?? 'America/Chicago')
  const [enabled, setEnabled] = useState(settings?.alerts_enabled ?? true)
  const [time, setTime] = useState((settings?.default_send_time ?? '08:00').slice(0, 5))
  const [defaults, setDefaults] = useState<DefaultAlert[]>(settings?.default_alerts?.length ? settings.default_alerts
    : [30, 14, 7, 1].map((d) => ({ anchor: 'key', days_before: d })))
  const [digest, setDigest] = useState<string[]>(settings?.digest_user_ids ?? [])
  const [weekday, setWeekday] = useState(settings?.digest_weekday ?? 1)
  const [adding, setAdding] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const save = async () => {
    setSaving(true)
    setError(null)
    const { error: e } = await subscriptions.saveSettings(accountId, {
      timezone: tz, alerts_enabled: enabled, default_send_time: time, digest_user_ids: digest, digest_weekday: weekday,
      default_alerts: [...defaults].sort((a, b) => b.days_before - a.days_before),
    })
    setSaving(false)
    if (e) return setError(e.message)
    onSaved()
  }

  return (
    <Modal open onClose={onClose} size="lg" title="Alert settings" description="How alert emails work for every subscription. Each subscription also has its own alerts and people.">
      <div className="flex flex-col gap-6" data-testid="subs-settings">
        <label className="flex items-start gap-2 text-sm text-ink">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="mt-0.5 size-4 accent-accent" />
          <span>Send alert emails<span className="block text-xs text-ink-muted">Turn off to stop every alert and the weekly overview. Nothing that would have gone while off is sent later.</span></span>
        </label>
        <Field label="Time zone" hint="Alert times are in this zone" className="max-w-xs">
          <select value={tz} onChange={(e) => setTz(e.target.value)} className={inputCls}>
            {TIME_ZONES.map((z) => <option key={z.key} value={z.key}>{z.label}</option>)}
          </select>
        </Field>

        <Section title="Alerts a new subscription starts with">
          <p className="text-sm text-ink-muted">Counted back from each subscription's key date: the last day to cancel when it needs notice, otherwise the day it ends or renews. Changing these doesn't change subscriptions already added.</p>
          <div className="flex flex-wrap items-center gap-2">
            {defaults.map((d, i) => (
              <span key={i} className="inline-flex items-center gap-1 rounded-full bg-content px-2.5 py-1 text-xs font-medium text-ink">
                {d.days_before === 0 ? 'On the day' : `${d.days_before} day${d.days_before === 1 ? '' : 's'} before`}
                {d.anchor !== 'key' && <span className="font-normal text-ink-muted"> the {ANCHORS.find((a) => a.key === d.anchor)?.label.toLowerCase()}</span>}
                <button type="button" aria-label="Remove" onClick={() => setDefaults(defaults.filter((_, n) => n !== i))} className="-mr-1 rounded-full p-0.5 text-ink-muted hover:bg-border hover:text-ink"><X className="size-3" /></button>
              </span>
            ))}
            <span className="inline-flex items-center gap-1">
              <input aria-label="Days before" inputMode="numeric" value={adding} onChange={(e) => setAdding(e.target.value)} placeholder="days" className={cn(smallInputCls, 'w-16')} />
              <Button size="sm" variant="secondary" disabled={!(Number(adding) >= 0 && Number(adding) <= 730 && adding.trim() !== '' && Number.isInteger(Number(adding)))}
                onClick={() => { setDefaults([...defaults.filter((d) => d.days_before !== Number(adding)), { anchor: 'key', days_before: Number(adding) }]); setAdding('') }}>Add</Button>
            </span>
          </div>
          <Field label="At" className="max-w-[10rem]">
            <input type="time" step={900} value={time} onChange={(e) => setTime(e.target.value.slice(0, 5))} className={inputCls} />
          </Field>
        </Section>

        <Section title="Weekly overview">
          <p className="text-sm text-ink-muted">One email a week: what renews, ends or needs cancelling in the next 45 days, what needs attention, and the monthly spend. Sent at the time above.</p>
          <PeoplePicker users={users} ids={digest} emails={[]} allowEmails={false} onChange={(ids) => setDigest(ids)} />
          <Field label="On" className="max-w-xs">
            <select value={weekday} onChange={(e) => setWeekday(Number(e.target.value))} className={inputCls}>
              {WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
            </select>
          </Field>
        </Section>

        {error && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void save()} disabled={saving} data-testid="subs-settings-save">{saving ? 'Saving…' : 'Save'}</Button>
        </div>
      </div>
    </Modal>
  )
}
