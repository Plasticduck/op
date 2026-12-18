// A battle arena as you see it: the floor (one painted sheet: every line, stain and pool of
// light on it), the land round it, the wall, and what stands in and around it. The Vacuum Lot
// is a car wash lot in town at night; Muddy's Pit is the bottom of a quarry. What a kart can
// hit is in tracks/arenas.ts and nothing here changes it.
import { BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshLambertMaterial, NoColorSpace, PlaneGeometry } from 'three'
import type { Texture } from 'three'
import type { Course } from '../sim/course'
import { clamp, makeRng, noise2, smoothstep } from '../sim/mathx'
import type { Rng } from '../sim/mathx'
import { PIT_BANK } from '../tracks/arenas'
import type { ArenaDef, PropKind } from '../types'
import { Quads } from './batch'
import type { CourseMeshes } from './coursemesh'
import { addProp } from './props'
import type { PropSink } from './props'
import { makeCtx, plane, sbox, tube } from './propkit'
import type { PropCtx } from './propkit'
import { canvas, groundTexture, toTexture } from './textures'
import type { Theme } from './themes'

type G = CanvasRenderingContext2D
type Height = (x: number, z: number) => number

const WHITE = '#f4f6fa'
const RED = '#e02b2b'
const BLUE = '#1f6fd6'
const STEEL = '#8b949e'
const SPONSORS = ['SUDS CUP', 'MAXX WAX', 'BUBBLES SODA', "TILLY'S TOWING", "DUSTY'S DINER", 'SUNNY SPEED SHOP', 'FOAM & SHINE', 'WASH CLUB'] as const
const AD_BG = [BLUE, RED, '#22262e', '#f2c230', '#2f7d4f', WHITE] as const

/** How far outside the arena's rectangle a point is (0 inside), measured round its corners. */
function outside(def: ArenaDef, x: number, z: number): number {
  return Math.hypot(Math.max(0, Math.abs(x) - def.halfW), Math.max(0, Math.abs(z) - def.halfD))
}

/** True where one of the arena's blocks stands against the wall at this point of it. */
function blockedAt(def: ArenaDef, x: number, z: number, minH = 0): boolean {
  for (const b of def.blocks) {
    if ((b.w < 3 && b.d < 3) || b.h < minH) continue
    if (Math.abs(x - b.x) < b.w / 2 + 0.2 && Math.abs(z - b.z) < b.d / 2 + 0.8) return true
    if (Math.abs(x - b.x) < b.w / 2 + 0.8 && Math.abs(z - b.z) < b.d / 2 + 0.2) return true
  }
  return false
}

// ------------------------------------------------------------------ painting the floor

/** What a floor's painter draws with: metres in, pixels out, +x right and +z down (a true map). */
interface Paint {
  g: G
  /** Pixels a metre. */
  s: number
  X(x: number): number
  Z(z: number): number
  r: Rng
  def: ArenaDef
}

function line(p: Paint, x0: number, z0: number, x1: number, z1: number, w: number, tint: string, alpha = 1): void {
  const g = p.g
  g.globalAlpha = alpha
  g.strokeStyle = tint
  g.lineWidth = Math.max(1.5, w * p.s)
  g.beginPath()
  g.moveTo(p.X(x0), p.Z(z0))
  g.lineTo(p.X(x1), p.Z(z1))
  g.stroke()
  g.globalAlpha = 1
}

/** A soft round pool of colour: light on the ground, a stain, a shadow. */
function pool(p: Paint, x: number, z: number, r: number, tint: string, alpha: number, mode: GlobalCompositeOperation = 'source-over', rz = r): void {
  const g = p.g
  g.save()
  g.globalCompositeOperation = mode
  g.translate(p.X(x), p.Z(z))
  g.scale(1, rz / r)
  const grad = g.createRadialGradient(0, 0, 0, 0, 0, r * p.s)
  const css = `${parseInt(tint.slice(1, 3), 16)},${parseInt(tint.slice(3, 5), 16)},${parseInt(tint.slice(5, 7), 16)}`
  grad.addColorStop(0, `rgba(${css},${alpha})`)
  grad.addColorStop(0.55, `rgba(${css},${alpha * 0.55})`)
  grad.addColorStop(1, `rgba(${css},0)`)
  g.fillStyle = grad
  g.beginPath()
  g.arc(0, 0, r * p.s, 0, Math.PI * 2)
  g.fill()
  g.restore()
}

/** A lumpy closed outline round (x, z): a puddle, a spill. */
function blob(p: Paint, x: number, z: number, r: number, wobble: number, seed: number): void {
  const g = p.g
  const n = 26
  g.beginPath()
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2
    const k = 1 + (noise2(Math.cos(a) * 1.7 + seed * 3.1, Math.sin(a) * 1.7 + seed * 1.3) - 0.5) * 2 * wobble
    const px = p.X(x + Math.cos(a) * r * k)
    const pz = p.Z(z + Math.sin(a) * r * k)
    if (i === 0) g.moveTo(px, pz)
    else g.lineTo(px, pz)
  }
  g.closePath()
}

function words(p: Paint, text: string, x: number, z: number, size: number, tint: string, alpha = 0.85, turn = 0): void {
  const g = p.g
  g.save()
  g.translate(p.X(x), p.Z(z))
  g.rotate(turn)
  g.globalAlpha = alpha
  g.fillStyle = tint
  g.font = `900 ${Math.round(size * p.s)}px "Arial Black", Impact, system-ui, sans-serif`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(text, 0, 0)
  g.restore()
}

/** A painted arrow at (x, z) pointing along `turn` (0 is down the page, +z), `len` metres long. */
function arrow(p: Paint, x: number, z: number, turn: number, len: number, tint: string, alpha = 0.8): void {
  const g = p.g
  const u = p.s
  g.save()
  g.translate(p.X(x), p.Z(z))
  g.rotate(-turn)
  g.globalAlpha = alpha
  g.fillStyle = tint
  g.beginPath()
  g.moveTo(-0.22 * u, (-len / 2) * u)
  g.lineTo(0.22 * u, (-len / 2) * u)
  g.lineTo(0.22 * u, len * 0.12 * u)
  g.lineTo(0.75 * u, len * 0.12 * u)
  g.lineTo(0, (len / 2) * u)
  g.lineTo(-0.75 * u, len * 0.12 * u)
  g.lineTo(-0.22 * u, len * 0.12 * u)
  g.closePath()
  g.fill()
  g.restore()
}

/** Yellow hatching over a rectangle (a place not to park). */
function hatch(p: Paint, x0: number, z0: number, x1: number, z1: number, tint: string, alpha = 0.7, gap = 1.1): void {
  const g = p.g
  g.save()
  g.beginPath()
  g.rect(p.X(x0), p.Z(z0), (x1 - x0) * p.s, (z1 - z0) * p.s)
  g.clip()
  g.globalAlpha = alpha
  g.strokeStyle = tint
  g.lineWidth = 0.16 * p.s
  const span = x1 - x0 + (z1 - z0)
  for (let d = 0; d < span; d += gap) {
    g.beginPath()
    g.moveTo(p.X(x0 + d), p.Z(z0))
    g.lineTo(p.X(x0 + d - (z1 - z0)), p.Z(z1))
    g.stroke()
  }
  g.globalAlpha = alpha
  g.strokeRect(p.X(x0) + 2, p.Z(z0) + 2, (x1 - x0) * p.s - 4, (z1 - z0) * p.s - 4)
  g.restore()
}

/** Each block's shadow on the ground: dark where it meets it, and a little way toward the east. */
function shadows(p: Paint, alpha: number): void {
  const g = p.g
  for (const b of p.def.blocks) {
    const look = b.look
    const reach = Math.min(2.2, b.h * 0.4)
    g.save()
    g.shadowColor = `rgba(8,6,14,${alpha})`
    g.shadowBlur = 1.3 * p.s
    // Drawn off the sheet and its shadow thrown back, so only the soft shadow lands.
    const off = 4000
    g.shadowOffsetX = off + reach * 0.5 * p.s
    g.shadowOffsetY = -reach * 0.3 * p.s
    g.fillStyle = '#000'
    const pad = look === 'none' ? 0.3 : 0.1
    g.fillRect(p.X(b.x - b.w / 2 - pad) - off, p.Z(b.z - b.d / 2 - pad), (b.w + pad * 2) * p.s, (b.d + pad * 2) * p.s)
    g.restore()
  }
}

