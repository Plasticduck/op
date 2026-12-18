// The painters for everything beyond the land: the sky's colour, the sun and moon, the clouds,
// and three bands of horizon for each part of the country. All of it is drawn on canvases when a
// course loads; render/backdrop.ts hangs the canvases round the camera and moves them.
//
// One scale runs through every band: DEG pixels to a degree, both ways, so a thing drawn 20
// pixels tall stands a little under two degrees above the horizon whichever band it is on.
// Bearings: a canvas's x runs to the RIGHT on screen, which is the way a bearing gets smaller
// (a heading grows turning left), so x = (1 - bearing / 360) * width.
import { clamp, lerp, makeRng, smoothstep, TAU } from '../sim/mathx'
import type { Rng } from '../sim/mathx'
import { canvas } from './textures'
import type { Theme } from './themes'

type G = CanvasRenderingContext2D
type RGB = readonly [number, number, number]

export const DEG = 4096 / 360
/** A horizon band: all the way round at full size, with the eye's level BAND_Y0 pixels down it. */
export const BAND_W = 4096
export const BAND_H = 256
export const BAND_Y0 = 199
/** The clouds: half the way round (the band repeats), from CLOUD_LOW degrees up. */
export const CLOUD_W = 2048
export const CLOUD_H = 512
export const CLOUD_LOW = 1.5
/** The sky's colour: all the way round, from straight up down to SKY_LOW degrees. */
export const SKY_W = 1024
export const SKY_H = 512
export const SKY_LOW = -12
/** How many times its disc's width the sun's and the moon's pictures are. */
export const SUN_HALO = 5
export const MOON_HALO = 1.8

const WHITE: RGB = [255, 255, 255]

function rgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

function css(c: RGB, a = 1): string {
  return `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`
}

function wrap(x: number, w: number): number {
  return ((x % w) + w) % w
}

/** A soft round blot squashed to rx by ry, strongest in the middle. */
function blot(g: G, x: number, y: number, rx: number, ry: number, col: RGB, a: number, core = 0.45): void {
  g.save()
  g.translate(x, y)
  g.scale(rx, ry)
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1)
  gr.addColorStop(0, css(col, a))
  gr.addColorStop(core, css(col, a * 0.5))
  gr.addColorStop(1, css(col, 0))
  g.fillStyle = gr
  g.beginPath()
  g.arc(0, 0, 1, 0, TAU)
  g.fill()
  g.restore()
}

/** The same blot on a canvas that wraps round at w. */
function blotWrap(g: G, w: number, x: number, y: number, rx: number, ry: number, col: RGB, a: number, core = 0.45): void {
  for (let k = -1; k <= 1; k++) if (x + k * w + rx > 0 && x + k * w - rx < w) blot(g, x + k * w, y, rx, ry, col, a, core)
}

let pad: [HTMLCanvasElement, G] | null = null
/** One spare canvas every cloud is built on before it is laid into the sky. */
function scratch(w: number, h: number): [HTMLCanvasElement, G] {
  if (!pad) pad = canvas(1400, 640)
  const g = pad[1]
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.globalCompositeOperation = 'source-over'
  g.globalAlpha = 1
  // A little past what will be used: laying it into the sky reads a pixel beyond the edge.
  g.clearRect(0, 0, w + 4, h + 4)
  return pad
}

/** Call when a sky is finished: the spare canvas is let go until the next course is built. */
export function donePainting(): void {
  if (pad) pad[0].width = pad[0].height = 0
  pad = null
}

// ---------------------------------------------------------------------------- the sky's colour

export function paintSky(theme: Theme, sunAz: number): HTMLCanvasElement {
  const [c, g] = canvas(SKY_W, SKY_H)
  const spec = theme.sky
  // Under a snow deck there is no blue anywhere: what shows over the top of the cloud band is
  // more of the same cloud (the colour `overcast` gives its top edge).
  const deck = spec.scene === 'snow' ? mix(rgb(spec.cloudBody), rgb(spec.cloudShade), 0.55) : null
  const top = deck ?? rgb(theme.skyTop)
  const mid = rgb(theme.skyMid)
  const low = rgb(theme.skyLow)
  const fog = rgb(theme.fog)
  const yOf = (e: number) => ((90 - e) / (90 - SKY_LOW)) * SKY_H
  const gr = g.createLinearGradient(0, 0, 0, SKY_H)
  const stop = (e: number, col: RGB) => gr.addColorStop(clamp(yOf(e) / SKY_H, 0, 1), css(col))
  stop(90, top)
  stop(58, top)
  stop(36, deck ?? mix(top, mid, 0.55))
  stop(18, mid)
  stop(9, mix(mid, low, 0.6))
  stop(3.5, low)
  stop(SKY_LOW, low)
  g.fillStyle = gr
  g.fillRect(0, 0, SKY_W, SKY_H)

  const px = SKY_W / 360
  const py = SKY_H / (90 - SKY_LOW)
  const sx = wrap(1 - sunAz / TAU, 1) * SKY_W
  const dusk = spec.dusk ?? 0
  if (dusk > 0) {
    // Across the sky from a low sun the earth's own shadow comes up blue-grey, a pink band over it.
    blotWrap(g, SKY_W, wrap(sx + SKY_W / 2, SKY_W), yOf(0), 120 * px, 17 * py, mix(top, fog, 0.3), 0.8 * dusk, 0.6)
    blotWrap(g, SKY_W, wrap(sx + SKY_W / 2, SKY_W), yOf(15), 105 * px, 8 * py, mix(mid, [255, 176, 196], 0.45), 0.34 * dusk)
  }
  const alt = Math.max(spec.sunAlt, 0)
  const glow = rgb(spec.glow)
  // A high sun whitens the sky round it; a low one sets the whole horizon under it alight.
  const wide = 1 / Math.max(0.5, Math.cos((alt * Math.PI) / 180))
  blotWrap(g, SKY_W, sx, yOf(alt * 0.55), spec.glowSpan[0] * px * wide, spec.glowSpan[1] * py, glow, dusk > 0 ? 0.92 : 0.5)
  blotWrap(g, SKY_W, sx, yOf(alt), spec.glowSpan[0] * 0.36 * px * wide, spec.glowSpan[1] * 0.5 * py, mix(glow, WHITE, dusk > 0 ? 0.15 : 0.5), 0.6)

  // At the eye's level and below it is haze and nothing else: the far land has faded to exactly
  // this colour, and anything different here would show where the land stops.
  const hz = g.createLinearGradient(0, yOf(3.2), 0, yOf(0.2))
  hz.addColorStop(0, css(fog, 0))
  hz.addColorStop(0.6, css(fog, 0.55))
  hz.addColorStop(1, css(fog, 1))
  g.fillStyle = hz
  g.fillRect(0, yOf(3.2), SKY_W, SKY_H)

  // A little grain, or the long gradients show as bands.
  const img = g.getImageData(0, 0, SKY_W, Math.ceil(yOf(1)))
  const d = img.data
  const r = makeRng(41)
  for (let i = 0; i < d.length; i += 4) {
    const n = (r.next() - 0.5) * 3.4
    d[i] += n
    d[i + 1] += n
    d[i + 2] += n
  }
  g.putImageData(img, 0, 0)
  return c
}

// ---------------------------------------------------------------------------- sun, moon, small lights

export function paintSun(theme: Theme): HTMLCanvasElement {
  const S = 256
  const [c, g] = canvas(S, S)
  const col = rgb(theme.sun)
  const R = S / 2
  const d = 1 / SUN_HALO
  const gr = g.createRadialGradient(R, R, 0, R, R, R)
  if (theme.sky.scene === 'snow') {
    // Behind cloud: no edge to it, only a pale place in the grey.
    gr.addColorStop(0, css(WHITE, 0.9))
    gr.addColorStop(d * 0.8, css(WHITE, 0.72))
    gr.addColorStop(d * 1.25, css(WHITE, 0.3))
    gr.addColorStop(d * 2.6, css(WHITE, 0.1))
    gr.addColorStop(1, css(WHITE, 0))
  } else {
    // Low in the haze it is a ball with an edge, pale gold with a hot rim; high up it is all glare.
    const low = theme.sky.sunAlt < 12
    const hot: RGB = low ? mix(col, [255, 96, 40], 0.4) : col
    gr.addColorStop(0, css(low ? [255, 252, 226] : mix(col, WHITE, 0.8)))
    gr.addColorStop(d * 0.7, css(low ? [255, 244, 190] : mix(col, WHITE, 0.55)))
    gr.addColorStop(d * 0.97, css(low ? [255, 222, 130] : mix(col, WHITE, 0.25)))
    gr.addColorStop(d * 1.04, css(hot, low ? 0.75 : 0.62))
    gr.addColorStop(d * 1.6, css(hot, 0.3))
    gr.addColorStop(d * 2.8, css(hot, 0.1))
    gr.addColorStop(1, css(hot, 0))
  }
  g.fillStyle = gr
  g.fillRect(0, 0, S, S)
  return c
}

/** A moon lit from its right; `tilt` turns the lit side toward where the sun went. */
export function paintMoon(phase: number, tilt: number): HTMLCanvasElement {
  const S = 128
  const [c, g] = canvas(S, S)
  const R = S / 2
  const d = R / MOON_HALO
  const pale: RGB = [246, 240, 222]
  g.save()
  g.translate(R, R)
  g.rotate(tilt)
  g.beginPath()
  g.arc(0, 0, d, -Math.PI / 2, Math.PI / 2)
  g.ellipse(0, 0, Math.max(0.5, d * Math.abs(1 - 2 * phase)), d, 0, Math.PI / 2, -Math.PI / 2, phase < 0.5)
  g.closePath()
  g.fillStyle = css(pale)
  g.fill()
  g.clip()
  // The seas, and a darker limb.
  const sea: RGB = [176, 170, 160]
  // Uneven and run together, most of them to one side: four neat ones make a button of it.
  blot(g, -d * 0.36, -d * 0.16, d * 0.36, d * 0.46, sea, 0.5, 0.7)
  blot(g, -d * 0.1, -d * 0.44, d * 0.34, d * 0.24, sea, 0.5, 0.7)
  blot(g, d * 0.26, -d * 0.34, d * 0.24, d * 0.2, sea, 0.46, 0.7)
  blot(g, d * 0.4, -d * 0.08, d * 0.22, d * 0.2, sea, 0.46, 0.7)
  blot(g, d * 0.56, d * 0.14, d * 0.13, d * 0.14, sea, 0.4, 0.7)
  blot(g, -d * 0.24, d * 0.3, d * 0.24, d * 0.17, sea, 0.42, 0.7)
  blot(g, d * 0.02, d * 0.66, d * 0.12, d * 0.1, WHITE, 0.5, 0.5)
  const limb = g.createRadialGradient(0, 0, d * 0.6, 0, 0, d)
  limb.addColorStop(0, 'rgba(120,110,100,0)')
  limb.addColorStop(1, 'rgba(120,110,100,0.3)')
  g.fillStyle = limb
  g.fillRect(-d, -d, d * 2, d * 2)
  g.restore()
  // Behind it: the dark part faintly there, and the glow round the whole.
  g.globalCompositeOperation = 'destination-over'
  g.fillStyle = 'rgba(150,160,205,0.2)'
  g.beginPath()
  g.arc(R, R, d * 0.985, 0, TAU)
  g.fill()
  const halo = g.createRadialGradient(R, R, d * 0.8, R, R, R)
  const lit = 0.12 + 0.3 * phase
  halo.addColorStop(0, css(pale, lit))
  halo.addColorStop(0.35, css(pale, lit * 0.4))
  halo.addColorStop(1, css(pale, 0))
  g.fillStyle = halo
  g.fillRect(0, 0, S, S)
  return c
}

/** A point of light on black, for things added to the picture: stars, lamps, flames. */
export function paintDot(colour: string, core = 0.18): HTMLCanvasElement {
  const S = 32
  const [c, g] = canvas(S, S)
  g.fillStyle = '#000'
  g.fillRect(0, 0, S, S)
  const col = rgb(colour)
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2)
  gr.addColorStop(0, css(mix(col, WHITE, 0.75)))
  gr.addColorStop(core, css(col))
  gr.addColorStop(core + 0.22, css(mix(col, [0, 0, 0], 0.72)))
  gr.addColorStop(1, '#000')
  g.fillStyle = gr
  g.fillRect(0, 0, S, S)
  return c
}

/** A shooting star on black: bright at the right-hand end, a tail to the left. */
export function paintStreak(): HTMLCanvasElement {
  const [c, g] = canvas(128, 16)
  g.fillStyle = '#000'
  g.fillRect(0, 0, 128, 16)
  for (let y = 0; y < 16; y++) {
    const k = Math.pow(1 - Math.abs(y - 7.5) / 8, 2.4)
    const gr = g.createLinearGradient(0, 0, 128, 0)
    gr.addColorStop(0, '#000')
    gr.addColorStop(0.7, css([150, 170, 255], 1))
    gr.addColorStop(0.94, css(WHITE, 1))
    gr.addColorStop(1, '#000')
    g.globalAlpha = k
    g.fillStyle = gr
    g.fillRect(0, y, 128, 1)
  }
  return c
}

/**
 * A gas flare on black: a tongue of flame off the top of its stack, blown a little to one side,
 * in its own glow. (A round light up there is a street lamp.)
 */
export function paintFlame(): HTMLCanvasElement {
  const S = 64
  const [c, g] = canvas(S, S)
  g.fillStyle = '#000'
  g.fillRect(0, 0, S, S)
  g.globalCompositeOperation = 'lighter'
  blot(g, S * 0.52, S * 0.52, S * 0.48, S * 0.44, [255, 140, 44], 0.36, 0.5)
  const x0 = S * 0.5
  const y0 = S * 0.74
  const tongue = (w: number, h: number, lean: number, col: string) => {
    g.fillStyle = col
    g.beginPath()
    g.moveTo(x0 - w, y0)
    g.bezierCurveTo(x0 - w * 1.5, y0 - h * 0.45, x0 + lean * 0.3, y0 - h * 0.62, x0 + lean, y0 - h)
    g.bezierCurveTo(x0 + lean + w * 0.5, y0 - h * 0.55, x0 + w * 1.6, y0 - h * 0.3, x0 + w, y0)
    g.quadraticCurveTo(x0, y0 + w * 0.9, x0 - w, y0)
    g.fill()
  }
  tongue(S * 0.13, S * 0.54, S * 0.12, 'rgba(255,112,28,0.85)')
  tongue(S * 0.085, S * 0.36, S * 0.07, 'rgba(255,196,72,0.9)')
  tongue(S * 0.045, S * 0.19, S * 0.03, '#fff4d2')
  return c
}

/**
 * Lightning in a far storm, on black: the cloud lit from inside (a wide soft glow with no hot
 * middle, or it reads as a lamp hung in the sky) and one bolt down out of its base.
 */
