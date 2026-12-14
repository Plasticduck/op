// Pay per salesperson for the Commissions page. Pure: the sales come from
// lib/queries/commissions.ts. A sale pays once, on the member's first paid recharge, and
// never for a member who had a paid plan before.

export type CommissionTier = 'Mighty' | 'Super Shine' | 'Wonder' | 'MVP' | 'Other'
export type CommissionSystem = 'flexwash' | 'sitewatch'

export const COMMISSION_TIERS: CommissionTier[] = ['Mighty', 'Super Shine', 'Wonder', 'MVP', 'Other']
export const COMMISSION_RATES: Record<CommissionTier, number> = { Mighty: 12, 'Super Shine': 10, Wonder: 3, MVP: 15, Other: 0 }

export type CommissionSale = {
  sys: CommissionSystem
  store: number | null
  site: string
  seller: string | null // null = nobody on the sale, so nobody to pay
  tier: CommissionTier
  plan: string
  day: string
  first: string | null // first paid recharge, always a later day than the sale
  returning: boolean // had a paid plan before
  key?: string | null
}

export type CommissionSums = {
  sold: number
  bySystem: Record<CommissionSystem, number>
  byTier: Record<CommissionTier, number>
  returning: number // left out of everything else here
  payableCount: number
  payableAmount: number
  pendingCount: number
  pendingAmount: number
}
export type CommissionRow = CommissionSums & { name: string | null }

const empty = (): CommissionSums => ({
  sold: 0,
  bySystem: { flexwash: 0, sitewatch: 0 },
  byTier: { Mighty: 0, 'Super Shine': 0, Wonder: 0, MVP: 0, Other: 0 },
  returning: 0,
  payableCount: 0, payableAmount: 0, pendingCount: 0, pendingAmount: 0,
})

// Sales with no salesperson are counted as sold but never as payable or pending.
function add(t: CommissionSums, s: CommissionSale) {
  t.sold++
  t.bySystem[s.sys]++
  t.byTier[s.tier]++
  if (!s.seller) return
  const rate = COMMISSION_RATES[s.tier]
  if (s.first) { t.payableCount++; t.payableAmount += rate }
  else { t.pendingCount++; t.pendingAmount += rate }
}

// One row per person across both systems (matched on the name, ignoring capitals), highest
// pay first, with the sales nobody is on at the bottom.
export function addUpCommissions(sales: CommissionSale[]): { rows: CommissionRow[]; totals: CommissionSums } {
  const totals = empty()
  const people = new Map<string, CommissionRow>()
  for (const s of sales) {
    if (s.returning) { totals.returning++; continue }
    const key = s.seller?.toLowerCase() ?? ''
    let row = people.get(key)
    if (!row) { row = { name: s.seller, ...empty() }; people.set(key, row) }
    add(row, s)
    add(totals, s)
  }
  const rows = [...people.values()].sort((a, b) =>
    Number(a.name === null) - Number(b.name === null)
    || b.payableAmount - a.payableAmount
    || b.pendingAmount - a.pendingAmount
    || b.sold - a.sold
    || (a.name ?? '').localeCompare(b.name ?? ''))
  return { rows, totals }
}
