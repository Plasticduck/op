// Dev only: a track with six CPU karts on it and nothing else, for looking at the renderer
// without the menus. http://localhost:<port>/dev/cart.html?view=1&track=lubbock&cam=chase
//
//   track=<id> | arena=<id>   what to show (default lubbock)
//   cam=chase|tv|orbit|intro|bird   the camera (default chase); bird looks down on the whole course
//   kart=<n>                  which kart it follows (default 0)
//   class=0|1|2  seed=<n>
//   skip=<ticks>              run the race this far before the first frame (default 240)
//   at=<0..1>                 then put the followed kart at this fraction of the lap
//   manual=1                  time stands still until window.__cartView.step(n)
//   ramps=0.3:1:0,0.6:1.2:16  try jumps on this track: at:power:gap for each, or at:power:gap:lat0:lat1
//                             for a narrow one (see RampDef; the same as track.mjs --ramps)
//   props=town.gas_station:0.3:12,windmill:0.5:-20:1.5:3:0.02
//                             try scenery on it: kind:at:off, then optionally :scale:count:step
//                             (see PropDef; off is metres from the road's edge, negative on the right)
//
// window.__cartView (scripts/cart/tour.mjs drives it):
//   ready, race, view, course, stats()
//   step(n)             run n ticks and draw
//   intro(t)            the introduction's camera at t (0..1): the two scenic shots, then the swoop
//                       down to the grid from 0.58 on (meant for a race still on its grid: skip=0)
//   goto(frac, lat?)    put the followed kart on the road at a fraction of the lap (lat -1..1 across
//                       it), at racing speed, and let it settle for half a second
//   camera(kind)        'chase' | 'tv' | 'orbit' | 'bird'
//   free(pos, look)     a camera at [x, y, z] looking at [x, y, z]
//   look(frac, opts)    a camera beside the road at a fraction of the lap: opts.side (metres left of
//                       the centre line, default 0), opts.up (default 3), opts.back (metres back
//                       along the lap, default 14), looking down the road
import { buildArenaCourse, buildTrackCourse, SAMPLE_STEP } from '../sim/course'
import { placeKart } from '../sim/kart'
import { createRace, stepRace } from '../sim/race'
import { ARENAS, TRACKS } from '../tracks'
import { CHAR_IDS, DT } from '../types'
import type { ArenaId, PropDef, RampDef, SpeedClass, TrackId } from '../types'
import { View } from '../render/view'
import type { CameraMode } from '../render/view'

