import { supabase } from '@/lib/supabase'
import type { Database } from '@/lib/database.types'
import type { Alert } from '@/features/it/subscriptions/schedule'

// IT > Subscriptions (migration 0291): the services IT pays for on a schedule, their
// categories, files, activity log and alert settings. The super admin and anyone granted
// /app/subscriptions (RLS). Emails go out from the subs-alerts function; subs-extract reads
// a receipt; subs-gmail-scan finds subscriptions in one person's Gmail.

type T = Database['public']['Tables']
export type ServiceRow = T['subs_services']['Row']
export type ServiceInsert = T['subs_services']['Insert']
export type ServicePatch = T['subs_services']['Update']
export type Category = T['subs_categories']['Row']
export type CategoryInsert = T['subs_categories']['Insert']
export type SubsFile = T['subs_files']['Row']
export type SubsEvent = T['subs_events']['Row']
export type SubsSend = T['subs_alert_sends']['Row']
export type SubsSettingsRow = T['subs_settings']['Row']
export type ScanRun = T['subs_scan_runs']['Row']
export type FoundRow = T['subs_found']['Row']

// A site a subscription can cover; HQ is the account's hidden Corporate location (0293).
export type Site = Database['public']['Functions']['subs_sites']['Returns'][number]

// A plan line beyond the first (the first is plan / quantity / unit_label), migration 0299.
export type PlanLine = { plan: string; quantity: number | null; unit_label: string }

export type Service = Omit<ServiceRow, 'alerts' | 'cost' | 'extra_lines'> & { alerts: Alert[]; cost: number | null; extra_lines: PlanLine[] }

export type DefaultAlert = { anchor: Alert['anchor']; days_before: number }
export type SubsSettings = Omit<SubsSettingsRow, 'default_alerts'> & { default_alerts: DefaultAlert[] }

// What subs-extract and subs-gmail-scan work out from a receipt or email (_shared/subs_extract.ts).
export type Extracted = {
  is_subscription: boolean
  vendor: string
  service_name: string
  category: string
  plan: string
  cost: number | null
  billing_cycle: 'monthly' | 'quarterly' | 'semiannual' | 'annual' | 'biennial' | 'triennial' | 'one_time' | 'usage' | 'unknown'
  quantity: number | null
  unit_label: string
  start_date: string
  end_date: string
  renewal_date: string
  renewal_inferred: boolean
  trial_end_date: string
  last_charge_date: string
  auto_renew: 'yes' | 'no' | 'unknown'
  cancel_notice_days: number | null
  account_number: string
  contract_number: string
  payment_method: string
  vendor_website: string
  vendor_domain: string
  login_url: string
  support_email: string
  support_phone: string
  summary: string
  confidence: 'high' | 'medium' | 'low'
  evidence: string
}
export type Found = Omit<FoundRow, 'data'> & { data: Extracted }

const BUCKET = 'subscription-files'
const safeName = (n: string) => n.replace(/[^A-Za-z0-9._-]+/g, '_').slice(-120) || 'file'

const asService = (r: ServiceRow): Service => ({
  ...r,
  cost: r.cost == null ? null : Number(r.cost),
  alerts: Array.isArray(r.alerts) ? (r.alerts as unknown as Alert[]) : [],
  extra_lines: Array.isArray(r.extra_lines) ? (r.extra_lines as unknown as PlanLine[]) : [],
})

