import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Handshake, Loader2, Plus } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import { useAuth } from '@/lib/auth'
import { isSuperAdmin } from '@/lib/pageAccessLogic'
import { acquisitions, type Acquisition, type Group } from '@/lib/queries/acquisitions'
import { cn } from '@/lib/utils'
import { AcquisitionView } from './AcquisitionView'
import { DetailsEditor } from './DetailsEditor'
import { Playbook } from './Playbook'
import { ProgressBar } from './ProgressBar'
import { progress, timing, whereNow } from './timeline'

// Acquisitions (/app/acquisitions): taking over a wash we've bought. Each acquisition is its own
// copy of the playbook to check off. New builds are on Development.
export default function AcquisitionsPage() {
  const { profile } = useAuth()
  const canEdit = isSuperAdmin(profile?.email) || profile?.role === 'owner'
  const [params, setParams] = useSearchParams()
  const [all, setAll] = useState<{ list: Acquisition[]; groups: Group[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)

  const load = useCallback(async () => {
    try {
      const [list, groups] = await Promise.all([acquisitions.list(), acquisitions.groups()])
      setAll({ list, groups })
      setError(null)
    } catch {
      setError("The acquisitions couldn't be loaded.")
    }
  }, [])
  const openId = params.get('a')
  useEffect(() => { if (!openId) void load() }, [load, openId])

  if (openId) return <AcquisitionView key={openId} id={openId} canEdit={canEdit} onClose={() => setParams({})} />

  const tab = params.get('tab') === 'playbook' ? 'playbook' : 'acquisitions'
  const active = all?.list.filter((a) => !a.done) ?? []
  const done = all?.list.filter((a) => a.done) ?? []

  const cards = (list: Acquisition[]) => (
    <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {list.map((a) => {
        const groups = all!.groups.filter((g) => g.acquisitionId === a.id)
        const p = progress(groups)
        const late = a.done ? 0 : groups.filter((g) => timing(g, a.dayOne, new Date()) === 'late').length
        return (
          <li key={a.id}>
            <button type="button" onClick={() => setParams({ a: a.id })}
              className="flex h-full w-full flex-col gap-3 rounded-md border border-border bg-card p-4 text-left transition hover:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">
              <span className="flex w-full items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="block font-semibold text-ink">{a.name}</span>
                  <span className="block text-sm text-ink-muted">{[a.town, a.manager].filter(Boolean).join(' · ') || 'No project manager yet'}</span>
                </span>
                <span className="shrink-0 text-sm font-medium text-ink">{a.done ? 'Finished' : whereNow(a.dayOne, new Date())}</span>
              </span>
              <span className="mt-auto block w-full"><ProgressBar {...p} /></span>
              {late > 0 && <span className="text-sm font-medium text-danger">{late} {late === 1 ? 'part is' : 'parts are'} late</span>}
            </button>
          </li>
        )
      })}
    </ul>
  )

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Acquisitions"
        subtitle="Taking over a wash we've bought, from getting ready for Day 1 to the 180-day review."
        actions={canEdit && tab === 'acquisitions' && <Button onClick={() => setStarting(true)}><Plus className="size-4" /> Start an acquisition</Button>}
      />
      <div role="tablist" aria-label="Acquisitions" className="flex gap-6 border-b border-border">
        {([['acquisitions', 'Acquisitions'], ['playbook', 'Playbook']] as const).map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setParams(key === 'playbook' ? { tab: key } : {}, { replace: true })}
            className={cn('-mb-px border-b-2 pb-2 pt-1 text-sm font-medium transition', tab === key ? 'border-accent text-ink' : 'border-transparent text-ink-muted hover:text-ink')}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'playbook' ? <Playbook canEdit={canEdit} />
        : error ? <EmptyState icon={Handshake} title={error} action={<Button variant="secondary" onClick={() => void load()}>Try again</Button>} />
        : !all ? <p className="flex items-center gap-2 text-sm text-ink-muted" role="status"><Loader2 className="size-4 animate-spin" /> Loading</p>
        : (
          <>
            {active.length > 0 ? cards(active) : (
              <EmptyState icon={Handshake} title="No acquisitions under way"
                description={canEdit ? 'Start one to get its own copy of the playbook to check off, with dates counted from Day 1.' : 'When one is started, its checklist will show here.'} />
            )}
            {done.length > 0 && <section className="flex flex-col gap-3"><h2 className="text-sm font-semibold text-ink">Finished</h2>{cards(done)}</section>}
          </>
        )}

      {starting && <DetailsEditor acquisition={null} onClose={() => setStarting(false)} onSaved={(id) => { setStarting(false); setParams({ a: id }) }} onRemoved={() => {}} />}
    </div>
  )
}
