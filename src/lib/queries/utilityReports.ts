import { supabase } from '@/lib/supabase'
import type { Database } from '@/lib/database.types'

// The monthly utility report for Finance > Utility Accruals. poll-invoices-mailbox files
// each one from the invoice inbox by its subject (migration 0285); the app only reads them.

const BUCKET = 'utility-reports'

export type UtilityReport = Database['public']['Tables']['utility_reports']['Row']

export const utilityReports = {
  async list(): Promise<UtilityReport[]> {
    const { data, error } = await supabase
      .from('utility_reports')
      .select('*')
      .order('received_at', { ascending: false })
      .limit(200)
    if (error) throw new Error(error.message)
    return data ?? []
  },

  // A link that works for ten minutes; `download` saves the file under its own name.
  async fileUrl(report: UtilityReport, download: boolean): Promise<string> {
    if (!report.file_path) throw new Error('This email had no report file.')
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(report.file_path, 600, download ? { download: report.file_name } : undefined)
    if (error || !data) throw new Error('Could not open the file.')
    return data.signedUrl
  },
}
