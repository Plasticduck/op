import { supabase } from '@/lib/supabase'
import { fileLibrary } from './fileLibrary'

// Development (Operations - Admin, migration 0294): a shared file directory, the bytes in the
// private `development` bucket. RLS keeps it to dev_reader(): the five people in
// features/development/access.ts.
export const development = {
  ...fileLibrary({ prefix: 'dev', bucket: 'development' }),

  // Emails and texts about files just added (dev-upload-alert, which sends each file once).
  // One call per upload, so a dropped folder is one alert.
  announce: (fileIds: string[]) => supabase.functions.invoke('dev-upload-alert', { body: { file_ids: fileIds } }),

  // The same for things moved to the trash. The function waits out the page's Undo and
  // only announces what is still deleted then.
  announceDeleted: (fileIds: string[], folderIds: string[]) =>
    supabase.functions.invoke('dev-upload-alert', { body: { event: 'deleted', file_ids: fileIds, folder_ids: folderIds } }),
}
