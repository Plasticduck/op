import { useState } from 'react'
import { Search } from 'lucide-react'
import { Input } from '@/components/ui/Input'

// A table in a process page. The first column is the row's name. On a phone each row of a
// wider table becomes a block with its columns named, since three or four don't fit across.
export function ProcessTable({ columns, rows, search }: { columns: string[]; rows: string[][]; search?: string }) {
  const [query, setQuery] = useState('')
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = words.length ? rows.filter((r) => { const t = r.join(' ').toLowerCase(); return words.every((w) => t.includes(w)) }) : rows
  const stack = columns.length > 2

  return (
    <div className={search ? '' : 'max-w-lg'}>
      {search && (
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-3 size-4 text-ink-subtle" />
            <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={search} aria-label={search} style={{ paddingLeft: '2.25rem' }} />
          </div>
          <span className="text-sm text-ink-muted" role="status">
            {words.length ? `${shown.length} of ${rows.length}` : `${rows.length} in all`}
          </span>
        </div>
      )}
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        {shown.length === 0 && <p className="px-4 py-6 text-center text-sm text-ink-muted">Nothing matches "{query.trim()}".</p>}
        {stack && shown.length > 0 && (
          <ul className="divide-y divide-border sm:hidden">
            {shown.map((r, i) => (
              <li key={i} className="px-4 py-3 text-sm">
                <p className="font-medium text-ink">{r[0]}</p>
                <dl className="mt-1 space-y-0.5">
                  {columns.slice(1).map((c, j) => r[j + 1] && (
                    <div key={c} className="flex gap-2">
                      <dt className="w-28 shrink-0 text-ink-muted">{c}</dt>
                      <dd className="min-w-0 text-ink">{r[j + 1]}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
        )}
        {shown.length > 0 && (
          <table className={stack ? 'hidden w-full text-left text-sm sm:table' : 'w-full text-left text-sm'}>
            <thead className="border-b border-border bg-content text-xs text-ink-muted">
              <tr>{columns.map((c) => <th key={c} scope="col" className="px-4 py-2 font-medium">{c}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-border">
              {shown.map((r, i) => (
                <tr key={i} className="align-top">
                  {r.map((v, j) => <td key={j} className={j === 0 ? 'px-4 py-2 font-medium text-ink' : 'px-4 py-2 text-ink'}>{v}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
