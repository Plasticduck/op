import { PlugZap } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'

// Finance > Utility Accruals. A placeholder: Kevan is giving the instructions as we go.
export default function UtilityAccrualsPage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader title="Utility Accruals" />
      <div className="mt-6 flex flex-col items-center rounded-xl border border-dashed border-border bg-card px-6 py-16 text-center">
        <div className="flex size-12 items-center justify-center rounded-full bg-accent-soft text-accent">
          <PlugZap className="size-6" />
        </div>
        <p className="mt-4 text-sm font-medium text-ink">This page is being built.</p>
        <p className="mt-1 text-sm text-ink-muted">Nothing to see here yet.</p>
      </div>
    </div>
  )
}
