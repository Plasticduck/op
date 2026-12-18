// Trackside furniture and the open country: crowds, flags, banners, arrow boards, rails, parked
// cars, farm machinery, signs, trains and things in the sky.
// A track places one as 'side.<name>' (see ../propkit.ts for what a builder is handed, and
// docs/mighty-kart/PROPS.md for the catalogue: sizes, costs, what `text` and `seed` do).
//
// Unless its entry says otherwise a prop here stands ON its origin, looking along +z at the
// road. The ones a driver must read (signs, boards) turn their faces to meet the cars: see
// `against` below.
import type { Batch, Tint } from '../batch'
import { beacon, bunting, cow, crowd, CROWD, door, flag, flagWave, footed, fplane, frustum, glass, lightTower, paintWords, person, pick, plane, sbox, SKIN, strung, tiers, tone, tube, vehicle, walls, wedge, windows, wire } from '../propkit'
import type { PropBuilder, PropCtx, VehicleKind } from '../propkit'

const STEEL = '#8b949e'
const DARK = '#3a3f4a'
const CONCRETE = '#b9b6ac'
const WHITE = '#f4f6fa'
const RED = '#e02b2b'
const BLUE = '#1f6fd6'
const YELLOW = '#f2c230'
const TIMBER = '#7a5a3c'
const UPF = -Math.PI / 2
const SPONSORS = ['MIGHTY WASH', 'SUDS CUP', 'MAXX WAX', 'BUBBLES SODA', "TILLY'S TOWING", "DUSTY'S DINER", 'SUNNY SPEED SHOP', "MUDDY'S MUD FLAPS", 'FOAM & SHINE', 'WASH CLUB'] as const
const AD_BG = [BLUE, RED, WHITE, '#22262e', YELLOW, '#2f7d4f'] as const

/** The turn of a face that the oncoming drivers read. */
const against = (c: PropCtx): number => (-c.flow * Math.PI) / 2

/** The road a spanning prop stands beside: how far its far edge and its middle are along +z. */
function reach(c: PropCtx): { far: number; mid: number; hw: number; off: number } {
  const hw = c.road?.halfW ?? 9
  const off = c.road ? Math.max(1.5, c.road.off) : 3
  return { far: off * 2 + hw * 2, mid: off + hw, hw, off }
}

function flat(c: PropCtx, w: number, d: number, x: number, y: number, z: number, tint: Tint): void {
  plane(c.b, w, d, x, y, z, tint, 0, UPF)
}

/** A board with words on it: a backing panel at (x, y, z) facing ry, and its face. 14 triangles. */
function board(c: PropCtx, text: string, w: number, h: number, x: number, y: number, z: number, ry: number, bg: string, fg: string, px?: number, border?: string): void {
  sbox(c.b, w + 0.12, h + 0.12, 0.1, x, y, z, tone(bg, 0.7), 0, ry)
  c.sign(text, w, h, x + Math.sin(ry) * 0.06, y, z + Math.cos(ry) * 0.06, { ry, bg, fg, px, border })
}

/**
 * A post BEHIND a face that looks along ry: `u` along the face from its middle (which is at
 * x, z), its centre `back` behind the face's middle plane. Never through the face: a post in
 * front of a sign's words is the first thing a driver sees.
 */
function post(c: PropCtx, h: number, ry: number, back: number, u = 0, thick = 0.1, x = 0, z = 0): void {
  sbox(c.b, thick, h, thick, x + u * Math.cos(ry) - Math.sin(ry) * back, h / 2, z - u * Math.sin(ry) - Math.cos(ry) * back, STEEL, 0, ry)
}

/** A painted face on a backing panel: for the signs that are shapes, not words. */
function plate(c: PropCtx, key: string, pw: number, ph: number, paint: (g: CanvasRenderingContext2D, w: number, h: number) => void, w: number, h: number, x: number, y: number, z: number, ry: number): void {
  c.art(key, pw, ph, paint, w, h, x + Math.sin(ry) * 0.04, y, z + Math.cos(ry) * 0.04, ry)
  plane(c.b, w * 0.7, h * 0.7, x - Math.sin(ry) * 0.02, y, z - Math.cos(ry) * 0.02, '#9aa3ad', ry + Math.PI)
}

// ------------------------------------------------------------------ crowds and stands

/** The big covered stand: six tiers of fans under a cantilever roof, ad boards along its foot. text goes on the roof's edge (the logo if none). */
const grandstand: PropBuilder = (c) => {
  const b = c.b
  const w = 26
  const rows = 5
  const rise = 0.85
  const run = 1.4
  const y0 = 1.5
  const zf = -0.5
  const depth = rows * run
  const col = pick(c, [BLUE, RED, '#2f7d4f', '#22262e'] as const, 1)
  // The plinth, ads along it.
  footed(b, w, y0, depth + 0.5, 0, zf - (depth + 0.5) / 2, '#aab1ba', 0.15)
  for (let i = 0; i < 4; i++) {
    const u = -9.6 + i * 6.4
    const bg = AD_BG[(i + Math.floor(c.r(2) * 6)) % AD_BG.length]
    if (i % 2 === 0 && c.sink.logo) {
      fplane(b, { x: 0, z: zf, ry: 0 }, 6.2, 1.2, u, 0.78, WHITE, 0.03)
      c.logo(3.1, u, 0.78, zf + 0.07)
    } else c.sign(SPONSORS[(i * 3 + Math.floor(c.r(3) * 10)) % SPONSORS.length], 6.2, 1.2, u, 0.78, zf + 0.05, { bg, fg: bg === WHITE || bg === YELLOW ? '#22262e' : '#ffffff' })
  }
  tiers(b, w, rows, 0, y0, zf - 0.5, rise, run, '#b9c0c9')
  crowd(c, -w / 2 + 0.6, w / 2 - 0.6, y0, zf - 0.5, rows, rise, run, 10, 0.86, 1.24)
  tube(b, -w / 2, y0 + 1.0, zf - 0.1, w / 2, y0 + 1.0, zf - 0.1, 0.05, STEEL, 3)
  // The roof: columns at the back, rafters reaching forward, a deep painted edge.
  const zb = zf - 0.5 - depth - 0.5
  for (let i = 0; i < 5; i++) {
    const x = -w / 2 + 0.5 + (i * (w - 1)) / 4
    footed(b, 0.36, 10.4, 0.36, x, zb, '#6a7385', 0.15)
    tube(b, x, 10.3, zb, x, 9.45, zf + 0.9, 0.13, '#6a7385', 4)
    tube(b, x, 6.8, zb, x, 9.9, zb + 4.6, 0.08, '#6a7385', 3)
  }
  sbox(b, w + 1.4, 0.2, depth + 3.4, 0, 10.05, (zb + zf + 1.2) / 2, col, 0, 0, 0.09)
  sbox(b, w + 1.4, 1.0, 0.24, 0, 9.3, zf + 1.3, WHITE, 0)
  if (c.text || !c.sink.logo) c.sign(c.text ?? 'MIGHTY WASH', 12, 0.8, 0, 9.3, zf + 1.44, { bg: WHITE, fg: RED })
  else for (const u of [-8, 0, 8]) c.logo(2.4, u, 9.3, zf + 1.44)
  footed(b, w, 10.3, 0.2, 0, zb + 0.3, tone(col, 0.8), 0.15)
  // Wind screens at the ends, and steps up.
  for (const s of [-1, 1]) {
    plane(b, depth, 3.2, s * (w / 2 + 0.02), y0 + rows * rise + 0.4, zf - 0.5 - depth / 2, '#9fc0d8', (s * Math.PI) / 2)
    wedge(b, 1.6, y0, 2.6, s * (w / 2 + 0.8), 0, zf - 1.8, '#9aa1aa', Math.PI)
  }
  for (const u of [-10, 0, 10]) {
    b.cyl(0.05, 0.05, 2.4, u, 11.6, zb + 1, '#c9d2da', 4)
    flag(c, u + 0.05, 12.7, zb + 1, 1.5, 0.9, [RED, WHITE, BLUE], 0, 4, 3, 0.25)
  }
}

/** Open aluminium bleachers, four rows of fans. */
const bleachers: PropBuilder = (c) => {
  const b = c.b
  const w = 12
  const rows = 4
  tiers(b, w, rows, 0, 0.5, -0.4, 0.6, 1.0, '#c3cad1')
  crowd(c, -w / 2 + 0.3, w / 2 - 0.3, 0.5, -0.4, rows, 0.6, 1.0, 20, 0.8, 1.0)
  for (const s of [-1, 1]) {
    tube(b, s * (w / 2), 0, -0.2, s * (w / 2), 4.0, -4.5, 0.06, STEEL, 3)
    tube(b, s * (w / 2), 0, -4.5, s * (w / 2), 4.0, -4.5, 0.06, STEEL, 3)
  }
  tube(b, -w / 2, 4.0, -4.5, w / 2, 4.0, -4.5, 0.05, STEEL, 3)
  tube(b, -w / 2, 3.5, -4.5, w / 2, 3.5, -4.5, 0.04, STEEL, 3)
  sbox(b, w, 0.5, 0.1, 0, 0.25, -0.38, RED, 0)
}

/** A hillside of fans seen from far off: a painted crowd on a grass bank. For the far side of the track. */
const crowdBank: PropBuilder = (c) => {
  const w = 36
  const d = 9
  const rise = 4.5
  wedge(c.b, w, rise, d, 0, 0, -0.5 - d / 2, tone(c.theme.ground, 0.9))
  c.art(
    'bank',
    512,
    128,
    (g, pw, ph) => {
      for (let row = 0; row < 8; row++) {
        for (let s = 0; s < 72; s++) {
          const v = Math.abs(Math.sin(row * 53.1 + s * 17.7) * 9973) % 1
          if (v > 0.8) continue
          g.fillStyle = CROWD[Math.floor(v * 71) % CROWD.length]
          g.fillRect(s * (pw / 72) + 1, row * (ph / 8) + 5, pw / 72 - 2, ph / 8 - 5)
          g.fillStyle = SKIN[Math.floor(v * 37) % SKIN.length]
          g.fillRect(s * (pw / 72) + 2, row * (ph / 8) + 1, pw / 72 - 4, 5)
        }
      }
    },
    w - 1,
    Math.hypot(d, rise) - 0.6,
    0,
    rise / 2 + 0.25,
    -0.5 - d / 2 + 0.12,
    0,
    -(Math.PI / 2 - Math.atan2(rise, d)),
  )
  for (let i = 0; i < 4; i++) {
    const u = -13.5 + i * 9
    board(c, SPONSORS[(i * 3 + Math.floor(c.r(2) * 10)) % SPONSORS.length], 8.4, 1.1, u, 0.6, -0.3, 0, AD_BG[(i + 1) % 6], AD_BG[(i + 1) % 6] === WHITE || AD_BG[(i + 1) % 6] === YELLOW ? '#22262e' : '#ffffff')
  }
}

/** A knot of fans on their feet behind a rope, jumping. */
const spectators: PropBuilder = (c) => {
  const b = c.b
  const n = 9
  c.sway(
    (w) => {
      for (let i = 0; i < n; i++) person(w, -4 + i, 0, -0.9 - (i % 3) * 0.7 - c.r(i) * 0.3, pick(c, CROWD, i + 3), pick(c, SKIN, i + 7), 0, 1.55 + c.r(i + 20) * 0.3)
    },
    (lx) => {
      const q = c.r(Math.round(lx) + 50)
      return [0, 0.08 + q * 0.2, 0, q * 30, 6 + q * 5]
    },
  )
  for (const u of [-5, 0, 5]) sbox(b, 0.1, 1.1, 0.1, u, 0.55, 0, YELLOW, 0)
  tube(b, -5, 1.0, 0, 5, 1.0, 0, 0.035, WHITE, 3)
  tube(b, -5, 0.55, 0, 5, 0.55, 0, 0.035, WHITE, 3)
}

