// Every texture the game uses is painted here on a canvas at load: road, ground, signs,
// the horizon, the little sprites for smoke and sparks. Nothing is downloaded but the
// character atlases and the Mighty Wash logo.
import { CanvasTexture, Color, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, SRGBColorSpace } from 'three'
import type { Texture } from 'three'
import { makeRng } from '../sim/mathx'
import type { Theme } from './themes'

export function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return [c, c.getContext('2d')!]
}

export function toTexture(c: HTMLCanvasElement, repeat = false): CanvasTexture {
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  if (repeat) {
    t.wrapS = RepeatWrapping
    t.wrapT = RepeatWrapping
  }
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.anisotropy = 4
  return t
}

function speckle(g: CanvasRenderingContext2D, w: number, h: number, seed: number, count: number, tones: string[], size: [number, number], alpha: number): void {
  const r = makeRng(seed)
  g.globalAlpha = alpha
  for (let i = 0; i < count; i++) {
    g.fillStyle = tones[r.int(tones.length)]
    const s = r.range(size[0], size[1])
    const x = r.next() * w
    const y = r.next() * h
    g.fillRect(x, y, s, s)
    // Wrap, so the tile repeats without a seam.
    if (x + s > w) g.fillRect(x - w, y, s, s)
    if (y + s > h) g.fillRect(x, y - h, s, s)
  }
  g.globalAlpha = 1
}

const mixA = new Color()
const mixB = new Color()

/** Two colours mixed, as a CSS colour. */
export function mixHex(a: string, b: string, t: number): string {
  return `#${mixA.set(a).lerp(mixB.set(b), t).getHexString()}`
}

/** Calls `draw` for a blob at (x, y) and for each copy of it that a repeating tile needs at its edges. */
function wrapped(w: number, h: number, x: number, y: number, r: number, draw: (x: number, y: number) => void): void {
  for (let oy = -h; oy <= h; oy += h) {
    if (y + oy + r < 0 || y + oy - r > h) continue
    for (let ox = -w; ox <= w; ox += w) {
      if (x + ox + r < 0 || x + ox - r > w) continue
      draw(x + ox, y + oy)
    }
  }
}

/**
 * An rgba() colour with its alpha at nothing: what a gradient must fade to. (Fading to
 * transparent black instead drags a pale colour through grey on the way.)
 */
function clear(tint: string): string {
  return tint.replace(/,[^,]*\)$/, ',0)')
}

/** Soft round blotches of light and dark over a repeating tile. */
function blotches(g: CanvasRenderingContext2D, w: number, h: number, seed: number, count: number, size: [number, number], dark: string, light: string): void {
  const r = makeRng(seed)
  for (let i = 0; i < count; i++) {
    const x = r.next() * w
    const y = r.next() * h
    const rad = r.range(size[0], size[1])
    const tint = i % 3 ? dark : light
    wrapped(w, h, x, y, rad, (px, py) => {
      const gr = g.createRadialGradient(px, py, 0, px, py, rad)
      gr.addColorStop(0, tint)
      gr.addColorStop(1, clear(tint))
      g.fillStyle = gr
      g.fillRect(px - rad, py - rad, rad * 2, rad * 2)
    })
  }
}

/**
 * Asphalt, 16 m across by 32 m along: worn where the karts run, patched and cracked, white edge
 * lines and a broken yellow centre line. u runs across the road (0 is its left edge), v along it.
 */
export function roadTexture(theme: Theme): Texture {
  const W = 512
  const H = 1024
  const [c, g] = canvas(W, H)
  const r = makeRng(11)
  g.fillStyle = theme.road
  g.fillRect(0, 0, W, H)
  blotches(g, W, H, 14, 46, [40, 130], 'rgba(0,0,0,0.10)', 'rgba(255,255,255,0.07)')
  // Rubber down the middle where everyone drives; the edges are left pale and dusty.
  const band = (x0: number, x1: number, tint: string) => {
    const gr = g.createLinearGradient(x0, 0, x1, 0)
    gr.addColorStop(0, clear(tint))
    gr.addColorStop(0.5, tint)
    gr.addColorStop(1, clear(tint))
    g.fillStyle = gr
    g.fillRect(x0, 0, x1 - x0, H)
  }
  band(80, 432, 'rgba(0,0,0,0.15)')
  band(112, 246, 'rgba(0,0,0,0.09)')
  band(266, 400, 'rgba(0,0,0,0.09)')
  band(-50, 64, 'rgba(255,238,205,0.13)')
  band(W - 64, W + 50, 'rgba(255,238,205,0.13)')
  speckle(g, W, H, 11, 9000, ['#000000', '#ffffff'], [1, 2.4], 0.075)
  speckle(g, W, H, 12, 800, ['#ffffff', '#d8d2c4'], [1.5, 3], 0.085)
  speckle(g, W, H, 13, 260, ['#000000'], [5, 14], 0.045)
  // Cracks, sealed with tar.
  g.strokeStyle = 'rgba(10,10,14,0.3)'
  g.lineWidth = 1.5
  g.lineCap = 'round'
  g.lineJoin = 'round'
  for (let i = 0; i < 5; i++) {
    let x = 40 + r.next() * (W - 80)
    let y = 30 + r.next() * (H - 320)
    g.beginPath()
    g.moveTo(x, y)
    const steps = 5 + r.int(6)
    for (let s = 0; s < steps; s++) {
      x += (r.next() - 0.5) * 46
      y += 14 + r.next() * 30
      g.lineTo(x, y)
    }
    g.stroke()
  }
  // Squares of newer asphalt where it has been dug up and put back.
  for (let i = 0; i < 3; i++) {
    const w = 50 + r.next() * 80
    const h = 70 + r.next() * 130
    const x = 44 + r.next() * (W - 88 - w)
    const y = 20 + r.next() * (H - 40 - h)
    g.fillStyle = i % 2 ? 'rgba(0,0,0,0.09)' : 'rgba(255,255,255,0.04)'
    g.fillRect(x, y, w, h)
    g.strokeStyle = 'rgba(10,10,14,0.2)'
    g.lineWidth = 2
    g.strokeRect(x, y, w, h)
  }
  // Seams where one day's paving met the next.
  g.fillStyle = 'rgba(0,0,0,0.2)'
  g.fillRect(0, 0, W, 2)
  g.fillRect(0, H / 2 + 36, W, 2)
  // Paint: a white line down each edge, yellow dashes down the middle.
  g.globalAlpha = 0.94
  g.fillStyle = theme.roadLine
  g.fillRect(13, 0, 8, H)
  g.fillRect(W - 21, 0, 8, H)
  g.fillStyle = mixHex('#f6c531', theme.roadLine, 0.15)
  for (let k = 0; k < 4; k++) g.fillRect(W / 2 - 4, k * 256 + 70, 8, 104)
  g.globalAlpha = 1
  // Worn paint: flecks of road showing through.
  g.fillStyle = theme.road
  for (let i = 0; i < 520; i++) {
    const which = r.int(3)
    const x = (which === 0 ? 13 : which === 1 ? W - 21 : W / 2 - 4) + r.next() * 8
    g.globalAlpha = 0.25 + r.next() * 0.4
    g.fillRect(x, r.next() * H, 1 + r.next() * 2.5, 1 + r.next() * 5)
  }
  g.globalAlpha = 1
  const t = toTexture(c, true)
  t.anisotropy = 8
  return t
}

