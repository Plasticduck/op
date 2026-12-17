import type { Category, Extracted } from '@/lib/queries/subscriptions'
import type { Alert } from './schedule'
import { localNow } from './schedule'

// The Add / Edit form's values, and how a receipt or a Gmail find fills them in.

// A plan line in the form; key only keeps React's rows straight.
export type LineRow = { key: string; plan: string; quantity: string; unit_label: string }

export type AlertRow = { id: string; anchor: Alert['anchor']; days_before: string; send_on: string; time: string; note: string; enabled: boolean }

export const TEXT = [
  'name', 'vendor', 'vendor_website', 'vendor_domain', 'category_id', 'status', 'description', 'plan', 'quantity', 'unit_label',
  'cost', 'billing_cycle', 'cycle_months', 'payment_method', 'gl_code', 'account_number', 'contract_number', 'login_url',
  'login_username', 'owner_id', 'start_date', 'end_date', 'term_months', 'renewal_date', 'trial_end_date', 'cancel_notice_days',
  'support_phone', 'support_email', 'support_url', 'rep_name', 'rep_email', 'rep_phone', 'notes',
] as const
export type TextKey = (typeof TEXT)[number]
export type Form = Record<TextKey, string> & {
  auto_renew: boolean
  all_sites: boolean
  location_ids: string[]
  watcher_ids: string[]
  watcher_emails: string[]
  alerts: AlertRow[]
  alerts_paused: boolean
  extra_lines: LineRow[]
}

// What a receipt or email gave us, as form values.
export function prefillFrom(x: Extracted, categories: Category[]): Partial<Form> {
  const cat = categories.find((c) => c.name.toLowerCase() === x.category.toLowerCase())
  const cycle = x.billing_cycle === 'unknown' ? '' : x.billing_cycle
  return {
    name: x.service_name || x.vendor,
    vendor: x.vendor,
    vendor_website: x.vendor_website,
    vendor_domain: x.vendor_domain,
    category_id: cat?.id ?? '',
    description: x.summary,
    plan: x.plan,
    quantity: x.quantity != null ? String(x.quantity) : '',
    unit_label: x.unit_label,
    cost: x.cost != null ? x.cost.toFixed(2) : '',
    ...(cycle ? { billing_cycle: cycle } : {}),
    payment_method: x.payment_method,
    account_number: x.account_number,
    contract_number: x.contract_number,
    login_url: x.login_url,
    start_date: x.start_date,
    end_date: x.end_date,
    renewal_date: x.renewal_date,
    trial_end_date: x.trial_end_date,
    ...(x.trial_end_date && x.trial_end_date >= localNow('America/Chicago').date ? { status: 'trial' } : {}),
    ...(x.auto_renew !== 'unknown' ? { auto_renew: x.auto_renew === 'yes' } : {}),
    cancel_notice_days: x.cancel_notice_days != null ? String(x.cancel_notice_days) : '',
    support_email: x.support_email,
    support_phone: x.support_phone,
  }
}
