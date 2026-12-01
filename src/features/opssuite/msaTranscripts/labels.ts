import type { MsaKind, WashState, WashStep } from '@/lib/queries/msaTranscripts'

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

// W.A.S.H., the four-step sales pitch every MSA runs ("New sales pitch
// standardization", Dec 2026). The grader's own wording is msa-pitch-grade/rubric.ts.
export const WASH_STEPS: { key: WashStep; letter: string; label: string; does: string; example: string }[] = [
  {
    key: 'welcome', letter: 'W', label: 'Welcome',
    does: 'A warm welcome and a quick qualifying question. A returning customer is asked which wash they usually get; a Wonder customer hears the clean car guarantee.',
    example: '"Hi! My name is Laramie, welcome to Mighty Wash. How are you? Have you ever been in before?"',
  },
  {
    key: 'answer', letter: 'A', label: 'Answer',
    does: 'One quick sentence on the value of each wash.',
    example: '"Mighty Protector seals and defends your finish with lasting protection. Super Shine brings bright shine to paint, wheels and tires. Wonder Clean delivers a powerful clean that leaves your car looking fresh."',
  },
  {
    key: 'support', letter: 'S', label: 'Support',
    does: "Reinforce the customer's choice.",
    example: '"You\'ll love how your car looks with this wash." or "That is a great choice."',
  },
  {
    key: 'hook', letter: 'H', label: 'Hook',
    does: "Pitch the membership promo on the wash they chose: today's price for 30 days unlimited, the monthly price after, why it pays, any location, no contracts.",
    example: '"Spend $20 today and I will give you 30 days of unlimited washes. Members pay $35 a month for that wash, so if you wash more than once a month it\'s cheaper. Use it at any location, and we don\'t do contracts or cancellation fees."',
  },
]
export const stepLabel = (k: WashStep) => WASH_STEPS.find((s) => s.key === k)?.label ?? k

export const WASH_STATE: Record<WashState, { label: string; tone: 'ok' | 'warn' | 'danger' | 'neutral' }> = {
  done: { label: 'Done', tone: 'ok' },
  partial: { label: 'Partly', tone: 'warn' },
  missed: { label: 'Missed', tone: 'danger' },
  unclear: { label: 'Not on the recording', tone: 'neutral' },
}

// What the Hook can include, in the order the script says it.
export const HOOK_POINTS: { key: string; label: string }[] = [
  { key: 'promo_price', label: "Today's promo price" },
  { key: 'thirty_days', label: '30 days of unlimited washes' },
  { key: 'monthly_price', label: 'The monthly price after' },
  { key: 'value_math', label: 'Cheaper if you wash more than once a month' },
  { key: 'any_location', label: 'Any location, any region' },
  { key: 'no_contract', label: 'No contract or cancellation fee' },
  { key: 'try_it', label: 'Try it for the month' },
]
export const hookPointLabel = (k: string) => HOOK_POINTS.find((p) => p.key === k)?.label ?? k

export const siteLabel = (n: number) => `MW${String(n).padStart(2, '0')}`
export const rate = (num: number, den: number): number | null => (den > 0 ? (num / den) * 100 : null)
export const fmtPct = (v: number | null, digits = 1) => (v == null ? '–' : `${v.toFixed(digits)}%`)
export const int = (n: number) => Math.round(n).toLocaleString('en-US')