/** The pit building: garages below, a glass lounge and a balcony above, flags on the roof. text goes over the lounge (the logo if none). */
const pitBuilding: PropBuilder = (c) => {
  const b = c.b
  const w = 38
  const d = 10
  const zc = -1.8 - d / 2
  const col = pick(c, [BLUE, RED, '#22262e'] as const, 1)
  const W = walls(b, w, 8.4, d, '#e6e9ee', 0, zc)
  // Six garages: some open, some shuttered, each numbered.
  for (let i = 0; i < 6; i++) {
    const u = -15.5 + i * 6.2
    fplane(b, W.front, 5.2, 3.5, u, 1.75, DARK, 0.04)
    if ((i + Math.floor(c.r(2) * 3)) % 3) {
      fplane(b, W.front, 4.8, 3.3, u, 1.65, '#cfd5dc', 0.08)
      for (let k = 1; k < 4; k++) fplane(b, W.front, 4.8, 0.05, u, k * 0.82, '#9aa3ad', 0.11)
    } else {
      fplane(c.dusk ? c.glow : b, W.front, 4.8, 3.3, u, 1.65, c.dusk ? '#59647a' : '#1c2230', 0.08)
      sbox(b, 1.6, 0.9, 0.7, u - 1, 0.45, W.front.z + 0.6, RED, 0.2)
      b.cyl(0.33, 0.33, 0.9, u + 1.4, 0.45, W.front.z + 0.7, '#1c1e24', 7)
    }
    c.sign(String(i + 1), 0.8, 0.6, u, 3.85, W.front.z + 0.06, { bg: col, fg: '#ffffff' })
  }
  // The balcony and the lounge behind it.
  sbox(b, w + 0.6, 0.25, 2.0, 0, 4.4, -0.9, '#cfd5dc', 0)
  tube(b, -w / 2 - 0.2, 5.5, -0.05, w / 2 + 0.2, 5.5, -0.05, 0.05, STEEL, 3)
  for (let i = 0; i < 9; i++) sbox(b, 0.06, 1.0, 0.06, -w / 2 + (i * w) / 8, 5.0, -0.05, STEEL, 0)
  const [g, glows] = glass(c, 3, 1)
  fplane(b, W.front, w - 1, 2.5, 0, 6.0, DARK, 0.04)
  fplane(glows ? c.glow : b, W.front, w - 1.6, 2.1, 0, 6.0, g, 0.08)
  for (let i = 1; i < 12; i++) fplane(b, W.front, 0.1, 2.1, -w / 2 + 0.8 + (i * (w - 1.6)) / 12, 6.0, DARK, 0.11)
  // The roof: an overhang, a painted edge, the name, three flags.
  sbox(b, w + 1.2, 0.3, d + 3, 0, 8.55, zc + 1, '#dfe3e8', 0)
  sbox(b, w + 1.2, 0.9, 0.2, 0, 8.1, zc + d / 2 + 2.4, col, 0)
  if (c.text || !c.sink.logo) c.sign(c.text ?? 'MIGHTY WASH', 14, 0.7, 0, 8.1, zc + d / 2 + 2.52, { bg: col, fg: '#ffffff' })
  else for (const u of [-12, 0, 12]) c.logo(2.3, u, 8.1, zc + d / 2 + 2.52)
  for (const u of [-14, 0, 14]) {
    b.cyl(0.05, 0.06, 3.4, u, 10.4, zc, '#c9d2da', 4)
    flag(c, u + 0.06, 12.0, zc, 1.9, 1.1, u ? [col, WHITE] : [RED, WHITE, BLUE], 0, 4, u ? 2 : 3, 0.3)
  }
  windows(c, W.right, -2.5, 2.5, 6, 1.6, 1.8, 2, 5)
  windows(c, W.left, -2.5, 2.5, 6, 1.6, 1.8, 2, 6)
  door(c, W.back, 0, 1.2, 2.2, DARK)
}

/** Race control: a tower with a glass cabin on top, and a lit board up its side showing the places. text names the track. */
const timingTower: PropBuilder = (c) => {
  const b = c.b
  const zc = -3.2
  const W = walls(b, 5, 14, 5, '#e6e9ee', 0, zc)
  for (const f of [W.front, W.left, W.right]) for (const v of [3, 7, 11]) fplane(b, f, 0.9, 1.8, f === W.front ? -1.4 : 0, v, c.dusk ? '#27304a' : '#7ba4c2', 0.05)
  // The cabin.
  sbox(b, 8, 0.3, 8, 0, 14.15, zc, '#cfd5dc', 0)
  const K = walls(b, 7.4, 3.0, 7.4, DARK, 0, zc, 14.3, 0)
  const [g, glows] = glass(c, 1, 1)
  for (const f of [K.front, K.left, K.right, K.back]) fplane(glows ? c.glow : b, f, 6.8, 2.0, 0, 15.9, g, 0.06)
  sbox(b, 8.6, 0.35, 8.6, 0, 17.5, zc, BLUE, 0)
  if (c.text) c.sign(c.text, 7, 0.9, 0, 14.75, zc + 3.76, { bg: WHITE, fg: BLUE })
  else c.logo(3.4, 0, 14.4, zc + 3.78)
  b.cyl(0.05, 0.08, 5, 1.5, 20.1, zc, '#c9d2da', 4)
  c.glow.box(0.3, 0.3, 0.3, 1.5, 22.7, zc, '#ff3a2a')
  b.cyl(0.8, 0.8, 0.3, -1.8, 18.2, zc + 1, '#dfe3e8', 8, 1.0)
  // The places board, facing the cars as they come.
  const ry = against(c)
  const bx = -c.flow * 2.56
  sbox(b, 0.3, 10.4, 3.0, bx, 7.6, zc + 0.6, '#15171c', 0)
  c.art(
    'places',
    64,
    256,
    (gg, pw, ph) => {
      gg.fillStyle = '#15171c'
      gg.fillRect(-3, -3, pw + 6, ph + 6)
      const tints = ['#e02b2b', '#1f6fd6', '#f2c230', '#3bb273', '#ff8a3a', '#9b5de5']
      gg.font = '900 30px "Arial Black", Impact, sans-serif'
      gg.textAlign = 'center'
      gg.textBaseline = 'middle'
      for (let i = 0; i < 6; i++) {
        gg.fillStyle = '#ffd23a'
        gg.fillText(String(i + 1), 16, 24 + i * 42)
        gg.fillStyle = tints[i]
        gg.fillRect(32, 8 + i * 42, 26, 30)
      }
    },
    2.6,
    10,
    bx - c.flow * 0.16,
    7.6,
    zc + 0.6,
    ry,
  )
  door(c, W.front, 1.1, 1.0, 2.1, BLUE)
}

/** A scaffold with a television camera and its operator on top. */
const cameraTower: PropBuilder = (c) => {
  const b = c.b
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    tube(b, sx * 1.2, 0, sz * 1.2, sx * 1.2, 6, sz * 1.2, 0.06, STEEL, 4)
    for (const y of [2, 4]) tube(b, sx * 1.2, y, sz * 1.2, -sx * 1.2, y, sz * 1.2, 0.04, STEEL, 3)
  }
  for (const s of [-1, 1]) {
    tube(b, -1.2, 0.1, s * 1.2, 1.2, 2, s * 1.2, 0.03, STEEL, 3)
    tube(b, 1.2, 2, s * 1.2, -1.2, 4, s * 1.2, 0.03, STEEL, 3)
    tube(b, s * 1.2, 0.1, -1.2, s * 1.2, 2, 1.2, 0.03, STEEL, 3)
    tube(b, s * 1.2, 4, -1.2, s * 1.2, 6, 1.2, 0.03, STEEL, 3)
  }
  sbox(b, 2.8, 0.14, 2.8, 0, 6.07, 0, TIMBER, 0)
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) sbox(b, 0.06, 1.0, 0.06, sx * 1.35, 6.6, sz * 1.35, STEEL, 0)
  tube(b, -1.35, 7.1, 1.35, 1.35, 7.1, 1.35, 0.04, STEEL, 3)
  // The camera on its tripod, aimed up the road, and whoever is working it.
  const ry = against(c) * 0.6
  b.cyl(0.05, 0.3, 1.3, 0.3, 6.8, 0.6, DARK, 3)
  sbox(b, 0.4, 0.42, 1.0, 0.3, 7.65, 0.6, '#22262e', 0, ry)
  b.cyl(0.16, 0.2, 0.4, 0.3 + Math.sin(ry) * 0.65, 7.65, 0.6 + Math.cos(ry) * 0.65, DARK, 7, Math.PI / 2, ry)
  person(b, -0.35, 6.14, 0.1, pick(c, CROWD, 1), pick(c, SKIN, 2), ry)
  sbox(b, 2.5, 0.9, 0.06, 0, 1.2, 1.24, WHITE, 0)
  c.sign('TV', 1.2, 0.7, 0, 1.2, 1.29, { bg: WHITE, fg: RED })
}

/** A marshal's post: a little hut on a plinth and a marshal waving a flag. seed picks the flag: yellow, green, blue, chequered. */
const marshalPost: PropBuilder = (c) => {
  const b = c.b
  sbox(b, 3.2, 0.5, 2.6, 0, 0.25, -1.3, CONCRETE, 0.1)
  const W = walls(b, 2.2, 2.2, 1.8, '#ff7a1a', -0.4, -1.5, 0.5)
  fplane(b, W.front, 1.4, 0.9, 0, 1.9, c.dusk ? '#27304a' : '#3b4a5e', 0.05)
  fplane(b, W.front, 2.2, 0.35, 0, 1.0, WHITE, 0.05)
  sbox(b, 2.7, 0.14, 2.3, -0.4, 2.77, -1.5, WHITE, 0)
  person(b, 1.15, 0.5, -0.5, '#ff7a1a', pick(c, SKIN, 1), 0)
  const kind = Math.abs(c.seed) % 4
  const tints = kind === 0 ? [YELLOW] : kind === 1 ? ['#3bb273'] : kind === 2 ? [BLUE] : null
  const ry = against(c) + Math.PI
  tube(b, 1.45, 1.6, -0.4, 1.9, 3.2, -0.2, 0.03, TIMBER, 3)
  flag(c, 1.9, 3.2, -0.2, 1.1, 0.8, tints ?? ((i, j) => ((i + j) % 2 ? '#15171c' : WHITE)), ry, 4, tints ? 2 : 3, 0.3)
}

/** The podium: three steps, a backdrop of logos, a trophy on the top step. */
const podium: PropBuilder = (c) => {
  const b = c.b
  for (const [u, h, n] of [[0, 1.2, '1'], [-2.2, 0.85, '2'], [2.2, 0.6, '3']] as const) {
    sbox(b, 2.2, h, 1.8, u, h / 2, -1.2, WHITE, 0.12)
    c.sign(n, 1.0, Math.min(0.8, h - 0.1), u, h / 2, -0.28, { bg: n === '1' ? YELLOW : n === '2' ? '#c9d2da' : '#c98a4a', fg: '#22262e' })
  }
  sbox(b, 8.4, 4.2, 0.2, 0, 2.1, -2.5, '#22262e', 0)
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 2; j++) {
      const u = -2.7 + i * 2.7
      const v = 1.6 + j * 1.6
      if ((i + j) % 2 && c.sink.logo) {
        plane(b, 2.5, 1.3, u, v, -2.39, WHITE)
        c.logo(2.3, u, v, -2.37)
      } else c.sign(SPONSORS[(i * 2 + j * 3 + 1) % SPONSORS.length], 2.5, 1.3, u, v, -2.38, { bg: (i + j) % 2 ? BLUE : RED, fg: '#ffffff', px: 96 })
    }
  }
  b.cyl(0.14, 0.2, 0.2, 0, 1.3, -1.2, '#e0a526', 6)
  b.cyl(0.24, 0.08, 0.5, 0, 1.65, -1.2, '#f2c230', 7)
  for (const s of [-1, 1]) sbox(b, 0.3, 4.6, 0.3, s * 4.3, 2.3, -2.5, STEEL, 0.1)
}

/** A pop-up tent with a table under it. seed picks its colour; text goes on its valance. */
const tent: PropBuilder = (c) => {
  const b = c.b
  const col = [BLUE, RED, WHITE, YELLOW, '#2f7d4f'][Math.abs(Math.floor(c.r(1) * 5 + c.seed)) % 5]
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) sbox(b, 0.07, 2.3, 0.07, sx * 1.9, 1.15, -2 + sz * 1.9, '#dfe3e8', 0)
  sbox(b, 4.0, 0.36, 4.0, 0, 2.45, -2, col, 0)
  frustum(b, 4.1, 4.1, 1.2, 0, 2.63, -2, col, 0.05)
  if (c.text) c.sign(c.text, 3.4, 0.3, 0, 2.45, 0.02, { bg: col, fg: col === WHITE || col === YELLOW ? '#22262e' : '#ffffff' })
  sbox(b, 2.6, 0.08, 0.9, 0, 0.8, -1.4, WHITE, 0)
  for (const s of [-1, 1]) sbox(b, 0.06, 0.8, 0.8, s * 1.2, 0.4, -1.4, STEEL, 0)
  sbox(b, 0.5, 0.4, 0.4, -0.6, 1.04, -1.4, pick(c, [RED, BLUE, YELLOW] as const, 2), 0.1)
  person(b, 0.5, 0, -2.2, pick(c, CROWD, 3), pick(c, SKIN, 4))
}

/** A food truck with its hatch open. text names it. */
const foodTruck: PropBuilder = (c) => {
  const b = c.b
  const name = c.text ?? pick(c, ['TACOS', 'BARBECUE', 'SNO CONES', 'KETTLE CORN', 'BURRITOS'] as const, 1)
  const col = pick(c, ['#e8c33a', '#5aa9d6', '#d86a1c', '#c8322c', '#3bb273'] as const, 2)
  sbox(b, 6.4, 2.6, 2.3, 0, 1.9, -1.4, col, 0.12)
  sbox(b, 1.7, 1.7, 2.2, 4.0, 1.45, -1.4, col, 0.12)
  plane(b, 1.9, 0.8, 4.86, 1.9, -1.4, '#3b4a5e', Math.PI / 2)
  for (const x of [-2.0, 3.9]) b.cyl(0.42, 0.42, 2.36, x, 0.42, -1.4, '#1c1e24', 7, Math.PI / 2)
  // The hatch, its flap up as an awning, the counter, the menu.
  const [g, glows] = glass(c, 3, 1)
  plane(glows ? c.glow : b, 3.4, 1.2, -0.6, 2.2, -0.23, glows ? g : '#2a2f3a')
  wedge(b, 3.6, 0.5, 1.2, -0.6, 2.85, 0.35, tone(col, 0.8))
  sbox(b, 3.6, 0.08, 0.4, -0.6, 1.55, -0.05, '#dfe3e8', 0)
  c.sign(name, 5.6, 0.55, 0, 3.52, -0.24, { bg: 'none', fg: '#22262e', border: '#ffffff' })
  sbox(b, 6.0, 0.7, 0.1, 0, 3.5, -0.32, tone(col, 1.1), 0)
  board(c, 'MENU', 0.9, 1.3, 2.4, 1.4, -0.2, 0, '#22262e', '#ffd23a')
  person(b, -2.6, 0, 0.9, pick(c, CROWD, 5), pick(c, SKIN, 6), Math.PI)
  person(b, -1.7, 0, 1.3, pick(c, CROWD, 7), pick(c, SKIN, 8), Math.PI)
}

