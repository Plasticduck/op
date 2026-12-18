// Cuts the show's character sheets into the game's art: one WebP atlas per character in
// src/features/it/cart/game/art/atlas/ and the generated manifest art/chars.ts (the contract is
// art/types.ts). The sheets in scripts/cart/source/ are the originals: never modify them.
//
//   node scripts/cart/cut-sprites.mjs [--only maxx,tilly] [--review <dir>] [--debug <dir>] [--dry]
//
// --review <dir>  contact sheets of what was written (read back from the WebP): every frame over a
//                 dark, a bright and a checker background, anchors marked. Look at them after a change.
// --debug <dir>   the cut-out mask of each whole sheet, half size, to see what the matting kept.
// --dry           cut and review, but leave the atlases and chars.ts alone.
//
// Each sheet: a top row of four whole-body views (front, three-quarter, side, back) and a bottom
// row of four expressions, on a warm grey studio backdrop with soft floor shadows. The script
// 1. fits the backdrop (it has a slight gradient),
// 2. floods in from the border through everything that is backdrop or a shadow on it, so nothing
//    inside a figure is ever punched out,
// 3. works out a soft edge and takes the backdrop's colour out of the edge pixels,
// 4. finds the eight figures, cuts body, bust (the body down to the hip line) and face frames at
//    one scale per character, packs them and encodes the WebP in headless Chrome.
// A rerun gives the same frames. Deterministic by construction: no randomness, no clock.
import fs from 'node:fs'
import path from 'node:path'
import pngjs from 'pngjs'
import puppeteer from 'puppeteer-core'
import { CHROME, GAME, REPO } from './paths.mjs'

const { PNG } = pngjs

const SRC = path.join(REPO, 'scripts', 'cart', 'source')
const ART = path.join(GAME, 'art')
const ATLAS = path.join(ART, 'atlas')

// ------------------------------------------------------------------------------------------
// What to cut from each sheet.
//   bodyHeight  px height of body.front in the atlas; every bust and body frame of the character
//               is at that one scale
//   hip         the hip line as a fraction of body.front's height, measured down from the top of
//               each view; null = not cut (the bust is the whole body)
//   hipAdj      per-view nudges of the hip line, in sheet px
//   axis        per-view override of where the body's upright axis is, as a fraction of the
//               figure's width (default: the middle of the widest run at the hip line)
//   pockets     open the plain backdrop that is walled in by the figure (between two legs, under
//               an arm), from this many sheet px up (see openPockets); unset = none
//   peel        take the last grey scraps of shadow off the feet (see peelGround)
//   smooth      even out the outline (see smoothOutline)
//   floor       the backdrop is a wall over a lighter floor, too far apart for one colour to stand
//               for both: start the backdrop's fit from the sheet's left and right edges, row by row
//   shadows     [y0, y1] in sheet px: the rows the floor shadows lie in, for a figure that floats
//               clear of them. Outside those rows only the plain backdrop is taken off: a wet shine
//               on mud is the colour of a shadow, and where one reached the outline the flood ate
//               into the body through it
//   open        boxes [x0, y0, x1, y1] in sheet px: backdrop walled in by the figure inside one is
//               opened whatever it measures (a tail curled into a loop, part of it in shade)
//   faces       the bottom row, left to right, as FaceIds
const VIEWS = ['front', 'front34', 'side', 'back']
const CHARS = {
  maxx: { bodyHeight: 440, hip: 0.755, pockets: 250, peel: true, axis: { side: 0.52 }, faces: ['happy', 'sad', 'wow', 'bold'] },
  bubbles: { bodyHeight: 440, hip: null, floats: true, smooth: true, faces: ['happy', 'sad', 'wow', 'bold'] },
  dusty: { bodyHeight: 440, hip: 0.765, pockets: 250, peel: true, faces: ['happy', 'sad', 'wow', 'bold'] },
  sunny: { bodyHeight: 440, hip: 0.735, pockets: 250, peel: true, faces: ['happy', 'sad', 'wow', 'bold'] },
  muddy: {
    bodyHeight: 440,
    hip: 0.72,
    floor: true,
    shadows: [1076, 1184],
    // His tail's loop in the front, three-quarter and back views. (No `pockets`: the whites of his
    // eyes measure as plain backdrop.)
    open: [
      [160, 925, 245, 985],
      [860, 920, 965, 985],
      [2470, 925, 2530, 975],
    ],
    faces: ['happy', 'sad', 'wow', 'bold'],
  },
  tilly: {
    bodyHeight: 340,
    hip: null,
    truck: true,
    // Her cab's far windows only: her headlamp lenses measure as plain backdrop too, and are small.
    pockets: 3000,
    faces: ['happy', 'sad', 'wow', 'bold'],
    // Her tyres, drawn by hand in sheet pixels (see tyreMask): colour cannot tell them from the
    // shadow they stand in.
    tyres: [
      // front view
      { box: [140, 520, 232, 662, 13] },
      { box: [227, 584, 247, 619, 4] },
      { box: [503, 520, 595, 662, 13] },
      { box: [490, 584, 509, 619, 4] },
      // three-quarter view: rear left, front left, front right
      { curve: [[720, 493], [712, 527], [710, 560], [713, 593], [723, 620], [740, 637], [767, 645], [800, 643], [827, 635], [843, 620], [850, 597], [850, 483], [750, 480]] },
      { curve: [[953, 490], [933, 517], [926, 560], [926, 600], [933, 632], [953, 658], [980, 673], [1000, 678], [1020, 678], [1050, 673], [1067, 661], [1080, 641], [1082, 621], [1100, 614], [1112, 590], [1112, 490]] },
      { curve: [[1207, 560], [1207, 593], [1213, 623], [1230, 640], [1253, 650], [1283, 653], [1313, 648], [1337, 631], [1350, 608], [1357, 580], [1357, 560]] },
      // side view
      { wheel: [1602, 576.5, 88, 104] },
      { wheel: [1982, 576.5, 88.5, 104] },
      // back view
      { box: [2215, 520, 2304, 661, 13] },
      { box: [2299, 579, 2318, 619, 4] },
      { box: [2575, 520, 2664, 661, 13] },
      { box: [2558, 579, 2579, 619, 4] },
    ],
  },
}
const ORDER = ['maxx', 'tilly', 'bubbles', 'dusty', 'sunny', 'muddy']

const FACE_SIZE = 192
const PART_WIDTH = 256
const WEBP_QUALITY = 0.9
/** Tilly's grille, as a box measured in windshield widths and heights from the glass's top-left. */
const GRILLE_BOX = { x0: 0.067, x1: 0.898, y0: 1.42, y1: 2.05 }

// ------------------------------------------------------------------------------------------
const args = process.argv.slice(2)
const flag = (name) => {
  const i = args.indexOf(name)
  return i < 0 ? null : args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : ''
}
const only = flag('--only')?.split(',').filter(Boolean)
const reviewDir = flag('--review')
const debugDir = flag('--debug')
const dry = flag('--dry') !== null
const ids = ORDER.filter((id) => !only || only.includes(id))
if (only && ids.length !== only.length) {
  console.error(`unknown character in --only (have: ${ORDER.join(', ')})`)
  process.exit(2)
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)

function readSheet(id) {
  const png = PNG.sync.read(fs.readFileSync(path.join(SRC, `${id}.png`)))
  return { w: png.width, h: png.height, px: png.data }
}

function writePng(file, w, h, rgba) {
  const png = new PNG({ width: w, height: h })
  png.data.set(rgba)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, PNG.sync.write(png))
}

// ------------------------------------------------------------------------------------------
// 1. The backdrop: a coarse grid of its colour, fitted to the cells that are nothing but backdrop
//    and spread under the figures from there.
const CELL = 16

function median(values) {
  const s = Float64Array.from(values).sort()
  return s[s.length >> 1]
}

