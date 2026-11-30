import { useCallback, useEffect, useMemo, useState } from 'react'
import { Clock, Copy, Loader2, UserPlus } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { Input } from '@/components/ui/Input'
import { Field } from '@/components/forms/Field'
import { MultiLocationSelect } from '@/components/forms/MultiLocationSelect'
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog'
import { InviteModal } from '@/features/settings/team/InviteModal'
import { useAuth } from '@/lib/auth'
import { useCompany } from '@/lib/company'
import { updateCompany } from '@/lib/queries/companySettings'
import { NAV_GROUPS, navFlagOn } from '@/components/layout/Sidebar'
import { SECTION_CATALOG, defaultAllowed, permRoleInList } from '@/lib/permissions'
import { CATEGORY_LABEL, ROLE_LABEL, displayRole, permRole, shortName, type PermRole, type Role, type RoleCategory } from '@/lib/rbac'
import {
  createInvitation,
  listAllLocations,
  listInvitations,
  listUsers,
  removeUser,
  resendInvitation,
  sendInviteEmail,
  revokeInvitation,
  updateUserRoleLocations,
  updateUserJobRole,
  inviteUrl,
  type AccountUser,
  type InvitableRole,
  type Invitation,
  type LocationFull,
} from '@/lib/queries/account'
import { employees, type Employee } from '@/lib/queries/people'
import { isSuperAdmin } from '@/lib/pageAccessLogic'
import { JOB_ROLES, type JobRole } from '@/lib/jobRoles'
import { RoleAccessEditor, UserAccessModal } from '@/features/settings/team/AccessEditor'

// Invitations carry a fixed 72h window (DB default and resendInvitation both use
// now() + 72h), so an invite's last-sent time is expires_at minus this TTL. Keep
// in sync with resendInvitation / the invitations.expires_at default.
const INVITE_TTL_MS = 72 * 3600 * 1000

// Permission defaults. Some pages/sections are grantable but default to OFF for a
// role (opt-in), so the editor must reflect the right unchecked/checked baseline.
const NAV_ITEM_BY_TO = new Map(NAV_GROUPS.flatMap((g) => g.items).map((i) => [i.to, i]))
function optInForKey(key: string): PermRole[] | undefined {
  const item = NAV_ITEM_BY_TO.get(key)
  if (item) return item.optIn
  return SECTION_CATALOG.find((s) => s.key === key)?.optIn
}
function pureDefault(role: PermRole, key: string): boolean {
  return defaultAllowed(role, key, optInForKey(key))
}
function sectionsForRole(to: string, role: PermRole) {
  return SECTION_CATALOG.filter((s) => s.page === to && permRoleInList(role, s.roles))
}

// Kevan Jowers must never be removable. Mirrors the database protect trigger so
// the UI never offers the action in the first place.
function isProtectedUser(name: string): boolean {
  return (name ?? '').trim().toLowerCase() === 'kevan jowers'
}

