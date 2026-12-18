import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { CSSProperties } from 'react'
import { REEL_EASE } from '../game/app'
import type { CartApp } from '../game/app'
import type { CharArt } from '../game/art/types'
import type { ArtSet } from '../game/render/art'
import { itemCanvas, itemIcon } from '../game/render/icons'
import { ROSTER } from '../game/roster'
import type { Course } from '../game/sim/course'
import type { Race } from '../game/sim/race'
import { CUPS } from '../game/tracks'
import { ITEM_IDS, ITEM_NAMES, TUNING } from '../game/tuning'
import type { CharId, ItemId, Kart } from '../game/types'
import { Face } from './bits'
import { UnitCtx } from './nav'
import './hud.css'

// The race's overlay: the item window and its roulette, place, laps and clock, the map, the
// running order, the start lights, banners and what is on the windshield (mud, speed, wax).
//
// It reads the game on its own animation frame (app.hud, and the race itself for what app.hud
// lacks) and touches the DOM only when a value changes, so React renders it a few times a race,
// not sixty a second. Nothing in the frame loop makes an object, an array or a string: every
// piece of text it can write is in a table below.
//
// It sizes itself (fitStage): 34em tall on anything roomy, and a tighter 22em layout ("s") on a
// stage too small for that, which is an upright phone's. A phone held sideways has the touch
// buttons over the picture and always gets the 34em layout, rearranged in hud.css to clear them.

const DIGIT = Array.from({ length: 10 }, (_, i) => String(i))
const NUM = Array.from({ length: 200 }, (_, i) => String(i))
const ROW_Y = Array.from({ length: 8 }, (_, i) => `translateY(${i * 100}%)`)
const FILL = Array.from({ length: 41 }, (_, i) => `scaleX(${(i / 40).toFixed(3)})`)
const TURN = Array.from({ length: 25 }, (_, i) => `${(i / 24).toFixed(4)}turn`)
const FADE = Array.from({ length: 11 }, (_, i) => String(i / 10))
const SUFFIX = ['', 'ST', 'ND', 'RD', 'TH', 'TH', 'TH', 'TH', 'TH']
const RANK_FILL = Array.from({ length: 9 }, (_, i) => `url(#mh-rank-${Math.min(6, Math.max(1, i))})`)
const PHASE = ['intro', 'count', 'race', 'done']
/** Metres a second to miles an hour: these are Texas roads. */
const MPH = 2.237
/** What the trick callout says: nothing, the button to press at a ramp, the trick called, the trick landed. */
const TRICK_TEXT = ['', 'TRICK!', 'TRICK!', 'TRICK BOOST!']
/** The star behind the word: twelve points in a 100 box. */
const BURST = `${Array.from({ length: 24 }, (_, i) => {
  const r = i % 2 ? 31 : 48
  const a = (i / 24) * Math.PI * 2
  return `${i ? 'L' : 'M'}${(50 + Math.sin(a) * r).toFixed(1)} ${(50 - Math.cos(a) * r).toFixed(1)}`
}).join('')}Z`

const RANK_STOPS: [string, string, string][] = [
  ['#fff9c4', '#ffd21f', '#f08a00'],
  ['#ffffff', '#d5deea', '#8795ad'],
  ['#ffe0bd', '#f09a4e', '#a8501a'],
  ['#d9f6ff', '#49c3ff', '#1f6fe0'],
  ['#efe0ff', '#b48cf5', '#6a3fd0'],
  ['#ffd9d2', '#ff7a66', '#d02a2a'],
]

// Where mud lands on the windshield: left and top in percent, size in em, a turn, a delay, which shape.
const SPLATS = [
  [9, 15, 11, -12, 0, 0],
  [61, 7, 14, 20, 0.05, 1],
  [33, 44, 15, 8, 0.12, 2],
  [77, 50, 10, -24, 0.18, 0],
  [3, 60, 12, 30, 0.08, 1],
  [52, 70, 9, -6, 0.22, 2],
  [86, 20, 8, 14, 0.15, 1],
]
// Three splats in a 100 box (script-made: a body with arms of uneven length, the long ones with a
// bulb on the end), each with the flecks thrown clear of it.
const SPLAT_SHAPES: { d: string; dots: number[][] }[] = [
  {
    d: 'M72.4 41.9C72.6 43.7 78.9 42.8 80.4 45.3C81.9 47.7 81.9 52.4 80.4 54.9C78.8 57.4 72.6 56.0 72.0 58.6C71.4 61.1 74.7 65.8 77.0 68.2C79.3 70.7 82.8 69.3 84.2 71.6C85.6 73.9 86.1 78.5 84.5 80.3C83.0 82.1 78.4 82.2 75.9 81.1C73.4 80.0 74.2 76.4 71.6 74.4C69.0 72.4 64.5 69.6 62.4 70.6C60.4 71.6 63.0 77.6 60.9 79.7C58.8 81.8 53.6 83.0 51.2 81.6C48.7 80.3 49.6 73.6 47.9 72.7C46.2 71.9 44.7 77.2 42.0 77.3C39.4 77.4 35.9 75.7 34.0 73.5C32.1 71.3 34.4 67.3 32.2 65.7C30.0 64.1 25.3 64.4 22.6 65.0C19.8 65.6 20.0 68.8 17.7 69.0C15.3 69.1 11.1 67.7 10.3 65.6C9.5 63.5 11.6 59.6 13.4 58.1C15.2 56.6 17.3 59.5 19.7 57.7C22.1 55.9 25.8 51.3 26.2 48.4C26.5 45.5 21.8 45.2 21.6 42.5C21.5 39.8 23.6 35.4 25.3 34.1C27.0 32.8 29.4 36.4 30.5 35.6C31.7 34.7 29.8 31.7 31.3 29.6C32.9 27.6 35.3 25.2 38.6 24.9C41.9 24.5 45.6 28.5 48.7 27.6C51.8 26.7 53.8 22.8 55.0 20.1C56.2 17.4 53.6 15.4 55.0 13.4C56.3 11.4 60.0 9.1 62.1 9.7C64.2 10.3 66.0 14.3 66.0 16.7C66.0 19.1 62.8 19.6 62.3 22.3C61.7 25.1 61.1 30.1 63.2 31.0C65.4 31.9 70.4 26.4 73.5 27.3C76.5 28.1 79.5 32.8 79.3 35.6C79.1 38.4 72.2 40.1 72.4 41.9Z',
    dots: [[89.5, 84.2, 3.1], [3.7, 69.1, 3.1], [62.6, 2.7, 2], [90, 56.4, 2.6], [6.3, 50.8, 1.8]],
  },
  {
    d: 'M70.4 41.9C71.6 43.7 76.3 44.7 79.1 44.8C81.9 45.0 83.0 42.2 85.3 42.7C87.6 43.2 90.8 45.5 91.0 47.4C91.1 49.3 88.1 52.0 85.9 52.8C83.8 53.5 82.4 51.1 79.5 51.5C76.6 51.8 70.8 52.5 70.5 54.4C70.3 56.3 77.7 58.7 78.4 61.5C79.0 64.2 76.8 67.4 74.0 68.9C71.2 70.5 65.7 67.9 63.6 69.7C61.5 71.5 64.7 76.2 63.0 78.3C61.3 80.5 57.1 82.2 54.6 80.8C52.1 79.5 52.1 71.3 50.1 71.2C48.0 71.0 45.3 76.7 44.0 80.1C42.7 83.5 44.8 86.5 43.3 88.9C41.8 91.3 38.3 93.4 36.3 92.7C34.3 92.1 32.6 88.3 32.8 85.5C33.0 82.7 36.8 81.6 37.4 78.0C38.0 74.4 38.0 68.2 35.9 66.6C33.7 65.1 28.7 70.8 26.0 70.0C23.2 69.2 20.7 65.1 21.3 62.5C21.9 59.9 28.7 58.2 29.1 56.4C29.5 54.7 24.3 55.4 23.2 53.4C22.1 51.4 22.5 47.4 23.4 45.8C24.2 44.2 27.8 46.5 27.7 44.9C27.6 43.4 24.8 39.4 22.8 37.7C20.8 36.1 18.7 37.9 17.2 36.3C15.8 34.6 14.2 30.9 15.2 29.3C16.2 27.6 20.2 27.2 22.3 27.7C24.4 28.2 23.2 31.4 26.3 31.9C29.3 32.5 35.8 32.5 38.2 30.4C40.5 28.4 36.9 23.1 38.7 20.9C40.4 18.7 45.2 17.7 47.2 18.9C49.2 20.1 47.6 27.5 49.1 27.4C50.7 27.3 54.0 21.8 55.2 18.5C56.4 15.2 54.1 12.4 55.5 10.0C56.9 7.7 60.4 5.3 62.5 5.9C64.6 6.5 66.4 10.4 66.3 13.1C66.2 15.9 63.0 17.3 62.1 20.5C61.3 23.7 60.9 28.2 61.9 29.9C63.0 31.7 65.5 28.6 67.5 29.6C69.5 30.6 72.0 33.0 72.5 35.3C73.0 37.6 69.1 40.1 70.4 41.9Z',
    dots: [[96.9, 45.7, 2.2], [9.8, 27.3, 2.3], [39.8, 88.9, 2.4], [12.4, 67.5, 1.6]],
  },
  {
    d: 'M70.2 38.6C71.7 40.9 79.6 37.7 82.1 40.2C84.7 42.7 85.6 47.7 83.5 51.9C81.5 56.1 73.7 58.9 71.3 62.2C69.0 65.5 72.8 66.8 71.3 69.3C69.8 71.8 65.1 75.1 63.3 75.5C61.5 75.9 62.9 70.3 62.0 71.5C61.1 72.7 58.5 78.6 58.4 81.8C58.3 85.0 62.1 85.8 61.5 88.3C60.9 90.8 57.9 94.8 55.3 95.1C52.7 95.4 48.8 92.2 47.7 89.9C46.5 87.6 50.8 86.2 49.2 82.9C47.6 79.7 43.2 73.9 39.4 72.9C35.6 71.8 32.7 78.2 29.2 77.4C25.7 76.6 21.5 72.3 21.0 68.5C20.5 64.7 27.4 60.3 26.4 57.4C25.3 54.4 17.3 56.1 15.5 53.0C13.6 49.8 14.3 42.7 16.6 40.8C18.9 39.0 26.6 44.7 27.7 43.2C28.9 41.7 24.9 35.6 22.4 33.2C20.0 30.7 16.4 32.5 14.9 30.2C13.4 27.8 12.9 22.9 14.6 20.9C16.3 18.8 21.2 18.3 23.8 19.3C26.4 20.3 24.7 24.5 28.2 26.1C31.7 27.8 38.7 29.3 42.1 28.0C45.5 26.6 43.2 20.8 46.1 19.2C48.9 17.6 55.0 18.2 57.0 19.7C58.9 21.3 54.8 27.0 56.4 27.4C58.0 27.7 61.9 21.2 65.3 21.4C68.7 21.6 73.3 25.2 74.2 28.5C75.2 31.7 68.7 36.4 70.2 38.6Z',
    dots: [[8.6, 13.8, 2.2], [79.2, 85.1, 1.8], [65.2, 6.6, 1.6]],
  },
]
// Hot Wax: where the glints sit round the glass (left and top in percent, size in em, a delay).
const GLINTS = [
  [6, 12, 2.2, 0],
  [90, 9, 1.6, 0.3],
  [3, 58, 1.5, 0.55],
  [93, 48, 2.4, 0.15],
  [14, 88, 1.8, 0.7],
  [84, 86, 1.7, 0.45],
]

