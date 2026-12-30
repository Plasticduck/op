import { supabase } from '@/lib/supabase'

// Acquisitions (/app/acquisitions): the playbook for taking over a wash we've bought, and a
// copy of it to check off for each one (migrations 0321-0322). Anyone with the page works an
// acquisition; the super admin, and Admins with the page, start them and change the playbook.

// 'review' is a gate review. 'notes' is good to know, with nothing to check off.
export type GroupKind = 'steps' | 'review' | 'notes'
export type PlaybookSection = {
  title: string
  kind: GroupKind
  from: number | null // days, where Day 1 is the takeover and 0 the day before it
  to: number | null
  owner: string
  milestone: string
  items: string[]
}
export type PhaseDraft = {
  title: string
  stage: string
  purpose: string
  ledBy: string
  timing: string
  sections: PlaybookSection[]
  questions: string[] // still to decide
}
export type Phase = PhaseDraft & { id: string; sort: number; updatedAt: string; updatedBy: string | null }

export type Target = { metric: string; often: string; target90: string; target180: string; baseline: string; day90: string; day180: string }
export type RiskLevel = 'high' | 'medium' | 'low'
export type RiskStatus = 'watching' | 'happening' | 'closed'
export type Risk = { risk: string; level: RiskLevel; plan: string; owner: string; status: RiskStatus; note: string }
export type Guide = { targets: Target[]; risks: Risk[] }

export type AcquisitionDetails = { name: string; town: string; oldName: string; manager: string; dayOne: string | null }
export type Acquisition = AcquisitionDetails & Guide & { id: string; done: boolean }
export type StepStatus = 'open' | 'done' | 'skipped'
export type Step = { id: string; groupId: string; sort: number; text: string; status: StepStatus; note: string; markedAt: string | null; markedBy: string | null }
export type Group = Omit<PlaybookSection, 'items'> & {
  id: string
  acquisitionId: string
  phase: number
  phaseTitle: string
  phaseStage: string
  phasePurpose: string
  notes: string[]
  steps: Step[]
}

const fail = (e: { code?: string; message: string }) =>
  new Error(e.code === '42501' ? "You don't have permission to change that." : e.message || "That couldn't be saved. Try again.")
// A change that touches no row isn't an error to the database, but it wasn't saved either.
const landed = ({ data, error }: { data: unknown[] | null; error: { code?: string; message: string } | null }) => {
  if (error) throw fail(error)
  if (!data?.length) throw new Error("That wasn't saved. Refresh the page and try again.")
}

export const acquisitionPlaybook = {
  async list(): Promise<Phase[]> {
    const { data, error } = await supabase
      .from('acquisition_playbook')
      .select('id, sort, stage, title, purpose, led_by, timing, sections, questions, updated_at, editor:users(name)')
      .order('sort')
    if (error) throw new Error(error.message)
    return (data ?? []).map((r) => ({
      id: r.id,
      sort: r.sort,
      stage: r.stage,
      title: r.title,
      purpose: r.purpose,
      ledBy: r.led_by,
      timing: r.timing,
      sections: r.sections as unknown as PlaybookSection[],
      questions: r.questions as unknown as string[],
      updatedAt: r.updated_at,
      updatedBy: r.editor?.name ?? null,
    }))
  },

  // Returns the phase's id. An edit only goes through on the version it was made from, so two
  // people can't quietly undo each other.
  async save(from: Phase | null, d: PhaseDraft, sortIfNew: number): Promise<string> {
    const row = { title: d.title, stage: d.stage, purpose: d.purpose, led_by: d.ledBy, timing: d.timing, sections: d.sections, questions: d.questions }
    const table = supabase.from('acquisition_playbook')
    const { data, error } = await (from
      ? table.update(row).eq('id', from.id).eq('updated_at', from.updatedAt)
      : table.insert({ ...row, sort: sortIfNew })
    ).select('id')
    if (error) throw fail(error)
    if (!data?.length) throw new Error("That wasn't saved, because someone else changed this phase while you had it open. Copy what you typed, close this and open it again.")
    return data[0].id
  },

  async move(id: string, sort: number): Promise<void> {
    landed(await supabase.from('acquisition_playbook').update({ sort }).eq('id', id).select('id'))
  },

  async remove(id: string): Promise<void> {
    landed(await supabase.from('acquisition_playbook').delete().eq('id', id).select('id'))
  },

  async guide(): Promise<Guide> {
    const { data, error } = await supabase.from('acquisition_playbook_guide').select('targets, risks').maybeSingle()
    if (error) throw new Error(error.message)
    return { targets: (data?.targets ?? []) as unknown as Target[], risks: (data?.risks ?? []) as unknown as Risk[] }
  },

  async saveGuide(change: Partial<Guide>): Promise<void> {
    landed(await supabase.from('acquisition_playbook_guide').upsert(change, { onConflict: 'account_id' }).select('account_id'))
  },
}

