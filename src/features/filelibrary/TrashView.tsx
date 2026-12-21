import { useMemo, useState } from 'react'
import { Loader2, RotateCcw, Trash2 } from 'lucide-react'
import { timeAgo } from '@/lib/format'
import { Button } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog'
import type { LibFile } from '@/lib/queries/fileLibrary'
import { ItemIcon } from './ItemList'
import type { Item } from './items'
import { useLibrary } from './library'
import type { Tree } from './tree'

type Row = { item: Item; trashedAt: string; from: string | null }

// What's been deleted: restore it where it was, or delete it for good. Something whose folder
// is gone (or still in the trash) comes back at the top level, so it can be seen again. Not out
// of a restricted folder, though: the top level is open to everyone.
export function TrashView({
  tree,
  files,
  loading,
  onChanged,
  onError,
}: {
  tree: Tree
  files: LibFile[]
  loading: boolean
  onChanged: () => void
  onError: (e: string | null) => void
}) {
  const { api } = useLibrary()
  const [busy, setBusy] = useState<string | null>(null)
  const [forever, setForever] = useState<Row[] | null>(null)

  const rows: Row[] = useMemo(() => {
    const out: Row[] = []
    for (const f of tree.byId.values()) {
      if (f.trashed_at) out.push({ item: { type: 'folder', folder: f }, trashedAt: f.trashed_at, from: f.parent_id })
    }
    for (const f of files) {
      if (f.trashed_at) out.push({ item: { type: 'file', file: f }, trashedAt: f.trashed_at, from: f.folder_id })
    }
    return out.sort((a, b) => b.trashedAt.localeCompare(a.trashedAt))
  }, [tree, files])

  const restore = async (row: Row) => {
    const key = keyOf(row)
    const above = tree.path(row.from)
    if (tree.hidden(row.from) && above.some((f) => f.restricted)) {
      const trashed = above.find((f) => f.trashed_at)
      onError(`Restore the folder "${trashed?.name ?? ''}" first. "${nameOf(row)}" was in it, and only certain people can open it.`)
      return
    }
    setBusy(key)
    onError(null)
    // Back where it was if that folder is still around; otherwise at the top.
    const home = row.from && !tree.hidden(row.from) ? row.from : null
    const moved = home !== row.from
    let err: string | null = null
    for (let n = 0; n < 6; n++) {
      const name = n === 0 ? undefined : `${baseName(row)} (restored${n > 1 ? ` ${n}` : ''})${extName(row)}`
      err =
        row.item.type === 'folder'
          ? await api.restoreFolder(row.item.folder.id, { ...(name ? { name } : {}), ...(moved ? { parent_id: home } : {}) })
          : await api.restoreFile(row.item.file.id, { ...(name ? { name } : {}), ...(moved ? { folder_id: home } : {}) })
      if (!err || !/already something called|already taken/.test(err)) break
    }
    setBusy(null)
    if (err) onError(err)
    onChanged()
  }

  const remove = async (list: Row[]) => {
    onError(null)
    for (const row of list) {
      setBusy(keyOf(row))
      const err =
        row.item.type === 'folder' ? await api.deleteFolderForever(row.item.folder.id) : await api.deleteFileForever(row.item.file.id)
      if (err) {
        onError(err)
        break
      }
    }
    setBusy(null)
    setForever(null)
    onChanged()
  }

  if (loading)
    return (
      <p className="flex items-center gap-2 py-8 text-sm text-ink-muted">
        <Loader2 className="size-4 animate-spin" /> Loading…
      </p>
    )
  if (rows.length === 0) return <EmptyState icon={Trash2} title="The trash is empty" description="Deleted folders and files wait here until they're deleted for good." />

  return (
    <div className="flex flex-col gap-3">
      <div className="flex justify-end">
        <Button variant="secondary" className="text-danger" onClick={() => setForever(rows)} disabled={!!busy}>
          <Trash2 className="size-4" /> Empty trash
        </Button>
      </div>
      <div className="rounded-md border border-border bg-card">
        <table className="w-full table-fixed text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-ink-muted">
            <tr className="border-b border-border">
              <th className="px-3 py-2.5 font-medium">Name</th>
              <th className="hidden w-[30%] px-3 py-2.5 font-medium md:table-cell">Was in</th>
              <th className="hidden w-40 px-3 py-2.5 font-medium sm:table-cell">Deleted</th>
              <th className="w-60 px-3 py-2.5 sm:w-72" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const key = keyOf(row)
              return (
                <tr key={key} className="border-b border-border last:border-b-0">
                  <td className="px-3 py-2">
                    <span className="flex min-w-0 items-center gap-2.5">
                      <ItemIcon item={row.item} className="size-5 shrink-0" />
                      <span className="truncate font-medium text-ink">{nameOf(row)}</span>
                    </span>
                  </td>
                  <td className="hidden truncate px-3 py-2 text-ink-muted md:table-cell">{row.from && tree.byId.has(row.from) ? tree.label(row.from) : tree.root}</td>
                  <td className="hidden truncate whitespace-nowrap px-3 py-2 text-ink-muted sm:table-cell">{timeAgo(row.trashedAt)}</td>
                  <td className="px-3 py-1.5 text-right">
                    {busy === key ? (
                      <Loader2 className="ml-auto size-4 animate-spin text-ink-muted" />
                    ) : (
                      <span className="flex justify-end gap-1">
                        <Button size="sm" variant="secondary" onClick={() => void restore(row)} disabled={!!busy}>
                          <RotateCcw className="size-3.5" /> Restore
                        </Button>
                        <Button size="sm" variant="ghost" className="whitespace-nowrap text-danger" onClick={() => setForever([row])} disabled={!!busy}>
                          Delete for good
                        </Button>
                      </span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <ConfirmDialog
        open={!!forever}
        title={forever && forever.length === 1 ? `Delete "${nameOf(forever[0])}" for good?` : `Delete all ${forever?.length ?? 0} items for good?`}
        description="This can't be undone. Every version is deleted too, and folders go with everything in them."
        confirmLabel="Delete for good"
        destructive
        loading={!!busy}
        onConfirm={() => forever && void remove(forever)}
        onCancel={() => setForever(null)}
      />
    </div>
  )
}

const keyOf = (r: Row) => (r.item.type === 'folder' ? `d:${r.item.folder.id}` : `f:${r.item.file.id}`)
const nameOf = (r: Row) => (r.item.type === 'folder' ? r.item.folder.name : r.item.file.name)
function baseName(r: Row) {
  const n = nameOf(r)
  const dot = r.item.type === 'file' ? n.lastIndexOf('.') : -1
  return dot > 0 ? n.slice(0, dot) : n
}
function extName(r: Row) {
  const n = nameOf(r)
  const dot = r.item.type === 'file' ? n.lastIndexOf('.') : -1
  return dot > 0 ? n.slice(dot) : ''
}
