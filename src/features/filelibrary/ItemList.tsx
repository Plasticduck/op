import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, EllipsisVertical, Folder, Lock } from 'lucide-react'
import { cn } from '@/lib/utils'
import { timeAgo } from '@/lib/format'
import { renderPdfThumb } from '@/lib/pdfThumb'
import type { LibFile } from '@/lib/queries/fileLibrary'
import { fileSize, kindOf, KIND_COLOR, KIND_ICON } from './fileTypes'
import { itemKey, itemName, type Item, type MenuAction, type Sort, type SortKey } from './items'
import { useLibrary } from './library'

type ListProps = {
  items: Item[]
  layout: 'list' | 'grid'
  sort: Sort
  onSort: (s: Sort) => void
  selected: Set<string>
  onSelect: (key: string, on: boolean) => void
  onSelectAll: (on: boolean) => void
  onOpen: (i: Item) => void
  actions: (i: Item) => MenuAction[]
  // Where each item is, for lists that mix folders (Recent, search).
  where?: (i: Item) => string
}

export function ItemList(props: ListProps) {
  return props.layout === 'grid' ? <Grid {...props} /> : <List {...props} />
}

function List({ items, sort, onSort, selected, onSelect, onSelectAll, onOpen, actions, where }: ListProps) {
  const all = items.length > 0 && items.every((i) => selected.has(itemKey(i)))
  return (
    <div className="rounded-md border border-border bg-card">
      <table className="w-full table-fixed text-sm">
        <thead className="text-left text-xs uppercase tracking-wide text-ink-muted">
          <tr className="border-b border-border">
            <th className="w-10 px-3 py-2.5">
              <input type="checkbox" aria-label="Select all" checked={all} onChange={(e) => onSelectAll(e.target.checked)} />
            </th>
            <SortHead label="Name" k="name" sort={sort} onSort={onSort} />
            {where && <th className="hidden w-[28%] px-3 py-2.5 font-medium lg:table-cell">Location</th>}
            <SortHead label="Modified" k="updated" sort={sort} onSort={onSort} className="hidden w-48 sm:table-cell" />
            <SortHead label="Size" k="size" sort={sort} onSort={onSort} className="hidden w-24 md:table-cell" />
            <th className="w-12" />
          </tr>
        </thead>
        <tbody>
          {items.map((i) => {
            const key = itemKey(i)
            const on = selected.has(key)
            const v = i.type === 'folder' ? i.folder : i.file
            const by = i.type === 'file' ? i.file.updated_by_name : null
            return (
              <tr
                key={key}
                onDoubleClick={() => onOpen(i)}
                className={cn('group border-b border-border last:border-b-0', on ? 'bg-accent-soft' : 'hover:bg-content')}
              >
                <td className="px-3 py-2">
                  <input type="checkbox" aria-label={`Select ${itemName(i)}`} checked={on} onChange={(e) => onSelect(key, e.target.checked)} />
                </td>
                <td className="min-w-0 px-3 py-2">
                  <button type="button" onClick={() => onOpen(i)} className="flex w-full min-w-0 items-center gap-2.5 text-left">
                    <ItemIcon item={i} className="size-5 shrink-0" />
                    <span className="min-w-0">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate font-medium text-ink group-hover:underline">{itemName(i)}</span>
                        <LockMark item={i} />
                      </span>
                      <span className="block truncate text-xs text-ink-muted sm:hidden">
                        {timeAgo(v.updated_at)}
                        {i.type === 'file' ? ` · ${fileSize(i.file.size)}` : ''}
                      </span>
                    </span>
                  </button>
                </td>
                {where && <td className="hidden truncate px-3 py-2 text-ink-muted lg:table-cell">{where(i)}</td>}
                <td className="hidden px-3 py-2 text-ink-muted sm:table-cell">
                  <span className="block truncate" title={new Date(v.updated_at).toLocaleString()}>
                    {timeAgo(v.updated_at)}
                    {by ? ` · ${by}` : ''}
                  </span>
                </td>
                <td className="hidden px-3 py-2 text-ink-muted md:table-cell">{i.type === 'file' ? fileSize(i.file.size) : ''}</td>
                <td className="px-1 py-1 text-right">
                  <RowMenu actions={actions(i)} label={itemName(i)} />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function SortHead({ label, k, sort, onSort, className }: { label: string; k: SortKey; sort: Sort; onSort: (s: Sort) => void; className?: string }) {
  const on = sort.key === k
  const Arrow = sort.dir === 1 ? ArrowUp : ArrowDown
  return (
    <th className={cn('px-3 py-2.5 font-medium', className)} aria-sort={on ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
      <button
        type="button"
        onClick={() => onSort({ key: k, dir: on ? (sort.dir === 1 ? -1 : 1) : k === 'name' ? 1 : -1 })}
        className="inline-flex items-center gap-1 uppercase hover:text-ink"
      >
        {label}
        {on && <Arrow className="size-3" />}
      </button>
    </th>
  )
}

function Grid({ items, selected, onSelect, onOpen, actions, where }: ListProps) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
      {items.map((i) => {
        const key = itemKey(i)
        const on = selected.has(key)
        return (
          <div
            key={key}
            className={cn(
              'group relative flex flex-col overflow-hidden rounded-md border bg-card transition',
              on ? 'border-accent ring-2 ring-accent/40' : 'border-border hover:border-ink-subtle',
            )}
          >
            <button type="button" onClick={() => onOpen(i)} className="block aspect-[4/3] w-full overflow-hidden bg-content" aria-label={`Open ${itemName(i)}`}>
              {i.type === 'file' ? <Thumb file={i.file} /> : <Folder className="mx-auto size-16 fill-amber-400/80 text-amber-500" />}
            </button>
            <div className="flex items-start gap-1 px-2 py-1.5">
              <button type="button" onClick={() => onOpen(i)} className="min-w-0 flex-1 text-left">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-sm font-medium text-ink" title={itemName(i)}>
                    {itemName(i)}
                  </span>
                  <LockMark item={i} />
                </span>
                <span className="block truncate text-xs text-ink-muted">{where ? where(i) : timeAgo((i.type === 'folder' ? i.folder : i.file).updated_at)}</span>
              </button>
              <RowMenu actions={actions(i)} label={itemName(i)} />
            </div>
            <input
              type="checkbox"
              aria-label={`Select ${itemName(i)}`}
              checked={on}
              onChange={(e) => onSelect(key, e.target.checked)}
              className={cn('absolute left-2 top-2 size-4', !on && 'opacity-0 group-hover:opacity-100 focus:opacity-100')}
            />
          </div>
        )
      })}
    </div>
  )
}

function LockMark({ item }: { item: Item }) {
  if (item.type !== 'folder' || !item.folder.restricted) return null
  return (
    <span title="Only certain people can open this folder" className="shrink-0 text-ink-muted">
      <Lock className="size-3.5" aria-label="Restricted" />
    </span>
  )
}

export function ItemIcon({ item, className }: { item: Item; className?: string }) {
  if (item.type === 'folder') return <Folder className={cn('fill-amber-400/80 text-amber-500', className)} />
  const kind = kindOf(item.file.name, item.file.mime)
  const Icon = KIND_ICON[kind]
  return <Icon className={cn(KIND_COLOR[kind], className)} />
}

// A picture of the file for the grid: photos and a PDF's first page. Each loads once it
// scrolls into view; everything else shows its app's icon.
const thumbUrls = new Map<string, string | null>()

function Thumb({ file }: { file: LibFile }) {
  const { api } = useLibrary()
  const kind = kindOf(file.name, file.mime)
  const box = useRef<HTMLDivElement>(null)
  const [src, setSrc] = useState<string | null>(() => thumbUrls.get(file.storage_path) ?? null)
  const [failed, setFailed] = useState(false)
  const wants = kind === 'image' || (kind === 'pdf' && file.size < 40_000_000)
  useEffect(() => {
    const el = box.current
    if (!wants || !el || thumbUrls.has(file.storage_path)) return
    let live = true
    const io = new IntersectionObserver(async ([e]) => {
      if (!e.isIntersecting) return
      io.disconnect()
      const url = await api.link(file.storage_path)
      let out: string | null = url
      if (url && kind === 'pdf') out = await renderPdfThumb(url, file.storage_path, 320)
      thumbUrls.set(file.storage_path, out)
      if (live) setSrc(out)
    })
    io.observe(el)
    return () => {
      live = false
      io.disconnect()
    }
  }, [api, wants, kind, file.storage_path])
  const Icon = KIND_ICON[kind]
  return (
    <div ref={box} className="relative grid size-full place-items-center overflow-hidden">
      {src && !failed ? (
        <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} className={cn('absolute inset-0 size-full', kind === 'pdf' ? 'bg-white object-contain' : 'object-cover')} />
      ) : (
        <Icon className={cn('size-14', KIND_COLOR[kind])} />
      )}
    </div>
  )
}

export function RowMenu({ actions, label }: { actions: MenuAction[]; label: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="relative inline-block">
      <button
        type="button"
        aria-label={`More for ${label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="rounded-md p-1.5 text-ink-muted hover:bg-border/40 hover:text-ink"
      >
        <EllipsisVertical className="size-4" />
      </button>
      {open && (
        <Menu onClose={() => setOpen(false)}>
          {actions.map((a) => (
            <button
              key={a.label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false)
                a.onClick()
              }}
              className={cn('flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-content', a.danger ? 'text-danger' : 'text-ink')}
            >
              <a.icon className={cn('size-4', a.danger ? 'text-danger' : 'text-ink-muted')} /> {a.label}
            </button>
          ))}
        </Menu>
      )}
    </div>
  )
}

function Menu({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <>
      <button type="button" aria-label="Close menu" className="fixed inset-0 z-20 cursor-default" onClick={onClose} />
      <div role="menu" className="absolute right-0 top-full z-30 mt-1 w-56 rounded-md border border-border bg-card py-1 text-left shadow-md">
        {children}
      </div>
    </>
  )
}
