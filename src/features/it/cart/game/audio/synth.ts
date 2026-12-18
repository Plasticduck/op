// The instruments. Every note and drum hit is a handful of Web Audio nodes scheduled at an
// exact time, so the same code plays live (the lookahead scheduler in song.ts) and renders
// in an OfflineAudioContext (the checks). Nothing here keeps state between notes but the
// Kit: the noise buffer, the wave shapes, the overdrive curve and the room, made once per context.

export type PatchId =
  | 'brass' // the horn section's tune: detuned saws that scoop into the note as the filter opens
  | 'horns' // the section's stabs: brighter and shorter
  | 'trumpet' // one bright horn with a quick vibrato
  | 'sax'
  | 'flute'
  | 'lead' // a narrow pulse with a late vibrato
  | 'synth' // a bright saw lead
  | 'dist' // an overdriven guitar, one string
  | 'fiddle'
  | 'accordion'
  | 'harmonica'
  | 'banjo'
  | 'piano'
  | 'pizz' // plucked strings
  | 'steelpan'
  | 'vibes'
  | 'organ'
  | 'steel' // slides up into the note, then sings: a pedal steel
  | 'twang' // a plucked electric guitar
  | 'muted' // palm-muted chug
  | 'marimba'
  | 'bell' // a glockenspiel
  | 'epiano'
  | 'clav'
  | 'pad'
  | 'strings'
  | 'whistle'
  | 'pickBass'
  | 'slapBass'
  | 'upright'
  | 'subBass'
  | 'fingerBass'
  | 'synthBass'

export type DrumId =
  | 'kick'
  | 'snare'
  | 'hat'
  | 'open'
  | 'tomH'
  | 'tomM'
  | 'tomL'
  | 'ride'
  | 'crash'
  | 'clap'
  | 'shaker'
  | 'sleigh'
  | 'cowbell'
  | 'block'
  | 'rim'
  | 'tamb'
  | 'congaH'
  | 'congaL'
  | 'timbale'
  | 'agogoH'
  | 'agogoL'
  | 'splash'
  | 'cast' // castanets

export const DRUM_IDS: readonly DrumId[] = [
  'kick',
  'snare',
  'hat',
  'open',
  'tomH',
  'tomM',
  'tomL',
  'ride',
  'crash',
  'clap',
  'shaker',
  'sleigh',
  'cowbell',
  'block',
  'rim',
  'tamb',
  'congaH',
  'congaL',
  'timbale',
  'agogoH',
  'agogoL',
  'splash',
  'cast',
]

export interface Kit {
  ctx: BaseAudioContext
  /** Two seconds of white noise, the same samples every time. */
  noise: AudioBuffer
  organ: PeriodicWave
  pulse25: PeriodicWave
  pulse12: PeriodicWave
  /** The overdrive's curve. */
  drive: Float32Array<ArrayBuffer>
  /** A small room's echo, for the songs' reverb. */
  room: AudioBuffer
  /** Where in the noise the next burst starts, so hits do not all sound alike. */
  noiseAt: number
}

/** Envelopes end here instead of at zero: an exponential ramp cannot reach zero. */
export const FLOOR = 0.0001

export function mtof(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12)
}

function pulseWave(ctx: BaseAudioContext, duty: number): PeriodicWave {
  const n = 48
  const real = new Float32Array(n)
  const imag = new Float32Array(n)
  for (let i = 1; i < n; i++) real[i] = (2 / (i * Math.PI)) * Math.sin(i * Math.PI * duty)
  return ctx.createPeriodicWave(real, imag)
}

export function createKit(ctx: BaseAudioContext): Kit {
  const len = Math.floor(ctx.sampleRate * 2)
  const noise = ctx.createBuffer(1, len, ctx.sampleRate)
  const data = noise.getChannelData(0)
  let seed = 0x2f6e2b1
  for (let i = 0; i < len; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0
    data[i] = (seed >>> 8) / 8388608 - 1
  }
  // Drawbars: a fundamental with a few clean overtones.
  const real = new Float32Array(10)
  const imag = new Float32Array(10)
  imag[1] = 1
  imag[2] = 0.55
  imag[3] = 0.4
  imag[4] = 0.22
  imag[6] = 0.14
  imag[8] = 0.08
  const drive = new Float32Array(1025)
  for (let i = 0; i < drive.length; i++) drive[i] = Math.tanh(((i / (drive.length - 1)) * 2 - 1) * 3)
  // The room: 1.3 s of noise dying away, duller as it goes, different in each ear.
  const roomLen = Math.floor(ctx.sampleRate * 1.3)
  const room = ctx.createBuffer(2, roomLen, ctx.sampleRate)
  const quiet = Math.floor(ctx.sampleRate * 0.012)
  for (let c = 0; c < 2; c++) {
    const out = room.getChannelData(c)
    let low = 0
    for (let i = 0; i < roomLen; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0
      const x = i / roomLen
      // A one-pole low-pass that closes as the tail goes on.
      low += (0.55 - 0.42 * x) * ((seed >>> 8) / 8388608 - 1 - low)
      // Nothing for the first 12 ms, so the echo stands a little behind the note.
      out[i] = i < quiet ? 0 : low * (1 - x) * (1 - x) * Math.exp(-3.2 * x)
    }
  }
  return {
    ctx,
    noise,
    organ: ctx.createPeriodicWave(real, imag),
    pulse25: pulseWave(ctx, 0.25),
    pulse12: pulseWave(ctx, 0.125),
    drive,
    room,
    noiseAt: 0,
  }
}

