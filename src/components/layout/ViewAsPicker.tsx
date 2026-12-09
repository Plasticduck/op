import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Eye, Search } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { useAuth } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { listUsers } from '@/lib/queries/account'
import { displayRole, type Role, type RoleCategory } from '@/lib/rbac'
import { timeAgo } from '@/lib/format'
import { startViewAs, type ViewAsTarget } from '@/lib/viewAs'

type Person = ViewAsTarget & { last_seen_at: string | null }

const roleOf = (p: Person) => displayRole(p.role as Role, p.role_category as RoleCategory | null)

// Super admin's "View as" picker: choose someone in the account, confirm, and
// the tab reloads signed in as them, read-only.
export function ViewAsPicker({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { profile } = useAuth()
  const [people, setPeople] = useState<Person[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState<Person | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open || people) return
    let live = true
    listUsers().then(({ data, error: e }) => {
      if (!live) return
      if (e) {
        setLoadError(e.message)
        return
      }
      setPeople(
        (data ?? [])
          .filter((u) => u.id !== profile?.id)
          .map((u) => ({
            id: u.id,
            name: u.name,
            email: u.email,
            role: u.role,
            role_category: u.role_category,
            last_seen_at: u.last_seen_at,
          }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      )
    })
    return () => {
      live = false
    }
  }, [open, people, profile?.id])

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    if (!people) return []
    if (!needle) return people
    return people.filter((p) => `${p.name} ${p.email} ${roleOf(p)}`.toLowerCase().includes(needle))
  }, [people, q])

  const close = () => {
    if (busy) return
    setPicked(null)
    setError(null)
    setQ('')
    onClose()
  }

  const go = async () => {
    if (!picked || !profile) return
    setBusy(true)
    setError(null)
    const target: ViewAsTarget = { id: picked.id, name: picked.name, email: picked.email, role: picked.role, role_category: picked.role_category }
    const err = await startViewAs(supabase, target, profile.email)
    if (err) {
      setError(err)
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="View as"
      description="See Operator exactly as someone else sees it: their pages, sites and data."
    >
      {picked ? (
        <div className="space-y-4 px-5 py-4">
          <div className="rounded-md border border-border bg-content px-4 py-3">
            <div className="font-medium text-ink">{picked.name}</div>
            <div className="text-sm text-ink-muted">
              {roleOf(picked)} · {picked.email}
            </div>
          </div>
          <ul className="list-disc space-y-1 pl-5 text-sm text-ink-muted">
            <li>This tab signs in as them. Your other tabs stay signed in as you.</li>
            <li>It's read-only: saving, sending, deleting and Operator AI are blocked.</li>
            <li>You'll see what they can see, including their messages. Each view is logged.</li>
          </ul>
          {error && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
          <div className="flex items-center justify-between gap-2">
            <Button variant="ghost" size="sm" onClick={() => setPicked(null)} disabled={busy}>
              <ArrowLeft className="size-4" />
              Back
            </Button>
            <Button size="sm" onClick={() => void go()} disabled={busy}>
              <Eye className="size-4" />
              {busy ? 'Opening...' : `View as ${picked.name.split(' ')[0]}`}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-col">
          <div className="border-b border-border px-5 py-3">
            <label className="flex items-center gap-2 rounded-md border border-border bg-card px-3 py-2 focus-within:ring-2 focus-within:ring-accent">
              <Search className="size-4 text-ink-muted" />
              <input
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search by name, email or role"
                className="w-full bg-transparent text-sm text-ink outline-none placeholder:text-ink-subtle"
              />
            </label>
          </div>
          <div className="max-h-[50vh] overflow-y-auto">
            {loadError ? (
              <p className="px-5 py-6 text-sm text-danger">Couldn't load people: {loadError}</p>
            ) : !people ? (
              <p className="px-5 py-6 text-sm text-ink-muted">Loading...</p>
            ) : shown.length === 0 ? (
              <p className="px-5 py-6 text-sm text-ink-muted">No one matches.</p>
            ) : (
              shown.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPicked(p)}
                  className="flex w-full items-center gap-3 border-b border-border px-5 py-2.5 text-left last:border-0 hover:bg-content"
                >
                  <div className="grid size-8 shrink-0 place-items-center rounded-full bg-accent/15 text-xs font-semibold uppercase text-accent">
                    {p.name.charAt(0)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-ink">{p.name}</div>
                    <div className="truncate text-xs text-ink-muted">{p.email}</div>
                  </div>
                  <div className="shrink-0 text-right text-xs">
                    <div className="text-ink">{roleOf(p)}</div>
                    <div className="text-ink-subtle">{p.last_seen_at ? `Seen ${timeAgo(p.last_seen_at)}` : 'Never signed in'}</div>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </Modal>
  )
}
