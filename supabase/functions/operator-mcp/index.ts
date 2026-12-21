// operator-mcp — Supabase Edge Function (Deno).
// The connector for Claude and ChatGPT: lets someone ask either one about Operator.
// They add https://operator.washlyfe.com/mcp in the app's connector settings, sign in to
// Operator and approve it on /oauth/consent. After that the app can use the lookups in
// tools.ts as them. Nothing here can change Operator data.
//
// Deploy with --no-verify-jwt: the apps' tokens aren't Supabase ones (oauth.ts seals
// them), and this function checks every request itself.
//
// vercel.json sends these addresses on operator.washlyfe.com here:
//   /mcp                                          the connector (MCP, Streamable HTTP)
//   /mcp/token, /mcp/register                     sign-in (oauth.ts)
//   /.well-known/oauth-protected-resource[/mcp]   where the app learns how to sign in
//   /.well-known/oauth-authorization-server
// and the browser comes to the function's own address for /authorize and /callback.
//
// Secrets required:
//   CONNECTOR_CLIENT_ID / CONNECTOR_CLIENT_SECRET — Claude's OAuth client in Supabase
//     Auth (Authentication > OAuth Server), confidential, with Claude's return addresses
//   CONNECTOR_CHATGPT_CLIENT_ID / CONNECTOR_CHATGPT_CLIENT_SECRET — the same for ChatGPT,
//     with this function's /callback as its only return address. Without them ChatGPT
//     can't connect.
//   CONNECTOR_SEAL_KEY — 32 random bytes, base64. Changing it signs every connected
//     app out.
// Auto-provided: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY

import { createClient } from 'npm:@supabase/supabase-js@2'
import { Server } from 'npm:@modelcontextprotocol/sdk@1.32.3/server/index.js'
import { WebStandardStreamableHTTPServerTransport } from 'npm:@modelcontextprotocol/sdk@1.32.3/server/webStandardStreamableHttp.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from 'npm:@modelcontextprotocol/sdk@1.32.3/types.js'
import { loadFlexCatalog } from '../ask-operator/flexwash.ts'
import { loadAccess } from '../ask-operator/site_data.ts'
import { APPS, RESOURCE_METADATA, SITE, appIn, authorize, callback, mayConnect, register, resourceMetadata, sealKey, serverMetadata, token, unseal, type Clients, type Go, type Reply } from './oauth.ts'
import { INSTRUCTIONS, toolsFor, type ConnectorTool, type Content, type Ctx } from './tools.ts'

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } })
const send = (r: Reply | Go) =>
  'to' in r ? new Response(null, { status: 302, headers: { Location: r.to, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } }) : json(r.body, r.status)

// A 401 with this header is what makes the app start (or renew) the sign-in.
const signIn = (error?: string) =>
  json({ error: error ?? 'unauthorized', message: 'Connect Operator and sign in.' }, 401, {
    'WWW-Authenticate': `Bearer ${error ? `error="${error}", ` : ''}resource_metadata="${RESOURCE_METADATA}"`,
  })

export function mcpServer(tools: ConnectorTool[]): Server {
  const server = new Server(
    { name: 'operator', title: 'Operator', version: '1.0.0', websiteUrl: SITE },
    { capabilities: { tools: {} }, instructions: INSTRUCTIONS },
  )
  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: tools.map((t) => ({
      name: t.name,
      title: t.title,
      description: t.description,
      inputSchema: t.inputSchema as { type: 'object' },
      annotations: { title: t.title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    })),
  }))
  server.setRequestHandler(CallToolRequestSchema, async (req: { params: { name: string; arguments?: Record<string, unknown> } }) => {
    const t = tools.find((x) => x.name === req.params.name)
    const started = Date.now()
    let content: Content[]
    let isError = false
    try {
      if (!t) throw new Error(`There is no tool named "${req.params.name}".`)
      const answer = await t.run(req.params.arguments ?? {})
      content = typeof answer === 'string' ? [{ type: 'text', text: answer }] : answer
    } catch (e) {
      isError = true
      content = [{ type: 'text', text: e instanceof Error ? e.message : String(e) }]
    }
    // Which lookup and how long it took, never what was asked or answered.
    console.log(JSON.stringify({ tool: t?.name ?? 'unknown', ms: Date.now() - started, ok: !isError }))
    return { content, isError }
  })
  return server
}

