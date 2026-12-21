import { supabase } from '@/lib/supabase'
import type { Database } from '@/lib/database.types'

// A shared file directory: folders inside folders, files, every version of each file, and a
// trash bin. Two pages run on it, each with its own tables, storage and access rules, so
// neither can reach the other's files:
//   Development (lib/queries/development.ts, migration 0294): five people.
//   Documents (lib/queries/documentLibrary.ts, migration 0301): everyone in the company.
// The bytes are at <account_id>/<file_id>/<object id>, so renaming and moving never touch
// storage. The page is features/filelibrary/FileLibrary.tsx.

type T = Database['public']['Tables']
type FolderRow = T['doc_folders']['Row']
type FileRow = T['doc_files']['Row']
type VersionRow = T['doc_file_versions']['Row']

export type LibFolder = FolderRow
export type LibFile = FileRow & { updated_by_name: string | null }
export type LibVersion = VersionRow & { created_by_name: string | null }
export type VersionSource = 'upload' | 'office' | 'restore'

type Source = {
  // dev: dev_folders, dev_files, dev_file_versions and dev_folder_objects(). doc: the same for
  // Documents. The two sets have the same columns (Development's also note its alerts).
  prefix: 'dev' | 'doc'
  bucket: string
}

export type FileLibrary = ReturnType<typeof fileLibrary>

type FileWithUser = FileRow & { updater?: { name: string | null } | null }
type VersionWithUser = VersionRow & { creator?: { name: string | null } | null }

function toFile(r: FileWithUser): LibFile {
  const { updater, ...rest } = r
  return { ...rest, updated_by_name: updater?.name ?? null }
}

function toVersion(r: VersionWithUser): LibVersion {
  const { creator, ...rest } = r
  return { ...rest, created_by_name: creator?.name ?? null }
}

// Postgres and storage errors in words people can act on.
function says(err: { message?: string; code?: string } | null | undefined, name?: string): string | null {
  if (!err) return null
  if (err.code === '23505') return name ? `There's already something called "${name}" here.` : 'That name is already taken here.'
  if (err.code === '23514' && /inside itself/.test(err.message ?? '')) return "A folder can't go inside itself."
  if (/payload too large|exceeded the maximum allowed size|413/i.test(err.message ?? '')) return 'That file is larger than Operator accepts.'
  if (/row-level security/i.test(err.message ?? '')) return "You don't have permission to change that."
  return err.message ?? 'Something went wrong.'
}

const now = () => new Date().toISOString()
const objectPath = (accountId: string, fileId: string) => `${accountId}/${fileId}/${crypto.randomUUID()}`

