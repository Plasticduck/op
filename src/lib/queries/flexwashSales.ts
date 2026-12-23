import { supabase } from '@/lib/supabase'
import { fnErrorMessage } from '@/lib/fnError'

// FlexWash sales reporting, grouped to mirror the DRB
// General Sales Report as closely as FlexWash's API allows. All FlexWash money
// is returned in cents; we convert to dollars here.

// start_date = the site's FlexWash cutover (first day it ran washes in FlexWash).
// Reports that combine SiteWatch + FlexWash count SiteWatch before it and FlexWash
// from it on. Null = not on FlexWash yet (count SiteWatch only).
export type FlexSite = { site_number: number; car_wash_id: string; name: string | null; start_date: string | null }

export type FlexSalesReport = {
  // Revenue components (dollars), from get-temporal-revenue-stats.
  revenue: {
    express: number
    fullService: number
    detail: number
    fleet: number
    washBook: number
    giftCard: number
    membership: number // recharge (ARM Plans Recharged equivalent)
    other: number // adjustments / discounts (can be negative)
    retailWash: number // express + fullService + detail + fleet
    total: number // everything summed = net site sales / total to account for
  }
  // Wash counts, from get-temporal-wash-stats.
  wash: {
    single: number // non-member (retail) washes
    member: number // member washes (redemptions)
    total: number
    express: number
    fullService: number
    detail: number
    fleet: number
  }
  // New plans sold, from get-new-membership-stats.
  plans: { total: number; byTier: { name: string; count: number }[] }
  // Churn %, from get-churn-percentages (fractions -> percent).
  churn: { voluntary: number | null; cc: number | null }
  // Tenders + accounting totals, from get-accounting (DRB "Total to Account For").
  accounting: {
    cash: number
    card: number
    giftCard: number
    fleetUnpaid: number
    cardByProcessor: Record<string, number>
    gross: number
    net: number
    discount: number
    promotion: number
    refund: number
    tax: number
    tip: number
    cashDeposit: number
    washBookSales: number
    giftCardSales: number
    prepaidSales: number
  } | null
  // Named discount lines, from get-discount-stats (DRB "Less Wash Discounts").
  discounts: { name: string; count: number; amount: number }[]
  // True once the card processor has posted its settlement payout for every date
  // and site that had card sales: the day's totals are final and won't change.
  // Card payouts land ~1-2 days later, so recent days read false. (Days with no
  // card sales are settled immediately.)
  cardSettled: boolean
  // Adyen settlement roll-up (null until settled). card = processed card volume,
  // chargebacks + fees (both stored as their signed impact, fees negative) reduce
  // it to deposit, the amount that actually hit the bank. deposit = card +
  // chargebacks + fees.
  settlement: {
    card: number
    chargebacks: number
    fees: number
    deposit: number
  } | null
  days: number
}

// FlexWash payloads are loosely typed; we validate the fields we read.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any

async function flexApi(path: string, body: unknown): Promise<Any> {
  const { data, error } = await supabase.functions.invoke('flexwash', { body: { path, body } })
  if (error) throw new Error(await fnErrorMessage(error, data, 'FlexWash request failed.'))
  return (data as { data?: Any } | null)?.data ?? null
}

// FlexWash pages its line-item report (1,000 rows a call, since Nov 2026). Ask
// for each car wash and week on its own, 6 at a time; the flexwash function
// follows each one's pages and returns every row.
async function flexLineItems(carWashIds: string[], start: string, end: string): Promise<Any[]> {
  const day = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10)
  const weeks: { start: string; end: string }[] = []
  for (let t = day(start); t <= day(end); t += 7 * 86_400_000) weeks.push({ start: iso(t), end: iso(Math.min(day(end), t + 6 * 86_400_000)) })
  const pieces = (carWashIds.length ? carWashIds : [null]).flatMap((id) => weeks.map((w) => ({ id, w })))
  const out: Any[][] = new Array(pieces.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(6, pieces.length) }, async () => {
    while (next < pieces.length) {
      const i = next++
      const { id, w } = pieces[i]
      const data = await flexApi('/external/accounting/get-line-items-detail', { carWashIds: id ? [id] : [], dateRange: w })
      out[i] = (data?.lineItemsDetail ?? []) as Any[]
    }
  }))
  return out.flat()
}

