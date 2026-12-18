// The Dalhart track's own landmarks: the freight line through town (its grade crossing, the
// girder bridge over the road and the grain train that runs on it), the elevator row, the feed
// yard (pens, mill, shipping chute, hay barn), the frozen lake in the draw with its spillway and
// bait shop, the Empty Saddle monument, bare elms and snow fences.
// A track places one as 'dalhart.<name>' (see ../propkit.ts for what a builder is handed).
import type { Batch, Tint } from '../batch'
import { awning, bunting, cow, CROWD, door, flag, footed, frustum, gable, lightTower, person, pick, plane, prism, sbox, SKIN, tone, tube, vehicle, walls, wedge, windows } from '../propkit'
import type { PropBuilder, PropCtx } from '../propkit'

const SNOW = '#f4f7fb'
const SNOW_DIM = '#d9e2ec'
const CONCRETE = '#c6c2b4'
const STEEL = '#8b949e'
const TIN = '#aeb7bf'
const DARK = '#2b2f38'
const RUST = '#70402f'
const TIMBER = '#5d4a3a'
const ICE = '#93bfdf'
const BLUE = '#1f3f8a'
const UPF = -Math.PI / 2

// World places the scenery lines up with. They repeat numbers in tracks/dalhart.ts: the road at
// the grade crossing (x, height, z), the lake's three ponds (x, z, radius; the first is the one
// the dam holds) and the creek's line.
const CROSSING: [number, number, number] = [70, 20.5, 226]
const LOBES: [number, number, number][] = [
  [366, 52, 34],
  [330, 62, 30],
  [300, 72, 24],
]
const LAKE = LOBES[0]
const CREEK: [number, number][] = [
  [392, 52],
  [438, 52],
  [520, 54],
  [900, 70],
]
const CREEK_W = 9

function flat(b: Batch, w: number, d: number, x: number, y: number, z: number, tint: Tint): void {
  plane(b, w, d, x, y, z, tint, 0, UPF)
}

/** Steam or stove smoke: a column of puffs that billow in the shader. 20 triangles a puff. */
function plume(c: PropCtx, x: number, y: number, z: number, n: number, size: number, lean: number, tint = '#ffffff'): void {
  c.sway(
    (w) => {
      for (let i = 0; i < n; i++) {
        const s = size * (0.55 + i * 0.3)
        w.ball(s, s * 0.8, s, x + lean * i * i * 0.5, y + i * size * 1.25 + s * 0.4, z + (i % 2 ? 0.4 : -0.3) * s, tint, 0, i)
      }
    },
    (_lx, ly) => [size * 0.3, size * 0.22, size * 0.12, (ly - y) * 0.9, 1.3],
  )
}

// ------------------------------------------------------------------ the railroad

/** A covered grain hopper, built round x with its length along x. Snow on its roof walk. 100 triangles. */
function hopper(w: Batch, x: number, tint: string): void {
  for (const s of [-1, 1]) w.box(2.2, 0.7, 2.3, x + s * 4.6, 0.75, 0, '#1c1e24')
  sbox(w, 12.8, 2.5, 2.9, x, 3.45, 0, tint, 0.15)
  for (const s of [-1, 1]) wedge(w, 2.9, 1.3, 3.2, x + s * 4.8, 0.95, 0, tint, (-s * Math.PI) / 2)
  sbox(w, 6.4, 1.3, 2.8, x, 1.6, 0, tone(tint, 0.85), 0)
  for (let i = 0; i < 5; i++) sbox(w, 0.14, 2.5, 3.0, x - 5.2 + i * 2.6, 3.45, 0, tone(tint, 0.8), 0)
  sbox(w, 12.2, 0.24, 1.5, x, 4.82, 0, SNOW, 0)
}

/**
 * The freight line, all of it: a girder bridge that carries it over the road where this prop
 * stands (spans: place with `off` 1.5 to 4 where the road runs square to the line and 8 m or so
 * below it), the fill either side, the track running 500 m out each way, the planked grade
 * crossing where it meets the road again in town, and a grain train that shuttles along it and
 * over the bridge. text is the railroad's name. Two draw calls of its own (the train, its name).
 */
