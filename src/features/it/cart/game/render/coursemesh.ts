// Builds the ground a track is driven on: the road with its paint, kerbs and shoulders, the
// run-off and the land beyond it (hills, cliffs, rivers, ponds), jumps and the gaps they clear,
// barriers, bridges, caves, the start gantry and the car wash tunnel every lap begins through.
//
// The one rule everything here keeps: what a kart can drive on is Course.sample's height, the
// road and the flat run-off beside it out to `margin`. Relief starts beyond that.
//
// Handedness (see NOTES.md): `lat` is metres LEFT of the centre line; a texture's u = 0 is the
// road's left edge and v grows the way the karts go (a canvas's top row is v = 1).
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, Vector2, Vector4 } from 'three'
import type { Material, Object3D, Texture } from 'three'
import { BRIDGE, DROP_L, DROP_R, GAP, GAP_RAMP_PAD, newGroundSample, ROOF, WALL_L, WALL_R } from '../sim/course'
import type { Course } from '../sim/course'
import { clamp, hash2, lerp, noise2, smoothstep } from '../sim/mathx'
import { Batch, Quads, Strip } from './batch'
import {
  bannerTexture,
  barrierTexture,
  boostTexture,
  checkerTexture,
  curbTexture,
  flagTexture,
  foamTexture,
  gravelTexture,
  groundTexture,
  PAINT,
  paintCell,
  paintTexture,
  patchTexture,
  rampTexture,
  roadTexture,
  rockTexture,
  spriteTexture,
  WASH_SIGNS,
  washFloorTexture,
  washSignCell,
  washSignTexture,
  washWallTexture,
  waterTexture,
} from './textures'
import type { Theme } from './themes'

export interface Animated {
  update(time: number, dt: number): void
}

export interface CourseMeshes {
  group: Group
  animated: Animated[]
  /** Height of the land at a point away from the road (for placing scenery). */
  heightAt(x: number, z: number): number
  /**
   * The start gantry's three lamps (a track has them, an arena does not): `lit` of them red,
   * counted from the left as the grid sees them, or all three green with `go`. (0, false) is dark.
   */
  lamps?(lit: number, go: boolean): void
  dispose(): void
}

type RGB = [number, number, number]

const tmpColor = new Color()
const hsl = { h: 0, s: 0, l: 0 }

function rgb(hex: string, k = 1): RGB {
  tmpColor.set(hex)
  return [tmpColor.r * k, tmpColor.g * k, tmpColor.b * k]
}

function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

function mul(a: RGB, k: number): RGB {
  return [a[0] * k, a[1] * k, a[2] * k]
}

/** The colour of bare rock where this theme's land breaks: the theme's own where it names one, grey under snow, pale stone in green country, the ground's own red or tan elsewhere. */
function rockTone(theme: Theme): RGB {
  if (theme.rock) return rgb(theme.rock)
  if (theme.weather === 'snow') return rgb('#8b94a3')
  tmpColor.set(theme.ground).getHSL(hsl)
  if (hsl.h > 0.14 && hsl.h < 0.46 && hsl.s > 0.12) return rgb('#b3a78c')
  return mul(mix(rgb(theme.ground), rgb(theme.shoulder), 0.3), 0.86)
}

/** Metres of land beyond the flat run-off that the strip beside the road still shapes (its bank). */
const BANK = 3.5
/** Terrain cells are this wide near the track; they grow toward the horizon. */
const CELL = 4
/** How far past the course the land is built, metres. */
const FAR = 760
/** How deep a river or pond is in its middle, metres. */
const DEPTH = 2.6
/** Metres of ground one repeat of the land's texture covers. */
const TILE = 10

interface Channel {
  /** x, z pairs. */
  pts: number[]
  /** Half its width at each point. */
  halfs: number[]
  wet: boolean
  /** Dry: the height of its floor, or null for `depth` below the land as it runs. */
  floor: number | null
  depth: number
  seed: number
  /** Drawn by the track (its banks may wander either way) or made here for a crossing (it never narrows under the crossing). */
  drawn: boolean
}

