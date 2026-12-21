// The sign-in side of the Claude connector (see index.ts).
//
// Claude signs a person in with OAuth. Supabase Auth runs the sign-in and Operator's
// approval page (/oauth/consent) asks the person; this file is the small layer in
// between, so that what Claude ends up holding is only good for this connector:
//
//   Claude gets SEALED tokens. A Supabase token is a full login: it works on the
//   database API and every edge function, writes included. So the token endpoint
//   here trades Claude's code at Supabase itself, encrypts what comes back, and
//   hands Claude the encrypted copy. Only this function can open it, and this
//   function only reads.
//   Only Claude can connect. Registration always answers with the one client that
//   exists in Supabase, and only for Claude's own return addresses. Supabase's open
//   registration stays off.

export const SITE = 'https://operator.washlyfe.com'
// What the person types into Claude. Claude checks the metadata's `resource` against
// it exactly.
export const RESOURCE = `${SITE}/mcp`
export const RESOURCE_METADATA = `${SITE}/.well-known/oauth-protected-resource/mcp`
// Where Claude's web, desktop and phone apps come back to after sign-in.
export const CLAUDE_CALLBACKS = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback']

// Who may use the connector. null is every login, each seeing what Operator AI would
// show them; a list of emails (lower case) limits it to those. The approval page keeps
// the same setting (src/features/auth/claudeConnector.ts): change both.
export const CONNECTOR_EMAILS: string[] | null = null

export const mayConnect = (email: string | null | undefined, list: string[] | null = CONNECTOR_EMAILS): boolean =>
  !!email && (list === null || list.includes(email.trim().toLowerCase()))

export function resourceMetadata() {
  return {
    resource: RESOURCE,
    resource_name: 'Operator',
    authorization_servers: [SITE],
    bearer_methods_supported: ['header'],
  }
}

export function serverMetadata(supabaseUrl: string) {
  return {
    issuer: SITE,
    authorization_endpoint: `${supabaseUrl}/auth/v1/oauth/authorize`,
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

// Claude asks for a client ID the first time someone connects.
export function register(body: unknown, clientId: string): Reply {
  const b = (body && typeof body === 'object' ? body : {}) as { redirect_uris?: unknown; client_name?: unknown }
  const uris = Array.isArray(b.redirect_uris) ? b.redirect_uris.map(String) : []
  if (!uris.length || uris.some((u) => !CLAUDE_CALLBACKS.includes(u))) {
    return refuse(400, 'invalid_redirect_uri', 'Operator only accepts connections from the Claude apps. Add it as a connector in Claude.')
  }
  return {
    status: 201,
    body: {
      client_id: clientId,
      client_name: typeof b.client_name === 'string' ? b.client_name.slice(0, 80) : 'Claude',
      redirect_uris: uris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    },
  }
}

// ---- sealing ----------------------------------------------------------------

type Kind = 'access' | 'refresh'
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

// ---- the token endpoint -----------------------------------------------------

export type TokenDeps = {
  key: CryptoKey
  supabaseUrl: string
  anonKey: string
  clientId: string
  clientSecret: string
  fetch?: typeof fetch
}

// The email in a token Supabase just gave us (so its signature needs no checking).
export function emailIn(jwt: string): string | null {
  try {
    const p = JSON.parse(new TextDecoder().decode(fromB64(jwt.split('.')[1] ?? '')))
    return typeof p.email === 'string' ? p.email : null
  } catch {
    return null
  }
}

export async function token(form: URLSearchParams, deps: TokenDeps): Promise<Reply> {
  if (form.get('client_id') !== deps.clientId) return refuse(401, 'invalid_client', 'Unknown client.')
  const grant = form.get('grant_type')
  const out = new URLSearchParams()
  if (grant === 'authorization_code') {
    const uri = form.get('redirect_uri') ?? ''
    if (!CLAUDE_CALLBACKS.includes(uri)) return refuse(400, 'invalid_grant', 'Unknown return address.')
    if (!form.get('code') || !form.get('code_verifier')) return refuse(400, 'invalid_request', 'code and code_verifier are required.')
    for (const k of ['grant_type', 'code', 'code_verifier', 'redirect_uri', 'resource']) if (form.get(k)) out.set(k, form.get(k)!)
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
        Authorization: `Basic ${btoa(`${deps.clientId}:${deps.clientSecret}`)}`,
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
  if (!mayConnect(emailIn(access))) return refuse(400, 'access_denied', 'The Claude connector is not turned on for this Operator login yet.')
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
