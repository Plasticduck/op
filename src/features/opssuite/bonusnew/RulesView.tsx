import { useState, type ReactNode } from 'react'
import { HelpCircle, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Field } from '@/components/forms/Field'
import type { BonusRules } from '@/lib/queries/bonusNew'

// How the bonus is worked out, and what's still to be decided. The numbers can be changed here;
// a rule left undecided is treated as undecided everywhere, never guessed.

// Questions the settings below don't cover.
const OPEN = [
  'Which serious violations lose the whole month, besides fraud and intentional manipulation.',
  'How a site with no QC position is scored on the Prep and QC section.',
  'Whether fixing something after the audit gives the points back. For now it doesn\'t.',
  'Who gives final approval each month, and the deadline to send it to payroll.',
  'What a GM earns for a month they started, left or changed sites partway through.',
  'Whether assistant managers earn anything. Today they get half of the GM\'s bonus.',
]
const NOT_CONNECTED = [
  'Complaint response and resolution times, including HelloWash',
  'Preventive maintenance checklists',
  'Corpay receipts, GSR uploads and deposits',
  'Safety and promotion training sign-offs, and daily safety meetings',
  'Damage claims and their outcomes',
]

const text = (n: number | null) => (n == null ? '' : String(n))
const number = (s: string) => (s.trim() === '' ? null : Number(s))