const railLine: PropBuilder = (c) => {
  const b = c.b
  const hw = c.road?.halfW ?? 8
  const off = c.road ? Math.max(1.5, c.road.off) : 2
  const [gx, gy, gz] = c.local(CROSSING[0], CROSSING[1], CROSSING[2])
  // The rails run level with the road at the crossing; everything hangs from that.
  const railTop = gy + 0.05
  const top = railTop - 0.6
  const near = off - 1.4
  const far = off + hw * 2 + 1.4
  const zc = off + hw
  const name = c.text ?? 'RITA BLANCA & WESTERN'

  const fill =(z0: number, z1: number, deep: number) => {
    const len = z1 - z0
    const zm = (z0 + z1) / 2
    sbox(b, 5.6, deep, len, 0, top - deep / 2, zm, SNOW_DIM, 0)
    for (const s of [-1, 1]) wedge(b, len, deep, deep * 1.5, s * (2.8 + deep * 0.75), top - deep, zm, SNOW, (s * Math.PI) / 2, 0.22)
    sbox(b, 3.6, 0.46, len, 0, top + 0.22, zm, '#8a8680', 0)
    for (const s of [-0.72, 0.72]) sbox(b, 0.1, 0.16, len, s, railTop - 0.08, zm, '#5d5854', 0)
  }
  const ties = (z0: number, z1: number) => {
    for (let z = z0 + 1; z < z1; z += 3) flat(b, 2.6, 0.4, 0, top + 0.47, z, '#4f3f30')
  }
  // West of the crossing, crossing to bridge, and on east over the draw.
  fill(gz - 420, gz - hw - 2.5, 10)
  fill(gz + hw + 2.5, near - 1.6, 12)
  fill(far + 1.6, far + 460, 24)
  ties(gz - 50, gz - hw - 2.5)
  ties(gz + hw + 2.5, near - 1.6)
  ties(far + 1.6, far + 90)

  // The bridge: concrete abutments, two riveted plate girders, the deck between them.
  const span = far - near
  for (const z of [near - 0.8, far + 0.8]) {
    footed(b, 10, top + 0.1, 1.6, 0, z, CONCRETE, 0.2)
    sbox(b, 10.4, 0.3, 2, 0, top + 0.25, z, SNOW, 0)
  }
  for (const s of [-1, 1]) {
    sbox(b, 0.5, 1.8, span + 1.2, s * 2.4, railTop - 1.05, zc, RUST, 0.2)
    sbox(b, 0.8, 0.14, span + 1.2, s * 2.4, railTop - 0.14, zc, SNOW, 0)
    for (let z = near + 1; z < far; z += 2.4) sbox(b, 0.12, 1.7, 0.2, s * 2.68, railTop - 1.05, z, tone(RUST, 0.8), 0)
    tube(b, s * 3.1, railTop + 0.9, near - 1, s * 3.1, railTop + 0.9, far + 1, 0.05, STEEL, 3)
    for (let z = near - 1; z <= far + 1.01; z += (span + 2) / 6) tube(b, s * 3.1, railTop - 0.2, z, s * 3.1, railTop + 0.9, z, 0.05, STEEL, 3)
  }
  sbox(b, 4.4, 0.3, span, 0, railTop - 0.45, zc, DARK, 0)
  for (const s of [-0.72, 0.72]) sbox(b, 0.1, 0.16, span + 3.4, s, railTop - 0.08, zc, '#5d5854', 0)
  // Lettered for the cars that come at it, and for the ones looking back.
  const meet = (-c.flow * Math.PI) / 2
  c.sign(name, 12.5, 1.05, -c.flow * 2.8, railTop - 1.0, zc, { ry: meet, bg: 'none', fg: '#f1ead8' })
  c.sign('DALHART', 6, 1.05, c.flow * 2.8, railTop - 1.0, zc, { ry: -meet, bg: 'none', fg: '#f1ead8' })
  c.sign('LOW BRIDGE', 3.2, 0.7, -c.flow * 2.8, railTop - 2.3, zc, { ry: meet, bg: '#f2c230', fg: '#22262e', border: '#22262e' })
  // A signal mast by the west abutment.
  const sx = -c.flow * 3.1
  b.cyl(0.12, 0.16, 8.4, sx, railTop + 2.2, near - 9, STEEL, 5)
  for (const y of [5.6, 4.2]) {
    sbox(b, 0.9, 1.1, 0.3, sx, railTop + y, near - 9, DARK, 0)
    plane(c.glow, 0.34, 0.34, sx, railTop + y + 0.15, near - 9.16, y > 5 ? '#48e06a' : '#ff3a2a', Math.PI)
    plane(c.glow, 0.34, 0.34, sx, railTop + y + 0.15, near - 8.84, y > 5 ? '#48e06a' : '#ff3a2a', 0)
  }

  // The grade crossing: timber planks flush with the road, the rails bright across them, stop bars.
  flat(b, 3.6, hw * 2 + 5, gx, gy + 0.03, gz, '#5a4a3c')
  for (const s of [-0.72, 0.72]) {
    flat(b, 0.34, hw * 2 + 5, gx + s, gy + 0.04, gz, '#2a2623')
    flat(b, 0.1, hw * 2 + 5, gx + s, gy + 0.05, gz, '#c2cad2')
  }
  for (const s of [-1, 1]) flat(b, 0.6, hw * 2 - 0.6, gx + s * 6.4, gy + 0.03, gz, '#f3f1e8')

  // The grain train: an engine and six hoppers, out and back along the line in a minute.
  const cars = 6
  const total = 17 + cars * 14.6
  const tints = ['#9a4a32', '#b9c2c9', '#5a6b7a', '#c8a23a', '#7a2f2a', '#8e958c'] as const
  const m = c.part((w) => {
    const ex = total / 2 - 8.5
    for (const s of [-1, 1]) w.box(3.4, 0.9, 2.4, ex + s * 4.6, 0.85, 0, '#1c1e24')
    sbox(w, 16.4, 0.5, 3.0, ex, 1.55, 0, '#22262e', 0)
    sbox(w, 9.6, 2.5, 2.5, ex - 2.6, 3.05, 0, '#1f55c9', 0.15)
    sbox(w, 3.2, 3.3, 3.0, ex + 4.0, 3.45, 0, '#1f55c9', 0.15)
    sbox(w, 2.4, 1.9, 2.4, ex + 6.9, 2.75, 0, '#1f55c9', 0.15)
    sbox(w, 16.5, 0.5, 3.06, ex, 2.2, 0, '#e02b2b', 0)
    for (const s of [-1, 1]) plane(w, 2.0, 0.9, ex + 4.0, 4.3, s * 1.52, '#27304a', s > 0 ? 0 : Math.PI)
    plane(w, 2.4, 0.9, ex + 5.62, 4.3, 0, '#27304a', Math.PI / 2)
    sbox(w, 3.5, 0.24, 3.2, ex + 4.0, 5.22, 0, SNOW, 0)
    sbox(w, 9.2, 0.2, 1.6, ex - 2.6, 4.4, 0, SNOW, 0)
    sbox(w, 0.5, 0.5, 0.5, ex + 8.0, 3.4, 0, '#fff1b8', 0)
    // A snow plough on its nose.
    wedge(w, 3.0, 1.5, 1.6, ex + 9.0, 0.3, 0, '#e8b923', -Math.PI / 2)
    for (let i = 0; i < cars; i++) hopper(w, total / 2 - 17 - 7.3 - i * 14.6, tints[i % tints.length])
  })
  const words = c.signPart(name, 8.4, 0.9, { bg: 'none', fg: '#f4f1e6', gap: 2.56 })
  words.position.set(total / 2 - 8.5 - 2.6, 3.2, 0)
  m.add(words)
  const z0 = gz + hw + 14 + total / 2
  const z1 = far + 170
  const mid = (z0 + z1) / 2
  const travel = (z1 - z0) / 2
  const [wx, wy, wz] = c.world(0, railTop, mid)
  const [ax, , az] = c.world(0, railTop, mid + 1)
  const dx = ax - wx
  const dz = az - wz
  m.rotation.y = c.yaw - Math.PI / 2
  m.scale.setScalar(c.scale)
  c.animate((t) => {
    const s = Math.sin(t * 0.105 + 1.2) * travel
    m.position.set(wx + dx * s, wy, wz + dz * s)
  })
}

// ------------------------------------------------------------------ the elevator row

/**
 * The concrete grain elevator beside the tracks: nine silos under a gallery with one tall
 * letter on each of seven of them (text, default DALHART), the workhouse at one end, a grain
 * dryer steaming at the other, a grain truck and pickups on the apron. Stands ON its origin,
 * 80 m long: `off` 24 or more.
 */
const elevatorRow: PropBuilder = (c) => {
  const b = c.b
  const n = 9
  const r = 4.1
  const pitch = 7.9
  const h = 30
  const xa = -40
  const letters = (c.text ?? 'DALHART').slice(0, n)
  const first = Math.floor((n - letters.length) / 2)
  for (let i = 0; i < n; i++) {
    const x = xa + pitch * i
    b.cyl(r, r, h + 3, x, (h - 3) / 2, 0, i % 2 ? CONCRETE : tone(CONCRETE, 0.96), 10)
    const ch = letters[i - first]
    if (ch && ch !== ' ') c.band(ch, r + 0.06, 5.2, 7, x, 20, 0, { bg: 'none', fg: BLUE, px: 128 })
  }
  const xm = xa + (pitch * (n - 1)) / 2
  const gal = walls(b, pitch * (n - 1) + 6, 3.8, 5.2, tone(CONCRETE, 1.04), xm, 0, h)
  windows(c, gal.front, -28, 28, h + 2, 1.1, 1.3, 9, 3, { frame: '#9a968a' })
  sbox(b, pitch * (n - 1) + 6.6, 0.4, 5.8, xm, h + 4, 0, SNOW, 0)
  // The workhouse: the tall end with the leg in it.
  const wx = xa + pitch * n + 3.4
  const wh = walls(b, 12, 46, 11, CONCRETE, wx, 0)
  for (let k = 0; k < 4; k++) windows(c, wh.front, -3.4, 3.4, 9 + k * 9.5, 1.3, 1.9, 3, 20 + k, { frame: '#9a968a' })
  sbox(b, 12.6, 0.45, 11.6, wx, 46.2, 0, SNOW, 0)
  sbox(b, 6, 5, 6, wx, 48.9, -1.5, tone(CONCRETE, 0.94), 0.1)
  sbox(b, 6.5, 0.4, 6.5, wx, 51.6, -1.5, SNOW, 0)
  tube(b, wx - 6, 40, 0, xm + 20, h + 3.8, 0, 0.5, TIN, 5)
  const who = "DUSTY'S GRAIN CO-OP"
  c.sign(who, 11, 2.3, wx, 39.5, 5.56, { bg: BLUE, fg: '#ffffff', border: '#ffffff' })
  c.sign(who, 10, 2.1, wx - c.flow * 6.06, 39.5, 0, { ry: (-c.flow * Math.PI) / 2, bg: BLUE, fg: '#ffffff', border: '#ffffff' })
  // The office and the scale at the foot of the workhouse.
  const office = walls(b, 9, 3.6, 6, '#b8643c', wx + 1, 9)
  windows(c, office.front, -2.6, 0.4, 2, 1.2, 1.3, 2, 40)
  door(c, office.front, 3, 1.1, 2.2, '#3a3f4a')
  sbox(b, 9.6, 0.35, 6.6, wx + 1, 3.75, 9, SNOW, 0)
  c.sign('SCALE', 3, 0.7, wx + 1, 3.1, 12.06, { bg: '#f4f6fa', fg: '#22262e' })
  // The dryer: a steel tower with a stack, steaming in the cold.
  const dx = xa - 9
  sbox(b, 5.4, 19, 5.4, dx, 8, -0.5, TIN, 0.18)
  for (let y = 2; y < 17; y += 2.5) sbox(b, 5.6, 0.14, 5.6, dx, y, -0.5, tone(TIN, 0.8), 0)
  sbox(b, 5.9, 0.4, 5.9, dx, 17.7, -0.5, SNOW, 0)
  b.cyl(0.7, 0.8, 5, dx, 20, -0.5, DARK, 7)
  plume(c, dx, 22.6, -0.5, 6, 2.1, 0.5)
  tube(b, dx + 2.6, 15, 0, xa, h + 2, 0, 0.4, TIN, 5)
  // The apron: a grain truck under the spout, pickups by the office.
  vehicle(c, 'semi', xm + 6, 7.5, Math.PI / 2, '#c8322c', 1)
  vehicle(c, 'pickup', wx - 7, 8.5, Math.PI / 2 + 0.2, undefined, 2)
  vehicle(c, 'pickup', wx + 8.5, 8, 0.3, '#f4f6fa', 3)
}

