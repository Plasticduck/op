import { useMemo } from 'react'
import { useAuth } from '@/lib/auth'
import { documentLibrary } from '@/lib/queries/documentLibrary'
import { FileLibrary } from '@/features/filelibrary/FileLibrary'
import type { Library } from '@/features/filelibrary/library'

// Operations > Documents: the company's shared files, one set of folders for every site. It
// works like Development (Kevan, 2026-12-21), without the emails and texts. Employees look and
// download; everyone else can change it, as RLS has it (migration 0301).
export default function DocumentsPage() {
  const { profile } = useAuth()
  const canEdit = !!profile && profile.role !== 'employee'
  const library = useMemo<Library>(
    () => ({
      key: 'documents',
      tables: { folders: 'doc_folders', files: 'doc_files' },
      api: documentLibrary,
      title: 'Documents',
      subtitle: 'SOPs, safety data sheets, policies and forms. Click any file to see it here, no download needed.',
      canEdit,
    }),
    [canEdit],
  )
  return <FileLibrary library={library} />
}
