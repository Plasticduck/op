import { Link, useSearchParams } from 'react-router-dom'
import { Archive, ArrowLeft } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { cn } from '@/lib/utils'
import { EarlierSiteAudits } from './EarlierSiteAudits'
import { CURRENT_FORM, OLD_FORM } from './siteauditnew/form'
import { AuditList } from './siteauditnew/SiteAuditsNewPage'

const VIEWS = [
  { key: 'graded', label: 'Graded audits', dates: 'Nov 20 to Dec 28, 2026' },
  { key: 'earlier', label: 'Before grades', dates: 'Mar 9 to Nov 18, 2026' },
] as const

// Old Site Audits (/app/site-audits/old): every audit from before the grading changed on
// 2026-12-28, with its PDF. Nothing new starts here; the graded ones can still be acknowledged.
export default function OldSiteAuditsPage() {
  const [params, setParams] = useSearchParams()
  const view = params.get('view') === 'earlier' ? 'earlier' : 'graded'
  return (
    <div className="flex flex-col gap-6">
      <Link to={CURRENT_FORM.path} className="inline-flex w-fit items-center gap-1 text-sm font-medium text-ink-muted hover:text-ink">
        <ArrowLeft className="size-4" /> {CURRENT_FORM.name}
      </Link>
      <PageHeader title={OLD_FORM.name} subtitle="Audits taken before Dec 28, 2026. View them or open their PDFs here, and start new ones on Site Audits." />
      <div className="flex items-start gap-2 rounded-md border border-warn/40 bg-warn-soft px-3 py-2.5 text-sm text-ink">
        <Archive className="mt-0.5 size-4 shrink-0 text-warn" />
        <p><span className="font-semibold">Old grading system.</span> These audits used different questions and scoring, so don't compare their results with audits taken now. Each PDF is marked as the old grading system.</p>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Which old audits">
        {VIEWS.map((v) => (
          <button
            key={v.key}
            type="button"
            aria-pressed={view === v.key}
            onClick={() => setParams({ view: v.key }, { replace: true })}
            className={cn(
              'rounded-md border px-3 py-2 text-left transition focus:outline-none focus:ring-2 focus:ring-accent',
              view === v.key ? 'border-accent bg-accent-soft' : 'border-border bg-card hover:bg-content',
            )}
          >
            <span className="block text-sm font-semibold text-ink">{v.label}</span>
            <span className="block text-xs text-ink-muted">{v.dates}</span>
          </button>
        ))}
      </div>
      {view === 'graded' ? <AuditList form={OLD_FORM} /> : <EarlierSiteAudits />}
    </div>
  )
}