/** A big screen on a truss. text is what it shows (default MIGHTY KART). */
const jumbotron: PropBuilder = (c) => {
  const b = c.b
  const words = c.text ?? 'MIGHTY KART'
  for (const s of [-1, 1]) {
    for (const dz of [-0.5, 0.5]) tube(b, s * 6.6, 0, -1 + dz, s * 6.6, 13.6, -1 + dz, 0.09, STEEL, 4)
    for (let y = 1; y < 13; y += 2.5) tube(b, s * 6.6, y, -1.5, s * 6.6, y + 2.5, -0.5, 0.05, STEEL, 3)
    sbox(b, 1.6, 0.4, 2.2, s * 6.6, 0.2, -1, CONCRETE, 0)
  }
  sbox(b, 13.2, 7.4, 0.7, 0, 9.6, -1, '#15171c', 0)
  c.art(
    `screen:${words}`,
    512,
    288,
    (g, pw, ph) => {
      const gr = g.createLinearGradient(0, 0, 0, ph)
      gr.addColorStop(0, '#1b3f9c')
      gr.addColorStop(1, '#0d1c4a')
      g.fillStyle = gr
      g.fillRect(-3, -3, pw + 6, ph + 6)
      g.fillStyle = '#e02b2b'
      g.fillRect(0, ph * 0.72, pw, ph * 0.06)
      g.save()
      g.translate(pw * 0.06, ph * 0.12)
      paintWords(g, pw * 0.88, ph * 0.5, words, { bg: 'none', fg: '#ffffff', border: '#0a1230' })
      g.restore()
      g.save()
      g.translate(pw * 0.1, ph * 0.8)
      paintWords(g, pw * 0.8, ph * 0.16, 'LAP 2 OF 3', { bg: 'none', fg: '#ffd23a' })
      g.restore()
    },
    12.6,
    7.0,
    0,
    9.6,
    -0.63,
  )
  sbox(b, 13.4, 1.1, 0.5, 0, 5.2, -1, WHITE, 0)
  c.logo(2.8, 0, 5.2, -0.73)
}

// ------------------------------------------------------------------ across the road

/** A cloth banner strung across the road between two poles. text is on it, read from both ways. Needs the road. */
const banner: PropBuilder = (c) => {
  const b = c.b
  const { far, mid } = reach(c)
  const col = pick(c, [BLUE, RED, WHITE, '#22262e'] as const, 1)
  const fg = col === WHITE ? RED : '#ffffff'
  for (const z of [0, far]) {
    b.cyl(0.13, 0.2, 9.4, 0, 4.7, z, '#c9d2da', 6)
    sbox(b, 0.9, 0.3, 0.9, 0, 0.15, z, CONCRETE, 0)
    b.ball(0.22, 0.22, 0.22, 0, 9.5, z, YELLOW)
  }
  const bw = Math.min(far - 2.4, 22)
  wire(b, 0, 9.0, 0, 0, 9.0, far, 0.25, '#dfe3e8', 0.03, 4)
  wire(b, 0, 6.9, 0, 0, 6.9, far, 0.2, '#dfe3e8', 0.03, 4)
  sbox(b, 0.05, 1.9, bw, 0, 7.85, mid, col, 0)
  const text = c.text ?? 'MIGHTY KART'
  for (const s of [-1, 1]) c.sign(text, bw - 0.4, 1.6, s * 0.04, 7.85, mid, { ry: (s * Math.PI) / 2, bg: col, fg, px: 96 })
}

/** The start and finish gantry: steel towers, a truss across the road, the race's name, a chequered band and the start lamps. Needs the road. */
const startGantry: PropBuilder = (c) => {
  const b = c.b
  const { far, mid } = reach(c)
  const text = c.text ?? 'MIGHTY KART'
  // Two lattice towers.
  for (const z of [0, far]) {
    for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) tube(b, sx * 0.6, 0, z + sz * 0.6, sx * 0.6, 9.6, z + sz * 0.6, 0.08, '#dfe3e8', 4)
    for (let y = 0.2; y < 9; y += 2.3) {
      tube(b, -0.6, y, z + 0.6, 0.6, y + 2.3, z + 0.6, 0.04, '#dfe3e8', 3)
      tube(b, 0.6, y, z - 0.6, -0.6, y + 2.3, z - 0.6, 0.04, '#dfe3e8', 3)
      tube(b, 0.6, y, z + 0.6, 0.6, y + 2.3, z - 0.6, 0.04, '#dfe3e8', 3)
      tube(b, -0.6, y, z - 0.6, -0.6, y + 2.3, z + 0.6, 0.04, '#dfe3e8', 3)
    }
    sbox(b, 1.8, 0.3, 1.8, 0, 0.15, z, CONCRETE, 0)
    b.cyl(0.04, 0.05, 2.6, 0, 10.9, z, '#c9d2da', 4)
    flag(c, 0.05, 12.1, z, 1.6, 1.0, (i, j) => ((i + j) % 2 ? '#15171c' : WHITE), 0, 4, 3, 0.3)
  }
  // The truss, and the board hung on it.
  for (const y of [7.0, 9.4]) for (const x of [-0.6, 0.6]) tube(b, x, y, -0.6, x, y, far + 0.6, 0.08, '#dfe3e8', 4)
  const n = Math.max(4, Math.round(far / 2.6))
  for (let i = 0; i < n; i++) {
    const z0 = (far * i) / n
    const z1 = (far * (i + 1)) / n
    for (const x of [-0.6, 0.6]) tube(b, x, i % 2 ? 7.0 : 9.4, z0, x, i % 2 ? 9.4 : 7.0, z1, 0.04, '#dfe3e8', 3)
  }
  const bw = far - 3
  sbox(b, 0.3, 2.0, bw, 0, 8.2, mid, '#15171c', 0)
  for (const s of [-1, 1]) {
    const ry = (s * Math.PI) / 2
    c.sign(text, bw - 6.4, 1.6, s * 0.17, 8.2, mid, { ry, bg: '#15171c', fg: '#ffffff', border: undefined, px: 96 })
    for (const e of [-1, 1]) c.logo(2.9, s * 0.17, 8.2, mid + e * (bw / 2 - 1.55), ry)
    for (const e of [-1, 1]) plane(b, 3.05, 1.5, s * 0.165, 8.2, mid + e * (bw / 2 - 1.55), WHITE, ry)
    c.art(
      'checker',
      256,
      32,
      (g, pw, ph) => {
        for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) {
          g.fillStyle = (i + j) % 2 ? '#15171c' : '#fafafa'
          g.fillRect(i * (pw / 16) - (i ? 0 : 3), j * (ph / 2) - (j ? 0 : 3), pw / 16 + 3, ph / 2 + 3)
        }
      },
      bw,
      0.7,
      s * 0.17,
      6.85,
      mid,
      ry,
    )
  }
  sbox(b, 0.3, 0.74, bw, 0, 6.85, mid, '#15171c', 0)
  // Five lamps on the side the cars come from.
  const ry = against(c)
  for (let i = 0; i < 5; i++) {
    const z = mid - 3.2 + i * 1.6
    sbox(b, 0.3, 1.3, 0.9, -c.flow * 0.3, 5.75, z, '#15171c', 0)
    for (const dy of [0.3, -0.3]) plane(c.glow, 0.44, 0.44, -c.flow * 0.47, 5.75 + dy, z, dy > 0 ? '#3bff6a' : '#1f7a3a', ry)
  }
}

/** An inflatable arch across the road in Mighty Wash red and blue. text goes on its crown (the logo if none). Needs the road. */
const archInflatable: PropBuilder = (c) => {
  const b = c.b
  const { far, mid } = reach(c)
  const r = 1.0
  const top = 8.2
  for (const [z, tint] of [[0, RED], [far, BLUE]] as const) {
    for (let k = 0; k < 3; k++) b.cyl(r, r, top / 3, 0, top / 6 + (k * top) / 3, z, k % 2 ? WHITE : tint, 7)
    b.ball(r * 1.14, r * 1.14, r * 1.14, 0, top + 0.2, z, tint, 0)
    sbox(b, 1.4, 0.7, 0.9, 1.6, 0.35, z, '#3a3f4a', 0.2)
    wire(b, 0, top * 0.7, z, 3.2, 0, z + (z ? 2.5 : -2.5), 0, '#dfe3e8', 0.02, 1)
    wire(b, 0, top * 0.7, z, -3.2, 0, z + (z ? 2.5 : -2.5), 0, '#dfe3e8', 0.02, 1)
  }
  const n = 3
  for (let i = 0; i < n; i++) {
    const z = (far * (i + 0.5)) / n
    b.cyl(r, r, far / n + 0.02, 0, top + 0.2, z, i === 1 ? WHITE : i < 1 ? RED : BLUE, 7, Math.PI / 2)
  }
  for (const s of [-1, 1]) {
    const ry = (s * Math.PI) / 2
    if (c.text || !c.sink.logo) c.sign(c.text ?? 'MIGHTY WASH', far / 3 - 0.6, 1.2, s * (r + 0.02), top + 0.2, mid, { ry, bg: 'none', fg: RED, border: '#ffffff', px: 96 })
    else c.logo(Math.min(far / 3 - 0.4, 4.6), s * (r + 0.03), top + 0.2, mid, ry)
  }
}

/** An overhead highway sign bridge: two green panels over the lanes. text: 'MIDLAND|ODESSA'. Needs the road. */
const guideGantry: PropBuilder = (c) => {
  const b = c.b
  const { far, mid, hw } = reach(c)
  const given = (c.text ?? 'MIGHTY WASH|NEXT RIGHT').split('|')
  for (const z of [0, far]) {
    b.cyl(0.22, 0.28, 8.6, 0, 4.3, z, '#9aa3ad', 7)
    sbox(b, 1.2, 0.5, 1.2, 0, 0.25, z, CONCRETE, 0)
  }
  for (const y of [7.2, 8.5]) tube(b, 0, y, 0, 0, y, far, 0.1, '#9aa3ad', 4)
  const n = Math.max(4, Math.round(far / 2.4))
  for (let i = 0; i < n; i++) tube(b, 0, i % 2 ? 7.2 : 8.5, (far * i) / n, 0, i % 2 ? 8.5 : 7.2, (far * (i + 1)) / n, 0.05, '#9aa3ad', 3)
  const ry = against(c)
  const pwid = Math.min(hw * 0.86, 8)
  given.slice(0, 2).forEach((t, i) => {
    const z = given.length > 1 ? mid + (i ? 1 : -1) * c.flow * (hw / 2) : mid
    sbox(b, 0.16, 3.0, pwid + 0.2, -c.flow * 0.16, 7.9, z, '#14532d', 0)
    c.sign(t.replace(/\\n/g, '\n'), pwid, 2.8, -c.flow * 0.26, 7.9, z, { ry, bg: '#1f6b45', fg: '#ffffff', border: '#ffffff', px: 128 })
  })
}

/** Strings of pennants zigzagging across the road between two poles. Needs the road. */
const buntingSpan: PropBuilder = (c) => {
  const b = c.b
  const { far } = reach(c)
  for (const [x, z] of [[-4, 0], [4, 0], [-4, far], [4, far]]) b.cyl(0.07, 0.1, 8, x, 4, z, '#c9d2da', 5)
  bunting(c, -4, 7.8, 0, 4, 7.8, far, 1.0)
  bunting(c, 4, 7.8, 0, -4, 7.8, far, 1.0, [YELLOW, WHITE, RED, WHITE, BLUE, WHITE])
}

/** Pennants along the roadside: 24 m of them on three poles, running with the road. */
const pennantLine: PropBuilder = (c) => {
  for (const x of [-12, 0, 12]) c.b.cyl(0.06, 0.09, 5.2, x, 2.6, 0, '#c9d2da', 5)
  bunting(c, -12, 5.0, 0, 0, 5.0, 0, 0.7)
  bunting(c, 0, 5.0, 0, 12, 5.0, 0, 0.7, [BLUE, WHITE, RED, YELLOW])
}

/** A traffic light on a mast arm reaching over the road, a street name under it. text is the street. Needs the road. */
const trafficLight: PropBuilder = (c) => {
  const b = c.b
  const { hw, off } = reach(c)
  const armLen = off + hw * 1.1
  b.cyl(0.16, 0.24, 7.4, 0, 3.7, 0, '#6a7385', 7)
  tube(b, 0, 6.9, 0, 0, 7.5, armLen, 0.1, '#6a7385', 5)
  sbox(b, 0.8, 0.4, 0.8, 0, 0.2, 0, CONCRETE, 0)
  const ry = against(c)
  const lit = Math.abs(c.seed) % 3
  for (const t of [0.55, 0.95]) {
    const z = armLen * t
    const y = 6.9 + 0.6 * t - 0.75
    sbox(b, 0.42, 1.25, 0.42, 0, y, z, '#e8b923', 0)
    for (let k = 0; k < 3; k++) {
      const on = k === 2 - lit
      plane(on ? c.glow : b, 0.28, 0.28, -c.flow * 0.22, y + 0.38 - k * 0.38, z, on ? ['#3bff6a', '#ffd23a', '#ff3a2a'][lit] : '#2a2f3a', ry)
    }
  }
  if (c.text) board(c, c.text, 2.6, 0.5, -c.flow * 0.2, 6.2, armLen * 0.25, ry, '#1f6b45', '#ffffff')
  c.glow.box(0.6, 0.14, 0.3, 0, 7.5, -0.6, '#fff1b8')
  tube(b, 0, 7.3, 0, 0, 7.5, -0.8, 0.06, '#6a7385', 4)
}

