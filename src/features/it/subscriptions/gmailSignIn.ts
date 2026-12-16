// Find in Gmail's sign-in: Google's consent screen with PKCE, started from the page and
// finished by GmailCallbackPage. The subs-gmail-scan function does the rest.

export const GMAIL_RETURN_PATH = '/app/subscriptions/gmail'
const STORE = 'subs-gmail-signin'

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

// Google's sign-in with PKCE: the verifier and state stay in this tab; the code that comes
// back is only good with the verifier, and only the subs-gmail-scan function can use it.
export async function signInWithGoogle(clientId: string, scope: string) {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)))
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
  const state = b64url(crypto.getRandomValues(new Uint8Array(24)))
  sessionStorage.setItem(STORE, JSON.stringify({ state, verifier, at: Date.now() }))
  // Built by hand so spaces go as %20: Google's sign-in can drop parameters sent with +.
  const params: [string, string][] = [
    ['client_id', clientId], ['redirect_uri', `${window.location.origin}${GMAIL_RETURN_PATH}`], ['response_type', 'code'],
    ['scope', scope], ['access_type', 'online'], ['include_granted_scopes', 'false'], ['prompt', 'consent select_account'],
    ['state', state], ['code_challenge', challenge], ['code_challenge_method', 'S256'],
  ]
  window.location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`)
}

// What GmailCallbackPage needs back from this tab: the verifier, if the state matches.
export function takeSignIn(state: string | null): { verifier: string } | null {
  const raw = sessionStorage.getItem(STORE)
  sessionStorage.removeItem(STORE)
  if (!raw || !state) return null
  try {
    const saved = JSON.parse(raw) as { state: string; verifier: string; at: number }
    if (saved.state !== state || Date.now() - saved.at > 15 * 60_000) return null
    return { verifier: saved.verifier }
  } catch {
    return null
  }
}