function fitBackdrop({ w, h, px }, floor) {
  const ring = [[], [], []]
  const take = (x, y) => {
    const o = (y * w + x) * 4
    ring[0].push(px[o])
    ring[1].push(px[o + 1])
    ring[2].push(px[o + 2])
  }
  for (let x = 2; x < w; x += 4) {
    take(x, 2)
    take(x, h - 3)
  }
  for (let y = 2; y < h; y += 4) {
    take(2, y)
    take(w - 3, y)
  }
  const base = ring.map(median)

  const gw = Math.ceil(w / CELL)
  const gh = Math.ceil(h / CELL)
  let grid = new Float32Array(gw * gh * 3)
  for (let i = 0; i < gw * gh; i++) grid.set(base, i * 3)
  if (floor) {
    // The colour at each end of a row of cells (the edges are backdrop all the way down), and a
    // straight line between the two across it.
    const end = (cy, x0) => {
      const c = [[], [], []]
      for (let y = cy * CELL; y < Math.min(h, (cy + 1) * CELL); y++) {
        for (let x = x0; x < x0 + 12; x++) {
          const o = (y * w + x) * 4
          c[0].push(px[o])
          c[1].push(px[o + 1])
          c[2].push(px[o + 2])
        }
      }
      return c.map(median)
    }
    for (let cy = 0; cy < gh; cy++) {
      const left = end(cy, 2)
      const right = end(cy, w - 14)
      for (let cx = 0; cx < gw; cx++) {
        const t = gw > 1 ? cx / (gw - 1) : 0
        grid.set(left.map((v, k) => v + (right[k] - v) * t), (cy * gw + cx) * 3)
      }
    }
  }

  // Twice: against the border's colour first, then against the fit itself with a tighter band,
  // which leaves the soft shadows out of it.
  for (const tol of [16, 7]) {
    const next = new Float32Array(gw * gh * 3)
    const known = new Uint8Array(gw * gh)
    for (let cy = 0; cy < gh; cy++) {
      for (let cx = 0; cx < gw; cx++) {
        const c = cy * gw + cx
        const r0 = grid[c * 3]
        const g0 = grid[c * 3 + 1]
        const b0 = grid[c * 3 + 2]
        let n = 0
        let total = 0
        let sr = 0
        let sg = 0
        let sb = 0
        const yEnd = Math.min(h, (cy + 1) * CELL)
        const xEnd = Math.min(w, (cx + 1) * CELL)
        for (let y = cy * CELL; y < yEnd; y++) {
          for (let x = cx * CELL; x < xEnd; x++) {
            const o = (y * w + x) * 4
            total++
            if (Math.abs(px[o] - r0) < tol && Math.abs(px[o + 1] - g0) < tol && Math.abs(px[o + 2] - b0) < tol) {
              n++
              sr += px[o]
              sg += px[o + 1]
              sb += px[o + 2]
            }
          }
        }
        if (n >= total * 0.98) {
          known[c] = 1
          next[c * 3] = sr / n
          next[c * 3 + 1] = sg / n
          next[c * 3 + 2] = sb / n
        }
      }
    }
    // Spread into the cells under the figures, a ring at a time.
    for (;;) {
      const add = []
      for (let cy = 0; cy < gh; cy++) {
        for (let cx = 0; cx < gw; cx++) {
          const c = cy * gw + cx
          if (known[c]) continue
          let n = 0
          let sr = 0
          let sg = 0
          let sb = 0
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const nx = cx + dx
              const ny = cy + dy
              if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue
              const q = ny * gw + nx
              if (!known[q]) continue
              n++
              sr += next[q * 3]
              sg += next[q * 3 + 1]
              sb += next[q * 3 + 2]
            }
          }
          if (n) add.push(c, sr / n, sg / n, sb / n)
        }
      }
      if (!add.length) break
      for (let i = 0; i < add.length; i += 4) {
        known[add[i]] = 1
        next.set([add[i + 1], add[i + 2], add[i + 3]], add[i] * 3)
      }
    }
    for (let c = 0; c < gw * gh; c++) if (!known[c]) next.set(base, c * 3)
    // Smooth.
    let cur = next
    for (let pass = 0; pass < 3; pass++) {
      const out = new Float32Array(cur.length)
      for (let cy = 0; cy < gh; cy++) {
        for (let cx = 0; cx < gw; cx++) {
          let n = 0
          let sr = 0
          let sg = 0
          let sb = 0
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const q = clamp(cy + dy, 0, gh - 1) * gw + clamp(cx + dx, 0, gw - 1)
              n++
              sr += cur[q * 3]
              sg += cur[q * 3 + 1]
              sb += cur[q * 3 + 2]
            }
          }
          out.set([sr / n, sg / n, sb / n], (cy * gw + cx) * 3)
        }
      }
      cur = out
    }
    grid = cur
  }

  // The backdrop at every pixel (bilinear between cell centres).
  const bg = new Float32Array(w * h * 3)
  for (let y = 0; y < h; y++) {
    const gy = clamp((y + 0.5) / CELL - 0.5, 0, gh - 1)
    const y0 = Math.floor(gy)
    const y1 = Math.min(gh - 1, y0 + 1)
    const fy = gy - y0
    for (let x = 0; x < w; x++) {
      const gx = clamp((x + 0.5) / CELL - 0.5, 0, gw - 1)
      const x0 = Math.floor(gx)
      const x1 = Math.min(gw - 1, x0 + 1)
      const fx = gx - x0
      const o = (y * w + x) * 3
      for (let c = 0; c < 3; c++) {
        const top = grid[(y0 * gw + x0) * 3 + c] * (1 - fx) + grid[(y0 * gw + x1) * 3 + c] * fx
        const bot = grid[(y1 * gw + x0) * 3 + c] * (1 - fx) + grid[(y1 * gw + x1) * 3 + c] * fx
        bg[o + c] = top * (1 - fy) + bot * fy
      }
    }
  }
  return bg
}

// ------------------------------------------------------------------------------------------
// 2. What is backdrop: its colour, or a darker shade of it (a shadow). A shadow keeps the
//    backdrop's hue, so the test is how far a pixel lies from the line black -> backdrop
//    (`off`), and how light it is along that line (`shade`, 1 = the backdrop itself).
const SHADE_MAX = 1.07
const SHADE_LIGHT = 0.72 // from here up: backdrop or a light shadow
const OFF_PLAIN = 7 // allowed distance from the line for the plain backdrop (shade 0.9 and up)
const OFF_SHADOW = 9.5 // ... for a light shadow, whose hue drifts a little
// Below SHADE_LIGHT: a deep shadow, under a foot or a truck. Anything that dark and that neutral
// is one; no character has a dark grey part that touches the backdrop, but for Tilly's tyres.
const SHADE_MIN = 0.12
const OFF_DEEP = 12
const HUE_DEEP = 30 // ... unless its hue is strong for how dark it is (off / shade): a body in deep shade

// Tilly's tyres are the trouble: dark rubber of nearly the backdrop's hue, standing in a
// shadow just as dark, so no test on colour tells them apart (measured: the two overlap in
// shade and in hue). Her tyres are therefore drawn by hand (CHARS.tilly.tyres, in sheet
// pixels): inside a tyre nothing dark is ever shadow.
const TYRE_INSET = 2

function backdropLike({ w, h, px }, bg, tyres, shadows, open) {
  const like = new Uint8Array(w * h)
  // Shadows count everywhere, or (CHARS[id].shadows) only in their rows and in the boxes opened by hand.
  const shaded = shadows ? new Uint8Array(w * h) : null
  if (shaded) {
    shaded.fill(1, shadows[0] * w, (shadows[1] + 1) * w)
    for (const [x0, y0, x1, y1] of open ?? []) for (let y = y0; y <= y1; y++) shaded.fill(1, y * w + x0, y * w + x1 + 1)
  }
  for (let i = 0; i < w * h; i++) {
    const plainOnly = shaded && !shaded[i]
    const r = px[i * 4]
    const g = px[i * 4 + 1]
    const b = px[i * 4 + 2]
    const br = bg[i * 3]
    const bgn = bg[i * 3 + 1]
    const bb = bg[i * 3 + 2]
    const k = (r * br + g * bgn + b * bb) / (br * br + bgn * bgn + bb * bb)
    if (k > SHADE_MAX || k < (plainOnly ? 0.9 : SHADE_MIN)) continue
    const off = Math.hypot(r - k * br, g - k * bgn, b - k * bb)
    if (k >= SHADE_LIGHT) {
      if (off < (k >= 0.9 ? OFF_PLAIN : OFF_SHADOW)) like[i] = 1
    } else if (!(tyres && tyres[i]) && off < OFF_DEEP && off < HUE_DEEP * k) {
      like[i] = 1
    }
  }
  return like
}

