// The battle arenas' own props: the Vacuum Lot's wash building, canopies and stations, and
// everything Muddy has dragged into his pit.
// An arena places one as 'arena.<name>' (tracks/arenas.ts; see ../propkit.ts for what a builder
// is handed). The ones that are an arena's blocks stand ON the block's middle and are exactly its
// size, so what a kart bounces off is what it sees: the size is in each one's comment.
import type { Batch, Tint } from '../batch'
import { awning, flag, pick, plane, sbox, tone, tube, vehicle, walls, wedge, windows } from '../propkit'
import type { PropBuilder, PropCtx, VehicleKind } from '../propkit'

const WHITE = '#f4f6fa'
const RED = '#e02b2b'
const BLUE = '#1f6fd6'
const NAVY = '#1b4fb0'
const YELLOW = '#f2c230'
const STEEL = '#8b949e'
const DARK = '#3a3f4a'
const TYRE = '#1c1e24'
const LAMP = '#fff1b8'
const UP = -Math.PI / 2
const DOWN = Math.PI / 2

// Muddy's colours.
const MUD = '#6b4526'
const MUD_DARK = '#4a2e18'
const MUD_LIGHT = '#8f6238'
const MUD_WET = '#38220f'
const SLUDGE = '#241a12'
const RUST = ['#8a4a2a', '#7a3d22', '#9a5a30', '#6d4a3a', '#5d6a4a', '#74583a'] as const
const TIMBER = '#6e5238'
const PURPLE = '#6a3fa0'
const MUSTARD = '#d9a520'

function flat(b: Batch, w: number, d: number, x: number, y: number, z: number, tint: Tint, ry = 0): void {
  plane(b, w, d, x, y, z, tint, ry, UP)
}

/** A kerbed island: a concrete kerb with a bed let into its top. */
function kerbed(b: Batch, w: number, d: number, h: number, bed: Tint): void {
  sbox(b, w, h, d, 0, h / 2, 0, '#c9c6bc', 0.2)
  flat(b, w - 0.5, d - 0.5, 0, h + 0.02, 0, bed)
}

/** Tyres stacked at (x, z) from y0: `n` of radius r, each `h` thick, taking the tints in turn, capped and with a hole down the top. */
function tyres(b: Batch, x: number, z: number, y0: number, n: number, r: number, h: number, tints: readonly Tint[], seg = 8, k = 0): void {
  b.cyl(r * 0.9, r * 0.9, n * h, x, y0 + (n * h) / 2, z, '#101216', seg)
  for (let i = 0; i < n; i++) tube(b, x, y0 + i * h + 0.03, z, x, y0 + (i + 1) * h - 0.03, z, r, tints[(i + k) % tints.length], seg)
  b.cyl(r * 0.5, r * 0.5, 0.03, x, y0 + n * h + 0.01, z, '#07080a', 6)
}

/** A fire in something: three flames that glow, and a skin over them that flickers. */
function flames(c: PropCtx, x: number, y: number, z: number, size = 1, k = 0): void {
  const g = c.glow
  // A hot heart, and tongues of different heights leaning their own ways.
  g.ball(0.36 * size, 0.3 * size, 0.36 * size, x, y + 0.12 * size, z, '#fff1a8', 0)
  const tongues: [number, number, number, number, string][] = [
    [0, 0, 1.0, 0.26, '#ffb52e'],
    [0.16, 0.08, 0.7, 0.2, '#ff8a1e'],
    [-0.14, 0.1, 0.82, 0.19, '#ffd65a'],
    [0.04, -0.17, 0.6, 0.18, '#ff6a1a'],
    [-0.05, -0.02, 0.5, 0.13, '#fff6c8'],
  ]
  for (const [ox, oz, h, r, tint] of tongues) g.cone(r * size, h * size, x + ox * size, y + (0.1 + h / 2) * size, z + oz * size, tint, 5, oz * 0.9, 0, -ox * 0.9)
  const phase = c.r(k + 71) * 6
  c.sway(
    (w) => {
      w.cone(0.2 * size, 1.25 * size, x + 0.06 * size, y + 0.85 * size, z, '#ffc94a', 4)
      w.cone(0.15 * size, 0.9 * size, x - 0.18 * size, y + 0.62 * size, z + 0.12 * size, '#ffe27a', 4)
      w.cone(0.13 * size, 0.8 * size, x + 0.2 * size, y + 0.55 * size, z - 0.13 * size, '#ffab3a', 4)
    },
    (lx, ly) => {
      const up = Math.max(0, (ly - y - 0.2 * size) / (1.2 * size))
      return [0.2 * size * up, 0.26 * size * up, 0.14 * size * up, phase + lx * 5, 12]
    },
  )
}

/** An oil drum with a fire in it. */
function drum(c: PropCtx, x: number, z: number, y = 0, k = 0): void {
  const b = c.b
  b.cyl(0.42, 0.42, 1.0, x, y + 0.5, z, pick(c, RUST, k + 3), 8)
  for (const v of [0.3, 0.7]) tube(b, x, y + v - 0.03, z, x, y + v + 0.03, z, 0.45, '#3a2a20', 8)
  b.cyl(0.36, 0.36, 0.02, x, y + 1.01, z, '#120a06', 8)
  flames(c, x, y + 0.95, z, 1, k)
}

/**
 * A board Muddy has painted: crooked planks, the words in dripping paint. All of it is one
 * painted face (so it can hang as crooked as he left it), with plain planks on its back.
 */
function scrawl(c: PropCtx, text: string, w: number, h: number, x: number, y: number, z: number, ry: number, k = 0): void {
  const inks = ['#f3ead2', '#f2c230', '#f3ead2', '#e9703a', '#cfe86a'] as const
  const ink = inks[Math.abs(k) % inks.length]
  const tilt = ((Math.abs(k) * 37) % 9) / 100 - 0.04
  const ph = 192
  const pw = Math.min(512, Math.round((ph * w) / h / 4) * 4)
  const planks = (g: CanvasRenderingContext2D, cw: number, ch: number, words: boolean) => {
    g.save()
    g.translate(cw / 2, ch / 2)
    g.rotate(words ? tilt : -tilt)
    const bw = cw * 0.9
    const bh = ch * 0.8
    const rows = 3
    for (let i = 0; i < rows; i++) {
      const jog = ((i * 53 + Math.abs(k) * 17) % 9) - 4
      g.fillStyle = ['#7a5a3c', '#6a4c30', '#84643f'][(i + Math.abs(k)) % 3]
      g.fillRect(-bw / 2 + jog, -bh / 2 + (bh / rows) * i, bw - Math.abs(jog), bh / rows - 3)
      g.fillStyle = 'rgba(40,24,12,0.35)'
      for (let s = 0; s < 5; s++) g.fillRect(-bw / 2 + jog + ((s * 97 + i * 31) % 80) * (bw / 100), -bh / 2 + (bh / rows) * i + 6 + ((s * 13) % 5) * 5, bw * 0.16, 2)
      g.fillStyle = '#2a1a10'
      for (const e of [-1, 1]) g.fillRect((e * bw) / 2 - e * 14 - 3 + jog, -bh / 2 + (bh / rows) * (i + 0.5) - 3, 6, 6)
    }
    if (words) {
      const lines = text.split('\n')
      let size = Math.floor((bh * 0.86) / lines.length)
      g.font = `900 ${size}px "Arial Black", Impact, system-ui, sans-serif`
      let widest = 0
      for (const l of lines) widest = Math.max(widest, g.measureText(l).width)
      if (widest > bw * 0.88) size = Math.floor((size * bw * 0.88) / widest)
      g.textBaseline = 'middle'
      lines.forEach((line, li) => {
        g.font = `900 ${size}px "Arial Black", Impact, system-ui, sans-serif`
        const total = g.measureText(line).width
        let px = -total / 2
        const py = (li - (lines.length - 1) / 2) * size * 1.02
        for (let i = 0; i < line.length; i++) {
          const ch1 = line[i]
          const cwid = g.measureText(ch1).width
          const q = (i * 7 + li * 3 + Math.abs(k)) % 5
          g.save()
          g.translate(px + cwid / 2, py + (q - 2) * size * 0.035)
          g.rotate((q - 2) * 0.045)
          g.textAlign = 'center'
          g.lineWidth = Math.max(3, size * 0.1)
          g.strokeStyle = '#1c1008'
          g.lineJoin = 'round'
          g.strokeText(ch1, 0, 0)
          g.fillStyle = ink
          g.fillText(ch1, 0, 0)
          g.restore()
          // A run of paint under some of the letters.
          if (ch1 !== ' ' && q % 2 === 0) {
            g.fillStyle = ink
            g.fillRect(px + cwid * 0.4, py + size * 0.3, Math.max(2, size * 0.06), size * (0.25 + q * 0.07))
          }
          px += cwid
        }
      })
    }
    g.restore()
  }
  const sn = Math.sin(ry)
  const cs = Math.cos(ry)
  c.art(`scrawl:${text}:${k}`, pw, ph, (g, cw, ch) => planks(g, cw, ch, true), w, h, x + sn * 0.03, y, z + cs * 0.03, ry)
  c.art(`scrawlback:${k % 3}:${pw}`, pw, ph, (g, cw, ch) => planks(g, cw, ch, false), w, h, x - sn * 0.03, y, z - cs * 0.03, ry + Math.PI)
}

