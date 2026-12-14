import { useState, type ReactNode } from 'react'
import { Search } from 'lucide-react'
import { Input } from '@/components/ui/Input'

// A table in a process page. The first column is the row's name. On a phone each row of a
// wider table becomes a block with its columns named, since three or four don't fit across.
//
// `rows` is the text of each cell, which is also what the search looks through. `cell` can
// draw one differently, and `actions` adds buttons to the end of a row; both are given the
// row's place in `rows`.
export function ProcessTable({ columns, rows, search, cell, actions, toolbar }: {
  columns: string[]
  rows: string[][]
  search?: string
  cell?: (row: number, column: number) => ReactNode
  actions?: (row: number) => ReactNode
  toolbar?: ReactNode
}) {
  const [query, setQuery] = useState('')
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = rows
    .map((values, index) => ({ values, index }))
    .filter(({ values }) => { const t = values.join(' ').toLowerCase(); return words.every((w) => t.includes(w)) })
  const stack = columns.length > 2
  const draw = (row: number, column: number) => cell?.(row, column) ?? rows[row][column]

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
          {toolbar && <div className="ml-auto flex items-center gap-2">{toolbar}</div>}
        </div>
      )}
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        {shown.length === 0 && (
          <p className="px-4 py-6 text-center text-sm text-ink-muted">{words.length ? `Nothing matches "${query.trim()}".` : 'Nothing here yet.'}</p>
        )}
        {stack && shown.length > 0 && (
          <ul className="divide-y divide-border sm:hidden">
            {shown.map(({ values, index }) => (
              <li key={index} className="flex items-start gap-2 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-ink">{draw(index, 0)}</p>
                  <dl className="mt-1 space-y-0.5">
                    {columns.slice(1).map((c, j) => values[j + 1] && (
                      <div key={c} className="flex gap-2">
                        <dt className="w-24 shrink-0 text-ink-muted">{c}</dt>
                        <dd className="min-w-0 text-ink">{draw(index, j + 1)}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
                {actions && <div className="-mr-2 -mt-1.5 flex shrink-0">{actions(index)}</div>}
              </li>
            ))}
          </ul>
        )}
        {shown.length > 0 && (
          <table className={stack ? 'hidden w-full text-left text-sm sm:table' : 'w-full text-left text-sm'}>
            <thead className="border-b border-border bg-content text-xs text-ink-muted">
              <tr>
                {columns.map((c) => <th key={c} scope="col" className="px-4 py-2 font-medium">{c}</th>)}
                {actions && <th scope="col" className="w-px px-2 py-2"><span className="sr-only">Change</span></th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {shown.map(({ index }) => (
                <tr key={index} className="align-top">
                  {columns.map((c, j) => <td key={c} className={j === 0 ? 'px-4 py-2 font-medium text-ink' : 'px-4 py-2 text-ink'}>{draw(index, j)}</td>)}
                  {actions && <td className="w-px whitespace-nowrap px-2 py-0.5">{actions(index)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
