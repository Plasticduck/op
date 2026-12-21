import type { LibFolder } from '@/lib/queries/fileLibrary'

// The folder list, read as a tree: paths for breadcrumbs, what sits inside what, and which
// folders are out of sight because they or a folder above them is in the trash.
export type Tree = {
  byId: Map<string, LibFolder>
  // Live child folders of a folder (null = the top level), by name.
  children: (parentId: string | null) => LibFolder[]
  // The folders from the top down to this one.
  path: (id: string | null) => LibFolder[]
  // In the trash, or inside a folder that is.
  hidden: (id: string | null) => boolean
  // The folder and everything under it.
  under: (id: string) => Set<string>
  label: (id: string | null) => string
  root: string
}

// `root` is what the top level is called: the page's name.
export function buildTree(folders: LibFolder[], root: string): Tree {
  const byId = new Map(folders.map((f) => [f.id, f]))
  const kids = new Map<string | null, LibFolder[]>()
  for (const f of folders) {
    const list = kids.get(f.parent_id) ?? []
    list.push(f)
    kids.set(f.parent_id, list)
  }
  for (const list of kids.values()) list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))

  const path = (id: string | null): LibFolder[] => {
    const out: LibFolder[] = []
    const seen = new Set<string>()
    let cur = id ? byId.get(id) : undefined
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id)
      out.unshift(cur)
      cur = cur.parent_id ? byId.get(cur.parent_id) : undefined
    }
    return out
  }

  const hiddenCache = new Map<string, boolean>()
  const hidden = (id: string | null): boolean => {
    if (!id) return false
    const hit = hiddenCache.get(id)
    if (hit !== undefined) return hit
    const f = byId.get(id)
    // A folder that isn't in the list was deleted for good, so what was in it is gone too.
    const out = !f || !!f.trashed_at || hidden(f.parent_id)
    hiddenCache.set(id, out)
    return out
  }

  const under = (id: string): Set<string> => {
    const out = new Set<string>([id])
    const stack = [id]
    while (stack.length) {
      const cur = stack.pop()!
      for (const c of kids.get(cur) ?? []) {
        if (!out.has(c.id)) {
          out.add(c.id)
          stack.push(c.id)
        }
      }
    }
    return out
  }

  return {
    byId,
    children: (parentId) => (kids.get(parentId) ?? []).filter((f) => !f.trashed_at),
    path,
    hidden,
    under,
    label: (id) => [root, ...path(id).map((f) => f.name)].join(' / '),
    root,
  }
}
