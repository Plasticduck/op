import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useBlocker, useSearchParams } from 'react-router-dom'
import { Eraser, Loader2, Plus, Redo2, RefreshCw, Save, Trash2, Undo2, WandSparkles, X } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog'
import { Button } from '@/components/ui/Button'
import { useAuth } from '@/lib/auth'
import { useLocations } from '@/lib/locations'
import { tunnelConfigurations, TunnelConflictError, type TunnelConfigRow } from '@/lib/queries/tunnelConfigurations'
import { cn } from '@/lib/utils'
import { newItem, presetOf, PresetIcon, standardItems, type Preset } from './catalog'
import { EquipmentList } from './EquipmentList'
import { EquipmentPalette } from './EquipmentPalette'
import { ItemInspector, NumberField } from './ItemInspector'
import {
  boundsOf, cleanItems, clamp, DEFAULT_LENGTH, DEFAULT_WIDTH, MAX_ITEMS, MAX_LENGTH, MIN_LENGTH, nextLabel, placeAt, relabelForSide,
  type ConfigItem, type Layout,
} from './layout'
import { isOver, toFeet } from './svgPoint'
import { TunnelSheet, type View } from './TunnelSheet'
import { useLayoutEditor } from './useLayoutEditor'

// Maintenance > Tunnel Configuration: each site lays out its tunnel on the blank 150 ft
// express tunnel template by dragging equipment onto it, so Maintenance Inventory can
// use the layouts later (docs/maintenance-inventory/TUNNEL_CONFIGURATION.md). Anyone who
// can open the page sees a site's layouts; Admins, managers and technicians change them
// (the same as RLS on tunnel_configurations, migration 0284).

type Doc = Layout & { name: string }
type Confirm = { title: string; description: string; confirmLabel: string; destructive?: boolean; run: () => void | Promise<void> }

const SITE_KEY = 'tunnelconfig.site'
const NAMES_KEY = 'tunnelconfig.names'
const ZOOM_KEY = 'tunnelconfig.zoom'
const EDIT_ROLES: ReadonlySet<string> = new Set(['owner', 'manager', 'technician'])
const MAX_TUNNELS = 9

const blankDoc = (no: number): Doc => ({ name: `Tunnel ${no}`, length_ft: DEFAULT_LENGTH, width_ft: DEFAULT_WIDTH, items: [] })
const docOf = (r: TunnelConfigRow): Doc => ({ name: r.name, length_ft: Number(r.length_ft), width_ft: Number(r.width_ft), items: cleanItems(r.items) })
const errText = (e: unknown) =>
  e && typeof e === 'object' && 'message' in e && typeof e.message === 'string' && e.message ? e.message : 'Something went wrong. Try again.'
const when = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
const withoutNumber = (label: string) => label.replace(/ \d+$/, '')

// Where a piece dropped on the side view stands across the tunnel: the side view has no
// across, so wall pieces go on the driver's side, where the conveyor runs.
function acrossFor(p: Preset, half: number): number {
  if (p.place !== 'wall') return 0
  if (p.id === 'conveyor' || p.id === 'correlator' || p.id === 'roller_up' || p.id === 'roller_down') return -3
  return -(half - p.h / 2 - 0.8)
}

