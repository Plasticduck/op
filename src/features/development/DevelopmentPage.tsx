import { development } from '@/lib/queries/development'
import { FileLibrary } from '@/features/filelibrary/FileLibrary'
import type { Library } from '@/features/filelibrary/library'

// Operations - Admin > Development: the shared directory for the people in access.ts. Everyone
// who can open it can change it, and uploads and deletions are announced (dev-upload-alert).
const LIBRARY: Library = {
  key: 'development',
  tables: { folders: 'dev_folders', files: 'dev_files' },
  api: development,
  path: '/app/development',
  title: 'Development',
  subtitle: 'Shared files for the team. Click any file to see it here, no download needed.',
  canEdit: true,
  alerts: { added: development.announce, deleted: development.announceDeleted },
}

export default function DevelopmentPage() {
  return <FileLibrary library={LIBRARY} />
}
