import { useCallback, useEffect, useMemo, useState } from 'react'
import { RefreshCw, TriangleAlert, X } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { timeAgo } from '@/lib/format'
import { cn } from '@/lib/utils'
import {
  fetchMsaDashboard, fetchMsaPitchDashboard, fetchMsaSites, syncMsaRecordings,
  type MsaDashboard, type MsaKind, type MsaPitchDashboard,
} from '@/lib/queries/msaTranscripts'
import { SERIES_CSS } from './charts'
import { MsaDashboardView } from './Dashboard'
import { TranscriptList, type ListControls } from './TranscriptList'
import { WashView } from './WashView'
import { siteLabel } from './labels'

// MSA Transcripts (Operations - Admin): what is said at the pay station, from
// FlexWash's recorded orders. The dashboard breaks the recordings down by MSA,
// site, day and hour (membership pitch rate, conversion, topics); the W.A.S.H. tab
// scores the conversations against the four-step sales pitch; the Transcripts tab
// reads and plays them. Data: msa_recordings, synced hourly (migration 0269), and
// msa_pitch_grades (0273).

type Preset = 'today' | 'yesterday' | '7' | '30' | 'month' | 'lastmonth' | 'custom'
type Tab = 'dashboard' | 'wash' | 'transcripts'

const iso = (d: Date) => d.toLocaleDateString('en-CA')
const shift = (days: number) => { const d = new Date(); d.setDate(d.getDate() + days); return iso(d) }
function rangeFor(p: Preset, cs: string, ce: string): [string, string] {
  const today = iso(new Date())
  const now = new Date()
  switch (p) {
    case 'today': return [today, today]
    case 'yesterday': return [shift(-1), shift(-1)]
    case '7': return [shift(-6), today]
    case '30': return [shift(-29), today]
    case 'month': return [iso(new Date(now.getFullYear(), now.getMonth(), 1)), today]
    case 'lastmonth': return [iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)), iso(new Date(now.getFullYear(), now.getMonth(), 0))]
    default: return [cs || today, ce || today]
  }
}

function Chip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-accent/40 bg-accent-soft py-0.5 pl-2.5 pr-1 text-xs font-medium text-accent">
      {label}
      <button type="button" onClick={onClear} aria-label={`Clear ${label}`} className="rounded-full p-0.5 hover:bg-accent/15"><X className="size-3" /></button>
    </span>
  )
}

const NO_CONTROLS: ListControls = { kind: '', topic: '', pitched: '', wash: '', search: '' }

function LoadError({ what, error }: { what: string; error: string }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger-soft px-4 py-3 text-sm text-danger">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" />
      <div><p className="font-medium">Could not load {what}.</p><p className="mt-0.5 text-danger/80">{error}</p></div>
    </div>
  )
}

