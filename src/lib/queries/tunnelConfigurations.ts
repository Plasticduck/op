import { supabase } from '@/lib/supabase'
import type { Database, Json } from '@/lib/database.types'

// Maintenance > Tunnel Configuration (migration 0284): each site's tunnel layout on the
// blank express tunnel template, one row per site and tunnel, saved whole. The items are
// features/maintenance/tunnelconfig/layout.ts ConfigItem[]; read them through cleanItems.

type T = Database['public']['Tables']['tunnel_configurations']
export type TunnelConfigRow = T['Row'] & { updater: { name: string | null } | null }
export type TunnelConfigSave = Pick<T['Row'], 'name' | 'length_ft' | 'width_ft' | 'notes'> & { items: unknown[] }

// Someone else saved this tunnel (or added one with the same number) after it was opened.
export class TunnelConflictError extends Error {
  constructor() {
    super('Someone else saved this tunnel after you opened it. Reload to see their version, then make your changes again.')
  }
}

const COLS = '*, updater:updated_by(name)'
const asJson = (items: unknown[]) => items as unknown as NonNullable<Json>

export const tunnelConfigurations = {
  list: async (locationId: string): Promise<TunnelConfigRow[]> => {
    const { data, error } = await supabase.from('tunnel_configurations').select(COLS).eq('location_id', locationId).order('tunnel_no')
    if (error) throw error
    return (data ?? []) as unknown as TunnelConfigRow[]
  },
  create: async (row: TunnelConfigSave & { account_id: string; location_id: string; tunnel_no: number }): Promise<TunnelConfigRow> => {
    const { data, error } = await supabase.from('tunnel_configurations').insert({ ...row, items: asJson(row.items) }).select(COLS).single()
    if (error?.code === '23505') throw new TunnelConflictError()
    if (error) throw error
    return data as unknown as TunnelConfigRow
  },
  // Saves only over the version it started from; the database bumps the version.
  update: async (id: string, version: number, patch: TunnelConfigSave): Promise<TunnelConfigRow> => {
    const { data, error } = await supabase
      .from('tunnel_configurations')
      .update({ ...patch, items: asJson(patch.items) })
      .eq('id', id)
      .eq('version', version)
      .select(COLS)
      .maybeSingle()
    if (error) throw error
    if (!data) throw new TunnelConflictError()
    return data as unknown as TunnelConfigRow
  },
  remove: async (id: string) => {
    const { error } = await supabase.from('tunnel_configurations').delete().eq('id', id)
    if (error) throw error
  },
}