// ================================================================== THE VACUUM LOT

/**
 * The exit end of the wash tunnel, standing 6 m into the lot from its north wall: the mouth lit
 * in every colour, the lobby to one side and the sign tower at the other, and the tunnel's long
 * hall running off behind. The block is 26 x 6 m.
 */
const washExit: PropBuilder = (c) => {
  const b = c.b
  const g = c.glow
  const F = 3
  const MW = 4.3
  const MH = 5.6
  const WH = 8.2
  // The lobby (driver's left as he comes out), the mouth's frame, and the wing under the tower.
  const lobby = walls(b, 7.9, WH, 6, '#eef1f4', -9.05, 0)
  windows(c, lobby.front, -2.45, 2.45, 2.3, 2.05, 3.2, 3, 1, { lit: 1, frame: NAVY, bars: true })
  windows(c, lobby.left, -1.6, 1.6, 2.3, 1.8, 3.2, 2, 2, { lit: 1, frame: NAVY, bars: true })
  c.sign('UNLIMITED WASH CLUB', 7.3, 1.0, -9.05, 5.0, F + 0.07, { bg: NAVY, fg: '#ffffff' })
  windows(c, lobby.front, -2.6, 2.6, 6.5, 1.5, 1.2, 4, 6, { lit: 0.7, frame: NAVY })
  sbox(b, 8.1, 0.55, 6.2, -9.05, WH + 0.1, 0, RED, 0)
  const wing = walls(b, 7.9, WH, 6, NAVY, 9.05, 0)
  sbox(b, 8.1, 0.55, 6.2, 9.05, WH + 0.1, 0, RED, 0)
  sbox(b, 3.5, 3.3, 0.16, 6.95, 3.4, F + 0.06, '#15171c', 0)
  c.sign('THANK YOU\nSHINE ON', 3.3, 2.9, 6.95, 3.4, F + 0.16, { bg: '#15171c', fg: '#ffb84a', px: 128 })
  for (const u of [-1.15, 0, 1.15]) g.box(0.8, 0.16, 0.08, 6.95 + u, 5.6, F + 0.05, '#ffb84a')
  windows(c, wing.right, -1.6, 1.6, 2.3, 1.8, 3.2, 2, 3, { lit: 0.8 })
  // Over the mouth: the way out, in neon. The company's name stands on the roof above it.
  sbox(b, MW * 2 + 1.6, WH + 1.2 - MH, 6, 0, (WH + 1.2 + MH) / 2, 0, WHITE, 0.05)
  sbox(b, MW * 2 + 1.8, 0.55, 6.2, 0, WH + 1.3, 0, BLUE, 0)
  c.sign('EXPRESS TUNNEL', 8.4, 1.5, 0, MH + 2.0, F + 0.07, { bg: WHITE, fg: RED, px: 96 })
  awning(b, { x: 0, z: F, ry: 0 }, 0, MH + 0.16, MW * 2 + 1.4, 1.7, 0.5, [BLUE, WHITE], 6)
  for (const s of [-1, 1]) {
    sbox(b, 0.8, MH, 6, s * (MW + 0.4), MH / 2, 0, WHITE, 0.1)
    g.box(0.26, MH - 0.2, 0.12, s * (MW + 0.16), MH / 2, F + 0.07, '#39e6ff')
    g.box(0.14, MH - 0.2, 0.12, s * (MW + 0.56), MH / 2, F + 0.07, '#ff4fd8')
  }
  g.box(MW * 2 + 0.6, 0.26, 0.12, 0, MH - 0.02, F + 0.07, '#ff4fd8')
  // The roof sign: the name, 13 m of it, on a frame with lamps along its foot.
  const SY = WH + 4.6
  sbox(b, 13.6, 5.1, 0.3, 0, SY, -0.4, '#f6f4ee', 0)
  sbox(b, 14.0, 0.34, 0.5, 0, SY + 2.7, -0.4, RED, 0)
  sbox(b, 14.0, 0.34, 0.5, 0, SY - 2.7, -0.4, BLUE, 0)
  c.logo(13.0, 0, SY, -0.22)
  c.logo(13.0, 0, SY, -0.58, Math.PI)
  for (const u of [-5.6, -1.9, 1.9, 5.6]) {
    tube(b, u, WH + 1.2, -0.7, u, SY - 2.6, -0.5, 0.12, STEEL, 4)
    tube(b, u, WH + 1.2, -2.6, u, SY + 1.5, -0.55, 0.08, STEEL, 4)
    g.box(0.7, 0.16, 0.26, u, SY - 3.0, 0.5, LAMP)
    tube(b, u, SY - 2.8, -0.3, u, SY - 3.0, 0.5, 0.04, DARK, 3)
  }
  // The sign tower.
  const TH = 19
  const tw = walls(b, 4.4, TH, 4.6, WHITE, 10.95, 0.78)
  sbox(b, 4.5, 0.6, 4.7, 10.9, TH + 0.3, 0.8, RED, 0)
  g.box(3.8, 0.4, 4.0, 10.9, TH + 0.8, 0.8, LAMP)
  b.cyl(0.05, 0.08, 4, 10.9, TH + 3, 0.8, STEEL, 4)
  g.box(0.26, 0.26, 0.26, 10.9, TH + 5.1, 0.8, '#ff3a2a')
  c.logo(3.9, tw.front.x, TH - 1.7, tw.front.z + 0.06)
  c.logo(3.9, tw.left.x - 0.06, TH - 1.7, tw.left.z, -Math.PI / 2)
  c.logo(3.9, tw.right.x + 0.06, TH - 1.7, tw.right.z, Math.PI / 2)
  c.sign('FREE\nVACUUMS', 3.6, 2.3, 10.9, TH - 4.4, tw.front.z + 0.06, { bg: RED, fg: '#ffffff', px: 128 })
  c.sign('FREE\nVACUUMS', 3.6, 2.3, tw.left.x - 0.06, TH - 4.4, tw.left.z, { ry: -Math.PI / 2, bg: RED, fg: '#ffffff', px: 128 })
  for (let i = 0; i < 4; i++) for (const u of [-1.2, 0, 1.2]) g.box(0.24, 0.9, 0.08, 10.9 + u, WH + 1.5 + i * 1.25, tw.front.z + 0.05, i % 2 ? '#ff4fd8' : '#39e6ff')

  // The hall behind: two walls and a roof round the tunnel, a ribbon of lit glass down each side.
  const HL = 44
  const HH = 7.6
  const hz = -F - HL / 2
  for (const s of [-1, 1]) {
    sbox(b, 4.7, HH, HL, s * (MW + 2.35), HH / 2, hz, '#e9edf2', 0.12)
    const ry = (s * Math.PI) / 2
    const fx = s * (MW + 4.72)
    plane(g, HL - 4, 2.0, fx, 3.9, hz, '#8fe9ff', ry)
    for (let i = 0; i < 10; i++) plane(b, 0.3, 2.0, fx + s * 0.02, 3.9, hz - HL / 2 + 4 + i * 4, NAVY, ry)
    plane(b, HL, 0.6, fx + s * 0.01, HH - 0.6, hz, RED, ry)
  }
  sbox(b, MW * 2, HH - MH, HL, 0, (HH + MH) / 2, hz, '#dfe3e8', 0)
  for (const z of [-12, -24, -36]) sbox(b, 2.4, 1.0, 2.0, 2.5, HH + 0.5, z, '#9aa3ad', 0.1)

  // Inside the tunnel: its own light. Arches of colour going away, brushes, a car on its way out.
  const TL = 33
  const tz = F - 0.1 - TL / 2
  plane(g, TL, MH, -MW + 0.02, MH / 2, tz, '#12426a', Math.PI / 2)
  plane(g, TL, MH, MW - 0.02, MH / 2, tz, '#12426a', -Math.PI / 2)
  plane(g, MW * 2, TL, 0, MH - 0.02, tz, '#0c2c50', 0, DOWN)
  flat(g, MW * 2, TL, 0, 0.03, tz, '#2a5f8c')
  plane(g, MW * 2, MH, 0, MH / 2, tz - TL / 2, '#ff6ad5')
  const arch = ['#39e6ff', '#ff4fd8', '#5a8bff', '#5dff8a', '#ffe45c', '#ff7a4f', '#39e6ff']
  arch.forEach((tint, i) => {
    const z = 1.4 - i * 4.5
    for (const s of [-1, 1]) g.box(0.34, MH - 0.3, 0.34, s * (MW - 0.4), (MH - 0.3) / 2, z, tint)
    g.box(MW * 2 - 0.5, 0.34, 0.34, 0, MH - 0.45, z, tint)
  })
  for (const s of [-1, 1]) {
    g.cyl(0.9, 0.9, 4.0, s * 3.0, 2.2, -1.2, '#2f74e6', 9)
    for (const y of [1.0, 2.1, 3.2]) g.cyl(0.94, 0.94, 0.4, s * 3.0, y, -1.2, '#e6453a', 9)
  }
  for (const u of [-1.8, 0, 1.8]) b.cyl(0.6, 0.45, 0.8, u, MH - 0.5, 2.1, '#9aa3ad', 8)
  // The mitter curtain, swinging.
  c.sway(
    (w) => {
      for (let i = 0; i < 10; i++) plane(w, 0.66, 2.3, -3.15 + i * 0.7, MH - 1.5, 0.4, [BLUE, RED, WHITE][i % 3])
    },
    (lx, ly) => [0, 0, (MH - 0.3 - ly) * 0.34, lx * 1.3, 2.6],
  )
  vehicle(c, 'suv', 0.2, -7.4, 0, '#d9dde6', 3)
  for (const s of [-1, 1]) plane(g, 0.42, 0.22, 0.2 + s * 0.7, 0.84, -5.02, '#fff6c8')
  // Suds on the threshold.
  for (let i = 0; i < 8; i++) b.ball(0.35 + c.r(i) * 0.3, 0.22, 0.3 + c.r(i + 9) * 0.25, -3.6 + i * 1.03, 0.12, 2.3 + c.r(i + 20) * 0.9, '#f8fbff')
  // What hangs in the mouth.
  c.sign('EXIT', 2.6, 0.7, 0, MH - 0.95, F - 0.2, { bg: '#16a34a', fg: '#ffffff' })
  sbox(b, 2.7, 0.78, 0.1, 0, MH - 0.95, F - 0.27, '#0f1115', 0)
}