export function RulesView({ rules, canEdit, onSave }: { rules: BonusRules; canEdit: boolean; onSave: (r: BonusRules) => Promise<void> }) {
  const [tiers, setTiers] = useState(rules.conversion_tiers.map((t) => ({ from: String(t.from), pay: String(t.pay) })))
  const [f, setF] = useState({
    conversion_minimum: text(rules.conversion_minimum), conversion_target: text(rules.conversion_target),
    audit_max: text(rules.audit_max), audit_passing: text(rules.audit_passing), recharge_rate: text(rules.recharge_rate),
    routine_cut: text(rules.routine_cut), serious_cut: text(rules.serious_cut), correction_days: text(rules.correction_days),
    attention_fails: rules.attention_fails == null ? '' : rules.attention_fails ? 'yes' : 'no', audit_pick: rules.audit_pick ?? '',
  })
  const [state, setState] = useState<'idle' | 'busy' | 'saved'>('idle')
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof f) => (v: string) => { setF({ ...f, [k]: v }); setState('idle') }
  const setTier = (i: number, k: 'from' | 'pay', v: string) => { setTiers(tiers.map((t, j) => (j === i ? { ...t, [k]: v } : t))); setState('idle') }

  const save = async () => {
    setState('busy')
    setError(null)
    try {
      await onSave({
        conversion_tiers: tiers.map((t) => ({ from: number(t.from) as number, pay: number(t.pay) as number })),
        conversion_minimum: number(f.conversion_minimum) as number, conversion_target: number(f.conversion_target) as number,
        audit_max: number(f.audit_max) as number, audit_passing: number(f.audit_passing) as number, recharge_rate: number(f.recharge_rate) as number,
        routine_cut: number(f.routine_cut), serious_cut: number(f.serious_cut), correction_days: number(f.correction_days),
        attention_fails: f.attention_fails === '' ? null : f.attention_fails === 'yes', audit_pick: (f.audit_pick || null) as BonusRules['audit_pick'],
      })
      setState('saved')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not save.')
      setState('idle')
    }
  }
  const num = (k: keyof typeof f, label: string, hint?: string, step = '1') => (
    <Field label={label} hint={hint}>
      {(id) => <Input id={id} type="number" min="0" step={step} disabled={!canEdit} value={f[k]} onChange={(e) => set(k)(e.target.value)} />}
    </Field>
  )

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-muted">The Regional Manager verifies whether a GM qualifies. Conversion, the site audit and recharges decide how much. Changes here apply to every month shown on this page.</p>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card title="Membership conversion">
          <div className="space-y-2">
            {tiers.map((t, i) => (
              <div key={i} className="flex items-center gap-2 text-sm text-ink">
                <div className="w-24"><Input type="number" min="0" step="0.01" aria-label="From percent" disabled={!canEdit} value={t.from} onChange={(e) => setTier(i, 'from', e.target.value)} /></div>
                <span className="shrink-0">% or more pays $</span>
                <div className="w-24"><Input type="number" min="0" aria-label="Pays" disabled={!canEdit} value={t.pay} onChange={(e) => setTier(i, 'pay', e.target.value)} /></div>
                {canEdit && tiers.length > 1 && <Button size="icon" variant="ghost" aria-label="Remove this level" onClick={() => { setTiers(tiers.filter((_, j) => j !== i)); setState('idle') }}><X className="size-4" /></Button>}
              </div>
            ))}
            {canEdit && <Button size="sm" variant="ghost" onClick={() => { setTiers([...tiers, { from: '', pay: '' }]); setState('idle') }}><Plus className="size-4" /> Add a level</Button>}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {num('conversion_minimum', 'Minimum %', 'Below this: review and coaching, not disqualified', '0.01')}
            {num('conversion_target', 'Company target %', undefined, '0.01')}
          </div>
        </Card>
        <Card title="Site audit">
          <div className="grid gap-3 sm:grid-cols-2">
            {num('audit_max', 'Most it can pay ($)')}
            {num('audit_passing', 'Score needed to earn any (%)')}
          </div>
          <ul className="list-disc space-y-1 pl-4 text-sm text-ink-muted">
            <li>Uses audits taken on Site Audit NEW. The live Site Audits don't count toward pay.</li>
            <li>Six sections, 16.67 points each: Prep and QC, MSA, Site, Tunnel, Vacs, Site walk.</li>
            <li>One failed item takes off 3.125 points.</li>
            <li>Two or more in the same section lose the whole section.</li>
            <li>Any Safety failure loses the audit bonus.</li>
            <li>Pays the score times the most it can pay.</li>
          </ul>
        </Card>
        <Card title="Membership book">
          {num('recharge_rate', 'Per successful recharge ($)', 'Any membership level, no cap. Counted from SiteWatch and FlexWash together.', '0.01')}
        </Card>
        <Card title="Still to decide" question>
          <p className="text-sm text-ink-muted">Leave these blank until they're settled. Fraud or intentional manipulation always loses the month.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {num('routine_cut', 'Routine miss takes off (%)', 'Of the month\'s bonus')}
            {num('serious_cut', 'Serious miss takes off (%)', 'Of the month\'s bonus')}
            {num('correction_days', 'Days to fix a routine miss', 'Fixed in time, it costs nothing')}
            <Field label="Needs Attention on the audit">
              {(id) => (
                <Select id={id} disabled={!canEdit} value={f.attention_fails} onChange={(e) => set('attention_fails')(e.target.value)}>
                  <option value="">Not decided (counts as passed for now)</option>
                  <option value="no">Counts as passed</option>
                  <option value="yes">Counts as failed</option>
                </Select>
              )}
            </Field>
            <Field label="More than one audit in a month">
              {(id) => (
                <Select id={id} disabled={!canEdit} value={f.audit_pick} onChange={(e) => set('audit_pick')(e.target.value)}>
                  <option value="">Not decided (uses the latest for now)</option>
                  <option value="latest">Use the latest</option>
                  <option value="lowest">Use the lowest</option>
                  <option value="average">Average them</option>
                </Select>
              )}
            </Field>
          </div>
          <ul className="list-disc space-y-1 pl-4 text-sm text-ink">{OPEN.map((q) => <li key={q}>{q}</li>)}</ul>
          <p className="text-xs text-ink-muted">Questions about one department are on The list.</p>
        </Card>
        <Card title="Not connected to Operator yet">
          <p className="text-sm text-ink-muted">The Regional Manager has to check these until there's a feed.</p>
          <ul className="list-disc space-y-1 pl-4 text-sm text-ink">{NOT_CONNECTED.map((q) => <li key={q}>{q}</li>)}</ul>
        </Card>
      </div>
      {canEdit && (
        <div className="flex items-center gap-3">
          <Button disabled={state === 'busy'} onClick={() => void save()}>Save rules</Button>
          {state === 'saved' && <span className="text-sm text-ok">Saved</span>}
          {error && <span className="text-sm text-danger">{error}</span>}
        </div>
      )}
    </div>
  )
}

function Card({ title, question, children }: { title: string; question?: boolean; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-md border border-border bg-card p-4">
      <h2 className="flex items-center gap-1.5 text-sm font-semibold text-ink">{question && <HelpCircle className="size-4 text-warn" />}{title}</h2>
      {children}
    </section>
  )
}
