// Who can connect Claude to Operator while Kevan tries it. Set to null to open it to
// every login. The connector keeps the same list and has the final say
// (supabase/functions/operator-mcp/oauth.ts): change both.
const CLAUDE_CONNECTOR_EMAILS: string[] | null = ['kevan@washlyfe.com']

export function canConnectClaude(email: string | null | undefined): boolean {
  if (!email) return false
  return CLAUDE_CONNECTOR_EMAILS === null || CLAUDE_CONNECTOR_EMAILS.includes(email.trim().toLowerCase())
}

// Only Claude is ever registered to ask, and this is checked again before anyone can
// approve: the approval must go back to Claude and nowhere else.
export function isClaudeAddress(uri: string | null | undefined): boolean {
  try {
    const u = new URL(uri ?? '')
    return u.protocol === 'https:' && (u.hostname === 'claude.ai' || u.hostname === 'claude.com')
  } catch {
    return false
  }
}
