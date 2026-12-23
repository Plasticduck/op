import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { EmptyState } from '@/components/ui/EmptyState'
import { Button } from '@/components/ui/Button'
import { useCompany } from '@/lib/company'
import { useLocations } from '@/lib/locations'
import { groupByRegions, resolveRegions } from '@/lib/regions'
import { compareLocationName } from '@/lib/utils'
import { bonusNew, type BonusMonth } from '@/lib/queries/bonusNew'
import { gmName, type Site } from './logic'
import { FIRST_PERIOD, Requirements, type RequirementActions } from './Requirements'

// Bonus NEW (/app/bonus-new, BONUS_NEW_EMAILS only): the new bonus setup, built
// here step by step while the current Bonuses page (/app/bonuses) stays as is.
// First step: the minimum requirements every GM has to meet (migration 0305).

const centralMonth = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).slice(0, 8) + '01'

export default function BonusNewPage() {
  const { locations } = useLocations()
  const { settings } = useCompany()
  const [lastPeriod] = useState(centralMonth)
  const [period, setPeriod] = useState(lastPeriod < FIRST_PERIOD ? FIRST_PERIOD : lastPeriod)
  const [loaded, setLoaded] = useState<{ period: string; month: BonusMonth } | null>(null)
  const [error, setError] = useState<string | null>(null)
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

  const sites = useMemo<Site[]>(() => {
    const sorted = [...locations].sort((a, b) => compareLocationName(a.name, b.name))
    return groupByRegions(sorted, resolveRegions(settings.regions)).flatMap((g) =>
      g.locations.map((l) => ({ id: l.id, name: l.name, region: g.region, gm: gmName(settings.siteManagers, l.id, period) })),
    )
  }, [locations, settings.regions, settings.siteManagers, period])

  const actions = useMemo<RequirementActions>(() => {
    const then = async (p: Promise<void>) => { await p; await load(period) }
    return {
      mark: (r, l, result, note) => then(bonusNew.mark(r, l, period, result, note)),
      signOff: (d, signed) => then(bonusNew.signOff(d, period, signed)),
      saveRequirement: (r) => then(bonusNew.saveRequirement(period, r)),
      saveDepartment: (id, reviewers, note, question) => then(bonusNew.saveDepartment(id, reviewers, note, question)),
      loadPeople: bonusNew.people,
    }
  }, [load, period])

  return (
    <div className="space-y-6">
      <PageHeader title="Bonus NEW" subtitle="Minimum requirements every GM has to meet to qualify for the month's bonus." />
      {error ? (
        <EmptyState
          icon={AlertTriangle}
          title="This page did not load"
          description={error}
          action={<Button variant="secondary" onClick={() => { setError(null); void load(period) }}>Try again</Button>}
        />
      ) : (
        <Requirements
          month={loaded?.period === period ? loaded.month : null}
          sites={sites}
          period={period}
          lastPeriod={lastPeriod}
          onPeriod={setPeriod}
          actions={actions}
        />
      )}
    </div>
  )
}
