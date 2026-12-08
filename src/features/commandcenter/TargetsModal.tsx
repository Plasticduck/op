import { useState } from 'react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { DEFAULT_TARGETS, HIGHER_IS_BETTER, KPI_KEYS, type KpiKey, type Targets } from './targets'
import { KPI_META } from './display'

const UNIT: Record<KpiKey, string> = {
  conversion: '%',
  churn: '%',
  cars: '% of forecast',
  retail: '% of forecast',
  labor: '% of allocation',
  workOrders: 'open',
  clockErrors: 'in the period',
}

type Draft = Record<string, string>

const toDraft = (t: Targets): Draft => {
  const d: Draft = { cplhExpress: String(t.cplh.express), cplhFlex: String(t.cplh.flex) }
  for (const k of KPI_KEYS) { d[`${k}.good`] = String(t[k].good); d[`${k}.warn`] = String(t[k].warn) }
  return d
}

export function TargetsModal({ targets, onClose, onSave }: { targets: Targets; onClose: () => void; onSave: (t: Targets) => Promise<string | null> }) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(targets))
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const set = (k: string, v: string) => setDraft((d) => ({ ...d, [k]: v }))

  const save = async () => {
    const n = (k: string) => Number(draft[k])
    const next = structuredClone(DEFAULT_TARGETS)
    for (const k of KPI_KEYS) {
      const good = n(`${k}.good`)
      const warn = n(`${k}.warn`)
      if (!Number.isFinite(good) || !Number.isFinite(warn) || draft[`${k}.good`] === '' || draft[`${k}.warn`] === '') return setError(`${KPI_META[k].title}: enter both numbers.`)
      if (HIGHER_IS_BETTER[k] ? warn > good : warn < good) {
        return setError(`${KPI_META[k].title}: the yellow edge has to be ${HIGHER_IS_BETTER[k] ? 'at or below' : 'at or above'} the green one.`)
      }
      next[k] = { good, warn }
    }
    const ex = n('cplhExpress')
    const fl = n('cplhFlex')
    if (!(ex > 0) || !(fl > 0)) return setError('Cars per labor hour must be more than 0.')
    next.cplh = { express: ex, flex: fl }
    setSaving(true)
    setError(null)
    const err = await onSave(next)
    setSaving(false)
    if (err) setError(err)
    else onClose()
  }

  return (
    <Modal open onClose={onClose} size="lg" title="Targets" description="When a number turns green, yellow or red. Saved for the whole account.">
      <div className="flex flex-col gap-4">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-ink-muted">
                <th className="pb-2 font-medium">KPI</th>
                <th className="pb-2 font-medium">Green</th>
                <th className="pb-2 font-medium">Yellow</th>
                <th className="pb-2 font-medium">Unit</th>
              </tr>
            </thead>
            <tbody>
              {KPI_KEYS.map((k) => (
                <tr key={k} className="border-t border-border">
                  <td className="py-2 pr-3 text-ink">{KPI_META[k].title}</td>
                  {(['good', 'warn'] as const).map((edge) => (
                    <td key={edge} className="py-2 pr-3">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs text-ink-muted">{HIGHER_IS_BETTER[k] ? '≥' : '≤'}</span>
                        <div className="w-20">
                          <Input type="number" step="any" value={draft[`${k}.${edge}`]} onChange={(e) => set(`${k}.${edge}`, e.target.value)} aria-label={`${KPI_META[k].title} ${edge === 'good' ? 'green' : 'yellow'}`} />
                        </div>
                      </div>
                    </td>
                  ))}
                  <td className="py-2 text-xs text-ink-muted">{UNIT[k]}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-xs text-ink-muted">Past the yellow edge is red (intervention).</p>
        </div>

        <div className="rounded-md border border-border p-3">
          <div className="text-sm font-medium text-ink">Labor allocation</div>
          <p className="mt-0.5 text-xs text-ink-muted">A site's allocation is the cars it washes divided by these cars per labor hour.</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs text-ink-muted">
              Express sites
              <Input type="number" step="any" value={draft.cplhExpress} onChange={(e) => set('cplhExpress', e.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-ink-muted">
              Flex/Interior sites
              <Input type="number" step="any" value={draft.cplhFlex} onChange={(e) => set('cplhFlex', e.target.value)} />
            </label>
          </div>
        </div>

        {error && <p className="text-sm text-danger">{error}</p>}
        <div className="flex justify-between gap-2">
          <Button variant="ghost" onClick={() => setDraft(toDraft(DEFAULT_TARGETS))}>Reset to defaults</Button>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button onClick={save} disabled={saving} data-testid="cc-targets-save">{saving ? 'Saving…' : 'Save targets'}</Button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
