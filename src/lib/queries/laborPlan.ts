import { supabase } from '@/lib/supabase'
import type { Database } from '@/lib/database.types'

// Mighty Wash labor planning (Kelly Spiller's handoff, docs/labor-planning/NOTES.md):
// the labor-plan function's forecast, staffing requirement and comparisons, plus the
// site rules and closures planners edit. Planners only (LABOR_PLANNER_EMAILS and
// auth_is_labor_planner() in SQL); totals only, no names or pay.

export const LABOR_PLANNER_EMAILS = ['kevan@washlyfe.com', 'kellyspiller@mighty-wash.com']
export const isLaborPlanner = (email: string | null | undefined) =>
  !!email && LABOR_PLANNER_EMAILS.includes(email.trim().toLowerCase())

export type WeatherKind = 'rain' | 'cold' | 'snow'
export type PlanSlot = {
  start: string
  need: number
  phase: 'prep' | 'opening' | 'service' | 'closing'
  cars: number | null
  why: string[]
  unconfirmed?: string
}
export type DayPlan = {
  date: string
  weekday: string
  status: 'past' | 'today' | 'future'
  closed: string | null
  holiday: string | null
  modeled: boolean
  rules_id: string | null
  forecast: {
    cars: number | null
    low: number | null
    upside: number | null
    sample_days: number
    excluded: { holiday: number; weather: number; postRain: number; closed: number }
    hourly: number[] | null
    hourly_upside: number[] | null
  }
  weather: {
    source: 'forecast' | 'observed' | null
    conditions: string | null
    temp_max: number | null
    precip_in: number | null
    kind: WeatherKind | null
    factor: number | null
    samples: number
    adjusted_cars: number | null
  }
  plan: {
    slots: PlanSlot[]
    upside: number[]
    weather_need: number[] | null
    coverage_hours: number
    lunch_relief: number
    allotted: number
    upside_allotted: number
    weather_allotted: number | null
    peak: number
    planned_cplh: number | null
    one_hour_peaks: string[]
  }
  span: string[]
  need: (number | null)[]
  scheduled: { shifts: number; people: number; net_hours: number; gross_hours: number; headcount: number[] } | null
  actual: {
    cars: number | null
    hourly: number[] | null
    partial: boolean
    hours: number | null
    gm_hours: number | null
    pto: number | null
    people: number | null
    headcount: number[] | null
    open_punches: number
    cplh: number | null
    synced_at: string | null
  }
  archived: { made_on: string; lead_days: number; baseline_cars: number; adjusted_cars: number | null; allotted_hours: number | null } | null
  notes: string[]
  warnings: string[]
}

export type SiteConfig = Database['public']['Tables']['labor_site_config']['Row']

export type LaborPlan = {
  site: number
  label: string
  zone: string
  today: string
  rules: (SiteConfig & {
    family_label: string
    market_label: string
    old_rm: { min: number | null; avg: number | null; max: number | null }
  }) | null
  weather_factors: Record<WeatherKind, { kind: WeatherKind; factor: number | null; samples: number }>
  days: DayPlan[]
  totals: {
    forecast_cars: number | null
    allotted_hours: number
    planned_cplh: number | null
    scheduled_net_hours: number | null
    scheduled_gross_hours: number | null
    matched_days: number
    matched_forecast_cars: number | null
    actual_cars: number | null
    car_variance: number | null
    hours_days: number
    actual_hours: number | null
    actual_gm_hours: number | null
    hours_allotted_on_those_days: number | null
    hour_variance: number | null
    actual_cplh: number | null
    missing: { forecast: string[]; actual_cars: string[]; actual_hours: string[] }
  }
  week_warnings: string[]
  sources: Record<string, string>
  error?: string
  message?: string
}

export const laborPlan = (site: number, start: string, end: string) =>
  supabase.functions.invoke<LaborPlan>('labor-plan', { body: { action: 'plan', site, start, end } })

export const FAMILY_LABEL: Record<string, string> = {
  standard_qc: 'Standard QC',
  qc_hdwt: 'QC + hand dry / wheel tire',
  qc_mvp: 'QC exterior (MVP, interiors later)',
  non_qc_small: 'Small-market non-QC',
  non_qc_larger: 'Larger non-QC',
  exclude: 'Not modeled',
}
export const MARKET_LABEL: Record<string, string> = {
  lubbock: 'Lubbock',
  permian: 'Permian Basin',
  new_mexico: 'New Mexico',
  central_tx: 'Central Texas',
  panhandle: 'Panhandle',
  big_country: 'Big Country',
}

// Site rules: a save is a new version (the table is append-only); the newest
// version effective on a date is the one in force.
export const siteConfigHistory = (site: number) =>
  supabase
    .from('labor_site_config')
    .select('*')
    .eq('site_number', site)
    .order('effective_from', { ascending: false })
    .order('created_at', { ascending: false })

export type SiteConfigInsert = Database['public']['Tables']['labor_site_config']['Insert']
export const saveSiteConfig = (row: SiteConfigInsert) => supabase.from('labor_site_config').insert(row).select('id').single()

export type Closure = Database['public']['Tables']['labor_closures']['Row']
export const closures = (from: string, to: string) =>
  supabase.from('labor_closures').select('*').gte('date', from).lte('date', to).order('date')
export const addClosure = (row: Database['public']['Tables']['labor_closures']['Insert']) =>
  supabase.from('labor_closures').insert(row)
export const removeClosure = (id: string) => supabase.from('labor_closures').delete().eq('id', id)

// "MW07" -> 7; other names (Spotless) aren't planned.
export const siteNumberOf = (name: string | null | undefined): number | null => {
  const m = /^MW(\d{1,2})$/i.exec((name ?? '').trim())
  return m ? Number(m[1]) : null
}