/** What the ground of a theme is made of, read from its colour. */
function groundKind(theme: Theme, snow: boolean): 'snow' | 'grass' | 'dirt' {
  if (snow) return 'snow'
  const hsl = mixA.set(theme.ground).getHSL({ h: 0, s: 0, l: 0 })
  return hsl.h > 0.14 && hsl.h < 0.46 && hsl.s > 0.12 ? 'grass' : 'dirt'
}

/**
 * Rough ground, a 10 m tile that the terrain tints: grass in blades and clumps, dirt with
 * pebbles, cracks and dry tufts, or wind-drifted snow.
 */
export function groundTexture(theme: Theme, snow = false): Texture {
  const S = 512
  const [c, g] = canvas(S, S)
  const kind = groundKind(theme, snow)
  const r = makeRng(21)
  g.fillStyle = kind === 'snow' ? '#f2f5fa' : '#f4f4f4'
  g.fillRect(0, 0, S, S)
  g.lineCap = 'round'
  if (kind === 'snow') {
    blotches(g, S, S, 23, 46, [40, 120], 'rgba(96,128,176,0.10)', 'rgba(255,255,255,0.5)')
    // Ripples the wind leaves, all leaning the same way.
    for (let i = 0; i < 60; i++) {
      const x = r.next() * S
      const y = r.next() * S
      const len = 30 + r.next() * 70
      g.strokeStyle = i % 2 ? 'rgba(90,120,170,0.055)' : 'rgba(255,255,255,0.4)'
      g.lineWidth = 1.5 + r.next() * 2
      wrapped(S, S, x, y, len, (px, py) => {
        g.beginPath()
        g.moveTo(px - len / 2, py)
        g.quadraticCurveTo(px, py - 5 - len * 0.06, px + len / 2, py + 2)
        g.stroke()
      })
    }
    speckle(g, S, S, 24, 700, ['#ffffff'], [1, 2], 0.9)
    speckle(g, S, S, 25, 500, ['#7f95b5'], [1, 2], 0.12)
  } else if (kind === 'grass') {
    blotches(g, S, S, 23, 150, [18, 60], 'rgba(0,0,0,0.085)', 'rgba(255,255,255,0.10)')
    // Blades: short strokes leaning every way, darker ones in clumps.
    for (let i = 0; i < 3400; i++) {
      const x = r.next() * S
      const y = r.next() * S
      const len = 4 + r.next() * 7
      const a = -Math.PI / 2 + (r.next() - 0.5) * 1.5
      g.strokeStyle = i % 4 === 0 ? 'rgba(255,255,255,0.16)' : `rgba(0,0,0,${0.06 + r.next() * 0.1})`
      g.lineWidth = 1 + r.next() * 0.8
      g.beginPath()
      g.moveTo(x, y)
      g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len)
      g.stroke()
    }
    for (let i = 0; i < 70; i++) {
      const x = 14 + r.next() * (S - 28)
      const y = 14 + r.next() * (S - 28)
      g.strokeStyle = 'rgba(0,0,0,0.16)'
      g.lineWidth = 1.4
      for (let b = 0; b < 7; b++) {
        const a = -Math.PI / 2 + (b - 3) * 0.24 + (r.next() - 0.5) * 0.2
        g.beginPath()
        g.moveTo(x, y)
        g.lineTo(x + Math.cos(a) * (7 + r.next() * 5), y + Math.sin(a) * (7 + r.next() * 5))
        g.stroke()
      }
    }
    speckle(g, S, S, 22, 1600, ['#000000', '#ffffff'], [1, 2], 0.06)
  } else {
    blotches(g, S, S, 23, 120, [20, 70], 'rgba(0,0,0,0.075)', 'rgba(255,255,255,0.09)')
    speckle(g, S, S, 22, 5200, ['#000000', '#ffffff'], [1, 2.4], 0.07)
    // Cracks in the hardpan.
    g.strokeStyle = 'rgba(0,0,0,0.13)'
    g.lineWidth = 1.2
    for (let i = 0; i < 26; i++) {
      let x = 20 + r.next() * (S - 40)
      let y = 20 + r.next() * (S - 40)
      g.beginPath()
      g.moveTo(x, y)
      for (let s = 0; s < 4; s++) {
        x += (r.next() - 0.5) * 30
        y += (r.next() - 0.5) * 30
        g.lineTo(Math.max(4, Math.min(S - 4, x)), Math.max(4, Math.min(S - 4, y)))
      }
      g.stroke()
    }
    // Pebbles: a dark stone with the sun on one side.
    for (let i = 0; i < 230; i++) {
      const x = 6 + r.next() * (S - 12)
      const y = 6 + r.next() * (S - 12)
      const s = 1.5 + r.next() * 3.2
      g.fillStyle = 'rgba(0,0,0,0.22)'
      g.beginPath()
      g.ellipse(x, y, s, s * 0.75, r.next() * 3, 0, Math.PI * 2)
      g.fill()
      g.fillStyle = 'rgba(255,255,255,0.32)'
      g.beginPath()
      g.ellipse(x - s * 0.3, y - s * 0.3, s * 0.5, s * 0.35, 0, 0, Math.PI * 2)
      g.fill()
    }
    // Tufts of dry grass.
    for (let i = 0; i < 46; i++) {
      const x = 14 + r.next() * (S - 28)
      const y = 14 + r.next() * (S - 28)
      g.strokeStyle = i % 3 ? 'rgba(0,0,0,0.17)' : 'rgba(255,255,255,0.22)'
      g.lineWidth = 1.2
      for (let b = 0; b < 6; b++) {
        const a = -Math.PI / 2 + (b - 2.5) * 0.3 + (r.next() - 0.5) * 0.2
        g.beginPath()
        g.moveTo(x, y)
        g.lineTo(x + Math.cos(a) * (6 + r.next() * 6), y + Math.sin(a) * (6 + r.next() * 6))
        g.stroke()
      }
    }
  }
  const t = toTexture(c, true)
  t.anisotropy = 8
  // The tile's average colour, for the land's shader: far off it draws this and not the tile.
  t.userData.mean = meanHex(c)
  return t
}

/** The average colour of a canvas, as a CSS colour. */
function meanHex(c: HTMLCanvasElement): string {
  const [, g] = canvas(1, 1)
  g.imageSmoothingQuality = 'high'
  // Halved a step at a time: one big shrink skips most of the pixels.
  let from: HTMLCanvasElement = c
  for (let s = Math.max(c.width, c.height) >> 1; s > 1; s >>= 1) {
    const [half, hg] = canvas(s, s)
    hg.drawImage(from, 0, 0, s, s)
    from = half
  }
  g.drawImage(from, 0, 0, 1, 1)
  const d = g.getImageData(0, 0, 1, 1).data
  return `#${[d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`
}

/**
 * A kerb, 3 m of it: a block of each colour along v, a white rim on its outer edge (u = 1) and
 * the scuffs of tyres.
 */