function soap(p: Paint, x: number, z: number, r: number, seed: number): void {
  const g = p.g
  const rr = makeRng(seed)
  // A film of wash water with the sky in it, then foam: drifts of small bubbles, thickest round the rim.
  g.fillStyle = 'rgba(120,200,235,0.26)'
  blob(p, x, z, r, 0.07, seed)
  g.fill()
  g.save()
  g.clip()
  pool(p, x - r * 0.25, z - r * 0.3, r * 0.9, '#c8b4ff', 0.3)
  pool(p, x + r * 0.4, z + r * 0.35, r * 0.7, '#8ff0ff', 0.3)
  const drifts = Math.round(r * 3.2)
  for (let d = 0; d < drifts; d++) {
    const a = rr.next() * Math.PI * 2
    const far = d < drifts * 0.7 ? r * (0.78 + rr.next() * 0.2) : r * rr.next() * 0.7
    const cx = x + Math.cos(a) * far
    const cz = z + Math.sin(a) * far
    const along = 0.9 + rr.next() * 1.6
    const across = 0.35 + rr.next() * 0.5
    for (let i = 0; i < 46; i++) {
      // Spread along the rim more than across it.
      const u = (rr.next() + rr.next() + rr.next() - 1.5) * along
      const v = (rr.next() + rr.next() + rr.next() - 1.5) * across
      const px = p.X(cx - Math.sin(a) * u + Math.cos(a) * v)
      const pz = p.Z(cz + Math.cos(a) * u + Math.sin(a) * v)
      const br = (0.05 + rr.next() * rr.next() * 0.22) * p.s
      g.fillStyle = `rgba(250,253,255,${0.55 + rr.next() * 0.4})`
      g.beginPath()
      g.arc(px, pz, br, 0, Math.PI * 2)
      g.fill()
      if (br > 0.14 * p.s) {
        g.strokeStyle = 'rgba(110,180,225,0.55)'
        g.lineWidth = 1
        g.stroke()
      }
    }
  }
  g.restore()
  g.strokeStyle = 'rgba(240,250,255,0.5)'
  g.lineWidth = 0.16 * p.s
  blob(p, x, z, r, 0.07, seed)
  g.stroke()
  // A few big bubbles with the lights in them.
  for (let i = 0; i < r * 1.4; i++) {
    const a = rr.next() * Math.PI * 2
    const d = rr.next() * r * 0.85
    const px = p.X(x + Math.cos(a) * d)
    const pz = p.Z(z + Math.sin(a) * d)
    const br = (0.2 + rr.next() * 0.3) * p.s
    g.strokeStyle = ['rgba(255,120,220,0.7)', 'rgba(120,230,255,0.8)', 'rgba(255,240,150,0.7)'][i % 3]
    g.lineWidth = 1.5
    g.beginPath()
    g.arc(px, pz, br, 0, Math.PI * 2)
    g.stroke()
    g.fillStyle = 'rgba(255,255,255,0.85)'
    g.beginPath()
    g.arc(px - br * 0.35, pz - br * 0.35, br * 0.22, 0, Math.PI * 2)
    g.fill()
  }
}

function oil(p: Paint, x: number, z: number, r: number, seed: number): void {
  const g = p.g
  g.fillStyle = 'rgba(10,10,16,0.92)'
  blob(p, x, z, r, 0.1, seed)
  g.fill()
  g.save()
  g.clip()
  // The sheen: swirls of colour drifting across it, soft at their edges.
  const rr = makeRng(seed + 3)
  const sheen = ['rgba(255,90,190,0.11)', 'rgba(90,220,255,0.13)', 'rgba(255,225,90,0.1)', 'rgba(120,255,170,0.09)', 'rgba(170,130,255,0.12)']
  g.lineCap = 'round'
  g.shadowBlur = 0.9 * p.s
  for (let i = 0; i < 9; i++) {
    const tint = sheen[i % sheen.length]
    g.strokeStyle = tint
    g.shadowColor = tint.replace(/[\d.]+\)$/, '0.5)')
    g.lineWidth = r * rr.range(0.1, 0.22) * p.s
    const a = rr.next() * Math.PI * 2
    const d0 = r * rr.range(0.1, 0.6)
    const cx = x + Math.cos(a) * d0
    const cz = z + Math.sin(a) * d0
    g.beginPath()
    g.ellipse(p.X(cx), p.Z(cz), r * rr.range(0.25, 0.6) * p.s, r * rr.range(0.1, 0.3) * p.s, rr.next() * 3, rr.next() * 3, rr.next() * 3 + 2.4)
    g.stroke()
  }
  g.shadowBlur = 0
  g.fillStyle = 'rgba(255,255,255,0.3)'
  g.beginPath()
  g.ellipse(p.X(x - r * 0.3), p.Z(z - r * 0.35), r * 0.3 * p.s, r * 0.09 * p.s, -0.5, 0, Math.PI * 2)
  g.fill()
  g.restore()
  g.strokeStyle = 'rgba(0,0,0,0.6)'
  g.lineWidth = 0.14 * p.s
  blob(p, x, z, r, 0.1, seed)
  g.stroke()
}

