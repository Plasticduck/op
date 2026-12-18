// Checks only (the dev page and scripts/cart/audio-check.mjs): render a song, jingle, effect
// or the engine through the real mixer in an OfflineAudioContext and measure what came out.
// Nothing in the game imports this file.
import { createEngine } from './engine'
import { createMixer } from './mixer'
import { SFX_IDS, playSfx } from './sfx'
import { FAST, FAST_KEY, createSongPlayer } from './song'
import type { CompiledSong } from './song'
import { JINGLE_IDS, SONG_IDS, jingleOf, jingleSeconds, songOf, waxSong } from './songs'
import type { EngineState, JingleId, SfxId, SongId } from './types'

export interface RenderSpec {
  kind: 'song' | 'jingle' | 'sfx' | 'wax' | 'engine' | 'pile'
  id?: string
  fast?: boolean
  /** Songs: one voice by name, or 'drums', alone. */
  only?: string
}

export interface RenderStats {
  /** Seconds measured: one loop of a song, the whole of anything else. */
  seconds: number
  peak: number
  rmsDb: number
  dc: number
  /** Samples at or over full scale. */
  clipped: number
  /** Samples that are not numbers at all. */
  bad: number
  /** Songs: what happens where the loop comes round. */
  seam: 'continuous' | 'silent' | 'click' | 'none'
  seamRmsDb: number
  /** The longest stretch under -55 dB inside the measured part, seconds. */
  longestSilence: number
  /** When the last sound above -55 dB ends, seconds from the start. */
  soundSeconds: number
  /**
   * How bright it is and how its loudness is spread over its length, for telling two effects
   * apart by numbers: zero crossings a second while it sounds (a thump is a few hundred, a
   * chime several thousand), and the share of its energy in each fifth of its length.
   */
  crossings: number
  shape: number[]
}

export interface SongStats {
  bpm: number
  bars: number
  loopSeconds: number
  drumHits: number
  leadHigh: number
  voices: { name: string; notes: number; low: number; high: number; barsActive: number; perBar: number }[]
}

const RATE = 44100
// Chrome's compressor dips for its first 160 ms in any new context: start after it.
const START = 0.5
const db = (x: number) => (x > 1e-9 ? 20 * Math.log10(x) : -180)

