import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { exitViewAs, readViewAs, VIEW_AS_PARAM, VIEW_AS_STORAGE_KEY, withViewAsGuard } from '@/lib/viewAs'

const url = import.meta.env.VITE_SUPABASE_URL
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!url || !anon) {
  // Surface this loudly during dev — the app cannot function without it.
  // eslint-disable-next-line no-console
  console.error(
    '[supabase] Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY in .env.local',
  )
}

// supabase-js serializes auth ops behind navigator.locks. In practice that lock
// can wedge — most often when HMR (or StrictMode) creates a second client on
// the same storage key — and then getSession()/token refresh hang forever,
// leaving the app stuck on the auth loader. We don't need cross-tab lock
// coordination here, so use a passthrough lock that just runs the operation.
const passthroughLock = async <R,>(
  _name: string,
  _acquireTimeout: number,
  fn: () => Promise<R>,
): Promise<R> => fn()

// A tab that's viewing as someone (super admin, lib/viewAs.ts) keeps their
// session in its own sessionStorage under a separate key, so the super admin's
// session in localStorage and their other tabs are never touched.
const viewing = typeof window !== 'undefined' ? readViewAs() : null

// A view-as sign-in link that lands in a tab with no view in progress (marker
// lost): don't let the normal client take those tokens, and clear them from the URL.
const strayViewAsLink =
  !viewing && typeof window !== 'undefined' && new URLSearchParams(window.location.search).has(VIEW_AS_PARAM)
if (strayViewAsLink) window.history.replaceState(null, '', window.location.pathname)

function makeClient(): SupabaseClient<Database> {
  return createClient<Database>(url ?? 'http://localhost', anon ?? 'public-anon-key-missing', {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: !strayViewAsLink,
      lock: passthroughLock,
      ...(viewing ? { storageKey: VIEW_AS_STORAGE_KEY, storage: window.sessionStorage } : {}),
    },
  })
}

// Reuse a single client across HMR reloads so we never have two GoTrueClients
// fighting over the same storage key.
const g = globalThis as typeof globalThis & {
  __tunnelsyncSupabase?: SupabaseClient<Database>
}
const base: SupabaseClient<Database> = g.__tunnelsyncSupabase ?? makeClient()
if (import.meta.env.DEV) g.__tunnelsyncSupabase = base

// Ends a view as through the unguarded client (the guarded one turns sign-out into this).
export const endViewAs = () => exitViewAs(base.auth)

// While viewing, the app gets a read-only client: reads run as the person,
// writes come back with an error instead of running.
export const supabase: SupabaseClient<Database> = viewing ? withViewAsGuard(base, endViewAs) : base
