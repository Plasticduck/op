import { useEffect, useRef, useState } from 'react'
import { ChevronRight, Folder, FolderOpen, Home, Lock } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { badName } from './fileTypes'
import type { Tree } from './tree'

type NameProps = {
  open: boolean
  title: string
  initial: string
  confirmLabel: string
  // Something being made, so the name it opens with is fine to keep.
  isNew?: boolean
  isFile?: boolean
  // For a new folder: what to say beside "Restrict who can open it". Left out, it isn't offered.
  restrictHint?: string
  onSubmit: (name: string, restrict: boolean) => Promise<string | null>
  onClose: () => void
}

// A name to type: a new folder, or renaming something. For a file, only the part before the
// extension is selected, as Windows does.
export function NameDialog(props: NameProps) {
  return (
    <Modal open={props.open} onClose={props.onClose} title={props.title} size="sm">
      {/* A fresh form each time it opens, already holding the name to select. */}
      <NameForm key={props.initial} {...props} />
    </Modal>
  )
}

function NameForm({ initial, confirmLabel, isNew, isFile, restrictHint, onSubmit, onClose }: NameProps) {
  const [name, setName] = useState(initial)
  const [restrict, setRestrict] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const el = input.current
    if (!el) return
    el.focus()
    const dot = initial.lastIndexOf('.')
    el.setSelectionRange(0, isFile && dot > 0 ? dot : initial.length)
  }, [initial, isFile])

  const submit = async () => {
    const bad = badName(name)
    if (bad) return setError(bad)
    if (!isNew && name.trim() === initial) return onClose()
    setBusy(true)
    const err = await onSubmit(name.trim(), restrict)
    setBusy(false)
    if (err) setError(err)
    else onClose()
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
      className="flex flex-col gap-3"
    >
      <Input ref={input} value={name} onChange={(e) => setName(e.target.value)} invalid={!!error} aria-label="Name" maxLength={255} />
      {restrictHint && (
        <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-border px-3 py-2.5">
          <input type="checkbox" checked={restrict} onChange={(e) => setRestrict(e.target.checked)} className="mt-0.5" />
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 text-sm font-medium text-ink">
              <Lock className="size-3.5" /> Restrict who can open it
            </span>
            <span className="block text-xs text-ink-muted">{restrictHint}</span>
          </span>
        </label>
      )}
      {error && <p className="text-sm text-danger">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? 'Saving…' : confirmLabel}
        </Button>
      </div>
    </form>
  )
}