function measure(buffer: AudioBuffer, from: number, to: number, seamAt: number | null): RenderStats {
  const chans: Float32Array[] = []
  for (let c = 0; c < buffer.numberOfChannels; c++) chans.push(buffer.getChannelData(c))
  const a = Math.max(0, Math.floor(from * RATE))
  const b = Math.min(buffer.length, Math.floor(to * RATE))
  let peak = 0
  let sum = 0
  let dcSum = 0
  let clipped = 0
  let bad = 0
  for (const data of chans) {
    for (let i = a; i < b; i++) {
      const x = data[i]
      if (!Number.isFinite(x)) {
        bad++
        continue
      }
      const m = x < 0 ? -x : x
      if (m > peak) peak = m
      if (m >= 0.999) clipped++
      sum += x * x
      dcSum += x
    }
  }
  const n = Math.max(1, (b - a) * chans.length)

  // Loudness in 50 ms windows: the silences, and where the sound ends.
  const win = Math.floor(RATE * 0.05)
  const quiet = Math.pow(10, -55 / 20)
  let run = 0
  let longest = 0
  let lastLoud = 0
  for (let i = 0; i + win <= buffer.length; i += win) {
    let s = 0
    for (const data of chans) for (let k = i; k < i + win; k++) s += data[k] * data[k]
    const rms = Math.sqrt(s / (win * chans.length))
    const inside = i >= a && i + win <= b
    if (rms < quiet) {
      if (inside) run += win
    } else {
      lastLoud = i + win
      run = 0
    }
    if (run > longest) longest = run
  }

  let seam: RenderStats['seam'] = 'none'
  let seamRmsDb = -180
  if (seamAt !== null) {
    const mid = Math.floor(seamAt * RATE)
    const half = Math.floor(RATE * 0.1)
    let s = 0
    let count = 0
    for (const data of chans) {
      for (let i = Math.max(1, mid - half); i < Math.min(buffer.length, mid + half); i++) {
        s += data[i] * data[i]
        count++
      }
    }
    seamRmsDb = db(Math.sqrt(s / Math.max(1, count)))
    // A click is a sample-to-sample jump far outside anything else in the song.
    const data = chans[0]
    let usual = 0
    for (let i = a + 1; i < b; i += 7) {
      const d = Math.abs(data[i] - data[i - 1])
      if (d > usual) usual = d
    }
    let jump = 0
    const near = Math.floor(RATE * 0.004)
    for (let i = Math.max(1, mid - near); i < Math.min(buffer.length, mid + near); i++) jump = Math.max(jump, Math.abs(data[i] - data[i - 1]))
    seam = seamRmsDb < -50 ? 'silent' : jump > usual * 1.5 && jump > 0.2 ? 'click' : 'continuous'
  }

  // From the measured part's start to where the sound ends: how often it crosses zero, and
  // where in that stretch its energy lies.
  // (The crossings are counted in 6 ms pieces and averaged by each piece's energy, so a faint
  // hiss trailing off after a thump does not make the thump look bright.)
  const end = Math.max(a + 5, Math.min(b, lastLoud))
  const first = chans[0]
  const piece = 256
  let crossed = 0
  let pieceEnergy = 0
  let weighted = 0
  const shape = [0, 0, 0, 0, 0]
  let energy = 0
  for (let i = a + 1; i < end; i++) {
    const x = first[i]
    if (x >= 0 !== (first[i - 1] >= 0)) crossed++
    pieceEnergy += x * x
    shape[Math.min(4, Math.floor(((i - a) / (end - a)) * 5))] += x * x
    if ((i - a) % piece === 0 || i === end - 1) {
      weighted += crossed * pieceEnergy
      energy += pieceEnergy
      crossed = 0
      pieceEnergy = 0
    }
  }

  return {
    crossings: energy > 0 ? weighted / energy / (piece / RATE) : 0,
    shape: shape.map((s) => (energy > 0 ? s / energy : 0)),
    seconds: (b - a) / RATE,
    peak,
    rmsDb: db(Math.sqrt(sum / n)),
    dc: dcSum / n,
    clipped,
    bad,
    seam,
    seamRmsDb,
    longestSilence: longest / RATE,
    soundSeconds: lastLoud / RATE,
  }
}

async function renderLoop(song: CompiledSong, mul: number, only?: string, key = 0): Promise<RenderStats> {
  const spb = 60 / (song.bpm * mul)
  const loop = song.beats * spb
  const extraBeats = song.beatsPerBar * 2
  const total = START + loop + extraBeats * spb + 0.5
  const ctx = new OfflineAudioContext(2, Math.ceil(total * RATE), RATE)
  const mixer = createMixer(ctx)
  createSongPlayer(mixer.kit, song, mixer.song, { only }).scheduleAll(START, song.beats + extraBeats, mul, key)
  const buffer = await ctx.startRendering()
  return measure(buffer, START, START + loop, START + loop)
}

/** Something that plays once, from START. Measured over `measured` seconds (default: all of it). */
async function renderOnce(seconds: number, fill: (mixer: ReturnType<typeof createMixer>) => void, measured = seconds): Promise<RenderStats> {
  const ctx = new OfflineAudioContext(2, Math.ceil((START + seconds) * RATE), RATE)
  const mixer = createMixer(ctx)
  fill(mixer)
  const buffer = await ctx.startRendering()
  const stats = measure(buffer, START, START + measured, null)
  return { ...stats, soundSeconds: Math.max(0, stats.soundSeconds - START) }
}

/** A lap in eight seconds: pull away, drift, boost, run wide, take off, coast, switch off. */
function engineScript(t: number): EngineState | null {
  if (t >= 7.4) return null
  const speed = t < 3 ? t / 3 : t < 6.6 ? 1 : Math.max(0, 1 - (t - 6.6) * 1.2)
  return {
    speed: t >= 4 && t < 5 ? 1.25 : speed,
    throttle: t < 6.6 ? 1 : 0,
    drifting: t >= 3 && t < 4,
    boosting: t >= 4 && t < 5,
    offroad: t >= 5 && t < 6,
    airborne: t >= 6 && t < 6.5,
  }
}

