// The Waco track's own landmarks: the mammoth dig and its skeleton, the lookout on the white
// bluff over the Brazos, the old grain silos downtown, a riverboat, and the small things of a
// Central Texas river park (limestone ledges, pecans, paintbrush, a picnic shelter).
// A track places one as 'waco.<name>' (see ../propkit.ts for what a builder is handed).
import type { Batch, Tint } from '../batch'
import { cornice, CROWD, door, flag, footed, frustum, hip, person, pick, plane, sbox, SKIN, tone, tube, walls, wedge, windows } from '../propkit'
import type { PropBuilder, PropCtx } from '../propkit'

const LIME = '#efe9d6'
const LIME_D = '#ddd4ba'
const LIME_S = '#c2b698'
const BONE = '#f3e8c8'
const TIMBER = '#7a5a3c'
const DARK = '#3a3f4a'
const WHITE = '#f4f6fa'
const RED = '#c8322c'
const TILE = '#b5523a'
const UPF = -Math.PI / 2

type V3 = [number, number, number]

/** The turn of a face that the oncoming drivers read. */
const against = (c: PropCtx): number => (-c.flow * Math.PI) / 2

/**
 * A Columbian mammoth's skeleton standing at (ox, oy, oz): its head toward its own +x turned by
 * ry, 4.9 m to the top of the skull and 9.7 m from tail to tusk tips at s = 1. About 620 triangles.
 */
function mammoth(b: Batch, ox: number, oy: number, oz: number, ry: number, s: number, tint: Tint = BONE): void {
  const cs = Math.cos(ry)
  const sn = Math.sin(ry)
  const far = tone(tint, 0.84)
  const P = (p: V3): V3 => [ox + (p[0] * cs + p[2] * sn) * s, oy + p[1] * s, oz + (-p[0] * sn + p[2] * cs) * s]
  const bone = (a: V3, e: V3, r: number, seg = 4, t: Tint = tint): void => {
    const A = P(a)
    const E = P(e)
    tube(b, A[0], A[1], A[2], E[0], E[1], E[2], r * s, t, seg)
  }
  const chain = (pts: V3[], r0: number, r1: number, seg = 4, t: Tint = tint): void => {
    for (let k = 0; k + 1 < pts.length; k++) bone(pts[k], pts[k + 1], r0 + ((r1 - r0) * k) / Math.max(1, pts.length - 2), seg, t)
  }
  const block = (w: number, h: number, d: number, p: V3, rz = 0, t: Tint = tint): void => {
    const A = P(p)
    sbox(b, w * s, h * s, d * s, A[0], A[1], A[2], t, 0.12, ry, 0, rz)
  }
  // The back: low at the hips, a high hump over the shoulders, down the neck to the skull.
  const spine: V3[] = [[-2.3, 2.85, 0], [-1.3, 3.35, 0], [-0.2, 3.72, 0], [0.9, 3.95, 0], [1.7, 3.82, 0], [2.35, 3.8, 0]]
  chain(spine, 0.17, 0.17, 5)
  for (const x of [0.2, 0.75, 1.3]) block(0.12, 0.7, 0.14, [x - 0.1, 4.2 - Math.abs(x - 0.9) * 0.2, 0], 0.3)
  const backY = (x: number): number => (x > 0.9 ? 3.95 : 3.95 - (0.9 - x) * 0.25)
  for (let k = 0; k < 7; k++) {
    const x = 1.25 - k * 0.4
    const y = backY(x)
    const wide = 1 - Math.abs(k - 3) * 0.06
    for (const side of [1, -1]) {
      const t = side > 0 ? tint : far
      bone([x, y - 0.05, 0.12 * side], [x - 0.05, y - 1.05, 0.98 * side * wide], 0.07, 3, t)
      bone([x - 0.05, y - 1.05, 0.98 * side * wide], [x - 0.22, y - 2.15, 0.52 * side * wide], 0.06, 3, t)
    }
  }
  bone([1.15, 1.78, 0], [-0.9, 1.55, 0], 0.09, 3)
  block(1.0, 0.8, 1.55, [-2.0, 2.75, 0], 0.5)
  for (const side of [1, -1]) {
    const t = side > 0 ? tint : far
    block(0.8, 1.25, 0.1, [1.12, 3.1, 0.84 * side], -0.25, t)
    // Fore leg, hind leg, and their feet.
    bone([1.2, 3.0, 0.78 * side], [1.05, 1.7, 0.8 * side], 0.16, 4, t)
    bone([1.05, 1.7, 0.8 * side], [1.2, 0.25, 0.8 * side], 0.13, 4, t)
    block(0.6, 0.3, 0.52, [1.3, 0.15, 0.8 * side], 0, t)
    bone([-1.95, 2.6, 0.72 * side], [-1.5, 1.55, 0.74 * side], 0.16, 4, t)
    bone([-1.5, 1.55, 0.74 * side], [-1.85, 0.25, 0.74 * side], 0.13, 4, t)
    block(0.6, 0.3, 0.52, [-1.75, 0.15, 0.74 * side], 0, t)
    // A tusk: out of its socket forward and down, then round, up and in.
    chain([[3.35, 2.45, 0.3 * side], [4.2, 1.55, 0.75 * side], [5.2, 1.15, 1.2 * side], [6.1, 1.45, 1.3 * side], [6.7, 2.25, 0.95 * side], [6.85, 3.1, 0.4 * side]], 0.2, 0.05, 5, '#fbf6e6')
    block(0.26, 0.26, 0.14, [3.02, 3.82, 0.56 * side], 0, '#4a3f30')
  }
  // The skull: a tall dome, the long sockets of the tusks, the jaw.
  const H = P([2.85, 4.0, 0])
  b.ball(0.72 * s, 0.95 * s, 0.66 * s, H[0], H[1], H[2], tint, 1, ry)
  block(0.6, 1.55, 0.84, [3.22, 3.05, 0], -0.35)
  block(1.05, 0.32, 0.62, [2.75, 2.48, 0], 0.2, far)
  chain([[-2.4, 2.8, 0], [-2.9, 2.2, 0], [-3.0, 1.5, 0]], 0.07, 0.03, 3)
}

/** The skeleton on a limestone plinth, side on to the road with its tusks toward the cars. `text` is the plaque. */
const mammothStatue: PropBuilder = (c) => {
  const b = c.b
  footed(b, 15.6, 0.9, 5.6, 0, 0, LIME_D, 0.2)
  sbox(b, 16.2, 0.22, 6.2, 0, 0.11, 0, LIME_S, 0)
  mammoth(b, c.flow * 1.2, 0.9, 0, c.flow > 0 ? Math.PI : 0, 1.5)
  c.sign(c.text ?? 'COLUMBIAN MAMMOTH', 7, 0.56, 0, 0.5, 2.83, { bg: '#3b2f25', fg: '#f1e6cf' })
}

