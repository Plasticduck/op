// Files picked or dropped onto Development, each with the folders it sat in (relative to
// what was picked), so dropping a whole folder recreates it here.
export type Picked = { file: File; dirs: string[] }

// The file picker: a folder pick gives each file a webkitRelativePath ("Plans/2027/a.pdf").
export function fromInput(list: FileList | null): Picked[] {
  return Array.from(list ?? []).map((file) => {
    const parts = (file.webkitRelativePath || '').split('/').filter(Boolean)
    return { file, dirs: parts.slice(0, -1) }
  })
}

// A drop: files and folders, read through the entries API so folders come with their
// contents. Reading has to start before the event returns, so the entries are taken first.
export async function fromDrop(dt: DataTransfer): Promise<Picked[]> {
  const entries: FileSystemEntry[] = []
  const loose: File[] = []
  for (const item of Array.from(dt.items ?? [])) {
    if (item.kind !== 'file') continue
    const entry = item.webkitGetAsEntry?.()
    if (entry) entries.push(entry)
    else {
      const f = item.getAsFile()
      if (f) loose.push(f)
    }
  }
  if (entries.length === 0 && loose.length === 0) return Array.from(dt.files ?? []).map((file) => ({ file, dirs: [] }))
  const out: Picked[] = loose.map((file) => ({ file, dirs: [] }))
  for (const entry of entries) await walk(entry, [], out)
  return out
}

async function walk(entry: FileSystemEntry, dirs: string[], out: Picked[]): Promise<void> {
  if (entry.isFile) {
    const file = await new Promise<File | null>((resolve) => (entry as FileSystemFileEntry).file(resolve, () => resolve(null)))
    if (file && !skip(file.name)) out.push({ file, dirs })
    return
  }
  if (!entry.isDirectory) return
  const reader = (entry as FileSystemDirectoryEntry).createReader()
  const here = [...dirs, entry.name]
  // readEntries hands them over in batches (100 at a time in Chrome) until an empty one.
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve) => reader.readEntries(resolve, () => resolve([])))
    if (batch.length === 0) break
    for (const child of batch) await walk(child, here, out)
  }
}

// System clutter that comes along with a dragged folder.
function skip(name: string): boolean {
  return name === '.DS_Store' || name === 'Thumbs.db' || name === 'desktop.ini' || name.startsWith('~$')
}