/**
 * The hand-drawn tyres as a mask. Shapes, in sheet pixels:
 *   { wheel: [cx, cy, r, rWell] }      a wheel seen side on: a disc of radius r, and above the
 *                                      axle out to rWell, which takes in the dark of the wheel well
 *   { box: [x0, y0, x1, y1, corner] }  a rounded rectangle (a tyre seen from the front or back)
 *   { curve: [[x, y], ...] }           a closed smooth curve through the points
 * A shape may run over the body freely: only dark, neutral pixels are affected by it.
 */
function tyreMask(shapes, w, h) {
  const mask = new Uint8Array(w * h)
  const fillPolygon = (pts) => {
    let y0 = Infinity
    let y1 = -Infinity
    for (const [, y] of pts) {
      y0 = Math.min(y0, y)
      y1 = Math.max(y1, y)
    }
    for (let y = Math.max(0, Math.ceil(y0)); y <= Math.min(h - 1, Math.floor(y1)); y++) {
      const xs = []
      for (let i = 0; i < pts.length; i++) {
        const [ax, ay] = pts[i]
        const [bx, by] = pts[(i + 1) % pts.length]
        if (ay <= y !== by <= y) xs.push(ax + ((y - ay) / (by - ay)) * (bx - ax))
      }
      xs.sort((p, q) => p - q)
      for (let i = 0; i + 1 < xs.length; i += 2) {
        for (let x = Math.max(0, Math.ceil(xs[i])); x <= Math.min(w - 1, Math.floor(xs[i + 1])); x++) mask[y * w + x] = 1
      }
    }
  }
  for (const shape of shapes) {
    if (shape.wheel) {
      const [cx, cy, r, rWell] = shape.wheel
      const pts = []
      for (let i = 0; i < 96; i++) {
        const a = (i / 96) * Math.PI * 2
        const rad = Math.sin(a) >= 0 ? r : rWell // y grows downward: sin >= 0 is the lower half
        pts.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad])
      }
      fillPolygon(pts)
    } else if (shape.box) {
      const [x0, y0, x1, y1, c] = shape.box
      const pts = []
      for (const [ox, oy, from] of [
        [x1 - c, y1 - c, 0],
        [x0 + c, y1 - c, 0.25],
        [x0 + c, y0 + c, 0.5],
        [x1 - c, y0 + c, 0.75],
      ]) {
        for (let i = 0; i <= 8; i++) {
          const a = (from + i / 32) * Math.PI * 2
          pts.push([ox + Math.cos(a) * c, oy + Math.sin(a) * c])
        }
      }
      fillPolygon(pts)
    } else {
      const p = shape.curve
      const n = p.length
      const pts = []
      for (let i = 0; i < n; i++) {
        const [p0, p1, p2, p3] = [p[(i + n - 1) % n], p[i], p[(i + 1) % n], p[(i + 2) % n]]
        for (let s = 0; s < 8; s++) {
          const t = s / 8
          const at = (k) =>
            0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t * t + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t * t * t)
          pts.push([at(0), at(1)])
        }
      }
      fillPolygon(pts)
    }
  }
  // Drawn on the tyres' outlines; taken in a little, so that no sliver of the lighter shadow
  // beside a tyre is kept with it. Where a tyre's own edge is left outside, the soft-edge pass
  // (matte) gives it back: against a lighter shadow it can tell rubber by its shade.
  return allOnes(mask, w, h, TYRE_INSET, 0)
}

/** Everything reachable from the border through backdrop-like pixels (4-connected). */
function floodOutside(like, w, h) {
  const outside = new Uint8Array(w * h)
  const stack = new Int32Array(w * h)
  let sp = 0
  const push = (i) => {
    if (like[i] && !outside[i]) {
      outside[i] = 1
      stack[sp++] = i
    }
  }
  for (let x = 0; x < w; x++) {
    push(x)
    push((h - 1) * w + x)
  }
  for (let y = 0; y < h; y++) {
    push(y * w)
    push(y * w + w - 1)
  }
  while (sp) {
    const p = stack[--sp]
    const x = p % w
    if (x > 0) push(p - 1)
    if (x < w - 1) push(p + 1)
    if (p >= w) push(p - w)
    if (p < w * (h - 1)) push(p + w)
  }
  return outside
}

/**
 * Backdrop the flood could not reach: the gap between an arm and the body where the hand
 * touches the hip, the space between two legs standing in one shadow, the far window seen
 * through Tilly's cab. Such a pocket is the plain backdrop to the letter: its mean shade is 1
 * and it sits on the backdrop's line. The whites of an eye, teeth and goggle lenses are
 * backdrop-like too, and walled in, but measure a little off on one count or the other
 * (shade 0.92..0.98 or 1.03..1.05, or `off` 4 and up), so they stay. Opt-in per sheet
 * (CHARS[id].pockets = the smallest pocket to open, in sheet px): never Bubbles, whose own
 * body is backdrop seen through her.
 */
const POCKET_SHADE = 0.025 // mean shade within this of 1
const POCKET_OFF = 3.8 // mean distance from the backdrop's line under this

function openPockets({ w, h, px }, bg, like, outside, id) {
  const walled = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) walled[i] = like[i] && !outside[i] ? 1 : 0
  const { lab, comps } = label(walled, w, h)
  const shade = new Float64Array(comps.length)
  const shade2 = new Float64Array(comps.length)
  const offSum = new Float64Array(comps.length)
  for (let i = 0; i < w * h; i++) {
    if (!lab[i]) continue
    const br = bg[i * 3]
    const bgn = bg[i * 3 + 1]
    const bb = bg[i * 3 + 2]
    const k = (px[i * 4] * br + px[i * 4 + 1] * bgn + px[i * 4 + 2] * bb) / (br * br + bgn * bgn + bb * bb)
    shade[lab[i]] += k
    shade2[lab[i]] += k * k
    offSum[lab[i]] += Math.hypot(px[i * 4] - k * br, px[i * 4 + 1] - k * bgn, px[i * 4 + 2] - k * bb)
  }
  const open = new Set()
  const found = []
  for (const c of comps.slice(1)) {
    if (CHARS[id].open?.some(([x0, y0, x1, y1]) => c.x0 >= x0 && c.y0 >= y0 && c.x1 <= x1 && c.y1 <= y1)) {
      found.push(`${c.area} px at ${c.x0},${c.y0}..${c.x1},${c.y1} (opened by hand)`)
      open.add(c.id)
      continue
    }
    if (c.area < 250) continue
    const mean = shade[c.id] / c.area
    const opened = !!CHARS[id].pockets && c.area >= CHARS[id].pockets && Math.abs(mean - 1) < POCKET_SHADE && offSum[c.id] / c.area < POCKET_OFF
    found.push(`${c.area} px at ${c.x0},${c.y0}..${c.x1},${c.y1} shade ${mean.toFixed(3)} sd ${Math.sqrt(Math.max(0, shade2[c.id] / c.area - mean * mean)).toFixed(3)} off ${(offSum[c.id] / c.area).toFixed(2)}${opened ? ' (opened)' : ''}`)
    if (opened) open.add(c.id)
  }
  if (open.size) for (let i = 0; i < w * h; i++) if (open.has(lab[i])) outside[i] = 1
  return found
}

/** Connected regions of a mask (8-connected), with their boxes. comps[0] is unused. */
function label(mask, w, h) {
  const lab = new Int32Array(w * h)
  const comps = [null]
  const stack = new Int32Array(w * h)
  for (let i = 0; i < w * h; i++) {
    if (!mask[i] || lab[i]) continue
    const id = comps.length
    let sp = 0
    stack[sp++] = i
    lab[i] = id
    const c = { id, area: 0, x0: w, y0: h, x1: 0, y1: 0, cx: 0, cy: 0 }
    while (sp) {
      const p = stack[--sp]
      const x = p % w
      const y = (p - x) / w
      c.area++
      c.cx += x
      c.cy += y
      if (x < c.x0) c.x0 = x
      if (x > c.x1) c.x1 = x
      if (y < c.y0) c.y0 = y
      if (y > c.y1) c.y1 = y
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy
        if (ny < 0 || ny >= h) continue
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          if (nx < 0 || nx >= w) continue
          const q = ny * w + nx
          if (mask[q] && !lab[q]) {
            lab[q] = id
            stack[sp++] = q
          }
        }
      }
    }
    c.cx /= c.area
    c.cy /= c.area
    comps.push(c)
  }
  return { lab, comps }
}