function paintMural(g: CanvasRenderingContext2D, w: number, h: number): void {
  const sky = g.createLinearGradient(0, 0, 0, h)
  // Kept dark: the pale skeleton stands in front of it.
  sky.addColorStop(0, '#16324a')
  sky.addColorStop(0.62, '#3f7f86')
  sky.addColorStop(0.63, '#3f5a34')
  sky.addColorStop(1, '#263d24')
  g.fillStyle = sky
  g.fillRect(0, 0, w, h)
  g.fillStyle = '#9fc9c4'
  g.beginPath()
  g.arc(w * 0.82, h * 0.2, h * 0.1, 0, Math.PI * 2)
  g.fill()
  const beast = (x: number, y: number, k: number): void => {
    g.fillStyle = '#1c1512'
    g.beginPath()
    g.ellipse(x, y - k * 0.62, k * 0.62, k * 0.4, 0, 0, Math.PI * 2)
    g.fill()
    g.beginPath()
    g.ellipse(x + k * 0.55, y - k * 0.9, k * 0.3, k * 0.36, 0, 0, Math.PI * 2)
    g.fill()
    for (const lx of [-0.42, -0.2, 0.22, 0.44]) g.fillRect(x + lx * k - k * 0.07, y - k * 0.5, k * 0.15, k * 0.5)
    g.fillRect(x + k * 0.74, y - k * 0.86, k * 0.11, k * 0.7)
    g.strokeStyle = '#8f8a70'
    g.lineWidth = Math.max(1.5, k * 0.07)
    g.beginPath()
    g.arc(x + k * 0.86, y - k * 0.62, k * 0.3, Math.PI * 0.55, Math.PI * 1.9, true)
    g.stroke()
  }
  beast(w * 0.2, h * 0.96, h * 0.62)
  beast(w * 0.5, h * 0.9, h * 0.44)
  beast(w * 0.7, h * 0.86, h * 0.3)
}