export function paintFlash(): HTMLCanvasElement {
  const S = 128
  const [c, g] = canvas(S, S)
  g.fillStyle = '#000'
  g.fillRect(0, 0, S, S)
  g.globalCompositeOperation = 'lighter'
  const glow: RGB = [150, 164, 236]
  blot(g, S * 0.5, S * 0.42, S * 0.47, S * 0.27, glow, 0.24, 0.6)
  blot(g, S * 0.4, S * 0.36, S * 0.24, S * 0.17, glow, 0.14, 0.6)
  blot(g, S * 0.62, S * 0.5, S * 0.2, S * 0.13, [196, 204, 255], 0.12, 0.6)
  const r = makeRng(907)
  g.lineJoin = 'round'
  g.lineCap = 'round'
  const bolt = (width: number, col: string) => {
    const q = makeRng(911)
    g.strokeStyle = col
    g.lineWidth = width
    g.beginPath()
    let x = S * 0.53
    g.moveTo(x, S * 0.56)
    for (let y = S * 0.6; y <= S * 0.87; y += S * 0.045) {
      x += q.range(-4.5, 3.5)
      g.lineTo(x, y)
    }
    g.stroke()
  }
  bolt(5, 'rgba(120,140,255,0.45)')
  bolt(1.6, '#ffffff')
  // A fork off it part of the way down.
  g.strokeStyle = 'rgba(220,226,255,0.8)'
  g.lineWidth = 1
  g.beginPath()
  g.moveTo(S * 0.5, S * 0.69)
  g.lineTo(S * 0.5 + r.range(5, 8), S * 0.74)
  g.lineTo(S * 0.5 + r.range(7, 11), S * 0.8)
  g.stroke()
  return c
}

/** Three blades and a hub, seen face on. */
export function paintRotor(colour: string): HTMLCanvasElement {
  const S = 64
  const [c, g] = canvas(S, S)
  g.translate(S / 2, S / 2)
  g.fillStyle = colour
  for (let b = 0; b < 3; b++) {
    g.beginPath()
    g.moveTo(-1.3, -1)
    g.lineTo(-2.7, -11)
    g.quadraticCurveTo(-1.6, -24, 0, -31)
    g.lineTo(1.9, -11)
    g.lineTo(1.3, -1)
    g.closePath()
    g.fill()
    g.rotate(TAU / 3)
  }
  g.beginPath()
  g.arc(0, 0, 2.6, 0, TAU)
  g.fill()
  return c
}

/**
 * The skin of a dust devil: a haze of dust with soft thicker wreaths winding up it, dense at the
 * foot and gone by the top. Nothing in it has an edge: the skin is seen from both sides at once,
 * and hard streaks on it cross into a lattice.
 */
export function paintFunnel(colour: string): HTMLCanvasElement {
  const W = 64
  const H = 128
  const [c, g] = canvas(W, H)
  const col = rgb(colour)
  g.fillStyle = css(col, 0.66)
  g.fillRect(0, 0, W, H)
  const r = makeRng(77)
  for (let i = 0; i < 16; i++) {
    const x = r.next() * W
    const y = r.next() * H
    const tone = r.next() < 0.5 ? mix(col, WHITE, 0.3) : mix(col, [70, 50, 30], 0.3)
    g.save()
    g.translate(x, y)
    g.rotate(-0.42)
    for (let k = -1; k <= 1; k++) blot(g, k * W * 0.92, k * W * 0.4, r.range(14, 26), r.range(5, 9), tone, 0.34, 0.6)
    g.restore()
  }
  g.globalCompositeOperation = 'destination-in'
  const fade = g.createLinearGradient(0, 0, 0, H)
  fade.addColorStop(0, 'rgba(0,0,0,0)')
  fade.addColorStop(0.3, 'rgba(0,0,0,0.4)')
  fade.addColorStop(0.8, 'rgba(0,0,0,0.95)')
  fade.addColorStop(1, 'rgba(0,0,0,1)')
  g.fillStyle = fade
  g.fillRect(0, 0, W, H)
  return c
}

/** Blowing dust or snow: a band that wraps, thick at the eye's level, with gusts in it. */
export function paintHaze(colour: string): HTMLCanvasElement {
  const W = 512
  const H = 128
  const [c, g] = canvas(W, H)
  const col = rgb(colour)
  g.fillStyle = css(col, 0.5)
  g.fillRect(0, 0, W, H)
  const r = makeRng(613)
  for (let i = 0; i < 40; i++) blotWrap(g, W, r.next() * W, 20 + r.next() * 100, 40 + r.next() * 90, 6 + r.next() * 14, r.next() < 0.7 ? col : mix(col, WHITE, 0.6), 0.5)
  g.globalCompositeOperation = 'destination-in'
  const fade = g.createLinearGradient(0, 0, 0, H)
  fade.addColorStop(0, 'rgba(0,0,0,0)')
  fade.addColorStop(0.35, 'rgba(0,0,0,0.16)')
  fade.addColorStop(0.6, 'rgba(0,0,0,0.6)')
  fade.addColorStop(0.72, 'rgba(0,0,0,1)')
  fade.addColorStop(1, 'rgba(0,0,0,1)')
  g.fillStyle = fade
  g.fillRect(0, 0, W, H)
  return c
}

// ---------------------------------------------------------------------------- clouds

interface CloudLook {
  lit: RGB
  body: RGB
  shade: RGB
  /** What distance fades a cloud toward. */
  haze: RGB
}

interface HeapOpts {
  /** 0 a plain heap, 1 one tall tower. */
  tower?: number
  haze?: number
  /** How far up from its flat base the shadow reaches (a share of its height). */
  under?: number
  alpha?: number
  /** How soft its edge is, 0.05 crisp to 0.3 woolly. */
  soft?: number
}

const puffX = new Float32Array(700)
const puffY = new Float32Array(700)
const puffR = new Float32Array(700)

/**
 * A cumulus: a heap of round puffs on a flat base, each lit from above, the lower ones laid over
 * the upper so every one shows its bright top, then the whole shaded toward its base.
 */
function cumulus(dst: G, W: number, cx: number, base: number, w: number, h: number, r: Rng, look: CloudLook, o: HeapOpts = {}): void {
  const m = 14
  const sw = Math.min(1400, Math.ceil(w * 1.2) + m * 2)
  const sh = Math.min(640, Math.ceil(h * 1.55) + m * 2)
  const [sc, s] = scratch(sw, sh)
  const ox = sw / 2
  const by = sh - m
  const tower = o.tower ?? 0
  const unit = Math.min(h, w * 0.55) * 0.215
  const cols = Math.max(5, Math.ceil(w / (unit * 0.8)))
  const t1 = r.range(0.3, 0.7)
  const t2 = r.range(0.15, 0.85)
  const tw = r.range(0.13, 0.22)
  let n = 0
  const add = (x: number, y: number, rad: number) => {
    if (n >= puffX.length) return
    puffX[n] = x
    puffY[n] = y
    puffR[n++] = rad
  }
  for (let i = 0; i < cols; i++) {
    const t = (i + 0.5) / cols
    const env = Math.pow(Math.sin(Math.PI * t), 0.6)
    const bump = Math.min(1, Math.exp(-(((t - t1) / tw) ** 2)) + 0.62 * Math.exp(-(((t - t2) / (tw * 0.8)) ** 2)))
    const colH = h * env * lerp(0.58 + 0.42 * bump, 0.2 + 0.8 * bump, tower) * r.range(0.86, 1.06)
    const x = ox + (t - 0.5) * w * 0.9
    let rad = clamp(colH * 0.5, unit * 0.78, unit * 1.4) * r.range(0.85, 1.15)
    for (let yy = rad * 0.3, k = 0; ; yy += rad * 0.8, k++) {
      add(x + r.range(-0.5, 0.5) * unit, by - yy, rad)
      if (yy + rad >= colH || k > 40) {
        // Small knobs on the crown: the cauliflower edge.
        for (let j = 0; j < 2; j++) add(x + r.range(-0.55, 0.55) * rad, by - yy - rad * r.range(0.3, 0.62), rad * r.range(0.4, 0.6))
        break
      }
      rad *= r.range(0.9, 1.02)
    }
  }
  const order: number[] = []
  for (let i = 0; i < n; i++) order.push(i)
  order.sort((a, b) => puffY[a] - puffY[b])
  const soft = o.soft ?? 0.1
  const c0 = css(look.lit)
  const c1 = css(mix(look.lit, look.body, 0.45))
  const c2 = css(mix(look.body, look.shade, 0.08))
  const c3 = css(mix(look.body, look.shade, 0.2))
  const c4 = css(mix(look.body, look.shade, 0.2), 0)
  for (const i of order) {
    const x = puffX[i]
    const y = puffY[i]
    const rad = puffR[i]
    const gr = s.createRadialGradient(x, y - rad * 0.42, rad * 0.05, x, y, rad)
    gr.addColorStop(0, c0)
    gr.addColorStop(0.5, c1)
    gr.addColorStop(0.84, c2)
    gr.addColorStop(1 - soft, c3)
    gr.addColorStop(1, c4)
    s.fillStyle = gr
    s.beginPath()
    s.arc(x, y, rad, 0, TAU)
    s.fill()
  }
  // One light over the whole heap, so it reads as a single cloud and not a pile of balls.
  s.globalCompositeOperation = 'source-atop'
  blot(s, ox + (t1 - 0.5) * w * 0.7, by - h * 0.78, w * 0.62, h * 0.64, look.lit, 0.58, 0.55)
  s.globalCompositeOperation = 'source-over'
  // A flat base.
  s.globalCompositeOperation = 'destination-out'
  const cut = s.createLinearGradient(0, by - unit * 0.55, 0, by)
  cut.addColorStop(0, 'rgba(0,0,0,0)')
  cut.addColorStop(1, 'rgba(0,0,0,1)')
  s.fillStyle = cut
  s.fillRect(0, by - unit * 0.55, sw, sh)
  // Its own shadow, deepest underneath.
  s.globalCompositeOperation = 'source-atop'
  const under = o.under ?? 0.5
  const sg = s.createLinearGradient(0, by - h * under, 0, by)
  sg.addColorStop(0, css(look.shade, 0))
  sg.addColorStop(0.6, css(look.shade, 0.55))
  sg.addColorStop(1, css(look.shade, 0.92))
  s.fillStyle = sg
  s.fillRect(0, 0, sw, sh)
  if (o.haze) {
    s.fillStyle = css(look.haze, o.haze)
    s.fillRect(0, 0, sw, sh)
  }
  dst.globalAlpha = o.alpha ?? 1
  for (let k = -1; k <= 1; k++) {
    const x = Math.round(cx + k * W - ox)
    if (x + sw > 0 && x < W) dst.drawImage(sc, 0, 0, sw, sh, x, Math.round(base - by), sw, sh)
  }
  dst.globalAlpha = 1
}

/** A long flat bar of cloud, dark above and lit along its underside by a low sun. */
function streak(dst: G, W: number, cx: number, cy: number, len: number, thick: number, r: Rng, look: CloudLook, alpha = 1, haze = 0): void {
  const m = 12
  const sw = Math.min(1400, Math.ceil(len * 1.15) + m * 2)
  const sh = Math.min(640, Math.ceil(thick * 3.2) + m * 2)
  const [sc, s] = scratch(sw, sh)
  const ox = sw / 2
  const oy = sh / 2
  const n = 6 + Math.round(len / (thick * 6))
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n
    const taper = 1 - 0.55 * Math.abs(2 * t - 1)
    blot(s, ox + (t - 0.5) * len * 0.82 + r.range(-0.04, 0.04) * len, oy + r.range(-0.38, 0.38) * thick, len * r.range(0.1, 0.24) * taper, thick * r.range(0.42, 0.7) * taper, look.body, 0.95, 0.6)
  }
  // Rents in it, so it reads as a streak and not a sausage.
  s.globalCompositeOperation = 'destination-out'
  for (let i = 0; i < n; i++) blot(s, ox + r.range(-0.45, 0.45) * len, oy + r.range(-0.5, 0.5) * thick, len * r.range(0.05, 0.14), thick * r.range(0.1, 0.2), WHITE, 0.75)
  s.globalCompositeOperation = 'source-atop'
  const lg = s.createLinearGradient(0, oy - thick * 0.25, 0, oy + thick * 0.7)
  lg.addColorStop(0, css(look.lit, 0))
  lg.addColorStop(1, css(look.lit, 1))
  s.fillStyle = lg
  s.fillRect(0, 0, sw, sh)
  const tg = s.createLinearGradient(0, oy - thick * 0.9, 0, oy + thick * 0.05)
  tg.addColorStop(0, css(look.shade, 0.85))
  tg.addColorStop(1, css(look.shade, 0))
  s.fillStyle = tg
  s.fillRect(0, 0, sw, sh)
  if (haze) {
    s.fillStyle = css(look.haze, haze)
    s.fillRect(0, 0, sw, sh)
  }
  dst.globalAlpha = alpha
  for (let k = -1; k <= 1; k++) {
    const x = Math.round(cx + k * W - ox)
    if (x + sw > 0 && x < W) dst.drawImage(sc, 0, 0, sw, sh, x, Math.round(cy - oy), sw, sh)
  }
  dst.globalAlpha = 1
}

/** Cirrus: a sheaf of fine strokes combed out by the wind, hooked up at the leading end. */
function wisp(dst: G, W: number, cx: number, cy: number, len: number, r: Rng, col: RGB, alpha: number): void {
  const seed = r.int(0x7fffffff)
  for (let k = -1; k <= 1; k++) {
    const x = cx + k * W
    if (x + len * 1.3 < 0 || x - len * 0.3 > W) continue
    const q = makeRng(seed)
    dst.save()
    dst.translate(x, cy)
    dst.rotate(q.range(-0.1, 0.03))
    dst.lineCap = 'round'
    const spread = len * 0.05
    for (let i = 0; i < 3; i++) blot(dst, len * q.range(0.25, 0.7), q.range(-1, 1) * spread, len * q.range(0.25, 0.42), spread * q.range(0.8, 1.6), col, alpha * 0.22)
    for (let i = 0; i < 34; i++) {
      const x0 = q.range(0, len * 0.3)
      const y0 = q.range(-1, 1) * spread
      const L = len * q.range(0.45, 1)
      const rise = L * q.range(0.03, 0.15)
      const gr = dst.createLinearGradient(x0, 0, x0 + L, 0)
      const a = alpha * q.range(0.25, 0.75)
      gr.addColorStop(0, css(col, 0))
      gr.addColorStop(0.35, css(col, a * 0.7))
      gr.addColorStop(0.8, css(col, a))
      gr.addColorStop(1, css(col, 0))
      dst.strokeStyle = gr
      dst.lineWidth = q.range(0.7, 2.4)
      dst.beginPath()
      dst.moveTo(x0, y0)
      dst.bezierCurveTo(x0 + L * 0.4, y0 + q.range(-0.4, 0.6) * spread, x0 + L * 0.8, y0 - rise * 0.2, x0 + L, y0 - rise)
      dst.stroke()
    }
    dst.restore()
  }
}

interface Row {
  /** Height of the bases, degrees (from, to). */
  e: [number, number]
  w: [number, number]
  h: [number, number]
  n: number
  haze: number
  under: number
}

/** A sky of cumulus the way one really sits: one level of flat bases, so the far ones are small, low and crowded. */
function heaps(g: G, yOf: (e: number) => number, r: Rng, look: CloudLook, rows: Row[], towers: number, soft: number): void {
  for (const row of rows) {
    for (let i = 0; i < row.n; i++) {
      const x = ((i + r.range(0.1, 0.9)) / row.n) * CLOUD_W
      const tall = r.next() < towers
      const w = r.range(row.w[0], row.w[1]) * DEG * (tall ? 0.78 : 1)
      const h = r.range(row.h[0], row.h[1]) * DEG * (tall ? 1.75 : 1)
      cumulus(g, CLOUD_W, x, yOf(r.range(row.e[0], row.e[1])), w, h, r, look, { tower: tall ? 1 : 0.25, haze: row.haze, under: row.under, soft })
    }
  }
}

