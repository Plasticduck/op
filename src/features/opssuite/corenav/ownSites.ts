import { siteNumber } from '@/lib/queries/sitePerformance'
import type { SitePoint } from '@/lib/sitePoints'
import { miles } from './geo'

// Operator's own locations on CoreNav's map. CoreNav marks the Mighty Wash sites it knows
// about, but a site just added in Operator is missing there, or still shows as the car wash
// it was before Mighty Wash took it over ("Splash Bros Xpress" is MW37).

type Wash = { id: string; name: string; lat: number; lng: number; mw: boolean; closed: boolean }

const SAME_PLACE_MI = 0.1

// adopt: CoreNav's washes that are really ours, by id, with our name for each.
// missing: our addresses CoreNav has nothing for.
export function matchOwnSites(washes: Wash[], own: SitePoint[]): { adopt: Map<string, string>; missing: SitePoint[] } {
  const adopt = new Map<string, string>()
  const missing: SitePoint[] = []
  const known = new Set(washes.filter((w) => w.mw).map((w) => Number(/#\s*(\d+)/.exec(w.name)?.[1] ?? NaN)))
  for (const p of own) {
    const n = siteNumber(p.name)
    // Matched by number first: CoreNav's pin for a site can be a little way from ours.
    if (p.main && n != null && known.has(n)) continue
    let best: Wash | null = null
    let bestMi = SAME_PLACE_MI
    let marked = false
    for (const w of washes) {
      if (w.closed || Math.abs(w.lat - p.lat) > 0.002 || Math.abs(w.lng - p.lng) > 0.003) continue
      const mi = miles(p.lat, p.lng, w.lat, w.lng)
      if (mi > SAME_PLACE_MI) continue
      if (w.mw) { marked = true; break }
      if (mi <= bestMi && !adopt.has(w.id)) { best = w; bestMi = mi }
    }
    if (marked) continue
    if (best) adopt.set(best.id, p.name)
    else missing.push(p)
  }
  return { adopt, missing }
}
