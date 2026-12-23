import { AlertTriangle, Check, X } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { cn } from '@/lib/utils'
import type { BonusDepartment, Verifier } from '@/lib/queries/bonusNew'
import type { DeptStatus, GmRow } from './logic'
import { OverallBadge } from './OverallBadge'

// Every GM against every department, with the Regional Manager who verifies them.
export function ByGm({ rows, departments, verifiers, onOpen }: {
  rows: GmRow[]
  departments: BonusDepartment[]
  verifiers: Map<string, Verifier>
  onOpen: (siteId: string, departmentId: string | null) => void
}) {
  const count = (o: GmRow['overall'][]) => rows.filter((r) => o.includes(r.overall)).length
  const regions = [...new Set(rows.map((r) => r.site.region))]
  const managers = (region: string) =>
    [...new Set(rows.filter((r) => r.site.region === region).map((r) => verifiers.get(r.site.id)?.name).filter(Boolean))].join(', ')
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile label="Nothing against them" value={count(['clear'])} tone="text-ok" />
        <Tile label="Something to review" value={count(['review'])} tone="text-warn" />
        <Tile label="Requirement not met" value={count(['missed', 'disqualified'])} tone="text-danger" />
        <Tile label="No GM named" value={count(['no_gm'])} />
      </div>
      <div className="overflow-x-auto rounded-md border border-border bg-card">
        <table className="w-full min-w-[980px] text-sm">
          <thead>
            <tr className="border-b border-border text-xs text-ink-muted">
              <th className="sticky left-0 bg-card px-3 py-2 text-left font-medium">GM</th>
              {departments.map((d) => (
                <th key={d.id} className="px-2 py-2 text-center align-bottom font-medium">{d.name}</th>
              ))}
              <th className="px-3 py-2 text-left font-medium">Result</th>
            </tr>
          </thead>
          {regions.map((region) => (
            <tbody key={region}>
              <tr className="bg-content">
                <th colSpan={departments.length + 2} scope="colgroup" className="px-3 py-1.5 text-left text-xs font-semibold text-ink">
                  <span className="sticky left-3">
                    {region} <span className="ml-1 font-normal text-ink-muted">{managers(region) ? `Regional Manager: ${managers(region)}` : 'No Regional Manager'}</span>
                  </span>
                </th>
              </tr>
              {rows.filter((r) => r.site.region === region).map((r) => (
                <tr key={r.site.id} className="border-b border-border last:border-0">
                  <td className="sticky left-0 bg-card px-3 py-1.5">
                    <button type="button" onClick={() => onOpen(r.site.id, null)} className="block w-36 text-left hover:underline">
                      <span className="block font-medium text-ink">{r.site.name}</span>
                      <span className="block truncate text-xs text-ink-muted">{r.site.gm ?? 'No GM named'}</span>
                    </button>
                  </td>
                  {departments.map((d) => (
                    <td key={d.id} className="px-1 py-1 text-center">
                      <Cell s={r.byDept.get(d.id)!} label={`${r.site.name}, ${d.name}`} onClick={() => onOpen(r.site.id, d.id)} />
                    </td>
                  ))}
                  <td className="whitespace-nowrap px-3 py-1.5">
                    <OverallBadge row={r} />
                    {r.fixed > 0 && <Badge className="ml-1">{r.fixed} fixed</Badge>}
                  </td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-muted">
        <li className="inline-flex items-center gap-1.5"><Check className="size-3.5 text-ok" /> Nothing marked</li>
        <li className="inline-flex items-center gap-1.5"><AlertTriangle className="size-3.5 text-warn" /> Operator found something to review</li>
        <li className="inline-flex items-center gap-1.5"><X className="size-3.5 text-danger" /> Requirements not met</li>
      </ul>
    </div>
  )
}

export function Tile({ label, value, tone, note }: { label: string; value: number | string; tone?: string; note?: string }) {
  return (
    <div className="rounded-md border border-border bg-card px-4 py-3">
      <p className="text-xs text-ink-muted">{label}</p>
      <p className={cn('mt-0.5 text-2xl font-semibold tabular-nums', value !== 0 && tone ? tone : 'text-ink')}>{value}</p>
      {note && <p className="mt-0.5 text-xs text-ink-muted">{note}</p>}
    </div>
  )
}

function Cell({ s, label, onClick }: { s: DeptStatus; label: string; onClick: () => void }) {
  const said = [s.missed && `${s.missed} not met`, s.review && `${s.review} to review`].filter(Boolean).join(', ') || 'nothing marked'
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${label}: ${said}`}
      className="inline-flex h-9 min-w-12 items-center justify-center gap-1.5 rounded-md px-2 tabular-nums hover:bg-content"
    >
      {s.missed > 0 && <span className="inline-flex items-center gap-0.5 font-medium text-danger"><X className="size-4" />{s.missed}</span>}
      {s.review > 0 && <span className="inline-flex items-center gap-0.5 text-warn"><AlertTriangle className="size-3.5" />{s.review}</span>}
      {s.state === 'clear' && <Check className="size-4 text-ok" />}
    </button>
  )
}
