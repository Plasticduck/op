import type { UtilityCell } from '@/lib/utilityAccruals'
import { money, monthName, utilityName } from './format'

export type FlaggedLine = UtilityCell & { location: string; closed: string | null; notes: string[] }

// The lines that need a look, with the months behind each estimate. `last` is the amount the
// list is about: what to accrue, or how far short a low bill is.
export function FlaggedTable({ lines, month, before, fromFpa, last, tone, total }: {
  lines: FlaggedLine[]
  month: string
  before: string[]
  fromFpa: Set<string> // months to mark as filled in from the FP&A
  last: { title: string; value: (l: FlaggedLine) => number | null }
  tone: string
  total?: boolean
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[940px] text-sm">
        <thead className="bg-content text-left text-xs uppercase tracking-wide text-ink-muted">
          <tr>
            <th className="px-4 py-2.5 font-medium">Location</th>
            <th className="px-3 py-2.5 font-medium">Utility</th>
            <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium">{monthName(month, true)}</th>
            {before.map((m) => (
              <th key={m} className="whitespace-nowrap px-3 py-2.5 text-right font-medium">
                {monthName(m, true)}
                {fromFpa.has(m) && <span className="block text-[10px] font-normal normal-case tracking-normal text-ink-subtle">from FP&amp;A</span>}
              </th>
            ))}
            <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium">Usual month</th>
            <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">{last.title}</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => {
            const value = last.value(l)
            return (
              <tr key={l.location + l.gl} className="border-t border-border">
                <td className="px-4 py-2 font-medium text-ink">
                  {l.location}
                  {l.closed && <span className="block text-xs font-normal text-warn">{l.closed}</span>}
                </td>
                <td className="px-3 py-2 text-ink-muted">
                  {utilityName(l.gl)}
                  {l.notes.map((n) => <span key={n} className="block text-xs text-ink-subtle">{n}</span>)}
                </td>
                <td className={`px-3 py-2 text-right font-medium tabular-nums ${tone}`}>{money(l.booked)}</td>
                {before.map((m) => {
                  const b = l.before.find((x) => x.month === m)
                  return <td key={m} className="px-3 py-2 text-right tabular-nums text-ink-subtle">{b ? money(b.amount) : ''}</td>
                })}
                <td className="px-3 py-2 text-right tabular-nums text-ink-muted">{l.usual === null ? '' : money(l.usual)}</td>
                <td className="px-4 py-2 text-right font-semibold tabular-nums text-ink">{value === null ? <span className="whitespace-nowrap text-xs font-medium text-warn">No estimate</span> : money(value)}</td>
              </tr>
            )
          })}
        </tbody>
        {total && (
          <tfoot>
            <tr className="border-t-2 border-border bg-content font-semibold text-ink">
              <td className="px-4 py-2.5" colSpan={4 + before.length}>Total</td>
              <td className="px-4 py-2.5 text-right tabular-nums">{money(lines.reduce((a, l) => a + (last.value(l) ?? 0), 0))}</td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  )
}
