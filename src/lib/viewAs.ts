/* eslint-disable @typescript-eslint/no-explicit-any -- the guard wraps supabase-js objects in Proxies, whose method types are generic */
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { fnErrorMessage } from '@/lib/fnError'

// View as (super admin only). kevan@washlyfe.com signs in as someone else in the
// account to see Operator exactly as they do: their pages, their data and their
// server checks. The view-as edge function makes a one-time sign-in link for
// them, and the tab that follows it keeps their session in its own
// sessionStorage under a separate key (lib/supabase.ts), so the super admin's
// own session in localStorage, and every other tab, stays signed in as them.
// Exit signs that tab's borrowed session out and reloads. While viewing, the app
// is read-only (withViewAsGuard), so nothing is saved, sent or changed in the
// person's name. Every start is logged in view_as_log.

const KEY = 'operator.viewAs'
const MAX_HOURS = 12
// Storage key for the borrowed session (sessionStorage, this tab only).
export const VIEW_AS_STORAGE_KEY = 'operator-view-as-auth'
// Added to the sign-in link's return address so a tab without a view in progress
// can tell the tokens aren't meant for it and drop them.
export const VIEW_AS_PARAM = 'viewas'

export type ViewAsTarget = { id: string; name: string; email: string; role: string; role_category: string | null }
export type ViewAsState = { target: ViewAsTarget; actorEmail: string; startedAt: string }

export function readViewAs(): ViewAsState | null {
  try {
    const raw = sessionStorage.getItem(KEY)
    if (!raw) return null
    const s = JSON.parse(raw) as ViewAsState
    return s?.target?.id ? s : null
  } catch {
    return null
  }
}

export function clearViewAs() {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    /* storage unavailable */
  }
}

// Starts viewing as `target`: asks the server for their sign-in link, marks this
// tab, then follows the link, which reloads the tab as them. Returns an error
// message, or null once the page is on its way.
export async function startViewAs(client: SupabaseClient<any>, target: ViewAsTarget, actorEmail: string): Promise<string | null> {
  const { data, error } = await client.functions.invoke<{ url?: string; error?: string; message?: string }>('view-as', {
    body: { targetUserId: target.id },
  })
  if (error || !data?.url) return fnErrorMessage(error, data ?? null, 'Could not start view as.')
  const state: ViewAsState = { target, actorEmail, startedAt: new Date().toISOString() }
  try {
    sessionStorage.setItem(KEY, JSON.stringify(state))
  } catch {
    return 'This browser blocked the storage view as needs.'
  }
  window.location.assign(data.url)
  return null
}

// Ends viewing: signs the borrowed session out on the server for this one
// session only (scope 'local', so the person stays signed in everywhere else),
// then reloads, which picks the super admin's own session back up. The marker
// goes first so the sign-out event can't start a second exit.
export async function exitViewAs(auth: SupabaseClient<any>['auth']): Promise<void> {
  clearViewAs()
  try {
    await auth.signOut({ scope: 'local' })
  } catch {
    /* already gone */
  }
  window.location.assign('/app/dashboard')
}

// Checks the session the tab settled on against the view in progress: no
// session (the link failed or expired), someone other than the person, or a view
// older than MAX_HOURS ends it.
export function reconcileViewAs(session: Session | null, end: () => Promise<void>) {
  const st = readViewAs()
  if (!st) return
  const ok = session?.user.id === st.target.id && Date.now() - Date.parse(st.startedAt) < MAX_HOURS * 3600_000
  if (!ok) void end()
}

// ---- Read-only while viewing ----------------------------------------------------

export const VIEW_AS_READ_ONLY_MESSAGE = "Read-only while viewing as someone else. Exit view as to make changes."

// Edge functions that only read what a page shows (their own cache and token
// writes aside), so they run as the person. Everything else (sending, saving,
// syncing, and Operator AI, which saves the conversation to their history) is
// refused while viewing. A new read-only function the pages call belongs here.
export const VIEW_AS_READ_FUNCTIONS = new Set([
  'census-demographics', 'corenav-map', 'drb-house-accounts', 'drb-interior', 'drb-msa-audit',
  'flex-commissions', 'flexwash', 'flexwash-chargebacks', 'flexwash-labor', 'gatherup-rating',
  'get-billing-summary', 'google-calendar-events', 'isolved-labor', 'isolved-live', 'labor-plan', 'lube-stats',
  'member-lookup', 'places-search', 'reveal-fleet', 'site-performance', 'site-work-orders',
  'spot-cameras', 'tip-report', 'tips-hours',
])

