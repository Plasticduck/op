import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { format, parseISO, subMonths } from 'date-fns'
import { PageHeader } from '@/components/layout/PageHeader'
import { EmptyState } from '@/components/ui/EmptyState'
import { Button } from '@/components/ui/Button'
import { useCompany } from '@/lib/company'
import { useManagedLocations } from '@/lib/locations'
import { groupByRegions, resolveRegions } from '@/lib/regions'
import { compareLocationName } from '@/lib/utils'
import { bonusNew, type BonusMonth } from '@/lib/queries/bonusNew'
import { gmBonus } from '@/lib/queries/gmBonus'
import { fetchSitePerformance, siteNumber } from '@/lib/queries/sitePerformance'
import { gmName, type Site } from './logic'
import type { BacktestData } from './backtest'
import { BonusViews, FIRST_PERIOD, type BonusActions } from './BonusViews'

// Bonus NEW (/app/bonus-new, BONUS_NEW_EMAILS only): the new bonus setup, built
// here step by step while the current Bonuses page (/app/bonuses) stays as is.
// The minimum requirements by department (0305), verified by the site's Regional Manager (0311),
// and the pay they qualify a GM for (0307).

const centralMonth = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).slice(0, 8) + '01'

export default function BonusNewPage() {
  const locations = useManagedLocations()
  const { settings } = useCompany()
  const [lastPeriod] = useState(centralMonth)
  const [period, setPeriod] = useState(lastPeriod < FIRST_PERIOD ? FIRST_PERIOD : lastPeriod)
  const [loaded, setLoaded] = useState<{ period: string; month: BonusMonth } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [live, setLive] = useState<{ conversion: Map<number, number> | null; failed: boolean }>({ conversion: null, failed: false })
  const latest = useRef(period)

  const load = useCallback(async (p: string) => {
    latest.current = p
    try {
      const month = await bonusNew.month(p)
      if (latest.current !== p) return // moved to another month meanwhile
      setLoaded({ period: p, month })
      setError(null)
    } catch (e) {
      if (latest.current === p) setError(e instanceof Error ? e.message : 'This page did not load.')
    }
  }, [])
  useEffect(() => { void load(period) }, [load, period])

  // Conversion for the month under way comes from Site Performance; a finished month's is entered by hand.
  useEffect(() => {
    let on = true
    fetchSitePerformance().then((feed) => {
      if (!on) return
      const conversion = new Map<number, number>()
      for (const [name, s] of Object.entries(feed.rinsed?.sites ?? {})) {
        const n = siteNumber(name)
        if (n != null && s.avg_to_date != null) conversion.set(n, s.avg_to_date)
      }
      setLive({ conversion, failed: conversion.size === 0 })
    }, () => { if (on) setLive({ conversion: null, failed: true }) })
    return () => { on = false }
  }, [])

  const gmAt = useCallback((siteId: string, p: string) => gmName(settings.siteManagers, siteId, p), [settings.siteManagers])
  const loadBacktest = useCallback(async (): Promise<BacktestData> => {
    const periods = [3, 2, 1].map((n) => format(subMonths(parseISO(lastPeriod), n), 'yyyy-MM-01'))
    const [months, gmMonths, gmBases] = await Promise.all([Promise.all(periods.map((p) => bonusNew.month(p))), gmBonus.allMonths(), gmBonus.allBaselines()])
    if (gmMonths.error || gmBases.error) throw new Error((gmMonths.error ?? gmBases.error)!.message)
    return { periods: periods.map((p, i) => ({ period: p, month: months[i] })), gmMonths: gmMonths.data, gmBases: gmBases.data }
  }, [lastPeriod])

  const sites = useMemo<Site[]>(() => {
    const sorted = [...locations].sort((a, b) => compareLocationName(a.name, b.name))
    return groupByRegions(sorted, resolveRegions(settings.regions)).flatMap((g) =>
      g.locations.map((l) => ({ id: l.id, name: l.name, region: g.region, gm: gmAt(l.id, period) })),
    )
  }, [locations, settings.regions, gmAt, period])

  const actions = useMemo<BonusActions>(() => {
    const then = async (p: Promise<void>) => { await p; await load(period) }
    return {
      mark: (r, l, m) => then(bonusNew.mark(r, l, period, m)),
      saveRules: (r) => then(bonusNew.saveRules(r)),
      saveRequirement: (r) => then(bonusNew.saveRequirement(period, r)),
      saveDepartment: (...a) => then(bonusNew.saveDepartment(...a)),
    }
  }, [load, period])

  return (
    <div className="space-y-6">
      <PageHeader title="Bonus NEW" subtitle="The Regional Manager verifies who qualifies. Conversion, the site audit and recharges decide how much." />
      {error ? (
        <EmptyState
          icon={AlertTriangle}
          title="This page did not load"
          description={error}
          action={<Button variant="secondary" onClick={() => { setError(null); void load(period) }}>Try again</Button>}
        />
      ) : (
        <BonusViews
          month={loaded?.period === period ? loaded.month : null}
          sites={sites}
          period={period}
          lastPeriod={lastPeriod}
          liveConversion={live.conversion}
          liveFailed={live.failed}
          onPeriod={setPeriod}
          actions={actions}
          loadBacktest={loadBacktest}
          gmAt={gmAt}
        />
      )}
    </div>
  )
}