interface Fit {
  /** Pixels in one em of the HUD. */
  u: number
  /** The small layout. */
  compact: boolean
}

interface Racer {
  id: number
  char: CharId
  you: boolean
}

type Tone = 'plain' | 'good' | 'bad' | 'mud'

type Center =
  | { kind: 'none' }
  | { kind: 'lights'; n: number }
  | { kind: 'final'; key: number }
  | { kind: 'finish'; key: number; text: string; place: number; sub: string }
  | { kind: 'toast'; key: number; tone: Tone; text: string; char: CharId | null; item: ItemId | null }

const NONE: Center = { kind: 'none' }

interface Split {
  key: number
  lap: number
  time: string
  delta: string
  kind: 'first' | 'best' | 'slow'
}

interface MapScale {
  ox: number
  oz: number
  k: number
}

/**
 * The HUD's scale for a stage: 34em tall where that leaves an em of 9 px or more, else the small
 * 22em layout. With the touch buttons over the picture (a phone held sideways) it is always the
 * 34em one, however small: the small layout keeps its running order where the buttons are.
 */
function fitStage(w: number, h: number, buttonsOver: boolean): Fit {
  const roomy = Math.min(h / 34, w / 58)
  if (buttonsOver) return { u: Math.max(6, Math.min(roomy, 40)), compact: false }
  const compact = roomy < 9
  return { u: compact ? Math.max(8, Math.min(h / 22, w / 39)) : Math.min(roomy, 40), compact }
}

/**
 * The height in em of a row of the running order on a phone held sideways. The steering pad
 * (hud.css: 5.8 of the touch buttons' em tall, that em being 3.7vmin held between 13 and 22 px,
 * 0.9 of it or the home bar's inset off the bottom) ends the column, which starts 9.5em down
 * there (the item's name moves beside its window to make the room).
 */
function orderRow(h: number, u: number, n: number): number {
  const thumb = Math.max(13, Math.min(22, Math.min(window.innerWidth, window.innerHeight) * 0.037))
  const padTop = h - Math.max(thumb * 0.9, 21) - thumb * 6.05
  return Math.max(1.1, Math.min(2.3, (padTop - 9.5 * u) / (n * u)))
}

function lapClock(ticks: number): string {
  const cs = Math.round((ticks / 60) * 100)
  return `${Math.floor(cs / 6000)}:${String(Math.floor((cs % 6000) / 100)).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`
}

const atlases = new Map<string, HTMLImageElement>()

function atlas(url: string): HTMLImageElement {
  let img = atlases.get(url)
  if (!img) {
    img = new Image()
    img.decoding = 'async'
    img.src = url
    atlases.set(url, img)
  }
  return img
}

/** A racer's face in a ring, for the map. */
function makeToken(img: HTMLImageElement, art: CharArt, tint: string, you: boolean): HTMLCanvasElement {
  const S = 80
  const c = document.createElement('canvas')
  c.width = S
  c.height = S
  const g = c.getContext('2d')!
  const m = S / 2
  g.beginPath()
  g.arc(m, m, m - 1, 0, Math.PI * 2)
  g.fillStyle = '#0b1638'
  g.fill()
  g.beginPath()
  g.arc(m, m, m - 6, 0, Math.PI * 2)
  g.fillStyle = you ? '#ffd21f' : tint
  g.fill()
  const r = m - (you ? 13 : 11)
  g.save()
  g.beginPath()
  g.arc(m, m, r, 0, Math.PI * 2)
  g.clip()
  g.fillStyle = '#eaf3ff'
  g.fillRect(0, 0, S, S)
  const f = art.faces.happy
  const d = r * 2
  const w = (f.w / f.h) * d
  g.drawImage(img, f.x, f.y, f.w, f.h, m - w / 2, m - r, w, d)
  g.restore()
  return c
}

/**
 * The course from above, drawn once. A true view from above: +x to the right puts +z DOWN the
 * page. (Drawn with +z up it is a mirror image, and every left turn on the road shows as a
 * right turn on the map. See "Handedness" in docs/mighty-kart/NOTES.md.)
 */
