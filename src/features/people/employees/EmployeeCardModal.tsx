import { useState } from 'react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/forms/Field'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { cn } from '@/lib/utils'
import { timeOfDay } from '@/lib/format'
import { JOB_ROLES, type JobRole } from '@/lib/jobRoles'
import { employees as empQ } from '@/lib/queries/people'
import { employeeCards, type EmployeeCard } from '@/lib/queries/employeeCards'
import {
  AI_MIN_SHIFT_HOURS, EMPLOYMENT_LABEL, EMPTY_CARD, SHIFT_LABEL, WEEKDAYS, windowHours,
  type CardFields, type DayWindow, type Employment, type PreferredShift, type Weekday,
} from '@/lib/employeeCard'

export type CardEmployee = { id: string; first_name: string; last_name: string; job_role: string | null; role_title: string | null }

// Half hours from 5 AM to 11:30 PM: a car wash's day, with room either side.
const TIMES: string[] = []
for (let m = 5 * 60; m <= 23 * 60 + 30; m += 30) TIMES.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`)

type Mode = 'any' | 'hours' | 'off'
const modeOf = (w: DayWindow | undefined): Mode => (!w ? 'any' : 'off' in w ? 'off' : 'hours')

export function EmployeeCardModal({
  employee,
  card,
  onClose,
  onSaved,
}: {
  employee: CardEmployee
  card: EmployeeCard | null
  onClose: () => void
  onSaved: (card: EmployeeCard, jobRole: string | null) => void
}) {
  const [f, setF] = useState<CardFields>(() => (card ? { ...card, availability: { ...card.availability } } : { ...EMPTY_CARD, availability: {} }))
  const [jobRole, setJobRole] = useState<string>(employee.job_role ?? '')
  const [minH, setMinH] = useState(card?.min_week_hours != null ? String(card.min_week_hours) : '')
  const [maxH, setMaxH] = useState(card?.max_week_hours != null ? String(card.max_week_hours) : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = <K extends keyof CardFields>(k: K, v: CardFields[K]) => setF((x) => ({ ...x, [k]: v }))

  const setDay = (wd: Weekday, w: DayWindow | null) =>
    setF((x) => {
      const availability = { ...x.availability }
      if (w) availability[wd] = w
      else delete availability[wd]
      return { ...x, availability }
    })

  const hours = (s: string): number | null | 'bad' => {
    if (!s.trim()) return null
    const n = Number(s)
    return Number.isFinite(n) && n >= 0 && n <= 80 ? Math.round(n * 2) / 2 : 'bad'
  }

  const save = async () => {
    setError(null)
    const lo = hours(minH)
    const hi = hours(maxH)
    if (lo === 'bad' || hi === 'bad') return setError('Hours a week must be a number from 0 to 80.')
    if (lo != null && hi != null && lo > hi) return setError("Min hours a week can't be more than max hours.")
    for (const d of WEEKDAYS) {
      const w = f.availability[d.key]
      if (w && !('off' in w) && w.from >= w.to) return setError(`${d.short}: the end time has to be after the start time.`)
    }
    setBusy(true)
    const next: CardFields = { ...f, min_week_hours: lo, max_week_hours: hi, also_positions: f.also_positions.filter((p) => p !== jobRole) }
    const res = await employeeCards.save(employee.id, next)
    if (res.error || !res.data) {
      setBusy(false)
      return setError(res.error ?? "The card couldn't be saved.")
    }
    const role = jobRole || null
    if (role !== (employee.job_role ?? null)) {
      const { error: roleErr } = await empQ.setJobRole(employee.id, role as JobRole | null)
      if (roleErr) {
        setBusy(false)
        return setError('The card was saved, but the position was not: ' + roleErr.message)
      }
    }
    setBusy(false)
    onSaved(res.data, role)
  }

  const togglePosition = (p: string) =>
    set('also_positions', f.also_positions.includes(p) ? f.also_positions.filter((x) => x !== p) : [...f.also_positions, p])

  const yesNo = (v: boolean | null) => (v == null ? '' : v ? 'yes' : 'no')
  const fromYesNo = (s: string) => (s === '' ? null : s === 'yes')

  return (
    <Modal open onClose={onClose} title={`Employee card: ${employee.first_name} ${employee.last_name}`.trim()} size="lg">
      <div className="flex flex-col gap-5">
        <p className="text-sm text-ink-muted">
          AI suggest on the Schedule page reads this card before it drafts a week. Availability and the max hours and days
          are followed as rules; the rest guides who gets which shift.
        </p>

        <section className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-ink">Role</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field
              label="Position"
              hint={!jobRole && employee.role_title ? `Not set, so AI suggest uses the Schedule's default position (${employee.role_title}).` : 'Same as the role on the Team page.'}
            >
              {(id) => (
                <Select id={id} value={jobRole} onChange={(e) => setJobRole(e.target.value)}>
                  <option value="">Not set</option>
                  {JOB_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                </Select>
              )}
            </Field>
            <Field label="Employment">
              {(id) => (
                <Select id={id} value={f.employment ?? ''} onChange={(e) => set('employment', (e.target.value || null) as Employment | null)}>
                  <option value="">Not set</option>
                  {(Object.keys(EMPLOYMENT_LABEL) as Employment[]).map((k) => <option key={k} value={k}>{EMPLOYMENT_LABEL[k]}</option>)}
                </Select>
              )}
            </Field>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-ink">Can also work</span>
            <div className="flex flex-wrap gap-1.5">
              {JOB_ROLES.filter((r) => r !== jobRole).map((r) => {
                const on = f.also_positions.includes(r)
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => togglePosition(r)}
                    aria-pressed={on}
                    className={cn(
                      'rounded-full border px-2.5 py-1 text-xs',
                      on ? 'border-accent bg-accent-soft text-accent' : 'border-border text-ink-muted hover:border-accent hover:text-accent',
                    )}
                  >
                    {r}
                  </button>
                )
              })}
            </div>
            <span className="text-xs text-ink-muted">Positions they're trained for besides their own. MSA shifts go only to people who are MSAs or can work as one.</span>
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-ink">Shifts and hours</h3>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Field label="Prefers">
              {(id) => (
                <Select id={id} value={f.preferred_shift ?? ''} onChange={(e) => set('preferred_shift', (e.target.value || null) as PreferredShift | null)}>
                  <option value="">No preference</option>
                  {(Object.keys(SHIFT_LABEL) as PreferredShift[]).map((k) => <option key={k} value={k}>{SHIFT_LABEL[k]}</option>)}
                </Select>
              )}
            </Field>
            <Field label="Min hours a week">
              {(id) => <Input id={id} inputMode="decimal" value={minH} onChange={(e) => setMinH(e.target.value)} placeholder="Any" />}
            </Field>
            <Field label="Max hours a week">
              {(id) => <Input id={id} inputMode="decimal" value={maxH} onChange={(e) => setMaxH(e.target.value)} placeholder="40 if hourly" />}
            </Field>
            <Field label="Max days a week">
              {(id) => (
                <Select id={id} value={f.max_days == null ? '' : String(f.max_days)} onChange={(e) => set('max_days', e.target.value ? Number(e.target.value) : null)}>
                  <option value="">Any</option>
                  {[1, 2, 3, 4, 5, 6, 7].map((n) => <option key={n} value={n}>{n}</option>)}
                </Select>
              )}
            </Field>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Can open the site" hint="Has keys and the alarm code, trained to open.">
              {(id) => (
                <Select id={id} value={yesNo(f.can_open)} onChange={(e) => set('can_open', fromYesNo(e.target.value))}>
                  <option value="">Not set</option>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </Select>
              )}
            </Field>
            <Field label="Can close the site" hint="Trained to close out the registers and lock up.">
              {(id) => (
                <Select id={id} value={yesNo(f.can_close)} onChange={(e) => set('can_close', fromYesNo(e.target.value))}>
                  <option value="">Not set</option>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </Select>
              )}
            </Field>
          </div>
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-ink">Availability</h3>
          <p className="text-xs text-ink-muted">Every week. For a single day off, use a time-off request instead.</p>
          <div className="flex flex-col divide-y divide-border rounded-md border border-border">
            {WEEKDAYS.map((d) => {
              const w = f.availability[d.key]
              const mode = modeOf(w)
              const span = windowHours(w)
              return (
                <div key={d.key} className="flex flex-col gap-2 px-3 py-2 sm:flex-row sm:items-start">
                  <div className="flex items-center gap-2 sm:w-52">
                    <span className="w-10 text-sm font-medium text-ink">{d.short}</span>
                    <div className="flex-1">
                      <Select
                        aria-label={`${d.short} availability`}
                        value={mode}
                        onChange={(e) => {
                          const m = e.target.value as Mode
                          setDay(d.key, m === 'any' ? null : m === 'off' ? { off: true } : { from: '07:00', to: '15:00' })
                        }}
                      >
                        <option value="any">Any time</option>
                        <option value="hours">Set hours</option>
                        <option value="off">Not available</option>
                      </Select>
                    </div>
                  </div>
                  {w && !('off' in w) && (
                    <div className="flex flex-1 flex-col gap-1">
                      <div className="flex items-center gap-2">
                        <TimeChoice label={`${d.short} from`} value={w.from} onChange={(v) => setDay(d.key, { from: v, to: w.to })} />
                        <span className="text-sm text-ink-muted">to</span>
                        <TimeChoice label={`${d.short} until`} value={w.to} onChange={(v) => setDay(d.key, { from: w.from, to: v })} />
                      </div>
                      {span != null && span > 0 && span < AI_MIN_SHIFT_HOURS && (
                        <span className="text-xs text-warn">Under {AI_MIN_SHIFT_HOURS} hours: AI suggest only builds shifts of {AI_MIN_SHIFT_HOURS} hours or more, so it won't schedule them this day.</span>
                      )}
                      {span != null && span <= 0 && <span className="text-xs text-danger">The end has to be after the start.</span>}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </section>

        <Field
          label="Notes for scheduling"
          hint={'AI suggest reads these. Say what to do rather than why, for example "No more than two closes in a row" or "Shares a ride with another employee: give them the same hours". Keep medical details out.'}
        >
          {(id) => (
            <textarea
              id={id}
              rows={3}
              maxLength={1000}
              value={f.notes}
              onChange={(e) => set('notes', e.target.value)}
              className="w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent"
            />
          )}
        </Field>

        {error && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void save()} disabled={busy}>{busy ? 'Saving...' : 'Save card'}</Button>
        </div>
      </div>
    </Modal>
  )
}

function TimeChoice({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const options = TIMES.includes(value) ? TIMES : [...TIMES, value].sort()
  return (
    <div className="w-32">
      <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((t) => <option key={t} value={t}>{timeOfDay(t)}</option>)}
      </Select>
    </div>
  )
}