function cumulusRows(density: number, flat: number): Row[] {
  const n = (k: number) => Math.max(1, Math.round(k * density))
  return [
    { e: [3, 4.8], w: [5, 9], h: [1.4 * flat, 2.6 * flat], n: n(11), haze: 0.52, under: 0.5 },
    { e: [6.2, 9], w: [9, 15], h: [3.2 * flat, 5.4 * flat], n: n(6), haze: 0.28, under: 0.5 },
    { e: [11.5, 15.5], w: [16, 25], h: [6.4 * flat, 9.6 * flat], n: n(3.6), haze: 0.1, under: 0.56 },
    { e: [20, 26], w: [28, 42], h: [9 * flat, 13 * flat], n: n(1.7), haze: 0, under: 0.72 },
  ]
}

export function paintClouds(theme: Theme, seed: number): HTMLCanvasElement {
  const [c, g] = canvas(CLOUD_W, CLOUD_H)
  const r = makeRng(seed * 131 + 17)
  const spec = theme.sky
  const look: CloudLook = { lit: rgb(spec.cloudLit), body: rgb(spec.cloudBody), shade: rgb(spec.cloudShade), haze: mix(rgb(theme.skyLow), rgb(theme.fog), 0.35) }
  const yOf = (e: number) => CLOUD_H - (e - CLOUD_LOW) * DEG
  const density = theme.clouds / 8
  switch (spec.scene) {
    case 'plains':
      heaps(g, yOf, r, look, cumulusRows(density, 1), 0.42, 0.09)
      break
    case 'mesa':
      heaps(g, yOf, r, look, cumulusRows(density, 0.95), 0.25, 0.09)
      break
    case 'river':
      heaps(g, yOf, r, look, cumulusRows(density, 1.05), 0.12, 0.2)
      break
    case 'windfarm':
      heaps(g, yOf, r, look, cumulusRows(density, 0.72), 0, 0.1)
      break
    case 'desert': {
      for (let i = 0; i < 11; i++) wisp(g, CLOUD_W, r.next() * CLOUD_W, yOf(r.range(15, 41)), r.range(24, 58) * DEG, r, look.lit, r.range(0.55, 0.95))
      for (let i = 0; i < 7; i++) wisp(g, CLOUD_W, r.next() * CLOUD_W, yOf(r.range(6, 14)), r.range(14, 30) * DEG, r, look.lit, r.range(0.3, 0.55))
      heaps(g, yOf, r, look, [{ e: [2.6, 4], w: [4, 7], h: [1, 1.9], n: 5, haze: 0.5, under: 0.5 }], 0, 0.1)
      break
    }
    case 'oilpatch': {
      const bars = (n: number, e: [number, number], len: [number, number], thick: [number, number], haze: number) => {
        for (let i = 0; i < n; i++) streak(g, CLOUD_W, ((i + r.range(0, 1)) / n) * CLOUD_W, yOf(r.range(e[0], e[1])), r.range(len[0], len[1]) * DEG, r.range(thick[0], thick[1]) * DEG, r, look, 1, haze)
      }
      bars(4, [24, 39], [45, 85], [2.6, 4.4], 0)
      bars(8, [11, 21], [30, 70], [1.2, 2.3], 0.05)
      bars(13, [3.6, 9.5], [16, 44], [0.5, 1.1], 0.18)
      // A mackerel patch: ribs of soft cloudlets packed close, each lit underneath, thinning to
      // nothing at the patch's edge. Small hard ones read as a swarm of dashes.
      for (let p = 0; p < 2; p++) {
        const px = r.next() * CLOUD_W
        const pe = r.range(19, 29)
        const rows = 5
        const cols = 9
        for (let row = 0; row < rows; row++) {
          for (let k = 0; k < cols; k++) {
            const u = (k + 0.5) / cols - 0.5
            const v = (row + 0.5) / rows - 0.5
            const thin = 1 - smoothstep(0.45, 1, Math.hypot(u * 2, v * 2) + r.range(-0.2, 0.2))
            if (thin <= 0.02) continue
            const x = px + (u * cols * 3.5 + row * 1.3) * DEG + r.range(-10, 10)
            const y = yOf(pe + (v * rows * 1.9 + u * 2)) + r.range(-4, 4)
            const rx = r.range(2.4, 3.6) * DEG
            const ry = r.range(0.9, 1.35) * DEG
            blotWrap(g, CLOUD_W, x, y, rx, ry, mix(look.body, look.shade, 0.25), 0.55 * thin, 0.6)
            blotWrap(g, CLOUD_W, x + rx * 0.06, y + ry * 0.4, rx * 0.9, ry * 0.55, look.lit, 0.42 * thin, 0.6)
          }
        }
      }
      break
    }
    case 'snow':
      overcast(g, yOf, r, theme)
      break
    case 'cavern':
    case 'lot': {
      for (let i = 0; i < 9; i++) streak(g, CLOUD_W, ((i + r.next()) / 9) * CLOUD_W, yOf(r.range(3.2, 11)), r.range(14, 40) * DEG, r.range(0.4, 0.95) * DEG, r, { ...look, lit: look.shade, shade: look.body }, 0.95, 0.1)
      for (let i = 0; i < 4; i++) streak(g, CLOUD_W, ((i + r.next()) / 4) * CLOUD_W, yOf(r.range(13, 26)), r.range(26, 60) * DEG, r.range(1.1, 2.2) * DEG, r, { ...look, lit: look.shade, shade: look.body }, 0.9, 0)
      // A few heaps still standing from the day, dark now, their flat bases catching the last
      // light. Low and spread, and each puff only a little lighter on top: with the day's strong
      // light on every puff, and towers among them, they stand against the dusk like bunches of grapes.
      heaps(g, yOf, r, { ...look, lit: mix(look.body, look.lit, 0.42) }, [
        { e: [5.5, 8], w: [9, 15], h: [2.4, 3.8], n: Math.round(theme.clouds * 0.7), haze: 0.12, under: 0.5 },
        { e: [12, 17], w: [17, 26], h: [4.2, 6.2], n: 2, haze: 0, under: 0.55 },
      ], 0, 0.2)
      break
    }
  }
  // The band stops at its top and bottom edges: nothing may be cut off hard there.
  g.globalCompositeOperation = 'destination-out'
  const fade = g.createLinearGradient(0, 0, 0, CLOUD_H * 0.12)
  fade.addColorStop(0, 'rgba(0,0,0,1)')
  fade.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = fade
  g.fillRect(0, 0, CLOUD_W, CLOUD_H * 0.12)
  const foot = g.createLinearGradient(0, CLOUD_H - 10, 0, CLOUD_H)
  foot.addColorStop(0, 'rgba(0,0,0,0)')
  foot.addColorStop(1, 'rgba(0,0,0,1)')
  g.fillStyle = foot
  g.fillRect(0, CLOUD_H - 10, CLOUD_W, 10)
  g.globalCompositeOperation = 'source-over'
  return c
}

/** A snow sky: one grey deck from edge to edge, darker bellies, rolls toward the horizon, showers hanging under it. */
function overcast(g: G, yOf: (e: number) => number, r: Rng, theme: Theme): void {
  const spec = theme.sky
  const lit = rgb(spec.cloudLit)
  const body = rgb(spec.cloudBody)
  const shade = rgb(spec.cloudShade)
  const low = mix(rgb(theme.skyLow), rgb(theme.fog), 0.5)
  const gr = g.createLinearGradient(0, 0, 0, CLOUD_H)
  gr.addColorStop(0, css(mix(body, shade, 0.55)))
  gr.addColorStop(0.5, css(body))
  gr.addColorStop(0.86, css(mix(body, low, 0.72)))
  gr.addColorStop(1, css(low))
  g.fillStyle = gr
  g.fillRect(0, 0, CLOUD_W, CLOUD_H)
  for (let i = 0; i < 70; i++) {
    const e = r.range(4, 46)
    const k = e / 46
    const dark = r.next() < 0.55
    const rx = lerp(5, 26, k) * DEG * r.range(0.7, 1.3)
    const ry = lerp(0.5, 5.5, k) * DEG * r.range(0.7, 1.2)
    const x = r.next() * CLOUD_W
    blotWrap(g, CLOUD_W, x, yOf(e), rx, ry, dark ? shade : lit, dark ? 0.5 : 0.42, 0.6)
    // A belly is darkest along its underside, and the gap beyond it is bright.
    if (dark) blotWrap(g, CLOUD_W, x + rx * 0.1, yOf(e) + ry * 0.8, rx * 0.8, ry * 0.3, lit, 0.3, 0.6)
  }
  for (let e = 2.2; e < 12; e *= 1.24) {
    for (let i = 0; i < 16; i++) blotWrap(g, CLOUD_W, r.next() * CLOUD_W, yOf(e), r.range(7, 16) * DEG, e * 0.085 * DEG, i % 2 ? mix(shade, low, 0.35) : mix(lit, low, 0.5), 0.34, 0.6)
  }
  // Snow already falling a long way off.
  g.lineCap = 'round'
  for (let i = 0; i < 6; i++) {
    const x = r.next() * CLOUD_W
    const y = yOf(r.range(7, 13))
    const wide = r.range(5, 11) * DEG
    const seed = r.int(0x7fffffff)
    for (let k = -1; k <= 1; k++) {
      const q = makeRng(seed)
      for (let s = 0; s < 46; s++) {
        const sx = x + k * CLOUD_W + q.range(-0.5, 0.5) * wide
        const sg = g.createLinearGradient(0, y, 0, CLOUD_H)
        const a = q.range(0.08, 0.2)
        sg.addColorStop(0, css(lit, 0))
        sg.addColorStop(0.25, css(mix(lit, WHITE, 0.4), a))
        sg.addColorStop(1, css(low, a * 0.6))
        g.strokeStyle = sg
        g.lineWidth = q.range(2, 6)
        g.beginPath()
        g.moveTo(sx, y)
        g.lineTo(sx - (CLOUD_H - y) * 0.32, CLOUD_H)
        g.stroke()
      }
    }
  }
}

// ---------------------------------------------------------------------------- the horizon

export interface Spot {
  /** 0 the far band, 1 the middle one, 2 the near one. */
  layer: 0 | 1 | 2
  /** Where on that band, in its own pixels, and how big. */
  x: number
  y: number
  r: number
}

export interface Horizon {
  far: HTMLCanvasElement
  mid: HTMLCanvasElement
  /** Half the way round: the near band repeats. */
  near: HTMLCanvasElement
  /** Red lamps on masts and turbines (middle band). */
  beacons: Spot[]
  /** Gas flares (middle band). */
  flames: Spot[]
  /** Hubs of the turbines whose blades turn (middle and near bands). */
  rotors: Spot[]
  /** Where lightning plays inside a far storm (far band). */
  flash: Spot | null
  /** Where the bats come out (near band). */
  roost: Spot | null
}

interface Layer {
  idx: 0 | 1 | 2
  c: HTMLCanvasElement
  g: G
  /** Width in the common scale: BAND_W all the way round, half that for the near band. */
  W: number
  /** Where `put` is drawing now. */
  cx: number
  cy: number
  /** Lights, painted after the haze so it cannot dim them: x, y, w, h, colour. */
  lamps: number[]
}

const LAMPS = ['#ffd98a', '#fff4cf', '#ff5548', '#7fe6ff', '#ff86d2', '#ffb347']

function newLayer(idx: 0 | 1 | 2, W: number, cw: number): Layer {
  const [c, g] = canvas(cw, BAND_H)
  g.scale(cw / W, 1)
  return { idx, c, g, W, cx: 0, cy: 0, lamps: [] }
}

/** Draw something standing at (x, y), and again past either end if it overhangs: the band wraps. */
function put(L: Layer, x: number, y: number, half: number, fn: (g: G) => void): void {
  for (let k = -1; k <= 1; k++) {
    const xx = x + k * L.W
    if (xx + half < 0 || xx - half > L.W) continue
    L.cx = xx
    L.cy = y
    L.g.save()
    L.g.translate(xx, y)
    fn(L.g)
    L.g.restore()
  }
}

function lamp(L: Layer, x: number, y: number, w: number, h: number, colour: number): void {
  L.lamps.push(L.cx + x, L.cy + y, w, h, colour)
}

function spot(list: Spot[], L: Layer, x: number, y: number, r: number): void {
  const ax = L.cx + x
  if (ax >= 0 && ax < L.W) list.push({ layer: L.idx, x: ax, y: L.cy + y, r })
}

const STEP = 2
/**
 * The horizon is drawn larger than life: a mesa that would really stand one degree high is
 * given more than one and a half, or the whole country shrinks to a pencil line under the sky.
 * Heights and sizes in the scenes below are in these units; bearings stay in true degrees.
 */
const U = DEG * 2

/** A line that wanders and comes back to where it began: 0..1 at every STEP pixels round a band. */
function wander(W: number, r: Rng, cycles: number[], sharp = 0): Float32Array {
  const n = W / STEP
  const out = new Float32Array(n)
  const phase = cycles.map(() => r.next() * TAU)
  let lo = Infinity
  let hi = -Infinity
  for (let i = 0; i < n; i++) {
    const t = (i / n) * TAU
    let v = 0
    for (let k = 0; k < cycles.length; k++) {
      const s = Math.sin(t * cycles[k] + phase[k])
      v += (sharp ? lerp(s, 1 - 2 * Math.abs(s), sharp) : s) / Math.pow(cycles[k] / cycles[0], 0.9)
    }
    out[i] = v
    lo = Math.min(lo, v)
    hi = Math.max(hi, v)
  }
  for (let i = 0; i < n; i++) out[i] = (out[i] - lo) / (hi - lo)
  return out
}

/** Rolling ground: heights in pixels above the eye's level. */
function hills(W: number, r: Rng, base: number, amp: number, cycles: number[], sharp = 0): Float32Array {
  const h = wander(W, r, cycles, sharp)
  for (let i = 0; i < h.length; i++) h[i] = (base + amp * h[i]) * U
  return h
}

interface Tables {
  /** The skyline. */
  top: Float32Array
  /** The same without the cliffs: where the fallen rock reaches up to under each cap. */
  skirt: Float32Array
}

/**
 * Table land, built mesa by mesa: a cap not quite level, a cliff under its rim (`cap` of its
 * height), then a long hollow slope of fallen rock running out `run` times as far as it is
 * tall. Narrow ones come out as buttes. Where two overlap, the taller shows.
 */
