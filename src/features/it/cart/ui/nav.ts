import { createContext, useEffect, useRef, useState } from 'react'
import type { CartApp } from '../game/app'
import { ARENAS, TRACKS } from '../game/tracks'
import type { ArenaId, ItemId, TrackId } from '../game/types'

/**
 * What each item does, written once. `line` is the whole of it in a few words: the phone's YOU
 * HOLD card (ui/Touch.tsx) shows that alone. `more` is what else is worth knowing: HOW TO PLAY
 * (ui/Menus.tsx) shows both. An item whose rules change is changed here and nowhere else.
 */
export const ITEM_HELP: Record<ItemId, { line: string; more: string }> = {
  shine: { line: 'A burst of speed.', more: 'Cuts across rough ground.' },
  shine3: { line: 'Three bursts, one press each.', more: '' },
  slick: { line: 'Hold to trail it, let go to drop it.', more: 'Trailed, it covers your tail. It spins whoever hits it.' },
  suds: { line: 'Fires straight ahead.', more: 'Bounces off walls. Hold back to fire behind.' },
  suds3: { line: 'Three circle you. Each press fires one.', more: 'While they circle, they are your shield.' },
  seeker: { line: 'Chases the racer ahead of you.', more: 'It follows the road to find them.' },
  wax: { line: 'Faster, and nothing can touch you.', more: 'Bump the others to spin them.' },
  mud: { line: 'Slows everyone ahead of you.', more: "Splats their view too. Muddy's own." },
  bubble: { line: 'Soaks up one hit.', more: '' },
}

/** How many CSS pixels one em of the stage is: the game's art is sized from it. */
export const UnitCtx = createContext(16)

/** True when the stage is taller than it is wide (an upright phone): screens stack instead of sitting side by side. */
export const TallCtx = createContext(false)

/**
 * The stage's size in em: 58 or more across and 34 tall when wide, 30 or more across and 48 or
 * more tall when tall. The title sizes its cast and its logo from it, so a squarer window and a
 * short phone still show all six racers and the whole menu.
 */
export const SpanCtx = createContext<{ w: number; h: number }>({ w: 60, h: 34 })

let lastX = -1
let lastY = -1

/**
 * True when the pointer is somewhere it was not at the last call. The menus highlight what the
 * mouse moves over, and only that: a browser also reports the pointer "entering" whatever a new
 * screen happens to put under a mouse lying still, which would snatch the highlight from someone
 * playing with the keyboard or a controller.
 */
export function pointerMoved(e: { clientX: number; clientY: number; pointerType?: string }): boolean {
  // A finger does not hover: its tap is a click, and a wobble on the way down is not a choice.
  if (e.pointerType === 'touch') return false
  if (e.clientX === lastX && e.clientY === lastY) return false
  lastX = e.clientX
  lastY = e.clientY
  return true
}

let fingerDown = false

/** The stage reports every pointer that goes down on it (CartGame), so a click can tell a finger from a mouse. */
export function notePointer(e: { pointerType: string }): void {
  fingerDown = e.pointerType === 'touch'
}

/**
 * True while the click being handled came from a finger. On the screens where the highlighted
 * choice shows more than the others (a racer's bars, a cup's four tracks) a finger's first tap
 * only highlights, and a second tap or the OK button picks: a mouse has already looked by hovering.
 */
export function byFinger(): boolean {
  return fingerDown
}

export interface NavOpts {
  /** Options per row; default one (a column). Use the option count for a single row. */
  cols?: number
  /**
   * The options are one line, whichever way the screen lays it out: left and up step back,
   * right and down step on, and the ends wrap round. (A row of cards on a wide screen is a
   * column of them on an upright phone.)
   */
  line?: boolean
  onPick: (index: number) => void
  onBack?: () => void
  initial?: number
  /** A choice is being played out: presses are swallowed until it is done. */
  locked?: boolean
}

/**
 * Keyboard and controller selection over `count` options. Returns the highlighted index and
 * a setter (for the mouse, which clicks as it moves). Arrows and the stick move, confirm picks,
 * back backs out.
 */
