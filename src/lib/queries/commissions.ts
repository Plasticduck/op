import { supabase } from '@/lib/supabase'
import { fnErrorMessage } from '@/lib/fnError'
import type { CommissionSale, CommissionSystem } from '@/lib/commissions'

// New membership sales from FlexWash and SiteWatch for the Commissions page, through the
// flex-commissions edge function (kevan@washlyfe.com, or anyone granted the page). The
// whole company is too much for one call, so it's read in pieces here and put together.

const SYSTEM_NAME: Record<CommissionSystem, string> = { flexwash: 'FlexWash', sitewatch: 'SiteWatch' }
const MAX_DAYS = 186
const WASHES_PER_CALL = 7

export type CommissionData = {
  start: string
  end: string
  through: string // recharges are counted up to this day
  sales: CommissionSale[]
  sites: string[]
  problems: string[] // anything that couldn't be read, so the totals are short
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const { data, error } = await supabase.functions.invoke('flex-commissions', { body })
    if (!error && data && !(data as { error?: string }).error) return data as T
    const status = (error as { context?: { status?: number } } | null)?.context?.status ?? 0
    const refused = status >= 400 && status < 500
    if (refused || attempt >= 1) throw new Error(await fnErrorMessage(error, data, 'Could not load commissions.'))
    await new Promise((r) => setTimeout(r, 2000))
  }
}

async function eachOf<T>(items: T[], limit: number, fn: (t: T) => Promise<void>) {
  let i = 0
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) await fn(items[i++])
  }))
}

const addDays = (day: string, n: number) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10)
const message = (e: unknown) => (e instanceof Error ? e.message : 'Could not be read.')

function pieces(start: string, end: string, days: number): { start: string; end: string }[] {
  const out: { start: string; end: string }[] = []
  for (let s = start; s <= end; s = addDays(s, days)) {
    const e = addDays(s, days - 1)
    out.push({ start: s, end: e < end ? e : end })
  }
  return out
}

// Both systems keep their days in Central time.
export function centralToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

type Sites = { carWashes: { id: string; store: number }[]; sites: { store: number; site: string }[] }

async function flexwash(start: string, end: string, through: string, washes: Sites['carWashes'], problems: string[], step: (done: number, of: number) => void): Promise<CommissionSale[]> {
  const sales: CommissionSale[] = []
  const salePieces = pieces(start, end, 15)
  // Every car wash is searched for recharges even when the sale was elsewhere: some
  // members recharge at a different wash than the one that signed them up.
  const groups: string[][] = []
  for (let i = 0; i < washes.length; i += WASHES_PER_CALL) groups.push(washes.slice(i, i + WASHES_PER_CALL).map((w) => w.id))
  const rechargePieces = pieces(start, through, 62).flatMap((p) => groups.map((carWashIds) => ({ ...p, carWashIds })))
  const total = salePieces.length + rechargePieces.length
  let done = 0
  step(done, total)

  let unchecked = 0
  await eachOf(salePieces, 2, async (p) => {
    const r = await call<{ sales: CommissionSale[]; unchecked: number }>({ mode: 'flexwash_sales', ...p })
    for (const s of r.sales) sales.push(s)
    unchecked += r.unchecked
    step(++done, total)
  })
  if (unchecked) problems.push(`${unchecked.toLocaleString('en-US')} FlexWash ${unchecked === 1 ? "sale couldn't" : "sales couldn't"} be checked for an earlier SiteWatch plan, so a returning member may be counted as new.`)

  const first = new Map<string, string>()
  let failed = ''
  await eachOf(rechargePieces, 4, async (p) => {
    const vehicles = sales.filter((s) => s.key && !s.returning && s.day < p.end).map((s) => [s.key, s.day])
    try {
      const r = vehicles.length
        ? await call<{ first: Record<string, string> }>({ mode: 'flexwash_recharges', ...p, vehicles })
        : { first: {} }
      for (const [k, day] of Object.entries(r.first)) {
        const had = first.get(k)
        if (!had || day < had) first.set(k, day)
      }
    } catch (e) {
      failed = message(e)
    }
    step(++done, total)
  })
  if (failed) problems.push(`Some FlexWash recharges couldn't be read, so some payable sales may show as pending. Run the report again. (${failed})`)
  for (const s of sales) s.first = first.get(`${s.key}|${s.day}`) ?? null
  return sales
}

async function sitewatch(start: string, end: string, step: (done: number, of: number) => void): Promise<CommissionSale[]> {
  const sales: CommissionSale[] = []
  const parts = pieces(start, end, 31)
  let done = 0
  step(done, parts.length)
  await eachOf(parts, 2, async (p) => {
    const r = await call<{ sales: CommissionSale[] }>({ mode: 'sitewatch', ...p })
    for (const s of r.sales) sales.push(s)
    step(++done, parts.length)
  })
  return sales
}

// Every site in both systems: the page filters by site and system without asking again.
// If one system can't be read, the other still comes back, with the gap in `problems`.
export async function loadCommissions(start: string, end: string, onProgress: (text: string) => void): Promise<CommissionData> {
  if (!start || !end || start > end) throw new Error('Pick a start date on or before the end date.')
  if (addDays(start, MAX_DAYS) <= end) throw new Error('Pick a range of six months or less.')
  const today = centralToday()
  const through = end > today ? end : today

  const progress: Record<CommissionSystem, string> = { flexwash: 'starting', sitewatch: 'starting' }
  const step = (sys: CommissionSystem) => (done: number, of: number) => {
    progress[sys] = done >= of ? 'done' : `${done} of ${of}`
    onProgress(`${SYSTEM_NAME.flexwash}: ${progress.flexwash}, ${SYSTEM_NAME.sitewatch}: ${progress.sitewatch}`)
  }

  const { carWashes, sites } = await call<Sites>({ mode: 'sites' })
  const problems: string[] = []
  const [fw, sw] = await Promise.allSettled([
    flexwash(start, end, through, carWashes, problems, step('flexwash')),
    sitewatch(start, end, step('sitewatch')),
  ])
  if (fw.status === 'rejected' && sw.status === 'rejected') throw new Error(message(fw.reason))
  if (fw.status === 'rejected') problems.push(`FlexWash sales are missing from this report: ${message(fw.reason)}`)
  if (sw.status === 'rejected') problems.push(`SiteWatch sales are missing from this report: ${message(sw.reason)}`)

  const sales = [...(fw.status === 'fulfilled' ? fw.value : []), ...(sw.status === 'fulfilled' ? sw.value : [])]
  // Stores in number order, then any sale rung at headquarters.
  const listed = sites.map((s) => s.site)
  const extra = [...new Set(sales.map((s) => s.site))].filter((s) => !listed.includes(s)).sort()
  return { start, end, through, sales, sites: [...listed, ...extra], problems }
}
