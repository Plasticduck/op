// The characters' pictures: five atlases cut from the show's sheets, and Muddy, who has no
// sheet yet and is painted here in the same shape (replace him by adding a sheet and a
// CHAR_ART entry; see docs/mighty-kart/NOTES.md).
import { LinearFilter, SRGBColorSpace, TextureLoader } from 'three'
import type { Texture } from 'three'
import { CHAR_ART } from '../art/chars'
import type { CharArt, FaceId, SpriteFrame, ViewId } from '../art/types'
import type { CharId } from '../types'
import { canvas, toTexture } from './textures'

export type ArtSet = Record<CharId, CharArt>

let muddyArt: CharArt | null = null
let muddyCanvas: HTMLCanvasElement | null = null

/** Every character's art for the menus and the HUD (no WebGL needed). */
export function charArt(): ArtSet {
  if (!muddyArt) [muddyCanvas, muddyArt] = paintMuddy()
  return { ...CHAR_ART, muddy: muddyArt }
}

/** How many times loadArtTextures calls `onPart`: once for each atlas it fetches. */
export const ART_PARTS = Object.keys(CHAR_ART).length

/** The atlases as textures, for the drivers in the karts. */
export async function loadArtTextures(onPart?: () => void): Promise<Record<CharId, Texture>> {
  const art = charArt()
  const loader = new TextureLoader()
  const out = {} as Record<CharId, Texture>
  await Promise.all(
    (Object.keys(CHAR_ART) as (keyof typeof CHAR_ART)[]).map(async (id) => {
      const t = await loader.loadAsync(art[id].url)
      onPart?.()
      t.colorSpace = SRGBColorSpace
      t.magFilter = LinearFilter
      t.anisotropy = 4
      // The atlases are black under their clear pixels: premultiplied, a filtered edge stays clean.
      t.premultiplyAlpha = true
      t.needsUpdate = true
      out[id] = t
    }),
  )
  out.muddy = toTexture(muddyCanvas!)
  out.muddy.premultiplyAlpha = true
  return out
}

function frame(x: number, y: number, w: number, h: number, ax: number, ay: number): SpriteFrame {
  return { x, y, w, h, ax, ay }
}

/** Muddy: a glossy glob of mud with a villain's eyebrows, from four sides and in four moods. */
function paintMuddy(): [HTMLCanvasElement, CharArt] {
  const S = 256
  const F = 192
  const [c, g] = canvas(S * 4, S + F)
  const views: ViewId[] = ['front', 'front34', 'side', 'back']
  views.forEach((v, i) => drawMuddy(g, i * S, 0, S, v, 'bold'))
  const faces: FaceId[] = ['happy', 'sad', 'wow', 'bold']
  faces.forEach((f, i) => {
    g.save()
    g.beginPath()
    g.rect(i * F, S, F, F)
    g.clip()
    // A closer crop of the front view.
    drawMuddy(g, i * F - F * 0.22, S - F * 0.3, F * 1.44, 'front', f)
    g.restore()
  })
  const bust = (i: number) => frame(i * S, 0, S, S, S / 2, S - 26)
  const art: CharArt = {
    url: c.toDataURL('image/png'),
    width: c.width,
    height: c.height,
    bust: { front: bust(0), front34: bust(1), side: bust(2), back: bust(3) },
    body: { front: frame(0, 0, S, S, S / 2, S - 8), front34: frame(S, 0, S, S, S / 2, S - 8), side: frame(S * 2, 0, S, S, S / 2, S - 8), back: frame(S * 3, 0, S, S, S / 2, S - 8) },
    faces: { happy: frame(0, S, F, F, F / 2, F / 2), sad: frame(F, S, F, F, F / 2, F / 2), wow: frame(F * 2, S, F, F, F / 2, F / 2), bold: frame(F * 3, S, F, F, F / 2, F / 2) },
  }
  return [c, art]
}

