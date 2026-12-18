// The item pictures: the HUD's item window and roulette, the touch ITEM button, the how-to
// screen. Each is painted once on a canvas in one sticker style: bold shapes, a thin inner
// line, a thick ink outline round the whole picture, a gloss.
import type { ItemId } from '../types'
import { canvas } from './textures'

/** The pictures are painted in a 128 box and kept at twice that. */
const BOX = 128
const SIZE = 256
const INK = '#141b3c'
/** The thick outline round the whole picture, in box units. */
const OUTLINE = 4.6

type G = CanvasRenderingContext2D

const canvases = new Map<ItemId, HTMLCanvasElement>()
const urls = new Map<ItemId, string>()

// ---------------------------------------------------------------- brushes

function vgrad(g: G, y0: number, y1: number, top: string, bottom: string): CanvasGradient {
  const gr = g.createLinearGradient(0, y0, 0, y1)
  gr.addColorStop(0, top)
  gr.addColorStop(1, bottom)
  return gr
}

function hgrad(g: G, x0: number, x1: number, stops: [number, string][]): CanvasGradient {
  const gr = g.createLinearGradient(x0, 0, x1, 0)
  for (const [at, c] of stops) gr.addColorStop(at, c)
  return gr
}

/** Fill the current path and draw its thin inner line. */
function ink(g: G, fill: string | CanvasGradient, lw = 3): void {
  g.fillStyle = fill
  g.fill()
  g.lineWidth = lw
  g.strokeStyle = INK
  g.stroke()
}

function gloss(g: G, x: number, y: number, rx: number, ry: number, rot: number, alpha = 0.85): void {
  g.fillStyle = `rgba(255,255,255,${alpha})`
  g.beginPath()
  g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2)
  g.fill()
}

/** A four-point gleam. */
function sparkle(g: G, x: number, y: number, r: number, fill = '#fff6b8', lw = 2.6): void {
  g.beginPath()
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 - Math.PI / 2
    const rr = i % 2 ? r * 0.3 : r
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr)
  }
  g.closePath()
  ink(g, fill, lw)
  g.fillStyle = '#ffffff'
  g.beginPath()
  g.arc(x, y, r * 0.2, 0, Math.PI * 2)
  g.fill()
}

/** A capsule streak trailing to the left of (x, y): speed. */
function streak(g: G, x: number, y: number, len: number, w: number, fill: string | CanvasGradient): void {
  g.beginPath()
  g.moveTo(x, y - w / 2)
  g.quadraticCurveTo(x - len * 0.5, y - w * 0.45, x - len, y)
  g.quadraticCurveTo(x - len * 0.5, y + w * 0.45, x, y + w / 2)
  g.closePath()
  ink(g, fill, 2.4)
}

/** Circles as one lumpy shape: outlined together, then filled together. */
function lumps(g: G, circles: number[][], fill: string | CanvasGradient, lw = 3): void {
  g.strokeStyle = INK
  g.lineWidth = lw * 2
  for (const [x, y, r] of circles) {
    g.beginPath()
    g.arc(x, y, r, 0, Math.PI * 2)
    g.stroke()
  }
  g.fillStyle = fill
  g.beginPath()
  for (const [x, y, r] of circles) {
    g.moveTo(x + r, y)
    g.arc(x, y, r, 0, Math.PI * 2)
  }
  g.fill()
}

function lumpsPath(g: G, circles: number[][]): void {
  g.beginPath()
  for (const [x, y, r] of circles) {
    g.moveTo(x + r, y)
    g.arc(x, y, r, 0, Math.PI * 2)
  }
}

// ---------------------------------------------------------------- the things

