import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { mi, type SetupProgress, type SetupSite } from '@/lib/queries/maintenanceInventory'
import { cn } from '@/lib/utils'
import { EQUIPMENT_BASE } from './equipment/format'
import { day, errText } from './format'
import { ErrorNote, Loading } from './ui'

// How far each site is from the goal: every machine logged with its install date, on the
// tunnel drawing, and every open work order tied to the machine it's about. Each number
// opens the screen that fixes it.

const BASE = '/app/maintenance-inventory'
const STEPS = 4
// A site has about 30 machines. Some have only their top brushes in so far: that isn't a list yet.
const LISTED = 10

// One point each: machines logged, all dated, drawing fully linked, no loose work orders.
function done(s: SetupSite): number {
  return [s.machines >= LISTED, s.machines >= LISTED && s.dated === s.counted, s.drawing && s.shapes > 0 && s.linked >= s.shapes, s.machines >= LISTED && s.unlinked === 0].filter(Boolean).length
}

export default function SetupPage() {
  const [d, setD] = useState<SetupProgress | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    mi.setupProgress().then((x) => { if (alive) setD(x) }).catch((e) => { if (alive) setError(errText(e)) })
    return () => { alive = false }
  }, [])
  const t = useMemo(() => {
    const sum = (k: 'machines' | 'counted' | 'dated' | 'shapes' | 'linked' | 'open_wos' | 'unlinked' | 'down') => (d?.sites ?? []).reduce((n, s) => n + s[k], 0)
    return { machines: sum('machines'), counted: sum('counted'), dated: sum('dated'), open: sum('open_wos'), unlinked: sum('unlinked'), down: sum('down'),
      withMachines: (d?.sites ?? []).filter((s) => s.machines >= LISTED).length, drawings: (d?.sites ?? []).filter((s) => s.drawing).length }
  }, [d])

  if (error) return <ErrorNote>{error}</ErrorNote>
  if (!d) return <Loading />
  const n = d.sites.length
  return (
    <div className="flex flex-col gap-5">
      <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Step n={1} title="Log every machine" at={t.withMachines} of={n} unit="sites have their machines in">
          Add them from <Link className="text-accent hover:underline" to={EQUIPMENT_BASE}>Equipment</Link>, or <Link className="text-accent hover:underline" to={`${BASE}/import`}>import a spreadsheet</Link>.
        </Step>
        <Step n={2} title="Set install dates" at={t.dated} of={t.counted} unit="machines have one">
          Once it has a date, a machine counts every car the register rings up. In Equipment, tap Select, then Install date to set many at once.
        </Step>
        <Step n={3} title="Draw the tunnels" at={t.drawings} of={n} unit="sites have a drawing">
          Each shape linked to its machine shows whether it's running. Start in <Link className="text-accent hover:underline" to={`${BASE}/tunnel`}>Tunnel</Link>.
        </Step>
        <Step n={4} title="Tie work orders to machines" at={t.open - t.unlinked} of={t.open} unit="open ones are sorted">
          <Link className="text-accent hover:underline" to={`${BASE}/work-orders?show=loose`}>Go through the rest</Link>. Most come with a likely machine to tap.
        </Step>
      </ol>

      {d.unassigned_wos > 0 && (
        <p className="rounded-md bg-warn-soft px-3 py-2 text-sm text-warn">
          {d.unassigned_wos} open work order{d.unassigned_wos === 1 ? '' : 's'} came from MaintainX without a site. <Link className="font-medium underline" to={`${BASE}/work-orders?show=nosite`}>Pick the site</Link>.
        </p>
      )}

      <div className="overflow-x-auto rounded-md border border-border bg-card">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="bg-content text-left text-xs text-ink-muted">
            <tr>
              <th className="px-3 py-2 font-medium">Site</th>
              <th className="px-3 py-2 font-medium">Done</th>
              <th className="px-3 py-2 text-right font-medium">Machines</th>
              <th className="px-3 py-2 text-right font-medium">Install dates</th>
              <th className="px-3 py-2 text-right font-medium">Tunnel drawing</th>
              <th className="px-3 py-2 text-right font-medium">Work orders with no machine</th>
              <th className="px-3 py-2 text-right font-medium">Down now</th>
              <th className="px-3 py-2 text-right font-medium">Car counts from</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {d.sites.map((s) => {
              const k = done(s)
              return (
                <tr key={s.id} className="hover:bg-content/60">
                  <td className="px-3 py-2 font-medium text-ink">{s.name}</td>
                  <td className="px-3 py-2">
                    <span className="flex items-center gap-2" title={`${k} of ${STEPS} steps done`}>
                      <span className="flex gap-0.5" aria-hidden>{Array.from({ length: STEPS }, (_, i) => <span key={i} className={cn('h-2 w-4 rounded-sm', i < k ? 'bg-ok' : 'bg-border')} />)}</span>
                      <span className="text-xs tabular-nums text-ink-muted">{k}/{STEPS}</span>
                    </span>
                  </td>
                  <Cell to={`${EQUIPMENT_BASE}?site=${s.id}`} good={s.machines >= LISTED}>{s.machines || 'None'}</Cell>
                  <Cell to={`${EQUIPMENT_BASE}?site=${s.id}&usage=unset`} good={s.counted > 0 && s.dated === s.counted}>{s.counted ? `${s.dated} of ${s.counted}` : '–'}</Cell>
                  <Cell to={`${BASE}/tunnel?site=${s.id}`} good={s.drawing && s.linked >= s.shapes}>{s.drawing ? `${s.linked} of ${s.shapes} linked` : 'None'}</Cell>
                  <Cell to={`${BASE}/work-orders?site=${s.id}&show=loose`} good={s.unlinked === 0}>{s.open_wos ? `${s.unlinked} of ${s.open_wos}` : '–'}</Cell>
                  <Cell to={`${EQUIPMENT_BASE}?site=${s.id}&status=down&level=all`} good={s.down === 0}>{s.down || '–'}</Cell>
                  <td className="px-3 py-2 text-right tabular-nums text-ink-muted">{s.cars_from ? day(s.cars_from) : 'No counts'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-ink-subtle">
        Car counts come from the point of sale by day (DRB less test cars, plus FlexWash). A machine installed before a site's first count shows only the cars since then.
        {d.maintainx_sync ? ' Work orders still come in from MaintainX every hour.' : ' MaintainX is off: work orders are run here.'}
      </p>
    </div>
  )
}

function Step({ n, title, at, of, unit, children }: { n: number; title: string; at: number; of: number; unit: string; children: ReactNode }) {
  const pct = of ? Math.round((at / of) * 100) : 0
  return (
    <li className="flex flex-col gap-2 rounded-md border border-border bg-card p-3">
      <div className="text-sm font-semibold text-ink">{n}. {title}</div>
      <div>
        <div className="h-2 overflow-hidden rounded-full bg-border"><div className="h-full rounded-full bg-ok" style={{ width: `${pct}%` }} /></div>
        <div className="mt-1 text-xs tabular-nums text-ink-muted">{at.toLocaleString()} of {of.toLocaleString()} {unit}</div>
      </div>
      <p className="text-xs text-ink-muted">{children}</p>
    </li>
  )
}

function Cell({ to, good, children }: { to: string; good: boolean; children: ReactNode }) {
  return <td className="px-3 py-2 text-right tabular-nums"><Link to={to} className={cn('hover:underline', good ? 'text-ink-muted' : 'font-medium text-warn')}>{children}</Link></td>
}
