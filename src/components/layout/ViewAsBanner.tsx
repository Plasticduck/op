import { useState } from 'react'
import { Eye, LogOut } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { endViewAs } from '@/lib/supabase'
import { displayRole } from '@/lib/rbac'
import { readViewAs } from '@/lib/viewAs'

// Shown in a tab that's viewing as someone (super admin). The app is read-only
// there; Exit puts the super admin back.
export function ViewAsBanner() {
  const { profile } = useAuth()
  const [leaving, setLeaving] = useState(false)
  const view = readViewAs()
  if (!view) return null

  const name = profile?.name ?? view.target.name
  const role = profile ? displayRole(profile.role, profile.role_category) : ''

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-warn/50 bg-warn-soft px-4 py-2 text-sm text-ink">
      <span className="inline-flex min-w-0 items-center gap-2">
        <Eye className="size-4 shrink-0 text-warn" />
        <span className="min-w-0">
          Viewing as <strong className="font-semibold">{name}</strong>
          {role && <span className="text-ink-muted"> ({role})</span>}. Read-only: nothing you do here is saved.
        </span>
      </span>
      <button
        type="button"
        disabled={leaving}
        onClick={() => {
          setLeaving(true)
          void endViewAs()
        }}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1 text-xs font-medium text-ink hover:bg-content disabled:opacity-50"
      >
        <LogOut className="size-3.5" />
        {leaving ? 'Exiting...' : 'Exit view as'}
      </button>
    </div>
  )
}
