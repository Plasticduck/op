import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ChevronRight, FileText, Loader2 } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import { cn } from '@/lib/utils'
import { accountingProcesses, type ProcessSummary } from '@/lib/queries/accountingProcesses'
import { AREAS, PROCESSES_PATH } from './areas'

// Finance > Accounting Processes & Procedures: the accounting team's how-to pages, under a
// tab for each side of the work. Each opens as its own page (ProcessPage).
export default function AccountingProcessesPage() {
  const [params, setParams] = useSearchParams()
  const area = AREAS.find((a) => a.key === params.get('tab')) ?? AREAS[0]
  const [all, setAll] = useState<ProcessSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      setAll(await accountingProcesses.list())
    } catch {
      setError("The processes couldn't be loaded.")
    }
  }, [])
  useEffect(() => { void load() }, [load])

  const shown = (all ?? []).filter((p) => p.area === area.key)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Accounting Processes & Procedures" subtitle="Step by step guides for the accounting team." />

      <div role="tablist" aria-label="Accounting area" className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-border">
        {AREAS.map((a) => {
          const active = a.key === area.key
          return (
            <button
              key={a.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setParams(a.key === 'payable' ? {} : { tab: a.key }, { replace: true })}
              className={cn('-mb-px border-b-2 pb-2 pt-1 text-sm font-medium transition',
                active ? 'border-accent text-ink' : 'border-transparent text-ink-muted hover:text-ink')}
            >
              {a.label}
            </button>
          )
        })}
      </div>

      {error ? (
        <EmptyState icon={FileText} title={error} action={<Button variant="secondary" onClick={() => void load()}>Try again</Button>} />
      ) : !all ? (
        <p className="flex items-center gap-2 text-sm text-ink-muted" role="status"><Loader2 className="size-4 animate-spin" /> Loading</p>
      ) : shown.length === 0 ? (
        <EmptyState icon={FileText} title={`No ${area.label} processes yet`} description="Each process added here will get its own page." />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((p) => (
            <li key={p.id}>
              <Link
                to={`${PROCESSES_PATH}/${p.slug}`}
                className="group flex h-full items-start justify-between gap-3 rounded-lg border border-border bg-card p-4 transition hover:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <span>
                  <span className="block text-sm font-semibold text-ink">{p.title}</span>
                  <span className="mt-1 block text-sm text-ink-muted">{p.summary}</span>
                </span>
                <ChevronRight className="mt-0.5 size-4 shrink-0 text-ink-subtle transition group-hover:text-accent" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
