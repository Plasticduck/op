import { useEffect, useState } from 'react'
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Check, Loader2, X } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/lib/auth'
import { readViewAs } from '@/lib/viewAs'
import { AuthLayout } from '@/features/auth/AuthLayout'
import { appAt, canConnect, type ConnectorApp } from '@/features/auth/connectorApps'
import { DEVELOPMENT_EMAILS } from '@/features/development/access'
import { Button } from '@/components/ui/Button'

const EXPIRED = 'This request has expired or was already used. Go back to the app you came from and connect again.'

// Where Claude or ChatGPT sends someone who is connecting Operator (operator-mcp): they
// see what they're allowing, as whom, and approve or cancel. Supabase Auth holds the request;
// its address is set under Authentication > OAuth Server.
export default function ConnectAppPage() {
  const { session, loading } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const id = params.get('authorization_id')
  const email = session?.user.email ?? null
  const viewing = readViewAs() !== null

  // Set once the request is known to come from one of the apps.
  const [app, setApp] = useState<ConnectorApp | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'approve' | 'deny' | null>(null)

  useEffect(() => {
    if (!id || !email || viewing) return
    let gone = false
    void supabase.auth.oauth.getAuthorizationDetails(id).then(({ data, error: failed }) => {
      if (gone) return
      if (failed || !data) return setError(EXPIRED)
      // Approved before: Supabase answers with the way back to the app.
      if ('redirect_url' in data) {
        if (appAt(data.redirect_url)) window.location.assign(data.redirect_url)
        else setError(EXPIRED)
        return
      }
      const from = appAt(data.redirect_uri)
      if (!from) return setError('This request did not come from Claude or ChatGPT, so it was stopped.')
      setApp(from)
    })
    return () => {
      gone = true
    }
  }, [id, email, viewing])

  const answer = async (choice: 'approve' | 'deny') => {
    if (!id) return
    setBusy(choice)
    setError(null)
    const { data, error: failed } =
      choice === 'approve'
        ? await supabase.auth.oauth.approveAuthorization(id, { skipBrowserRedirect: true })
        : await supabase.auth.oauth.denyAuthorization(id, { skipBrowserRedirect: true })
    if (failed || !data?.redirect_url || !appAt(data.redirect_url)) {
      setBusy(null)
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

  const blocked = app !== null && !canConnect(app, email)
  const problem = !id
    ? 'Open this page from Claude or ChatGPT: add Operator there, then connect.'
    : viewing
      ? 'You are viewing as someone else. Exit View as first, then connect again.'
      : blocked
        ? `Connecting ${app.name} is not turned on for ${email} yet.`
        : error

  if (problem) {
    return (
      <AuthLayout title={app ? `Connect ${app.name} to Operator` : 'Connect to Operator'}>
        <p className="text-sm text-ink">{problem}</p>
        {blocked && (
          <Button variant="secondary" className="mt-5 w-full" onClick={() => void switchLogin()}>
            Use a different login
          </Button>
        )}
      </AuthLayout>
    )
  }
  if (!app) return <Waiting />

  return (
    <AuthLayout title={`Connect ${app.name} to Operator`} subtitle={`Signed in as ${email}`}>
      <ul className="flex flex-col gap-3 text-sm text-ink">
        <Point ok>{app.name} can look up anything you can see in Operator AI: site performance, labor hours, memberships, work orders, invoices and more.</Point>
        <Point ok>
          {app.name} can open the files you can open on the Documents {DEVELOPMENT_EMAILS.includes(email?.toLowerCase() ?? '') ? 'and Development pages' : 'page'}.
        </Point>
        <Point>{app.name} can&apos;t add, change or delete anything.</Point>
      </ul>
      <p className="mt-4 text-sm text-ink-muted">
        What {app.name} looks up is kept in your {app.name} conversations, so connect only a {app.name} account that is allowed to hold company data. You can disconnect any time in {app.name}&apos;s settings.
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
      <p className="mt-4 text-center text-xs text-ink-muted">You&apos;ll go back to {app.site}</p>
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