/** A trigger bottle of tire shine, about 100 tall, standing on the origin's line. */
function bottle(g: G, x: number, y: number, s: number, rot: number): void {
  g.save()
  g.translate(x, y)
  g.rotate(rot)
  g.scale(s, s)
  // The trigger, behind the head.
  g.lineCap = 'round'
  g.strokeStyle = INK
  g.lineWidth = 10
  g.beginPath()
  g.moveTo(13, -36)
  g.quadraticCurveTo(22, -30, 19, -17)
  g.stroke()
  g.strokeStyle = '#59648c'
  g.lineWidth = 5
  g.stroke()
  // The body, shouldered up to the neck.
  g.beginPath()
  g.moveTo(-23, 38)
  g.quadraticCurveTo(-23, 47, -14, 47)
  g.lineTo(14, 47)
  g.quadraticCurveTo(23, 47, 23, 38)
  g.lineTo(23, 4)
  g.bezierCurveTo(23, -10, 10, -10, 10, -22)
  g.lineTo(-10, -22)
  g.bezierCurveTo(-10, -10, -23, -10, -23, 4)
  g.closePath()
  ink(g, hgrad(g, -23, 23, [[0, '#ff6a55'], [0.55, '#e3262b'], [1, '#a5121c']]))
  // The label, with a tire on it.
  g.beginPath()
  g.roundRect(-16, 6, 32, 31, 5)
  ink(g, '#fffdf4', 2.4)
  g.beginPath()
  g.arc(0, 21.5, 11.6, 0, Math.PI * 2)
  g.fillStyle = INK
  g.fill()
  g.beginPath()
  g.arc(0, 21.5, 5.6, 0, Math.PI * 2)
  g.fillStyle = '#d5dcec'
  g.fill()
  g.beginPath()
  g.arc(0, 21.5, 2, 0, Math.PI * 2)
  g.fillStyle = INK
  g.fill()
  g.strokeStyle = 'rgba(255,255,255,0.75)'
  g.lineWidth = 1.8
  g.beginPath()
  g.arc(0, 21.5, 8.8, Math.PI * 1.05, Math.PI * 1.5)
  g.stroke()
  // The collar and the sprayer's head.
  g.beginPath()
  g.roundRect(-12, -29, 24, 9, 2)
  ink(g, '#ffd23a', 2.4)
  g.beginPath()
  g.moveTo(-12, -29)
  g.lineTo(-12, -43)
  g.quadraticCurveTo(-12, -52, -3, -52)
  g.lineTo(17, -52)
  g.lineTo(29, -46)
  g.lineTo(29, -39)
  g.lineTo(13, -38)
  g.lineTo(9, -29)
  g.closePath()
  ink(g, hgrad(g, -12, 29, [[0, '#4a5680'], [1, '#232b4f']]))
  // The wet shine down its side.
  g.fillStyle = 'rgba(255,255,255,0.55)'
  g.beginPath()
  g.roundRect(-18.5, 2, 5, 38, 2.5)
  g.fill()
  gloss(g, -5, -46, 5, 2, 0, 0.5)
  g.restore()
}

/** A ball of car wash foam, r about 1 at scale 1 around (x, y). */
function foam(g: G, x: number, y: number, r: number): void {
  const c = [
    [0, 0.02, 0.72],
    [-0.56, -0.12, 0.44],
    [-0.28, -0.56, 0.46],
    [0.3, -0.58, 0.48],
    [0.62, -0.12, 0.44],
    [0.5, 0.42, 0.44],
    [0, 0.6, 0.44],
    [-0.5, 0.42, 0.42],
  ].map(([cx, cy, cr]) => [x + cx * r, y + cy * r, cr * r])
  const fill = g.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.1, x, y, r * 1.15)
  fill.addColorStop(0, '#ffffff')
  fill.addColorStop(0.6, '#f1f9ff')
  fill.addColorStop(1, '#a9d6f7')
  lumps(g, c, fill, Math.max(2.2, r * 0.075))
  // Shade under each lump and a few bubbles in the foam.
  g.save()
  lumpsPath(g, c)
  g.clip()
  g.fillStyle = 'rgba(92,160,224,0.5)'
  g.beginPath()
  g.ellipse(x + r * 0.18, y + r * 1.02, r * 1.05, r * 0.5, -0.12, 0, Math.PI * 2)
  g.fill()
  g.restore()
  g.strokeStyle = '#7fb9ea'
  g.lineWidth = Math.max(1.6, r * 0.06)
  g.lineCap = 'round'
  for (const [cx, cy, cr, a0, a1] of [
    [-0.3, 0.1, 0.3, 0.4, 2.0],
    [0.34, -0.1, 0.26, -0.6, 1.1],
    [0.06, 0.5, 0.22, 0.2, 2.2],
  ]) {
    g.beginPath()
    g.arc(x + cx * r, y + cy * r, cr * r, a0, a1)
    g.stroke()
  }
  gloss(g, x - r * 0.36, y - r * 0.5, r * 0.2, r * 0.11, -0.6, 0.95)
  gloss(g, x + r * 0.36, y - r * 0.56, r * 0.08, r * 0.06, 0, 0.9)
}

