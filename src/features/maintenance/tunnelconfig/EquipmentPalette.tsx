import { useMemo, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { GROUPS, PRESETS, PresetIcon, type Preset } from './catalog'

// The equipment to put on the tunnel. With a mouse, drag a piece onto either view; on any
// screen, click (tap) one and then click the tunnel where it goes.

export function EquipmentPalette({
  armedId,
  onPointerDown,
  onPick,
}: {
  armedId: string | null
  onPointerDown: (preset: Preset, e: ReactPointerEvent<HTMLButtonElement>) => void
  onPick: (preset: Preset) => void
}) {
  const [q, setQ] = useState('')
  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return GROUPS.map((g) => ({
      ...g,
      presets: PRESETS.filter((p) => p.group === g.id && (!needle || `${p.label} ${p.hint ?? ''} ${g.label}`.toLowerCase().includes(needle))),
    })).filter((g) => g.presets.length)
  }, [q])

  return (
    <aside className="flex min-h-0 flex-col rounded-xl border border-border bg-card">
      <div className="border-b border-border px-3 py-2.5">
        <h2 className="text-sm font-semibold text-ink">Equipment</h2>
        <p className="mt-0.5 text-xs text-ink-subtle">Drag onto the tunnel, or click one and then click where it goes.</p>
        <div className="relative mt-2">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-subtle" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search equipment"
            aria-label="Search equipment"
            className="h-9 w-full rounded-lg border border-border bg-content pl-8 pr-8 text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-accent"
          />
          {q && (
            <button type="button" onClick={() => setQ('')} aria-label="Clear search" className="absolute right-1.5 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded text-ink-subtle hover:text-ink">
              <X className="size-3.5" />
            </button>
          )}
        </div>
      </div>
      <div className="max-h-72 min-h-0 flex-1 overflow-y-auto p-2 lg:max-h-none">
        {groups.length === 0 && <p className="px-2 py-6 text-center text-xs text-ink-subtle">No equipment matches "{q}".</p>}
        {groups.map((g) => (
          <section key={g.id} className="pb-2">
            <h3 className="px-1 pb-1.5 pt-1 text-[11px] font-semibold uppercase tracking-wider text-ink-subtle">{g.label}</h3>
            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5 lg:grid-cols-2">
              {g.presets.map((p) => {
                const armed = armedId === p.id
                return (
                  <button
                    key={p.id}
                    type="button"
                    title={p.hint ? `${p.label}: ${p.hint}` : p.label}
                    aria-pressed={armed}
                    onPointerDown={(e) => onPointerDown(p, e)}
                    onClick={() => onPick(p)}
                    className={cn(
                      'flex select-none flex-col items-center gap-1 rounded-lg border px-1 py-2 text-center text-[11px] leading-tight transition',
                      armed ? 'border-accent bg-accent-soft text-ink ring-2 ring-accent/40' : 'border-border bg-content/40 text-ink-muted hover:border-accent hover:text-ink',
                    )}
                  >
                    <PresetIcon preset={p} className="size-9" />
                    <span>{p.label}</span>
                  </button>
                )
              })}
            </div>
          </section>
        ))}
      </div>
    </aside>
  )
}
