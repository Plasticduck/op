import { useState } from 'react'
import { cn } from '@/lib/utils'
import type { MsaPitchDashboard, WashCounts, WashFilter, WashState, WashStep } from '@/lib/queries/msaTranscripts'
import { BarList, Legend, RateLines, TipRow } from './charts'
import { Card, SortTable, Stat, type Col } from './Dashboard'
import { HOOK_POINTS, WASH_STATE, WASH_STEPS, fmtPct, int, rate, siteLabel } from './labels'

// The W.A.S.H. view of MSA Transcripts: how closely the conversations follow the
// four-step sales pitch, from the grades msa-pitch-grade writes (migration 0273).

type Picks = {
  onEmployee: (name: string) => void
  onSite: (n: number) => void
  onWash: (f: WashFilter) => void
}

const SEG: Record<Exclude<WashState, 'unclear'>, string> = { done: 'bg-ok', partial: 'bg-warn', missed: 'bg-danger' }
const HEARD = ['done', 'partial', 'missed'] as const
const day = (d: string) => new Date(`${d}T12:00:00`)
const dayLabel = (d: string) => `${day(d).getMonth() + 1}/${day(d).getDate()}`
const longDay = (d: string) => day(d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
const longDate = (d: string) => day(d).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })

// One step's done / partly / missed, as a share of the conversations where it was heard.
function StepBar({ label, c }: { label: string; c: Record<WashState, number> }) {
  const heard = c.done + c.partial + c.missed
  if (!heard) return <div className="h-3 rounded-full bg-border/40" />
  return (
    <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full" role="img"
      aria-label={`${label}: ${HEARD.map((k) => `${WASH_STATE[k].label} ${fmtPct(rate(c[k], heard), 0)}`).join(', ')}`}>
      {HEARD.filter((k) => c[k] > 0).map((k) => (
        <div key={k} className={cn('h-full min-w-[3px]', SEG[k])} style={{ flex: `${c[k]} 1 0%` }}
          title={`${WASH_STATE[k].label}: ${fmtPct(rate(c[k], heard))} (${int(c[k])} of ${int(heard)})`} />
      ))}
    </div>
  )
}

function StateLegend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
      {HEARD.map((k) => (
        <span key={k} className="inline-flex items-center gap-1.5">
          <span className={cn('inline-block size-2.5 rounded-sm', SEG[k])} />
          {WASH_STATE[k].label}
        </span>
      ))}
    </div>
  )
}

const stepRate = (done: number, heard: number) => rate(done, heard)
const fullRate = (r: Pick<WashCounts, 'full' | 'complete'>) => rate(r.full, r.complete)
const pct = (v: number | null) => fmtPct(v, 0)

function washCols<T extends WashCounts>(): Col<T>[] {
  return [
    { key: 'n', label: 'Graded', get: (r) => r.n, title: 'Opportunity conversations graded against W.A.S.H.' },
    { key: 'w', label: 'Welcome', get: (r) => stepRate(r.w, r.wc), show: (r) => pct(stepRate(r.w, r.wc)), title: 'Welcome done, of the conversations where it was on the recording' },
    { key: 'a', label: 'Answer', get: (r) => stepRate(r.a, r.ac), show: (r) => pct(stepRate(r.a, r.ac)) },
    { key: 's', label: 'Support', get: (r) => stepRate(r.s, r.sc), show: (r) => pct(stepRate(r.s, r.sc)) },
    { key: 'h', label: 'Hook', get: (r) => stepRate(r.h, r.hc), show: (r) => pct(stepRate(r.h, r.hc)) },
    { key: 'full', label: 'Full W.A.S.H.', get: fullRate, show: (r) => <span className="font-semibold text-ink">{pct(fullRate(r))}</span>, title: 'All four steps done, of the conversations with every step on the recording' },
    { key: 'conv', label: 'Conversion', get: (r) => rate(r.sold, r.n), show: (r) => fmtPct(rate(r.sold, r.n)), title: 'Memberships sold, of the graded conversations' },
  ]
}

