import { supabase } from '@/lib/supabase'
import type { Database } from '@/lib/database.types'

// Mighty Friends (IT, migration 0298): the Mighty Wash cartoon. Episodes are rows in
// mf_episodes; their video, poster and scene stills are in the private `mighty-friends`
// bucket, read through short-lived links. RLS (mf_viewer) keeps both to the people who
// see the page.

type Row = Database['public']['Tables']['mf_episodes']['Row']
export type Scene = { t: number; path: string }
export type Episode = Omit<Row, 'scenes' | 'duration_seconds'> & { scenes: Scene[]; duration_seconds: number | null }

const BUCKET = 'mighty-friends'
// Long enough to watch an episode with a pause or two without the link running out.
const LINK_SECONDS = 6 * 60 * 60

function toEpisode(r: Row): Episode {
  const scenes = Array.isArray(r.scenes)
    ? (r.scenes as unknown[]).flatMap((s) => {
        const o = s as { t?: unknown; path?: unknown }
        return typeof o?.t === 'number' && typeof o?.path === 'string' ? [{ t: o.t, path: o.path }] : []
      })
    : []
  return { ...r, scenes, duration_seconds: r.duration_seconds == null ? null : Number(r.duration_seconds) }
}

export const mightyFriends = {
  // Newest first is how the page lists them; the first one is "Now showing".
  async episodes(): Promise<{ data: Episode[]; error: string | null }> {
    const { data, error } = await supabase.from('mf_episodes').select('*').order('number', { ascending: false })
    return { data: (data ?? []).map(toEpisode), error: error?.message ?? null }
  },

  // Short-lived links for the pictures and the video, by path. A path that can't be signed
  // (not uploaded yet) is left out.
  async links(paths: string[]): Promise<Record<string, string>> {
    const want = [...new Set(paths.filter(Boolean))]
    if (!want.length) return {}
    const { data } = await supabase.storage.from(BUCKET).createSignedUrls(want, LINK_SECONDS)
    const out: Record<string, string> = {}
    for (const d of data ?? []) if (d.path && d.signedUrl && !d.error) out[d.path] = d.signedUrl
    return out
  },
}