function tables(W: number, r: Rng, n: number, wide: [number, number], high: [number, number], cap: number, run: number, base: number): Tables {
  const len = W / STEP
  const top = new Float32Array(len)
  const skirt = new Float32Array(len)
  const rough = wander(W, r, [37, 61, 97, 151])
  const roll = wander(W, r, [3, 5, 9])
  for (let i = 0; i < len; i++) skirt[i] = top[i] = base * (0.6 + 0.8 * roll[i]) * U
  for (let k = 0; k < n; k++) {
    const c = ((k + r.range(0.1, 0.9)) / n) * W
    const H = r.range(high[0], high[1]) * U
    const hw = (r.range(wide[0], wide[1]) * r.range(0.5, 1) * U) / 2
    const reach = H * run * r.range(0.8, 1.3)
    const tilt = r.range(-0.05, 0.05)
    const cliff = H * cap * r.range(0.8, 1.2)
    const edge = H * 0.06
    for (let i = Math.floor((c - hw - reach - edge) / STEP); i <= Math.ceil((c + hw + reach + edge) / STEP); i++) {
      const j = ((i % len) + len) % len
      const x = i * STEP
      const d = Math.abs(x - c) - hw
      const lumpy = 1 + (rough[j] - 0.5) * 0.1
      const fall = d <= edge ? 1 : Math.pow(Math.max(0, 1 - (d - edge) / reach), 1.7)
      const under = (H - cliff) * fall * lumpy
      const h = d <= 0 ? H * (1 + (tilt * (x - c)) / Math.max(hw, 1)) * lumpy : d < edge ? H - cliff * (d / edge) : under
      top[j] = Math.max(top[j], top[j] * 0.3 + h)
      skirt[j] = Math.max(skirt[j], skirt[j] * 0.3 + under)
    }
  }
  return { top, skirt }
}

/**
 * Paint table land: pale cap rock standing sheer, jointed top to bottom, over darker slopes
 * that are lit on the side toward the sun and cut by gullies.
 */
function paintTables(L: Layer, m: Tables, rock: RGB, scree: RGB, dark: RGB, sunX: number | null, r: Rng): void {
  const g = L.g
  land(L, m.top, css(rock))
  const n = m.top.length
  for (let i = 0; i < n; i += 1 + r.int(4)) {
    const face = m.top[i] - m.skirt[i]
    if (face < 2.5) continue
    g.fillStyle = css(dark, r.range(0.1, 0.34))
    g.fillRect(i * STEP, BAND_Y0 - m.top[i] + 1.5, r.next() < 0.3 ? 2 : 1, face * r.range(0.6, 1))
  }
  rim(L, m.top, mix(rock, WHITE, 0.55), 0.9, 1.3)
  const sg = g.createLinearGradient(0, BAND_Y0 - 3.5 * U, 0, BAND_Y0)
  sg.addColorStop(0, css(scree))
  sg.addColorStop(1, css(mix(scree, rock, 0.55)))
  land(L, m.skirt, sg)
  // The cliff's own shadow lies along the top of the slope.
  rim(L, m.skirt, dark, 0.4, 1.6)
  if (sunX !== null) facets(L, m.skirt, dark, WHITE, 0.42, sunX)
  for (let i = 0; i < n; i += 3 + r.int(9)) {
    if (m.skirt[i] < 0.5 * U) continue
    g.fillStyle = css(dark, r.range(0.08, 0.2))
    g.fillRect(i * STEP, BAND_Y0 - m.skirt[i] + 1, 1, m.skirt[i] * r.range(0.35, 0.8))
  }
}

/** Keep a line's height only round one bearing: `floor` of it is left everywhere else. */
function sector(h: Float32Array, W: number, x: number, half: number, floor: number): void {
  for (let i = 0; i < h.length; i++) {
    const d = Math.abs(wrap(i * STEP - x + W / 2, W) - W / 2)
    h[i] *= lerp(floor, 1, 1 - smoothstep(half * 0.55, half, d))
  }
}

function hAt(h: Float32Array, x: number): number {
  const n = h.length
  const f = wrap(x / STEP, n)
  const i = Math.floor(f) % n
  const j = (i + 1) % n
  return h[i] + (h[j] - h[i]) * (f - i)
}

function trace(L: Layer, h: Float32Array, drop = 0): void {
  const g = L.g
  g.beginPath()
  g.moveTo(0, BAND_H)
  for (let i = 0; i < h.length; i++) g.lineTo(i * STEP, BAND_Y0 - h[i] + drop)
  g.lineTo(L.W, BAND_Y0 - h[0] + drop)
  g.lineTo(L.W, BAND_H)
  g.closePath()
}

/** Fill a line of ground from its crest down. */
function land(L: Layer, h: Float32Array, fill: string | CanvasGradient): void {
  trace(L, h)
  L.g.fillStyle = fill
  L.g.fill()
}

/** Sunlit and shadowed faces: every slope turned from the sun is darkened, every one turned to it lightened. */
function facets(L: Layer, h: Float32Array, dark: RGB, light: RGB, amt: number, sunX: number): void {
  const g = L.g
  const n = h.length
  for (let i = 0; i < n; i++) {
    const slope = (h[(i + 2) % n] - h[(i - 2 + n) % n]) / (4 * STEP)
    const x = i * STEP
    const d = wrap(sunX - x + L.W / 2, L.W) - L.W / 2
    const f = clamp(slope * clamp(d / (L.W * 0.06), -1, 1) * 1.5, -1, 1)
    if (Math.abs(f) < 0.05) continue
    g.fillStyle = f > 0 ? css(dark, f * amt) : css(light, -f * amt)
    g.fillRect(x, BAND_Y0 - h[i], STEP, h[i] + 2)
  }
}

/** Beds of rock: level lines at set heights, seen only where the ground is tall enough to cut them. */
function beds(L: Layer, h: Float32Array, col: RGB, alpha: number, from: number, to: number, gap: number, r: Rng): void {
  const g = L.g
  g.save()
  trace(L, h, 1.5)
  g.clip()
  for (let e = from; e < to; e += gap * r.range(0.7, 1.3)) {
    g.fillStyle = css(col, alpha * r.range(0.5, 1))
    g.fillRect(0, BAND_Y0 - e * U, L.W, Math.max(1, gap * U * r.range(0.18, 0.4)))
  }
  g.restore()
}

/** A lit edge along a crest. */
function rim(L: Layer, h: Float32Array, col: RGB, alpha: number, width: number): void {
  const g = L.g
  g.save()
  trace(L, h)
  g.clip()
  g.strokeStyle = css(col, alpha)
  g.lineWidth = width * 2
  g.beginPath()
  for (let i = 0; i < h.length; i++) g.lineTo(i * STEP, BAND_Y0 - h[i])
  g.lineTo(L.W, BAND_Y0 - h[0])
  g.stroke()
  g.restore()
}

/**
 * Air between here and there: everything painted so far is washed toward the haze colour, a
 * little all over (`floor`) and completely by the eye's level, where the real land has faded
 * to the same colour.
 */
function hazeOver(L: Layer, fog: RGB, top: number, floor: number): void {
  const g = L.g
  g.save()
  g.globalCompositeOperation = 'source-atop'
  const gr = g.createLinearGradient(0, BAND_Y0 - top * U, 0, BAND_Y0 + 2)
  const a = (k: number) => css(fog, floor + (1 - floor) * k)
  gr.addColorStop(0, a(0))
  gr.addColorStop(0.4, a(0.12))
  gr.addColorStop(0.65, a(0.38))
  gr.addColorStop(0.85, a(0.74))
  gr.addColorStop(1, a(1))
  g.fillStyle = gr
  g.fillRect(0, 0, L.W, BAND_H)
  g.restore()
}

function lampsOn(L: Layer): void {
  const g = L.g
  const a = L.lamps
  for (let i = 0; i < a.length; i += 5) {
    const col = LAMPS[a[i + 4]]
    if (a[i + 2] >= 2.5) blot(g, a[i] + a[i + 2] / 2, a[i + 1] + a[i + 3] / 2, a[i + 2] * 0.5 + 7, Math.min(a[i + 2], a[i + 3]) + 6, rgb(col), 0.42)
    g.fillStyle = col
    g.fillRect(a[i], a[i + 1], a[i + 2], a[i + 3])
  }
}

// ---- things that stand on it. Each draws round (0, 0), its foot, with y going up as it gets smaller.

function block(L: Layer, g: G, w: number, h: number, col: string, side: string | null, q: Rng, lit = 0): void {
  g.fillStyle = col
  g.fillRect(-w / 2, -h, w, h + 3)
  if (side) {
    g.fillStyle = side
    g.fillRect(w * 0.16, -h, w * 0.34, h + 3)
  }
  if (lit > 0) for (let y = -h + 3; y < -3; y += 4.2) for (let x = -w / 2 + 2; x < w / 2 - 3; x += 3.6) if (q.next() < lit) lamp(L, x, y, 1.9, 2.1, q.next() < 0.85 ? 0 : 1)
}

function elevator(g: G, s: number, col: string, side: string, bins: number): void {
  const bw = s * 0.3
  const w = bins * bw
  for (let i = 0; i < bins; i++) {
    const x = -w / 2 + i * bw
    g.fillStyle = col
    g.fillRect(x, -s, bw - 0.5, s + 3)
    g.beginPath()
    g.ellipse(x + bw / 2, -s, bw / 2 - 0.25, bw * 0.24, 0, Math.PI, 0)
    g.fill()
    g.fillStyle = side
    g.fillRect(x + bw * 0.6, -s, bw * 0.36, s + 3)
  }
  g.fillStyle = col
  g.fillRect(-w / 2, -s * 1.12, w, s * 0.1)
  g.fillRect(-w / 2 - bw * 0.25, -s * 1.52, bw * 1.35, s * 1.52 + 3)
  g.fillStyle = side
  g.fillRect(-w / 2 + bw * 0.62, -s * 1.52, bw * 0.48, s * 1.52 + 3)
}

function waterTower(g: G, s: number, col: string, ball: boolean): void {
  g.fillStyle = col
  g.strokeStyle = col
  if (ball) {
    g.beginPath()
    g.moveTo(-s * 0.1, 3)
    g.lineTo(-s * 0.045, -s * 0.62)
    g.lineTo(s * 0.045, -s * 0.62)
    g.lineTo(s * 0.1, 3)
    g.fill()
    g.beginPath()
    g.ellipse(0, -s * 0.78, s * 0.28, s * 0.22, 0, 0, TAU)
    g.fill()
  } else {
    g.lineWidth = Math.max(0.9, s * 0.035)
    g.beginPath()
    for (const k of [-0.25, -0.08, 0.08, 0.25]) {
      g.moveTo(k * s * 1.3, 3)
      g.lineTo(k * s, -s * 0.62)
    }
    g.moveTo(-s * 0.29, -s * 0.18)
    g.lineTo(s * 0.27, -s * 0.44)
    g.moveTo(s * 0.29, -s * 0.18)
    g.lineTo(-s * 0.27, -s * 0.44)
    g.stroke()
    g.fillRect(-s * 0.27, -s * 0.88, s * 0.54, s * 0.27)
    g.beginPath()
    g.moveTo(-s * 0.29, -s * 0.87)
    g.lineTo(0, -s)
    g.lineTo(s * 0.29, -s * 0.87)
    g.fill()
    g.beginPath()
    g.ellipse(0, -s * 0.61, s * 0.27, s * 0.08, 0, 0, Math.PI)
    g.fill()
  }
}

function pumpjack(g: G, s: number, col: string, tilt: number, flip: boolean): void {
  g.save()
  if (flip) g.scale(-1, 1)
  g.strokeStyle = col
  g.fillStyle = col
  g.lineJoin = 'round'
  g.lineWidth = Math.max(1.1, s * 0.09)
  g.fillRect(-s * 1.02, -s * 0.07, s * 1.95, s * 0.07 + 3)
  g.beginPath()
  g.moveTo(-s * 0.32, 0)
  g.lineTo(0, -s)
  g.lineTo(s * 0.32, 0)
  g.stroke()
  g.fillRect(-s * 0.96, -s * 0.4, s * 0.34, s * 0.4)
  const crank = tilt * 4
  const kx = -s * 0.74 + Math.cos(crank) * s * 0.13
  const ky = -s * 0.42 + Math.sin(crank) * s * 0.13
  g.beginPath()
  g.arc(kx, ky, s * 0.22, 0, TAU)
  g.fill()
  g.save()
  g.translate(0, -s)
  g.rotate(tilt)
  g.fillRect(-s * 0.86, -s * 0.08, s * 1.62, s * 0.15)
  g.beginPath()
  g.moveTo(s * 0.7, -s * 0.32)
  g.quadraticCurveTo(s * 1.08, 0, s * 0.72, s * 0.36)
  g.lineTo(s * 0.64, s * 0.07)
  g.lineTo(s * 0.64, -s * 0.08)
  g.closePath()
  g.fill()
  g.restore()
  g.lineWidth = Math.max(0.8, s * 0.05)
  g.beginPath()
  g.moveTo(-s * 0.8 * Math.cos(tilt), -s - s * 0.8 * Math.sin(tilt))
  g.lineTo(kx, ky)
  g.moveTo(s * 0.92 * Math.cos(tilt), -s + s * 0.92 * Math.sin(tilt) + s * 0.25)
  g.lineTo(s * 0.92, 0)
  g.stroke()
  g.restore()
}

function derrick(L: Layer, g: G, s: number, col: string, lit: boolean): void {
  g.strokeStyle = col
  g.fillStyle = col
  g.lineWidth = Math.max(0.9, s * 0.022)
  const bw = s * 0.16
  const tw = s * 0.03
  const y0 = -s * 0.12
  g.beginPath()
  g.moveTo(-bw, y0)
  g.lineTo(-tw, -s)
  g.lineTo(tw, -s)
  g.lineTo(bw, y0)
  for (let k = 0; k < 6; k++) {
    const a = k / 6
    const b = (k + 1) / 6
    const ya = y0 - a * (s + y0)
    const yb = y0 - b * (s + y0)
    const wa = lerp(bw, tw, a)
    const wb = lerp(bw, tw, b)
    g.moveTo(-wa, ya)
    g.lineTo(wb, yb)
    g.moveTo(wa, ya)
    g.lineTo(-wb, yb)
    g.moveTo(-wb, yb)
    g.lineTo(wb, yb)
  }
  g.stroke()
  g.fillRect(-bw * 1.5, y0, bw * 3, -y0 + 3)
  g.fillRect(-tw * 1.8, -s * 1.04, tw * 3.6, s * 0.05)
  g.fillRect(bw * 1.5, -s * 0.07, s * 0.28, s * 0.07 + 3)
  if (lit) {
    lamp(L, -1.5, -s * 1.07, 3, 3, 1)
    for (let k = 1; k < 5; k++) lamp(L, -0.8, y0 - (k / 5) * (s + y0), 1.6, 1.6, 0)
  }
}

/** A wind turbine's tower and nacelle; `blades` draws it stopped, or leave them to the renderer. */
function turbine(g: G, s: number, col: string, blades: number | null): void {
  g.fillStyle = col
  g.strokeStyle = col
  g.beginPath()
  g.moveTo(-s * 0.022 - 0.45, 3)
  g.lineTo(-s * 0.011 - 0.3, -s)
  g.lineTo(s * 0.011 + 0.3, -s)
  g.lineTo(s * 0.022 + 0.45, 3)
  g.fill()
  g.fillRect(-s * 0.045, -s - s * 0.022, s * 0.09, s * 0.044)
  if (blades === null) return
  g.lineWidth = Math.max(0.8, s * 0.022)
  g.lineCap = 'round'
  g.beginPath()
  for (let b = 0; b < 3; b++) {
    const a = blades + (b * TAU) / 3
    g.moveTo(0, -s)
    g.lineTo(Math.cos(a) * s * 0.42, -s + Math.sin(a) * s * 0.42)
  }
  g.stroke()
}

