import { supabase } from '@/lib/supabase'
import type { Database, Json } from '@/lib/database.types'
import { readCard, type CardFields } from '@/lib/employeeCard'

// Employee cards (migration 0292). RLS: Admins, and managers for their own sites'
// employees, read and write them; nobody else sees them.
type Row = Database['public']['Tables']['employee_cards']['Row']

export type EmployeeCard = CardFields & {
  employee_id: string
  updated_at: string
  updated_by_name: string | null
}

type RowWithUser = Row & { updater?: { name: string | null } | null }

function fromRow(r: RowWithUser): EmployeeCard {
  return { ...readCard(r), employee_id: r.employee_id, updated_at: r.updated_at, updated_by_name: r.updater?.name ?? null }
}

const COLUMNS = '*, updater:users!employee_cards_updated_by_fkey(name)'

export const employeeCards = {
  // Every card for one site's employees, by employee id.
  async forLocation(locationId: string): Promise<{ data: Map<string, EmployeeCard>; error: string | null }> {
    const { data, error } = await supabase
      .from('employee_cards')
      .select(COLUMNS + ', employees!inner(location_id)')
      .eq('employees.location_id', locationId)
    const map = new Map<string, EmployeeCard>()
    for (const r of (data ?? []) as unknown as RowWithUser[]) map.set(r.employee_id, fromRow(r))
    return { data: map, error: error?.message ?? null }
  },

  async get(employeeId: string): Promise<{ data: EmployeeCard | null; error: string | null }> {
    const { data, error } = await supabase.from('employee_cards').select(COLUMNS).eq('employee_id', employeeId).maybeSingle()
    return { data: data ? fromRow(data as unknown as RowWithUser) : null, error: error?.message ?? null }
  },

  // Saves the whole card. Who changed it and when are stamped by the database.
  async save(employeeId: string, card: CardFields): Promise<{ data: EmployeeCard | null; error: string | null }> {
    const { data, error } = await supabase
      .from('employee_cards')
      .upsert({
        employee_id: employeeId,
        availability: card.availability as NonNullable<Json>,
        employment: card.employment,
        min_week_hours: card.min_week_hours,
        max_week_hours: card.max_week_hours,
        max_days: card.max_days,
        preferred_shift: card.preferred_shift,
        also_positions: card.also_positions,
        can_open: card.can_open,
        can_close: card.can_close,
        notes: card.notes.trim(),
      }, { onConflict: 'employee_id' })
      .select(COLUMNS)
      .single()
    return { data: data ? fromRow(data as unknown as RowWithUser) : null, error: error?.message ?? null }
  },
}