/**
 * A vacuum canopy to drive under, 17 x 9 m: a roof with a lit soffit on two columns 10 m apart
 * (the columns, 1.3 m square with their vacuums, are the arena's blocks).
 */
const canopy: PropBuilder = (c) => {
  const b = c.b
  const g = c.glow
  const H = 4.6
  for (const s of [-1, 1]) {
    const x = s * 5
    sbox(b, 1.3, 0.5, 1.3, x, 0.25, 0, YELLOW, 0.15)
    for (const u of [-0.45, 0.45]) plane(b, 0.3, 0.5, x + u, 0.25, 0.66, '#15171c')
    sbox(b, 0.46, H, 0.46, x, H / 2, 0, NAVY, 0.15)
    // Two vacuums at its foot, their hoses up to the boom and back down.
    for (const t of [-1, 1]) {
      b.cyl(0.26, 0.26, 1.2, x, 1.1, t * 0.42, '#c9d2da', 7)
      b.cyl(0.28, 0.28, 0.12, x, 1.76, t * 0.42, RED, 7)
      tube(b, x, 1.8, t * 0.42, x + s * 0.2, 4.2, t * 2.4, 0.05, '#22262e', 4)
      tube(b, x + s * 0.2, 4.2, t * 2.4, x + s * 0.5, 2.5, t * 3.1, 0.05, '#22262e', 4)
      sbox(b, 0.14, 0.3, 0.14, x + s * 0.5, 2.36, t * 3.1, YELLOW, 0)
      // The boom the hose hangs from.
      tube(b, x, H - 0.2, 0, x + s * 0.2, 4.25, t * 2.6, 0.07, NAVY, 4)
    }
    sbox(b, 0.4, 0.4, 8.6, x, H + 0.2, 0, NAVY, 0)
  }
  sbox(b, 16.6, 0.36, 0.5, 0, H + 0.2, 0, NAVY, 0)
  // The roof: a blue deck with the name on it for whoever looks down, a white fascia with a red line, light under its edge.
  sbox(b, 17, 0.2, 9, 0, H + 0.74, 0, BLUE, 0)
  for (const t of [-1, 1]) flat(b, 17, 0.7, 0, H + 0.86, t * 3.3, WHITE)
  c.sign('MIGHTY WASH', 9.5, 2.4, 0, H + 0.86, 0, { rx: UP, bg: BLUE, fg: '#ffffff', px: 96 })
  for (const s of [-1, 1]) sbox(b, 1.4, 0.5, 1.4, s * 6.2, H + 1.05, 0, '#9aa3ad', 0.1)
  plane(b, 17, 9, 0, H + 0.42, 0, '#dfe5ec', 0, DOWN)
  for (const t of [-1, 1]) {
    const ry = t > 0 ? 0 : Math.PI
    plane(b, 17, 0.62, 0, H + 0.55, t * 4.5, WHITE, ry)
    plane(b, 17, 0.14, 0, H + 0.36, t * 4.52, RED, ry)
    c.sign('FREE VACUUMS', 5.4, 0.5, 0, H + 0.58, t * 4.53, { ry, bg: WHITE, fg: RED })
    g.box(16.6, 0.07, 0.07, 0, H + 0.26, t * 4.42, '#ff5a48')
    // Strips of light in the soffit.
    plane(g, 13.5, 0.5, 0, H + 0.4, t * 2.3, '#fff6dc', 0, DOWN)
  }
  for (const s of [-1, 1]) {
    const ry = (s * Math.PI) / 2
    plane(b, 9, 0.62, s * 8.5, H + 0.55, 0, WHITE, ry)
    plane(b, 9, 0.14, s * 8.52, H + 0.36, 0, RED, ry)
    c.logo(1.9, s * 8.53, H + 0.56, 0, ry)
  }
  // A bay number hangs over each lane.
  for (let i = 0; i < 4; i++) {
    const n = Math.abs(c.seed) * 4 + i + 1
    const x = -6.4 + (i < 2 ? i : i + 1.33) * 3.2
    for (const t of [-1, 1]) c.sign(String(n), 0.7, 0.5, x, H + 0.05, t * 3.6, { ry: t > 0 ? 0 : Math.PI, bg: NAVY, fg: '#ffffff' })
  }
}