export const subscriptions = {
  list: async () => {
    const { data, error } = await supabase.from('subs_services').select('*').order('name')
    return { data: (data ?? []).map(asService), error }
  },
  get: async (id: string) => {
    const { data, error } = await supabase.from('subs_services').select('*').eq('id', id).maybeSingle()
    return { data: data ? asService(data) : null, error }
  },
  create: (row: ServiceInsert) => supabase.from('subs_services').insert(row).select('id').single(),
  update: (id: string, patch: ServicePatch) => supabase.from('subs_services').update(patch).eq('id', id).select('id').single(),
  // Takes its files out of storage first; the rows go with the subscription.
  remove: async (id: string) => {
    const { data: files } = await supabase.from('subs_files').select('path').eq('service_id', id)
    const paths = (files ?? []).map((f) => f.path)
    if (paths.length) await supabase.storage.from(BUCKET).remove(paths)
    return supabase.from('subs_services').delete().eq('id', id)
  },

  // Every active site and HQ, for anyone with the page (managers too, who otherwise see only theirs).
  sites: () => supabase.rpc('subs_sites'),

  categories: () => supabase.from('subs_categories').select('*').order('sort').order('name'),
  addCategory: (row: CategoryInsert) => supabase.from('subs_categories').insert(row).select('*').single(),
  updateCategory: (id: string, patch: T['subs_categories']['Update']) =>
    supabase.from('subs_categories').update(patch).eq('id', id).select('*').single(),
  removeCategory: (id: string) => supabase.from('subs_categories').delete().eq('id', id),

  files: (serviceId: string) => supabase.from('subs_files').select('*').eq('service_id', serviceId).order('created_at'),
  upload: async (accountId: string, serviceId: string, file: File, kind: string) => {
    const path = `${accountId}/${serviceId}/${crypto.randomUUID()}-${safeName(file.name)}`
    const up = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false })
    if (up.error) return { data: null, error: up.error }
    const row = await supabase.from('subs_files').insert({
      account_id: accountId, service_id: serviceId, path, kind, name: file.name.slice(0, 200), size: file.size, mime: file.type || null,
    }).select('*').single()
    if (row.error) await supabase.storage.from(BUCKET).remove([path])
    return row
  },
  removeFile: async (f: SubsFile) => {
    const res = await supabase.from('subs_files').delete().eq('id', f.id)
    if (!res.error) await supabase.storage.from(BUCKET).remove([f.path])
    return res
  },
  fileUrl: async (path: string, download?: string): Promise<string | null> => {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrl(path, 600, download ? { download } : undefined)
    return data?.signedUrl ?? null
  },

  events: (serviceId: string) =>
    supabase.from('subs_events').select('*').eq('service_id', serviceId).order('at', { ascending: false }),
  addNote: (accountId: string, serviceId: string, text: string) =>
    supabase.from('subs_events').insert({ account_id: accountId, service_id: serviceId, kind: 'note', text }),
  sends: (serviceId: string) =>
    supabase.from('subs_alert_sends').select('*').eq('service_id', serviceId).order('sent_at', { ascending: false }).limit(50),

  settings: async (accountId: string) => {
    const { data, error } = await supabase.from('subs_settings').select('*').eq('account_id', accountId).maybeSingle()
    return { data: data ? ({ ...data, default_alerts: (data.default_alerts as unknown as DefaultAlert[]) ?? [] } as SubsSettings) : null, error }
  },
  saveSettings: (accountId: string, patch: Omit<T['subs_settings']['Insert'], 'account_id'>) =>
    supabase.from('subs_settings').upsert({ account_id: accountId, ...patch }).select('*').single(),

  // A subscription's alert email: sent to the caller only (test) or returned to show (preview).
  testAlert: (serviceId: string) => supabase.functions.invoke('subs-alerts', { body: { action: 'test', service_id: serviceId } }),
  previewAlert: (serviceId: string) =>
    supabase.functions.invoke<{ subject: string; html: string }>('subs-alerts', { body: { action: 'preview', service_id: serviceId } }),

  // Reads a receipt, invoice or renewal notice; nothing is saved.
  extract: (body: { text?: string; file?: string; media_type?: string }) =>
    supabase.functions.invoke<{ fields: Extracted }>('subs-extract', { body }),

  gmailConfig: () =>
    supabase.functions.invoke<{ configured: boolean; client_id?: string; scope: string }>('subs-gmail-scan', { body: { action: 'config' } }),
  gmailScan: (code: string, codeVerifier: string, redirectUri: string) =>
    supabase.functions.invoke<{ run_id: string }>('subs-gmail-scan', { body: { action: 'scan', code, code_verifier: codeVerifier, redirect_uri: redirectUri } }),
  scanRuns: () => supabase.from('subs_scan_runs').select('*').order('started_at', { ascending: false }).limit(5),
  found: async () => {
    const { data, error } = await supabase.from('subs_found').select('*').order('last_seen', { ascending: false, nullsFirst: false })
    return { data: (data ?? []).map((r) => ({ ...r, data: r.data as unknown as Extracted }) as Found), error }
  },
  setFound: (id: string, patch: { status: 'new' | 'added' | 'dismissed'; service_id?: string | null }) =>
    supabase.from('subs_found').update(patch).eq('id', id),
  removeFound: (id: string) => supabase.from('subs_found').delete().eq('id', id),
}
