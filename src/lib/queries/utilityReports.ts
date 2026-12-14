import { supabase } from '@/lib/supabase'
import type { Database } from '@/lib/database.types'
import { parseUtilitySheet, type ParsedReport } from '@/lib/utilityAccruals'

// The monthly utility report for Finance > Utility Accruals. poll-invoices-mailbox files
// each one from the invoice inbox by its subject (migration 0285); the app only reads them.

const BUCKET = 'utility-reports'

export type UtilityReport = Database['public']['Tables']['utility_reports']['Row']
export type ReadReport = { report: UtilityReport; parsed: ParsedReport | null; problem: string | null }

// The numbers are read from the file each time, so a fix to the reader reaches every report.
async function read(report: UtilityReport): Promise<ReadReport> {
  const fail = (problem: string): ReadReport => ({ report, parsed: null, problem })
  if (!report.file_path) return fail(report.problem ?? "The email came without a report file that can be read. Attach the Excel file as a copy, not a OneDrive link, and send it again.")
  if (report.content_type === 'application/pdf') return fail('This one is a PDF. Send the report as Excel so the numbers can be read.')
  try {
    const { data, error } = await supabase.storage.from(BUCKET).download(report.file_path)
    if (error || !data) return fail("The file couldn't be opened. Refresh to try again.")
    const XLSX = await import('xlsx')
    const book = XLSX.read(await data.arrayBuffer())
    for (const name of book.SheetNames) {
      const parsed = parseUtilitySheet(XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[name], { header: 1, raw: true, defval: '' }))
      if (parsed) return { report, parsed, problem: null }
    }
    return fail('No Utilities section (accounts 70085 to 70091) by location was found in this file.')
  } catch (e) {
    return fail(e instanceof Error ? e.message : "The file couldn't be read.")
  }
}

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

  // Newest first, as listed. A year of them is more history than the estimate uses.
  read(reports: UtilityReport[]): Promise<ReadReport[]> {
    return Promise.all(reports.slice(0, 12).map(read))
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