Deno.serve(async (req) => {
  const url = Deno.env.get('SUPABASE_URL')!
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
  const path = new URL(req.url).pathname.replace(/^.*?\/operator-mcp/, '').replace(/\/+$/, '')

  if (req.method === 'GET' && path === '/protected-resource') return json(resourceMetadata())
  if (req.method === 'GET' && path === '/authorization-server') return json(serverMetadata(url))

  const clientId = Deno.env.get('CONNECTOR_CLIENT_ID')
  const clientSecret = Deno.env.get('CONNECTOR_CLIENT_SECRET')
  const secret = Deno.env.get('CONNECTOR_SEAL_KEY')
  if (!clientId || !clientSecret || !secret) return json({ error: 'no_key', message: 'The connector is not configured.' }, 503)

  const gptId = Deno.env.get('CONNECTOR_CHATGPT_CLIENT_ID')
  const gptSecret = Deno.env.get('CONNECTOR_CHATGPT_CLIENT_SECRET')
  const clients: Clients = { claude: { id: clientId, secret: clientSecret }, ...(gptId && gptSecret ? { chatgpt: { id: gptId, secret: gptSecret } } : {}) }

  try {
    if (path === '/register') {
      if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' })
      return send(register(await req.json().catch(() => null), clients))
    }
    const key = await sealKey(secret)
    if (req.method === 'GET' && (path === '/authorize' || path === '/callback')) {
      const q = new URL(req.url).searchParams
      const deps = { key, supabaseUrl: url, clients }
      return send(await (path === '/authorize' ? authorize(q, deps) : callback(q, deps)))
    }
    if (path === '/token') {
      if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' })
      return send(await token(new URLSearchParams(await req.text()), { key, supabaseUrl: url, anonKey, clients }))
    }
    if (path !== '') return json({ error: 'not_found' }, 404)

    // The connector itself. Every request proves who it is from again, so a login
    // that is removed or signed out stops working here too.
    const bearer = /^Bearer\s+(.+)$/i.exec(req.headers.get('Authorization') ?? '')?.[1]
    if (!bearer) return signIn()
    const jwt = await unseal(key, 'access', bearer)
    if (!jwt) return signIn('invalid_token')
    const userClient = createClient(url, anonKey, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: who, error: whoError } = await userClient.auth.getUser(jwt)
    if (!who.user) {
      // Only a refused token means "sign in again"; sign-in being down does not.
      if (whoError?.status && whoError.status >= 500) return json({ error: 'temporarily_unavailable' }, 503)
      return signIn('invalid_token')
    }
    const app = appIn(jwt, clients)
    if (!app) return signIn('invalid_token')
    if (!mayConnect(app, who.user.email)) return json({ error: 'forbidden', message: `The ${APPS[app].name} connector is not turned on for this Operator login yet.` }, 403)

    // No standing connection is kept, so there is nothing to listen to or close.
    if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' })

    const svc = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
    const [access] = await Promise.all([loadAccess(svc, who.user.id), loadFlexCatalog(svc)])
    if (!access) return json({ error: 'forbidden', message: 'This login has no Operator profile.' }, 403)
    const ctx: Ctx = { app, svc, userClient, uid: who.user.id, email: who.user.email ?? '', access }

    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined })
    await mcpServer(await toolsFor(ctx)).connect(transport)
    return await transport.handleRequest(req)
  } catch (e) {
    console.error('operator-mcp:', e instanceof Error ? e.message : e)
    return json({ error: 'internal', message: 'Something went wrong in Operator. Try again.' }, 500)
  }
})