/** The farm windmill of the plains: a lattice tower, a wheel of vanes, a tail. */
function windmill(g: G, s: number, col: string): void {
  g.strokeStyle = col
  g.fillStyle = col
  g.lineWidth = Math.max(0.8, s * 0.03)
  g.beginPath()
  g.moveTo(-s * 0.16, 3)
  g.lineTo(-s * 0.02, -s * 0.8)
  g.moveTo(s * 0.16, 3)
  g.lineTo(s * 0.02, -s * 0.8)
  for (let k = 0; k < 4; k++) {
    const a = k / 4
    const b = (k + 1) / 4
    g.moveTo(-lerp(0.16, 0.02, a) * s, -a * s * 0.8)
    g.lineTo(lerp(0.16, 0.02, b) * s, -b * s * 0.8)
    g.moveTo(lerp(0.16, 0.02, a) * s, -a * s * 0.8)
    g.lineTo(-lerp(0.16, 0.02, b) * s, -b * s * 0.8)
  }
  g.stroke()
  g.lineWidth = Math.max(0.7, s * 0.022)
  g.beginPath()
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * TAU
    g.moveTo(Math.cos(a) * s * 0.05, -s * 0.84 + Math.sin(a) * s * 0.05)
    g.lineTo(Math.cos(a) * s * 0.21, -s * 0.84 + Math.sin(a) * s * 0.21)
  }
  g.stroke()
  g.beginPath()
  g.arc(0, -s * 0.84, s * 0.21, 0, TAU)
  g.stroke()
  g.beginPath()
  g.moveTo(0, -s * 0.84)
  g.lineTo(s * 0.44, -s * 0.93)
  g.lineTo(s * 0.44, -s * 0.75)
  g.closePath()
  g.fill()
}

function poles(g: G, n: number, gap: number, s: number, col: string): void {
  g.strokeStyle = col
  g.lineWidth = Math.max(0.9, s * 0.05)
  g.beginPath()
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * gap
    g.moveTo(x, 3)
    g.lineTo(x, -s)
    g.moveTo(x - s * 0.22, -s * 0.9)
    g.lineTo(x + s * 0.22, -s * 0.9)
  }
  g.stroke()
  g.lineWidth = 0.6
  g.beginPath()
  for (let i = 0; i < n - 1; i++) {
    const x = (i - (n - 1) / 2) * gap
    for (const k of [-0.2, 0.2]) {
      g.moveTo(x + k * s, -s * 0.9)
      g.quadraticCurveTo(x + gap / 2 + k * s, -s * 0.9 + gap * 0.07, x + gap + k * s, -s * 0.9)
    }
  }
  g.stroke()
}

/** A broad round tree in two tones (a live oak, an elm, a pecan with `tall`). */
function tree(g: G, s: number, col: string, lit: string, q: Rng, tall = 1): void {
  const seed = q.int(0x7fffffff)
  g.fillStyle = col
  g.fillRect(-s * 0.05, -s * 0.5, s * 0.1, s * 0.5 + 3)
  // Three tones: the dark mass, a middle tone over all of each clump but its underside, light on top.
  for (let pass = 0; pass < 3; pass++) {
    const p = makeRng(seed)
    g.fillStyle = pass ? lit : col
    g.globalAlpha = pass === 1 ? 0.5 : 1
    for (let k = 0; k < 6; k++) {
      const x = p.range(-0.5, 0.5) * s
      const y = -s * (0.42 + p.range(0, 0.36)) * tall
      const rad = s * p.range(0.2, 0.32)
      g.beginPath()
      if (pass === 2) g.ellipse(x - rad * 0.16, y - rad * 0.42, rad * 0.62, rad * 0.34, 0, 0, TAU)
      else if (pass === 1) g.ellipse(x - rad * 0.05, y - rad * 0.14, rad * 1.1, rad * 0.8, 0, 0, TAU)
      else g.ellipse(x, y, rad * 1.25, rad, 0, 0, TAU)
      g.fill()
    }
  }
  g.globalAlpha = 1
}

function bareTree(g: G, s: number, col: string, q: Rng): void {
  g.strokeStyle = col
  g.lineCap = 'round'
  const branch = (x: number, y: number, a: number, len: number, w: number, depth: number) => {
    const x2 = x + Math.sin(a) * len
    const y2 = y - Math.cos(a) * len
    g.lineWidth = w
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(x2, y2)
    g.stroke()
    if (depth <= 0) return
    const kids = depth > 2 ? 3 : 2
    for (let k = 0; k < kids; k++) branch(x2, y2, a * 0.6 + q.range(-0.75, 0.75), len * q.range(0.6, 0.78), Math.max(0.55, w * 0.6), depth - 1)
  }
  branch(0, 3, q.range(-0.08, 0.08), s * 0.36, Math.max(1.2, s * 0.07), 4)
}

/** A cedar: dense, round, as wide as it is tall. */
function cedar(g: G, s: number, col: string, lit: string): void {
  g.fillStyle = col
  g.beginPath()
  g.ellipse(0, -s * 0.44, s * 0.4, s * 0.5, 0, 0, TAU)
  g.ellipse(-s * 0.26, -s * 0.24, s * 0.26, s * 0.28, 0, 0, TAU)
  g.ellipse(s * 0.28, -s * 0.22, s * 0.24, s * 0.26, 0, 0, TAU)
  g.fill()
  g.fillStyle = lit
  g.beginPath()
  g.ellipse(-s * 0.08, -s * 0.62, s * 0.22, s * 0.2, 0, 0, TAU)
  g.ellipse(-s * 0.3, -s * 0.34, s * 0.13, s * 0.11, 0, 0, TAU)
  g.fill()
}

function mesquite(g: G, s: number, col: string, q: Rng): void {
  g.strokeStyle = col
  g.fillStyle = col
  g.lineWidth = Math.max(0.8, s * 0.06)
  g.beginPath()
  g.moveTo(-s * 0.05, 3)
  g.quadraticCurveTo(-s * 0.2, -s * 0.3, -s * 0.3, -s * 0.55)
  g.moveTo(s * 0.03, 3)
  g.quadraticCurveTo(s * 0.12, -s * 0.3, s * 0.32, -s * 0.5)
  g.stroke()
  g.beginPath()
  for (let k = 0; k < 4; k++) g.ellipse(q.range(-0.5, 0.5) * s, -s * q.range(0.5, 0.78), s * q.range(0.26, 0.42), s * q.range(0.12, 0.2), 0, 0, TAU)
  g.fill()
}

/** A yucca or a sotol: a head of blades (on a trunk, or at the ground with trunk = 0) and a bloom stalk. */
function yucca(g: G, s: number, col: string, q: Rng, bloom: string, trunk = 0.5): void {
  g.strokeStyle = col
  g.lineCap = 'round'
  const lean = q.range(-0.14, 0.14)
  const hx = lean * s * trunk * 2
  const hy = -s * trunk
  if (trunk > 0) {
    g.lineWidth = Math.max(1.1, s * 0.08)
    g.beginPath()
    g.moveTo(0, 3)
    g.lineTo(hx, hy)
    g.stroke()
  }
  g.lineWidth = Math.max(0.7, s * 0.028)
  g.beginPath()
  for (let k = 0; k < 15; k++) {
    const a = 0.5 - (Math.PI + 1) * (k / 14) + q.range(-0.08, 0.08)
    g.moveTo(hx, hy)
    g.lineTo(hx + Math.cos(a) * s * 0.27, hy + Math.sin(a) * s * 0.27)
  }
  g.stroke()
  const tx = hx + lean * s * 0.5
  g.beginPath()
  g.moveTo(hx, hy)
  g.lineTo(tx, -s)
  g.stroke()
  g.fillStyle = bloom
  g.beginPath()
  g.ellipse(tx, -s * 0.9, s * 0.055, s * 0.14, 0, 0, TAU)
  g.fill()
}

function pear(g: G, s: number, col: string, q: Rng): void {
  g.fillStyle = col
  g.beginPath()
  for (let k = 0; k < 6; k++) {
    const x = q.range(-0.6, 0.6) * s
    g.ellipse(x, -s * q.range(0.2, 0.75), s * 0.2, s * 0.28, q.range(-0.6, 0.6), 0, TAU)
  }
  g.fill()
}

function ocotillo(g: G, s: number, col: string, q: Rng): void {
  g.strokeStyle = col
  g.lineCap = 'round'
  g.lineWidth = Math.max(0.7, s * 0.025)
  g.beginPath()
  for (let k = 0; k < 8; k++) {
    const a = q.range(-0.55, 0.55)
    g.moveTo(0, 3)
    g.quadraticCurveTo(Math.sin(a) * s * 0.3, -s * 0.5, Math.sin(a) * s * q.range(0.5, 0.8), -s * q.range(0.75, 1))
  }
  g.stroke()
}

/** A centre pivot: the long wheeled sprinkler that draws the green circles on the plains. */
function pivot(g: G, n: number, gap: number, s: number, col: string): void {
  g.strokeStyle = col
  g.lineWidth = Math.max(0.8, s * 0.09)
  g.beginPath()
  for (let k = 0; k <= n; k++) {
    const x = (k - n / 2) * gap
    g.moveTo(x - s * 0.35, 3)
    g.lineTo(x, -s)
    g.lineTo(x + s * 0.35, 3)
    if (k < n) {
      g.moveTo(x, -s)
      g.quadraticCurveTo(x + gap / 2, -s * 1.55, x + gap, -s)
      g.moveTo(x, -s)
      g.quadraticCurveTo(x + gap / 2, -s * 0.5, x + gap, -s)
    }
  }
  g.stroke()
}

function house(L: Layer, g: G, s: number, col: string, roof: string, lit: boolean, q: Rng): void {
  const w = s * q.range(1.2, 1.9)
  g.fillStyle = col
  g.fillRect(-w / 2, -s * 0.6, w, s * 0.6 + 3)
  g.fillStyle = roof
  g.beginPath()
  g.moveTo(-w / 2 - s * 0.1, -s * 0.58)
  g.lineTo(-w * 0.12, -s)
  g.lineTo(w * 0.2, -s)
  g.lineTo(w / 2 + s * 0.1, -s * 0.58)
  g.closePath()
  g.fill()
  g.fillRect(w * 0.22, -s * 1.12, s * 0.14, s * 0.3)
  if (lit) for (let k = 0; k < 3; k++) if (q.next() < 0.7) lamp(L, -w / 2 + s * 0.16 + k * w * 0.3, -s * 0.42, s * 0.2, s * 0.2, 0)
}

function barn(g: G, s: number, col: string, roof: string): void {
  g.fillStyle = col
  g.fillRect(-s * 0.6, -s * 0.55, s * 1.2, s * 0.55 + 3)
  g.fillStyle = roof
  g.beginPath()
  g.moveTo(-s * 0.66, -s * 0.53)
  g.lineTo(-s * 0.46, -s * 0.85)
  g.lineTo(0, -s)
  g.lineTo(s * 0.46, -s * 0.85)
  g.lineTo(s * 0.66, -s * 0.53)
  g.closePath()
  g.fill()
  // The silo beside it.
  g.fillStyle = col
  g.fillRect(s * 0.72, -s * 1.15, s * 0.3, s * 1.15 + 3)
  g.fillStyle = roof
  g.beginPath()
  g.ellipse(s * 0.87, -s * 1.15, s * 0.15, s * 0.13, 0, Math.PI, 0)
  g.fill()
}

function steeple(g: G, s: number, col: string): void {
  g.fillStyle = col
  g.fillRect(-s * 0.5, -s * 0.34, s * 0.75, s * 0.34 + 3)
  g.beginPath()
  g.moveTo(-s * 0.56, -s * 0.33)
  g.lineTo(-s * 0.12, -s * 0.56)
  g.lineTo(s * 0.3, -s * 0.33)
  g.fill()
  g.fillRect(s * 0.16, -s * 0.66, s * 0.2, s * 0.66 + 3)
  g.beginPath()
  g.moveTo(s * 0.13, -s * 0.65)
  g.lineTo(s * 0.26, -s * 1.05)
  g.lineTo(s * 0.39, -s * 0.65)
  g.fill()
}

function tanks(g: G, n: number, s: number, col: string, side: string): void {
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * s * 0.86
    g.fillStyle = col
    g.fillRect(x - s * 0.38, -s, s * 0.76, s + 3)
    g.beginPath()
    g.ellipse(x, -s, s * 0.38, s * 0.1, 0, Math.PI, 0)
    g.fill()
    g.fillStyle = side
    g.fillRect(x + s * 0.1, -s, s * 0.28, s + 3)
  }
  g.fillStyle = col
  g.fillRect(-n * s * 0.43, -s * 1.12, n * s * 0.86, s * 0.05)
}

/** A refinery or gas plant: fractionating columns, a ball tank, pipe racks, and a flare (its flame is the renderer's). */
function refinery(L: Layer, g: G, s: number, col: string, side: string, q: Rng, lit: boolean, flames: Spot[]): void {
  g.fillStyle = col
  g.fillRect(-s * 1.5, -s * 0.16, s * 3, s * 0.16 + 3)
  for (let k = 0; k < 7; k++) {
    const x = (k - 3) * s * 0.4 + q.range(-0.08, 0.08) * s
    const h = s * q.range(0.45, 1)
    const w = s * q.range(0.07, 0.13)
    g.fillStyle = col
    g.fillRect(x - w / 2, -h, w, h)
    g.beginPath()
    g.ellipse(x, -h, w / 2, w * 0.5, 0, Math.PI, 0)
    g.fill()
    g.fillStyle = side
    g.fillRect(x + w * 0.12, -h, w * 0.38, h)
    g.fillStyle = col
    for (let y = h * 0.3; y < h; y += s * 0.16) g.fillRect(x - w * 0.8, -y, w * 1.6, 1)
    if (lit) for (let y = h * 0.2; y < h; y += s * 0.13) lamp(L, x - 0.8, -y - 2, 1.6, 1.6, q.next() < 0.7 ? 1 : 0)
  }
  g.fillStyle = col
  g.beginPath()
  g.arc(-s * 1.2, -s * 0.36, s * 0.2, 0, TAU)
  g.arc(-s * 0.84, -s * 0.34, s * 0.17, 0, TAU)
  g.fill()
  g.fillRect(s * 1.2, -s * 0.34, s * 0.9, s * 0.03)
  for (let k = 0; k < 5; k++) g.fillRect(s * 1.2 + k * s * 0.22, -s * 0.34, s * 0.025, s * 0.34)
  // The flare stack, apart from the rest.
  const fx = s * 2.3
  g.fillRect(fx - 0.8, -s * 1.25, 1.6, s * 1.25 + 3)
  // The flame's picture has its foot a quarter of the way up: the card is hung so that sits on the stack's tip.
  spot(flames, L, fx, -s * 1.46, s * 0.2)
}

/** A freight train: engines and a string of hoppers. */
function train(g: G, cars: number, s: number, col: string, side: string): void {
  const len = s * 2.6
  for (let k = 0; k < cars; k++) {
    const x = (k - cars / 2) * (len + s * 0.3)
    g.fillStyle = k < 2 ? side : col
    if (k < 2) {
      g.fillRect(x, -s * 1.05, len, s * 0.9)
      g.fillRect(x + len * 0.72, -s * 1.3, len * 0.22, s * 0.3)
    } else {
      g.beginPath()
      g.moveTo(x, -s)
      g.lineTo(x + len, -s)
      g.lineTo(x + len * 0.9, -s * 0.18)
      g.lineTo(x + len * 0.1, -s * 0.18)
      g.closePath()
      g.fill()
    }
    g.fillStyle = side
    g.fillRect(x + len * 0.06, -s * 0.2, len * 0.24, s * 0.2)
    g.fillRect(x + len * 0.7, -s * 0.2, len * 0.24, s * 0.2)
  }
}

