// deno test --no-lock --node-modules-dir=none supabase/functions/operator-mcp/oauth_test.ts
import { assert, assertEquals, assertNotEquals } from 'jsr:@std/assert@1'
import { APPS, CLAUDE_CALLBACKS, RESOURCE, appIn, authorize, callback, callbackUrl, emailIn, forThisConnector, mayConnect, register, resourceMetadata, seal, sealKey, serverMetadata, token, unseal, type Clients, type Reply, type TokenDeps } from './oauth.ts'

const secret = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)))
const jwt = (email: string, client_id?: string) => `h.${btoa(JSON.stringify({ sub: 'u1', email, client_id })).replace(/=+$/, '')}.s`
const clients: Clients = { claude: { id: 'cid', secret: 'shh' }, chatgpt: { id: 'gid', secret: 'gshh' } }
const GPT = 'https://chatgpt.com/connector/oauth/Ab_1-z'

async function deps(reply: { status: number; body: unknown } | Error, sent: { url?: string; body?: URLSearchParams; auth?: string } = {}): Promise<TokenDeps> {
  return {
    key: await sealKey(secret),
    supabaseUrl: 'https://sb.test',
    anonKey: 'anon',
    clients,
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

const quiet = (fn: () => void) => {
  const log = console.log
  console.log = () => {}
  try {
    fn()
  } finally {
    console.log = log
  }
}

Deno.test('metadata: Claude checks the resource address exactly', () => {
  assertEquals(resourceMetadata().resource, 'https://operator.washlyfe.com/mcp')
  const m = serverMetadata('https://sb.test')
  assertEquals(resourceMetadata().authorization_servers, [m.issuer])
  assertEquals(m.code_challenge_methods_supported, ['S256'])
})

Deno.test('who may connect', () => {
  // Every login, as shipped.
  for (const app of ['claude', 'chatgpt'] as const) {
    assert(mayConnect(app, 'someone@mighty-wash.com'))
    assert(!mayConnect(app, null))
    assert(!mayConnect(app, ''))
  }
  // A list limits it to the people on it.
  assert(mayConnect('claude', 'Kevan@WashLyfe.com', ['kevan@washlyfe.com']))
  assert(!mayConnect('claude', 'someone@mighty-wash.com', ['kevan@washlyfe.com']))
})

Deno.test('register: Claude and ChatGPT only, each with its own client', () => {
  const ok = register({ redirect_uris: [CLAUDE_CALLBACKS[0]], client_name: 'Claude' }, clients)
  assertEquals([ok.status, ok.body.client_id, ok.body.token_endpoint_auth_method], [201, 'cid', 'none'])
  quiet(() => {
    for (const bad of [null, {}, { redirect_uris: [] }, { redirect_uris: ['https://evil.test/cb'] }, { redirect_uris: [CLAUDE_CALLBACKS[0], 'https://evil.test/cb'] }, { redirect_uris: ['https://claude.ai.evil.test/api/mcp/auth_callback'] },
      { redirect_uris: [CLAUDE_CALLBACKS[0], GPT] }, { redirect_uris: ['https://chatgpt.com/connector/oauth/a/../../evil'] }, { redirect_uris: ['https://chatgpt.com/connector/oauth/'] }, { redirect_uris: [`${GPT}?x=1`] }, { redirect_uris: ['http://chatgpt.com/connector/oauth/a'] }, { redirect_uris: ['https://chatgpt.com.evil.test/connector/oauth/a'] }]) {
      assertEquals(register(bad, clients).status, 400)
    }
  })
  for (const uri of [GPT, 'https://chatgpt.com/connector_platform_oauth_redirect']) {
    const r = register({ redirect_uris: [uri] }, clients)
    assertEquals([r.status, r.body.client_id, r.body.client_name], [201, 'gid', 'ChatGPT'])
  }
  // Without its secrets ChatGPT is simply off.
  quiet(() => assertEquals(register({ redirect_uris: [GPT] }, { claude: clients.claude }).status, 400))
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

Deno.test('a sign-in asked for by another connector is refused', async () => {
  for (const [r, ok] of [[RESOURCE, true], ['https://operator.washlyfe.com', true], ['https://evil.test/mcp', false], ['https://operator.washlyfe.com.evil.test/mcp', false], ['nonsense', false], [null, false]] as const) assertEquals(forThisConnector(r), ok, String(r))
  const good = { status: 200, body: { access_token: jwt('kevan@washlyfe.com'), refresh_token: 'r' } }
  const sent: { url?: string } = {}
  assertEquals((await token(codeForm({ resource: 'https://evil.test/mcp' }), await deps(good, sent))).body.error, 'invalid_target')
  assertEquals(sent.url, undefined)
  const d = await deps(good)
  for (const id of ['cid', 'gid']) {
    const r = await authorize(new URLSearchParams({ client_id: id, redirect_uri: id === 'cid' ? CLAUDE_CALLBACKS[0] : GPT, resource: 'https://evil.test/mcp', response_type: 'code', code_challenge: 'x', code_challenge_method: 'S256' }), d) as Reply
    assertEquals(r.body.error, 'invalid_target')
  }
})

Deno.test('Claude goes to Supabase exactly as it asked', async () => {
  const q = new URLSearchParams({ response_type: 'code', client_id: 'cid', redirect_uri: CLAUDE_CALLBACKS[0], code_challenge: 'x', code_challenge_method: 'S256', state: 'a b&c', resource: RESOURCE })
  const r = await authorize(q, await deps({ status: 200, body: {} })) as { to: string }
  const u = new URL(r.to)
  assertEquals(u.origin + u.pathname, 'https://sb.test/auth/v1/oauth/authorize')
  assertEquals([...u.searchParams], [...q])
})

Deno.test('ChatGPT: there and back, and the code only works from where it was asked for', async () => {
  const sent: { url?: string; body?: URLSearchParams; auth?: string } = {}
  const d = await deps({ status: 200, body: { access_token: jwt('kevan@washlyfe.com', 'gid'), refresh_token: 'rt-1', expires_in: 3600 } }, sent)
  const ask = (over: Record<string, string> = {}) => new URLSearchParams({ response_type: 'code', client_id: 'gid', redirect_uri: GPT, code_challenge: 'x', code_challenge_method: 'S256', state: 'st 1', resource: RESOURCE, ...over })
  const start = new URL((await authorize(ask(), d) as { to: string }).to).searchParams
  assertEquals([start.get('client_id'), start.get('redirect_uri'), start.get('code_challenge'), start.get('resource')], ['gid', callbackUrl('https://sb.test'), 'x', RESOURCE])
  assert(!start.get('state')!.includes('st 1'))

  const back = new URL((await callback(new URLSearchParams({ code: 'real', state: start.get('state')! }), d) as { to: string }).to)
  assertEquals([back.origin + back.pathname, back.searchParams.get('state')], [GPT, 'st 1'])
  const code = back.searchParams.get('code')!
  assert(!code.includes('real'))
  const form = (over: Record<string, string> = {}) => new URLSearchParams({ grant_type: 'authorization_code', client_id: 'gid', code, code_verifier: 'v', redirect_uri: GPT, resource: RESOURCE, ...over })
  const badForms: Record<string, string>[] = [{ redirect_uri: `${GPT}x` }, { code: 'real' }, { client_id: 'cid' }, { client_id: 'cid', redirect_uri: CLAUDE_CALLBACKS[0], code: 'c', resource: 'https://evil.test' }]
  for (const bad of badForms) assertEquals((await token(form(bad), d)).status, 400)
  assertEquals(sent.url, undefined)
  const r = await token(form(), d)
  assertEquals([r.status, sent.auth, sent.body!.get('code'), sent.body!.get('redirect_uri')], [200, `Basic ${btoa('gid:gshh')}`, 'real', callbackUrl('https://sb.test')])

  // Cancelled: ChatGPT is told so.
  const no = new URL((await callback(new URLSearchParams({ error: 'access_denied', state: start.get('state')! }), d) as { to: string }).to).searchParams
  assertEquals([no.get('error'), no.get('state'), no.get('code')], ['access_denied', 'st 1', null])
  // Old, made-up or missing requests go nowhere.
  assertEquals((await callback(new URLSearchParams({ code: 'x', state: start.get('state')! }), d, Date.now() + 31 * 60_000) as Reply).status, 400)
  for (const state of ['', 'x', await seal(d.key, 'code', JSON.stringify({ u: GPT, s: '', t: Date.now() }))]) assertEquals((await callback(new URLSearchParams({ code: 'x', state }), d) as Reply).status, 400)
  const badAsks: Record<string, string>[] = [{ code_challenge_method: 'plain' }, { code_challenge: '' }, { redirect_uri: 'https://evil.test' }, { client_id: 'x' }, { resource: '' }]
  for (const bad of badAsks) assertEquals((await authorize(ask(bad), d) as Reply).status, 400)

  // Any login can connect; one that is not on a list, while there is one, gets nothing.
  const someone = await deps({ status: 200, body: { access_token: jwt('someone@mighty-wash.com', 'gid'), refresh_token: 'r' } })
  assertEquals((await token(form(), someone)).status, 200)
  APPS.chatgpt.emails = ['kevan@washlyfe.com']
  try {
    assertEquals((await token(form(), someone)).body.error, 'access_denied')
  } finally {
    APPS.chatgpt.emails = null
  }
})

Deno.test('which app a token is for', () => {
  assertEquals([appIn(jwt('a@b.c', 'cid'), clients), appIn(jwt('a@b.c', 'gid'), clients), appIn(jwt('a@b.c', 'other'), clients), appIn(jwt('a@b.c'), clients)], ['claude', 'chatgpt', null, 'claude'])
})

Deno.test('emailIn', () => {
  assertEquals(emailIn(jwt('a@b.c')), 'a@b.c')
  assertEquals(emailIn('nonsense'), null)
})
