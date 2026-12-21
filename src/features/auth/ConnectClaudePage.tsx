import { useEffect, useState } from 'react'
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Check, Loader2, X } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/lib/auth'
import { readViewAs } from '@/lib/viewAs'
import { AuthLayout } from '@/features/auth/AuthLayout'
import { canConnectClaude, isClaudeAddress } from '@/features/auth/claudeConnector'
import { Button } from '@/components/ui/Button'

const EXPIRED = 'This request has expired or was already used. Go back to Claude and click Connect again.'

// Where Claude sends someone who is connecting Operator (operator-mcp): they see what
// they're allowing, as whom, and approve or cancel. Supabase Auth holds the request;
// its address is set under Authentication > OAuth Server.
export default function ConnectClaudePage() {
  const { session, loading } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const id = params.get('authorization_id')
  const email = session?.user.email ?? null
  const viewing = readViewAs() !== null
  const allowed = canConnectClaude(email) && !viewing

  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'approve' | 'deny' | null>(null)

  useEffect(() => {
    if (!id || !allowed) return
    let gone = false
    void supabase.auth.oauth.getAuthorizationDetails(id).then(({ data, error: failed }) => {
      if (gone) return
      if (failed || !data) return setError(EXPIRED)
      // Approved before: Supabase answers with the way back to Claude.
      if ('redirect_url' in data) {
        if (isClaudeAddress(data.redirect_url)) window.location.assign(data.redirect_url)
        else setError(EXPIRED)
        return
      }
      if (!isClaudeAddress(data.redirect_uri)) return setError('This request did not come from Claude, so it was stopped.')
      setReady(true)
    })
    return () => {
      gone = true
    }
  }, [id, allowed])

  const answer = async (choice: 'approve' | 'deny') => {
    if (!id) return
    setBusy(choice)
    setError(null)
    const { data, error: failed } =
      choice === 'approve'
        ? await supabase.auth.oauth.approveAuthorization(id, { skipBrowserRedirect: true })
        : await supabase.auth.oauth.denyAuthorization(id, { skipBrowserRedirect: true })
    if (failed || !data?.redirect_url || !isClaudeAddress(data.redirect_url)) {
      setBusy(null)
      setReady(false)
      setError(EXPIRED)
      return
    }
    window.location.assign(data.redirect_url)
  }

  const switchLogin = async () => {
    // This browser only: their other devices stay signed in.
    await supabase.auth.signOut({ scope: 'local' })
    navigate('/login', { replace: true, state: { from: location.pathname + location.search } })
  }

  if (loading) return <Waiting />
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />

  const problem = !id
    ? 'Open this page from Claude: add Operator as a connector there, then click Connect.'
    : viewing
      ? 'You are viewing as someone else. Exit View as first, then connect from Claude again.'
      : !allowed
        ? `Connecting Claude is not turned on for ${email} yet.`
        : error

  if (problem) {
    return (
      <AuthLayout title="Connect Claude to Operator">
        <p className="text-sm text-ink">{problem}</p>
        {id && !viewing && !allowed && (
          <Button variant="secondary" className="mt-5 w-full" onClick={() => void switchLogin()}>
            Use a different login
          </Button>
        )}
      </AuthLayout>
    )
  }
  if (!ready) return <Waiting />

  return (
    <AuthLayout title="Connect Claude to Operator" subtitle={`Signed in as ${email}`}>
      <ul className="flex flex-col gap-3 text-sm text-ink">
        <Point ok>Claude can look up anything you can see in Operator AI: site performance, labor hours, memberships, work orders, invoices and more.</Point>
        <Point>Claude can&apos;t add, change or delete anything.</Point>
      </ul>
      <p className="mt-4 text-sm text-ink-muted">
        What Claude looks up is kept in your Claude conversations, so connect only a Claude account that is allowed to hold company data. You can disconnect any time in Claude&apos;s connector settings.
      </p>
      <div className="mt-5 flex gap-3">
        <Button variant="secondary" className="flex-1" disabled={busy !== null} onClick={() => void answer('deny')}>
          {busy === 'deny' && <Loader2 className="size-4 animate-spin" />}
          Cancel
        </Button>
        <Button className="flex-1" disabled={busy !== null} onClick={() => void answer('approve')}>
          {busy === 'approve' && <Loader2 className="size-4 animate-spin" />}
          Allow
        </Button>
      </div>
      <p className="mt-4 text-center text-xs text-ink-muted">You&apos;ll go back to claude.ai</p>
    </AuthLayout>
  )
}

function Point({ ok, children }: { ok?: boolean; children: React.ReactNode }) {
  const Icon = ok ? Check : X
  return (
    <li className="flex gap-2.5">
      <Icon className={`mt-0.5 size-4 shrink-0 ${ok ? 'text-ok' : 'text-ink-muted'}`} aria-hidden />
      <span>{children}</span>
    </li>
  )
}

function Waiting() {
  return (
    <div className="grid min-h-dvh place-items-center bg-content">
      <Loader2 className="size-6 animate-spin text-ink-muted" aria-label="Loading" />
    </div>
  )
}
