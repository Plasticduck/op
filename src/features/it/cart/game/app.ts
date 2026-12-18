// The game itself, without React: the loop, the screens, a Grand Prix's bookkeeping, sound,
// and the numbers the HUD shows. The page mounts <CartGame>, which makes one of these on its
// canvas and draws the menus from `ui` and the HUD from `hud`.
import type { CartAudio, EngineState, SongId } from './audio/types'
import { createCartAudio } from './audio'
import { runId } from './board'
import type { BoardKind, BoardRow, CartBoardApi, CartRun } from './board'
import { createInput } from './input'
import type { CartInput, InputDevice, Nav } from './input'
import type { CameraMode } from './render/view'
import { View } from './render/view'
import { SHORT_NAME } from './roster'
import { loadSave, storeSave } from './save'
import { buildArenaCourse, buildTrackCourse } from './sim/course'
import type { Course } from './sim/course'
import { makeRng } from './sim/mathx'
import { createRace, finalOrder, startCountdown, stepRace } from './sim/race'
import type { Race } from './sim/race'
import { ARENAS, CUPS, TRACKS } from './tracks'
import { GP_POINTS, TUNING } from './tuning'
import { CHAR_IDS, DT, FX } from './types'
import type { ArenaId, CharId, CupId, Kart, RaceEvent, RaceSetup, SaveData, SpeedClass, TrackId } from './types'

export type Screen = 'loading' | 'title' | 'mode' | 'class' | 'char' | 'cup' | 'arena' | 'lobby' | 'race' | 'results' | 'standings' | 'podium' | 'entry' | 'boards' | 'options' | 'howto' | 'failed'
export type GameMode = 'gp' | 'battle' | 'net'

export interface ResultRow {
  char: CharId
  name: string
  you: boolean
  rank: number
  /** Finish time in ticks; 0 if it did not finish. */
  ticks: number
  /** Points won in this race. */
  points: number
  /** Grand Prix total after it. */
  total: number
  balloons: number
  hits: number
}

export interface GpState {
  cup: CupId
  /** 0..3: the race being run or just run. */
  index: number
  /** The six racers, in the order of the next grid. */
  grid: CharId[]
  points: Record<CharId, number>
  paces: Partial<Record<CharId, number>>
  /** The player's finish times so far, in ticks (0 for a race not finished). */
  times: number[]
  /** The player's place in each race so far. */
  places: number[]
}

export interface UiState {
  screen: Screen
  /** The screen to go back to from options, how-to and the boards. */
  from: Screen
  mode: GameMode
  speedClass: SpeedClass
  char: CharId
  cup: CupId | null
  arena: ArenaId | null
  track: TrackId | null
  gp: GpState | null
  results: ResultRow[] | null
  /** The cup's final table, on the podium. */
  final: ResultRow[] | null
  paused: boolean
  device: InputDevice
  padConnected: boolean
  muted: boolean
  audioLocked: boolean
  fullscreen: boolean
  save: SaveData
  /** The name entry: what is being posted, and what came of it. */
  entry: { status: 'ask' | 'sending' | 'refused' | 'failed' | 'done'; message: string } | null
  /** Whether there is a leaderboard at all. */
  hasBoard: boolean
  /** A new best time on this track, in ticks (shown on the results). */
  newBest: number
  error: string | null
  /** The first loading screen: how much of what the game needs has arrived, 0 to 1. */
  loaded: number
}

/** How the player was last hit: what a 'hit' event says, or '' before the first. */
export type HitHow = Extract<RaceEvent, { t: 'hit' }>['how'] | ''

/**
 * What the HUD shows. Changed in place as the game runs; the HUD reads it on its own clock,
 * which is not the simulation's: two ticks can pass between two of its looks. So anything that
 * happens in one tick is left here as a counter that goes up (`hitSeq`, `trickSeq`), never as
 * something the HUD would have to catch in the act. (The place, the item and the drift the HUD
 * reads from the player's kart itself.)
 */
export interface HudModel {
  on: boolean
  battle: boolean
  lap: number
  laps: number
  ticks: number
  /** -1 none; 3, 2, 1; 0 is GO. */
  count: number
  banner: string
  bannerT: number
  wrongWay: boolean
  mud: number
  boost: boolean
  wax: boolean
  /** The track's name card, during the intro. */
  card: { title: string; where: string } | null
  /** Seconds left in a battle. */
  timeLeft: number
  /** A seeker sponge is after you. */
  warn: boolean
  /** The latest hit on the player: who did it (a kart's id, or -1 for nobody), with what, and a count of them. */
  hitBy: number
  hitHow: HitHow
  hitSeq: number
  /** On a ramp with the trick still to call: the hop button would call it now. */
  trickOpen: boolean
  /** The latest trick: 1 called at the lip, 2 landed and paid its boost. `trickSeq` goes up at each. */
  trick: number
  trickSeq: number
  /** How many icons the roulette's reel rolls past in this spin (the reel's ticking is counted from the same number). */
  reelTravel: number
}

/** How the roulette's reel slows: icons left to pass = reelTravel x (share of the time left) ^ this. */
export const REEL_EASE = 2.6

/**
 * `quiet` on a choice: the menu has already played its sound (it plays the choice out on
 * screen for a moment before asking for it).
 */
