// Dashboard - NEW: the KPIs, their targets and how a number becomes green, yellow
// or red. Targets are saved per account in company_settings.commandCenterTargets
// and edited on the page (Targets button); anything missing falls back to these.

export type KpiKey = 'conversion' | 'churn' | 'cars' | 'retail' | 'labor' | 'workOrders' | 'clockErrors'
export const KPI_KEYS: KpiKey[] = ['conversion', 'churn', 'cars', 'retail', 'labor', 'workOrders', 'clockErrors']

// good: the on-target edge; warn: the attention edge. Past warn needs intervention.
export type Band = { good: number; warn: number }
export type Targets = {
  conversion: Band // %, higher is better
  churn: Band // last month's total churn %, lower is better
  cars: Band // % of forecast, higher is better
  retail: Band // % of forecast, higher is better
  labor: Band // hours as % of allocation, lower is better
  workOrders: Band // open work orders, lower is better
  clockErrors: Band // unpaired punches in the period, lower is better
  // Allocation = cars washed / these cars per labor hour, by site format.
  cplh: { express: number; flex: number }
}

export const DEFAULT_TARGETS: Targets = {
  conversion: { good: 20, warn: 15 },
  churn: { good: 7, warn: 9 },
  cars: { good: 100, warn: 95 },
  retail: { good: 100, warn: 95 },
  labor: { good: 100, warn: 110 },
  workOrders: { good: 5, warn: 10 },
  clockErrors: { good: 0, warn: 2 },
  cplh: { express: 5.5, flex: 4 },
}

export const HIGHER_IS_BETTER: Record<KpiKey, boolean> = {
  conversion: true,
  churn: false,
  cars: true,
  retail: true,
  labor: false,
  workOrders: false,
  clockErrors: false,
}

export type Status = 'ok' | 'warn' | 'danger' | 'none'

export const STATUS_LABEL: Record<Status, string> = {
  ok: 'On target',
  warn: 'Attention',
  danger: 'Intervention',
  none: 'No target',
}

export function statusFor(kpi: KpiKey, score: number | null, t: Targets): Status {
  if (score == null || !Number.isFinite(score)) return 'none'
  const b = t[kpi]
  if (HIGHER_IS_BETTER[kpi]) return score >= b.good ? 'ok' : score >= b.warn ? 'warn' : 'danger'
  return score <= b.good ? 'ok' : score <= b.warn ? 'warn' : 'danger'
}

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)

// Saved targets over the defaults, keeping only real numbers.
export function mergeTargets(saved: unknown): Targets {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Record<string, Record<string, unknown> | undefined>
  const band = (k: KpiKey): Band => ({ good: num(s[k]?.good, DEFAULT_TARGETS[k].good), warn: num(s[k]?.warn, DEFAULT_TARGETS[k].warn) })
  return {
    conversion: band('conversion'),
    churn: band('churn'),
    cars: band('cars'),
    retail: band('retail'),
    labor: band('labor'),
    workOrders: band('workOrders'),
    clockErrors: band('clockErrors'),
    cplh: {
      express: num(s.cplh?.express, DEFAULT_TARGETS.cplh.express),
      flex: num(s.cplh?.flex, DEFAULT_TARGETS.cplh.flex),
    },
  }
}

// The target line a header shows, e.g. "Target ≥20%".
export function targetText(kpi: KpiKey, t: Targets): string {
  const b = t[kpi]
  switch (kpi) {
    case 'conversion': return `Target ≥${b.good}%`
    case 'churn': return `Target ≤${b.good}%`
    case 'cars':
    case 'retail': return 'vs. Forecast'
    case 'labor': return 'vs. Allocation'
    case 'workOrders': return 'Open'
    case 'clockErrors': return 'Unpaired punches'
  }
}