// Employee role cell, used for logins and roster staff alike: a dropdown that saves
// on change for Admins, plain text for everyone else.
function JobRoleCell({ value, editable, name, onChange }: {
  value: JobRole | null
  editable: boolean
  name: string
  onChange: (value: JobRole | null) => void
}) {
  if (!editable) {
    return <span className={value ? 'text-ink' : 'text-ink-subtle'}>{value ?? 'Not set'}</span>
  }
  return (
    <div className="w-40">
      <Select
        value={value ?? ''}
        onChange={(e) => onChange((e.target.value || null) as JobRole | null)}
        aria-label={`Employee role for ${name}`}
        className={value ? '' : 'text-ink-subtle'}
      >
        <option value="">Not set</option>
        {JOB_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
      </Select>
    </div>
  )
}

export function TeamPage() {
  const { profile } = useAuth()
  const [users, setUsers] = useState<AccountUser[]>([])
  const [invites, setInvites] = useState<Invitation[]>([])
  const [locations, setLocations] = useState<LocationFull[]>([])
  const [nonUsers, setNonUsers] = useState<Employee[]>([])
  const [loading, setLoading] = useState(true)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [editUser, setEditUser] = useState<AccountUser | null>(null)
  const [convertTarget, setConvertTarget] = useState<Employee | null>(null)
  const [removeTarget, setRemoveTarget] = useState<AccountUser | null>(null)
  const [removeError, setRemoveError] = useState<string | null>(null)
  const [permTarget, setPermTarget] = useState<AccountUser | null>(null)
  const superAdmin = isSuperAdmin(profile?.email)
  const [busy, setBusy] = useState(false)
  // Employee role (GM, AGM...): Admins pick it per person and it saves right away.
  const canSetJobRoles = profile?.role === 'owner'
  const [jobRoleError, setJobRoleError] = useState<string | null>(null)
  const setJobRole = async (u: AccountUser, value: JobRole | null) => {
    setJobRoleError(null)
    setUsers((list) => list.map((x) => (x.id === u.id ? { ...x, job_role: value } : x)))
    const { data, error } = await updateUserJobRole(u.id, value)
    if (error || !data?.length) {
      setUsers((list) => list.map((x) => (x.id === u.id ? { ...x, job_role: u.job_role } : x)))
      setJobRoleError(`Couldn't save ${u.name}'s employee role${error ? `: ${error.message}` : '.'}`)
    }
  }
  // Same for roster staff without a login. Their role carries to their login if
  // they're converted later (migration 0267).
  const [rosterJobRoleError, setRosterJobRoleError] = useState<string | null>(null)
  const setRosterJobRole = async (emp: Employee, value: JobRole | null) => {
    setRosterJobRoleError(null)
    setNonUsers((list) => list.map((x) => (x.id === emp.id ? { ...x, job_role: value } : x)))
    const { data, error } = await employees.setJobRole(emp.id, value)
    if (error || !data?.length) {
      setNonUsers((list) => list.map((x) => (x.id === emp.id ? { ...x, job_role: emp.job_role } : x)))
      const name = `${emp.first_name} ${emp.last_name ?? ''}`.trim()
      setRosterJobRoleError(`Couldn't save ${name}'s employee role${error ? `: ${error.message}` : '.'}`)
    }
  }

  const locNameById = useMemo(
    () => Object.fromEntries(locations.map((l) => [l.id, l.name])),
    [locations],
  )

  // Hide roster staff who already have a pending invite (matched by email) from
  // the convert list — they've moved to Pending invitations already.
  const convertibleNonUsers = useMemo(() => {
    const pending = new Set(invites.map((i) => (i.email ?? '').toLowerCase()))
    return nonUsers.filter((e) => !e.email || !pending.has(e.email.toLowerCase()))
  }, [nonUsers, invites])

  const load = useCallback(async () => {
    setLoading(true)
    const [u, i, l] = await Promise.all([
      listUsers(),
      listInvitations(),
      listAllLocations(),
    ])
    const locs = (l.data as LocationFull[] | null) ?? []
    setUsers((u.data as AccountUser[] | null) ?? [])
    setInvites((i.data as Invitation[] | null) ?? [])
    setLocations(locs)
    const locIds = locs.map((x) => x.id)
    if (locIds.length) {
      const { data: nu } = await employees.listNonUsers(locIds)
      setNonUsers((nu as Employee[] | null) ?? [])
    } else {
      setNonUsers([])
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const doRemove = async () => {
    if (!removeTarget) return
    // Never delete a protected user, even if something surfaced the action.
    if (isProtectedUser(removeTarget.name)) {
      setRemoveError('This user is protected and cannot be removed.')
      return
    }
    setBusy(true)
    setRemoveError(null)
    const { error } = await removeUser(removeTarget.id)
    setBusy(false)
    if (error) {
      setRemoveError(error.message)
      return
    }
    setRemoveTarget(null)
    void load()
  }

  if (loading) {
    return <p className="text-sm text-ink-muted">Loading team…</p>
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Members */}
      <section className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-ink">
              Team members ({users.length})
            </h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              People who can log into Operator, their role and site access, and their employee role at the wash. For the staff roster used by scheduling and HR, see People, Employees.
            </p>
          </div>
          <Button
            onClick={() => setInviteOpen(true)}
            title="Emails an app login invite. When accepted, it also creates their Employees roster record automatically."
          >
            <UserPlus className="size-4" />
            Invite team member
          </Button>
        </div>

        {jobRoleError && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{jobRoleError}</p>}
        <div className="overflow-x-auto rounded-md border border-border bg-card">
          <table className="w-full min-w-[880px] text-sm">
            <thead className="bg-content text-left text-xs uppercase tracking-wide text-ink-muted">
              <tr>
                <th className="px-3 py-2.5 font-medium">Name</th>
                <th className="px-3 py-2.5 font-medium">Role</th>
                <th className="px-3 py-2.5 font-medium" title="What they do at the wash. It doesn't change what they can do in Operator.">Employee role</th>
                <th className="px-3 py-2.5 font-medium">Locations</th>
                <th className="px-3 py-2.5 font-medium">Last active</th>
                <th className="px-3 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-t border-border hover:bg-content">
                  <td className="px-3 py-2.5">
                    <div className="font-medium text-ink">{u.name}</div>
                    <div className="text-xs text-ink-muted">{u.email}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    <Badge tone={u.role === 'owner' ? 'accent' : 'neutral'}>
                      {displayRole(u.role, u.role_category)}
                    </Badge>
                  </td>
                  <td className="px-3 py-2.5">
                    <JobRoleCell
                      value={u.job_role}
                      editable={canSetJobRoles}
                      name={u.name}
                      onChange={(v) => void setJobRole(u, v)}
                    />
                  </td>
                  <td className="px-3 py-2.5 text-ink-muted">
                    {u.role === 'owner'
                      ? 'All locations'
                      : u.location_ids.map((id) => locNameById[id] ?? '—').join(', ') ||
                        '—'}
                  </td>
                  <td className="px-3 py-2.5 text-ink-muted">
                    {u.last_seen_at
                      ? formatDistanceToNow(new Date(u.last_seen_at), { addSuffix: true })
                      : 'Never'}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    {u.id === profile?.id ? (
                      <span className="text-xs text-ink-subtle">You</span>
                    ) : (
                      <div className="flex justify-end gap-1">
                        {/* The super admin edits anyone's pages, Admins included. */}
                        {profile?.role === 'owner' && (u.role !== 'owner' || superAdmin) && (
                          <Button variant="ghost" size="sm" onClick={() => setPermTarget(u)}>
                            Permissions
                          </Button>
                        )}
                        {u.role !== 'owner' && (
                          <Button variant="ghost" size="sm" onClick={() => setEditUser(u)}>
                            Edit
                          </Button>
                        )}
                        {/* Admins (owners) can remove anyone, including other admins,
                            except themselves and the protected user. */}
                        {profile?.role === 'owner' && !isProtectedUser(u.name) && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-danger hover:text-danger"
                            onClick={() => { setRemoveError(null); setRemoveTarget(u) }}
                          >
                            Remove
                          </Button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Pending invitations */}
      {invites.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-ink">
            Pending invitations ({invites.length})
          </h2>
          <div className="overflow-x-auto rounded-md border border-border bg-card">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-content text-left text-xs uppercase tracking-wide text-ink-muted">
                <tr>
                  <th className="px-3 py-2.5 font-medium">Email</th>
                  <th className="px-3 py-2.5 font-medium">Role</th>
                  <th className="px-3 py-2.5 font-medium">Last sent</th>
                  <th className="px-3 py-2.5 font-medium">Expires</th>
                  <th className="px-3 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {invites.map((inv) => {
                  const expired = new Date(inv.expires_at) < new Date()
                  // The invite/resend action always sets expires_at to now + the
                  // fixed TTL, so the last time it was sent is expires_at - TTL.
                  const lastSent = new Date(new Date(inv.expires_at).getTime() - INVITE_TTL_MS)
                  return (
                    <tr key={inv.id} className="border-t border-border hover:bg-content">
                      <td className="px-3 py-2.5 text-ink">{inv.email}</td>
                      <td className="px-3 py-2.5">
                        <Badge tone="neutral">{displayRole(inv.role, inv.role_category)}</Badge>
                      </td>
                      <td className="px-3 py-2.5 text-ink-muted" title={lastSent.toLocaleString()}>
                        {formatDistanceToNow(lastSent, { addSuffix: true })}
                      </td>
                      <td className="px-3 py-2.5 text-ink-muted">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="size-3.5" />
                          {expired ? (
                            <span className="text-danger">expired</span>
                          ) : (
                            formatDistanceToNow(new Date(inv.expires_at), { addSuffix: true })
                          )}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => navigator.clipboard.writeText(inviteUrl(inv.token))}
                          >
                            <Copy className="size-3.5" />
                            Copy link
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={async () => {
                              // Refresh the 72h window and email the link again.
                              await resendInvitation(inv.id)
                              await sendInviteEmail(inv.id)
                              void load()
                            }}
                          >
                            Resend
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-danger hover:text-danger"
                            onClick={async () => {
                              await revokeInvitation(inv.id)
                              void load()
                            }}
                          >
                            Revoke
                          </Button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Roster staff without an app login — offer to convert them to users */}
      {convertibleNonUsers.length > 0 && (
        <section className="flex flex-col gap-3">
          <div>
            <h2 className="text-sm font-semibold text-ink">
              Roster staff without a login ({convertibleNonUsers.length})
            </h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              These people are on your schedules and time clock but can't sign in. Convert one to a user to email them a link to set a password.
            </p>
          </div>
          {rosterJobRoleError && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{rosterJobRoleError}</p>}
          <div className="overflow-x-auto rounded-md border border-border bg-card">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-content text-left text-xs uppercase tracking-wide text-ink-muted">
                <tr>
                  <th className="px-3 py-2.5 font-medium">Name</th>
                  <th className="px-3 py-2.5 font-medium">Location</th>
                  <th className="px-3 py-2.5 font-medium" title="What they do at the wash. It stays with them if they're converted to a user.">Employee role</th>
                  <th className="px-3 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {convertibleNonUsers.map((e) => (
                  <tr key={e.id} className="border-t border-border hover:bg-content">
                    <td className="px-3 py-2.5 text-ink">
                      {e.first_name} {e.last_name}
                    </td>
                    <td className="px-3 py-2.5 text-ink-muted">
                      {locNameById[e.location_id] ?? '—'}
                    </td>
                    <td className="px-3 py-2.5">
                      <JobRoleCell
                        value={e.job_role as JobRole | null}
                        editable={canSetJobRoles}
                        name={`${e.first_name} ${e.last_name ?? ''}`.trim()}
                        onChange={(v) => void setRosterJobRole(e, v)}
                      />
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <Button variant="ghost" size="sm" onClick={() => setConvertTarget(e)}>
                        <UserPlus className="size-3.5" />
                        Convert to user
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {superAdmin ? <RoleAccessEditor /> : profile?.role === 'owner' && <PermissionsEditor />}

      <InviteModal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        onCreated={load}
        locations={locations}
      />

      {convertTarget && profile && (
        <ConvertToUserModal
          employee={convertTarget}
          accountId={profile.account_id}
          invitedBy={profile.id}
          onClose={() => setConvertTarget(null)}
          onDone={() => {
            setConvertTarget(null)
            void load()
          }}
        />
      )}

      {editUser && (
        <EditUserModal
          user={editUser}
          locations={locations}
          onClose={() => setEditUser(null)}
          onSaved={() => {
            setEditUser(null)
            void load()
          }}
        />
      )}

      {permTarget && (
        superAdmin
          ? <UserAccessModal user={permTarget} onClose={() => setPermTarget(null)} />
          : <UserPermissionsModal user={permTarget} onClose={() => setPermTarget(null)} onSaved={() => setPermTarget(null)} />
      )}

      <ConfirmDialog
        open={!!removeTarget}
        title={`Remove ${removeTarget?.name}?`}
        description={
          removeError ??
          `${removeTarget?.role === 'owner' ? 'This person is an admin. ' : ''}Are you sure? Their access is revoked immediately. Their historical records are preserved.`
        }
        confirmLabel="Remove"
        destructive
        loading={busy}
        onConfirm={doRemove}
        onCancel={() => { setRemoveTarget(null); setRemoveError(null) }}
      />
    </div>
  )
}

// Admin control over which pages each non-admin role can use. Restrict-only:
// unchecking a page hides it and blocks the route for that role. Owners (Admins)
// always have full access, so they are not listed.
function PermissionsEditor() {
  const { profile } = useAuth()
  const { settings, reload } = useCompany()
  const [role, setRole] = useState<PermRole>('manager')
  const [allowed, setAllowed] = useState<Record<string, boolean>>({})
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)

  const groups = useMemo(
    () =>
      NAV_GROUPS.filter((g) => permRoleInList(role, g.roles))
        .map((g) => ({
          label: g.label,
          items: g.items.filter(
            (i) =>
              permRoleInList(role, i.roles) &&
              i.to !== '/app/dashboard' &&
              navFlagOn(i.flag, profile),
          ),
        }))
        .filter((g) => g.items.length > 0),
    [role, profile],
  )

  useEffect(() => {
    const rp = settings.pagePermissions?.[role] ?? {}
    const map: Record<string, boolean> = {}
    for (const g of groups) {
      for (const i of g.items) {
        map[i.to] = typeof rp[i.to] === 'boolean' ? rp[i.to] : pureDefault(role, i.to)
        for (const s of sectionsForRole(i.to, role)) {
          map[s.key] = typeof rp[s.key] === 'boolean' ? rp[s.key] : pureDefault(role, s.key)
        }
      }
    }
    setAllowed(map)
    setSaved(false)
  }, [role, settings.pagePermissions, groups])

  const toggle = (key: string) => setAllowed((p) => ({ ...p, [key]: !p[key] }))
  const setGroup = (items: { to: string }[], on: boolean) =>
    setAllowed((p) => {
      const next = { ...p }
      for (const i of items) next[i.to] = on
      return next
    })

  const save = async () => {
    if (!profile) return
    setBusy(true)
    // Store only where it differs from the role's default, so opt-in stays off
    // and future default changes still flow through.
    const rolePerms: Record<string, boolean> = {}
    for (const g of groups) {
      for (const i of g.items) {
        if (allowed[i.to] !== pureDefault(role, i.to)) rolePerms[i.to] = allowed[i.to]
        for (const s of sectionsForRole(i.to, role)) {
          if (allowed[s.key] !== pureDefault(role, s.key)) rolePerms[s.key] = allowed[s.key]
        }
      }
    }
    const nextPerms = { ...(settings.pagePermissions ?? {}) }
    if (Object.keys(rolePerms).length) nextPerms[role] = rolePerms
    else delete nextPerms[role]
    await updateCompany(profile.account_id, { settings: { ...settings, pagePermissions: nextPerms } })
    await reload()
    setBusy(false)
    setSaved(true)
  }

  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-sm font-semibold text-ink">Edit user permissions</h2>
        <p className="mt-0.5 text-xs text-ink-muted">
          Choose which pages each role can use. Unchecked pages are hidden from the menu and blocked for that role. To
          customize a single person, use the Permissions button on their row above. Admins always have full access.
        </p>
      </div>
      <div className="rounded-md border border-border bg-card p-4">
        <label className="mb-4 flex w-56 flex-col gap-1 text-xs font-medium text-ink-muted">
          Role
          <Select value={role} onChange={(e) => setRole(e.target.value as PermRole)}>
            <option value="manager">{ROLE_LABEL.manager}</option>
            <option value="regional_manager">{CATEGORY_LABEL.regional_manager}</option>
            <option value="executive">{CATEGORY_LABEL.executive}</option>
            <option value="finance">{CATEGORY_LABEL.finance}</option>
            <option value="corporate_display">{CATEGORY_LABEL.corporate_display}</option>
            <option value="employee">{ROLE_LABEL.employee}</option>
            <option value="technician">{ROLE_LABEL.technician}</option>
          </Select>
        </label>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {groups.map((g) => {
            const allOn = g.items.every((i) => allowed[i.to])
            return (
              <div key={g.label} className="rounded-md border border-border p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{g.label}</span>
                  <button
                    type="button"
                    className="text-xs text-accent hover:underline"
                    onClick={() => setGroup(g.items, !allOn)}
                  >
                    {allOn ? 'Disable all' : 'Enable all'}
                  </button>
                </div>
                <ul className="flex flex-col gap-1.5">
                  {g.items.map((i) => {
                    const secs = sectionsForRole(i.to, role)
                    return (
                      <li key={i.to}>
                        <label className="flex items-center gap-2 text-sm text-ink">
                          <input
                            type="checkbox"
                            checked={!!allowed[i.to]}
                            onChange={() => toggle(i.to)}
                            className="size-4"
                          />
                          {i.label}
                        </label>
                        {secs.length > 0 && (
                          <ul className="ml-6 mt-1 flex flex-col gap-1">
                            {secs.map((s) => (
                              <li key={s.key}>
                                <label className="flex items-center gap-2 text-xs text-ink-muted">
                                  <input
                                    type="checkbox"
                                    className="size-3.5"
                                    checked={!!allowed[s.key]}
                                    disabled={!allowed[i.to]}
                                    onChange={() => toggle(s.key)}
                                  />
                                  {s.label}
                                </label>
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </div>
            )
          })}
        </div>
        <div className="mt-4 flex items-center justify-end gap-3">
          {saved && <span className="text-xs text-ink-muted">Saved.</span>}
          <Button onClick={save} disabled={busy}>
            {busy ? 'Saving…' : 'Save permissions'}
          </Button>
        </div>
      </div>
    </section>
  )
}

// Per-person page access. Overrides the role default for one user only; stored
// only where it differs from the role so role changes still flow through.
function UserPermissionsModal({ user, onClose, onSaved }: {
  user: AccountUser
  onClose: () => void
  onSaved: () => void
}) {
  const { profile } = useAuth()
  const { settings, reload } = useCompany()
  const role = permRole(user.role, user.role_category)
  const groups = useMemo(
    () =>
      NAV_GROUPS.filter((g) => permRoleInList(role, g.roles))
        .map((g) => ({
          label: g.label,
          items: g.items.filter(
            (i) =>
              permRoleInList(role, i.roles) &&
              i.to !== '/app/dashboard' &&
              navFlagOn(i.flag, profile),
          ),
        }))
        .filter((g) => g.items.length > 0),
    [role, profile],
  )
  // The role's effective allowance for a key (role override, else opt-in default).
  const roleDefault = (to: string) => {
    const r = settings.pagePermissions?.[role]?.[to]
    return typeof r === 'boolean' ? r : pureDefault(role, to)
  }
  const [allowed, setAllowed] = useState<Record<string, boolean>>({})
  const [busy, setBusy] = useState(false)

  const sectionsFor = (to: string) => SECTION_CATALOG.filter((s) => s.page === to && permRoleInList(role, s.roles))

  useEffect(() => {
    const userOv = settings.userPermissions?.[user.id] ?? {}
    const map: Record<string, boolean> = {}
    for (const g of groups) {
      for (const i of g.items) {
        const u = userOv[i.to]
        map[i.to] = typeof u === 'boolean' ? u : roleDefault(i.to)
        for (const s of sectionsFor(i.to)) {
          const us = userOv[s.key]
          map[s.key] = typeof us === 'boolean' ? us : roleDefault(s.key)
        }
      }
    }
    setAllowed(map)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id, settings, groups])

  const toggle = (to: string) => setAllowed((p) => ({ ...p, [to]: !p[to] }))

  const save = async () => {
    if (!profile) return
    setBusy(true)
    const userOv: Record<string, boolean> = {}
    for (const g of groups) {
      for (const i of g.items) {
        if (allowed[i.to] !== roleDefault(i.to)) userOv[i.to] = allowed[i.to]
        for (const s of sectionsFor(i.to)) {
          if (allowed[s.key] !== roleDefault(s.key)) userOv[s.key] = allowed[s.key]
        }
      }
    }
    const nextUserPerms = { ...(settings.userPermissions ?? {}) }
    if (Object.keys(userOv).length) nextUserPerms[user.id] = userOv
    else delete nextUserPerms[user.id]
    await updateCompany(profile.account_id, { settings: { ...settings, userPermissions: nextUserPerms } })
    await reload()
    setBusy(false)
    onSaved()
  }

  return (
    <Modal open onClose={onClose} title={`Permissions · ${user.name}`} size="lg">
      <div className="flex flex-col gap-4">
        <p className="text-sm text-ink-muted">
          {displayRole(user.role, user.role_category)}. Choose which pages {shortName(user.name, user.role_category)} can use. This applies to this person only and
          overrides the role default.
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {groups.map((g) => (
            <div key={g.label} className="rounded-md border border-border p-3">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-muted">{g.label}</div>
              <ul className="flex flex-col gap-1.5">
                {g.items.map((i) => {
                  const secs = sectionsFor(i.to)
                  return (
                    <li key={i.to}>
                      <label className="flex items-center gap-2 text-sm text-ink">
                        <input
                          type="checkbox"
                          className="size-4"
                          checked={!!allowed[i.to]}
                          onChange={() => toggle(i.to)}
                        />
                        {i.label}
                      </label>
                      {secs.length > 0 && (
                        <ul className="ml-6 mt-1 flex flex-col gap-1">
                          {secs.map((s) => (
                            <li key={s.key}>
                              <label className="flex items-center gap-2 text-xs text-ink-muted">
                                <input
                                  type="checkbox"
                                  className="size-3.5"
                                  checked={!!allowed[s.key]}
                                  disabled={!allowed[i.to]}
                                  onChange={() => toggle(s.key)}
                                />
                                {s.label}
                              </label>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save permissions'}</Button>
        </div>
      </div>
    </Modal>
  )
}

function EditUserModal({
  user,
  locations,
  onClose,
  onSaved,
}: {
  user: AccountUser
  locations: LocationFull[]
  onClose: () => void
  onSaved: () => void
}) {
  const [role, setRole] = useState<Role>(user.role)
  const [category, setCategory] = useState<RoleCategory | null>(user.role_category)
  const [locIds, setLocIds] = useState<string[]>(user.location_ids)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Owners and technicians span every site, so per-site assignment doesn't apply.
  const allSites = role === 'owner' || role === 'technician'
  // Categories (Regional Manager / Executive) are the manager role + a category.
  const choice: PermRole = category ?? role
  const setChoice = (v: PermRole) => {
    if (v === 'regional_manager' || v === 'executive' || v === 'finance' || v === 'corporate_display') { setRole('manager'); setCategory(v) }
    else { setRole(v as Role); setCategory(null) }
  }

  const save = async () => {
    setError(null)
    if (!allSites && locIds.length === 0) {
      return setError('Assign at least one location')
    }
    setBusy(true)
    const { error: err } = await updateUserRoleLocations(
      user.id,
      role,
      category,
      role === 'technician' ? [] : locIds,
    )
    setBusy(false)
    if (err) return setError(err.message)
    onSaved()
  }

  return (
    <Modal open onClose={onClose} title={`Edit ${user.name}`}>
      <div className="flex flex-col gap-4">
        <Field label="Role">
          {(id) => (
            <Select id={id} value={choice} onChange={(e) => setChoice(e.target.value as PermRole)}>
              <option value="employee">Employee</option>
              <option value="technician">Technician</option>
              <option value="manager">Manager</option>
              <option value="regional_manager">{CATEGORY_LABEL.regional_manager}</option>
              <option value="executive">{CATEGORY_LABEL.executive}</option>
              <option value="finance">{CATEGORY_LABEL.finance}</option>
              <option value="corporate_display">{CATEGORY_LABEL.corporate_display}</option>
              <option value="owner">Admin</option>
            </Select>
          )}
        </Field>
        {allSites ? (
          <Field label="Locations" hint="Has access to all sites.">
            {() => (
              <p className="rounded-md border border-border bg-content px-3 py-2 text-sm text-ink-muted">
                All sites
              </p>
            )}
          </Field>
        ) : (
          <Field label="Locations">
            {() => (
              <MultiLocationSelect
                options={locations.filter((l) => !l.archived)}
                value={locIds}
                onChange={setLocIds}
              />
            )}
          </Field>
        )}
        {error && (
          <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={busy}>
            Save changes
          </Button>
        </div>
      </div>
    </Modal>
  )
}

// Turns a roster-only employee (no login) into an app user: sets the roster
// record's email so acceptance links it, creates a login invitation, and emails
// the password-setup link.
function ConvertToUserModal({
  employee,
  accountId,
  invitedBy,
  onClose,
  onDone,
}: {
  employee: Employee
  accountId: string
  invitedBy: string
  onClose: () => void
  onDone: () => void
}) {
  const fullName = `${employee.first_name} ${employee.last_name}`.trim()
  const [email, setEmail] = useState(employee.email ?? '')
  const [role, setRole] = useState<InvitableRole>('employee')
  const [category, setCategory] = useState<RoleCategory | null>(null)
  const choice: PermRole = category ?? role
  const setChoice = (v: PermRole) => {
    if (v === 'regional_manager' || v === 'executive') { setRole('manager'); setCategory(v) }
    else { setRole(v as InvitableRole); setCategory(null) }
  }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async () => {
    setError(null)
    const clean = email.trim().toLowerCase()
    if (!clean.includes('@')) return setError('Enter a valid email')
    setBusy(true)

    // Set the roster record's email so accept_invitation can match and link it
    // (by email + location) when they set their password.
    const { error: upErr } = await employees.update(employee.id, { email: clean })
    if (upErr) {
      setBusy(false)
      return setError(upErr.message)
    }

    const { data, error: invErr } = await createInvitation({
      account_id: accountId,
      invited_by: invitedBy,
      name: fullName,
      email: clean,
      role,
      role_category: category,
      location_ids: role === 'technician' ? [] : [employee.location_id],
    })
    if (invErr) {
      setBusy(false)
      return setError(invErr.message)
    }

    const emailRes = await sendInviteEmail((data as { id: string }).id)
    setBusy(false)
    if (emailRes.ok) {
      onDone()
    } else {
      setError(
        `Invite created, but the email could not be sent (${emailRes.error ?? 'unknown error'}). The link is under Pending invitations.`,
      )
    }
  }

  return (
    <Modal open onClose={onClose} title={`Convert ${fullName} to a user`} size="sm">
      <div className="flex flex-col gap-4">
        <p className="text-sm text-ink-muted">
          We'll email {fullName} a secure link to set a password. Their existing roster record, schedules, and time stay linked to them.
        </p>
        <Field label="Email" required>
          {(id) => (
            <Input
              id={id}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="teammate@company.com"
            />
          )}
        </Field>
        <Field label="Role" required>
          {(id) => (
            <Select id={id} value={choice} onChange={(e) => setChoice(e.target.value as PermRole)}>
              <option value="employee">Employee</option>
              <option value="technician">Technician</option>
              <option value="manager">Manager</option>
              <option value="regional_manager">{CATEGORY_LABEL.regional_manager}</option>
              <option value="executive">{CATEGORY_LABEL.executive}</option>
            </Select>
          )}
        </Field>
        {error && (
          <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy}>
            {busy && <Loader2 className="size-4 animate-spin" />}
            Send invite
          </Button>
        </div>
      </div>
    </Modal>
  )
}