/** out = 1 where every pixel within r (a square) is 1. Beyond the image counts as `edge`. */
function allOnes(mask, w, h, r, edge) {
  const win = 2 * r + 1
  const tmp = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    const row = y * w
    let sum = 0
    for (let i = -r; i <= r; i++) sum += i < 0 || i >= w ? edge : mask[row + i]
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum === win ? 1 : 0
      const drop = x - r
      const add = x + r + 1
      sum -= drop < 0 || drop >= w ? edge : mask[row + drop]
      sum += add < 0 || add >= w ? edge : mask[row + add]
    }
  }
  const out = new Uint8Array(w * h)
  for (let x = 0; x < w; x++) {
    let sum = 0
    for (let i = -r; i <= r; i++) sum += i < 0 || i >= h ? edge : tmp[i * w + x]
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum === win ? 1 : 0
      const drop = y - r
      const add = y + r + 1
      sum -= drop < 0 || drop >= h ? edge : tmp[drop * w + x]
      sum += add < 0 || add >= h ? edge : tmp[add * w + x]
    }
  }
  return out
}

/**
 * The last scraps of contact shadow: slivers that hang on under a foot because their hue has
 * drifted past what the flood takes for shadow. Near the ground (the lowest PEEL_ZONE of a
 * standing figure) anything grey on the figure's rim is peeled off, a pixel deep at a time; a
 * foot's own colours are far from grey, so the peel stops at the foot. Opt-in (CHARS[id].peel):
 * not for Tilly, whose tyres are grey.
 */
const PEEL_ZONE = 0.08
const PEEL_OFF = 16
const PEEL_DEPTH = 10

function peelGround({ w, h, px }, bg, mask, fig, figure) {
  const y0 = Math.round(figure.y1 - (figure.y1 - figure.y0) * PEEL_ZONE)
  const y1 = Math.min(h - 1, figure.y1 + 2)
  const x0 = Math.max(0, figure.x0 - 2)
  const x1 = Math.min(w - 1, figure.x1 + 2)
  const grey = (i) => {
    const br = bg[i * 3]
    const bgn = bg[i * 3 + 1]
    const bb = bg[i * 3 + 2]
    const k = (px[i * 4] * br + px[i * 4 + 1] * bgn + px[i * 4 + 2] * bb) / (br * br + bgn * bgn + bb * bb)
    return k <= 1.1 && Math.hypot(px[i * 4] - k * br, px[i * 4 + 1] - k * bgn, px[i * 4 + 2] - k * bb) < PEEL_OFF
  }
  for (let pass = 0; pass < PEEL_DEPTH; pass++) {
    const off = []
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * w + x
        if (fig[i] !== figure.n) continue
        const rim = (x > 0 && !mask[i - 1]) || (x < w - 1 && !mask[i + 1]) || (y > 0 && !mask[i - w]) || (y < h - 1 && !mask[i + w])
        if (rim && grey(i)) off.push(i)
      }
    }
    if (!off.length) break
    for (const i of off) {
      mask[i] = 0
      fig[i] = 0
    }
  }
}

/**
 * Bubbles' rim is close to the backdrop's colour in places, so the flood stops a pixel early here
 * and a pixel late there. A majority vote over the 5x5 around each rim pixel, twice, evens the
 * outline out without moving it. Only for her (CHARS[id].smooth): it would eat a thin strand.
 */
function smoothOutline(mask, fig, w, h) {
  for (let pass = 0; pass < 2; pass++) {
    const flips = []
    for (let y = 2; y < h - 2; y++) {
      for (let x = 2; x < w - 2; x++) {
        const i = y * w + x
        const m = mask[i]
        if (mask[i - 1] === m && mask[i + 1] === m && mask[i - w] === m && mask[i + w] === m) continue
        let n = 0
        let owner = 0
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const q = i + dy * w + dx
            n += mask[q]
            if (fig[q]) owner = fig[q]
          }
        }
        if (m ? n < 12 : n > 13) flips.push(i, owner)
      }
    }
    for (let k = 0; k < flips.length; k += 2) {
      const i = flips[k]
      mask[i] = mask[i] ? 0 : 1
      fig[i] = mask[i] ? flips[k + 1] : 0
    }
  }
}

const LOOSE_HUE = 14 // mean `off` a loose piece needs to be taken for part of a character

/**
 * The eight figures of a sheet: the mask of everything that is not backdrop, minus specks, and
 * each figure's box. Top row left to right, then the bottom row.
 */
function segment(sheet, bg, id) {
  const { w, h } = sheet
  const tyres = CHARS[id].tyres ? tyreMask(CHARS[id].tyres, w, h) : null
  const like = backdropLike(sheet, bg, tyres, CHARS[id].shadows, CHARS[id].open)
  const outside = floodOutside(like, w, h)
  const pockets = openPockets(sheet, bg, like, outside, id)
  const raw = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) raw[i] = outside[i] ? 0 : 1
  const { lab, comps } = label(raw, w, h)
  const sorted = comps.slice(1).sort((a, b) => b.area - a.area)
  if (sorted.length < 8) throw new Error(`${id}: found ${sorted.length} figures, expected 8`)
  const figures = sorted.slice(0, 8).map((c) => ({ ...c, ids: new Set([c.id]) }))
  // A loose piece close to a figure (a strand, a fingertip) goes with it if it has a colour of
  // its own; a grey one is a scrap of shadow, and the rest are specks.
  const hue = new Float64Array(comps.length)
  for (let i = 0; i < w * h; i++) {
    if (!lab[i]) continue
    const br = bg[i * 3]
    const bgn = bg[i * 3 + 1]
    const bb = bg[i * 3 + 2]
    const k = (sheet.px[i * 4] * br + sheet.px[i * 4 + 1] * bgn + sheet.px[i * 4 + 2] * bb) / (br * br + bgn * bgn + bb * bb)
    hue[lab[i]] += Math.hypot(sheet.px[i * 4] - k * br, sheet.px[i * 4 + 1] - k * bgn, sheet.px[i * 4 + 2] - k * bb)
  }
  let dropped = 0
  for (const c of sorted.slice(8)) {
    const near =
      c.area >= 120 &&
      hue[c.id] / c.area >= LOOSE_HUE &&
      figures.find((f) => c.x1 >= f.x0 - 30 && c.x0 <= f.x1 + 30 && c.y1 >= f.y0 - 30 && c.y0 <= f.y1 + 30)
    if (!near) {
      if (c.area > 1500) console.warn(`  ${id}: dropped a loose region of ${c.area} px at ${c.x0},${c.y0}..${c.x1},${c.y1}`)
      dropped++
      continue
    }
    near.ids.add(c.id)
    near.x0 = Math.min(near.x0, c.x0)
    near.y0 = Math.min(near.y0, c.y0)
    near.x1 = Math.max(near.x1, c.x1)
    near.y1 = Math.max(near.y1, c.y1)
  }
  const owner = new Map()
  figures.forEach((f, i) => f.ids.forEach((c) => owner.set(c, i + 1)))
  const mask = new Uint8Array(w * h)
  const fig = new Uint8Array(w * h) // which figure a pixel belongs to, 1-based
  for (let i = 0; i < w * h; i++) {
    const o = owner.get(lab[i])
    if (o) {
      mask[i] = 1
      fig[i] = o
    }
  }
  const byRow = figures.map((f, i) => ({ ...f, n: i + 1 })).sort((a, b) => a.cy - b.cy)
  const top = byRow.slice(0, 4).sort((a, b) => a.cx - b.cx)
  const bottom = byRow.slice(4).sort((a, b) => a.cx - b.cx)
  if (Math.max(...top.map((f) => f.y1)) >= Math.min(...bottom.map((f) => f.y0))) {
    console.warn(`  ${id}: the rows overlap, check the figure order`)
  }
  if (CHARS[id].peel) for (const figure of top) peelGround(sheet, bg, mask, fig, figure)
  if (CHARS[id].smooth) smoothOutline(mask, fig, w, h)
  return { mask, fig, top, bottom, dropped, like, tyres, pockets }
}

