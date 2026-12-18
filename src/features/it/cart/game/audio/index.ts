// Mighty Kart's sound: createCartAudio() makes the one object the game talks to (types.ts).
// Everything is synthesized as it plays: songs and jingles by a lookahead scheduler
// (song.ts) on the instruments in synth.ts, effects in sfx.ts, the kart motor in engine.ts.
//
// The browser keeps sound locked until a key, click or touch. Until then every call is
// remembered or dropped quietly: the song asked for starts on unlock().
import { createEngine } from './engine'
import type { EngineSynth } from './engine'
import { DUCK, createMixer } from './mixer'
import type { Mixer } from './mixer'
import { playSfx } from './sfx'
import { FAST, FAST_KEY, createSongPlayer } from './song'
import type { SongPlayer } from './song'
import { jingleOf, jingleSeconds, songOf, waxSong } from './songs'
import type { CartAudio, EngineState, JingleId, SfxId, SfxOpts, SongId } from './types'

export type { CartAudio, EngineState, JingleId, SfxId, SfxOpts, SongId } from './types'

/** How often the scheduler looks for notes to hand over, in ms. */
const TICK_MS = 25
/** A new song comes in this long after it is asked for, so its first notes are never late. */
const LEAD_IN = 0.06

type ContextCtor = typeof AudioContext

/** For the dev page's live check only: the context and desk behind an audio object. */
export const audioInternals = new WeakMap<CartAudio, () => { ctx: AudioContext | null; mixer: Mixer | null }>()

