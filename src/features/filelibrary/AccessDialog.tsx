import { useEffect, useMemo, useState } from 'react'
import { Check, Link2, Loader2, Lock, Search, Users, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import type { FolderPeople, FolderPerson } from '@/lib/queries/documentLibrary'
import { useLibrary } from './library'

type Props = {
  folderId: string | null
  // The person looking, who can't take themselves off.
  userId: string
  onClose: () => void
  onSaved: (message: string) => void
}

// Who can open a folder: everyone, or only the people chosen here. Nobody is told when they're
// added (Kevan's call), so there's a link to copy and send.
export function AccessDialog({ folderId, ...rest }: Props) {
  return (
    <Modal open={!!folderId} onClose={rest.onClose} title="Manage access" size="md">
      {folderId && <AccessForm key={folderId} folderId={folderId} {...rest} />}
    </Modal>
  )
}

function AccessForm({ folderId, userId, onClose, onSaved }: Props & { folderId: string }) {
  const { sharing, title, path } = useLibrary()
  const [info, setInfo] = useState<FolderPeople | null>(null)
  const [restricted, setRestricted] = useState(false)
  // Who's on the list, and whether they can edit.
  const [list, setList] = useState<Map<string, boolean>>(new Map())
  const [query, setQuery] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    let live = true
    void sharing?.people(folderId).then(({ data, error }) => {
      if (!live) return
      setError(error)
      if (!data) return
      setInfo(data)
      setRestricted(data.restricted)
      setList(new Map(data.people.filter((p) => p.listed).map((p) => [p.user_id, p.can_edit])))
    })
    return () => {
      live = false
    }
  }, [sharing, folderId])

  const needle = query.trim().toLowerCase()
  const found = useMemo(
    () =>
      !info || !needle
        ? []
        : info.people.filter(
            (p) =>
              !p.always &&
              p.user_id !== userId &&
              p.reaches &&
              !list.has(p.user_id) &&
              (p.name.toLowerCase().includes(needle) || (p.email ?? '').toLowerCase().includes(needle)),
          ),
    [info, needle, list, userId],
  )

  if (!info)
    return error ? (
      <p className="text-sm text-danger">{error}</p>
    ) : (
      <p className="flex items-center gap-2 text-sm text-ink-muted">
        <Loader2 className="size-4 animate-spin" /> Loading…
      </p>
    )

  const manage = info.can_manage
  // You first, then who always has access, then everyone else by name.
  const rank = (p: FolderPerson) => (p.user_id === userId ? 0 : p.always ? 1 : 2)
  const people = info.people
    .filter((p) => p.always || p.user_id === userId || list.has(p.user_id))
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
  const set = (id: string, canEdit: boolean | null) =>
    setList((m) => {
      const n = new Map(m)
      if (canEdit === null) n.delete(id)
      else n.set(id, canEdit)
      return n
    })
  // What someone can do, in words, or null where it can be changed here.
  const fixedLevel = (p: FolderPerson): string | null => {
    if (p.always) return 'Always has access'
    if (manage && p.user_id === userId) return 'Can edit'
    if (manage && p.may_edit) return null
    return p.may_edit && list.get(p.user_id) ? 'Can edit' : 'Can view'
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${path}?folder=${folderId}`)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setError("Couldn't copy the link.")
    }
  }

  const save = async () => {
    if (!sharing) return
    setBusy(true)
    setError(null)
    const err = await sharing.save({
      folderId,
      restricted,
      people: [...list].map(([user_id, can_edit]) => ({ user_id, can_edit })),
      seen: info.access_at,
    })
    setBusy(false)
    if (err) return setError(err)
    onSaved(
      restricted
        ? `Only the people you chose can open "${info.name}".`
        : info.inside
          ? `Everyone who can open "${info.inside.name}" can open "${info.name}".`
          : `Everyone in the company can open "${info.name}".`,
    )
    onClose()
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-ink">
        Who can open <span className="font-medium">{info.name}</span> and everything inside it.
      </p>

      {manage && (
        <div className="flex flex-col gap-2" role="radiogroup" aria-label="Who can open it">
          <Choice
            icon={Users}
            on={!restricted}
            title={info.inside ? `Everyone who can open "${info.inside.name}"` : 'Everyone in the company'}
            detail={info.inside ? 'The same people as the folder it is in.' : `Anyone who can open ${title}.`}
            onClick={() => setRestricted(false)}
          />
          <Choice
            icon={Lock}
            on={restricted}
            title="Only people you choose"
            detail="It's hidden from everyone else, other Admins included."
            onClick={() => setRestricted(true)}
          />
        </div>
      )}

      {restricted && (
        <div className="flex flex-col gap-2">
          {manage && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-subtle" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Add people by name or email" aria-label="Add people" className="pl-9" />
            </div>
          )}
          {manage && needle && (
            <ul className="max-h-48 overflow-y-auto rounded-md border border-border">
              {found.map((p) => (
                <li key={p.user_id} className="border-b border-border last:border-b-0">
                  <button
                    type="button"
                    onClick={() => {
                      set(p.user_id, false)
                      setQuery('')
                    }}
                    className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-content"
                  >
                    <Who p={p} />
                    <span className="shrink-0 text-sm font-medium text-accent">Add</span>
                  </button>
                </li>
              ))}
              {found.length === 0 && (
                <li className="px-3 py-2 text-sm text-ink-muted">
                  Nobody else matches that.{info.inside ? ` Only people who can open "${info.inside.name}" can be added here.` : ''}
                </li>
              )}
            </ul>
          )}
          <ul className="max-h-[40vh] overflow-y-auto rounded-md border border-border" aria-label="People with access">
            {people.map((p) => {
              const fixed = fixedLevel(p)
              return (
                <li key={p.user_id} className="flex items-center gap-3 border-b border-border px-3 py-2 last:border-b-0">
                  <Who p={p} me={p.user_id === userId} outside={p.reaches ? null : (info.inside?.name ?? null)} />
                  {fixed ? (
                    <span className="shrink-0 text-sm text-ink-muted">{fixed}</span>
                  ) : (
                    <div className="w-32 shrink-0">
                      <Select value={list.get(p.user_id) ? 'edit' : 'view'} onChange={(e) => set(p.user_id, e.target.value === 'edit')} aria-label={`What ${p.name} can do`}>
                        <option value="view">Can view</option>
                        <option value="edit">Can edit</option>
                      </Select>
                    </div>
                  )}
                  {manage && p.user_id !== userId && !p.always && (
                    <button type="button" onClick={() => set(p.user_id, null)} aria-label={`Remove ${p.name}`} title="Remove" className="rounded-md p-1.5 text-ink-muted hover:bg-content hover:text-danger">
                      <X className="size-4" />
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
          {manage && <p className="text-xs text-ink-muted">People who can edit can also add files and share the folder with others. Nobody is notified, so send them the link.</p>}
        </div>
      )}

      {error && <p className="text-sm text-danger">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" onClick={() => void copy()}>
          {copied ? <Check className="size-4" /> : <Link2 className="size-4" />} {copied ? 'Copied' : 'Copy link'}
        </Button>
        <div className="ml-auto flex gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {manage ? 'Cancel' : 'Close'}
          </Button>
          {manage && (
            <Button onClick={() => void save()} disabled={busy}>
              {busy ? 'Saving…' : 'Save'}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

const ROLE: Record<string, string> = { owner: 'Admin', manager: 'Manager', technician: 'Technician', employee: 'Employee' }
const CATEGORY: Record<string, string> = {
  regional_manager: 'Regional Manager',
  executive: 'Executive',
  finance: 'Finance',
  corporate_display: 'Corporate Display',
}

// `outside`: a restricted folder above that this person can't open, so being on this list isn't
// enough yet.
function Who({ p, me, outside }: { p: FolderPerson; me?: boolean; outside?: string | null }) {
  const role = (p.role_category && CATEGORY[p.role_category]) || ROLE[p.role] || p.role
  return (
    <span className="min-w-0 flex-1">
      <span className="block truncate text-sm font-medium text-ink">
        {p.name || p.email}
        {me ? ' (you)' : ''}
      </span>
      <span className="block truncate text-xs text-ink-muted">
        {role}
        {p.email && p.name ? ` · ${p.email}` : ''}
      </span>
      {outside && <span className="block text-xs text-danger">Can't open it yet: add them to "{outside}" too.</span>}
    </span>
  )
}

function Choice({ icon: Icon, on, title, detail, onClick }: { icon: typeof Lock; on: boolean; title: string; detail: string; onClick: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      onClick={onClick}
      className={cn('flex items-center gap-3 rounded-md border px-3 py-2.5 text-left', on ? 'border-accent bg-accent-soft' : 'border-border hover:border-ink-subtle')}
    >
      <Icon className={cn('size-5 shrink-0', on ? 'text-accent' : 'text-ink-muted')} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-ink">{title}</span>
        <span className="block text-xs text-ink-muted">{detail}</span>
      </span>
      <span className={cn('grid size-4 shrink-0 place-items-center rounded-full border', on ? 'border-accent' : 'border-ink-subtle')}>
        {on && <span className="size-2 rounded-full bg-accent" />}
      </span>
    </button>
  )
}