export type Action =
  | { t: 'start' }
  | { t: 'mode'; mode: GameMode }
  | { t: 'class'; c: SpeedClass }
  | { t: 'char'; c: CharId; quiet?: boolean }
  | { t: 'cup'; cup: CupId; quiet?: boolean }
  | { t: 'arena'; arena: ArenaId; quiet?: boolean }
  | { t: 'back' }
  | { t: 'pause' }
  | { t: 'resume' }
  | { t: 'restart' }
  | { t: 'quit' }
  | { t: 'next'; quiet?: boolean }
  | { t: 'name'; name: string }
  | { t: 'skipName' }
  | { t: 'open'; screen: 'boards' | 'options' | 'howto' }
  | { t: 'set'; key: 'music' | 'sfx' | 'autoAccel'; value: number | boolean }
  | { t: 'mute' }
  | { t: 'fullscreen' }

/** A network game plugs in here (net/session.ts). */
export interface NetHook {
  /** Before each simulation tick: apply what has arrived. */
  before(race: Race): void
  /** After it: send what changed. */
  after(race: Race): void
  /** The race ended or was left. */
  end(): void
}

export interface AppOpts {
  userId: string
  board?: CartBoardApi
  fullscreenTarget?: HTMLElement | null
  /** Dev: no attract race behind the menus (quicker screenshots). */
  quiet?: boolean
}

const BACK: Partial<Record<Screen, Screen>> = { mode: 'title', class: 'mode', cup: 'char', arena: 'char', lobby: 'mode' }

/** The game's two typefaces (cart.css), as the browser is asked for them. */
const FONTS = ["1em 'Titan One'", "600 1em 'Fredoka'"]
/** A typeface that has not come by now is done without: the game starts in the fallback face. */
const FONT_WAIT_MS = 5000

/** Resolves when both typefaces are in (or given up on), calling `step` as each one settles. */
function loadFonts(step: () => void): Promise<void> {
  const set = typeof document === 'undefined' ? null : document.fonts
  if (!set) {
    for (let i = 0; i < FONTS.length; i++) step()
    return Promise.resolve()
  }
  return Promise.all(
    FONTS.map((font) => {
      let done = false
      const settle = () => {
        if (done) return
        done = true
        step()
      }
      return Promise.race([set.load(font).catch(() => null), new Promise((r) => setTimeout(r, FONT_WAIT_MS))]).then(settle)
    }),
  ).then(() => undefined)
}

/** The loading bar's length, shared out among what it waits for: the files, the 3D view, the first track, its first picture. */
const LOAD = { files: 0.45, view: 0.15, course: 0.25 }
/** How long the full bar stays up: the kart's run to the wash (cart.css, .mk-load) and a beat there. */
const LOAD_ARRIVE_MS = 550

/** Resolves once the browser has drawn what changed, so work that holds the page up does not hide it. */
function painted(): Promise<void> {
  return new Promise((done) => {
    // A tab in the background gets no animation frames: the timer stands in for one.
    const late = setTimeout(done, 150)
    requestAnimationFrame(() => {
      // The frame is drawn after this returns: one task later it is on the screen.
      setTimeout(() => {
        clearTimeout(late)
        done()
      }, 0)
    })
  })
}

/** The screens with a backdrop of their own (ui/Menus.tsx): the title, the results, the standings and the pause menu leave the race in view. */
const COVERED: ReadonlySet<Screen> = new Set<Screen>(['mode', 'class', 'char', 'cup', 'arena', 'lobby', 'podium', 'entry', 'boards', 'options', 'howto'])

/** Gold sparks ring a third higher than blue. */
const SPARK_GOLD = { pitch: 1.25 }
/** The roulette's tick by icons still to pass: it drops in pitch as the reel runs down. */
const REEL_TICK = Array.from({ length: 18 }, (_, left) => ({ pitch: Math.min(1.12, 0.8 + left * 0.025) }))

export class CartApp {
  ui: UiState
  readonly hud: HudModel
  readonly input: CartInput
  readonly audio: CartAudio
  view: View | null = null
  race: Race | null = null
  course: Course | null = null
  /** The local player's kart in `race.karts`, or -1 when nobody here is driving. */
  me = -1
  net: NetHook | null = null
  /** True once the first frame is drawn (for the dev tools). */
  ready = false
  /** Dev tools: time moves only by step(). */
  manual = false
  private opts: AppOpts
  private canvas: HTMLCanvasElement
  private listeners = new Set<() => void>()
  private navListeners = new Set<(n: Nav) => boolean>()
  private raf = 0
  private last = 0
  private acc = 0
  private dead = false
  private attract = false
  private attractIndex = 0
  private song: SongId | null = null
  private wasWash = false
  private lastCount = -1
  // The player's kart as the last tick left it, for what only shows as a change.
  private wasJump = false
  private wasTrick = false
  private wasRank = 0
  private rankQuietT = 0
  private reelCell = -1
  private engineState: EngineState = { speed: 0, throttle: 0, drifting: false, boosting: false, offroad: false, airborne: false }
  private pendingRuns: CartRun[] = []
  private seed = (Date.now() & 0xffff) + 1
  private onVisibility = () => {
    if (document.hidden && this.ui.screen === 'race' && !this.ui.paused && !this.net) this.act({ t: 'pause' })
  }
  private onFullscreen = () => this.set({ fullscreen: !!document.fullscreenElement })

