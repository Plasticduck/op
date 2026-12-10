import { cn } from '@/lib/utils'
import { isScenery, presetOf, PresetIcon } from './catalog'
import { sideName, type ConfigItem } from './layout'

// Every piece on the layout as a list, entrance to exit, then what stands beside the
// tunnel. Areas and text are left out: they aren't equipment.

const ft = (n: number) => `${Math.round(n * 10) / 10} ft`

export function EquipmentList({ items, selectedId, onSelect }: {
  items: ConfigItem[]
  selectedId: string | null
  onSelect: (id: string) => void
}) {
  const pieces = items.filter((i) => !isScenery(presetOf(i.preset)))
  const inTunnel = pieces.filter((i) => i.side !== 'outside').sort((a, b) => a.x_ft - b.x_ft)
  const beside = pieces.filter((i) => i.side === 'outside').sort((a, b) => a.x_ft - b.x_ft)

  const rows = (list: ConfigItem[]) => list.map((i) => {
    const p = presetOf(i.preset)
    return (
      <tr
        key={i.id}
        onClick={() => onSelect(i.id)}
        className={cn('cursor-pointer border-t border-border', i.id === selectedId ? 'bg-accent-soft' : 'hover:bg-content')}
      >
        <td className="py-1.5 pl-3 pr-2">
          <div className="flex items-center gap-2">
            <PresetIcon preset={p} className="size-6 shrink-0" />
            <span className="font-medium text-ink">{i.label || p.label}</span>
          </div>
        </td>
        <td className="px-2 py-1.5 text-ink-muted">{p.label}</td>
        <td className="px-2 py-1.5 tabular-nums text-ink-muted">{ft(i.x_ft - i.w_ft / 2)}</td>
        <td className="px-2 py-1.5 tabular-nums text-ink-muted">{ft(i.w_ft)}</td>
        <td className="py-1.5 pl-2 pr-3 text-ink-muted">{sideName(i.side)}</td>
      </tr>
    )
  })

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex items-baseline justify-between gap-2 border-b border-border px-4 py-2.5">
        <h2 className="text-sm font-semibold text-ink">Equipment on this tunnel</h2>
        <span className="text-xs text-ink-subtle">{pieces.length} {pieces.length === 1 ? 'piece' : 'pieces'}</span>
      </div>
      {pieces.length === 0 ? (
        <p className="px-4 py-6 text-center text-sm text-ink-subtle">Nothing placed yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="text-[11px] uppercase tracking-wide text-ink-subtle">
              <tr>
                <th className="py-2 pl-3 pr-2 font-medium">Name</th>
                <th className="px-2 py-2 font-medium">Equipment</th>
                <th className="px-2 py-2 font-medium">Starts at</th>
                <th className="px-2 py-2 font-medium">Length</th>
                <th className="py-2 pl-2 pr-3 font-medium">Side</th>
              </tr>
            </thead>
            <tbody>
              {inTunnel.length > 0 && (
                <tr><td colSpan={5} className="bg-content/60 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-ink-subtle">In the tunnel, entrance to exit</td></tr>
              )}
              {rows(inTunnel)}
              {beside.length > 0 && (
                <tr><td colSpan={5} className="border-t border-border bg-content/60 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-ink-subtle">Beside the tunnel</td></tr>
              )}
              {rows(beside)}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