/** A lamp island, 2.4 m square: a kerb with hazard stripes, a bed of gravel, a two-armed lamp. seed 1 leaves the lamp off for whatever else stands there. */
const lampIsland: PropBuilder = (c) => {
  const b = c.b
  kerbed(b, 2.4, 2.4, 0.4, '#8a7f6a')
  for (let k = 0; k < 4; k++) {
    const ry = (k * Math.PI) / 2
    const sn = Math.sin(ry)
    const cs = Math.cos(ry)
    for (const u of [-0.8, 0, 0.8]) plane(b, 0.4, 0.3, u * cs + sn * 1.21, 0.2, -u * sn + cs * 1.21, u === 0 ? '#15171c' : YELLOW, ry)
  }
  if (Math.abs(c.seed) % 2 === 1) return
  b.cyl(0.09, 0.15, 8.6, 0, 4.7, 0, DARK, 6)
  for (const s of [-1, 1]) {
    tube(b, 0, 8.6, 0, s * 1.7, 9.0, 0, 0.05, DARK, 4)
    sbox(b, 0.8, 0.14, 0.34, s * 1.9, 8.95, 0, DARK, 0)
    plane(c.glow, 0.66, 0.26, s * 1.9, 8.87, 0, LAMP, 0, DOWN)
  }
  b.ball(0.5, 0.45, 0.5, 0.55, 0.6, 0.5, '#5d7f4a')
  b.ball(0.42, 0.36, 0.42, -0.6, 0.55, -0.45, '#6a8a52')
}

/** The island the pylon sign stands on, 10 x 4.4 m against the south wall: a kerb, a bed, lights on the sign. */
const pylonIsland: PropBuilder = (c) => {
  const b = c.b
  kerbed(b, 10, 4.4, 0.4, '#6f6250')
  for (const u of [-4, -2, 0, 2, 4]) plane(b, 0.9, 0.3, u, 0.2, 2.21, u % 4 === 0 ? YELLOW : '#15171c')
  for (const s of [-1, 1]) {
    b.ball(0.9, 0.6, 0.8, s * 3.9, 0.7, 0.9, '#5d7f4a')
    b.ball(0.6, 0.45, 0.6, s * 2.6, 0.6, 1.3, '#6a8a52')
    sbox(b, 0.3, 0.25, 0.3, s * 1.6, 0.52, 1.5, DARK, 0)
    plane(c.glow, 0.22, 0.22, s * 1.6, 0.66, 1.5, LAMP, 0, UP)
  }
  c.sign('ENTER', 1.6, 0.5, -4.1, 1.6, 2.0, { bg: '#16a34a', fg: '#ffffff' })
  c.sign('EXIT', 1.6, 0.5, 4.1, 1.6, 2.0, { bg: RED, fg: '#ffffff' })
  for (const u of [-4.1, 4.1]) sbox(b, 0.1, 1.5, 0.1, u, 0.95, 1.94, STEEL, 0)
}

/** Three cars parked side by side with their noses to the wall, 7.6 x 4.8 m. One has its brake lights on. */
const parkedTrio: PropBuilder = (c) => {
  const kinds: VehicleKind[] = ['car', 'suv', 'car', 'suv']
  const k = Math.abs(c.seed)
  for (let i = 0; i < 3; i++) {
    const x = -2.55 + i * 2.55
    vehicle(c, kinds[(i + k) % 4], x, 0.05, Math.PI, undefined, k * 5 + i)
    sbox(c.b, 1.8, 0.16, 0.3, x, 0.08, -2.25, '#d9d6cc', 0)
  }
  const lit = -2.55 + (k % 3) * 2.55
  for (const s of [-1, 1]) plane(c.glow, 0.32, 0.18, lit + s * 0.64, 0.74, 2.42, '#ff2a1a')
}

/** One car at the vacuums, its nose along +z: 2.2 x 4.8 m. */
const vacCar: PropBuilder = (c) => {
  const k = Math.abs(c.seed)
  vehicle(c, k % 2 ? 'suv' : 'car', 0, 0, 0, undefined, k)
  // A floor mat hung on its door, and the hose left lying.
  sbox(c.b, 0.06, 0.6, 0.8, 1.02, 0.95, -0.3, '#22262e', 0)
  tube(c.b, 1.05, 0.06, -1.6, 1.0, 0.06, 1.2, 0.05, '#22262e', 4)
}

/** The vending wall, 9 x 3.2 m against a wall: three lit machines and the mat cleaner under a roof. */
const vendStation: PropBuilder = (c) => {
  const b = c.b
  const g = c.glow
  sbox(b, 9, 0.2, 3.2, 0, 0.1, 0, '#c9c6bc', 0.2)
  sbox(b, 9, 3.4, 0.3, 0, 1.7, -1.45, WHITE, 0.1)
  const machines: [string, string, string][] = [
    ['TOWELS', NAVY, '#ffffff'],
    ['AIR\nFRESH', RED, '#ffffff'],
    ['COLD\nDRINKS', '#12a3b8', '#ffffff'],
  ]
  machines.forEach(([name, bg, fg], i) => {
    const x = -3.3 + i * 1.5
    sbox(b, 1.25, 2.1, 0.9, x, 1.25, -0.8, tone(bg, 0.75), 0.1)
    plane(g, 1.05, 1.0, x, 1.1, -0.34, '#dff6ff')
    c.sign(name, 1.05, 0.7, x, 1.95, -0.34, { bg, fg, px: 96 })
    plane(b, 0.5, 0.16, x, 0.42, -0.34, '#15171c')
  })
  // The mat cleaner, and a bin.
  sbox(b, 1.9, 1.5, 1.0, 2.0, 0.95, -0.8, '#8f98a3', 0.15)
  plane(b, 1.5, 0.14, 2.0, 1.2, -0.29, '#15171c')
  c.sign('MAT CLEANER', 1.7, 0.4, 2.0, 1.45, -0.29, { bg: YELLOW, fg: '#15171c' })
  b.cyl(0.36, 0.3, 1.0, 3.7, 0.7, -0.6, '#2f5d4f', 8)
  // The roof, light under it.
  for (const u of [-4.2, 4.2]) sbox(b, 0.16, 3.5, 0.16, u, 1.75, 1.2, STEEL, 0)
  sbox(b, 9.2, 0.2, 3.3, 0, 3.6, 0, BLUE, 0)
  plane(b, 9.2, 0.5, 0, 3.4, 1.66, RED)
  c.sign('VENDING', 3.0, 0.42, 0, 3.4, 1.68, { bg: RED, fg: '#ffffff' })
  plane(g, 7.6, 0.4, 0, 3.48, 0.2, '#fff6dc', 0, DOWN)
}