export function createCartAudio(): CartAudio {
  let ctx: AudioContext | null = null
  let mixer: Mixer | null = null
  let engine: EngineSynth | null = null
  let dead = false
  let destroyed = false

  let muted = false
  let musicVolume = 1
  let sfxVolume = 1
  let paused = false
  let waxOn = false

  // The song the game wants, whether or not it can sound yet.
  let wanted: { id: SongId; fast: boolean } | null = null
  let current: { id: SongId; player: SongPlayer } | null = null
  let wax: SongPlayer | null = null
  const jingles = new Set<SongPlayer>()
  let ducks = 0
  // The final-lap jingle is playing where the song stopped: the song waits for it.
  let held = false
  // Jingles still playing: the timer that ends each, and what to call if the game is torn down first.
  const timers = new Map<ReturnType<typeof setTimeout>, () => void>()
  let ticker: ReturnType<typeof setInterval> | null = null
  // The click that unlocks sound usually asks for an effect too, a moment before the browser
  // has started the context. The last one asked for in that moment is kept and played late.
  let unlocking = false
  let early: { id: SfxId; volume: number; pan: number; pitch: number; at: number } | null = null

  const running = () => !!ctx && ctx.state === 'running'
  // A slider at half should sound about half as loud, which is a quarter of the level.
  const taper = (v: number) => {
    const x = v < 0 ? 0 : v > 1 ? 1 : v
    return x * x
  }

  /** Each transport plays exactly when it should: the wax tune covers the song, a pause holds both. */
  const applyTransport = () => {
    if (!ctx || !running()) return
    const now = ctx.currentTime
    const songPlays = !paused && !waxOn
    if (current) {
      if (songPlays && current.player.paused) current.player.resume(now + LEAD_IN)
      else if (!songPlays && !current.player.paused) current.player.pause(now)
    }
    if (wax) {
      if (!paused && wax.paused) wax.resume(now + LEAD_IN)
      else if (paused && !wax.paused) wax.pause(now)
    }
    engine?.hold(paused, now)
  }

  const startWanted = () => {
    if (!ctx || !mixer || !running()) return
    const now = ctx.currentTime
    if (!wanted) {
      if (current) {
        current.player.stop(now, 0.2)
        current = null
      }
      return
    }
    if (held) return
    const mul = wanted.fast ? FAST : 1
    const key = wanted.fast ? FAST_KEY : 0
    if (current && current.id === wanted.id) {
      current.player.setTempo(mul, key)
      return
    }
    if (current) current.player.stop(now, 0.12)
    const player = createSongPlayer(mixer.kit, songOf(wanted.id), mixer.song)
    player.start(now + LEAD_IN, mul, key)
    current = { id: wanted.id, player }
    applyTransport()
  }

  const startWax = () => {
    if (!ctx || !mixer || !running() || wax || !waxOn) return
    wax = createSongPlayer(mixer.kit, waxSong(), mixer.song)
    wax.start(ctx.currentTime + LEAD_IN, 1)
    applyTransport()
  }

  const tick = () => {
    if (!ctx || !running()) return
    const now = ctx.currentTime
    current?.player.tick(now)
    wax?.tick(now)
    for (const j of jingles) j.tick(now)
  }

  const onRunning = () => {
    if (destroyed || !ctx || !running()) return
    if (ticker === null) ticker = setInterval(tick, TICK_MS)
    unlocking = false
    if (early && mixer && !muted && performance.now() - early.at < 500) {
      playSfx(mixer.kit, mixer.sfx, early.id, ctx.currentTime + 0.05, early.volume, early.pan, early.pitch)
    }
    early = null
    startWanted()
    startWax()
    applyTransport()
  }

  const onVisible = () => {
    // Back from another tab or a phone call: the browser may let the sound go on by itself.
    if (ctx && !document.hidden && ctx.state !== 'running' && ctx.state !== 'closed') void ctx.resume().then(onRunning, () => {})
  }

  const make = () => {
    if (ctx || dead || destroyed) return
    const w = window as unknown as { AudioContext?: ContextCtor; webkitAudioContext?: ContextCtor }
    const Ctor = w.AudioContext ?? w.webkitAudioContext
    if (!Ctor) {
      dead = true
      return
    }
    try {
      ctx = new Ctor({ latencyHint: 'interactive' })
      mixer = createMixer(ctx)
    } catch {
      ctx = null
      mixer = null
      dead = true
      return
    }
    mixer.musicVol.gain.value = taper(musicVolume)
    mixer.sfxVol.gain.value = taper(sfxVolume)
    mixer.mute.gain.value = muted ? 0 : 1
    ctx.addEventListener('statechange', onRunning)
    document.addEventListener('visibilitychange', onVisible)
  }

  const audio: CartAudio = {
    get locked() {
      return !running()
    },
    get muted() {
      return muted
    },
    unlock() {
      if (destroyed) return
      make()
      if (!ctx) return
      if (ctx.state === 'running') {
        onRunning()
        return
      }
      // Older iOS only counts a sound actually started inside the gesture.
      try {
        const blip = ctx.createBufferSource()
        blip.buffer = ctx.createBuffer(1, 1, ctx.sampleRate)
        blip.connect(ctx.destination)
        blip.start(0)
      } catch {
        // No matter: resume() below is what counts everywhere else.
      }
      unlocking = true
      void ctx.resume().then(onRunning, () => {
        unlocking = false
      })
    },
    setMuted(m) {
      muted = m
      if (ctx && mixer) mixer.mute.gain.setTargetAtTime(m ? 0 : 1, ctx.currentTime, 0.015)
    },
    setVolumes(music, sfx) {
      musicVolume = music
      sfxVolume = sfx
      if (!ctx || !mixer) return
      mixer.musicVol.gain.setTargetAtTime(taper(music), ctx.currentTime, 0.03)
      mixer.sfxVol.gain.setTargetAtTime(taper(sfx), ctx.currentTime, 0.03)
    },
    playSong(id, opts) {
      if (destroyed) return
      const fast = !!opts?.fast
      held = false
      if (opts?.restart && current && current.id === id && ctx) {
        current.player.stop(ctx.currentTime, 0.08)
        current = null
      }
      wanted = { id, fast }
      startWanted()
    },
    stopSong(fadeMs = 300) {
      wanted = null
      held = false
      if (current && ctx) {
        current.player.stop(ctx.currentTime, Math.max(0.02, fadeMs / 1000))
        current = null
      }
    },
    finalLap() {
      if (destroyed || !wanted) return Promise.resolve()
      const lap = wanted
      lap.fast = true
      if (!ctx || !running() || muted) {
        // Nothing to hear the jingle with: the song just takes its new tempo.
        startWanted()
        return Promise.resolve()
      }
      if (current) {
        current.player.stop(ctx.currentTime, 0.1)
        current = null
      }
      held = true
      return audio.jingle('finalLap').then(() => {
        // A song asked for meanwhile (the race ended) has already let go of the hold.
        if (!held || wanted !== lap) return
        held = false
        // The song comes back at full level at once, not creeping up from under the jingle's duck.
        if (!ducks && ctx && mixer && ctx.state !== 'closed') {
          mixer.song.gain.cancelScheduledValues(ctx.currentTime)
          mixer.song.gain.setValueAtTime(1, ctx.currentTime)
        }
        startWanted()
      })
    },
    jingle(id: JingleId) {
      if (destroyed || !ctx || !mixer || !running() || muted) return Promise.resolve()
      const now = ctx.currentTime
      const player = createSongPlayer(mixer.kit, jingleOf(id), mixer.jingle)
      player.start(now + 0.03, 1)
      player.tick(now)
      jingles.add(player)
      ducks++
      mixer.song.gain.setTargetAtTime(DUCK, now, 0.03)
      const seconds = jingleSeconds(id)
      return new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          timers.delete(timer)
          jingles.delete(player)
          if (ctx && ctx.state !== 'closed') player.stop(ctx.currentTime, 0.15)
          ducks--
          if (!ducks && ctx && mixer && ctx.state !== 'closed') mixer.song.gain.setTargetAtTime(1, ctx.currentTime, 0.12)
          resolve()
        }, seconds * 1000)
        timers.set(timer, resolve)
      })
    },
    sfx(id: SfxId, opts?: SfxOpts) {
      if (!ctx || !mixer || muted) return
      if (!running()) {
        if (unlocking) early = { id, volume: opts?.volume ?? 1, pan: opts?.pan ?? 0, pitch: opts?.pitch ?? 1, at: performance.now() }
        return
      }
      playSfx(mixer.kit, mixer.sfx, id, ctx.currentTime + 0.005, opts?.volume ?? 1, opts?.pan ?? 0, opts?.pitch ?? 1)
    },
    engine(state: EngineState | null) {
      if (!ctx || !mixer || !running()) return
      if (!engine) {
        if (!state) return
        engine = createEngine(mixer.kit, mixer.sfx)
        engine.hold(paused, ctx.currentTime)
      }
      engine.set(state, ctx.currentTime)
    },
    setWax(on) {
      if (destroyed || waxOn === on) return
      waxOn = on
      if (on) {
        startWax()
      } else if (wax && ctx) {
        wax.stop(ctx.currentTime, 0.08)
        wax = null
      }
      applyTransport()
    },
    setPaused(p) {
      if (paused === p) return
      paused = p
      applyTransport()
    },
    destroy() {
      if (destroyed) return
      destroyed = true
      if (ticker !== null) clearInterval(ticker)
      ticker = null
      for (const [t, resolve] of timers) {
        clearTimeout(t)
        resolve()
      }
      timers.clear()
      jingles.clear()
      engine?.dispose()
      engine = null
      current = null
      wax = null
      if (ctx) {
        ctx.removeEventListener('statechange', onRunning)
        document.removeEventListener('visibilitychange', onVisible)
        if (ctx.state !== 'closed') void ctx.close().catch(() => {})
      }
      ctx = null
      mixer = null
    },
  }
  audioInternals.set(audio, () => ({ ctx, mixer }))
  return audio
}