// ------------------------------------------------------------------------------------------
// 3. The soft edge. Well inside a figure a pixel is the figure's; well outside it is nothing. In
//    the band between, a pixel is a mix of the figure's colour F (taken from the nearest pixel
//    well inside) and the local backdrop B (the nearest pixel well outside, so a shadow under a
//    foot counts as the backdrop there): alpha is where it lies between the two, and its colour
//    is given back without the backdrop's share.
function matte({ w, h, px }, mask, bg) {
  const inside2 = allOnes(mask, w, h, 2, 0)
  const inside1 = allOnes(mask, w, h, 1, 0)
  const out = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) out[i] = mask[i] ? 0 : 1
  const outside3 = allOnes(out, w, h, 3, 1)

  const alpha = new Float32Array(w * h)
  const col = new Float32Array(w * h * 3)
  const hard = [] // band pixels whose alpha could not be measured
  const F = [0, 0, 0]
  const B = [0, 0, 0]

  /** Mean colour of the pixels of `set` in the 3x3 around p. */
  const meanAround = (set, p, into) => {
    const x = p % w
    const y = (p - x) / w
    let n = 0
    let r = 0
    let g = 0
    let b = 0
    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy
      if (ny < 0 || ny >= h) continue
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx
        if (nx < 0 || nx >= w) continue
        const q = ny * w + nx
        if (!set[q]) continue
        n++
        r += px[q * 4]
        g += px[q * 4 + 1]
        b += px[q * 4 + 2]
      }
    }
    into[0] = r / n
    into[1] = g / n
    into[2] = b / n
  }
  /** Nearest pixel of `set` within `radius` of (x, y), or -1. */
  const nearest = (set, x, y, radius) => {
    let best = -1
    let bestD = Infinity
    const y0 = Math.max(0, y - radius)
    const y1 = Math.min(h - 1, y + radius)
    const x0 = Math.max(0, x - radius)
    const x1 = Math.min(w - 1, x + radius)
    for (let ny = y0; ny <= y1; ny++) {
      const dy = ny - y
      for (let nx = x0; nx <= x1; nx++) {
        const q = ny * w + nx
        if (!set[q]) continue
        const dx = nx - x
        const d = dx * dx + dy * dy
        if (d < bestD) {
          bestD = d
          best = q
        }
      }
    }
    return best
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (outside3[i]) continue
      const r = px[i * 4]
      const g = px[i * 4 + 1]
      const b = px[i * 4 + 2]
      col[i * 3] = r
      col[i * 3 + 1] = g
      col[i * 3 + 2] = b
      if (inside2[i]) {
        alpha[i] = 1
        continue
      }
      // The band.
      let f = nearest(inside2, x, y, 7)
      let fSet = inside2
      if (f < 0) {
        f = nearest(inside1, x, y, 4)
        fSet = inside1
      }
      if (f < 0) {
        // A strand too thin to have an inside: keep it as it is.
        hard.push(i)
        continue
      }
      meanAround(fSet, f, F)
      const bq = nearest(outside3, x, y, 9)
      if (bq >= 0) {
        meanAround(outside3, bq, B)
      } else {
        // No open backdrop near (a slit between an arm and the body): the fitted backdrop will do.
        B[0] = bg[i * 3]
        B[1] = bg[i * 3 + 1]
        B[2] = bg[i * 3 + 2]
      }
      const vr = F[0] - B[0]
      const vg = F[1] - B[1]
      const vb = F[2] - B[2]
      const vv = vr * vr + vg * vg + vb * vb
      if (vv < 24 * 24) {
        // The figure is nearly the backdrop's colour here: nothing to measure against.
        hard.push(i)
        continue
      }
      const cr = r - B[0]
      const cg = g - B[1]
      const cb = b - B[2]
      const t = (cr * vr + cg * vg + cb * vb) / vv
      // How far off the line F..B: a pixel far off it is some other part of the figure (a
      // highlight, another colour), not a mix.
      const off = Math.hypot(cr - t * vr, cg - t * vg, cb - t * vb)
      if (mask[i] && off > 0.28 * Math.sqrt(vv)) {
        alpha[i] = 1
        continue
      }
      const a = clamp(t, 0, 1)
      alpha[i] = a
      if (a >= 0.999) continue
      if (a > 0.45) {
        col[i * 3] = clamp(B[0] + cr / a, 0, 255)
        col[i * 3 + 1] = clamp(B[1] + cg / a, 0, 255)
        col[i * 3 + 2] = clamp(B[2] + cb / a, 0, 255)
      } else {
        col[i * 3] = F[0]
        col[i * 3 + 1] = F[1]
        col[i * 3 + 2] = F[2]
      }
    }
  }
  // Drop the faintest haze and firm up the nearly solid.
  for (let i = 0; i < w * h; i++) {
    const a = alpha[i]
    if (a > 0 && a < 1) alpha[i] = clamp((a - 0.06) / 0.88, 0, 1)
  }
  // Where nothing could be measured the edge is the mask's own, a hard step: soften it to the
  // share of the mask in the 3x3 around.
  for (const i of hard) {
    const x = i % w
    const y = (i - x) / w
    let n = 0
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx
        const ny = y + dy
        if (nx >= 0 && ny >= 0 && nx < w && ny < h) n += mask[ny * w + nx]
      }
    }
    alpha[i] = n / 9
  }
  return { alpha, col }
}

// ------------------------------------------------------------------------------------------
// 4. Frames.

/** A figure's pixels as premultiplied floats, cropped to what is visible (plus a 1 px rim). */
function cutFigure(sheet, cut, figure, segmentation) {
  const { w, h } = sheet
  const pad = 5
  const bx0 = Math.max(0, figure.x0 - pad)
  const by0 = Math.max(0, figure.y0 - pad)
  const bx1 = Math.min(w - 1, figure.x1 + pad)
  const by1 = Math.min(h - 1, figure.y1 + pad)
  const bw = bx1 - bx0 + 1
  const bh = by1 - by0 + 1
  // Only this figure's pixels and their soft rim: nothing of a neighbour that reaches into the box.
  const notMine = new Uint8Array(bw * bh)
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) notMine[y * bw + x] = segmentation.fig[(by0 + y) * w + bx0 + x] === figure.n ? 0 : 1
  }
  const far = allOnes(notMine, bw, bh, 4, 1)
  let x0 = bw
  let y0 = bh
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      if (far[y * bw + x]) continue
      if (cut.alpha[(by0 + y) * w + bx0 + x] < 0.02) continue
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
  }
  x0 = Math.max(0, x0 - 1)
  y0 = Math.max(0, y0 - 1)
  x1 = Math.min(bw - 1, x1 + 1)
  y1 = Math.min(bh - 1, y1 + 1)
  const fw = x1 - x0 + 1
  const fh = y1 - y0 + 1
  const data = new Float32Array(fw * fh * 4)
  for (let y = 0; y < fh; y++) {
    for (let x = 0; x < fw; x++) {
      if (far[(y0 + y) * bw + x0 + x]) continue
      const s = (by0 + y0 + y) * w + bx0 + x0 + x
      const a = cut.alpha[s]
      const o = (y * fw + x) * 4
      data[o] = cut.col[s * 3] * a
      data[o + 1] = cut.col[s * 3 + 1] * a
      data[o + 2] = cut.col[s * 3 + 2] * a
      data[o + 3] = a
    }
  }
  return { x: bx0 + x0, y: by0 + y0, w: fw, h: fh, data }
}

/** Rows and columns of a cut figure that hold something solid. */
function solidBounds(f) {
  let x0 = f.w
  let y0 = f.h
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < f.h; y++) {
    for (let x = 0; x < f.w; x++) {
      if (f.data[(y * f.w + x) * 4 + 3] < 0.5) continue
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
  }
  return { x0, y0, x1, y1 }
}

/** Solid runs on one row: [start, end] pairs, end inclusive. */
function runs(f, y) {
  const out = []
  let start = -1
  for (let x = 0; x <= f.w; x++) {
    const on = x < f.w && f.data[(y * f.w + x) * 4 + 3] >= 0.5
    if (on && start < 0) start = x
    if (!on && start >= 0) {
      out.push([start, x - 1])
      start = -1
    }
  }
  return out
}