/**
 * Attack, decay to a sustain level, hold to `off`, release. Built from ramps with known
 * values only, so every browser draws the same curve. Returns when the sound is over.
 */
export function adsr(p: AudioParam, t: number, off: number, peak: number, a: number, d: number, s: number, r: number): number {
  const sus = Math.max(FLOOR, peak * s)
  const release = Math.max(off, t + a + 0.004)
  p.setValueAtTime(0, t)
  p.linearRampToValueAtTime(peak, t + a)
  if (release >= t + a + d) {
    p.exponentialRampToValueAtTime(sus, t + a + d)
    p.setValueAtTime(sus, release)
  } else {
    // Let go while still decaying: release from wherever the decay had got to.
    const k = (release - (t + a)) / d
    p.exponentialRampToValueAtTime(Math.max(FLOOR, peak * Math.pow(sus / peak, k)), release)
  }
  p.exponentialRampToValueAtTime(FLOOR, release + r)
  p.setValueAtTime(0, release + r + 0.002)
  return release + r + 0.004
}

/** A hit: up at once, then down to nothing over `dur`. */
export function hitEnv(p: AudioParam, t: number, peak: number, dur: number, attack = 0.002): void {
  p.setValueAtTime(0, t)
  p.linearRampToValueAtTime(peak, t + attack)
  p.exponentialRampToValueAtTime(FLOOR, t + attack + dur)
  p.setValueAtTime(0, t + attack + dur + 0.002)
}

const clampHz = (f: number) => Math.min(13000, Math.max(60, f))

type WaveName = OscillatorType | 'pulse25' | 'pulse12' | 'organ'

function setWave(kit: Kit, o: OscillatorNode, w: WaveName): void {
  if (w === 'pulse25') o.setPeriodicWave(kit.pulse25)
  else if (w === 'pulse12') o.setPeriodicWave(kit.pulse12)
  else if (w === 'organ') o.setPeriodicWave(kit.organ)
  else o.type = w
}

interface Layer {
  wave: WaveName
  /** Frequency as a multiple of the note. */
  ratio?: number
  cents?: number
  level?: number
}

/**
 * Oscillators, then (each optional) an overdrive, a high-pass, a resonance and a sweeping
 * low-pass, into one volume envelope: most patches.
 */
interface Simple {
  layers: Layer[]
  level: number
  a: number
  d: number
  s: number
  r: number
  /**
   * Cutoff in Hz, from one value to the other over `time`, plus `track` times the note's own
   * frequency. `then` moves it on to a third value: a horn's blare that settles.
   */
  filter?: { q: number; from: number; to: number; time: number; track?: number; then?: { to: number; time: number } }
  /** Take out everything under this many Hz, so a part leaves the bass its room. */
  hp?: number
  /** A fixed resonance: the nose of a reed or a horn. */
  formant?: { hz: number; q: number; db: number }
  vib?: { rate: number; cents: number; delay: number }
  /** Start this many cents off and glide in. */
  slide?: { cents: number; time: number }
  /** Gain into the overdrive. */
  drive?: number
  /** A burst of noise on the attack: breath, a pick, a thumb on the string. */
  click?: { level: number; dur: number; hz: number; q?: number; type?: BiquadFilterType }
}

