// deno test --no-lock --node-modules-dir=none supabase/functions/operator-mcp/oauth_test.ts
import { assert, assertEquals, assertNotEquals } from 'jsr:@std/assert@1'
import { CLAUDE_CALLBACKS, RESOURCE, emailIn, mayConnect, register, resourceMetadata, seal, sealKey, serverMetadata, token, unseal, type TokenDeps } from './oauth.ts'

const secret = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)))
const jwt = (email: string) => `h.${btoa(JSON.stringify({ sub: 'u1', email })).replace(/=+$/, '')}.s`

async function deps(reply: { status: number; body: unknown } | Error, sent: { url?: string; body?: URLSearchParams; auth?: string } = {}): Promise<TokenDeps> {
  return {
    key: await sealKey(secret),
    supabaseUrl: 'https://sb.test',
    anonKey: 'anon',
    clientId: 'cid',
    clientSecret: 'shh',
    fetch: ((url: string, init: RequestInit) => {
      if (reply instanceof Error) return Promise.reject(reply)
      sent.url = url
      sent.body = new URLSearchParams(String(init.body))
      sent.auth = new Headers(init.headers).get('Authorization') ?? ''
      return Promise.resolve(new Response(JSON.stringify(reply.body), { status: reply.status }))
    }) as unknown as typeof fetch,
  }
}
const codeForm = (over: Record<string, string> = {}) =>
  new URLSearchParams({ grant_type: 'authorization_code', client_id: 'cid', code: 'c', code_verifier: 'v', redirect_uri: CLAUDE_CALLBACKS[0], resource: RESOURCE, ...over })

Deno.test('metadata: Claude checks the resource address exactly', () => {
  assertEquals(resourceMetadata().resource, 'https://operator.washlyfe.com/mcp')
  const m = serverMetadata('https://sb.test')
  assertEquals(resourceMetadata().authorization_servers, [m.issuer])
  assertEquals(m.code_challenge_methods_supported, ['S256'])
})

Deno.test('who may connect', () => {
  // Every login, as shipped.
  assert(mayConnect('someone@mighty-wash.com'))
  assert(!mayConnect(null))
  assert(!mayConnect(''))
  // A list limits it to the people on it.
  assert(mayConnect('Kevan@WashLyfe.com', ['kevan@washlyfe.com']))
  assert(!mayConnect('someone@mighty-wash.com', ['kevan@washlyfe.com']))
})

Deno.test('register: Claude only', () => {
  const ok = register({ redirect_uris: [CLAUDE_CALLBACKS[0]], client_name: 'Claude' }, 'cid')
  assertEquals([ok.status, ok.body.client_id, ok.body.token_endpoint_auth_method], [201, 'cid', 'none'])
  for (const bad of [null, {}, { redirect_uris: [] }, { redirect_uris: ['https://evil.test/cb'] }, { redirect_uris: [CLAUDE_CALLBACKS[0], 'https://evil.test/cb'] }, { redirect_uris: ['https://claude.ai.evil.test/api/mcp/auth_callback'] }]) {
    assertEquals(register(bad, 'cid').status, 400)
  }
})

Deno.test('sealed tokens open only here, only as what they are', async () => {
  const key = await sealKey(secret)
  const s = await seal(key, 'access', 'token-é')
  assert(!s.includes('token'))
  assertNotEquals(s, await seal(key, 'access', 'token-é'))
  assertEquals(await unseal(key, 'access', s), 'token-é')
  assertEquals(await unseal(key, 'refresh', s), null)
  const other = await sealKey(btoa(String.fromCharCode(...new Uint8Array(32).fill(8))))
  assertEquals(await unseal(other, 'access', s), null)
  const flipped = s.slice(0, -2) + (s.endsWith('AA') ? 'BB' : 'AA')
  for (const bad of [flipped, 'opc1.', 'opc1.!!', jwt('kevan@washlyfe.com'), '', null]) assertEquals(await unseal(key, 'access', bad), null)
})

Deno.test('code exchange: Claude never receives the Supabase tokens', async () => {
  const sent: { url?: string; body?: URLSearchParams; auth?: string } = {}
  const access = jwt('kevan@washlyfe.com')
  const d = await deps({ status: 200, body: { access_token: access, refresh_token: 'rt-1', expires_in: 3600, scope: 'email' } }, sent)
  const r = await token(codeForm(), d)
  assertEquals(r.status, 200)
  assert(!JSON.stringify(r.body).includes(access) && !JSON.stringify(r.body).includes('rt-1'))
  assertEquals(await unseal(d.key, 'access', String(r.body.access_token)), access)
  assertEquals(await unseal(d.key, 'refresh', String(r.body.refresh_token)), 'rt-1')
  assertEquals(sent.url, 'https://sb.test/auth/v1/oauth/token')
  assertEquals(sent.auth, `Basic ${btoa('cid:shh')}`)
  assertEquals([sent.body!.get('code'), sent.body!.get('code_verifier'), sent.body!.get('resource'), sent.body!.get('client_id')], ['c', 'v', RESOURCE, null])

  const again = await token(new URLSearchParams({ grant_type: 'refresh_token', client_id: 'cid', refresh_token: String(r.body.refresh_token) }), d)
  assertEquals(again.status, 200)
  assertEquals(sent.body!.get('refresh_token'), 'rt-1')
})

Deno.test('code exchange: refusals', async () => {
  const good = { status: 200, body: { access_token: jwt('kevan@washlyfe.com'), refresh_token: 'r' } }
  assertEquals((await token(codeForm({ client_id: 'x' }), await deps(good))).status, 401)
  assertEquals((await token(codeForm({ redirect_uri: 'https://evil.test' }), await deps(good))).body.error, 'invalid_grant')
  assertEquals((await token(codeForm({ code_verifier: '' }), await deps(good))).body.error, 'invalid_request')
  assertEquals((await token(codeForm({ grant_type: 'password' }), await deps(good))).body.error, 'unsupported_grant_type')
  // A login we can't name gets nothing, even with a good code.
  const other = await token(codeForm(), await deps({ status: 200, body: { access_token: 'nonsense', refresh_token: 'r' } }))
  assertEquals([other.status, other.body.error, other.body.access_token], [400, 'access_denied', undefined])
  // A raw Supabase refresh token isn't accepted, nor is a sealed access token.
  const d = await deps(good)
  for (const rt of ['raw', await seal(d.key, 'access', 'x')]) {
    assertEquals((await token(new URLSearchParams({ grant_type: 'refresh_token', client_id: 'cid', refresh_token: rt }), d)).body.error, 'invalid_grant')
  }
})

Deno.test('Supabase errors: expired means sign in again, trouble means retry', async () => {
  const err = console.error
  console.error = () => {}
  try {
    assertEquals((await token(codeForm(), await deps({ status: 400, body: { code: 400, error_code: 'refresh_token_not_found' } }))).body.error, 'invalid_grant')
    for (const s of [429, 500, 502]) assertEquals((await token(codeForm(), await deps({ status: s, body: {} }))).status, 503)
    assertEquals((await token(codeForm(), await deps({ status: 401, body: { error: 'invalid_client' } }))).status, 503)
    assertEquals((await token(codeForm(), await deps(new Error('down')))).status, 503)
  } finally {
    console.error = err
  }
})

Deno.test('emailIn', () => {
  assertEquals(emailIn(jwt('a@b.c')), 'a@b.c')
  assertEquals(emailIn('nonsense'), null)
})