/** The air and water station, 9 x 3.2 m against a wall: the attendant's booth, the air tower, towel bins, cones. */
const airStation: PropBuilder = (c) => {
  const b = c.b
  const g = c.glow
  sbox(b, 9, 0.2, 3.2, 0, 0.1, 0, '#c9c6bc', 0.2)
  const booth = walls(b, 3.2, 2.7, 2.4, WHITE, -2.6, -0.3, 0.2)
  windows(c, booth.front, -0.7, 0.7, 1.75, 1.1, 1.2, 2, 4, { lit: 1, frame: NAVY })
  windows(c, booth.right, 0, 0, 1.75, 1.3, 1.2, 1, 5, { lit: 1, frame: NAVY })
  sbox(b, 3.6, 0.2, 2.9, -2.6, 3.0, -0.2, BLUE, 0)
  c.sign('ATTENDANT', 2.6, 0.42, -2.6, 2.6, 0.93, { bg: NAVY, fg: '#ffffff' })
  // The air and water tower.
  sbox(b, 0.9, 2.2, 0.7, 0.6, 1.3, -0.9, YELLOW, 0.12)
  c.sign('AIR\nWATER', 0.8, 0.8, 0.6, 1.9, -0.54, { bg: '#15171c', fg: YELLOW, px: 96 })
  plane(g, 0.4, 0.26, 0.6, 1.25, -0.54, '#9fe0ff')
  tube(b, 0.95, 1.3, -0.7, 1.4, 0.3, 0.2, 0.04, RED, 4)
  // Towel bins and a stack of cones.
  for (const [x, tint] of [[2.2, BLUE], [3.1, RED], [2.65, WHITE]] as const) b.cyl(0.4, 0.34, 0.95, x, 0.68, x === 2.65 ? 0.1 : -0.7, tint, 8)
  for (let i = 0; i < 4; i++) b.cone(0.2, 0.7, 3.9, 0.55 + i * 0.16, -0.5, '#ff6a1a', 6)
  flat(b, 0.5, 0.5, 3.9, 0.22, -0.5, '#ff6a1a')
}

// ================================================================== MUDDY'S PIT

/** A retaining wall of one kind of junk along a line, `len` long, centred at (x, z) and facing ry. */
function retaining(c: PropCtx, kind: number, len: number, x: number, z: number, ry: number, k: number): void {
  const b = c.b
  const sn = Math.sin(ry)
  const cs = Math.cos(ry)
  const at = (u: number, out: number): [number, number] => [x + u * cs + out * sn, z - u * sn + out * cs]
  switch (kind % 4) {
    case 0: {
      // Tyres, three high.
      const n = Math.round(len / 1.1)
      for (let i = 0; i < n; i++) {
        const [px, pz] = at(-len / 2 + (i + 0.5) * (len / n), -0.55)
        tyres(b, px, pz, 0, 3, 0.55, 0.42, [TYRE, i % 3 === 0 ? MUSTARD : '#2a2622', TYRE], 6, i)
      }
      break
    }
    case 1: {
      // Planks of all lengths, nailed to two rails.
      const n = Math.round(len / 0.95)
      for (let i = 0; i < n; i++) {
        const u = -len / 2 + (i + 0.5) * (len / n)
        const h = 1.4 + c.r(k + i) * 1.0
        const [px, pz] = at(u, -0.1)
        sbox(b, 0.84, h, 0.12, px, h / 2, pz, [TIMBER, '#7d6044', '#5c432c'][i % 3], 0.2, ry, 0, (c.r(k + i + 40) - 0.5) * 0.12)
      }
      for (const y of [0.5, 1.2]) {
        const [px, pz] = at(0, -0.22)
        sbox(b, len, 0.14, 0.1, px, y, pz, '#4a3524', 0, ry)
      }
      break
    }
    case 2: {
      // Sheets of tin.
      const n = Math.round(len / 2.2)
      const tin = ['#8a5a3a', '#5f7f7a', '#b7a98a', '#7a4630', '#6e7480'] as const
      for (let i = 0; i < n; i++) {
        const u = -len / 2 + (i + 0.5) * (len / n)
        const h = 1.7 + c.r(k + i) * 0.9
        const [px, pz] = at(u, -0.1)
        sbox(b, len / n - 0.06, h, 0.08, px, h / 2, pz, pick(c, tin, k + i * 3), 0.25, ry, (c.r(k + i + 9) - 0.5) * 0.14)
        const [qx, qz] = at(u - len / n / 2, -0.24)
        sbox(b, 0.14, h + 0.3, 0.14, qx, (h + 0.3) / 2, qz, TIMBER, 0, ry)
      }
      break
    }
    default: {
      // Road barriers he has carried off, planks on top.
      const n = Math.round(len / 2.2)
      for (let i = 0; i < n; i++) {
        const u = -len / 2 + (i + 0.5) * (len / n)
        const [px, pz] = at(u, -0.32)
        const tint = i % 2 ? '#b9b2a2' : '#a8543a'
        sbox(b, len / n - 0.05, 0.4, 0.62, px, 0.2, pz, tint, 0.2, ry)
        sbox(b, len / n - 0.05, 0.6, 0.3, px, 0.7, pz, tint, 0, ry)
        const h = 0.5 + c.r(k + i) * 0.7
        sbox(b, len / n - 0.3, h, 0.1, px, 1.0 + h / 2, pz, [TIMBER, '#5c432c'][i % 2], 0.1, ry, 0, (c.r(k + i + 5) - 0.5) * 0.1)
      }
    }
  }
}

/**
 * A corner of the pit, 11 m square: a bank of mud slumped against the quarry behind a retaining
 * wall. Its open corner is at the prop's (+x, +z). seed picks what the wall is made of and what
 * is stuck in the mud.
 */
const mudCorner: PropBuilder = (c) => {
  const b = c.b
  const k = Math.abs(c.seed)
  retaining(c, k, 11, 0, 5.5, 0, k * 11)
  retaining(c, k, 11, 5.5, 0, Math.PI / 2, k * 11 + 50)
  // The bank.
  b.ball(6.4, 4.6, 6.4, -1.8, 0.1, -1.8, MUD, 1, k)
  b.ball(3.0, 2.0, 3.2, 1.9, 0.5, 1.6, MUD_DARK, 1, k + 1)
  b.ball(2.6, 1.7, 2.4, 2.4, 0.4, -2.4, MUD_LIGHT, 0, k + 2)
  b.ball(2.4, 1.6, 2.6, -2.6, 0.5, 2.5, MUD_DARK, 0, k + 3)
  // Mud coming over the top of the wall.
  for (let i = 0; i < 4; i++) {
    const u = -3.6 + i * 2.4 + c.r(i + 3)
    b.ball(0.9, 0.5, 0.5, u, 1.25 + c.r(i) * 0.4, 5.3, MUD_WET, 0, i)
    sbox(b, 0.3, 1.0, 0.1, u + 0.2, 0.75, 5.56, MUD_WET, 0)
    b.ball(0.5, 0.5, 0.9, 5.3, 1.3 + c.r(i + 7) * 0.4, u, MUD_WET, 0, i)
  }
  switch (k % 4) {
    case 0:
      // Tyres sunk in it, and a warning.
      for (let i = 0; i < 5; i++) tyres(b, -1.5 + c.r(i + 30) * 5, -1 + c.r(i + 40) * 5, 2.2 + c.r(i + 50) * 1.6, 1, 0.75, 0.5, [TYRE], 8)
      scrawl(c, 'KEEP\nOUT', 3.0, 2.0, 2.2, 4.4, 2.6, Math.PI / 4, 3)
      tube(b, 2.2, 1.5, 2.5, 2.2, 3.6, 2.5, 0.1, TIMBER, 4)
      break
    case 1:
      // A car on its nose.
      vehicle(c, 'car', 0.6, 0.8, Math.PI / 4 + 0.3, RUST[1], 4, 3.5)
      drum(c, 3.2, 3.2, 1.9, 1)
      break
    case 2:
      // Brushes he took from the wash.
      for (let i = 0; i < 3; i++) {
        const x = -0.5 + i * 1.8
        const z = 2.2 - i * 1.5
        b.cyl(0.6, 0.6, 3.6, x, 4.0 + i * 0.2, z, i % 2 ? '#b03a30' : '#2a5fb8', 8, 0.25, i, 0.2)
        b.cyl(0.1, 0.1, 5, x, 4.0 + i * 0.2, z, STEEL, 5, 0.25, i, 0.2)
      }
      scrawl(c, 'MINE\nNOW', 2.8, 1.9, 3.2, 3.5, 3.2, Math.PI / 4, 1)
      tube(b, 3.2, 1.2, 3.1, 3.2, 2.8, 3.1, 0.1, TIMBER, 4)
      break
    default:
      // Fires, and a wreck's wheels.
      drum(c, 2.6, 0.2, 2.0, 2)
      drum(c, 0.2, 2.8, 2.2, 3)
      for (let i = 0; i < 3; i++) tyres(b, 3.4 - i * 0.2, 3.4 - i * 0.3, 1.6 + i * 0.5, 1, 0.7, 0.5, [i === 1 ? PURPLE : TYRE], 8)
  }
}