export function buildCourseMeshes(course: Course, theme: Theme, logo: Texture | null): CourseMeshes {
  const def = course.track!
  const group = new Group()
  const animated: Animated[] = []
  const disposables: { dispose(): void }[] = []
  const n = course.n
  const step = course.length / n
  const { px, py, pz, tx, tz, hw, flags, curv } = course
  const out = { x: 0, y: 0, z: 0, yaw: 0 }
  const margin = course.margin
  const outer = margin + 2.5
  const WHITE: RGB = [1, 1, 1]
  const hasWater = !!def.water
  const waterY = def.water ? def.water.y : -100000
  const snow = theme.weather === 'snow'
  const wrap = (i: number): number => ((i % n) + n) % n

  const keep = <T extends Material>(m: T): T => {
    disposables.push(m)
    return m
  }
  const mesh = (geo: BufferGeometry, mat: Material, parent: Object3D = group): Mesh => {
    disposables.push(geo)
    const m = new Mesh(geo, mat)
    parent.add(m)
    return m
  }
  const tex = <T extends Texture>(t: T): T => {
    disposables.push(t)
    return t
  }

  const P = (k: number, lat: number, dy: number, u: number, v: number, c: RGB): number[] => {
    course.at(k, lat, out)
    return [out.x, out.y + dy, out.z, u, v, c[0], c[1], c[2]]
  }
  /** A whole number of repeats round the lap, so a pattern along the road has no seam at the line. */
  const along = (tile: number): number => Math.max(1, Math.round(course.length / tile)) / course.length
  /** Runs a strip round the lap over every stretch where `on` holds for the segment from sample i to i + 1. */
  const run = (strip: Strip, on: (i: number) => boolean, ring: (k: number) => number[][], paired = false): void => {
    strip.cut()
    for (let k = 0; k < n; k++) {
      if (!on(k)) {
        strip.cut()
        continue
      }
      if (strip.isCut) strip.ring(ring(k), paired)
      strip.ring(ring(k + 1), paired)
    }
    strip.cut()
  }

  // ---------------------------------------------------------------- reading the course

  /** 1 inside the wash tunnel, 2 inside a cave. */
  const roofKind = new Uint8Array(n)
  for (const t of def.tunnels ?? []) {
    const i0 = course.indexAt(t.from)
    const count = (course.indexAt(t.to) - i0 + n) % n
    for (let k = 0; k <= count; k++) roofKind[(i0 + k) % n] = t.kind === 'wash' ? 1 : 2
  }
  const dropBit = (side: number): number => (side > 0 ? DROP_L : DROP_R)
  const wallBit = (side: number): number => (side > 0 ? WALL_L : WALL_R)
  /** No ground beside the road on this side of the segment that starts at sample i: a bridge, a jump's gap or a cliff. */
  const isVoid = (i: number, side: number): boolean => (flags[i] & (BRIDGE | GAP | dropBit(side))) !== 0
  const hasRoad = (i: number): boolean => !(flags[i % n] & GAP)

  /** 1 where `mark` holds, easing to 0 over `ramp` samples either side of it. */
  const spread = (mark: (i: number) => boolean, ramp: number): Float32Array => {
    const d = new Float32Array(n).fill(1e6)
    for (let i = 0; i < n; i++) if (mark(i)) d[i] = 0
    for (let k = 0; k < n * 2; k++) d[k % n] = Math.min(d[k % n], d[(k - 1 + n) % n] + 1)
    for (let k = n * 2; k >= 0; k--) d[k % n] = Math.min(d[k % n], d[(k + 1) % n] + 1)
    for (let i = 0; i < n; i++) d[i] = smoothstep(ramp, 0, d[i])
    return d
  }
  const dropAmt = [spread((i) => !!(flags[i] & DROP_R) && !(flags[i] & ROOF), 8), spread((i) => !!(flags[i] & DROP_L) && !(flags[i] & ROOF), 8)]
  const caveAmt = spread((i) => roofKind[i] === 2, 14)
  // The last few metres of ground before it stops (at a bridge, a gap, the start of a cliff): the
  // land under the run-off there is dug well down, so its coarse triangles never stand out in
  // front of the wall that closes the ground's end.
  const endRamp = [-1, 1].map((side) => {
    const edge = spread((i) => isVoid(i, side), 9)
    for (let i = 0; i < n; i++) if (isVoid(i, side)) edge[i] = 0
    return edge
  })
  /** How deep, metres (filled in once the land's shape is known: as deep as the fall beyond the end). */
  const endDeep = [new Float32Array(n), new Float32Array(n)]

  /**
   * How far from the centre line each side's ground belongs to this stretch of road: up to the
   * run-off's edge (and a little past, for a cave's hill), less where another stretch of the
   * track is nearer or a tight bend folds back on itself.
   */
  const REACH_EXTRA = 12
  const reachOf = (side: number): Float32Array => {
    const raw = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const maxL = hw[i] + outer + REACH_EXTRA
      let ok = hw[i] + 1.5
      for (let L = ok; L <= maxL + 0.01; L += 1.5) {
        const x = px[i] + tz[i] * side * L
        const z = pz[i] - tx[i] * side * L
        let best = Infinity
        for (let j = 0; j < n; j += 2) {
          const dx = px[j] - x
          const dz = pz[j] - z
          const d2 = dx * dx + dz * dz
          if (d2 < best) best = d2
        }
        if (Math.sqrt(best) < L - 0.9) break
        ok = L
      }
      raw[i] = ok >= maxL - 1.5 ? maxL : ok
    }
    const least = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      let m = Infinity
      for (let k = -3; k <= 3; k++) m = Math.min(m, raw[wrap(i + k)])
      least[i] = m
    }
    const soft = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      let sum = 0
      for (let k = -3; k <= 3; k++) sum += least[wrap(i + k)]
      soft[i] = Math.min(least[i] + 1.5, sum / 7)
    }
    return soft
  }
  const reachFar = [reachOf(-1), reachOf(1)]
  const sideIx = (side: number): number => (side > 0 ? 1 : 0)
  /** The edge of the flat run-off on a side, metres from the centre line. */
  const reach = (k: number, side: number): number => Math.min(reachFar[sideIx(side)][k % n], hw[k % n] + outer)

  // ---------------------------------------------------------------- the shape of the land

  const anyDrop = flags.some((f) => (f & (DROP_L | DROP_R)) !== 0)
  const Q = { i: 0, t: 0, lat: 0, dist: 0, y: 0, hw: 0, reg: 0, sharp: 0, drop: 0, cx: 0, cz: 0 }
  /**
   * The road nearest a point, the height of the country round about (two blends of the road's
   * own heights), and how much the point lies off a cliff edge (a blend too: deep inside a
   * bend no one sample is the nearest).
   */
  const query = (x: number, z: number): void => {
    let best = 0
    let bestD = Infinity
    let wr = 0
    let hr = 0
    let ws = 0
    let hs = 0
    let wd = 0
    let hd = 0
    for (let i = 0; i < n; i += 2) {
      const dx = px[i] - x
      const dz = pz[i] - z
      const d2 = dx * dx + dz * dz
      if (d2 < bestD) {
        bestD = d2
        best = i
      }
      const a = 1 / (d2 + 1600)
      const w = a * a
      wr += w
      hr += w * py[i]
      const b = 1 / (d2 + 16)
      const w2 = b * b * b
      ws += w2
      hs += w2 * py[i]
      if (anyDrop) {
        const c = 1 / (d2 + 144)
        const w3 = c * c
        wd += w3
        hd += w3 * dropAmt[dz * tx[i] - dx * tz[i] >= 0 ? 1 : 0][i]
      }
    }
    Q.drop = wd > 0 ? hd / wd : 0
    let i0 = best
    let t = 0
    let segD = Infinity
    for (let k = -2; k <= 1; k++) {
      const a = wrap(best + k)
      const b = (a + 1) % n
      const ex = px[b] - px[a]
      const ez = pz[b] - pz[a]
      const l2 = ex * ex + ez * ez || 1
      const u = clamp(((x - px[a]) * ex + (z - pz[a]) * ez) / l2, 0, 1)
      const cx = px[a] + ex * u
      const cz = pz[a] + ez * u
      const d = (x - cx) * (x - cx) + (z - cz) * (z - cz)
      if (d < segD) {
        segD = d
        i0 = a
        t = u
      }
    }
    const i1 = (i0 + 1) % n
    const ux = tx[i0] + (tx[i1] - tx[i0]) * t
    const uz = tz[i0] + (tz[i1] - tz[i0]) * t
    const cx = px[i0] + (px[i1] - px[i0]) * t
    const cz = pz[i0] + (pz[i1] - pz[i0]) * t
    Q.i = i0
    Q.t = t
    Q.cx = cx
    Q.cz = cz
    Q.lat = (x - cx) * uz - (z - cz) * ux
    Q.dist = Math.sqrt(segD)
    Q.y = py[i0] + (py[i1] - py[i0]) * t
    Q.hw = hw[i0] + (hw[i1] - hw[i0]) * t
    Q.reg = hr / wr
    Q.sharp = hs / ws
  }

  // Rivers, and the gorges that bridges and jumps cross: each a line the land is cut down along.
  const channels: Channel[] = []
  const ponds = def.ponds ?? []
  const CD = { r: 0, along: 0, half: 0 }
  const channelDist = (c: Channel, x: number, z: number): void => {
    let best = Infinity
    let at = 0
    let half = c.halfs[0]
    let run2 = 0
    for (let k = 0; k + 3 < c.pts.length; k += 2) {
      const ax = c.pts[k]
      const az = c.pts[k + 1]
      const ex = c.pts[k + 2] - ax
      const ez = c.pts[k + 3] - az
      const len = Math.hypot(ex, ez) || 1
      const u = clamp(((x - ax) * ex + (z - az) * ez) / (len * len), 0, 1)
      const d = Math.hypot(x - ax - ex * u, z - az - ez * u)
      if (d < best) {
        best = d
        at = run2 + u * len
        half = c.halfs[k / 2] + (c.halfs[k / 2 + 1] - c.halfs[k / 2]) * u
      }
      run2 += len
    }
    CD.r = best
    CD.along = at
    CD.half = half
  }
  if (def.river && def.river.points.length > 1) {
    const pts: number[] = []
    for (const p of def.river.points) pts.push(p[0], p[1])
    channels.push({ pts, halfs: def.river.points.map(() => def.river!.width / 2), wet: hasWater, floor: null, depth: 5, seed: 3, drawn: true })
  }
  // A bridge or a jump's gap with no river drawn under it gets a gorge of its own, square to the
  // road. Two crossings that face each other share one: the same river under both bridges.
  {
    interface Crossing {
      a: number
      len: number
      cx: number
      cz: number
      lx: number
      lz: number
      half: number
      wet: boolean
      floor: number
      used: boolean
    }
    const crossings: Crossing[] = []
    const start = flags.findIndex((f) => !(f & (BRIDGE | GAP)))
    for (let k = 0; start >= 0 && k < n; k++) {
      const a = (start + k) % n
      if (!(flags[a] & (BRIDGE | GAP)) || flags[wrap(a - 1)] & (BRIDGE | GAP)) continue
      let len = 0
      let low = Infinity
      while (len < n && flags[(a + len) % n] & (BRIDGE | GAP)) {
        low = Math.min(low, py[(a + len) % n])
        len++
      }
      const bridge = !!(flags[a] & BRIDGE)
      course.at(a + len / 2, 0, out)
      const span = len * step
      const wet = hasWater && low > waterY + 0.8
      const inset = bridge ? (wet ? clamp((low - waterY) * 1.2, 3, span * 0.22) : Math.min(4, span * 0.2)) : 0.3
      const half = Math.max(2, span / 2 - inset)
      // Leave it to a river or a pond that already runs under here.
      let served = false
      for (const c of channels) {
        channelDist(c, out.x, out.z)
        if (CD.r < CD.half + half) served = true
      }
      for (const p of ponds) if (Math.hypot(p[0] - out.x, p[1] - out.z) < p[2] + half) served = true
      if (!served) crossings.push({ a, len, cx: out.x, cz: out.z, lx: Math.cos(out.yaw), lz: -Math.sin(out.yaw), half, wet, floor: low - (bridge ? 12 : 15), used: false })
    }
    /** True where the land must stay: some stretch of road other than these crossings' own approaches is too near. */
    const blocked = (x: number, z: number, room: number, own: Crossing[]): boolean => {
      for (let j = 0; j < n; j += 2) {
        if (flags[j] & (BRIDGE | GAP)) continue
        if (Math.hypot(px[j] - x, pz[j] - z) >= room + hw[j] + outer + 8) continue
        let mine = false
        for (const c of own) {
          const ahead = (j - c.a + n) % n
          if (ahead < c.len + 60 || ahead > n - 60) mine = true
        }
        if (!mine) return true
      }
      return false
    }
    /** How far off its straight line a gorge has wandered `m` metres from a crossing: none close by, more with distance, as a creek's bed does. */
    const sway = (seed: number, m: number, most: number): number => (noise2(m / 150 + seed, seed * 1.7 + 0.3) - 0.5) * 2 * most * smoothstep(36, 250, m)
    /**
     * The way a gorge runs on from a crossing, to one side: points (x, z pairs) from the crossing
     * outward, until other road is in its way or the land ends.
     */
    const leg = (c: Crossing, sign: number): number[] => {
      const pts: number[] = []
      const seed = c.a * 0.37 + sign * 5.3
      let okX = c.cx
      let okZ = c.cz
      let pushed = true
      for (let m = 8; m < FAR + 200; m += 8) {
        const off = sway(seed, m, 52)
        const x = c.cx + c.lx * sign * m - c.lz * off
        const z = c.cz + c.lz * sign * m + c.lx * off
        if (blocked(x, z, c.half, [c])) break
        okX = x
        okZ = z
        pushed = m % 32 === 0
        if (pushed) pts.push(x, z)
      }
      if (!pushed) pts.push(okX, okZ)
      return pts
    }
    /** The same points the other way round: toward the crossing. */
    const inward = (pts: number[]): number[] => {
      const back: number[] = []
      for (let k = pts.length - 2; k >= 0; k -= 2) back.push(pts[k], pts[k + 1])
      return back
    }
    for (const c1 of crossings) {
      if (c1.used) continue
      let mate: Crossing | null = null
      let s1 = 1
      let s2 = 1
      for (const c2 of crossings) {
        if (c2 === c1 || c2.used || c2.wet !== c1.wet) continue
        const d = Math.hypot(c2.cx - c1.cx, c2.cz - c1.cz)
        if (d < 20 || d > 600) continue
        const ux = (c2.cx - c1.cx) / d
        const uz = (c2.cz - c1.cz) / d
        const d1 = ux * c1.lx + uz * c1.lz
        const d2 = ux * c2.lx + uz * c2.lz
        if (Math.abs(d1) < 0.72 || Math.abs(d2) < 0.72) continue
        let clear = true
        for (let m = 8; m < d && clear; m += 8) if (blocked(c1.cx + ux * m, c1.cz + uz * m, Math.max(c1.half, c2.half), [c1, c2])) clear = false
        if (!clear) continue
        mate = c2
        s1 = d1 > 0 ? 1 : -1
        s2 = d2 > 0 ? 1 : -1
        break
      }
      c1.used = true
      const floor = c1.wet ? null : c1.floor
      if (mate) {
        mate.used = true
        const before = inward(leg(c1, -s1))
        const after = leg(mate, s2)
        // Between the two it bows a little, where no road is in the way of that.
        const between: number[] = []
        const d = Math.hypot(mate.cx - c1.cx, mate.cz - c1.cz)
        const ux = (mate.cx - c1.cx) / d
        const uz = (mate.cz - c1.cz) / d
        const room = Math.max(c1.half, mate.half)
        for (let m = 32; m < d - 24; m += 32) {
          const off = sway(c1.a * 0.37 + 2.9, Math.min(m, d - m) * 2, 26)
          let x = c1.cx + ux * m - uz * off
          let z = c1.cz + uz * m + ux * off
          if (blocked(x, z, room, [c1, mate])) {
            x = c1.cx + ux * m
            z = c1.cz + uz * m
          }
          between.push(x, z)
        }
        const pts = [...before, c1.cx, c1.cz, ...between, mate.cx, mate.cz, ...after]
        const halfs: number[] = []
        for (let k = 0; k < pts.length / 2; k++) halfs.push(k <= before.length / 2 ? c1.half : k >= (before.length + between.length) / 2 + 1 ? mate.half : lerp(c1.half, mate.half, (k - before.length / 2) / (between.length / 2 + 1)))
        channels.push({ pts, halfs, wet: c1.wet, floor: floor === null ? null : Math.min(floor, mate.floor), depth: 0, seed: c1.a * 0.37 + 1, drawn: false })
      } else {
        const pts = [...inward(leg(c1, -1)), c1.cx, c1.cz, ...leg(c1, 1)]
        // (Hemmed in on both sides: a pit under the crossing and no more.)
        if (pts.length < 4) pts.push(c1.cx, c1.cz)
        channels.push({ pts, halfs: pts.filter((_, k) => k % 2 === 0).map(() => c1.half), wet: c1.wet, floor, depth: 0, seed: c1.a * 0.37 + 1, drawn: false })
      }
    }
  }

  /** For each channel, the box outside which it shapes nothing: [minX, minZ, maxX, maxZ]. */
  const reachBox = channels.map((c) => {
    const pad = Math.max(...c.halfs) * 1.14 + 71
    const b = [Infinity, Infinity, -Infinity, -Infinity]
    for (let k = 0; k < c.pts.length; k += 2) {
      b[0] = Math.min(b[0], c.pts[k] - pad)
      b[1] = Math.min(b[1], c.pts[k + 1] - pad)
      b[2] = Math.max(b[2], c.pts[k] + pad)
      b[3] = Math.max(b[3], c.pts[k + 1] + pad)
    }
    return b
  })

  const LAND = { cut: 0 }
  /** The land's own surface: under the road and its run-off it lies just beneath them. */
  const landH = (x: number, z: number): number => {
    query(x, z)
    const i0 = Q.i
    const i1 = (i0 + 1) % n
    const t = Q.t
    const side = Q.lat >= 0 ? 1 : -1
    const sx = sideIx(side)
    const f = flags[i0]
    const dEdge = Q.dist - Q.hw
    const farOut = Math.max(0, course.minX - x, x - course.maxX, course.minZ - z, z - course.maxZ)
    // Bigger hills far out, then down again to almost level by the land's edge: out there it is
    // all haze (see rimHaze), and a hill of plain haze standing up in front of the painted horizon
    // would show as a pale shape cut out of it.
    const amp = theme.hills * (1 + 1.6 * smoothstep(200, 620, farOut)) * (1 - 0.88 * smoothstep(FAR * 0.5, FAR * 0.88, farOut))
    const S = theme.hillScale
    const hills = (noise2(x / S + 7, z / S + 3) * 0.7 + noise2(x / (S * 0.35), z / (S * 0.35)) * 0.3) * amp * 2 - amp * 0.4
    const bumps = (noise2(x / 23 + 1.7, z / 23 + 9.1) - 0.5) * 1.8 + (noise2(x / 8.5 + 4, z / 8.5) - 0.5) * 0.5
    const near = lerp(Q.y, Q.sharp, smoothstep(outer, outer + 6, dEdge))
    let h = lerp(near, Q.reg + hills * smoothstep(outer + 4, outer + 90, dEdge), smoothstep(outer + 1, outer + 30, dEdge))
    h += bumps * smoothstep(outer + 1, outer + 16, dEdge)
    const under = 1 - smoothstep(outer - 1, outer + 3, dEdge)
    h -= (0.8 + Math.max(endDeep[sx][i0], endDeep[sx][i1])) * under
    const cave =caveAmt[i0] + (caveAmt[i1] - caveAmt[i0]) * t
    if (cave > 0) h += cave * (7 + 5 * noise2(x / 31, z / 31)) * smoothstep(outer + 1, outer + 13, dEdge) * (1 - smoothstep(outer + 60, outer + 150, dEdge))
    if (hasWater && h < waterY + 0.6) h = waterY + 0.6
    LAND.cut = 0

    const dropHere = !!(f & dropBit(side)) && !(f & ROOF)
    const drop = lerp(dropAmt[sx][i0] + (dropAmt[sx][i1] - dropAmt[sx][i0]) * t, Q.drop, smoothstep(4, 14, dEdge))
    if (drop > 0) {
      // A cliff: straight down from the road's edge, the far side climbing back a long way off.
      const floor = hasWater ? Math.min(waterY - DEPTH, Q.y - 6) : Math.min(Q.y - 17, Q.reg - 5)
      // The land is already down a few metres in under the road's edge: its coarse triangles
      // then never stand out in front of the cliff's own face.
      const from = dropHere ? -6 : outer + 1
      const cut = smoothstep(from, from + 3, dEdge) * drop
      h = lerp(h, lerp(floor + bumps * 0.6, h, smoothstep(50, 170, dEdge)), cut)
      LAND.cut = Math.max(LAND.cut, cut * (1 - smoothstep(20, 80, dEdge)))
    }
    // Land that carries a road and its run-off is never cut away from under them.
    // (Its last few metres before a crossing give way to the gorge's own banks.)
    const ending = Math.max(endRamp[sx][i0], endRamp[sx][i1])
    const protect = f & (BRIDGE | GAP) ? 0 : dropHere ? 1 - smoothstep(0, 2, dEdge) : (1 - smoothstep(outer + 2, outer + 10, dEdge)) * (1 - ending)
    for (let ci = 0; ci < channels.length; ci++) {
      const c = channels[ci]
      const box = reachBox[ci]
      if (x < box[0] || z < box[1] || x > box[2] || z > box[3]) continue
      channelDist(c, x, z)
      const half = CD.half * ((c.drawn ? 0.86 : 1) + 0.28 * noise2(CD.along / 37 + c.seed, c.seed))
      if (CD.r > half + 70) continue
      let hc: number
      if (c.wet) {
        if (CD.r < half) hc = waterY - DEPTH * smoothstep(half, half * 0.35, CD.r)
        else hc = waterY + (h - waterY) * smoothstep(0, clamp((h - waterY) * 1.5, 5, 45), CD.r - half)
      } else {
        const floor = c.floor ?? h - c.depth
        const k = smoothstep(half - 0.2, half + 6, CD.r)
        hc = floor + (h - floor) * k + (1 - k) * bumps * 0.5
        LAND.cut = Math.max(LAND.cut, (1 - k) * (1 - protect))
      }
      if (hc < h) h = lerp(hc, h, protect)
    }
    for (const p of ponds) {
      const r = Math.hypot(x - p[0], z - p[1])
      if (r > p[2] + 50 || !hasWater) continue
      const hc = r < p[2] ? waterY - DEPTH * 0.8 * smoothstep(p[2], p[2] * 0.3, r) : waterY + (h - waterY) * smoothstep(0, clamp((h - waterY) * 1.5, 4, 30), r - p[2])
      if (hc < h) h = lerp(hc, h, protect)
    }
    return h
  }

  // Where the ground stops along the way and the land falls well away beyond (a canyon, not a
  // river's gentle bank), dig the last few metres under the run-off down as far.
  for (const side of [1, -1]) {
    const sx = sideIx(side)
    for (let k = 0; k < n; k++) {
      const before = isVoid(wrap(k - 1), side)
      if (before === isVoid(k, side)) continue
      const into = before ? -1 : 1
      let fall = 0
      for (const l of [hw[k] * 0.5, hw[k] + 6, hw[k] + outer - 2]) {
        course.at(k + into * 2.2, side * l, out)
        const road = out.y
        fall = Math.max(fall, road - landH(out.x, out.z))
      }
      if (fall < 3) continue
      for (let j = 0; j <= 9; j++) {
        const i = wrap(before ? k + j : k - 1 - j)
        if (isVoid(i, side)) break
        endDeep[sx][i] = Math.max(endDeep[sx][i], (fall + 2) * Math.min(1, smoothstep(9, 0, j) * 2.2))
      }
    }
  }

  const cGround = rgb(theme.ground)
  const cGround2 = rgb(theme.ground2)
  const cShoulder = rgb(theme.shoulder)
  const cRock = rockTone(theme)
  const cSand = snow ? rgb('#cfd8e2') : mix(cShoulder, rgb('#dccb9c'), 0.55)
  /** The ground's two tones, mottled the same way under the run-off and across the open land. */
  const groundTone = (x: number, z: number): RGB => {
    const t = noise2(x * 0.03, z * 0.03) * 0.7 + noise2(x * 0.11 + 5, z * 0.11) * 0.3
    return mul(mix(cGround, cGround2, t), 0.9 + 0.2 * noise2(x * 0.008 + 3, z * 0.008 + 8))
  }

  // ---------------------------------------------------------------- materials shared below

  // The land's far edge is all haze, wherever the camera stands. The scene's own fog goes by depth
  // into the picture, so toward the sides of a wide view, and from a height, it has not finished
  // by the land's rim: the rim then stood out as a line against the haze under the painted horizon.
  const uRimBox = { value: new Vector4(course.minX, course.minZ, course.maxX, course.maxZ) }
  const uRimFade = { value: new Vector2(FAR * 0.42, FAR - 70) }
  const rimHaze = (shader: Parameters<Material['onBeforeCompile']>[0]): void => {
    shader.uniforms.uRimBox = uRimBox
    shader.uniforms.uRimFade = uRimFade
    shader.vertexShader = `uniform vec4 uRimBox;\nuniform vec2 uRimFade;\nvarying float vRim;\n${shader.vertexShader}`.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
        // Metres outside the course's own box (these meshes are built in the world's own space).
        vRim = smoothstep( uRimFade.x, uRimFade.y, max( max( uRimBox.x - position.x, position.x - uRimBox.z ), max( uRimBox.y - position.z, position.z - uRimBox.w ) ) );`,
    )
    shader.fragmentShader = `varying float vRim;\n${shader.fragmentShader}`.replace(
      '#include <fog_fragment>',
      `#include <fog_fragment>
        #ifdef USE_FOG
          gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, vRim );
        #endif`,
    )
  }

  const groundTex = tex(groundTexture(theme, snow))
  const landMat = keep(new MeshLambertMaterial({ map: groundTex, vertexColors: true }))
  // The same tile again, much larger, laid over itself: fields of lighter and darker ground
  // instead of one pattern repeating to the horizon.
  const uMean = { value: new Color((groundTex.userData.mean as string | undefined) ?? '#e6e6e6') }
  landMat.onBeforeCompile = (shader) => {
    shader.uniforms.uMean = uMean
    shader.fragmentShader = `uniform vec3 uMean;\n${shader.fragmentShader}`.replace(
      '#include <map_fragment>',
      `#ifdef USE_MAP
        vec4 sampledDiffuseColor = texture2D( map, vMapUv );
        #ifdef USE_FOG
          // Far off the tile gives way to its own average colour: seen from a height, no pattern
          // repeats to the horizon (the fields of light and dark below still do their work).
          sampledDiffuseColor.rgb = mix( sampledDiffuseColor.rgb, uMean, smoothstep( 60.0, 210.0, vFogDepth ) );
        #endif
        // (Turned, so the big pattern's rows do not line up with the small one's.)
        vec2 turned = vec2( vMapUv.x * 0.8 - vMapUv.y * 0.6, vMapUv.x * 0.6 + vMapUv.y * 0.8 );
        float wide = texture2D( map, turned * 0.117 + vec2( 0.37, 0.11 ), 3.0 ).g;
        float wider = texture2D( map, turned.yx * 0.031 + vec2( 0.13, 0.57 ), 3.5 ).g;
        sampledDiffuseColor.rgb *= clamp( 1.0 + ( wide - 0.86 ) * 1.3 + ( wider - 0.86 ) * 1.1, 0.7, 1.25 );
        diffuseColor *= sampledDiffuseColor;
      #endif`,
    )
    rimHaze(shader)
  }
  const solidMat = keep(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }))
  const rockMat = keep(new MeshLambertMaterial({ map: tex(rockTexture()), vertexColors: true, side: DoubleSide }))
  const props = new Batch()
  const glow = new Batch()
  const partMat = keep(new MeshLambertMaterial({ vertexColors: true, flatShading: true, side: DoubleSide }))
  /** A moving part: shapes around their own origin, a mesh of their own. */
  const part = (build: (b: Batch) => void): Mesh => {
    const b = new Batch()
    build(b)
    return mesh(b.build(), partMat)
  }

  // ---------------------------------------------------------------- the road

  {
    const road = new Strip()
    const vK = along(32)
    run(road, hasRoad, (k) => [P(k, hw[k % n], 0, 0, k * step * vK, WHITE), P(k, -hw[k % n], 0, 1, k * step * vK, WHITE)])
    mesh(road.build(), keep(new MeshLambertMaterial({ map: tex(roadTexture(theme)) })))
  }

  // The loose shoulder: a strip of gravel beside the asphalt, ragged where it meets the grass.
  {
    const gravel = new Strip()
    const vK = along(4)
    for (const side of [1, -1]) {
      const width = (k: number): number => (flags[k % n] & dropBit(side) ? 1.15 : 2.3)
      const on = (i: number): boolean => !(flags[i] & (BRIDGE | GAP | ROOF))
      run(gravel, on, (k) => {
        const e = hw[k % n]
        const v = k * step * vK
        const inner = P(k, side * e, -0.012, 0, v, WHITE)
        const far = P(k, side * (e + width(k)), -0.012, 1, v, WHITE)
        return side > 0 ? [far, inner] : [inner, far]
      })
    }
    if (!gravel.empty) mesh(gravel.build(), keep(new MeshLambertMaterial({ map: tex(gravelTexture(theme, snow)), alphaTest: 0.5 })))
  }

  // Kerbs, where a real circuit has them: all the way round the inside of a bend, and on the
  // outside of a sharp one where the karts run wide.
  {
    const kerb = new Strip()
    const vK = along(3)
    for (const side of [1, -1]) {
      const raw = new Float32Array(n)
      const ok = (i: number): boolean => !(flags[i] & (ROOF | BRIDGE | GAP | wallBit(side) | dropBit(side)))
      for (let i = 0; i < n; i++) {
        const c = curv[i] * side
        raw[i] = (c > 0.013 || c < -0.03) && ok(i) ? 1 : 0
      }
      const amt = new Float32Array(n)
      for (let i = 0; i < n; i++) {
        let sum = 0
        for (let k = -5; k <= 5; k++) {
          let m = 0
          for (let j = -4; j <= 4; j++) m = Math.max(m, raw[wrap(i + k + j)])
          sum += m
        }
        amt[i] = ok(i) && ok(wrap(i - 1)) ? smoothstep(0, 1, sum / 11) : 0
      }
      run(
        kerb,
        (i) => amt[i] > 0.01 || amt[(i + 1) % n] > 0.01,
        (k) => {
          const e = hw[k % n]
          const w = 1.2 * amt[k % n]
          const v = k * step * vK
          const ring = [P(k, side * (e - 0.14), 0.02, 0, v, WHITE), P(k, side * (e + w * 0.45), 0.075 * amt[k % n], 0.5, v, WHITE), P(k, side * (e + w), 0.0, 1, v, WHITE)]
          return side > 0 ? ring.reverse() : ring
        },
      )
    }
    if (!kerb.empty) mesh(kerb.build(), keep(new MeshLambertMaterial({ map: tex(curbTexture(theme)) })))
  }

  // ---------------------------------------------------------------- the run-off and its bank

  {
    const shelf = new Strip()
    const fr = [1, 0.62, 0.34, 0.13, 0]
    const mow = [1, 0.95, 1.04, 0.97, 1]
    for (const side of [1, -1]) {
      const on = (i: number): boolean => !isVoid(i, side) && roofKind[i] !== 2
      run(shelf, on, (k) => {
        const i = k % n
        const inner = hw[i] + (roofKind[i] === 1 ? 1.2 : 1.5)
        const R = Math.max(inner + 0.5, reach(k, side))
        const ring: number[][] = []
        // The bank: from the run-off's edge down (or up) to the land as it lies a few metres on.
        course.at(k, side * (R + BANK), out)
        const hBank = landH(out.x, out.z)
        const steep = smoothstep(1.5, 5, Math.abs(hBank - out.y))
        const tone0 = mix(groundTone(out.x, out.z), cRock, steep * 0.8)
        ring.push([out.x, Math.min(hBank - 0.15, out.y + 6), out.z, out.x / TILE, out.z / TILE, tone0[0], tone0[1], tone0[2]])
        // Bare, worn patches come and go along the verge.
        const worn = smoothstep(0.52, 0.72, noise2(k * step * 0.045 + side * 9, side * 3.3))
        for (let j = 0; j < fr.length; j++) {
          const lat = inner + (R - inner) * fr[j]
          course.at(k, side * lat, out)
          let tone = mul(groundTone(out.x, out.z), mow[j])
          const verge = 1 - smoothstep(0, 0.34, fr[j])
          tone = mix(tone, mix(cShoulder, cGround2, 0.5), verge * (0.2 + 0.6 * worn))
          ring.push([out.x, out.y - 0.04, out.z, out.x / TILE, out.z / TILE, tone[0], tone[1], tone[2]])
        }
        return side > 0 ? ring : ring.reverse()
      })
    }
    if (!shelf.empty) mesh(shelf.build(), landMat)
  }

  // ---------------------------------------------------------------- cliffs, and the ends of the ground

  const rockV = 1 / 9
  {
    const cliff = new Strip()
    const uK = along(9)
    // Beside a drop the road's edge is the top of a cliff.
    for (const side of [1, -1]) {
      const on = (i: number): boolean => !!(flags[i] & dropBit(side)) && !(flags[i] & (BRIDGE | GAP | ROOF))
      run(cliff, on, (k) => {
        const i = k % n
        const e = hw[i]
        course.at(k, side * (e + 7), out)
        const foot = Math.min(landH(out.x, out.z) - 1.5, out.y - 12)
        const j = (a: number): number => hash2(i * 5 + a, a * 17 + (side > 0 ? 1 : 2))
        const u = k * step * uK
        const ring: number[][] = []
        const levels: [number, number, number][] = [
          [e + 0.7, -0.05, 1],
          [e + 1.3 + j(1) * 0.9, -3.2 - j(2) * 2, 0.92],
          [e + 2.0 + j(3) * 1.4, -8 - j(4) * 2.5, 0.8],
          [e + 2.6 + j(5) * 1.2, 0, 0.66],
        ]
        for (let l = 0; l < levels.length; l++) {
          course.at(k, side * levels[l][0], out)
          const y = l === levels.length - 1 ? foot : out.y + levels[l][1]
          const c = mul(cRock, levels[l][2])
          ring.push([out.x, y, out.z, u, y * rockV, c[0], c[1], c[2]])
        }
        return ring
      })
    }
    // Where the ground stops along the way (the start of a bridge, a gap or a cliff) and where it
    // begins again, a wall of rock closes its end.
    for (const side of [1, -1]) {
      for (let k = 0; k < n; k++) {
        const before = isVoid(wrap(k - 1), side)
        if (before === isVoid(k, side)) continue
        const voidSeg = before ? wrap(k - 1) : k
        const into = before ? -1 : 1
        const whole = !!(flags[voidSeg] & (BRIDGE | GAP))
        const a = whole ? 0 : hw[k] + 0.7
        const b = Math.max(a + 1, reach(k, side))
        const parts = Math.max(2, Math.round((b - a) / 4))
        cliff.cut()
        // One station more than the run-off is wide: the wall closes the end of its bank too.
        for (let s = 0; s <= parts + 1; s++) {
          const past = s > parts
          const lat = side * (past ? b + BANK : a + ((b - a) * s) / parts)
          course.at(k + into * 2.2, lat, out)
          const foot = landH(out.x, out.z) - 1.2
          course.at(k, lat, out)
          const top = past ? Math.min(landH(out.x, out.z) - 0.15, out.y + 6) : out.y - (flags[voidSeg] & BRIDGE && Math.abs(lat) < hw[k] + 1.1 ? 1.45 : 0.04)
          const y1 = Math.min(top - 0.3, foot)
          const jag = (hash2(k * 3 + s, side + 7) - 0.5) * 0.8
          const dark = mul(cRock, 0.7)
          // A broken face, not a sawn one: a ledge juts from it part of the way down.
          const yMid = lerp(top, y1, 0.3 + hash2(k * 5 + s, side + 11) * 0.35)
          const ledge = past ? 0.4 : 0.35 + hash2(k * 7 + s, side + 13) * 1.25
          const mid = mul(cRock, 0.78 + hash2(k + s * 3, side + 17) * 0.2)
          cliff.ring([
            [out.x, top, out.z, lat / 9, top * rockV, cRock[0], cRock[1], cRock[2]],
            [out.x + tx[k] * into * ledge, yMid, out.z + tz[k] * into * ledge, lat / 9, yMid * rockV, mid[0], mid[1], mid[2]],
            [out.x + tx[k] * into * (0.9 + jag), y1, out.z + tz[k] * into * (0.9 + jag), lat / 9, y1 * rockV, dark[0], dark[1], dark[2]],
          ])
        }
      }
    }
    if (!cliff.empty) mesh(cliff.build(), rockMat)
  }

  // ---------------------------------------------------------------- the land around

  const axis = (lo: number, hi: number): Float32Array => {
    const count = Math.max(2, Math.ceil((hi - lo) / CELL))
    const cell = (hi - lo) / count
    const outs: number[] = []
    let w = cell
    let d = 0
    while (d < FAR) {
      w *= 1.2
      d += w
      outs.push(d)
    }
    const list: number[] = []
    for (let k = outs.length - 1; k >= 0; k--) list.push(lo - outs[k])
    for (let k = 0; k <= count; k++) list.push(lo + k * cell)
    for (const o of outs) list.push(hi + o)
    return Float32Array.from(list)
  }
  const xs = axis(course.minX, course.maxX)
  const zs = axis(course.minZ, course.maxZ)
  const cols = xs.length - 1
  const rows = zs.length - 1
  const gridH = new Float32Array((cols + 1) * (rows + 1))
  {
    const count = (cols + 1) * (rows + 1)
    const tpos = new Float32Array(count * 3)
    const tcol = new Float32Array(count * 3)
    const tuv = new Float32Array(count * 2)
    const cutAt = new Float32Array(count)
    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c <= cols; c++) {
        const o = r * (cols + 1) + c
        const h = landH(xs[c], zs[r])
        gridH[o] = h
        cutAt[o] = LAND.cut
        tpos[o * 3] = xs[c]
        tpos[o * 3 + 1] = h
        tpos[o * 3 + 2] = zs[r]
        tuv[o * 2] = xs[c] / TILE
        tuv[o * 2 + 1] = zs[r] / TILE
      }
    }
    const fogC = rgb(theme.fog)
    const cBed = mix(cSand, rgb('#243c33'), 0.6)
    const cFloor = mix(cShoulder, cSand, 0.5)
    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c <= cols; c++) {
        const o = r * (cols + 1) + c
        const x = xs[c]
        const z = zs[r]
        const h = gridH[o]
        const c0 = Math.max(0, c - 1)
        const c1 = Math.min(cols, c + 1)
        const r0 = Math.max(0, r - 1)
        const r1 = Math.min(rows, r + 1)
        const sx = (gridH[r * (cols + 1) + c1] - gridH[r * (cols + 1) + c0]) / (xs[c1] - xs[c0])
        const sz = (gridH[r1 * (cols + 1) + c] - gridH[r0 * (cols + 1) + c]) / (zs[r1] - zs[r0])
        const slope = Math.hypot(sx, sz)
        let tone = groundTone(x, z)
        // The floor of a dry wash or a canyon is sand and gravel; its walls, and any steep face, are rock.
        tone = mix(tone, cFloor, cutAt[o] * 0.85)
        const strata = 0.82 + 0.3 * noise2(h * 0.45 + 2, (x + z) * 0.01)
        tone = mix(tone, mul(cRock, strata), smoothstep(0.5, 1.05, slope))
        if (hasWater && h < waterY + 2) {
          tone = mix(tone, cSand, 1 - smoothstep(0.25, 1.9, h - waterY))
          tone = mix(tone, cBed, smoothstep(0, 1.6, waterY - h))
        }
        const far = Math.max(0, course.minX - x, x - course.maxX, course.minZ - z, z - course.maxZ)
        tone = mix(tone, fogC, smoothstep(260, FAR - 60, far) * 0.6)
        tcol[o * 3] = tone[0]
        tcol[o * 3 + 1] = tone[1]
        tcol[o * 3 + 2] = tone[2]
      }
    }
    const tidx = new Uint32Array(cols * rows * 6)
    let ti = 0
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const a = r * (cols + 1) + c
        const b = a + 1
        const d = a + cols + 1
        const e = d + 1
        tidx[ti++] = a
        tidx[ti++] = d
        tidx[ti++] = b
        tidx[ti++] = b
        tidx[ti++] = d
        tidx[ti++] = e
      }
    }
    const terrain = new BufferGeometry()
    terrain.setAttribute('position', new BufferAttribute(tpos, 3))
    terrain.setAttribute('color', new BufferAttribute(tcol, 3))
    terrain.setAttribute('uv', new BufferAttribute(tuv, 2))
    terrain.setIndex(new BufferAttribute(tidx, 1))
    terrain.computeVertexNormals()
    mesh(terrain, landMat)
  }

  /** The land's surface as built (the same triangles the eye sees), anywhere on the map. */
  const gridAt = (x: number, z: number): number => {
    const find = (a: Float32Array, v: number): number => {
      let lo = 0
      let hi = a.length - 2
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1
        if (a[mid] <= v) lo = mid
        else hi = mid - 1
      }
      return lo
    }
    const c = find(xs, x)
    const r = find(zs, z)
    const fx = clamp((x - xs[c]) / (xs[c + 1] - xs[c]), 0, 1)
    const fz = clamp((z - zs[r]) / (zs[r + 1] - zs[r]), 0, 1)
    const a = gridH[r * (cols + 1) + c]
    const b = gridH[r * (cols + 1) + c + 1]
    const d = gridH[(r + 1) * (cols + 1) + c]
    const e = gridH[(r + 1) * (cols + 1) + c + 1]
    return fx + fz <= 1 ? a + (b - a) * fx + (d - a) * fz : e + (d - e) * (1 - fx) + (b - e) * (1 - fz)
  }
  const heightAt = (x: number, z: number): number => {
    query(x, z)
    const side = Q.lat >= 0 ? 1 : -1
    if (!isVoid(Q.i, side) && roofKind[Q.i] !== 2) {
      // On the run-off the ground is the road's own height, exactly; on its bank, the bank's.
      const R = reach(Q.i, side)
      const off = Math.abs(Q.lat)
      if (off <= R) return Q.y
      if (off < R + BANK) {
        const y = Q.y
        const t = (off - R) / BANK
        const k = (R + BANK) / off
        return lerp(y, Math.min(landH(Q.cx + (x - Q.cx) * k, Q.cz + (z - Q.cz) * k) - 0.15, y + 6), t)
      }
    }
    const h = gridAt(x, z)
    return hasWater ? Math.max(h, waterY - 0.25) : h
  }

  // ---------------------------------------------------------------- water

  if (hasWater) {
    // Only where the land dips under it, on the land's own triangles: the depth at every point
    // of the surface is then exact, and the shore's foam follows the bank.
    const index = new Int32Array((cols + 1) * (rows + 1)).fill(-1)
    const wpos: number[] = []
    const wcol: number[] = []
    const wuv: number[] = []
    const widx: number[] = []
    const vert = (o: number, c: number, r: number): number => {
      if (index[o] >= 0) return index[o]
      index[o] = wpos.length / 3
      wpos.push(xs[c], waterY, zs[r])
      wcol.push(clamp((waterY - gridH[o]) / DEPTH, -1, 1) * 0.5 + 0.5, 0, 0)
      wuv.push(xs[c] / 11, zs[r] / 11)
      return index[o]
    }
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const a = r * (cols + 1) + c
        const b = a + 1
        const d = a + cols + 1
        const e = d + 1
        if (Math.min(gridH[a], gridH[b], gridH[d], gridH[e]) > waterY) continue
        const va = vert(a, c, r)
        const vb = vert(b, c + 1, r)
        const vd = vert(d, c, r + 1)
        const ve = vert(e, c + 1, r + 1)
        widx.push(va, vd, vb, vb, vd, ve)
      }
    }
    if (widx.length) {
      const g = new BufferGeometry()
      g.setAttribute('position', new BufferAttribute(new Float32Array(wpos), 3))
      g.setAttribute('color', new BufferAttribute(new Float32Array(wcol), 3))
      g.setAttribute('uv', new BufferAttribute(new Float32Array(wuv), 2))
      g.setIndex(new BufferAttribute(new Uint32Array(widx), 1))
      g.computeVertexNormals()
      const uTime = { value: 0 }
      const base = theme.water ?? '#3a86b4'
      const uShallow = { value: new Color(base).lerp(new Color('#a6ecdf'), 0.5) }
      const uDeep = { value: new Color(base).lerp(new Color('#0b2c5c'), 0.5) }
      const mat = keep(new MeshLambertMaterial({ map: tex(waterTexture()), vertexColors: true, transparent: true, depthWrite: false }))
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = uTime
        shader.uniforms.uShallow = uShallow
        shader.uniforms.uDeep = uDeep
        shader.fragmentShader = `uniform float uTime;\nuniform vec3 uShallow;\nuniform vec3 uDeep;\n${shader.fragmentShader}`
          .replace('#include <color_fragment>', '')
          .replace(
            '#include <map_fragment>',
            `// vColor.r carries the depth: 0.5 at the shore, 1 where it is deepest.
            float depth = ( vColor.r - 0.5 ) * 2.0;
            float n1 = texture2D( map, vMapUv + vec2( uTime * 0.021, uTime * 0.013 ) ).r;
            float n2 = texture2D( map, vMapUv * 1.7 - vec2( uTime * 0.017, -uTime * 0.023 ) ).r;
            float clump = texture2D( map, vMapUv * 2.3 + vec2( 0.0, uTime * 0.03 ) ).g;
            vec3 wc = mix( uShallow, uDeep, smoothstep( 0.0, 0.85, depth ) );
            wc *= 0.94 + 0.12 * ( n1 + n2 );
            // Thin bright lines where the two moving patterns agree: light on the ripples.
            wc += vec3( 0.20, 0.24, 0.22 ) * ( 1.0 - smoothstep( 0.0, 0.028, abs( n1 - n2 ) ) ) * smoothstep( 0.25, 0.5, clump + n1 );
            float edge = 1.0 - smoothstep( 0.0, 0.11 + 0.10 * clump, depth );
            float lap = smoothstep( 0.55, 1.0, sin( depth * 26.0 - uTime * 1.3 ) ) * ( 1.0 - smoothstep( 0.08, 0.42, depth ) ) * ( 0.35 + 0.65 * clump );
            float foam = clamp( edge + lap * 0.6, 0.0, 1.0 );
            diffuseColor.rgb = mix( wc, vec3( 1.0 ), foam );
            diffuseColor.a = max( mix( 0.5, 0.93, smoothstep( 0.0, 0.5, depth ) ), foam ) * step( -0.04, depth );`,
          )
        rimHaze(shader)
      }
      const m = mesh(g, mat)
      m.renderOrder = 1
      animated.push({
        update: (time) => {
          uTime.value = time
        },
      })
    }
  }

  // ---------------------------------------------------------------- barriers

  {
    const wall = new Strip()
    const uK = along(8)
    for (const side of [1, -1]) {
      const on = (i: number): boolean => !!(flags[i] & wallBit(side)) && !(flags[i] & (ROOF | BRIDGE | GAP))
      // The top row of the sheet faces the road on the left wall; from behind, a wall is seen the other way round.
      const rowIn = side > 0 ? 0.5 : 0
      const rowOut = side > 0 ? 0 : 0.5
      const uIn = side > 0 ? 1 : -1
      run(
        wall,
        on,
        (k) => {
          const e = hw[k % n]
          const u = k * step * uK
          const a = side * (e + 0.5)
          const b = side * (e + 0.98)
          return [
            P(k, a, -0.05, u * uIn, rowIn + 0.01, WHITE),
            P(k, a, 1.0, u * uIn, rowIn + 0.49, WHITE),
            P(k, a, 1.0, u * uIn, rowIn + 0.485, WHITE),
            P(k, b, 1.0, u * uIn, rowIn + 0.47, WHITE),
            P(k, b, 1.0, -u * uIn, rowOut + 0.49, WHITE),
            P(k, b, -1.2, -u * uIn, rowOut + 0.01, WHITE),
          ]
        },
        true,
      )
    }
    if (!wall.empty) mesh(wall.build(), keep(new MeshLambertMaterial({ map: tex(barrierTexture(theme)), side: DoubleSide })))
  }

  // ---------------------------------------------------------------- bridges

  {
    const deck = new Strip()
    const cWalk = rgb('#bdb8ad')
    const cKerb = rgb('#8f8b84')
    const cGirder = mix(rgb(theme.curbA), rgb('#5c6570'), 0.7)
    const cUnder = rgb('#4c535c')
    const cRail = rgb('#e3e6ea')
    const on = (i: number): boolean => !!(flags[i] & BRIDGE) && !(flags[i] & GAP)
    run(
      deck,
      on,
      (k) => {
        const e = hw[k % n]
        const o = e + 1.1
        const ring: number[][] = []
        for (const s of [1, -1]) {
          ring.push(P(k, s * o, 0.14, 0, 0, cWalk), P(k, s * (e - 0.05), 0.14, 0, 0, cWalk))
          ring.push(P(k, s * (e - 0.05), 0.14, 0, 0, cKerb), P(k, s * (e - 0.05), -0.02, 0, 0, cKerb))
          ring.push(P(k, s * o, 0.6, 0, 0, cGirder), P(k, s * o, -1.5, 0, 0, mul(cGirder, 0.75)))
          ring.push(P(k, s * (o - 0.3), 0.14, 0, 0, cKerb), P(k, s * (o - 0.3), 0.6, 0, 0, cKerb))
          ring.push(P(k, s * (o - 0.3), 0.6, 0, 0, cWalk), P(k, s * o, 0.6, 0, 0, cWalk))
          ring.push(P(k, s * (o - 0.15), 0.86, 0, 0, cRail), P(k, s * (o - 0.15), 0.96, 0, 0, cRail))
          ring.push(P(k, s * (o - 0.15), 1.18, 0, 0, cRail), P(k, s * (o - 0.15), 1.28, 0, 0, cRail))
        }
        ring.push(P(k, o, -1.5, 0, 0, cUnder), P(k, -o, -1.5, 0, 0, cUnder))
        return ring
      },
      true,
    )
    if (!deck.empty) mesh(deck.build(), solidMat)
    // Rail posts, and what holds each bridge up.
    for (let a = 0; a < n; a++) {
      if (!on(a) || on(wrap(a - 1))) continue
      let len = 0
      while (len < n && on((a + len) % n)) len++
      for (let k = 0; k <= len; k += 2) {
        course.at(a + k, 0, out)
        props.at(out.x, out.y, out.z, out.yaw)
        const o = hw[(a + k) % n] + 0.95
        props.box(0.13, 0.72, 0.13, o, 0.94, 0, '#cfd3d8')
        props.box(0.13, 0.72, 0.13, -o, 0.94, 0, '#cfd3d8')
        props.reset()
      }
      const span = len * step
      const piers = Math.max(1, Math.round(span / 22))
      for (let p = 1; p <= piers; p++) {
        const k = a + (len * p) / (piers + 1)
        course.at(k, 0, out)
        const foot = landH(out.x, out.z) - 1
        const top = out.y - 1.5
        if (top - foot < 1.5) continue
        const w = hw[Math.round(k) % n]
        props.at(out.x, 0, out.z, out.yaw)
        props.box(w * 2 + 1.6, 0.9, 2.2, 0, top - 0.45, 0, '#a7a39a')
        for (const s of [1, -1]) props.box(1.5, top - 0.9 - foot, 1.7, s * (w - 1.2), (top - 0.9 + foot) / 2, 0, '#9a968e')
        if (hasWater && foot < waterY) props.box(w * 2 + 2.6, 1.2, 3.4, 0, waterY + 0.1, 0, '#8a867f')
        props.reset()
      }
      // A long bridge hangs from two towers.
      if (span > 50) {
        const tA = a + Math.round(len * 0.22)
        const tB = a + Math.round(len * 0.78)
        const TOP = 16.5
        for (const ti of [tA, tB]) {
          course.at(ti, 0, out)
          const w = hw[ti % n] + 2.0
          const foot = Math.min(landH(out.x, out.z) - 1, out.y - 3)
          props.at(out.x, 0, out.z, out.yaw)
          for (const s of [1, -1]) {
            props.box(2.2, out.y - foot, 2.8, s * w, (out.y + foot) / 2, 0, '#b89f7a')
            props.box(1.9, TOP * 0.55, 2.4, s * w, out.y + TOP * 0.275, 0, '#cdb690')
            props.box(1.6, TOP * 0.45, 2.0, s * w, out.y + TOP * 0.775, 0, '#d2bc97')
            props.box(2.3, 0.7, 2.8, s * w, out.y + TOP * 0.55, 0, '#a98d66')
            props.box(2.2, 0.8, 2.6, s * w, out.y + TOP + 0.4, 0, '#a98d66')
            props.cone(1.3, 1.6, s * w, out.y + TOP + 1.6, 0, '#8c3b2e', 4, 0, Math.PI / 4)
          }
          props.box(w * 2, 1.3, 1.4, 0, out.y + TOP - 1.6, 0, '#cdb690')
          props.box(w * 2, 0.9, 1.2, 0, out.y + TOP * 0.55, 0, '#cdb690')
          props.reset()
        }
        const pa = { x: 0, y: 0, z: 0, yaw: 0 }
        const pb = { x: 0, y: 0, z: 0, yaw: 0 }
        const cable = (ia: number, ya: number, ib: number, yb: number, sag: number, steps: number): void => {
          for (let c = 0; c < steps; c++) {
            const u0 = c / steps
            const u1 = (c + 1) / steps
            for (const s of [1, -1]) {
              const w = hw[wrap(Math.round(ia))] + 2.0
              course.at(ia + (ib - ia) * u0, s * w, pa)
              course.at(ia + (ib - ia) * u1, s * w, pb)
              const y0 = pa.y + ya + (yb - ya) * u0 - Math.sin(u0 * Math.PI) * sag
              const y1 = pb.y + ya + (yb - ya) * u1 - Math.sin(u1 * Math.PI) * sag
              const flat = Math.hypot(pb.x - pa.x, pb.z - pa.z)
              props.box(0.3, 0.3, Math.hypot(flat, y1 - y0) + 0.1, (pa.x + pb.x) / 2, (y0 + y1) / 2, (pa.z + pb.z) / 2, '#4a3d30', Math.atan2(pb.x - pa.x, pb.z - pa.z), -Math.atan2(y1 - y0, flat))
              // A hanger from the cable down to the deck's edge.
              if (c > 0 && y0 - pa.y > 1.6) props.box(0.1, y0 - pa.y - 0.5, 0.1, pa.x, (y0 + pa.y + 0.5) / 2, pa.z, '#6b5a48')
            }
          }
        }
        cable(a, 1.2, tA, TOP, 0.6, 6)
        cable(tA, TOP, tB, TOP, TOP - 3.2, 18)
        cable(tB, TOP, a + len, 1.2, 0.6, 6)
      }
    }
  }

  // ---------------------------------------------------------------- ice, mud and oil

  // A sheet laid just over the asphalt: a spill with ragged sides (the texture's) and rounded ends.
  const sheets: [number, 'ice' | 'mud' | 'oil'][] = [
    [1, 'ice'],
    [2, 'mud'],
    [3, 'oil'],
  ]
  for (const [kind, name] of sheets) {
    const s = new Strip()
    const vK = along(6)
    const has = (i: number): boolean => course.patch[wrap(i)] === kind && !(flags[wrap(i)] & GAP)
    for (let k = 0; k <= n; k++) {
      const i = k % n
      if (!has(i)) {
        s.cut()
        continue
      }
      const e = hw[i]
      // How near an end of the spill this is: it narrows to a round nose over its last few metres.
      let room = 3
      for (let d = 1; d <= 3; d++) if (!has(i - d) || !has(i + d)) room = Math.min(room, d - 1)
      // (Only a little: what slows a kart is the whole rectangle, and the picture must not lie about it.)
      const nose = Math.sqrt(0.5 + 0.5 * (room / 3))
      const mid = ((course.patchHi[i] + course.patchLo[i]) / 2) * e
      const half = ((course.patchHi[i] - course.patchLo[i]) / 2) * e * nose + 0.25
      // (It wanders a little as it goes, smoothly: a kink at every ring would show in its ruts and cracks.)
      const wob = (noise2(i * 0.3, kind * 7.1) - 0.5) * 0.8
      const v = k * step * vK
      s.ring([P(k, mid + half + wob, 0.028, 0, v, WHITE), P(k, mid - half + wob, 0.028, 1, v, WHITE)])
    }
    if (!s.empty) {
      const ice = kind === 1
      const m = mesh(s.build(), keep(new MeshLambertMaterial({ map: tex(patchTexture(name)), transparent: true, depthWrite: false, emissive: ice ? '#6fa8c8' : '#000000', emissiveIntensity: ice ? 0.3 : 0 })))
      m.renderOrder = 2
    }
  }

  // ---------------------------------------------------------------- paint on the road

  const paint = new Quads()
  const pa0 = { x: 0, y: 0, z: 0, yaw: 0 }
  /** A square of the paint sheet laid on the road: centred `k` samples round the lap and `lat` across, `len` by `wid` metres. */
  const decal = (cell: number, k: number, lat: number, len: number, wid: number, lift = 0.022, shade = 1, wid2 = wid): void => {
    const [u0, v0, u1, v1] = paintCell(cell)
    const dk = len / 2 / step
    const corner = (kk: number, l: number): number[] => {
      course.at(kk, l, pa0)
      return [pa0.x, pa0.y + lift, pa0.z]
    }
    paint.quad(corner(k - dk, lat + wid / 2), corner(k - dk, lat - wid / 2), corner(k + dk, lat - wid2 / 2), corner(k + dk, lat + wid2 / 2), u0, v0, u1, v1, shade, shade, shade)
  }
  /** Open road: no roof, bridge or gap here (or none of `need`), and clear of the starting grid's own paint. */
  const plain = (k: number, need = ROOF | BRIDGE | GAP): boolean => {
    const i = wrap(Math.round(k))
    return !(flags[i] & need) && (need === GAP || (i > 5 && i < n - 36 / step))
  }
  const clearOfPads = (k: number, room = 9): boolean => {
    const s = wrap(Math.round(k)) * step
    for (const p of course.pads) {
      const d = Math.abs(p.s - s)
      if (Math.min(d, course.length - d) < room) return false
    }
    for (const r of course.ramps) {
      const d = Math.abs(r.s - s)
      if (Math.min(d, course.length - d) < r.len + room) return false
    }
    return true
  }

  // The starting grid: a numbered box for every place.
  {
    const gs = newGroundSample()
    const corner = (x: number, z: number): number[] => {
      course.sample(x, z, -1, gs)
      return [x, gs.y + 0.022, z]
    }
    course.starts.forEach((s, slot) => {
      if (slot > 7) return
      const fx = Math.sin(s.yaw)
      const fz = Math.cos(s.yaw)
      const lx = Math.cos(s.yaw)
      const lz = -Math.sin(s.yaw)
      const [u0, v0, u1, v1] = paintCell(slot)
      const at = (f: number, l: number): number[] => corner(s.x + fx * f + lx * l, s.z + fz * f + lz * l)
      paint.quad(at(-1.5, 1.55), at(-1.5, -1.55), at(1.9, -1.55), at(1.9, 1.55), u0, v0, u1, v1)
    })
  }
  // Arrows before each bend, the rubber karts leave going into it, and arrows down the long straights.
  {
    let calm = 0
    let straight = 0
    for (let i = 0; i < n; i++) {
      const c = curv[i]
      if (Math.abs(c) > 0.02) {
        if (calm > 14) {
          const dir = c > 0 ? 1 : -1
          const at = i - 15
          if (plain(at) && plain(at - 2) && clearOfPads(at)) decal(dir > 0 ? PAINT.left : PAINT.right, wrap(at), 0, 6.5, 3.2)
          // Two sets of tyre marks, from the outside of the road in toward the apex.
          for (let m = 0; m < 2; m++) {
            const from = i - 9 + m * 5
            const count = 13 + Math.floor(hash2(i, m) * 6)
            const lat0 = -dir * hw[i] * (0.3 - m * 0.22)
            const lat1 = dir * hw[i] * (0.42 + m * 0.14)
            for (let s = 0; s < count; s++) {
              const k = from + s
              if (!plain(k, GAP) || !plain(k + 1, GAP)) continue
              const u0 = s / count
              const u1 = (s + 1) / count
              const [a0, b0, a1, b1] = paintCell(PAINT.skid)
              const w0 = 1.7 * Math.sin(Math.min(1, u0 * 1.6) * Math.PI * 0.5)
              const w1 = 1.7 * Math.sin(Math.min(1, u1 * 1.6) * Math.PI * 0.5) * (s === count - 1 ? 0.5 : 1)
              const la = lerp(lat0, lat1, u0 * u0 * (3 - 2 * u0))
              const lb = lerp(lat0, lat1, u1 * u1 * (3 - 2 * u1))
              const pt = (kk: number, l: number): number[] => {
                course.at(kk, l, pa0)
                return [pa0.x, pa0.y + 0.016, pa0.z]
              }
              paint.quad(pt(k, la + w0 / 2), pt(k, la - w0 / 2), pt(k + 1, lb - w1 / 2), pt(k + 1, lb + w1 / 2), a0, b0, a1, b1)
            }
          }
        }
        calm = 0
        straight = 0
      } else {
        calm++
        if (Math.abs(c) < 0.006) straight++
        else straight = 0
        if (straight > 0 && straight % 46 === 30 && plain(i) && plain(i - 3) && plain(i + 3) && clearOfPads(i)) decal(PAINT.arrow, i, 0, 6.5, 2.6)
      }
    }
    // Drains in the gutter and the odd manhole: what a street has.
    for (let i = 20; i < n - 10; i += 37) {
      if (!plain(i) || !clearOfPads(i, 4)) continue
      const side = hash2(i, 3) < 0.5 ? 1 : -1
      decal(PAINT.drain, i, side * (hw[i] - 1.25), 1.5, 1.0, 0.018)
      if (hash2(i, 9) < 0.4 && plain(i + 12)) decal(PAINT.manhole, i + 12, (hash2(i, 5) - 0.5) * hw[i], 1.3, 1.3, 0.018)
    }
  }

  // ---------------------------------------------------------------- start line and boost strips
  {
    const checker = tex(checkerTexture())
    const s = new Strip()
    const reps = Math.max(2, Math.round(hw[0] / 2)) * 2
    for (let k = 0; k <= 3; k++) s.ring([P(k * 0.75 - 0.4, hw[0], 0.03, 0, k * 0.5, WHITE), P(k * 0.75 - 0.4, -hw[0], 0.03, reps / 8, k * 0.5, WHITE)])
    mesh(s.build(), keep(new MeshBasicMaterial({ map: checker })))
  }
  if (course.pads.length) {
    const bt = tex(boostTexture())
    const bm = keep(new MeshBasicMaterial({ map: bt }))
    const s = new Strip()
    for (const p of course.pads) {
      s.cut()
      const i0 = p.s / step
      for (let k = -3; k <= 3; k++) {
        const i = i0 + (k * p.halfLen) / 3 / step
        // v grows the way the karts go: the chevrons (drawn pointing up the texture) point ahead.
        s.ring([P(i, p.lat + p.halfWid, 0.04, 0, k * 0.5, WHITE), P(i, p.lat - p.halfWid, 0.04, 1, k * 0.5, WHITE)])
      }
      // A lit rail down each side, so a strip shows from far off.
      course.at(i0, p.lat, out)
      glow.at(out.x, out.y, out.z, out.yaw)
      for (const sd of [1, -1]) glow.box(0.16, 0.1, p.halfLen * 2, sd * (p.halfWid + 0.1), 0.06, 0, '#fff2a8')
      glow.reset()
    }
    mesh(s.build(), bm)
    animated.push({
      update: (time) => {
        // A falling offset slides the pattern toward higher v: forward.
        bt.offset.y = 1 - ((time * 2.2) % 1)
      },
    })
  }

  // ---------------------------------------------------------------- jumps

  if (course.ramps.length) {
    const face = new Strip()
    const cheek = new Strip()
    const cYellow = rgb('#ffd21f')
    const cDark = rgb('#1b1e2a')
    for (const r of course.ramps) {
      const count = Math.max(2, (r.idx1 - r.idx0 + n) % n)
      const whole = r.lat1 - r.lat0 > hw[r.idx1] * 1.9
      // Before a gap the rules count a kart as on the wedge a little way off the road's edge too
      // (GAP_RAMP_PAD): the wedge is drawn that wide, and its boards stand clear of it.
      const pad = r.gap > 0 ? GAP_RAMP_PAD : 0
      const latL = r.lat1 + pad
      const latR = r.lat0 - pad
      face.cut()
      cheek.cut()
      for (let k = 0; k <= count; k++) {
        const t = k / count
        const y = 0.03 + r.height * t
        const v = (k * step) / 3
        face.ring([P(r.idx0 + k, latL, y, 0, v, WHITE), P(r.idx0 + k, latR, y, 1, v, WHITE)])
        cheek.ring([P(r.idx0 + k, latL, y, 0, 0, cYellow), P(r.idx0 + k, latL, -0.05, 0, 0, cDark), P(r.idx0 + k, latR, -0.05, 0, 0, cDark), P(r.idx0 + k, latR, y, 0, 0, cYellow)], true)
      }
      // The back of the lip, striped, for anyone looking the wrong way.
      cheek.cut()
      const bands = Math.max(2, Math.round((latL - latR) / 1.6))
      for (let b = 0; b < bands; b++) {
        const l0 = latL + ((latR - latL) * b) / bands
        const l1 = latL + ((latR - latL) * (b + 1)) / bands
        const c = b % 2 ? cYellow : cDark
        cheek.cut()
        cheek.ring([P(r.idx1, l0, r.height + 0.03, 0, 0, c), P(r.idx1, l0, -0.05, 0, 0, c)])
        cheek.ring([P(r.idx1, l1, r.height + 0.03, 0, 0, c), P(r.idx1, l1, -0.05, 0, 0, c)])
      }
      // The lip itself glows, and a pair of arrow boards stands at its ends.
      course.at(r.idx1, (latR + latL) / 2, out)
      glow.at(out.x, out.y, out.z, out.yaw)
      glow.box(latL - latR, 0.14, 0.34, 0, r.height + 0.09, -0.12, '#ffffff')
      glow.reset()
      // (Under a roof there is no room for a board on a pole; on a bridge the pole stands on the sidewalk.)
      const tall = whole && !(flags[r.idx1] & ROOF)
      for (const s of [1, -1]) {
        const lat = (s > 0 ? latL : latR) + s * (tall ? (flags[r.idx1] & BRIDGE ? 0.6 : 1.3) : 0.25)
        course.at(r.idx1, lat, out)
        props.at(out.x, out.y, out.z, out.yaw)
        glow.at(out.x, out.y, out.z, out.yaw)
        if (tall) {
          const H = r.height + 3.6
          for (let seg = 0; seg < 6; seg++) props.box(0.3, H / 6, 0.3, 0, (H / 6) * (seg + 0.5), 0, seg % 2 ? '#f4f1e6' : '#e02b2b')
          props.box(1.9, 1.9, 0.16, 0, H + 0.8, 0, '#1b1e2a')
          for (const row of [0.38, -0.3]) {
            glow.box(0.95, 0.24, 0.06, -0.33, H + 0.8 + row, -0.1, '#ffd21f', 0, 0, 0.72)
            glow.box(0.95, 0.24, 0.06, 0.33, H + 0.8 + row, -0.1, '#ffd21f', 0, 0, -0.72)
          }
        } else {
          props.cone(0.34, 0.9, 0, 0.45, -(r.len - 0.4), '#ff7a1a', 8)
          props.box(0.3, 0.4 + r.height, 0.3, 0, (0.4 + r.height) / 2, 0, '#e02b2b')
        }
        props.reset()
        glow.reset()
      }
      // Paint: the word on the way in, and stripes across the end of the road where there is a gap.
      const lead = wrap(r.idx0 - Math.round(9 / step))
      let onPad = false
      for (const p of course.pads) {
        const d = Math.abs(p.s - lead * step)
        if (Math.min(d, course.length - d) < p.halfLen + 4) onPad = true
      }
      if (!onPad && plain(lead) && plain(r.idx0)) decal(PAINT.jump, lead, (r.lat0 + r.lat1) / 2, 7, Math.min(5.5, r.lat1 - r.lat0 - 1))
      if (r.gap > 0) {
        const edge = (k: number): void => {
          const e = hw[wrap(Math.round(k))]
          const cells = Math.max(2, Math.round(e))
          for (let c = 0; c < cells; c++) decal(PAINT.hazard, k, e - ((c + 0.5) * 2 * e) / cells, 1.1, (2 * e) / cells, 0.02)
        }
        edge(r.idx1 + 1 - 0.55 / step)
        edge(r.land + 0.55 / step)
      }
    }
    mesh(face.build(), keep(new MeshLambertMaterial({ map: tex(rampTexture()), emissive: '#ffffff', emissiveIntensity: 0.12 })))
    mesh(cheek.build(), solidMat)
  }

  if (!paint.empty) {
    const m = mesh(paint.build(), keep(new MeshLambertMaterial({ map: tex(paintTexture()), vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })))
    m.renderOrder = 1
  }

  // ---------------------------------------------------------------- buildings over the road

  const signs = new Quads()
  const logos = new Quads()
  /** An upright panel `w` by `h`, its middle at the tip of (lat, y) on sample k, facing back down the road (or forward, with `flip`). */
  const board = (q: Quads, cell: [number, number, number, number], k: number, lat: number, y: number, w: number, h: number, flip = false, push = 0): void => {
    // (A scratch point of its own: callers go on using theirs after hanging a sign.)
    course.at(k, lat, pa0)
    const s = flip ? -1 : 1
    const lx = Math.cos(pa0.yaw) * s
    const lz = -Math.sin(pa0.yaw) * s
    const cx = pa0.x + Math.sin(pa0.yaw) * push
    const cz = pa0.z + Math.cos(pa0.yaw) * push
    const y0 = pa0.y + y - h / 2
    const y1 = pa0.y + y + h / 2
    q.quad([cx + (lx * w) / 2, y0, cz + (lz * w) / 2], [cx - (lx * w) / 2, y0, cz - (lz * w) / 2], [cx - (lx * w) / 2, y1, cz - (lz * w) / 2], [cx + (lx * w) / 2, y1, cz + (lz * w) / 2], cell[0], cell[1], cell[2], cell[3])
  }
  const FULL: [number, number, number, number] = [0, 0, 1, 1]

  for (const t of def.tunnels ?? []) {
    const i0 = course.indexAt(t.from)
    const i1 = course.indexAt(t.to)
    const count = (i1 - i0 + n) % n
    if (count < 4) continue
    if (t.kind === 'wash') {
      const H = 6.6
      // The shell: tiled and glazed inside, panelled outside, with a blue fascia round the roof.
      const shell = new Strip()
      const lid = new Strip()
      const floor = new Strip()
      const cCeil = rgb('#6b7786')
      const cRoof = rgb('#cdd4dd')
      const ov = (h: number): number => ((h + 1) / 8.5) * 0.5
      for (let k = 0; k <= count; k++) {
        const i = (i0 + k) % n
        const w = hw[i] + 0.55
        const o = w + 0.7
        const u = (k * step) / 4
        shell.ring(
          [
            P(i0 + k, w, 0, u, 0.502, WHITE), P(i0 + k, w, H, u, 0.998, WHITE),
            P(i0 + k, -w, H, -u, 0.998, WHITE), P(i0 + k, -w, 0, -u, 0.502, WHITE),
            P(i0 + k, o, -1, -u, 0.002, WHITE), P(i0 + k, o, H + 0.9, -u, ov(H + 0.9) - 0.002, WHITE),
            P(i0 + k, -o, H + 0.9, u, ov(H + 0.9) - 0.002, WHITE), P(i0 + k, -o, -1, u, 0.002, WHITE),
          ],
          true,
        )
        lid.ring([P(i0 + k, w, H, 0, 0, cCeil), P(i0 + k, -w, H, 0, 0, cCeil), P(i0 + k, o, H + 0.9, 0, 0, cRoof), P(i0 + k, -o, H + 0.9, 0, 0, cRoof)], true)
        floor.ring([P(i0 + k, w, 0.012, 0, (k * step) / 4, WHITE), P(i0 + k, -w, 0.012, 1, (k * step) / 4, WHITE)])
      }
      const wallTex = tex(washWallTexture())
      mesh(shell.build(), keep(new MeshLambertMaterial({ map: wallTex, side: DoubleSide, emissive: '#ffffff', emissiveMap: wallTex, emissiveIntensity: 0.3 })))
      mesh(lid.build(), solidMat)
      mesh(floor.build(), keep(new MeshLambertMaterial({ map: tex(washFloorTexture()), emissive: '#8fa0b5', emissiveIntensity: 0.25 })))

      // The portals: two blue pylons, a header with the sign on it, a row of bulbs under the header.
      for (const end of [0, 1]) {
        const i = end === 0 ? i0 : i1
        course.at(i, 0, out)
        const w = hw[i] + 0.55
        const face = end === 0 ? -1 : 1
        props.at(out.x, out.y, out.z, out.yaw)
        glow.at(out.x, out.y, out.z, out.yaw)
        for (const s of [1, -1]) {
          props.box(1.5, H + 3.4, 1.5, s * (w + 0.55), (H + 3.4) / 2 - 0.2, 0, '#1f6fd6')
          props.box(1.7, 0.5, 1.7, s * (w + 0.55), H + 3.35, 0, '#e02b2b')
          props.box(1.56, 0.5, 1.56, s * (w + 0.55), 1.5, 0, '#f4f6fa')
          props.box(1.7, 0.5, 1.7, s * (w + 0.55), 0.25, 0, '#174f9c')
        }
        props.box(w * 2 + 0.2, 3.1, 1.0, 0, H + 1.55, 0, '#f4f6fa')
        props.box(w * 2 + 0.2, 0.3, 1.1, 0, H + 3.2, 0, '#e02b2b')
        props.box(w * 2 + 0.2, 0.3, 1.1, 0, H + 0.1, 0, '#1f6fd6')
        const bulbs = Math.floor(w * 2 / 0.8)
        for (let b = 0; b < bulbs; b++) glow.box(0.22, 0.22, 0.22, ((b + 0.5) / bulbs - 0.5) * w * 2, H - 0.2, face * 0.52, b % 2 ? '#fff3b0' : '#ffffff')
        // A lamp on the pylon: green, the wash is open.
        props.box(0.5, 1.2, 0.3, -(w + 0.55), 3.2, face * 0.85, '#20232b')
        glow.box(0.3, 0.3, 0.1, -(w + 0.55), 2.9, face * 1.02, '#39e07a')
        props.box(0.28, 0.28, 0.1, -(w + 0.55), 3.5, face * 1.02, '#4a1414')
        props.reset()
        glow.reset()
        if (logo) board(logos, FULL, i, 0, H + 1.6, 7.3, 2.7, end === 1, face * 0.54)
        else board(signs, washSignCell(7), i, 0, H + 1.6, 5.6, 2.6, end === 1, face * 0.54)
        if (end === 1) board(signs, washSignCell(6), i, 0, H - 0.72, 3.2, 1.3, false, -0.6)
      }
      // A pole sign by the way in, the kind every car wash has out front.
      {
        const side = hash2(i0, 4) < 0.5 ? 1 : -1
        const lat = side * (hw[i0] + 9)
        const k = i0 - 4.5 / step
        course.at(k, lat, out)
        props.at(out.x, out.y, out.z, out.yaw)
        props.box(0.7, 11.5, 0.7, 0, 5.75, 0, '#1f6fd6')
        props.box(1.1, 0.5, 1.1, 0, 0.25, 0, '#8f97a3')
        props.box(8.2, 3.6, 0.5, 0, 12.6, 0, '#f4f6fa')
        props.box(8.5, 0.3, 0.6, 0, 14.5, 0, '#e02b2b')
        props.box(8.5, 0.3, 0.6, 0, 10.7, 0, '#1f6fd6')
        props.reset()
        if (logo) {
          board(logos, FULL, k, lat, 12.6, 7.4, 2.74, false, -0.27)
          board(logos, FULL, k, lat, 12.6, 7.4, 2.74, true, 0.27)
        }
      }
      // On the roof: the plant, and a heap of suds on the corner.
      {
        const k = i0 + count * 0.5
        course.at(k, 0, out)
        const w = hw[wrap(Math.round(k))]
        props.at(out.x, out.y, out.z, out.yaw)
        props.box(3.2, 1.3, 4.2, w * 0.4, H + 1.55, 0, '#9aa3af')
        props.box(2.2, 0.9, 2.2, -w * 0.45, H + 1.35, 4, '#8a93a0')
        props.cyl(0.5, 0.5, 1.6, -w * 0.45, H + 2.2, 4, '#737c88', 10)
        props.reset()
        course.at(i0 + 1.5, 0, out)
        props.at(out.x, out.y, out.z, out.yaw)
        const sudsX = hw[i0] * 0.55
        for (const [bx, by, bz, br] of [[0, 0.9, 0, 1.5], [1.4, 0.6, 0.6, 1.1], [-1.3, 0.5, 0.4, 1.0], [0.4, 1.9, 0.5, 0.9], [-0.5, 1.5, -0.6, 0.8]]) props.sphere(br, sudsX + bx, H + 0.9 + by, 1.5 + bz, '#ffffff')
        props.reset()
      }

      // Inside, in the order a wash runs: soak, foam, scrub, rinse, wax, dry.
      const spinners: { m: Mesh; rate: number }[] = []
      const swayers: Mesh[] = []
      const foamTex = tex(foamTexture())
      const foamMat = keep(new MeshBasicMaterial({ map: foamTex, transparent: true, opacity: 0.6, depthWrite: false, side: DoubleSide }))
      const brush = (a: string, b: string, c: string): Mesh =>
        part((bb) => {
          // A fat core and a ruff of cloth fingers standing off it: round and shaggy, and its turning shows.
          bb.cyl(0.62, 0.62, 1, 0, 0, 0, b, 12)
          for (let f = 0; f < 18; f++) {
            const ang = (f / 18) * Math.PI * 2
            bb.box(0.46, 0.98, 0.13, Math.cos(ang) * 0.8, 0, -Math.sin(ang) * 0.8, f % 3 === 0 ? c : a, ang + 0.5)
          }
        })
      const stations = ['soak', 'foam', 'scrub', 'cloth', 'rinse', 'wax', 'dry'] as const
      const span = count * step
      const used = stations.filter((_, sI) => span >= 30 || sI % 2 === 0)
      used.forEach((kind, sI) => {
        const k = i0 + ((sI + 0.75) / (used.length + 0.35)) * count
        const i = wrap(Math.round(k))
        course.at(k, 0, out)
        const w = hw[i] + 0.4
        props.at(out.x, out.y, out.z, out.yaw)
        glow.at(out.x, out.y, out.z, out.yaw)
        const arch = (tint: string, z: number, thick = 0.32): void => {
          props.box(thick, H - 0.3, thick, w - 0.35, (H - 0.3) / 2, z, tint)
          props.box(thick, H - 0.3, thick, -w + 0.35, (H - 0.3) / 2, z, tint)
          props.box(w * 2 - 0.7, thick, thick, 0, H - 0.45, z, tint)
        }
        const label = (word: (typeof WASH_SIGNS)[number], back = 1.2): void => board(signs, washSignCell(WASH_SIGNS.indexOf(word)), k - back / step, 0, H - 1.0, 2.6, 1.1)
        if (kind === 'soak') {
          label('SOAK')
          arch('#2bb7ff', 0)
          // Nozzles along the arch, each with a fan of spray.
          for (let j = -3; j <= 3; j++) {
            props.cyl(0.07, 0.11, 0.3, (j / 3.5) * (w - 1), H - 0.75, 0, '#c9d2dc', 6)
            glow.cone(0.42, 1.5, (j / 3.5) * (w - 1), H - 1.6, 0, '#cfefff', 6)
          }
          for (const s of [1, -1]) for (const y of [1.2, 2.4, 3.6]) glow.cone(0.3, 1.1, s * (w - 1.0), y, 0, '#cfefff', 6, 0, 0, -s * Math.PI * 0.5)
        } else if (kind === 'foam') {
          label('FOAM', 2.0)
          const tints = ['#ff5aa5', '#ffd23a', '#3ad1ff']
          tints.forEach((tint, a) => arch(tint, (a - 1) * 0.75))
          // The curtain: a sheet of foam in three colours, pouring.
          const g = new PlaneGeometry(w * 2 - 1.2, 2.8)
          const uvs = g.getAttribute('uv')
          for (let v = 0; v < uvs.count; v++) uvs.setX(v, uvs.getX(v) * 2)
          const m = mesh(g, foamMat)
          m.position.set(out.x, out.y + H - 1.9, out.z)
          m.rotation.y = out.yaw
          for (const s of [1, -1]) for (let y = 0.5; y < 3.4; y += 0.7) props.sphere(0.34 + hash2(i, Math.round(y * 10) + s) * 0.2, s * (w - 0.55), y, (hash2(i + s, Math.round(y * 7)) - 0.5) * 1.6, tints[Math.round(y * 3 + s + 3) % 3], 0.9)
        } else if (kind === 'scrub') {
          label('SCRUB')
          for (const s of [1, -1]) {
            for (const z of [-1.3, 1.3]) {
              const b = brush(s * z > 0 ? '#1f6fd6' : '#e02b2b', '#f4f6fa', s * z > 0 ? '#2bb7ff' : '#ff7a7a')
              b.scale.set(1.05, 3.7, 1.05)
              b.position.set(out.x + Math.cos(out.yaw) * s * (w - 0.55) + Math.sin(out.yaw) * z, out.y + 2.05, out.z - Math.sin(out.yaw) * s * (w - 0.55) + Math.cos(out.yaw) * z)
              spinners.push({ m: b, rate: s * (z > 0 ? 6 : -6) })
              props.box(0.18, H - 3.9, 0.18, s * (w - 0.55), 3.9 + (H - 3.9) / 2, z, '#6a7385')
            }
          }
          props.box(w * 2 - 0.4, 0.3, 0.3, 0, H - 0.3, 0, '#6a7385')
        } else if (kind === 'cloth') {
          // Cloth strips hanging from a beam that rocks, and a roller brush across the top.
          props.box(w * 2 - 0.4, 0.34, 0.5, 0, H - 0.35, -1.2, '#6a7385')
          const stripN = Math.floor(w * 1.5)
          const cloth = part((bb) => {
            for (let c = 0; c < stripN; c++) {
              const x = ((c + 0.5) / stripN) * 2 - 1
              const len = 2.0 + hash2(c, i) * 0.5
              bb.box(0.6, len, 0.07, x * (w - 0.7), -len / 2, (hash2(i, c) - 0.5) * 0.3, ['#1f6fd6', '#e02b2b', '#f4f6fa'][c % 3])
            }
          })
          cloth.position.set(out.x - Math.sin(out.yaw) * 1.2, out.y + H - 0.5, out.z - Math.cos(out.yaw) * 1.2)
          cloth.rotation.order = 'YXZ'
          cloth.rotation.y = out.yaw
          swayers.push(cloth)
          const b = brush('#2bb7ff', '#f4f6fa', '#1f6fd6')
          b.scale.set(0.85, w * 2 - 1.6, 0.85)
          b.rotation.set(0, out.yaw, Math.PI / 2)
          b.position.set(out.x + Math.sin(out.yaw) * 1.3, out.y + 4.5, out.z + Math.cos(out.yaw) * 1.3)
          spinners.push({ m: b, rate: 7 })
          for (const s of [1, -1]) props.box(0.3, H, 0.3, s * (w - 0.3), H / 2, 1.3, '#6a7385')
        } else if (kind === 'rinse') {
          label('RINSE')
          // An arch of lamps, every colour in turn.
          const lamps = ['#ff4d4d', '#ff9f1a', '#ffe14a', '#4be07a', '#3ad1ff', '#6a7dff', '#c86bff']
          arch('#dfe6ee', 0, 0.36)
          const total = 22
          for (let j = 0; j < total; j++) {
            const u = j / (total - 1)
            const up = u < 0.3 ? u / 0.3 : u > 0.7 ? (1 - u) / 0.3 : 1
            const x = u < 0.3 ? w - 0.35 : u > 0.7 ? -w + 0.35 : lerp(w - 0.6, -w + 0.6, (u - 0.3) / 0.4)
            glow.box(0.26, 0.26, 0.1, x, 0.5 + up * (H - 0.95), -0.2, lamps[j % lamps.length])
          }
          for (let j = -3; j <= 3; j++) glow.cone(0.3, 1.3, (j / 3.5) * (w - 1), H - 1.45, 0.1, '#d6f3ff', 6)
        } else if (kind === 'wax') {
          label('WAX')
          arch('#ff8a1c', -0.4, 0.4)
          arch('#ff3d9a', 0.4, 0.4)
          for (let j = -4; j <= 4; j++) glow.box(0.5, 0.14, 1.1, (j / 4.6) * (w - 0.8), H - 0.72, 0, j % 2 ? '#ffd76a' : '#ff8ad0')
          for (const s of [1, -1]) for (let y = 0.8; y < H - 1; y += 1.1) glow.box(0.12, 0.6, 0.5, s * (w - 0.56), y, 0, '#ffd76a')
        } else {
          label('DRY')
          // The dryers: a gantry of blowers aimed down the tunnel.
          props.box(w * 2, 0.5, 0.7, 0, H - 0.45, 0, '#6a7385')
          for (const s of [1, -1]) props.box(0.4, H, 0.5, s * (w - 0.3), H / 2, 0, '#6a7385')
          for (let b = -2; b <= 2; b++) {
            const x = (b / 2.4) * (w - 1.2)
            props.cyl(0.6, 0.85, 1.3, x, H - 1.5, 0, b % 2 ? '#1f6fd6' : '#e02b2b', 12, 0.4)
            props.cyl(0.5, 0.5, 0.2, x, H - 2.12, 0.26, '#15171c', 12, 0.4)
          }
          for (const s of [1, -1]) {
            props.cyl(0.55, 0.75, 1.2, s * (w - 0.75), 2.3, 0, '#e02b2b', 12, 0, 0, s * 1.2)
            props.cyl(0.55, 0.75, 1.2, s * (w - 0.75), 0.95, 0, '#1f6fd6', 12, 0, 0, s * 1.2)
          }
        }
        // Light bars along the ceiling at every station.
        glow.box(0.34, 0.1, 3.0, w * 0.5, H - 0.07, 0, '#fff7c2')
        glow.box(0.34, 0.1, 3.0, -w * 0.5, H - 0.07, 0, '#fff7c2')
        props.reset()
        glow.reset()
      })
      // Guide rails down both sides of the floor.
      for (let k = 1; k < count; k += 2) {
        course.at(i0 + k, 0, out)
        const w = hw[(i0 + k) % n]
        props.at(out.x, out.y, out.z, out.yaw)
        for (const s of [1, -1]) props.box(0.14, 0.2, step * 2.02, s * (w - 0.1), 0.1, 0, k % 4 === 1 ? '#ffd21f' : '#1f6fd6')
        props.reset()
      }
      animated.push({
        update: (time, dt) => {
          for (let c = 0; c < spinners.length; c++) spinners[c].m.rotateY(spinners[c].rate * dt)
          for (let c = 0; c < swayers.length; c++) swayers[c].rotation.x = Math.sin(time * 2.3 + c) * 0.3
          foamTex.offset.y = (time * 0.7) % 1
        },
      })
    } else {
      // A cave: a hill of rock with a ragged bore through it, darker the deeper in.
      const cIn = mul(cRock, 0.72)
      const cDeep = mix(mul(cRock, 0.5), rgb(theme.far), 0.35)
      const cEarth = mul(cRock, 0.42)
      const inner = new Strip()
      const hill = new Strip()
      const mouth = new Strip()
      const uK = 1 / 9
      const arc = (k: number): number[][] => {
        const kk = i0 + k
        const i = wrap(kk)
        const wf = hw[i] + 2.4
        const j = (a: number): number => hash2(i * 7 + a, a * 13)
        const deep = Math.min(1, Math.min(k, count - k) / 12)
        const c1 = mix(cIn, cDeep, deep)
        const c2 = mul(c1, 0.8)
        const u = k * step * uK
        const pt = (lat: number, y: number, c: RGB): number[] => {
          course.at(kk, lat, out)
          return [out.x, out.y + y, out.z, u, (out.y + y) * rockV, c[0], c[1], c[2]]
        }
        return [
          pt(hw[i] - 0.1, -0.015, cEarth),
          pt(wf + 0.4, 0.1 + j(0) * 0.3, cEarth),
          pt(wf + 1.0 + j(1) * 0.9, 2.3 + j(2), c2),
          pt(wf * 0.8 + j(3), 5.3 + j(4) * 1.2, c1),
          pt(wf * 0.42 + j(5), 7.5 + j(6) * 1.4, c2),
          pt((j(7) - 0.5) * 2, 8.5 + j(8) * 1.6, c1),
          pt(-wf * 0.42 - j(9), 7.5 + j(10) * 1.4, c2),
          pt(-wf * 0.8 - j(11), 5.3 + j(12) * 1.2, c1),
          pt(-wf - 1.0 - j(13) * 0.9, 2.3 + j(14), c2),
          pt(-wf - 0.4, 0.1 + j(15) * 0.3, cEarth),
          pt(-hw[i] + 0.1, -0.015, cEarth),
        ]
      }
      const mound = (k: number, lean: number): number[][] => {
        const kk = i0 + k
        const i = wrap(kk)
        // Mostly a slow swell along the hill, with a little of each ring's own: ridges and saddles
        // that run on, not a new outline every metre and a half (which zigzags from above).
        const j = (a: number): number => noise2(kk * 0.11 + a * 9.3, a * 5 + 3) * 0.8 + hash2(i * 11 + a, a * 5 + 3) * 0.2
        const u = k * step * uK
        const ring: number[][] = []
        const half = (side: number): number[][] => {
          const W = Math.min(reachFar[sideIx(side)][i] - 0.5, hw[i] + outer + REACH_EXTRA)
          const o = side > 0 ? 0 : 20
          course.at(kk, side * W, out)
          const y0 = landH(out.x, out.z) - 0.4 - out.y
          const y1 = Math.max(y0 + 1.5, 6 + j(o + 1) * 2.5)
          const y2 = Math.max(y1 + 2, 11 + j(o + 2) * 2.5)
          const y3 = y2 + 1.8 + j(o + 3) * 1.6
          const rows: [number, number][] = [
            [W, y0],
            [W * 0.78 + j(o + 4) * 2, y1],
            [W * 0.5 + j(o + 5) * 2, y2],
            [W * 0.22 + j(o + 6), y3],
          ]
          return rows.map(([lat, y], r) => {
            // The face over the mouth leans back as it climbs.
            course.at(kk + (lean * y * 0.22) / step, side * lat, out)
            const c = mix(mix(cRock, groundTone(out.x, out.z), r === 0 ? 0.7 : 0.25), cRock, j(o + 7 + r) * 0.4)
            return [out.x, out.y + y, out.z, u, (out.y + y) * rockV, c[0], c[1], c[2]]
          })
        }
        const left = half(1)
        const right = half(-1)
        const yTop = Math.max(left[3][1], right[3][1]) - py[i] + 1.2 + j(40)
        course.at(kk + (lean * yTop * 0.22) / step, 0, out)
        ring.push(...left, [out.x, out.y + yTop, out.z, u, (out.y + yTop) * rockV, cRock[0], cRock[1], cRock[2]], ...right.reverse())
        return ring
      }
      for (let k = 0; k <= count; k++) {
        inner.ring(arc(k))
        hill.ring(mound(k, k < 4 ? 1 - k / 4 : count - k < 4 ? (count - k) / 4 - 1 : 0))
        // Stalactites over the road, clear of the karts.
        const i = (i0 + k) % n
        if (k > 2 && k < count - 2 && i % 3 === 0) {
          const j = (a: number): number => hash2(i * 7 + a, a * 13)
          course.at(i0 + k, (j(20) - 0.5) * hw[i] * 1.7, out)
          const len = 0.9 + j(21) * 2.2
          props.cone(0.25 + j(22) * 0.35, len, out.x, out.y + 7.6 - len / 2 + j(23), out.z, '#6d6157', 5, Math.PI)
        }
      }
      // The two faces of the hill, each with the mouth of the cave in it: the bore's rim joined to the hill's.
      for (const end of [0, count]) {
        const a = arc(end)
        const lean = end === 0 ? 1 : -1
        const m = mound(end, lean)
        // The mound has nine points and the bore eleven: pair the bore's (less its two floor points) with the mound's.
        mouth.cut()
        mouth.ring(a.slice(1, 10).map((p) => [p[0], p[1], p[2], p[3], p[4], cRock[0] * 0.8, cRock[1] * 0.8, cRock[2] * 0.8]))
        mouth.ring(m)
        // Boulders heaped either side of the way in, and a timber frame.
        course.at(i0 + end - lean * 1.2, 0, out)
        const w = hw[wrap(i0 + end)] + 2.6
        props.at(out.x, out.y, out.z, out.yaw)
        for (const s of [1, -1]) {
          props.ball(1.9, 1.5, 1.7, s * (w + 1.6), 0.7, 0, '#8a7a6b', 0, 0.6)
          props.ball(1.2, 1.0, 1.3, s * (w + 3.4), 0.4, -lean * 1.4, '#7c6d60', 0, 1.9)
          props.ball(0.8, 0.7, 0.9, s * (w + 0.4), 0.3, -lean * 2.2, '#93826f', 0, 0.2)
          props.box(0.55, 6.3, 0.55, s * (w - 0.4), 3.15, 0, '#6b4a2e')
        }
        props.box(w * 2 + 0.6, 0.6, 0.6, 0, 6.5, 0, '#5c3f27')
        props.reset()
      }
      const caveMat = keep(new MeshLambertMaterial({ map: rockMat.map, vertexColors: true, side: DoubleSide, flatShading: true }))
      mesh(inner.build(), caveMat)
      mesh(hill.build(), caveMat)
      mesh(mouth.build(), caveMat)
    }
  }

  // ---------------------------------------------------------------- the start

  let setLamps: (lit: number, go: boolean) => void = () => {}
  {
    // A truss over the line on two lattice legs: the banner, the lamps, a flag either side.
    course.at(0.4, 0, out)
    const yaw = out.yaw
    const w = hw[0] + 2.6
    const TOP = 9.8
    props.at(out.x, out.y, out.z, yaw)
    glow.at(out.x, out.y, out.z, yaw)
    for (const s of [1, -1]) {
      for (const [dx, dz] of [[-0.45, -0.45], [0.45, -0.45], [-0.45, 0.45], [0.45, 0.45]]) props.box(0.16, TOP, 0.16, s * w + dx, TOP / 2, dz, '#d9dde3')
      for (let y = 0.6; y < TOP - 0.4; y += 1.3) {
        const flip = Math.round(y / 1.3) % 2 ? 1 : -1
        props.box(1.28, 0.1, 0.1, s * w, y + 0.65, -0.45, '#b9c0c9', 0, 0, flip * 0.79)
        props.box(1.28, 0.1, 0.1, s * w, y + 0.65, 0.45, '#b9c0c9', 0, 0, -flip * 0.79)
        props.box(0.1, 0.1, 0.9, s * w - 0.45, y, 0, '#b9c0c9')
        props.box(0.1, 0.1, 0.9, s * w + 0.45, y, 0, '#b9c0c9')
      }
      props.box(1.7, 0.5, 1.7, s * w, 0.25, 0, '#e02b2b')
      // Chequers up the front of each leg.
      for (let c = 0; c < 8; c++) props.box(0.5, 0.5, 0.06, s * w + (c % 2 ? 0.25 : -0.25), 0.9 + c * 0.5, -0.56, c % 2 ? '#15151a' : '#fafafa')
      for (let c = 0; c < 8; c++) props.box(0.5, 0.5, 0.06, s * w + (c % 2 ? -0.25 : 0.25), 0.9 + c * 0.5, -0.57, c % 2 ? '#fafafa' : '#15151a')
    }
    for (const y of [TOP - 0.2, TOP - 2.0]) for (const z of [-0.45, 0.45]) props.box(w * 2 + 1.1, 0.16, 0.16, 0, y, z, '#d9dde3')
    const bays = Math.round((w * 2) / 1.8)
    for (let b = 0; b < bays; b++) {
      const x = ((b + 0.5) / bays - 0.5) * w * 2
      for (const z of [-0.45, 0.45]) props.box(2.5, 0.09, 0.09, x, TOP - 1.1, z, '#b9c0c9', 0, 0, (b % 2 ? 1 : -1) * 0.79)
    }
    // The lamps that count a race down hang under the truss, facing the grid: three, as on the
    // HUD. They hang dark until `lamps` (below) lights them; the view works that from the race's clock.
    const LAMP_Y = TOP - 2.98
    const LAMP_GAP = 1.56
    const LAMP_R = 0.56
    props.box(5.1, 1.66, 0.5, 0, LAMP_Y, 0, '#1a1c22')
    props.box(5.3, 0.12, 0.62, 0, LAMP_Y + 0.89, 0, '#e02b2b')
    props.box(5.3, 0.12, 0.62, 0, LAMP_Y - 0.89, 0, '#e02b2b')
    for (const s of [1, -1]) props.box(0.12, 0.5, 0.12, s * 2.1, TOP - 2.05, 0, '#b9c0c9')
    // A dark collar round each lens (it ends just behind the glass).
    for (let l = -1; l <= 1; l++) props.cyl(LAMP_R + 0.12, LAMP_R + 0.12, 0.28, l * LAMP_GAP, LAMP_Y, -0.3, '#0b0c0f', 20, Math.PI / 2)
    {
      const SEG = 20
      const per = 1 + SEG * 2
      const lx = Math.cos(yaw)
      const lz = -Math.sin(yaw)
      const fx = Math.sin(yaw)
      const fz = Math.cos(yaw)
      const lensPos: number[] = []
      const lensIdx: number[] = []
      const haloPos: number[] = []
      const haloUv: number[] = []
      const haloIdx: number[] = []
      /** A point of the gantry's own space (x to the left of the way the karts go, z along it) in the world. */
      const put = (into: number[], x: number, y: number, z: number): void => {
        into.push(out.x + lx * x + fx * z, out.y + y, out.z + lz * x + fz * z)
      }
      // The grid sees the first lamp on its left, which is the track's left too.
      for (let l = 0; l < 3; l++) {
        const cx = (1 - l) * LAMP_GAP
        const base = l * per
        put(lensPos, cx, LAMP_Y, -0.52)
        for (const r of [0.6, 1]) {
          for (let s = 0; s < SEG; s++) {
            const a = (s / SEG) * Math.PI * 2
            // Seen from the grid, -x is to the right: counter-clockwise from there, so the lens faces the grid.
            put(lensPos, cx - Math.cos(a) * LAMP_R * r, LAMP_Y + Math.sin(a) * LAMP_R * r, -0.46)
          }
        }
        for (let s = 0; s < SEG; s++) {
          const s1 = (s + 1) % SEG
          const a = base + 1 + s
          const b = base + 1 + s1
          lensIdx.push(base, a, b, a, a + SEG, b + SEG, a, b + SEG, b)
        }
        const H = 1.2
        const h0 = l * 4
        put(haloPos, cx + H, LAMP_Y - H, -0.58)
        put(haloPos, cx - H, LAMP_Y - H, -0.58)
        put(haloPos, cx - H, LAMP_Y + H, -0.58)
        put(haloPos, cx + H, LAMP_Y + H, -0.58)
        haloUv.push(0, 0, 1, 0, 1, 1, 0, 1)
        haloIdx.push(h0, h0 + 1, h0 + 2, h0, h0 + 2, h0 + 3)
      }
      const lensCol = new Float32Array(3 * per * 3)
      const haloCol = new Float32Array(3 * 4 * 3)
      const lensGeo = new BufferGeometry()
      lensGeo.setAttribute('position', new BufferAttribute(new Float32Array(lensPos), 3))
      lensGeo.setAttribute('color', new BufferAttribute(lensCol, 3))
      lensGeo.setIndex(lensIdx)
      const haloGeo = new BufferGeometry()
      haloGeo.setAttribute('position', new BufferAttribute(new Float32Array(haloPos), 3))
      haloGeo.setAttribute('uv', new BufferAttribute(new Float32Array(haloUv), 2))
      haloGeo.setAttribute('color', new BufferAttribute(haloCol, 3))
      haloGeo.setIndex(haloIdx)
      mesh(lensGeo, keep(new MeshBasicMaterial({ vertexColors: true })))
      const halo = mesh(haloGeo, keep(new MeshBasicMaterial({ map: tex(spriteTexture('glow')), vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false })))
      halo.renderOrder = 4
      // Each state's colours: the lens's hot middle, its body and its rim, and the glow round it.
      const tones = (hot: string, body: string, rim: string, glowC: string): number[] => [...rgb(hot), ...rgb(body), ...rgb(rim), ...rgb(glowC)]
      const DARK = tones('#3a3f49', '#1e2127', '#121418', '#000000')
      const RED = tones('#ffd9c9', '#ff2a1c', '#b3100a', '#b02a18')
      const GREEN = tones('#e6ffd9', '#35f04a', '#0e9a2a', '#26a83c')
      let shown = -1
      setLamps = (lit: number, go: boolean): void => {
        const key = go ? 9 : lit
        if (key === shown) return
        shown = key
        for (let l = 0; l < 3; l++) {
          const t = go ? GREEN : l < lit ? RED : DARK
          const o = l * per * 3
          for (let v = 0; v < per; v++) {
            const part = v === 0 ? 0 : v <= SEG ? 3 : 6
            lensCol[o + v * 3] = t[part]
            lensCol[o + v * 3 + 1] = t[part + 1]
            lensCol[o + v * 3 + 2] = t[part + 2]
          }
          for (let v = 0; v < 4; v++) {
            haloCol[(l * 4 + v) * 3] = t[9]
            haloCol[(l * 4 + v) * 3 + 1] = t[10]
            haloCol[(l * 4 + v) * 3 + 2] = t[11]
          }
        }
        lensGeo.getAttribute('color').needsUpdate = true
        haloGeo.getAttribute('color').needsUpdate = true
      }
      setLamps(0, false)
    }
    // Loudspeakers on the legs.
    for (const s of [1, -1]) props.box(0.7, 0.9, 0.6, s * (w - 1.0), TOP - 2.5, -0.2, '#2a2f3a', s * 0.5, 0.3)
    props.reset()
    glow.reset()
    const banner = mesh(new PlaneGeometry(w * 2 - 1.2, 1.55), keep(new MeshBasicMaterial({ map: tex(bannerTexture('MIGHTY KART')) })))
    banner.position.set(out.x - Math.sin(yaw) * 0.5, out.y + TOP - 1.1, out.z - Math.cos(yaw) * 0.5)
    banner.rotation.y = yaw + Math.PI
    const back = mesh(banner.geometry, banner.material as Material)
    back.position.set(out.x + Math.sin(yaw) * 0.5, out.y + TOP - 1.1, out.z + Math.cos(yaw) * 0.5)
    back.rotation.y = yaw
    // Chequered flags that swing in the wind.
    const flagMat = keep(new MeshBasicMaterial({ map: tex(flagTexture()), side: DoubleSide }))
    const flagGeo = new PlaneGeometry(2.4, 1.6)
    flagGeo.translate(1.2, 0, 0)
    disposables.push(flagGeo)
    const flagMeshes: Mesh[] = []
    for (const s of [1, -1]) {
      const fx = out.x + Math.cos(yaw) * s * w
      const fz = out.z - Math.sin(yaw) * s * w
      props.box(0.1, 3.2, 0.1, fx, out.y + TOP + 1.5, fz, '#e9ecef')
      const f = new Mesh(flagGeo, flagMat)
      f.position.set(fx, out.y + TOP + 2.2, fz)
      group.add(f)
      flagMeshes.push(f)
    }
    animated.push({
      update: (time) => {
        for (let i = 0; i < flagMeshes.length; i++) flagMeshes[i].rotation.y = yaw + 0.6 + Math.sin(time * 2.1 + i * 1.7) * 0.35
      },
    })
  }

  if (!signs.empty) mesh(signs.build(), keep(new MeshBasicMaterial({ map: tex(washSignTexture()) })))
  if (!logos.empty && logo) mesh(logos.build(), keep(new MeshBasicMaterial({ map: logo, transparent: true, alphaTest: 0.4 })))
  if (props.vertexCount) mesh(props.build(), keep(new MeshLambertMaterial({ vertexColors: true, flatShading: true })))
  if (glow.vertexCount) mesh(glow.build(), keep(new MeshBasicMaterial({ vertexColors: true })))

  return {
    group,
    animated,
    heightAt,
    lamps: (lit, go) => setLamps(lit, go),
    dispose: () => {
      for (const d of disposables) d.dispose()
    },
  }
}