export async function startViewer(root: HTMLElement, q: URLSearchParams): Promise<void> {
  const canvas = document.createElement('canvas')
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block'
  root.appendChild(canvas)
  const view = await View.create(canvas)
  const arenaId = q.get('arena') as ArenaId | null
  const trackId = (q.get('track') ?? 'lubbock') as TrackId
  // Jumps from the address are added to a copy of the track: the track's own file is left alone.
  const extra: RampDef[] = (q.get('ramps') ?? '')
    .split(',')
    .filter(Boolean)
    .map((r) => r.split(':').map(Number))
    .map(([at, power, gap, lat0, lat1]) => ({ at, power: power || 1, gap: gap || 0, ...(lat1 !== undefined ? { lat: [lat0, lat1] as [number, number] } : {}) }))
  // Scenery from the address, the same way.
  const stood: PropDef[] = (q.get('props') ?? '')
    .split(',')
    .filter(Boolean)
    .map((p) => p.split(':'))
    .map(([kind, at, off, scale, count, step]) => ({ kind: kind as PropDef['kind'], at: Number(at), off: Number(off), scale: Number(scale) || 1, count: Number(count) || 1, step: Number(step) || 0.01 }))
  const own = TRACKS[trackId]!
  const trackDef = extra.length || stood.length ? { ...own, ramps: [...(own.ramps ?? []), ...extra], props: [...(own.props ?? []), ...stood] } : own
  const course = arenaId ? buildArenaCourse(ARENAS[arenaId]!) : buildTrackCourse(trackDef)
  view.setCourse(course)
  const race = createRace(
    {
      mode: arenaId ? 'battle' : 'race',
      track: trackId,
      arena: arenaId ?? undefined,
      speedClass: Number(q.get('class') ?? 1) as SpeedClass,
      laps: 3,
      seed: Number(q.get('seed') ?? 1),
      racers: CHAR_IDS.map((char) => ({ char, control: 'cpu' as const, slot: -1, name: char.toUpperCase() })),
    },
    course,
  )
  view.setRace(race)
  const kart = Number(q.get('kart') ?? 0)
  const out = { x: 0, y: 0, z: 0, yaw: 0 }

  const bird = (): CameraMode => {
    const cx = (course.minX + course.maxX) / 2
    const cz = (course.minZ + course.maxZ) / 2
    // A course's box runs well past a track's road; an arena's is its walls plus a margin, so its own size is the guide.
    const span = course.arena ? Math.max(course.arena.halfW, course.arena.halfD) * 2.6 : Math.max(course.maxX - course.minX, course.maxZ - course.minZ) - 150
    // A little south of straight down, so buildings show their fronts.
    return { kind: 'free', kart, pos: [cx, span * 0.78, cz + span * 0.42], look: [cx, 0, cz] }
  }
  let mode: CameraMode = { kind: 'chase', kart }
  const setCamera = (kind: string) => {
    if (kind === 'bird') mode = bird()
    else if (kind === 'intro') mode = { kind: 'intro', kart, t: Number(q.get('t') ?? 0.3) }
    else mode = { kind: kind === 'tv' || kind === 'orbit' ? kind : 'chase', kart }
  }
  setCamera(q.get('cam') ?? 'chase')

  const tick = () => {
    stepRace(race)
    for (const k of race.karts) {
      view.fx(k)
      k.fx = 0
    }
    view.capture(race)
  }
  const step = (n: number) => {
    // Frames are drawn over the last stretch so smoothed things (the camera, particles) are where they belong.
    for (let i = 0; i < n; i++) {
      tick()
      if (n - i <= 120) view.frame(race, 1, DT, mode)
    }
    if (n <= 0) view.frame(race, 1, 0, mode)
  }
  const goto = (frac: number, lat = 0) => {
    if (course.kind !== 'track') return
    const k = race.karts[kart]
    const i = course.indexAt(frac)
    course.at(i, lat * course.hw[i] * 0.8, out)
    placeKart(course, k, out.x, out.z, out.yaw)
    k.idx = i
    k.safeIdx = i
    k.speed = race.top * 0.8
    k.spinT = 0
    k.rescueT = 0
    step(30)
  }
  const resize = () => view.resize(root.clientWidth, root.clientHeight)
  resize()
  window.addEventListener('resize', resize)
  for (let i = 0; i < Number(q.get('skip') ?? 240); i++) tick()
  if (q.get('at')) goto(Number(q.get('at')))

  const manual = q.get('manual') === '1'
  let last = performance.now()
  let acc = 0
  const api = {
    ready: false,
    race,
    view,
    course,
    step,
    goto,
    camera(kind: string) {
      setCamera(kind)
      step(0)
    },
    free(pos: [number, number, number], look: [number, number, number]) {
      mode = { kind: 'free', kart, pos, look }
      step(0)
    },
    intro(t: number) {
      mode = { kind: 'intro', kart, t }
      step(0)
    },
    look(frac: number, opts: { side?: number; up?: number; back?: number } = {}) {
      if (course.kind !== 'track') return
      const i = course.indexAt(frac)
      course.at(i - (opts.back ?? 14) / SAMPLE_STEP, opts.side ?? 0, out)
      const pos: [number, number, number] = [out.x, out.y + (opts.up ?? 3), out.z]
      course.at(i + 10, 0, out)
      mode = { kind: 'free', kart, pos, look: [out.x, out.y + 1, out.z] }
      step(0)
    },
    stats: () => view.stats(),
  }
  ;(window as unknown as { __cartView: typeof api }).__cartView = api
  const loop = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000)
    last = now
    if (!manual) {
      acc += dt
      while (acc >= DT) {
        tick()
        acc -= DT
      }
    }
    view.frame(race, manual ? 1 : acc / DT, manual ? 0 : dt, mode)
    api.ready = true
    requestAnimationFrame(loop)
  }
  requestAnimationFrame(loop)
}
