import { useEffect, useState } from 'react'
import { mi, type AssetRow } from '@/lib/queries/maintenanceInventory'

// A site's machines, each with its components under it.
export function useSiteMachines(siteId: string | null): AssetRow[] | null {
  const [got, setGot] = useState<{ site: string; rows: AssetRow[] } | null>(null)
  useEffect(() => {
    if (!siteId) return
    let alive = true
    void mi.assets(siteId).then((r) => { if (alive) setGot({ site: siteId, rows: r.filter((x) => x.status !== 'retired') }) }).catch(() => { if (alive) setGot({ site: siteId, rows: [] }) })
    return () => { alive = false }
  }, [siteId])
  return got && got.site === siteId ? got.rows : null
}