export function WashView({ data, picks, employee }: { data: MsaPitchDashboard; picks: Picks; employee: string | null }) {
  const [minGraded, setMinGraded] = useState(true)
  const t = data.totals
  const steps = data.steps ?? {}
  const counts = (k: WashStep): Record<WashState, number> => ({ done: 0, partial: 0, missed: 0, unclear: 0, ...(steps[k] ?? {}) })
  const heard = (k: WashStep) => { const c = counts(k); return c.done + c.partial + c.missed }
  const notFullComplete = t.complete - t.full

  const byStepsRows = [0, 1, 2, 3, 4].map((n) => data.by_steps.find((b) => b.steps === n) ?? { steps: n, n: 0, sold: 0 })
  const byStepsBars = byStepsRows.filter((b) => b.n > 0).map((b) => ({
    key: String(b.steps),
    label: b.steps === 4 ? 'All four steps' : b.steps === 1 ? '1 step' : `${b.steps} steps`,
    value: rate(b.sold, b.n) ?? 0,
    right: `${fmtPct(rate(b.sold, b.n))} sold · ${int(b.n)} conversations`,
  }))
  const hookBars = HOOK_POINTS.filter((p) => data.hook_points[p.key]).map((p) => ({
    key: p.key, label: p.label, value: data.hook_points[p.key],
    right: `${pct(rate(data.hook_points[p.key], t.hook_tried))} · ${int(data.hook_points[p.key])}`,
  }))
  const dayPoints = data.by_day.map((d) => ({
    key: d.date, label: dayLabel(d.date), a: rate(d.full, d.complete), b: rate(d.h, d.hc),
    tip: (
      <>
        <div className="mb-1 font-semibold text-ink">{longDay(d.date)}</div>
        <TipRow label="Full W.A.S.H." value={fmtPct(rate(d.full, d.complete))} swatch="s1" />
        <TipRow label="Hook done" value={fmtPct(rate(d.h, d.hc))} swatch="s2" />
        <div className="mt-1 border-t border-border pt-1"><TipRow label="Graded" value={int(d.n)} /></div>
      </>
    ),
  }))
  const employees = minGraded ? data.by_employee.filter((e) => e.n >= 20) : data.by_employee
  const hiddenEmployees = data.by_employee.length - employees.length

  const script = (
    <Card title="The script" sub='"Always W.A.S.H. your customers: welcome, answer, support, and hook them with the promo."'>
      <ol className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5 xl:grid-cols-4">
        {WASH_STEPS.map((s) => (
          <li key={s.key} className="flex gap-3">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-sm font-bold text-accent">{s.letter}</span>
            <div className="min-w-0 text-sm">
              <div className="font-semibold text-ink">{s.label}</div>
              <p className="mt-0.5 text-ink-muted">{s.does}</p>
              <p className="mt-1 text-xs italic text-ink-subtle">{s.example}</p>
            </div>
          </li>
        ))}
      </ol>
    </Card>
  )

  if (t.graded === 0) {
    return (
      <div className="flex flex-col gap-5">
        <p className="rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-ink-muted">
          No conversations in this range have been graded against W.A.S.H. yet.
          {t.waiting > 0 ? ` ${int(t.waiting)} are waiting; new ones are graded within an hour or two.` : ''}
          {data.graded_from ? ` Grading starts with ${longDate(data.graded_from)}.` : ' Grading covers paying wash customers and membership sales from November 1, 2026 on.'}
        </p>
        {script}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Graded conversations" value={int(t.graded)}
          sub={`of ${int(t.opps_t)} opportunity conversations${t.waiting ? ` · ${int(t.waiting)} waiting` : ''}`} />
        <Stat label="Full W.A.S.H." value={fmtPct(rate(t.full, t.complete))}
          sub={`all four steps done, of ${int(t.complete)} conversations with every step recorded`} />
        <Stat label="Hook done" value={fmtPct(stepRate(counts('hook').done, heard('hook')))}
          sub="the promo with today's price, the monthly price and one more reason" />
        <Stat label="Conversion, full W.A.S.H. vs not" value={`${fmtPct(rate(t.full_sold, t.full))} / ${fmtPct(rate(t.complete_sold - t.full_sold, notFullComplete))}`}
          sub="memberships sold with all four steps / with fewer" />
      </div>

      <Card title="The four steps" sub={`${employee ? `${employee}: ` : ''}each step's share of the conversations where that part was recorded. Pick a step to read the ones where it was missed.`}
        actions={<StateLegend />}>
        <ul className="flex flex-col gap-1 p-2 sm:p-3">
          {WASH_STEPS.map((s) => {
            const c = counts(s.key)
            const h = heard(s.key)
            return (
              <li key={s.key}>
                <button type="button" onClick={() => picks.onWash(`missed_${s.key}`)} title={`Read the conversations that missed ${s.label}`}
                  className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-content/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-accent-soft text-sm font-bold text-accent">{s.letter}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                      <span className="font-medium text-ink">{s.label}</span>
                      <span className="tabular-nums text-ink-muted">
                        <span className="font-semibold text-ink">{pct(rate(c.done, h))} done</span>
                        {' · '}{pct(rate(c.partial, h))} partly · {pct(rate(c.missed, h))} missed
                        <span className="hidden text-ink-subtle sm:inline"> · {int(h)} heard{c.unclear ? `, ${int(c.unclear)} not recorded` : ''}</span>
                      </span>
                    </div>
                    <div className="mt-1.5"><StepBar label={s.label} c={c} /></div>
                  </div>
                </button>
              </li>
            )
          })}
        </ul>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Conversion by steps done" sub="Memberships sold, by how many of the four steps the MSA did. Conversations with every step on the recording.">
          <div className="px-4 py-4 sm:px-5"><BarList items={byStepsBars} onPick={(k) => { if (k === '4') picks.onWash('full') }} /></div>
        </Card>
        <Card title="What the Hook included" sub="Share of the conversations with a Hook (done or partly) that said each part of it.">
          <div className="px-4 py-4 sm:px-5"><BarList items={hookBars} /></div>
        </Card>
      </div>

      <Card title="Full W.A.S.H. and Hook by day" sub={employee ? `${employee} only` : 'Every graded conversation in the filters above'}
        actions={<Legend items={[{ label: 'Full W.A.S.H.', s: 's1' }, { label: 'Hook done', s: 's2' }]} />}>
        <div className="px-2 py-3 sm:px-4"><RateLines points={dayPoints} aName="Full" bName="Hook" /></div>
      </Card>

      <Card
        title="By MSA"
        sub="How often each MSA does each step. Pick a row to narrow the page to that MSA."
        actions={
          <label className="flex items-center gap-2 text-xs text-ink-muted">
            <input type="checkbox" checked={minGraded} onChange={(e) => setMinGraded(e.target.checked)} className="size-3.5 accent-accent" />
            Only MSAs with 20+ graded{minGraded && hiddenEmployees > 0 ? ` (${hiddenEmployees} hidden)` : ''}
          </label>
        }
      >
        <SortTable
          rows={employees} initial="n" rowKey={(e) => e.name} onRow={(e) => picks.onEmployee(e.name)} rowTitle="Narrow the page to this MSA"
          cols={[
            { key: 'name', label: 'MSA', left: true, get: (e) => e.name, show: (e) => <span className="font-medium text-ink">{e.name}</span> },
            { key: 'sites', label: 'Sites', left: true, get: (e) => e.sites.map(siteLabel).join(', '), show: (e) => <span className="text-ink-muted">{e.sites.map(siteLabel).join(', ')}</span> },
            ...washCols<(typeof employees)[number]>(),
          ]}
        />
      </Card>

      <Card title="By site" sub="Pick a row to narrow the page to that site.">
        <SortTable
          rows={data.by_site} initial="full" rowKey={(s) => String(s.site_number)} onRow={(s) => picks.onSite(s.site_number)} rowTitle="Narrow the page to this site"
          cols={[
            { key: 'site', label: 'Site', left: true, get: (s) => s.site_number, show: (s) => <span className="font-medium text-ink">{siteLabel(s.site_number)}</span> },
            { key: 'employees', label: 'MSAs', get: (s) => s.employees },
            ...washCols<(typeof data.by_site)[number]>(),
          ]}
        />
      </Card>

      {script}

      <p className="px-1 text-xs leading-relaxed text-ink-subtle">
        Claude reads each opportunity conversation (paying wash customers and membership sales) and marks every step done, partly or missed,
        with the line that shows it, or not on the recording when that part wasn't captured: recordings often start late or end early, so a step's
        rate is over the conversations where it was heard, and full W.A.S.H. is over the ones with all four parts recorded. Customers who are already
        members or renewing their own membership{t.members ? ` (${int(t.members)})` : ''}, and recordings with too little to judge{t.too_little ? ` (${int(t.too_little)})` : ''}, are left out.
        Prices aren't checked against the script, since promos change. It is a read of a noisy transcript, so open a conversation to check a grade.
      </p>
    </div>
  )
}
