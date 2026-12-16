import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { IdCard, LayoutGrid, List, Users } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { LocationGate } from '@/components/layout/LocationGate'
import { StatCardRow } from '@/components/data/StatCardRow'
import { WeatherOutlook } from '@/components/data/WeatherOutlook'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { EmptyState } from '@/components/ui/EmptyState'
import { shortDate } from '@/lib/format'
import { useLocations } from '@/lib/locations'
import { useSectionAllowed } from '@/lib/usePermissions'
import { employees, type Employee } from '@/lib/queries/people'
import { listAllLocations, type LocationFull } from '@/lib/queries/account'
import { BadgeChips } from '@/components/ui/BadgeChips'
import { badges as badgesQ, badgesFor, type AutoBadgeInput, type EmployeeBadge } from '@/lib/queries/badges'
import { training } from '@/lib/queries/training'
import { InviteModal } from '@/features/settings/team/InviteModal'
import { EmployeeModal } from './EmployeeModal'
import { EmployeeCardModal } from './EmployeeCardModal'
import { EmployeeCardFace, WeekStrip } from './EmployeeCardFace'
import { employeeCards, type EmployeeCard } from '@/lib/queries/employeeCards'
import { availabilitySummary, cardChips, isEmptyCard } from '@/lib/employeeCard'

type View = 'list' | 'cards'
const VIEW_KEY = 'employees.view'
const readView = (): View => (localStorage.getItem(VIEW_KEY) === 'cards' ? 'cards' : 'list')