/** Signals hung on a wire across the road between two poles, the Texas way. Needs the road. */
const trafficSignalSpan: PropBuilder = (c) => {
  const b = c.b
  const { far, mid, hw } = reach(c)
  for (const z of [0, far]) b.cyl(0.14, 0.22, 8.6, 0, 4.3, z, TIMBER, 6)
  wire(b, 0, 8.3, 0, 0, 8.3, far, 0.7, '#3a3f4a', 0.03, 6)
  const ry = against(c)
  const lit = Math.abs(c.seed) % 3
  for (const dz of [-hw * 0.5, 0, hw * 0.5]) {
    const z = mid + dz
    const y = 8.3 - 0.7 * 4 * (z / far) * (1 - z / far) - 0.85
    sbox(b, 0.42, 1.25, 0.42, 0, y, z, '#e8b923', 0)
    for (let k = 0; k < 3; k++) {
      const on = k === 2 - lit
      plane(on ? c.glow : b, 0.28, 0.28, -c.flow * 0.22, y + 0.38 - k * 0.38, z, on ? ['#3bff6a', '#ffd23a', '#ff3a2a'][lit] : '#2a2f3a', ry)
      plane(b, 0.28, 0.28, c.flow * 0.22, y + 0.38 - k * 0.38, z, '#2a2f3a', ry + Math.PI)
    }
  }
}

// ------------------------------------------------------------------ signs

function chevrons(dir: 1 | -1, n: number, bg: string, fg: string) {
  return (g: CanvasRenderingContext2D, w: number, h: number) => {
    g.fillStyle = bg
    g.fillRect(-3, -3, w + 6, h + 6)
    g.fillStyle = fg
    const cw = w / n
    for (let i = 0; i < n; i++) {
      const x0 = i * cw + cw * 0.14
      const x1 = i * cw + cw * 0.86
      const tip = cw * 0.38
      g.beginPath()
      if (dir < 0) {
        g.moveTo(x0, h / 2)
        g.lineTo(x0 + tip, h * 0.08)
        g.lineTo(x1, h * 0.08)
        g.lineTo(x1 - tip, h / 2)
        g.lineTo(x1, h * 0.92)
        g.lineTo(x0 + tip, h * 0.92)
      } else {
        g.moveTo(x1, h / 2)
        g.lineTo(x1 - tip, h * 0.08)
        g.lineTo(x0, h * 0.08)
        g.lineTo(x0 + tip, h / 2)
        g.lineTo(x0, h * 0.92)
        g.lineTo(x1 - tip, h * 0.92)
      }
      g.closePath()
      g.fill()
    }
  }
}

/** The turn of a board on the outside of a bend: at the road, swung a little to meet the cars. */
const bendTurn = (c: PropCtx): number => -c.flow * 0.45

/** A big arrow board for the outside of a bend: three chevrons. dir -1 points the driver left, 1 right. */
function arrowBoard(c: PropCtx, dir: 1 | -1): void {
  const b = c.b
  const ry = bendTurn(c)
  const alt = Math.abs(c.seed) % 2
  for (const u of [-2.9, 0, 2.9]) post(c, 3.4, ry, 0.15, u, 0.16)
  sbox(b, 7.4, 2.3, 0.12, 0, 2.6, 0, '#22262e', 0, ry)
  c.art(`chev${dir}${alt}`, 384, 112, chevrons(dir, 3, alt ? '#f4f6fa' : '#f2c230', alt ? '#e02b2b' : '#15171c'), 7.2, 2.1, Math.sin(ry) * 0.07, 2.6, Math.cos(ry) * 0.07, ry)
}

/** One chevron on a post: place a run of them round a bend. */
function chevronPost(c: PropCtx, dir: 1 | -1): void {
  const ry = bendTurn(c)
  post(c, 2.0, ry, 0.1)
  sbox(c.b, 1.3, 1.5, 0.08, 0, 2.1, 0, '#22262e', 0, ry)
  c.art(`chev1x${dir}`, 96, 112, chevrons(dir, 1, '#f2c230', '#15171c'), 1.2, 1.4, Math.sin(ry) * 0.05, 2.1, Math.cos(ry) * 0.05, ry)
}

/** A braking board: metres to the corner. text is the number (default 100). */
const distanceBoard: PropBuilder = (c) => {
  const ry = against(c)
  post(c, 1.5, ry, 0.11)
  board(c, c.text ?? '100', 1.5, 1.2, 0, 1.9, 0, ry, WHITE, '#15171c', 96, '#15171c')
}

/** A speed limit sign. text is the number (default 55). */
const speedLimit: PropBuilder = (c) => {
  const ry = against(c)
  post(c, 2.3, ry, 0.09)
  const n = c.text ?? '55'
  c.art(
    `speed${n}`,
    96,
    128,
    (g, w, h) => {
      g.fillStyle = '#f4f6fa'
      g.fillRect(-3, -3, w + 6, h + 6)
      g.strokeStyle = '#15171c'
      g.lineWidth = 5
      g.strokeRect(5, 5, w - 10, h - 10)
      g.save()
      g.translate(8, 10)
      paintWords(g, w - 16, h * 0.4, 'SPEED\nLIMIT', { bg: 'none', fg: '#15171c' })
      g.restore()
      g.save()
      g.translate(8, h * 0.44)
      paintWords(g, w - 16, h * 0.5, n, { bg: 'none', fg: '#15171c' })
      g.restore()
    },
    1.2,
    1.6,
    Math.sin(ry) * 0.05,
    3.0,
    Math.cos(ry) * 0.05,
    ry,
  )
  sbox(c.b, 1.26, 1.66, 0.06, 0, 3.0, 0, '#9aa3ad', 0, ry)
}

/** A yellow diamond. text is its word or two (default CURVE); use \n for a second line. */
const warningSign: PropBuilder = (c) => {
  const ry = against(c)
  const t = (c.text ?? 'CURVE').replace(/\\n/g, '\n')
  post(c, 2.5, ry, 0.08)
  plate(
    c,
    `warn${t}`,
    128,
    128,
    (g, w, h) => {
      g.translate(w / 2, h / 2)
      g.rotate(Math.PI / 4)
      g.fillStyle = '#f2c230'
      g.fillRect(-w * 0.34, -h * 0.34, w * 0.68, h * 0.68)
      g.strokeStyle = '#15171c'
      g.lineWidth = 4
      g.strokeRect(-w * 0.3, -h * 0.3, w * 0.6, h * 0.6)
      g.rotate(-Math.PI / 4)
      g.translate(-w * 0.3, -h * 0.2)
      paintWords(g, w * 0.6, h * 0.4, t, { bg: 'none', fg: '#15171c' })
    },
    2.1,
    2.1,
    0,
    3.0,
    0,
    ry,
  )
}

/** A stop sign. */
const stopSign: PropBuilder = (c) => {
  const ry = against(c)
  post(c, 2.4, ry, 0.08)
  plate(
    c,
    'stop',
    128,
    128,
    (g, w, h) => {
      g.fillStyle = '#c81e1e'
      g.strokeStyle = '#ffffff'
      g.lineWidth = 6
      g.beginPath()
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8
        g.lineTo(w / 2 + Math.cos(a) * 58, h / 2 + Math.sin(a) * 58)
      }
      g.closePath()
      g.fill()
      g.stroke()
      g.translate(w * 0.14, h * 0.3)
      paintWords(g, w * 0.72, h * 0.4, 'STOP', { bg: 'none', fg: '#ffffff' })
    },
    1.5,
    1.5,
    0,
    2.8,
    0,
    ry,
  )
}

/** A green highway sign on two posts: towns and miles. text: 'LUBBOCK 12\nSLATON 28' (one or two lines). */
const guideSign: PropBuilder = (c) => {
  const ry = against(c)
  const t = (c.text ?? 'MIGHTY WASH 1').replace(/\\n/g, '\n')
  const two = t.includes('\n')
  const h = two ? 2.6 : 1.7
  for (const u of [-1.9, 1.9]) post(c, 2.2 + h, ry, 0.13, u, 0.14)
  board(c, t, 5.4, h, 0, 2.3 + h / 2, 0, ry, '#1f6b45', '#ffffff', two ? 128 : 96, '#ffffff')
}

/** A city limit sign. text: 'HOBBS\nPOP 40,508' (or just the name). */
const cityLimit: PropBuilder = (c) => {
  const ry = against(c)
  const t = (c.text ?? 'MIGHTY WASH').replace(/\\n/g, '\n')
  post(c, 2.2, ry, 0.11)
  board(c, t.includes('\n') ? t : `${t}\nCITY LIMIT`, 2.6, 1.3, 0, 2.6, 0, ry, WHITE, '#15171c', 96, '#15171c')
}

/** A route marker: a number on a white shield. text is the number (default 84). */
const routeShield: PropBuilder = (c) => {
  const ry = against(c)
  const n = c.text ?? '84'
  post(c, 2.5, ry, 0.08)
  plate(
    c,
    `route${n}`,
    96,
    96,
    (g, w, h) => {
      g.fillStyle = '#15171c'
      g.fillRect(-3, -3, w + 6, h + 6)
      g.fillStyle = '#f4f6fa'
      g.beginPath()
      g.moveTo(w * 0.12, h * 0.12)
      g.lineTo(w * 0.88, h * 0.12)
      g.lineTo(w * 0.88, h * 0.5)
      g.quadraticCurveTo(w * 0.86, h * 0.86, w / 2, h * 0.92)
      g.quadraticCurveTo(w * 0.14, h * 0.86, w * 0.12, h * 0.5)
      g.closePath()
      g.fill()
      g.translate(w * 0.18, h * 0.2)
      paintWords(g, w * 0.64, h * 0.56, n, { bg: 'none', fg: '#15171c' })
    },
    1.3,
    1.3,
    0,
    2.9,
    0,
    ry,
  )
}

/** A mile marker: a small green post. text is the mile. */
const mileMarker: PropBuilder = (c) => {
  const ry = against(c)
  post(c, 1.3, ry, 0.1, 0, 0.08)
  board(c, `MILE\n${c.text ?? '289'}`, 0.5, 0.9, 0, 1.6, 0, ry, '#1f6b45', '#ffffff', 64)
}

/** A trackside advertising board, low and long, facing the road. text or, without it, one of the game's own sponsors; every other one is the logo. Place a run of them 8.4 m apart. */
const sponsorBoard: PropBuilder = (c) => {
  const b = c.b
  for (const u of [-3.6, 0, 3.6]) {
    sbox(b, 0.12, 1.7, 0.12, u, 0.85, -0.15, STEEL, 0)
    tube(b, u, 1.5, -0.15, u, 0, -1.2, 0.04, STEEL, 3)
  }
  const k = Math.abs(c.seed)
  if (!c.text && k % 2 === 0 && c.sink.logo) {
    sbox(b, 8.2, 1.6, 0.1, 0, 1.0, 0, WHITE, 0)
    c.logo(3.9, 0, 1.0, 0.07)
    for (const s of [-1, 1]) plane(b, 1.6, 1.4, s * 3.2, 1.0, 0.06, s > 0 ? RED : BLUE)
  } else {
    const bg = AD_BG[(k + Math.floor(c.r(1) * 6)) % AD_BG.length]
    board(c, c.text ?? SPONSORS[(k * 3 + 1) % SPONSORS.length], 8.1, 1.5, 0, 1.0, 0, 0, bg, bg === WHITE || bg === YELLOW ? '#22262e' : '#ffffff', 96)
  }
  plane(b, 8.2, 1.6, 0, 1.0, -0.06, '#6a7385', Math.PI)
}

/** A railroad crossing: the crossbuck, two red lamps that flash in turn, the gate arm standing up. */
const railroadCrossing: PropBuilder = (c) => {
  const b = c.b
  const ry = against(c)
  const cs = Math.cos(ry)
  const sn = Math.sin(ry)
  b.cyl(0.09, 0.12, 4.6, 0, 2.3, 0, '#c9d2da', 6)
  sbox(b, 0.7, 0.5, 0.7, 0, 0.25, 0, CONCRETE, 0)
  for (const a of [0.6, -0.6]) sbox(b, 2.4, 0.3, 0.06, sn * 0.1, 4.0, cs * 0.1, WHITE, 0, ry, 0, a)
  sbox(b, 1.7, 0.5, 0.1, sn * 0.12, 2.9, cs * 0.12, '#15171c', 0, ry)
  for (const s of [-1, 1]) {
    const lx = cs * s * 0.55 + sn * 0.2
    const lz = -sn * s * 0.55 + cs * 0.2
    b.cyl(0.26, 0.26, 0.1, lx - sn * 0.03, 2.9, lz - cs * 0.03, '#15171c', 8, Math.PI / 2, ry)
    beacon(c, lx + sn * 0.04, 2.9, lz + cs * 0.04, 0.3, '#ff3a2a', 1.0, 0.5, s > 0 ? 0 : 0.5)
  }
  // The gate: a counterweight low, the arm up.
  sbox(b, 0.5, 1.1, 0.5, cs * 0.9, 0.55, -sn * 0.9, DARK, 0.1)
  for (let i = 0; i < 5; i++) sbox(b, 0.16, 1.1, 0.1, cs * 0.9, 1.6 + i * 1.1, -sn * 0.9 + 0.12 * i, i % 2 ? WHITE : RED, 0, 0, 0.11)
}

/** A mailbox on a post, its flag up. */
const mailbox: PropBuilder = (c) => {
  const b = c.b
  sbox(b, 0.1, 1.1, 0.1, 0, 0.55, 0, TIMBER, 0)
  sbox(b, 0.22, 0.24, 0.5, 0, 1.22, 0.1, pick(c, ['#c9d2da', '#22262e', '#c8322c', '#1f55c9'] as const, 1), 0.1)
  sbox(b, 0.03, 0.2, 0.12, 0.13, 1.36, 0.0, RED, 0)
}

