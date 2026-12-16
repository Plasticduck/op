import { supabase } from '@/lib/supabase'
import type { Database } from '@/lib/database.types'

// Development (Operations - Admin, migration 0294): a shared file directory. Folders, files
// and every version of each file; the bytes are in the private `development` bucket at
// <account_id>/<file_id>/<object id>, so renaming and moving never touch storage. RLS keeps
// it to dev_reader(): the five people in features/development/access.ts.

type T = Database['public']['Tables']
type FolderRow = T['dev_folders']['Row']
type FileRow = T['dev_files']['Row']
type VersionRow = T['dev_file_versions']['Row']

export type DevFolder = FolderRow
export type DevFile = FileRow & { updated_by_name: string | null }
export type DevVersion = VersionRow & { created_by_name: string | null }
export type VersionSource = 'upload' | 'office' | 'restore'

const BUCKET = 'development'
const FILE_COLUMNS = '*, updater:users!dev_files_updated_by_fkey(name)'
const VERSION_COLUMNS = '*, creator:users!dev_file_versions_created_by_fkey(name)'

type FileWithUser = FileRow & { updater?: { name: string | null } | null }
type VersionWithUser = VersionRow & { creator?: { name: string | null } | null }

function toFile(r: FileWithUser): DevFile {
  const { updater, ...rest } = r
  return { ...rest, updated_by_name: updater?.name ?? null }
}

function toVersion(r: VersionWithUser): DevVersion {
  const { creator, ...rest } = r
  return { ...rest, created_by_name: creator?.name ?? null }
}

// Postgres and storage errors in words people can act on.
function says(err: { message?: string; code?: string } | null | undefined, name?: string): string | null {
  if (!err) return null
  if (err.code === '23505') return name ? `There's already something called "${name}" here.` : 'That name is already taken here.'
  if (err.code === '23514' && /inside itself/.test(err.message ?? '')) return "A folder can't go inside itself."
  if (/payload too large|exceeded the maximum allowed size|413/i.test(err.message ?? '')) return 'That file is larger than Operator accepts.'
  return err.message ?? 'Something went wrong.'
}

const now = () => new Date().toISOString()
const objectPath = (accountId: string, fileId: string) => `${accountId}/${fileId}/${crypto.randomUUID()}`

async function removeObjects(paths: string[]): Promise<string | null> {
  const unique = [...new Set(paths)]
  // Storage takes up to 1,000 a call; smaller batches keep each request short.
  for (let i = 0; i < unique.length; i += 100) {
    const { error } = await supabase.storage.from(BUCKET).remove(unique.slice(i, i + 100))
    if (error) return says(error)
  }
  return null
}