function cattle(g: G, n: number, s: number, col: string, q: Rng): void {
  g.fillStyle = col
  for (let k = 0; k < n; k++) {
    const x = (k - n / 2) * s * q.range(1.8, 3.2)
    const f = q.next() < 0.5 ? 1 : -1
    g.beginPath()
    g.ellipse(x, -s * 0.62, s * 0.62, s * 0.34, 0, 0, TAU)
    g.ellipse(x + f * s * 0.7, -s * 0.52, s * 0.24, s * 0.2, 0, 0, TAU)
    g.fill()
    g.fillRect(x - s * 0.46, -s * 0.5, s * 0.14, s * 0.5 + 2)
    g.fillRect(x + s * 0.32, -s * 0.5, s * 0.14, s * 0.5 + 2)
  }
}

/** A guyed radio mast with red lamps up it. */
function mast(L: Layer, g: G, s: number, col: string, beacons: Spot[]): void {
  g.strokeStyle = col
  g.lineWidth = 1.1
  g.beginPath()
  g.moveTo(0, 3)
  g.lineTo(0, -s)
  g.stroke()
  g.lineWidth = 0.5
  g.beginPath()
  for (const k of [-1, 1]) {
    g.moveTo(0, -s * 0.95)
    g.lineTo(k * s * 0.42, 3)
    g.moveTo(0, -s * 0.55)
    g.lineTo(k * s * 0.26, 3)
  }
  g.stroke()
  spot(beacons, L, 0, -s, 2.4)
  spot(beacons, L, 0, -s * 0.55, 2)
}

function streetLamp(L: Layer, g: G, s: number, col: string): void {
  g.strokeStyle = col
  g.lineWidth = 1
  g.beginPath()
  g.moveTo(0, 3)
  g.lineTo(0, -s)
  g.lineTo(s * 0.3, -s)
  g.stroke()
  lamp(L, s * 0.3 - 1.4, -s, 2.8, 2.6, 5)
}

/** Rocks and scrub too small to be anything: a lumpy edge along a crest. */
function scrub(L: Layer, h: Float32Array, r: Rng, n: number, col: string, size: number): void {
  const g = L.g
  g.fillStyle = col
  g.beginPath()
  for (let i = 0; i < n; i++) {
    const x = r.next() * L.W
    const s = size * r.range(0.5, 1.4)
    const y = BAND_Y0 - hAt(h, x) + 1
    for (let k = -1; k <= 1; k++) {
      g.moveTo(x + k * L.W + s, y)
      g.ellipse(x + k * L.W, y, s, s * r.range(0.45, 0.8), 0, 0, TAU)
    }
  }
  g.fill()
}

/** Paint what comes next BEHIND what is already on a band (so the last thing drawn is the farthest). */
function behind(L: Layer, fn: () => void): void {
  L.g.globalCompositeOperation = 'destination-over'
  fn()
  L.g.globalCompositeOperation = 'source-over'
}

/**
 * A far thunderstorm: a tower under a spreading anvil, rain trailing from its dark base.
 * Painted nearest part first: call it inside `behind`.
 */
function storm(L: Layer, x: number, r: Rng, look: CloudLook): void {
  const g = L.g
  const base = BAND_Y0 - 4.6 * DEG
  const dark: CloudLook = { lit: mix(look.lit, look.haze, 0.2), body: mix(look.body, look.shade, 0.4), shade: mix(look.shade, [48, 54, 84], 0.6), haze: look.haze }
  cumulus(g, L.W, x - 12 * DEG, base + 0.6 * DEG, 13 * DEG, 5.4 * DEG, r, dark, { tower: 0.3, haze: 0.24, under: 0.62, soft: 0.14 })
  cumulus(g, L.W, x, base, 22 * DEG, 10.4 * DEG, r, dark, { tower: 0.6, haze: 0.14, under: 0.72, soft: 0.14 })
  streak(g, L.W, x + 3 * DEG, BAND_Y0 - 15 * DEG, 44 * DEG, 2.7 * DEG, r, { lit: dark.body, body: look.lit, shade: look.lit, haze: look.haze }, 1, 0.14)
  const seed = r.int(0x7fffffff)
  g.lineCap = 'butt'
  for (let k = -1; k <= 1; k++) {
    const q = makeRng(seed)
    for (let i = 0; i < 80; i++) {
      const sx = x + k * L.W + q.range(-8.5, 7) * DEG
      const a = q.range(0.12, 0.36)
      const sg = g.createLinearGradient(0, base, 0, BAND_Y0)
      sg.addColorStop(0, css(dark.shade, a))
      sg.addColorStop(0.75, css(mix(dark.shade, look.haze, 0.5), a * 0.7))
      sg.addColorStop(1, css(look.haze, 0))
      g.strokeStyle = sg
      g.lineWidth = q.range(3, 9)
      g.beginPath()
      g.moveTo(sx, base - 4)
      g.lineTo(sx - 2.2 * DEG, BAND_Y0)
      g.stroke()
    }
  }
}

/** Clouds low and a long way off, standing on the horizon itself. */
function bank(L: Layer, r: Rng, look: CloudLook, n: number, haze: number, tall: number): void {
  for (let i = 0; i < n; i++) {
    const big = r.next() < tall
    const w = r.range(7, 15) * DEG
    const h = r.range(2, 4) * DEG * (big ? 2.2 : 1)
    cumulus(L.g, L.W, ((i + r.range(0.1, 0.9)) / n) * L.W, BAND_Y0 - r.range(0.6, 2.4) * DEG, big ? w * 0.85 : w, h, r, look, { tower: big ? 1 : 0.2, haze, under: 0.5, soft: 0.14 })
  }
}

/** The lowest ground within `span` of x, for things that belong on the flat and not on a hilltop. */
function lowSpot(h: Float32Array, x: number, span: number): number {
  let best = x
  let low = Infinity
  for (let dx = -span; dx <= span; dx += 6) {
    const v = hAt(h, x + dx) + Math.abs(dx) * 0.004
    if (v < low) {
      low = v
      best = x + dx
    }
  }
  return best
}

