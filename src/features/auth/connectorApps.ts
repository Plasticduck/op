// The apps someone can connect to Operator, and who can. `emails` null is every login; a
// list of emails (lower case) limits it to those. The connector keeps the same setting
// and has the final say (supabase/functions/operator-mcp/oauth.ts): change both.
// `developmentFiles`: it can also read the Development page's files, for the people on it.
export type ConnectorApp = { name: string; site: string; emails: string[] | null; developmentFiles?: boolean }

const CLAUDE: ConnectorApp = { name: 'Claude', site: 'claude.ai', emails: null, developmentFiles: true }
const CHATGPT: ConnectorApp = { name: 'ChatGPT', site: 'chatgpt.com', emails: null }

// ChatGPT's sign-ins go back through the connector, which sends them on to ChatGPT.
const CHATGPT_RETURN = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/operator-mcp/callback`

export function canConnect(app: ConnectorApp, email: string | null | undefined): boolean {
  if (!email) return false
  return app.emails === null || app.emails.includes(email.trim().toLowerCase())
}

// Only these apps are ever registered to ask, and this is checked again before anyone can
// approve: the approval must go back to one of them and nowhere else.
export function appAt(uri: string | null | undefined): ConnectorApp | null {
  try {
    const u = new URL(uri ?? '')
    if (u.origin + u.pathname === CHATGPT_RETURN) return CHATGPT
    return u.protocol === 'https:' && (u.hostname === 'claude.ai' || u.hostname === 'claude.com') ? CLAUDE : null
  } catch {
    return null
  }
}
