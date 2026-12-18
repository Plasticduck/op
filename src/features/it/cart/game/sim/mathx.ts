// Small maths shared by the simulation and the renderer.

export const TAU = Math.PI * 2

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

/** The shortest way round from angle a to angle b, in -PI..PI. */
export function angleDiff(a: number, b: number): number {
  let d = (b - a) % TAU
  if (d > Math.PI) d -= TAU
  else if (d < -Math.PI) d += TAU
  return d
}

export function smoothstep(lo: number, hi: number, v: number): number {
  const t = clamp((v - lo) / (hi - lo), 0, 1)
  return t * t * (3 - 2 * t)
}

/** v moved toward target by at most step. */
export function approach(v: number, target: number, step: number): number {
  return v < target ? Math.min(target, v + step) : Math.max(target, v - step)
}

/** A small seeded generator (mulberry32): the same seed gives the same race. */
export interface Rng {
  /** 0 <= n < 1 */
  next(): number
  range(lo: number, hi: number): number
  int(n: number): number
  seed: number
}

export function makeRng(seed: number): Rng {
  const r: Rng = {
    seed: seed >>> 0 || 1,
    next() {
      r.seed = (r.seed + 0x6d2b79f5) >>> 0
      let t = r.seed
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    },
    range: (lo, hi) => lo + (hi - lo) * r.next(),
    int: (n) => Math.floor(r.next() * n),
  }
  return r
}

/** Repeatable noise from an integer pair, 0..1 (for scenery, never gameplay). */
export function hash2(a: number, b: number): number {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** Smooth value noise, 0..1. */
export function noise2(x: number, y: number): number {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const xf = x - xi
  const yf = y - yi
  const u = xf * xf * (3 - 2 * xf)
  const v = yf * yf * (3 - 2 * yf)
  return lerp(lerp(hash2(xi, yi), hash2(xi + 1, yi), u), lerp(hash2(xi, yi + 1), hash2(xi + 1, yi + 1), u), v)
}