function drop(g: G, x: number, y: number, s: number, rot: number, fill: string | CanvasGradient): void {
  g.save()
  g.translate(x, y)
  g.rotate(rot)
  g.scale(s, s)
  g.beginPath()
  g.moveTo(0, -13)
  g.bezierCurveTo(4, -5, 8, 0, 8, 5)
  g.bezierCurveTo(8, 10, 4, 13, 0, 13)
  g.bezierCurveTo(-4, 13, -8, 10, -8, 5)
  g.bezierCurveTo(-8, 0, -4, -5, 0, -13)
  g.closePath()
  ink(g, fill, 3 / s)
  gloss(g, -3, 5, 1.8, 3, 0.3, 0.55)
  g.restore()
}

// ---------------------------------------------------------------- the nine

function paint(id: ItemId, g: G): void {
  g.lineJoin = 'round'
  g.lineCap = 'round'
  switch (id) {
    case 'shine':
      bottle(g, 58, 66, 1.05, -0.2)
      sparkle(g, 101, 30, 17)
      sparkle(g, 108, 62, 8, '#ffffff', 2.2)
      break
    case 'shine3':
      bottle(g, 32, 75, 0.74, -0.42)
      bottle(g, 85, 76, 0.74, 0.26)
      bottle(g, 58, 71, 0.86, -0.06)
      sparkle(g, 104, 24, 12)
      break
    case 'slick': {
      // A puddle of soapy water with a bar of soap skating across it.
      g.beginPath()
      g.moveTo(12, 86)
      g.bezierCurveTo(8, 70, 30, 64, 46, 68)
      g.bezierCurveTo(62, 58, 96, 60, 106, 70)
      g.bezierCurveTo(124, 72, 122, 92, 106, 96)
      g.bezierCurveTo(100, 110, 70, 112, 58, 104)
      g.bezierCurveTo(44, 112, 16, 106, 12, 86)
      g.closePath()
      ink(g, vgrad(g, 62, 110, '#b9efff', '#3fa9ee'))
      g.strokeStyle = 'rgba(255,255,255,0.9)'
      g.lineWidth = 3.4
      g.beginPath()
      g.moveTo(24, 82)
      g.quadraticCurveTo(30, 74, 44, 75)
      g.stroke()
      g.beginPath()
      g.moveTo(74, 102)
      g.quadraticCurveTo(92, 103, 104, 90)
      g.stroke()
      // The bar.
      g.save()
      g.translate(62, 58)
      g.rotate(-0.24)
      g.beginPath()
      g.roundRect(-31, -8, 62, 30, 11)
      ink(g, '#d83f8c')
      g.beginPath()
      g.roundRect(-31, -19, 62, 32, 12)
      ink(g, vgrad(g, -19, 13, '#ffc1de', '#ff72b4'))
      g.strokeStyle = 'rgba(255,255,255,0.75)'
      g.lineWidth = 2.6
      g.beginPath()
      g.ellipse(0, -3, 17, 7.5, 0, 0, Math.PI * 2)
      g.stroke()
      gloss(g, -18, -12, 7, 2.6, -0.1, 0.85)
      g.restore()
      // Bubbles coming off it.
      for (const [x, y, r] of [[101, 44, 10], [113, 60, 6], [21, 55, 8], [89, 27, 6]]) {
        g.beginPath()
        g.arc(x, y, r, 0, Math.PI * 2)
        ink(g, 'rgba(226,247,255,0.95)', 2.6)
        gloss(g, x - r * 0.3, y - r * 0.35, r * 0.3, r * 0.2, -0.6, 1)
      }
      break
    }
    case 'suds':
      streak(g, 40, 44, 32, 9, '#8fe1ff')
      streak(g, 32, 68, 26, 10, '#ffffff')
      streak(g, 40, 92, 32, 9, '#8fe1ff')
      foam(g, 76, 66, 40)
      break
    case 'suds3':
      foam(g, 64, 39, 26)
      foam(g, 36, 86, 26)
      foam(g, 92, 86, 26)
      break
    case 'seeker': {
      // A sponge with a temper, and the heat coming off its tail.
      const flame = hgrad(g, 4, 44, [[0, '#ffe45a'], [1, '#ff6a1a']])
      streak(g, 46, 46, 38, 11, flame)
      streak(g, 40, 68, 36, 13, flame)
      streak(g, 46, 90, 38, 11, flame)
      g.save()
      g.translate(74, 66)
      g.rotate(-0.12)
      g.beginPath()
      g.roundRect(-40, -30, 80, 60, 13)
      ink(g, vgrad(g, -30, 30, '#ffe95e', '#f7a71c'))
      // The green scrubbing side on top.
      g.save()
      g.beginPath()
      g.roundRect(-40, -30, 80, 60, 13)
      g.clip()
      g.fillStyle = vgrad(g, -30, -12, '#5fe08f', '#1f9d5d')
      g.fillRect(-40, -30, 80, 17)
      g.fillStyle = INK
      g.fillRect(-40, -13.5, 80, 2.8)
      g.fillStyle = 'rgba(206,120,10,0.55)'
      for (const [x, y, rx, ry] of [[-28, 20, 5, 3.4], [-8, 23, 3.4, 2.4], [27, 21, 5.5, 3.6], [31, -3, 3, 2.2], [-33, -2, 2.6, 2]]) {
        g.beginPath()
        g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
        g.fill()
      }
      g.restore()
      g.beginPath()
      g.roundRect(-40, -30, 80, 60, 13)
      g.lineWidth = 3
      g.strokeStyle = INK
      g.stroke()
      // Eyes on the road ahead, brows down.
      for (const sx of [-14, 15]) {
        g.beginPath()
        g.ellipse(sx, 4, 10.5, 11.5, 0, 0, Math.PI * 2)
        ink(g, '#ffffff', 2.6)
        g.fillStyle = INK
        g.beginPath()
        g.arc(sx + 3.5, 5.5, 5.4, 0, Math.PI * 2)
        g.fill()
        g.fillStyle = '#ffffff'
        g.beginPath()
        g.arc(sx + 5.2, 3.4, 1.8, 0, Math.PI * 2)
        g.fill()
      }
      g.strokeStyle = INK
      g.lineWidth = 6
      g.beginPath()
      g.moveTo(-28, -11)
      g.lineTo(-5, -3)
      g.moveTo(30, -11)
      g.lineTo(7, -3)
      g.stroke()
      g.lineWidth = 3.2
      g.beginPath()
      g.moveTo(-8, 22)
      g.quadraticCurveTo(1, 17, 11, 21)
      g.stroke()
      gloss(g, -26, -23.5, 9, 2.4, 0, 0.6)
      g.restore()
      break
    }
    case 'wax': {
      // A tin of wax, lid off, alight.
      g.beginPath()
      g.moveTo(20, 66)
      g.lineTo(20, 94)
      g.bezierCurveTo(20, 114, 108, 114, 108, 94)
      g.lineTo(108, 66)
      g.closePath()
      ink(g, hgrad(g, 20, 108, [[0, '#ff6a55'], [0.5, '#e3262b'], [1, '#93101a']]))
      g.save()
      g.beginPath()
      g.moveTo(20, 66)
      g.lineTo(20, 94)
      g.bezierCurveTo(20, 114, 108, 114, 108, 94)
      g.lineTo(108, 66)
      g.closePath()
      g.clip()
      g.fillStyle = '#ffd23a'
      g.beginPath()
      g.moveTo(18, 84)
      g.bezierCurveTo(30, 102, 98, 102, 110, 84)
      g.lineTo(110, 95)
      g.bezierCurveTo(98, 113, 30, 113, 18, 95)
      g.closePath()
      g.fill()
      g.fillStyle = 'rgba(255,255,255,0.4)'
      g.fillRect(27, 66, 6, 44)
      g.restore()
      g.beginPath()
      g.ellipse(64, 66, 44, 15, 0, 0, Math.PI * 2)
      ink(g, '#ffe9a0')
      g.beginPath()
      g.ellipse(64, 67, 36, 10.5, 0, 0, Math.PI * 2)
      ink(g, vgrad(g, 56, 78, '#ffd84a', '#ff9d1a'), 2.4)
      // The flame.
      g.beginPath()
      g.moveTo(64, 72)
      g.bezierCurveTo(38, 70, 36, 44, 52, 30)
      g.bezierCurveTo(53, 40, 58, 42, 60, 36)
      g.bezierCurveTo(60, 22, 66, 14, 74, 8)
      g.bezierCurveTo(72, 24, 92, 34, 92, 52)
      g.bezierCurveTo(92, 64, 80, 72, 64, 72)
      g.closePath()
      ink(g, vgrad(g, 8, 72, '#ff4a1a', '#ff9a1a'))
      g.beginPath()
      g.moveTo(64, 70)
      g.bezierCurveTo(48, 68, 48, 52, 58, 44)
      g.bezierCurveTo(60, 50, 64, 48, 66, 40)
      g.bezierCurveTo(70, 34, 70, 30, 72, 28)
      g.bezierCurveTo(74, 40, 84, 44, 84, 56)
      g.bezierCurveTo(84, 64, 76, 70, 64, 70)
      g.closePath()
      g.fillStyle = '#ffd84a'
      g.fill()
      g.beginPath()
      g.ellipse(66, 60, 9, 9, 0, 0, Math.PI * 2)
      g.fillStyle = '#fffbe0'
      g.fill()
      sparkle(g, 103, 30, 11, '#ffffff', 2.4)
      sparkle(g, 26, 40, 9, '#ffffff', 2.2)
      break
    }
    case 'mud': {
      // A storm cloud of mud, raining.
      for (const [x, y, s, r] of [[30, 100, 0.85, 0.3], [56, 107, 1.05, 0.3], [82, 101, 0.85, 0.3], [102, 90, 0.62, 0.3]]) drop(g, x, y, s, r, vgrad(g, -13, 13, '#9a6a3e', '#5c3619'))
      const c = [
        [33, 60, 21],
        [52, 40, 24],
        [78, 42, 23],
        [96, 60, 19],
        [64, 62, 24],
      ]
      lumps(g, c, vgrad(g, 18, 88, '#a87447', '#5c3619'))
      g.save()
      lumpsPath(g, c)
      g.clip()
      g.fillStyle = 'rgba(45,22,8,0.5)'
      g.beginPath()
      g.ellipse(66, 90, 62, 20, 0, 0, Math.PI * 2)
      g.fill()
      g.restore()
      // The folds of it, and a wet shine.
      g.strokeStyle = '#3f2412'
      g.lineWidth = 3.2
      for (const [x, y, r, a0, a1] of [[40, 58, 13, 0.5, 2.1], [68, 56, 14, 0.2, 1.7], [90, 58, 10, 0.1, 1.5]]) {
        g.beginPath()
        g.arc(x, y, r, a0, a1)
        g.stroke()
      }
      gloss(g, 44, 29, 11, 4.4, -0.5, 0.5)
      gloss(g, 82, 29, 5, 2.6, 0.3, 0.4)
      break
    }
    case 'bubble': {
      // A soap bubble big enough to sit inside, with the shield it is.
      const fill = g.createRadialGradient(64, 64, 14, 64, 64, 49)
      fill.addColorStop(0, 'rgba(202,240,255,0.26)')
      fill.addColorStop(0.62, 'rgba(150,222,255,0.5)')
      fill.addColorStop(0.9, 'rgba(96,196,255,0.95)')
      fill.addColorStop(1, 'rgba(160,226,255,1)')
      g.beginPath()
      g.arc(64, 64, 48, 0, Math.PI * 2)
      ink(g, fill, 3.4)
      // The colours that slide round a bubble.
      g.lineWidth = 4.4
      g.strokeStyle = 'rgba(255,150,214,0.95)'
      g.beginPath()
      g.arc(64, 64, 40, 0.25, 1.25)
      g.stroke()
      g.strokeStyle = 'rgba(255,236,130,0.95)'
      g.beginPath()
      g.arc(64, 64, 40, 1.45, 2.0)
      g.stroke()
      // The shield.
      g.beginPath()
      g.moveTo(64, 39)
      g.bezierCurveTo(72, 45, 80, 46, 86, 46)
      g.bezierCurveTo(87, 68, 78, 82, 64, 90)
      g.bezierCurveTo(50, 82, 41, 68, 42, 46)
      g.bezierCurveTo(48, 46, 56, 45, 64, 39)
      g.closePath()
      ink(g, vgrad(g, 39, 90, '#ffffff', '#bfe6ff'))
      g.beginPath()
      g.moveTo(64, 49)
      g.bezierCurveTo(69, 52, 74, 53, 78, 53)
      g.bezierCurveTo(78, 66, 72, 76, 64, 81)
      g.closePath()
      g.fillStyle = '#2f8fe6'
      g.fill()
      g.beginPath()
      g.moveTo(64, 49)
      g.bezierCurveTo(59, 52, 54, 53, 50, 53)
      g.bezierCurveTo(50, 66, 56, 76, 64, 81)
      g.closePath()
      g.fillStyle = '#4fb8ff'
      g.fill()
      gloss(g, 40, 38, 13, 6.5, -0.75, 0.95)
      gloss(g, 91, 92, 5, 3, -0.75, 0.7)
      break
    }
  }
}