export function paintHorizon(theme: Theme, seed: number, sunAz: number): Horizon {
  const far = newLayer(0, BAND_W, 2048)
  const mid = newLayer(1, BAND_W, BAND_W)
  const near = newLayer(2, BAND_W / 2, BAND_W / 2)
  const r = makeRng(seed * 77 + 5)
  const spec = theme.sky
  const fog = rgb(theme.fog)
  const low = rgb(theme.skyLow)
  const cFar = rgb(theme.far)
  const cNear = rgb(theme.near)
  const sunX = wrap(1 - sunAz / TAU, 1) * BAND_W
  /** A place on the middle or far band, so many degrees round from the sun (to its right as you face it). */
  const round = (bearing: number) => wrap(sunX + bearing * DEG, BAND_W)
  const look: CloudLook = { lit: rgb(spec.cloudLit), body: rgb(spec.cloudBody), shade: rgb(spec.cloudShade), haze: mix(low, fog, 0.5) }
  const duskBars: CloudLook = { ...look, lit: look.shade, shade: look.body }
  const out: Horizon = { far: far.c, mid: mid.c, near: near.c, beacons: [], flames: [], rotors: [], flash: null, roost: null }

  /** n things spread along a band's ground, each with its own dice (the same on both sides of the seam). */
  const each = (L: Layer, h: Float32Array, n: number, half: number, fn: (g: G, q: Rng) => void, from = 0, to = 1) => {
    for (let i = 0; i < n; i++) {
      const x = wrap(from + ((i + r.range(0.08, 0.92)) / n) * (to - from), 1) * L.W
      const sd = r.int(0x7fffffff)
      put(L, x, BAND_Y0 - hAt(h, x) + 1.5, half, (g) => fn(g, makeRng(sd)))
    }
  }
  /** One thing at one place. */
  const at = (L: Layer, h: Float32Array, x: number, half: number, fn: (g: G, q: Rng) => void) => {
    const sd = r.int(0x7fffffff)
    put(L, wrap(x, L.W), BAND_Y0 - hAt(h, wrap(x, L.W)) + 1.5, half, (g) => fn(g, makeRng(sd)))
  }
  /** A cluster of buildings: a town's middle seen from miles off, tallest at its heart. */
  const town = (L: Layer, h: Float32Array, x: number, n: number, spread: number, hRange: [number, number], col: RGB, lit: number, day: boolean) => {
    for (let i = 0; i < n; i++) {
      const dx = (r.next() + r.next() - 1) * spread * U
      const k = 1 - Math.abs(dx) / (spread * U)
      const bh = lerp(hRange[0], hRange[1], k * k * r.range(0.5, 1)) * U
      const bw = r.range(0.7, 1.5) * U
      const tone = mix(col, r.next() < 0.5 ? fog : cNear, r.range(0, 0.25))
      at(L, h, x + dx, bw, (g, q) => {
        block(L, g, bw, bh, css(tone), day ? css(mix(tone, cNear, 0.35)) : null, q, lit)
        if (q.next() < 0.4) g.fillRect(-bw * 0.2, -bh - bw * 0.3, bw * 0.4, bw * 0.3)
        if (q.next() < 0.25) g.fillRect(-0.5, -bh - bw * 0.9, 1, bw * 0.9)
      })
    }
  }

  switch (spec.scene) {
    // Lubbock. Dead flat: the Caprock's edge a long low line, thunderheads behind it, elevators
    // and water towers standing up like ships, windbreaks and pivots close in.
    case 'plains': {
      const fm = tables(BAND_W, r, 3, [36, 70], [1.05, 1.5], 0.3, 1.8, 0.14)
      paintTables(far, fm, mix(cFar, [214, 204, 200], 0.6), mix(cFar, [150, 140, 150], 0.5), cNear, sunX, r)
      hazeOver(far, fog, 2.6, 0.24)
      behind(far, () => bank(far, r, look, 15, 0.4, 0.34))

      const mh = hills(BAND_W, r, 0.2, 0.22, [3, 7, 13, 29])
      land(mid, mh, css(mix(cFar, cNear, 0.55)))
      // Pale things against a pale sky vanish: everything out here is a shade darker than the dust.
      const pale = css(mix(cFar, cNear, 0.2))
      const shade = css(mix(cNear, [96, 80, 52], 0.5))
      const dim = css(mix(cNear, [96, 80, 52], 0.3))
      town(mid, mh, round(118), 16, 7, [0.6, 2.6], mix(cFar, cNear, 0.55), 0, true)
      each(mid, mh, 9, 60, (g, q) => elevator(g, q.range(1.3, 2.2) * U, pale, shade, 3 + q.int(4)))
      each(mid, mh, 7, 20, (g, q) => waterTower(g, q.range(1.3, 1.9) * U, q.next() < 0.5 ? pale : dim, q.next() < 0.5))
      each(mid, mh, 10, 20, (g, q) => windmill(g, q.range(0.9, 1.3) * U, dim))
      each(mid, mh, 34, 20, (g, q) => turbine(g, q.range(1, 1.7) * U, pale, q.next() * TAU), 0.55, 0.92)
      each(mid, mh, 8, 120, (g, q) => poles(g, 7, q.range(1.8, 2.4) * U, 0.6 * U, dim))
      each(mid, mh, 12, 30, (g, q) => {
        // A gin or a barn: one long low shed with a bright tin roof.
        const w = q.range(1.4, 2.6) * U
        g.fillStyle = shade
        g.fillRect(-w / 2, -0.42 * U, w, 0.42 * U + 3)
        g.fillStyle = pale
        g.fillRect(-w / 2, -0.54 * U, w, 0.15 * U)
      })
      hazeOver(mid, fog, 3, 0.12)

      const nh = hills(near.W, r, 0.3, 0.3, [2, 5, 11, 23])
      const dark = mix(cNear, [70, 62, 34], 0.45)
      const leaf = css(mix(dark, [50, 66, 32], 0.65))
      const leafLit = css(mix(dark, [156, 160, 84], 0.6))
      land(near, nh, css(mix(cNear, dark, 0.35)))
      rim(near, nh, mix(cNear, WHITE, 0.4), 0.5, 1.2)
      each(near, nh, 9, 90, (g, q) => {
        // A farmstead in its windbreak.
        for (let k = 0; k < 6; k++) {
          g.save()
          g.translate((k - 2.5) * 0.9 * U + q.range(-4, 4), 0)
          tree(g, q.range(0.9, 1.6) * U, leaf, leafLit, q)
          g.restore()
        }
        if (q.next() < 0.6) {
          g.translate(q.range(-2, 2) * U, 0)
          barn(g, 0.8 * U, css(mix(dark, [120, 50, 40], 0.5)), css(mix(dark, WHITE, 0.45)))
        }
      })
      each(near, nh, 4, 80, (g, q) => pivot(g, 5 + q.int(3), 1.8 * U, 0.36 * U, css(mix(dark, WHITE, 0.45))))
      each(near, nh, 3, 120, (g) => poles(g, 6, 3.4 * U, 1.1 * U, css(dark)))
      each(near, nh, 7, 30, (g, q) => {
        // Cotton modules: long white loaves at the edge of a field.
        for (let k = 0; k < 2 + q.int(4); k++) {
          g.fillStyle = '#f3efe2'
          g.fillRect(k * 1.1 * U, -0.3 * U, 0.95 * U, 0.3 * U + 2)
          g.fillStyle = css(mix(cNear, WHITE, 0.35))
          g.fillRect(k * 1.1 * U + 0.6 * U, -0.3 * U, 0.35 * U, 0.3 * U + 2)
        }
      })
      scrub(near, nh, r, 160, css(mix(cNear, dark, 0.6)), 3)
      hazeOver(near, fog, 1.15, 0)
      break
    }

    // Midland. Everything a black cut-out against the sundown: the Tall City's towers lit from
    // inside, a gas plant with its flare, drilling rigs, and pumpjacks without number.
    case 'oilpatch': {
      const fm = tables(BAND_W, r, 6, [20, 50], [0.45, 0.75], 0.4, 1.2, 0.2)
      each(far, fm.top, 60, 12, (g, q) => pumpjack(g, q.range(0.34, 0.56) * U, css(mix(cFar, cNear, 0.3)), q.range(-0.3, 0.3), q.next() < 0.5))
      land(far, fm.top, css(mix(cFar, low, 0.38)))
      land(far, fm.skirt, css(mix(cFar, low, 0.26)))
      hazeOver(far, fog, 2, 0.26)
      behind(far, () => {
        for (let i = 0; i < 12; i++) streak(far.g, BAND_W, ((i + r.next()) / 12) * BAND_W, BAND_Y0 - r.range(2.4, 10) * DEG, r.range(18, 46) * DEG, r.range(0.5, 1.2) * DEG, r, look, 1, 0.16)
      })

      const mh = hills(BAND_W, r, 0.24, 0.26, [3, 8, 15, 31])
      const sil = mix(cFar, cNear, 0.62)
      const silC = css(sil)
      land(mid, mh, silC)
      const city = round(40)
      town(mid, mh, city, 26, 6.5, [0.8, 4.6], sil, 0.5, false)
      at(mid, mh, city - 1.2 * U, 20, (g) => mast(mid, g, 5.6 * U, silC, out.beacons))
      at(mid, mh, city + 3.4 * U, 20, (g) => mast(mid, g, 4.2 * U, silC, out.beacons))
      at(mid, mh, round(-64), 160, (g, q) => refinery(mid, g, 2.1 * U, silC, silC, q, true, out.flames))
      at(mid, mh, round(128), 130, (g, q) => refinery(mid, g, 1.6 * U, silC, silC, q, true, out.flames))
      each(mid, mh, 11, 30, (g, q) => derrick(mid, g, q.range(1.7, 2.7) * U, silC, true))
      each(mid, mh, 5, 30, (g, q) => mast(mid, g, q.range(2.6, 4) * U, silC, out.beacons))
      each(mid, mh, 14, 40, (g, q) => tanks(g, 2 + q.int(4), q.range(0.4, 0.6) * U, silC, silC))
      each(mid, mh, 46, 16, (g, q) => pumpjack(g, q.range(0.6, 0.95) * U, silC, q.range(-0.32, 0.32), q.next() < 0.5))
      each(mid, mh, 9, 130, (g, q) => poles(g, 8, q.range(1.8, 2.4) * U, 0.65 * U, silC))
      hazeOver(mid, fog, 2.6, 0.08)
      lampsOn(mid)

      const nh = hills(near.W, r, 0.3, 0.34, [2, 5, 9, 21])
      const blackC = css(mix(cNear, [20, 10, 28], 0.45))
      land(near, nh, blackC)
      each(near, nh, 15, 40, (g, q) => pumpjack(g, q.range(1.05, 1.9) * U, blackC, q.range(-0.34, 0.34), q.next() < 0.5))
      each(near, nh, 34, 20, (g, q) => mesquite(g, q.range(0.55, 1) * U, blackC, q))
      each(near, nh, 3, 30, (g, q) => tanks(g, 3, q.range(0.6, 0.8) * U, blackC, blackC))
      each(near, nh, 2, 150, (g) => poles(g, 6, 3.6 * U, 1.25 * U, blackC))
      scrub(near, nh, r, 200, blackC, 3)
      hazeOver(near, fog, 1.15, 0)
      break
    }

    // Hobbs. The Llano's edge: blue ranges far off in New Mexico, the Caprock's banded scarp
    // and its outlying mesas, dunes, and yucca standing along the near rise.
    case 'desert': {
      const fh = hills(BAND_W, r, 0.12, 4.2, [5, 9, 17, 31, 53], 0.75)
      sector(fh, BAND_W, round(-150), 100 * DEG, 0.08)
      const fh2 = hills(BAND_W, r, 0.12, 2.6, [7, 12, 21, 37], 0.7)
      sector(fh2, BAND_W, round(46), 70 * DEG, 0.08)
      for (let i = 0; i < fh.length; i++) fh[i] = Math.max(fh[i], fh2[i])
      const blue = mix(low, [104, 132, 196], 0.72)
      land(far, fh, css(blue))
      facets(far, fh, [84, 100, 168], WHITE, 0.34, sunX)
      const spur = new Float32Array(fh.length)
      const wob = wander(BAND_W, r, [23, 41, 67], 0.6)
      for (let i = 0; i < fh.length; i++) spur[i] = fh[i] * (0.42 + 0.3 * wob[i])
      land(far, spur, css(mix(blue, [84, 100, 168], 0.3)))
      facets(far, spur, [70, 84, 150], WHITE, 0.3, sunX)
      hazeOver(far, fog, 4.4, 0.16)
      behind(far, () => bank(far, r, look, 6, 0.5, 0))

      const mm = tables(BAND_W, r, 9, [12, 44], [1.5, 2.8], 0.36, 1.1, 0.22)
      paintTables(mid, mm, mix(cFar, WHITE, 0.25), mix(cFar, cNear, 0.85), mix(cNear, [100, 46, 60], 0.5), sunX, r)
      // Dunes in front of it, paler than anything.
      const dune = hills(BAND_W, r, 0.2, 0.75, [9, 14, 23], 0.35)
      land(mid, dune, css(mix(rgb(theme.ground), WHITE, 0.38)))
      facets(mid, dune, cNear, WHITE, 0.5, sunX)
      const iron = css(mix(cNear, [60, 40, 40], 0.45))
      each(mid, dune, 6, 20, (g, q) => windmill(g, q.range(0.9, 1.3) * U, iron))
      each(mid, dune, 16, 16, (g, q) => pumpjack(g, q.range(0.55, 0.8) * U, iron, q.range(-0.3, 0.3), q.next() < 0.5))
      hazeOver(mid, fog, 3.2, 0.1)

      const nh = hills(near.W, r, 0.34, 0.4, [2, 5, 11, 19])
      const dark = mix(cNear, [70, 44, 34], 0.45)
      const plant = css(mix(dark, [70, 84, 48], 0.6))
      land(near, nh, css(mix(cNear, dark, 0.3)))
      rim(near, nh, mix(cNear, WHITE, 0.5), 0.6, 1.2)
      scrub(near, nh, r, 220, css(mix(cNear, dark, 0.7)), 3)
      each(near, nh, 22, 20, (g, q) => yucca(g, q.range(1.1, 2.2) * U, plant, q, '#f4ecd0', q.range(0.35, 0.55)))
      each(near, nh, 16, 14, (g, q) => yucca(g, q.range(0.8, 1.2) * U, plant, q, plant, 0))
      each(near, nh, 26, 14, (g, q) => pear(g, q.range(0.4, 0.65) * U, plant, q))
      each(near, nh, 14, 16, (g, q) => mesquite(g, q.range(0.6, 0.95) * U, plant, q))
      each(near, nh, 7, 14, (g, q) => ocotillo(g, q.range(1.2, 1.8) * U, plant, q))
      hazeOver(near, fog, 1.15, 0)
      break
    }

    // Waco. Green all the way out: blue hills, wooded ridges with the town's few tall things
    // above the trees, and live oak and pecan along the river.
    case 'river': {
      const fh = hills(BAND_W, r, 1.3, 2.4, [4, 7, 13, 23])
      const hillBlue = mix(cFar, [140, 184, 214], 0.62)
      land(far, fh, css(hillBlue))
      facets(far, fh, [70, 116, 130], WHITE, 0.22, sunX)
      const fh2 = hills(BAND_W, r, 0.8, 1.5, [6, 11, 19, 33])
      land(far, fh2, css(mix(hillBlue, cFar, 0.5)))
      facets(far, fh2, [60, 110, 110], WHITE, 0.22, sunX)
      hazeOver(far, fog, 4.6, 0.2)
      behind(far, () => bank(far, r, look, 16, 0.4, 0.2))

      const mh = hills(BAND_W, r, 0.7, 1.5, [5, 9, 17, 31])
      const wood = mix(cFar, cNear, 0.45)
      const stone = css(mix(fog, WHITE, 0.75))
      const stoneDark = css(mix(wood, fog, 0.55))
      // What stands above the trees goes in first, so the trees hide its feet.
      const heart = round(96)
      at(mid, mh, heart, 20, (g, q) => {
        // The one tall tower every Waco skyline has.
        block(mid, g, 1 * U, 4.2 * U, stone, stoneDark, q)
        g.fillStyle = stoneDark
        g.fillRect(-0.28 * U, -4.8 * U, 0.56 * U, 0.6 * U)
        g.fillRect(-0.6, -5.6 * U, 1.2, 0.9 * U)
      })
      town(mid, mh, heart + 3 * U, 12, 6, [0.8, 2.4], mix(fog, WHITE, 0.6), 0, true)
      each(mid, mh, 7, 20, (g, q) => waterTower(g, q.range(1.5, 2.2) * U, stone, q.next() < 0.6))
      each(mid, mh, 9, 20, (g, q) => steeple(g, q.range(1.2, 1.7) * U, stone))
      at(mid, mh, round(-52), 30, (g) => {
        // The two old silos.
        for (const k of [-0.5, 0.5]) {
          g.fillStyle = k < 0 ? '#cdbda4' : '#c2b199'
          g.fillRect(k * U - 0.4 * U, -2.8 * U, 0.8 * U, 2.8 * U)
          g.beginPath()
          g.ellipse(k * U, -2.8 * U, 0.4 * U, 0.2 * U, 0, Math.PI, 0)
          g.fill()
          g.fillStyle = '#9a8a76'
          g.fillRect(k * U + 0.1 * U, -2.8 * U, 0.3 * U, 2.8 * U)
        }
      })
      land(mid, mh, css(wood))
      // The ridge is woods: a crown at every step along its crest.
      const crown = css(wood)
      const crownLit = css(mix(wood, [190, 222, 150], 0.4))
      for (let pass = 0; pass < 2; pass++) {
        const q = makeRng(seed + 9)
        mid.g.fillStyle = pass ? crownLit : crown
        mid.g.beginPath()
        for (let x = 0; x < BAND_W; x += q.range(3, 7)) {
          const rad = q.range(2.5, 5.5)
          const y = BAND_Y0 - hAt(mh, x) + q.range(-1, 2)
          mid.g.moveTo(x + rad, y)
          if (pass) mid.g.ellipse(x - rad * 0.2, y - rad * 0.3, rad * 0.7, rad * 0.5, 0, 0, TAU)
          else mid.g.ellipse(x, y, rad * 1.15, rad, 0, 0, TAU)
        }
        mid.g.fill()
      }
      facets(mid, mh, [30, 70, 60], WHITE, 0.3, sunX)
      hazeOver(mid, fog, 3.6, 0.14)

      const nh = hills(near.W, r, 0.3, 0.4, [2, 5, 9, 17])
      const dark = mix(cNear, [20, 56, 40], 0.55)
      const leaf = css(dark)
      const leafLit = css(mix(cNear, [156, 200, 96], 0.5))
      land(near, nh, css(mix(cNear, dark, 0.5)))
      each(near, nh, 7, 30, (g, q) => tree(g, q.range(1.9, 2.5) * U, leaf, leafLit, q, 1.25))
      each(near, nh, 30, 30, (g, q) => tree(g, q.range(1, 1.7) * U, leaf, leafLit, q))
      scrub(near, nh, r, 240, leaf, 4)
      scrub(near, nh, r, 90, leafLit, 2.2)
      hazeOver(near, fog, 1.15, 0)
      break
    }

    // Carlsbad. The Guadalupes: a long reef climbing to its last peak and stopping dead in a
    // cliff. Ribbed foothills in front, and the desert's own thin plants along the near rise.
    case 'cavern': {
      const fh = hills(BAND_W, r, 1, 1.7, [4, 7, 12, 21, 37], 0.6)
      // The reef itself, toward where the sun went down: rising to the left, ending in the cliff.
      const reefLen = 104 * DEG
      const prow = round(-62)
      const jag = wander(BAND_W, r, [11, 17, 29, 43], 0.3)
      const nick = wander(BAND_W, r, [67, 109, 173], 0.6)
      for (let i = 0; i < fh.length; i++) {
        const dx = wrap(i * STEP - prow, BAND_W)
        if (dx < reefLen) {
          const t = 1 - dx / reefLen
          // The long back of it, the high peak a little way in, then the prow itself.
          const ridge = lerp(1.5, 3.9, Math.pow(t, 1.3)) + 0.9 * Math.exp(-(((t - 0.87) / 0.045) ** 2)) + 0.5 * Math.exp(-(((t - 0.98) / 0.02) ** 2)) + (jag[i] - 0.5) * 0.6 + (nick[i] - 0.5) * 0.16
          fh[i] = lerp(fh[i], ridge * U, smoothstep(0, 0.16, t))
        } else if (dx > BAND_W - 12 * U) {
          // Under the cliff the fallen rock runs out low.
          const t = (BAND_W - dx) / (12 * U)
          fh[i] = Math.max(fh[i] * smoothstep(0.2, 1, t), lerp(2.1, 0.7, Math.pow(t, 0.45)) * U)
        }
      }
      const reef = mix(cFar, low, 0.2)
      land(far, fh, css(reef))
      facets(far, fh, cNear, low, 0.2, sunX)
      // Its lower slopes, darker under the pale cliffs.
      const skirt = new Float32Array(fh.length)
      // Buttress after buttress: the slopes run up under the cliffs in a row of points.
      const wob = wander(BAND_W, r, [37, 61, 97], 1)
      const sway = wander(BAND_W, r, [7, 13], 0)
      for (let i = 0; i < fh.length; i++) skirt[i] = fh[i] * (0.42 + 0.26 * wob[i] + 0.12 * sway[i])
      land(far, skirt, css(mix(reef, cNear, 0.5)))
      facets(far, skirt, cNear, low, 0.36, sunX)
      hazeOver(far, fog, 4.4, 0.1)
      behind(far, () => {
        for (let i = 0; i < 9; i++) streak(far.g, BAND_W, ((i + r.next()) / 9) * BAND_W, BAND_Y0 - r.range(3, 11) * DEG, r.range(16, 38) * DEG, r.range(0.5, 1.1) * DEG, r, duskBars, 1, 0.18)
      })

      const mh = hills(BAND_W, r, 0.7, 2.1, [5, 8, 13, 23, 41], 0.7)
      const deep = mix(cNear, [20, 10, 40], 0.5)
      land(mid, mh, css(mix(cFar, cNear, 0.35)))
      facets(mid, mh, deep, low, 0.42, sunX)
      const spur = hills(BAND_W, r, 0.4, 1.3, [7, 12, 19, 33], 0.6)
      land(mid, spur, css(mix(cFar, cNear, 0.62)))
      facets(mid, spur, deep, low, 0.34, sunX)
      hazeOver(mid, fog, 3.4, 0.08)

      const nh = hills(near.W, r, 0.45, 0.9, [2, 5, 9, 17, 29], 0.3)
      const blackC = css(mix(cNear, [18, 12, 40], 0.5))
      land(near, nh, blackC)
      rim(near, nh, mix(cNear, low, 0.4), 0.5, 1)
      scrub(near, nh, r, 240, blackC, 3.2)
      each(near, nh, 12, 16, (g, q) => ocotillo(g, q.range(1.2, 1.9) * U, blackC, q))
      each(near, nh, 16, 16, (g, q) => yucca(g, q.range(1, 1.8) * U, blackC, q, blackC, q.range(0.3, 0.5)))
      each(near, nh, 18, 14, (g, q) => yucca(g, q.range(0.9, 1.5) * U, blackC, q, blackC, 0))
      each(near, nh, 22, 14, (g, q) => pear(g, q.range(0.4, 0.65) * U, blackC, q))
      hazeOver(near, fog, 1.15, 0)
      // The cave's mouth, somewhere in the near rise: only the bats show where.
      const rx = wrap(sunX / 2 + 30 * DEG, near.W)
      out.roost = { layer: 2, x: rx, y: BAND_Y0 - hAt(nh, rx), r: 4 }
      break
    }

    // Big Spring. Where the Caprock breaks up: red mesas and buttes in ranks under pale cap
    // rock, one lone peak, turbines along the rims, a storm dragging rain across the far flats.
    case 'mesa': {
      const fm = tables(BAND_W, r, 8, [20, 50], [0.9, 1.6], 0.4, 1.1, 0.2)
      const sx = round(-112)
      // The breaks open out toward the storm: low country there, on every band, so its rain is
      // seen coming down and not just a grey cloud's head over a mesa.
      const gap = (i: number, floor: number) => {
        const d = Math.abs(wrap(i * STEP - sx + BAND_W / 2, BAND_W) - BAND_W / 2) / DEG
        return lerp(floor, 1, smoothstep(14, 30, d))
      }
      for (let i = 0; i < fm.top.length; i++) {
        fm.top[i] *= gap(i, 0.4)
        fm.skirt[i] *= gap(i, 0.4)
      }
      paintTables(far, fm, mix(cFar, WHITE, 0.36), mix(cFar, low, 0.3), cNear, sunX, r)
      hazeOver(far, fog, 3, 0.2)
      out.flash = { layer: 0, x: sx - 1.5 * DEG, y: BAND_Y0 - 8.4 * DEG, r: 7.5 * DEG }
      behind(far, () => {
        storm(far, sx, r, look)
        bank(far, r, look, 12, 0.4, 0.2)
      })

      const mm = tables(BAND_W, r, 13, [3, 30], [2.1, 3.9], 0.38, 1, 0.3)
      // One peak by itself, the kind every traveller steers by.
      const peak = round(72)
      for (let i = 0; i < mm.top.length; i++) {
        const off = (wrap(i * STEP - peak + BAND_W / 2, BAND_W) - BAND_W / 2) / U
        const d = Math.abs(off)
        // Hollow sides, one longer than the other, and a tilted knob of cap rock left on the point.
        const cone = 3.5 * Math.max(0, 1 - Math.max(0, d - 0.6) / (off < 0 ? 8 : 5.4)) ** 2.2
        const clear = smoothstep(4, 11, d)
        mm.skirt[i] = Math.max(mm.skirt[i] * clear, cone * U) * gap(i, 0.22)
        mm.top[i] = Math.max(mm.top[i] * clear, (cone + (d < 0.8 ? 0.62 + off * 0.12 : 0)) * U) * gap(i, 0.22)
      }
      // Turbines go in first: the rim hides their feet.
      each(mid, mm.top, 46, 20, (g, q) => {
        if (BAND_Y0 - mid.cy < 1.9 * U) return
        turbine(g, q.range(1, 1.5) * U, css(mix(fog, WHITE, 0.75)), q.next() * TAU)
      })
      const scree = mix(cFar, cNear, 0.9)
      paintTables(mid, mm, mix(cFar, WHITE, 0.22), scree, mix(cNear, [70, 26, 50], 0.5), sunX, r)
      beds(mid, mm.skirt, mix(cNear, [120, 40, 30], 0.5), 0.22, 0.5, 2.6, 0.34, r)
      at(mid, mm.top, lowSpot(mm.top, round(-34), 220), 130, (g, q) => refinery(mid, g, 1.5 * U, css(mix(fog, cNear, 0.6)), css(mix(fog, cNear, 0.85)), q, false, out.flames))
      hazeOver(mid, fog, 3.8, 0.1)

      const nh = hills(near.W, r, 0.45, 0.7, [2, 5, 9, 19], 0.2)
      const dark = mix(cNear, [70, 30, 26], 0.5)
      const leaf = css(mix(dark, [40, 62, 40], 0.78))
      const leafLit = css(mix(dark, [124, 146, 84], 0.62))
      land(near, nh, css(mix(cNear, dark, 0.4)))
      rim(near, nh, mix(cNear, WHITE, 0.4), 0.55, 1.2)
      scrub(near, nh, r, 200, css(mix(cNear, dark, 0.8)), 3.2)
      each(near, nh, 34, 16, (g, q) => cedar(g, q.range(0.7, 1.5) * U, leaf, leafLit))
      each(near, nh, 14, 16, (g, q) => mesquite(g, q.range(0.6, 1) * U, leaf, q))
      each(near, nh, 10, 14, (g, q) => yucca(g, q.range(1, 1.6) * U, leaf, q, '#f0e6c8', q.range(0.3, 0.5)))
      each(near, nh, 14, 14, (g, q) => pear(g, q.range(0.4, 0.6) * U, leaf, q))
      hazeOver(near, fog, 1.15, 0)
      break
    }

    // Sweetwater. Turbines to the edge of sight: specks on the far ridges, rows along the rims
    // of the flat-topped hills, and big ones turning on the near rise.
    case 'windfarm': {
      const fh = hills(BAND_W, r, 0.8, 1.5, [4, 7, 11, 19])
      const white = css(mix(fog, WHITE, 0.85))
      each(far, fh, 260, 10, (g, q) => turbine(g, q.range(0.45, 0.9) * U, white, q.next() * TAU))
      land(far, fh, css(mix(cFar, low, 0.4)))
      facets(far, fh, cNear, WHITE, 0.24, sunX)
      hazeOver(far, fog, 3, 0.22)
      behind(far, () => bank(far, r, look, 18, 0.4, 0.1))

      // Grass hills with a thin rim of pale limestone, not walls of it: a tall jointed cliff in
      // this green reads as a board fence along the skyline.
      const mm = tables(BAND_W, r, 10, [14, 44], [1.2, 2], 0.15, 1.4, 0.3)
      each(mid, mm.top, 90, 20, (g, q) => {
        const s = q.range(1.2, 2) * U
        turbine(g, s, '#f1f5f7', null)
        spot(out.rotors, mid, 0, -s, s * 0.44)
      })
      const grass = mix(cFar, cNear, 0.6)
      paintTables(mid, mm, mix(cFar, [232, 224, 200], 0.6), grass, mix(grass, [70, 84, 60], 0.5), sunX, r)
      each(mid, mm.top, 9, 120, (g, q) => poles(g, 7, q.range(1.8, 2.4) * U, 0.65 * U, css(mix(cNear, [50, 60, 50], 0.5))))
      hazeOver(mid, fog, 3.2, 0.12)

      const nh = hills(near.W, r, 0.4, 0.6, [2, 5, 9, 17])
      const dark = mix(cNear, [50, 62, 34], 0.5)
      const leaf = css(mix(dark, [40, 66, 38], 0.55))
      each(near, nh, 10, 40, (g, q) => {
        const s = q.range(3, 4.6) * U
        turbine(g, s, '#f6f8fa', null)
        spot(out.rotors, near, 0, -s, s * 0.44)
      })
      land(near, nh, css(mix(cNear, dark, 0.35)))
      rim(near, nh, mix(cNear, WHITE, 0.45), 0.6, 1.2)
      scrub(near, nh, r, 200, css(mix(cNear, dark, 0.75)), 3)
      each(near, nh, 30, 16, (g, q) => mesquite(g, q.range(0.7, 1.1) * U, leaf, q))
      each(near, nh, 6, 60, (g, q) => cattle(g, 3 + q.int(5), 0.3 * U, css(mix(dark, [40, 30, 24], 0.6)), q))
      each(near, nh, 3, 130, (g) => poles(g, 6, 3.5 * U, 1.1 * U, css(dark)))
      hazeOver(near, fog, 1.15, 0)
      break
    }

    // Dalhart. White to the edge of the world: elevators the only tall things, a freight
    // crawling along the horizon, bare shelter belts, everything half lost in blowing snow.
    case 'snow': {
      const fh = hills(BAND_W, r, 0.2, 0.3, [3, 7, 11])
      const grey = mix(cFar, cNear, 0.4)
      each(far, fh, 14, 40, (g, q) => elevator(g, q.range(0.9, 1.5) * U, css(grey), css(mix(grey, cNear, 0.5)), 3 + q.int(5)))
      land(far, fh, css(mix(cFar, WHITE, 0.3)))
      hazeOver(far, fog, 2.2, 0.45)

      const mh = hills(BAND_W, r, 0.22, 0.26, [3, 7, 13, 29])
      const wall = mix(cNear, [150, 160, 178], 0.4)
      const wallC = css(wall)
      const shade = css(mix(wall, [70, 84, 110], 0.55))
      const dim = css(mix(wall, [70, 84, 110], 0.8))
      each(mid, mh, 9, 60, (g, q) => elevator(g, q.range(1.8, 2.9) * U, wallC, shade, 4 + q.int(5)))
      each(mid, mh, 6, 20, (g, q) => waterTower(g, q.range(1.5, 2) * U, shade, q.next() < 0.5))
      at(mid, mh, round(60), 700, (g) => train(g, 44, 0.24 * U, dim, shade))
      each(mid, mh, 10, 90, (g, q) => {
        // A shelter belt with a farm in its lee.
        for (let k = 0; k < 7; k++) {
          g.save()
          g.translate((k - 3) * 0.8 * U + q.range(-3, 3), 0)
          bareTree(g, q.range(0.9, 1.5) * U, dim, q)
          g.restore()
        }
        if (q.next() < 0.7) {
          g.translate(q.range(-3, 3) * U, 0)
          barn(g, 0.75 * U, shade, '#f4f7fb')
        }
      })
      each(mid, mh, 6, 20, (g, q) => windmill(g, q.range(0.9, 1.3) * U, dim))
      each(mid, mh, 7, 130, (g, q) => poles(g, 8, q.range(1.8, 2.4) * U, 0.65 * U, dim))
      each(mid, mh, 6, 60, (g, q) => cattle(g, 8 + q.int(10), 0.15 * U, dim, q))
      land(mid, mh, css(mix(cFar, WHITE, 0.55)))
      hazeOver(mid, fog, 3.4, 0.2)

      const nh = hills(near.W, r, 0.3, 0.32, [2, 5, 9, 17])
      const bark = css(mix(cNear, [64, 72, 92], 0.7))
      each(near, nh, 16, 30, (g, q) => bareTree(g, q.range(1.4, 2.6) * U, bark, q))
      each(near, nh, 3, 130, (g) => poles(g, 6, 3.5 * U, 1.2 * U, bark))
      each(near, nh, 3, 40, (g) => barn(g, 1 * U, css(mix(cNear, [124, 56, 56], 0.5)), '#f6f8fc'))
      const ng = near.g.createLinearGradient(0, BAND_Y0 - 0.7 * U, 0, BAND_Y0)
      ng.addColorStop(0, '#f8fafd')
      ng.addColorStop(1, css(mix(cFar, WHITE, 0.4)))
      land(near, nh, ng)
      each(near, nh, 60, 6, (g, q) => {
        // Fence posts, each with its cap of snow.
        const s = q.range(0.3, 0.42) * U
        g.fillStyle = bark
        g.fillRect(-0.7, -s, 1.4, s + 2)
        g.fillStyle = '#ffffff'
        g.fillRect(-1.1, -s - 1, 2.2, 1.2)
      })
      each(near, nh, 10, 20, (g, q) => {
        // Round bales under snow.
        for (let k = 0; k < 2 + q.int(3); k++) {
          g.fillStyle = css(mix(cNear, [150, 130, 90], 0.5))
          g.beginPath()
          g.arc(k * 0.62 * U, -0.24 * U, 0.27 * U, 0, TAU)
          g.fill()
          g.fillStyle = '#fbfcfe'
          g.beginPath()
          g.arc(k * 0.62 * U, -0.24 * U, 0.28 * U, Math.PI * 1.1, Math.PI * 1.9)
          g.fill()
        }
      })
      hazeOver(near, fog, 1.15, 0.06)
      break
    }

    // The arenas. A West Texas town after sundown: windows and street lamps, a water tower, an
    // elevator, masts and a wind farm on the skyline all blinking red together.
    case 'lot': {
      const fm = tables(BAND_W, r, 8, [14, 40], [1, 1.9], 0.38, 1.1, 0.3)
      land(far, fm.top, css(mix(cFar, low, 0.34)))
      land(far, fm.skirt, css(mix(cFar, low, 0.2)))
      facets(far, fm.skirt, cNear, low, 0.3, sunX)
      hazeOver(far, fog, 3, 0.18)
      behind(far, () => {
        for (let i = 0; i < 9; i++) streak(far.g, BAND_W, ((i + r.next()) / 9) * BAND_W, BAND_Y0 - r.range(3, 11) * DEG, r.range(16, 38) * DEG, r.range(0.5, 1.1) * DEG, r, duskBars, 1, 0.18)
      })

      const mh = hills(BAND_W, r, 0.3, 0.4, [3, 7, 13, 29])
      const sil = mix(cFar, cNear, 0.6)
      const silC = css(sil)
      each(mid, mh, 34, 20, (g, q) => {
        const s = q.range(1.2, 2) * U
        turbine(g, s, silC, q.next() * TAU)
        spot(out.beacons, mid, 0, -s - 1, 1.8)
      }, 0.05, 0.5)
      land(mid, mh, silC)
      town(mid, mh, round(60), 26, 12, [0.6, 2.6], sil, 0.42, false)
      town(mid, mh, round(-120), 18, 9, [0.6, 1.9], sil, 0.4, false)
      each(mid, mh, 46, 16, (g, q) => block(mid, g, q.range(0.8, 2) * U, q.range(0.4, 1) * U, silC, null, q, 0.35))
      each(mid, mh, 4, 30, (g, q) => elevator(g, q.range(1.5, 2.2) * U, silC, silC, 3 + q.int(4)))
      each(mid, mh, 5, 20, (g, q) => {
        const s = q.range(1.7, 2.4) * U
        waterTower(g, s, silC, q.next() < 0.5)
        spot(out.beacons, mid, 0, -s - 1, 1.8)
      })
      each(mid, mh, 7, 20, (g, q) => steeple(g, q.range(1.2, 1.7) * U, silC))
      each(mid, mh, 5, 30, (g, q) => mast(mid, g, q.range(2.6, 4) * U, silC, out.beacons))
      each(mid, mh, 90, 6, () => lamp(mid, -1, -0.3 * U, 2, 1.8, 5))
      hazeOver(mid, fog, 2.8, 0.08)
      lampsOn(mid)

      const nh = hills(near.W, r, 0.3, 0.3, [2, 5, 9, 17])
      const black = mix(cNear, [16, 14, 40], 0.5)
      const blackC = css(black)
      const roof = css(mix(black, cNear, 0.5))
      land(near, nh, blackC)
      each(near, nh, 3, 150, (g) => poles(g, 6, 3.6 * U, 1.25 * U, blackC))
      each(near, nh, 20, 30, (g, q) => house(near, g, q.range(0.75, 1.05) * U, blackC, roof, true, q))
      each(near, nh, 8, 40, (g, q) => {
        // A row of shops, a strip of sign light along the front of each.
        const w = q.range(1.8, 3.2) * U
        const h = q.range(0.55, 0.8) * U
        g.fillStyle = blackC
        g.fillRect(-w / 2, -h, w, h + 3)
        lamp(near, -w * 0.4, -h * 0.9, w * 0.8, 1.6, 3 + q.int(3))
        for (let k = 0; k < 4; k++) if (q.next() < 0.75) lamp(near, -w * 0.4 + k * w * 0.22, -h * 0.5, w * 0.14, h * 0.3, 0)
      })
      each(near, nh, 22, 20, (g, q) => tree(g, q.range(0.9, 1.7) * U, blackC, roof, q))
      each(near, nh, 14, 10, (g, q) => streetLamp(near, g, q.range(0.8, 1.1) * U, blackC))
      hazeOver(near, fog, 1.15, 0)
      lampsOn(near)
      break
    }
  }
  return out
}