export function curbTexture(theme: Theme): Texture {
  const W = 64
  const H = 256
  const [c, g] = canvas(W, H)
  g.fillStyle = theme.curbA
  g.fillRect(0, 0, W, H / 2)
  g.fillStyle = theme.curbB
  g.fillRect(0, H / 2, W, H / 2)
  // The bevel: lit on the side that faces the road, shaded on the far one.
  const gr = g.createLinearGradient(0, 0, W, 0)
  gr.addColorStop(0, 'rgba(255,255,255,0.20)')
  gr.addColorStop(0.3, 'rgba(255,255,255,0)')
  gr.addColorStop(0.72, 'rgba(0,0,0,0)')
  gr.addColorStop(1, 'rgba(0,0,0,0.22)')
  g.fillStyle = gr
  g.fillRect(0, 0, W, H)
  g.fillStyle = 'rgba(0,0,0,0.28)'
  g.fillRect(0, 0, W, 2)
  g.fillRect(0, H / 2 - 1, W, 2)
  speckle(g, W, H, 31, 260, ['#000000'], [1, 3], 0.12)
  // Tyre scuffs, along the way of travel.
  const r = makeRng(32)
  g.strokeStyle = 'rgba(0,0,0,0.16)'
  for (let i = 0; i < 16; i++) {
    const x = 6 + r.next() * 40
    const y = r.next() * H
    g.lineWidth = 2 + r.next() * 3
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(x + (r.next() - 0.5) * 4, y + 20 + r.next() * 40)
    g.stroke()
  }
  return toTexture(c, true)
}

export function checkerTexture(): Texture {
  const [c, g] = canvas(128, 32)
  for (let y = 0; y < 2; y++) {
    for (let x = 0; x < 8; x++) {
      g.fillStyle = (x + y) % 2 ? '#15151a' : '#fafafa'
      g.fillRect(x * 16, y * 16, 16, 16)
    }
  }
  const t = toTexture(c, true)
  t.magFilter = LinearFilter
  return t
}

/** Chevrons for a boost strip: scrolled along v by the renderer. */
export function boostTexture(): Texture {
  const [c, g] = canvas(64, 64)
  g.fillStyle = '#ff7a1a'
  g.fillRect(0, 0, 64, 64)
  g.fillStyle = '#ffe14a'
  for (let k = -1; k < 3; k++) {
    g.beginPath()
    const y = k * 32
    g.moveTo(0, y + 32)
    g.lineTo(32, y + 8)
    g.lineTo(64, y + 32)
    g.lineTo(64, y + 44)
    g.lineTo(32, y + 20)
    g.lineTo(0, y + 44)
    g.closePath()
    g.fill()
  }
  return toTexture(c, true)
}

export interface TextOpts {
  bg?: string
  fg?: string
  w?: number
  h?: number
  /** A second, smaller line. */
  sub?: string
  border?: string
  font?: string
}

/** A sign's face: words fitted to a panel. */
export function textTexture(text: string, o: TextOpts = {}): Texture {
  const w = o.w ?? 512
  const h = o.h ?? 256
  const [c, g] = canvas(w, h)
  g.fillStyle = o.bg ?? '#1f55c9'
  g.fillRect(0, 0, w, h)
  if (o.border) {
    g.strokeStyle = o.border
    g.lineWidth = Math.round(h * 0.07)
    g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, w - g.lineWidth, h - g.lineWidth)
  }
  g.fillStyle = o.fg ?? '#ffffff'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const font = o.font ?? '900 100px "Arial Black", Impact, system-ui, sans-serif'
  const lines = text.split('\n')
  const rows = lines.length + (o.sub ? 0.7 : 0)
  let size = Math.floor((h * 0.78) / rows)
  g.font = font.replace('100px', `${size}px`)
  let widest = 0
  for (const l of lines) widest = Math.max(widest, g.measureText(l).width)
  if (widest > w * 0.88) size = Math.floor((size * w * 0.88) / widest)
  g.font = font.replace('100px', `${size}px`)
  const lh = size * 1.05
  const total = lh * lines.length + (o.sub ? size * 0.6 : 0)
  let y = h / 2 - total / 2 + lh / 2
  for (const l of lines) {
    g.fillText(l, w / 2, y)
    y += lh
  }
  if (o.sub) {
    g.font = font.replace('100px', `${Math.floor(size * 0.42)}px`).replace('900', '700')
    g.fillText(o.sub, w / 2, y - lh * 0.22)
  }
  return toTexture(c)
}

/** The Mighty Wash badge, drawn (red M over blue W): for where the logo file would be too wide. */
export function badgeTexture(): Texture {
  const [c, g] = canvas(128, 160)
  g.fillStyle = '#ffffff'
  g.beginPath()
  g.moveTo(14, 8)
  g.lineTo(114, 8)
  g.lineTo(122, 84)
  g.lineTo(104, 152)
  g.lineTo(24, 152)
  g.lineTo(6, 84)
  g.closePath()
  g.fill()
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = '900 76px "Arial Black", Impact, sans-serif'
  g.fillStyle = '#e02b2b'
  g.fillText('M', 64, 48)
  g.fillStyle = '#1f6fd6'
  g.fillText('W', 64, 112)
  return toTexture(c)
}

/** A soft round sprite; `kind` picks its look. */
export function spriteTexture(kind: 'puff' | 'spark' | 'bubble' | 'flake' | 'splat' | 'glow' | 'shadow' | 'star' | 'cloud' | 'streak'): Texture {
  const [c, g] = canvas(64, 64)
  const grad = (stops: [number, string][]) => {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 31)
    for (const [at, col] of stops) gr.addColorStop(at, col)
    g.fillStyle = gr
    g.fillRect(0, 0, 64, 64)
  }
  if (kind === 'puff') grad([[0, 'rgba(255,255,255,0.95)'], [0.55, 'rgba(255,255,255,0.6)'], [1, 'rgba(255,255,255,0)']])
  else if (kind === 'glow') grad([[0, 'rgba(255,255,255,1)'], [0.3, 'rgba(255,255,255,0.55)'], [1, 'rgba(255,255,255,0)']])
  else if (kind === 'shadow') grad([[0, 'rgba(0,0,0,0.5)'], [0.6, 'rgba(0,0,0,0.38)'], [1, 'rgba(0,0,0,0)']])
  else if (kind === 'flake') grad([[0, 'rgba(255,255,255,1)'], [0.5, 'rgba(255,255,255,0.8)'], [1, 'rgba(255,255,255,0)']])
  else if (kind === 'spark') grad([[0, 'rgba(255,255,255,1)'], [0.22, 'rgba(255,255,255,0.95)'], [0.5, 'rgba(255,255,255,0.35)'], [1, 'rgba(255,255,255,0)']])
  else if (kind === 'star') {
    g.translate(32, 32)
    g.fillStyle = '#ffffff'
    const points = 5
    g.beginPath()
    for (let i = 0; i < points * 2; i++) {
      const r = i % 2 ? 13 : 30
      const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r)
    }
    g.closePath()
    g.fill()
  } else if (kind === 'bubble') {
    g.strokeStyle = 'rgba(255,255,255,0.95)'
    g.lineWidth = 3
    g.beginPath()
    g.arc(32, 32, 27, 0, Math.PI * 2)
    g.stroke()
    const gr = g.createRadialGradient(24, 22, 2, 32, 32, 28)
    gr.addColorStop(0, 'rgba(255,255,255,0.75)')
    gr.addColorStop(0.35, 'rgba(190,230,255,0.25)')
    gr.addColorStop(1, 'rgba(160,210,255,0.4)')
    g.fillStyle = gr
    g.beginPath()
    g.arc(32, 32, 27, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = 'rgba(255,255,255,0.95)'
    g.beginPath()
    g.ellipse(22, 20, 6, 3.5, -0.6, 0, Math.PI * 2)
    g.fill()
  } else if (kind === 'splat') {
    const r = makeRng(5)
    g.fillStyle = '#ffffff'
    g.beginPath()
    for (let i = 0; i <= 18; i++) {
      const a = (i / 18) * Math.PI * 2
      const rad = 18 + r.next() * 12
      g.lineTo(32 + Math.cos(a) * rad, 32 + Math.sin(a) * rad)
    }
    g.closePath()
    g.fill()
  } else if (kind === 'cloud') {
    g.fillStyle = '#ffffff'
    const r = makeRng(9)
    for (let i = 0; i < 9; i++) {
      g.globalAlpha = 0.85
      g.beginPath()
      g.ellipse(10 + r.next() * 44, 34 + r.next() * 10, 9 + r.next() * 9, 7 + r.next() * 6, 0, 0, Math.PI * 2)
      g.fill()
    }
    g.globalAlpha = 1
  } else {
    const gr = g.createLinearGradient(0, 0, 64, 0)
    gr.addColorStop(0, 'rgba(255,255,255,0)')
    gr.addColorStop(0.5, 'rgba(255,255,255,0.9)')
    gr.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = gr
    g.fillRect(0, 28, 64, 8)
  }
  const t = toTexture(c)
  return t
}