/** Box-filter a premultiplied float image down by `s` (s <= 1). */
function resample(src, sw, sh, s) {
  const dw = Math.max(1, Math.ceil(sw * s - 1e-6))
  const dh = Math.max(1, Math.ceil(sh * s - 1e-6))
  const inv = 1 / s
  const tmp = new Float32Array(dw * sh * 4)
  for (let x = 0; x < dw; x++) {
    const a = x * inv
    const b = Math.min(sw, (x + 1) * inv)
    const i0 = Math.floor(a)
    const i1 = Math.min(sw - 1, Math.ceil(b) - 1)
    for (let y = 0; y < sh; y++) {
      let r = 0
      let g = 0
      let bl = 0
      let al = 0
      for (let i = i0; i <= i1; i++) {
        const wgt = Math.min(b, i + 1) - Math.max(a, i)
        if (wgt <= 0) continue
        const o = (y * sw + i) * 4
        r += src[o] * wgt
        g += src[o + 1] * wgt
        bl += src[o + 2] * wgt
        al += src[o + 3] * wgt
      }
      const o = (y * dw + x) * 4
      tmp[o] = r * s
      tmp[o + 1] = g * s
      tmp[o + 2] = bl * s
      tmp[o + 3] = al * s
    }
  }
  const out = new Float32Array(dw * dh * 4)
  for (let y = 0; y < dh; y++) {
    const a = y * inv
    const b = Math.min(sh, (y + 1) * inv)
    const i0 = Math.floor(a)
    const i1 = Math.min(sh - 1, Math.ceil(b) - 1)
    for (let x = 0; x < dw; x++) {
      let r = 0
      let g = 0
      let bl = 0
      let al = 0
      for (let i = i0; i <= i1; i++) {
        const wgt = Math.min(b, i + 1) - Math.max(a, i)
        if (wgt <= 0) continue
        const o = (i * dw + x) * 4
        r += tmp[o] * wgt
        g += tmp[o + 1] * wgt
        bl += tmp[o + 2] * wgt
        al += tmp[o + 3] * wgt
      }
      const o = (y * dw + x) * 4
      out[o] = r * s
      out[o + 1] = g * s
      out[o + 2] = bl * s
      out[o + 3] = al * s
    }
  }
  return { w: dw, h: dh, data: out }
}

/** An opaque rectangle of the sheet, as premultiplied floats. */
function cutRect({ w, px }, x0, y0, rw, rh) {
  const data = new Float32Array(rw * rh * 4)
  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      const s = ((y0 + y) * w + x0 + x) * 4
      const o = (y * rw + x) * 4
      data[o] = px[s]
      data[o + 1] = px[s + 1]
      data[o + 2] = px[s + 2]
      data[o + 3] = 1
    }
  }
  return { x: x0, y: y0, w: rw, h: rh, data }
}

/** The glass of Tilly's windshield inside one of her straight-on faces: the box of its pale blue. */
function findWindshield(sheet, figure) {
  const { w, px } = sheet
  const fw = figure.x1 - figure.x0 + 1
  const fh = Math.round((figure.y1 - figure.y0 + 1) * 0.62)
  const glass = new Uint8Array(fw * fh)
  for (let y = 0; y < fh; y++) {
    for (let x = 0; x < fw; x++) {
      const o = ((figure.y0 + y) * w + figure.x0 + x) * 4
      if (px[o + 2] > px[o] + 10 && px[o + 2] > 190 && px[o + 1] > 185) glass[y * fw + x] = 1
    }
  }
  const { comps } = label(glass, fw, fh)
  const big = comps.slice(1).sort((a, b) => b.area - a.area)[0]
  if (!big) throw new Error('tilly: no windshield found')
  return { x0: figure.x0 + big.x0, y0: figure.y0 + big.y0, x1: figure.x0 + big.x1, y1: figure.y0 + big.y1 }
}

/**
 * Cut one character. Returns the pictures to pack (each { name, w, h, data }) and a function that
 * turns their places in the atlas into the manifest entry.
 */
function cutCharacter(id) {
  const cfg = CHARS[id]
  const sheet = readSheet(id)
  const bg = fitBackdrop(sheet, cfg.floor)
  const seg = segment(sheet, bg, id)
  const cut = matte(sheet, seg.mask, bg)
  if (debugDir) {
    writeDebug(id, sheet, seg, cut)
    for (const p of seg.pockets) console.log(`  ${id}: walled-in backdrop, ${p}`)
  }

  const pictures = []
  const info = { scale: 0, dropped: seg.dropped, frames: {} }

  // ---- the four views
  const figs = seg.top.map((f) => cutFigure(sheet, cut, f, seg))
  const frontSolid = solidBounds(figs[0])
  const frontH = frontSolid.y1 - frontSolid.y0 + 1
  const scale = cfg.bodyHeight / frontH
  info.scale = scale
  const views = {}
  VIEWS.forEach((view, i) => {
    const f = figs[i]
    const solid = solidBounds(f)
    let axis // sheet px inside the figure
    let ground = solid.y1 + 1
    let hipRow = null // sheet px inside the figure, exclusive
    if (cfg.truck) {
      axis = (solid.x0 + solid.x1 + 1) / 2
    } else if (cfg.floats) {
      // The sphere: as wide as it is in the front view, hanging from the top of the figure. Its
      // arms reach below it and, seen from the side, an eye bulges past it on the right.
      const front = figs[0]
      // Measured down to its middle only: lower, the arms join it and widen the row.
      const widestTo = (yEnd) => {
        let most = 0
        for (let y = frontSolid.y0; y <= Math.min(frontSolid.y1, yEnd); y++) {
          for (const [a, b] of runs(front, y)) most = Math.max(most, b - a + 1)
        }
        return most
      }
      let widest = widestTo(frontSolid.y1)
      widest = widestTo(Math.round(frontSolid.y0 + widest / 2))
      widest = widestTo(Math.round(frontSolid.y0 + widest / 2))
      const radius = widest / 2
      const mid = Math.min(f.h - 1, Math.round(solid.y0 + radius))
      const row = runs(f, mid).sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0]
      axis = view === 'front' || view === 'back' ? (row[0] + row[1] + 1) / 2 : row[0] + radius
      ground = solid.y0 + widest
    } else {
      hipRow = Math.round(solid.y0 + cfg.hip * frontH + (cfg.hipAdj?.[view] ?? 0))
      const row = runs(f, hipRow - 2).sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0]
      axis = cfg.axis?.[view] != null ? solid.x0 + cfg.axis[view] * (solid.x1 - solid.x0 + 1) : (row[0] + row[1] + 1) / 2
    }
    const small = resample(f.data, f.w, f.h, scale)
    const name = `body.${view}`
    pictures.push({ name, ...small })
    views[view] = { name, ax: Math.round(axis * scale), ay: Math.min(small.h, Math.round(ground * scale)), hip: hipRow == null ? null : Math.round(hipRow * scale), small }
  })

  // ---- the four faces
  const faces = {}
  // One scale for the four, so the head is the same size in each: the typical one comes out
  // FACE_SIZE across, and a pose that spreads wider (Sunny's wings up) is wider.
  const faceFigs = seg.bottom.map((figure) => cutFigure(sheet, cut, figure, seg))
  const faceSpans = faceFigs.map((f) => Math.max(f.w, f.h)).sort((a, b) => a - b)
  const faceScale = Math.min(1, FACE_SIZE / faceSpans[1])
  faceFigs.forEach((f, i) => {
    const small = resample(f.data, f.w, f.h, faceScale)
    const name = `face.${cfg.faces[i]}`
    pictures.push({ name, ...small })
    faces[cfg.faces[i]] = { name, ax: Math.round(small.w / 2), ay: Math.round(small.h / 2) }
  })

  // ---- Tilly's windshield and grille
  let parts = null
  if (cfg.truck) {
    parts = { windshield: {}, grille: {} }
    seg.bottom.forEach((figure, i) => {
      const glass = findWindshield(sheet, figure)
      const gw = glass.x1 - glass.x0 + 1
      const gh = glass.y1 - glass.y0 + 1
      // The windshield itself a touch inside the glass's box, clear of the trim around it.
      const inX = Math.round(gw * 0.015)
      const inTop = Math.round(gh * 0.02)
      const inBottom = Math.round(gh * 0.035)
      const boxes = {
        windshield: [glass.x0 + inX, glass.y0 + inTop, gw - inX * 2, gh - inTop - inBottom],
        grille: [
          Math.round(glass.x0 + GRILLE_BOX.x0 * gw),
          Math.round(glass.y0 + GRILLE_BOX.y0 * gh),
          Math.round((GRILLE_BOX.x1 - GRILLE_BOX.x0) * gw),
          Math.round((GRILLE_BOX.y1 - GRILLE_BOX.y0) * gh),
        ],
      }
      for (const part of ['windshield', 'grille']) {
        const [x, y, rw, rh] = boxes[part]
        const rect = cutRect(sheet, x, y, rw, Math.min(rh, sheet.h - y))
        const small = resample(rect.data, rect.w, rect.h, Math.min(1, PART_WIDTH / rect.w))
        const name = `${part}.${cfg.faces[i]}`
        pictures.push({ name, opaque: true, ...small })
        parts[part][cfg.faces[i]] = { name, ax: Math.round(small.w / 2), ay: Math.round(small.h / 2) }
      }
    })
  }

  const manifest = (place) => {
    const frame = (entry) => {
      const p = place.get(entry.name)
      return { x: p.x, y: p.y, w: p.w, h: p.h, ax: entry.ax, ay: entry.ay }
    }
    const body = {}
    const bust = {}
    for (const view of VIEWS) {
      const v = views[view]
      body[view] = frame(v)
      if (v.hip == null) {
        bust[view] = { ...body[view] }
        continue
      }
      // The bust is the body's own picture down to the hip line, trimmed to what is left of it.
      const { w: sw, data } = v.small
      let x0 = sw
      let x1 = -1
      for (let y = 0; y < v.hip; y++) {
        for (let x = 0; x < sw; x++) {
          if (data[(y * sw + x) * 4 + 3] < 8 / 255) continue
          if (x < x0) x0 = x
          if (x > x1) x1 = x
        }
      }
      bust[view] = { x: body[view].x + x0, y: body[view].y, w: x1 - x0 + 1, h: v.hip, ax: v.ax - x0, ay: v.hip }
    }
    const out = { bust, body, faces: Object.fromEntries(Object.entries(faces).map(([k, e]) => [k, frame(e)])) }
    if (parts) {
      out.parts = Object.fromEntries(
        Object.entries(parts).map(([part, byFace]) => [part, Object.fromEntries(Object.entries(byFace).map(([k, e]) => [k, frame(e)]))]),
      )
    }
    return out
  }
  return { pictures, manifest, info }
}

