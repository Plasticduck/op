// Who can connect Claude to Operator. null is every login; a list of emails (lower
// case) limits it to those. The connector keeps the same setting and has the final say
// (supabase/functions/operator-mcp/oauth.ts): change both.
const CLAUDE_CONNECTOR_EMAILS: string[] | null = null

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