// ---------------------------------------------------------------- the ground of a course

/**
 * The loose shoulder beside the road, 4 m of it along v. u = 0 is the road's edge; the far
 * edge (u = 1) is ragged and cut away, so it breaks up into the grass.
 */
export function gravelTexture(theme: Theme, snow = false): Texture {
  const W = 128
  const H = 256
  const [c, g] = canvas(W, H)
  const r = makeRng(61)
  // In green country the shoulder is crushed stone, not more grass.
  g.fillStyle = groundKind(theme, snow) === 'grass' ? mixHex(theme.shoulder, '#b3a488', 0.72) : theme.shoulder
  g.fillRect(0, 0, W, H)
  blotches(g, W, H, 62, 30, [10, 30], 'rgba(0,0,0,0.10)', 'rgba(255,255,255,0.12)')
  if (snow) {
    // Slush thrown off the road: grey streaks along it.
    g.strokeStyle = 'rgba(70,80,100,0.16)'
    for (let i = 0; i < 40; i++) {
      const x = r.next() * 70
      const y = r.next() * H
      g.lineWidth = 1 + r.next() * 3
      g.beginPath()
      g.moveTo(x, y)
      g.lineTo(x + (r.next() - 0.5) * 6, y + 20 + r.next() * 50)
      g.stroke()
    }
  } else {
    speckle(g, W, H, 63, 1500, ['#000000', '#ffffff', '#5a4a3a'], [1, 3], 0.2)
    speckle(g, W, H, 64, 220, ['#ffffff', '#3a3028'], [2, 4], 0.3)
  }
  // Dust swept off the road lies against its edge.
  const gr = g.createLinearGradient(0, 0, 26, 0)
  gr.addColorStop(0, 'rgba(0,0,0,0.22)')
  gr.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = gr
  g.fillRect(0, 0, 26, H)
  // Bite the outer edge away. (An opaque fill: what is cut is the fill's own alpha.)
  g.globalCompositeOperation = 'destination-out'
  g.fillStyle = '#000000'
  for (let y = 0; y < H; y += 5) {
    const rad = 6 + r.next() * 13
    const x = W + 2 - r.next() * 8
    // (Repeated up and down the tile only: the road's side of the strip stays whole.)
    for (const oy of [-H, 0, H]) {
      g.beginPath()
      g.arc(x, y + oy, rad, 0, Math.PI * 2)
      g.fill()
    }
  }
  g.globalCompositeOperation = 'source-over'
  return toTexture(c, true)
}

/** Rock in beds, one laid on another: for cliffs, canyon walls and cave mouths. v is height. */
export function rockTexture(): Texture {
  const W = 256
  const H = 512
  const [c, g] = canvas(W, H)
  const r = makeRng(51)
  g.fillStyle = '#e6e6e6'
  g.fillRect(0, 0, W, H)
  let y = 0
  while (y < H) {
    const th = 9 + r.next() * 46
    const tone = 172 + Math.floor(r.next() * 83)
    const warm = r.next() * 16
    const ph = r.next() * 6.28
    const amp = 1 + r.next() * 3.5
    const f = 1 + r.int(3)
    const top = (x: number) => y + Math.sin((x / W) * Math.PI * 2 * f + ph) * amp
    g.fillStyle = `rgb(${tone},${Math.round(tone - warm * 0.5)},${Math.round(tone - warm)})`
    g.beginPath()
    g.moveTo(0, H)
    for (let x = 0; x <= W; x += 8) g.lineTo(x, top(x))
    g.lineTo(W, H)
    g.closePath()
    g.fill()
    // The shadow under the lip of the bed above.
    g.strokeStyle = 'rgba(0,0,0,0.3)'
    g.lineWidth = 1.5 + r.next() * 2
    g.beginPath()
    for (let x = 0; x <= W; x += 8) g.lineTo(x, top(x) + 1)
    g.stroke()
    y += th
  }
  // Joints running down the face, and the grain of the stone.
  g.strokeStyle = 'rgba(0,0,0,0.2)'
  for (let i = 0; i < 46; i++) {
    const x = r.next() * W
    const y0 = r.next() * H
    g.lineWidth = 1 + r.next() * 1.5
    g.beginPath()
    g.moveTo(x, y0)
    g.lineTo(x + (r.next() - 0.5) * 8, y0 + 12 + r.next() * 44)
    g.stroke()
  }
  speckle(g, W, H, 52, 2200, ['#000000', '#ffffff'], [1, 3], 0.07)
  blotches(g, W, H, 53, 26, [20, 60], 'rgba(0,0,0,0.10)', 'rgba(255,255,255,0.10)')
  return toTexture(c, true)
}

/**
 * Not a picture but two patterns for the water's shader: red is a net of ripples, green is
 * clumps of foam. Both repeat.
 */
