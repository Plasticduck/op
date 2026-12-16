import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { fnErrorMessage } from '@/lib/fnError'
import { subscriptions } from '@/lib/queries/subscriptions'
import { GMAIL_RETURN_PATH, takeSignIn } from './gmailSignIn'

// Where Google sends the person back after they allow reading their Gmail. Checks the
// state against this tab's, hands the one-time code to subs-gmail-scan, and goes back to
// the Found in Gmail tab to watch the scan.
export default function GmailCallbackPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)
  const once = useRef(false)

  useEffect(() => {
    if (once.current) return
    once.current = true
    const code = params.get('code')
    const denied = params.get('error')
    const saved = takeSignIn(params.get('state'))
    // The code stays out of the address bar and the history.
    window.history.replaceState(null, '', GMAIL_RETURN_PATH)
    if (denied) {
      setError(denied === 'access_denied' ? 'Reading Gmail wasn\'t allowed, so nothing was scanned.' : `Google said: ${denied}.`)
      return
    }
    if (!code || !saved) {
      setError("That sign-in didn't start from this browser tab, or it took too long. Start the scan again from Subscriptions.")
      return
    }
    void (async () => {
      const { data, error: e } = await subscriptions.gmailScan(code, saved.verifier, `${window.location.origin}${GMAIL_RETURN_PATH}`)
      if (e || !data?.run_id) {
        setError(await fnErrorMessage(e, data as { message?: string } | null, "Couldn't start the scan."))
        return
      }
      navigate('/app/subscriptions?tab=found', { replace: true })
    })()
  }, [params, navigate])

  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
      {error ? (
        <>
          <p className="text-sm text-danger" role="alert">{error}</p>
          <Link to="/app/subscriptions?tab=found" className="text-sm font-medium text-accent hover:underline">Back to Subscriptions</Link>
        </>
      ) : (
        <>
          <Loader2 className="size-6 animate-spin text-ink-muted" />
          <p className="text-sm text-ink-muted">Starting the scan of your Gmail…</p>
        </>
      )}
    </div>
  )
}
