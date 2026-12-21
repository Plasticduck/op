// operator-mcp — Supabase Edge Function (Deno).
// The Claude connector: lets someone ask Claude (web, desktop, phone) about Operator.
// They add https://operator.washlyfe.com/mcp in Claude's connector settings, sign in to
// Operator and approve it on /oauth/consent. After that Claude can use the lookups in
// tools.ts as them. Nothing here can change Operator data.
//
// Deploy with --no-verify-jwt: Claude's tokens aren't Supabase ones (oauth.ts seals
// them), and this function checks every request itself.
//
// vercel.json sends these addresses on operator.washlyfe.com here:
//   /mcp                                          the connector (MCP, Streamable HTTP)
//   /mcp/token, /mcp/register                     sign-in (oauth.ts)
//   /.well-known/oauth-protected-resource[/mcp]   where Claude learns how to sign in
//   /.well-known/oauth-authorization-server
//
// Secrets required:
//   CONNECTOR_CLIENT_ID / CONNECTOR_CLIENT_SECRET — the one OAuth client in Supabase
//     Auth (Authentication > OAuth Server), confidential, with Claude's return addresses
//   CONNECTOR_SEAL_KEY — 32 random bytes, base64. Changing it signs every connected
//     Claude out.
// Auto-provided: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY

import { createClient } from 'npm:@supabase/supabase-js@2'
import { Server } from 'npm:@modelcontextprotocol/sdk@1.32.3/server/index.js'
import { WebStandardStreamableHTTPServerTransport } from 'npm:@modelcontextprotocol/sdk@1.32.3/server/webStandardStreamableHttp.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from 'npm:@modelcontextprotocol/sdk@1.32.3/types.js'
import { loadFlexCatalog } from '../ask-operator/flexwash.ts'
import { loadAccess } from '../ask-operator/site_data.ts'
import { RESOURCE_METADATA, SITE, mayConnect, register, resourceMetadata, sealKey, serverMetadata, token, unseal, type Reply } from './oauth.ts'
import { INSTRUCTIONS, toolsFor, type ConnectorTool, type Ctx } from './tools.ts'

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } })
const send = (r: Reply) => json(r.body, r.status)

// A 401 with this header is what makes Claude start (or renew) the sign-in.
const signIn = (error?: string) =>
  json({ error: error ?? 'unauthorized', message: 'Connect Operator in Claude and sign in.' }, 401, {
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
    let text: string
    let isError = false
    try {
      if (!t) throw new Error(`There is no tool named "${req.params.name}".`)
      text = await t.run(req.params.arguments ?? {})
    } catch (e) {
      isError = true
      text = e instanceof Error ? e.message : String(e)
    }
    // Which lookup and how long it took, never what was asked or answered.
    console.log(JSON.stringify({ tool: t?.name ?? 'unknown', ms: Date.now() - started, ok: !isError }))
    return { content: [{ type: 'text' as const, text }], isError }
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
  if (!clientId || !clientSecret || !secret) return json({ error: 'no_key', message: 'The Claude connector is not configured.' }, 503)

  try {
    if (path === '/register') {
      if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' })
      return send(register(await req.json().catch(() => null), clientId))
    }
    const key = await sealKey(secret)
    if (path === '/token') {
      if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' })
      return send(await token(new URLSearchParams(await req.text()), { key, supabaseUrl: url, anonKey, clientId, clientSecret }))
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
    if (!mayConnect(who.user.email)) return json({ error: 'forbidden', message: 'The Claude connector is not turned on for this Operator login yet.' }, 403)

    // No standing connection is kept, so there is nothing to listen to or close.
    if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' })

    const svc = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
    const [access] = await Promise.all([loadAccess(svc, who.user.id), loadFlexCatalog(svc)])
    if (!access) return json({ error: 'forbidden', message: 'This login has no Operator profile.' }, 403)
    const ctx: Ctx = { svc, userClient, uid: who.user.id, email: who.user.email ?? '', access }

    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined })
    await mcpServer(await toolsFor(ctx)).connect(transport)
    return await transport.handleRequest(req)
  } catch (e) {
    console.error('operator-mcp:', e instanceof Error ? e.message : e)
    return json({ error: 'internal', message: 'Something went wrong in Operator. Try again.' }, 500)
  }
})