export function waterTexture(): Texture {
  const S = 256
  const [c, g] = canvas(S, S)
  const r = makeRng(41)
  g.fillStyle = '#000000'
  g.fillRect(0, 0, S, S)
  g.globalCompositeOperation = 'lighter'
  for (let i = 0; i < 150; i++) {
    const x = r.next() * S
    const y = r.next() * S
    const rad = 16 + r.next() * 30
    const a = 0.1 + r.next() * 0.2
    wrapped(S, S, x, y, rad, (px, py) => {
      const gr = g.createRadialGradient(px, py, 0, px, py, rad)
      gr.addColorStop(0, `rgba(255,0,0,${a})`)
      gr.addColorStop(1, 'rgba(255,0,0,0)')
      g.fillStyle = gr
      g.fillRect(px - rad, py - rad, rad * 2, rad * 2)
    })
  }
  for (let i = 0; i < 520; i++) {
    const x = r.next() * S
    const y = r.next() * S
    const rad = 2 + r.next() * 7
    wrapped(S, S, x, y, rad, (px, py) => {
      const gr = g.createRadialGradient(px, py, 0, px, py, rad)
      gr.addColorStop(0, 'rgba(0,255,0,0.5)')
      gr.addColorStop(1, 'rgba(0,255,0,0)')
      g.fillStyle = gr
      g.fillRect(px - rad, py - rad, rad * 2, rad * 2)
    })
  }
  g.globalCompositeOperation = 'source-over'
  const t = toTexture(c, true)
  t.colorSpace = NoColorSpace
  return t
}

/** Which square of the paint sheet (four by four) holds what. */
export const PAINT = { arrow: 8, left: 9, right: 10, drain: 11, skid: 12, hazard: 13, manhole: 14, jump: 15 } as const

/** A square of the paint sheet as [u0, v0, u1, v1], inset so its neighbours never bleed in. Squares 0-7 are grid boxes 1-8. */
export function paintCell(i: number): [number, number, number, number] {
  const col = i % 4
  const row = Math.floor(i / 4)
  const pad = 3 / 512
  return [col / 4 + pad, 1 - (row + 1) / 4 + pad, (col + 1) / 4 - pad, 1 - row / 4 - pad]
}

/**
 * Everything painted or stuck on the asphalt, on one sheet: the numbered boxes of the starting
 * grid, arrows, a drain, tyre marks, the striped edge of a jump. Up the sheet is the way of travel.
 */
