import { useMemo, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { MsaDashboard, MsaKind, RateCounts } from '@/lib/queries/msaTranscripts'
import { BarList, HourBars, Legend, RateLines, TipRow } from './charts'
import { KIND_LABELS, KIND_ORDER, TOPICS, fmtPct, int, rate, siteLabel, topicLabel } from './labels'

type Picks = {
  onEmployee: (name: string) => void
  onSite: (n: number) => void
  onKind: (k: MsaKind) => void
  onTopic: (t: string) => void
}

const pitchRate = (r: Pick<RateCounts, 'opp_p' | 'opp_t'>) => rate(r.opp_p, r.opp_t)
const conversion = (r: Pick<RateCounts, 'sold' | 'opps'>) => rate(r.sold, r.opps)
const convPitched = (r: { sold_p: number; opp_p: number }) => rate(r.sold_p, r.opp_p)
const convNotPitched = (r: { sold_t: number; sold_p: number; opp_t: number; opp_p: number }) => rate(r.sold_t - r.sold_p, r.opp_t - r.opp_p)
const dayLabel = (d: string) => { const [, m, dd] = d.split('-').map(Number); return `${m}/${dd}` }
const longDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
const hourName = (h: number) => new Date(2000, 0, 1, h).toLocaleTimeString('en-US', { hour: 'numeric' })

export function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">{label}</div>
      <div className="mt-1 text-2xl font-bold tabular-nums text-ink">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-ink-subtle">{sub}</div>}
    </div>
  )
}

export function Card({ title, sub, actions, children, className }: { title: string; sub?: string; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('rounded-xl border border-border bg-card', className)}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-ink">{title}</h2>
          {sub && <p className="mt-0.5 text-xs text-ink-subtle">{sub}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  )
}

function RateTip({ title, r }: { title: string; r: RateCounts }) {
  return (
    <>
      <div className="mb-1 font-semibold text-ink">{title}</div>
      <TipRow label="Pitch rate" value={fmtPct(pitchRate(r))} swatch="s1" />
      <TipRow label="Conversion" value={fmtPct(conversion(r))} swatch="s2" />
      <div className="mt-1 border-t border-border pt-1">
        <TipRow label="Recorded orders" value={int(r.recorded)} />
        <TipRow label="Opportunities" value={int(r.opps)} />
        <TipRow label="Memberships sold" value={int(r.sold)} />
      </div>
    </>
  )
}

// ---- sortable table ------------------------------------------------------------
export type Col<T> = { key: string; label: string; get: (r: T) => number | string | null; show?: (r: T) => ReactNode; left?: boolean; title?: string }

