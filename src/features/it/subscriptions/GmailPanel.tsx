import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, ExternalLink, Loader2, Mail, ShieldCheck, Undo2, X } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { dateTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { subscriptions, type Category, type Found, type ScanRun } from '@/lib/queries/subscriptions'
import { fmtDay, perText, usd } from './logic'
import { CategoryChip } from './parts'
import { signInWithGoogle } from './gmailSignIn'


const gmailLink = (f: Found) => (f.gmail_ids[0]
  ? `https://mail.google.com/mail/?authuser=${encodeURIComponent(f.google_email ?? '')}#all/${f.gmail_ids[0]}`
  : null)

type View = 'new' | 'other' | 'dismissed' | 'added'

export function GmailPanel({ categories, isSuperAdmin, onAdd, onCountChange }: {
  categories: Category[]
  isSuperAdmin: boolean
  onAdd: (f: Found) => void
  onCountChange: (n: number) => void
}) {
  const [config, setConfig] = useState<{ configured: boolean; client_id?: string; scope: string } | null>(null)
  const [runs, setRuns] = useState<ScanRun[]>([])
  const [found, setFound] = useState<Found[]>([])
  const [view, setView] = useState<View>('new')
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [{ data: r }, { data: f }] = await Promise.all([subscriptions.scanRuns(), subscriptions.found()])
    setRuns(r ?? [])
    setFound(f)
    onCountChange(f.filter((x) => x.status === 'new' && x.is_subscription).length)
  }, [onCountChange])

  useEffect(() => {
    void load()
    void subscriptions.gmailConfig().then(({ data }) => setConfig(data ?? { configured: false, scope: '' }))
  }, [load])

  const running = runs.find((r) => r.status === 'running')
  // Watch a scan while it runs.
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => void load(), 3000)
    return () => clearInterval(t)
  }, [running, load])

  const start = async () => {
    if (!config?.client_id) return
    setStarting(true)
    setError(null)
    try {
      await signInWithGoogle(config.client_id, config.scope)
    } catch {
      setStarting(false)
      setError("Couldn't open Google's sign-in.")
    }
  }

  const set = async (f: Found, status: 'new' | 'dismissed') => {
    const { error: e } = await subscriptions.setFound(f.id, { status })
    if (e) setError(e.message)
    void load()
  }

  const counts: Record<View, number> = {
    new: found.filter((f) => f.status === 'new' && f.is_subscription).length,
    other: found.filter((f) => f.status === 'new' && !f.is_subscription).length,
    dismissed: found.filter((f) => f.status === 'dismissed').length,
    added: found.filter((f) => f.status === 'added').length,
  }
  const shown = found.filter((f) => (view === 'new' ? f.status === 'new' && f.is_subscription
    : view === 'other' ? f.status === 'new' && !f.is_subscription : f.status === view))
  const last = runs[0]

  return (
    <div className="flex flex-col gap-5" data-testid="subs-gmail">
      <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent"><Mail className="size-5" /></span>
            <div>
              <h2 className="text-sm font-semibold text-ink">Find subscriptions in your Gmail</h2>
              <p className="mt-0.5 max-w-2xl text-sm text-ink-muted">Reads your receipts, invoices and renewal notices from the last 13 months and lists the services they're for, with the cost and dates filled in. You pick which to add.</p>
            </div>
          </div>
          {config?.configured && (
            <Button onClick={() => void start()} disabled={starting || !!running} data-testid="subs-gmail-start">
              {running ? <><Loader2 className="size-4 animate-spin" /> Scanning…</> : starting ? 'Opening Google…' : found.length ? 'Scan again' : 'Scan my Gmail'}
            </Button>
          )}
        </div>
        <ul className="grid grid-cols-1 gap-x-6 gap-y-1.5 text-xs text-ink-muted sm:grid-cols-2">
          {[
            'You sign in with Google and allow read-only access. Operator can never send, change or delete mail.',
            'The access is used for this one scan and then revoked. Operator keeps no way back into your mailbox.',
            'Only what was worked out is kept: the vendor, cost, dates and which email it came from. No emails are stored.',
            'What it finds is visible to you alone, and nothing is added until you add it.',
          ].map((t) => <li key={t} className="flex items-start gap-1.5"><ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-ok" /> {t}</li>)}
        </ul>
        {config && !config.configured && (
          <p className="rounded-md bg-content px-3 py-2 text-sm text-ink">
            {isSuperAdmin
              ? 'Not set up yet: it needs a Google sign-in app for the mighty-wash.com Workspace (internal, Gmail read-only) and its two keys added to Operator. The steps are in docs/subscriptions/GMAIL_SETUP.md.'
              : 'Not set up yet. Ask Kevan to turn on Find in Gmail.'}
          </p>
        )}
        {running && (
          <p className="flex items-center gap-2 rounded-md bg-accent-soft px-3 py-2 text-sm text-ink" role="status">
            <Loader2 className="size-4 animate-spin" />
            Scanning{running.google_email ? ` ${running.google_email}` : ''}: {running.messages} emails look like bills{running.senders ? `, from ${running.senders} senders` : ''}{running.found ? `; ${running.found} found so far` : ''}. This takes a minute or two.
          </p>
        )}
        {!running && last && (
          <p className={cn('rounded-md px-3 py-2 text-sm', last.status === 'failed' ? 'bg-danger-soft text-danger' : 'bg-content text-ink-muted')}>
            Last scan {dateTime(last.started_at)}{last.google_email ? ` of ${last.google_email}` : ''}: {last.status === 'failed' ? last.note : `${last.found} found from ${last.senders} senders.${last.note ? ` ${last.note}` : ''}`}
          </p>
        )}
        {error && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{error}</p>}
      </section>

      {found.length > 0 && (
        <>
          <div className="flex flex-wrap gap-2" role="tablist">
            {([['new', 'To review'], ['other', "Probably not subscriptions"], ['added', 'Added'], ['dismissed', 'Dismissed']] as [View, string][]).map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => setView(k)}
                className={cn('rounded-full px-3 py-1 text-sm font-medium transition', view === k ? 'bg-accent text-white' : 'bg-content text-ink-muted hover:text-ink')}>
                {label} <span className="tabular-nums opacity-80">{counts[k]}</span>
              </button>
            ))}
          </div>
          {shown.length === 0 ? <p className="rounded-lg border border-border bg-card px-4 py-8 text-center text-sm text-ink-muted">Nothing here.</p> : (
            <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {shown.map((f) => {
                const x = f.data
                const cat = categories.find((c) => c.name.toLowerCase() === (x.category ?? '').toLowerCase()) ?? null
                const link = gmailLink(f)
                return (
                  <li key={f.id} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate font-medium text-ink">{x.service_name || x.vendor || f.sender_name || f.sender}</div>
                        <div className="truncate text-xs text-ink-muted">{[x.vendor, x.plan].filter(Boolean).join(' · ')}</div>
                      </div>
                      <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold',
                        x.confidence === 'high' ? 'bg-ok-soft text-ok' : x.confidence === 'medium' ? 'bg-warn-soft text-warn' : 'bg-content text-ink-muted')}>
                        {x.confidence === 'high' ? 'Clear' : x.confidence === 'medium' ? 'Check it' : 'Unsure'}
                      </span>
                    </div>
                    {cat && <CategoryChip category={cat} />}
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                      <span className="tabular-nums text-ink">{x.cost != null ? `${usd(x.cost)}${x.billing_cycle !== 'unknown' ? ` ${perText({ billing_cycle: x.billing_cycle, cycle_months: null })}` : ''}` : 'No amount found'}</span>
                      {x.renewal_date && <span className="text-ink-muted">Renews {fmtDay(x.renewal_date)}{x.renewal_inferred ? ' (from the last charge)' : ''}</span>}
                      {x.end_date && <span className="text-ink-muted">Ends {fmtDay(x.end_date)}</span>}
                    </div>
                    {x.summary && <p className="text-sm text-ink-muted">{x.summary}</p>}
                    {x.evidence && <p className="text-xs text-ink-subtle">{x.evidence}</p>}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
                      <span>{f.message_count} email{f.message_count === 1 ? '' : 's'} from {f.sender}{f.last_seen ? `, latest ${fmtDay(f.last_seen)}` : ''}</span>
                      {link && <a href={link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent hover:underline">Open in Gmail <ExternalLink className="size-3" /></a>}
                    </div>
                    <div className="mt-1 flex gap-2">
                      {f.status === 'new' && <Button size="sm" onClick={() => onAdd(f)}>Add it</Button>}
                      {f.status === 'new' && <Button size="sm" variant="secondary" onClick={() => void set(f, 'dismissed')}><X className="size-4" /> Dismiss</Button>}
                      {f.status === 'dismissed' && <Button size="sm" variant="secondary" onClick={() => void set(f, 'new')}><Undo2 className="size-4" /> Back to review</Button>}
                      {f.status === 'added' && <span className="inline-flex items-center gap-1 text-sm text-ok"><CheckCircle2 className="size-4" /> Added</span>}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}
    </div>
  )
}