// ------------------------------------------------------------------ the feed yard

/** A steer for a pen seen across a road: four boxes. 48 triangles (the kit's `cow` is 108). */
function steer(b: Batch, x: number, z: number, yaw: number, coat: Tint, face: Tint, down: boolean): void {
  const cs = Math.cos(yaw)
  const sn = Math.sin(yaw)
  const y = down ? 0.45 : 1.15
  sbox(b, 0.85, 0.8, 1.9, x, y, z, coat, 0.2, yaw)
  sbox(b, 0.46, 0.46, 0.6, x + sn * 1.2, y + (down ? 0.25 : -0.05), z + cs * 1.2, face, 0, yaw)
  if (down) return
  sbox(b, 0.7, 0.8, 0.22, x + sn * 0.7, 0.4, z + cs * 0.7, coat, 0, yaw)
  sbox(b, 0.7, 0.8, 0.22, x - sn * 0.7, 0.4, z - cs * 0.7, coat, 0, yaw)
}

/**
 * Feed yard pens: a block of four pens 64 m along the road and 28 m back, trodden dark in the
 * snow, cable fence, the concrete feed bunk along the road with a row of cattle at it, mounds,
 * a steel windbreak along the back, the yard's sign at the end the cars come from. Stands
 * BEHIND its origin on a pad: `off` 19 or more. text is the yard's name.
 */
const feedPens: PropBuilder = (c) => {
  const b = c.b
  const w = 64
  const d = 28
  const mud = '#6f5f4e'
  footed(b, w + 2, 0.14, d + 3, 0, -d / 2 - 1, mud, 0)
  // The bunk, feed in it, and the apron the feed truck drives.
  sbox(b, w, 0.75, 1.0, 0, 0.5, -0.6, CONCRETE, 0.1)
  flat(b, w - 0.4, 0.6, 0, 0.89, -0.6, '#c9a85a')
  const post = '#b7b0a2'
  const run = (x0: number, z0: number, x1: number, z1: number, step: number) => {
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / step))
    for (const y of [0.7, 1.35]) tube(b, x0, y, z0, x1, y, z1, 0.04, post, 3)
    for (let i = 0; i <= n; i++) sbox(b, 0.14, 1.6, 0.14, x0 + ((x1 - x0) * i) / n, 0.8, z0 + ((z1 - z0) * i) / n, post, 0)
  }
  run(-w / 2, -1.3, w / 2, -1.3, 8)
  for (let k = 0; k <= 4; k++) run(-w / 2 + (w * k) / 4, -1.3, -w / 2 + (w * k) / 4, -d, 9)
  // The windbreak: tin sheets on posts, a drift piled against it.
  sbox(b, w, 3.2, 0.2, 0, 1.9, -d - 0.3, TIN, 0.2)
  for (let x = -w / 2; x <= w / 2; x += 8) sbox(b, 0.2, 3.6, 0.3, x, 1.8, -d - 0.1, tone(TIN, 0.7), 0)
  wedge(b, w, 1.5, 5, 0, 0.1, -d + 2.4, SNOW, Math.PI, 0)
  const coats: [string, string][] = [['#22262e', '#22262e'], ['#8a3a26', '#f4f6fa'], ['#2a2420', '#2a2420'], ['#6b3a24', '#f4f6fa'], ['#3a332e', '#3a332e']]
  for (let k = 0; k < 4; k++) {
    const x0 = -w / 2 + (w * k) / 4
    // A mound in each pen.
    b.ball(4.2, 1.1, 3.4, x0 + 9 + c.r(k) * 2, 0.1, -d * 0.62, tone(mud, 0.9), 0, k)
    for (let i = 0; i < 7; i++) {
      const coat = coats[Math.floor(c.r(k * 20 + i) * coats.length)]
      if (i < 4) {
        // Heads down at the bunk.
        steer(b, x0 + 2 + i * 3.4 + c.r(k * 9 + i) * 1.2, -2.6, c.r(i + k) * 0.3 - 0.15, coat[0], coat[1], false)
      } else {
        const px = x0 + 2.5 + c.r(k * 31 + i) * 11
        const pz = -8 - c.r(k * 37 + i) * (d - 12)
        steer(b, px, pz, c.r(k * 41 + i) * 6.28, coat[0], coat[1], i === 6)
      }
    }
  }
  const name = c.text ?? 'MAXX FEEDERS'
  const ex = -c.flow * (w / 2 + 3)
  const meet = (-c.flow * Math.PI) / 2
  for (const z of [-2.2, -7.8]) sbox(b, 0.3, 6, 0.3, ex + c.flow * 0.2, 3, z, STEEL, 0)
  sbox(b, 0.2, 2.9, 7, ex, 5.2, -5, tone(BLUE, 0.7), 0)
  c.sign(name, 6.6, 2.5, ex - c.flow * 0.12, 5.2, -5, { ry: meet, bg: BLUE, fg: '#ffffff', border: '#f2c230', sub: 'CATTLE FEEDERS  DALHART TX', px: 128 })
  sbox(b, 0.5, 0.3, 7.2, ex, 6.8, -5, SNOW, 0)
  // What a driver sees over the fence: yard lights on tall poles, the herd's breath standing
  // over the bunk in the cold, the feed truck working along it, a pen rider.
  for (const x of [-w / 2 + 6, 0, w / 2 - 6]) lightTower(c, x, -1.5, 10.5, Math.PI, 2, 2)
  for (let k = 0; k < 4; k++) plume(c, -w / 2 + 8 + k * 16 + c.r(60 + k) * 3, 2.1, -3.2, 3, 1.5, 0.4, '#f6f9fc')
  const tx = c.flow * (c.r(70) * 14 - 16)
  vehicle(c, 'van', tx, 1.5, (c.flow * Math.PI) / 2, '#e8c33a', 4)
  sbox(b, 4.6, 2.5, 2.3, tx - c.flow * 1.1, 2.75, 1.5, '#8a8f98', 0.12)
  sbox(b, 4.8, 0.2, 2.5, tx - c.flow * 1.1, 4.1, 1.5, SNOW, 0)
  tube(b, tx - c.flow * 1.1, 3.4, 0.4, tx - c.flow * 1.1, 1.4, -0.7, 0.22, '#6a7385', 4)
  const hx = c.flow * (10 + c.r(71) * 12)
  const hz = -d * 0.5
  const hide = '#6b4a33'
  sbox(b, 0.62, 0.8, 2.1, hx, 1.55, hz, hide, 0.15)
  sbox(b, 0.4, 1.0, 0.5, hx, 2.2, hz + 1.15, hide, 0, 0, 0.6)
  sbox(b, 0.3, 0.34, 0.74, hx, 2.6, hz + 1.6, hide, 0, 0, 0.3)
  for (const [lx, lz] of [[0.2, 0.8], [-0.2, 0.8], [0.2, -0.8], [-0.2, -0.8]]) sbox(b, 0.16, 1.2, 0.16, hx + lx, 0.6, hz + lz, tone(hide, 0.8), 0)
  person(b, hx, 1.75, hz - 0.1, '#1f55c9', SKIN[2], 0, 1.5)
  sbox(b, 0.62, 0.1, 0.62, hx, 3.32, hz - 0.1, '#e9e2cf', 0)
}