function wallow(p: Paint, x: number, z: number, r: number, seed: number): void {
  const g = p.g
  const rr = makeRng(seed + 5)
  // Churned ground round it, then the pool: darkest in the middle, wet all over.
  g.fillStyle = 'rgba(52,32,16,0.75)'
  blob(p, x, z, r * 1.1, 0.12, seed + 9)
  g.fill()
  const grad = g.createRadialGradient(p.X(x), p.Z(z), r * 0.1 * p.s, p.X(x), p.Z(z), r * p.s)
  grad.addColorStop(0, '#24150a')
  grad.addColorStop(0.7, '#3a2412')
  grad.addColorStop(1, '#4c301a')
  g.fillStyle = grad
  blob(p, x, z, r, 0.07, seed)
  g.fill()
  g.save()
  g.clip()
  // The evening sky lying in it, ripples, and bubbles coming up.
  for (let i = 0; i < 5; i++) {
    g.strokeStyle = `rgba(190,160,180,${0.06 + i * 0.02})`
    g.lineWidth = (0.3 + rr.next() * 0.5) * p.s
    g.beginPath()
    g.ellipse(p.X(x + (rr.next() - 0.5) * r * 0.5), p.Z(z - r * 0.25 + (rr.next() - 0.5) * r * 0.5), r * (0.25 + rr.next() * 0.5) * p.s, r * (0.1 + rr.next() * 0.2) * p.s, -0.3, Math.PI * 1.05, Math.PI * 1.9)
    g.stroke()
  }
  for (let i = 0; i < 4; i++) {
    g.strokeStyle = 'rgba(20,10,4,0.5)'
    g.lineWidth = 0.1 * p.s
    g.beginPath()
    g.ellipse(p.X(x), p.Z(z), r * (0.3 + i * 0.18) * p.s, r * (0.27 + i * 0.17) * p.s, i, 0, Math.PI * 2)
    g.stroke()
  }
  for (let i = 0; i < r * 5; i++) {
    const a = rr.next() * Math.PI * 2
    const d = Math.sqrt(rr.next()) * r * 0.9
    const px = p.X(x + Math.cos(a) * d)
    const pz = p.Z(z + Math.sin(a) * d)
    const br = (0.12 + rr.next() * 0.3) * p.s
    g.fillStyle = 'rgba(96,62,34,0.9)'
    g.beginPath()
    g.arc(px, pz, br, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = 'rgba(24,12,4,0.7)'
    g.lineWidth = 1.2
    g.stroke()
    g.fillStyle = 'rgba(230,200,170,0.75)'
    g.beginPath()
    g.arc(px - br * 0.3, pz - br * 0.3, br * 0.25, 0, Math.PI * 2)
    g.fill()
  }
  g.restore()
  g.strokeStyle = 'rgba(28,16,8,0.8)'
  g.lineWidth = 0.2 * p.s
  blob(p, x, z, r, 0.07, seed)
  g.stroke()
}

function patches(p: Paint): void {
  ;(p.def.patches ?? []).forEach((q, i) => {
    if (q.kind === 'ice') soap(p, q.x, q.z, q.r, 40 + i)
    else if (q.kind === 'oil') oil(p, q.x, q.z, q.r, 60 + i)
    else wallow(p, q.x, q.z, q.r, 80 + i)
  })
}

/** The Vacuum Lot's asphalt: bays, arrows, the company's name in the middle, light from everything that is lit. */
function paintLot(p: Paint, logo: Texture | null): void {
  const { g, s, r, def } = p
  const W = def.halfW
  const D = def.halfD
  const cw = g.canvas.width
  const ch = g.canvas.height
  g.fillStyle = '#3d3f4b'
  g.fillRect(0, 0, cw, ch)
  // Wear: big soft patches lighter and darker, then grit.
  for (let i = 0; i < 90; i++) pool(p, r.range(-W, W), r.range(-D, D), r.range(4, 13), i % 2 ? '#5a5c6a' : '#24252e', 0.16)
  for (let i = 0; i < 26000; i++) {
    g.fillStyle = i % 3 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.09)'
    g.fillRect(r.next() * cw, r.next() * ch, 1 + r.next() * 2.4, 1 + r.next() * 2.4)
  }
  // Repairs, and the cracks they did not get to.
  for (let i = 0; i < 9; i++) {
    const x = r.range(-W + 6, W - 12)
    const z = r.range(-D + 6, D - 8)
    g.fillStyle = 'rgba(28,29,36,0.55)'
    g.fillRect(p.X(x), p.Z(z), r.range(3, 9) * s, r.range(1.5, 4) * s)
  }
  g.lineCap = 'round'
  for (let i = 0; i < 34; i++) {
    let x = r.range(-W, W)
    let z = r.range(-D, D)
    g.strokeStyle = 'rgba(18,18,24,0.55)'
    g.lineWidth = 1.4
    g.beginPath()
    g.moveTo(p.X(x), p.Z(z))
    for (let k = 0; k < 6; k++) {
      x += r.range(-2.4, 2.4)
      z += r.range(-1.2, 2.2)
      g.lineTo(p.X(x), p.Z(z))
    }
    g.stroke()
  }

  // The slabs under the canopies, with their joints.
  const paint = '#e9e6d8'
  const yellow = '#f2c230'
  const canopies = (def.props ?? []).filter((q) => q.kind === 'arena.canopy')
  for (const cpy of canopies) {
    g.fillStyle = 'rgba(112,114,124,0.9)'
    g.fillRect(p.X(cpy.x - 8.6), p.Z(cpy.z - 4.7), 17.2 * s, 9.4 * s)
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = i % 2 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.07)'
      g.fillRect(p.X(cpy.x - 8.6 + r.next() * 17.2), p.Z(cpy.z - 4.7 + r.next() * 9.4), 2, 2)
    }
    for (let k = -1; k <= 1; k++) line(p, cpy.x + k * 4.3, cpy.z - 4.7, cpy.x + k * 4.3, cpy.z + 4.7, 0.06, '#2a2b33', 0.6)
    line(p, cpy.x - 8.6, cpy.z, cpy.x + 8.6, cpy.z, 0.18, yellow, 0.85)
    // Bays either side of the spine, numbered.
    for (let k = 0; k <= 5; k++) {
      const x = cpy.x - 8 + k * 3.2
      line(p, x, cpy.z - 4.5, x, cpy.z - 0.7, 0.13, paint, 0.9)
      line(p, x, cpy.z + 0.7, x, cpy.z + 4.5, 0.13, paint, 0.9)
    }
    // Drains along the spine.
    for (const u of [-2.4, 2.4]) {
      g.fillStyle = 'rgba(16,16,22,0.9)'
      g.fillRect(p.X(cpy.x + u - 0.5), p.Z(cpy.z - 0.22), 1.0 * s, 0.44 * s)
    }
  }

  // Parking down the east and west walls and along the south one.
  for (const sx of [-1, 1]) {
    for (let z = -D + 3.2; z <= D - 3; z += 2.55) {
      if (Math.abs(z) < 6.2) continue
      line(p, sx * (W - 0.4), z, sx * (W - 5.4), z, 0.13, paint, 0.85)
    }
    line(p, sx * (W - 5.4), -D + 3.2, sx * (W - 5.4), -6.2, 0.1, paint, 0.5)
    line(p, sx * (W - 5.4), 6.2, sx * (W - 5.4), D - 3.2, 0.1, paint, 0.5)
    hatch(p, sx > 0 ? W - 6.4 : -W + 0.3, -5.8, sx > 0 ? W - 0.3 : -W + 6.4, 5.8, yellow, 0.65)
    for (let x = 9; x <= W - 7; x += 2.55) line(p, sx * x, D - 0.4, sx * x, D - 5.2, 0.13, paint, 0.85)
    // The fire lane either side of the building.
    hatch(p, sx > 0 ? 14 : -W + 7, -D + 0.3, sx > 0 ? W - 7 : -14, -D + 3.4, yellow, 0.6, 1.4)
    words(p, 'FIRE LANE', sx * 33, -D + 5, 1.3, yellow, 0.7)
  }
  hatch(p, -7.5, D - 7.4, 7.5, D - 4.6, yellow, 0.6)

  // The middle: a ring, and the company's name inside it.
  g.strokeStyle = paint
  g.globalAlpha = 0.9
  g.lineWidth = 0.3 * s
  g.beginPath()
  g.arc(p.X(0), p.Z(0), 11.2 * s, 0, Math.PI * 2)
  g.stroke()
  g.strokeStyle = '#1f6fd6'
  g.lineWidth = 0.5 * s
  g.beginPath()
  g.arc(p.X(0), p.Z(0), 10.6 * s, 0, Math.PI * 2)
  g.stroke()
  g.strokeStyle = '#e02b2b'
  g.lineWidth = 0.22 * s
  g.beginPath()
  g.arc(p.X(0), p.Z(0), 10.1 * s, 0, Math.PI * 2)
  g.stroke()
  g.globalAlpha = 1
  const img = logo?.image as CanvasImageSource | undefined
  if (img) {
    const lw = 15.5 * s
    g.globalAlpha = 0.9
    g.drawImage(img, p.X(0) - lw / 2, p.Z(0) - lw / 2.713 / 2, lw, lw / 2.713)
    g.globalAlpha = 1
  } else words(p, 'MIGHTY WASH', 0, 0, 2.6, '#e02b2b', 0.9)

  // Arrows down the avenues, and words where a driver would look for them.
  for (const z of [-26, -15]) arrow(p, 0, z, 0, 4.2, paint)
  for (const z of [15, 27]) arrow(p, 0, z, 0, 4.2, paint)
  for (const x of [-49, -36, -15]) arrow(p, x, 0, Math.PI / 2, 4.2, paint)
  for (const x of [15, 36, 49]) arrow(p, x, 0, -Math.PI / 2, 4.2, paint)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) arrow(p, sx * 33, sz * 33.5, sx * sz > 0 ? Math.PI / 2 : -Math.PI / 2, 3.6, paint, 0.6)
  words(p, 'EXIT', 0, -20.4, 1.9, paint, 0.75)
  words(p, 'STOP', 0, 31.2, 1.9, paint, 0.8)
  line(p, -6, 33.4, 6, 33.4, 0.5, paint, 0.85)
  words(p, 'VACUUMS', -33, 0, 1.5, paint, 0.55, -Math.PI / 2)
  words(p, 'VACUUMS', 33, 0, 1.5, paint, 0.55, Math.PI / 2)
  // The crossing from the lobby.
  for (let x = -12.4; x <= -5; x += 1.1) {
    g.fillStyle = 'rgba(233,230,216,0.85)'
    g.fillRect(p.X(x), p.Z(-33.6), 0.6 * s, 3.4 * s)
  }
  // Hatching round the lamp islands.
  for (const b of def.blocks) if (b.look === 'arena.lamp_island') hatch(p, b.x - 2.6, b.z - 2.6, b.x + 2.6, b.z + 2.6, yellow, 0.55, 0.9)

  // Use: oil under where cars stand, rubber where karts have turned, grates.
  for (let i = 0; i < 70; i++) {
    const edge = r.next() < 0.5
    const x = edge ? (r.next() < 0.5 ? -1 : 1) * r.range(W - 4.6, W - 1) : r.range(-W + 6, W - 6)
    const z = edge ? r.range(-D + 4, D - 4) : r.range(-D + 4, D - 4)
    pool(p, x, z, r.range(0.25, 0.9), '#0c0c12', r.range(0.35, 0.7))
  }
  g.lineCap = 'butt'
  for (let i = 0; i < 46; i++) {
    const x = r.range(-W + 8, W - 8)
    const z = r.range(-D + 8, D - 8)
    const rad = r.range(3, 9)
    const a0 = r.next() * Math.PI * 2
    const sweep = r.range(0.5, 2.2)
    g.strokeStyle = `rgba(14,14,18,${r.range(0.16, 0.36)})`
    g.lineWidth = 0.26 * s
    for (const dr of [0, 1.05]) {
      g.beginPath()
      g.arc(p.X(x), p.Z(z), (rad + dr) * s, a0, a0 + sweep)
      g.stroke()
    }
  }
  for (const [x, z] of [[-24, -34], [24, -34], [-44, 12], [44, -12], [-12, 30], [12, 30], [0, 12], [0, -12]]) {
    g.fillStyle = '#17171d'
    g.fillRect(p.X(x - 0.5), p.Z(z - 0.35), 1.0 * s, 0.7 * s)
    g.strokeStyle = '#5d5f6c'
    g.lineWidth = 1.5
    for (let k = 0; k < 5; k++) {
      g.beginPath()
      g.moveTo(p.X(x - 0.4 + k * 0.2), p.Z(z - 0.28))
      g.lineTo(p.X(x - 0.4 + k * 0.2), p.Z(z + 0.28))
      g.stroke()
    }
  }
  // The avenues' edges, dashed.
  for (let t = 13; t < 47; t += 4) {
    for (const e of [-7, 7]) {
      if (t < 31) for (const sz of [-1, 1]) line(p, e, sz * t, e, sz * (t + 2), 0.13, paint, 0.5)
      for (const sx of [-1, 1]) line(p, sx * t, e, sx * (t + 2), e, 0.13, paint, 0.5)
    }
  }
  // Puddles: the lot is hosed down every night, and whatever is lit lies in them.
  for (let i = 0; i < 44; i++) {
    const x = r.range(-W + 7, W - 7)
    const z = r.range(-D + 6, D - 6)
    if ((def.patches ?? []).some((q) => Math.hypot(q.x - x, q.z - z) < q.r + 3)) continue
    if (canopies.some((q) => Math.abs(q.x - x) < 10 && Math.abs(q.z - z) < 6)) continue
    const rad = r.range(0.7, 2.2)
    g.fillStyle = 'rgba(22,23,32,0.82)'
    blob(p, x, z, rad, 0.24, i + 200)
    g.fill()
    g.save()
    g.clip()
    const lit = z < -10 && Math.abs(x) < 18 ? (i % 2 ? '#39e6ff' : '#ff4fd8') : z > 22 && Math.abs(x) < 20 ? '#ff7a6a' : Math.abs(x) > 40 ? '#bfe6ff' : i % 3 ? '#ffe9b8' : '#a9a2e6'
    pool(p, x - rad * 0.2, z - rad * 0.3, rad * 0.9, lit, 0.5)
    pool(p, x + rad * 0.45, z + rad * 0.3, rad * 0.45, '#c9c0ff', 0.28)
    g.restore()
  }
  // Wet from the tunnel: the cars' tracks coming out, fading down the avenue.
  pool(p, 0, -31, 8, '#15161e', 0.55, 'source-over', 6)
  for (const u of [-0.85, 0.85]) {
    const grad = g.createLinearGradient(0, p.Z(-34), 0, p.Z(-4))
    grad.addColorStop(0, 'rgba(12,12,18,0.7)')
    grad.addColorStop(1, 'rgba(12,12,18,0)')
    g.strokeStyle = grad
    g.lineWidth = 0.34 * s
    g.beginPath()
    g.moveTo(p.X(u), p.Z(-34))
    g.bezierCurveTo(p.X(u), p.Z(-22), p.X(u + 1.5), p.Z(-12), p.X(u + 1), p.Z(-4))
    g.stroke()
  }

  shadows(p, 0.5)
  patches(p)

  // Night first, over everything; then light. The tunnel throws its colours out of its mouth;
  // every lamp makes a pool.
  g.globalCompositeOperation = 'multiply'
  g.fillStyle = 'rgb(188,184,222)'
  g.fillRect(0, 0, cw, ch)
  g.globalCompositeOperation = 'source-over'
  g.save()
  g.beginPath()
  g.moveTo(p.X(-4), p.Z(-34))
  g.lineTo(p.X(4), p.Z(-34))
  g.lineTo(p.X(15), p.Z(-10))
  g.lineTo(p.X(-15), p.Z(-10))
  g.closePath()
  g.clip()
  pool(p, 0, -35, 24, '#39e6ff', 0.34, 'screen')
  pool(p, -4, -30, 11, '#ff4fd8', 0.26, 'screen')
  pool(p, 4.5, -29, 11, '#5a8bff', 0.26, 'screen')
  g.restore()
  pool(p, 0, -33, 8, '#9ff2ff', 0.3, 'screen', 4)
  for (const cpy of canopies) pool(p, cpy.x, cpy.z, 14, '#fff0cf', 0.42, 'screen', 9)
  for (const b of def.blocks) {
    const look = b.look
    if (look === 'arena.lamp_island' && (b.seed ?? 0) % 2 === 0) pool(p, b.x, b.z, 11, '#ffe9b8', 0.46, 'screen')
    if (look === 'arena.vend_station' || look === 'arena.air_station') pool(p, b.x - Math.sign(b.x) * 3, b.z, 9, '#cfeaff', 0.4, 'screen')
    if (look === 'arena.pylon_island') pool(p, b.x, b.z - 4, 13, '#ffe0d0', 0.36, 'screen', 8)
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) pool(p, sx * (W - 6), sz * (D - 6), 28, '#fff1d6', 0.22, 'screen')
}