const SIMPLE: Partial<Record<PatchId, Simple>> = {
  brass: {
    layers: [{ wave: 'sawtooth', cents: -6 }, { wave: 'sawtooth', cents: 7 }, { wave: 'pulse25', level: 0.3 }],
    level: 0.19,
    a: 0.016,
    d: 0.25,
    s: 0.78,
    r: 0.08,
    filter: { q: 1.5, from: 420, to: 4000, time: 0.04, track: 1.5, then: { to: 2300, time: 0.24 } },
    hp: 170,
    vib: { rate: 5.6, cents: 9, delay: 0.24 },
    slide: { cents: -34, time: 0.034 },
  },
  horns: {
    layers: [{ wave: 'sawtooth' }, { wave: 'sawtooth', cents: 11 }],
    level: 0.24,
    a: 0.006,
    d: 0.15,
    s: 0.55,
    r: 0.055,
    filter: { q: 1.4, from: 650, to: 5400, time: 0.02, track: 1.5, then: { to: 2500, time: 0.13 } },
    hp: 240,
    slide: { cents: -22, time: 0.022 },
  },
  trumpet: {
    layers: [{ wave: 'pulse25' }, { wave: 'sawtooth', level: 0.7 }],
    level: 0.2,
    a: 0.014,
    d: 0.2,
    s: 0.8,
    r: 0.07,
    filter: { q: 1.2, from: 520, to: 4600, time: 0.03, track: 1.5, then: { to: 3000, time: 0.2 } },
    hp: 220,
    formant: { hz: 1350, q: 2, db: 6 },
    vib: { rate: 6, cents: 13, delay: 0.16 },
    slide: { cents: -30, time: 0.03 },
  },
  sax: {
    layers: [{ wave: 'sawtooth' }, { wave: 'pulse12', level: 0.5 }],
    level: 0.2,
    a: 0.026,
    d: 0.25,
    s: 0.8,
    r: 0.08,
    filter: { q: 2.2, from: 900, to: 2300, time: 0.05, track: 1.5 },
    hp: 150,
    formant: { hz: 950, q: 2.6, db: 8 },
    vib: { rate: 5.3, cents: 13, delay: 0.2 },
    slide: { cents: -55, time: 0.05 },
    click: { level: 0.05, dur: 0.07, hz: 2600, type: 'highpass' },
  },
  flute: {
    layers: [{ wave: 'sine' }, { wave: 'triangle', level: 0.35 }, { wave: 'sine', ratio: 2, level: 0.1 }],
    level: 0.2,
    a: 0.04,
    d: 0.2,
    s: 0.85,
    r: 0.09,
    vib: { rate: 5.1, cents: 10, delay: 0.16 },
    click: { level: 0.07, dur: 0.06, hz: 3200, q: 1.2, type: 'bandpass' },
  },
  lead: {
    layers: [{ wave: 'pulse25' }, { wave: 'triangle', level: 0.5 }],
    level: 0.22,
    a: 0.006,
    d: 0.12,
    s: 0.7,
    r: 0.06,
    filter: { q: 0.8, from: 4200, to: 3000, time: 0.2, track: 1 },
    vib: { rate: 5.6, cents: 9, delay: 0.16 },
  },
  synth: {
    layers: [{ wave: 'sawtooth' }, { wave: 'pulse25', cents: 7, level: 0.6 }],
    level: 0.17,
    a: 0.008,
    d: 0.16,
    s: 0.8,
    r: 0.07,
    filter: { q: 1.6, from: 5200, to: 3000, time: 0.16, track: 1 },
    vib: { rate: 6, cents: 12, delay: 0.15 },
  },
  dist: {
    layers: [{ wave: 'sawtooth' }, { wave: 'sawtooth', cents: 6, level: 0.6 }],
    level: 0.13,
    a: 0.004,
    d: 0.4,
    s: 0.8,
    r: 0.06,
    drive: 2.2,
    filter: { q: 1.3, from: 4200, to: 2900, time: 0.2 },
    hp: 130,
    vib: { rate: 5.6, cents: 11, delay: 0.26 },
  },
  fiddle: {
    layers: [{ wave: 'sawtooth' }, { wave: 'sawtooth', cents: 6, level: 0.5 }],
    level: 0.2,
    a: 0.045,
    d: 0.2,
    s: 0.85,
    r: 0.08,
    filter: { q: 1, from: 2400, to: 3400, time: 0.08, track: 1 },
    hp: 340,
    formant: { hz: 2600, q: 2, db: 5 },
    vib: { rate: 6.1, cents: 15, delay: 0.12 },
    slide: { cents: -45, time: 0.05 },
  },
  accordion: {
    layers: [{ wave: 'pulse25', cents: -9 }, { wave: 'pulse25', cents: 9 }, { wave: 'sawtooth', ratio: 2, level: 0.22 }],
    level: 0.14,
    a: 0.024,
    d: 0.1,
    s: 0.9,
    r: 0.06,
    filter: { q: 0.8, from: 3000, to: 3800, time: 0.05, track: 1 },
    hp: 200,
  },
  harmonica: {
    layers: [{ wave: 'pulse25' }, { wave: 'pulse12', cents: 5, level: 0.6 }],
    level: 0.17,
    a: 0.035,
    d: 0.15,
    s: 0.85,
    r: 0.07,
    filter: { q: 1, from: 2600, to: 3600, time: 0.06, track: 1 },
    hp: 300,
    formant: { hz: 1800, q: 3, db: 7 },
    vib: { rate: 5.4, cents: 17, delay: 0.1 },
    slide: { cents: -40, time: 0.06 },
  },
  banjo: {
    layers: [{ wave: 'pulse12' }, { wave: 'sawtooth', level: 0.5 }],
    level: 0.34,
    a: 0.002,
    d: 0.2,
    s: 0.03,
    r: 0.05,
    filter: { q: 2, from: 7500, to: 1300, time: 0.06, track: 2 },
    hp: 280,
    click: { level: 0.12, dur: 0.012, hz: 3800, q: 1.5, type: 'bandpass' },
  },
  piano: {
    layers: [{ wave: 'triangle' }, { wave: 'sawtooth', level: 0.4 }, { wave: 'sine', ratio: 2, level: 0.2 }],
    level: 0.3,
    a: 0.002,
    d: 0.9,
    s: 0.1,
    r: 0.12,
    filter: { q: 0.7, from: 5200, to: 950, time: 0.26, track: 2 },
  },
  pizz: {
    layers: [{ wave: 'sawtooth', cents: -6 }, { wave: 'sawtooth', cents: 6 }],
    level: 0.3,
    a: 0.003,
    d: 0.16,
    s: 0.01,
    r: 0.06,
    filter: { q: 1, from: 3200, to: 700, time: 0.07, track: 1.5 },
  },
  organ: { layers: [{ wave: 'organ' }], level: 0.26, a: 0.006, d: 0.05, s: 0.92, r: 0.045, vib: { rate: 6.4, cents: 6, delay: 0.02 }, click: { level: 0.05, dur: 0.01, hz: 2400, q: 1, type: 'bandpass' } },
  steel: {
    layers: [{ wave: 'sawtooth' }, { wave: 'triangle', ratio: 2, level: 0.35 }],
    level: 0.28,
    a: 0.012,
    d: 0.5,
    s: 0.6,
    r: 0.16,
    filter: { q: 2, from: 3200, to: 1500, time: 0.3, track: 1.5 },
    vib: { rate: 5.2, cents: 12, delay: 0.2 },
    slide: { cents: -110, time: 0.075 },
  },
  twang: {
    layers: [{ wave: 'sawtooth' }, { wave: 'pulse25', level: 0.4 }],
    level: 0.3,
    a: 0.003,
    d: 0.7,
    s: 0.2,
    r: 0.1,
    filter: { q: 4, from: 5200, to: 650, time: 0.2, track: 1.5 },
  },
  muted: {
    layers: [{ wave: 'sawtooth' }, { wave: 'sawtooth', ratio: 1.5, level: 0.6 }],
    level: 0.2,
    a: 0.003,
    d: 0.11,
    s: 0.02,
    r: 0.03,
    drive: 2,
    filter: { q: 1.5, from: 1900, to: 520, time: 0.07, track: 1 },
  },
  clav: {
    layers: [{ wave: 'pulse12' }],
    level: 0.32,
    a: 0.002,
    d: 0.2,
    s: 0.3,
    r: 0.035,
    filter: { q: 3, from: 6000, to: 1100, time: 0.09, track: 1 },
    hp: 180,
  },
  pad: {
    layers: [{ wave: 'sawtooth', cents: -9 }, { wave: 'sawtooth', cents: 9 }],
    level: 0.12,
    a: 0.28,
    d: 0.4,
    s: 0.8,
    r: 0.5,
    filter: { q: 0.7, from: 700, to: 1300, time: 0.6, track: 1 },
  },
  strings: {
    layers: [{ wave: 'sawtooth', cents: -7 }, { wave: 'sawtooth', cents: 7 }, { wave: 'sawtooth', ratio: 2, level: 0.3 }],
    level: 0.12,
    a: 0.09,
    d: 0.3,
    s: 0.85,
    r: 0.28,
    filter: { q: 0.7, from: 1800, to: 2600, time: 0.3, track: 1 },
    hp: 160,
  },
  whistle: {
    layers: [{ wave: 'sine' }, { wave: 'sine', ratio: 2, level: 0.12 }],
    level: 0.4,
    a: 0.045,
    d: 0.2,
    s: 0.85,
    r: 0.1,
    vib: { rate: 5.4, cents: 16, delay: 0.18 },
    slide: { cents: -60, time: 0.06 },
  },
  pickBass: {
    layers: [{ wave: 'sawtooth' }, { wave: 'sine', level: 0.9 }],
    level: 0.12,
    a: 0.004,
    d: 0.3,
    s: 0.45,
    r: 0.05,
    filter: { q: 2, from: 1700, to: 380, time: 0.13, track: 1 },
  },
  slapBass: {
    layers: [{ wave: 'pulse25' }, { wave: 'sawtooth', level: 0.4 }, { wave: 'sine', level: 0.9 }],
    level: 0.2,
    a: 0.002,
    d: 0.22,
    s: 0.3,
    r: 0.035,
    filter: { q: 6, from: 4200, to: 400, time: 0.065, track: 1.5 },
    click: { level: 0.1, dur: 0.012, hz: 2200, type: 'highpass' },
  },
  upright: {
    layers: [{ wave: 'triangle' }, { wave: 'sine', level: 0.6 }],
    level: 0.24,
    a: 0.004,
    d: 0.3,
    s: 0.12,
    r: 0.07,
    filter: { q: 1, from: 1500, to: 600, time: 0.05, track: 2 },
    slide: { cents: 45, time: 0.03 },
  },
  subBass: { layers: [{ wave: 'triangle' }, { wave: 'sine', level: 0.8 }], level: 0.24, a: 0.008, d: 0.2, s: 0.85, r: 0.08 },
  fingerBass: {
    layers: [{ wave: 'triangle' }, { wave: 'sawtooth', level: 0.3 }, { wave: 'sine', level: 0.7 }],
    level: 0.13,
    a: 0.005,
    d: 0.35,
    s: 0.5,
    r: 0.06,
    filter: { q: 1.2, from: 1200, to: 420, time: 0.1, track: 1.5 },
  },
  synthBass: {
    layers: [{ wave: 'sawtooth' }, { wave: 'square', level: 0.5 }],
    level: 0.17,
    a: 0.003,
    d: 0.18,
    s: 0.45,
    r: 0.04,
    filter: { q: 7, from: 2600, to: 320, time: 0.09, track: 1 },
  },
}