/** A grey roadside historical marker on a post. */
const historicalMarker: PropBuilder = (c) => {
  const ry = against(c) * 0.5
  c.b.cyl(0.07, 0.09, 1.5, 0, 0.75, 0, '#6a7385', 5)
  sbox(c.b, 1.2, 1.2, 0.08, 0, 2.1, 0, '#4a4f58', 0, ry)
  c.sign(`${c.text ?? 'MIGHTY WASH'}\nEST. 2019`, 1.0, 0.9, Math.sin(ry) * 0.05, 2.1, Math.cos(ry) * 0.05, { ry, bg: '#4a4f58', fg: '#e9e2d0', px: 96 })
  c.b.ball(0.2, 0.2, 0.06, 0, 2.82, 0, '#4a4f58')
}

// ------------------------------------------------------------------ barriers

/** A wall of tyres, 5.4 m of it along the road: stacks painted in turn. */
const tyreStack: PropBuilder = (c) => {
  const b = c.b
  const tints = [RED, WHITE, BLUE, WHITE, YELLOW]
  const first = Math.abs(c.seed)
  for (let i = 0; i < 6; i++) {
    const x = -2.25 + i * 0.9
    const z = i % 2 ? -0.12 : 0.12
    b.cyl(0.46, 0.46, 1.5, x, 0.75, z, '#1c1e24', 6)
    for (const y of [0.3, 1.2]) tube(b, x, y - 0.17, z, x, y + 0.17, z, 0.5, tints[(i + first) % 5], 6)
  }
}

/** Square hay bales stacked as a barrier, 4.6 m along the road. */
const hayBales: PropBuilder = (c) => {
  const b = c.b
  const straw = ['#d9b24c', '#cfa63f', '#e0bd5c'] as const
  for (let i = 0; i < 4; i++) sbox(b, 1.1, 0.55, 0.6, -1.74 + i * 1.16, 0.28, (c.r(i) - 0.5) * 0.08, pick(c, straw, i), 0.15, (c.r(i + 9) - 0.5) * 0.08)
  for (let i = 0; i < 3; i++) sbox(b, 1.1, 0.55, 0.6, -1.16 + i * 1.16, 0.83, (c.r(i + 4) - 0.5) * 0.1, pick(c, straw, i + 5), 0.15, (c.r(i + 14) - 0.5) * 0.1)
  if (c.r(20) < 0.6) sbox(b, 1.1, 0.55, 0.6, c.r(21) - 0.5, 1.38, 0, pick(c, straw, 8), 0.15, 0.1)
}

/** Five traffic cones in a line along the road, 1.8 m apart. */
const cones: PropBuilder = (c) => {
  const b = c.b
  for (let i = 0; i < 5; i++) {
    const x = -3.6 + i * 1.8
    flat(c, 0.5, 0.5, x, 0.04, 0, '#ff6a1a')
    b.cone(0.2, 0.78, x, 0.43, 0, '#ff6a1a', 6)
    tube(b, x, 0.36, 0, x, 0.52, 0, 0.125, WHITE, 6)
  }
}

/** Steel guard rail, 8 m along the road on four posts. Place a run 8 m apart. */
const guardRail: PropBuilder = (c) => {
  const b = c.b
  for (let i = 0; i < 4; i++) sbox(b, 0.14, 0.85, 0.16, -3.5 + i * 2.33, 0.42, -0.1, '#7a8088', 0)
  sbox(b, 8.02, 0.34, 0.06, 0, 0.68, 0, '#c9d2da', 0)
  sbox(b, 8.02, 0.1, 0.1, 0, 0.68, 0.02, '#aab3ba', 0)
  for (const u of [-2.6, 2.6]) plane(c.glow, 0.14, 0.1, u, 0.68, 0.08, '#ffd23a')
}

/** A concrete wall topped with catch fencing, 8 m along the road. Place a run 8 m apart. */
const catchFence: PropBuilder = (c) => {
  const b = c.b
  sbox(b, 8.02, 0.9, 0.45, 0, 0.45, 0, '#c3c0b6', 0.15)
  plane(b, 8.02, 0.22, 0, 0.72, 0.23, (Math.abs(c.seed) + Math.floor(c.x / 8)) % 2 ? RED : WHITE)
  for (const u of [-4, 0, 4]) {
    tube(b, u, 0.9, -0.1, u, 3.9, -0.1, 0.05, STEEL, 4)
    tube(b, u, 3.9, -0.1, u, 4.5, 0.6, 0.05, STEEL, 4)
  }
  for (const y of [1.6, 2.4, 3.2, 3.9]) tube(b, -4, y, -0.1, 4, y, -0.1, 0.025, STEEL, 3)
  for (const ry of [0, Math.PI]) {
    c.art(
      'mesh',
      256,
      96,
      (g, w, h) => {
        g.strokeStyle = 'rgba(190,198,208,1)'
        g.lineWidth = 1.6
        for (let x = -h; x < w + h; x += 10) {
          g.beginPath()
          g.moveTo(x, 0)
          g.lineTo(x + h, h)
          g.moveTo(x + h, 0)
          g.lineTo(x, h)
          g.stroke()
        }
      },
      8,
      3.0,
      0,
      2.4,
      -0.1,
      ry,
    )
  }
}

/** Plastic or concrete barrier blocks, 8 m along the road. seed: 0 red and white, 1 orange and white, 2 plain concrete, 3 blue and white. */
const barrier: PropBuilder = (c) => {
  const b = c.b
  const sets: [string, string][] = [
    [RED, WHITE],
    ['#ff7a1a', WHITE],
    ['#c3c0b6', '#b3b0a6'],
    [BLUE, WHITE],
  ]
  const [a, bb] = sets[Math.abs(c.seed) % 4]
  for (let i = 0; i < 4; i++) {
    const x = -3 + i * 2
    const tint = i % 2 ? bb : a
    sbox(b, 1.96, 0.36, 0.62, x, 0.18, 0, tint, 0.1)
    sbox(b, 1.96, 0.56, 0.3, x, 0.64, 0, tint, 0)
  }
}

/** A floodlight mast, 20 m, its lamps aimed at the road. */
const floodlight: PropBuilder = (c) => {
  sbox(c.b, 1.2, 0.6, 1.2, 0, 0.3, 0, CONCRETE, 0.1)
  lightTower(c, 0, 0, 20, 0, 4, 3)
}

/** A street lamp with two arms, 9 m. */
const streetLamp: PropBuilder = (c) => {
  const b = c.b
  b.cyl(0.09, 0.16, 9, 0, 4.5, 0, DARK, 6)
  sbox(b, 0.5, 0.5, 0.5, 0, 0.25, 0, CONCRETE, 0)
  for (const s of [-1, 1]) {
    tube(b, 0, 8.6, 0, 0, 9.0, s * 1.9, 0.05, DARK, 4)
    sbox(b, 0.34, 0.14, 0.8, 0, 8.95, s * 2.1, DARK, 0)
    plane(c.glow, 0.26, 0.66, 0, 8.87, s * 2.1, '#fff1b8', 0, Math.PI / 2)
  }
}

/** Pit lane clutter: a tool chest, a stack of tyres, fuel drums on a pallet, a jack. */
const pitGear: PropBuilder = (c) => {
  const b = c.b
  sbox(b, 1.3, 1.0, 0.6, -1.6, 0.6, -0.3, RED, 0.15)
  for (let i = 0; i < 3; i++) plane(b, 1.2, 0.04, -1.6, 0.4 + i * 0.3, 0.01, '#8a1f1f')
  for (const u of [-2.1, -1.1]) b.cyl(0.08, 0.08, 0.1, u, 0.06, -0.3, '#1c1e24', 5, 0, 0, Math.PI / 2)
  for (let i = 0; i < 4; i++) b.cyl(0.34, 0.34, 0.26, 0, 0.13 + i * 0.27, -0.4, '#1c1e24', 8)
  sbox(b, 1.5, 0.14, 1.2, 1.9, 0.07, -0.4, TIMBER, 0)
  for (const [u, z, t] of [[1.55, -0.7, BLUE], [2.25, -0.7, RED], [1.9, -0.1, BLUE]] as const) b.cyl(0.3, 0.3, 0.9, u, 0.59, z, t, 7)
  sbox(b, 0.9, 0.14, 0.3, 0.4, 0.1, 0.5, YELLOW, 0)
  tube(b, 0.8, 0.14, 0.5, 1.3, 0.8, 0.5, 0.03, DARK, 3)
}

// ------------------------------------------------------------------ flags

const FLAGS: Record<string, (i: number, j: number) => Tint> = {
  TX: (i, j) => (i < 2 ? '#1f3f8a' : j < 1 ? WHITE : '#c8322c'),
  NM: (i, j) => ((i === 2 || i === 3) && j === 1 ? '#c8322c' : '#f2c230'),
  US: (i, j) => (i < 2 && j < 2 ? '#1f3f8a' : j % 2 ? WHITE : '#c8322c'),
  MW: (i, j) => (j === 1 ? (i === 2 || i === 3 ? BLUE : WHITE) : RED),
  CHECKER: (i, j) => ((i + j) % 2 ? '#15171c' : WHITE),
}

/** A tall flagpole and a flag that waves. text picks it: TX, NM, US, MW (default) or CHECKER. */
const flagpole: PropBuilder = (c) => {
  const b = c.b
  const kind = (c.text ?? 'MW').toUpperCase()
  const at = FLAGS[kind] ?? FLAGS.MW
  b.cyl(0.08, 0.14, 13, 0, 6.5, 0, '#c9d2da', 6)
  sbox(b, 0.9, 0.4, 0.9, 0, 0.2, 0, CONCRETE, 0.1)
  b.ball(0.2, 0.2, 0.2, 0, 13.1, 0, '#e0a526')
  const rows = kind === 'TX' ? 2 : kind === 'US' ? 4 : 3
  flag(c, 0.1, 12.8, 0, 4.2, 2.6, at, 0, 6, rows, 0.5)
  if (kind === 'TX') c.sway((w) => plane(w, 0.7, 0.7, 0.8, 11.5, 0.03, WHITE), flagWave(0.1, 0, 4.2, 0, 0.5))
  if (kind === 'NM') c.sway((w) => plane(w, 0.5, 0.5, 2.2, 11.5, 0.03, '#f2c230'), flagWave(0.1, 0, 4.2, 0, 0.5))
}

/** Five tall feather banners along the road in red, white and blue, 3 m apart. */
const flagRow: PropBuilder = (c) => {
  const b = c.b
  for (let i = 0; i < 5; i++) {
    const x = -6 + i * 3
    const tint = [RED, BLUE, WHITE][i % 3]
    b.cyl(0.03, 0.05, 5.2, x, 2.6, 0, '#c9d2da', 4)
    c.sway(
      (w) => {
        for (let j = 0; j < 5; j++) plane(w, 0.9 - j * 0.08, 0.8, x + 0.03 + (0.9 - j * 0.08) / 2, 4.7 - j * 0.8, 0, j === 2 ? (tint === WHITE ? RED : WHITE) : tint)
      },
      (lx, ly) => {
        const u = Math.max(0, lx - x - 0.03) / 0.9
        return [0, 0, 0.22 * u, -u * 3 + ly * 1.4 + i, 4.5]
      },
    )
  }
}

/** An orange windsock on a pole. */
const windsock: PropBuilder = (c) => {
  const b = c.b
  b.cyl(0.05, 0.08, 6.5, 0, 3.25, 0, '#c9d2da', 5)
  c.sway(
    (w) => {
      for (let k = 0; k < 4; k++) w.cyl(0.42 - k * 0.07, 0.48 - k * 0.07, 0.7, 0.4 + k * 0.7, 6.3, 0, k % 2 ? WHITE : '#ff7a1a', 6, 0, 0, Math.PI / 2 - 0.1)
    },
    (lx) => {
      const u = Math.max(0, lx - 0.05) / 2.8
      return [0, 0.18 * u, 0.3 * u, -u * 4, 3.5]
    },
  )
}

// ------------------------------------------------------------------ the car wash

/** An inflatable tube man, flailing. seed picks his colour: red, blue, yellow. */
const tubeMan: PropBuilder = (c) => {
  const b = c.b
  const col = [RED, BLUE, YELLOW][Math.abs(Math.floor(c.r(1) * 3 + c.seed)) % 3]
  const H = 6.4
  sbox(b, 1.1, 0.7, 1.1, 0, 0.35, 0, '#3a3f4a', 0.2)
  b.cyl(0.5, 0.6, 0.25, 0, 0.82, 0, '#22262e', 8)
  const phase = c.r(2) * 6
  c.sway(
    (w) => {
      const n = 7
      for (let k = 0; k < n; k++) tube(w, 0, 0.9 + (k * (H - 0.9)) / n, 0, 0, 0.9 + ((k + 1) * (H - 0.9)) / n, 0, 0.44, k === n - 1 ? tone(col, 1.1) : col, 7)
      w.cyl(0.44, 0.44, 0.02, 0, H, 0, tone(col, 0.8), 7)
      // Arms, a face, a tuft of streamers.
      for (const s of [-1, 1]) {
        tube(w, s * 0.4, 4.3, 0, s * 1.3, 4.9, 0, 0.17, col, 5)
        tube(w, s * 1.3, 4.9, 0, s * 2.1, 5.7, 0, 0.17, col, 5)
        plane(w, 0.26, 0.3, s * 0.2, 5.6, 0.46, WHITE)
        plane(w, 0.12, 0.14, s * 0.2, 5.58, 0.48, '#15171c')
        for (let k = 0; k < 3; k++) plane(w, 0.1, 0.7, s * (0.1 + k * 0.13), H + 0.3, 0, k % 2 ? WHITE : col)
      }
      plane(w, 0.5, 0.12, 0, 5.2, 0.46, '#15171c')
    },
    (lx, ly) => {
      const k = Math.max(0, (ly - 0.9) / (H - 0.9))
      const arm = Math.max(0, Math.abs(lx) - 0.44)
      const a = k * k * 1.5 + arm * 0.5
      return [a, arm * 0.9 - k * k * 0.35, a * 0.45, phase + ly * 0.75 + arm * 1.4, 4.2]
    },
  )
}