/**
 * The shipping pens: a cattle truck backed to the loading chute, steers going up the ramp, the
 * crowding pen behind, the scale house and a yard light. Stands BEHIND its origin, the truck
 * along the road: `off` 17 or more, level land. text is what the trailer says.
 */
const loadingChute: PropBuilder = (c) => {
  const b = c.b
  const f = c.flow
  const pipe = '#c9ced6'
  const zt = -1.6
  // The truck, its nose the way the cars go; a pot trailer, slatted.
  vehicle(c, 'semi', f * 3.4, zt, (f * Math.PI) / 2, '#2f7d4f', 2)
  const tcx = f * (3.4 - 4.2)
  for (const y of [1.9, 2.6, 3.3, 3.9]) sbox(b, 13.7, 0.1, 2.68, tcx, y, zt, '#7d858f', 0)
  sbox(b, 13.9, 0.14, 2.7, tcx, 4.27, zt, SNOW, 0)
  c.sign(c.text ?? "TILLY'S LIVESTOCK HAULING", 9.6, 1.0, tcx, 2.95, zt + 1.33, { bg: '#f1f3f6', fg: '#2f7d4f', border: '#2f7d4f' })
  // The chute: a ramp up to the trailer's deck between pipe rails, a catwalk post at its head.
  const tail = f * (3.4 - 11.2)
  const foot = tail - f * 8.4
  const mid = (tail + foot) / 2 - f * 0.2
  wedge(b, 2.1, 1.35, 8.2, mid, 0, zt, '#8a8680', (-f * Math.PI) / 2, 0.2)
  for (const s of [-1, 1]) {
    for (const y of [0.8, 1.6]) tube(b, foot, y, zt + s * 1.1, tail, y + 1.35, zt + s * 1.1, 0.05, pipe, 3)
    for (let i = 0; i <= 4; i++) {
      const t = i / 4
      sbox(b, 0.12, 1.7 + t * 1.35, 0.12, foot + (tail - foot) * t, (1.7 + t * 1.35) / 2, zt + s * 1.1, pipe, 0)
    }
  }
  cow(b, foot + (tail - foot) * 0.72, zt, (f * Math.PI) / 2, '#22262e', '#22262e', 0.95)
  cow(b, foot + (tail - foot) * 0.3, zt, (f * Math.PI) / 2, '#8a3a26', '#f4f6fa', 0.4)
  // The crowding pen at the foot of the chute, trodden dark.
  const px = foot - f * 1.5
  footed(b, 13, 0.12, 9.6, px, zt - 5.4, '#6f5f4e', 0)
  const rail = (x0: number, z0: number, x1: number, z1: number) => {
    for (const y of [0.7, 1.4]) tube(b, x0, y, z0, x1, y, z1, 0.05, pipe, 3)
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 3.2))
    for (let i = 0; i <= n; i++) sbox(b, 0.12, 1.6, 0.12, x0 + ((x1 - x0) * i) / n, 0.8, z0 + ((z1 - z0) * i) / n, pipe, 0)
  }
  rail(px - 6.4, zt - 0.8, px + 6.4, zt - 0.8)
  rail(px - 6.4, zt - 10, px + 6.4, zt - 10)
  rail(px - 6.4, zt - 0.8, px - 6.4, zt - 10)
  rail(px + 6.4, zt - 0.8, px + 6.4, zt - 10)
  const coats: [string, string][] = [['#22262e', '#22262e'], ['#8a3a26', '#f4f6fa'], ['#3a332e', '#3a332e'], ['#6b3a24', '#f4f6fa']]
  for (let i = 0; i < 5; i++) {
    const coat = coats[Math.floor(c.r(i) * coats.length)]
    steer(b, px - 4.6 + c.r(10 + i) * 9.2, zt - 2.4 - c.r(20 + i) * 6, c.r(30 + i) * 6.28, coat[0], coat[1], false)
  }
  plume(c, px, 2, zt - 5, 3, 1.3, 0.35, '#f6f9fc')
  // The scale house and the yard light.
  const hx = f * 9
  const house = walls(b, 5, 3.1, 4, '#b8643c', hx, zt - 7)
  windows(c, house.front, -1.6, 0.2, 1.7, 1.1, 1.2, 2, 3)
  door(c, house.front, 1.6, 1.0, 2.1, '#3a3f4a')
  sbox(b, 5.6, 0.32, 4.6, hx, 3.26, zt - 7, SNOW, 0)
  c.sign('SHIPPING', 3.4, 0.7, hx, 2.7, zt - 4.94, { bg: '#f4f6fa', fg: '#22262e' })
  lightTower(c, f * 3, zt - 9, 11, 0, 3, 2)
  vehicle(c, 'pickup', hx + f * 5.2, zt - 6.5, 0.2, '#f4f6fa', 6)
}

/**
 * The hay barn: an open pole barn under a tin roof, round bales stacked three high in it, the
 * loader tractor carrying one out. Stands BEHIND its origin, 21 m along the road and 11 back:
 * `off` 17 or more. text is on its gable board.
 */
const hayBarn: PropBuilder = (c) => {
  const b = c.b
  const f = c.flow
  const red = '#a8322a'
  const straw = ['#d8b55a', '#c9a44c', '#e0c06a'] as const
  const zc = -6.2
  for (const z of [zc + 5, zc - 5]) for (let i = 0; i <= 4; i++) sbox(b, 0.34, 8.6, 0.34, -10 + i * 5, 2.8, z, TIMBER, 0)
  gable(b, 10.6, 20.6, 7.0, 2.4, SNOW, red, 0.5, 0, zc, Math.PI / 2)
  for (const z of [zc + 5.6, zc - 5.6]) sbox(b, 21.4, 0.34, 0.34, 0, 6.95, z, red, 0)
  // Tin on the back and on the windward end.
  sbox(b, 20.4, 6.6, 0.16, 0, 3.7, zc - 5.1, red, 0.2)
  sbox(b, 0.16, 6.6, 10.2, -f * 10.1, 3.7, zc, tone(red, 0.9), 0.2)
  // A slab under it all, so the stack sits right where the land leans a little along the barn.
  const pad = 0.45
  footed(b, 20.8, pad, 10.8, 0, zc, CONCRETE, 0.1)
  // The stack: a block of bales behind, round ends showing along the front.
  sbox(b, 13.6, 4.9, 6.2, f * -2.6, pad + 2.45, zc - 1.6, straw[1], 0.25)
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 7 - row; i++) {
      const x = f * (-8.6 + row * 0.92 + i * 1.84)
      b.cyl(0.9, 0.9, 1.6, x, pad + 0.9 + row * 1.6, zc + 2.3, pick(c, straw, row * 7 + i), 7, Math.PI / 2)
    }
  }
  sbox(b, 13.2, 0.16, 6, f * -2.6, pad + 4.98, zc - 1.6, SNOW_DIM, 0)
  // The loader, a bale on its spear.
  vehicle(c, 'tractor', f * 7, zc + 1.6, 0.25, '#2f7d4f', 3, pad)
  b.cyl(0.9, 0.9, 1.6, f * 7 + 0.75, pad + 1.5, zc + 4.5, straw[0], 7, Math.PI / 2)
  c.sign(c.text ?? 'HAY', 4.2, 1.5, -f * 10.22, 5.2, zc, { ry: (-f * Math.PI) / 2, bg: '#f4f6fa', fg: red, border: red })
}