function drawCourse(g: CanvasRenderingContext2D, course: Course, size: number, out: MapScale): void {
  g.clearRect(0, 0, size, size)
  g.lineJoin = 'round'
  g.lineCap = 'round'
  const pad = size * 0.11
  if (course.kind === 'arena') {
    const a = course.arena!
    const k = (size - pad * 2) / (Math.max(a.halfW, a.halfD) * 2)
    const ox = size / 2
    const oz = size / 2
    g.beginPath()
    g.roundRect(ox - a.halfW * k, oz - a.halfD * k, a.halfW * 2 * k, a.halfD * 2 * k, size * 0.03)
    g.lineWidth = size * 0.06
    g.strokeStyle = '#0b1638'
    g.stroke()
    g.fillStyle = 'rgba(11,22,56,0.72)'
    g.fill()
    g.lineWidth = size * 0.028
    g.strokeStyle = '#ffffff'
    g.stroke()
    for (const p of a.patches ?? []) {
      g.beginPath()
      g.arc(ox + p.x * k, oz + p.z * k, p.r * k, 0, Math.PI * 2)
      g.fillStyle = p.kind === 'mud' ? 'rgba(150,98,52,0.8)' : p.kind === 'oil' ? 'rgba(4,6,16,0.75)' : 'rgba(190,236,255,0.7)'
      g.fill()
    }
    for (const b of a.blocks) {
      g.beginPath()
      g.roundRect(ox + (b.x - b.w / 2) * k, oz + (b.z - b.d / 2) * k, Math.max(size * 0.02, b.w * k), Math.max(size * 0.02, b.d * k), size * 0.008)
      g.fillStyle = '#ffd21f'
      g.fill()
      g.lineWidth = size * 0.01
      g.strokeStyle = '#0b1638'
      g.stroke()
    }
    g.fillStyle = '#7fe0ff'
    for (const b of a.itemBoxes) {
      g.beginPath()
      g.arc(ox + b.x * k, oz + b.z * k, size * 0.012, 0, Math.PI * 2)
      g.fill()
    }
    out.ox = ox
    out.oz = oz
    out.k = k
    return
  }
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (let i = 0; i < course.n; i++) {
    minX = Math.min(minX, course.px[i])
    maxX = Math.max(maxX, course.px[i])
    minZ = Math.min(minZ, course.pz[i])
    maxZ = Math.max(maxZ, course.pz[i])
  }
  const k = (size - pad * 2) / Math.max(maxX - minX, maxZ - minZ, 1)
  const ox = size / 2 - ((minX + maxX) / 2) * k
  const oz = size / 2 - ((minZ + maxZ) / 2) * k
  const path = (dy: number) => {
    g.beginPath()
    for (let i = 0; i <= course.n; i += 2) {
      const j = i % course.n
      const x = ox + course.px[j] * k
      const y = oz + course.pz[j] * k + dy
      if (i === 0) g.moveTo(x, y)
      else g.lineTo(x, y)
    }
    g.closePath()
  }
  const road = size * 0.05
  g.strokeStyle = 'rgba(4,8,30,0.35)'
  g.lineWidth = road + size * 0.05
  path(size * 0.022)
  g.stroke()
  g.strokeStyle = '#0b1638'
  g.lineWidth = road + size * 0.045
  path(0)
  g.stroke()
  g.strokeStyle = '#ffffff'
  g.lineWidth = road
  path(0)
  g.stroke()
  g.strokeStyle = '#bcd3f2'
  g.lineWidth = Math.max(1, size * 0.008)
  path(0)
  g.stroke()
  // The start line, and an arrow for which way round.
  const sx = ox + course.px[0] * k
  const sy = oz + course.pz[0] * k
  g.save()
  g.translate(sx, sy)
  g.rotate(Math.atan2(course.tz[0], course.tx[0]))
  const w = size * 0.03
  g.beginPath()
  g.roundRect(-w / 2, -(road / 2 + size * 0.03), w, road + size * 0.06, w * 0.25)
  g.fillStyle = '#e8262d'
  g.fill()
  g.lineWidth = size * 0.012
  g.strokeStyle = '#0b1638'
  g.stroke()
  g.beginPath()
  g.moveTo(w * 1.6, -size * 0.036)
  g.lineTo(w * 1.6 + size * 0.062, 0)
  g.lineTo(w * 1.6, size * 0.036)
  g.closePath()
  g.fillStyle = '#ffd21f'
  g.fill()
  g.stroke()
  g.restore()
  out.ox = ox
  out.oz = oz
  out.k = k
}

/** The roulette's reel: icons rolling down past the window, smeared while they are fast. */
function drawReel(g: CanvasRenderingContext2D, size: number, pos: number, speed: number, icons: HTMLCanvasElement[]): void {
  g.clearRect(0, 0, size, size)
  const cell = size * 0.94
  const icon = size * 0.86
  const x = (size - icon) / 2
  const base = Math.floor(pos)
  const frac = pos - base
  const smear = Math.min(3, Math.floor(speed * 16))
  for (let d = -1; d <= 2; d++) {
    const img = icons[(((base + d) % icons.length) + icons.length) % icons.length]
    const y = size / 2 + (d - frac) * cell - icon / 2
    if (y > size || y + icon < 0) continue
    for (let b = smear; b >= 1; b--) {
      g.globalAlpha = 0.2
      g.drawImage(img, x, y - b * speed * cell * 0.42, icon, icon)
    }
    g.globalAlpha = 1
    g.drawImage(img, x, y, icon, icon)
  }
}

/** Play a CSS animation again from its start. */
function replay(el: Element | null, cls: string): void {
  if (!el) return
  el.classList.remove(cls)
  void el.getBoundingClientRect()
  el.classList.add(cls)
}

function who(text: string, race: Race, me: number): CharId | null {
  for (const k of race.karts) if (k.id !== me && text.includes(k.name)) return k.char
  return null
}

function StartLights({ n }: { n: number }) {
  // 4: on the grid, lamps dark. 3, 2, 1: a lamp more each. 0: GO, all green.
  const lit = n === 0 ? 3 : n >= 4 ? 0 : 4 - n
  return (
    <div className="mh-lights" data-go={n === 0 ? 1 : 0}>
      <div className="rig">
        <i className="rod l" />
        <i className="rod r" />
        <div className="board">
          <div className="lamps">
            {[0, 1, 2].map((i) => (
              <i key={i} className="lamp" data-on={i < lit ? 1 : 0} />
            ))}
          </div>
        </div>
      </div>
      {n < 4 && (
        <div key={n} className="call o">
          {n === 0 ? 'GO!' : n}
        </div>
      )}
    </div>
  )
}

function Banner({ c, art }: { c: Center; art: ArtSet }) {
  if (c.kind === 'final')
    return (
      <div key={c.key} className="mh-final">
        <div className="band">
          <i className="chk" />
          <span className="o">FINAL LAP!</span>
          <i className="chk" />
        </div>
      </div>
    )
  if (c.kind === 'finish')
    return (
      <div key={c.key} className="mh-finish">
        <div className="t">
          {c.text.split('').map((ch, i) => (
            <span key={i} className="o" style={{ '--i': i } as CSSProperties}>
              {ch === ' ' ? ' ' : ch}
            </span>
          ))}
        </div>
        {c.sub && (
          <div className="p o" data-r={c.place}>
            {c.sub}
          </div>
        )}
      </div>
    )
  if (c.kind === 'toast')
    return (
      <div key={c.key} className="mh-toast" data-tone={c.tone}>
        {c.char && <Face art={art[c.char]} face={c.tone === 'good' ? 'sad' : c.tone === 'bad' ? 'bold' : 'happy'} size={2.5} ring="#fff" />}
        {c.item && <img src={itemIcon(c.item)} alt="" />}
        <span className="o">{c.text}</span>
      </div>
    )
  return null
}