/** One note, or several sharing a filter and an envelope (a chord: far fewer nodes than a note each). */
function simple(kit: Kit, dest: AudioNode, P: Simple, t: number, freqs: number[], off: number, vel: number): void {
  const ctx = kit.ctx
  const n = freqs.length
  const f = freqs[n >> 1]
  // A chord is as loud as one note of the patch, not as loud as the notes added up.
  const peak = (P.level * vel) / Math.sqrt(n)
  const amp = ctx.createGain()
  const end = adsr(amp.gain, t, off, peak, P.a, P.d, P.s, P.r)
  let head: AudioNode = amp
  const before = (node: AudioNode) => {
    node.connect(head)
    head = node
  }
  if (P.filter) {
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.Q.value = P.filter.q
    const bright = 0.55 + 0.45 * vel
    const track = (P.filter.track ?? 0) * f
    lp.frequency.setValueAtTime(clampHz(P.filter.from * bright + track), t)
    lp.frequency.exponentialRampToValueAtTime(clampHz(P.filter.to * bright + track), t + P.filter.time)
    if (P.filter.then) lp.frequency.exponentialRampToValueAtTime(clampHz(P.filter.then.to * bright + track), t + P.filter.time + P.filter.then.time)
    before(lp)
  }
  if (P.formant) {
    const nose = ctx.createBiquadFilter()
    nose.type = 'peaking'
    nose.frequency.value = P.formant.hz
    nose.Q.value = P.formant.q
    nose.gain.value = P.formant.db
    before(nose)
  }
  if (P.hp) {
    const hp = ctx.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.value = P.hp
    hp.Q.value = 0.7
    before(hp)
  }
  if (P.drive) {
    const shaper = ctx.createWaveShaper()
    shaper.curve = kit.drive
    const push = ctx.createGain()
    // The same push whatever the chord's size, so a chord is not fuzzier than a note.
    push.gain.value = P.drive / Math.sqrt(n)
    before(shaper)
    before(push)
  }
  let wobble: GainNode | null = null
  if (P.vib && end - t > P.vib.delay + 0.05) {
    const lfo = ctx.createOscillator()
    lfo.frequency.value = P.vib.rate
    wobble = ctx.createGain()
    wobble.gain.setValueAtTime(0, t + P.vib.delay)
    wobble.gain.linearRampToValueAtTime(P.vib.cents, t + P.vib.delay + 0.16)
    lfo.connect(wobble)
    lfo.start(t)
    lfo.stop(end)
  }
  let last: OscillatorNode | null = null
  for (const note of freqs) {
    for (const layer of P.layers) {
      const o = ctx.createOscillator()
      setWave(kit, o, layer.wave)
      o.frequency.value = note * (layer.ratio ?? 1)
      const cents = layer.cents ?? 0
      if (P.slide) {
        o.detune.setValueAtTime(cents + P.slide.cents, t)
        o.detune.linearRampToValueAtTime(cents, t + P.slide.time)
      } else if (cents) {
        o.detune.value = cents
      }
      if (wobble) wobble.connect(o.detune)
      if (layer.level !== undefined && layer.level !== 1) {
        const g = ctx.createGain()
        g.gain.value = layer.level
        o.connect(g)
        g.connect(head)
      } else {
        o.connect(head)
      }
      o.start(t)
      o.stop(end)
      last = o
    }
  }
  if (P.click) filtered(kit, dest, t, P.click.type ?? 'highpass', P.click.hz, P.click.q ?? 0.7, P.click.level * vel, P.click.dur)
  amp.connect(dest)
  if (last) last.onended = () => amp.disconnect()
}