  private constructor(canvas: HTMLCanvasElement, opts: AppOpts) {
    this.canvas = canvas
    this.opts = opts
    const save = loadSave(opts.userId)
    this.audio = createCartAudio()
    this.audio.setVolumes(save.music, save.sfx)
    this.audio.setMuted(save.muted)
    this.input = createInput(canvas, {
      onGesture: () => {
        if (this.audio.locked) {
          this.audio.unlock()
          this.set({ audioLocked: this.audio.locked })
        }
      },
      onDevice: () => this.set({ device: this.input.device, padConnected: this.input.padConnected }),
      onSystemKey: (k) => this.act(k === 'mute' ? { t: 'mute' } : { t: 'fullscreen' }),
      active: () => !this.dead && document.body.contains(canvas) && !canvas.closest('[inert]'),
    })
    this.input.autoAccel = save.autoAccel
    this.ui = {
      screen: 'loading',
      from: 'title',
      mode: 'gp',
      speedClass: save.lastClass,
      char: save.lastChar,
      cup: null,
      arena: null,
      track: null,
      gp: null,
      results: null,
      final: null,
      paused: false,
      device: this.input.device,
      padConnected: false,
      muted: save.muted,
      audioLocked: this.audio.locked,
      fullscreen: false,
      save,
      entry: null,
      hasBoard: !!opts.board,
      newBest: 0,
      error: null,
      loaded: 0,
    }
    this.hud = { on: false, battle: false, lap: 1, laps: 3, ticks: 0, count: -1, banner: '', bannerT: 0, wrongWay: false, mud: 0, boost: false, wax: false, card: null, timeLeft: 0, warn: false, hitBy: -1, hitHow: '', hitSeq: 0, trickOpen: false, trick: 0, trickSeq: 0, reelTravel: 12 }
    document.addEventListener('visibilitychange', this.onVisibility)
    document.addEventListener('fullscreenchange', this.onFullscreen)
  }

  static create(canvas: HTMLCanvasElement, opts: AppOpts): CartApp {
    const app = new CartApp(canvas, opts)
    void app.boot().catch((err) => {
      console.error('[cart] could not start', err)
      if (!app.dead) app.set({ screen: 'failed', error: 'This browser could not start the game (it needs WebGL).' })
    })
    return app
  }

  /**
   * Everything between the page opening and the title, in the steps the loading bar counts.
   * The three after the files each hold the page up for a moment, so the bar is given a frame to
   * move before each one starts: done in one go, as they once were, it stood at 0 and then the
   * title was there.
   */
  private async boot(): Promise<void> {
    const canvas = this.canvas
    const reach = (p: number) => {
      if (!this.dead && this.ui.screen === 'loading' && p > this.ui.loaded) this.set({ loaded: Math.min(1, p) })
    }
    // The title waits for the type as well as the pictures, or its logo and buttons would stand there blank.
    const count = View.FILES + FONTS.length
    let got = 0
    const file = () => reach((++got / count) * LOAD.files)
    const [files] = await Promise.all([View.fetch(file), loadFonts(file)])
    await painted()
    if (this.dead) return

    this.view = View.make(canvas, files)
    this.resize(canvas.clientWidth, canvas.clientHeight)
    reach(LOAD.files + LOAD.view)
    await painted()
    if (this.dead) return

    this.startAttract()
    reach(LOAD.files + LOAD.view + LOAD.course)
    await painted()
    if (this.dead) return

    // The first picture is the slow one (every shader is built for it): drawn here, behind the
    // loading screen, the title comes up over a race that is already moving.
    if (this.race) this.draw(1, 0)
    reach(1)
    await new Promise((r) => setTimeout(r, LOAD_ARRIVE_MS))
    if (this.dead) return

    this.set({ screen: 'title' })
    this.playSong('title')
    this.last = performance.now()
    this.raf = requestAnimationFrame(this.frame)
  }

  destroy(): void {
    this.dead = true
    cancelAnimationFrame(this.raf)
    this.net?.end()
    document.removeEventListener('visibilitychange', this.onVisibility)
    document.removeEventListener('fullscreenchange', this.onFullscreen)
    this.input.destroy()
    this.audio.destroy()
    this.view?.dispose()
    this.listeners.clear()
    this.navListeners.clear()
  }

  // ---------------------------------------------------------------- for React

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  getUi = (): UiState => this.ui

  /** Menus take controller and keyboard presses here; return true if the press was used. */
  onNav(fn: (n: Nav) => boolean): () => void {
    this.navListeners.add(fn)
    return () => this.navListeners.delete(fn)
  }

  /** A menu press from the screen itself (the prompt bar's buttons): the same as one from a device. */
  press(n: Nav): void {
    if (this.ui.screen === 'race' && !this.ui.paused) return
    for (const fn of this.navListeners) fn(n)
  }

  set(patch: Partial<UiState>): void {
    this.ui = { ...this.ui, ...patch }
    for (const fn of this.listeners) fn()
  }

  resize(w: number, h: number): void {
    this.view?.resize(w, h)
  }

  private saveNow(patch: Partial<SaveData>): void {
    const save = { ...this.ui.save, ...patch }
    storeSave(this.opts.userId, save)
    this.set({ save })
  }

  // ---------------------------------------------------------------- sound

  private playSong(id: SongId | null, fast = false): void {
    if (id === null) {
      if (this.song) this.audio.stopSong(400)
      this.song = null
      return
    }
    this.audio.playSong(id, { fast })
    this.song = id
  }