/** The pit's floor: churned earth, ruts, puddles, boards laid over the worst of it, and what Muddy has painted. */
function paintPit(p: Paint): void {
  const { g, s, r, def } = p
  const W = def.halfW
  const D = def.halfD
  const cw = g.canvas.width
  const ch = g.canvas.height
  g.fillStyle = '#6a4a2c'
  g.fillRect(0, 0, cw, ch)
  for (let i = 0; i < 240; i++) pool(p, r.range(-W, W), r.range(-D, D), r.range(2.5, 9), ['#4a3018', '#86623c', '#3c2614', '#7a5632'][i % 4], 0.3)
  for (let i = 0; i < 30000; i++) {
    const q = i % 5
    g.fillStyle = q === 0 ? 'rgba(210,180,140,0.2)' : q < 3 ? 'rgba(30,18,8,0.2)' : 'rgba(150,110,70,0.2)'
    const d = 1 + r.next() * (q === 0 ? 3.4 : 2.4)
    g.fillRect(r.next() * cw, r.next() * ch, d, d)
  }
  // Stones.
  for (let i = 0; i < 260; i++) {
    const x = p.X(r.range(-W, W))
    const z = p.Z(r.range(-D, D))
    const d = r.range(0.1, 0.32) * s
    g.fillStyle = 'rgba(24,14,6,0.5)'
    g.beginPath()
    g.ellipse(x + d * 0.3, z + d * 0.3, d, d * 0.7, 0, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = ['#9a8a74', '#857663', '#aa9a80'][i % 3]
    g.beginPath()
    g.ellipse(x, z, d, d * 0.7, r.next() * 3, 0, Math.PI * 2)
    g.fill()
  }

  // Where Muddy's mud runs down from his seat, and what the drains have left.
  for (let i = 0; i < 7; i++) pool(p, (i - 3) * 2.6, -31 + (i % 2) * 3, 7, '#2c1b0d', 0.5, 'source-over', 9)
  for (const q of def.patches ?? []) if (q.kind === 'oil') pool(p, q.x + Math.sign(q.x) * 3, q.z, 7, '#0e0b0c', 0.6, 'source-over', 3)

  // Ruts: karts have been round here a thousand times.
  g.lineCap = 'round'
  const rut = (cx: number, cz: number, rad: number, a0: number, sweep: number, alpha: number) => {
    for (const dr of [-0.5, 0.5]) {
      g.strokeStyle = `rgba(34,20,9,${alpha})`
      g.lineWidth = 0.3 * s
      g.beginPath()
      g.arc(p.X(cx), p.Z(cz), Math.max(0.5, rad + dr) * s, a0, a0 + sweep)
      g.stroke()
      g.strokeStyle = `rgba(150,112,72,${alpha * 0.55})`
      g.lineWidth = 0.08 * s
      g.beginPath()
      g.arc(p.X(cx), p.Z(cz), Math.max(0.5, rad + dr + 0.24) * s, a0, a0 + sweep)
      g.stroke()
    }
  }
  for (let i = 0; i < 6; i++) rut(r.range(-3, 3), r.range(-3, 3), 14 + i * 3.6, r.next() * 6, r.range(2.5, 5.5), 0.5)
  for (let i = 0; i < 80; i++) rut(r.range(-W + 4, W - 4), r.range(-D + 4, D - 4), r.range(3, 16), r.next() * 6, r.range(0.5, 2.4), r.range(0.25, 0.55))

  // Puddles with the sky in them.
  for (let i = 0; i < 34; i++) {
    const x = r.range(-W + 3, W - 3)
    const z = r.range(-D + 3, D - 3)
    if ((def.patches ?? []).some((q) => Math.hypot(q.x - x, q.z - z) < q.r + 2.5)) continue
    const rad = r.range(0.7, 2.3)
    g.fillStyle = 'rgba(40,24,12,0.9)'
    blob(p, x, z, rad * 1.12, 0.2, i)
    g.fill()
    g.fillStyle = '#33251a'
    blob(p, x, z, rad, 0.2, i)
    g.fill()
    g.save()
    g.clip()
    pool(p, x - rad * 0.2, z - rad * 0.3, rad * 0.8, '#a58a9c', 0.3)
    pool(p, x + rad * 0.5, z + rad * 0.3, rad * 0.4, '#e0a070', 0.22)
    g.restore()
  }

  // Boards laid down as tracks: in from the gate, and to the drains.
  const board = (x: number, z: number, turn: number, len: number) => {
    g.save()
    g.translate(p.X(x), p.Z(z))
    g.rotate(turn)
    g.fillStyle = 'rgba(20,12,5,0.5)'
    g.fillRect((-len / 2) * s + 3, -0.2 * s + 3, len * s, 0.4 * s)
    g.fillStyle = ['#9a7850', '#86663f', '#a88458'][Math.floor(r.next() * 3)]
    g.fillRect((-len / 2) * s, -0.2 * s, len * s, 0.4 * s)
    g.strokeStyle = 'rgba(50,32,16,0.8)'
    g.lineWidth = 1.2
    g.strokeRect((-len / 2) * s, -0.2 * s, len * s, 0.4 * s)
    g.fillStyle = '#2a1a0e'
    for (const e of [-1, 1]) g.fillRect(e * (len / 2 - 0.2) * s - 1.5, -1.5, 3, 3)
    g.restore()
  }
  for (let i = 0; i < 16; i++) board(r.range(-0.3, 0.3), 36.5 - i * 0.56, r.range(-0.07, 0.07), 3.6)
  for (const sx of [-1, 1]) for (let i = 0; i < 9; i++) board(sx * (21 + i * 0.56), (sx > 0 ? 13 : -13) + r.range(-0.2, 0.2), Math.PI / 2 + r.range(-0.08, 0.08), 3.2)
  for (let i = 0; i < 26; i++) board(r.range(-W + 5, W - 5), r.range(-D + 5, D - 5), r.next() * 3, r.range(1.6, 3.4))

  // What Muddy has painted on his floor: a ring round the wallow, arrows to it, his orders.
  const ink = '#efe4c8'
  g.setLineDash([2.6 * s, 1.1 * s])
  g.strokeStyle = ink
  g.globalAlpha = 0.75
  g.lineWidth = 0.45 * s
  blob(p, 0, 0, 12.4, 0.035, 7)
  g.stroke()
  g.setLineDash([])
  g.globalAlpha = 1
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + (k * Math.PI) / 2
    arrow(p, Math.sin(a) * 17.5, Math.cos(a) * 17.5, a + Math.PI + 0.08, 4.6, ink, 0.75)
  }
  words(p, 'GET DIRTY', 0.4, 30.4, 2.5, ink, 0.8, -0.04)
  words(p, 'MUD', -27, -24, 3.0, '#e9b53a', 0.75, 0.12)
  words(p, 'NO SOAP', 26, 26.5, 2.0, ink, 0.7, -0.1)
  words(p, 'MINE', 27.5, -29, 2.2, '#c9a0ff', 0.7, 0.06)
  // Paint he spilled.
  for (let i = 0; i < 22; i++) {
    const x = r.range(-W + 5, W - 5)
    const z = r.range(-D + 5, D - 5)
    g.fillStyle = ['rgba(122,78,190,0.75)', 'rgba(222,170,40,0.8)', 'rgba(239,228,200,0.75)'][i % 3]
    blob(p, x, z, r.range(0.4, 1.1), 0.45, i + 30)
    g.fill()
    for (let k = 0; k < 6; k++) {
      g.beginPath()
      g.arc(p.X(x + r.range(-2, 2)), p.Z(z + r.range(-2, 2)), r.range(0.06, 0.2) * s, 0, Math.PI * 2)
      g.fill()
    }
  }

  shadows(p, 0.55)
  patches(p)

  // Firelight where his fires are, and the quarry's shadow along the foot of its walls.
  const fires: [number, number][] = [[0, -31], [-13.4, -36], [13.4, -36], [17, 17], [30, -30], [-30, 30], [30, 30], [0, 36]]
  for (const [x, z] of fires) pool(p, x, z, 9, '#ff9a3a', 0.3, 'screen')
  g.globalCompositeOperation = 'multiply'
  const dusk = 8 * s
  for (const [x0, z0, x1, z1] of [[0, 0, 0, dusk], [0, ch, 0, ch - dusk], [0, 0, dusk, 0], [cw, 0, cw - dusk, 0]]) {
    const grad = g.createLinearGradient(x0, z0, x1, z1)
    grad.addColorStop(0, 'rgba(104,84,104,1)')
    grad.addColorStop(1, 'rgba(255,255,255,1)')
    g.fillStyle = grad
    g.fillRect(Math.min(x0, x1), Math.min(z0, z1), x0 === x1 ? cw : dusk, z0 === z1 ? ch : dusk)
  }
  g.globalCompositeOperation = 'source-over'
}

