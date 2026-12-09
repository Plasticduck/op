// view-as — Supabase Edge Function (Deno).
// Lets the super admin (kevan@washlyfe.com) open Operator as someone else in
// their account, to see exactly what that person sees. Returns a one-time
// sign-in link for the person (the same generateLink flow enter-demo uses); the
// app follows it in one tab, keeping the borrowed session in that tab's
// sessionStorage, and stays read-only there (src/lib/viewAs.ts).
//
// Body: { targetUserId }
// Only the super admin's own login can call it; the person must be in the same
// account and not the caller. Every start is written to view_as_log first, and
// no link is returned if that write fails.
// Auto-provided: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY.
// Optional: APP_URL (where the link lands when the request has no known Origin).

import { createClient } from 'npm:@supabase/supabase-js@2'

const SUPER_ADMIN_EMAIL = 'kevan@washlyfe.com'

const ALLOWED_ORIGINS = new Set<string>([
  'https://operator.washlyfe.com',
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:4173',
])

function corsHeaders(origin: string | null): Record<string, string> {
  const allow = origin && ALLOWED_ORIGINS.has(origin) ? origin : 'https://operator.washlyfe.com'
  return {
    'Access-Control-Allow-Origin': allow,
    'Vary': 'Origin',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin')
  const json = (body: unknown, status: number) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(origin), 'Content-Type': 'application/json' } })
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(origin) })
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const url = Deno.env.get('SUPABASE_URL')!
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

  const auth = req.headers.get('Authorization') ?? ''
  if (!auth.startsWith('Bearer ')) return json({ error: 'unauthorized', message: 'Sign in first.' }, 401)
  const userClient = createClient(url, anonKey, { global: { headers: { Authorization: auth } } })
  const { data: u } = await userClient.auth.getUser()
  const caller = u.user
  if (!caller?.email) return json({ error: 'unauthorized', message: 'Sign in first.' }, 401)
  if (caller.email.trim().toLowerCase() !== SUPER_ADMIN_EMAIL) {
    return json({ error: 'forbidden', message: 'Only the super admin can view as someone else.' }, 403)
  }

  let body: { targetUserId?: unknown } = {}
  try {
    body = await req.json()
  } catch {
    /* empty body */
  }
  const targetId = typeof body.targetUserId === 'string' ? body.targetUserId : ''
  if (!UUID.test(targetId)) return json({ error: 'bad_request', message: 'Pick someone to view as.' }, 400)
  if (targetId === caller.id) return json({ error: 'bad_request', message: "That's you." }, 400)

  const svc = createClient(url, serviceKey, { auth: { persistSession: false } })

  const { data: rows, error: rowsErr } = await svc
    .from('users')
    .select('id, account_id, name, email, role, role_category')
    .in('id', [caller.id, targetId])
  if (rowsErr) return json({ error: 'lookup_failed', message: 'Could not look that person up.' }, 500)
  const me = rows?.find((r) => r.id === caller.id)
  const target = rows?.find((r) => r.id === targetId)
  if (!me || !target || target.account_id !== me.account_id) {
    return json({ error: 'not_found', message: "That person isn't in your account." }, 404)
  }

  // The sign-in email is the auth user's, which is the one the link is minted for.
  const { data: authUser, error: authErr } = await svc.auth.admin.getUserById(targetId)
  const targetEmail = authUser?.user?.email
  if (authErr || !targetEmail) {
    return json({ error: 'no_login', message: `${target.name} doesn't have a login to view as.` }, 404)
  }

  const { error: logErr } = await svc.from('view_as_log').insert({
    account_id: me.account_id,
    actor_id: caller.id,
    actor_email: caller.email,
    target_id: targetId,
    target_email: targetEmail,
    target_name: target.name,
  })
  if (logErr) return json({ error: 'log_failed', message: 'Could not record the view, so it was not started.' }, 500)

  // Land back where the request came from (the live site, or a local dev
  // server); `viewas` tells a tab with no view in progress to drop the tokens.
  const appUrl = origin && ALLOWED_ORIGINS.has(origin) ? origin : (Deno.env.get('APP_URL') ?? 'https://operator.washlyfe.com')
  const { data: link, error } = await svc.auth.admin.generateLink({
    type: 'magiclink',
    email: targetEmail,
    options: { redirectTo: `${appUrl}/app/dashboard?viewas=1` },
  })
  const actionLink = link?.properties?.action_link
  if (error || !actionLink) return json({ error: 'link_failed', message: 'Could not start view as. Try again.' }, 500)

  return json(
    {
      url: actionLink,
      target: { id: target.id, name: target.name, email: target.email, role: target.role, role_category: target.role_category },
    },
    200,
  )
})
