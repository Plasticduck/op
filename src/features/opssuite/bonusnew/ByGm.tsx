import { AlertTriangle, Check, X } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { cn } from '@/lib/utils'
import type { BonusDepartment } from '@/lib/queries/bonusNew'
import type { DeptStatus, GmRow, Overall } from './logic'

const RESULT: Record<Overall, { label: string; tone: 'ok' | 'danger' | 'neutral' }> = {
  qualified: { label: 'Qualifies', tone: 'ok' },
  not_qualified: { label: "Doesn't qualify", tone: 'danger' },
  waiting: { label: 'Waiting', tone: 'neutral' },
  no_gm: { label: 'No GM named', tone: 'neutral' },
}

// Every GM against every department.
export function ByGm({ rows, departments, onOpen }: {
  rows: GmRow[]
  departments: BonusDepartment[]
  onOpen: (siteId: string, departmentId: string | null) => void
}) {
  const count = (o: Overall) => rows.filter((r) => r.overall === o).length
  const regions = [...new Set(rows.map((r) => r.site.region))]
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile label="Qualify" value={count('qualified')} tone="text-ok" />
        <Tile label="Don't qualify" value={count('not_qualified')} tone="text-danger" />
        <Tile label="Waiting on sign-offs" value={count('waiting')} />
        <Tile label="No GM named" value={count('no_gm')} />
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
                  <span className="sticky left-3">{region}</span>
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
                    <Badge tone={RESULT[r.overall].tone}>{RESULT[r.overall].label}</Badge>
                    {r.overall === 'waiting' && (
                      <span className="mt-0.5 block text-xs text-ink-muted">{r.waitingOn} of {departments.length} departments left</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-muted">
        <li className="inline-flex items-center gap-1.5"><Check className="size-3.5 text-ok" /> Met, signed off</li>
        <li className="inline-flex items-center gap-1.5"><X className="size-3.5 text-danger" /> Requirements not met</li>
        <li className="inline-flex items-center gap-1.5"><AlertTriangle className="size-3.5 text-warn" /> Something on record to look at</li>
        <li>– Not signed off yet</li>
      </ul>
    </div>
  )
}

function Tile({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="rounded-md border border-border bg-card px-4 py-3">
      <p className="text-xs text-ink-muted">{label}</p>
      <p className={cn('mt-0.5 text-2xl font-semibold tabular-nums', value > 0 && tone ? tone : 'text-ink')}>{value}</p>
    </div>
  )
}

function Cell({ s, label, onClick }: { s: DeptStatus; label: string; onClick: () => void }) {
  const said = s.state === 'missed' ? `${s.missed} not met` : s.state === 'met' ? 'met' : 'not signed off'
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${label}: ${said}${s.flags ? `, ${s.flags} to look at` : ''}`}
      className="inline-flex h-9 min-w-12 items-center justify-center gap-1.5 rounded-md px-2 tabular-nums hover:bg-content"
    >
      {s.state === 'missed' ? (
        <span className="inline-flex items-center gap-0.5 font-medium text-danger"><X className="size-4" />{s.missed}</span>
      ) : s.state === 'met' ? (
        <Check className="size-4 text-ok" />
      ) : s.flags === 0 ? (
        <span className="text-ink-subtle">–</span>
      ) : null}
      {s.flags > 0 && s.state !== 'met' && (
        <span className="inline-flex items-center gap-0.5 text-warn"><AlertTriangle className="size-3.5" />{s.flags}</span>
      )}
    </button>
  )
}