export default function TunnelConfigurationPage() {
  const { profile } = useAuth()
  const { locations, activeId, loading: locLoading } = useLocations()
  const [params, setParams] = useSearchParams()
  const canEdit = !!profile && EDIT_ROLES.has(profile.role)

  const siteId = useMemo(() => {
    const want = params.get('site') || localStorage.getItem(SITE_KEY) || activeId
    return locations.find((l) => l.id === want)?.id ?? locations[0]?.id ?? null
  }, [params, locations, activeId])
  const site = locations.find((l) => l.id === siteId) ?? null
  const tunnelNo = clamp(Math.round(Number(params.get('tunnel')) || 1), 1, MAX_TUNNELS)

  // ---- loading -----------------------------------------------------------------------
  // The rows remember which site and which reload they came from, so a reload loads the
  // editor once its answer is in, never from the rows it replaces.
  const [tick, setTick] = useState(0)
  const [loaded, setLoaded] = useState<{ site: string; tick: number; rows: TunnelConfigRow[] } | null>(null)
  const [loadErr, setLoadErr] = useState<{ site: string; message: string } | null>(null)
  useEffect(() => {
    if (!siteId) return
    let live = true
    tunnelConfigurations.list(siteId).then(
      (rows) => { if (live) { setLoaded({ site: siteId, tick, rows }); setLoadErr(null) } },
      (e) => { if (live) setLoadErr({ site: siteId, message: errText(e) }) },
    )
    return () => { live = false }
  }, [siteId, tick])
  const ready = !!loaded && loaded.site === siteId && loaded.tick === tick
  const rows = ready ? loaded.rows : null
  const row = rows?.find((r) => r.tunnel_no === tunnelNo) ?? null
  const failed = loadErr && loadErr.site === siteId ? loadErr.message : null

  const ed = useLayoutEditor<Doc>(blankDoc(1))
  const doc = ed.doc
  const b = boundsOf(doc)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [armedId, setArmedId] = useState<string | null>(null)
  const [ghost, setGhost] = useState<ConfigItem | null>(null)
  const [chip, setChip] = useState<{ preset: Preset; x: number; y: number } | null>(null)
  const [showNames, setShowNames] = useState(() => localStorage.getItem(NAMES_KEY) !== '0')
  const [zoom, setZoom] = useState(() => {
    const z = Number(localStorage.getItem(ZOOM_KEY))
    return z === 1.5 || z === 2 ? z : 1
  })
  const [saving, setSaving] = useState(false)
  const [saveErr, setSaveErr] = useState<{ message: string; conflict: boolean } | null>(null)
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const [busy, setBusy] = useState(false)
  const topRef = useRef<SVGSVGElement>(null)
  const sideRef = useRef<SVGSVGElement>(null)
  const suppressClick = useRef(false)
  const typingFresh = useRef(false)

  // A different tunnel (or a reload) goes into the editor; a save doesn't, so undo survives it.
  const loadKey = ready ? `${siteId}:${tunnelNo}:${tick}` : null
  const [shownKey, setShownKey] = useState<string | null>(null)
  if (loadKey && loadKey !== shownKey) {
    setShownKey(loadKey)
    ed.reset(row ? docOf(row) : blankDoc(tunnelNo))
    setSelectedId(null)
    setArmedId(null)
    setGhost(null)
    setSaveErr(null)
  }

  const selected = doc.items.find((i) => i.id === selectedId) ?? null
  const armed = armedId ? presetOf(armedId) : null

  // ---- leaving with unsaved changes ------------------------------------------------------
  const blocker = useBlocker(({ currentLocation, nextLocation }) => ed.dirty && currentLocation.pathname !== nextLocation.pathname)
  useEffect(() => {
    if (!ed.dirty) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [ed.dirty])

  const guard = (run: () => void) => {
    if (!ed.dirty) { run(); return }
    setConfirm({ title: 'Leave without saving?', description: `Your changes to ${doc.name || 'this tunnel'} haven't been saved.`, confirmLabel: 'Leave without saving', destructive: true, run })
  }
  const go = (next: { site?: string; tunnel?: number }) => guard(() => {
    const sp = new URLSearchParams(params)
    if (next.site) { sp.set('site', next.site); sp.delete('tunnel'); localStorage.setItem(SITE_KEY, next.site) }
    if (next.tunnel) sp.set('tunnel', String(next.tunnel))
    setParams(sp)
  })

  // ---- editing -----------------------------------------------------------------------
  const change = (id: string, patch: Partial<ConfigItem>, record = true) =>
    ed.apply((d) => ({ ...d, items: d.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) }), record)
  const sideLabel = (i: ConfigItem, side: ConfigItem['side']) => (side !== i.side ? { label: relabelForSide(i.label, side) } : {})

  const add = (item: ConfigItem) => {
    if (doc.items.length >= MAX_ITEMS) {
      setSaveErr({ message: `A tunnel can hold ${MAX_ITEMS} pieces. Remove some to add more.`, conflict: false })
      return
    }
    ed.apply((d) => ({ ...d, items: [...d.items, item] }))
    setSelectedId(item.id)
  }
  const remove = (id: string) => {
    ed.apply((d) => ({ ...d, items: d.items.filter((i) => i.id !== id) }))
    setSelectedId(null)
  }
  const duplicate = (i: ConfigItem) => {
    const at = placeAt(i, presetOf(i.preset).place, i.x_ft + i.w_ft + 1, i.y_ft, b)
    add({ ...i, ...at, id: crypto.randomUUID(), label: nextLabel(withoutNumber(i.label), doc.items) })
  }
  const mirror = (i: ConfigItem) => {
    const far = b.half - i.h_ft / 2 - 0.8
    const y = i.y_ft !== 0 ? -i.y_ft : i.side === 'ps' ? -far : far
    const at = placeAt(i, 'wall', i.x_ft, y, b)
    add({ ...i, ...at, id: crypto.randomUUID(), label: nextLabel(relabelForSide(withoutNumber(i.label), at.side), doc.items) })
  }
  const turn = (i: ConfigItem) => {
    const turned = { ...i, w_ft: i.h_ft, h_ft: i.w_ft }
    change(i.id, { w_ft: turned.w_ft, ...placeAt(turned, 'free', i.x_ft, i.y_ft, b) })
  }
  // From the inspector. A new length keeps where the piece starts.
  const edit = (i: ConfigItem, patch: Partial<ConfigItem> & { start?: number }) => {
    const { start, ...rest } = patch
    const next = { ...i, ...rest }
    const x = start != null ? start + next.w_ft / 2 : rest.w_ft != null ? i.x_ft - i.w_ft / 2 + next.w_ft / 2 : i.x_ft
    const at = placeAt(next, presetOf(i.preset).place, x, next.y_ft, b)
    change(i.id, { ...rest, ...at, ...sideLabel(i, at.side) })
  }
  // Typing records one undo step for the whole word, not one per letter.
  const typed = (fn: (d: Doc) => Doc) => { ed.apply(fn, typingFresh.current); typingFresh.current = false }

  const setLength = (n: number) => ed.apply((d) => {
    const length_ft = clamp(Math.round(n), MIN_LENGTH, MAX_LENGTH)
    if (length_ft === d.length_ft) return d
    const nb = boundsOf({ ...d, length_ft })
    return { ...d, length_ft, items: d.items.map((i) => ({ ...i, ...placeAt(i, presetOf(i.preset).place, i.x_ft, i.y_ft, nb) })) }
  })

  const applyStandard = () => {
    const run = () => { ed.apply((d) => ({ ...d, items: standardItems(d) })); setSelectedId(null) }
    if (!doc.items.length) { run(); return }
    setConfirm({ title: 'Use the standard layout?', description: 'Everything on this tunnel is replaced with the standard express tunnel. You can undo it until you leave the page.', confirmLabel: 'Replace', run })
  }
  const clearAll = () => setConfirm({
    title: 'Clear this tunnel?', description: 'Every piece comes off the template. You can undo it until you leave the page.', confirmLabel: 'Clear', destructive: true,
    run: () => { ed.apply((d) => ({ ...d, items: [] })); setSelectedId(null) },
  })

  // ---- saving ------------------------------------------------------------------------
  const save = async () => {
    if (!profile || !siteId || saving || !canEdit) return
    setSaving(true)
    setSaveErr(null)
    const name = doc.name.trim() || `Tunnel ${tunnelNo}`
    const body = { name, length_ft: doc.length_ft, width_ft: doc.width_ft, notes: row?.notes ?? '', items: doc.items }
    try {
      const saved = row
        ? await tunnelConfigurations.update(row.id, row.version, body)
        : await tunnelConfigurations.create({ ...body, account_id: profile.account_id, location_id: siteId, tunnel_no: tunnelNo })
      setLoaded((l) => l && { ...l, rows: [...l.rows.filter((r) => r.tunnel_no !== saved.tunnel_no), saved].sort((a, c) => a.tunnel_no - c.tunnel_no) })
      ed.markSaved({ ...doc, name })
    } catch (e) {
      setSaveErr({ message: errText(e), conflict: e instanceof TunnelConflictError })
    } finally {
      setSaving(false)
    }
  }
  const deleteTunnel = () => {
    if (!row) return
    setConfirm({
      title: `Delete ${row.name}?`, description: 'The layout is deleted for everyone at this site. This can\'t be undone.', confirmLabel: 'Delete tunnel', destructive: true,
      run: async () => {
        await tunnelConfigurations.remove(row.id)
        const rest = (rows ?? []).filter((r) => r.id !== row.id)
        const sp = new URLSearchParams(params)
        if (rest.length) sp.set('tunnel', String(rest[0].tunnel_no))
        else sp.delete('tunnel')
        setParams(sp)
        setTick((t) => t + 1)
      },
    })
  }
  const runConfirm = async () => {
    if (!confirm) return
    setBusy(true)
    try {
      await confirm.run()
      setConfirm(null)
    } catch (e) {
      setConfirm(null)
      setSaveErr({ message: errText(e), conflict: false })
    } finally {
      setBusy(false)
    }
  }

  // ---- placing from the palette ------------------------------------------------------------
  const ghostFor = (p: Preset, view: View, x: number, y: number) => newItem(p, x, view === 'top' ? y : acrossFor(p, b.half), doc)
  const pointAt = (cx: number, cy: number): { view: View; x: number; y: number } | null => {
    for (const [view, ref] of [['top', topRef], ['side', sideRef]] as const) {
      if (!isOver(ref.current, cx, cy)) continue
      const at = toFeet(ref.current, cx, cy)
      if (at) return { view, ...at }
    }
    return null
  }
  // Mouse and pen drag; a finger scrolls the palette, so touch picks and places instead.
  const onPaletteDown = (p: Preset, e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!canEdit || e.button !== 0 || e.pointerType === 'touch') return
    e.preventDefault()
    const sx = e.clientX
    const sy = e.clientY
    let dragging = false
    const move = (ev: PointerEvent) => {
      if (!dragging) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return
        dragging = true
        setArmedId(null)
        setSelectedId(null)
      }
      setChip({ preset: p, x: ev.clientX, y: ev.clientY })
      const at = pointAt(ev.clientX, ev.clientY)
      setGhost(at ? ghostFor(p, at.view, at.x, at.y) : null)
    }
    const end = (ev: PointerEvent, drop: boolean) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      if (!dragging) return
      suppressClick.current = true
      window.setTimeout(() => { suppressClick.current = false }, 0)
      setChip(null)
      setGhost(null)
      const at = drop ? pointAt(ev.clientX, ev.clientY) : null
      if (at) add(ghostFor(p, at.view, at.x, at.y))
    }
    const up = (ev: PointerEvent) => end(ev, true)
    const cancel = (ev: PointerEvent) => end(ev, false)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
  }
  const onPick = (p: Preset) => {
    if (suppressClick.current || !canEdit) return
    setSelectedId(null)
    setGhost(null)
    setArmedId((cur) => (cur === p.id ? null : p.id))
  }
  const onArmedPoint = (view: View, x: number, y: number, click: boolean) => {
    if (!armed) return
    const g = ghostFor(armed, view, x, y)
    if (!click) { setGhost(g); return }
    add(g)
    setArmedId(null)
    setGhost(null)
  }

  // ---- keyboard ----------------------------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      if (confirm || blocker.state === 'blocked') return
      if (e.key === 'Escape') {
        if (armedId) { setArmedId(null); setGhost(null) } else setSelectedId(null)
        return
      }
      if (!canEdit) return
      const mod = e.ctrlKey || e.metaKey
      const k = e.key.toLowerCase()
      if (mod && k === 's') { e.preventDefault(); void save(); return }
      if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) ed.redo(); else ed.undo(); return }
      if (mod && k === 'y') { e.preventDefault(); ed.redo(); return }
      if (!selected) return
      if (mod && k === 'd') { e.preventDefault(); duplicate(selected); return }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(selected.id); return }
      const step = e.altKey ? 0.1 : e.shiftKey ? 5 : 0.5
      const d = e.key === 'ArrowLeft' ? [-step, 0] : e.key === 'ArrowRight' ? [step, 0] : e.key === 'ArrowUp' ? [0, -step] : e.key === 'ArrowDown' ? [0, step] : null
      if (!d) return
      e.preventDefault()
      const at = placeAt(selected, presetOf(selected.preset).place, selected.x_ft + d[0], selected.y_ft + d[1], b)
      if (at.x_ft === selected.x_ft && at.y_ft === selected.y_ft) return
      change(selected.id, { ...at, ...sideLabel(selected, at.side) })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // ---- the page ----------------------------------------------------------------------
  const tunnels = useMemo(() => {
    const list = (rows ?? []).map((r) => ({ no: r.tunnel_no, name: r.tunnel_no === tunnelNo ? doc.name || r.name : r.name }))
    if (!list.some((t) => t.no === tunnelNo)) list.push({ no: tunnelNo, name: `${doc.name || `Tunnel ${tunnelNo}`} (not saved)` })
    return list.sort((a, c) => a.no - c.no)
  }, [rows, tunnelNo, doc.name])
  const nextTunnel = Math.max(tunnelNo, ...(rows ?? []).map((r) => r.tunnel_no)) + 1

  if (!locLoading && locations.length === 0) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-4 lg:px-8">
        <PageHeader title="Tunnel Configuration" />
        <p className="mt-6 rounded-xl border border-border bg-card px-4 py-8 text-center text-sm text-ink-muted">You don't have any sites yet.</p>
      </div>
    )
  }

  const status = !ready
    ? null
    : ed.dirty
      ? <span className="text-warn">Unsaved changes</span>
      : row
        ? <span>Saved {when(row.updated_at)}{row.updater?.name ? ` by ${row.updater.name}` : ''}</span>
        : <span>Not saved yet</span>

  return (
    <div className="mx-auto w-full max-w-[1600px] px-4 py-4 lg:px-6">
      <PageHeader title="Tunnel Configuration" subtitle="Lay out each site's tunnel on the express tunnel template, then save it." />

      <div className="mt-4 flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card px-3 py-2.5">
        <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-wide text-ink-subtle">
          Site
          <select
            value={siteId ?? ''}
            onChange={(e) => go({ site: e.target.value })}
            className="h-9 w-56 rounded-lg border border-border bg-content px-2 text-sm normal-case tracking-normal text-ink focus:outline-none focus:ring-2 focus:ring-accent"
          >
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
        <div className="flex items-end gap-1.5">
          <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-wide text-ink-subtle">
            Tunnel
            <select
              value={tunnelNo}
              onChange={(e) => go({ tunnel: Number(e.target.value) })}
              className="h-9 w-48 rounded-lg border border-border bg-content px-2 text-sm normal-case tracking-normal text-ink focus:outline-none focus:ring-2 focus:ring-accent"
            >
              {tunnels.map((t) => <option key={t.no} value={t.no}>{t.name}</option>)}
            </select>
          </label>
          {canEdit && (
            <Button size="sm" variant="secondary" className="h-9 whitespace-nowrap" disabled={nextTunnel > MAX_TUNNELS || !ready} onClick={() => go({ tunnel: nextTunnel })} title="For a site with more than one car wash">
              <Plus className="size-4" />Add tunnel
            </Button>
          )}
        </div>
        <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-wide text-ink-subtle">
          Tunnel name
          <input
            value={doc.name}
            maxLength={80}
            disabled={!canEdit}
            onFocus={() => { typingFresh.current = true }}
            onChange={(e) => { const name = e.target.value; typed((d) => ({ ...d, name })) }}
            className="h-9 w-48 rounded-lg border border-border bg-content px-2 text-sm normal-case tracking-normal text-ink focus:outline-none focus:ring-2 focus:ring-accent disabled:opacity-60"
          />
        </label>
        <NumberField key={`len${loadKey}`} label="Length" value={doc.length_ft} min={MIN_LENGTH} max={MAX_LENGTH} step={1} width="w-24" disabled={!canEdit} onCommit={setLength} />

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <span className="text-xs text-ink-muted">{status}</span>
          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-ink-muted">
            <input
              type="checkbox"
              checked={showNames}
              onChange={(e) => { setShowNames(e.target.checked); localStorage.setItem(NAMES_KEY, e.target.checked ? '1' : '0') }}
              className="size-4 accent-accent"
            />
            Names
          </label>
          {canEdit && (
            <>
              <Button size="icon" variant="ghost" onClick={ed.undo} disabled={!ed.canUndo} aria-label="Undo" title="Undo (Ctrl+Z)"><Undo2 className="size-4" /></Button>
              <Button size="icon" variant="ghost" onClick={ed.redo} disabled={!ed.canRedo} aria-label="Redo" title="Redo (Ctrl+Y)"><Redo2 className="size-4" /></Button>
              <Button size="sm" className="h-9" onClick={() => void save()} disabled={!ready || saving || (!ed.dirty && !!row)} title="Save (Ctrl+S)">
                {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}Save
              </Button>
            </>
          )}
        </div>
      </div>

      {saveErr && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-danger/40 bg-danger-soft px-3 py-2 text-sm text-danger">
          <span className="flex-1">{saveErr.message}</span>
          {saveErr.conflict && <Button size="sm" variant="secondary" onClick={() => setTick((t) => t + 1)}><RefreshCw className="size-4" />Reload</Button>}
          <button type="button" onClick={() => setSaveErr(null)} aria-label="Dismiss" className="grid size-7 place-items-center rounded hover:bg-danger/10"><X className="size-4" /></button>
        </div>
      )}

      <div className={cn('mt-4 grid gap-4', canEdit && 'lg:grid-cols-[15rem_minmax(0,1fr)]')}>
        {canEdit && (
          <div className="lg:sticky lg:top-4 lg:h-[calc(100dvh-7rem)] lg:self-start">
            <EquipmentPalette armedId={armedId} onPointerDown={onPaletteDown} onPick={onPick} />
          </div>
        )}

        <div className="min-w-0 space-y-3">
          {armed ? (
            <div className="flex items-center gap-2 rounded-xl border border-accent/40 bg-accent-soft px-3 py-2 text-sm text-ink">
              <PresetIcon preset={armed} className="size-7 shrink-0" />
              <span className="flex-1">Click on the tunnel where the <b>{armed.label.toLowerCase()}</b> goes.</span>
              <Button size="sm" variant="ghost" onClick={() => { setArmedId(null); setGhost(null) }}>Cancel</Button>
            </div>
          ) : selected ? (
            <ItemInspector
              item={selected}
              editable={canEdit}
              maxLength={doc.length_ft}
              onChange={(patch) => edit(selected, patch)}
              onRenameStart={() => { typingFresh.current = true }}
              onRename={(label) => typed((d) => ({ ...d, items: d.items.map((i) => (i.id === selected.id ? { ...i, label } : i)) }))}
              onDuplicate={() => duplicate(selected)}
              onMirror={() => mirror(selected)}
              onTurn={() => turn(selected)}
              onDelete={() => remove(selected.id)}
              onClose={() => setSelectedId(null)}
            />
          ) : canEdit && ready && doc.items.length === 0 ? (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-4 py-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent-soft text-accent"><WandSparkles className="size-5" /></span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-ink">Start from the standard express tunnel</div>
                <p className="text-xs text-ink-muted">Puts a standard express tunnel's equipment on the template in order, ready to drag to match this site. Or drag pieces on one at a time.</p>
              </div>
              <Button size="sm" onClick={applyStandard}>Use the standard layout</Button>
            </div>
          ) : (
            <p className="px-1 text-xs text-ink-subtle">
              {canEdit
                ? 'Click a piece to change it. Drag to move it, use the arrow keys to nudge it (Shift: 5 ft, Alt: a tenth), Delete removes it.'
                : 'View only. Admins, managers and technicians can change this layout.'}
            </p>
          )}

          {failed ? (
            <div className="flex items-center gap-2 rounded-xl border border-danger/40 bg-danger-soft px-4 py-3 text-sm text-danger">
              <span className="flex-1">The layout couldn't be loaded: {failed}</span>
              <Button size="sm" variant="secondary" onClick={() => setTick((t) => t + 1)}><RefreshCw className="size-4" />Try again</Button>
            </div>
          ) : !ready ? (
            <div className="flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-16 text-sm text-ink-muted">
              <Loader2 className="size-5 animate-spin" />Loading the tunnel…
            </div>
          ) : (
            <TunnelSheet
              layout={doc}
              editable={canEdit}
              selectedId={selectedId}
              onSelect={(id) => { setSelectedId(id); setArmedId(null) }}
              showNames={showNames}
              ghost={ghost}
              armed={!!armed}
              onArmedPoint={onArmedPoint}
              onArmedLeave={() => { if (armed) setGhost(null) }}
              onChangeItem={change}
              onCheckpoint={ed.checkpoint}
              topRef={topRef}
              sideRef={sideRef}
              site={site?.name ?? ''}
              tunnel={doc.name || `Tunnel ${tunnelNo}`}
              date={row ? new Date(row.updated_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : null}
              zoom={zoom}
              onZoom={(z) => { setZoom(z); localStorage.setItem(ZOOM_KEY, String(z)) }}
            />
          )}

          {canEdit && ready && (
            <div className="flex flex-wrap items-center gap-2">
              {doc.items.length > 0 && (
                <>
                  <Button size="sm" variant="secondary" onClick={applyStandard}><WandSparkles className="size-4" />Use the standard layout</Button>
                  <Button size="sm" variant="secondary" onClick={clearAll}><Eraser className="size-4" />Clear</Button>
                </>
              )}
              {row && (
                <Button size="sm" variant="ghost" className="ml-auto text-danger hover:text-danger" onClick={deleteTunnel}>
                  <Trash2 className="size-4" />Delete this tunnel
                </Button>
              )}
            </div>
          )}

          {ready && <EquipmentList items={doc.items} selectedId={selectedId} onSelect={(id) => { setSelectedId(id); setArmedId(null) }} />}
        </div>
      </div>

      {chip && (
        <div className="pointer-events-none fixed z-50 flex items-center gap-1.5 rounded-lg border border-accent bg-card px-2 py-1 text-xs font-medium text-ink shadow-lg" style={{ left: chip.x + 14, top: chip.y + 14 }}>
          <PresetIcon preset={chip.preset} className="size-6" />{chip.preset.label}
        </div>
      )}

      <ConfirmDialog
        open={!!confirm}
        title={confirm?.title ?? ''}
        description={confirm?.description}
        confirmLabel={confirm?.confirmLabel}
        destructive={confirm?.destructive}
        loading={busy}
        onConfirm={() => void runConfirm()}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title="Leave without saving?"
        description={`Your changes to ${doc.name || 'this tunnel'} haven't been saved.`}
        confirmLabel="Leave without saving"
        destructive
        onConfirm={() => blocker.proceed?.()}
        onCancel={() => blocker.reset?.()}
      />
    </div>
  )
}
