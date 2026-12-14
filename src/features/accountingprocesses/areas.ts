import type { ProcessArea } from '@/lib/queries/accountingProcesses'

export const PROCESSES_PATH = '/app/accounting-processes'

export const AREAS: { key: ProcessArea; label: string }[] = [
  { key: 'payable', label: 'Accounts Payable' },
  { key: 'receivable', label: 'Accounts Receivable' },
]

// Accounts Payable is the page without a ?tab.
export const areaPath = (area: ProcessArea) => (area === 'payable' ? PROCESSES_PATH : `${PROCESSES_PATH}?tab=${area}`)