/** The roof sign of the dig: a Columbian mammoth in profile, cut out, walking toward +x. */
function paintMammoth(g: CanvasRenderingContext2D, w: number, h: number): void {
  const X = (x: number): number => (x / 384) * w
  const Y = (y: number): number => (y / 256) * h
  const leg = (x0: number, x1: number, top: number, tint: string): void => {
    g.fillStyle = tint
    g.beginPath()
    g.moveTo(X(x0 + 4), Y(top))
    g.lineTo(X(x0), Y(238))
    g.quadraticCurveTo(X(x0 - 2), Y(250), X(x0 + 8), Y(250))
    g.lineTo(X(x1 - 2), Y(250))
    g.quadraticCurveTo(X(x1 + 6), Y(250), X(x1 + 2), Y(238))
    g.lineTo(X(x1 - 2), Y(top))
    g.fill()
  }
  const body = (): void => {
    g.beginPath()
    g.moveTo(X(66), Y(160))
    g.bezierCurveTo(X(52), Y(120), X(78), Y(84), X(120), Y(72))
    g.bezierCurveTo(X(150), Y(58), X(186), Y(44), X(214), Y(50))
    g.bezierCurveTo(X(228), Y(54), X(236), Y(58), X(244), Y(50))
    g.bezierCurveTo(X(256), Y(22), X(300), Y(18), X(312), Y(52))
    g.bezierCurveTo(X(322), Y(78), X(330), Y(120), X(326), Y(164))
    g.bezierCurveTo(X(324), Y(196), X(316), Y(222), X(332), Y(232))
    g.bezierCurveTo(X(344), Y(238), X(352), Y(226), X(348), Y(216))
    g.bezierCurveTo(X(364), Y(226), X(356), Y(254), X(330), Y(250))
    g.bezierCurveTo(X(296), Y(246), X(298), Y(196), X(296), Y(160))
    g.bezierCurveTo(X(294), Y(140), X(286), Y(132), X(274), Y(136))
    g.bezierCurveTo(X(266), Y(150), X(262), Y(170), X(258), Y(190))
    g.lineTo(X(212), Y(190))
    g.bezierCurveTo(X(190), Y(182), X(160), Y(182), X(140), Y(192))
    g.lineTo(X(96), Y(196))
    g.bezierCurveTo(X(80), Y(188), X(70), Y(176), X(66), Y(160))
    g.closePath()
  }
  // A pale edge all round, as on a painted cut-out, so it stands off the sky and the trees.
  g.lineJoin = 'round'
  g.strokeStyle = '#f3e2b3'
  g.lineWidth = X(12)
  body()
  g.stroke()
  leg(176, 210, 170, '#6a4326')
  leg(128, 160, 176, '#6a4326')
  const fur = g.createLinearGradient(0, Y(20), 0, Y(250))
  fur.addColorStop(0, '#b0763f')
  fur.addColorStop(0.55, '#8f5c32')
  fur.addColorStop(1, '#774a28')
  g.fillStyle = fur
  body()
  g.fill()
  leg(214, 256, 170, '#8f5c32')
  leg(96, 138, 176, '#8a5830')
  // The shag along the back and under the belly.
  g.strokeStyle = '#6a4326'
  g.lineWidth = X(3)
  for (let k = 0; k < 9; k++) {
    g.beginPath()
    g.moveTo(X(92 + k * 16), Y(100 - Math.sin(k * 0.45) * 30))
    g.lineTo(X(88 + k * 16), Y(122 - Math.sin(k * 0.45) * 30))
    g.stroke()
  }
  // Ear, eye, and the great tusk sweeping down, out and up.
  g.fillStyle = '#774a28'
  g.beginPath()
  g.ellipse(X(262), Y(74), X(13), Y(22), 0.25, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#1c1512'
  g.beginPath()
  g.arc(X(292), Y(66), X(4.5), 0, Math.PI * 2)
  g.fill()
  g.strokeStyle = '#f3e2b3'
  g.lineWidth = X(20)
  g.lineCap = 'round'
  g.beginPath()
  g.moveTo(X(300), Y(128))
  g.bezierCurveTo(X(296), Y(190), X(350), Y(214), X(372), Y(150))
  g.stroke()
  g.strokeStyle = '#fbf6e6'
  g.lineWidth = X(11)
  g.beginPath()
  g.moveTo(X(300), Y(128))
  g.bezierCurveTo(X(296), Y(190), X(350), Y(214), X(372), Y(150))
  g.stroke()
}

/** A great tusk standing out of the ground at (x, z), sweeping up and in toward x = 0: half of the arch before the dig. */
function tuskArch(b: Batch, side: number, z: number): void {
  const pts: V3[] = [[12.4, -1.5, z], [13.6, 3.2, z], [13.3, 6.6, z + 0.3], [11.6, 9.4, z + 0.6], [8.8, 11.2, z + 0.8], [5.6, 11.9, z + 0.9]]
  for (let k = 0; k + 1 < pts.length; k++) {
    const r = 0.95 - k * 0.17
    tube(b, side * pts[k][0], pts[k][1], pts[k][2], side * pts[k + 1][0], pts[k + 1][1], pts[k + 1][2], r, k % 2 ? '#f3ead0' : '#fbf6e6', 6)
  }
  frustum(b, 3, 3, 0.9, side * 12.4, 0, z, LIME_S, 0.75, 0, 0.2)
}

/**
 * The mammoth dig: a limestone and glass hall open to the road, a mounted Columbian mammoth
 * standing over the bone bed inside, two great tusks arching over its forecourt and a painted
 * mammoth walking along its roof. Stands BEHIND its origin, 37 m wide, 18 deep, 21 to the top
 * of the roof sign. `text` is the name on its beam.
 */
const mammothDig: PropBuilder = (c) => {
  const b = c.b
  const zinc = '#5e6b70'
  footed(b, 37, 0.45, 18, 0, -9, LIME_D, 0.2)
  wedge(b, 22, 0.45, 1.6, 0, 0, 0.75, LIME_S)
  plane(b, 21, 13, 0, 0.48, -8.6, '#c9a878', 0, UPF)
  sbox(b, 37, 9, 0.6, 0, 4.95, -17.6, LIME_D, 0.2)
  for (const s of [-1, 1]) {
    sbox(b, 0.6, 9, 17, s * 18.2, 4.95, -9, LIME, 0.2)
    for (const x of [17.6, 11]) {
      sbox(b, 1.6, 9, 1.6, s * x, 4.95, -0.85, LIME, 0.2)
      sbox(b, 1.9, 0.4, 1.9, s * x, 0.65, -0.85, LIME_S, 0)
    }
    // A glazed bay each end, over a low wall.
    sbox(b, 5, 1.5, 0.5, s * 14.3, 1.2, -0.8, LIME_D, 0.1)
    plane(b, 5, 6.2, s * 14.3, 5.05, -0.7, '#8fc0d6')
    plane(b, 0.16, 6.2, s * 14.3, 5.05, -0.64, DARK)
    plane(b, 5, 0.16, s * 14.3, 5.05, -0.64, DARK)
    // Bones still in the ground, on a bank of the bed.
    sbox(b, 5.5, 0.7, 5, s * 7, 0.8, -4.4, '#b89468', 0.1, 0.2 * s)
    tube(b, s * 5.2, 1.2, -3.2, s * 7.2, 1.55, -4.4, 0.16, '#fbf6e6', 4)
    tube(b, s * 7.2, 1.55, -4.4, s * 8.9, 1.25, -5.4, 0.11, '#fbf6e6', 4)
    for (let k = 0; k < 4; k++) tube(b, s * (5.4 + k * 0.7), 1.1, -5.6, s * (5.6 + k * 0.7), 1.65, -5.0, 0.06, BONE, 3)
    // A tall banner at each corner.
    b.cyl(0.07, 0.1, 8, s * 19.6, 4, 1.4, '#c9d2da', 5)
    flag(c, s * 19.6 + 0.05, 7.8, 1.4, 1.3, 5.2, ['#d86a1c', '#d86a1c', '#f3e2b3', '#d86a1c', '#d86a1c'], 0, 2, 5, 0.22)
  }
  // The roof: a deep zinc slab on a timber beam, a glazed lantern along its ridge.
  sbox(b, 37, 1.6, 0.8, 0, 8.7, -0.75, '#a8743f', 0.1)
  sbox(b, 41, 0.6, 22.5, 0, 9.8, -8, zinc, 0)
  sbox(b, 22, 1.5, 8.5, 0, 10.85, -9, '#9cc7da', 0)
  sbox(b, 24.5, 0.4, 11, 0, 11.8, -9, zinc, 0)
  c.sign(c.text ?? 'MAMMOTH DIG', 16, 1.25, 0, 8.7, -0.32, { bg: '#2f2a26', fg: '#f3e2b3', px: 96 })
  // The roof sign on its frame, read from the whole descent, and the tusk arch over the forecourt.
  for (const turn of [0, Math.PI]) c.art('waco.mammothsign', 384, 256, paintMammoth, 14.4, 9.6, 0, 16.2, -1.4, turn)
  for (const s of [-1, 1]) {
    sbox(b, 0.36, 7.4, 0.36, s * 4.4, 13.8, -1.75, DARK, 0)
    tube(b, s * 4.4, 15.6, -1.75, s * 4.4, 10.1, -6.5, 0.12, DARK, 4)
    tuskArch(b, s, 3.4)
  }
  sbox(b, 9.2, 0.3, 0.3, 0, 12.2, -1.75, DARK, 0)
  c.art('waco.mural', 384, 128, paintMural, 24, 7.6, 0, 4.9, -17.25)
  mammoth(b, c.flow * 0.8, 0.48, -9.4, c.flow > 0 ? Math.PI : 0, 1.32)
  for (const [x, k] of [[-9.2, 1], [-8.1, 2], [8.4, 3], [9.6, 4], [3.2, 5]] as const) person(b, x, 0.46, k === 5 ? -2.2 : -2.9, pick(c, CROWD, k), pick(c, SKIN, k + 9), Math.PI + (k - 3) * 0.2, k === 2 ? 1.25 : 1.7)
}

/** Where the bones came out of the creek bank: an open pit under a shade canopy, tusks and ribs half out of the clay, two diggers. */
const digPit: PropBuilder = (c) => {
  const b = c.b
  const clay = '#b89468'
  plane(b, 11, 8, 0, 0.06, 0, '#a8845c', 0, UPF)
  plane(b, 7, 4.6, 0, 0.09, 0, '#8f6e4a', 0, UPF)
  sbox(b, 4.5, 1.2, 3, -6.4, 0.3, -2.6, clay, 0.2, 0.3)
  sbox(b, 2.6, 0.8, 2.2, -4.6, 0.2, -4, tone(clay, 0.9), 0.2, -0.4)
  tube(b, -2.4, 0.15, 0.6, -0.6, 0.5, 0.1, 0.2, '#fbf6e6', 5)
  tube(b, -0.6, 0.5, 0.1, 1.3, 0.4, -0.7, 0.14, '#fbf6e6', 5)
  tube(b, 1.3, 0.4, -0.7, 2.5, 0.15, -0.3, 0.08, '#fbf6e6', 4)
  for (let k = 0; k < 5; k++) tube(b, -1.6 + k * 0.6, 0.1, -1.5, -1.5 + k * 0.6, 0.62, -1.0, 0.06, BONE, 3)
  b.ball(0.5, 0.42, 0.45, 2.1, 0.3, 1.2, BONE, 0)
  // Strings on stakes round the square, a canopy on four poles.
  for (const [x, z] of [[-3.5, -2.3], [3.5, -2.3], [3.5, 2.3], [-3.5, 2.3]]) sbox(b, 0.08, 0.6, 0.08, x, 0.3, z, '#e8c33a', 0)
  for (const s of [-1, 1]) {
    tube(b, -3.5, 0.55, s * 2.3, 3.5, 0.55, s * 2.3, 0.02, '#f4f6fa', 3)
    tube(b, s * 3.5, 0.55, -2.3, s * 3.5, 0.55, 2.3, 0.02, '#f4f6fa', 3)
    for (const z of [-3, 3]) b.cyl(0.07, 0.07, 3.6, s * 4.4, 1.8, z, '#c9d2da', 5)
  }
  hip(b, 9.8, 7.2, 1.1, 0, 3.6, 0, '#e9dfc4', 0.5)
  person(b, 1.6, 0.05, 0.3, '#d86a1c', pick(c, SKIN, 1), 2.2, 1.2)
  person(b, -2.9, 0.05, 1.5, '#2f6fb5', pick(c, SKIN, 2), -0.6)
  // A wheelbarrow of spoil.
  sbox(b, 0.8, 0.4, 1.2, 4.6, 0.6, 3.2, '#2f7d4f', 0.1, 0.4)
  b.cyl(0.25, 0.25, 0.1, 4.9, 0.25, 3.9, '#22262e', 7, 0, 0.4, Math.PI / 2)
}

/**
 * The two old grain silos downtown: rusted steel 36 m tall, a headhouse across their tops, the
 * brick mill beside them. Stands ON the silos' middle. `text`: 'BRAZOS|FEED CO', one name a silo.
 */
const silos: PropBuilder = (c) => {
  const b = c.b
  const names = (c.text ?? 'BRAZOS|FEED CO').split('|')
  const rust = ['#b0714a', '#9c5c38', '#a8683f', '#8a4f30']
  const r = 5.4
  for (const s of [-1, 1]) {
    const x = s * 5.6
    b.cyl(r + 0.12, r + 0.12, 5, x, -0.5, 0, '#8d8a80', 12)
    for (let k = 0; k < 4; k++) b.cyl(r - (k % 2) * 0.07, r - (k % 2) * 0.07, 8.2, x, 6.1 + k * 8.2, 0, rust[(k + (s > 0 ? 1 : 0)) % 4], 12)
    b.cone(r + 0.3, 2.6, x, 35.9, 0, '#6b4634', 12)
    // Streaks of old paint and rust down the road side, the faded name, a ladder.
    c.band(names[s > 0 ? 1 : 0] ?? names[0], r + 0.06, 9.5, 2.7, x, 25.5, 0, { ry: 0, bg: 'none', fg: '#f1e6cf', px: 96 })
    sbox(b, 0.7, 33, 0.5, x + s * r * 0.82, 17.5, -r * 0.62, '#5e554c', 0)
    tube(b, x, 37, 0, 0, 39.2, 0, 0.3, '#7d858c', 5)
  }
  sbox(b, 9, 3.2, 3.6, 0, 39.6, 0, '#8a8f93', 0.15)
  wedge(b, 9.4, 1.1, 4, 0, 41.2, 0, '#6b4634')
  plane(b, 1.1, 1, -2.2, 39.8, 1.82, '#3b4a5e')
  plane(b, 1.1, 1, 2.2, 39.8, 1.82, '#3b4a5e')
  // The mill: brick, a row of loading doors, its name fading on a painted band.
  const m = walls(b, 22, 8.5, 13, '#9b4a36', 22.5, -1.5)
  cornice(b, m.front, 22, 8.5, '#d9cbb0')
  for (const u of [-7, 0, 7]) door(c, m.front, u, 3.4, 3.6, '#5b6a70', { frame: '#d9cbb0' })
  windows(c, m.front, -8.5, 8.5, 5.4, 1.5, 1.2, 6, 3, { frame: '#d9cbb0' })
  c.sign('FEED & GRAIN', 13, 1.3, 22.5, 7.3, 5.07, { bg: '#e6d9bb', fg: '#7a2f22' })
  footed(b, 20, 1.1, 2.4, 22.5, 6.2, '#b9b6ac', 0.1, 0, 1)
  // The gallery that carried grain from the mill to the headhouse.
  tube(b, 17, 8.6, -2, 5, 38.4, 0, 0.7, '#7d858c', 4)
}

/**
 * The lookout on the bluff: a crag of white limestone with a walled terrace on top, a stone
 * shelter under a tile roof, a telescope, the Texas flag. Its origin is at road height near the
 * terrace's middle. Stand it 17.9 m off the road (the last of the level run-off) where a cliff
 * road keeps a shelf of ground between two drops: the terrace then reaches from 11 m off the
 * road out to 27 m on its crag, and everything solid on it is 17 m out or more.
 */
const lookout: PropBuilder = (c) => {
  const b = c.b
  // The crag: three leaning masses and the spurs and fallen blocks that break their outline,
  // so it reads as a bluff and not as a built tower.
  frustum(b, 26, 22, 14, 0, -37, -3, LIME_S, 0.8, 0.34, 0.3)
  frustum(b, 21, 17.5, 12.2, 0.5, -23, -2.6, LIME_D, 0.9, -0.3, 0.25)
  frustum(b, 19, 15.6, 10.6, 0, -10.8, -2.2, LIME, 0.95, 0.1, 0.2)
  frustum(b, 9, 7, 17, -11, -30, -6.5, LIME_D, 0.5, 0.5, 0.3)
  frustum(b, 8, 9, 21, 11.5, -32, -5.5, LIME_S, 0.45, -0.4, 0.3)
  frustum(b, 7, 6, 10, -9.6, -14, -9.4, LIME, 0.55, 0.9, 0.25)
  frustum(b, 6, 7, 12, 9.2, -13.5, -9.8, LIME_D, 0.55, -0.7, 0.25)
  frustum(b, 10, 6, 13, 1, -27.5, -12.4, LIME, 0.55, 0.15, 0.3)
  sbox(b, 17.8, 0.5, 16.4, 0, -0.2, -1, '#d2c9b0', 0)
  // The parapet round three sides, pillars at its corners; bollards toward the road.
  sbox(b, 17.8, 1.0, 0.5, 0, 0.55, -8.95, LIME, 0.1)
  for (const s of [-1, 1]) {
    sbox(b, 0.5, 1.0, 15.4, s * 8.65, 0.55, -1.5, LIME, 0.1)
    for (const z of [-8.95, -1.5, 6.2]) {
      sbox(b, 0.85, 1.55, 0.85, s * 8.65, 0.8, z, LIME_D, 0.1)
      frustum(b, 1.05, 1.05, 0.4, s * 8.65, 1.55, z, LIME_S, 0.2)
    }
    for (const x of [2.2, 6]) sbox(b, 0.42, 0.8, 0.42, s * x, 0.45, 6.6, LIME_D, 0.1)
    // The shelter's columns.
    for (const z of [-6.6, -1.0]) sbox(b, 0.62, 3.3, 0.62, -3.6 + s * 3.3, 1.7, z, LIME, 0.15)
  }
  sbox(b, 7.9, 0.42, 6.9, -3.6, 3.55, -3.8, TIMBER, 0)
  hip(b, 9.6, 8.8, 2.6, -3.6, 3.76, -3.8, TILE, 0.32)
  // The lookout tower at the cliff corner: the thing a driver sees from the bridge, the bluff
  // road and the riverfront. A stone shaft, an open belvedere under a tile roof, the flag on top.
  const tx = 5.5
  const tz = -5.6
  frustum(b, 5.6, 5.6, 2.2, tx, 0, tz, LIME_D, 0.82, 0, 0.2)
  sbox(b, 4.4, 9.4, 4.4, tx, 4.7, tz, LIME, 0.22)
  sbox(b, 5, 0.4, 5, tx, 6.1, tz, LIME_S, 0)
  sbox(b, 5.8, 0.45, 5.8, tx, 9.5, tz, LIME_S, 0)
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) sbox(b, 0.6, 2.9, 0.6, tx + sx * 2.5, 11.15, tz + sz * 2.5, LIME, 0.15)
    sbox(b, 0.3, 1.0, 4.6, tx + sx * 2.6, 10.2, tz, LIME_D, 0.1)
    sbox(b, 4.6, 1.0, 0.3, tx, 10.2, tz + sx * 2.6, LIME_D, 0.1)
  }
  sbox(b, 6.2, 0.35, 6.2, tx, 12.75, tz, TIMBER, 0)
  hip(b, 7.2, 7.2, 2.6, tx, 12.9, tz, TILE, 0.08)
  plane(b, 1.3, 2.4, tx, 1.25, tz + 2.24, DARK)
  plane(b, 0.6, 1.5, tx, 7.6, tz + 2.24, DARK)
  for (const sx of [-1, 1]) plane(b, 0.6, 1.5, tx + sx * 2.24, 4.2, tz, DARK, (sx * Math.PI) / 2)
  person(b, tx - 1, 9.72, tz - 1.6, pick(c, CROWD, 2), pick(c, SKIN, 1), Math.PI)
  person(b, tx + 1.2, 9.72, tz + 1.5, pick(c, CROWD, 6), pick(c, SKIN, 3), 0.4)
  // People at the wall, one at the telescope.
  person(b, -1.6, 0.05, -8.1, pick(c, CROWD, 1), pick(c, SKIN, 2), Math.PI)
  person(b, -0.6, 0.05, -8.2, pick(c, CROWD, 3), pick(c, SKIN, 4), Math.PI, 1.2)
  person(b, 1.9, 0.05, -7.4, pick(c, CROWD, 5), pick(c, SKIN, 6), Math.PI)
  person(b, -6.6, 0.05, 2.4, pick(c, CROWD, 7), pick(c, SKIN, 8), 1.2)
  b.cyl(0.08, 0.11, 1.25, 1.9, 0.65, -8.2, DARK, 6)
  sbox(b, 0.34, 0.3, 0.62, 1.9, 1.42, -8.2, '#2f6fb5', 0)
  // The Lone Star flag, from the tower's roof.
  b.cyl(0.07, 0.11, 6.4, tx, 18.4, tz, '#c9d2da', 6)
  flag(c, tx + 0.05, 21.5, tz, 3.6, 2.3, (i, j) => (i < 2 ? '#1f3f9a' : j === 0 ? WHITE : RED), 0, 6, 2, 0.3)
  // Its name, toward the cars as they come.
  const ry = against(c)
  const sx = -c.flow * 7.4
  for (const u of [-1.5, 1.5]) sbox(b, 0.16, 2.4, 0.16, sx + c.flow * 0.14, 1.25, 4.6 + u, TIMBER, 0)
  sbox(b, 0.12, 1.3, 4.4, sx + c.flow * 0.04, 2.5, 4.6, '#3b2f25', 0)
  c.sign(c.text ?? 'LOVERS LEAP', 4.2, 1.1, sx - c.flow * 0.05, 2.5, 4.6, { ry, bg: '#3b2f25', fg: '#f1e6cf', sub: 'BLUFF LOOKOUT' })
}