// ------------------------------------------------------------------ the land round it

/** Grid lines for the land: `step` apart out to `fine` metres past the arena's edge, then growing. */
function gridLines(half: number, step: number, fine: number, reach: number): number[] {
  const out: number[] = []
  // Along the wall itself: fine enough to follow a quarry face, no finer.
  const inner = Math.max(2, Math.round((half * 2) / Math.max(3.5, step)))
  for (let i = 0; i <= inner; i++) out.push(-half + (half * 2 * i) / inner)
  let d = 0
  let s = step
  while (d < reach) {
    d += s
    out.push(half + d, -half - d)
    if (d >= fine) s = Math.min(64, s * 1.45)
  }
  return out.sort((a, b) => a - b)
}

/**
 * Grit for the floor, as shading: the painted sheet is 18 pixels a metre, which is soft under a
 * kart's nose, so this 3 m tile of stones (asphalt) or clods (mud) is laid over it for the close view.
 */
function grainTexture(pit: boolean): Texture {
  const S = 256
  const [cv, g] = canvas(S, S)
  const r = makeRng(pit ? 91 : 17)
  g.fillStyle = '#e2e2e2'
  g.fillRect(0, 0, S, S)
  const dot = (x: number, y: number, d: number, tint: string) => {
    g.fillStyle = tint
    // Drawn again across each edge it crosses, so the tile has no seam.
    g.fillRect(x, y, d, d)
    if (x + d > S) g.fillRect(x - S, y, d, d)
    if (y + d > S) g.fillRect(x, y - S, d, d)
    if (x + d > S && y + d > S) g.fillRect(x - S, y - S, d, d)
  }
  if (pit) {
    for (let i = 0; i < 520; i++) dot(r.next() * S, r.next() * S, 3 + r.next() * 9, `rgba(${i % 3 ? '70,70,70' : '255,255,255'},${0.1 + r.next() * 0.16})`)
    for (let i = 0; i < 2600; i++) dot(r.next() * S, r.next() * S, 1 + r.next() * 2.5, i % 2 ? 'rgba(60,60,60,0.3)' : 'rgba(255,255,255,0.5)')
  } else {
    for (let i = 0; i < 5200; i++) dot(r.next() * S, r.next() * S, 1 + r.next() * 2.2, i % 5 < 3 ? 'rgba(70,70,70,0.34)' : 'rgba(255,255,255,0.6)')
    for (let i = 0; i < 160; i++) dot(r.next() * S, r.next() * S, 3 + r.next() * 5, 'rgba(90,90,90,0.12)')
  }
  const t = toTexture(cv, true)
  t.colorSpace = NoColorSpace
  return t
}

