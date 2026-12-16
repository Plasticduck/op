import { createElement, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { AccountUser } from '@/lib/queries/account'
import type { Category } from '@/lib/queries/subscriptions'
import { colorOf, statusMeta } from './logic'
import { iconOf } from './icons'
import { inputCls } from './styles'



// Picked by key with createElement: a component looked up during render would be a new one each time for JSX.
export function CategoryIcon({ icon, className }: { icon: string | null | undefined; className?: string }) {
  return createElement(iconOf(icon), { className, 'aria-hidden': true })
}

export function StatusPill({ status }: { status: string }) {
  const m = statusMeta(status)
  return <span className={cn('inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold', m.cls)}>{m.label}</span>
}

export function CategoryChip({ category, className }: { category: Category | null | undefined; className?: string }) {
  if (!category) return <span className={cn('text-xs text-ink-subtle', className)}>No category</span>
  return (
    <span className={cn('inline-flex max-w-full items-center gap-1.5 text-xs font-medium text-ink', className)}>
      <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full" style={{ background: `${colorOf(category.color)}22`, color: colorOf(category.color) }}>
        <CategoryIcon icon={category.icon} className="size-3" />
      </span>
      <span className="truncate">{category.name}</span>
    </span>
  )
}

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <span className="text-xs font-medium uppercase tracking-wide text-ink-muted">{label}</span>
      {children}
      {hint && <span className="text-xs text-ink-subtle">{hint}</span>}
    </label>
  )
}

export function Section({ title, action, children, className }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('flex flex-col gap-3', className)}>
      <div className="flex items-center justify-between gap-3 border-b border-border pb-1.5">
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  )
}

export function StatCard({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'danger' | 'warn' }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <div className="text-xs font-medium uppercase tracking-wide text-ink-muted">{label}</div>
      <div className={cn('mt-1 text-2xl font-semibold tabular-nums', tone === 'danger' ? 'text-danger' : tone === 'warn' ? 'text-warn' : 'text-ink')}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-ink-muted">{sub}</div>}
    </div>
  )
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i

// Logins in the account as chips, plus any other email address typed in.
export function PeoplePicker({ users, ids, emails, onChange, testId, allowEmails = true }: {
  users: AccountUser[]
  ids: string[]
  emails: string[]
  onChange: (ids: string[], emails: string[]) => void
  testId?: string
  allowEmails?: boolean
}) {
  const [typed, setTyped] = useState('')
  const [bad, setBad] = useState(false)
  const byId = new Map(users.map((u) => [u.id, u]))
  const left = users.filter((u) => !ids.includes(u.id))
  const addEmail = () => {
    const e = typed.trim().toLowerCase()
    if (!e) return
    if (!EMAIL.test(e)) { setBad(true); return }
    const user = users.find((u) => u.email.toLowerCase() === e)
    if (user) { if (!ids.includes(user.id)) onChange([...ids, user.id], emails) }
    else if (!emails.includes(e)) onChange(ids, [...emails, e])
    setTyped('')
    setBad(false)
  }
  const chip = (key: string, label: string, sub: string | null, remove: () => void) => (
    <span key={key} className="inline-flex items-center gap-1 rounded-full bg-content px-2.5 py-1 text-xs font-medium text-ink">
      {label}{sub && <span className="font-normal text-ink-muted">{sub}</span>}
      <button type="button" onClick={remove} aria-label={`Remove ${label}`} className="-mr-1 rounded-full p-0.5 text-ink-muted hover:bg-border hover:text-ink">
        <X className="size-3" />
      </button>
    </span>
  )
  return (
    <div className="flex flex-col gap-2" data-testid={testId}>
      {(ids.length > 0 || emails.length > 0) && (
        <div className="flex flex-wrap gap-1.5">
          {ids.map((id) => chip(id, byId.get(id)?.name ?? 'Someone no longer here', null, () => onChange(ids.filter((x) => x !== id), emails)))}
          {emails.map((e) => chip(e, e, ' (email only)', () => onChange(ids, emails.filter((x) => x !== e))))}
        </div>
      )}
      <div className={cn('grid grid-cols-1 gap-2', allowEmails && 'sm:grid-cols-2')}>
        <select value="" onChange={(e) => { if (e.target.value) onChange([...ids, e.target.value], emails) }} className={inputCls} aria-label="Add a person">
          <option value="">Add a person…</option>
          {left.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
        {allowEmails && <div className="flex gap-2">
          <input type="email" value={typed} placeholder="Or type an email address" aria-label="Email address to add"
            onChange={(e) => { setTyped(e.target.value); setBad(false) }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addEmail() } }}
            className={cn(inputCls, bad && 'ring-2 ring-danger')} />
          <button type="button" onClick={addEmail} className="h-10 shrink-0 rounded-md border border-border bg-card px-3 text-sm font-medium text-ink-muted hover:bg-content hover:text-ink">Add</button>
        </div>}
      </div>
      {bad && <span className="text-xs text-danger">That isn't an email address.</span>}
    </div>
  )
}