function drawMuddy(g: CanvasRenderingContext2D, ox: number, oy: number, S: number, view: ViewId, face: FaceId): void {
  const u = S / 256
  g.save()
  g.translate(ox, oy)
  g.scale(u, u)
  // The body: a lumpy dome that sags into drips along its foot.
  const body = new Path2D()
  body.moveTo(34, 214)
  body.bezierCurveTo(14, 150, 40, 78, 92, 52)
  body.bezierCurveTo(112, 30, 150, 28, 168, 52)
  body.bezierCurveTo(220, 74, 244, 150, 222, 214)
  body.bezierCurveTo(214, 238, 196, 226, 188, 240)
  body.bezierCurveTo(176, 252, 162, 232, 150, 240)
  body.bezierCurveTo(138, 250, 122, 234, 108, 242)
  body.bezierCurveTo(94, 252, 80, 230, 66, 240)
  body.bezierCurveTo(50, 246, 40, 232, 34, 214)
  body.closePath()
  const grad = g.createRadialGradient(100, 90, 12, 128, 150, 150)
  grad.addColorStop(0, '#b78252')
  grad.addColorStop(0.45, '#7a4b2a')
  grad.addColorStop(1, '#3d2314')
  g.fillStyle = grad
  g.fill(body)
  g.lineWidth = 5
  g.strokeStyle = '#2b170c'
  g.stroke(body)
  g.save()
  g.clip(body)
  // Lumps, darker pools and a wet shine.
  g.fillStyle = 'rgba(40,20,10,0.35)'
  for (const [x, y, rx, ry] of [[70, 190, 26, 14], [176, 176, 30, 16], [128, 216, 40, 12], [198, 120, 14, 20]]) {
    g.beginPath()
    g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
    g.fill()
  }
  g.fillStyle = 'rgba(255,240,215,0.5)'
  g.beginPath()
  g.ellipse(88, 78, 30, 14, -0.6, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = 'rgba(255,240,215,0.28)'
  g.beginPath()
  g.ellipse(58, 132, 9, 24, 0.25, 0, Math.PI * 2)
  g.fill()
  g.restore()
  // A blob on top, like a drip caught mid-fall.
  g.fillStyle = '#7a4b2a'
  g.strokeStyle = '#2b170c'
  g.lineWidth = 4
  g.beginPath()
  g.ellipse(134, 30, 13, 15, 0.2, 0, Math.PI * 2)
  g.fill()
  g.stroke()

  if (view !== 'back') {
    // Where the face sits and how much of it shows.
    const shift = view === 'front' ? 0 : view === 'front34' ? 34 : 78
    const squash = view === 'front' ? 1 : view === 'front34' ? 0.8 : 0.5
    const eye = (cx: number, cy: number, r: number, side: number, show: boolean) => {
      if (!show) return
      g.fillStyle = '#fffdf6'
      g.strokeStyle = '#2b170c'
      g.lineWidth = 4
      g.beginPath()
      g.ellipse(cx, cy, r * squash, r * 1.12, 0, 0, Math.PI * 2)
      g.fill()
      g.stroke()
      g.fillStyle = '#2b1a12'
      g.beginPath()
      const look = face === 'sad' ? 4 : 0
      g.ellipse(cx + (view === 'front' ? -side * 3 : 5) * squash, cy + 2 + look, r * 0.5 * squash, r * 0.58, 0, 0, Math.PI * 2)
      g.fill()
      g.fillStyle = '#ffffff'
      g.beginPath()
      g.arc(cx + (view === 'front' ? -side * 3 : 5) * squash - 3, cy - 4 + look, r * 0.16, 0, Math.PI * 2)
      g.fill()
      // The brow: heavy, and tilted for the mood.
      const tilt = face === 'sad' ? -0.45 : face === 'wow' ? 0 : face === 'happy' ? 0.3 : 0.55
      const lift = face === 'wow' ? -12 : face === 'sad' ? -4 : 2
      g.save()
      g.translate(cx, cy - r * 1.15 + lift)
      g.rotate(-side * tilt)
      g.fillStyle = '#2b170c'
      g.beginPath()
      g.roundRect(-r * 1.1 * squash, -7, r * 2.2 * squash, 14, 7)
      g.fill()
      g.restore()
    }
    const cx = 128 + shift
    eye(cx - 30 * squash, 116, 25, -1, view !== 'side')
    eye(cx + 30 * squash, 116, view === 'front' ? 25 : 22, 1, true)
    // The mouth.
    const mx = cx + (view === 'front' ? 0 : 4)
    const my = 176
    const mw = 44 * squash
    g.strokeStyle = '#2b170c'
    g.lineWidth = 5
    g.lineCap = 'round'
    g.fillStyle = '#3a120c'
    g.beginPath()
    if (face === 'wow') {
      g.ellipse(mx, my, 13 * squash, 17, 0, 0, Math.PI * 2)
      g.fill()
      g.stroke()
    } else if (face === 'sad') {
      g.moveTo(mx - mw, my + 12)
      g.quadraticCurveTo(mx, my - 16, mx + mw, my + 12)
      g.stroke()
    } else {
      // A crooked grin with a couple of teeth.
      g.moveTo(mx - mw, my - 8)
      g.quadraticCurveTo(mx, my + (face === 'bold' ? 34 : 26), mx + mw, my - 14)
      g.quadraticCurveTo(mx, my + 6, mx - mw, my - 8)
      g.closePath()
      g.fill()
      g.stroke()
      g.fillStyle = '#fffdf6'
      g.beginPath()
      g.rect(mx - mw * 0.45, my - 3, 9 * squash, 9)
      g.rect(mx + mw * 0.2, my - 5, 9 * squash, 9)
      g.fill()
    }
  }
  g.restore()
}

/** CSS for showing one frame of an atlas in a box `size` px tall (the menus and the HUD). */
export function frameStyle(art: CharArt, f: SpriteFrame, size: number): { width: string; height: string; backgroundImage: string; backgroundSize: string; backgroundPosition: string; backgroundRepeat: string } {
  const k = size / f.h
  return {
    width: `${Math.round(f.w * k)}px`,
    height: `${size}px`,
    backgroundImage: `url(${art.url})`,
    backgroundSize: `${art.width * k}px ${art.height * k}px`,
    backgroundPosition: `${-f.x * k}px ${-f.y * k}px`,
    backgroundRepeat: 'no-repeat',
  }
}