/**
 * The bait shop on the lake shore: a timber shack with a false front, a stove going, a porch,
 * snowmobiles and an upturned boat outside, pennants strung to poles either side. Stands
 * BEHIND its origin, 20 m along the road: `off` 17 or more. text is its name.
 */
const baitShop: PropBuilder = (c) => {
  const b = c.b
  const f = c.flow
  const wood = '#7a5a3c'
  const sh = walls(b, 8, 3.3, 5.2, wood, 0, -4)
  gable(b, 5.8, 8.6, 3.3, 1.5, SNOW, tone(wood, 0.9), 0.4, 0, -4, Math.PI / 2)
  // The false front and the name on it.
  sbox(b, 8.4, 2.3, 0.2, 0, 4.4, -1.5, '#a8322a', 0.1)
  sbox(b, 8.7, 0.18, 0.5, 0, 5.62, -1.5, SNOW, 0)
  c.sign(c.text ?? 'BAIT & TACKLE', 7.6, 1.5, 0, 4.5, -1.38, { bg: '#a8322a', fg: '#fff3c4', border: '#fff3c4', sub: 'LAKE RITA BLANCA' })
  windows(c, sh.front, -3, -0.6, 1.8, 1.2, 1.2, 2, 5, { frame: '#f4f6fa' })
  door(c, sh.front, 2.2, 1.0, 2.1, '#2f7d6f', { frame: '#f4f6fa' })
  awning(b, sh.front, 0, 2.7, 8, 1.3, 0.35, ['#1f6fd6', '#f4f6fa'], 8)
  c.sign('HOT COFFEE', 3.6, 0.9, -f * 4.07, 2.2, -4, { ry: (-f * Math.PI) / 2, bg: '#f2c230', fg: '#22262e', border: '#22262e' })
  c.sign('ICE AUGERS', 3.6, 0.9, f * 4.07, 2.2, -4, { ry: (f * Math.PI) / 2, bg: '#f4f6fa', fg: '#1f3f8a', border: '#1f3f8a' })
  b.cyl(0.13, 0.13, 1.8, 2.6, 5.0, -5.2, DARK, 5)
  plume(c, 2.6, 6, -5.2, 4, 0.6, 0.3, '#cdd3db')
  person(b, 0.6, 0, -0.8, '#d86a1c', SKIN[1], 0.2, 1.7)
  // A boat turned over for the winter, snow on its keel.
  prism(b, 1.4, 0.65, 3.8, f * 7, 0, -3, '#2f7d6f', Math.PI / 2 + 0.25)
  sbox(b, 3.4, 0.1, 0.34, f * 7, 0.62, -3, SNOW, 0, 0.25)
  // Two snowmobiles nosed up to the porch.
  for (const [k, tint] of [[0, '#e8c33a'], [1, '#c8322c']] as const) {
    const x = -f * (6 + k * 1.9)
    const z = -2 - k * 0.5
    sbox(b, 0.8, 0.5, 2.3, x, 0.55, z, tint, 0.15)
    sbox(b, 0.6, 0.2, 1.0, x, 0.88, z - 0.5, DARK, 0)
    wedge(b, 0.7, 0.5, 0.5, x, 0.8, z + 0.5, '#3b4a5e', Math.PI)
    for (const s of [-1, 1]) sbox(b, 0.14, 0.08, 1.2, x + s * 0.45, 0.12, z + 0.9, DARK, 0)
    sbox(b, 0.5, 0.26, 1.5, x, 0.22, z - 0.4, DARK, 0)
  }
  // Pennants out to a pole either side, and the derby's flag.
  for (const s of [-1, 1]) {
    b.cyl(0.07, 0.09, 5.6, s * 10, 2.8, -0.6, STEEL, 5)
    bunting(c, s * 4.1, 4.1, -1.4, s * 10, 5.4, -0.6, 0.5)
  }
  flag(c, -f * 10, 5.5, -0.6, 2.4, 1.4, ['#1f6fd6', '#f4f6fa', '#1f6fd6'], f > 0 ? Math.PI : 0)
}

/**
 * The feed mill: a tin tower with its leg and spouts, four hopper-bottomed bins, the steam
 * flaker's stack rolling steam, a feed truck loading. Stands ON its origin: `off` 24 or more.
 * text is its name.
 */
const feedMill: PropBuilder = (c) => {
  const b = c.b
  const t = walls(b, 9, 25, 9, TIN, 6, -2)
  for (let y = 3; y < 25; y += 3) sbox(b, 9.16, 0.12, 9.16, 6, y, -2, tone(TIN, 0.82), 0)
  windows(c, t.front, -2.4, 2.4, 20.5, 1.2, 1.5, 2, 4, { frame: '#6a7385' })
  door(c, t.front, -2.5, 2.6, 3.4, '#4f5866')
  sbox(b, 9.6, 0.45, 9.6, 6, 25.2, -2, SNOW, 0)
  // The leg up the side and the head on top, spouts down to the bins.
  sbox(b, 1.2, 31, 1.2, 11.4, 15.5, -2, tone(TIN, 0.9), 0.1)
  sbox(b, 3.4, 2.6, 2.4, 10.4, 31.6, -2, tone(TIN, 0.9), 0.1)
  sbox(b, 3.8, 0.35, 2.8, 10.4, 33.1, -2, SNOW, 0)
  for (let i = 0; i < 4; i++) {
    const x = -4.2 - i * 6
    for (const [lx, lz] of [[-1.7, -1.7], [1.7, -1.7], [-1.7, 1.7], [1.7, 1.7]]) sbox(b, 0.22, 5, 0.22, x + lx, 2.5, -2 + lz, STEEL, 0)
    b.cone(2.7, 3.2, x, 5.2, -2, tone(TIN, 0.88), 8, Math.PI)
    b.cyl(2.7, 2.7, 9, x, 11.3, -2, i % 2 ? TIN : tone(TIN, 1.06), 8)
    b.cone(2.8, 1.5, x, 16.5, -2, SNOW, 8)
    tube(b, 9.4, 31, -2, x, 17.2, -2, 0.22, tone(TIN, 0.8), 4)
  }
  // The flaker's stack.
  b.cyl(0.6, 0.7, 7, 3.4, 28.4, -4.4, DARK, 7)
  plume(c, 3.4, 32, -4.4, 7, 2.3, 0.55)
  const name = c.text ?? 'MAXX FEEDERS'
  c.sign(name, 8, 2.2, 6, 16.2, 2.56, { bg: '#e02b2b', fg: '#ffffff', border: '#ffffff', sub: 'FEED MILL', px: 128 })
  c.sign(name, 8, 2.2, 6 - c.flow * 4.56, 16.2, -2, { ry: (-c.flow * Math.PI) / 2, bg: '#e02b2b', fg: '#ffffff', border: '#ffffff', sub: 'FEED MILL', px: 128 })
  // A feed truck under the load-out, and a loader.
  vehicle(c, 'van', -8.5, 5, Math.PI / 2, '#f4f6fa', 1)
  sbox(b, 2.3, 2.3, 4.4, -9.5, 2.45, 5, '#8a8f98', 0.1, Math.PI / 2)
  vehicle(c, 'tractor', 14, 4.5, -0.4, '#e8c33a', 2)
  vehicle(c, 'pickup', 2.5, 5.5, Math.PI / 2 - 0.15, undefined, 3)
}