/** Three limestone posts along a cliff edge, 2.9 m apart: place a run 8.7 m apart. They mark the edge and stop nobody. */
const bluffPosts: PropBuilder = (c) => {
  // White with a red band: they must read as edge markers, not as headstones.
  for (const x of [-2.9, 0, 2.9]) {
    sbox(c.b, 0.42, 1.15, 0.42, x, 0.57, 0, WHITE, 0.1)
    sbox(c.b, 0.46, 0.24, 0.46, x, 0.86, 0, RED, 0)
  }
}

/** A ledge of layered white limestone breaking out of the hillside, about 9 m long and 2.6 high. */
const ledge: PropBuilder = (c) => {
  const b = c.b
  const a = c.r(1) * 0.5 - 0.25
  sbox(b, 9.2, 1.9, 4.4, 0, 0.1, -0.4, LIME_D, 0.3, a)
  sbox(b, 7.4, 0.8, 3.6, 0.6, 1.45, -0.7, LIME, 0.1, a + 0.12)
  sbox(b, 4.6, 0.7, 2.8, -1.2, 2.2, -1.0, LIME_D, 0.1, a - 0.1)
  sbox(b, 2.2, 1.0, 1.8, 4.8 * (c.r(2) > 0.5 ? 1 : -1), 0.3, 1.6, LIME, 0.25, a + 0.7)
}