/**
 * Muddy's seat, the block 18 x 7 m against the north wall, and Muddy over it: a glob of mud
 * 19 m high in a niche of the quarry, crowned with a tyre, a board in one fist and a wash brush
 * in the other. His eyes are lit.
 */
const muddyThrone: PropBuilder = (c) => {
  const b = c.b
  const g = c.glow
  // The seat's front: tractor tyres two high, mud over the top of them.
  const big = [TYRE, '#2a2622']
  for (let i = 0; i < 9; i++) tyres(b, -8 + i * 2, 2.5, 0, 2, 1.0, 0.62, i % 4 === 1 ? [MUSTARD, TYRE] : i % 4 === 3 ? [TYRE, PURPLE] : big, 8, i)
  for (const s of [-1, 1]) for (const z of [0.5, -1.5]) tyres(b, s * 8, z, 0, 2, 1.0, 0.62, big, 8)
  b.ball(8.3, 3.2, 4.3, 0, 0.5, -0.9, MUD, 1)
  for (let i = 0; i < 5; i++) {
    const x = -6.4 + i * 3.2
    b.ball(1.3, 0.8, 0.9, x, 1.25, 2.7, MUD_WET, 0, i)
    sbox(b, 0.34, 1.0, 0.1, x + 0.3, 0.7, 3.52, MUD_WET, 0)
  }
  // Muddy.
  const cz = -11
  b.ball(9.6, 6.6, 8.2, 0, 4.6, cz, MUD_DARK, 2)
  b.ball(7.5, 7.3, 6.7, 0, 10.6, cz + 0.4, MUD, 2, 0.4)
  b.ball(1.5, 1.8, 1.5, 0.7, 18.5, cz + 0.6, MUD, 1)
  b.ball(2.6, 1.3, 1.6, -3.1, 15.4, cz + 4.6, MUD_LIGHT, 0)
  // Drips down his front, a lump or two.
  for (let i = 0; i < 6; i++) {
    const a = -1.2 + i * 0.48
    b.ball(1.1 + c.r(i) * 0.6, 2.0 + c.r(i + 3) * 1.2, 0.9, Math.sin(a) * 8.6, 2.6, cz + Math.cos(a) * 7.4, i % 2 ? MUD : MUD_WET, 0, i)
  }
  // The face: lit eyes under heavy brows, a crooked grin with two teeth.
  for (const s of [-1, 1]) {
    g.ball(1.55, 1.8, 1.0, s * 2.7, 12.3, cz + 6.1, '#fff3d6', 1)
    g.ball(0.78, 0.92, 0.5, s * 2.5, 11.8, cz + 6.9, '#22130a', 1)
    g.ball(0.2, 0.2, 0.2, s * 2.5 - 0.25, 12.2, cz + 7.3, '#ffffff', 0)
    sbox(b, 3.9, 0.95, 1.1, s * 2.9, 14.35, cz + 5.7, '#2b170c', 0, 0, 0.25, s * 0.4)
    b.ball(0.85, 0.6, 0.6, s * 3.95, 8.85 + (s > 0 ? 0.35 : 0), cz + 5.9, '#3a120c', 0)
  }
  b.ball(4.0, 1.05, 0.95, 0, 8.1, cz + 6.75, '#3a120c', 1)
  // Wet where the light catches him.
  b.ball(2.2, 1.0, 0.7, -3.6, 16.1, cz + 3.6, MUD_LIGHT, 0, 0.4)
  b.ball(1.6, 2.4, 0.6, -6.0, 6.2, cz + 5.6, MUD_LIGHT, 0, 0.2)
  b.ball(1.0, 0.6, 0.5, 4.6, 15.2, cz + 3.9, MUD_LIGHT, 0)
  sbox(b, 0.95, 0.95, 0.5, -1.3, 8.75, cz + 7.35, '#fff3d6', 0)
  sbox(b, 0.9, 0.85, 0.5, 1.0, 8.8, cz + 7.35, '#f1e4c0', 0)
  // The crown: a tyre, with cones for its points.
  tube(b, 0.1, 16.3, cz + 0.4, 0.3, 17.5, cz + 0.5, 3.75, TYRE, 10)
  tube(b, 0.15, 16.7, cz + 0.42, 0.25, 17.1, cz + 0.48, 3.82, MUSTARD, 10)
  for (let i = 0; i < 5; i++) {
    const a = -1.0 + i * 0.5
    b.cone(0.42, 1.5, 0.2 + Math.sin(a) * 3.5, 18.2, cz + 0.45 + Math.cos(a) * 3.5, '#ff6a1a', 6)
  }
  // One arm up with his board, the other down on the seat with a brush from the wash.
  tube(b, -7.2, 8.6, cz + 1.6, -11.4, 9.2, cz + 4.6, 1.35, MUD, 7)
  tube(b, -11.4, 9.2, cz + 4.6, -11.0, 13.4, cz + 6.6, 1.2, MUD, 7)
  b.ball(1.5, 1.5, 1.5, -11.4, 9.2, cz + 4.6, MUD, 0)
  b.ball(1.7, 1.7, 1.7, -11.0, 13.6, cz + 6.6, MUD_DARK, 0)
  tube(b, -11.0, 12.0, cz + 6.9, -11.0, 21.2, cz + 6.9, 0.2, TIMBER, 5)
  scrawl(c, c.text ?? "MUDDY'S\nPIT", 7.6, 4.4, -11.0, 18.8, cz + 7.15, 0.12, 6)
  tube(b, 7.2, 8.4, cz + 1.6, 11.2, 6.0, cz + 5.6, 1.35, MUD, 7)
  tube(b, 11.2, 6.0, cz + 5.6, 9.8, 3.4, cz + 9.6, 1.2, MUD, 7)
  b.ball(1.5, 1.5, 1.5, 11.2, 6.0, cz + 5.6, MUD, 0)
  b.ball(1.7, 1.6, 1.7, 9.8, 3.5, cz + 9.6, MUD_DARK, 0)
  tube(b, 9.6, 2.0, cz + 9.9, 11.4, 11.6, cz + 9.4, 0.16, STEEL, 5)
  for (let i = 0; i < 4; i++) {
    const t0 = 0.42 + i * 0.14
    const t1 = t0 + 0.14
    tube(b, 9.6 + 1.8 * t0, 2.0 + 9.6 * t0, cz + 9.9 - 0.5 * t0, 9.6 + 1.8 * t1, 2.0 + 9.6 * t1, cz + 9.9 - 0.5 * t1, 0.85, i % 2 ? '#c43a30' : '#2a66c8', 8)
  }
  // His banners on two towers of tyres, a fire on each.
  for (const s of [-1, 1]) {
    const x = s * 13.4
    tyres(b, x, cz + 5.4, -3, 10, 1.5, 0.9, [TYRE, '#2a2622', TYRE, s > 0 ? PURPLE : MUSTARD], 8)
    drum(c, x, cz + 5.4, 6.0, s + 5)
    flag(c, x, 5.4, cz + 7.0, 2.4, 3.6, [PURPLE, MUSTARD, PURPLE], 0, 3, 4, 0.25)
  }
}

