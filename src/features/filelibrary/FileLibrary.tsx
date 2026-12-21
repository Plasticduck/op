import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  ChevronRight,
  Clock,
  Download,
  Eye,
  FolderInput,
  FolderPlus,
  FolderUp,
  Folders,
  History,
  Home,
  LayoutGrid,
  List as ListIcon,
  Loader2,
  Lock,
  Pencil,
  Search,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/lib/auth'
import { PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { EmptyState } from '@/components/ui/EmptyState'
import type { LibFile, LibFolder } from '@/lib/queries/fileLibrary'
import type { FolderAccess } from '@/lib/queries/documentLibrary'
import { LibraryProvider, useLibrary, type Library } from './library'
import { buildTree } from './tree'
import { ItemList } from './ItemList'
import { itemKey, itemName, sortItems, type Item, type MenuAction, type Sort } from './items'
import { ConflictDialog, MoveDialog, NameDialog, type ConflictChoice } from './dialogs'
import { AccessDialog } from './AccessDialog'
import { FileViewer } from './FileViewer'
import { TrashView } from './TrashView'
import { UploadPanel, type UploadRow } from './UploadPanel'
import { fromDrop, fromInput, type Picked } from './picked'
import { freeName } from './fileTypes'
import { downloadStored } from './download'

type View = 'files' | 'recent' | 'trash'
const PARALLEL_UPLOADS = 3

// A shared file directory that works like OneDrive: folders, previews, versions and a trash
// bin. Development and Documents are this page with their own library (./library.ts).
export function FileLibrary({ library }: { library: Library }) {
  const { profile } = useAuth()
  if (!profile) return null
  return (
    <LibraryProvider value={library}>
      <Directory accountId={profile.account_id} userId={profile.id} />
    </LibraryProvider>
  )
}

function Directory({ accountId, userId }: { accountId: string; userId: string }) {
  const { key, tables, api, title, subtitle, canEdit, alerts, sharing } = useLibrary()
  const layoutKey = `operator.${key}.layout`
  const [params, setParams] = useSearchParams()
  const view: View = params.get('view') === 'recent' ? 'recent' : canEdit && params.get('view') === 'trash' ? 'trash' : 'files'
  const folderParam = params.get('folder')
  const openParam = params.get('file')
  const versionsOpen = params.get('versions') === '1'
  const [query, setQuery] = useState('')
  const q = query.trim()

  const [folders, setFolders] = useState<LibFolder[] | null>(null)
  // What this person can do in each folder, where folders can be restricted.
  const [access, setAccess] = useState<Map<string, FolderAccess>>(new Map())
  const [listing, setListing] = useState<{ key: string; files: LibFile[] } | null>(null)
  // Bumped to load everything again: after a change here, or someone else's.
  const [nonce, setNonce] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [layout, setLayout] = useState<'list' | 'grid'>(() => (localStorage.getItem(layoutKey) === 'grid' ? 'grid' : 'list'))
  const [sort, setSort] = useState<Sort>({ key: 'name', dir: 1 })
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [extraFile, setExtraFile] = useState<LibFile | null>(null)
  const [lostFile, setLostFile] = useState<string | null>(null)

  const [naming, setNaming] = useState<{ mode: 'new' } | { mode: 'rename'; item: Item } | null>(null)
  const [moving, setMoving] = useState<Item[] | null>(null)
  const [sharingId, setSharingId] = useState<string | null>(null)
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null)
  const [uploads, setUploads] = useState<UploadRow[]>([])
  const [dragging, setDragging] = useState(false)
  const dragDepth = useRef(0)
  const fileInput = useRef<HTMLInputElement>(null)
  const folderInput = useRef<HTMLInputElement>(null)

  const tree = useMemo(() => buildTree(folders ?? [], title), [folders, title])
  const folderId = folderParam && folders && tree.byId.has(folderParam) && !tree.hidden(folderParam) ? folderParam : null
  // A link to a folder that's gone, or that isn't theirs to open.
  const lostFolder = view === 'files' && !q && !!folderParam && !!folders && !folderId
  // Whether they can change what's in a folder (null = the top level).
  const canEditIn = (id: string | null) => canEdit && (!sharing || id === null || !!access.get(id)?.can_edit)
  const canChange = (i: Item) => canEditIn(i.type === 'folder' ? i.folder.id : i.file.folder_id)
  // Which list is on screen. A folder link waits for the folders, to know the folder is there.
  const listKey = q ? `search:${q}` : view !== 'files' ? view : folderParam && !folders ? null : `files:${folderId ?? ''}`
  const files = listing && listing.key === listKey ? listing.files : []

  // ---------------------------------------------------------------- params
  const setParam = useCallback(
    (patch: Record<string, string | null>, replace = false) => {
      setParams(
        (cur) => {
          const n = new URLSearchParams(cur)
          for (const [k, v] of Object.entries(patch)) {
            if (v === null) n.delete(k)
            else n.set(k, v)
          }
          return n
        },
        { replace },
      )
    },
    [setParams],
  )
  const goFolder = (id: string | null) => {
    setQuery('')
    setSelected(new Set())
    setParam({ view: null, folder: id, file: null, versions: null })
  }
  const goView = (v: View) => {
    setQuery('')
    setSelected(new Set())
    setParam({ view: v === 'files' ? null : v, file: null, versions: null })
  }

  // ---------------------------------------------------------------- loading
  const refresh = () => setNonce((n) => n + 1)

  useEffect(() => {
    let live = true
    void Promise.all([api.folders(), sharing?.access()]).then(([list, mine]) => {
      if (!live) return
      setFolders(list.data)
      if (mine) setAccess(mine.data)
      const error = list.error ?? mine?.error
      if (error) setError(error)
    })
    return () => {
      live = false
    }
  }, [api, sharing, nonce])

  useEffect(() => {
    if (listKey === null) return
    let live = true
    const run = q
      ? api.search(q)
      : view === 'recent'
        ? api.recent()
        : view === 'trash'
          ? api.trashedFiles()
          : api.files(folderId)
    void run.then((res) => {
      if (!live) return
      setListing({ key: listKey, files: res.data })
      setError(res.error)
    })
    return () => {
      live = false
    }
  }, [api, listKey, q, view, folderId, nonce])

  // Someone else adding, moving or deleting shows up here without a reload.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null
    const soon = () => {
      if (t) clearTimeout(t)
      t = setTimeout(() => setNonce((n) => n + 1), 350)
    }
    const ch = supabase
      .channel(`${key}-page`)
      .on('postgres_changes', { event: '*', schema: 'public', table: tables.folders, filter: `account_id=eq.${accountId}` }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: tables.files, filter: `account_id=eq.${accountId}` }, soon)
      .subscribe()
    return () => {
      if (t) clearTimeout(t)
      void supabase.removeChannel(ch)
    }
  }, [accountId, key, tables.folders, tables.files])

  // Being taken off a folder's list doesn't reach the page by itself (the change is hidden from
  // them, as the folder is), so it looks again whenever they come back to it.
  useEffect(() => {
    if (!sharing) return
    const look = () => setNonce((n) => n + 1)
    window.addEventListener('focus', look)
    return () => window.removeEventListener('focus', look)
  }, [sharing])

  // A file opened by link (?file=) that isn't in the list on screen.
  useEffect(() => {
    if (!openParam || files.some((f) => f.id === openParam)) return
    let live = true
    void api.file(openParam).then(({ data }) => {
      if (!live) return
      const there = data && !data.trashed_at ? data : null
      setExtraFile(there)
      setLostFile(there ? null : openParam)
    })
    return () => {
      live = false
    }
  }, [api, openParam, files])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 8000)
    return () => clearTimeout(t)
  }, [toast])

  useEffect(() => {
    folderInput.current?.setAttribute('webkitdirectory', '')
  }, [])

  // ---------------------------------------------------------------- what's on screen
  const loading = folders === null || !listing || listing.key !== listKey
  const visibleFiles = useMemo(
    () => (view === 'trash' && !q ? files : files.filter((f) => !tree.hidden(f.folder_id))),
    [files, tree, view, q],
  )
  const items: Item[] = useMemo(() => {
    if (view === 'trash' && !q) return []
    const fileItems: Item[] = visibleFiles.map((file) => ({ type: 'file', file }))
    if (q) {
      const needle = q.toLowerCase()
      const matches = (folders ?? []).filter((f) => !tree.hidden(f.id) && f.name.toLowerCase().includes(needle))
      return sortItems([...matches.map((folder): Item => ({ type: 'folder', folder })), ...fileItems], sort)
    }
    if (view === 'recent') return fileItems
    return sortItems([...tree.children(folderId).map((folder): Item => ({ type: 'folder', folder })), ...fileItems], sort)
  }, [view, q, visibleFiles, folders, tree, folderId, sort])
  const viewerFiles = useMemo(() => items.flatMap((i) => (i.type === 'file' ? [i.file] : [])), [items])
  const openFile = openParam ? (viewerFiles.find((f) => f.id === openParam) ?? (extraFile?.id === openParam ? extraFile : null)) : null
  const selectedItems = items.filter((i) => selected.has(itemKey(i)))
  const mixed = !!q || view === 'recent'
  const where = (i: Item) => tree.label(i.type === 'folder' ? i.folder.parent_id : i.file.folder_id)
  // What a move can't go into: the folders being moved and everything under them.
  const moveExclude = useMemo(() => {
    const out = new Set<string>()
    for (const i of moving ?? []) if (i.type === 'folder') for (const id of tree.under(i.folder.id)) out.add(id)
    return out
  }, [moving, tree])

  // ---------------------------------------------------------------- actions
  const openItem = (i: Item) => {
    if (i.type === 'folder') goFolder(i.folder.id)
    else setParam({ file: i.file.id, versions: null })
  }

  const trash = async (list: Item[]) => {
    const done: Item[] = []
    for (const i of list) {
      const err = i.type === 'folder' ? await api.trashFolder(i.folder.id, userId) : await api.trashFile(i.file.id, userId)
      if (err) {
        setError(err)
        break
      }
      done.push(i)
    }
    setSelected(new Set())
    refresh()
    // One alert for what was deleted; sent after the Undo below has had its chance.
    if (done.length)
      void alerts
        ?.deleted(
          done.flatMap((i) => (i.type === 'file' ? [i.file.id] : [])),
          done.flatMap((i) => (i.type === 'folder' ? [i.folder.id] : [])),
        )
        .then(({ error }) => {
          if (error) console.warn(`${title} delete alert failed`, error)
        })
    if (done.length)
      setToast({
        text: done.length === 1 ? `Moved "${itemName(done[0])}" to the trash.` : `Moved ${done.length} items to the trash.`,
        undo: async () => {
          for (const i of done) {
            if (i.type === 'folder') await api.restoreFolder(i.folder.id)
            else await api.restoreFile(i.file.id)
          }
          setToast(null)
          refresh()
        },
      })
  }

  const moveTo = async (list: Item[], target: string | null): Promise<string | null> => {
    for (const i of list) {
      const err =
        i.type === 'folder'
          ? await api.updateFolder(i.folder.id, { parent_id: target }, userId)
          : await api.updateFile(i.file.id, { folder_id: target }, userId)
      if (err) {
        refresh()
        return `${itemName(i)}: ${i.type === 'folder' ? explain(err, target, itemName(i)) : err}`
      }
    }
    setSelected(new Set())
    refresh()
    setToast({ text: `Moved ${list.length === 1 ? `"${itemName(list[0])}"` : `${list.length} items`} to ${tree.label(target)}.` })
    return null
  }

  const downloadFiles = async (list: LibFile[]) => {
    for (const f of list) {
      await downloadStored(api, f.storage_path, f.name)
      // Browsers drop downloads started too close together.
      if (list.length > 1) await new Promise((r) => setTimeout(r, 400))
    }
  }

  // A name can be taken by a folder they can't see.
  const explain = (err: string | null, parent: string | null, name: string) =>
    err && sharing && /already something called/.test(err) && !tree.children(parent).some((f) => f.name.toLowerCase() === name.trim().toLowerCase())
      ? `${err} It may be a folder only certain people can open, so pick another name.`
      : err

  const createFolder = async (name: string, restrict: boolean): Promise<string | null> => {
    const { data, error } = await api.createFolder({ accountId, parentId: folderId, name, userId })
    if (!data) return explain(error, folderId, name)
    if (restrict && sharing) {
      const err = await sharing.save({ folderId: data.id, restricted: true, people: [], seen: data.access_at })
      if (err) {
        // Never left there open when it was meant to be restricted.
        await api.deleteFolderForever(data.id)
        refresh()
        return err
      }
      setSharingId(data.id)
    }
    refresh()
    return null
  }

  // Moving between open and restricted folders changes who can open something.
  const moveNote = (target: string | null): string | null => {
    const gates = (id: string | null) => tree.path(id).filter((f) => f.restricted)
    const ids = (id: string | null) => gates(id).map((f) => f.id).join()
    const list = moving ?? []
    if (list.every((i) => ids(i.type === 'folder' ? i.folder.parent_id : i.file.folder_id) === ids(target))) return null
    const gate = gates(target).at(-1)
    if (gate) return `Only the people who can open "${gate.name}" will be able to open what you move here.`
    const own = list.filter((i) => i.type === 'folder' && i.folder.restricted).length
    if (own === list.length) return own === 1 ? 'It keeps its own list of people.' : 'They keep their own lists of people.'
    return `Everyone in the company will be able to open what you move here.${own ? ' Restricted folders keep their own list of people.' : ''}`
  }

  const actionsFor = (i: Item): MenuAction[] => {
    const out: MenuAction[] = []
    if (i.type === 'folder') out.push({ label: 'Open', icon: Eye, onClick: () => openItem(i) })
    else {
      out.push({ label: 'Open', icon: Eye, onClick: () => openItem(i) })
      out.push({ label: 'Download', icon: Download, onClick: () => void downloadStored(api, i.file.storage_path, i.file.name) })
      out.push({ label: 'Version history', icon: History, onClick: () => setParam({ file: i.file.id, versions: '1' }) })
    }
    if (mixed) {
      const parent = i.type === 'folder' ? i.folder.parent_id : i.file.folder_id
      out.push({ label: 'Show in folder', icon: Folders, onClick: () => goFolder(parent) })
    }
    if (sharing && i.type === 'folder') {
      const { id, restricted } = i.folder
      if (access.get(id)?.can_manage) out.push({ label: 'Manage access', icon: Users, onClick: () => setSharingId(id) })
      else if (restricted) out.push({ label: 'See who has access', icon: Users, onClick: () => setSharingId(id) })
    }
    if (!canChange(i)) return out
    out.push({ label: 'Rename', icon: Pencil, onClick: () => setNaming({ mode: 'rename', item: i }) })
    out.push({ label: 'Move to…', icon: FolderInput, onClick: () => setMoving([i]) })
    out.push({ label: 'Delete', icon: Trash2, onClick: () => void trash([i]), danger: true })
    return out
  }

  // ---------------------------------------------------------------- uploads
  const conflictAsk = useRef<((c: { choice: ConflictChoice; all: boolean }) => void) | null>(null)
  const [conflict, setConflict] = useState<{ name: string; where: string; more: number } | null>(null)
  const ask = (name: string, whereLabel: string, more: number) =>
    new Promise<{ choice: ConflictChoice; all: boolean }>((resolve) => {
      conflictAsk.current = resolve
      setConflict({ name, where: whereLabel, more })
    })

  const upload = async (picked: Picked[]) => {
    if (picked.length === 0) return
    const base = folderId
    const patch = (id: string, p: Partial<UploadRow>) => setUploads((rows) => rows.map((r) => (r.id === id ? { ...r, ...p } : r)))

    // 1. The folders that came with them (a dropped folder), made here or matched by name.
    let known = (await api.folders()).data
    const folderFor = new Map<string, string | null>([['', base]])
    const ensure = async (dirs: string[]): Promise<string | null> => {
      let parent = base
      for (let d = 0; d < dirs.length; d++) {
        const key = dirs.slice(0, d + 1).join('/').toLowerCase()
        if (folderFor.has(key)) {
          parent = folderFor.get(key)!
          continue
        }
        const name = dirs[d]
        const hit = known.find((f) => !f.trashed_at && f.parent_id === parent && f.name.toLowerCase() === name.toLowerCase())
        if (hit) parent = hit.id
        else {
          const { data, error } = await api.createFolder({ accountId, parentId: parent, name, userId })
          if (!data) throw new Error(explain(error, parent, name) ?? `Couldn't make the folder "${name}".`)
          known = [...known, data]
          parent = data.id
        }
        folderFor.set(key, parent)
      }
      return parent
    }

    // 2. What each one does: new, replace or keep both. Names already in a folder are asked about.
    type Plan = { id: string; picked: Picked; folder: string | null; name: string; replace?: LibFile }
    const plans: Plan[] = []
    const inFolder = new Map<string | null, LibFile[]>()
    const takenIn = new Map<string | null, Set<string>>()
    const rows: UploadRow[] = picked.map((p, n) => ({ id: `${Date.now()}-${n}`, name: [...p.dirs, p.file.name].join('/'), status: 'waiting' }))
    setUploads((cur) => [...cur.filter((r) => r.status === 'uploading' || r.status === 'waiting'), ...rows])
    try {
      for (let n = 0; n < picked.length; n++) {
        const folder = await ensure(picked[n].dirs)
        if (!inFolder.has(folder)) {
          const { data } = await api.files(folder)
          inFolder.set(folder, data)
          takenIn.set(folder, new Set(data.map((f) => f.name.toLowerCase())))
        }
        plans.push({ id: rows[n].id, picked: picked[n], folder, name: picked[n].file.name })
      }
    } catch (e) {
      for (const r of rows) patch(r.id, { status: 'failed', error: e instanceof Error ? e.message : String(e) })
      refresh()
      return
    }
    refresh()

    const clashes = plans.filter((p) => takenIn.get(p.folder)!.has(p.name.toLowerCase()))
    let always: ConflictChoice | null = null
    for (let c = 0; c < clashes.length; c++) {
      const p = clashes[c]
      const choice = always ?? (await (async () => {
        const res = await ask(p.name, buildTree(known, title).label(p.folder), clashes.length - c - 1)
        if (res.all) always = res.choice
        return res.choice
      })())
      if (choice === 'skip') {
        patch(p.id, { status: 'skipped' })
        p.name = ''
      } else if (choice === 'replace') {
        p.replace = inFolder.get(p.folder)!.find((f) => f.name.toLowerCase() === p.name.toLowerCase())
      } else {
        const taken = takenIn.get(p.folder)!
        p.name = freeName(p.name, taken)
        taken.add(p.name.toLowerCase())
      }
    }
    // Two picked files with the same name for one folder: the second is kept beside the first.
    for (const p of plans) {
      if (!p.name || p.replace || clashes.includes(p)) continue
      const taken = takenIn.get(p.folder)!
      if (taken.has(p.name.toLowerCase())) p.name = freeName(p.name, taken)
      taken.add(p.name.toLowerCase())
    }

    // 3. The uploads themselves, a few at a time.
    const queue = plans.filter((p) => p.name)
    const added: string[] = []
    const worker = async () => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        patch(p.id, { status: 'uploading' })
        let err: string | null
        if (p.replace) err = await api.addVersion(p.replace, p.picked.file, userId)
        else {
          const res = await api.upload({ accountId, folderId: p.folder, name: p.name, blob: p.picked.file, userId })
          err = res.error
          if (res.data) added.push(res.data.id)
        }
        patch(p.id, err ? { status: 'failed', error: err } : { status: 'done' })
      }
    }
    await Promise.all(Array.from({ length: PARALLEL_UPLOADS }, worker))
    refresh()
    // One alert for the whole upload. A failed alert doesn't undo the upload, so it's only logged.
    if (added.length)
      void alerts?.added(added).then(({ error }) => {
        if (error) console.warn(`${title} upload alert failed`, error)
      })
  }

  const onDrop = async (e: DragEvent) => {
    e.preventDefault()
    dragDepth.current = 0
    setDragging(false)
    if (!canDrop) return
    void upload(await fromDrop(e.dataTransfer))
  }
  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes('Files')
  const canDrop = canEditIn(folderId) && !lostFolder && view === 'files' && !q

  // ---------------------------------------------------------------- render
  const crumbs = tree.path(folderId)
  const empty = !loading && items.length === 0
  // The nearest restricted folder this one is, or is in.
  const gate = crumbs.filter((f) => f.restricted).at(-1)
  const canManageHere = !!sharing && !!folderId && !!access.get(folderId)?.can_manage

  return (
    <div
      className="relative flex min-h-full flex-col gap-4"
      onDragEnter={(e) => {
        if (!canDrop || !hasFiles(e)) return
        dragDepth.current++
        setDragging(true)
      }}
      onDragOver={(e) => {
        // Even where nothing can be dropped, so the browser doesn't open the file instead.
        if (hasFiles(e)) e.preventDefault()
      }}
      onDragLeave={() => {
        if (!canDrop) return
        dragDepth.current = Math.max(0, dragDepth.current - 1)
        if (dragDepth.current === 0) setDragging(false)
      }}
      onDrop={(e) => void onDrop(e)}
    >
      <PageHeader
        title={title}
        subtitle={subtitle}
        actions={
          canDrop ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" onClick={() => setNaming({ mode: 'new' })}>
                <FolderPlus className="size-4" /> New folder
              </Button>
              <Button variant="secondary" onClick={() => folderInput.current?.click()}>
                <FolderUp className="size-4" /> Upload folder
              </Button>
              <Button onClick={() => fileInput.current?.click()}>
                <Upload className="size-4" /> Upload files
              </Button>
            </div>
          ) : undefined
        }
      />
      <input
        ref={fileInput}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          void upload(fromInput(e.target.files))
          e.target.value = ''
        }}
      />
      <input
        ref={folderInput}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          void upload(fromInput(e.target.files))
          e.target.value = ''
        }}
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-md border border-border bg-card p-0.5" role="tablist">
          <Tab icon={Folders} label="Files" on={view === 'files' && !q} onClick={() => goView('files')} />
          <Tab icon={Clock} label="Recent" on={view === 'recent' && !q} onClick={() => goView('recent')} />
          {canEdit && <Tab icon={Trash2} label="Trash" on={view === 'trash' && !q} onClick={() => goView('trash')} />}
        </div>
        <div className="relative min-w-48 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-subtle" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search every folder" className="pl-9 pr-9" aria-label="Search files" />
          {query && (
            <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-ink-muted hover:text-ink">
              <X className="size-4" />
            </button>
          )}
        </div>
        {!(view === 'trash' && !q) && (
          <div className="ml-auto flex rounded-md border border-border bg-card p-0.5">
            <LayoutButton icon={ListIcon} label="List" on={layout === 'list'} onClick={() => { setLayout('list'); localStorage.setItem(layoutKey, 'list') }} />
            <LayoutButton icon={LayoutGrid} label="Tiles" on={layout === 'grid'} onClick={() => { setLayout('grid'); localStorage.setItem(layoutKey, 'grid') }} />
          </div>
        )}
      </div>

      {selectedItems.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-accent/40 bg-accent-soft px-3 py-2 text-sm">
          <span className="font-medium text-ink">{selectedItems.length} selected</span>
          {selectedItems.every(canChange) && (
            <Button size="sm" variant="secondary" onClick={() => setMoving(selectedItems)}>
              <FolderInput className="size-4" /> Move to…
            </Button>
          )}
          {selectedItems.some((i) => i.type === 'file') && (
            <Button size="sm" variant="secondary" onClick={() => void downloadFiles(selectedItems.flatMap((i) => (i.type === 'file' ? [i.file] : [])))}>
              <Download className="size-4" /> Download
            </Button>
          )}
          {selectedItems.every(canChange) && (
            <Button size="sm" variant="secondary" className="text-danger" onClick={() => void trash(selectedItems)}>
              <Trash2 className="size-4" /> Delete
            </Button>
          )}
          <button type="button" onClick={() => setSelected(new Set())} className="ml-auto rounded px-2 py-1 text-ink-muted hover:text-ink">
            Clear
          </button>
        </div>
      ) : view === 'files' && !q ? (
        <nav aria-label="Folder path" className="flex min-h-9 flex-wrap items-center gap-1 text-sm">
          <Crumb onClick={() => goFolder(null)} current={!folderId}>
            <Home className="size-4" /> {title}
          </Crumb>
          {crumbs.map((f, n) => (
            <span key={f.id} className="flex items-center gap-1">
              <ChevronRight className="size-4 text-ink-subtle" />
              <Crumb onClick={() => goFolder(f.id)} current={n === crumbs.length - 1}>
                {f.name}
                {f.restricted && <Lock className="size-3.5 text-ink-muted" aria-label="Restricted" />}
              </Crumb>
            </span>
          ))}
          {canManageHere && (
            <Button size="sm" variant="secondary" className="ml-auto" onClick={() => setSharingId(folderId)}>
              <Users className="size-4" /> Manage access
            </Button>
          )}
        </nav>
      ) : (
        <p className="min-h-9 py-1.5 text-sm text-ink-muted">
          {q ? `Results for "${q}" in every folder` : view === 'recent' ? 'Files changed most recently, in every folder' : 'Deleted folders and files. Restore them, or delete them for good.'}
        </p>
      )}

      {error && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
      {sharing && (lostFolder || (openParam && !openFile && lostFile === openParam)) && (
        <p className="rounded-md bg-warn-soft px-3 py-2 text-sm text-ink">
          That link goes to a {lostFolder ? 'folder' : 'file'} that was deleted, or that only certain people can open. If someone sent it to you, ask them to give you access.
        </p>
      )}
      {gate && view === 'files' && !q && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border bg-card px-3 py-2 text-sm text-ink-muted">
          <Lock className="size-4 shrink-0" />
          <span className="min-w-0 flex-1">
            Only certain people can open {gate.id === folderId ? 'this folder' : `"${gate.name}" and what's in it`}.
            {canEdit && !canEditIn(folderId) ? ' You can view it, not change it.' : ''}
          </span>
          {!(canManageHere && gate.id === folderId) && (
            <button type="button" onClick={() => setSharingId(gate.id)} className="font-medium text-accent hover:underline">
              See who has access
            </button>
          )}
        </div>
      )}

      {view === 'trash' && !q ? (
        <TrashView tree={tree} files={files} loading={loading} onChanged={refresh} onError={setError} />
      ) : loading ? (
        <p className="flex items-center gap-2 py-8 text-sm text-ink-muted">
          <Loader2 className="size-4 animate-spin" /> Loading…
        </p>
      ) : empty ? (
        <EmptyState
          icon={q ? Search : view === 'recent' ? Clock : Folders}
          title={q ? 'Nothing matches that' : view === 'recent' ? 'No files yet' : folderId ? 'This folder is empty' : 'No files yet'}
          description={q ? 'Try part of the name.' : view === 'recent' || !canEditIn(folderId) ? 'Files show here once they are added.' : 'Drag files or folders here, or use Upload.'}
        />
      ) : (
        <ItemList
          items={items}
          layout={layout}
          sort={view === 'recent' && !q ? { key: 'updated', dir: -1 } : sort}
          onSort={setSort}
          selected={selected}
          onSelect={(key, on) =>
            setSelected((s) => {
              const n = new Set(s)
              if (on) n.add(key)
              else n.delete(key)
              return n
            })
          }
          onSelectAll={(on) => setSelected(on ? new Set(items.map(itemKey)) : new Set())}
          onOpen={openItem}
          actions={actionsFor}
          where={mixed ? where : undefined}
        />
      )}

      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-40 grid place-items-center bg-accent/10 backdrop-blur-[1px]">
          <div className="rounded-lg border-2 border-dashed border-accent bg-card px-8 py-6 text-center shadow-lg">
            <Upload className="mx-auto size-8 text-accent" />
            <p className="mt-2 text-sm font-medium text-ink">Drop to upload to {folderId ? tree.byId.get(folderId)?.name : title}</p>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-20 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-md bg-shell px-4 py-2.5 text-sm text-ink-invert shadow-lg lg:bottom-6">
          <span>{toast.text}</span>
          {toast.undo && (
            <button type="button" onClick={toast.undo} className="font-semibold text-accent-soft underline-offset-2 hover:underline">
              Undo
            </button>
          )}
          <button type="button" onClick={() => setToast(null)} aria-label="Dismiss" className="text-ink-invert/70 hover:text-ink-invert">
            <X className="size-4" />
          </button>
        </div>
      )}

      <UploadPanel rows={uploads} onClear={() => setUploads((r) => r.filter((x) => x.status === 'uploading' || x.status === 'waiting'))} />

      <NameDialog
        open={!!naming}
        title={naming?.mode === 'rename' ? 'Rename' : 'New folder'}
        initial={naming?.mode === 'rename' ? itemName(naming.item) : 'New folder'}
        confirmLabel={naming?.mode === 'rename' ? 'Rename' : 'Create'}
        isNew={naming?.mode === 'new'}
        restrictHint={
          sharing && naming?.mode === 'new'
            ? `Leave this off and everyone who can open ${folderId ? `"${tree.byId.get(folderId)?.name}"` : title} can open it. Turn it on and you pick the people next.`
            : undefined
        }
        isFile={naming?.mode === 'rename' && naming.item.type === 'file'}
        onClose={() => setNaming(null)}
        onSubmit={async (name, restrict) => {
          if (!naming) return null
          if (naming.mode === 'new') return createFolder(name, restrict)
          let err: string | null
          if (naming.item.type === 'folder') err = explain(await api.updateFolder(naming.item.folder.id, { name }, userId), naming.item.folder.parent_id, name)
          else err = await api.updateFile(naming.item.file.id, { name }, userId)
          if (!err) refresh()
          return err
        }}
      />

      <MoveDialog
        open={!!moving}
        tree={tree}
        count={moving?.length ?? 0}
        exclude={moveExclude}
        startAt={moving?.length ? (moving[0].type === 'folder' ? moving[0].folder.parent_id : moving[0].file.folder_id) : null}
        canMoveTo={canEditIn}
        note={moveNote}
        onMove={(target) => moveTo(moving ?? [], target)}
        onClose={() => setMoving(null)}
      />

      {sharing && (
        <AccessDialog
          folderId={sharingId}
          userId={userId}
          onClose={() => setSharingId(null)}
          onSaved={(text) => {
            refresh()
            setToast({ text })
          }}
        />
      )}

      <ConflictDialog
        name={conflict?.name ?? null}
        where={conflict?.where ?? ''}
        more={conflict?.more ?? 0}
        onChoose={(choice, all) => {
          setConflict(null)
          conflictAsk.current?.({ choice, all })
          conflictAsk.current = null
        }}
      />

      {openFile && (
        <FileViewer
          file={openFile}
          siblings={viewerFiles.some((f) => f.id === openFile.id) ? viewerFiles : [openFile]}
          where={tree.label(openFile.folder_id)}
          userId={userId}
          canEdit={canEditIn(openFile.folder_id)}
          versionsOpen={versionsOpen}
          onVersionsOpen={(o) => setParam({ versions: o ? '1' : null }, true)}
          onClose={() => setParam({ file: null, versions: null })}
          onOpen={(f) => setParam({ file: f.id }, true)}
          onChanged={refresh}
        />
      )}
    </div>
  )
}

function Tab({ icon: Icon, label, on, onClick }: { icon: typeof Home; label: string; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={on}
      onClick={onClick}
      className={cn('flex items-center gap-1.5 rounded px-3 py-1.5 text-sm font-medium', on ? 'bg-accent text-white' : 'text-ink-muted hover:bg-content hover:text-ink')}
    >
      <Icon className="size-4" /> {label}
    </button>
  )
}

function LayoutButton({ icon: Icon, label, on, onClick }: { icon: typeof Home; label: string; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={on}
      title={label}
      className={cn('rounded p-1.5', on ? 'bg-content text-ink' : 'text-ink-muted hover:text-ink')}
    >
      <Icon className="size-4" />
    </button>
  )
}

function Crumb({ children, onClick, current }: { children: ReactNode; onClick: () => void; current: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={current ? 'page' : undefined}
      className={cn('flex items-center gap-1.5 rounded px-1.5 py-1', current ? 'font-semibold text-ink' : 'text-ink-muted hover:bg-content hover:text-ink')}
    >
      {children}
    </button>
  )
}
