import { supabase } from '@/lib/supabase'

// The Vendor Approval Guide in Finance > Accounting Processes & Procedures: who approves each
// vendor's invoices (migration 0288). Anyone with the page reads it; the super admin, and
// Admins with the page, change it.

// `for` is what these people approve ("Safety"), empty when it's everything.
export type ApproverGroup = { for: string; names: string[] }
export type VendorDraft = { vendor: string; approvers: ApproverGroup[]; notes: string }
export type VendorApproval = VendorDraft & { id: string; updatedAt: string; updatedBy: string | null }
export type Regional = { id: string; region: string; name: string }

type DbError = { code?: string; message: string }

function saveError(error: DbError, duplicate: string): Error {
  if (error.code === '23505') return new Error(duplicate)
  if (error.code === '42501') return new Error("You don't have permission to change this list.")
  return new Error(error.message || "That couldn't be saved. Try again.")
}

// A change that touches no row isn't an error to the database, but it wasn't saved either.
const GONE = "That wasn't saved. It may have been removed by someone else. Refresh to see the current list."

export const vendorApprovals = {
  async list(): Promise<VendorApproval[]> {
    const { data, error } = await supabase
      .from('accounting_vendor_approvals')
      .select('id, vendor, approvers, notes, updated_at, editor:users(name)')
    if (error) throw new Error(error.message)
    return (data ?? [])
      .map((r) => ({
        id: r.id,
        vendor: r.vendor,
        approvers: r.approvers as unknown as ApproverGroup[],
        notes: r.notes,
        updatedAt: r.updated_at,
        updatedBy: r.editor?.name ?? null,
      }))
      .sort((a, b) => a.vendor.localeCompare(b.vendor, 'en', { sensitivity: 'base' }))
  },

  async save(id: string | null, draft: VendorDraft): Promise<void> {
    const row = { vendor: draft.vendor.trim(), approvers: draft.approvers, notes: draft.notes.trim() }
    const table = supabase.from('accounting_vendor_approvals')
    const { data, error } = await (id ? table.update(row).eq('id', id) : table.insert(row)).select('id')
    if (error) throw saveError(error, `${row.vendor} is already on the list.`)
    if (!data?.length) throw new Error(GONE)
  },

  async remove(id: string): Promise<void> {
    const { data, error } = await supabase.from('accounting_vendor_approvals').delete().eq('id', id).select('id')
    if (error) throw saveError(error, '')
    if (!data?.length) throw new Error(GONE)
  },

  async regionals(): Promise<Regional[]> {
    const { data, error } = await supabase.from('accounting_regionals').select('id, region, name').order('region')
    if (error) throw new Error(error.message)
    return data ?? []
  },

  // Every row has its id before it's saved, so saving again after a dropped connection
  // changes the same rows instead of adding them twice.
  async saveRegionals(before: Regional[], after: Regional[]): Promise<void> {
    const removed = before.filter((b) => !after.some((a) => a.id === b.id)).map((b) => b.id)
    const changed = after.filter((a) => {
      const was = before.find((b) => b.id === a.id)
      return !was || was.region !== a.region || was.name !== a.name
    })
    const table = () => supabase.from('accounting_regionals')
    // Removals first, so a region's name is free to be used again.
    if (removed.length) {
      const { error } = await table().delete().in('id', removed)
      if (error) throw saveError(error, '')
    }
    if (changed.length) {
      const { error } = await table().upsert(changed)
      if (error) throw saveError(error, 'A region can only be listed once.')
    }
  },
}
