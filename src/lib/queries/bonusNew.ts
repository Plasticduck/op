import { supabase } from '@/lib/supabase'

// Bonus NEW: each month's requirements for GMs and what their bonus is worked out from
// (migrations 0305 and 0307). Reads and changes go through the database's own functions, which
// decide who may do what.

export type BonusDepartment = {
  id: string
  key: string
  name: string
  reviewers: string[]
  reviewer_names: string[]
  reviewer_note: string
  guidance: string
  open_question: string
  violation_department: string | null
  violation_types: string[] | null
  can_review: boolean
}
export type BonusRequirement = {
  id: string
  department_id: string
  text: string
  detail: string
  open_question: string
  checks: string[]
  parked: boolean // written down, but not on the list
}
export type MarkResult = 'not_met' | 'excused' | 'ok'
// 'disqualify' = substantiated fraud or intentional manipulation: the whole month's bonus is lost.
export type Severity = 'routine' | 'serious' | 'disqualify'
export type BonusMark = {
  requirement_id: string
  location_id: string
  result: MarkResult
  note: string
  severity: Severity | null
  fix: string
  fixed_on: string | null
  marked_by_name: string
  marked_at: string
}
export type MarkInput = { result: MarkResult | null; note: string; severity?: Severity; fix?: string; fixedOn?: string | null }
export type BonusRules = {
  conversion_tiers: { from: number; pay: number }[]
  conversion_minimum: number
  conversion_target: number
  audit_max: number
  audit_passing: number
  recharge_rate: number
  // Null = still to be decided.
  routine_cut: number | null
  serious_cut: number | null
  correction_days: number | null
  attention_fails: boolean | null
  audit_pick: 'latest' | 'lowest' | 'average' | null
}
// form: 2 is Site Audit NEW, the one that pays; 1 is the live Site Audits, which only feed the
// requirements Operator watches.
export type MonthAudit = { id: string; form: number; location_id: string; auditor: string | null; date: string; ratings: Record<string, string | null> }
export type SiteHours = {
  site: number
  hours: number
  gm_hours: number
  cars: number
  model_days: number
  model_hours: number | null
  hours_on_model_days: number | null
}
export type BonusMonth = {
  rules: BonusRules
  can_edit: boolean
  month_over: boolean
  departments: BonusDepartment[]
  requirements: BonusRequirement[]
  marks: BonusMark[]
  violations: { location_id: string; department: string | null; type: string; date: string }[]
  labor: { site: number; days: number; gm_days: number; missed_punches: number }[]
  no_cars: { site: number; days: number; dates: string[] }[]
  audits: MonthAudit[]
  recharges: { site: number; count: number; days: number; through: string }[]
  conversions: { location_id: string; pct: number }[]
  hours: SiteHours[] | null // null without labor access
}

export type RequirementInput = { id: string | null; departmentId: string; text: string; detail: string; openQuestion: string; onList: boolean }
export type Reviewer = { id: string; name: string }

const check = (error: { message: string } | null) => {
  if (error) throw new Error(error.message)
}

export const bonusNew = {
  async month(period: string): Promise<BonusMonth> {
    const { data, error } = await supabase.rpc('bonus_month', { p_period: period })
    check(error)
    return data as unknown as BonusMonth
  },
  // `result` null clears the mark.
  async mark(requirementId: string, locationId: string, period: string, m: MarkInput) {
    const { error } = await supabase.rpc('bonus_mark', {
      p_requirement: requirementId, p_location: locationId, p_period: period, p_result: m.result as string, p_note: m.note,
      p_severity: m.severity, p_fix: m.fix, p_fixed_on: m.fixedOn ?? undefined,
    })
    check(error)
  },
  async saveRules(rules: BonusRules) {
    const { error } = await supabase.rpc('bonus_rules_save', { p_rules: rules })
    check(error)
  },
  async saveRequirement(period: string, r: RequirementInput) {
    const { error } = await supabase.rpc('bonus_requirement_save', {
      p_id: r.id as string, p_department: r.departmentId, p_period: period, p_text: r.text, p_detail: r.detail,
      p_open_question: r.openQuestion, p_on_list: r.onList,
    })
    check(error)
  },
  async saveDepartment(id: string, reviewers: string[], note: string, openQuestion: string, guidance: string) {
    const { error } = await supabase.rpc('bonus_department_save', {
      p_department: id, p_reviewers: reviewers, p_reviewer_note: note, p_open_question: openQuestion,
      p_guidance: guidance,
    })
    check(error)
  },
  // Who can be put in charge of a department: anyone above an employee login.
  async people(): Promise<Reviewer[]> {
    const { data, error } = await supabase.from('users').select('id, name, email, role').in('role', ['owner', 'manager']).order('name')
    check(error)
    return (data ?? []).map((u) => ({ id: u.id, name: u.name ? `${u.name} (${u.email})` : (u.email ?? '') }))
  },
}
