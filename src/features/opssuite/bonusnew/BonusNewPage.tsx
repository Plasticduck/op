import { BadgeDollarSign } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { EmptyState } from '@/components/ui/EmptyState'

// Bonus NEW (/app/bonus-new, BONUS_NEW_EMAILS only): the new bonus setup, built
// here step by step while the current Bonuses page (/app/bonuses) stays as is.
export default function BonusNewPage() {
  return (
    <div className="space-y-6">
      <PageHeader title="Bonus NEW" subtitle="The new bonus setup. The current Bonuses page is unchanged." />
      <EmptyState
        icon={BadgeDollarSign}
        title="Nothing set up yet"
        description="The new bonuses will appear here as they are built."
      />
    </div>
  )
}