/** The Mighty Wash pylon: a tall roadside sign with the real logo on both faces, the wash club board and a lit price board under it. */
const washPylon: PropBuilder = (c) => {
  const b = c.b
  for (const dz of [-2.6, 2.6]) {
    sbox(b, 0.7, 13.4, 0.7, 0, 6.7, dz, '#1f55c9', 0.2)
    sbox(b, 1.3, 0.8, 1.3, 0, 0.4, dz, CONCRETE, 0.1)
  }
  sbox(b, 0.9, 4.0, 8.6, 0, 12.4, 0, WHITE, 0)
  sbox(b, 1.1, 0.4, 9.0, 0, 14.6, 0, RED, 0)
  sbox(b, 1.1, 0.3, 9.0, 0, 10.25, 0, '#1f55c9', 0)
  sbox(b, 0.7, 1.5, 4.5, 0, 9.2, 0, '#1f55c9', 0)
  sbox(b, 0.7, 1.4, 4.5, 0, 7.6, 0, '#15171c', 0)
  sbox(b, 0.7, 1.1, 4.5, 0, 6.2, 0, RED, 0)
  for (const s of [-1, 1]) {
    const ry = (s * Math.PI) / 2
    c.logo(8.2, s * 0.47, 12.4, 0, ry)
    c.sign('UNLIMITED\nWASH CLUB', 4.2, 1.3, s * 0.37, 9.2, 0, { ry, bg: '#1f55c9', fg: '#ffffff', px: 96 })
    c.sign(c.text ?? 'EXPRESS $10', 4.2, 1.2, s * 0.37, 7.6, 0, { ry, bg: '#15171c', fg: '#ffb84a', px: 64 })
    c.sign('FREE VACUUMS', 4.2, 0.9, s * 0.37, 6.2, 0, { ry, bg: RED, fg: '#ffffff' })
  }
  c.glow.box(0.5, 0.16, 8.4, 0, 14.9, 0, '#fff1b8')
}

/** The pay lane: two pay stations under a little roof, gate arms, bollards and a PAY HERE sign. */
const payKiosk: PropBuilder = (c) => {
  const b = c.b
  sbox(b, 7.4, 0.2, 2.2, 0, 0.1, -1.4, CONCRETE, 0)
  for (const s of [-1, 1]) {
    const x = s * 2.3
    sbox(b, 0.7, 1.7, 0.6, x, 1.05, -1.4, WHITE, 0.15)
    sbox(b, 0.8, 0.3, 0.7, x, 2.05, -1.4, BLUE, 0)
    plane(c.glow, 0.46, 0.4, x, 1.5, -1.09, '#9fe0ff')
    plane(b, 0.3, 0.08, x, 1.15, -1.09, '#15171c')
    plane(b, 0.46, 0.2, x, 0.8, -1.09, RED)
    for (const u of [-0.7, 0.7]) {
      b.cyl(0.11, 0.11, 1.0, x + u, 0.7, -0.5, YELLOW, 6)
    }
    // The gate, down across the lane.
    sbox(b, 0.3, 1.0, 0.3, x + s * 0.8, 0.7, -2.2, '#ff7a1a', 0.1)
    for (let k = 0; k < 4; k++) sbox(b, 0.75, 0.1, 0.06, x + s * (1.3 + k * 0.75), 1.05, -2.2, k % 2 ? WHITE : RED, 0)
  }
  for (const x of [-3.4, 0, 3.4]) sbox(b, 0.16, 3.3, 0.16, x, 1.65, -1.4, '#dfe3e8', 0)
  sbox(b, 7.8, 0.22, 3.0, 0, 3.4, -1.4, BLUE, 0)
  sbox(b, 7.8, 0.5, 0.12, 0, 3.05, 0.1, RED, 0)
  c.sign('PAY HERE', 3.4, 0.4, 0, 3.05, 0.17, { bg: RED, fg: '#ffffff' })
  c.sign('PAY HERE', 3.4, 0.4, 0, 3.05, 0.03, { bg: RED, fg: '#ffffff', ry: Math.PI })
  c.logo(1.6, 0, 3.75, 0.02)
  plane(b, 1.8, 0.7, 0, 3.75, 0.0, WHITE)
}

/** Four cars nose to tail waiting for the wash, cones along the lane and a sign at its mouth. They point the way the track runs. */
const washQueue: PropBuilder = (c) => {
  const b = c.b
  const ry = (c.flow * Math.PI) / 2
  const kinds: VehicleKind[] = ['car', 'suv', 'pickup', 'car', 'van', 'suv']
  for (let i = 0; i < 4; i++) vehicle(c, kinds[(i + Math.floor(c.r(1) * 6)) % 6], c.flow * (9 - i * 6.1), -1.6, ry + (c.r(i + 2) - 0.5) * 0.06, undefined, i + 10)
  for (let i = 0; i < 6; i++) {
    const x = -11 + i * 4.4
    b.cone(0.2, 0.78, x, 0.43, 0, '#ff6a1a', 6)
    tube(b, x, 0.36, 0, x, 0.52, 0, 0.125, WHITE, 6)
  }
  const sx = -c.flow * 13.5
  post(c, 2.6, against(c), 0.13, 0, 0.14, sx, -0.2)
  board(c, 'WASH\nENTRANCE', 2.2, 1.3, sx, 3.0, -0.2, against(c), BLUE, '#ffffff', 96, '#ffffff')
}

/** Three vacuum stalls: arched booms with hoses, shade sails, a car being cleaned. */
const vacuumBay: PropBuilder = (c) => {
  const b = c.b
  flat(c, 13.5, 6.4, 0, 0.03, -3.4, '#6a6d74')
  for (let i = 0; i < 4; i++) {
    const x = -6 + i * 4
    sbox(b, 0.26, 3.6, 0.26, x, 1.8, -5.8, BLUE, 0.15)
    tube(b, x, 3.6, -5.8, x, 4.0, -3.2, 0.09, BLUE, 4)
    tube(b, x, 4.0, -3.2, x, 3.4, -1.0, 0.09, BLUE, 4)
    tube(b, x, 3.9, -3.4, x + 0.4, 1.4, -3.0, 0.045, '#22262e', 3)
    sbox(b, 0.3, 0.14, 0.2, x + 0.4, 1.35, -3.0, YELLOW, 0)
    b.cyl(0.42, 0.42, 1.1, x, 0.55, -5.2, '#c9d2da', 6)
    b.cyl(0.46, 0.46, 0.14, x, 1.17, -5.2, RED, 6)
    if (i < 3) {
      wedge(b, 3.7, 0.5, 4.6, x + 2, 3.7, -3.5, i % 2 ? RED : BLUE)
      flat(c, 0.12, 5.4, x + 0.3, 0.05, -3.2, WHITE)
      flat(c, 0.12, 5.4, x + 3.7, 0.05, -3.2, WHITE)
    }
  }
  sbox(b, 0.9, 1.0, 0.9, 6.9, 0.5, -5.4, '#2f5d4f', 0.2)
  vehicle(c, pick(c, ['car', 'suv', 'pickup'] as const, 1), -4, -3.2, 0.03, undefined, 2)
  vehicle(c, pick(c, ['suv', 'car', 'pickup'] as const, 3), 4, -3.3, -0.04, undefined, 4)
  board(c, 'FREE VACUUMS', 4.4, 0.7, 0, 4.6, -5.8, 0, RED, '#ffffff')
  for (const u of [-2.3, 2.3]) sbox(b, 0.1, 1.2, 0.1, u, 4.0, -5.85, STEEL, 0)
}

// ------------------------------------------------------------------ vehicles

const KINDS: VehicleKind[] = ['car', 'pickup', 'suv', 'car', 'pickup', 'van']

/** One parked vehicle, along the road and pointing the way the track runs. seed changes its colour. */
function parked(kind: VehicleKind, paint?: string): PropBuilder {
  return (c) => vehicle(c, kind, 0, 0, (c.flow * Math.PI) / 2, paint, c.seed * 7 + 1)
}

/** A big rig along the road: the Mighty Wash logo on its trailer (text instead, if given). */
const semi: PropBuilder = (c) => {
  const ry = (c.flow * Math.PI) / 2
  vehicle(c, 'semi', 0, 0, ry, pick(c, [RED, BLUE, '#22262e', '#f4f6fa', '#2f7d4f'] as const, 1 + c.seed), 2)
  // The trailer runs from 11.2 behind the middle to 2.8 ahead of it: its sides face +z and -z.
  const mid = -c.flow * 4.2
  for (const s of [-1, 1]) {
    const face = s > 0 ? 0 : Math.PI
    if (c.text) c.sign(c.text, 11, 1.8, mid, 2.9, s * 1.32, { ry: face, bg: '#f1f3f6', fg: s > 0 ? RED : BLUE, px: 96 })
    else c.logo(6.2, mid, 2.9, s * 1.32, face)
  }
}

/** Six cars and pickups parked nose to the road, 3.1 m apart, on painted bays. */
const parkedRow: PropBuilder = (c) => {
  flat(c, 19.6, 6.4, 0, 0.03, -3.4, '#6a6d74')
  for (let i = 0; i <= 6; i++) flat(c, 0.12, 5.6, -9.3 + i * 3.1, 0.05, -3.4, WHITE)
  for (let i = 0; i < 6; i++) {
    if (c.r(i + 30) < 0.15) continue
    vehicle(c, KINDS[(i + Math.floor(c.r(1) * 6)) % 6], -7.75 + i * 3.1, -3.3 - c.r(i + 5) * 0.4, (c.r(i + 9) - 0.5) * 0.06 + (c.r(i + 40) < 0.25 ? Math.PI : 0), undefined, i + 20)
  }
}

/** Cotton modules on the turnrow: two long bricks of picked cotton under coloured tarps. */
const cottonModule: PropBuilder = (c) => {
  const b = c.b
  const tarps = ['#2f6fd6', '#e8c33a', '#3bb273', '#c8322c'] as const
  for (let i = 0; i < 2; i++) {
    const x = -5.6 + i * 11.2
    const z = -2 - c.r(i) * 1.2
    sbox(b, 9.6, 2.2, 2.4, x, 1.1, z, '#f1eee4', 0.22)
    sbox(b, 9.8, 0.5, 2.6, x, 2.3, z, pick(c, tarps, i + 3), 0)
    plane(b, 0.5, 0.4, x - 3, 1.4, z + 1.21, '#ff7a1a')
  }
  for (let k = 0; k < 6; k++) c.b.ball(0.3, 0.14, 0.3, (c.r(k + 9) - 0.5) * 20, 0.1, -0.4 - c.r(k + 19) * 3.4, '#f6f4ee')
}

// ------------------------------------------------------------------ ranch and farm

/** A centre-pivot irrigation rig: the pivot at the origin and four spans running 116 m along the road on wheeled towers. */
const pivot: PropBuilder = (c) => {
  const b = c.b
  const steel = '#b9c2c9'
  const dir = Math.abs(c.seed) % 2 ? -1 : 1
  // The pivot: a pyramid of legs on a pad, the pipe rising up its middle.
  flat(c, 4, 4, 0, 0.04, 0, CONCRETE)
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) tube(b, sx * 1.6, 0, sz * 1.6, 0, 3.9, 0, 0.07, steel, 4)
  b.cyl(0.12, 0.12, 4.0, 0, 2.0, 0, steel, 5)
  sbox(b, 0.6, 0.8, 0.4, 0.5, 1.4, 0.5, '#8b949e', 0.1)
  const span = 27
  for (let s = 0; s < 4; s++) {
    const x0 = dir * s * span
    const x1 = dir * (s + 1) * span
    const xm = (x0 + x1) / 2
    // The pipe bows up between towers; a rod under it carries the load.
    tube(b, x0, 3.9, 0, xm, 4.7, 0, 0.1, steel, 5)
    tube(b, xm, 4.7, 0, x1, 3.9, 0, 0.1, steel, 5)
    tube(b, x0, 3.7, 0, xm, 3.3, 0, 0.03, steel, 3)
    tube(b, xm, 3.3, 0, x1, 3.7, 0, 0.03, steel, 3)
    for (let k = 1; k < 4; k++) {
      const x = x0 + ((x1 - x0) * k) / 4
      const y = 3.9 + 0.8 * (1 - Math.abs(k - 2) / 2)
      tube(b, x, y, 0, x, y - (k === 2 ? 1.4 : 0.9), 0, 0.025, steel, 3)
      tube(b, x + dir * 2, y - 0.1, 0, x + dir * 2, 1.9, 0, 0.02, '#3a3f4a', 3)
    }
    // The tower: an A-frame on two tall wheels.
    tube(b, x1, 3.9, 0, x1, 0.75, -1.9, 0.06, steel, 4)
    tube(b, x1, 3.9, 0, x1, 0.75, 1.9, 0.06, steel, 4)
    tube(b, x1, 0.75, -1.9, x1, 0.75, 1.9, 0.07, steel, 4)
    for (const z of [-1.9, 1.9]) b.cyl(0.7, 0.7, 0.3, x1, 0.7, z, '#1c1e24', 6, 0, 0, Math.PI / 2)
    sbox(b, 0.5, 0.4, 0.5, x1, 1.2, 0, '#e8c33a', 0)
  }
  const end = dir * 4 * span
  tube(b, end, 3.9, 0, end + dir * 8, 3.5, 0, 0.07, steel, 4)
  tube(b, end, 5.2, 0, end + dir * 8, 3.5, 0, 0.02, steel, 3)
  tube(b, end, 3.9, 0, end, 5.2, 0, 0.04, steel, 3)
}

