import { Badge } from '@/components/ui/Badge'
import type { GmRow } from './logic'

export function OverallBadge({ row }: { row: GmRow }) {
  if (row.overall === 'no_gm') return <Badge>No GM named</Badge>
  if (row.overall === 'disqualified') return <Badge tone="danger">Disqualified</Badge>
  if (row.overall === 'missed') return <Badge tone="danger">{row.missed} not met</Badge>
  if (row.overall === 'review') return <Badge tone="warn">{row.review} to review</Badge>
  return <Badge tone="ok">Nothing marked</Badge>
}