/** Bedded rock for a quarry face: a tile 6.5 m tall, its beds level, cracked from top to bottom here and there. */
function strataTexture(): Texture {
  const S = 256
  const [cv, g] = canvas(S, S)
  const r = makeRng(53)
  const beds = ['#c29a6c', '#8f6540', '#b3895a', '#6f4b2e', '#d0ac7c', '#9c7148', '#7d5636']
  let y = 0
  let k = 0
  while (y < S) {
    const th = Math.min(S - y, 14 + r.int(34))
    g.fillStyle = beds[k++ % beds.length]
    g.fillRect(0, y, S, th)
    // The bed's own grain, and the shadow under the one above.
    for (let i = 0; i < 5; i++) {
      g.fillStyle = `rgba(${i % 2 ? '255,236,200' : '40,22,10'},0.14)`
      g.fillRect(0, y + r.next() * th, S, 1 + r.next() * 2)
    }
    g.fillStyle = 'rgba(30,16,8,0.5)'
    g.fillRect(0, y, S, 2)
    g.fillStyle = 'rgba(255,240,210,0.22)'
    g.fillRect(0, y + 2, S, 1.5)
    y += th
  }
  for (let i = 0; i < 3200; i++) {
    g.fillStyle = i % 2 ? 'rgba(255,240,215,0.1)' : 'rgba(30,16,8,0.14)'
    g.fillRect(r.next() * S, r.next() * S, 1 + r.next() * 3, 1 + r.next() * 2)
  }
  g.strokeStyle = 'rgba(28,14,6,0.55)'
  for (let i = 0; i < 12; i++) {
    let x = r.next() * S
    let cy = r.next() * S
    g.lineWidth = 1 + r.next() * 1.4
    g.beginPath()
    g.moveTo(x, cy)
    for (let s = 0; s < 5; s++) {
      x += r.range(-7, 7)
      cy += r.range(10, 26)
      g.lineTo(x, cy)
    }
    g.stroke()
  }
  return toTexture(cv, true)
}

/**
 * The land as one grid, finest round the arena. With `rock`, whatever is steep is a mesh of its
 * own wearing that texture with its beds level (the ground's own is laid flat, and smears down a face).
 */
function buildLand(def: ArenaDef, heightAt: Height, colourAt: (x: number, z: number, h: number, out: Color) => void, step: number, fine: number, tex: Texture, rock: Texture | null, into: Group, disposables: { dispose(): void }[]): void {
  const xs = gridLines(def.halfW, step, fine, 470)
  const zs = gridLines(def.halfD, step, fine, 470)
  const nx = xs.length
  const nz = zs.length
  const pos = new Float32Array(nx * nz * 3)
  const uv = new Float32Array(nx * nz * 2)
  const col = new Float32Array(nx * nz * 3)
  const uvRock = new Float32Array(rock ? nx * nz * 2 : 0)
  const colRock = new Float32Array(rock ? nx * nz * 3 : 0)
  const c = new Color()
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i
      const x = xs[i]
      const z = zs[j]
      const h = heightAt(x, z)
      pos[k * 3] = x
      pos[k * 3 + 1] = h - 0.06
      pos[k * 3 + 2] = z
      uv[k * 2] = x / 9
      uv[k * 2 + 1] = z / 9
      colourAt(x, z, h, c)
      col[k * 3] = c.r
      col[k * 3 + 1] = c.g
      col[k * 3 + 2] = c.b
      if (rock) {
        uvRock[k * 2] = (x + z) * 0.085
        uvRock[k * 2 + 1] = (h + (x - z) * 0.018) / 6.5
        // Damp and dark at its foot.
        const damp = 0.62 + 0.38 * smoothstep(0, 3.5, h)
        colRock[k * 3] = damp
        colRock[k * 3 + 1] = damp * 0.97
        colRock[k * 3 + 2] = damp * 0.93
      }
    }
  }
  const idx: number[] = []
  const idxRock: number[] = []
  const y = (k: number) => pos[k * 3 + 1]
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      // Nothing under the floor itself: it would only fight with it.
      if (xs[i] >= -def.halfW && xs[i + 1] <= def.halfW && zs[j] >= -def.halfD && zs[j + 1] <= def.halfD) continue
      const a = j * nx + i
      const dx = xs[i + 1] - xs[i]
      const dz = zs[j + 1] - zs[j]
      const rise = Math.max(y(a), y(a + 1), y(a + nx), y(a + nx + 1)) - Math.min(y(a), y(a + 1), y(a + nx), y(a + nx + 1))
      const steep = rock && Math.min(dx, dz) < 4 && rise / Math.min(dx, dz) > 0.85
      ;(steep ? idxRock : idx).push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1)
    }
  }
  const position = new BufferAttribute(pos, 3)
  const geo = new BufferGeometry()
  geo.setAttribute('position', position)
  geo.setAttribute('uv', new BufferAttribute(uv, 2))
  geo.setAttribute('color', new BufferAttribute(col, 3))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  const mat = new MeshLambertMaterial({ map: tex, vertexColors: true, flatShading: !!rock })
  disposables.push(geo, mat)
  into.add(new Mesh(geo, mat))
  if (rock && idxRock.length) {
    const face = new BufferGeometry()
    face.setAttribute('position', position)
    face.setAttribute('uv', new BufferAttribute(uvRock, 2))
    face.setAttribute('color', new BufferAttribute(colRock, 3))
    face.setIndex(idxRock)
    face.computeVertexNormals()
    const faceMat = new MeshLambertMaterial({ map: rock, vertexColors: true, flatShading: true })
    disposables.push(face, faceMat)
    into.add(new Mesh(face, faceMat))
  }
}

// ------------------------------------------------------------------ the walls