function Inner({ locationId }: { locationId: string }) {
  const { activeLocation } = useLocations()
  const canEdit = useSectionAllowed('/app/employees#hr')
  const [rows, setRows] = useState<Employee[]>([])
  const [locations, setLocations] = useState<LocationFull[]>([])
  const [loading, setLoading] = useState(true)
  const [showInactive, setShowInactive] = useState(false)
  const [editing, setEditing] = useState<Employee | null>(null)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [cards, setCards] = useState<Map<string, EmployeeCard>>(new Map())
  const [cardFor, setCardFor] = useState<Employee | null>(null)
  const [view, setView] = useState<View>(readView)
  const pickView = (v: View) => {
    setView(v)
    localStorage.setItem(VIEW_KEY, v)
  }
  const [awards, setAwards] = useState<EmployeeBadge[]>([])
  const [autoInput, setAutoInput] = useState<AutoBadgeInput>({
    onboardings: [],
    assignments: [],
    certifications: [],
  })

  const load = useCallback(async () => {
    setLoading(true)
    const [emp, locs, aw, onb, asg, cer, cardRes] = await Promise.all([
      employees.list(locationId),
      listAllLocations(),
      badgesQ.listAwards(),
      training.listOnboarding(),
      training.listAssignments(),
      training.listCertifications(),
      employeeCards.forLocation(locationId),
    ])
    setCards(cardRes.data)
    setRows((emp.data as Employee[] | null) ?? [])
    setLocations((locs.data as LocationFull[] | null) ?? [])
    setAwards((aw.data as unknown as EmployeeBadge[] | null) ?? [])
    setAutoInput({
      onboardings: (onb.data as unknown as AutoBadgeInput['onboardings'] | null) ?? [],
      assignments: (asg.data as unknown as AutoBadgeInput['assignments'] | null) ?? [],
      certifications: (cer.data as unknown as AutoBadgeInput['certifications'] | null) ?? [],
    })
    setLoading(false)
  }, [locationId])

  useEffect(() => { void load() }, [load])

  const visible = showInactive ? rows : rows.filter((r) => r.status === 'active')
  const active = rows.filter((r) => r.status === 'active').length

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Employees"
        subtitle="Your staff roster for schedules, time tracking, and HR."
        actions={canEdit ? (
          <Button onClick={() => setInviteOpen(true)}>
            Add team member
          </Button>
        ) : undefined}
      />

      <WeatherOutlook
        latitude={activeLocation?.latitude ?? null}
        longitude={activeLocation?.longitude ?? null}
      />

      <StatCardRow
        items={[
          { label: 'Active', value: active },
          { label: 'Inactive', value: rows.length - active },
          { label: 'Total', value: rows.length },
        ]}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-sm text-ink-muted">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
          Show inactive
        </label>
        <div className="inline-flex rounded-md border border-border bg-card p-0.5" role="group" aria-label="View">
          {([['list', List, 'List'], ['cards', LayoutGrid, 'Employee cards']] as const).map(([v, Icon, label]) => (
            <button
              key={v}
              type="button"
              onClick={() => pickView(v)}
              aria-pressed={view === v}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-sm ${view === v ? 'bg-accent-soft text-accent' : 'text-ink-muted hover:text-ink'}`}
            >
              <Icon className="size-4" /> {label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-ink-muted">Loading…</p>
      ) : visible.length === 0 ? (
        <EmptyState icon={Users} title="No employees yet" description="Add a team member to start building your roster. You can add them as an app user or as roster-only staff." action={canEdit ? <Button onClick={() => setInviteOpen(true)}>Add team member</Button> : undefined} />
      ) : view === 'cards' ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((e) => (
            <EmployeeCardFace
              key={e.id}
              name={`${e.first_name} ${e.last_name}`}
              position={e.job_role ?? e.role_title}
              card={cards.get(e.id) ?? null}
              href={`/app/employees/${e.id}`}
              onEdit={() => setCardFor(e)}
              className={e.status === 'active' ? undefined : 'opacity-60'}
            />
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-md border border-border bg-card">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-content text-left text-xs uppercase tracking-wide text-ink-muted">
              <tr>
                <th className="px-3 py-2.5 font-medium">Name</th>
                <th className="px-3 py-2.5 font-medium">Role</th>
                <th className="px-3 py-2.5 font-medium">Start date</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-3 py-2.5 font-medium">App access</th>
                <th className="px-3 py-2.5 font-medium">Employee card</th>
                <th className="px-3 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {visible.map((e) => (
                <tr key={e.id} className="border-t border-border hover:bg-content">
                  <td className="px-3 py-2.5">
                    <Link to={`/app/employees/${e.id}`} className="font-medium text-ink hover:text-accent">
                      {e.first_name} {e.last_name}
                    </Link>
                    <BadgeChips badges={badgesFor(e.id, awards, autoInput)} className="ml-1.5" />
                    {e.email && <p className="text-xs text-ink-muted">{e.email}</p>}
                  </td>
                  <td className="px-3 py-2.5 text-ink-muted">{e.role_title ?? '—'}</td>
                  <td className="px-3 py-2.5 text-ink-muted">{shortDate(e.start_date)}</td>
                  <td className="px-3 py-2.5">
                    <Badge tone={e.status === 'active' ? 'ok' : 'neutral'}>{e.status}</Badge>
                  </td>
                  <td className="px-3 py-2.5">
                    {e.user_id ? (
                      <Badge tone="accent">Yes</Badge>
                    ) : (
                      <span className="text-xs text-ink-subtle">No</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <CardCell card={cards.get(e.id) ?? null} onOpen={() => setCardFor(e)} />
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    {canEdit && <Button variant="ghost" size="sm" onClick={() => setEditing(e)}>Edit</Button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <InviteModal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        onCreated={load}
        locations={locations}
      />

      {cardFor && (
        <EmployeeCardModal
          employee={cardFor}
          card={cards.get(cardFor.id) ?? null}
          onClose={() => setCardFor(null)}
          onSaved={(card, jobRole) => {
            setCards((m) => new Map(m).set(card.employee_id, card))
            setRows((list) => list.map((x) => (x.id === card.employee_id ? { ...x, job_role: jobRole } : x)))
            setCardFor(null)
          }}
        />
      )}

      {editing && (
        <EmployeeModal
          locationId={locationId}
          existing={editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); void load() }}
        />
      )}
    </div>
  )
}

// The card in a table cell: the week strip and a line of what's set, or a prompt to fill it in.
function CardCell({ card, onOpen }: { card: EmployeeCard | null; onOpen: () => void }) {
  if (!card || isEmptyCard(card)) {
    return (
      <button type="button" onClick={onOpen} className="inline-flex items-center gap-1 text-xs text-ink-subtle hover:text-accent">
        <IdCard className="size-3.5" /> Fill in
      </button>
    )
  }
  const line = [availabilitySummary(card.availability), ...cardChips(card).slice(0, 2)].filter(Boolean).join(' · ')
  return (
    <button type="button" onClick={onOpen} className="flex w-40 flex-col gap-1 text-left" title="Open the employee card">
      <WeekStrip availability={card.availability} compact />
      {line && <span className="truncate text-[11px] text-ink-muted">{line}</span>}
    </button>
  )
}

export default function EmployeesPage() {
  return <LocationGate>{(locationId) => <Inner locationId={locationId} />}</LocationGate>
}