// ------------------------------------------------------------------ the monument

/**
 * The Empty Saddle monument: a riderless horse, saddled, on a stone pier where the highways
 * meet. About 7 m tall at scale 1. Stands ON its origin, side on to the road.
 */
const emptySaddle: PropBuilder = (c) => {
  const b = c.b
  const stone = '#a99a84'
  const horse = '#8d877c'
  footed(b, 6.4, 0.5, 4.4, 0, 0, tone(stone, 0.9), 0.1)
  frustum(b, 5.2, 3.4, 3.4, 0, 0.5, 0, stone, 0.62, 0, 0.2)
  sbox(b, 3.6, 0.3, 2.4, 0, 4.05, 0, tone(stone, 1.1), 0)
  // Courses of stone, and snow on every ledge.
  for (const y of [1.3, 2.2, 3.1]) sbox(b, 5.2 - y * 0.55, 0.06, 3.4 - y * 0.36, 0, y, 0, tone(stone, 0.75), 0)
  sbox(b, 6.5, 0.12, 4.5, 0, 0.56, 0, SNOW, 0)
  const y0 = 4.2
  // The horse, head toward +x.
  sbox(b, 2.5, 0.95, 0.85, 0, y0 + 1.75, 0, horse, 0.15)
  sbox(b, 0.6, 1.5, 0.6, 1.5, y0 + 2.55, 0, horse, 0.1, 0, 0, -0.6)
  sbox(b, 0.95, 0.5, 0.48, 2.25, y0 + 3.05, 0, horse, 0, 0, 0, -0.35)
  for (const s of [-1, 1]) sbox(b, 0.1, 0.3, 0.1, 1.95, y0 + 3.5, s * 0.16, horse, 0)
  for (const [lx, lean] of [[0.95, 0.08], [-0.95, -0.1]] as const) {
    for (const s of [-1, 1]) sbox(b, 0.24, 1.35, 0.24, lx + s * 0.06, y0 + 0.66, s * 0.27, horse, 0, 0, 0, lean)
  }
  sbox(b, 0.14, 1.2, 0.14, -1.42, y0 + 1.5, 0, horse, 0, 0, 0, 0.3)
  // The saddle, its horn and stirrups, a blanket under it, snow on the seat.
  sbox(b, 1.1, 0.12, 0.98, -0.1, y0 + 2.28, 0, '#7a2f2a', 0)
  sbox(b, 0.85, 0.28, 0.72, -0.1, y0 + 2.46, 0, '#4a2f20', 0)
  sbox(b, 0.14, 0.34, 0.14, 0.34, y0 + 2.72, 0, '#4a2f20', 0)
  sbox(b, 0.2, 0.32, 0.72, -0.5, y0 + 2.7, 0, '#4a2f20', 0)
  for (const s of [-1, 1]) {
    sbox(b, 0.08, 0.8, 0.06, 0, y0 + 1.85, s * 0.46, '#3a2418', 0)
    sbox(b, 0.3, 0.1, 0.12, 0, y0 + 1.42, s * 0.48, '#3a2418', 0)
  }
  sbox(b, 0.5, 0.08, 0.5, -0.15, y0 + 2.64, 0, SNOW, 0)
  for (const s of [1, -1]) {
    const ry = s > 0 ? 0 : Math.PI
    c.sign('EMPTY SADDLE', 2.6, 0.62, 0, 2.35, s * 1.42, { ry, bg: '#3b3f47', fg: '#e8d9a8', border: '#e8d9a8', sub: 'DALHART TEXAS' })
  }
}

// ------------------------------------------------------------------ the lake in the draw

/**
 * The spillway of the dam: a concrete weir across the creek, piers under a steel walkway, gate
 * hoists, and the overflow frozen where it fell. Stands IN the creek, its downstream face to
 * the road: place it on the creek's line, `off` about 19 beside the jump. 22 m across.
 */
const spillway: PropBuilder = (c) => {
  const b = c.b
  // The water's surface here, whatever the bed under the origin is.
  const wy = c.local(c.x, 0, c.z)[1]
  sbox(b, 21, 5.6, 1.3, 0, wy + 1.7 - 2.8, 0, CONCRETE, 0.12)
  for (const s of [-1, 1]) {
    sbox(b, 3.4, 8, 5.4, s * 12, wy + 4 - 4, 0.4, CONCRETE, 0.15)
    sbox(b, 3.7, 0.3, 5.7, s * 12, wy + 4.15, 0.4, SNOW, 0)
  }
  for (let i = 0; i < 4; i++) {
    const x = -7.5 + i * 5
    sbox(b, 1.1, 7.6, 3.2, x, wy + 3.7 - 3.8, 0.5, tone(CONCRETE, 0.95), 0.15)
    // A hoist over each pier.
    sbox(b, 1.0, 0.9, 1.0, x, wy + 4.5, -0.1, '#e8b923', 0.1)
    sbox(b, 1.1, 0.14, 1.1, x, wy + 5.02, -0.1, SNOW, 0)
  }
  for (let i = 0; i < 3; i++) {
    const x = -5 + i * 5
    sbox(b, 3.9, 1.5, 0.2, x, wy + 2.5, -0.35, '#4f6f8a', 0.15)
    // The frozen fall and its icicles.
    wedge(b, 3.8, 1.9, 2.6, x, wy - 0.15, 1.9, '#e8f3fb', 0, 0.25)
    sbox(b, 3.6, 0.5, 0.5, x, wy + 1.75, 0.75, '#f6fbff', 0)
    for (let k = 0; k < 4; k++) b.cone(0.16, 0.9 + c.r(i * 4 + k) * 0.9, x - 1.4 + k * 0.95, wy + 3.0 - c.r(i * 4 + k) * 0.4, 1.1, '#dcecf8', 4, Math.PI)
  }
  sbox(b, 25, 0.22, 1.7, 0, wy + 3.9, 0.3, STEEL, 0.1)
  sbox(b, 25, 0.1, 1.5, 0, wy + 4.06, 0.3, SNOW, 0)
  for (const z of [-0.5, 1.1]) {
    tube(b, -12.5, wy + 5.0, z, 12.5, wy + 5.0, z, 0.05, '#e8b923', 3)
    tube(b, -12.5, wy + 4.5, z, 12.5, wy + 4.5, z, 0.04, '#e8b923', 3)
    for (let x = -12.5; x <= 12.5; x += 5) sbox(b, 0.08, 1.1, 0.08, x, wy + 4.5, z, '#e8b923', 0)
  }
  c.sign('LAKE RITA BLANCA', 8.4, 0.95, 0, wy + 4.55, 1.16, { bg: BLUE, fg: '#ffffff', border: '#ffffff' })
  // The gauge house on the wing wall.
  const g = walls(b, 2.6, 2.6, 2.6, '#b8643c', c.flow * 12, 0.4, wy + 4.2)
  door(c, g.front, 0, 0.9, 1.9, '#3a3f4a', { v: wy + 4.2 })
  sbox(b, 3, 0.3, 3, c.flow * 12, wy + 6.95, 0.4, SNOW, 0)
}