/** The points round the wall, `step` apart, each with the way it faces (into the arena). */
function wallRun(def: ArenaDef, out: number, step: number, each: (x: number, z: number, ry: number, len: number, side: number, i: number) => void): void {
  const W = def.halfW + out
  const D = def.halfD + out
  const sides: [number, number, number, number, number][] = [
    [-W, -D, W, -D, 0],
    [W, -D, W, D, -Math.PI / 2],
    [W, D, -W, D, Math.PI],
    [-W, D, -W, -D, Math.PI / 2],
  ]
  sides.forEach(([x0, z0, x1, z1, ry], side) => {
    const len = Math.hypot(x1 - x0, z1 - z0)
    const n = Math.max(1, Math.round(len / step))
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n
      each(x0 + (x1 - x0) * u, z0 + (z1 - z0) * u, ry, len / n, side, i)
    }
  })
}

/** A board on posts behind the wall, with a sponsor or the company's name on it. */
function adBoard(c: PropCtx, x: number, z: number, ry: number, len: number, k: number): void {
  const b = c.b
  const sn = Math.sin(ry)
  const cs = Math.cos(ry)
  const w = len - 0.3
  sbox(b, w, 1.3, 0.1, x, 1.75, z, '#5d6470', 0, ry)
  for (const u of [-w / 2 + 0.3, w / 2 - 0.3]) sbox(b, 0.12, 2.4, 0.12, x + u * cs - sn * 0.12, 1.2, z - u * sn - cs * 0.12, STEEL, 0, ry)
  if (k % 2 === 0 && c.sink.logo) {
    plane(b, w, 1.3, x + sn * 0.06, 1.75, z + cs * 0.06, WHITE, ry)
    c.logo(3.3, x + sn * 0.08, 1.75, z + cs * 0.08, ry)
    for (const e of [-1, 1]) plane(b, 1.3, 1.1, x + e * (w / 2 - 0.95) * cs + sn * 0.07, 1.75, z - e * (w / 2 - 0.95) * sn + cs * 0.07, e > 0 ? RED : BLUE, ry)
  } else {
    const bg = AD_BG[(k * 5 + 1) % AD_BG.length]
    c.sign(SPONSORS[(k * 3 + 1) % SPONSORS.length], w, 1.3, x + sn * 0.06, 1.75, z + cs * 0.06, { ry, bg, fg: bg === WHITE || bg === '#f2c230' ? '#22262e' : '#ffffff', px: 96 })
  }
}

/** Wire fencing on tall posts behind the wall: what is beyond shows through it. */
function meshFence(c: PropCtx, x: number, z: number, ry: number, len: number): void {
  const b = c.b
  const sn = Math.sin(ry)
  const cs = Math.cos(ry)
  for (const u of [-len / 2, len / 2]) {
    const px = x + u * cs
    const pz = z - u * sn
    tube(b, px, 0, pz, px, 3.9, pz, 0.05, STEEL, 4)
    tube(b, px, 3.9, pz, px + sn * 0.6, 4.4, pz + cs * 0.6, 0.05, STEEL, 4)
  }
  for (const y of [1.2, 2.6, 3.9]) tube(b, x - (len / 2) * cs, y, z + (len / 2) * sn, x + (len / 2) * cs, y, z - (len / 2) * sn, 0.022, STEEL, 3)
  for (const turn of [0, Math.PI]) {
    c.art(
      'arena-mesh',
      256,
      96,
      (g, w, h) => {
        g.strokeStyle = 'rgba(176,186,200,1)'
        g.lineWidth = 1.5
        for (let px = -h; px < w + h; px += 11) {
          g.beginPath()
          g.moveTo(px, 0)
          g.lineTo(px + h, h)
          g.moveTo(px + h, 0)
          g.lineTo(px, h)
          g.stroke()
        }
      },
      len,
      2.8,
      x,
      2.5,
      z,
      ry + turn,
    )
  }
}

/** The lot's wall: road barrier in red and white all the way round, boards and fencing behind it. */
function lotWall(def: ArenaDef, c: PropCtx, theme: Theme): void {
  const b = c.b
  wallRun(def, 0.31, 4, (x, z, ry, len, _side, i) => {
    // The wash building stands through the wall.
    if (blockedAt(def, x, z, 5)) return
    const tint = i % 2 ? theme.curbB : theme.curbA
    sbox(b, len - 0.06, 0.38, 0.62, x, 0.19, z, tint, 0.2, ry)
    sbox(b, len - 0.06, 0.62, 0.3, x, 0.69, z, tint, 0, ry)
    plane(b, len - 0.06, 0.1, x + Math.sin(ry) * 0.156, 0.86, z + Math.cos(ry) * 0.156, i % 2 ? theme.curbA : theme.curbB, ry)
  })
  // What stands behind it, bay by bay round each side: L the name, S a sponsor, F fencing.
  const plan = ['LSFFF....FFFSL', 'LSFFFFFFSL', 'SLFFF....FFFLS', 'LSFFFFFFSL']
  wallRun(def, 1.1, 8, (x, z, ry, len, side, i) => {
    const what = plan[side][i] ?? 'F'
    if (what === 'L' || what === 'S') adBoard(c, x, z, ry, len, what === 'L' ? i * 2 + side * 2 : i * 2 + side * 2 + 1)
    else if (what === 'F') meshFence(c, x, z, ry, len)
  })
  // A stout post at each corner.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) sbox(b, 1.3, 1.5, 1.3, sx * (def.halfW + 0.65), 0.75, sz * (def.halfD + 0.65), '#c3c0b6', 0.2)
}

/** The pit's wall: tyres three high, and behind them whatever tin and timber Muddy could find. */
function pitWall(def: ArenaDef, c: PropCtx): void {
  const b = c.b
  const paint = ['#d9a520', '#e9dcc0', '#6a3fa0', '#e9dcc0']
  wallRun(def, 0.52, 1.05, (x, z, _ry, _len, side, i) => {
    if (blockedAt(def, x, z)) return
    b.cyl(0.47, 0.47, 1.26, x, 0.63, z, '#0f1013', 6)
    for (let t = 0; t < 3; t++) tube(b, x, t * 0.42 + 0.03, z, x, (t + 1) * 0.42 - 0.03, z, 0.52, t === 1 && (i + side) % 2 === 0 ? paint[(Math.floor(i / 6) + side) % 4] : t === 2 ? '#2a2622' : '#1c1e24', 6)
    b.cyl(0.52, 0.52, 0.02, x, 1.27, z, '#2a2622', 6)
    b.cyl(0.26, 0.26, 0.02, x, 1.285, z, '#07080a', 6)
  })
  const tin = ['#8a5a3a', '#5f7f7a', '#b7a98a', '#7a4630', '#6e7480', '#6e5238']
  const said = ['MUD', 'NO SOAP', 'DIRT', 'OOZE', 'MUDDY', 'YUCK']
  wallRun(def, 1.25, 2.3, (x, z, ry, len, side, i) => {
    if (blockedAt(def, x, z)) return
    const q = noise2(i * 3.7 + side * 11, side * 5.3 + 2)
    const h = 2.0 + q * 1.3
    const sn = Math.sin(ry)
    const cs = Math.cos(ry)
    sbox(b, len - 0.05, h, 0.08, x, h / 2, z, tin[(i * 5 + side * 3 + Math.floor(q * 4)) % tin.length], 0.3, ry, (q - 0.5) * 0.12)
    sbox(b, 0.16, h + 0.4, 0.16, x - (len / 2) * cs - sn * 0.14, (h + 0.4) / 2, z + (len / 2) * sn - cs * 0.14, '#5c432c', 0, ry)
    // Now and then: a board he stole from the wash, or something he wrote himself.
    const k = i + side * 7
    if (k % 9 === 4) {
      plane(b, len - 0.3, 0.9, x + sn * 0.07, 1.75, z + cs * 0.07, '#d9d6cc', ry)
      c.logo(len - 0.6, x + sn * 0.09, 1.75, z + cs * 0.09, ry)
    } else if (k % 5 === 2) {
      c.sign(said[k % said.length], len - 0.4, 0.8, x + sn * 0.07, 1.7 + (q - 0.5) * 0.4, z + cs * 0.07, { ry, bg: 'none', fg: ['#efe4c8', '#e9b53a', '#c9a0ff'][k % 3], border: '#1c1008', px: 96 })
    }
  })
}