/** A stock tank: a galvanised ring of water with a float, a salt lick, the mud the cattle make round it. */
const stockTank: PropBuilder = (c) => {
  const b = c.b
  flat(c, 8.5, 7.5, 0, 0.03, 0, tone(c.theme.ground, 0.72))
  b.cyl(2.3, 2.3, 0.75, 0, 0.375, 0, '#aab3ba', 12)
  b.cyl(2.2, 2.2, 0.04, 0, 0.72, 0, c.theme.water ?? '#4a90c2', 12)
  for (const y of [0.25, 0.5]) tube(b, -2.3, y, 0, 2.3, y, 0, 0.0, '#8b949e', 3)
  tube(b, 2.2, 0.75, 0, 3.4, 0.9, 0.4, 0.05, '#8b949e', 4)
  tube(b, 3.4, 0.9, 0.4, 3.4, 0, 0.4, 0.05, '#8b949e', 4)
  b.ball(0.2, 0.2, 0.2, 1.4, 0.8, 0.3, '#ff7a1a')
  sbox(b, 0.4, 0.3, 0.4, -3.2, 0.15, 1.6, '#e9e4d8', 0)
  sbox(b, 0.4, 0.3, 0.4, -3.3, 0.15, 2.3, '#c97a5a', 0)
}

/** Round bales stacked three and two, one rolled off to the side. */
const hayStack: PropBuilder = (c) => {
  const b = c.b
  const straw = ['#d9b24c', '#cfa63f', '#e0bd5c'] as const
  const bale = (x: number, y: number, z: number, k: number) => {
    b.cyl(0.9, 0.9, 1.5, x, y, z, pick(c, straw, k), 8, 0, 0, Math.PI / 2)
  }
  for (let r = 0; r < 2; r++) {
    for (let i = 0; i < 3; i++) bale(-1.6 + r * 1.6, 0.9, -3.6 + i * 1.85, r * 3 + i)
    if (r === 0) for (let i = 0; i < 2; i++) bale(-0.8, 2.45, -2.7 + i * 1.85, 7 + i)
  }
  b.cyl(0.9, 0.9, 1.5, 2.6, 0.9, -1.0, pick(c, straw, 11), 8, 0, 0.5, Math.PI / 2)
}

/** A ranch gate: two tall posts and a beam, the ranch's name hanging from it, pipe fence either side. text is the name. */
const ranchGate: PropBuilder = (c) => {
  const b = c.b
  const name = c.text ?? 'ROCKING M'
  const iron = Math.abs(c.seed) % 2 === 1
  const tint = iron ? '#3a3f4a' : TIMBER
  for (const s of [-1, 1]) {
    b.cyl(iron ? 0.16 : 0.26, iron ? 0.18 : 0.32, 6.6, s * 4.2, 3.3, 0, tint, 7)
    for (let k = 0; k < 2; k++) {
      const x0 = s * (4.2 + k * 3.4)
      const x1 = s * (7.6 + k * 3.4)
      for (const y of [0.5, 1.0, 1.5]) tube(b, x0, y, 0, x1, y, 0, 0.05, '#dfe3e8', 3)
      sbox(b, 0.14, 1.7, 0.14, x1, 0.85, 0, '#dfe3e8', 0)
    }
    tube(b, s * 2.6, 6.0, 0, s * 2.6, 5.5, 0, 0.02, '#3a3f4a', 3)
  }
  b.cyl(iron ? 0.14 : 0.22, iron ? 0.14 : 0.22, 9.4, 0, 6.2, 0, tint, 7, 0, 0, Math.PI / 2)
  sbox(b, 5.8, 1.3, 0.12, 0, 4.85, 0, iron ? '#3a3f4a' : '#5a3f28', 0)
  c.sign(name, 5.4, 1.0, 0, 4.85, 0.07, { bg: iron ? '#3a3f4a' : '#5a3f28', fg: '#f1e2b8', px: 96 })
  c.sign(name, 5.4, 1.0, 0, 4.85, -0.07, { bg: iron ? '#3a3f4a' : '#5a3f28', fg: '#f1e2b8', px: 96, ry: Math.PI })
  // A cattle guard in the gateway and the caliche road beyond it.
  flat(c, 7.6, 2.2, 0, 0.04, 0, '#6a6d74')
  for (let k = 0; k < 6; k++) flat(c, 7.6, 0.12, 0, 0.06, -0.9 + k * 0.36, '#c9d2da')
  flat(c, 6.4, 22, 0, 0.03, -12, tone(c.theme.shoulder, 1.08))
}

/** A set of working pens: pipe fence, a loading chute, a few head of cattle inside. */
const corral: PropBuilder = (c) => {
  const b = c.b
  const pipe = '#b9a58a'
  const w = 16
  const d = 11
  const zc = -1 - d / 2
  const run = (x0: number, z0: number, x1: number, z1: number) => {
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 4))
    for (const y of [0.6, 1.5]) tube(b, x0, y, z0, x1, y, z1, 0.05, pipe, 3)
    for (let i = 0; i <= n; i++) sbox(b, 0.12, 1.7, 0.12, x0 + ((x1 - x0) * i) / n, 0.85, z0 + ((z1 - z0) * i) / n, pipe, 0)
  }
  run(-w / 2, zc + d / 2, w / 2, zc + d / 2)
  run(-w / 2, zc - d / 2, w / 2, zc - d / 2)
  run(-w / 2, zc - d / 2, -w / 2, zc + d / 2)
  run(w / 2, zc - d / 2, w / 2, zc + d / 2)
  run(1, zc - d / 2, 1, zc + 1)
  flat(c, w, d, 0, 0.03, zc, tone(c.theme.ground, 0.78))
  // The chute: a ramp up to truck height between two fences.
  wedge(b, 1.2, 1.2, 4.4, w / 2 + 2.2, 0, zc + 2, TIMBER, -Math.PI / 2)
  for (const dz of [-0.7, 0.7]) for (const y of [0.9, 1.5, 2.1]) tube(b, w / 2, y - 0.4, zc + 2 + dz, w / 2 + 4.4, y + 0.8, zc + 2 + dz, 0.04, pipe, 3)
  for (let k = 0; k < 4; k++) {
    const hereford = c.r(k) < 0.5
    cow(b, -5.5 + c.r(k + 10) * 5, zc - 3.5 + c.r(k + 20) * 7, c.r(k + 30) * 6.28, hereford ? '#8a3a26' : '#22262e', hereford ? '#f4f6fa' : '#22262e')
  }
  b.cyl(0.9, 0.9, 0.6, 5, 0.3, zc - 3, '#aab3ba', 9)
}

/**
 * A wooden power pole. Place a run of them (count and step): each strings three wires back
 * to the one placed before it, up to 110 m away. Every third carries a transformer.
 */
const powerline: PropBuilder = (c) => {
  const b = c.b
  b.cyl(0.13, 0.2, 10, 0, 5, 0, '#6b5340', 6)
  sbox(b, 0.16, 0.16, 2.9, 0, 9.0, 0, '#6b5340', 0)
  tube(b, 0, 8.3, 0, 0, 9.0, 1.0, 0.03, '#6b5340', 3)
  tube(b, 0, 8.3, 0, 0, 9.0, -1.0, 0.03, '#6b5340', 3)
  for (const z of [-1.25, 0, 1.25]) sbox(b, 0.12, 0.3, 0.12, 0, z ? 9.22 : 10.1, z, '#c9d2da', 0)
  if (Math.abs(c.seed) % 3 === 1) {
    b.cyl(0.32, 0.32, 0.9, 0.42, 7.6, 0, '#8b949e', 7)
    tube(b, 0.42, 8.05, 0, 0, 9.0, 0.6, 0.02, '#22262e', 3)
  }
  strung(c, 'side.powerline', [[0, 9.38, -1.25], [0, 10.26, 0], [0, 9.38, 1.25]], 110, 2.2, 0.03, '#22262e')
}

/**
 * A steel transmission tower, 34 m. Place a run of them: each strings its conductors back to
 * the one before, up to 420 m away.
 */
const pylon: PropBuilder = (c) => {
  const b = c.b
  const steel = '#9aa3ad'
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    tube(b, sx * 4.2, 0, sz * 4.2, sx * 1.0, 22, sz * 1.0, 0.13, steel, 4)
    tube(b, sx * 1.0, 22, sz * 1.0, sx * 0.5, 34, sz * 0.5, 0.1, steel, 4)
  }
  for (const [y, r] of [[7, 3.2], [14, 2.2], [22, 1.0], [28, 0.75]] as const) {
    for (const s of [-1, 1]) {
      tube(b, -r, y, s * r, r, y, s * r, 0.06, steel, 3)
      tube(b, s * r, y, -r, s * r, y, r, 0.06, steel, 3)
    }
  }
  for (const s of [-1, 1]) {
    tube(b, s * 4.2, 0.2, 4.2, -s * 3.2, 7, 3.2, 0.04, steel, 3)
    tube(b, s * 3.2, 7, 3.2, -s * 2.2, 14, 2.2, 0.04, steel, 3)
    tube(b, s * 2.2, 14, 2.2, -s * 1.0, 22, 1.0, 0.04, steel, 3)
    tube(b, s * 4.2, 0.2, -4.2, -s * 3.2, 7, -3.2, 0.04, steel, 3)
    tube(b, s * 3.2, 7, -3.2, -s * 2.2, 14, -2.2, 0.04, steel, 3)
    tube(b, s * 2.2, 14, -2.2, -s * 1.0, 22, -1.0, 0.04, steel, 3)
  }
  // Two cross-arms toward and away from the road, an insulator string at each tip.
  const pts: [number, number, number][] = []
  for (const [y, reachZ] of [[22, 7.5], [28, 5.5]] as const) {
    for (const s of [-1, 1]) {
      tube(b, 0, y + 0.8, s * 0.8, 0, y, s * reachZ, 0.08, steel, 4)
      tube(b, 0, y - 0.6, s * 0.8, 0, y, s * reachZ, 0.06, steel, 3)
      sbox(b, 0.14, 1.6, 0.14, 0, y - 0.8, s * reachZ, '#c9d2da', 0)
      pts.push([0, y - 1.6, s * reachZ])
    }
  }
  pts.sort((p, q) => p[2] - q[2])
  c.glow.box(0.4, 0.4, 0.4, 0, 34.3, 0, '#ff3a2a')
  strung(c, 'side.pylon', pts, 420, 9, 0.05, '#3a3f4a')
}

// ------------------------------------------------------------------ the railroad

/** Sixty metres of railroad track along the road: ballast, ties and rails. Place a run 60 m apart. */
function rails(c: PropCtx, len: number, z: number): void {
  const b = c.b
  // The ballast runs down into the ground: where the land falls away under a long straight line it stands on an embankment.
  footed(b, len, 0.3, 3.4, 0, z, '#8a8680', 0)
  for (let x = -len / 2 + 1; x < len / 2; x += 3) flat(c, 0.36, 2.6, x, 0.32, z, '#4f3f30')
  for (const s of [-0.72, 0.72]) sbox(b, len, 0.16, 0.09, 0, 0.4, z + s, '#6a6460', 0)
}

const railTrack: PropBuilder = (c) => rails(c, 60, 0)

/** One freight car, built round x = 0 with its length along x. */
function freightCar(w: Batch, kind: number, x: number, tint: string): void {
  // Trucks and couplers under every car.
  for (const s of [-1, 1]) {
    w.box(2.2, 0.7, 2.3, x + s * 4.6, 0.75, 0, '#1c1e24')
    w.box(0.9, 0.24, 0.3, x + s * 7.1, 1.0, 0, '#1c1e24')
  }
  if (kind === 0) {
    // A boxcar.
    sbox(w, 13.4, 3.4, 2.9, x, 3.0, 0, tint, 0.15)
    sbox(w, 13.6, 0.2, 3.0, x, 4.78, 0, tone(tint, 0.8), 0)
    for (const s of [-1, 1]) plane(w, 2.6, 2.9, x, 2.9, s * 1.46, tone(tint, 0.82), s > 0 ? 0 : Math.PI)
  } else if (kind === 1) {
    // A covered hopper: slope-ended, ribbed.
    sbox(w, 12.8, 2.4, 2.9, x, 3.5, 0, tint, 0.15)
    for (const s of [-1, 1]) wedge(w, 2.9, 1.3, 3.2, x + s * 4.8, 1.0, 0, tint, (-s * Math.PI) / 2)
    sbox(w, 6.4, 1.3, 2.8, x, 1.65, 0, tone(tint, 0.85), 0)
    for (let i = 0; i < 5; i++) sbox(w, 0.14, 2.4, 3.0, x - 5.2 + i * 2.6, 3.5, 0, tone(tint, 0.8), 0)
    sbox(w, 12, 0.2, 1.0, x, 4.8, 0, tone(tint, 0.7), 0)
  } else if (kind === 2) {
    // A tank car.
    w.cyl(1.45, 1.45, 12.6, x, 2.9, 0, tint, 10, 0, 0, Math.PI / 2)
    w.cyl(0.5, 0.5, 0.7, x, 4.5, 0, tone(tint, 0.8), 7)
    sbox(w, 13.6, 0.3, 2.4, x, 1.35, 0, '#22262e', 0)
    w.cyl(1.47, 1.47, 0.4, x, 2.9, 0, '#f2c230', 10, 0, 0, Math.PI / 2)
  } else if (kind === 3) {
    // A gondola heaped with gravel.
    sbox(w, 13.4, 1.9, 2.9, x, 2.25, 0, tint, 0.15)
    for (let i = 0; i < 6; i++) sbox(w, 0.14, 1.9, 3.0, x - 5.5 + i * 2.2, 2.25, 0, tone(tint, 0.8), 0)
    w.ball(6.2, 0.7, 1.25, x, 3.1, 0, '#b9b3a4', 1)
  } else {
    // A flat car with two containers.
    sbox(w, 13.6, 0.4, 2.8, x, 1.4, 0, '#3a3f4a', 0)
    sbox(w, 6.0, 2.6, 2.4, x - 3.3, 2.9, 0, tint, 0.15)
    sbox(w, 6.0, 2.6, 2.4, x + 3.3, 2.9, 0, tone(tint, 0.7), 0.15)
  }
}