export default function MsaTranscriptsPage() {
  const [preset, setPreset] = useState<Preset>('7')
  const [customStart, setCustomStart] = useState(shift(-6))
  const [customEnd, setCustomEnd] = useState(iso(new Date()))
  const [site, setSite] = useState('')
  const [employee, setEmployee] = useState('')
  const [tab, setTab] = useState<Tab>('dashboard')
  const [controls, setControls] = useState<ListControls>(NO_CONTROLS)
  const [sites, setSites] = useState<{ site_number: number; name: string | null }[]>([])
  const [data, setData] = useState<MsaDashboard | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const [syncing, setSyncing] = useState(false)
  const [syncNote, setSyncNote] = useState<string | null>(null)
  const [wash, setWash] = useState<MsaPitchDashboard | null>(null)
  const [washLoading, setWashLoading] = useState(false)
  const [washError, setWashError] = useState<string | null>(null)

  const [start, end] = useMemo(() => rangeFor(preset, customStart, customEnd), [preset, customStart, customEnd])
  const base = useMemo(() => ({ start, end, sites: site ? [Number(site)] : null, employee: employee || null }), [start, end, site, employee])

  useEffect(() => { fetchMsaSites().then(setSites).catch(() => setSites([])) }, [])

  useEffect(() => {
    if (start > end) return
    let live = true
    setLoading(true)
    setError(null)
    fetchMsaDashboard(base)
      .then((d) => { if (live) { setData(d); setLoading(false) } })
      .catch((e) => { if (live) { setError(e instanceof Error ? e.message : String(e)); setLoading(false) } })
    return () => { live = false }
  }, [base, start, end, reload])

  // The W.A.S.H. numbers load only once that tab is open.
  useEffect(() => {
    if (tab !== 'wash' || start > end) return
    let live = true
    setWashLoading(true)
    setWashError(null)
    fetchMsaPitchDashboard(base)
      .then((d) => { if (live) { setWash(d); setWashLoading(false) } })
      .catch((e) => { if (live) { setWashError(e instanceof Error ? e.message : String(e)); setWashLoading(false) } })
    return () => { live = false }
  }, [tab, base, start, end, reload])

  const onControls = useCallback((c: Partial<ListControls>) => setControls((prev) => ({ ...prev, ...c })), [])
  const openTranscripts = (c: Partial<ListControls>) => { setControls({ ...NO_CONTROLS, ...c }); setTab('transcripts') }

  async function syncNow() {
    setSyncing(true)
    setSyncNote(null)
    try {
      const r = await syncMsaRecordings()
      setSyncNote(r.errors.length ? `Synced ${r.saved.toLocaleString('en-US')} orders; ${r.errors.length} site(s) failed: ${r.errors.join('; ')}` : `Synced ${r.saved.toLocaleString('en-US')} orders from yesterday and today.`)
      setReload((n) => n + 1)
    } catch (e) {
      setSyncNote(e instanceof Error ? e.message : String(e))
    } finally {
      setSyncing(false)
    }
  }

  const employeeOptions = useMemo(() => {
    const opts = data?.employee_options ?? []
    return employee && !opts.includes(employee) ? [employee, ...opts] : opts
  }, [data, employee])

  return (
    <div className="flex flex-col gap-5">
      <style>{SERIES_CSS}</style>
      <PageHeader
        title="MSA Transcripts"
        subtitle="What's said at the pay station: FlexWash's recorded orders and their transcripts, by MSA and site."
        actions={
          <div className="flex items-center gap-2">
            {data?.synced_at && <span className="hidden text-xs text-ink-subtle sm:inline">Synced {timeAgo(data.synced_at)}</span>}
            <Button variant="secondary" size="sm" onClick={syncNow} disabled={syncing}>
              <RefreshCw className={cn('size-4', syncing && 'animate-spin')} />
              {syncing ? 'Syncing…' : 'Sync now'}
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor="mt-period" className="text-xs font-medium text-ink-muted">Period</label>
          <Select id="mt-period" value={preset} onChange={(e) => setPreset(e.target.value as Preset)} className="h-9 w-40">
            <option value="today">Today</option>
            <option value="yesterday">Yesterday</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="month">This month</option>
            <option value="lastmonth">Last month</option>
            <option value="custom">Custom</option>
          </Select>
        </div>
        {preset === 'custom' && (
          <>
            <div className="flex flex-col gap-1">
              <label htmlFor="mt-start" className="text-xs font-medium text-ink-muted">From</label>
              <Input id="mt-start" type="date" value={customStart} min={data?.first_date ?? undefined} max={customEnd} onChange={(e) => setCustomStart(e.target.value)} className="h-9 w-40" />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="mt-end" className="text-xs font-medium text-ink-muted">To</label>
              <Input id="mt-end" type="date" value={customEnd} min={customStart} max={iso(new Date())} onChange={(e) => setCustomEnd(e.target.value)} className="h-9 w-40" />
            </div>
          </>
        )}
        <div className="flex flex-col gap-1">
          <label htmlFor="mt-site" className="text-xs font-medium text-ink-muted">Site</label>
          <Select id="mt-site" value={site} onChange={(e) => setSite(e.target.value)} className="h-9 w-36">
            <option value="">All sites</option>
            {sites.map((s) => <option key={s.site_number} value={s.site_number}>{siteLabel(s.site_number)}</option>)}
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="mt-emp" className="text-xs font-medium text-ink-muted">MSA</label>
          <Select id="mt-emp" value={employee} onChange={(e) => setEmployee(e.target.value)} className="h-9 w-52">
            <option value="">All MSAs</option>
            {employeeOptions.map((n) => <option key={n} value={n}>{n}</option>)}
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-ink-muted">View</span>
          <div className="inline-flex h-9 rounded-lg border border-border bg-card p-0.5">
            {([['dashboard', 'Dashboard'], ['wash', 'W.A.S.H.'], ['transcripts', 'Transcripts']] as const).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setTab(k)}
                className={cn('rounded-md px-3 text-sm font-medium', tab === k ? 'bg-accent text-white' : 'text-ink-muted hover:text-ink')}>{l}</button>
            ))}
          </div>
        </div>
      </div>

      {(site || employee) && (
        <div className="-mt-2 flex flex-wrap items-center gap-2">
          {site && <Chip label={`Site: ${siteLabel(Number(site))}`} onClear={() => setSite('')} />}
          {employee && <Chip label={`MSA: ${employee}`} onClear={() => setEmployee('')} />}
        </div>
      )}

      {syncNote && <p className="rounded-lg border border-border bg-card px-4 py-2 text-sm text-ink-muted">{syncNote}</p>}
      {start > end && <p className="rounded-lg border border-warn/40 bg-warn-soft px-4 py-2 text-sm text-warn">The start date is after the end date.</p>}

      {tab === 'wash' && start <= end && (
        <>
          {washError && <LoadError what="the W.A.S.H. grades" error={washError} />}
          {washLoading && !wash && <p className="rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-ink-muted">Loading W.A.S.H. grades…</p>}
          {wash && (
            <div className={cn(washLoading && 'opacity-60 transition-opacity')}>
              <WashView
                data={wash}
                employee={employee || null}
                picks={{
                  onEmployee: (n) => { setEmployee(n === '(No employee)' ? '' : n); window.scrollTo({ top: 0 }) },
                  onSite: (n) => setSite(String(n)),
                  onWash: (f) => openTranscripts({ kind: 'opps', wash: f }),
                }}
              />
            </div>
          )}
        </>
      )}

      {tab === 'dashboard' && (
        <>
          {error && <LoadError what="the dashboard" error={error} />}
          {loading && !data && <p className="rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-ink-muted">Loading recordings…</p>}
          {data && data.totals.recorded === 0 && !loading && (
            <p className="rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-ink-muted">
              No recorded orders in this range.{data.first_date ? ` Recordings start ${new Date(`${data.first_date}T12:00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}.` : ''}
            </p>
          )}
          {data && data.totals.recorded > 0 && (
            <div className={cn(loading && 'opacity-60 transition-opacity')}>
              <MsaDashboardView
                data={data}
                employee={employee || null}
                picks={{
                  onEmployee: (n) => { setEmployee(n === '(No employee)' ? '' : n); window.scrollTo({ top: 0 }) },
                  onSite: (n) => setSite(String(n)),
                  onKind: (k: MsaKind) => openTranscripts({ kind: k }),
                  onTopic: (t) => openTranscripts({ topic: t }),
                }}
              />
            </div>
          )}
        </>
      )}

      {tab === 'transcripts' && start <= end && <TranscriptList base={base} controls={controls} onControls={onControls} />}
    </div>
  )
}