// ------------------------------------------------------------------ the two places

const tmpC = new Color()

/** Flat town land out to the hills. */
function lotLand(def: ArenaDef, theme: Theme): Height {
  return (x, z) => {
    const d = outside(def, x, z)
    if (d < 150) return 0
    return (noise2(x / theme.hillScale + 2, z / theme.hillScale + 9) * 2 - 0.6) * theme.hills * Math.min(1, (d - 150) / 90)
  }
}

/** The quarry: a ledge behind the wall, a face, a bench, a second face, the rim; a niche for Muddy and the haul road out. */
function pitLand(def: ArenaDef, theme: Theme): Height {
  const B = PIT_BANK
  return (x, z) => {
    const d = outside(def, x, z)
    if (d <= 0) return 0
    const rough = noise2(x / 7 + 4, z / 7 + 8) - 0.5
    const fine = noise2(x / 2.6 + 1, z / 2.6 + 3) - 0.5
    const dd = d + rough * 1.1
    let h = B.benchY * smoothstep(B.ledge, B.face1, dd) + (B.rimY - B.benchY) * smoothstep(B.bench, B.face2, dd)
    h += fine * 0.7 * smoothstep(B.ledge, B.ledge + 2, d) + rough * 1.4 * smoothstep(B.face2 - 2, B.face2 + 6, d)
    // Past the rim the land rolls away.
    h += (noise2(x / theme.hillScale + 2, z / theme.hillScale + 9) - 0.4) * 7 * smoothstep(B.face2, B.face2 + 60, d)
    // Muddy's niche in the north face.
    const niche = Math.hypot(x * 0.85, z + def.halfD + 9.5)
    h *= smoothstep(11.5, 22, niche)
    // The haul road: a cut climbing out to the south.
    if (z > def.halfD) {
      const road = clamp((z - def.halfD - 4) * 0.5, 0, B.rimY + 1)
      const k = smoothstep(5.5, 11.5, Math.abs(x))
      h = Math.min(h, road) * (1 - k) + h * k
    }
    return Math.max(0, h)
  }
}

export function buildArenaMeshes(course: Course, theme: Theme, sink: PropSink): CourseMeshes {
  const def = course.arena!
  const pit = def.id === 'mudpit'
  const group = new Group()
  const disposables: { dispose(): void }[] = []
  const W = def.halfW
  const D = def.halfD

  // The floor.
  const cw = 2048
  const [cv, g] = canvas(cw, Math.round((cw * D) / W))
  const s = cw / (W * 2)
  const paint: Paint = { g, s, X: (x) => (x + W) * s, Z: (z) => (z + D) * s, r: makeRng(pit ? 77 : 31), def }
  if (pit) paintPit(paint)
  else paintLot(paint, sink.logo)
  const floorTex = toTexture(cv)
  floorTex.anisotropy = 8
  const floorGeo = new PlaneGeometry(W * 2, D * 2).rotateX(-Math.PI / 2)
  const grain = grainTexture(pit)
  grain.repeat.set((W * 2) / 3, (D * 2) / 3)
  const floorMat = new MeshLambertMaterial({ map: floorTex, aoMap: grain, aoMapIntensity: 1.5 })
  disposables.push(floorTex, floorGeo, floorMat, grain)
  group.add(new Mesh(floorGeo, floorMat))

  // The land.
  const heightAt = pit ? pitLand(def, theme) : lotLand(def, theme)
  const base = new Color(theme.ground)
  const mud = new Color('#5a3d22')
  const bench = new Color('#86694a')
  const colourAt = (x: number, z: number, h: number, out: Color) => {
    if (!pit) {
      out.copy(base)
      return
    }
    const d = outside(def, x, z)
    const B = PIT_BANK
    if (h < 0.35) out.copy(mud)
    else if (d < B.face2 + 2) out.copy(bench).multiplyScalar(0.86 + noise2(x / 5, z / 5) * 0.28)
    else out.copy(bench).lerp(base, smoothstep(B.face2, B.face2 + 30, d))
  }
  const landTex = groundTexture(theme)
  const rockTex = pit ? strataTexture() : null
  disposables.push(landTex)
  if (rockTex) disposables.push(rockTex)
  buildLand(def, heightAt, colourAt, pit ? 1.6 : 12, pit ? 26 : 96, landTex, rockTex, group, disposables)

  // What is laid on the land round the lot: pavements, the street and its lines, the neighbours' yards.
  if (!pit) {
    const q = new Quads()
    const lay = (x0: number, z0: number, x1: number, z1: number, tint: string, y = 0) => {
      tmpC.set(tint)
      q.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], x0 / 5, z1 / 5, x1 / 5, z0 / 5, tmpC.r, tmpC.g, tmpC.b)
    }
    const asphalt = '#5a5a68'
    const walk = '#b3b0a8'
    lay(-150, 50, 150, 66, asphalt)
    lay(-150, 44, 150, 50, walk)
    lay(-150, 66, 150, 72, walk)
    lay(-8, D + 0.9, 8, 44, asphalt)
    for (let x = -146; x < 150; x += 9) lay(x, 57.86, x + 4.5, 58.14, '#f2c230', 0.012)
    for (const z of [50.5, 65.3]) lay(-150, z, 150, z + 0.16, '#e9e6d8', 0.012)
    for (let i = 0; i < 7; i++) lay(-7 + i * 2.1, 50.6, -5.9 + i * 2.1, 53.4, '#e9e6d8', 0.012)
    // North: the wash's own yard. East: the neighbours'. West: where the crowd stands.
    lay(-62, -112, 62, -D - 0.9, asphalt)
    // The lane the cars wait in, and the staff's bays.
    for (const z of [-44.4, -49]) lay(-58, z, -11, z + 0.16, '#f2c230', 0.012)
    for (let x = -56; x < -12; x += 7) lay(x, -46.9, x + 2.6, -46.7, '#e9e6d8', 0.012)
    for (let x = 16; x <= 52; x += 3) lay(x, -62, x + 0.14, -56.5, '#e9e6d8', 0.012)
    for (let x = 16; x <= 52; x += 3) lay(x, -76, x + 0.14, -70.5, '#e9e6d8', 0.012)
    for (let z = -40; z < 42; z += 3) lay(W + 2, z, W + 7, z + 0.14, '#e9e6d8', 0.012)
    lay(W + 0.9, -D - 0.9, 100, 44, '#63636f')
    lay(-86, -D - 0.9, -W - 0.9, 44, '#8f8f82')
    lay(-150, 72, 150, 96, '#77776f')
    const geo = q.build()
    const mat = new MeshLambertMaterial({ map: landTex, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    disposables.push(geo, mat)
    group.add(new Mesh(geo, mat))
  }

  // The wall, the blocks and the scenery.
  const ctx = makeCtx(sink, 0, 0, 0, 0, 1, undefined, 0, (k) => noise2(k * 7.31, k * 3.17))
  if (pit) pitWall(def, ctx)
  else lotWall(def, ctx, theme)
  const b = sink.solid
  def.blocks.forEach((bl, i) => {
    if (bl.look === 'none') return
    if (bl.look) {
      addProp(sink, bl.look as PropKind, bl.x, 0, bl.z, bl.turn ?? 0, 1, bl.text, bl.seed ?? i)
      return
    }
    // A block with no look of its own: a crate.
    b.box(bl.w, bl.h, bl.d, bl.x, bl.h / 2, bl.z, bl.kind === 'wall' ? '#d9d6cc' : '#c49a5a')
    b.box(bl.w + 0.1, 0.2, bl.d + 0.1, bl.x, bl.h, bl.z, RED)
  })
  ;(def.props ?? []).forEach((q, i) => {
    addProp(sink, q.kind, q.x, heightAt(q.x, q.z), q.z, q.turn ?? 0, q.scale ?? 1, q.text, q.seed ?? i)
  })

  return {
    group,
    animated: [],
    heightAt,
    dispose: () => {
      for (const d of disposables) d.dispose()
    },
  }
}