/**
 * The lake frozen over, and the creek below the dam with it: a sheet of ice laid just over the
 * water (the banks hide its rim), swept and drifted, with a rink cleared on it, skaters, a
 * burn barrel, and a camp of ice-fishing shacks with a pickup driven out to them. It finds the
 * lake by itself (see LAKE and CREEK above): place it once, anywhere near.
 */
const lakeIce: PropBuilder = (c) => {
  const b = c.b
  const at = (wx: number, wz: number): [number, number, number] => c.local(wx, 0.07, wz)
  const turn = -c.yaw
  const y = at(LAKE[0], LAKE[1])[1]
  for (const [wx, wz, r] of LOBES) {
    const [lx, , lz] = at(wx, wz)
    b.cyl(r + 9, r + 9, 0.04, lx, y, lz, ICE, 22)
  }
  for (let i = 0; i + 1 < CREEK.length; i++) {
    const p = at(CREEK[i][0], CREEK[i][1])
    const q = at(CREEK[i + 1][0], CREEK[i + 1][1])
    const len = Math.hypot(q[0] - p[0], q[2] - p[2])
    sbox(b, len + 6, 0.04, CREEK_W * 1.9, (p[0] + q[0]) / 2, y, (p[2] + q[2]) / 2, ICE, 0, Math.atan2(-(q[2] - p[2]), q[0] - p[0]))
  }
  // Snow blown across the ice in long drifts, the wind out of the north-west.
  for (let k = 0; k < 27; k++) {
    const lobe = LOBES[k % 3]
    const a = c.r(k) * 6.283
    const d = Math.sqrt(c.r(k + 40)) * (lobe[2] - 5)
    const [px, , pz] = at(lobe[0] + Math.cos(a) * d, lobe[1] + Math.sin(a) * d)
    plane(b, 6 + c.r(k + 80) * 8, 1.4 + c.r(k + 120) * 2.2, px, y + 0.03, pz, k % 4 ? SNOW : '#dbe8f3', turn + 0.5, UPF)
  }
  for (let k = 0; k < 5; k++) {
    const [px, , pz] = at(LAKE[0] + 86 + k * 17, LAKE[1] + 1 + (c.r(k + 200) - 0.5) * 5)
    plane(b, 8, 2.2, px, y + 0.03, pz, SNOW, turn + 0.2, UPF)
  }
  // The rink: swept ice inside a bank of shovelled snow, lines, two goals.
  const rx = LOBES[1][0] - 5
  const rz = LOBES[1][1] + 3
  const [cx, , cz] = at(rx, rz)
  plane(b, 26, 13, cx, y + 0.035, cz, '#7fb4d8', turn, UPF)
  plane(b, 0.3, 13, cx, y + 0.045, cz, '#e02b2b', turn, UPF)
  for (const s of [-1, 1]) {
    const [px, , pz] = at(rx + s * 5, rz)
    plane(b, 0.3, 13, px, y + 0.045, pz, '#1f6fd6', turn, UPF)
    const [bx, , bz] = at(rx, rz + s * 7)
    sbox(b, 28, 0.5, 1.2, bx, y + 0.22, bz, SNOW, 0.1, turn)
    const [ex, , ez] = at(rx + s * 13.6, rz)
    sbox(b, 1.2, 0.5, 13, ex, y + 0.22, ez, SNOW, 0.1, turn)
    // A goal: red pipe and a white net.
    const [gx, , gz] = at(rx + s * 11.4, rz)
    sbox(b, 0.1, 1.2, 1.9, gx, y + 0.6, gz, '#e02b2b', 0, turn)
    sbox(b, 0.7, 1.1, 1.8, at(rx + s * 11.8, rz)[0], y + 0.55, at(rx + s * 11.8, rz)[2], '#eef2f6', 0, turn)
  }
  // Skaters, each gliding up and down the rink on a beat of their own.
  const along = c.local(rx + 1, 0.07, rz)
  const ux = along[0] - cx
  const uz = along[2] - cz
  for (let k = 0; k < 7; k++) {
    const [px, , pz] = at(rx - 7 + k * 2.4, rz - 4.5 + ((k * 5) % 9))
    const reach = 2.2 + c.r(k + 300) * 2.6
    const phase = c.r(k + 320) * 6.283
    const rate = 0.7 + c.r(k + 340) * 0.7
    c.sway(
      (w) => person(w, px, y + 0.05, pz, pick(c, CROWD, k + 360), pick(c, SKIN, k + 380), turn + (k % 2 ? 1.57 : -1.57), k % 3 ? 1.7 : 1.25),
      () => [ux * reach, 0, uz * reach, phase, rate],
    )
  }
  // The derby's banner on two poles, read from both shores, and a flag at each end of the rink.
  const [dx, , dz] = at(LOBES[2][0] + 2, LOBES[2][1] + 6)
  const dry = turn - 0.3
  for (const s of [-1, 1]) sbox(b, 0.2, 6.6, 0.2, dx + Math.cos(dry) * s * 6.6, y + 3.3, dz - Math.sin(dry) * s * 6.6, STEEL, 0, dry)
  sbox(b, 13, 2.3, 0.1, dx, y + 5.2, dz, tone(BLUE, 0.7), 0, dry)
  for (const s of [1, -1]) {
    c.sign('ICE FISHING DERBY', 12.8, 2.2, dx + Math.sin(dry) * 0.07 * s, y + 5.2, dz + Math.cos(dry) * 0.07 * s, { ry: s > 0 ? dry : dry + Math.PI, bg: BLUE, fg: '#ffffff', border: '#f2c230' })
    const [px, , pz] = at(rx + s * 15.5, rz - 8)
    b.cyl(0.07, 0.09, 6, px, y + 3, pz, STEEL, 5)
    flag(c, px, y + 5.9, pz, 2.6, 1.5, s > 0 ? ['#e02b2b', '#f4f6fa', '#1f6fd6'] : ['#f2c230', '#1f6fd6', '#f2c230'], turn + 0.4)
  }
  // A burn barrel and a bench by the rink.
  const [fx, , fz] = at(rx - 16.5, rz + 2)
  b.cyl(0.4, 0.4, 1, fx, y + 0.5, fz, '#5a3a2a', 7)
  c.glow.box(0.6, 0.3, 0.6, fx, y + 1.05, fz, '#ff9a2a')
  plume(c, fx, y + 1.5, fz, 3, 0.5, 0.2, '#c9ced6')
  const [nx, , nz] = at(rx - 16.5, rz - 2.5)
  sbox(b, 0.5, 0.5, 2.6, nx, y + 0.3, nz, TIMBER, 0, turn)
  // The fishing camp: shacks, stove pipes smoking, a pickup driven out on the ice.
  const paint = ['#c8322c', '#2f7d6f', '#e8c33a', '#b58a5a', '#1f55c9', '#8a8f98'] as const
  const camp: [number, number, number][] = [
    [18, -8, 0.3],
    [24, -14, -0.2],
    [13, -17, 0.1],
    [-4, -20, 0.5],
    [-34, 2, -0.3],
    [-46, 14, 0.2],
    [-58, 24, 0.6],
    [-70, 14, -0.4],
    [-63, 30, 0.1],
  ]
  camp.forEach(([ox, oz, a], k) => {
    const [px, , pz] = at(LAKE[0] + ox, LAKE[1] + oz)
    const ry = turn + a
    sbox(b, 2.6, 2.3, 2.3, px, y + 1.15, pz, paint[k % paint.length], 0.15, ry)
    sbox(b, 3, 0.2, 2.7, px, y + 2.4, pz, SNOW, 0, ry)
    plane(b, 0.8, 1.7, px + Math.sin(ry) * 1.16, y + 0.9, pz + Math.cos(ry) * 1.16, '#3a3f4a', ry)
    b.cyl(0.09, 0.09, 1.1, px + 0.7, y + 2.9, pz - 0.5, DARK, 5)
    if (k % 2 === 0) plume(c, px + 0.7, y + 3.6, pz - 0.5, 3, 0.45, 0.25, '#d5dae2')
  })
  // What the shore road sees: lamps and pennants round the rink, the carnival's banner and a
  // row of shacks with tall flags along the near edge of the ice.
  const posts: [number, number, number][] = [
    [-13.8, -7.2, 0],
    [13.8, -7.2, 0],
    [13.8, 7.2, 0],
    [-13.8, 7.2, 0],
  ].map(([ox, oz]) => at(rx + ox, rz + oz))
  posts.forEach(([px, , pz], i) => {
    b.cyl(0.09, 0.12, 7.4, px, y + 3.7, pz, STEEL, 5)
    c.glow.box(0.7, 0.3, 0.7, px, y + 7.5, pz, '#fff4cf')
    const [qx, , qz] = posts[(i + 1) % 4]
    bunting(c, px, y + 7, pz, qx, y + 7, qz, i % 2 ? 0.8 : 1.6, undefined, 1, 0.95)
  })
  const [wx, , wz] = at(LAKE[0] - 2, LAKE[1] + 25)
  for (const s of [-1, 1]) sbox(b, 0.24, 9, 0.24, wx + Math.cos(turn) * s * 8.2, y + 4.5, wz - Math.sin(turn) * s * 8.2, STEEL, 0, turn)
  sbox(b, 16.2, 3, 0.1, wx, y + 7.3, wz, tone('#a8322a', 0.7), 0, turn)
  for (const s of [1, -1]) {
    c.sign('WINTER CARNIVAL', 16, 2.9, wx + Math.sin(turn) * 0.07 * s, y + 7.3, wz + Math.cos(turn) * 0.07 * s, { ry: s > 0 ? turn : turn + Math.PI, bg: '#a8322a', fg: '#ffffff', border: '#f2c230', sub: 'LAKE RITA BLANCA' })
  }
  const shore: [number, number, number, string][] = [
    [14, 24, 0.2, '#c8322c'],
    [-17, 26, -0.3, '#e8c33a'],
    [-31, 33, 0.4, '#1f55c9'],
    [-44, 30, -0.2, '#2f7d6f'],
    [-63, 37, 0.3, '#d86a1c'],
  ]
  shore.forEach(([ox, oz, a, tint], k) => {
    const [px, , pz] = at(LAKE[0] + ox, LAKE[1] + oz)
    const ry = turn + a
    sbox(b, 3, 2.5, 2.6, px, y + 1.25, pz, tint, 0.15, ry)
    sbox(b, 3.4, 0.22, 3, px, y + 2.6, pz, SNOW, 0, ry)
    plane(b, 0.9, 1.8, px + Math.sin(ry) * 1.31, y + 0.95, pz + Math.cos(ry) * 1.31, '#3a3f4a', ry)
    b.cyl(0.07, 0.08, 6.4, px + 1.9, y + 3.2, pz, STEEL, 5)
    flag(c, px + 1.9, y + 6.3, pz, 2.6, 1.5, k % 2 ? ['#f2c230', '#1f6fd6', '#f2c230'] : ['#e02b2b', '#f4f6fa', '#e02b2b'], turn + 0.4)
    if (k % 2) plume(c, px - 0.8, y + 3, pz - 0.5, 3, 0.5, 0.25, '#d5dae2')
  })
  const [vx, , vz] = at(LAKE[0] + 20, LAKE[1] - 20)
  vehicle(c, 'pickup', vx, vz, turn + 0.9, '#c8322c', 5, y)
  const [ax, , az] = at(LAKE[0] + 15, LAKE[1] - 11)
  person(b, ax, y, az, '#d86a1c', SKIN[0], turn + 2, 1.7)
  sbox(b, 0.5, 0.4, 0.5, ax + 0.7, y + 0.2, az + 0.3, '#e8eef4', 0)
}