/** Repeatable numbers 0..1 for a painting (never Math.random: a track looks the same every time). */
function stream(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

type Bloom = 'blue' | 'mixed' | 'red'
const LEAF = ['#3f8a30', '#4c9a3a', '#357a2b'] as const

/**
 * A drift of spring wildflowers seen from the side, for a card that stands in the grass: leaves
 * along the foot (most of them go under the ground, so a card on a slope never shows a gap),
 * flower spikes shoulder to shoulder above. Bluebonnets are blue with a white tip, Indian
 * paintbrush a red-orange flame; a mixed drift adds a daisy and an evening primrose here and there.
 */
function paintDrift(kind: Bloom): (g: CanvasRenderingContext2D, w: number, h: number) => void {
  return (g, w, h) => {
    const rnd = stream(kind === 'blue' ? 11 : kind === 'red' ? 23 : 37)
    g.fillStyle = LEAF[0]
    g.fillRect(0, h * 0.66, w, h * 0.34)
    for (let x = -5; x < w; x += 5) {
      g.fillStyle = LEAF[Math.floor(rnd() * 3)]
      g.beginPath()
      g.moveTo(x, h * 0.72)
      g.lineTo(x + 3 + rnd() * 5, h * (0.44 + rnd() * 0.18))
      g.lineTo(x + 10, h * 0.72)
      g.fill()
    }
    const n = Math.round(w / 8)
    for (let k = 0; k < n; k++) {
      const x = (k + 0.5 + (rnd() - 0.5) * 0.8) * (w / n)
      const base = h * (0.56 + rnd() * 0.12)
      const tall = h * (0.32 + rnd() * 0.2)
      const wide = 7 + rnd() * 3
      const p = rnd()
      const what = kind === 'blue' ? (p < 0.94 ? 0 : 1) : kind === 'red' ? (p < 0.85 ? 1 : 0) : p < 0.52 ? 0 : p < 0.78 ? 1 : p < 0.9 ? 2 : 3
      if (what === 0) {
        g.fillStyle = k % 2 ? '#3443c8' : '#4658e2'
        g.beginPath()
        g.ellipse(x, base - tall / 2, wide / 2, tall / 2, 0, 0, Math.PI * 2)
        g.fill()
        g.fillStyle = '#27329c'
        for (let j = 0; j < 3; j++) g.fillRect(x - wide * 0.3 + rnd() * wide * 0.4, base - tall * (0.2 + j * 0.2), 2.2, 2.2)
        g.fillStyle = '#f2f3ff'
        g.beginPath()
        g.ellipse(x, base - tall * 0.87, wide * 0.36, tall * 0.14, 0, 0, Math.PI * 2)
        g.fill()
      } else if (what === 1) {
        g.fillStyle = '#d93a1c'
        g.beginPath()
        g.moveTo(x - wide * 0.55, base)
        g.lineTo(x - wide * 0.7, base - tall * 0.55)
        g.lineTo(x - wide * 0.2, base - tall * 0.8)
        g.lineTo(x, base - tall)
        g.lineTo(x + wide * 0.25, base - tall * 0.78)
        g.lineTo(x + wide * 0.7, base - tall * 0.5)
        g.lineTo(x + wide * 0.55, base)
        g.fill()
        g.fillStyle = '#ff7d2e'
        g.beginPath()
        g.moveTo(x - wide * 0.3, base - tall * 0.5)
        g.lineTo(x, base - tall * 0.95)
        g.lineTo(x + wide * 0.3, base - tall * 0.5)
        g.fill()
      } else {
        const y = base - tall * 0.8
        g.fillStyle = LEAF[2]
        g.fillRect(x - 1, y, 2, tall * 0.8)
        g.fillStyle = what === 2 ? '#f8cf3c' : '#f29ac2'
        g.beginPath()
        g.arc(x, y, wide * 0.62, 0, Math.PI * 2)
        g.fill()
        g.fillStyle = what === 2 ? '#8a5a1c' : '#f8e27a'
        g.beginPath()
        g.arc(x, y, wide * 0.22, 0, Math.PI * 2)
        g.fill()
      }
    }
  }
}

/** Flower heads seen from above, loose on a clear ground: laid flat under a drift's cards. */
function paintPetals(g: CanvasRenderingContext2D, w: number, h: number): void {
  const rnd = stream(71)
  // Thick in the middle and thinning to the edge, so from above a drift is a bed with a ragged rim.
  for (let k = 0; k < 150; k++) {
    const a = rnd() * Math.PI * 2
    const d = Math.pow(rnd(), 0.7)
    const x = w / 2 + Math.cos(a) * d * (w / 2 - 6)
    const y = h / 2 + Math.sin(a) * d * (h / 2 - 6)
    const p = rnd()
    g.fillStyle = p < 0.7 ? (k % 2 ? '#3443c8' : '#4658e2') : p < 0.9 ? '#e04a22' : p < 0.96 ? '#f8cf3c' : '#f29ac2'
    g.beginPath()
    g.arc(x, y, 3 + rnd() * 2, 0, Math.PI * 2)
    g.fill()
    if (p < 0.66) {
      g.fillStyle = '#f2f3ff'
      g.beginPath()
      g.arc(x, y, 1.3, 0, Math.PI * 2)
      g.fill()
    }
  }
}

const DRIFTS: Record<Bloom, (g: CanvasRenderingContext2D, w: number, h: number) => void> = { blue: paintDrift('blue'), mixed: paintDrift('mixed'), red: paintDrift('red') }

/**
 * Wildflowers standing in the grass over `long` by `deep` metres: painted cards mostly across the
 * road, so a driver looking down it sees them face on, two along it, and loose heads on the
 * ground. `lean` is how much of it is paintbrush (0 nearly all bluebonnets, 1 nearly all red).
 * Words-sheet quads: 4 triangles a card, no draw call.
 */
function drift(c: PropCtx, long: number, deep: number, cards: number, lean: number): void {
  const card = (k: number, x: number, z: number, ry: number, w: number): void => {
    const p = c.r(k + 100)
    const kind: Bloom = p < lean * 0.9 ? 'red' : p < lean * 0.9 + 0.28 ? 'mixed' : 'blue'
    for (const turn of [0, Math.PI]) c.art(`waco.drift.${kind}`, 256, 96, DRIFTS[kind], w, 1.2, x, 0.18, z, ry + turn)
  }
  for (let k = 0; k < cards; k++) card(k, ((k + 0.5) / cards - 0.5) * long + (c.r(k) - 0.5) * 0.9, (c.r(k + 20) - 0.5) * Math.max(0, deep - 3), Math.PI / 2 + (c.r(k + 40) - 0.5) * 1.2, 3.2)
  for (const s of [-1, 1]) card(50 + s, (c.r(60 + s) - 0.5) * 2, s * deep * 0.3, (c.r(70 + s) - 0.5) * 0.5, long * 0.56)
  c.art('waco.petals', 128, 64, paintPetals, long * 0.85, deep * 0.9, 0, 0.1, 0, (c.r(80) - 0.5) * 0.6, UPF)
}

/** A patch of Indian paintbrush, 6 m across, a few bluebonnets among it. */
const paintbrush: PropBuilder = (c) => drift(c, 6, 5, 4, 0.85)

/**
 * A spring verge: bluebonnets with paintbrush, a daisy and a primrose or two among them, a strip
 * 8 m along the road and 4 m deep. Place a run 8 to 14 m apart. 30 triangles.
 */
const verge: PropBuilder = (c) => drift(c, 8, 4, 5, c.r(90) < 0.2 ? 0.5 : 0.1)

/** A pecan of the river bottoms: a tall straight trunk and a high, open crown. 13 m. */
const pecan: PropBuilder = (c) => {
  const b = c.b
  const leaf = ['#5d9a48', '#6aa650', '#528c42'] as const
  b.cyl(0.26, 0.48, 7.4, 0, 3.6, 0, '#6a5642', 6)
  tube(b, 0, 5.4, 0, 1.9, 8, 0.6, 0.16, '#6a5642', 4)
  tube(b, 0, 5, 0, -1.7, 7.6, -0.8, 0.16, '#6a5642', 4)
  b.ball(3.1, 3.2, 3.0, 0.2, 10, 0, pick(c, leaf, 1), 0, c.r(2) * 3)
  b.ball(2.5, 2.2, 2.6, 2.3, 8.4, 0.8, pick(c, leaf, 3), 0, c.r(4) * 3)
  b.ball(2.4, 2.1, 2.3, -2.1, 8, -1.0, pick(c, leaf, 5), 0, c.r(6) * 3)
}

/** A flood gauge at a low water crossing: a white post marked in feet, its face toward the cars. */
const floodGauge: PropBuilder = (c) => {
  const ry = against(c)
  sbox(c.b, 0.22, 3.4, 0.22, c.flow * 0.14, 1.7, 0, '#8b949e', 0, ry)
  c.art(
    'waco.gauge',
    48,
    256,
    (g, w, h) => {
      g.fillStyle = '#f7f7f2'
      g.fillRect(0, 0, w, h)
      g.fillStyle = '#16181d'
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.font = '900 30px "Arial Black", Impact, system-ui, sans-serif'
      for (let k = 0; k < 5; k++) {
        const y = h - (k + 0.5) * (h / 5)
        g.fillText(String(k + 1), w * 0.62, y)
        g.fillRect(0, y + h / 10 - 3, w * 0.5, 6)
        g.fillRect(0, y - 2, w * 0.25, 4)
      }
      g.fillStyle = '#d4281f'
      g.fillRect(0, 0, w, 10)
    },
    0.62,
    3.3,
    0,
    1.75,
    0,
    ry,
  )
}

/** A park picnic shelter: timber posts under a shingle roof, two tables, a barrel smoker with its stack, a family. */
const picnic: PropBuilder = (c) => {
  const b = c.b
  // On a slab with a footing: a park road climbs, and the shelter stands level beside it.
  const y = 0.45
  footed(b, 15, y, 8.4, 2, -3.8, '#cfc6ad', 0.1)
  for (const s of [-1, 1]) {
    for (const z of [-0.7, -6.9]) sbox(b, 0.3, 3, 0.3, s * 4.2, y + 1.5, z, TIMBER, 0.1)
    // A table and its two benches.
    sbox(b, 2.2, 0.1, 0.9, s * 2.1, y + 0.8, -3.8, '#9a7a56', 0)
    sbox(b, 2.2, 0.08, 0.34, s * 2.1, y + 0.46, -2.95, '#8a6a48', 0)
    sbox(b, 2.2, 0.08, 0.34, s * 2.1, y + 0.46, -4.65, '#8a6a48', 0)
    sbox(b, 0.1, 0.8, 1.9, s * 2.1, y + 0.4, -3.8, '#6b5238', 0)
  }
  hip(b, 10.6, 8.6, 1.9, 0, y + 3, -3.8, '#6f5a44', 0.45)
  person(b, -2.1, y, -2.7, pick(c, CROWD, 1), pick(c, SKIN, 2), 0, 1.25)
  person(b, 2.4, y, -5, pick(c, CROWD, 3), pick(c, SKIN, 4), Math.PI, 1.3)
  person(b, 6.3, y, -2.2, '#f4f6fa', pick(c, SKIN, 5), -1.2)
  // The smoker: a black barrel on legs, a firebox, a stack.
  b.cyl(0.5, 0.5, 1.7, 7.2, y + 1.05, -3, '#22262e', 8, 0, 0, Math.PI / 2)
  sbox(b, 0.7, 0.6, 0.7, 8.4, y + 0.85, -3, '#2c2f36', 0)
  b.cyl(0.09, 0.09, 1.3, 6.6, y + 2.1, -3, '#22262e', 5)
  for (const x of [6.6, 7.8]) sbox(b, 0.08, 0.6, 0.6, x, y + 0.3, -3, '#22262e', 0)
}

/** A giraffe standing at (x, y, z), its head toward its own +x turned by ry, 5.4 m to the horns at s = 1. About 150 triangles. */
function giraffe(b: Batch, x: number, y: number, z: number, ry: number, s: number, reach = 0): void {
  const cs = Math.cos(ry)
  const sn = Math.sin(ry)
  const coat = '#e2b45a'
  const patch = '#9a5a2a'
  const P = (p: V3): V3 => [x + (p[0] * cs + p[2] * sn) * s, y + p[1] * s, z + (-p[0] * sn + p[2] * cs) * s]
  const bar = (a: V3, e: V3, r: number, tint: Tint, seg = 4): void => {
    const A = P(a)
    const E = P(e)
    tube(b, A[0], A[1], A[2], E[0], E[1], E[2], r * s, tint, seg)
  }
  const block = (w: number, h: number, d: number, p: V3, rz: number, tint: Tint): void => {
    const A = P(p)
    sbox(b, w * s, h * s, d * s, A[0], A[1], A[2], tint, 0.12, ry, 0, rz)
  }
  // The body slopes down from the withers to the tail; the neck leans forward (`reach` lowers the head to browse).
  block(2.1, 1.05, 0.85, [0, 2.45, 0], 0.2, coat)
  block(0.6, 0.55, 0.88, [0.45, 2.7, 0], 0.2, patch)
  block(0.55, 0.5, 0.88, [-0.5, 2.35, 0], 0.2, patch)
  const head: V3 = [2.1 + reach * 0.9, 5.0 - reach * 1.6, 0]
  bar([0.8, 2.75, 0], head, 0.25, coat, 5)
  const mid = (t: number): V3 => [0.8 + (head[0] - 0.8) * t, 2.75 + (head[1] - 2.75) * t, 0]
  const lean = Math.atan2(head[1] - 2.75, head[0] - 0.8)
  for (const t of [0.25, 0.5, 0.75]) block(0.42, 0.56, 0.56, mid(t), lean, patch)
  block(0.85, 0.36, 0.34, [head[0] + 0.3, head[1] + 0.02, 0], -0.25, coat)
  block(0.3, 0.22, 0.36, [head[0] + 0.72, head[1] - 0.12, 0], -0.25, '#6a4a2a')
  for (const side of [1, -1]) {
    block(0.07, 0.3, 0.07, [head[0] + 0.05, head[1] + 0.32, 0.1 * side], 0, patch)
    bar([0.85, 2.3, 0.3 * side], [0.95, 0, 0.32 * side], 0.11, coat)
    bar([-0.85, 2.0, 0.3 * side], [-0.95, 0, 0.32 * side], 0.11, coat)
  }
  bar([-1.05, 2.3, 0], [-1.3, 1.1, 0], 0.04, patch, 3)
}

/**
 * The park zoo's giraffe yard beside the road: a level sand yard behind a stone wall and rail,
 * three giraffes (their heads are above the oaks' lower limbs: seen from a long way down the
 * road), a thatched barn, a feeding deck with visitors, and a tall ZOO sign toward the cars.
 * Stands BEHIND its origin, 27 m along the road and 17 deep. `text` is the name on its sign.
 */
const zoo: PropBuilder = (c) => {
  const b = c.b
  const sand = '#d9c08a'
  footed(b, 24, 0.5, 12, 1, -6.4, sand, 0.1)
  // The wall along the road and the rail on it.
  footed(b, 24.6, 1.1, 0.5, 1, -0.3, LIME_D, 0.15)
  for (let k = 0; k <= 8; k++) sbox(b, 0.1, 1.0, 0.1, -11 + k * 3, 1.6, -0.3, DARK, 0)
  sbox(b, 24.2, 0.08, 0.08, 1, 2.1, -0.3, DARK, 0)
  sbox(b, 24.2, 0.08, 0.08, 1, 1.6, -0.3, DARK, 0)
  // The barn: plastered walls, tall doors, a deep thatch.
  const m = walls(b, 9, 6.6, 5, '#d8b57a', -5.5, -12.4)
  door(c, m.front, -1.8, 2.2, 5.6, '#6b4a2e', {})
  door(c, m.front, 1.8, 2.2, 5.6, '#6b4a2e', {})
  hip(b, 10.6, 6.6, 2.8, -5.5, 6.6, -12.4, '#b3924e', 0.45)
  // A browse pole with a basket of leaves, and a shade tree's worth of rock to stand by.
  b.cyl(0.14, 0.18, 5.6, 4.6, 3.3, -7.6, TIMBER, 5)
  b.ball(0.7, 0.55, 0.7, 4.6, 5.9, -7.6, '#4c9a3a', 0)
  sbox(b, 2.6, 1.3, 2, 9.6, 1.0, -9.4, LIME_S, 0.25, 0.4)
  giraffe(b, 2.2, 0.5, -6.6, 0.25, 1.3, 0.12)
  giraffe(b, -3, 0.5, -4.4, Math.PI * 0.9, 1.2)
  giraffe(b, 8.6, 0.5, -4.2, -1.9, 0.72)
  // The feeding deck: a platform at head height, a stair, people on it.
  for (const [px, pz] of [[-10.6, -2.2], [-7.8, -2.2], [-10.6, -4.6], [-7.8, -4.6]]) b.cyl(0.12, 0.12, 3.2, px, 1.6, pz, TIMBER, 5)
  sbox(b, 3.6, 0.22, 3.2, -9.2, 3.2, -3.4, '#9a7a56', 0)
  for (const s of [-1, 1]) sbox(b, 3.6, 0.08, 0.08, -9.2, 4.2, -3.4 + s * 1.55, TIMBER, 0)
  sbox(b, 0.08, 0.08, 3.2, -7.45, 4.2, -3.4, TIMBER, 0)
  wedge(b, 1.3, 3.2, 4.2, -9.2, 0, -7.1, '#8a6a48', Math.PI)
  person(b, -8.6, 3.32, -3.2, pick(c, CROWD, 1), pick(c, SKIN, 2), 1.4)
  person(b, -9.6, 3.32, -4, pick(c, CROWD, 4), pick(c, SKIN, 5), 1.2, 1.2)
  person(b, 5.5, 0, 0.8, pick(c, CROWD, 6), pick(c, SKIN, 1), Math.PI)
  person(b, 6.3, 0, 0.9, pick(c, CROWD, 8), pick(c, SKIN, 3), Math.PI, 1.15)
  // The sign: a tall board on two posts at the upstream end, toward the cars as they come.
  const ry = against(c)
  const sx = -c.flow * 13.2
  for (const u of [-1.6, 1.6]) sbox(b, 0.2, 6.4, 0.2, sx + c.flow * 0.16, 3.2, -1.6 + u, TIMBER, 0)
  sbox(b, 0.14, 2.5, 4.6, sx + c.flow * 0.05, 5.2, -1.6, '#2f6b3a', 0)
  c.sign(c.text ?? 'ZOO', 4.3, 2.2, sx - c.flow * 0.04, 5.2, -1.6, { ry, bg: '#2f6b3a', fg: '#fbe7a1', sub: 'FEED THE GIRAFFES' })
}

/** Three white-tailed deer grazing, one with its head up. Stand them on a lawn 17 m or more off the road. About 170 triangles. */
const deer: PropBuilder = (c) => {
  const b = c.b
  const one = (x: number, z: number, ry: number, up: boolean, buck: boolean): void => {
    const cs = Math.cos(ry)
    const sn = Math.sin(ry)
    const coat = buck ? '#9a6a3e' : '#b07f4c'
    const P = (lx: number, ly: number, lz: number): V3 => [x + lx * cs + lz * sn, ly, z - lx * sn + lz * cs]
    const at = P(0, 0.95, 0)
    sbox(b, 1.15, 0.46, 0.36, at[0], at[1], at[2], coat, 0.12, ry)
    const n0 = P(0.5, 1.05, 0)
    const n1 = up ? P(0.85, 1.6, 0) : P(1.05, 0.55, 0)
    tube(b, n0[0], n0[1], n0[2], n1[0], n1[1], n1[2], 0.11, coat, 4)
    sbox(b, 0.36, 0.2, 0.2, n1[0] + cs * 0.1, n1[1] + 0.05, n1[2] - sn * 0.1, coat, 0.1, ry)
    const t = P(-0.62, 1.1, 0)
    sbox(b, 0.14, 0.22, 0.14, t[0], t[1], t[2], WHITE, 0)
    for (const [lx, lz] of [[0.42, 0.13], [0.42, -0.13], [-0.45, 0.13], [-0.45, -0.13]]) {
      const a = P(lx, 0.75, lz)
      const e = P(lx + (lx > 0 ? 0.04 : -0.06), 0, lz)
      tube(b, a[0], a[1], a[2], e[0], e[1], e[2], 0.045, '#7d5632', 3)
    }
    if (buck) for (const side of [1, -1]) {
      const a = P(0.85, 1.7, 0.06 * side)
      const e = P(0.7, 2.15, 0.32 * side)
      tube(b, a[0], a[1], a[2], e[0], e[1], e[2], 0.025, '#e9dfc4', 3)
    }
  }
  one(-2.4, 0.4, 0.5, false, false)
  one(0.6, -1.2, 2.6, true, true)
  one(2.8, 1.1, -0.9, false, false)
}

/**
 * The park's gate. SPANS: a limestone pier each side of the road, a timber beam across, the
 * park's name hanging from it and read from both ways. `text` is the name.
 */
const parkGate: PropBuilder = (c) => {
  const b = c.b
  const hw = c.road?.halfW ?? 9
  const off = c.road ? Math.max(1.5, c.road.off) : 3
  const far = off * 2 + hw * 2
  const mid = off + hw
  for (const z of [0, far]) {
    footed(b, 1.9, 7.6, 1.9, 0, z, LIME, 0.2)
    sbox(b, 2.3, 0.45, 2.3, 0, 1.0, z, LIME_S, 0)
    sbox(b, 2.3, 0.4, 2.3, 0, 7.7, z, LIME_S, 0)
    frustum(b, 2.0, 2.0, 1.1, 0, 7.9, z, TILE, 0.1)
    c.glow.box(0.5, 0.7, 0.5, 0, 6.4, z + (z ? -1.15 : 1.15), '#ffe7ae')
  }
  sbox(b, 0.6, 0.7, far + 3.4, 0, 8.8, mid, TIMBER, 0)
  const bw = Math.min(far - 5, 15)
  for (const u of [-bw / 2 + 0.6, bw / 2 - 0.6]) sbox(b, 0.08, 0.9, 0.08, 0, 8.05, mid + u, DARK, 0)
  sbox(b, 0.14, 1.6, bw, 0, 6.9, mid, '#3b2f25', 0)
  for (const s of [-1, 1]) c.sign(c.text ?? 'BRAZOS BLUFFS PARK', bw - 0.4, 1.3, s * 0.09, 6.9, mid, { ry: (s * Math.PI) / 2, bg: '#3b2f25', fg: '#f1e6cf', px: 96 })
}

/** Two kayaks out on the water, bobbing. Place it in the river: its origin is at the surface. */
const kayaks: PropBuilder = (c) => {
  const boats: [number, number, number, string][] = [[-3.2, 0.6, 0.5, '#e8c33a'], [3.4, -1.2, -0.3, '#d8421f']]
  c.sway(
    (w) => {
      for (const [x, z, ry, tint] of boats) {
        w.ball(0.42, 0.26, 2.2, x, 0.32, z, tint, 0, ry)
        person(w, x, 0.36, z, pick(c, CROWD, Math.round(x)), pick(c, SKIN, Math.round(x) + 5), ry, 1.05, '#22262e')
        tube(w, x - Math.cos(ry) * 1.15, 1.25, z + Math.sin(ry) * 1.15, x + Math.cos(ry) * 1.15, 0.75, z - Math.sin(ry) * 1.15, 0.035, '#22262e', 3)
      }
    },
    (lx) => [0, 0.07, 0, lx > 0 ? 0 : 1.6, 1.7],
  )
}

/**
 * A little sternwheel riverboat that cruises a long oval on the river: 18 m of boat, out to
 * 96 m from its origin along the prop's own -z and back in 80 seconds. Stand its origin in the
 * river, the river running away from the road. One draw call, and one for its name.
 */
const riverboat: PropBuilder = (c) => {
  const m = c.part((b) => {
    sbox(b, 5, 1.4, 15, 0, 0.35, -0.5, WHITE, 0.2)
    sbox(b, 3.54, 1.4, 3.54, 0, 0.35, 7, WHITE, 0.2, Math.PI / 4)
    sbox(b, 5.1, 0.3, 15.1, 0, -0.1, -0.5, RED, 0)
    sbox(b, 4.2, 2.3, 11, 0, 2.2, -0.8, '#fbfbf5', 0.1)
    for (const s of [-1, 1]) {
      for (let k = 0; k < 5; k++) plane(b, 1.1, 0.9, s * 2.12, 2.45, -5 + k * 2.1, '#5f8fb5', (s * Math.PI) / 2)
      sbox(b, 0.07, 0.07, 13, s * 2.5, 4.35, -0.8, WHITE, 0)
      for (let k = 0; k < 5; k++) sbox(b, 0.07, 0.9, 0.07, s * 2.5, 3.9, -6.8 + k * 3, WHITE, 0)
      b.cyl(0.3, 0.34, 4.6, s * 0.95, 7.2, 0.4, '#22262e', 7)
      b.cyl(0.38, 0.38, 0.5, s * 0.95, 9.1, 0.4, RED, 7)
    }
    sbox(b, 5.3, 0.2, 13.4, 0, 3.45, -0.8, RED, 0)
    sbox(b, 3.2, 1.9, 6.4, 0, 4.5, -2.2, WHITE, 0.1)
    sbox(b, 4, 0.18, 7.6, 0, 5.55, -2.2, RED, 0)
    sbox(b, 2.3, 1.8, 2.3, 0, 6.5, 2.6, WHITE, 0.1)
    plane(b, 1.9, 0.8, 0, 6.75, 3.77, '#5f8fb5')
    hip(b, 3, 3, 0.8, 0, 7.4, 2.6, RED, 0.2)
    // The wheel at the stern.
    for (let k = 0; k < 4; k++) sbox(b, 4.4, 3.6, 0.14, 0, 1.3, -9.6, k % 2 ? '#a82820' : RED, 0, 0, (k * Math.PI) / 4)
    sbox(b, 0.3, 0.3, 2.4, 2.4, 1.3, -8.8, DARK, 0)
    sbox(b, 0.3, 0.3, 2.4, -2.4, 1.3, -8.8, DARK, 0)
  })
  const name = c.signPart(c.text ?? 'MISS BUBBLES', 5.6, 0.8, { bg: '#fbfbf5', fg: RED, gap: 4.3 })
  name.rotation.y = Math.PI / 2
  name.position.set(0, 1.55, -0.8)
  m.add(name)
  m.scale.setScalar(c.scale)
  const o = c.world(0, 0.3, 0)
  const ex = c.world(1, 0.3, 0)
  const ez = c.world(0, 0.3, 1)
  const exx = ex[0] - o[0]
  const exz = ex[2] - o[2]
  const ezx = ez[0] - o[0]
  const ezz = ez[2] - o[2]
  const A = 40
  const B = 4.5
  const start = c.r(1) * 6.28
  c.animate((t) => {
    const a = start + (t * Math.PI * 2) / 80
    const lx = B * Math.cos(a)
    const lz = -A - 14 + A * Math.sin(a)
    const vx = -B * Math.sin(a)
    const vz = A * Math.cos(a)
    m.position.set(o[0] + exx * lx + ezx * lz, o[1] + Math.sin(t * 1.3) * 0.06, o[2] + exz * lx + ezz * lz)
    m.rotation.y = Math.atan2(exx * vx + ezx * vz, exz * vx + ezz * vz)
  })
}

export const PROPS: Record<string, PropBuilder> = {
  mammoth: mammothStatue,
  mammoth_dig: mammothDig,
  dig_pit: digPit,
  silos,
  lookout,
  bluff_posts: bluffPosts,
  ledge,
  paintbrush,
  verge,
  pecan,
  flood_gauge: floodGauge,
  picnic,
  zoo,
  deer,
  park_gate: parkGate,
  kayaks,
  riverboat,
}