function marimba(kit: Kit, dest: AudioNode, t: number, f: number, off: number, vel: number): void {
  const ctx = kit.ctx
  const out = ctx.createGain()
  out.gain.value = 1
  // Low bars ring longer than high ones.
  const ring = Math.min(0.9, Math.max(0.22, 150 / f))
  const body = ctx.createOscillator()
  body.frequency.value = f
  const bodyAmp = ctx.createGain()
  const end = adsr(bodyAmp.gain, t, off, 0.6 * vel, 0.002, ring, 0, 0.06)
  body.connect(bodyAmp)
  bodyAmp.connect(out)
  const knock = ctx.createOscillator()
  knock.frequency.value = f * 4
  const knockAmp = ctx.createGain()
  hitEnv(knockAmp.gain, t, 0.2 * vel, 0.07)
  knock.connect(knockAmp)
  knockAmp.connect(out)
  body.start(t)
  body.stop(end)
  knock.start(t)
  knock.stop(t + 0.09)
  out.connect(dest)
  body.onended = () => out.disconnect()
}

/** Two-operator FM: a carrier whose pitch is shaken by a modulator that dies away. */
function fm(kit: Kit, dest: AudioNode, t: number, f: number, off: number, vel: number, ratio: number, index: number, indexDecay: number, level: number, d: number, s: number, r: number): void {
  const ctx = kit.ctx
  const car = ctx.createOscillator()
  car.frequency.value = f
  const mod = ctx.createOscillator()
  mod.frequency.value = f * ratio
  const depth = ctx.createGain()
  depth.gain.setValueAtTime(f * index * (0.4 + 0.6 * vel), t)
  depth.gain.exponentialRampToValueAtTime(Math.max(0.5, f * index * 0.06), t + indexDecay)
  mod.connect(depth)
  depth.connect(car.frequency)
  const amp = ctx.createGain()
  const end = adsr(amp.gain, t, off, level * vel, 0.003, d, s, r)
  car.connect(amp)
  amp.connect(dest)
  car.start(t)
  mod.start(t)
  car.stop(end)
  mod.stop(end)
  car.onended = () => amp.disconnect()
}

