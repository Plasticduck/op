// Turns one FlexWash recorded order (orders/get-orders-with-audio-recordings) into
// an msa_recordings row (migration 0269). Pure, so it can be tested offline.

import { moveWall } from '../_shared/hourly_cars.ts'

export type Kind = 'membership_sale' | 'retail' | 'member' | 'fleet' | 'issue' | 'other'

// deno-lint-ignore no-explicit-any
type Any = any

// A membership on an order is named "CODE - Plan", CODE being the member's code
// (usually the plate), e.g. "341XHY - Mighty Protect UNLMTD" or "AB12CD - Special
// Group Wonder". A member's own wash is "Wonder Clean UNLMTD" with no code.
const MEMBERSHIP = /^[A-Za-z0-9]{4,8} - /
const FLEET = /^(fleet|wex fleet|voyager)\b/i
const MEMBER_WASH = /\b(unlmtd|unlimited)\b/i
const ISSUE = / - issue$/i
const WASH_PACKAGE = /\b(wonder|super shine|mighty)\b/i

export const tierOf = (name: string): string => {
  const n = name.toLowerCase()
  if (n.includes('mighty')) return 'Mighty'
  if (n.includes('super')) return 'Super Shine'
  if (n.includes('wonder')) return 'Wonder'
  return 'Other'
}

export function classify(lineNames: string[], purchased: string[], totalCents: number): { kind: Kind; tier: string | null } {
  const plan = lineNames.find((n) => MEMBERSHIP.test(n))
  if (plan) return { kind: 'membership_sale', tier: tierOf(plan.replace(MEMBERSHIP, '')) }
  if (lineNames.some((n) => FLEET.test(n))) return { kind: 'fleet', tier: null }
  if (lineNames.some((n) => MEMBER_WASH.test(n))) return { kind: 'member', tier: null }
  if (purchased.some((p) => ISSUE.test(p))) return { kind: 'issue', tier: null }
  if (totalCents > 0 && purchased.some((p) => WASH_PACKAGE.test(p))) return { kind: 'retail', tier: null }
  return { kind: 'other', tier: null }
}

// FlexWash's localizedInsertedAt ("11/29/2026 7:00 PM") is in the car wash's zone
// as set in FlexWash, which is wrong for some sites (MW #24 is New York), so it is
// moved into the site's real zone. Returns "YYYY-MM-DDTHH:MM:00" or null.
export function localAt(s: string, flexZone: string, realZone: string): string | null {
  const m = String(s ?? '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})\s*([AP]M)$/i)
  if (!m) return null
  let h = Number(m[4]) % 12
  if (m[6].toUpperCase() === 'PM') h += 12
  const date = `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`
  const w = moveWall(date, h, flexZone, realZone)
  return `${w.date}T${String(w.hour).padStart(2, '0')}:${m[5]}:00`
}

// FlexWash has one person under several spellings ("SHANE MCKINNEY", "shane
// mckinney", a tab between names), which would split them across MSA rows. Collapse
// whitespace and capitalize words typed all in lower or upper case; a word with its
// own mixed case (McKinney) is left alone.
export function cleanName(s: unknown): string | null {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim()
  if (!t) return null
  return t.split(' ').map((w) => {
    const letters = w.replace(/[^A-Za-z]/g, '')
    if (letters.length < 2 || (letters !== letters.toLowerCase() && letters !== letters.toUpperCase())) return w
    return w.toLowerCase().replace(/(^|[-'])([a-z])/g, (_m, p: string, c: string) => p + c.toUpperCase())
  }).join(' ')
}

export type Site = { site_number: number; car_wash_id: string; account_id: string }

export function toRow(o: Any, site: Site, flexZone: string, realZone: string): Record<string, unknown> | null {
  const at = localAt(o?.localizedInsertedAt, flexZone, realZone)
  if (!o?.id || !at) return null
  const lineItems = Array.isArray(o.lineItems) ? o.lineItems : []
  const purchased = (Array.isArray(o.purchasedItems) ? o.purchasedItems : []).map(String)
  const total = Math.round(Number(o.total) || 0)
  const { kind, tier } = classify(lineItems.map((l: Any) => String(l?.name ?? '')), purchased, total)
  const t = o.audioFile?.audioTranscript
  return {
    id: String(o.id),
    account_id: site.account_id,
    site_number: site.site_number,
    car_wash_id: site.car_wash_id,
    local_at: at,
    employee_id: o.employee?.id != null ? String(o.employee.id) : null,
    employee_name: cleanName(o.employee?.name),
    customer_id: o.customer?.id != null ? String(o.customer.id) : null,
    customer_name: cleanName(o.customer?.name),
    total_cents: total,
    kind,
    plan_tier: tier,
    purchased,
    line_items: lineItems.map((l: Any) => ({ name: String(l?.name ?? ''), priceInCents: Number(l?.priceInCents) || 0 })),
    audio_id: o.audioFile?.id != null ? String(o.audioFile.id) : null,
    audio_url: o.audioFile?.url ? String(o.audioFile.url) : null,
    transcript: t ? String(t.transcript ?? '') : null,
    segments: t && Array.isArray(t.audioSegments)
      ? t.audioSegments.map((g: Any) => ({ speakerLabel: String(g?.speakerLabel ?? ''), transcript: String(g?.transcript ?? '') }))
      : null,
    synced_at: new Date().toISOString(),
  }
}