const toDollars = (cents: unknown) => (Number(cents) || 0) / 100

// Line-item breakdown (from get-line-items-detail), grouped like FlexWash's own
// "Line Item Sales Breakdown" report.
export type FlexLineRow = { name: string; revenue: number; count: number }
export type FlexLineGroup = { key: string; label: string; revenue: number; count: number; items: FlexLineRow[] }
// The grouped product breakdown plus discount-type adjustments that reduce Total
// to Account For but aren't in the discounts endpoint (rewashes, next-bill and
// prorate discounts), so the Discounts section can itemize everything. carsByTier
// rolls every wash package up into its family (Mighty / Super Shine / Wonder);
// carsByPackage is the same count per package name, tagged with its family.
export type FlexBreakdown = {
  groups: FlexLineGroup[]
  extraDiscounts: { name: string; count: number; amount: number }[]
  carsByTier: { label: string; count: number }[]
  carsByPackage: { name: string; tier: string; count: number }[]
}

// Interior (detail) reporting. FlexWash tags every line item with an
// orderPackageType; the "detail" bucket is its interior-services category
// (MVP/Hustle/Launch Interior, Mud, etc.). Revenue is the line price in dollars,
// gross of separately-listed discounts.
export type FlexInteriorItem = { name: string; count: number; revenue: number }
// MVP UNLMTD membership activity (new sales + recharges), by plan template.
export type FlexMvpPlan = { name: string; soldCount: number; soldRevenue: number; rechargeCount: number; rechargeRevenue: number }
export type FlexMvpReport = {
  sold: { count: number; revenue: number }
  recharged: { count: number; revenue: number }
  plans: FlexMvpPlan[]
}
export type FlexInteriorReport = {
  total: { count: number; revenue: number }
  paid: { count: number; revenue: number } // retail (non-member) interior sales
  member: { count: number; revenue: number } // member redemptions / rebilled interior
  items: FlexInteriorItem[]
  bySite: { site: string; count: number; revenue: number }[]
  mvp: FlexMvpReport
  days: number
}

// Deposit report (mirrors FlexWash's own daily deposit report): one row per day
// for a single site, plus the Adyen payout groups that settle those days. A
// payout often covers several days (e.g. a weekend), so settlement figures live
// on the group, not the day. Discounts/refunds/taxes are signed negative, as on
// FlexWash's report. voyager/wex are the "Voyager Fleet" / "Wex Fleet" discount
// lines for that day (already included in Discounts), amount signed negative.
export type DepositDay = {
  date: string
  gross: number
  discounts: number
  refunds: number
  tips: number
  net: number
  fleet: number
  prepaids: number
  cash: number
  card: number
  earned: number
  deferred: number
  taxes: number
  netRevenue: number
  voyager: { count: number; amount: number }
  wex: { count: number; amount: number }
}
export type DepositGroup = { dates: string[]; card: number; chargebacks: number; fees: number; deposit: number; settled: boolean }
export type FlexDepositReport = { days: DepositDay[]; groups: DepositGroup[] }

// Run async jobs with a small concurrency cap (FlexWash rate-limits bursts).
async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let i = 0
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]) }
  }))
  return out
}

const CLASS_LABEL: Record<string, string> = {
  membershipsSoldNew: 'Memberships Sold (New)',
  membershipsRebilled: 'Memberships Recharged',
  memberWashes: 'Member Redemptions',
  fleetWashes: 'Fleet Washes',
  singleWashes: 'Single Washes',
  otherWashes: 'Other Washes',
  miscellaneous: 'Tax, Discounts & Misc',
}
const CLASS_ORDER = ['membershipsSoldNew', 'membershipsRebilled', 'memberWashes', 'fleetWashes', 'singleWashes', 'otherWashes', 'miscellaneous']

