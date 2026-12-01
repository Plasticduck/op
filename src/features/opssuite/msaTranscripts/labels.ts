import type { MsaKind } from '@/lib/queries/msaTranscripts'

export const KIND_LABELS: Record<MsaKind, string> = {
  membership_sale: 'Membership sales',
  retail: 'Paying wash customers',
  member: 'Member washes',
  fleet: 'Fleet washes',
  issue: 'No-charge washes',
  other: 'Other (interior, courtesy, rewash)',
}
// One order's badge.
export const KIND_ONE: Record<MsaKind, string> = {
  membership_sale: 'Membership sold',
  retail: 'Paying wash customer',
  member: 'Member wash',
  fleet: 'Fleet wash',
  issue: 'No-charge wash',
  other: 'Other',
}
export const KIND_ORDER: MsaKind[] = ['membership_sale', 'retail', 'member', 'fleet', 'issue', 'other']

// The keyword groups msa_topics() looks for (migration 0269), in the order shown.
export const TOPICS: { key: string; label: string; hint: string }[] = [
  { key: 'membership', label: 'Membership pitch', hint: 'membership, member, unlimited, monthly, a month, club' },
  { key: 'price', label: 'Price', hint: 'dollar amounts, dollars, bucks, price, cost' },
  { key: 'promo', label: 'Promo or first month', hint: 'first month, intro, promo, special, deal, discount, free' },
  { key: 'packages', label: 'Wash packages', hint: 'Mighty, Super Shine, Wonder, Protect, ceramic' },
  { key: 'cancel', label: 'Cancel anytime', hint: 'cancel, anytime, no contract, commitment' },
  { key: 'upgrade', label: 'Upgrade', hint: 'upgrade, top package, best wash' },
  { key: 'payment', label: 'Payment', hint: 'card, cash, tap, insert, chip, receipt, Apple Pay' },
  { key: 'greeting', label: 'Greeting', hint: 'welcome, how are you, good morning' },
  { key: 'declined', label: 'Customer declined', hint: "no thanks, not today, I'm good, not interested, too expensive" },
  { key: 'complaint', label: 'Damage or complaint', hint: 'damage, scratch, broke, dent, mirror, refund, manager' },
  { key: 'profanity', label: 'Profanity', hint: 'swearing on the recording' },
]
export const topicLabel = (k: string) => TOPICS.find((t) => t.key === k)?.label ?? k

export const siteLabel = (n: number) => `MW${String(n).padStart(2, '0')}`
export const rate = (num: number, den: number): number | null => (den > 0 ? (num / den) * 100 : null)
export const fmtPct = (v: number | null, digits = 1) => (v == null ? '–' : `${v.toFixed(digits)}%`)
export const int = (n: number) => Math.round(n).toLocaleString('en-US')
