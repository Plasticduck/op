import { createContext, useContext } from 'react'
import type { FileLibrary } from '@/lib/queries/fileLibrary'
import type { documentSharing } from '@/lib/queries/documentLibrary'

// Which file directory the page is showing, for the lists, viewers and dialogs inside it.
export type Library = {
  // Names the page's channel and saved settings, and the tables it listens to.
  key: 'development' | 'documents'
  tables: { folders: string; files: string }
  api: FileLibrary
  // Where the page is, for links to its folders.
  path: string
  title: string
  subtitle: string
  // False for people who can look and download but not change anything.
  canEdit: boolean
  // Folders that only some people can open, and changing who. Left out where everyone who can
  // open the page can open every folder.
  sharing?: typeof documentSharing
  // Tells people about files added or deleted. Left out where nobody is told.
  alerts?: {
    added: (fileIds: string[]) => Promise<{ error: unknown }>
    deleted: (fileIds: string[], folderIds: string[]) => Promise<{ error: unknown }>
  }
}

const LibraryContext = createContext<Library | null>(null)
export const LibraryProvider = LibraryContext.Provider

export function useLibrary(): Library {
  const lib = useContext(LibraryContext)
  if (!lib) throw new Error('useLibrary needs a FileLibrary page around it')
  return lib
}