// Database functions that only read: STABLE in Postgres, plus
// biometric_consent_status (a plain select). The rest can write and are refused.
export const VIEW_AS_READ_RPCS = new Set([
  'ai_search_conversations', 'biometric_consent_status', 'bonus_month', 'checklist_site_rms', 'currently_working', 'doc_folder_access', 'doc_folder_people',
  'esign_verify_pdf', 'get_invitation_info', 'interior_cars_washed', 'it_find_duplicates', 'it_overview',
  'it_resolve_tag', 'it_search', 'mcp_status', 'msa_pitch_dashboard', 'msa_transcript_dashboard',
  'site_audit_v2_rms', 'site_daily_bounds', 'site_daily_totals', 'site_ttaf_ytd', 'subs_sites',
])

const readOnlyError = () => Object.assign(new Error(VIEW_AS_READ_ONLY_MESSAGE), { name: 'ViewAsReadOnly', code: 'view_as_read_only', details: '', hint: '' })

// A query that never runs: it resolves to the read-only error however it's
// chained (or rejects with it after .throwOnError(), as a real query would).
function refused(): any {
  let throws = false
  const result = () =>
    throws
      ? Promise.reject(readOnlyError())
      : Promise.resolve({ data: null, error: readOnlyError(), count: null, status: 403, statusText: 'Read-only' })
  const self: any = new Proxy(function refusedQuery() {}, {
    get(_t, prop) {
      if (prop === 'then' || prop === 'catch' || prop === 'finally') {
        return (...args: any[]) => (result() as any)[prop](...args)
      }
      if (prop === 'throwOnError') {
        return () => {
          throws = true
          return self
        }
      }
      if (typeof prop === 'symbol') return undefined
      return () => self
    },
    apply: () => self,
  })
  return self
}

const passThrough = (t: any, prop: PropertyKey) => {
  const v = Reflect.get(t, prop)
  return typeof v === 'function' ? v.bind(t) : v
}

const TABLE_WRITES = new Set(['insert', 'update', 'upsert', 'delete'])
const STORAGE_WRITES = new Set(['upload', 'update', 'remove', 'move', 'copy', 'uploadToSignedUrl', 'createSignedUploadUrl'])
const BUCKET_WRITES = new Set(['createBucket', 'updateBucket', 'deleteBucket', 'emptyBucket'])

function guardFunctions(fns: any) {
  return new Proxy(fns, {
    get(t, prop) {
      if (prop === 'invoke') {
        return (name: string, opts?: unknown) =>
          VIEW_AS_READ_FUNCTIONS.has(name)
            ? t.invoke(name, opts)
            : Promise.resolve({ data: { error: 'view_as_read_only', message: VIEW_AS_READ_ONLY_MESSAGE }, error: readOnlyError() })
      }
      return passThrough(t, prop)
    },
  })
}

function guardStorage(storage: any) {
  return new Proxy(storage, {
    get(t, prop) {
      if (prop === 'from') {
        return (bucket: string) =>
          new Proxy(t.from(bucket), {
            get(api, p) {
              if (STORAGE_WRITES.has(String(p))) return async () => ({ data: null, error: readOnlyError() })
              return passThrough(api, p)
            },
          })
      }
      if (BUCKET_WRITES.has(String(prop))) return async () => ({ data: null, error: readOnlyError() })
      return passThrough(t, prop)
    },
  })
}

// Sign out ends the view as (the super admin comes back) rather than signing the
// person out; their password and email can't be changed.
function guardAuth(auth: any, end: () => Promise<void>) {
  return new Proxy(auth, {
    get(t, prop) {
      if (prop === 'signOut') {
        return async () => {
          await end()
          return { error: null }
        }
      }
      if (prop === 'updateUser' || prop === 'resetPasswordForEmail') return async () => ({ data: { user: null }, error: readOnlyError() })
      return passThrough(t, prop)
    },
  })
}

// The client the app uses while viewing: reads go through as the person; table
// writes, storage writes, writing database functions and edge functions not on
// the read lists come back with the read-only error instead of running.
export function withViewAsGuard<C extends SupabaseClient<any>>(client: C, end: () => Promise<void>): C {
  const guardDb = (db: any): any =>
    new Proxy(db, {
      get(t, prop) {
        if (prop === 'from') {
          return (table: string) =>
            new Proxy(t.from(table), {
              get(qb, p) {
                if (TABLE_WRITES.has(String(p))) return () => refused()
                return passThrough(qb, p)
              },
            })
        }
        if (prop === 'rpc') return (fn: string, ...rest: unknown[]) => (VIEW_AS_READ_RPCS.has(fn) ? t.rpc(fn, ...rest) : refused())
        if (prop === 'schema') return (s: string) => guardDb(t.schema(s))
        if (prop === 'functions' && t.functions) return guardFunctions(t.functions)
        if (prop === 'storage' && t.storage) return guardStorage(t.storage)
        if (prop === 'auth' && t.auth) return guardAuth(t.auth, end)
        return passThrough(t, prop)
      },
    })
  return guardDb(client) as C
}
