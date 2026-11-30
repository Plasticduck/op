import { supabase } from '@/lib/supabase'
import { SITE_URL } from '@/lib/siteUrl'
import { fnErrorMessage } from '@/lib/fnError'
import type { Role, RoleCategory } from '@/lib/rbac'
import type { JobRole } from '@/lib/jobRoles'

// Roles that can be handed out via an invite link. An owner (Admin) can invite
// another owner; the invite UI only offers that option to owners.
export type InvitableRole = Role

export type AccountUser = {
  id: string
  name: string
  email: string
  role: Role
  // Regional Manager / Executive category (manager role + this). Null otherwise.
  role_category: RoleCategory | null
  location_ids: string[]
  last_seen_at: string | null
  created_at: string
  // What they do at the wash (Team page). Not an Operator permission.
  job_role: JobRole | null
}

export type Invitation = {
  id: string
  name: string | null
  email: string
  role: InvitableRole
  role_category: RoleCategory | null
  location_ids: string[]
  token: string
  status: 'pending' | 'accepted' | 'expired'
  created_at: string
  expires_at: string
}

export type LocationFull = {
  id: string
  account_id: string
  name: string
  address: string | null
  timezone: string
  closeout_time: string
  overtime_threshold_hours: number
  pay_period_type: string
  downtime_alert_hours: number
  latitude: number | null
  longitude: number | null
  geofence_radius_m: number
  require_geofence: boolean
  require_punch_photo: boolean
  archived: boolean
  created_at: string
}

export async function listUsers() {
  return supabase
    .from('users')
    .select('id, name, email, role, role_category, location_ids, last_seen_at, created_at, job_role')
    .order('created_at')
}

// The person's employee role at the wash (null clears it). Admins only, by RLS.
// Returns the updated row so a blocked change can be told apart from success.
export async function updateUserJobRole(id: string, job_role: JobRole | null) {
  return supabase.from('users').update({ job_role }).eq('id', id).select('id')
}

export async function updateUserRoleLocations(
  id: string,
  role: Role,
  role_category: RoleCategory | null,
  location_ids: string[],
) {
  return supabase.from('users').update({ role, role_category, location_ids }).eq('id', id)
}

export async function removeUser(id: string) {
  return supabase.from('users').delete().eq('id', id)
}

export async function listInvitations() {
  return supabase
    .from('invitations')
    .select('id, name, email, role, role_category, location_ids, token, status, created_at, expires_at')
    .eq('status', 'pending')
    .order('created_at', { ascending: false })
}

export async function createInvitation(params: {
  account_id: string
  invited_by: string
  name: string
  email: string
  role: InvitableRole
  role_category?: RoleCategory | null
  location_ids: string[]
}) {
  return supabase.from('invitations').insert(params).select().single()
}

export async function revokeInvitation(id: string) {
  return supabase.from('invitations').delete().eq('id', id)
}

// Best-effort: email the invitee their invite link. Returns { ok } so callers
// can tell the user when the email couldn't be sent (the invite still exists
// and its link stays copyable from the Pending invitations list).
export async function sendInviteEmail(
  invitationId: string,
): Promise<{ ok: boolean; error?: string }> {
  const { data, error } = await supabase.functions.invoke('send-invite-email', {
    body: { invitation_id: invitationId },
  })
  if (error) {
    const msg = await fnErrorMessage(error, data as { error?: string } | null, 'Could not send email')
    return { ok: false, error: msg }
  }
  const res = (data as { ok?: boolean; error?: string } | null) ?? {}
  return { ok: res.ok !== false, error: res.error }
}

export async function resendInvitation(id: string) {
  // Fresh 72h window. Token stays the same so existing links keep working.
  const expires_at = new Date(Date.now() + 72 * 3600 * 1000).toISOString()
  return supabase.from('invitations').update({ expires_at }).eq('id', id).select().single()
}

export async function listAllLocations() {
  return supabase
    .from('locations')
    .select('*')
    .is('it_scope', null) // Corporate and All Sites belong to IT Inventory
    .order('archived')
    .order('name')
}

export async function createLocation(params: {
  account_id: string
  name: string
  address?: string | null
  timezone: string
  latitude?: number | null
  longitude?: number | null
}) {
  return supabase.from('locations').insert(params).select().single()
}

export async function updateLocation(
  id: string,
  patch: Partial<Omit<LocationFull, 'id' | 'account_id' | 'created_at'>>,
) {
  return supabase.from('locations').update(patch).eq('id', id)
}

// Permanently delete a location. Destructive: related records cascade-delete.
// Returns the deleted row(s) so callers can detect an RLS/no-op block.
export async function deleteLocation(id: string) {
  return supabase.from('locations').delete().eq('id', id).select('id')
}

export function inviteUrl(token: string) {
  return `${SITE_URL}/invite/${token}`
}