/** A steel pan: the note with its octave ringing loud at first, and the stick's ping above both. */
function steelpan(kit: Kit, dest: AudioNode, t: number, f: number, off: number, vel: number): void {
  // Pans ring on after the stick has left, however short the note is written.
  const ring = Math.max(off, t + 0.22)
  fm(kit, dest, t, f, ring, vel, 2, 1.5, 0.16, 0.36, 0.55, 0.04, 0.14)
  thump(kit, dest, t, 'sine', f * 2, f * 2, 0.01, 0.13 * vel, 0.2)
  thump(kit, dest, t, 'sine', f * 3.01, f * 3, 0.01, 0.06 * vel, 0.07)
}

function one(kit: Kit, dest: AudioNode, patch: PatchId, t: number, f: number, off: number, vel: number): void {
  if (patch === 'marimba') marimba(kit, dest, t, f, off, vel)
  else if (patch === 'bell') fm(kit, dest, t, f, off, vel, 3.51, 1.5, 0.5, 0.45, 1.3, 0, 0.25)
  else if (patch === 'epiano') fm(kit, dest, t, f, off, vel, 1, 1.1, 0.4, 0.3, 1.1, 0.22, 0.12)
  else if (patch === 'vibes') fm(kit, dest, t, f, Math.max(off, t + 0.3), vel, 4, 0.45, 0.09, 0.36, 1.3, 0.02, 0.3)
  else if (patch === 'steelpan') steelpan(kit, dest, t, f, off, vel)
  else {
    const P = SIMPLE[patch]
    if (P) simple(kit, dest, P, t, [f], off, vel)
  }
}