export function Hud({ app, art }: { app: CartApp; art: ArtSet }) {
  const ui = useSyncExternalStore(app.subscribe, app.getUi)
  const root = useRef<HTMLDivElement>(null)
  const win = useRef<HTMLDivElement>(null)
  const reel = useRef<HTMLCanvasElement>(null)
  const held = useRef<HTMLImageElement>(null)
  const ghost = useRef<HTMLImageElement>(null)
  const count = useRef<HTMLSpanElement>(null)
  const itemName = useRef<HTMLSpanElement>(null)
  const itemNote = useRef<HTMLSpanElement>(null)
  const chipShield = useRef<HTMLDivElement>(null)
  const chipWax = useRef<HTMLDivElement>(null)
  const chipMud = useRef<HTMLDivElement>(null)
  const rows = useRef<(HTMLDivElement | null)[]>([])
  const lapBox = useRef<HTMLDivElement>(null)
  const lapN = useRef<HTMLElement>(null)
  const lapOf = useRef<HTMLElement>(null)
  const digits = useRef<(HTMLElement | null)[]>([])
  const map = useRef<HTMLCanvasElement>(null)
  const rank = useRef<HTMLDivElement>(null)
  const mine = useRef<HTMLDivElement>(null)
  const hits = useRef<HTMLElement>(null)
  const speed = useRef<HTMLElement>(null)
  const drift = useRef<HTMLDivElement>(null)
  const driftFill = useRef<HTMLElement>(null)
  const wrong = useRef<HTMLDivElement>(null)
  const warn = useRef<HTMLDivElement>(null)
  const boost = useRef<HTMLDivElement>(null)
  const wax = useRef<HTMLDivElement>(null)
  const mud = useRef<HTMLDivElement>(null)
  const trick = useRef<HTMLDivElement>(null)
  const trickWord = useRef<HTMLSpanElement>(null)
  const [box, setBox] = useState({ w: 1280, h: 720, land: true })
  const [roster, setRoster] = useState<Racer[]>([])
  const [battle, setBattle] = useState(false)
  const [center, setCenter] = useState<Center>(NONE)
  const [card, setCard] = useState<{ title: string; where: string } | null>(null)
  const [split, setSplit] = useState<Split | null>(null)
  /** The small layout is up (the frame loop reads it; set after each render that changes it). */
  const small = useRef(false)

  // The stage the HUD lies over, and whether the screen is held sideways (which is when the touch
  // buttons lie over the picture: CartGame lays them out by the same media query).
  useEffect(() => {
    const stage = root.current?.parentElement
    if (!stage) return
    const sideways = window.matchMedia('(orientation: landscape)')
    const measure = () => {
      const w = stage.clientWidth
      const h = stage.clientHeight
      if (!w || !h) return
      const land = sideways.matches
      setBox((b) => (b.w === w && b.h === h && b.land === land ? b : { w, h, land }))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(stage)
    sideways.addEventListener('change', measure)
    return () => {
      ro.disconnect()
      sideways.removeEventListener('change', measure)
    }
  }, [])

  useEffect(() => {
    let raf = 0
    let seq = 0
    let frame = 0
    const icons = ITEM_IDS.map((id) => itemCanvas(id))
    // What is on screen now, so the DOM is written only on a change.
    const s = {
      on: false,
      race: null as Race | null,
      phase: -1,
      // the item window
      spin: false,
      free: 0,
      freeT: 0,
      reelTick: 0,
      item: null as ItemId | null,
      count: -1,
      active: -1,
      shield: false,
      wax: -1,
      mudT: -1,
      // laps and the clock
      lap: -1,
      laps: -1,
      myLap: 0,
      maxLap: 0,
      lapStart: 0,
      best: 0,
      splitUntil: -1,
      final: false,
      d0: -1,
      d1: -1,
      d2: -1,
      d3: -1,
      d4: -1,
      low: false,
      // place
      rank: 0,
      balloons: -1,
      hits: -1,
      // driving
      mph: -1,
      drift: 0,
      driftStep: -1,
      driftLevel: -1,
      wrong: false,
      warn: false,
      boost: false,
      waxOn: false,
      mud: -1,
      // the middle of the screen
      want: -1,
      cKey: 0,
      cText: '',
      bannerT: 0,
      hitSeq: 0,
      trickSeq: 0,
      trickK: 0,
      trickUntil: -1,
      trickShown: 0,
      toastUntil: -1,
      toastSeq: 0,
      toastBy: -1,
      toastHow: '' as string,
      rocket: false,
      spun: false,
      card: null as { title: string; where: string } | null,
      // the map
      course: null as Course | null,
      mapSize: 0,
      mapBig: false,
      reelSize: 0,
    }
    const rowRank = new Int8Array(8)
    const rowFlag = new Int8Array(8)
    const rowBall = new Int8Array(8)
    const scale: MapScale = { ox: 0, oz: 0, k: 1 }
    let base: HTMLCanvasElement | null = null
    const tokens: (HTMLCanvasElement | null)[] = []

    const show = (el: HTMLElement | null, on: boolean) => {
      if (el) el.style.display = on ? '' : 'none'
    }
    const flag = (el: HTMLElement | null, key: string, on: boolean) => {
      if (el) el.dataset[key] = on ? '1' : '0'
    }
    const pop = (item: ItemId) => {
      const g = ghost.current
      if (!g) return
      g.src = itemIcon(item)
      replay(g, 'go')
    }
    const digit = (i: number, v: number) => {
      const el = digits.current[i]
      if (el) el.textContent = DIGIT[v]
    }

    const newRace = (race: Race) => {
      s.race = race
      s.phase = -1
      s.spin = false
      s.item = null
      s.count = -1
      s.active = -1
      s.shield = false
      s.wax = -1
      s.mudT = -1
      s.lap = -1
      s.laps = -1
      s.myLap = 0
      s.maxLap = 0
      s.lapStart = 0
      s.best = 0
      s.splitUntil = -1
      s.final = false
      s.d0 = s.d1 = s.d2 = s.d3 = s.d4 = -1
      s.low = false
      s.rank = 0
      s.balloons = -1
      s.hits = -1
      s.mph = -1
      s.drift = 0
      s.driftStep = -1
      s.driftLevel = -1
      s.want = -1
      s.hitSeq = app.hud.hitSeq
      s.trickSeq = app.hud.trickSeq
      s.trickK = 0
      s.trickUntil = -1
      s.trickShown = 0
      if (trick.current) trick.current.dataset.k = '0'
      s.toastUntil = -1
      s.rocket = false
      s.spun = false
      s.course = null
      rowRank.fill(-1)
      rowFlag.fill(-1)
      rowBall.fill(-1)
      tokens.length = 0
      const w = win.current
      if (w) {
        w.dataset.state = 'empty'
        w.dataset.active = '0'
        w.classList.remove('land')
      }
      ghost.current?.classList.remove('go')
      if (itemName.current) itemName.current.textContent = ''
      if (itemNote.current) itemNote.current.textContent = ''
      show(count.current, false)
      flag(chipShield.current, 'on', false)
      flag(chipWax.current, 'on', false)
      flag(chipMud.current, 'on', false)
      flag(lapBox.current, 'final', false)
      flag(lapBox.current, 'low', false)
      flag(drift.current, 'on', false)
      setRoster(race.karts.map((k) => ({ id: k.id, char: k.char, you: k.id === app.me })))
      setBattle(race.setup.mode === 'battle')
      setSplit(null)
      setCenter(NONE)
    }

    const itemWindow = (race: Race, me: Kart) => {
      const w = win.current
      if (!w) return
      if (me.rouletteT > 0) {
        if (!s.spin) {
          s.spin = true
          s.free = (race.tick * 7) % ITEM_IDS.length
          s.freeT = me.rouletteT
          s.reelTick = race.tick
          // Used on the way into a box: the old one still leaves the window.
          if (s.item) pop(s.item)
          s.item = null
          s.count = -1
          s.active = -1
          w.dataset.state = 'spin'
          w.dataset.active = '0'
          w.classList.remove('land')
          show(count.current, false)
          if (itemName.current) itemName.current.textContent = ''
          if (itemNote.current) itemNote.current.textContent = ''
        }
        const cv = reel.current
        const dt = Math.max(0, Math.min(6, race.tick - s.reelTick))
        s.reelTick = race.tick
        if (!cv) return
        if (me.rouletteItem) {
          const q = Math.min(1, me.rouletteT / TUNING.rouletteT)
          // How far it rolls is the game's number (app.hud.reelTravel: never a whole turn of the
          // nine icons, so the reel cannot start on the one it will stop on), because the game
          // counts the reel's ticking from the same sum.
          const travel = app.hud.reelTravel
          drawReel(cv.getContext('2d')!, cv.width, ITEM_IDS.indexOf(me.rouletteItem) + travel * Math.pow(q, REEL_EASE), (travel * REEL_EASE * Math.pow(q, REEL_EASE - 1)) / TUNING.rouletteT, icons)
        } else {
          // Nobody has said what is coming (a network guest for the moment before the host's
          // next report): the reel keeps its own count, never stops on an icon it would then
          // have to swap, and what arrives lands on the flash.
          s.freeT = Math.max(1, s.freeT - dt)
          if (Math.abs(me.rouletteT - s.freeT) > 9) s.freeT = me.rouletteT
          const v = 0.1 + 0.5 * Math.min(1, s.freeT / TUNING.rouletteT)
          s.free -= v * dt
          if (s.free < 0) s.free += ITEM_IDS.length
          drawReel(cv.getContext('2d')!, cv.width, s.free, v, icons)
        }
        return
      }
      const item = me.item
      const landed = s.spin
      s.spin = false
      if (item !== s.item || landed) {
        const prev = s.item
        s.item = item
        s.count = -1
        s.active = -1
        if (item) {
          if (held.current) held.current.src = itemIcon(item)
          if (itemName.current) itemName.current.textContent = ITEM_NAMES[item]
          w.dataset.state = 'held'
          replay(w, 'land')
        } else {
          w.dataset.state = 'empty'
          w.classList.remove('land')
          if (itemName.current) itemName.current.textContent = ''
          if (prev) pop(prev)
        }
      }
      // A triple counts down; suds circling the kart count as what is left of theirs.
      const circling = item === 'suds3' && me.itemN === 0
      const n = !item ? 0 : circling ? me.orbit : item === 'shine3' || item === 'suds3' ? me.itemN : 0
      if (n !== s.count) {
        if (item && n > 0 && s.count > n) pop(item)
        s.count = n
        const c = count.current
        if (c) {
          c.textContent = NUM[n]
          c.style.display = n > 0 ? '' : 'none'
          if (n > 0) replay(c, 'bump')
        }
      }
      const active = !item ? 0 : me.trailing ? 1 : circling && me.orbit > 0 ? 2 : 0
      if (active !== s.active) {
        s.active = active
        w.dataset.active = NUM[active]
        if (itemNote.current) itemNote.current.textContent = active === 1 ? 'LET GO TO DROP' : active === 2 ? 'CIRCLING YOU' : ''
      }
    }

    const drawMap = (race: Race, me: Kart) => {
      const cv = map.current
      const course = app.course
      if (!cv || !course) return
      const g = cv.getContext('2d')!
      const size = cv.width
      if (course !== s.course || size !== s.mapSize) {
        s.course = course
        s.mapSize = size
        // On the small map the faces are drawn larger for its size, or they are specks.
        s.mapBig = root.current?.dataset.size === 's'
        base = document.createElement('canvas')
        base.width = size
        base.height = size
        drawCourse(base.getContext('2d')!, course, size, scale)
      }
      g.setTransform(1, 0, 0, 1, 0, 0)
      g.clearRect(0, 0, size, size)
      if (base) g.drawImage(base, 0, 0)
      const karts = race.karts
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < karts.length; i++) {
          const k = karts[i]
          const you = k === me
          if (k.out || (pass === 1) !== you) continue
          const x = scale.ox + k.x * scale.k
          const y = scale.oz + k.z * scale.k
          const r = size * (s.mapBig ? (you ? 0.112 : 0.078) : you ? 0.088 : 0.06)
          if (you) {
            // Which way you face: forward is (sin yaw, cos yaw), and +z is down the page.
            const fx = Math.sin(k.yaw)
            const fz = Math.cos(k.yaw)
            g.setTransform(fx, fz, -fz, fx, x, y)
            g.beginPath()
            g.moveTo(r * 1.95, 0)
            g.lineTo(r * 0.5, -r * 0.95)
            g.lineTo(r * 0.5, r * 0.95)
            g.closePath()
            g.fillStyle = '#ffd21f'
            g.fill()
            g.lineWidth = size * 0.014
            g.strokeStyle = '#0b1638'
            g.stroke()
            g.setTransform(1, 0, 0, 1, 0, 0)
          }
          let t = tokens[i]
          if (!t) {
            const a = art[k.char]
            const img = atlas(a.url)
            if (img.complete && img.naturalWidth > 0) t = tokens[i] = makeToken(img, a, ROSTER[k.char].tint, you)
          }
          if (t) g.drawImage(t, x - r, y - r, r * 2, r * 2)
          else {
            g.beginPath()
            g.arc(x, y, r * 0.8, 0, Math.PI * 2)
            g.fillStyle = ROSTER[k.char].tint
            g.fill()
            g.lineWidth = size * 0.012
            g.strokeStyle = '#0b1638'
            g.stroke()
          }
        }
      }
    }

    const loop = () => {
      raf = requestAnimationFrame(loop)
      const h = app.hud
      const race = app.race
      const me = race && app.me >= 0 ? race.karts[app.me] : null
      const on = h.on && !!me
      if (on !== s.on) {
        s.on = on
        show(root.current, on)
        if (!on) s.race = null
      }
      if (!on || !race || !me) return
      frame++
      if (race !== s.race) newRace(race)
      const el = root.current
      const isBattle = race.setup.mode === 'battle'

      // The gauges wait for the track's name card to go: it lies across the same corner.
      const phase = race.phase === 'intro' || (race.phase === 'countdown' && h.card) ? 0 : me.finished || me.out || race.phase === 'finished' ? 3 : race.phase === 'countdown' ? 1 : 2
      if (phase !== s.phase) {
        s.phase = phase
        if (el) el.dataset.phase = PHASE[phase]
      }

      itemWindow(race, me)

      // What is working for you (a shield, hot wax) or against you (mud), each with its time left.
      if (me.shield !== s.shield) {
        s.shield = me.shield
        flag(chipShield.current, 'on', me.shield)
      }
      const waxStep = me.waxT > 0 ? Math.max(1, Math.ceil((me.waxT / TUNING.waxT) * 24)) : 0
      if (waxStep !== s.wax) {
        s.wax = waxStep
        const c = chipWax.current
        if (c) {
          c.dataset.on = waxStep ? '1' : '0'
          c.style.setProperty('--p', TURN[Math.min(24, waxStep)])
        }
      }
      const mudStep = me.mudT > 0 ? Math.max(1, Math.ceil((me.mudT / TUNING.mudT) * 24)) : 0
      if (mudStep !== s.mudT) {
        s.mudT = mudStep
        const c = chipMud.current
        if (c) {
          c.dataset.on = mudStep ? '1' : '0'
          c.style.setProperty('--p', TURN[Math.min(24, mudStep)])
        }
      }

      // The running order: each racer's row slides to its place.
      const karts = race.karts
      for (let i = 0; i < karts.length && i < 8; i++) {
        const k = karts[i]
        const row = rows.current[i]
        if (!row) continue
        if (rowRank[i] !== k.rank) {
          rowRank[i] = k.rank
          row.style.transform = ROW_Y[Math.max(0, Math.min(7, k.rank - 1))]
        }
        const f = (k.out ? 1 : 0) | (k.finished ? 2 : 0)
        if (rowFlag[i] !== f) {
          rowFlag[i] = f
          row.dataset.out = k.out ? '1' : '0'
          row.dataset.fin = k.finished ? '1' : '0'
        }
        if (isBattle && rowBall[i] !== k.balloons) {
          rowBall[i] = k.balloons
          row.dataset.b = NUM[Math.max(0, Math.min(3, k.balloons))]
        }
      }

      // Laps, and a split when one ends. The race keeps each lap's start for the karts it runs;
      // for a network guest's, the tick the lap number was seen to change is as near as it gets.
      if (me.lap !== s.myLap) {
        if (me.lap > s.maxLap) {
          const now = race.authority ? me.lapStart : race.raceTick
          // (A lap that went by unseen, in a tab left in the background, has no time to show.)
          if (s.maxLap >= 1 && me.lap === s.maxLap + 1 && !isBattle) {
            const t = now - s.lapStart
            const before = s.best
            if (!before || t < before) s.best = t
            const d = before ? t - before : 0
            setSplit({ key: ++seq, lap: s.maxLap, time: lapClock(t), delta: before ? `${d <= 0 ? '-' : '+'}${(Math.abs(d) / 60).toFixed(2)}` : '', kind: !before ? 'first' : d <= 0 ? 'best' : 'slow' })
            s.splitUntil = race.raceTick + 230
          }
          s.maxLap = me.lap
          s.lapStart = now
        }
        s.myLap = me.lap
      }
      if (s.splitUntil >= 0 && race.raceTick > s.splitUntil) {
        s.splitUntil = -1
        setSplit(null)
      }
      if (h.lap !== s.lap) {
        s.lap = h.lap
        if (lapN.current) {
          lapN.current.textContent = NUM[h.lap]
          replay(lapN.current, 'bump')
        }
      }
      if (h.laps !== s.laps) {
        s.laps = h.laps
        if (lapOf.current) lapOf.current.textContent = NUM[h.laps]
      }
      const final = !isBattle && h.laps > 1 && h.lap >= h.laps && !me.finished
      if (final !== s.final) {
        s.final = final
        flag(lapBox.current, 'final', final)
      }
      // The clock, a digit at a time: minutes, seconds, hundredths (a battle shows the time left, to the second).
      const cs = isBattle ? Math.ceil(h.timeLeft) * 100 : Math.round((h.ticks / 60) * 100)
      const mins = Math.min(9, Math.floor(cs / 6000))
      const secs = Math.floor((cs % 6000) / 100)
      const hund = cs % 100
      if (mins !== s.d0) digit(0, (s.d0 = mins))
      if (Math.floor(secs / 10) !== s.d1) digit(1, (s.d1 = Math.floor(secs / 10)))
      if (secs % 10 !== s.d2) digit(2, (s.d2 = secs % 10))
      if (!isBattle) {
        if (Math.floor(hund / 10) !== s.d3) digit(3, (s.d3 = Math.floor(hund / 10)))
        if (hund % 10 !== s.d4) digit(4, (s.d4 = hund % 10))
      }
      const low = isBattle && race.phase === 'racing' && h.timeLeft < 30
      if (low !== s.low) {
        s.low = low
        flag(lapBox.current, 'low', low)
      }

      // Place.
      if (me.rank !== s.rank) {
        const r = rank.current
        if (r) {
          const n = r.querySelectorAll('.n')
          const sfx = r.querySelectorAll('.s')
          for (let i = 0; i < n.length; i++) n[i].textContent = NUM[me.rank]
          for (let i = 0; i < sfx.length; i++) sfx[i].textContent = SUFFIX[Math.min(8, me.rank)]
          r.querySelector('.fill')?.setAttribute('fill', RANK_FILL[Math.min(8, me.rank)])
          r.dataset.dir = s.rank === 0 ? '' : me.rank < s.rank ? 'up' : 'down'
          if (s.rank !== 0) replay(r, 'bump')
        }
        s.rank = me.rank
      }
      if (isBattle) {
        if (me.balloons !== s.balloons) {
          s.balloons = me.balloons
          if (mine.current) mine.current.dataset.b = NUM[Math.max(0, Math.min(3, me.balloons))]
        }
        if (me.hits !== s.hits) {
          s.hits = me.hits
          if (hits.current) {
            hits.current.textContent = NUM[Math.min(199, me.hits)]
            if (me.hits > 0) replay(hits.current, 'bump')
          }
        }
      }

      // Speed, and the drift's charge in the colours of its sparks.
      const mph = Math.min(199, Math.round(Math.abs(me.speed) * MPH))
      if (mph !== s.mph) {
        s.mph = mph
        if (speed.current) speed.current.textContent = NUM[mph]
      }
      const drifting = me.drift !== 0 && !me.finished
      if (drifting) {
        const step = Math.min(40, Math.floor((me.driftCharge / TUNING.driftLevel2) * 40))
        if (step !== s.driftStep) {
          s.driftStep = step
          if (driftFill.current) driftFill.current.style.transform = FILL[step]
        }
        if (me.driftLevel !== s.driftLevel) {
          s.driftLevel = me.driftLevel
          if (drift.current) drift.current.dataset.l = NUM[me.driftLevel]
        }
        if (s.drift !== 1) {
          s.drift = 1
          if (drift.current) drift.current.dataset.on = '1'
        }
      } else if (s.drift === 1) {
        // Let go: with sparks up it fires, without it just goes.
        s.drift = 0
        s.driftStep = -1
        if (drift.current) drift.current.dataset.on = s.driftLevel > 0 ? '2' : '0'
        s.driftLevel = -1
      }

      if (h.warn !== s.warn) {
        s.warn = h.warn
        show(warn.current, h.warn)
      }
      if (h.boost !== s.boost) {
        s.boost = h.boost
        flag(boost.current, 'on', h.boost)
      }
      if (h.wax !== s.waxOn) {
        s.waxOn = h.wax
        flag(wax.current, 'on', h.wax)
      }
      const mudLevel = Math.round(h.mud * 10)
      if (mudLevel !== s.mud) {
        const m = mud.current
        if (m) {
          if (mudLevel > 0 && s.mud <= 0) replay(m, 'splat')
          m.style.opacity = FADE[mudLevel]
          m.dataset.on = mudLevel > 0 ? '1' : '0'
        }
        s.mud = mudLevel
      }

      // Off the line under boost: the start was timed right.
      if (race.phase === 'racing' && race.raceTick < 20 && me.boostT > 0 && !s.rocket) {
        s.rocket = true
        s.toastBy = -1
        s.toastHow = 'rocket'
        s.toastUntil = race.tick + 140
        s.toastSeq++
      }
      // Who hit you, and with what: the game keeps the latest hit and counts them. (The race's
      // own list of events is wiped every tick, and two ticks can pass between two frames.)
      if (h.hitSeq !== s.hitSeq) {
        s.hitSeq = h.hitSeq
        s.toastBy = h.hitBy
        s.toastHow = h.hitHow
        s.toastUntil = race.tick + 100
        s.toastSeq++
      }
      // A spin with no hit behind it: say so anyway.
      const spun = me.spinT > 0
      if (spun && !s.spun && s.toastUntil < race.tick + 50) {
        s.toastBy = -1
        s.toastHow = 'hazard'
        s.toastUntil = race.tick + 80
        s.toastSeq++
      }
      s.spun = spun

      // Ramps: the button to press while a trick can be called, then the trick, then its boost.
      if (h.trickSeq !== s.trickSeq) {
        s.trickSeq = h.trickSeq
        s.trickK = h.trick === 2 ? 3 : 2
        s.trickUntil = race.tick + (h.trick === 2 ? 75 : 50)
        s.trickShown = -1
      }
      // (Facing the wrong way, WRONG WAY is what needs saying, and it lies where the shout would:
      // a shout it cuts short does not come back after it.)
      if (h.wrongWay) s.trickUntil = -1
      // (Nor does the button's prompt pulse on behind the pause menu.)
      const trickK = h.wrongWay ? 0 : race.tick < s.trickUntil ? s.trickK : h.trickOpen && phase === 2 && !app.ui.paused ? 1 : 0
      if (trickK !== s.trickShown) {
        s.trickShown = trickK
        const t = trick.current
        if (t) {
          if (trickK > 0 && trickWord.current) trickWord.current.textContent = TRICK_TEXT[trickK]
          t.dataset.k = NUM[trickK]
          if (trickK > 1) replay(t, 'go')
          else t.classList.remove('go')
        }
      }

      // The middle of the screen: the start lights, the game's banner, or one of ours.
      let want = 0
      let key = 0
      if (race.phase === 'countdown' || h.count >= 0) {
        want = 1
        key = h.count < 0 ? 4 : h.count
      } else if (h.bannerT > 0 && h.banner) {
        want = 2
        // The same words again (a second hit on the same racer) is a new banner.
        if (h.bannerT > s.bannerT + 2) s.cKey = -1
        key = 1
      } else if (isBattle && race.phase === 'finished') {
        want = 4
        key = 1
      } else if (race.tick < s.toastUntil) {
        want = 3
        key = s.toastSeq
      }
      s.bannerT = h.bannerT
      // WRONG WAY. The small picture has no room for it under a toast or a banner (it lay over
      // the name of whoever had just spun you round), so there it waits for them to go.
      const wrongOn = h.wrongWay && !(small.current && want >= 2)
      if (wrongOn !== s.wrong) {
        s.wrong = wrongOn
        show(wrong.current, wrongOn)
        // (hud.css: on the small picture a long item name gives way to it.)
        flag(el, 'wrong', wrongOn)
      }
      if (want !== s.want || key !== s.cKey || (want === 2 && h.banner !== s.cText)) {
        s.want = want
        s.cKey = key
        s.cText = h.banner
        if (want === 0) setCenter(NONE)
        else if (want === 1) setCenter({ kind: 'lights', n: key })
        else if (want === 4) setCenter({ kind: 'finish', key: ++seq, text: me.rank === 1 ? 'WINNER!' : me.out ? 'BATTLE OVER' : 'TIME UP!', place: me.rank, sub: me.rank === 1 ? '' : `${me.rank}${SUFFIX[Math.min(8, me.rank)]} PLACE` })
        else if (want === 2) {
          const text = h.banner
          if (text === 'FINAL LAP!') setCenter({ kind: 'final', key: ++seq })
          else if (text === 'FINISH!' || text === 'WINNER!') setCenter({ kind: 'finish', key: ++seq, text, place: me.rank, sub: `${me.rank}${SUFFIX[Math.min(8, me.rank)]} PLACE` })
          else {
            const mudStorm = text.includes('MUD STORM')
            const got = text.startsWith('GOT ')
            const out = text === 'OUT!'
            setCenter({ kind: 'toast', key: ++seq, tone: mudStorm ? 'mud' : got ? 'good' : out ? 'bad' : 'plain', text, char: who(text, race, me.id), item: mudStorm ? 'mud' : null })
          }
        } else if (s.toastHow === 'rocket') setCenter({ kind: 'toast', key: ++seq, tone: 'good', text: 'ROCKET START!', char: null, item: null })
        else {
          const by = s.toastBy >= 0 && s.toastBy !== me.id ? race.karts[s.toastBy] : null
          const how = s.toastHow
          const item: ItemId | null = how === 'slick' ? 'slick' : how === 'suds' ? 'suds' : how === 'orbit' ? 'suds3' : how === 'seeker' ? 'seeker' : how === 'wax' ? 'wax' : how === 'mud' ? 'mud' : null
          const text = by ? `HIT BY ${by.name}!` : how === 'slick' ? 'YOUR OWN SLICK!' : how === 'suds' ? 'YOUR OWN SUDS!' : 'SPUN OUT!'
          setCenter({ kind: 'toast', key: ++seq, tone: 'bad', text, char: by ? by.char : null, item })
        }
      }
      if (h.card !== s.card) {
        s.card = h.card
        setCard(h.card)
      }

      // The map: the course drawn once, the racers on top, every other frame.
      if ((frame & 1) === 0) drawMap(race, me)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [app, art])

  const dpr = typeof window === 'undefined' ? 1 : Math.min(2, window.devicePixelRatio || 1)
  // (Not "and not paused": the gauges should not jump about behind the pause menu.)
  const touch = ui.device === 'touch'
  const fit = fitStage(box.w, box.h, touch && box.land)
  const mapPx = Math.round((fit.compact ? 7.6 : 11.5) * fit.u * dpr)
  const reelPx = Math.round((fit.compact ? 5.2 : 6.4) * fit.u * dpr)
  const cup = ui.mode === 'gp' && ui.gp ? CUPS.find((c) => c.id === ui.gp!.cup) : null
  const cardNote = cup && ui.gp ? `${cup.name}  RACE ${ui.gp.index + 1} OF ${cup.tracks.length}` : ui.mode === 'net' ? 'PLAY TOGETHER' : ''
  // With the buttons over the picture the running order has only what is left above the steering
  // pad, so its rows take their height from that.
  const rowEm = touch && box.land && !fit.compact ? orderRow(box.h, fit.u, Math.max(1, roster.length)) : 0
  const faceSize = fit.compact ? 1.65 : rowEm ? Math.min(2, rowEm * 0.9) : touch ? 1.85 : 2
  const compact = fit.compact
  useEffect(() => {
    small.current = compact
  }, [compact])

  return (
    <UnitCtx.Provider value={fit.u}>
      <div className="mc-hud" ref={root} style={{ display: 'none', fontSize: fit.u }} data-size={fit.compact ? 's' : 'm'} data-touch={touch ? 1 : 0} data-battle={battle ? 1 : 0} data-phase="intro" aria-hidden>
        {/* On the windshield. */}
        <div className="mh-speedfx" ref={boost} data-on="0">
          <i />
        </div>
        <div className="mh-waxfx" ref={wax} data-on="0">
          <i className="sheen" />
          {GLINTS.map(([left, top, size, delay], i) => (
            <i key={i} className="glint" style={{ left: `${left}%`, top: `${top}%`, fontSize: `${size}em`, animationDelay: `${delay}s` }} />
          ))}
        </div>
        <div className="mh-mud" ref={mud} data-on="0" style={{ opacity: 0 }}>
          {SPLATS.map(([left, top, size, turn, delay, shape], i) => (
            <div key={i} className="sp" style={{ left: `${left}%`, top: `${top}%`, fontSize: `${size}em`, '--turn': `${turn}deg`, '--d': `${delay}s` } as CSSProperties}>
              <i className="drip a" />
              <i className="drip b" />
              <svg viewBox="0 0 100 100" aria-hidden>
                <g fill="#6b4022" stroke="#2c1608" strokeWidth="2.6" strokeLinejoin="round">
                  {SPLAT_SHAPES[shape].dots.map(([x, y, r], j) => (
                    <circle key={j} cx={x} cy={y} r={r} />
                  ))}
                  <path d={SPLAT_SHAPES[shape].d} />
                </g>
                <path d="M36 38 C41 30 53 29 59 33 C52 33 45 37 41 44 C37 43 34 41 36 38 Z" fill="#a8774a" opacity="0.85" />
                <ellipse cx="58" cy="60" rx="11" ry="7.5" fill="#4a2a12" opacity="0.55" />
              </svg>
            </div>
          ))}
        </div>

        {/* Top left: what you hold. */}
        <div className="mh-item g g-l" ref={win} data-state="empty" data-active="0">
          <div className="box">
            <i className="rays" />
            <div className="rim">
              <div className="glass">
                <canvas className="reel" ref={reel} width={reelPx} height={reelPx} />
                <img className="held" ref={held} alt="" />
                <i className="gleam" />
                <i className="flash" />
              </div>
            </div>
            <i className="pt l" />
            <i className="pt r" />
            <img className="ghost" ref={ghost} alt="" />
            <span className="count" ref={count} style={{ display: 'none' }} />
            <span className="use" data-dev={ui.device}>
              {ui.device === 'touch' ? 'ITEM' : 'X'}
            </span>
          </div>
          <div className="tag">
            <span className="name" ref={itemName} />
            <span className="note" ref={itemNote} />
          </div>
        </div>
        <div className="mh-chips g g-l">
          <div className="chip" ref={chipShield} data-on="0" data-k="shield">
            <span className="ic">
              <img src={itemIcon('bubble')} alt="" />
            </span>
            <span className="t">SHIELD UP</span>
          </div>
          <div className="chip" ref={chipWax} data-on="0" data-k="wax">
            <span className="ic">
              <img src={itemIcon('wax')} alt="" />
            </span>
            <span className="t">HOT WAX</span>
          </div>
          <div className="chip" ref={chipMud} data-on="0" data-k="mud">
            <span className="ic">
              <img src={itemIcon('mud')} alt="" />
            </span>
            <span className="t">SLOWED</span>
          </div>
        </div>

        {/* The running order. */}
        <div className="mh-order g g-l" style={{ '--n': roster.length, '--row': rowEm ? `${rowEm.toFixed(3)}em` : undefined } as CSSProperties}>
          {roster.map((r, i) => (
            <span key={r.id} className="pos" data-p={i + 1} style={{ '--i': i } as CSSProperties}>
              <b className="o">{i + 1}</b>
            </span>
          ))}
          {roster.map((r, i) => (
            <div
              key={`${r.id}${r.char}`}
              className="row"
              data-you={r.you ? 1 : 0}
              ref={(el) => {
                rows.current[i] = el
              }}
            >
              <span className="face ok">
                <Face art={art[r.char]} face="happy" size={r.you ? faceSize * 1.16 : faceSize} ring={r.you ? '#ffd21f' : '#fff'} />
              </span>
              <span className="face no">
                <Face art={art[r.char]} face="sad" size={faceSize} ring="#8f9bb8" />
              </span>
              <i className="fin" />
              <span className="bl">
                <i />
                <i />
                <i />
              </span>
            </div>
          ))}
        </div>

        {/* Top middle: laps and the clock. */}
        <div className="mh-lapbox g g-t" ref={lapBox} data-final="0" data-low="0">
          <div className="lap">
            <i className="flag" />
            <span className="w">LAP</span>
            <b ref={lapN} />
            <span className="of">
              /<span ref={lapOf} />
            </span>
          </div>
          <div className="clock o">
            <span className="w">TIME</span>
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} className={`dg d${i}`}>
                {i === 1 && <i className="sep">:</i>}
                {i === 3 && <i className="sep">.</i>}
                <b
                  ref={(el) => {
                    digits.current[i] = el
                  }}
                />
              </span>
            ))}
          </div>
          {split && (
            <div key={split.key} className="split" data-kind={split.kind}>
              <span className="l">LAP {split.lap}</span>
              <span className="t">{split.time}</span>
              {split.kind !== 'first' && <span className="d">{split.delta}</span>}
              {split.kind === 'best' && <span className="b">BEST LAP</span>}
            </div>
          )}
        </div>

        <canvas className="mh-map g g-r" ref={map} width={mapPx} height={mapPx} />

        {/* Bottom left: your place, or in a battle your balloons. */}
        <div className="mh-rank g g-b" ref={rank}>
          <svg viewBox="0 14 250 120" aria-hidden>
            <defs>
              {RANK_STOPS.map(([a, b, c], i) => (
                <linearGradient key={i} id={`mh-rank-${i + 1}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0.08" stopColor={a} />
                  <stop offset="0.5" stopColor={b} />
                  <stop offset="0.95" stopColor={c} />
                </linearGradient>
              ))}
            </defs>
            <g transform="skewX(-9)">
              <text x="34" y="122" className="ink sh">
                <tspan className="n" />
                <tspan className="s" dx="3" />
              </text>
              <text x="34" y="114" className="ink">
                <tspan className="n" />
                <tspan className="s" dx="3" />
              </text>
              <text x="34" y="114" className="wh">
                <tspan className="n" />
                <tspan className="s" dx="3" />
              </text>
              <text x="34" y="114" className="fill" fill="url(#mh-rank-1)">
                <tspan className="n" />
                <tspan className="s" dx="3" />
              </text>
            </g>
          </svg>
        </div>
        <div className="mh-mine g g-b" ref={mine} data-b="3">
          <div className="bl">
            <i />
            <i />
            <i />
          </div>
          <div className="hits o">
            HITS <b ref={hits}>0</b>
          </div>
        </div>

        {/* Bottom right and middle: speed and the drift. */}
        <div className="mh-speed g g-b">
          <b className="o" ref={speed} />
          <span className="o">MPH</span>
        </div>
        <div className="mh-drift" ref={drift} data-on="0" data-l="0">
          <span className="w o">DRIFT</span>
          <div className="bar">
            <i className="fill" ref={driftFill} />
            <i className="mark" />
          </div>
          <span className="go o">BOOST!</span>
        </div>

        {/* The middle of the screen. */}
        <div className="mh-center">
          {center.kind === 'lights' && <StartLights n={center.n} />}
          <Banner c={center} art={art} />
        </div>
        {card && (
          <div className="mh-card">
            <div className="where">{card.where}</div>
            <div className="title o">{card.title}</div>
            {cardNote && <div className="note">{cardNote}</div>}
          </div>
        )}
        <div className="mh-wrong" ref={wrong} style={{ display: 'none' }}>
          <svg viewBox="0 0 64 64" aria-hidden>
            <path d="M18 54 V26 a14 14 0 0 1 28 0 V34" fill="none" stroke="#0b1638" strokeWidth="17" strokeLinecap="round" />
            <path d="M32 32 L46 50 L60 32 Z" fill="#0b1638" stroke="#0b1638" strokeWidth="8" strokeLinejoin="round" />
            <path d="M18 54 V26 a14 14 0 0 1 28 0 V34" fill="none" stroke="#fff" strokeWidth="9" strokeLinecap="round" />
            <path d="M34 33 L46 48 L58 33 Z" fill="#fff" />
          </svg>
          <span className="o">WRONG WAY</span>
        </div>
        {/* Beside the kart, at a ramp: what the hop button does there, and what came of it. */}
        <div className="mh-trick" ref={trick} data-k="0">
          <svg className="burst" viewBox="0 0 100 100" aria-hidden>
            <path d={BURST} />
            <path d={BURST} transform="translate(50 50) scale(0.62) translate(-50 -50)" />
          </svg>
          <span className="key">{ui.device === 'touch' ? 'DRIFT' : ui.device === 'gamepad' ? 'RB' : 'SPACE'}</span>
          <span className="t o" ref={trickWord} />
        </div>
        <div className="mh-warn" ref={warn} style={{ display: 'none' }}>
          <img src={itemIcon('seeker')} alt="" />
          <span className="o">SEEKER BEHIND YOU!</span>
        </div>
      </div>
    </UnitCtx.Provider>
  )
}