/** The art with a thick ink line round its whole outside, on a soft shadow. */
function sticker(art: HTMLCanvasElement): HTMLCanvasElement {
  const k = SIZE / BOX
  // Everything the art covers, as solid ink (see-through paint counts as covered).
  const [solid, sg] = canvas(SIZE, SIZE)
  for (let i = 0; i < 12; i++) sg.drawImage(art, 0, 0)
  sg.globalCompositeOperation = 'source-in'
  sg.fillStyle = INK
  sg.fillRect(0, 0, SIZE, SIZE)
  // That, swollen: the outline. Then cut the inside back out, so a bubble stays clear.
  const [ring, rg] = canvas(SIZE, SIZE)
  const r = OUTLINE * k
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2
    rg.drawImage(solid, Math.cos(a) * r, Math.sin(a) * r)
  }
  // Cut a little inside the art's edge, under its own line, so no seam shows between the two.
  const [core, cg] = canvas(SIZE, SIZE)
  cg.drawImage(solid, 0, 0)
  cg.globalCompositeOperation = 'destination-in'
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    cg.drawImage(solid, Math.cos(a) * 1.3 * k, Math.sin(a) * 1.3 * k)
  }
  const [out, og] = canvas(SIZE, SIZE)
  og.shadowColor = 'rgba(6,10,30,0.4)'
  og.shadowBlur = 5 * k
  og.shadowOffsetY = 2.6 * k
  og.drawImage(ring, 0, 0)
  og.shadowColor = 'transparent'
  og.globalCompositeOperation = 'destination-out'
  og.drawImage(core, 0, 0)
  og.globalCompositeOperation = 'source-over'
  og.drawImage(art, 0, 0)
  return out
}

/** The item's picture as a canvas (256 x 256), for drawing straight into another. */
export function itemCanvas(id: ItemId): HTMLCanvasElement {
  let c = canvases.get(id)
  if (!c) {
    const [art, g] = canvas(SIZE, SIZE)
    g.scale(SIZE / BOX, SIZE / BOX)
    paint(id, g)
    c = sticker(art)
    canvases.set(id, c)
  }
  return c
}

/** A data URL of the item's picture (256 x 256). */
export function itemIcon(id: ItemId): string {
  let url = urls.get(id)
  if (!url) {
    url = itemCanvas(id).toDataURL('image/png')
    urls.set(id, url)
  }
  return url
}