/**
 * A drain out of the quarry wall, the block 3.4 x 6 m: a concrete pipe on cradles, its mouth at
 * the prop's +z, sludge running out of it.
 */
const drainPipe: PropBuilder = (c) => {
  const b = c.b
  const k = Math.abs(c.seed)
  const Y = 2.2
  b.cyl(1.5, 1.5, 17, 0, Y, -5.5, '#a39c8c', 10, Math.PI / 2)
  b.cyl(1.24, 1.24, 0.06, 0, Y, 3.0, '#0c0806', 10, Math.PI / 2)
  for (const z of [2.3, -1.8]) b.cyl(1.66, 1.66, 0.6, 0, Y, z, '#bcb5a4', 10, Math.PI / 2)
  for (const z of [1.6, -1.6]) sbox(b, 3.4, 1.5, 1.0, 0, 0.75, z, '#8f8b80', 0.25)
  for (const u of [-0.6, 0, 0.6]) tube(b, u, Y - 1.15, 3.06, u, Y + 1.15, 3.06, 0.06, RUST[0], 4)
  // Streaks down the pipe, moss on its top.
  plane(b, 1.2, 1.5, 0.4, 1.4, 3.04, SLUDGE)
  b.ball(1.0, 0.25, 1.6, 0.2, Y + 1.45, 0.5, '#55683a', 0)
  // What runs out: a tongue of sludge over the lip and down, shivering.
  b.ball(0.9, 0.4, 0.7, 0, Y - 1.1, 2.9, SLUDGE, 0)
  sbox(b, 1.3, 1.2, 0.2, 0, 0.6, 3.08, SLUDGE, 0)
  c.sway(
    (w) => {
      for (const [u, wd] of [[-0.42, 0.34], [0, 0.5], [0.42, 0.34]]) plane(w, wd, 1.2, u, 0.62, 3.2, u === 0 ? '#5b4630' : '#3d2c1c')
    },
    (lx, ly) => [0, ly > 0.6 ? 0.16 : -0.1, 0, lx * 7 + k, 9],
  )
  scrawl(c, k % 2 ? 'FRESH\nOOZE' : 'MUD\nONLY', 2.2, 1.5, 0, Y + 2.5, 1.2, 0, k + 2)
  tube(b, 0, Y + 1.4, 1.1, 0, Y + 2.2, 1.1, 0.08, TIMBER, 4)
}

/**
 * The gate at the foot of the haul road, the block 10 x 4 m: wrecked cars stacked across the
 * way in, and Muddy's board hung over them between two poles.
 */
const junkGate: PropBuilder = (c) => {
  const b = c.b
  vehicle(c, 'car', -2.5, 0, Math.PI / 2, RUST[0], 1)
  vehicle(c, 'suv', 2.4, 0.1, -Math.PI / 2, RUST[3], 2)
  vehicle(c, 'car', 0.1, 0, Math.PI / 2 + 0.22, RUST[4], 3, 1.5)
  for (const s of [-1, 1]) {
    tube(b, s * 4.8, -3, -1.2, s * 5.1, 11.4 + s * 0.4, -1.2, 0.3, TIMBER, 6)
    tyres(b, s * 4.2, 1.2, 0, 2, 0.7, 0.5, [TYRE, s > 0 ? MUSTARD : PURPLE], 8)
    flag(c, s * 5.1, 11.3 + s * 0.4, -1.1, 2.6, 1.6, [PURPLE, MUSTARD, PURPLE], s > 0 ? 0 : Math.PI, 4, 3, 0.3)
    tube(b, s * 3.6, 10.7 + s * 0.3, -1.2, s * 3.7, 9.6, -1.1, 0.04, STEEL, 3)
    drum(c, s * 4.3, -0.9, 0, s + 3)
  }
  tube(b, -5.1, 10.6, -1.2, 5.1, 11.4, -1.2, 0.22, TIMBER, 5)
  scrawl(c, c.text ?? "MUDDY'S PIT", 9.2, 3.4, 0, 8.0, -1.05, 0, 0)
  b.ball(2.2, 0.7, 1.2, -1, 0.2, 1.3, MUD_WET, 0)
}

/** A tower of tractor tyres, 2.4 m across, with Muddy's flag in it (seed 1: a fire on top instead). */
const tyreTower: PropBuilder = (c) => {
  const b = c.b
  const k = Math.abs(c.seed)
  tyres(b, 0, 0, 0, 5, 1.18, 0.56, [TYRE, '#2a2622', k % 2 ? PURPLE : MUSTARD, TYRE, '#2a2622'], 10)
  b.ball(1.0, 0.3, 1.0, 0.2, 2.75, 0.1, MUD_WET, 0)
  if (k % 2) drum(c, 0, 0, 2.8, k)
  else {
    tube(b, 0, 2.4, 0, 0.3, 6.4, 0.1, 0.07, TIMBER, 4)
    flag(c, 0.3, 6.3, 0.1, 2.2, 1.3, [PURPLE, MUSTARD, PURPLE], 0.6, 4, 3, 0.3)
  }
}

/** A wrecked kart sunk in the mud, 2.2 x 3.6 m, its nose along +z. */
const wreck: PropBuilder = (c) => {
  const b = c.b
  const k = Math.abs(c.seed)
  const col = k % 2 ? '#3f7f86' : '#7a4fa8'
  b.ball(1.05, 0.3, 1.75, 0, 0.05, 0, MUD_WET, 0)
  sbox(b, 1.15, 0.3, 2.8, 0, 0.46, 0, col, 0.2, 0, -0.1, 0.14)
  wedge(b, 0.95, 0.34, 0.8, 0.05, 0.22, 1.35, tone(col, 1.15), Math.PI)
  sbox(b, 0.7, 0.75, 0.16, -0.05, 0.9, -0.55, '#22262e', 0, 0, -0.3, 0.14)
  sbox(b, 0.8, 0.5, 0.6, -0.08, 0.82, -1.1, '#5a5d64', 0.2, 0, 0, 0.14)
  for (const s of [-1, 1]) tube(b, s * 0.25 - 0.08, 0.9, -1.3, s * 0.35 - 0.1, 1.2, -1.75, 0.07, STEEL, 4)
  // Three wheels still on, one lying where it fell.
  for (const [x, y, z] of [[-0.82, 0.38, 1.05], [0.82, 0.5, 1.05], [-0.82, 0.4, -1.1]]) b.cyl(0.4, 0.4, 0.34, x, y, z, TYRE, 8, 0, 0, Math.PI / 2)
  b.cyl(0.4, 0.4, 0.34, 0.72, 0.19, -1.3, TYRE, 8)
  // The wheel and its column, the roll bar, the number.
  tube(b, 0, 0.6, 0.6, -0.02, 1.1, 0.15, 0.04, STEEL, 4)
  b.cyl(0.24, 0.24, 0.05, -0.02, 1.12, 0.13, '#15171c', 8, -0.9)
  for (const s of [-1, 1]) tube(b, s * 0.4 - 0.06, 0.6, -0.75, s * 0.3 - 0.1, 1.55, -0.8, 0.05, STEEL, 4)
  tube(b, -0.4, 1.55, -0.8, 0.2, 1.55, -0.8, 0.05, STEEL, 4)
  c.sign(k % 2 ? '7' : '13', 0.5, 0.4, 0.05, 0.62, 1.78, { bg: YELLOW, fg: '#15171c' })
  b.ball(0.5, 0.2, 0.6, 0.2, 0.62, 0.5, MUD, 0)
}