export function useNav(app: CartApp, count: number, opts: NavOpts): [number, (i: number) => void] {
  const [index, setIndex] = useState(Math.min(opts.initial ?? 0, Math.max(0, count - 1)))
  const live = useRef({ index, count, opts })
  useEffect(() => {
    live.current = { index, count, opts }
  })
  useEffect(
    () =>
      app.onNav((n) => {
        const { index, count, opts } = live.current
        if (opts.locked) return true
        if (n === 'confirm') {
          if (count > 0) opts.onPick(index)
          return true
        }
        if (n === 'back') {
          opts.onBack?.()
          return !!opts.onBack
        }
        if (n === 'pause') return false
        const cols = opts.cols ?? 1
        let next = index
        if (opts.line) {
          if (count > 1) next = (index + (n === 'left' || n === 'up' ? -1 : 1) + count) % count
        } else if (n === 'left') next = cols > 1 && index % cols > 0 ? index - 1 : index
        else if (n === 'right') next = cols > 1 && index % cols < cols - 1 && index + 1 < count ? index + 1 : index
        else if (n === 'up') next = index - cols >= 0 ? index - cols : index
        else if (n === 'down') next = index + cols < count ? index + cols : index
        if (next !== index) {
          app.audio.sfx('move')
          // Moved here and now, not at the next render: a confirm in the same frame picks this one.
          live.current = { ...live.current, index: next }
          setIndex(next)
        }
        return true
      }),
    [app],
  )
  const hover = (i: number) => {
    if (live.current.opts.locked || i === live.current.index) return
    app.audio.sfx('move')
    live.current = { ...live.current, index: i }
    setIndex(i)
  }
  return [Math.min(index, Math.max(0, count - 1)), hover]
}

// ---------------------------------------------------------------- little maps

/** A circuit drawn small: an SVG path in a 100 x 100 box, with the start line's place and heading. */
export interface Outline {
  d: string
  /** The start line. */
  sx: number
  sy: number
  /** The way the race sets off from it, in degrees clockwise from "right" on the page. */
  sdeg: number
  /** The road's width in the box's units. */
  road: number
}

function catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t
  const t3 = t2 * t
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
}

const outlines = new Map<string, Outline>()

/**
 * A track's centre line as the course builds it (the same closed spline through its points),
 * seen from above the way the race map shows it: +x to the right and +z DOWN the page. Drawn
 * with +z up it would be a mirror image (see "Handedness" in docs/mighty-kart/NOTES.md).
 */
export function trackOutline(id: TrackId): Outline | null {
  const had = outlines.get(id)
  if (had) return had
  const def = TRACKS[id]
  if (!def) return null
  const pts = def.points
  const m = pts.length
  const SUB = 10
  const xs: number[] = []
  const zs: number[] = []
  for (let i = 0; i < m * SUB; i++) {
    const seg = Math.floor(i / SUB)
    const t = (i % SUB) / SUB
    const a = pts[(seg - 1 + m) % m]
    const b = pts[seg]
    const c = pts[(seg + 1) % m]
    const d = pts[(seg + 2) % m]
    xs.push(catmull(a.x, b.x, c.x, d.x, t))
    zs.push(catmull(a.z, b.z, c.z, d.z, t))
  }
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minZ = Math.min(...zs)
  const maxZ = Math.max(...zs)
  const PAD = 9
  const k = (100 - PAD * 2) / Math.max(maxX - minX, maxZ - minZ, 1)
  const ox = 50 - ((minX + maxX) / 2) * k
  const oy = 50 - ((minZ + maxZ) / 2) * k
  let d = ''
  for (let i = 0; i < xs.length; i++) d += `${i ? 'L' : 'M'}${(ox + xs[i] * k).toFixed(1)} ${(oy + zs[i] * k).toFixed(1)}`
  const out: Outline = {
    d: `${d}Z`,
    sx: ox + xs[0] * k,
    sy: oy + zs[0] * k,
    sdeg: (Math.atan2(zs[1] - zs[0], xs[1] - xs[0]) * 180) / Math.PI,
    road: Math.max(3.2, def.width * k),
  }
  outlines.set(id, out)
  return out
}

export interface ArenaPlan {
  /** The walls. */
  x: number
  y: number
  w: number
  h: number
  /** Each obstacle as [x, y, w, h]. */
  blocks: [number, number, number, number][]
  /** Mud, oil and ice as [x, y, radius, colour]. */
  patches: [number, number, number, string][]
  /** Item boxes as [x, y]. */
  boxes: [number, number][]
}

const PATCH_TINT = { mud: '#8a5a2e', oil: '#1a1a22', ice: '#bfe9ff' }

/** A battle arena from above, in the same 100 x 100 box and the same way up as the tracks. */
export function arenaPlan(id: ArenaId): ArenaPlan | null {
  const a = ARENAS[id]
  if (!a) return null
  const k = 84 / (Math.max(a.halfW, a.halfD) * 2)
  return {
    x: 50 - a.halfW * k,
    y: 50 - a.halfD * k,
    w: a.halfW * 2 * k,
    h: a.halfD * 2 * k,
    blocks: a.blocks.map((b) => [50 + (b.x - b.w / 2) * k, 50 + (b.z - b.d / 2) * k, b.w * k, b.d * k]),
    patches: (a.patches ?? []).map((p) => [50 + p.x * k, 50 + p.z * k, p.r * k, PATCH_TINT[p.kind]]),
    boxes: a.itemBoxes.map((b) => [50 + b.x * k, 50 + b.z * k]),
  }
}