export function paintTexture(): Texture {
  const S = 512
  const C = 128
  const [c, g] = canvas(S, S)
  const r = makeRng(71)
  const white = '#f4f1e6'
  g.clearRect(0, 0, S, S)
  const cell = (i: number, draw: () => void) => {
    g.save()
    g.translate((i % 4) * C, Math.floor(i / 4) * C)
    g.beginPath()
    g.rect(4, 4, C - 8, C - 8)
    g.clip()
    draw()
    g.restore()
  }
  g.lineCap = 'butt'
  g.lineJoin = 'miter'
  for (let n = 0; n < 8; n++) {
    cell(n, () => {
      // A bracket open at the back, the place's number inside it.
      g.strokeStyle = white
      g.lineWidth = 9
      g.beginPath()
      g.moveTo(12, 78)
      g.lineTo(12, 13)
      g.lineTo(C - 12, 13)
      g.lineTo(C - 12, 78)
      g.stroke()
      g.fillStyle = white
      g.font = '900 78px "Arial Black", Impact, sans-serif'
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillText(String(n + 1), C / 2, 74)
    })
  }
  const arrow = (i: number, bend: number) => {
    cell(i, () => {
      g.fillStyle = white
      g.strokeStyle = white
      if (bend === 0) {
        g.fillRect(C / 2 - 9, 50, 18, 68)
        g.beginPath()
        g.moveTo(C / 2, 8)
        g.lineTo(C / 2 + 30, 56)
        g.lineTo(C / 2 - 30, 56)
        g.closePath()
        g.fill()
      } else {
        // A stem that swings over and a head pointing where the road goes.
        const x0 = C / 2 - bend * 24
        const x1 = C / 2 + bend * 16
        g.lineWidth = 18
        g.beginPath()
        g.moveTo(x0, 120)
        g.quadraticCurveTo(x0, 52, x1, 46)
        g.stroke()
        g.beginPath()
        g.moveTo(x1 + bend * 40, 46)
        g.lineTo(x1 - bend * 4, 12)
        g.lineTo(x1 - bend * 4, 80)
        g.closePath()
        g.fill()
      }
    })
  }
  arrow(PAINT.arrow, 0)
  arrow(PAINT.left, -1)
  arrow(PAINT.right, 1)
  cell(PAINT.drain, () => {
    g.fillStyle = '#3b3d44'
    g.fillRect(26, 14, 76, 100)
    g.fillStyle = '#0c0d10'
    for (let y = 22; y < 106; y += 12) g.fillRect(34, y, 60, 6)
    g.strokeStyle = '#6a6d76'
    g.lineWidth = 4
    g.strokeRect(26, 14, 76, 100)
  })
  cell(PAINT.skid, () => {
    // Two tyres' worth of rubber, the same all the way up so one square joins the next.
    for (const x0 of [22, 82]) {
      for (let x = 0; x < 24; x++) {
        const edge = Math.min(x, 23 - x) / 8
        g.fillStyle = `rgba(8,8,10,${Math.min(1, edge) * (0.35 + r.next() * 0.3)})`
        g.fillRect(x0 + x, 0, 1, C)
      }
    }
  })
  cell(PAINT.hazard, () => {
    g.fillStyle = white
    g.fillRect(0, 0, C, C)
    g.fillStyle = '#d8261c'
    for (let k = -4; k < 8; k++) {
      g.beginPath()
      g.moveTo(k * 32, C)
      g.lineTo(k * 32 + 16, C)
      g.lineTo(k * 32 + 16 + C, 0)
      g.lineTo(k * 32 + C, 0)
      g.closePath()
      g.fill()
    }
  })
  cell(PAINT.manhole, () => {
    g.fillStyle = '#3a3c43'
    g.beginPath()
    g.arc(C / 2, C / 2, 50, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = '#191a1e'
    g.lineWidth = 5
    g.beginPath()
    g.arc(C / 2, C / 2, 47, 0, Math.PI * 2)
    g.stroke()
    g.lineWidth = 3
    for (let k = -3; k <= 3; k++) {
      g.beginPath()
      g.moveTo(C / 2 + k * 11, C / 2 - 30)
      g.lineTo(C / 2 + k * 11, C / 2 + 30)
      g.stroke()
      g.beginPath()
      g.moveTo(C / 2 - 30, C / 2 + k * 11)
      g.lineTo(C / 2 + 30, C / 2 + k * 11)
      g.stroke()
    }
  })
  cell(PAINT.jump, () => {
    g.fillStyle = '#ffd21f'
    g.font = '900 40px "Arial Black", Impact, sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    // Tall letters: paint on a road is read from low down and far off.
    g.translate(C / 2, C / 2)
    g.scale(1, 2.6)
    g.fillText('JUMP', 0, 0)
  })
  const t = toTexture(c)
  t.anisotropy = 8
  return t
}

/**
 * The face of a jump: four bold yellow arrowheads side by side, pointing the way to go, 3 m of
 * them along v. (Four narrow ones and not one wide one: seen low from a kart, a chevron as wide as
 * the road flattens into a plain stripe.)
 */
export function rampTexture(): Texture {
  const W = 256
  const H = 128
  const [c, g] = canvas(W, H)
  g.fillStyle = '#1b1e2a'
  g.fillRect(0, 0, W, H)
  const head = (x0: number, y: number, thick: number): void => {
    g.beginPath()
    g.moveTo(x0 + 3, y + 70)
    g.lineTo(x0 + 32, y + 6)
    g.lineTo(x0 + 61, y + 70)
    g.lineTo(x0 + 61, y + 70 + thick)
    g.lineTo(x0 + 32, y + 6 + thick)
    g.lineTo(x0 + 3, y + 70 + thick)
    g.closePath()
    g.fill()
  }
  for (let col = 0; col < 4; col++) {
    for (let k = -1; k <= 1; k++) {
      g.fillStyle = '#ff9a1a'
      head(col * 64, k * H + 8, 54)
      g.fillStyle = '#ffd21f'
      head(col * 64, k * H, 54)
    }
  }
  g.fillStyle = '#f4f1e6'
  g.fillRect(0, 0, 5, H)
  g.fillRect(W - 5, 0, 5, H)
  speckle(g, W, H, 81, 500, ['#000000'], [1, 3], 0.1)
  const t = toTexture(c, true)
  t.anisotropy = 8
  return t
}

/**
 * A spill lying on the road: ice, mud or oil. u runs across it and both its edges are ragged and
 * cut away (so it reads as something spilt and not as paint); v runs along it, 6 m to a repeat.
 */
export function patchTexture(kind: 'ice' | 'mud' | 'oil'): Texture {
  const W = 256
  const H = 256
  const [c, g] = canvas(W, H)
  const r = makeRng(kind === 'ice' ? 141 : kind === 'mud' ? 142 : 143)
  /** Draws at (x, y) and again a tile up and down, so the sheet repeats along v. */
  const tall = (y: number, rad: number, draw: (y: number) => void): void => {
    for (const oy of [-H, 0, H]) if (y + oy + rad > 0 && y + oy - rad < H) draw(y + oy)
  }
  const blob = (x: number, y: number, rx: number, ry: number, fill: string, turn = 0): void =>
    tall(y, Math.max(rx, ry), (py) => {
      g.fillStyle = fill
      g.beginPath()
      g.ellipse(x, py, rx, ry, turn, 0, Math.PI * 2)
      g.fill()
    })
  if (kind === 'ice') {
    g.fillStyle = 'rgba(196,232,252,0.8)'
    g.fillRect(0, 0, W, H)
    for (let i = 0; i < 16; i++) blob(r.next() * W, r.next() * H, 20 + r.next() * 40, 14 + r.next() * 30, i % 2 ? 'rgba(120,186,232,0.22)' : 'rgba(255,255,255,0.2)', r.next() * 3)
    // Frost creeping in from both edges.
    for (const x0 of [0, W]) {
      const gr = g.createLinearGradient(x0, 0, x0 === 0 ? 70 : W - 70, 0)
      gr.addColorStop(0, 'rgba(255,255,255,0.85)')
      gr.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = gr
      g.fillRect(x0 === 0 ? 0 : W - 70, 0, 70, H)
    }
    // Cracks, each with a branch or two.
    g.lineCap = 'round'
    for (let i = 0; i < 9; i++) {
      let x = 30 + r.next() * (W - 60)
      let y = r.next() * H
      const y0 = y
      const path: [number, number][] = [[x, y]]
      for (let s = 0; s < 5; s++) {
        x += (r.next() - 0.5) * 50
        y += 8 + r.next() * 26
        path.push([x, y])
      }
      tall(y0, 160, (py) => {
        g.strokeStyle = 'rgba(255,255,255,0.75)'
        g.lineWidth = 1.6
        g.beginPath()
        path.forEach(([px, qy], k) => (k ? g.lineTo(px, qy - y0 + py) : g.moveTo(px, qy - y0 + py)))
        g.stroke()
        g.strokeStyle = 'rgba(70,130,190,0.4)'
        g.lineWidth = 1
        g.beginPath()
        path.forEach(([px, qy], k) => (k ? g.lineTo(px + 2, qy - y0 + py + 1) : g.moveTo(px + 2, qy - y0 + py + 1)))
        g.stroke()
      })
    }
    // The shine: long pale streaks, all one way.
    for (let i = 0; i < 12; i++) {
      const x = r.next() * W
      const y = r.next() * H
      const len = 30 + r.next() * 60
      tall(y, len, (py) => {
        g.strokeStyle = 'rgba(255,255,255,0.4)'
        g.lineWidth = 2 + r.next() * 3
        g.beginPath()
        g.moveTo(x, py)
        g.lineTo(x + len * 0.45, py - len)
        g.stroke()
      })
    }
    speckle(g, W, H, 144, 260, ['#ffffff'], [1, 2.5], 0.9)
  } else if (kind === 'mud') {
    g.fillStyle = '#6a4a2e'
    g.fillRect(0, 0, W, H)
    for (let i = 0; i < 26; i++) blob(r.next() * W, r.next() * H, 14 + r.next() * 30, 10 + r.next() * 22, i % 3 ? 'rgba(52,34,18,0.3)' : 'rgba(150,112,70,0.3)', r.next() * 3)
    // Ruts the karts have ploughed, in pairs.
    for (const x0 of [58, 118, 176]) {
      for (const dx of [0, 26]) {
        g.strokeStyle = 'rgba(40,25,12,0.55)'
        g.lineWidth = 7
        g.beginPath()
        for (let y = -4; y <= H + 4; y += 8) g.lineTo(x0 + dx + Math.sin((y / H) * Math.PI * 2 + x0) * 5, y)
        g.stroke()
        g.strokeStyle = 'rgba(168,128,84,0.5)'
        g.lineWidth = 2
        g.beginPath()
        for (let y = -4; y <= H + 4; y += 8) g.lineTo(x0 + dx + 5 + Math.sin((y / H) * Math.PI * 2 + x0) * 5, y)
        g.stroke()
      }
    }
    // Puddles: dark water with the sky's shine on one side.
    for (let i = 0; i < 7; i++) {
      const x = 40 + r.next() * (W - 80)
      const y = r.next() * H
      const rx = 12 + r.next() * 16
      const ry = 8 + r.next() * 12
      const turn = r.next() * 3
      blob(x, y, rx + 2, ry + 2, 'rgba(120,86,52,0.9)', turn)
      blob(x, y, rx, ry, '#3b2816', turn)
      blob(x - rx * 0.25, y - ry * 0.25, rx * 0.45, ry * 0.3, 'rgba(206,222,236,0.5)', turn)
    }
    speckle(g, W, H, 145, 900, ['#2a1a0c', '#a07a4c'], [1, 3.5], 0.5)
  } else {
    g.fillStyle = 'rgba(14,14,22,0.9)'
    g.fillRect(0, 0, W, H)
    // The sheen: rings of colour, as oil on wet road.
    const hues = ['rgba(255,70,190,0.34)', 'rgba(60,220,255,0.34)', 'rgba(255,226,70,0.3)', 'rgba(120,255,150,0.26)', 'rgba(150,110,255,0.34)']
    for (let i = 0; i < 9; i++) {
      const x = 30 + r.next() * (W - 60)
      const y = r.next() * H
      const rx = 22 + r.next() * 40
      const ry = 16 + r.next() * 30
      const turn = r.next() * 3
      for (let ring = 0; ring < 4; ring++) {
        const k = 1 - ring * 0.2
        tall(y, rx, (py) => {
          g.strokeStyle = hues[(i + ring) % hues.length]
          g.lineWidth = 3.5
          g.beginPath()
          g.ellipse(x, py, rx * k, ry * k, turn, 0, Math.PI * 2)
          g.stroke()
        })
      }
    }
    for (let i = 0; i < 10; i++) blob(r.next() * W, r.next() * H, 8 + r.next() * 20, 3 + r.next() * 5, 'rgba(255,255,255,0.16)', -0.5)
  }
  // Bite both edges away.
  g.globalCompositeOperation = 'destination-out'
  g.fillStyle = '#000000'
  for (const x0 of [0, W]) {
    for (let y = -6; y < H + 6; y += 6) {
      const rad = 7 + r.next() * 17
      const x = x0 + (x0 === 0 ? -1 : 1) * (2 - r.next() * 9)
      tall(y, rad, (py) => {
        g.beginPath()
        g.arc(x, py, rad, 0, Math.PI * 2)
        g.fill()
      })
    }
  }
  g.globalCompositeOperation = 'source-over'
  const t = toTexture(c, true)
  t.anisotropy = 8
  return t
}

/**
 * A trackside barrier, 8 m of it: a panel of chevrons and a panel with the sponsor's name. The
 * top half of the sheet is for the wall on the left of the road, the bottom half for the right
 * (the words read the right way round on both, and the chevrons point the way of travel).
 */
export function barrierTexture(theme: Theme): Texture {
  const W = 512
  const H = 256
  const [c, g] = canvas(W, H)
  for (let row = 0; row < 2; row++) {
    const y0 = row * 128
    const dir = row === 0 ? 1 : -1
    g.fillStyle = theme.curbA
    g.fillRect(0, y0, 256, 128)
    g.fillStyle = '#f4f1e6'
    for (let k = 0; k < 4; k++) {
      const x = 30 + k * 60
      g.beginPath()
      g.moveTo(x - dir * 16, y0 + 26)
      g.lineTo(x + dir * 8, y0 + 26)
      g.lineTo(x + dir * 30, y0 + 64)
      g.lineTo(x + dir * 8, y0 + 102)
      g.lineTo(x - dir * 16, y0 + 102)
      g.lineTo(x + dir * 6, y0 + 64)
      g.closePath()
      g.fill()
    }
    g.fillStyle = '#f4f1e6'
    g.fillRect(256, y0, 256, 128)
    g.fillStyle = '#1f55c9'
    g.font = '900 40px "Arial Black", Impact, sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText('MIGHTY', 384, y0 + 46)
    g.fillStyle = '#e02b2b'
    g.fillText('WASH', 384, y0 + 86)
    // The joints between blocks, a dark foot and a lit top edge.
    g.fillStyle = 'rgba(0,0,0,0.35)'
    for (const x of [0, 254, 510]) g.fillRect(x, y0, 2, 128)
    g.fillRect(0, y0 + 112, W, 16)
    g.fillStyle = 'rgba(255,255,255,0.35)'
    g.fillRect(0, y0, W, 5)
  }
  speckle(g, W, H, 91, 900, ['#000000'], [1, 3], 0.07)
  const t = toTexture(c, true)
  t.anisotropy = 8
  return t
}

/**
 * The walls of the wash tunnel, 4 m of them along u. The top half of the sheet is the inside
 * (floor at v = 0.5, ceiling at v = 1): blue tile below, a run of windows, white tile, a red
 * stripe. The bottom half is the outside (v = 0 a metre under the ground, v = 0.5 the top of
 * the fascia).
 */
export function washWallTexture(): Texture {
  const W = 512
  const H = 1024
  const [c, g] = canvas(W, H)
  const r = makeRng(101)
  // ---- inside: 6.6 m tall over 512 rows
  const iy = (h: number) => 512 - (h / 6.6) * 512
  g.fillStyle = '#f2f5f9'
  g.fillRect(0, 0, W, 512)
  g.strokeStyle = 'rgba(120,140,170,0.28)'
  g.lineWidth = 1
  for (let x = 0; x <= W; x += 64) {
    g.beginPath()
    g.moveTo(x + 0.5, 0)
    g.lineTo(x + 0.5, 512)
    g.stroke()
  }
  for (let y = 0; y <= 512; y += 39) {
    g.beginPath()
    g.moveTo(0, y + 0.5)
    g.lineTo(W, y + 0.5)
    g.stroke()
  }
  g.fillStyle = '#e02b2b'
  g.fillRect(0, iy(5.15), W, iy(4.65) - iy(5.15))
  g.fillStyle = '#1f6fd6'
  g.fillRect(0, iy(1.3), W, 512 - iy(1.3))
  g.fillStyle = '#174f9c'
  g.fillRect(0, iy(0.25), W, 512 - iy(0.25))
  g.strokeStyle = 'rgba(255,255,255,0.22)'
  for (let x = 0; x <= W; x += 64) {
    g.beginPath()
    g.moveTo(x + 0.5, iy(1.3))
    g.lineTo(x + 0.5, 512)
    g.stroke()
  }
  const glass = (y0: number, y1: number, top: string, bot: string, frame: string) => {
    const gr = g.createLinearGradient(0, y0, 0, y1)
    gr.addColorStop(0, top)
    gr.addColorStop(1, bot)
    g.fillStyle = gr
    g.fillRect(0, y0, W, y1 - y0)
    // The sky's glare, slanting across each pane.
    g.fillStyle = 'rgba(255,255,255,0.3)'
    for (let x = 30; x < W; x += 128) {
      g.beginPath()
      g.moveTo(x, y1)
      g.lineTo(x + 22, y1)
      g.lineTo(x + 22 + (y1 - y0) * 0.5, y0)
      g.lineTo(x + (y1 - y0) * 0.5, y0)
      g.closePath()
      g.fill()
    }
    g.fillStyle = frame
    g.fillRect(0, y0 - 5, W, 7)
    g.fillRect(0, y1 - 2, W, 7)
    for (let x = 0; x <= W; x += 256) g.fillRect(x - 5, y0, 10, y1 - y0)
  }
  glass(iy(3.9), iy(1.7), '#a9dbff', '#e3f5ff', '#dfe6ee')
  // Suds on the tile, low down.
  for (let i = 0; i < 26; i++) {
    const x = r.next() * W
    const y = iy(0.2 + r.next() * 1.6)
    const rad = 8 + r.next() * 20
    const tint = ['255,120,180', '255,225,90', '90,215,255', '255,255,255'][i % 4]
    wrapped(W, 100000, x, y, rad, (px, py) => {
      const gr = g.createRadialGradient(px, py, 0, px, py, rad)
      gr.addColorStop(0, `rgba(${tint},0.55)`)
      gr.addColorStop(1, `rgba(${tint},0)`)
      g.fillStyle = gr
      g.fillRect(px - rad, py - rad, rad * 2, rad * 2)
    })
  }
  // ---- outside: from 1 m under the ground to 7.5 m up, over 512 rows
  const oy = (h: number) => 1024 - ((h + 1) / 8.5) * 512
  g.fillStyle = '#eef1f6'
  g.fillRect(0, 512, W, 512)
  g.strokeStyle = 'rgba(90,105,130,0.3)'
  for (let x = 0; x <= W; x += 128) {
    g.beginPath()
    g.moveTo(x + 0.5, 512)
    g.lineTo(x + 0.5, 1024)
    g.stroke()
  }
  g.fillStyle = '#8f97a3'
  g.fillRect(0, oy(0.5), W, 1024 - oy(0.5))
  glass(oy(3.9), oy(1.7), '#2e69ad', '#8cc1ee', '#f7f9fb')
  g.fillStyle = '#1f6fd6'
  g.fillRect(0, 512, W, oy(6.6) - 512)
  g.fillStyle = '#e02b2b'
  g.fillRect(0, oy(6.6) - 6, W, 10)
  g.fillStyle = '#ffffff'
  g.fillRect(0, oy(6.6) + 4, W, 3)
  const t = toTexture(c, true)
  t.anisotropy = 8
  return t
}

/** The floor of the wash tunnel, 4 m along v: wet concrete, a drain down the middle, guide lines, puddles of colour. */
export function washFloorTexture(): Texture {
  const S = 256
  const [c, g] = canvas(S, S)
  const r = makeRng(111)
  g.fillStyle = '#8d949e'
  g.fillRect(0, 0, S, S)
  blotches(g, S, S, 112, 40, [14, 44], 'rgba(0,0,0,0.12)', 'rgba(255,255,255,0.14)')
  for (let i = 0; i < 22; i++) {
    const x = r.next() * S
    const y = r.next() * S
    const rad = 10 + r.next() * 22
    const tint = ['255,110,175', '255,220,80', '80,210,255'][i % 3]
    wrapped(S, S, x, y, rad, (px, py) => {
      const gr = g.createRadialGradient(px, py, 0, px, py, rad)
      gr.addColorStop(0, `rgba(${tint},0.5)`)
      gr.addColorStop(0.7, `rgba(${tint},0.28)`)
      gr.addColorStop(1, `rgba(${tint},0)`)
      g.fillStyle = gr
      g.fillRect(px - rad, py - rad, rad * 2, rad * 2)
    })
  }
  speckle(g, S, S, 113, 500, ['#ffffff'], [1, 3], 0.5)
  // The drain: a slotted grate down the middle.
  g.fillStyle = '#2b2e35'
  g.fillRect(S / 2 - 9, 0, 18, S)
  g.fillStyle = '#0c0d10'
  for (let y = 4; y < S; y += 16) g.fillRect(S / 2 - 6, y, 12, 8)
  g.fillStyle = '#ffd21f'
  g.fillRect(34, 0, 5, S)
  g.fillRect(S - 39, 0, 5, S)
  g.fillStyle = '#1f6fd6'
  g.fillRect(0, 0, 9, S)
  g.fillRect(S - 9, 0, 9, S)
  // Seams between the slabs.
  g.fillStyle = 'rgba(0,0,0,0.25)'
  g.fillRect(0, 0, S, 2)
  g.fillRect(0, S / 2, S, 2)
  return toTexture(c, true)
}

/** A sheet of foam pouring down: clear between the streaks. Slides along v. */
export function foamTexture(): Texture {
  const W = 256
  const H = 256
  const [c, g] = canvas(W, H)
  const r = makeRng(121)
  g.clearRect(0, 0, W, H)
  const tints = ['255,120,185', '255,228,96', '96,216,255', '255,255,255']
  for (let i = 0; i < 64; i++) {
    const x = (i / 64) * W + (r.next() - 0.5) * 4
    const w = 3 + r.next() * 5
    const tint = tints[Math.floor((i / 64) * 3 + r.next() * 0.6) % 3]
    g.fillStyle = `rgba(${tint},${0.5 + r.next() * 0.4})`
    g.fillRect(x, 0, w, H)
    // Lumps riding down each streak.
    for (let k = 0; k < 5; k++) {
      const y = r.next() * H
      const rad = 3 + r.next() * 5
      g.fillStyle = `rgba(${tints[3]},0.9)`
      wrapped(100000, H, x + w / 2, y, rad, (px, py) => {
        g.beginPath()
        g.ellipse(px, py, rad * 0.7, rad, 0, 0, Math.PI * 2)
        g.fill()
      })
    }
  }
  return toTexture(c, true)
}

/** The stations of the wash, in order, for the signs that hang over each. */
export const WASH_SIGNS = ['SOAK', 'FOAM', 'SCRUB', 'RINSE', 'WAX', 'DRY', 'SHINE ON', 'WELCOME'] as const

/** One sign of the wash's sheet (four across, two down) as [u0, v0, u1, v1]. */
export function washSignCell(i: number): [number, number, number, number] {
  const col = i % 4
  const row = Math.floor(i / 4)
  return [col / 4 + 0.004, 1 - (row + 1) / 2 + 0.008, (col + 1) / 4 - 0.004, 1 - row / 2 - 0.008]
}

export function washSignTexture(): Texture {
  const W = 1024
  const H = 256
  const [c, g] = canvas(W, H)
  const tints = ['#1f6fd6', '#e0379a', '#e02b2b', '#11a7c9', '#f08a1c', '#2e9e4f', '#1f6fd6', '#e02b2b']
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  WASH_SIGNS.forEach((word, i) => {
    const x = (i % 4) * 256
    const y = Math.floor(i / 4) * 128
    g.fillStyle = '#ffffff'
    g.fillRect(x, y, 256, 128)
    g.fillStyle = tints[i]
    g.fillRect(x + 8, y + 8, 240, 112)
    g.fillStyle = '#ffffff'
    let size = 76
    g.font = `900 ${size}px "Arial Black", Impact, sans-serif`
    const wide = g.measureText(word).width
    if (wide > 216) size = Math.floor((size * 216) / wide)
    g.font = `900 ${size}px "Arial Black", Impact, sans-serif`
    g.fillText(word, x + 128, y + 68)
  })
  return toTexture(c)
}

/** The banner across the start: the name between two blocks of chequers. */
export function bannerTexture(text: string): Texture {
  const W = 1024
  const H = 128
  const [c, g] = canvas(W, H)
  g.fillStyle = '#e02b2b'
  g.fillRect(0, 0, W, H)
  for (const x0 of [0, W - 160]) {
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 5; x++) {
        g.fillStyle = (x + y) % 2 ? '#15151a' : '#fafafa'
        g.fillRect(x0 + x * 32, y * 32, 32, 32)
      }
    }
  }
  g.fillStyle = '#1f55c9'
  g.fillRect(160, 0, W - 320, 10)
  g.fillRect(160, H - 10, W - 320, 10)
  g.font = 'italic 900 88px "Arial Black", Impact, sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.lineJoin = 'round'
  g.lineWidth = 12
  g.strokeStyle = '#7d1010'
  g.strokeText(text, W / 2, H / 2 + 4)
  g.fillStyle = '#ffffff'
  g.fillText(text, W / 2, H / 2 + 4)
  return toTexture(c)
}

/** A chequered flag, six squares by four. */
export function flagTexture(): Texture {
  const [c, g] = canvas(96, 64)
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 6; x++) {
      g.fillStyle = (x + y) % 2 ? '#15151a' : '#fafafa'
      g.fillRect(x * 16, y * 16, 16, 16)
    }
  }
  return toTexture(c)
}