export const flexwashSales = {
  // FlexWash's accounting report as it comes, per site per day. Used by Tips Import.
  // A failure carries FlexWash's own words, which say when it's one day it can't report.
  accounting: async (carWashIds: string[], start: string, end: string): Promise<unknown> => {
    const body = { path: '/external/accounting/get-accounting', body: { carWashIds, dateRange: { start, end } } }
    const { data, error } = await supabase.functions.invoke('flexwash', { body })
    if (!error) return (data as { data?: Any } | null)?.data ?? null
    const said = error.context instanceof Response ? await error.context.clone().json().catch(() => null) : null
    throw new Error(said?.data?.error ?? await fnErrorMessage(error, data, 'FlexWash request failed.'))
  },

  // Total tips collected (dollars) for one or more FlexWash sites over a date
  // range, from the accounting endpoint (tipAmount, in cents). Used by Tips NEW.
  tips: async (carWashIds: string[], start: string, end: string): Promise<number> => {
    const data = await flexApi('/external/accounting/get-accounting', { carWashIds, dateRange: { start, end } })
    let cents = 0
    for (const cw of (data?.accounting ?? []) as Any[])
      for (const pg of (cw.payoutGroups ?? []) as Any[])
        for (const dt of (pg.dates ?? []) as Any[])
          cents += Number((dt.accounting ?? {}).tipAmount) || 0
    return cents / 100
  },

  // Daily deposit report for one site (see DepositDay). Accounting comes per day
  // inside Adyen payout groups; the Voyager/Wex fleet lines come from the discount
  // endpoint, which only returns range totals, so it's queried one day at a time.
  deposit: async (carWashId: string, start: string, end: string): Promise<FlexDepositReport> => {
    const data = await flexApi('/external/accounting/get-accounting', { carWashIds: [carWashId], dateRange: { start, end } })
    const days = new Map<string, DepositDay>()
    const groups: DepositGroup[] = []
    for (const cw of (data?.accounting ?? []) as Any[]) {
      for (const pg of (cw.payoutGroups ?? []) as Any[]) {
        const g: DepositGroup = { dates: [], card: 0, chargebacks: 0, fees: 0, deposit: 0, settled: true }
        let groupAdyenCard = 0
        for (const dt of (pg.dates ?? []) as Any[]) {
          const date = String(dt.date ?? '').slice(0, 10)
          if (!date || date < start || date > end) continue
          const a = dt.accounting ?? {}
          const net = toDollars(a.netSales)
          const deferred = toDollars(a.washBookSalesAmount) + toDollars(a.giftCardSalesAmount) + toDollars(a.prepaidSalesAmount)
          const taxes = -toDollars(a.taxAmount)
          const card = toDollars(a.cardNetPayments)
          const gross = toDollars(a.grossSales)
          const refund = toDollars(a.refundAmount)
          days.set(date, {
            date,
            gross,
            // FlexWash's Discounts column is everything between Gross and Net other
            // than refunds: discountAmount + promotions + upsell adjustments +
            // loyalty redemptions. Derive it from their own net calculation so it
            // matches to the cent.
            discounts: -(gross - net - refund),
            refunds: -refund,
            tips: toDollars(a.tipAmount) + toDollars(a.cashBackAmount),
            net,
            fleet: toDollars(a.fleetUnpaidNetPayments),
            prepaids: toDollars(a.giftCardNetPayments) + toDollars(a.washBookRedeemed) + toDollars(a.prepaidRedeemed),
            cash: toDollars(a.cashNetPayments),
            card,
            earned: net - deferred,
            deferred,
            taxes,
            netRevenue: net - deferred + taxes,
            voyager: { count: 0, amount: 0 },
            wex: { count: 0, amount: 0 },
          })
          g.dates.push(date)
          g.card += card
          groupAdyenCard += toDollars(a.cardNetPaymentsByProcessor?.adyen ?? a.cardNetPayments)
        }
        if (!g.dates.length) continue
        const payout = pg.adyenPayout
        if (payout) {
          g.deposit = toDollars(payout.payoutAmount)
          g.chargebacks = toDollars(payout.chargebackAmount) + toDollars(payout.chargebackReversalAmount)
          g.fees = g.deposit - groupAdyenCard - g.chargebacks // residual, negative
        } else if (g.card > 0) {
          g.settled = false // card money taken but the payout hasn't posted yet
        }
        g.dates.sort()
        groups.push(g)
      }
    }
    // Voyager / Wex fleet discount lines, per day.
    const dates = [...days.keys()].sort()
    await mapLimit(dates, 6, async (date) => {
      const disc = await flexApi('/external/discounts/get-discount-stats', { carWashIds: [carWashId], dateRange: { start: date, end: date } }).catch(() => null)
      const day = days.get(date)!
      for (const d of (disc?.records ?? []) as Any[]) {
        const name = String(d.discount?.name ?? '').toLowerCase()
        const bucket = name === 'voyager fleet' ? day.voyager : name === 'wex fleet' ? day.wex : null
        if (!bucket) continue
        bucket.count += Number(d.count) || 0
        bucket.amount -= toDollars(d.amountInCents)
      }
    })
    groups.sort((a, b) => (a.dates[0] < b.dates[0] ? -1 : 1))
    return { days: dates.map((d) => days.get(d)!), groups }
  },

  // The FlexWash sites for this account (manager+ only, per RLS).
  sites: async (): Promise<FlexSite[]> => {
    const { data } = await supabase
      .from('flexwash_sites')
      .select('site_number, car_wash_id, name, start_date')
      .eq('active', true)
      .order('site_number')
    return (data as FlexSite[] | null) ?? []
  },

  // One combined report over a date range (inclusive) for one or more sites.
  // Pass all car-wash IDs for an all-sites roll-up; FlexWash combines them.
  report: async (carWashIds: string[], start: string, end: string): Promise<FlexSalesReport> => {
    const scope = { carWashIds, dateRange: { start, end } }
    const [rev, wash, mem, churn, acct, disc] = await Promise.all([
      flexApi('/external/wash-and-revenue-stats/get-temporal-revenue-stats', { ...scope, interval: 'day' }),
      flexApi('/external/wash-and-revenue-stats/get-temporal-wash-stats', { ...scope, interval: 'day' }),
      flexApi('/external/memberships/get-new-membership-stats', scope),
      flexApi('/external/memberships/get-churn-percentages', scope).catch(() => null),
      flexApi('/external/accounting/get-accounting', scope).catch(() => null),
      flexApi('/external/discounts/get-discount-stats', scope).catch(() => null),
    ])

    const rs = (rev?.revenueStats ?? []) as Any[]
    const ws = (wash?.washStats ?? []) as Any[]
    const sum = (arr: Any[], k: string) => arr.reduce((a, x) => a + (Number(x[k]) || 0), 0)

    const revenue = {
      express: toDollars(sum(rs, 'expressRevenue')),
      fullService: toDollars(sum(rs, 'fullServiceRevenue')),
      detail: toDollars(sum(rs, 'detailRevenue')),
      fleet: toDollars(sum(rs, 'fleetRevenue')),
      washBook: toDollars(sum(rs, 'washBookRevenue')),
      giftCard: toDollars(sum(rs, 'giftCardRevenue')),
      membership: toDollars(sum(rs, 'membershipRevenue')),
      other: toDollars(sum(rs, 'otherRevenue')),
      retailWash: 0,
      total: 0,
    }
    revenue.retailWash = revenue.express + revenue.fullService + revenue.detail + revenue.fleet
    revenue.total = revenue.retailWash + revenue.washBook + revenue.giftCard + revenue.membership + revenue.other

    const wsh = {
      single: sum(ws, 'singleWashCount'),
      member: sum(ws, 'memberWashCount'),
      total: sum(ws, 'singleWashCount') + sum(ws, 'memberWashCount'),
      express: sum(ws, 'expressWashCount'),
      fullService: sum(ws, 'fullServiceWashCount'),
      detail: sum(ws, 'detailWashCount'),
      fleet: sum(ws, 'fleetWashCount'),
    }

    const plans = {
      total: Number(mem?.count) || 0,
      byTier: ((mem?.byPackageTemplate ?? []) as Any[])
        .map((p) => ({ name: String(p.packageTemplateName ?? 'Plan'), count: Number(p.count) || 0 }))
        .sort((a, b) => b.count - a.count),
    }

    const churnR = {
      voluntary: churn?.voluntaryChurnPercent != null ? Number(churn.voluntaryChurnPercent) * 100 : null,
      cc: churn?.involuntaryChurnPercent != null ? Number(churn.involuntaryChurnPercent) * 100 : null,
    }

    // Accounting: sum every date across every payout group for the site.
    let accounting: FlexSalesReport['accounting'] = null
    // Finalized when every payout group that took card money has posted a payout
    // (adyenPayout / cloverPayout / ...). No accounting at all -> treat as not final.
    let cardSettled = false
    const settle = { card: 0, chargebacks: 0, fees: 0, deposit: 0 }
    let anySettlement = false
    const acctRoot = (acct?.accounting ?? []) as Any[]
    if (acctRoot.length) {
      cardSettled = true
      const t = { cash: 0, card: 0, giftCard: 0, fleetUnpaid: 0, gross: 0, net: 0, discount: 0, promotion: 0, refund: 0, tax: 0, tip: 0, cashDeposit: 0, washBookSales: 0, giftCardSales: 0, prepaidSales: 0 }
      const cardByProcessor: Record<string, number> = {}
      for (const cw of acctRoot) {
        for (const pg of (cw.payoutGroups ?? []) as Any[]) {
          const groupHasPayout = Object.entries(pg).some(([k, v]) => k.endsWith('Payout') && v != null)
          let groupCard = 0
          let groupAdyenCard = 0
          for (const dt of (pg.dates ?? []) as Any[]) {
            const a = dt.accounting ?? {}
            groupCard += toDollars(a.cardNetPayments)
            groupAdyenCard += toDollars(a.cardNetPaymentsByProcessor?.adyen ?? a.cardNetPayments)
            t.cash += toDollars(a.cashNetPayments)
            t.card += toDollars(a.cardNetPayments)
            t.giftCard += toDollars(a.giftCardNetPayments)
            t.fleetUnpaid += toDollars(a.fleetUnpaidNetPayments)
            t.gross += toDollars(a.grossSales)
            t.net += toDollars(a.netSales)
            t.discount += toDollars(a.discountAmount)
            t.promotion += toDollars(a.promotionAmount)
            t.refund += toDollars(a.refundAmount)
            t.tax += toDollars(a.taxAmount)
            t.tip += toDollars(a.tipAmount)
            t.cashDeposit += toDollars(a.cashDepositAmount)
            t.washBookSales += toDollars(a.washBookSalesAmount)
            t.giftCardSales += toDollars(a.giftCardSalesAmount)
            t.prepaidSales += toDollars(a.prepaidSalesAmount)
            for (const [k, v] of Object.entries((a.cardNetPaymentsByProcessor ?? {}) as Record<string, unknown>)) {
              cardByProcessor[k] = (cardByProcessor[k] ?? 0) + toDollars(v)
            }
          }
          // A group that took card money but hasn't posted a payout isn't settled.
          if (groupCard > 0 && !groupHasPayout) cardSettled = false
          // Adyen settlement: deposit = card + chargebacks + fees (both negative).
          const payout = pg.adyenPayout
          if (payout) {
            anySettlement = true
            const deposit = toDollars(payout.payoutAmount)
            const chargebacks = toDollars(payout.chargebackAmount) + toDollars(payout.chargebackReversalAmount)
            settle.card += groupAdyenCard
            settle.chargebacks += chargebacks
            settle.deposit += deposit
            settle.fees += deposit - groupAdyenCard - chargebacks // residual, negative
          }
        }
      }
      accounting = { ...t, cardByProcessor }
    }
    const settlement = anySettlement ? settle : null

    // Group discount records by name (records come per-site when >1 site).
    const discMap = new Map<string, { name: string; count: number; amount: number }>()
    for (const d of (disc?.records ?? []) as Any[]) {
      const name = String(d.discount?.name ?? '—')
      const row = discMap.get(name) ?? { name, count: 0, amount: 0 }
      row.count += Number(d.count) || 0
      row.amount += toDollars(d.amountInCents)
      discMap.set(name, row)
    }
    const discounts = [...discMap.values()].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))

    const days = new Set([...rs.map((x) => String(x.iso8601).slice(0, 10)), ...ws.map((x) => String(x.iso8601).slice(0, 10))]).size

    return { revenue, wash: wsh, plans, churn: churnR, accounting, discounts, cardSettled, settlement, days }
  },

  // Detailed sales breakdown. Each order's adjustment lines (discounts, membership
  // benefit, prorate/next-bill discounts, refunds) are FOLDED into that order's
  // product line(s) so the price shown is net (like DRB adjusting a wash's value).
  // Tax lines are excluded (they're in the accounting totals). Product names have
  // their per-member code prefix stripped so like items collapse to one line.
  // opts.includePromotional adds promotional washes to the car counts, and
  // opts.testDiscountIsTestWash counts a wash rung up free with the "Test Discount"
  // as a "Test Wash" instead of under its package (the Chemicals report uses both;
  // the Sales report does neither).
  lineItemBreakdown: async (
    carWashIds: string[],
    start: string,
    end: string,
    opts: { includePromotional?: boolean; testDiscountIsTestWash?: boolean } = {},
  ): Promise<FlexBreakdown> => {
    const items = await flexLineItems(carWashIds, start, end)

    // Discount-type reductions that flow into Total to Account For but aren't in
    // the discounts endpoint: rewashes (free re-do credits) and next-bill / prorate
    // discounts. Labeled by type, magnitude summed. ("Discount" type is already in
    // get-discount-stats; Membership Benefit is the member-wash offset, not a discount.)
    // Only settled (paid) orders count, matching the discount + accounting rollups:
    // a pending order's discount isn't realized money yet.
    const EXTRA_DISCOUNT_TYPES = new Set(['Rewash', 'Next Bill Discount', 'Prorate Discount'])
    const extra = new Map<string, { name: string; count: number; amount: number }>()
    for (const it of items) {
      const t = String(it.type)
      if (!EXTRA_DISCOUNT_TYPES.has(t)) continue
      if (String((it.order ?? {}).status) !== 'paid') continue
      const row = extra.get(t) ?? { name: t, count: 0, amount: 0 }
      row.count += 1
      row.amount += Math.abs(toDollars(it.priceInCents))
      extra.set(t, row)
    }
    const extraDiscounts = [...extra.values()].sort((a, b) => b.amount - a.amount)

    // Cars washed rolled up by wash family. Every wash order carries a Package line
    // whose name starts with the tier (Mighty Protect, Super Shine, Wonder Clean,
    // including their "- Issue" and member variants); one Package = one car. Only
    // settled (paid) washes count, matching how the wash-stats cars-washed total is
    // measured, so the tiers reconcile to that total (pending washes aren't in it).
    const WASH_CLASSES = new Set(['memberWashes', 'singleWashes', 'otherWashes', 'fleetWashes'])
    if (opts.includePromotional) WASH_CLASSES.add('promotionalWashes')
    const tierOf = (name: string): string => {
      const n = name.toLowerCase()
      if (n.includes('mighty')) return 'Mighty'
      if (n.includes('super')) return 'Super Shine'
      if (n.includes('wonder')) return 'Wonder'
      return 'Other'
    }
    const testOrders = new Set<string>()
    if (opts.testDiscountIsTestWash) {
      for (const it of items) {
        if (String(it.type) === 'Discount' && /test discount/i.test(String(it.name ?? ''))) testOrders.add(String((it.order ?? {}).id))
      }
    }
    const tierCount = new Map<string, number>()
    const packageCount = new Map<string, number>()
    for (const it of items) {
      if (String(it.type) !== 'Package') continue
      if (!WASH_CLASSES.has(String(it.orderClassification))) continue
      if (String((it.order ?? {}).status) !== 'paid') continue
      const name = testOrders.has(String((it.order ?? {}).id)) ? 'Test Wash' : String(it.name ?? '')
      const t = tierOf(name)
      tierCount.set(t, (tierCount.get(t) ?? 0) + 1)
      packageCount.set(name, (packageCount.get(name) ?? 0) + 1)
    }
    const carsByTier = ['Mighty', 'Super Shine', 'Wonder', 'Other']
      .filter((t) => tierCount.has(t))
      .map((t) => ({ label: t, count: tierCount.get(t) as number }))
    const carsByPackage = [...packageCount.entries()]
      .map(([name, count]) => ({ name, tier: tierOf(name), count }))
      .sort((a, b) => b.count - a.count)

    const PRODUCT_TYPES = new Set(['Package', 'Add On Service'])
    const FOLD_TYPES = new Set(['Discount', 'Next Bill Discount', 'Prorate Discount', 'Refund', 'Membership Benefit'])
    const stripCode = (name: string) => name.replace(/^[A-Za-z0-9]+ - /, '')

    // Group by order so adjustments can be applied to the same order's products.
    const byOrder = new Map<string, Any[]>()
    for (const it of items) {
      const oid = String((it.order ?? {}).id ?? it.id)
      const arr = byOrder.get(oid) ?? []
      arr.push(it)
      byOrder.set(oid, arr)
    }

    // Net product lines (one entry per product line, adjustments folded in).
    const nets: { classification: string; name: string; revenue: number }[] = []
    for (const lines of byOrder.values()) {
      const products = lines.filter((l) => PRODUCT_TYPES.has(String(l.type)))
      if (!products.length) continue // orphaned adjustments (e.g. standalone refund) drop out; still in the accounting net
      const adjust = lines.filter((l) => FOLD_TYPES.has(String(l.type))).reduce((a, l) => a + toDollars(l.priceInCents), 0)
      const weights = products.map((p) => Math.abs(toDollars(p.priceInCents)))
      const wsum = weights.reduce((a, b) => a + b, 0)
      products.forEach((p, i) => {
        const share = wsum > 0 ? adjust * (weights[i] / wsum) : adjust / products.length
        nets.push({
          classification: String(p.orderClassification ?? 'miscellaneous'),
          name: stripCode(String(p.name ?? '—')),
          revenue: toDollars(p.priceInCents) + share,
        })
      })
    }

    // Aggregate by classification, then by product name.
    const groups = new Map<string, { revenue: number; count: number; items: Map<string, FlexLineRow> }>()
    for (const n of nets) {
      let g = groups.get(n.classification)
      if (!g) { g = { revenue: 0, count: 0, items: new Map() }; groups.set(n.classification, g) }
      g.revenue += n.revenue
      g.count += 1
      const row = g.items.get(n.name) ?? { name: n.name, revenue: 0, count: 0 }
      row.revenue += n.revenue
      row.count += 1
      g.items.set(n.name, row)
    }
    const rank = (k: string) => { const i = CLASS_ORDER.indexOf(k); return i < 0 ? 99 : i }
    const gr = [...groups.entries()]
      .map(([key, g]) => ({
        key,
        label: CLASS_LABEL[key] ?? key,
        revenue: g.revenue,
        count: g.count,
        items: [...g.items.values()].sort((a, b) => b.revenue - a.revenue),
      }))
      .sort((a, b) => rank(a.key) - rank(b.key))
    return { groups: gr, extraDiscounts, carsByTier, carsByPackage }
  },

  // Interior (detail) reporting: every line item FlexWash classifies in its
  // "detail" package category, aggregated by item, by site, and split retail vs
  // member (member = redeemed/rebilled interior, which can be $0). Member
  // classifications all begin with "member" (memberWashes, membershipsRebilled, ...).
  interiorReport: async (carWashIds: string[], start: string, end: string): Promise<FlexInteriorReport> => {
    const lineItems = await flexLineItems(carWashIds, start, end)
    const stripCode = (name: string) => name.replace(/^[A-Za-z0-9]+ - /, '')
    // Owner-excluded FlexWash detail lines that aren't interior sales:
    //   MVP Interior Redeem ($0 member redemption), Rewash (a re-do credit),
    //   Hand Dry, and any Wheel/Tire service.
    const EXCLUDE = new Set(['mvp interior redeem', 'rewash'])
    const isExcluded = (name: string): boolean => {
      const n = name.trim().toLowerCase()
      return EXCLUDE.has(n) || n.includes('hand dry') || (n.includes('tire') && n.includes('wheel'))
    }
    const raw = lineItems
    const items = raw.filter(
      (it) => String(it.orderPackageType) === 'detail' && !isExcluded(stripCode(String(it.name ?? ''))),
    )
    const isMember = (it: Any) => String(it.orderClassification ?? '').startsWith('member')

    // MVP UNLMTD memberships (from the same line items): sold = any
    // membershipsSold* classification, recharged = membershipsRebilled. Catches
    // both "MVP UNLMTD" and "Launch MVP UNLMTD" plan templates.
    const mvpPlans = new Map<string, FlexMvpPlan>()
    const mvpSold = { count: 0, revenue: 0 }
    const mvpRecharged = { count: 0, revenue: 0 }
    for (const it of raw) {
      if (String(it.orderPackageType) !== 'membership') continue
      const name = stripCode(String(it.name ?? '')).trim()
      if (!name.toLowerCase().includes('mvp unlmtd')) continue
      const cls = String(it.orderClassification ?? '')
      const isSold = cls.startsWith('membershipsSold')
      const isRecharge = cls === 'membershipsRebilled'
      if (!isSold && !isRecharge) continue
      const rev = toDollars(it.priceInCents)
      const plan = mvpPlans.get(name) ?? { name, soldCount: 0, soldRevenue: 0, rechargeCount: 0, rechargeRevenue: 0 }
      if (isSold) { mvpSold.count += 1; mvpSold.revenue += rev; plan.soldCount += 1; plan.soldRevenue += rev }
      else { mvpRecharged.count += 1; mvpRecharged.revenue += rev; plan.rechargeCount += 1; plan.rechargeRevenue += rev }
      mvpPlans.set(name, plan)
    }
    const mvp: FlexMvpReport = {
      sold: mvpSold,
      recharged: mvpRecharged,
      plans: [...mvpPlans.values()].sort((a, b) => b.soldRevenue + b.rechargeRevenue - (a.soldRevenue + a.rechargeRevenue)),
    }

    const byName = new Map<string, FlexInteriorItem>()
    const bySite = new Map<string, { site: string; count: number; revenue: number }>()
    const dates = new Set<string>()
    const total = { count: 0, revenue: 0 }
    const paid = { count: 0, revenue: 0 }
    const member = { count: 0, revenue: 0 }

    for (const it of items) {
      const rev = toDollars(it.priceInCents)
      total.count += 1
      total.revenue += rev
      const bucket = isMember(it) ? member : paid
      bucket.count += 1
      bucket.revenue += rev

      const name = stripCode(String(it.name ?? '—'))
      const row = byName.get(name) ?? { name, count: 0, revenue: 0 }
      row.count += 1
      row.revenue += rev
      byName.set(name, row)

      const site = String(it.carWashName ?? '—')
      const s = bySite.get(site) ?? { site, count: 0, revenue: 0 }
      s.count += 1
      s.revenue += rev
      bySite.set(site, s)

      const d = String(it.localizedInsertedAt ?? '').split(' ')[0]
      if (d) dates.add(d)
    }

    return {
      total,
      paid,
      member,
      items: [...byName.values()].sort((a, b) => b.revenue - a.revenue || b.count - a.count),
      bySite: [...bySite.values()].sort((a, b) => b.revenue - a.revenue),
      mvp,
      days: dates.size,
    }
  },
}