export function SortTable<T>({ rows, cols, initial, rowKey, onRow, rowTitle }: {
  rows: T[]; cols: Col<T>[]; initial: string; rowKey: (r: T) => string; onRow?: (r: T) => void; rowTitle?: string
}) {
  const [sort, setSort] = useState<{ key: string; desc: boolean }>({ key: initial, desc: true })
  const sorted = useMemo(() => {
    const col = cols.find((c) => c.key === sort.key) ?? cols[0]
    return [...rows].sort((a, b) => {
      const x = col.get(a), y = col.get(b)
      if (x == null && y == null) return 0
      if (x == null) return 1
      if (y == null) return -1
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))
      return sort.desc ? -c : c
    })
  }, [rows, cols, sort])
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="text-[11px] uppercase tracking-wide text-ink-subtle">
            {cols.map((c) => (
              <th key={c.key} title={c.title} className={cn('whitespace-nowrap px-3 py-2 font-semibold first:pl-4 last:pr-4 sm:first:pl-5', c.left ? 'text-left' : 'text-right')}>
                <button type="button" onClick={() => setSort((s) => ({ key: c.key, desc: s.key === c.key ? !s.desc : !c.left }))}
                  className={cn('inline-flex items-center gap-1 uppercase hover:text-ink', sort.key === c.key && 'text-ink')}>
                  {c.label}
                  {sort.key === c.key && (sort.desc ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />)}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={rowKey(r)} onClick={onRow ? () => onRow(r) : undefined} title={rowTitle}
              className={cn('border-t border-border tabular-nums', onRow && 'cursor-pointer hover:bg-content/60')}>
              {cols.map((c) => (
                <td key={c.key} className={cn('whitespace-nowrap px-3 py-1.5 first:pl-4 last:pr-4 sm:first:pl-5', c.left ? 'text-left' : 'text-right')}>
                  {c.show ? c.show(r) : (() => { const v = c.get(r); return v == null ? '–' : typeof v === 'number' ? int(v) : v })()}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const pctCell = (v: number | null) => fmtPct(v)

export function MsaDashboardView({ data, picks, employee }: { data: MsaDashboard; picks: Picks; employee: string | null }) {
  const [showDayTable, setShowDayTable] = useState(false)
  const [minOpps, setMinOpps] = useState(true)
  const t = data.totals

  const dayPoints = data.by_day.map((d) => ({
    key: d.date, label: dayLabel(d.date), a: pitchRate(d), b: conversion(d),
    tip: <RateTip title={longDay(d.date)} r={d} />,
  }))
  const hourBars = data.by_hour.map((h) => ({
    hour: h.hour, value: h.opps,
    tip: <RateTip title={hourName(h.hour)} r={h} />,
  }))
  const kinds = KIND_ORDER.filter((k) => data.kinds[k]).map((k) => ({
    key: k, label: KIND_LABELS[k], value: data.kinds[k]!, right: `${int(data.kinds[k]!)} · ${fmtPct(rate(data.kinds[k]!, t.recorded), 0)}`,
  }))
  const topicN = new Map(data.topics.map((x) => [x.topic, x.n]))
  const topics = TOPICS.filter((x) => topicN.get(x.key)).map((x) => ({
    key: x.key, label: x.label, value: topicN.get(x.key)!, title: `Keywords: ${x.hint}`,
    right: `${fmtPct(rate(topicN.get(x.key)!, t.transcribed), 0)} of conversations`,
  })).sort((a, b) => b.value - a.value)
  const soldTotal = Object.values(data.tiers).reduce((a, b) => a + b, 0)
  const tiers = ['Mighty', 'Super Shine', 'Wonder', 'Other'].filter((k) => data.tiers[k]).map((k) => ({
    key: k, label: k === 'Other' ? 'Other plans' : k, value: data.tiers[k], right: `${int(data.tiers[k])} · ${fmtPct(rate(data.tiers[k], soldTotal), 0)}`,
  }))
  const pkgTotal = data.kinds.retail ?? 0
  const packages = data.packages.map((p) => ({ key: p.name, label: p.name, value: p.n, right: `${int(p.n)} · ${fmtPct(rate(p.n, pkgTotal), 0)}` }))

  const employees = minOpps ? data.by_employee.filter((e) => e.opps >= 20) : data.by_employee
  const hiddenEmployees = data.by_employee.length - employees.length

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Recorded orders" value={int(t.recorded)} sub={`${fmtPct(rate(t.transcribed, t.recorded), 0)} transcribed · ${t.sites} sites · ${t.employees} MSAs`} />
        <Stat label="Membership pitch rate" value={fmtPct(pitchRate(t))} sub={`mentioned in ${int(t.opp_p)} of ${int(t.opp_t)} opportunity conversations`} />
        <Stat label="Conversion" value={fmtPct(conversion(t))} sub={`${int(t.sold)} memberships sold of ${int(t.opps)} opportunities`} />
        <Stat label="Pitched vs not" value={`${fmtPct(convPitched(t))} / ${fmtPct(convNotPitched(t))}`} sub="conversion with a membership mention / without one" />
        <Stat label="Words per conversation" value={int(t.avg_words)} sub="average, transcribed orders" />
      </div>

      <Card
        title="Pitch rate and conversion by day"
        sub={employee ? `${employee} only` : 'Every recorded order in the filters above'}
        actions={
          <div className="flex items-center gap-4">
            <Legend items={[{ label: 'Pitch rate', s: 's1' }, { label: 'Conversion', s: 's2' }]} />
            <button type="button" onClick={() => setShowDayTable((v) => !v)} className="rounded-md border border-border px-2 py-1 text-xs text-ink-muted hover:text-ink">{showDayTable ? 'Hide table' : 'Show table'}</button>
          </div>
        }
      >
        <div className="px-2 py-3 sm:px-4"><RateLines points={dayPoints} aName="Pitch" bName="Conv." /></div>
        {showDayTable && (
          <div className="border-t border-border">
            <SortTable
              rows={data.by_day} initial="date" rowKey={(d) => d.date}
              cols={[
                { key: 'date', label: 'Day', left: true, get: (d) => d.date, show: (d) => longDay(d.date) },
                { key: 'recorded', label: 'Recorded', get: (d) => d.recorded },
                { key: 'opps', label: 'Opportunities', get: (d) => d.opps },
                { key: 'pitch', label: 'Pitch rate', get: pitchRate, show: (d) => pctCell(pitchRate(d)) },
                { key: 'sold', label: 'Sold', get: (d) => d.sold },
                { key: 'conv', label: 'Conversion', get: conversion, show: (d) => pctCell(conversion(d)) },
              ]}
            />
          </div>
        )}
      </Card>

      <Card title="Opportunities by hour of day" sub="Paying wash customers plus membership sales, by the site's local hour. Hover for the rates.">
        <div className="px-2 py-3 sm:px-4"><HourBars bars={hourBars} name="Opportunities" /></div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="What was rung up" sub="Recorded orders by type. Pick one to read those transcripts.">
          <div className="px-4 py-4 sm:px-5"><BarList items={kinds} onPick={(k) => picks.onKind(k as MsaKind)} /></div>
        </Card>
        <Card title="What gets talked about" sub="Share of transcribed conversations that mention each topic. Pick one to read them.">
          <div className="px-4 py-4 sm:px-5"><BarList items={topics} onPick={picks.onTopic} /></div>
        </Card>
        <Card title="Memberships sold by plan">
          <div className="px-4 py-4 sm:px-5"><BarList items={tiers} /></div>
        </Card>
        <Card title="Paying customers' wash packages" sub="Top packages on paying wash orders (no membership sold)">
          <div className="px-4 py-4 sm:px-5"><BarList items={packages} /></div>
        </Card>
      </div>

      <Card
        title="By MSA"
        sub="The employee on each order. Pick a row to narrow the whole page to that MSA."
        actions={
          <label className="flex items-center gap-2 text-xs text-ink-muted">
            <input type="checkbox" checked={minOpps} onChange={(e) => setMinOpps(e.target.checked)} className="size-3.5 accent-accent" />
            Only MSAs with 20+ opportunities{minOpps && hiddenEmployees > 0 ? ` (${hiddenEmployees} hidden)` : ''}
          </label>
        }
      >
        <SortTable
          rows={employees} initial="sold" rowKey={(e) => e.name} onRow={(e) => picks.onEmployee(e.name)} rowTitle="Narrow the page to this MSA"
          cols={[
            { key: 'name', label: 'MSA', left: true, get: (e) => e.name, show: (e) => <span className="font-medium text-ink">{e.name}</span> },
            { key: 'sites', label: 'Sites', left: true, get: (e) => e.sites.map(siteLabel).join(', '), show: (e) => <span className="text-ink-muted">{e.sites.map(siteLabel).join(', ')}</span> },
            { key: 'recorded', label: 'Recorded', get: (e) => e.recorded },
            { key: 'opps', label: 'Opps', get: (e) => e.opps, title: 'Paying wash customers plus membership sales' },
            { key: 'pitch', label: 'Pitch rate', get: pitchRate, show: (e) => pctCell(pitchRate(e)), title: 'Opportunity conversations that mention a membership' },
            { key: 'sold', label: 'Sold', get: (e) => e.sold },
            { key: 'conv', label: 'Conversion', get: conversion, show: (e) => <span className="font-semibold text-ink">{pctCell(conversion(e))}</span> },
            { key: 'convp', label: 'Conv. pitched', get: convPitched, show: (e) => pctCell(convPitched(e)) },
            { key: 'mix', label: 'Mighty / Super / Wonder', get: (e) => e.mighty, show: (e) => `${e.mighty} / ${e.super} / ${e.wonder}` },
            { key: 'words', label: 'Words', get: (e) => e.avg_words, title: 'Average words per transcribed conversation' },
            { key: 'declined', label: 'Declined', get: (e) => e.declined, title: 'Conversations where the customer turned something down' },
            { key: 'profanity', label: 'Profanity', get: (e) => e.profanity },
          ]}
        />
      </Card>

      <Card title="By site" sub="Pick a row to narrow the page to that site.">
        <SortTable
          rows={data.by_site} initial="conv" rowKey={(s) => String(s.site_number)} onRow={(s) => picks.onSite(s.site_number)} rowTitle="Narrow the page to this site"
          cols={[
            { key: 'site', label: 'Site', left: true, get: (s) => s.site_number, show: (s) => <span className="font-medium text-ink">{siteLabel(s.site_number)}</span> },
            { key: 'employees', label: 'MSAs', get: (s) => s.employees },
            { key: 'recorded', label: 'Recorded', get: (s) => s.recorded },
            { key: 'transcribed', label: 'Transcribed', get: (s) => rate(s.transcribed, s.recorded), show: (s) => pctCell(rate(s.transcribed, s.recorded)) },
            { key: 'opps', label: 'Opps', get: (s) => s.opps },
            { key: 'pitch', label: 'Pitch rate', get: pitchRate, show: (s) => pctCell(pitchRate(s)) },
            { key: 'sold', label: 'Sold', get: (s) => s.sold },
            { key: 'conv', label: 'Conversion', get: conversion, show: (s) => <span className="font-semibold text-ink">{pctCell(conversion(s))}</span> },
            { key: 'convp', label: 'Conv. pitched', get: convPitched, show: (s) => pctCell(convPitched(s)) },
            { key: 'convnp', label: 'Conv. not pitched', get: convNotPitched, show: (s) => pctCell(convNotPitched(s)) },
          ]}
        />
      </Card>

      <p className="px-1 text-xs leading-relaxed text-ink-subtle">
        FlexWash records the conversation at the pay station or drive-thru microphone and transcribes it; Operator copies each recorded order every hour.
        An opportunity is a paying wash customer or a membership sale (members, fleet, free and interior-only orders are left out). Conversion is
        memberships sold over opportunities. Pitch rate and the topics are keyword matches on the transcript ({topicLabel('membership')}: membership, member,
        unlimited, monthly, a month, club), so they are signals rather than a verdict on one conversation: a recording can start late, miss words, or catch
        talk from another lane. Hover a topic to see its keywords.
      </p>
    </div>
  )
}
