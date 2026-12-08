import { fmtKpi, fmtPct, monthName, type Cell, type Period, type PeriodVal, type SiteRow, type Windows } from './logic'
import type { KpiKey, Status, Targets } from './targets'

// Dashboard - NEW: what each KPI is called and how it is counted, the status
// colors, and the small text under a number. Kept out of the component files
// so React fast refresh keeps working.

export const KPI_META: Record<KpiKey, { title: string; how: (t: Targets) => string }> = {
  conversion: {
    title: 'Conversion',
    how: () => "Memberships sold out of the retail washes where one could be sold, from the Site Performance feed. MTD is the month-to-date rate; T30 averages the last 30 days' daily rates.",
  },
  churn: {
    title: 'Churn',
    how: () => "Last full month's churn (voluntary plus credit card), DRB and FlexWash members, from the Site Performance feed. The arrow compares it with the month before.",
  },
  cars: {
    title: 'Cars Washed',
    how: () => "Cars washed, counted as Site Performance counts them, against the FP&A model's Total Cars forecast for the same days (each month's forecast spread evenly over its days).",
  },
  retail: {
    title: 'Retail Opps.',
    how: () => "Retail (non-member) washes from FlexWash's single-wash counts, against the FP&A model's Retail Cars forecast for the same days. Sites still on SiteWatch don't split retail from member washes, so they show none.",
  },
  labor: {
    title: 'Labor Hrs / Day',
    how: (t) => `Average labor hours a day from iSolved punches (GMs included), against the hours that day's cars earn: cars washed ÷ ${t.cplh.express} cars per labor hour at Express sites, ÷ ${t.cplh.flex} at Flex/Interior sites. Change those in Targets.`,
  },
  workOrders: {
    title: 'Work Orders',
    how: () => 'Work orders open now (open, in progress or on hold) at the site. New: work orders created in the period, whatever their status now.',
  },
  clockErrors: {
    title: 'Clock Errors',
    how: () => 'Unpaired punches (a missed clock-in or clock-out) that still show in iSolved for the period, from the Site Performance feed. One clears once the punch is fixed in iSolved.',
  },
}

export const TONE: Record<Status, string> = {
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  danger: 'bg-danger-soft text-danger',
  none: 'bg-content text-ink',
}
export const DOT: Record<Status, string> = { ok: 'bg-ok', warn: 'bg-warn', danger: 'bg-danger', none: 'bg-ink-subtle' }

export type CellExtras = { churnMonth: string | null; churnPrevMonth: string | null; prevChurn: number | null; newWos: PeriodVal }

// The small line under a cell's number.
export function subLine(kpi: KpiKey, cell: Cell, x: CellExtras): string {
  if (kpi === 'churn') {
    return `${monthName(x.churnMonth)} ${fmtKpi('churn', cell.value.t30)} | ${monthName(x.churnPrevMonth)} ${fmtKpi('churn', x.prevChurn)}`
  }
  if (kpi === 'workOrders') return `New: MTD ${fmtKpi('workOrders', x.newWos.mtd)} | T30 ${fmtKpi('workOrders', x.newWos.t30)}`
  return `MTD ${fmtKpi(kpi, cell.value.mtd)} | T30 ${fmtKpi(kpi, cell.value.t30)}`
}

// "92% of fcst" / "104% of alloc" for the KPIs measured against something.
export function baseText(kpi: KpiKey, cell: Cell, period: Period): string | null {
  if (kpi !== 'cars' && kpi !== 'retail' && kpi !== 'labor') return null
  const s = cell.score[period]
  if (s == null) return null
  return `${fmtPct(s)} of ${kpi === 'labor' ? 'alloc.' : 'fcst'}`
}

export type DrillCtx = {
  windows: Windows
  period: Period
  targets: Targets
  churnMonth: string | null
  churnPrevMonth: string | null
  totals: Record<KpiKey, Cell>
}

export const extrasFor = (row: SiteRow, ctx: DrillCtx): CellExtras => ({
  churnMonth: ctx.churnMonth,
  churnPrevMonth: ctx.churnPrevMonth,
  prevChurn: row.churn?.prevTotal ?? null,
  newWos: row.newWos,
})