/**
 * A freight train that runs back and forth along 300 m of track laid beside the road: an
 * engine and five cars. text is the railroad's name on the boxcar. The track is 4 m behind the
 * origin. Two draw calls (the train, and its lettering).
 */
const train: PropBuilder = (c) => {
  const LEN = 300
  const z = -4
  rails(c, LEN, z)
  const livery = pick(c, [['#e8b923', '#1f3f8a'], ['#c8322c', '#f4f6fa'], ['#2f5d4f', '#e8c33a'], ['#1f55c9', '#f4f6fa']] as const, 1)
  const tints = ['#8a3a26', '#b9c2c9', '#22262e', '#6a4a3a', '#2f5d8a', '#c8a23a', '#7a2f2a'] as const
  const kinds = [0, 1, 2, 3, 4, 1, 0]
  const cars = 5
  const total = 17 + cars * 14.6
  let boxAt = 0
  const m = c.part((w) => {
    // The engine leads at +x.
    const ex = total / 2 - 8.5
    for (const s of [-1, 1]) w.box(3.4, 0.9, 2.4, ex + s * 4.6, 0.85, 0, '#1c1e24')
    sbox(w, 16.4, 0.5, 3.0, ex, 1.55, 0, '#22262e', 0)
    sbox(w, 9.6, 2.5, 2.5, ex - 2.6, 3.05, 0, livery[0], 0.15)
    sbox(w, 3.2, 3.3, 3.0, ex + 4.0, 3.45, 0, livery[0], 0.15)
    sbox(w, 2.4, 1.9, 2.4, ex + 6.9, 2.75, 0, livery[0], 0.15)
    sbox(w, 16.5, 0.5, 3.06, ex, 2.2, 0, livery[1], 0)
    for (const s of [-1, 1]) plane(w, 2.0, 0.9, ex + 4.0, 4.3, s * 1.52, '#27304a', s > 0 ? 0 : Math.PI)
    plane(w, 2.4, 0.9, ex + 5.62, 4.3, 0, '#27304a', Math.PI / 2)
    sbox(w, 3.5, 0.2, 3.2, ex + 4.0, 5.2, 0, tone(livery[0], 0.8), 0)
    for (let i = 0; i < 3; i++) w.cyl(0.5, 0.5, 0.3, ex - 5.5 + i * 2.6, 4.45, 0, '#3a3f4a', 7)
    sbox(w, 0.5, 0.5, 0.5, ex + 8.0, 3.4, 0, '#fff1b8', 0)
    sbox(w, 0.3, 1.2, 2.8, ex + 8.25, 1.3, 0, '#c8322c', 0)
    for (let i = 0; i < cars; i++) {
      const kind = kinds[(i + Math.floor(c.r(2) * 7)) % 7]
      const x = total / 2 - 17 - 7.3 - i * 14.6
      if (kind === 0 && !boxAt) boxAt = x
      freightCar(w, kind, x, tints[(i * 2 + Math.floor(c.r(3) * 7)) % 7])
    }
  })
  const name = c.text ?? 'WEST TEXAS & PACIFIC'
  if (boxAt) {
    const words = c.signPart(name, 9.6, 1.1, { bg: 'none', fg: '#f4f1e6', gap: 2.94 })
    words.position.set(boxAt, 3.9, 0)
    m.add(words)
  }
  const [wx, wy, wz] = c.world(0, 0.48, z)
  const dx = Math.cos(c.yaw) * c.scale
  const dz = -Math.sin(c.yaw) * c.scale
  m.rotation.y = c.yaw
  m.scale.setScalar(c.scale)
  const travel = (LEN - total) / 2 - 4
  const phase = c.r(4) * 6.28
  c.animate((t) => {
    // Out and back in 50 seconds, easing to a stop at each end.
    const s = Math.sin(t * 0.1257 + phase) * travel
    m.position.set(wx + dx * s, wy, wz + dz * s)
  })
}

// ------------------------------------------------------------------ in the sky

/**
 * A blimp with the Mighty Wash logo on both flanks, circling 150 m out and 80 m up round where
 * it is placed. Two draw calls (the blimp, and its logos).
 */
const blimp: PropBuilder = (c) => {
  const m = c.part((w) => {
    // Its length along x, the nose at +x.
    w.ball(17, 5.2, 5.2, 0, 0, 0, '#f4f6fa', 1)
    w.ball(4.5, 3.2, 3.2, 12.9, 0, 0, RED, 1)
    w.ball(5, 3.4, 3.4, -12.2, 0, 0, BLUE, 1)
    for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      sbox(w, 5.5, 4.2, 0.3, -14.2, Math.cos(a) * 3.6, Math.sin(a) * 3.6, BLUE, 0, 0, a)
    }
    sbox(w, 5.4, 1.5, 1.9, 1, -5.6, 0, '#dfe3e8', 0.15)
    for (const s of [-1, 1]) plane(w, 4.4, 0.6, 1, -5.4, s * 0.96, '#27304a', s > 0 ? 0 : Math.PI)
    for (const s of [-1, 1]) w.cyl(0.5, 0.5, 1.4, -1.4, -5.6, s * 1.6, '#8b949e', 6, 0, 0, Math.PI / 2)
  })
  const logo = c.logoPart(15, 10.56)
  logo.position.set(0.3, 0.2, 0)
  m.add(logo)
  m.scale.setScalar(c.scale)
  const R = 150 * c.scale
  const up = 80 * c.scale
  const phase = c.r(1) * 6.28
  const cx = c.x
  const cy = c.y
  const cz = c.z
  c.animate((t) => {
    const a = phase + t * 0.045
    m.position.set(cx + Math.cos(a) * R, cy + up + Math.sin(t * 0.3) * 2, cz + Math.sin(a) * R)
    m.rotation.y = Math.atan2(-Math.cos(a), -Math.sin(a))
  })
}

/** A yellow crop duster circling low: 70 m out, 16 m up, banked into its turn. One draw call. */
const cropDuster: PropBuilder = (c) => {
  const col = pick(c, ['#f2c230', '#f4f6fa', '#e02b2b'] as const, 1)
  const m = c.part((w) => {
    // Its nose at +x.
    sbox(w, 5.2, 1.1, 1.0, 0.4, 0, 0, col, 0.15)
    frustum(w, 1.0, 1.1, 3.0, -2.2, 0, 0, col, 0.3)
    w.cyl(0.55, 0.62, 1.0, 3.3, 0, 0, '#3a3f4a', 7, 0, 0, Math.PI / 2)
    w.cyl(1.3, 1.3, 0.06, 3.85, 0, 0, '#9aa3ad', 9, 0, 0, Math.PI / 2)
    sbox(w, 1.9, 0.14, 11.6, 0.9, -0.35, 0, col, 0)
    sbox(w, 0.9, 0.12, 11.7, 0.9, -0.34, 0, BLUE, 0)
    sbox(w, 1.3, 0.7, 0.9, 0.2, 0.75, 0, '#27304a', 0)
    sbox(w, 1.1, 0.1, 3.6, -4.2, 0.2, 0, col, 0)
    sbox(w, 1.2, 1.5, 0.12, -4.3, 0.9, 0, BLUE, 0)
    for (const s of [-1, 1]) {
      tube(w, 1.2, -0.4, s * 0.9, 1.5, -1.5, s * 1.1, 0.05, '#3a3f4a', 3)
      w.cyl(0.34, 0.34, 0.2, 1.5, -1.5, s * 1.1, '#1c1e24', 7, Math.PI / 2)
    }
    tube(w, -0.6, -0.55, -5.2, -0.6, -0.55, 5.2, 0.04, '#8b949e', 3)
  })
  m.scale.setScalar(c.scale)
  m.rotation.order = 'YXZ'
  const R = 70 * c.scale
  const up = 16 * c.scale
  const phase = c.r(2) * 6.28
  const cx = c.x
  const cy = c.y
  const cz = c.z
  c.animate((t) => {
    const a = phase + t * 0.38
    m.position.set(cx + Math.cos(a) * R, cy + up + Math.sin(t * 0.7) * 3, cz + Math.sin(a) * R)
    m.rotation.y = Math.atan2(-Math.cos(a), -Math.sin(a))
    m.rotation.x = 0.42
  })
}

/** A hot-air balloon drifting up and down over where it is placed. seed changes its stripes. One draw call. */
const balloon: PropBuilder = (c) => {
  const sets = [[RED, YELLOW, BLUE], ['#9b5de5', '#f4f6fa', '#ff8a3a'], [BLUE, WHITE, RED], ['#3bb273', YELLOW, '#e02b2b'], ['#1f8a8a', '#f4f6fa', '#ff6fa8']] as const
  const tints = sets[Math.abs(Math.floor(c.r(1) * 5 + c.seed)) % 5]
  const m = c.part((w) => {
    // The envelope: rings stacked into a pear, striped.
    const prof = [1.2, 4.2, 6.6, 7.6, 7.2, 5.2, 0.6]
    const ys = [0, 3.4, 7, 10.6, 14, 16.8, 18.4]
    for (let k = 0; k < prof.length - 1; k++) w.cyl(prof[k + 1], prof[k], ys[k + 1] - ys[k], 0, 5 + (ys[k] + ys[k + 1]) / 2, 0, tints[k % 3], 10)
    w.cyl(1.2, 1.0, 0.5, 0, 4.9, 0, '#3a3f4a', 8)
    sbox(w, 1.5, 1.2, 1.5, 0, 0.6, 0, '#8a6a4a', 0.2)
    sbox(w, 1.6, 0.14, 1.6, 0, 1.2, 0, '#5a3f28', 0)
    for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) tube(w, sx * 0.7, 1.2, sz * 0.7, sx * 0.9, 4.8, sz * 0.9, 0.025, '#3a3f4a', 3)
    w.box(0.4, 0.5, 0.4, 0, 3.9, 0, '#ffb84a')
  })
  m.scale.setScalar(c.scale)
  const cx = c.x
  const cz = c.z
  const base = c.y + 38 * c.scale
  const phase = c.r(2) * 6.28
  const drift = 14 * c.scale
  c.animate((t) => {
    m.position.set(cx + Math.sin(t * 0.05 + phase) * drift, base + Math.sin(t * 0.11 + phase) * 9 * c.scale, cz + Math.cos(t * 0.037 + phase) * drift)
    m.rotation.y = t * 0.05 + phase
  })
}

export const PROPS: Record<string, PropBuilder> = {
  grandstand,
  bleachers,
  crowd_bank: crowdBank,
  spectators,
  pit_building: pitBuilding,
  timing_tower: timingTower,
  camera_tower: cameraTower,
  marshal_post: marshalPost,
  podium,
  tent,
  food_truck: foodTruck,
  jumbotron,
  banner,
  start_gantry: startGantry,
  arch_inflatable: archInflatable,
  guide_gantry: guideGantry,
  bunting: buntingSpan,
  pennant_line: pennantLine,
  traffic_light: trafficLight,
  traffic_signal_span: trafficSignalSpan,
  arrow_left: (c) => arrowBoard(c, -1),
  arrow_right: (c) => arrowBoard(c, 1),
  chevron_left: (c) => chevronPost(c, -1),
  chevron_right: (c) => chevronPost(c, 1),
  distance_board: distanceBoard,
  speed_limit: speedLimit,
  warning_sign: warningSign,
  stop_sign: stopSign,
  guide_sign: guideSign,
  city_limit: cityLimit,
  route_shield: routeShield,
  mile_marker: mileMarker,
  sponsor_board: sponsorBoard,
  railroad_crossing: railroadCrossing,
  mailbox,
  historical_marker: historicalMarker,
  tyre_stack: tyreStack,
  hay_bales: hayBales,
  cones,
  guard_rail: guardRail,
  catch_fence: catchFence,
  barrier,
  floodlight,
  street_lamp: streetLamp,
  pit_gear: pitGear,
  flagpole,
  flag_row: flagRow,
  windsock,
  tube_man: tubeMan,
  wash_pylon: washPylon,
  pay_kiosk: payKiosk,
  wash_queue: washQueue,
  vacuum_bay: vacuumBay,
  car: parked('car'),
  pickup: parked('pickup'),
  suv: parked('suv'),
  van: parked('van'),
  bus: parked('bus', '#f0b323'),
  tractor: (c) => vehicle(c, 'tractor', 0, 0, (c.flow * Math.PI) / 2, ['#2f7d32', '#c8322c', '#1f55c9', '#e8c33a'][Math.abs(c.seed) % 4], 1),
  semi,
  parked_row: parkedRow,
  cotton_module: cottonModule,
  pivot,
  stock_tank: stockTank,
  hay_stack: hayStack,
  ranch_gate: ranchGate,
  corral,
  powerline,
  pylon,
  rail_track: railTrack,
  train,
  blimp,
  crop_duster: cropDuster,
  balloon,
}