// Where to move things: the folder tree, minus what's being moved (a folder can't go inside
// itself).
export function MoveDialog({
  open,
  tree,
  count,
  exclude,
  startAt,
  canMoveTo,
  note,
  onMove,
  onClose,
}: {
  open: boolean
  tree: Tree
  count: number
  exclude: Set<string>
  startAt: string | null
  canMoveTo: (folderId: string | null) => boolean
  // What to know about moving there, if anything.
  note: (folderId: string | null) => string | null
  onMove: (folderId: string | null) => Promise<string | null>
  onClose: () => void
}) {
  const [target, setTarget] = useState<string | null>(startAt)
  const [openIds, setOpenIds] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const warning = open && target !== startAt ? note(target) : null

  useEffect(() => {
    if (!open) return
    setTarget(startAt)
    setError(null)
    setBusy(false)
    setOpenIds(new Set(tree.path(startAt).map((f) => f.id)))
  }, [open, startAt, tree])

  const toggle = (id: string) =>
    setOpenIds((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  const row = (id: string | null, name: string, depth: number) => {
    const kids = tree.children(id).filter((f) => !exclude.has(f.id))
    const expanded = id === null || openIds.has(id)
    const chosen = target === id
    const allowed = canMoveTo(id)
    return (
      <li key={id ?? 'root'}>
        <div
          className={cn('flex items-center gap-1 rounded-md pr-2 text-sm', chosen ? 'bg-accent-soft text-accent' : allowed ? 'text-ink hover:bg-content' : 'text-ink-subtle')}
          style={{ paddingLeft: depth * 16 }}
        >
          {id !== null && kids.length > 0 ? (
            <button type="button" onClick={() => toggle(id)} aria-label={expanded ? 'Collapse' : 'Expand'} className="rounded p-1 text-ink-muted hover:text-ink">
              <ChevronRight className={cn('size-4 transition', expanded && 'rotate-90')} />
            </button>
          ) : (
            <span className="w-6" />
          )}
          <button
            type="button"
            onClick={() => setTarget(id)}
            disabled={!allowed}
            title={allowed ? undefined : 'You can view this folder, not change it'}
            className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left"
          >
            {id === null ? <Home className="size-4 shrink-0" /> : chosen ? <FolderOpen className="size-4 shrink-0 text-amber-500" /> : <Folder className="size-4 shrink-0 text-amber-500" />}
            <span className="truncate">{name}</span>
            {id !== null && tree.byId.get(id)?.restricted && <Lock className="size-3.5 shrink-0 text-ink-muted" aria-label="Restricted" />}
          </button>
        </div>
        {expanded && kids.length > 0 && <ul>{kids.map((k) => row(k.id, k.name, depth + 1))}</ul>}
      </li>
    )
  }

  return (
    <Modal open={open} onClose={onClose} title={count === 1 ? 'Move 1 item' : `Move ${count} items`} description="Pick the folder to move to." size="md">
      <div className="flex flex-col gap-3">
        <ul className="max-h-[50vh] overflow-y-auto rounded-md border border-border p-1">{row(null, tree.root, 0)}</ul>
        {warning && <p className="rounded-md bg-warn-soft px-3 py-2 text-sm text-ink">{warning}</p>}
        {error && <p className="text-sm text-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            disabled={busy || target === startAt || !canMoveTo(target)}
            onClick={async () => {
              setBusy(true)
              const err = await onMove(target)
              setBusy(false)
              if (err) setError(err)
              else onClose()
            }}
          >
            {busy ? 'Moving…' : 'Move here'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

export type ConflictChoice = 'replace' | 'keep' | 'skip'

// A file being uploaded has the same name as one already in the folder.
export function ConflictDialog({
  name,
  where,
  more,
  onChoose,
}: {
  name: string | null
  where: string
  more: number
  onChoose: (choice: ConflictChoice, all: boolean) => void
}) {
  const [all, setAll] = useState(false)
  useEffect(() => {
    if (name) setAll(false)
  }, [name])
  return (
    <Modal open={!!name} onClose={() => onChoose('skip', all)} title="A file with this name is already here" size="md">
      <div className="flex flex-col gap-4">
        <p className="text-sm text-ink">
          <span className="font-medium">{name}</span> is already in {where}.
        </p>
        <div className="flex flex-col gap-2">
          <ChoiceButton title="Replace it" detail="Upload as a new version. The current one stays in its version history." onClick={() => onChoose('replace', all)} />
          <ChoiceButton title="Keep both" detail="Upload it with a number added to its name." onClick={() => onChoose('keep', all)} />
          <ChoiceButton title="Skip it" detail="Leave the one that's here and don't upload this one." onClick={() => onChoose('skip', all)} />
        </div>
        {more > 0 && (
          <label className="flex items-center gap-2 text-sm text-ink-muted">
            <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
            Do the same for the other {more === 1 ? 'file' : `${more} files`} with names already here
          </label>
        )}
      </div>
    </Modal>
  )
}

function ChoiceButton({ title, detail, onClick }: { title: string; detail: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="rounded-md border border-border px-3 py-2.5 text-left hover:border-accent hover:bg-accent-soft">
      <span className="block text-sm font-medium text-ink">{title}</span>
      <span className="block text-xs text-ink-muted">{detail}</span>
    </button>
  )
}
