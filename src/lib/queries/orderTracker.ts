import { supabase } from '@/lib/supabase'
import type { Database } from '@/lib/database.types'

// Finance > Order Tracker (migration 0275): equipment orders with their payment
// schedule, shipping dates, files and activity log. Admins only (RLS). Reminders go
// out from the order-tracker-notify function.

type T = Database['public']['Tables']
export type OrderRow = T['equipment_orders']['Row']
export type OrderInsert = T['equipment_orders']['Insert']
export type OrderPatch = T['equipment_orders']['Update']
export type OrderPayment = T['equipment_order_payments']['Row']
export type OrderPaymentInsert = T['equipment_order_payments']['Insert']
export type OrderPaymentPatch = T['equipment_order_payments']['Update']
export type OrderFile = T['equipment_order_files']['Row']
export type OrderEvent = T['equipment_order_events']['Row']
export type OrderTrackerSettings = T['order_tracker_settings']['Row']

export type OrderItem = { description: string; model?: string; qty: number; unit_cost: number }
export type Order = Omit<OrderRow, 'items'> & {
  items: OrderItem[]
  payments: OrderPayment[]
  location: { name: string } | null
}

const BUCKET = 'equipment-orders'
const WITH = '*, payments:equipment_order_payments(*), location:locations(name)'

const safeName = (n: string) => n.replace(/[^A-Za-z0-9._-]+/g, '_').slice(-120) || 'file'

const asOrder = (r: unknown): Order => {
  const o = r as Order
  return {
    ...o,
    items: Array.isArray(o.items) ? o.items : [],
    payments: [...(o.payments ?? [])].sort((a, b) =>
      (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || a.created_at.localeCompare(b.created_at)),
  }
}

export const orderTracker = {
  list: async () => {
    const { data, error } = await supabase.from('equipment_orders').select(WITH).order('date_placed', { ascending: false }).order('number', { ascending: false })
    return { data: (data ?? []).map(asOrder), error }
  },
  get: async (id: string) => {
    const { data, error } = await supabase.from('equipment_orders').select(WITH).eq('id', id).maybeSingle()
    return { data: data ? asOrder(data) : null, error }
  },
  create: (row: OrderInsert) => supabase.from('equipment_orders').insert(row).select('id, number').single(),
  update: (id: string, patch: OrderPatch) => supabase.from('equipment_orders').update(patch).eq('id', id).select('id').single(),
  // Takes its files out of storage first; the rows go with the order.
  remove: async (id: string) => {
    const { data: files } = await supabase.from('equipment_order_files').select('path').eq('order_id', id)
    const paths = (files ?? []).map((f) => f.path)
    if (paths.length) await supabase.storage.from(BUCKET).remove(paths)
    return supabase.from('equipment_orders').delete().eq('id', id)
  },

  addPayment: (row: OrderPaymentInsert) => supabase.from('equipment_order_payments').insert(row).select('id').single(),
  updatePayment: (id: string, patch: OrderPaymentPatch) => supabase.from('equipment_order_payments').update(patch).eq('id', id).select('id').single(),
  removePayment: (id: string) => supabase.from('equipment_order_payments').delete().eq('id', id),

  files: (orderId: string) =>
    supabase.from('equipment_order_files').select('*').eq('order_id', orderId).order('created_at'),
  upload: async (accountId: string, orderId: string, file: File, kind: string) => {
    const path = `${accountId}/${orderId}/${crypto.randomUUID()}-${safeName(file.name)}`
    const up = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false })
    if (up.error) return { data: null, error: up.error }
    const row = await supabase.from('equipment_order_files').insert({
      account_id: accountId, order_id: orderId, path, kind, name: file.name.slice(0, 200), size: file.size, mime: file.type || null,
    }).select('*').single()
    if (row.error) await supabase.storage.from(BUCKET).remove([path])
    return row
  },
  removeFile: async (f: OrderFile) => {
    const res = await supabase.from('equipment_order_files').delete().eq('id', f.id)
    if (!res.error) await supabase.storage.from(BUCKET).remove([f.path])
    return res
  },
  fileUrl: async (path: string, download?: string): Promise<string | null> => {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrl(path, 600, download ? { download } : undefined)
    return data?.signedUrl ?? null
  },

  events: (orderId: string) =>
    supabase.from('equipment_order_events').select('*').eq('order_id', orderId).order('at', { ascending: false }),
  addNote: (accountId: string, orderId: string, text: string) =>
    supabase.from('equipment_order_events').insert({ account_id: accountId, order_id: orderId, kind: 'note', text }),

  settings: (accountId: string) =>
    supabase.from('order_tracker_settings').select('*').eq('account_id', accountId).maybeSingle(),
  saveSettings: (accountId: string, cfo_ids: string[], ap_ids: string[]) =>
    supabase.from('order_tracker_settings').upsert({ account_id: accountId, cfo_ids, ap_ids }).select('*').single(),

  // Emails the CFO, AP and the people on a newly logged order (not the person logging it).
  notifyNew: (orderId: string) =>
    supabase.functions.invoke('order-tracker-notify', { body: { action: 'new_order', order_id: orderId } }),
}