  private sfxAt(id: Parameters<CartAudio['sfx']>[0], k: Kart): void {
    const you = this.race && this.me >= 0 ? this.race.karts[this.me] : null
    if (!you || k === you) {
      this.audio.sfx(id)
      return
    }
    const dx = k.x - you.x
    const dz = k.z - you.z
    const d = Math.hypot(dx, dz)
    if (d > 45) return
    // Left of the player's nose is positive in the game and negative in the speakers.
    const side = dx * Math.cos(you.yaw) - dz * Math.sin(you.yaw)
    this.audio.sfx(id, { volume: 0.7 * (1 - d / 45), pan: Math.max(-1, Math.min(1, -side / 14)) })
  }

  // ---------------------------------------------------------------- what the menus ask for

  act(a: Action): void {
    const ui = this.ui
    switch (a.t) {
      case 'start':
        this.audio.sfx('confirm')
        this.playSong('menu')
        this.set({ screen: 'mode' })
        break
      case 'mode':
        this.audio.sfx('confirm')
        this.set({ mode: a.mode, screen: a.mode === 'gp' ? 'class' : a.mode === 'battle' ? 'char' : 'lobby' })
        break
      case 'class':
        this.audio.sfx('confirm')
        this.saveNow({ lastClass: a.c })
        this.set({ speedClass: a.c, screen: 'char' })
        break
      case 'char':
        if (!a.quiet) this.audio.sfx('pick')
        this.saveNow({ lastChar: a.c })
        this.set({ char: a.c, screen: ui.mode === 'gp' ? 'cup' : ui.mode === 'battle' ? 'arena' : 'lobby' })
        break
      case 'cup':
        if (!a.quiet) this.audio.sfx('pick')
        this.beginCup(a.cup)
        break
      case 'arena':
        if (!a.quiet) this.audio.sfx('pick')
        this.beginBattle(a.arena)
        break
      case 'back': {
        this.audio.sfx('back')
        if (ui.screen === 'options' || ui.screen === 'howto' || ui.screen === 'boards') {
          this.set({ screen: ui.from })
          break
        }
        if (ui.screen === 'char') {
          this.set({ screen: ui.mode === 'gp' ? 'class' : 'mode' })
          break
        }
        const to = BACK[ui.screen]
        if (to) {
          if (to === 'title') this.playSong('title')
          this.set({ screen: to })
        }
        break
      }
      case 'pause':
        if (ui.screen !== 'race' || ui.paused || !this.race || this.race.over) break
        // A network race cannot stop for one player: the menu comes up over a race that goes on.
        this.input.clear()
        if (!this.net) this.audio.setPaused(true)
        this.set({ paused: true })
        break
      case 'resume':
        if (!ui.paused) break
        this.audio.setPaused(false)
        this.input.clear()
        this.set({ paused: false })
        break
      case 'restart':
        if (this.net) break
        this.audio.setPaused(false)
        if (ui.mode === 'gp' && ui.gp) this.startCupRace(ui.gp)
        else if (ui.arena) this.beginBattle(ui.arena)
        break
      case 'quit':
        this.audio.setPaused(false)
        this.toTitle()
        break
      case 'next':
        if (!a.quiet) this.audio.sfx('confirm')
        this.advance()
        break
      case 'name':
        this.postRuns(a.name)
        break
      case 'skipName':
        this.pendingRuns = []
        this.toTitle()
        break
      case 'open':
        this.audio.sfx('confirm')
        this.set({ screen: a.screen, from: ui.screen })
        break
      case 'set':
        if (a.key === 'autoAccel') {
          this.input.autoAccel = !!a.value
          this.saveNow({ autoAccel: !!a.value })
        } else {
          const v = Math.max(0, Math.min(1, Number(a.value)))
          this.saveNow(a.key === 'music' ? { music: v } : { sfx: v })
          this.audio.setVolumes(this.ui.save.music, this.ui.save.sfx)
          if (a.key === 'sfx') this.audio.sfx('move')
        }
        break
      case 'mute': {
        const muted = !ui.muted
        this.audio.setMuted(muted)
        this.saveNow({ muted })
        this.set({ muted })
        break
      }
      case 'fullscreen': {
        const el = this.opts.fullscreenTarget ?? this.canvas.parentElement
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
        else void el?.requestFullscreen?.().catch(() => {})
        break
      }
    }
  }

  private toTitle(): void {
    this.net?.end()
    this.net = null
    this.audio.engine(null)
    this.audio.setWax(false)
    this.hud.on = false
    this.set({ screen: 'title', paused: false, gp: null, results: null, final: null, entry: null, cup: null, arena: null, track: null, newBest: 0 })
    this.startAttract()
    this.playSong('title')
  }

  // ---------------------------------------------------------------- starting things

  /** The race behind the menus: six CPU karts on some track, seen from the roadside. */
  private startAttract(): void {
    if (this.opts.quiet || !this.view) return
    const ids = Object.keys(TRACKS) as TrackId[]
    const track = ids[this.attractIndex++ % ids.length]
    const setup: RaceSetup = {
      mode: 'race',
      track,
      speedClass: 1,
      laps: 99,
      seed: this.seed++,
      racers: CHAR_IDS.map((char) => ({ char, control: 'cpu' as const, slot: -1, name: SHORT_NAME[char] })),
    }
    this.attract = true
    this.me = -1
    this.load(setup)
    // No intro, no countdown: straight into it.
    if (this.race) {
      startCountdown(this.race)
      this.race.phaseT = TUNING.countdownT - 1
    }
  }

