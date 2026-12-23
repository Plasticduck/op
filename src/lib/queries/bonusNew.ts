import { supabase } from '@/lib/supabase'

// Bonus NEW: each month's minimum requirements for GMs (migration 0305). Reads and changes go
// through the database's own functions, which decide who may do what.

export type BonusDepartment = {
  id: string
  key: string
  name: string
  reviewers: string[]
  reviewer_names: string[]
  reviewer_note: string
  open_question: string
  violation_department: string | null
  violation_types: string[] | null
  can_review: boolean
  signed_by_name: string | null
  signed_at: string | null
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
export type MarkResult = 'not_met' | 'excused'
export type BonusMark = {
  requirement_id: string
  location_id: string
  result: MarkResult
  note: string
  marked_by_name: string
  marked_at: string
}
export type BonusMonth = {
  can_edit: boolean
  month_over: boolean
  departments: BonusDepartment[]
  requirements: BonusRequirement[]
  marks: BonusMark[]
  violations: { location_id: string; department: string | null; type: string; date: string }[]
  labor: { site: number; days: number; gm_days: number; missed_punches: number }[]
  no_cars: { site: number; days: number; dates: string[] }[]
  audits: { location_id: string; grade: string | null; score: number | null; failed: string[] | null; date: string }[]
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
  async mark(requirementId: string, locationId: string, period: string, result: MarkResult | null, note: string) {
    const { error } = await supabase.rpc('bonus_mark', {
      p_requirement: requirementId, p_location: locationId, p_period: period, p_result: result as string, p_note: note,
    })
    check(error)
  },
  async signOff(departmentId: string, period: string, signed: boolean) {
    const { error } = await supabase.rpc('bonus_signoff', { p_department: departmentId, p_period: period, p_signed: signed })
    check(error)
  },
  async saveRequirement(period: string, r: RequirementInput) {
    const { error } = await supabase.rpc('bonus_requirement_save', {
      p_id: r.id as string, p_department: r.departmentId, p_period: period, p_text: r.text, p_detail: r.detail,
      p_open_question: r.openQuestion, p_on_list: r.onList,
    })
    check(error)
  },
  async saveDepartment(id: string, reviewers: string[], note: string, openQuestion: string) {
    const { error } = await supabase.rpc('bonus_department_save', {
      p_department: id, p_reviewers: reviewers, p_reviewer_note: note, p_open_question: openQuestion,
    })
    check(error)
  },
  // Who can be asked to sign off: anyone above an employee login.
  async people(): Promise<Reviewer[]> {
    const { data, error } = await supabase.from('users').select('id, name, email, role').in('role', ['owner', 'manager']).order('name')
    check(error)
    return (data ?? []).map((u) => ({ id: u.id, name: u.name ? `${u.name} (${u.email})` : (u.email ?? '') }))
  },
}