// ------------------------------------------------------------------------------------------
// Packing: shelves, tallest first, at the width that wastes least.
const GAP = 3

function pack(pictures) {
  const sorted = [...pictures].sort((a, b) => b.h - a.h || b.w - a.w || (a.name < b.name ? -1 : 1))
  let best = null
  const widest = Math.max(...sorted.map((p) => p.w)) + GAP * 2
  for (let width = Math.max(512, Math.ceil(widest / 64) * 64); width <= 2048; width += 64) {
    const place = new Map()
    let x = GAP
    let y = GAP
    let shelf = 0
    let used = 0
    for (const p of sorted) {
      if (x + p.w + GAP > width) {
        x = GAP
        y += shelf + GAP
        shelf = 0
      }
      place.set(p.name, { x, y, w: p.w, h: p.h })
      x += p.w + GAP
      used = Math.max(used, x)
      shelf = Math.max(shelf, p.h)
    }
    const height = y + shelf + GAP
    if (height > 2048) continue
    const trimmed = Math.min(width, used)
    // Ties go to the squarer sheet.
    const cost = trimmed * height + Math.abs(trimmed - height)
    if (!best || cost < best.cost) best = { cost, width: trimmed, height, place }
  }
  if (!best) throw new Error('the frames do not fit a 2048 px atlas')
  return best
}

/** Premultiplied float pictures into one straight-alpha RGBA byte image. */
function compose(pictures, layout) {
  const { width, height, place } = layout
  const out = new Uint8Array(width * height * 4)
  for (const p of pictures) {
    const at = place.get(p.name)
    for (let y = 0; y < p.h; y++) {
      for (let x = 0; x < p.w; x++) {
        const s = (y * p.w + x) * 4
        // An opaque picture's last row and column can be part covered by the resampling: still solid.
        const a = p.data[s + 3]
        if (a <= 1 / 510) continue
        const o = ((at.y + y) * width + at.x + x) * 4
        out[o] = clamp(Math.round(p.data[s] / a), 0, 255)
        out[o + 1] = clamp(Math.round(p.data[s + 1] / a), 0, 255)
        out[o + 2] = clamp(Math.round(p.data[s + 2] / a), 0, 255)
        out[o + 3] = p.opaque ? 255 : clamp(Math.round(a * 255), 0, 255)
      }
    }
  }
  return out
}

// ------------------------------------------------------------------------------------------
// WebP, through Chrome's canvas (nothing in node_modules writes it). Returns the file's bytes and
// the picture read back from them, which is what the review sheets show.
async function encodeWebp(page, rgba, width, height) {
  const png = new PNG({ width, height })
  png.data.set(rgba)
  const b64 = PNG.sync.write(png).toString('base64')
  const res = await page.evaluate(
    async (src, quality) => {
      const load = async (url) => {
        const img = new Image()
        img.src = url
        await img.decode()
        return img
      }
      const toUrl = (blob) =>
        new Promise((resolve) => {
          const fr = new FileReader()
          fr.onload = () => resolve(fr.result)
          fr.readAsDataURL(blob)
        })
      const img = await load('data:image/png;base64,' + src)
      const c = document.createElement('canvas')
      c.width = img.width
      c.height = img.height
      c.getContext('2d').drawImage(img, 0, 0)
      const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/webp', quality))
      if (!blob || blob.type !== 'image/webp') return null
      const webp = await toUrl(blob)
      const back = await load(webp)
      const c2 = document.createElement('canvas')
      c2.width = back.width
      c2.height = back.height
      c2.getContext('2d').drawImage(back, 0, 0)
      return { webp, back: c2.toDataURL('image/png') }
    },
    b64,
    WEBP_QUALITY,
  )
  if (!res) throw new Error('Chrome did not encode WebP')
  const bytes = Buffer.from(res.webp.slice(res.webp.indexOf(',') + 1), 'base64')
  const back = PNG.sync.read(Buffer.from(res.back.slice(res.back.indexOf(',') + 1), 'base64'))
  return { bytes, back: back.data }
}

// ------------------------------------------------------------------------------------------
// Review and debug pictures.

function writeDebug(id, sheet, seg, cut) {
  const { w, h, px } = sheet
  const dw = w >> 1
  const dh = h >> 1
  const out = new Uint8Array(dw * dh * 4)
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      const s = y * 2 * w + x * 2
      const a = cut.alpha[s]
      const o = (y * dw + x) * 4
      // The cut-out over magenta: anything grey left over, or eaten away, shows at once.
      out[o] = Math.round(cut.col[s * 3] * a + 255 * (1 - a))
      out[o + 1] = Math.round(cut.col[s * 3 + 1] * a)
      out[o + 2] = Math.round(cut.col[s * 3 + 2] * a + 255 * (1 - a))
      out[o + 3] = 255
      if (!seg.mask[s] && a === 0) {
        // Dim copy of what was removed, so shadows can be told from backdrop.
        out[o] = (255 + px[s * 4]) >> 1
        out[o + 1] = px[s * 4 + 1] >> 2
        out[o + 2] = (255 + px[s * 4 + 2]) >> 1
      }
    }
  }
  writePng(path.join(debugDir, `${id}-mask.png`), dw, dh, out)
  // Full size: what the backdrop test said. Green = backdrop-like and reached from the border
  // (removed), yellow = backdrop-like but walled in (kept), the rest as it is in the sheet.
  const full = new Uint8Array(w * h * 4)
  for (let i = 0; i < w * h; i++) {
    const removed = seg.like[i] && !seg.mask[i]
    const walled = seg.like[i] && seg.mask[i]
    full[i * 4] = removed ? px[i * 4] >> 2 : walled ? 255 : px[i * 4]
    full[i * 4 + 1] = removed ? 160 + (px[i * 4 + 1] >> 2) : walled ? 230 : px[i * 4 + 1]
    full[i * 4 + 2] = removed ? px[i * 4 + 2] >> 2 : walled ? 0 : px[i * 4 + 2]
    full[i * 4 + 3] = 255
    // The hand-drawn tyres, outlined in red.
    if (seg.tyres?.[i] && (!seg.tyres[i - 1] || !seg.tyres[i + 1] || !seg.tyres[i - w] || !seg.tyres[i + w])) {
      full[i * 4] = 255
      full[i * 4 + 1] = 0
      full[i * 4 + 2] = 0
    }
  }
  writePng(path.join(debugDir, `${id}-like.png`), w, h, full)
}

