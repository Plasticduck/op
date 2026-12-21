import { supabase } from '@/lib/supabase'
import type { Json } from '@/lib/database.types'
import { fileLibrary } from './fileLibrary'

// Documents (Operations, migration 0301): the company's shared files, one set of folders for
// every site. Everyone in the company can read them; Admins, managers and technicians change
// them (RLS). Nobody is emailed or texted about changes (Kevan, 2026-12-21).
export const documentLibrary = fileLibrary({ prefix: 'doc', bucket: 'documents' })

// Restricted folders (migration 0302). A folder is open to the whole company unless someone
// restricts it; then only the people on its list open it, and everything inside follows. The
// rules are the database's: what someone can't open never reaches the page.

// What the signed-in person can do in a folder they can open.
export type FolderAccess = { can_edit: boolean; can_manage: boolean }

export type FolderPerson = {
  user_id: string
  name: string
  // Only for someone who can change the list.
  email: string | null
  role: string
  role_category: string | null
  // Opens every folder, on the list or not (the super admin).
  always: boolean
  listed: boolean
  // Can open the restricted folders above this one, if there are any.
  reaches: boolean
  can_edit: boolean
  // False for employees, and for people who can only view a folder above.
  may_edit: boolean
}

export type FolderPeople = {
  folder_id: string
  name: string
  restricted: boolean
  // When the list last changed: sent back with a save, so two people don't undo each other.
  access_at: string
  can_manage: boolean
  // The nearest restricted folder above, which this one is inside.
  inside: { id: string; name: string } | null
  people: FolderPerson[]
}

export const documentSharing = {
  async access(): Promise<{ data: Map<string, FolderAccess>; error: string | null }> {
    const { data, error } = await supabase.rpc('doc_folder_access')
    return { data: new Map((data ?? []).map(({ id, ...a }) => [id, a])), error: error?.message ?? null }
  },

  async people(folderId: string): Promise<{ data: FolderPeople | null; error: string | null }> {
    const { data, error } = await supabase.rpc('doc_folder_people', { p_folder: folderId })
    return { data: (data as unknown as FolderPeople) ?? null, error: error?.message ?? null }
  },

  // Everyone (restricted false), or only the people given. Whoever saves stays on the list.
  async save(input: {
    folderId: string
    restricted: boolean
    people: { user_id: string; can_edit: boolean }[]
    seen: string
  }): Promise<string | null> {
    const { error } = await supabase.rpc('doc_folder_share', {
      p_folder: input.folderId,
      p_restricted: input.restricted,
      p_people: input.people as unknown as Json,
      p_seen: input.seen,
    })
    return error?.message ?? null
  },
}
