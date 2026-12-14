import { supabase } from '@/lib/supabase'
import type { Database } from '@/lib/database.types'

// Finance > Accounting Processes & Procedures. The contents live in the database and not in
// the code (migration 0287): they name bank accounts, rents and vendors.

export type ProcessArea = 'payable' | 'receivable'

export type ProcessStep = { text: string; points?: string[]; image?: string }

// A process page, top to bottom. Text may carry **bold**. `image` is an image's key.
export type ProcessBlock =
  | { type: 'heading'; text: string; badge?: string }
  | { type: 'text'; text: string }
  | { type: 'steps'; items: ProcessStep[] }
  | { type: 'list'; items: string[] }
  | { type: 'note'; tone: 'info' | 'warn'; text: string }
  // `search` is the placeholder of a search box over the rows, for the long tables.
  | { type: 'table'; columns: string[]; rows: string[][]; search?: string }
  // The Vendor Approval Guide's lists, which are edited on the page (queries/vendorApprovals.ts).
  | { type: 'vendor-approvals' }

type Row = Database['public']['Tables']['accounting_processes']['Row']
export type ProcessSummary = Pick<Row, 'id' | 'slug' | 'title' | 'summary'> & { area: ProcessArea }
export type ProcessImage = Pick<
  Database['public']['Tables']['accounting_process_images']['Row'],
  'key' | 'alt' | 'mime' | 'width' | 'height' | 'data'
>
export type Process = ProcessSummary & { body: ProcessBlock[]; images: Map<string, ProcessImage> }

export const accountingProcesses = {
  async list(): Promise<ProcessSummary[]> {
    const { data, error } = await supabase
      .from('accounting_processes')
      .select('id, area, slug, title, summary')
      .order('sort')
    if (error) throw new Error(error.message)
    return (data ?? []) as ProcessSummary[]
  },

  async get(slug: string): Promise<Process | null> {
    const { data, error } = await supabase
      .from('accounting_processes')
      .select('id, area, slug, title, summary, body, accounting_process_images(key, alt, mime, width, height, data)')
      .eq('slug', slug)
      .maybeSingle()
    if (error) throw new Error(error.message)
    if (!data) return null
    const { accounting_process_images: images, body, ...rest } = data
    return {
      ...rest,
      area: rest.area as ProcessArea,
      body: body as unknown as ProcessBlock[],
      images: new Map(images.map((i) => [i.key, i])),
    }
  },
}