function writeReview(id, atlas, width, entry) {
  const rows = [
    VIEWS.map((v) => ['body ' + v, entry.body[v]]),
    VIEWS.map((v) => ['bust ' + v, entry.bust[v]]),
    Object.entries(entry.faces).map(([k, f]) => ['face ' + k, f]),
  ]
  if (entry.parts) {
    rows.push(Object.entries(entry.parts.windshield).map(([k, f]) => ['windshield ' + k, f]))
    rows.push(Object.entries(entry.parts.grille).map(([k, f]) => ['grille ' + k, f]))
  }
  const gap = 14
  const sheetW = Math.max(...rows.map((r) => r.reduce((s, [, f]) => s + f.w + gap, gap)))
  const sheetH = rows.reduce((s, r) => s + Math.max(...r.map(([, f]) => f.h)) + gap, gap)
  const backs = {
    dark: () => [26, 30, 44],
    bright: () => [246, 246, 240],
    checker: (x, y) => (((x >> 4) + (y >> 4)) & 1 ? [150, 150, 150] : [205, 205, 205]),
    // The colours the game will put behind them most: road grey, grass, sky.
    game: (x, y) => (y % 240 < 80 ? [74, 78, 86] : y % 240 < 160 ? [86, 150, 70] : [120, 190, 240]),
  }
  for (const [name, back] of Object.entries(backs)) {
    const out = new Uint8Array(sheetW * sheetH * 4)
    for (let y = 0; y < sheetH; y++) {
      for (let x = 0; x < sheetW; x++) {
        const c = back(x, y)
        const o = (y * sheetW + x) * 4
        out[o] = c[0]
        out[o + 1] = c[1]
        out[o + 2] = c[2]
        out[o + 3] = 255
      }
    }
    let y0 = gap
    for (const row of rows) {
      let x0 = gap
      for (const [, f] of row) {
        for (let y = 0; y < f.h; y++) {
          for (let x = 0; x < f.w; x++) {
            const s = ((f.y + y) * width + f.x + x) * 4
            const a = atlas[s + 3] / 255
            if (!a) continue
            const o = ((y0 + y) * sheetW + x0 + x) * 4
            out[o] = Math.round(atlas[s] * a + out[o] * (1 - a))
            out[o + 1] = Math.round(atlas[s + 1] * a + out[o + 1] * (1 - a))
            out[o + 2] = Math.round(atlas[s + 2] * a + out[o + 2] * (1 - a))
          }
        }
        // The anchor: a green cross with a dark rim.
        for (let d = -7; d <= 7; d++) {
          for (const [dx, dy] of [
            [d, 0],
            [0, d],
          ]) {
            for (const [ex, ey, c] of [
              [0, 1, 0],
              [1, 0, 0],
              [0, 0, 1],
            ]) {
              const px = x0 + f.ax + dx + ex
              const py = y0 + f.ay + dy + ey
              if (px < 0 || py < 0 || px >= sheetW || py >= sheetH) continue
              const o = (py * sheetW + px) * 4
              out[o] = c ? 60 : 0
              out[o + 1] = c ? 255 : 0
              out[o + 2] = c ? 90 : 0
            }
          }
        }
        x0 += f.w + gap
      }
      y0 += Math.max(...row.map(([, f]) => f.h)) + gap
    }
    writePng(path.join(reviewDir, `${id}-${name}.png`), sheetW, sheetH, out)
  }
}

// ------------------------------------------------------------------------------------------
function manifestSource(entries) {
  const f = (o) => `{ x: ${o.x}, y: ${o.y}, w: ${o.w}, h: ${o.h}, ax: ${o.ax}, ay: ${o.ay} }`
  const group = (o, indent) =>
    '{\n' +
    Object.entries(o)
      .map(([k, v]) => `${indent}  ${k}: ${f(v)},\n`)
      .join('') +
    `${indent}}`
  let s = '// GENERATED by scripts/cart/cut-sprites.mjs from the sheets in scripts/cart/source/. Do not edit:\n'
  s += '// change the script (or the sheets) and run it again. The contract is ./types.ts.\n'
  s += "import type { ArtCharId, CharArt } from './types'\n"
  for (const id of Object.keys(entries).sort()) s += `import ${id}Url from './atlas/${id}.webp'\n`
  s += '\nexport const CHAR_ART: Record<ArtCharId, CharArt> = {\n'
  for (const id of ORDER) {
    const e = entries[id]
    s += `  ${id}: {\n    url: ${id}Url,\n    width: ${e.width},\n    height: ${e.height},\n`
    s += `    bust: ${group(e.bust, '    ')},\n    body: ${group(e.body, '    ')},\n    faces: ${group(e.faces, '    ')},\n`
    if (e.parts) {
      s += `    parts: {\n      windshield: ${group(e.parts.windshield, '      ')},\n      grille: ${group(e.parts.grille, '      ')},\n    },\n`
    }
    s += '  },\n'
  }
  s += '}\n'
  return s
}

// ------------------------------------------------------------------------------------------
const chrome = CHROME.find((p) => fs.existsSync(p))
if (!chrome) {
  console.error('Chrome not found (it encodes the WebP). Set CHROME_PATH.')
  process.exit(1)
}
if (!dry && ids.length !== ORDER.length) {
  console.error('--only cuts some characters; chars.ts needs them all. Add --dry to look at a few.')
  process.exit(2)
}

const browser = await puppeteer.launch({ executablePath: chrome, headless: true })
let failed = false
try {
  const page = await browser.newPage()
  await page.goto('about:blank')
  const entries = {}
  for (const id of ids) {
    const t0 = Date.now()
    const { pictures, manifest, info } = cutCharacter(id)
    const layout = pack(pictures)
    const rgba = compose(pictures, layout)
    const { bytes, back } = await encodeWebp(page, rgba, layout.width, layout.height)
    const entry = { width: layout.width, height: layout.height, ...manifest(layout.place) }
    entries[id] = entry
    if (!dry) {
      fs.mkdirSync(ATLAS, { recursive: true })
      fs.writeFileSync(path.join(ATLAS, `${id}.webp`), bytes)
    }
    if (reviewDir) writeReview(id, back, layout.width, entry)
    const size = (o) => `${o.w}x${o.h}`
    console.log(
      `${id}: atlas ${layout.width}x${layout.height}, ${(bytes.length / 1024).toFixed(0)} KB, scale ${info.scale.toFixed(3)}, ` +
        `${info.dropped} specks dropped, ${((Date.now() - t0) / 1000).toFixed(1)} s`,
    )
    console.log(`  body  ${VIEWS.map((v) => `${v} ${size(entry.body[v])}`).join(', ')}`)
    console.log(`  bust  ${VIEWS.map((v) => `${v} ${size(entry.bust[v])}`).join(', ')}`)
    console.log(`  faces ${Object.entries(entry.faces).map(([k, o]) => `${k} ${size(o)}`).join(', ')}`)
    if (entry.parts) {
      console.log(`  windshield ${size(entry.parts.windshield.happy)}, grille ${size(entry.parts.grille.happy)}`)
    }
  }
  if (!dry) {
    fs.writeFileSync(path.join(ART, 'chars.ts'), manifestSource(entries))
    console.log(`wrote ${path.relative(REPO, path.join(ART, 'chars.ts'))}`)
  }
} catch (err) {
  failed = true
  console.error(err)
} finally {
  await browser.close()
}
process.exit(failed ? 1 : 0)
