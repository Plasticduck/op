// The sign-in side of the connector (see index.ts), for Claude and ChatGPT ("the app").
//
// The app signs a person in with OAuth. Supabase Auth runs the sign-in and Operator's
// approval page (/oauth/consent) asks the person; this file is the small layer in
// between, so that what the app ends up holding is only good for this connector:
//
//   The app gets SEALED tokens. A Supabase token is a full login: it works on the
//   database API and every edge function, writes included. So the token endpoint
//   here trades the app's code at Supabase itself, encrypts what comes back, and
//   hands over the encrypted copy. Only this function can open it, and this
//   function only reads.
//   Only Claude and ChatGPT can connect. Each has one client in Supabase, and
//   registration answers with it only for that app's own return addresses. Supabase's
//   open registration stays off.
//   Only for this connector. Another connector could name Operator as its sign-in and
//   end up holding the token, so a sign-in asked for on behalf of any other address
//   (`resource`) is refused.
//
// ChatGPT gives every setup its own return address, and Supabase only goes back to
// addresses it knows. So ChatGPT's sign-ins come back to /callback here, which sends
// the person on to the address ChatGPT asked for.

export const SITE = 'https://operator.washlyfe.com'
// What the person types into Claude. Claude checks the metadata's `resource` against
// it exactly.
export const RESOURCE = `${SITE}/mcp`
export const RESOURCE_METADATA = `${SITE}/.well-known/oauth-protected-resource/mcp`
// Where Claude's web, desktop and phone apps come back to after sign-in.
export const CLAUDE_CALLBACKS = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback']
// ChatGPT's: one address per setup, or the older shared one.
const CHATGPT_CALLBACK = /^https:\/\/chatgpt\.com\/(connector\/oauth\/[A-Za-z0-9_-]{1,200}|connector_platform_oauth_redirect)$/

export type AppId = 'claude' | 'chatgpt'
// `emails` is who may connect it. null is every login, each seeing what Operator AI
// would show them; a list of emails (lower case) limits it to those. The approval page
// keeps the same setting (src/features/auth/connectorApps.ts): change both.
export const APPS: Record<AppId, { name: string; emails: string[] | null; returnsTo: (uri: string) => boolean }> = {
  claude: { name: 'Claude', emails: null, returnsTo: (uri) => CLAUDE_CALLBACKS.includes(uri) },
  chatgpt: { name: 'ChatGPT', emails: ['kevan@washlyfe.com'], returnsTo: (uri) => CHATGPT_CALLBACK.test(uri) },
}
const APP_IDS = Object.keys(APPS) as AppId[]

export const mayConnect = (app: AppId, email: string | null | undefined, list: string[] | null = APPS[app].emails): boolean =>
  !!email && (list === null || list.includes(email.trim().toLowerCase()))

// The apps' clients in Supabase Auth. ChatGPT is off when its secrets aren't set.
export type Clients = Partial<Record<AppId, { id: string; secret: string }>>
const appFor = (clientId: string | null | undefined, clients: Clients): AppId | null =>
  (clientId && APP_IDS.find((a) => clients[a]?.id === clientId)) || null

// Was the sign-in asked for on behalf of this connector? Nothing else can be served from
// this address, so the address is what counts.
export function forThisConnector(resource: string | null): boolean {
  try {
    return new URL(resource ?? '').origin === SITE
  } catch {
    return false
  }
}

export function resourceMetadata() {
  return {
    resource: RESOURCE,
    resource_name: 'Operator',
    authorization_servers: [SITE],
    bearer_methods_supported: ['header'],
  }
}

const functionUrl = (supabaseUrl: string) => `${supabaseUrl}/functions/v1/operator-mcp`
export const callbackUrl = (supabaseUrl: string) => `${functionUrl(supabaseUrl)}/callback`

