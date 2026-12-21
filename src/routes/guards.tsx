import { useEffect, useState, type ReactNode } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/Button'
import { permRole, type Role, type PermRole } from '@/lib/rbac'
import { usePageAccess } from '@/lib/pageAccess'
import { MIGHTY_WASH_ACCOUNT_ID, pageForPath } from '@/components/layout/Sidebar'

function FullScreenLoader() {
  return (
    <div className="grid h-dvh place-items-center bg-content text-ink-muted">
      <Loader2 className="size-6 animate-spin" />
    </div>
  )
}

// Session exists but no profile row yet. Normally this is the brief window
// during signup before signup_account creates the row — we retry once and the
// page re-renders into the app as soon as the profile loads. If it never
// resolves (orphaned auth user), offer a way out instead of hanging forever.
function ProfilePending() {
  const { refreshProfile, signOut } = useAuth()
  const [stuck, setStuck] = useState(false)

  useEffect(() => {
    void refreshProfile()
    const t = setTimeout(() => setStuck(true), 6000)
    return () => clearTimeout(t)
  }, [refreshProfile])

  if (!stuck) return <FullScreenLoader />
  return (
    <div className="grid h-dvh place-items-center bg-content px-4 text-center">
      <div className="max-w-sm">
        <p className="text-sm text-ink">We couldn't finish loading your account.</p>
        <p className="mt-1 text-sm text-ink-muted">
          Your sign-up may not have completed. Try signing in again.
        </p>
        <Button className="mt-4" onClick={() => void signOut()}>
          Back to sign in
        </Button>
      </div>
    </div>
  )
}

// Gates /app/* — requires a session AND a loaded profile.
export function RequireAuth() {
  const { session, profile, loading } = useAuth()
  const location = useLocation()

  if (loading) return <FullScreenLoader />
  if (!session) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }
  if (!profile) return <ProfilePending />
  return <Outlet />
}

// The super admin's grant or block for the page at the current path (page_access):
// 'loading' while it loads, else true, false, or undefined when there's none.
function useRouteGrant(): boolean | 'loading' | undefined {
  const location = useLocation()
  const { mine, loading } = usePageAccess()
  const page = pageForPath(location.pathname)
  if (!page) return undefined
  const v = mine(page.to)
  return v === undefined && loading ? 'loading' : v
}

// What a guard renders when its own rule says no: the page anyway if the super
// admin granted it to this person, otherwise the dashboard.
function Denied({ grant, children }: { grant: boolean | 'loading' | undefined; children: ReactNode }) {
  if (grant === true) return <>{children}</>
  if (grant === 'loading') return null
  return <Navigate to="/app/dashboard" replace />
}

export function RequireRole({ allow, children }: { allow: Role[]; children: ReactNode }) {
  const { profile } = useAuth()
  const grant = useRouteGrant()
  if (!profile) return null
  if (!allow.includes(profile.role)) return <Denied grant={grant}>{children}</Denied>
  return <>{children}</>
}

// Gates on the effective permission role (a user's category wins over their base
// role), so a page can be limited to Regional Manager / Executive (and Admin)
// without opening it to every plain manager. Enforces at the route what the nav
// already hides, closing the direct-URL gap.
export function RequirePermRole({ allow, children }: { allow: PermRole[]; children: ReactNode }) {
  const { profile } = useAuth()
  const grant = useRouteGrant()
  if (!profile) return null
  if (!allow.includes(permRole(profile.role, profile.role_category))) return <Denied grant={grant}>{children}</Denied>
  return <>{children}</>
}

// Feature is enabled per-account (Mighty Wash only for now). Non-enabled
// accounts that reach the URL directly are bounced to the dashboard.
export function RequireGmBonus({ children }: { children: ReactNode }) {
  const { profile } = useAuth()
  if (!profile) return null
  if (!profile.gm_bonus_enabled) return <Navigate to="/app/dashboard" replace />
  return <>{children}</>
}

// Pages built on the SiteWatch dashboard / FlexWash data (Mighty Wash): only for
// accounts with site performance wired up, since that data isn't account-scoped.
export function RequireSitePerformance({ children }: { children: ReactNode }) {
  const { profile } = useAuth()
  if (!profile) return null
  if (!profile.site_performance_enabled) return <Navigate to="/app/dashboard" replace />
  return <>{children}</>
}

// Built for Mighty Wash itself (Super Mighty Maxx is set in its sites): other accounts, the
// public demo among them, that reach the URL directly are bounced to the dashboard.
export function RequireMightyWash({ children }: { children: ReactNode }) {
  const { profile } = useAuth()
  if (!profile) return null
  if (profile.account_id !== MIGHTY_WASH_ACCOUNT_ID) return <Navigate to="/app/dashboard" replace />
  return <>{children}</>
}

// Payroll labor is limited to a single admin (kevan@washlyfe.com) for now.
export function RequireSuperAdmin({ children }: { children: ReactNode }) {
  const { profile } = useAuth()
  const grant = useRouteGrant()
  if (!profile) return null
  if ((profile.email ?? '').toLowerCase() !== 'kevan@washlyfe.com') return <Denied grant={grant}>{children}</Denied>
  return <>{children}</>
}

// Restrict a route to a specific set of emails (for super-admin HR pages gated
// outside the role system, since owners can't be restricted by role). Lowercase.
export function RequireEmails({ allow, children }: { allow: string[]; children: ReactNode }) {
  const { profile } = useAuth()
  const grant = useRouteGrant()
  if (!profile) return null
  if (!allow.includes((profile.email ?? '').toLowerCase())) return <Denied grant={grant}>{children}</Denied>
  return <>{children}</>
}

// Named admins, or anyone whose perm role is listed (e.g. every Regional
// Manager). The page itself narrows what each one sees.
export function RequireEmailsOrRoles({ allow, roles, children }: { allow: string[]; roles: PermRole[]; children: ReactNode }) {
  const { profile } = useAuth()
  const grant = useRouteGrant()
  if (!profile) return null
  const ok = allow.includes((profile.email ?? '').toLowerCase()) || roles.includes(permRole(profile.role, profile.role_category))
  if (!ok) return <Denied grant={grant}>{children}</Denied>
  return <>{children}</>
}

// Public auth pages bounce already-onboarded users into the app. We require a
// *profile*, not just a session — during signup the session flips to
// authenticated before the account row exists, and redirecting on session alone
// would yank the user off the signup form mid-submit.
export function RedirectIfAuthed() {
  const { session, profile, loading } = useAuth()
  const from = (useLocation().state as { from?: string } | null)?.from
  if (loading) return <FullScreenLoader />
  if (session && profile) return <Navigate to={from ?? '/app/dashboard'} replace />
  return <Outlet />
}