  private load(setup: RaceSetup, authority = true): void {
    const course = setup.mode === 'battle' ? buildArenaCourse(ARENAS[setup.arena!]!) : buildTrackCourse(TRACKS[setup.track!]!)
    this.course = course
    this.race = createRace(setup, course, authority)
    this.view?.setCourse(course)
    this.view?.setRace(this.race)
    this.acc = 0
    this.lastCount = -1
    this.wasWash = false
    this.wasJump = false
    this.wasTrick = false
    this.wasRank = 0
    this.rankQuietT = 0
    this.reelCell = -1
  }

  /** Start a race with a person in it. `me` is their kart. */
  startRace(setup: RaceSetup, me: number, authority = true): void {
    this.attract = false
    this.me = me
    this.load(setup, authority)
    const h = this.hud
    h.on = true
    h.battle = setup.mode === 'battle'
    h.laps = setup.laps
    h.banner = ''
    h.bannerT = 0
    h.count = -1
    h.hitBy = -1
    h.hitHow = ''
    h.trickOpen = false
    h.trick = 0
    const def = setup.track ? TRACKS[setup.track]! : null
    const arena = setup.arena ? ARENAS[setup.arena]! : null
    h.card = def ? { title: def.title, where: `${def.site}  ${def.city.toUpperCase()}, ${def.state === 'TX' ? 'TEXAS' : 'NEW MEXICO'}` } : arena ? { title: arena.title, where: 'BATTLE' } : null
    this.playSong(null)
    void this.audio.jingle('intro')
    this.set({ screen: 'race', paused: false, results: null, track: setup.track ?? null, newBest: 0 })
  }

  private beginCup(cup: CupId): void {
    const ui = this.ui
    const rng = makeRng(this.seed++)
    const others = CHAR_IDS.filter((c) => c !== ui.char)
    for (let i = others.length - 1; i > 0; i--) {
      const j = rng.int(i + 1)
      const t = others[i]
      others[i] = others[j]
      others[j] = t
    }
    // Rivals: each CPU racer keeps one pace for the whole cup, so the same faces fight for it.
    const paces: Partial<Record<CharId, number>> = {}
    const spread = [...TUNING.aiPace].sort((a, b) => b - a)
    others.forEach((c, i) => (paces[c] = spread[i % spread.length]))
    const points = Object.fromEntries(CHAR_IDS.map((c) => [c, 0])) as Record<CharId, number>
    // The newcomer starts at the back.
    const gp: GpState = { cup, index: 0, grid: [...others, ui.char], points, paces, times: [], places: [] }
    this.set({ cup, gp })
    this.startCupRace(gp)
  }

  private startCupRace(gp: GpState): void {
    const ui = this.ui
    const track = CUPS.find((c) => c.id === gp.cup)!.tracks[gp.index]
    const setup: RaceSetup = {
      mode: 'race',
      track,
      speedClass: ui.speedClass,
      laps: 3,
      seed: this.seed++,
      racers: gp.grid.map((char) => ({ char, control: char === ui.char ? ('human' as const) : ('cpu' as const), slot: char === ui.char ? 0 : -1, name: SHORT_NAME[char], pace: gp.paces[char] })),
    }
    this.startRace(setup, gp.grid.indexOf(ui.char))
  }

  private beginBattle(arena: ArenaId): void {
    const ui = this.ui
    const others = CHAR_IDS.filter((c) => c !== ui.char)
    const setup: RaceSetup = {
      mode: 'battle',
      arena,
      speedClass: ui.speedClass,
      laps: 0,
      seed: this.seed++,
      racers: [ui.char, ...others].map((char, i) => ({ char, control: i === 0 ? ('human' as const) : ('cpu' as const), slot: i === 0 ? 0 : -1, name: SHORT_NAME[char] })),
    }
    this.set({ arena, gp: null })
    this.startRace(setup, 0)
  }

  // ---------------------------------------------------------------- when a race ends

  private finishRace(): void {
    const race = this.race
    if (!race) return
    const ui = this.ui
    const order = finalOrder(race)
    const battle = race.setup.mode === 'battle'
    const gp = ui.mode === 'gp' ? ui.gp : null
    const rows: ResultRow[] = order.map((id, i) => {
      const k = race.karts[id]
      const points = gp ? (GP_POINTS[i] ?? 0) : 0
      return { char: k.char, name: k.name, you: id === this.me, rank: i + 1, ticks: k.finished ? k.finishTick : 0, points, total: (gp ? gp.points[k.char] : 0) + points, balloons: k.balloons, hits: k.hits }
    })
    const mine = rows.find((r) => r.you)
    let newBest = 0
    let nextGp = gp
    if (gp && mine) {
      const points = { ...gp.points }
      for (const r of rows) points[r.char] = r.total
      nextGp = { ...gp, points, grid: rows.map((r) => r.char), times: [...gp.times, mine.ticks], places: [...gp.places, mine.rank] }
      const track = race.setup.track!
      if (mine.ticks && (!ui.save.best[track] || mine.ticks < ui.save.best[track])) {
        newBest = mine.ticks
        this.saveNow({ best: { ...ui.save.best, [track]: mine.ticks } })
      }
      if (mine.ticks) this.pendingRuns.push({ id: runId(), name: '', kind: 'race', course: track, speedClass: ui.speedClass, char: ui.char, ms: Math.round((mine.ticks / 60) * 1000), points: 0 })
    }
    this.audio.engine(null)
    this.audio.setWax(false)
    this.hud.on = false
    this.playSong('results')
    this.set({ screen: 'results', results: rows, gp: nextGp, newBest, paused: false })
    void battle
  }