/** One of Muddy's boards on two crooked posts, 3.2 m wide. text is what it says; seed its paint. */
const mudSign: PropBuilder = (c) => {
  const b = c.b
  const k = Math.abs(c.seed)
  tube(b, -1.2, -2, -0.1, -1.3, 3.5, -0.1, 0.11, TIMBER, 5)
  tube(b, 1.2, -2, -0.1, 1.4, 3.3, -0.1, 0.11, TIMBER, 5)
  scrawl(c, c.text ?? 'KEEP\nOUT', 3.4, 2.2, 0, 2.5, 0.02, 0, k)
}

/** An oil drum with a fire in it. */
const drumFire: PropBuilder = (c) => drum(c, 0, 0, 0, Math.abs(c.seed))

/** The quarry's old excavator, left where it stopped: tracks, a cab, the boom reaching out along +z. */
const excavator: PropBuilder = (c) => {
  const b = c.b
  const paint = '#c79a2a'
  for (const s of [-1, 1]) {
    sbox(b, 0.8, 0.9, 4.6, s * 1.3, 0.45, 0, '#2a2622', 0.2)
    sbox(b, 0.84, 0.3, 4.0, s * 1.3, 0.6, 0, '#3a3530', 0)
  }
  b.cyl(1.2, 1.2, 0.3, 0, 1.05, 0, '#3a3530', 8)
  sbox(b, 2.6, 1.3, 3.4, 0, 1.85, -0.5, paint, 0.2)
  sbox(b, 2.5, 0.9, 1.3, 0, 2.5, -1.9, tone(paint, 0.8), 0.1)
  sbox(b, 1.1, 1.5, 1.5, -0.7, 3.2, 0.5, tone(paint, 1.05), 0.1)
  plane(b, 0.9, 0.9, -0.7, 3.3, 1.26, '#27304a')
  plane(b, 1.2, 0.9, -1.26, 3.3, 0.5, '#27304a', -Math.PI / 2)
  // The boom, the stick and the bucket.
  tube(b, 0.5, 2.4, 0.9, 0.5, 6.4, 4.2, 0.3, paint, 4)
  tube(b, 0.5, 6.4, 4.2, 0.5, 2.6, 7.2, 0.24, paint, 4)
  tube(b, 0.5, 3.4, 1.4, 0.5, 5.0, 3.4, 0.1, STEEL, 4)
  wedge(b, 1.2, 1.1, 1.3, 0.5, 1.5, 7.3, '#4a433a', Math.PI)
  b.ball(1.2, 0.5, 1.4, 0, 2.7, -0.4, MUD, 0)
}

/** A car the quarry kept: rusted, on its rims, mud over its hood. seed picks which and how rusty. */
const junkCar: PropBuilder = (c) => {
  const k = Math.abs(c.seed)
  const kinds: VehicleKind[] = ['car', 'pickup', 'suv', 'van', 'car']
  vehicle(c, kinds[k % 5], 0, 0, 0, RUST[k % RUST.length], k, -0.25)
  c.b.ball(1.0, 0.4, 1.2, 0.2, 0.75, 1.3, MUD, 0)
  if (k % 2) sbox(c.b, 0.9, 0.5, 0.5, 1.5, 0.25, -0.6, '#8f8b80', 0.2)
}

/**
 * A drain in the top of the quarry's upper face: stands on the rim with its mouth out over the
 * face at +z, and pours down the 10 m to the bench.
 */
const cliffPipe: PropBuilder = (c) => {
  const b = c.b
  const k = Math.abs(c.seed)
  b.cyl(1.0, 1.0, 7, 0, -0.2, -0.4, '#a39c8c', 8, Math.PI / 2)
  b.cyl(0.8, 0.8, 0.06, 0, -0.2, 3.1, '#0c0806', 8, Math.PI / 2)
  b.cyl(1.12, 1.12, 0.5, 0, -0.2, 2.6, '#bcb5a4', 8, Math.PI / 2)
  // The stain it has left down the rock, and the run of sludge on it.
  const top: [number, number, number] = [0, -1.0, 3.1]
  const foot: [number, number, number] = [0, -10.4, 6.6]
  const len = Math.hypot(foot[1] - top[1], foot[2] - top[2])
  const rx = Math.atan2(foot[1] - top[1], foot[2] - top[2])
  sbox(b, 2.0, 0.1, len, 0, (top[1] + foot[1]) / 2 - 0.05, (top[2] + foot[2]) / 2, MUD_WET, 0, 0, -rx)
  sbox(b, 0.8, 0.16, len, 0.1, (top[1] + foot[1]) / 2, (top[2] + foot[2]) / 2, SLUDGE, 0, 0, -rx)
  b.ball(1.6, 0.5, 1.3, 0, foot[1] - 0.1, foot[2] + 0.4, MUD_WET, 0)
  c.sway(
    (w) => {
      for (let i = 0; i < 6; i++) {
        const t = (i + 0.5) / 6
        sbox(w, 0.34, 0.1, len / 7, (i % 2 ? 0.2 : -0.12) + 0.1, top[1] + (foot[1] - top[1]) * t + 0.1, top[2] + (foot[2] - top[2]) * t, i % 2 ? '#5b4630' : '#463322', 0, 0, -rx)
      }
    },
    (_lx, ly) => [0.05, -0.3, 0.16, ly * 1.6 + k, 6],
  )
}

/** 20 m of what fences the quarry's rim, along the prop's x: crooked posts, two wires, a board. */
const rimFence: PropBuilder = (c) => {
  const b = c.b
  const k = Math.abs(c.seed)
  const top: [number, number][] = []
  for (let i = 0; i < 6; i++) {
    const x = -10 + i * 4
    const lean = (c.r(i) - 0.5) * 0.5
    tube(b, x, -1.5, 0, x + lean, 1.7 + c.r(i + 9) * 0.4, (c.r(i + 5) - 0.5) * 0.3, 0.08, TIMBER, 4)
    top.push([x + lean * 0.8, 1.4])
  }
  for (let i = 0; i < 5; i++) {
    for (const v of [0, -0.6]) tube(b, top[i][0], top[i][1] + v, 0, top[i + 1][0], top[i + 1][1] + v, 0, 0.02, '#3a3530', 3)
  }
  if (k % 2 === 0) scrawl(c, 'DANGER\nPIT', 2.2, 1.4, 2, 1.3, 0.1, 0, k + 3)
  else sbox(b, 3.6, 0.3, 0.06, -2, 1.0, 0.05, '#5c432c', 0, 0, 0, 0.12)
}

export const PROPS: Record<string, PropBuilder> = {
  // the vacuum lot
  wash_exit: washExit,
  canopy,
  lamp_island: lampIsland,
  pylon_island: pylonIsland,
  parked_trio: parkedTrio,
  vac_car: vacCar,
  vend_station: vendStation,
  air_station: airStation,
  // Muddy's pit
  mud_corner: mudCorner,
  muddy_throne: muddyThrone,
  drain_pipe: drainPipe,
  junk_gate: junkGate,
  tyre_tower: tyreTower,
  wreck,
  mud_sign: mudSign,
  drum_fire: drumFire,
  excavator,
  junk_car: junkCar,
  cliff_pipe: cliffPipe,
  rim_fence: rimFence,
}
