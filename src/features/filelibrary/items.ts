import type { LucideIcon } from 'lucide-react'
import type { LibFile, LibFolder } from '@/lib/queries/fileLibrary'

// One row in a list: a folder or a file.
export type Item = { type: 'folder'; folder: LibFolder } | { type: 'file'; file: LibFile }
export const itemKey = (i: Item) => (i.type === 'folder' ? `d:${i.folder.id}` : `f:${i.file.id}`)
export const itemName = (i: Item) => (i.type === 'folder' ? i.folder.name : i.file.name)

export type SortKey = 'name' | 'updated' | 'size'
export type Sort = { key: SortKey; dir: 1 | -1 }
export type MenuAction = { label: string; icon: LucideIcon; onClick: () => void; danger?: boolean }

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

// Folders first, then files, each in the chosen order.
export function sortItems(items: Item[], sort: Sort): Item[] {
  const val = (i: Item) => (i.type === 'folder' ? i.folder : i.file)
  return items.slice().sort((a, b) => {
    if (a.type !== b.type) return a.type === 'folder' ? -1 : 1
    let d = 0
    if (sort.key === 'updated') d = val(a).updated_at.localeCompare(val(b).updated_at)
    else if (sort.key === 'size') d = (a.type === 'file' ? a.file.size : 0) - (b.type === 'file' ? b.file.size : 0)
    if (d === 0) d = collator.compare(itemName(a), itemName(b))
    return d * sort.dir
  })
}