  /** The button on the results, the standings and the podium. */
  private advance(): void {
    const ui = this.ui
    if (ui.screen === 'results') {
      if (ui.mode === 'gp' && ui.gp) this.set({ screen: 'standings' })
      else if (this.net) this.set({ screen: 'lobby' })
      else this.toTitle()
    } else if (ui.screen === 'standings' && ui.gp) {
      const gp = ui.gp
      if (gp.index < 3) {
        const next = { ...gp, index: gp.index + 1 }
        this.set({ gp: next })
        this.startCupRace(next)
        return
      }
      // The cup is over: the final table, a trophy for the top three.
      const table = CHAR_IDS.map((c) => ({ c, p: gp.points[c] })).sort((a, b) => b.p - a.p || gp.grid.indexOf(a.c) - gp.grid.indexOf(b.c))
      const final: ResultRow[] = table.map((t, i) => ({ char: t.c, name: SHORT_NAME[t.c], you: t.c === ui.char, rank: i + 1, ticks: 0, points: 0, total: t.p, balloons: 0, hits: 0 }))
      const place = final.find((r) => r.you)!.rank
      const key = `${gp.cup}.${ui.speedClass}`
      const trophy = place <= 3 ? 4 - place : 0
      if (trophy > (ui.save.trophies[key] ?? 0)) this.saveNow({ trophies: { ...ui.save.trophies, [key]: trophy } })
      if (gp.times.every((t) => t > 0)) {
        const total = gp.times.reduce((a, b) => a + b, 0)
        this.pendingRuns.push({ id: runId(), name: '', kind: 'cup', course: gp.cup, speedClass: ui.speedClass, char: ui.char, ms: Math.round((total / 60) * 1000), points: gp.points[ui.char] })
      }
      this.playSong(null)
      void this.audio.jingle(place <= 3 ? 'trophy' : 'finishLose')
      this.set({ screen: 'podium', final })
    } else if (ui.screen === 'podium') {
      if (this.opts.board && this.pendingRuns.length) {
        this.playSong('menu')
        this.set({ screen: 'entry', entry: { status: 'ask', message: '' } })
      } else {
        this.pendingRuns = []
        this.toTitle()
      }
    }
  }

  private postRuns(name: string): void {
    const board = this.opts.board
    if (!board || !this.pendingRuns.length) {
      this.toTitle()
      return
    }
    const runs = this.pendingRuns.map((r) => ({ ...r, name }))
    this.set({ entry: { status: 'sending', message: '' } })
    board
      .submit(runs)
      .then(() => {
        this.pendingRuns = []
        this.saveNow({ lastName: name })
        this.audio.sfx('pick')
        this.set({ entry: { status: 'done', message: '' } })
        setTimeout(() => {
          if (!this.dead && this.ui.screen === 'entry') this.toTitle()
        }, 1400)
      })
      .catch((err: { code?: string; message?: string }) => {
        if (err?.code === 'name') this.set({ entry: { status: 'refused', message: 'PLEASE PICK ANOTHER NAME.' } })
        else this.set({ entry: { status: 'failed', message: "COULDN'T REACH THE BOARD. TRY AGAIN, OR SKIP." } })
      })
  }

  /** The boards screen asks through here. */
  board(kind: BoardKind, course: string): Promise<BoardRow[]> {
    return this.opts.board ? this.opts.board.top(kind, course, 10) : Promise.resolve([])
  }

  // ---------------------------------------------------------------- the loop

