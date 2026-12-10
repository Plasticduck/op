import { useState } from 'react'
import { Copy, FlipVertical2, RotateCw, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/utils'
import { isScenery, presetOf, toneOf, PresetIcon } from './catalog'
import { sideName, type ConfigItem } from './layout'

// The picked piece: its name, where it starts, its size, and the everyday actions.

// A number box that keeps what's typed until Enter or leaving it, so a half-typed value
// never moves anything. Escape puts the old value back.
export function NumberField({ label, value, onCommit, min, max, step = 0.5, disabled, suffix = 'ft', width = 'w-20' }: {
  label: string
  value: number
  onCommit: (n: number) => void
  min: number
  max: number
  step?: number
  disabled?: boolean
  suffix?: string
  width?: string
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const shown = draft ?? (Math.round(value * 10) / 10).toString()
  const commit = () => {
    if (draft == null) return
    const n = Number(draft)
    setDraft(null)
    if (Number.isFinite(n) && draft.trim() !== '') onCommit(Math.min(max, Math.max(min, n)))
  }
  return (
    <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-wide text-ink-subtle">
      {label}
      <span className={cn('relative shrink-0', width)}>
        <input
          type="number"
          inputMode="decimal"
          value={shown}
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); commit() }
            if (e.key === 'Escape') { e.stopPropagation(); setDraft(null) }
          }}
          className="h-9 w-full rounded-lg border border-border bg-content pl-2 pr-7 text-sm normal-case tracking-normal text-ink focus:outline-none focus:ring-2 focus:ring-accent disabled:opacity-50"
        />
        <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs normal-case tracking-normal text-ink-subtle">{suffix}</span>
      </span>
    </label>
  )
}

export function ItemInspector({ item, editable, maxLength, onChange, onRename, onRenameStart, onDuplicate, onMirror, onTurn, onDelete, onClose }: {
  item: ConfigItem
  editable: boolean
  maxLength: number
  onChange: (patch: Partial<ConfigItem> & { start?: number }) => void
  onRename: (label: string) => void
  onRenameStart: () => void
  onDuplicate: () => void
  onMirror: () => void
  onTurn: () => void
  onDelete: () => void
  onClose: () => void
}) {
  const p = presetOf(item.preset)
  const scenery = isScenery(p)
  return (
    <div className="flex flex-wrap items-end gap-x-3 gap-y-2 rounded-xl border border-accent/40 bg-card px-3 py-2.5">
      <div className="flex min-w-0 items-center gap-2 self-center">
        <span className={cn('grid size-10 shrink-0 place-items-center rounded-lg border border-border bg-content/40', toneOf(p.group))}>
          <PresetIcon preset={p} className="size-8" />
        </span>
        <div className="min-w-0">
          <div className="text-[11px] font-medium uppercase tracking-wide text-ink-subtle">{p.label}</div>
          <div className="text-xs text-ink-muted">{sideName(item.side)}</div>
        </div>
      </div>

      <label className="flex min-w-40 flex-1 flex-col gap-1 text-[11px] font-medium uppercase tracking-wide text-ink-subtle sm:max-w-56">
        {item.kind === 'label' ? 'Text' : 'Name'}
        <input
          value={item.label}
          maxLength={80}
          disabled={!editable}
          onFocus={onRenameStart}
          onChange={(e) => onRename(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLInputElement).blur() }}
          className="h-9 w-full rounded-lg border border-border bg-content px-2 text-sm normal-case tracking-normal text-ink focus:outline-none focus:ring-2 focus:ring-accent disabled:opacity-60"
        />
      </label>

      <NumberField key={`s${item.id}`} label="Starts at" value={item.x_ft - item.w_ft / 2} min={-50} max={maxLength + 50} disabled={!editable} onCommit={(n) => onChange({ start: n })} />
      <NumberField key={`w${item.id}`} label="Length" value={item.w_ft} min={0.5} max={maxLength} disabled={!editable} onCommit={(n) => onChange({ w_ft: n })} />
      <NumberField key={`h${item.id}`} label="Width" value={item.h_ft} min={0.5} max={200} disabled={!editable || p.place === 'across'} onCommit={(n) => onChange({ h_ft: n })} />
      {!scenery && <NumberField key={`z${item.id}`} label="Height" value={item.z_ft} min={0.3} max={40} disabled={!editable} onCommit={(n) => onChange({ z_ft: n })} />}

      <div className="ml-auto flex flex-wrap items-center gap-1.5">
        {editable && (
          <>
            <Button size="sm" variant="secondary" onClick={onDuplicate} title="Duplicate (Ctrl+D)"><Copy className="size-4" />Duplicate</Button>
            {p.place === 'wall' && (
              <Button size="sm" variant="secondary" onClick={onMirror} title="Put a copy on the other side of the tunnel">
                <FlipVertical2 className="size-4" />Add to {item.side === 'ds' ? 'passenger' : 'driver'} side
              </Button>
            )}
            {p.place === 'free' && (
              <Button size="sm" variant="secondary" onClick={onTurn} title="Turn a quarter turn"><RotateCw className="size-4" />Turn</Button>
            )}
            <Button size="sm" variant="ghost" onClick={onDelete} title="Remove (Delete)" className="text-danger hover:text-danger"><Trash2 className="size-4" />Remove</Button>
          </>
        )}
        <Button size="icon" variant="ghost" onClick={onClose} aria-label="Done with this piece" title="Done (Esc)"><X className="size-4" /></Button>
      </div>
    </div>
  )
}
