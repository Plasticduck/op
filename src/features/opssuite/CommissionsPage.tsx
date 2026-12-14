import { useCallback, useEffect, useMemo, useState } from 'react'
import { Loader2, RefreshCw, TriangleAlert } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { Select } from '@/components/ui/Select'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { addUpCommissions, COMMISSION_RATES, COMMISSION_TIERS, type CommissionSystem } from '@/lib/commissions'
import { centralToday, loadCommissions, type CommissionData } from '@/lib/queries/commissions'

const usd = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const usd2 = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 })
const count = (n: number) => n.toLocaleString('en-US')
const shortDay = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
const daysBefore = (iso: string, n: number) => new Date(Date.parse(iso + 'T00:00:00Z') - n * 86_400_000).toISOString().slice(0, 10)

const SYSTEMS: { key: 'both' | CommissionSystem; label: string }[] = [
  { key: 'both', label: 'FlexWash + SiteWatch' },
  { key: 'flexwash', label: 'FlexWash only' },
  { key: 'sitewatch', label: 'SiteWatch only' },
]

export default function CommissionsPage() {
  const [site, setSite] = useState('all')
  const [system, setSystem] = useState<'both' | CommissionSystem>('both')
  const [start, setStart] = useState(() => daysBefore(centralToday(), 45))
  const [end, setEnd] = useState(centralToday)
  const [data, setData] = useState<CommissionData | null>(null)
  const [loading, setLoading] = useState(false)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState<string | null>(null)

  const run = useCallback(async () => {
    setLoading(true)
    setProgress('')
    setError(null)
    try {
      setData(await loadCommissions(start, end, setProgress))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load commissions.')
    } finally {
      setLoading(false)
    }
  }, [start, end])

  // Auto-run once on first mount so the page shows real numbers immediately.
  useEffect(() => {
    void run()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const { rows, totals: t } = useMemo(
    () => addUpCommissions((data?.sales ?? []).filter((s) => (site === 'all' || s.site === site) && (system === 'both' || s.sys === system))),
    [data, site, system],
  )
  const people = rows.filter((r) => r.name).length
  const tiers = COMMISSION_TIERS.filter((tier) => tier !== 'Other' || t.byTier.Other > 0)
  const stale = data != null && (data.start !== start || data.end !== end)

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader title="Commissions" subtitle="Membership-sale commissions from FlexWash and SiteWatch, by salesperson, payable once the member's first recharge is paid." />

      <div className="mt-3 rounded-lg border border-warn/40 bg-warn-soft px-3 py-2 text-xs text-ink-muted">
        <strong className="text-ink">Prototype.</strong> Each new membership goes to the salesperson on the sale. It is <span className="font-medium text-ok">payable</span> once the member's first recharge is paid, and <span className="font-medium text-ink">pending</span> until then. Only that first recharge pays, a declined card is not a recharge, and members who had a paid plan before don't count. Rates: Mighty Protector {usd(COMMISSION_RATES.Mighty)}, Super Shine {usd(COMMISSION_RATES['Super Shine'])}, Wonder {usd(COMMISSION_RATES.Wonder)}, MVP {usd(COMMISSION_RATES.MVP)}. Special deals pay the rate of their plan.
      </div>

      {/* Controls */}
      <div className="mt-5 flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-4">
        <label className="flex w-48 flex-col gap-1 text-xs font-medium text-ink-muted">
          Site
          <Select value={site} onChange={(e) => setSite(e.target.value)}>
            <option value="all">All sites</option>
            {(data?.sites ?? []).map((s) => <option key={s} value={s}>{s}</option>)}
          </Select>
        </label>
        <label className="flex w-52 flex-col gap-1 text-xs font-medium text-ink-muted">
          System
          <Select value={system} onChange={(e) => setSystem(e.target.value as typeof system)}>
            {SYSTEMS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </Select>
        </label>
        <label className="flex w-40 flex-col gap-1 text-xs font-medium text-ink-muted">
          Sold from
          <Input type="date" value={start} max={end} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label className="flex w-40 flex-col gap-1 text-xs font-medium text-ink-muted">
          Sold to
          <Input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} />
        </label>
        <Button onClick={() => void run()} disabled={loading}>
          {loading ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />} Run report
        </Button>
        {loading && data && <span className="self-center text-xs text-ink-subtle">{progress}</span>}
      </div>

      {error && <Alert tone="danger">{error}</Alert>}
      {data?.problems.map((p) => <Alert key={p} tone="warn">{p}</Alert>)}

      {loading && !data && (
        <div className="mt-8 flex flex-col items-center gap-1 text-ink-muted">
          <div className="flex items-center gap-2"><Loader2 className="size-5 animate-spin" /> Reading every site's membership sales and recharges. This can take up to a minute.</div>
          {progress && <div className="text-xs text-ink-subtle">{progress}</div>}
        </div>
      )}

      {data && (
        <>
          <p className="mt-4 text-xs text-ink-subtle">
            Sold {shortDay(data.start)} to {shortDay(data.end)}. Recharges counted through {shortDay(data.through)}.
            {t.returning > 0 && <> {count(t.returning)} returning member{t.returning === 1 ? '' : 's'} left out.</>}
            {stale && !loading && <span className="font-medium text-warn"> The dates above changed. Run the report to update it.</span>}
          </p>

          {/* Summary */}
          <div className="mt-3 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Memberships sold" value={count(t.sold)} sub={`${count(t.bySystem.flexwash)} FlexWash, ${count(t.bySystem.sitewatch)} SiteWatch`} />
            <Stat label="Payable commissions" value={usd(t.payableAmount)} sub={`${count(t.payableCount)} recharged`} tone="ok" />
            <Stat label="Pending commissions" value={usd(t.pendingAmount)} sub={`${count(t.pendingCount)} awaiting 1st recharge`} />
            <Stat label="Salespeople" value={count(people)} />
          </div>

          {/* By salesperson */}
          <section className="mt-6 overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full min-w-[980px] text-sm">
              <thead className="border-b border-border bg-content text-left text-xs uppercase tracking-wide text-ink-muted">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Salesperson</th>
                  <th className="px-3 py-2.5 text-right font-medium">FlexWash</th>
                  <th className="px-3 py-2.5 text-right font-medium">SiteWatch</th>
                  <th className="px-3 py-2.5 text-right font-medium">Sold</th>
                  {tiers.map((tier) => <th key={tier} className="px-3 py-2.5 text-right font-medium">{tier}</th>)}
                  <th className="px-4 py-2.5 text-right font-medium">Payable</th>
                  <th className="px-4 py-2.5 text-right font-medium">Pending</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.name ?? ''} className="border-t border-border hover:bg-content">
                    <td className={`px-4 py-2 ${r.name ? 'font-medium text-ink' : 'text-ink-muted'}`}>{r.name ?? 'No salesperson on the sale'}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-ink-subtle">{count(r.bySystem.flexwash)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-ink-subtle">{count(r.bySystem.sitewatch)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-ink">{count(r.sold)}</td>
                    {tiers.map((tier) => <td key={tier} className="px-3 py-2 text-right tabular-nums text-ink-subtle">{count(r.byTier[tier])}</td>)}
                    {r.name ? (
                      <>
                        <td className="px-4 py-2 text-right tabular-nums font-semibold text-ok">{usd2(r.payableAmount)} <span className="text-xs font-normal text-ink-subtle">({count(r.payableCount)})</span></td>
                        <td className="px-4 py-2 text-right tabular-nums text-ink-muted">{usd2(r.pendingAmount)} <span className="text-xs text-ink-subtle">({count(r.pendingCount)})</span></td>
                      </>
                    ) : (
                      <td colSpan={2} className="px-4 py-2 text-right text-xs text-ink-subtle">No one to pay</td>
                    )}
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr><td colSpan={6 + tiers.length} className="px-4 py-8 text-center text-sm text-ink-muted">No membership sales in this range.</td></tr>
                )}
              </tbody>
              {rows.length > 0 && (
                <tfoot>
                  <tr className="border-t-2 border-border bg-content font-semibold text-ink">
                    <td className="px-4 py-2.5">Total</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{count(t.bySystem.flexwash)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{count(t.bySystem.sitewatch)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{count(t.sold)}</td>
                    {tiers.map((tier) => <td key={tier} className="px-3 py-2.5 text-right tabular-nums">{count(t.byTier[tier])}</td>)}
                    <td className="px-4 py-2.5 text-right tabular-nums text-ok">{usd2(t.payableAmount)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{usd2(t.pendingAmount)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </section>

          <div className="mt-4 space-y-1.5 text-xs text-ink-subtle">
            <p>New memberships only, with the signup paid. A returning member is a vehicle that had a paid plan before. FlexWash members are also checked against SiteWatch, by license plate and then phone or name. SiteWatch members are checked against SiteWatch only.</p>
            <p>The FlexWash salesperson is the employee on the order. The SiteWatch salesperson is the register login, so a sale rung under the kiosk's login has no salesperson. A person with the same name in both systems is one row.</p>
            <p>Memberships bought on the SiteWatch website have no salesperson and aren't listed.{t.byTier.Other > 0 && <> "Other" is a plan with no commission rate.</>}</p>
          </div>
        </>
      )}
    </div>
  )
}

function Alert({ tone, children }: { tone: 'danger' | 'warn'; children: string }) {
  return (
    <div className={`mt-4 flex items-start gap-2 rounded-lg border px-4 py-3 text-sm ${tone === 'danger' ? 'border-danger/40 bg-danger-soft text-danger' : 'border-warn/40 bg-warn-soft text-ink'}`}>
      <TriangleAlert className="mt-0.5 size-4 shrink-0" /> {children}
    </div>
  )
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'ok' }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="text-xs font-medium uppercase tracking-wide text-ink-subtle">{label}</div>
      <div className={`mt-1 text-2xl font-bold tabular-nums ${tone === 'ok' ? 'text-ok' : 'text-ink'}`}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-ink-muted">{sub}</div>}
    </div>
  )
}