  private frame = (now: number): void => {
    if (this.dead) return
    this.raf = requestAnimationFrame(this.frame)
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000))
    this.last = now
    this.input.poll()
    this.nav()
    const race = this.race
    if (!race || !this.view) return
    // Behind a screen that covers the whole picture nothing is simulated or drawn: a phone
    // sitting in the menus should not be rendering a race nobody can see.
    if (COVERED.has(this.ui.screen) && !this.net && this.ready) {
      this.acc = 0
      return
    }
    const frozen = this.manual || (this.ui.paused && !this.net)
    if (!frozen) {
      this.acc += dt
      let steps = 0
      while (this.acc >= DT && steps < 5) {
        this.tick()
        this.acc -= DT
        steps++
      }
      if (steps === 5) this.acc = 0
    }
    this.draw(frozen ? 1 : this.acc / DT, frozen ? 0 : dt)
    this.ready = true
  }

  private nav(): void {
    const presses = this.input.takeNav()
    for (const n of presses) {
      const ui = this.ui
      if (ui.screen === 'race' && !ui.paused) {
        if (n === 'pause') this.act({ t: 'pause' })
        // Any press hurries the track's introduction along.
        else if (n === 'confirm' && this.race?.phase === 'intro' && !this.net && this.race.phaseT > 20) startCountdown(this.race)
        continue
      }
      // In a menu the pause key (Escape, P, the controller's Menu button) backs out: of the pause menu too.
      const press = n === 'pause' ? 'back' : n
      for (const fn of this.navListeners) fn(press)
      // That press changed the screen: whatever else arrived in this frame was aimed at the one
      // that is gone (two confirms at once would otherwise skip a screen nobody had seen).
      if (this.ui.screen !== ui.screen || this.ui.paused !== ui.paused) break
    }
  }

  /** One simulation tick, and everything that hangs off it. */
  private tick(): void {
    const race = this.race!
    const me = this.me >= 0 ? race.karts[this.me] : null
    if (me && !me.finished && !me.out) {
      const d = this.input.drive
      const inp = me.input
      const menu = this.ui.paused
      inp.steer = menu ? 0 : d.steer
      inp.accel = menu ? 0 : d.accel
      inp.brake = menu ? 0 : d.brake
      inp.drift = !menu && d.drift
      inp.item = !menu && d.item
      inp.back = d.back
    }
    this.net?.before(race)
    stepRace(race)
    this.net?.after(race)
    if (!this.attract) this.sounds(race, me)
    for (const k of race.karts) {
      if (k.fx) {
        this.view?.fx(k)
        k.fx = 0
      }
    }
    this.view?.capture(race)
    if (this.attract) {
      // The show goes on: when a lap of honour is done, move to another track.
      if (race.raceTick > 60 * 75) this.startAttract()
      return
    }
    if (race.over && this.ui.screen === 'race') this.finishRace()
  }

  private sounds(race: Race, me: Kart | null): void {
    const A = this.audio
    const h = this.hud
    // The countdown: three beeps and the go.
    if (race.phase === 'countdown') {
      const t = race.phaseT
      const count = t < 30 ? -1 : t < 90 ? 3 : t < 150 ? 2 : 1
      if (count !== this.lastCount) {
        this.lastCount = count
        if (count > 0) A.sfx('countBeep')
      }
      h.count = count
      h.card = t < 30 ? h.card : null
    }
    for (const e of race.events) {
      if (e.t === 'go') {
        A.sfx('countGo')
        h.count = 0
        this.lastCount = 0
        const def = race.setup.track ? TRACKS[race.setup.track] : null
        this.playSong(def ? def.song : (ARENAS[race.setup.arena!]?.song ?? 'battle'))
      } else if (e.t === 'mud') {
        A.sfx('mudStorm')
        this.banner(e.by === this.me ? 'MUD STORM!' : `${race.karts[e.by].name}'S MUD STORM!`, 110)
      } else if (e.t === 'use') {
        const k = race.karts[e.kart]
        if (e.item === 'slick') this.sfxAt('slickDrop', k)
        else if (e.item === 'suds' || e.item === 'suds3') this.sfxAt('sudsShot', k)
        else if (e.item === 'seeker') this.sfxAt('seeker', k)
      } else if (e.t === 'hit') {
        const k = race.karts[e.kart]
        if (e.kart !== this.me) this.sfxAt('hit', k)
        else {
          // Kept for the HUD, which may not look until this tick's events are gone.
          h.hitBy = e.by
          h.hitHow = e.how
          h.hitSeq++
          if (e.how === 'hazard') A.sfx('critter')
        }
        if (e.by === this.me && e.kart !== this.me) this.banner(`GOT ${k.name}!`, 80)
      } else if (e.t === 'item' && e.kart === this.me) {
        // The name of what the roulette gave is shown by the HUD from the item itself.
      } else if (e.t === 'out') {
        if (e.kart === this.me) this.banner('OUT!', 150)
        else this.banner(`${race.karts[e.kart].name} IS OUT`, 90)
      } else if (e.t === 'finish' && e.kart === this.me) {
        const top3 = e.rank <= 3
        this.playSong(null)
        void A.jingle(top3 ? 'finishWin' : 'finishLose')
        this.banner(race.setup.mode === 'battle' ? 'WINNER!' : 'FINISH!', 240)
      } else if (e.t === 'over' && race.setup.mode === 'battle') {
        const won = me ? me.rank === 1 : false
        this.playSong(null)
        void A.jingle(won ? 'battleWin' : 'battleLose')
      }
    }
    if (race.raceTick > 60 && h.count === 0) h.count = -1
    if (!me) return
    const f = me.fx
    if (f) {
      if (f & FX.hop) A.sfx('hop')
      if (f & FX.jump) {
        A.sfx('jump')
        this.input.rumble(0.35, 90)
      }
      if (f & FX.trick) {
        A.sfx('trick')
        h.trick = 1
        h.trickSeq++
      }
      if (f & FX.land) {
        if (this.wasJump) {
          // Down from a ramp: the whole kart lands, and a trick called at the lip pays out here.
          A.sfx('landBig')
          this.input.rumble(0.6, 140)
          if (this.wasTrick && f & FX.miniBoost) {
            A.sfx('trickLand')
            h.trick = 2
            h.trickSeq++
          }
        } else A.sfx('land')
      }
      if (f & FX.driftStart) A.sfx('driftStart')
      if (f & FX.sparkUp) A.sfx('sparkUp', me.driftLevel > 1 ? SPARK_GOLD : undefined)
      if (f & FX.miniBoost) A.sfx('miniBoost')
      else if (f & FX.rocket) A.sfx('rocketStart')
      // A ramp's lip gives a little boost of its own: the launch is its sound, not the whoosh.
      else if (f & FX.boost && !(f & FX.jump)) A.sfx('boost')
      if (f & FX.bump) A.sfx('bump')
      if (f & FX.wall) {
        A.sfx('wall')
        this.input.rumble(0.5, 120)
      }
      if (f & FX.spin) {
        A.sfx('spin')
        this.input.rumble(0.9, 320)
      }
      if (f & FX.hit) A.sfx('hit')
      if (f & FX.fall) A.sfx('fall')
      if (f & FX.rescue) A.sfx('rescue')
      if (f & FX.itemBox) A.sfx('itemBox')
      if (f & FX.rouletteStop) A.sfx('rouletteStop')
      if (f & FX.shieldPop) A.sfx('shieldPop')
      if (f & FX.balloonPop) A.sfx('balloonPop')
      if (f & FX.waxOn) A.sfx('waxOn')
      if (f & FX.mudded) A.sfx('splat')
      if (f & FX.finalLap) {
        void A.finalLap()
        this.banner('FINAL LAP!', 150)
      } else if (f & FX.lap) A.sfx('lap')
    }
    this.wasJump = me.jump > 0
    this.wasTrick = me.trick > 0
    h.trickOpen = (me.rampOn >= 0 || (me.jump > 0 && me.jump <= TUNING.trickWindowT)) && me.trick === 0 && me.spinT === 0 && !me.finished
    // The roulette ticks as each icon takes over the middle of its window from the one before,
    // so the ticking slows with the reel the HUD draws (the same sum: ui/Hud.tsx), and the last
    // tick is the icon it will land on coming in.
    if (me.rouletteT > 0) {
      if (this.reelCell < 0) h.reelTravel = 10 + (race.tick % 8)
      const q = Math.min(1, me.rouletteT / TUNING.rouletteT)
      const cell = Math.floor(h.reelTravel * Math.pow(q, REEL_EASE) + 0.5)
      // Only ever on: a network guest's time left can step back a tick when the host's report
      // comes late, and an icon that has ticked past must not tick again.
      if (this.reelCell < 0) this.reelCell = cell
      else if (cell < this.reelCell) {
        A.sfx('rouletteTick', REEL_TICK[Math.min(REEL_TICK.length - 1, cell)])
        this.reelCell = cell
      }
    } else this.reelCell = -1
    // A place won or lost has a small sound of its own, once the start has shaken out.
    if (this.rankQuietT > 0) this.rankQuietT--
    if (me.rank !== this.wasRank) {
      if (this.wasRank && race.phase === 'racing' && race.raceTick > 150 && race.setup.mode !== 'battle' && !me.finished && this.rankQuietT === 0) {
        A.sfx(me.rank < this.wasRank ? 'placeUp' : 'placeDown')
        this.rankQuietT = 40
      }
      this.wasRank = me.rank
    }
    A.setWax(me.waxT > 0)
    const wash = !!this.view?.inWash
    if (wash && !this.wasWash) A.sfx('wash')
    this.wasWash = wash
    // A seeker on your tail.
    let warn = false
    for (const e of race.entities) {
      if (e.kind === 'seeker' && e.a === me.id && (e.x - me.x) * (e.x - me.x) + (e.z - me.z) * (e.z - me.z) < 45 * 45) warn = true
    }
    if (warn && race.tick % 18 === 0) A.sfx('seekerWarn')
    h.warn = warn
  }

  private banner(text: string, ticks: number): void {
    this.hud.banner = text
    this.hud.bannerT = ticks
  }

  private draw(alpha: number, dt: number): void {
    const race = this.race!
    const view = this.view!
    const h = this.hud
    const me = this.me >= 0 ? race.karts[this.me] : null
    let mode: CameraMode
    if (!me) {
      // Whoever leads, from the roadside.
      let lead = 0
      for (const k of race.karts) if (k.rank === 1) lead = k.id
      mode = { kind: 'tv', kart: lead }
    } else if (race.phase === 'intro') mode = { kind: 'intro', kart: me.id, t: race.phaseT / TUNING.introT }
    else if (me.out) {
      let lead = me.id
      for (const k of race.karts) if (k.rank === 1) lead = k.id
      mode = { kind: 'orbit', kart: lead }
    } else if (me.finished) mode = { kind: 'orbit', kart: me.id }
    else mode = { kind: 'chase', kart: me.id }
    view.frame(race, alpha, dt, mode)

    if (me && h.on) {
      const top = race.top
      h.lap = Math.max(1, Math.min(race.setup.laps, me.lap))
      h.ticks = me.finished ? me.finishTick : race.raceTick
      h.wrongWay = me.wrongT > 50
      h.mud = me.mudT > 0 ? Math.min(1, me.mudT / 60) : 0
      h.boost = me.boostT > 0
      h.wax = me.waxT > 0
      h.timeLeft = Math.max(0, (TUNING.battleTimeT - race.raceTick) / 60)
      if (h.bannerT > 0 && dt > 0) h.bannerT -= dt * 60
      const racing = race.phase === 'racing' && !me.finished && !me.out && !this.ui.paused
      if (racing) {
        // One object, filled in again each frame: the engine reads it and keeps nothing.
        const e = this.engineState
        e.speed = Math.abs(me.speed) / top
        e.throttle = me.input.accel
        e.drifting = me.drift !== 0
        e.boosting = me.boostT > 0
        e.offroad = me.surface === 'offroad'
        e.airborne = !me.grounded
        this.audio.engine(e)
      } else this.audio.engine(null)
    }
  }

  // ---------------------------------------------------------------- dev tools

  /** Run n ticks and draw (manual mode). */
  step(n: number): void {
    if (!this.race || !this.view) return
    for (let i = 0; i < n; i++) {
      if (this.ui.paused) break
      // Read the devices here too: a tab in the background gets no animation frames to do it.
      this.input.poll()
      this.tick()
      if (!this.race) break
      if (n - i <= 90) this.draw(1, DT)
    }
    if (this.race) this.draw(1, 0)
  }
}