export const development = {
  // Every folder in the account, trashed ones too: the page works out paths, the tree and
  // what is hidden inside a trashed folder from this one list.
  async folders(): Promise<{ data: DevFolder[]; error: string | null }> {
    const { data, error } = await supabase.from('dev_folders').select('*').order('name')
    return { data: data ?? [], error: says(error) }
  },

  // The files directly in one folder (null = the top level), not counting trashed ones.
  async files(folderId: string | null): Promise<{ data: DevFile[]; error: string | null }> {
    let q = supabase.from('dev_files').select(FILE_COLUMNS).is('trashed_at', null)
    q = folderId ? q.eq('folder_id', folderId) : q.is('folder_id', null)
    const { data, error } = await q.order('name')
    return { data: ((data ?? []) as unknown as FileWithUser[]).map(toFile), error: says(error) }
  },

  // The most recently changed files anywhere. Files inside a trashed folder are dropped by
  // the page, which knows the folders.
  async recent(limit = 60): Promise<{ data: DevFile[]; error: string | null }> {
    const { data, error } = await supabase
      .from('dev_files')
      .select(FILE_COLUMNS)
      .is('trashed_at', null)
      .order('updated_at', { ascending: false })
      .limit(limit)
    return { data: ((data ?? []) as unknown as FileWithUser[]).map(toFile), error: says(error) }
  },

  async search(text: string, limit = 200): Promise<{ data: DevFile[]; error: string | null }> {
    const term = text.trim().replace(/[\\%_]/g, (c) => '\\' + c)
    const { data, error } = await supabase
      .from('dev_files')
      .select(FILE_COLUMNS)
      .is('trashed_at', null)
      .ilike('name', `%${term}%`)
      .order('updated_at', { ascending: false })
      .limit(limit)
    return { data: ((data ?? []) as unknown as FileWithUser[]).map(toFile), error: says(error) }
  },

  async trashedFiles(): Promise<{ data: DevFile[]; error: string | null }> {
    const { data, error } = await supabase
      .from('dev_files')
      .select(FILE_COLUMNS)
      .not('trashed_at', 'is', null)
      .order('trashed_at', { ascending: false })
    return { data: ((data ?? []) as unknown as FileWithUser[]).map(toFile), error: says(error) }
  },

  async file(id: string): Promise<{ data: DevFile | null; error: string | null }> {
    const { data, error } = await supabase.from('dev_files').select(FILE_COLUMNS).eq('id', id).maybeSingle()
    return { data: data ? toFile(data as unknown as FileWithUser) : null, error: says(error) }
  },

  async versions(fileId: string): Promise<{ data: DevVersion[]; error: string | null }> {
    const { data, error } = await supabase
      .from('dev_file_versions')
      .select(VERSION_COLUMNS)
      .eq('file_id', fileId)
      .order('version', { ascending: false })
    return { data: ((data ?? []) as unknown as VersionWithUser[]).map(toVersion), error: says(error) }
  },

  // ---------------------------------------------------------------- folders
  async createFolder(input: { accountId: string; parentId: string | null; name: string; userId: string }) {
    const { data, error } = await supabase
      .from('dev_folders')
      .insert({ account_id: input.accountId, parent_id: input.parentId, name: input.name.trim(), created_by: input.userId, updated_by: input.userId })
      .select()
      .single()
    return { data: data as DevFolder | null, error: says(error, input.name.trim()) }
  },

  async updateFolder(id: string, patch: { name?: string; parent_id?: string | null }, userId: string): Promise<string | null> {
    const { error } = await supabase
      .from('dev_folders')
      .update({ ...patch, ...(patch.name ? { name: patch.name.trim() } : {}), updated_by: userId, updated_at: now() })
      .eq('id', id)
    return says(error, patch.name?.trim())
  },

  async trashFolder(id: string, userId: string): Promise<string | null> {
    const { error } = await supabase.from('dev_folders').update({ trashed_at: now(), trashed_by: userId }).eq('id', id)
    return says(error)
  },

  async restoreFolder(id: string, patch?: { name?: string; parent_id?: string | null }): Promise<string | null> {
    const { error } = await supabase
      .from('dev_folders')
      .update({ trashed_at: null, trashed_by: null, ...(patch ?? {}) })
      .eq('id', id)
    return says(error, patch?.name)
  },

  // For good: every stored version under the folder, then the folder (its files and
  // subfolders go with it).
  async deleteFolderForever(id: string): Promise<string | null> {
    const { data, error } = await supabase.rpc('dev_folder_objects', { p_folder: id })
    if (error) return says(error)
    const gone = await removeObjects((data ?? []) as string[])
    if (gone) return gone
    const { error: delErr } = await supabase.from('dev_folders').delete().eq('id', id)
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
  }): Promise<{ data: DevFile | null; error: string | null }> {
    const id = crypto.randomUUID()
    const path = objectPath(input.accountId, id)
    const mime = input.blob.type || null
    const { error: upErr } = await supabase.storage
      .from(BUCKET)
      .upload(path, input.blob, { contentType: input.blob.type || 'application/octet-stream', upsert: false })
    if (upErr) return { data: null, error: says(upErr) }
    const { data, error } = await supabase
      .from('dev_files')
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
      .select(FILE_COLUMNS)
      .single()
    if (error || !data) {
      await removeObjects([path])
      return { data: null, error: says(error, input.name.trim()) }
    }
    const { error: vErr } = await supabase.from('dev_file_versions').insert({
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
  async addVersion(file: DevFile, blob: Blob, userId: string, source: VersionSource = 'upload'): Promise<string | null> {
    const path = objectPath(file.account_id, file.id)
    const mime = blob.type || file.mime
    const { error: upErr } = await supabase.storage
      .from(BUCKET)
      .upload(path, blob, { contentType: blob.type || file.mime || 'application/octet-stream', upsert: false })
    if (upErr) return says(upErr)
    const version = file.version + 1
    const { error: vErr } = await supabase.from('dev_file_versions').insert({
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
      .from('dev_files')
      .update({ version, storage_path: path, size: blob.size, mime, updated_by: userId, updated_at: now() })
      .eq('id', file.id)
    return says(error)
  },

  // An older version back as the newest. It points at the same stored copy.
  async restoreVersion(file: DevFile, v: DevVersion, userId: string): Promise<string | null> {
    const version = file.version + 1
    const { error: vErr } = await supabase.from('dev_file_versions').insert({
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
      .from('dev_files')
      .update({ version, storage_path: v.storage_path, size: v.size, mime: v.mime, updated_by: userId, updated_at: now() })
      .eq('id', file.id)
    return says(error)
  },

  async updateFile(id: string, patch: { name?: string; folder_id?: string | null }, userId: string): Promise<string | null> {
    const { error } = await supabase
      .from('dev_files')
      .update({ ...patch, ...(patch.name ? { name: patch.name.trim() } : {}), updated_by: userId, updated_at: now() })
      .eq('id', id)
    return says(error, patch.name?.trim())
  },

  async trashFile(id: string, userId: string): Promise<string | null> {
    const { error } = await supabase.from('dev_files').update({ trashed_at: now(), trashed_by: userId }).eq('id', id)
    return says(error)
  },

  async restoreFile(id: string, patch?: { name?: string; folder_id?: string | null }): Promise<string | null> {
    const { error } = await supabase
      .from('dev_files')
      .update({ trashed_at: null, trashed_by: null, ...(patch ?? {}) })
      .eq('id', id)
    return says(error, patch?.name)
  },

  async deleteFileForever(id: string): Promise<string | null> {
    const { data, error } = await supabase.from('dev_file_versions').select('storage_path').eq('file_id', id)
    if (error) return says(error)
    const gone = await removeObjects((data ?? []).map((v) => v.storage_path))
    if (gone) return gone
    const { error: delErr } = await supabase.from('dev_files').delete().eq('id', id)
    return says(delErr)
  },

  // Emails and texts about files just added (dev-upload-alert, which sends each file once).
  // One call per upload, so a dropped folder is one alert.
  announce: (fileIds: string[]) => supabase.functions.invoke('dev-upload-alert', { body: { file_ids: fileIds } }),

  // The same for things moved to the trash. The function waits out the page's Undo and
  // only announces what is still deleted then.
  announceDeleted: (fileIds: string[], folderIds: string[]) =>
    supabase.functions.invoke('dev-upload-alert', { body: { event: 'deleted', file_ids: fileIds, folder_ids: folderIds } }),

  // ---------------------------------------------------------------- bytes
  // A short-lived link to the stored copy. `download` makes the browser save it under that
  // name instead of showing it.
  async link(path: string, opts?: { download?: string; seconds?: number }): Promise<string | null> {
    const { data } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(path, opts?.seconds ?? 3600, opts?.download ? { download: opts.download } : undefined)
    return data?.signedUrl ?? null
  },

  async blob(path: string): Promise<Blob | null> {
    const { data } = await supabase.storage.from(BUCKET).download(path)
    return data ?? null
  },
}