// ------------------------------------------------------------------ trees and fences

/** A bare elm of a shelterbelt, 7 to 11 m, snow in its fork. About 125 triangles. */
const elm: PropBuilder = (c) => {
  const b = c.b
  const h = 7 + c.r(1) * 4
  const bark = pick(c, ['#4b4038', '#55483d', '#3f3832'] as const, 2)
  tube(b, 0, -1.5, 0, 0.2, h * 0.42, 0, 0.3, bark, 5)
  tube(b, 0.2, h * 0.42, 0, -0.1, h, 0.3, 0.12, bark, 4)
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * 6.283 + c.r(10 + i) * 1.2
    const reach = h * (0.28 + c.r(20 + i) * 0.14)
    const y0 = h * (0.3 + c.r(30 + i) * 0.12)
    const x1 = Math.cos(a) * reach
    const z1 = Math.sin(a) * reach
    const y1 = h * (0.7 + c.r(40 + i) * 0.2)
    tube(b, 0.15, y0, 0, x1, y1, z1, 0.14, bark, 4)
    tube(b, x1, y1, z1, x1 * 1.3, y1 + h * 0.13, z1 * 1.3, 0.05, bark, 3)
    for (let j = 0; j < 2; j++) {
      const a2 = a + (j ? 0.85 : -0.75) + c.r(50 + i * 2 + j) * 0.4
      const mx = x1 * 0.55
      const mz = z1 * 0.55
      const my = y0 + (y1 - y0) * 0.55
      tube(b, mx, my, mz, mx + Math.cos(a2) * reach * 0.62, my + h * 0.27, mz + Math.sin(a2) * reach * 0.62, 0.07, bark, 3)
    }
  }
  b.ball(0.5, 0.22, 0.5, 0.15, h * 0.43, 0, SNOW, 0)
}

/** 12 m of slatted snow fence along the road, a drift piled in its lee. About 60 triangles. */
const snowFence: PropBuilder = (c) => {
  const b = c.b
  for (let i = 0; i <= 4; i++) sbox(b, 0.12, 1.8, 0.12, -6 + i * 3, 0.9, -0.08, TIMBER, 0)
  const slats = (g: CanvasRenderingContext2D, w: number, h: number) => {
    for (let x = 1; x < w; x += 6) {
      g.fillStyle = x % 12 < 6 ? '#b0492f' : '#9c3f2a'
      g.fillRect(x, 0, 4, h)
    }
    g.fillStyle = '#6a6460'
    g.fillRect(0, h * 0.2, w, 2)
    g.fillRect(0, h * 0.75, w, 2)
  }
  c.art('dalhart.slats', 192, 24, slats, 12, 1.4, 0, 1.0, 0, 0)
  c.art('dalhart.slats', 192, 24, slats, 12, 1.4, 0, 1.0, -0.02, Math.PI)
  b.ball(7, 1.0, 2.8, 0.5, 0, -3.4, SNOW, 1)
  b.ball(4, 0.5, 1.4, -1, 0, 1.6, SNOW, 0)
}

export const PROPS: Record<string, PropBuilder> = {
  rail_line: railLine,
  elevator_row: elevatorRow,
  feed_pens: feedPens,
  feed_mill: feedMill,
  loading_chute: loadingChute,
  hay_barn: hayBarn,
  bait_shop: baitShop,
  empty_saddle: emptySaddle,
  spillway,
  lake_ice: lakeIce,
  elm,
  snow_fence: snowFence,
}