export function serverMetadata(supabaseUrl: string) {
  return {
    issuer: SITE,
    // Straight to the function, not through operator.washlyfe.com: the site's service
    // worker answers page loads there.
    authorization_endpoint: `${functionUrl(supabaseUrl)}/authorize`,
    token_endpoint: `${SITE}/mcp/token`,
    registration_endpoint: `${SITE}/mcp/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'],
  }
}

export type Reply = { status: number; body: Record<string, unknown> }
const refuse = (status: number, error: string, error_description: string): Reply => ({ status, body: { error, error_description } })

// The app asks for a client ID the first time someone connects.
export function register(body: unknown, clients: Clients): Reply {
  const b = (body && typeof body === 'object' ? body : {}) as { redirect_uris?: unknown; client_name?: unknown }
  const uris = Array.isArray(b.redirect_uris) ? b.redirect_uris.map(String) : []
  const app = uris.length ? APP_IDS.find((a) => clients[a] && uris.every(APPS[a].returnsTo)) : undefined
  if (!app) {
    // Which address was turned away, to tell a new Claude or ChatGPT one from a stranger.
    console.log(JSON.stringify({ register: 'refused', to: uris.slice(0, 5).map((u) => u.split('?')[0].slice(0, 120)) }))
    return refuse(400, 'invalid_redirect_uri', 'Operator only accepts connections from Claude and ChatGPT. Add it as a connector there.')
  }
  return {
    status: 201,
    body: {
      client_id: clients[app]!.id,
      client_name: typeof b.client_name === 'string' ? b.client_name.slice(0, 80) : APPS[app].name,
      redirect_uris: uris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    },
  }
}

// ---- sealing ----------------------------------------------------------------

type Kind = 'access' | 'refresh' | 'state' | 'code'
const PREFIX = 'opc1.'

const toB64 = (bytes: Uint8Array): string => {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
const fromB64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

export const sealKey = (secret: string): Promise<CryptoKey> => {
  const raw = fromB64(secret)
  if (raw.length !== 32) throw new Error('The connector key must be 32 bytes, base64.')
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

// The kind is bound in, so a refresh token can't be used as an access token.
export async function seal(key: CryptoKey, kind: Kind, token: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(kind) }, key, new TextEncoder().encode(token)))
  const out = new Uint8Array(iv.length + data.length)
  out.set(iv)
  out.set(data, iv.length)
  return PREFIX + toB64(out)
}

export async function unseal(key: CryptoKey, kind: Kind, sealed: string | null | undefined): Promise<string | null> {
  if (!sealed?.startsWith(PREFIX)) return null
  try {
    const raw = fromB64(sealed.slice(PREFIX.length))
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12), additionalData: new TextEncoder().encode(kind) }, key, raw.slice(12))
    return new TextDecoder().decode(plain)
  } catch {
    return null
  }
}

// ---- starting a sign-in, and coming back from it ----------------------------

export type Deps = { key: CryptoKey; supabaseUrl: string; clients: Clients }
export type Go = { to: string }

export async function authorize(q: URLSearchParams, { key, supabaseUrl, clients }: Deps): Promise<Reply | Go> {
  const app = appFor(q.get('client_id'), clients)
  if (!app) return refuse(400, 'invalid_client', 'Unknown client. Remove Operator from the app and add it again.')
  const uri = q.get('redirect_uri') ?? ''
  if (!APPS[app].returnsTo(uri)) return refuse(400, 'invalid_request', 'Unknown return address.')
  const resource = q.get('resource')
  // Checked again when the code is traded, for an app that went straight to Supabase.
  if (resource !== null || app === 'chatgpt') {
    if (!forThisConnector(resource)) return refuse(400, 'invalid_target', 'This sign-in was asked for by a connector that is not Operator, so it was stopped.')
  }
  const start = `${supabaseUrl}/auth/v1/oauth/authorize`
  // Supabase knows Claude's return addresses, so its sign-in goes there as it is.
  if (app === 'claude') return { to: `${start}?${q}` }

  const challenge = q.get('code_challenge')
  if (q.get('response_type') !== 'code' || !challenge || q.get('code_challenge_method') !== 'S256') {
    return refuse(400, 'invalid_request', 'A code sign-in with an S256 code_challenge is required.')
  }
  const state = await seal(key, 'state', JSON.stringify({ u: uri, s: q.get('state'), t: Date.now() }))
  const out = new URLSearchParams({
    response_type: 'code',
    client_id: clients[app]!.id,
    redirect_uri: callbackUrl(supabaseUrl),
    code_challenge: challenge,
    code_challenge_method: 'S256',
    resource: resource!,
    state,
  })
  return { to: `${start}?${out}` }
}

const STATE_MINUTES = 30

export async function callback(q: URLSearchParams, { key }: Deps, now = Date.now()): Promise<Reply | Go> {
  const opened = await unseal(key, 'state', q.get('state'))
  const st = opened ? JSON.parse(opened) as { u: string; s: string | null; t: number } : null
  if (!st || now - st.t > STATE_MINUTES * 60_000 || !APPS.chatgpt.returnsTo(st.u)) {
    return refuse(400, 'invalid_request', 'That sign-in has expired. Start again from ChatGPT.')
  }
  const to = new URL(st.u)
  const code = q.get('code')
  // The address is sealed in with the code, so it can only be traded for the same one.
  if (code) to.searchParams.set('code', await seal(key, 'code', JSON.stringify({ c: code, u: st.u })))
  else {
    to.searchParams.set('error', q.get('error') ?? 'server_error')
    if (q.get('error_description')) to.searchParams.set('error_description', q.get('error_description')!)
  }
  if (st.s !== null) to.searchParams.set('state', st.s)
  return { to: to.href }
}

// ---- the token endpoint -----------------------------------------------------

export type TokenDeps = Deps & { anonKey: string; fetch?: typeof fetch }

// What a token says, for one that came from Supabase or that it has just vouched for (so
// its signature needs no checking).
function claim(jwt: string, name: 'email' | 'client_id'): string | null {
  try {
    const p = JSON.parse(new TextDecoder().decode(fromB64(jwt.split('.')[1] ?? '')))
    return typeof p[name] === 'string' ? p[name] : null
  } catch {
    return null
  }
}
export const emailIn = (jwt: string) => claim(jwt, 'email')
// Which app a token was made for. Whoever holds one already passed that app's list when
// it was made, so a token that doesn't say is taken as Claude's.
export function appIn(jwt: string, clients: Clients): AppId | null {
  const id = claim(jwt, 'client_id')
  return id ? appFor(id, clients) : 'claude'
}

export async function token(form: URLSearchParams, deps: TokenDeps): Promise<Reply> {
  const app = appFor(form.get('client_id'), deps.clients)
  if (!app) return refuse(401, 'invalid_client', 'Unknown client.')
  const client = deps.clients[app]!
  if (form.get('resource') && !forThisConnector(form.get('resource'))) return refuse(400, 'invalid_target', 'This sign-in is not for Operator.')
  const grant = form.get('grant_type')
  const out = new URLSearchParams()
  if (grant === 'authorization_code') {
    const uri = form.get('redirect_uri') ?? ''
    if (!APPS[app].returnsTo(uri)) return refuse(400, 'invalid_grant', 'Unknown return address.')
    if (!form.get('code') || !form.get('code_verifier')) return refuse(400, 'invalid_request', 'code and code_verifier are required.')
    for (const k of ['grant_type', 'code', 'code_verifier', 'redirect_uri', 'resource']) if (form.get(k)) out.set(k, form.get(k)!)
    if (app === 'chatgpt') {
      const opened = await unseal(deps.key, 'code', form.get('code'))
      const made = opened ? JSON.parse(opened) as { c: string; u: string } : null
      if (made?.u !== uri) return refuse(400, 'invalid_grant', 'That sign-in has expired. Connect Operator again.')
      out.set('code', made.c)
      out.set('redirect_uri', callbackUrl(deps.supabaseUrl))
    }
  } else if (grant === 'refresh_token') {
    const rt = await unseal(deps.key, 'refresh', form.get('refresh_token'))
    if (!rt) return refuse(400, 'invalid_grant', 'Sign in again.')
    out.set('grant_type', 'refresh_token')
    out.set('refresh_token', rt)
    if (form.get('resource')) out.set('resource', form.get('resource')!)
  } else {
    return refuse(400, 'unsupported_grant_type', 'Use authorization_code or refresh_token.')
  }

  let res: Response
  try {
    res = await (deps.fetch ?? fetch)(`${deps.supabaseUrl}/auth/v1/oauth/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: `Basic ${btoa(`${client.id}:${client.secret}`)}`,
        apikey: deps.anonKey,
      },
      body: out.toString(),
      signal: AbortSignal.timeout(9000),
    })
  } catch {
    return refuse(503, 'temporarily_unavailable', 'Operator sign-in is not answering. Try again.')
  }
  const d = await res.json().catch(() => ({})) as Record<string, unknown>
  if (!res.ok) {
    const why = String(d.error_description ?? d.msg ?? d.message ?? d.error ?? res.status)
    console.error(`token: supabase said ${res.status} ${String(d.error ?? d.error_code ?? '')} ${why}`)
    if (res.status === 429 || res.status >= 500) return refuse(503, 'temporarily_unavailable', 'Operator sign-in is busy. Try again.')
    // Our own client being refused is a setup problem, not something signing in again fixes.
    if (d.error === 'invalid_client') return refuse(503, 'temporarily_unavailable', 'The connector is not set up correctly.')
    return refuse(400, 'invalid_grant', 'That sign-in has expired. Connect Operator again.')
  }
  const access = String(d.access_token ?? '')
  const refresh = String(d.refresh_token ?? '')
  if (!access) return refuse(503, 'temporarily_unavailable', 'Operator sign-in returned nothing. Try again.')
  // Not invalid_grant: clients answer that by quietly trying again.
  if (!mayConnect(app, emailIn(access))) return refuse(400, 'access_denied', `The ${APPS[app].name} connector is not turned on for this Operator login yet.`)
  return {
    status: 200,
    body: {
      access_token: await seal(deps.key, 'access', access),
      token_type: 'Bearer',
      expires_in: Number(d.expires_in) || 3600,
      ...(refresh ? { refresh_token: await seal(deps.key, 'refresh', refresh) } : {}),
      ...(typeof d.scope === 'string' ? { scope: d.scope } : {}),
    },
  }
}