/** One note. `dur` is how long the key is held; the patch's release rings after it. */
export function playNote(kit: Kit, dest: AudioNode, patch: PatchId, t: number, midi: number, dur: number, vel: number): void {
  one(kit, dest, patch, t, mtof(midi), t + Math.max(0.03, dur), vel)
}

/** Several notes struck together: a chord, or a tune in harmony. */
export function playStack(kit: Kit, dest: AudioNode, patch: PatchId, t: number, midis: number[], dur: number, vel: number): void {
  const off = t + Math.max(0.03, dur)
  const P = SIMPLE[patch]
  if (P) {
    simple(kit, dest, P, t, midis.map(mtof), off, vel)
    return
  }
  const each = vel / Math.sqrt(midis.length)
  for (const midi of midis) one(kit, dest, patch, t, mtof(midi), off, each)
}

function noiseBurst(kit: Kit, t: number, dur: number): AudioBufferSourceNode {
  const src = kit.ctx.createBufferSource()
  src.buffer = kit.noise
  kit.noiseAt = (kit.noiseAt + 0.137) % 1.2
  src.start(t, kit.noiseAt, dur + 0.02)
  return src
}

function filtered(kit: Kit, dest: AudioNode, t: number, type: BiquadFilterType, hz: number, q: number, peak: number, dur: number, attack = 0.002): void {
  const ctx = kit.ctx
  const src = noiseBurst(kit, t, dur + attack)
  const filter = ctx.createBiquadFilter()
  filter.type = type
  filter.frequency.value = hz
  filter.Q.value = q
  const amp = ctx.createGain()
  hitEnv(amp.gain, t, peak, dur, attack)
  src.connect(filter)
  filter.connect(amp)
  amp.connect(dest)
  src.onended = () => amp.disconnect()
}

function thump(kit: Kit, dest: AudioNode, t: number, type: OscillatorType, f0: number, f1: number, sweep: number, peak: number, dur: number): void {
  const ctx = kit.ctx
  const o = ctx.createOscillator()
  o.type = type
  o.frequency.setValueAtTime(f0, t)
  o.frequency.exponentialRampToValueAtTime(f1, t + sweep)
  const amp = ctx.createGain()
  hitEnv(amp.gain, t, peak, dur)
  o.connect(amp)
  amp.connect(dest)
  o.start(t)
  o.stop(t + dur + 0.02)
  o.onended = () => amp.disconnect()
}

function jingleTones(kit: Kit, dest: AudioNode, t: number, peak: number, dur: number): void {
  for (const hz of [4186, 5588, 6644]) thump(kit, dest, t, 'sine', hz, hz, 0.01, peak, dur)
}

/** Two squares through a band: a cowbell, or an agogo when tuned higher. */
function metal(kit: Kit, dest: AudioNode, t: number, low: number, high: number, band: number, peak: number, dur: number): void {
  const ctx = kit.ctx
  const bp = ctx.createBiquadFilter()
  bp.type = 'bandpass'
  bp.frequency.value = band
  bp.Q.value = 2.5
  bp.connect(dest)
  thump(kit, bp, t, 'square', low, low, 0.01, peak, dur)
  thump(kit, bp, t, 'square', high, high, 0.01, peak, dur)
  // Free the filter once both squares are done.
  const done = ctx.createOscillator()
  done.start(t)
  done.stop(t + dur + 0.1)
  done.onended = () => bp.disconnect()
}

