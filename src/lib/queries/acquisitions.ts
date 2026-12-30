import { supabase } from '@/lib/supabase'

// Acquisitions (/app/acquisitions): the playbook for buying a wash, a row per phase
// (migration 0321). Anyone with the page reads it; the super admin, and Admins with the
// page, change it.

export type PlaybookSection = { title: string; items: string[] }
export type PhaseDraft = {
  title: string
  purpose: string
  ledBy: string
  timing: string
  sections: PlaybookSection[]
  questions: string[] // still to decide
}
export type Phase = PhaseDraft & { id: string; sort: number; updatedAt: string; updatedBy: string | null }

const DENIED = "You don't have permission to change the playbook."
const fail = (e: { code?: string; message: string }) =>
  new Error(e.code === '42501' ? DENIED : e.message || "That couldn't be saved. Try again.")

export const acquisitionPlaybook = {
  async list(): Promise<Phase[]> {
    const { data, error } = await supabase
      .from('acquisition_playbook')
      .select('id, sort, title, purpose, led_by, timing, sections, questions, updated_at, editor:users(name)')
      .order('sort')
    if (error) throw new Error(error.message)
    return (data ?? []).map((r) => ({
      id: r.id,
      sort: r.sort,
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
    const row = { title: d.title, purpose: d.purpose, led_by: d.ledBy, timing: d.timing, sections: d.sections, questions: d.questions }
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
    const { data, error } = await supabase.from('acquisition_playbook').update({ sort }).eq('id', id).select('id')
    if (error) throw fail(error)
    if (!data?.length) throw new Error("The phase wasn't moved. Refresh and try again.")
  },

  async remove(id: string): Promise<void> {
    const { data, error } = await supabase.from('acquisition_playbook').delete().eq('id', id).select('id')
    if (error) throw fail(error)
    if (!data?.length) throw new Error("The phase wasn't deleted. Refresh and try again.")
  },
}
