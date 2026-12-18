// Dev only: the whole game with no sign-in, on a stand-in leaderboard kept in localStorage.
//
//   quiet=1        no race behind the menus (quicker to load)
//   manual=1       time stands still until window.__cart.step(n)
//   user=<id>      whose save (default dev); fresh=1 forgets it first
//   lb=off         no leaderboard at all
//   strict=1       inside React StrictMode, which mounts everything twice
//   ramps=<list>   this page only: give a track these jumps in place of its own, to try them in the
//                  whole game. track:at:power:gap for each, comma separated (lubbock:0.3:1:0,lubbock:0.6:1.2:14);
//                  track:at:power:gap:lat0:lat1 for a narrow one, as the viewer and track.mjs take it
//   go=<steps>     run through the menus once loaded, comma separated:
//                  start  mode:gp|battle|net  class:0|1|2  char:<id>  cup:<id>  arena:<id>
//                  open:howto|options|boards  next  back  pause  quit  skip (the intro)  step:<ticks>
//                  win (finish the race now, first; win:3 for third)  press:<up|down|left|right|confirm|back>  wait:<ms>
//
// window.__cart is the CartApp (ui, hud, race, act(), step()). window.__cartGo('win:2,next') runs
// more steps later and resolves when they are done.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@/index.css'
import { CartGame } from '../../CartGame'
import type { Action, CartApp } from '../app'
import type { BoardRow, CartBoardApi } from '../board'
import type { Nav } from '../input'
import { startCountdown } from '../sim/race'
import { TRACKS } from '../tracks'
import { TUNING } from '../tuning'
import type { ArenaId, CharId, CupId, RampDef, SpeedClass, TrackId } from '../types'
import { realNet, tabNet } from './tabnet'

const KEY = 'mightycart.dev.board.v1'

function fakeBoard(): CartBoardApi {
  const read = (): (BoardRow & { kind: string; course: string })[] => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? '[]')
    } catch {
      return []
    }
  }
  return {
    top: async (kind, course, limit) =>
      read()
        .filter((r) => r.kind === kind && r.course === course)
        .sort((a, b) => (kind === 'cup' ? b.points - a.points || a.ms - b.ms : a.ms - b.ms))
        .slice(0, limit),
    submit: async (runs) => {
      if (/BAD/.test(runs[0]?.name ?? '')) throw Object.assign(new Error('refused'), { code: 'name' })
      const all = read()
      for (const r of runs) all.push({ id: r.id, name: r.name, char: r.char, speedClass: r.speedClass, ms: r.ms, points: r.points, at: new Date().toISOString(), kind: r.kind, course: r.course })
      localStorage.setItem(KEY, JSON.stringify(all))
    },
  }
}

export function startGame(root: HTMLElement, q: URLSearchParams): void {
  const user = q.get('user') || 'dev'
  if (q.get('fresh') === '1') {
    try {
      localStorage.removeItem(`mightycart.save.v1.${user}`)
      localStorage.removeItem(KEY)
    } catch {
      // No storage: nothing to forget.
    }
  }
  // Jumps to try, in place of a track's own. Courses are built from TRACKS when a race loads, so
  // changing the definition here, before anything has, is enough.
  const tried = new Map<TrackId, RampDef[]>()
  for (const part of (q.get('ramps') ?? '').split(',').filter(Boolean)) {
    const [id, at, power, gap, lat0, lat1] = part.split(':')
    if (!TRACKS[id as TrackId]) continue
    const list = tried.get(id as TrackId) ?? []
    const ramp: RampDef = { at: Number(at), power: Number(power || 1), gap: Number(gap || 0) }
    if (lat0 !== undefined && lat1 !== undefined) ramp.lat = [Number(lat0), Number(lat1)]
    list.push(ramp)
    tried.set(id as TrackId, list)
  }
  for (const [id, ramps] of tried) TRACKS[id] = { ...TRACKS[id]!, ramps }
  const game = <CartGame userId={user} userName={q.get('name') ?? 'DEV'} board={q.get('lb') === 'off' ? undefined : fakeBoard()} net={q.get('net') === 'supabase' ? realNet('dev-check') : tabNet()} netDirect={q.get('relay') !== '1'} quiet={q.get('quiet') === '1'} manual={q.get('manual') === '1'} debug />
  createRoot(root).render(q.get('strict') === '1' ? <StrictMode>{game}</StrictMode> : game)

  const w = window as unknown as { __cart?: CartApp; __cartScript?: string; __cartGo?: (steps: string) => Promise<void> }
  const wait = (ok: () => boolean) =>
    new Promise<void>((res) => {
      const poll = () => (ok() ? res() : setTimeout(poll, 30))
      poll()
    })
  // The same steps from a script, any time: await window.__cartGo('win:2,next')
  const run = async (steps: string[]) => {
    w.__cartScript = 'running'
    await wait(() => !!w.__cart && w.__cart.ui.screen !== 'loading')
    const app = w.__cart!
    for (const s of steps) {
      const [verb, arg] = s.split(':')
      let a: Action | null = null
      if (verb === 'start') a = { t: 'start' }
      else if (verb === 'mode') a = { t: 'mode', mode: arg as 'gp' | 'battle' | 'net' }
      else if (verb === 'class') a = { t: 'class', c: Number(arg) as SpeedClass }
      else if (verb === 'char') a = { t: 'char', c: arg as CharId }
      else if (verb === 'cup') a = { t: 'cup', cup: arg as CupId }
      else if (verb === 'arena') a = { t: 'arena', arena: arg as ArenaId }
      else if (verb === 'open') a = { t: 'open', screen: arg as 'howto' | 'options' | 'boards' }
      else if (verb === 'next') a = { t: 'next' }
      else if (verb === 'back') a = { t: 'back' }
      else if (verb === 'pause') a = { t: 'pause' }
      else if (verb === 'quit') a = { t: 'quit' }
      else if (verb === 'press') app.press(arg as Nav)
      else if (verb === 'wait') await new Promise((r) => setTimeout(r, Number(arg)))
      else if (verb === 'skip' && app.race) {
        startCountdown(app.race)
        app.race.phaseT = TUNING.countdownT - 2
      } else if (verb === 'step') app.step(Number(arg))
      else if (verb === 'win' && app.race) {
        // Put every kart over the line in grid order with the player first, or in the place given (win:3).
        const race = app.race
        const order = race.karts.map((k) => k.id).filter((id) => id !== app.me)
        order.splice(Math.max(0, Math.min(order.length, Number(arg || 1) - 1)), 0, app.me)
        order.forEach((id, i) => {
          const k = race.karts[id]
          k.finished = true
          k.finishTick = race.raceTick + 3000 + i * 90
          k.lap = race.setup.laps + 1
          k.progress = 1e6 - i
          if (!race.finishOrder.includes(id)) race.finishOrder.push(id)
        })
        race.holdT = 9999
        app.step(3)
      }
      if (a) app.act(a)
      await new Promise((r) => setTimeout(r, 60))
    }
    w.__cartScript = 'done'
  }
  w.__cartGo = (steps) => run(steps.split(',').filter(Boolean))
  const steps = (q.get('go') ?? '').split(',').filter(Boolean)
  if (steps.length) void run(steps)
}