export function playDrum(kit: Kit, dest: AudioNode, drum: DrumId, t: number, vel: number): void {
  switch (drum) {
    case 'kick':
      thump(kit, dest, t, 'sine', 165, 47, 0.075, 1.0 * vel, 0.28)
      thump(kit, dest, t, 'triangle', 1500, 260, 0.014, 0.24 * vel, 0.022)
      break
    case 'snare':
      // The wires, the crack on top of them, and two notes of the shell.
      filtered(kit, dest, t, 'highpass', 1500, 0.7, 0.5 * vel, 0.19)
      filtered(kit, dest, t, 'bandpass', 3600, 0.9, 0.4 * vel * vel, 0.055)
      thump(kit, dest, t, 'triangle', 205, 170, 0.05, 0.46 * vel, 0.1)
      thump(kit, dest, t, 'sine', 335, 290, 0.04, 0.2 * vel, 0.06)
      break
    case 'hat':
      filtered(kit, dest, t, 'highpass', 7800, 0.7, 0.26 * vel, 0.04)
      filtered(kit, dest, t, 'bandpass', 10500, 1.6, 0.13 * vel, 0.024)
      break
    case 'open':
      filtered(kit, dest, t, 'highpass', 7200, 0.7, 0.28 * vel, 0.3)
      break
    case 'tomH':
      thump(kit, dest, t, 'sine', 240, 150, 0.16, 0.75 * vel, 0.26)
      break
    case 'tomM':
      thump(kit, dest, t, 'sine', 175, 105, 0.18, 0.8 * vel, 0.3)
      break
    case 'tomL':
      thump(kit, dest, t, 'sine', 125, 72, 0.2, 0.85 * vel, 0.36)
      break
    case 'ride':
      filtered(kit, dest, t, 'bandpass', 6800, 0.9, 0.3 * vel, 0.42)
      thump(kit, dest, t, 'sine', 5200, 5200, 0.01, 0.03 * vel, 0.25)
      break
    case 'crash':
      filtered(kit, dest, t, 'highpass', 4300, 0.6, 0.36 * vel, 1.3)
      break
    case 'splash':
      filtered(kit, dest, t, 'highpass', 5600, 0.6, 0.3 * vel, 0.5)
      break
    case 'clap':
      filtered(kit, dest, t, 'bandpass', 1400, 1.1, 0.5 * vel, 0.012)
      filtered(kit, dest, t + 0.013, 'bandpass', 1400, 1.1, 0.5 * vel, 0.012)
      filtered(kit, dest, t + 0.026, 'bandpass', 1400, 1.1, 0.55 * vel, 0.15)
      break
    case 'shaker':
      filtered(kit, dest, t, 'highpass', 6200, 0.7, 0.24 * vel, 0.06, 0.018)
      break
    case 'sleigh':
      filtered(kit, dest, t, 'bandpass', 7600, 3.5, 0.5 * vel, 0.16, 0.004)
      jingleTones(kit, dest, t, 0.035 * vel, 0.13)
      break
    case 'cowbell':
      metal(kit, dest, t, 540, 800, 800, 0.3 * vel, 0.2)
      break
    case 'agogoH':
      metal(kit, dest, t, 1010, 1510, 1400, 0.24 * vel, 0.16)
      break
    case 'agogoL':
      metal(kit, dest, t, 760, 1135, 1050, 0.24 * vel, 0.18)
      break
    case 'block':
      thump(kit, dest, t, 'sine', 1180, 1020, 0.03, 0.5 * vel, 0.055)
      thump(kit, dest, t, 'triangle', 2350, 2100, 0.02, 0.1 * vel, 0.03)
      break
    case 'cast':
      filtered(kit, dest, t, 'bandpass', 2900, 4, 0.5 * vel, 0.03)
      thump(kit, dest, t, 'triangle', 1650, 1500, 0.02, 0.22 * vel, 0.028)
      break
    case 'rim':
      thump(kit, dest, t, 'triangle', 440, 410, 0.02, 0.5 * vel, 0.04)
      filtered(kit, dest, t, 'highpass', 3200, 0.7, 0.22 * vel, 0.014)
      break
    case 'tamb':
      filtered(kit, dest, t, 'highpass', 9000, 0.7, 0.26 * vel, 0.1, 0.003)
      jingleTones(kit, dest, t, 0.02 * vel, 0.09)
      break
    case 'congaH':
      thump(kit, dest, t, 'sine', 345, 300, 0.05, 0.55 * vel, 0.15)
      filtered(kit, dest, t, 'bandpass', 2600, 1.5, 0.2 * vel, 0.016)
      break
    case 'congaL':
      thump(kit, dest, t, 'sine', 235, 200, 0.06, 0.6 * vel, 0.22)
      filtered(kit, dest, t, 'bandpass', 1900, 1.5, 0.14 * vel, 0.016)
      break
    case 'timbale':
      thump(kit, dest, t, 'triangle', 540, 480, 0.04, 0.45 * vel, 0.17)
      filtered(kit, dest, t, 'bandpass', 4200, 1.2, 0.26 * vel, 0.03)
      break
  }
}
