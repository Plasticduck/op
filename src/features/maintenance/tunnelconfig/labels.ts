import { presetOf } from './catalog'
import type { ConfigItem } from './layout'

// Where the top view writes each name. A name that fits inside its piece goes there.
// Pieces in the tunnel get a callout outside the wall, written along it like a drawing's
// callouts, so pieces a few feet apart don't fight for room: driver's side, wall to wall
// and center pieces above the top wall, passenger side pieces below the ruler. Anything
// else gets its name underneath. A wall to wall or center piece whose name doesn't fit
// above goes below. Text and area names always show; a piece's name that would still
// overlap one already placed is left off (it's still in the tooltip and the list), except
// the picked piece's, which always shows.

export type Label = {
  id: string
  text: string
  x: number
  y: number
  vertical: boolean
  anchor: 'start' | 'middle' | 'end'
  baseline: 'central' | 'auto'
  size: number
  tone: 'text' | 'room' | 'name' | 'picked'
}

type Box = { x1: number; y1: number; x2: number; y2: number }
const overlaps = (a: Box, b: Box) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2
// About how wide a character is, in ems: enough to keep names from touching.
const CHAR = 0.58
const NAME = 1.2

export function placeLabels(items: ConfigItem[], half: number, showNames: boolean, selectedId: string | null): Label[] {
  const out: Label[] = []
  const taken: Box[] = []
  for (const i of items) {
    if (!i.label) continue
    if (i.kind === 'label') {
      const size = Math.max(1, Math.min(4, i.h_ft * 0.75))
      const w = i.label.length * CHAR * size * 1.15
      out.push({ id: i.id, text: i.label, x: i.x_ft, y: i.y_ft, vertical: false, anchor: 'middle', baseline: 'central', size, tone: 'text' })
      taken.push({ x1: i.x_ft - w / 2, y1: i.y_ft - size / 2, x2: i.x_ft + w / 2, y2: i.y_ft + size / 2 })
    } else if (i.kind === 'room') {
      const size = 1.4
      const x = i.x_ft - i.w_ft / 2 + 0.8
      const y = i.y_ft - i.h_ft / 2 + 1.9
      out.push({ id: i.id, text: i.label.toUpperCase(), x, y, vertical: false, anchor: 'start', baseline: 'auto', size, tone: 'room' })
      taken.push({ x1: x, y1: y - size, x2: x + i.label.length * CHAR * size * 1.2, y2: y })
    }
  }
  if (!showNames && !selectedId) return out

  const named = items
    .filter((i) => i.label && i.kind !== 'label' && i.kind !== 'room' && (showNames || i.id === selectedId))
    .sort((a, b) => (a.id === selectedId ? -1 : b.id === selectedId ? 1 : a.x_ft - b.x_ft))
  // What stands beside the tunnel, which a callout shouldn't run across.
  const beside: Box[] = named
    .filter((i) => presetOf(i.preset).place === 'free')
    .map((i) => ({ x1: i.x_ft - i.w_ft / 2, y1: i.y_ft - i.h_ft / 2, x2: i.x_ft + i.w_ft / 2, y2: i.y_ft + i.h_ft / 2 }))
  for (const i of named) {
    const place = presetOf(i.preset).place
    const len = i.label.length * CHAR * NAME
    const tone = i.id === selectedId ? 'picked' : 'name'
    let label: Label
    let box: Box
    if (len <= i.w_ft - 0.6 && i.h_ft >= 1.4) {
      label = { id: i.id, text: i.label, x: i.x_ft, y: i.y_ft, vertical: false, anchor: 'middle', baseline: 'central', size: NAME, tone }
      box = { x1: i.x_ft - len / 2, y1: i.y_ft - NAME / 2, x2: i.x_ft + len / 2, y2: i.y_ft + NAME / 2 }
    } else if (place !== 'free' && Math.abs(i.y_ft) <= half) {
      const x1 = i.x_ft - NAME / 2
      const x2 = i.x_ft + NAME / 2
      // Below the wall, clear of the ruler's numbers.
      const rows = { above: -half - 0.7, below: half + 3.6 }
      const boxes = { above: { x1, y1: rows.above - len, x2, y2: rows.above }, below: { x1, y1: rows.below, x2, y2: rows.below + len } }
      const free = (b: Box) => !taken.some((t) => overlaps(t, b)) && !beside.some((t) => overlaps(t, b))
      const row = place === 'wall' ? (i.y_ft > 0 ? 'below' : 'above') : !free(boxes.above) && free(boxes.below) ? 'below' : 'above'
      label = { id: i.id, text: i.label, x: i.x_ft, y: rows[row], vertical: true, anchor: row === 'below' ? 'end' : 'start', baseline: 'central', size: NAME, tone }
      box = boxes[row]
    } else {
      const y = i.y_ft + i.h_ft / 2 + NAME + 0.1
      label = { id: i.id, text: i.label, x: i.x_ft, y, vertical: false, anchor: 'middle', baseline: 'auto', size: NAME, tone }
      box = { x1: i.x_ft - len / 2, y1: y - NAME, x2: i.x_ft + len / 2, y2: y + 0.2 }
    }
    if (tone !== 'picked' && taken.some((t) => overlaps(t, box))) continue
    taken.push(box)
    out.push(label)
  }
  return out
}
