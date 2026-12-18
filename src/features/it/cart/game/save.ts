// What the game remembers on this device, per login: trophies, best times, the last racer
// picked, sound levels. Kept in localStorage; a browser that refuses simply forgets.
import type { SaveData } from './types'

const KEY = 'mightycart.save.v1.'

export function defaultSave(): SaveData {
  return {
    v: 1,
    trophies: {},
    best: {},
    lastChar: 'maxx',
    lastClass: 0,
    music: 0.7,
    sfx: 0.9,
    muted: false,
    autoAccel: true,
    lastName: '',
  }
}

export function loadSave(userId: string): SaveData {
  const base = defaultSave()
  try {
    const raw = localStorage.getItem(KEY + userId)
    if (!raw) return base
    const got = JSON.parse(raw) as Partial<SaveData>
    if (!got || got.v !== 1) return base
    return { ...base, ...got, trophies: { ...(got.trophies ?? {}) }, best: { ...(got.best ?? {}) } }
  } catch {
    return base
  }
}

export function storeSave(userId: string, save: SaveData): void {
  try {
    localStorage.setItem(KEY + userId, JSON.stringify(save))
  } catch {
    // Private mode or a full disk: play on without saving.
  }
}

/** A race time as 1:23.45. */
export function clock(ticks: number): string {
  if (!ticks || ticks < 0) return '-:--.--'
  const cs = Math.round((ticks / 60) * 100)
  const m = Math.floor(cs / 6000)
  const s = Math.floor((cs % 6000) / 100)
  const c = cs % 100
  return `${m}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`
}

export function ordinal(n: number): string {
  return n === 1 ? '1ST' : n === 2 ? '2ND' : n === 3 ? '3RD' : `${n}TH`
}