export function render(spec: RenderSpec): Promise<RenderStats> {
  if (spec.kind === 'song') return renderLoop(songOf(spec.id as SongId), spec.fast ? FAST : 1, spec.only, spec.fast ? FAST_KEY : 0)
  if (spec.kind === 'wax') return renderLoop(waxSong(), 1)
  if (spec.kind === 'jingle') {
    const id = spec.id as JingleId
    return renderOnce(
      jingleSeconds(id) + 1.5,
      (mixer) => {
        const song = jingleOf(id)
        createSongPlayer(mixer.kit, song, mixer.jingle).scheduleAll(START, song.beats, 1)
      },
      jingleSeconds(id),
    )
  }
  if (spec.kind === 'sfx') return renderOnce(2.5, (mixer) => playSfx(mixer.kit, mixer.sfx, spec.id as SfxId, START, 1, 0, 1))
  if (spec.kind === 'pile') {
    // The worst the limiter will be asked to hold: a loud song, a jingle over it, the engine
    // flat out, and the biggest effects all on one instant, three times.
    return renderOnce(6, (mixer) => {
      const song = songOf('lubbock')
      createSongPlayer(mixer.kit, song, mixer.song).scheduleAll(START, 12 * song.beatsPerBar, 1)
      const jingle = jingleOf('finalLap')
      createSongPlayer(mixer.kit, jingle, mixer.jingle).scheduleAll(START + 1, jingle.beats, 1)
      createEngine(mixer.kit, mixer.sfx).set({ speed: 1.3, throttle: 1, drifting: true, boosting: true, offroad: true, airborne: false }, START)
      const big: SfxId[] = ['hit', 'mudStorm', 'boost', 'countGo', 'balloonPop', 'bump', 'splat']
      for (const at of [1, 2.5, 4]) for (const id of big) playSfx(mixer.kit, mixer.sfx, id, START + at, 1, 0, 1)
    })
  }
  return renderOnce(8.5, (mixer) => {
    const engine = createEngine(mixer.kit, mixer.sfx)
    for (let t = 0; t < 8; t += 1 / 30) engine.set(engineScript(t), START + t)
  })
}

export function songStats(kind: 'song' | 'jingle' | 'wax', id?: string): SongStats {
  const song = kind === 'wax' ? waxSong() : kind === 'jingle' ? jingleOf(id as JingleId) : songOf(id as SongId)
  return {
    bpm: song.bpm,
    bars: song.bars,
    loopSeconds: (song.beats * 60) / song.bpm,
    drumHits: song.drumHits,
    leadHigh: song.leadHigh,
    voices: song.stats.map((v) => ({ ...v, perBar: Math.round((v.notes / song.bars) * 10) / 10 })),
  }
}

export function list(): { songs: string[]; jingles: string[]; sfx: string[] } {
  return { songs: [...SONG_IDS], jingles: [...JINGLE_IDS], sfx: [...SFX_IDS] }
}

/** Every song, jingle and the wax tune compiled: what is wrong with how any of them is written. */
export function compileErrors(): string[] {
  const errors: string[] = []
  const attempt = (make: () => unknown) => {
    try {
      make()
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err))
    }
  }
  for (const id of SONG_IDS) attempt(() => songOf(id))
  for (const id of JINGLE_IDS) attempt(() => jingleOf(id))
  attempt(() => waxSong())
  return errors
}

/** Each written tune of a song (the `notes` voices) as pitches in order, for the likeness check. */
export function tunes(kind: 'song' | 'jingle' | 'wax', id?: string): { voice: string; midi: number[]; bars: number[] }[] {
  const song = kind === 'wax' ? waxSong() : kind === 'jingle' ? jingleOf(id as JingleId) : songOf(id as SongId)
  const out: { voice: string; midi: number[]; bars: number[] }[] = []
  song.voiceNames.forEach((name, v) => {
    if (song.def.voices[name].kind !== 'notes') return
    const notes = song.events.filter((e) => e.voice === v)
    out.push({ voice: name, midi: notes.map((e) => e.midi), bars: notes.map((e) => Math.floor(e.beat / song.beatsPerBar + 1e-6) + 1) })
  })
  return out
}