const STEP = 'id, group_id, sort, text, status, note, marked_at, marker:users(name)'
type StepRow = { id: string; group_id: string; sort: number; text: string; status: string; note: string; marked_at: string | null; marker: { name: string } | null }
const toStep = (r: StepRow): Step => ({
  id: r.id, groupId: r.group_id, sort: r.sort, text: r.text, status: r.status as StepStatus, note: r.note, markedAt: r.marked_at, markedBy: r.marker?.name ?? null,
})

export const acquisitions = {
  async list(): Promise<Acquisition[]> {
    const { data, error } = await supabase
      .from('acquisitions')
      .select('id, name, town, old_name, manager, day_one, done, scorecard, risks')
      .is('removed_at', null)
      .order('created_at', { ascending: false })
    if (error) throw new Error(error.message)
    return (data ?? []).map((r) => ({
      id: r.id, name: r.name, town: r.town, oldName: r.old_name, manager: r.manager, dayOne: r.day_one, done: r.done,
      targets: r.scorecard as unknown as Target[], risks: r.risks as unknown as Risk[],
    }))
  },

  // Every group with its steps, in order: one acquisition's, or all of them. An acquisition has
  // about 130 steps and one call returns 1,000 rows, so the steps are read in pages.
  async groups(acquisitionId?: string): Promise<Group[]> {
    const read = async <T,>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) => {
      const out: T[] = []
      for (let from = 0; ; from += 1000) {
        const { data, error } = await page(from, from + 999)
        if (error) throw new Error(error.message)
        out.push(...(data ?? []))
        if ((data ?? []).length < 1000) return out
      }
    }
    const [groups, steps] = await Promise.all([
      read((from, to) => {
        const q = supabase.from('acquisition_groups').select('*').order('phase').order('sort').order('id').range(from, to)
        return acquisitionId ? q.eq('acquisition_id', acquisitionId) : q
      }),
      read<StepRow>((from, to) => {
        const q = supabase.from('acquisition_steps').select(STEP).order('sort').order('id').range(from, to)
        return acquisitionId ? q.eq('acquisition_id', acquisitionId) : q
      }),
    ])
    const byGroup = new Map<string, Step[]>()
    for (const s of steps) byGroup.set(s.group_id, [...(byGroup.get(s.group_id) ?? []), toStep(s)])
    return groups.map((g) => ({
      id: g.id, acquisitionId: g.acquisition_id, phase: g.phase, phaseTitle: g.phase_title, phaseStage: g.phase_stage, phasePurpose: g.phase_purpose,
      title: g.title, kind: g.kind as GroupKind, from: g.day_from, to: g.day_to, owner: g.owner, milestone: g.milestone,
      notes: g.notes as unknown as string[], steps: byGroup.get(g.id) ?? [],
    }))
  },

  async start(d: AcquisitionDetails): Promise<string> {
    const { data, error } = await supabase.rpc('acquisition_start', {
      p_name: d.name, p_town: d.town, p_old_name: d.oldName, p_manager: d.manager,
      // The generated type leaves out that the date may be empty.
      p_day_one: d.dayOne as string,
    })
    if (error) throw fail(error)
    return data
  },

  async saveDetails(id: string, d: AcquisitionDetails & { done: boolean }): Promise<void> {
    landed(await supabase.from('acquisitions')
      .update({ name: d.name, town: d.town, old_name: d.oldName, manager: d.manager, day_one: d.dayOne, done: d.done }).eq('id', id).select('id'))
  },

  async remove(id: string): Promise<void> {
    landed(await supabase.from('acquisitions').update({ removed_at: new Date().toISOString() }).eq('id', id).select('id'))
  },

  async saveGuide(id: string, change: Partial<Guide>): Promise<void> {
    landed(await supabase.from('acquisitions')
      .update({ ...(change.targets && { scorecard: change.targets }), ...(change.risks && { risks: change.risks }) }).eq('id', id).select('id'))
  },

  async saveGroup(id: string, d: { owner: string; from: number | null; to: number | null; milestone: string }): Promise<void> {
    landed(await supabase.from('acquisition_groups').update({ owner: d.owner, day_from: d.from, day_to: d.to, milestone: d.milestone }).eq('id', id).select('id'))
  },

  async saveStep(id: string, change: Partial<Pick<Step, 'text' | 'status' | 'note'>>): Promise<Step> {
    const { data, error } = await supabase.from('acquisition_steps').update(change).eq('id', id).select(STEP)
    landed({ data, error })
    return toStep(data![0])
  },

  async addStep(group: Group, text: string): Promise<Step> {
    const sort = Math.max(0, ...group.steps.map((s) => s.sort)) + 1
    const { data, error } = await supabase.from('acquisition_steps')
      .insert({ group_id: group.id, acquisition_id: group.acquisitionId, sort, text }).select(STEP)
    landed({ data, error })
    return toStep(data![0])
  },

  async removeStep(id: string): Promise<void> {
    landed(await supabase.from('acquisition_steps').delete().eq('id', id).select('id'))
  },
}