export function fileLibrary({ prefix, bucket }: Source) {
  // The types are Documents' tables; Development's have the same columns.
  const foldersTable = `${prefix}_folders` as 'doc_folders'
  const filesTable = `${prefix}_files` as 'doc_files'
  const versionsTable = `${prefix}_file_versions` as 'doc_file_versions'
  const folderObjects = `${prefix}_folder_objects` as 'doc_folder_objects'
  const fileColumns = `*, updater:users!${prefix}_files_updated_by_fkey(name)`
  const versionColumns = `*, creator:users!${prefix}_file_versions_created_by_fkey(name)`
  const store = () => supabase.storage.from(bucket)

  async function removeObjects(paths: string[]): Promise<string | null> {
    const unique = [...new Set(paths)]
    // Storage takes up to 1,000 a call; smaller batches keep each request short.
    for (let i = 0; i < unique.length; i += 100) {
      const { error } = await store().remove(unique.slice(i, i + 100))
      if (error) return says(error)
    }
    return null
  }

  return {
    // Every folder in the account, trashed ones too: the page works out paths, the tree and
    // what is hidden inside a trashed folder from this one list.
    async folders(): Promise<{ data: LibFolder[]; error: string | null }> {
      const { data, error } = await supabase.from(foldersTable).select('*').order('name')
      return { data: data ?? [], error: says(error) }
    },

    // The files directly in one folder (null = the top level), not counting trashed ones.
    async files(folderId: string | null): Promise<{ data: LibFile[]; error: string | null }> {
      let q = supabase.from(filesTable).select(fileColumns).is('trashed_at', null)
      q = folderId ? q.eq('folder_id', folderId) : q.is('folder_id', null)
      const { data, error } = await q.order('name')
      return { data: ((data ?? []) as unknown as FileWithUser[]).map(toFile), error: says(error) }
    },

    // The most recently changed files anywhere. Files inside a trashed folder are dropped by
    // the page, which knows the folders.
    async recent(limit = 60): Promise<{ data: LibFile[]; error: string | null }> {
      const { data, error } = await supabase
        .from(filesTable)
        .select(fileColumns)
        .is('trashed_at', null)
        .order('updated_at', { ascending: false })
        .limit(limit)
      return { data: ((data ?? []) as unknown as FileWithUser[]).map(toFile), error: says(error) }
    },

    async search(text: string, limit = 200): Promise<{ data: LibFile[]; error: string | null }> {
      const term = text.trim().replace(/[\\%_]/g, (c) => '\\' + c)
      const { data, error } = await supabase
        .from(filesTable)
        .select(fileColumns)
        .is('trashed_at', null)
        .ilike('name', `%${term}%`)
        .order('updated_at', { ascending: false })
        .limit(limit)
      return { data: ((data ?? []) as unknown as FileWithUser[]).map(toFile), error: says(error) }
    },

    async trashedFiles(): Promise<{ data: LibFile[]; error: string | null }> {
      const { data, error } = await supabase
        .from(filesTable)
        .select(fileColumns)
        .not('trashed_at', 'is', null)
        .order('trashed_at', { ascending: false })
      return { data: ((data ?? []) as unknown as FileWithUser[]).map(toFile), error: says(error) }
    },

    async file(id: string): Promise<{ data: LibFile | null; error: string | null }> {
      const { data, error } = await supabase.from(filesTable).select(fileColumns).eq('id', id).maybeSingle()
      return { data: data ? toFile(data as unknown as FileWithUser) : null, error: says(error) }
    },

    async versions(fileId: string): Promise<{ data: LibVersion[]; error: string | null }> {
      const { data, error } = await supabase
        .from(versionsTable)
        .select(versionColumns)
        .eq('file_id', fileId)
        .order('version', { ascending: false })
      return { data: ((data ?? []) as unknown as VersionWithUser[]).map(toVersion), error: says(error) }
    },

    // ---------------------------------------------------------------- folders
    async createFolder(input: { accountId: string; parentId: string | null; name: string; userId: string }) {
      const { data, error } = await supabase
        .from(foldersTable)
        .insert({ account_id: input.accountId, parent_id: input.parentId, name: input.name.trim(), created_by: input.userId, updated_by: input.userId })
        .select()
        .single()
      return { data: data as LibFolder | null, error: says(error, input.name.trim()) }
    },

    async updateFolder(id: string, patch: { name?: string; parent_id?: string | null }, userId: string): Promise<string | null> {
      const { error } = await supabase
        .from(foldersTable)
        .update({ ...patch, ...(patch.name ? { name: patch.name.trim() } : {}), updated_by: userId, updated_at: now() })
        .eq('id', id)
      return says(error, patch.name?.trim())
    },

    async trashFolder(id: string, userId: string): Promise<string | null> {
      const { error } = await supabase.from(foldersTable).update({ trashed_at: now(), trashed_by: userId }).eq('id', id)
      return says(error)
    },

    async restoreFolder(id: string, patch?: { name?: string; parent_id?: string | null }): Promise<string | null> {
      const { error } = await supabase
        .from(foldersTable)
        .update({ trashed_at: null, trashed_by: null, ...(patch ?? {}) })
        .eq('id', id)
      return says(error, patch?.name)
    },

    // For good: every stored version under the folder, then the folder (its files and
    // subfolders go with it).
    async deleteFolderForever(id: string): Promise<string | null> {
      const { data, error } = await supabase.rpc(folderObjects, { p_folder: id })
      if (error) return says(error)
      const gone = await removeObjects((data ?? []) as string[])
      if (gone) return gone
      const { error: delErr } = await supabase.from(foldersTable).delete().eq('id', id)
      return says(delErr)
    },

    // ---------------------------------------------------------------- files
    // A new file: its bytes, then its row and first version. The bytes are removed again if
    // the row can't be written (a name taken a moment ago, say).
    async upload(input: {
      accountId: string
      folderId: string | null
      name: string
      blob: Blob
      userId: string
    }): Promise<{ data: LibFile | null; error: string | null }> {
      const id = crypto.randomUUID()
      const path = objectPath(input.accountId, id)
      const mime = input.blob.type || null
      const { error: upErr } = await store()
        .upload(path, input.blob, { contentType: input.blob.type || 'application/octet-stream', upsert: false })
      if (upErr) return { data: null, error: says(upErr) }
      const { data, error } = await supabase
        .from(filesTable)
        .insert({
          id,
          account_id: input.accountId,
          folder_id: input.folderId,
          name: input.name.trim(),
          storage_path: path,
          size: input.blob.size,
          mime,
          created_by: input.userId,
          updated_by: input.userId,
        })
        .select(fileColumns)
        .single()
      if (error || !data) {
        await removeObjects([path])
        return { data: null, error: says(error, input.name.trim()) }
      }
      const { error: vErr } = await supabase.from(versionsTable).insert({
        account_id: input.accountId,
        file_id: id,
        version: 1,
        storage_path: path,
        size: input.blob.size,
        mime,
        source: 'upload',
        created_by: input.userId,
      })
      if (vErr) return { data: toFile(data as unknown as FileWithUser), error: says(vErr) }
      return { data: toFile(data as unknown as FileWithUser), error: null }
    },

    // A newer copy of a file that's already here: the old one stays in its version history.
    async addVersion(file: LibFile, blob: Blob, userId: string, source: VersionSource = 'upload'): Promise<string | null> {
      const path = objectPath(file.account_id, file.id)
      const mime = blob.type || file.mime
      const { error: upErr } = await store()
        .upload(path, blob, { contentType: blob.type || file.mime || 'application/octet-stream', upsert: false })
      if (upErr) return says(upErr)
      const version = file.version + 1
      const { error: vErr } = await supabase.from(versionsTable).insert({
        account_id: file.account_id,
        file_id: file.id,
        version,
        storage_path: path,
        size: blob.size,
        mime,
        source,
        created_by: userId,
      })
      if (vErr) {
        await removeObjects([path])
        return vErr.code === '23505' ? 'Someone saved a newer version a moment ago. Try again.' : says(vErr)
      }
      const { error } = await supabase
        .from(filesTable)
        .update({ version, storage_path: path, size: blob.size, mime, updated_by: userId, updated_at: now() })
        .eq('id', file.id)
      return says(error)
    },

    // An older version back as the newest. It points at the same stored copy.
    async restoreVersion(file: LibFile, v: LibVersion, userId: string): Promise<string | null> {
      const version = file.version + 1
      const { error: vErr } = await supabase.from(versionsTable).insert({
        account_id: file.account_id,
        file_id: file.id,
        version,
        storage_path: v.storage_path,
        size: v.size,
        mime: v.mime,
        source: 'restore',
        created_by: userId,
      })
      if (vErr) return vErr.code === '23505' ? 'Someone saved a newer version a moment ago. Try again.' : says(vErr)
      const { error } = await supabase
        .from(filesTable)
        .update({ version, storage_path: v.storage_path, size: v.size, mime: v.mime, updated_by: userId, updated_at: now() })
        .eq('id', file.id)
      return says(error)
    },

    async updateFile(id: string, patch: { name?: string; folder_id?: string | null }, userId: string): Promise<string | null> {
      const { error } = await supabase
        .from(filesTable)
        .update({ ...patch, ...(patch.name ? { name: patch.name.trim() } : {}), updated_by: userId, updated_at: now() })
        .eq('id', id)
      return says(error, patch.name?.trim())
    },

    async trashFile(id: string, userId: string): Promise<string | null> {
      const { error } = await supabase.from(filesTable).update({ trashed_at: now(), trashed_by: userId }).eq('id', id)
      return says(error)
    },

    async restoreFile(id: string, patch?: { name?: string; folder_id?: string | null }): Promise<string | null> {
      const { error } = await supabase
        .from(filesTable)
        .update({ trashed_at: null, trashed_by: null, ...(patch ?? {}) })
        .eq('id', id)
      return says(error, patch?.name)
    },

    async deleteFileForever(id: string): Promise<string | null> {
      const { data, error } = await supabase.from(versionsTable).select('storage_path').eq('file_id', id)
      if (error) return says(error)
      const gone = await removeObjects((data ?? []).map((v) => v.storage_path))
      if (gone) return gone
      const { error: delErr } = await supabase.from(filesTable).delete().eq('id', id)
      return says(delErr)
    },

    // ---------------------------------------------------------------- bytes
    // A short-lived link to the stored copy. `download` makes the browser save it under that
    // name instead of showing it.
    async link(path: string, opts?: { download?: string; seconds?: number }): Promise<string | null> {
      const { data } = await store()
        .createSignedUrl(path, opts?.seconds ?? 3600, opts?.download ? { download: opts.download } : undefined)
      return data?.signedUrl ?? null
    },

    async blob(path: string): Promise<Blob | null> {
      const { data } = await store().download(path)
      return data ?? null
    },
  }
}
