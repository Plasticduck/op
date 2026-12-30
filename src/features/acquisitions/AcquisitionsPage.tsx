import { PageHeader } from '@/components/layout/PageHeader'
import { Playbook } from './Playbook'

// Acquisitions (/app/acquisitions): buying existing washes. New builds are on Development.
// The playbook is the first thing here; what comes next goes beside it.
export default function AcquisitionsPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Acquisitions" subtitle="How we buy a car wash, from the first call to the first 100 days." />
      <Playbook />
    </div>
  )
}
