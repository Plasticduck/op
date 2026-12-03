import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { AccountUser } from '@/lib/queries/account'
import { statusMeta } from './logic'

export const inputCls = 'h-10 w-full rounded-md border border-border bg-card px-3 text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-accent'
export const areaCls = 'w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-accent'

export function StatusPill({ status }: { status: string }) {
  const m = statusMeta(status)
  return <span className={cn('inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold', m.cls)}>{m.label}</span>
}

export function Field({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <span className="text-xs font-medium uppercase tracking-wide text-ink-muted">{label}</span>
      {children}
      {hint && <span className="text-xs text-ink-subtle">{hint}</span>}
    </label>
  )
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3 border-b border-border pb-1.5">
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  )
}

const ROLE_LABEL: Record<string, string> = { owner: 'Admin', manager: 'Manager', technician: 'Technician', employee: 'Employee' }

// Chips for the people picked, and a dropdown to add one.
export function PeoplePicker({ users, value, onChange, placeholder = 'Add a person…', testId }: {
  users: AccountUser[]
  value: string[]
  onChange: (ids: string[]) => void
  placeholder?: string
  testId?: string
}) {
  const byId = new Map(users.map((u) => [u.id, u]))
  const left = users.filter((u) => !value.includes(u.id))
  return (
    <div className="flex flex-col gap-2" data-testid={testId}>
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map((id) => (
            <span key={id} className="inline-flex items-center gap-1 rounded-full bg-content px-2.5 py-1 text-xs font-medium text-ink">
              {byId.get(id)?.name ?? 'Someone no longer here'}
              <button type="button" onClick={() => onChange(value.filter((x) => x !== id))} aria-label={`Remove ${byId.get(id)?.name ?? 'person'}`}
                className="-mr-1 rounded-full p-0.5 text-ink-muted hover:bg-border hover:text-ink">
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      <select value="" onChange={(e) => { if (e.target.value) onChange([...value, e.target.value]) }} className={inputCls} aria-label={placeholder}>
        <option value="">{placeholder}</option>
        {left.map((u) => <option key={u.id} value={u.id}>{u.name}{u.role !== 'owner' ? ` (${ROLE_LABEL[u.role] ?? u.role}, can't open this page)` : ''}</option>)}
      </select>
    </div>
  )
}
