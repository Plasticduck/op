// The effects: each a few oscillators and noise bursts scheduled at once. Short, and each
// with a shape of its own so they can be told apart with the music on.
import { FLOOR } from './synth'
import type { Kit } from './synth'
import type { SfxId } from './types'

interface Fx {
  kit: Kit
  out: AudioNode
  /** When the effect starts. */
  t: number
  /** Pitch ratio asked for by the caller. */
  p: number
}

interface ToneOpts {
  /** Seconds after the effect starts. */
  at?: number
  attack?: number
  /** Seconds at full level before the decay. */
  hold?: number
  wave?: OscillatorType
}

/** A swept oscillator with a hit envelope. */
function tone(fx: Fx, f0: number, f1: number, dur: number, vol: number, o: ToneOpts = {}): void {
  const ctx = fx.kit.ctx
  const t = fx.t + (o.at ?? 0)
  const attack = o.attack ?? 0.004
  const hold = o.hold ?? 0
  const osc = ctx.createOscillator()
  osc.type = o.wave ?? 'sine'
  osc.frequency.setValueAtTime(f0 * fx.p, t)
  if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1 * fx.p, t + dur)
  const amp = ctx.createGain()
  amp.gain.setValueAtTime(0, t)
  amp.gain.linearRampToValueAtTime(vol, t + attack)
  if (hold) amp.gain.setValueAtTime(vol, t + attack + hold)
  amp.gain.exponentialRampToValueAtTime(FLOOR, t + dur)
  amp.gain.setValueAtTime(0, t + dur + 0.002)
  osc.connect(amp)
  amp.connect(fx.out)
  osc.start(t)
  osc.stop(t + dur + 0.01)
  osc.onended = () => amp.disconnect()
}

interface NoiseOpts {
  at?: number
  attack?: number
  q?: number
}

/** Filtered noise whose filter can sweep. */
function noise(fx: Fx, type: BiquadFilterType, f0: number, f1: number, dur: number, vol: number, o: NoiseOpts = {}): void {
  const kit = fx.kit
  const ctx = kit.ctx
  const t = fx.t + (o.at ?? 0)
  const attack = o.attack ?? 0.003
  const src = ctx.createBufferSource()
  src.buffer = kit.noise
  // Longer than the buffer's tail from any offset would allow: loop it.
  src.loop = true
  kit.noiseAt = (kit.noiseAt + 0.173) % 1.2
  const filter = ctx.createBiquadFilter()
  filter.type = type
  filter.Q.value = o.q ?? 0.8
  // The filter follows the caller's pitch only gently: a shifted hiss still has to sound like itself.
  const k = Math.sqrt(fx.p)
  filter.frequency.setValueAtTime(f0 * k, t)
  if (f1 !== f0) filter.frequency.exponentialRampToValueAtTime(f1 * k, t + dur)
  const amp = ctx.createGain()
  amp.gain.setValueAtTime(0, t)
  amp.gain.linearRampToValueAtTime(vol, t + attack)
  amp.gain.exponentialRampToValueAtTime(FLOOR, t + dur)
  amp.gain.setValueAtTime(0, t + dur + 0.002)
  src.connect(filter)
  filter.connect(amp)
  amp.connect(fx.out)
  src.start(t, kit.noiseAt)
  src.stop(t + dur + 0.01)
  src.onended = () => amp.disconnect()
}

/** Quick notes one after another. */
function run(fx: Fx, notes: number[], gap: number, dur: number, vol: number, wave: OscillatorType = 'triangle', at = 0): void {
  notes.forEach((hz, i) => tone(fx, hz, hz, dur, vol, { at: at + i * gap, wave }))
}

/** A struck bell: a tone and a quieter, shorter overtone. */
function ding(fx: Fx, hz: number, dur: number, vol: number, at = 0): void {
  tone(fx, hz, hz, dur, vol, { at })
  tone(fx, hz * 3.01, hz * 3.01, dur * 0.4, vol * 0.25, { at })
}

const SFX: Record<SfxId, (fx: Fx) => void> = {
  // menus
  move: (fx) => tone(fx, 1040, 1040, 0.05, 0.19, { wave: 'triangle' }),
  confirm: (fx) => run(fx, [660, 990], 0.065, 0.13, 0.32),
  back: (fx) => run(fx, [520, 347], 0.065, 0.12, 0.3),
  pick: (fx) => {
    run(fx, [523, 659, 784, 1047], 0.05, 0.16, 0.26)
    noise(fx, 'highpass', 7000, 9000, 0.25, 0.08, { at: 0.15 })
  },
  // the start
  countBeep: (fx) => {
    tone(fx, 440, 440, 0.24, 0.34, { wave: 'triangle', hold: 0.12 })
    tone(fx, 880, 880, 0.2, 0.08, { hold: 0.1 })
  },
  countGo: (fx) => {
    tone(fx, 880, 880, 0.6, 0.34, { wave: 'triangle', hold: 0.3 })
    tone(fx, 1320, 1320, 0.55, 0.14, { hold: 0.25 })
    tone(fx, 1760, 1760, 0.5, 0.07, { hold: 0.2 })
  },
  rocketStart: (fx) => {
    noise(fx, 'bandpass', 420, 3200, 0.55, 0.68, { q: 1.4, attack: 0.03 })
    tone(fx, 150, 640, 0.5, 0.3, { wave: 'sawtooth', attack: 0.02 })
  },
  // driving
  hop: (fx) => tone(fx, 270, 540, 0.09, 0.3, { wave: 'triangle' }),
  driftStart: (fx) => {
    noise(fx, 'bandpass', 2300, 1500, 0.22, 0.46, { q: 4 })
    tone(fx, 320, 230, 0.12, 0.2, { wave: 'triangle' })
  },
  sparkUp: (fx) => {
    run(fx, [1320, 1760, 2349], 0.04, 0.09, 0.2)
    noise(fx, 'highpass', 8000, 8000, 0.08, 0.08)
  },
  miniBoost: (fx) => {
    noise(fx, 'bandpass', 650, 2700, 0.3, 0.55, { q: 1.2, attack: 0.01 })
    tone(fx, 230, 540, 0.26, 0.25, { wave: 'sawtooth' })
  },
  boost: (fx) => {
    noise(fx, 'bandpass', 320, 3600, 0.65, 0.4, { q: 1.1, attack: 0.03 })
    tone(fx, 110, 450, 0.55, 0.18, { wave: 'sawtooth', attack: 0.02 })
    tone(fx, 70, 140, 0.4, 0.3)
  },
  bump: (fx) => {
    tone(fx, 165, 68, 0.13, 0.46)
    noise(fx, 'lowpass', 700, 300, 0.06, 0.23)
  },
  wall: (fx) => {
    noise(fx, 'lowpass', 1100, 220, 0.18, 0.5)
    tone(fx, 115, 58, 0.12, 0.35, { wave: 'square' })
  },
  land: (fx) => {
    tone(fx, 125, 55, 0.11, 0.36)
    noise(fx, 'lowpass', 450, 250, 0.07, 0.18)
  },
  // A spring let go: the wheels thump off the lip, a tone leaps up two octaves, air rushes by.
  // (No growl and no rumble under it: those are the boost's.)
  jump: (fx) => {
    tone(fx, 190, 85, 0.07, 0.34)
    tone(fx, 215, 860, 0.28, 0.32, { wave: 'triangle', attack: 0.012 })
    tone(fx, 430, 1720, 0.22, 0.08, { attack: 0.012 })
    noise(fx, 'highpass', 2200, 6500, 0.34, 0.11, { attack: 0.06 })
  },
  // Zip, zip, ting: two quick slides up and a bell on top. Nothing else here slides twice.
  trick: (fx) => {
    tone(fx, 760, 2280, 0.075, 0.2, { wave: 'triangle' })
    tone(fx, 1140, 3040, 0.075, 0.18, { wave: 'triangle', at: 0.075 })
    ding(fx, 2093, 0.34, 0.2, 0.15)
    noise(fx, 'highpass', 7500, 10500, 0.22, 0.07, { at: 0.15 })
  },
  // The whole kart comes down, back wheels then front: two thumps where `land`, a bump and a
  // wall have one, the second the deeper, and the tyres chirp.
  landBig: (fx) => {
    tone(fx, 175, 70, 0.08, 0.3)
    tone(fx, 140, 40, 0.2, 0.5, { at: 0.07 })
    noise(fx, 'lowpass', 900, 200, 0.14, 0.3, { at: 0.07 })
    noise(fx, 'bandpass', 2700, 1900, 0.07, 0.15, { q: 5, at: 0.1 })
  },
  // The trick's own tune paid out: one long slide up where the call had two short ones, and the
  // bell at the top of it.
  trickLand: (fx) => {
    tone(fx, 880, 2640, 0.17, 0.2, { wave: 'triangle', attack: 0.01 })
    ding(fx, 2637, 0.4, 0.2, 0.16)
    noise(fx, 'highpass', 7000, 10000, 0.3, 0.06, { at: 0.16 })
  },
  // Places changing hands: two soft notes, up a fourth for a place won and down one for a place lost.
  placeUp: (fx) => run(fx, [988, 1319], 0.05, 0.085, 0.17, 'sine'),
  placeDown: (fx) => run(fx, [740, 554], 0.06, 0.09, 0.15, 'sine'),
  spin: (fx) => {
    run(fx, [930, 780, 650, 540, 450, 370], 0.085, 0.1, 0.24)
    noise(fx, 'bandpass', 1800, 700, 0.55, 0.14, { q: 2 })
  },
  fall: (fx) => tone(fx, 980, 130, 0.9, 0.3, { attack: 0.02, hold: 0.3 }),
  rescue: (fx) => {
    ;[400, 520, 660, 820, 1040].forEach((hz, i) => tone(fx, hz, hz * 1.5, 0.07, 0.26, { at: i * 0.075 }))
  },
  lap: (fx) => {
    ding(fx, 784, 0.35, 0.3)
    ding(fx, 1175, 0.5, 0.3, 0.13)
  },
  // items
  itemBox: (fx) => {
    noise(fx, 'highpass', 5000, 9000, 0.09, 0.26)
    run(fx, [660, 880, 1320], 0.045, 0.1, 0.24, 'triangle', 0.02)
  },
  rouletteTick: (fx) => tone(fx, 1500, 1500, 0.022, 0.14, { wave: 'square', attack: 0.001 }),
  rouletteStop: (fx) => {
    ding(fx, 1568, 0.45, 0.24)
    ding(fx, 2093, 0.4, 0.16, 0.02)
  },
  slickDrop: (fx) => {
    tone(fx, 520, 170, 0.15, 0.4)
    noise(fx, 'lowpass', 900, 400, 0.06, 0.2, { at: 0.08 })
  },
  sudsShot: (fx) => {
    noise(fx, 'bandpass', 3200, 900, 0.2, 0.36, { q: 1.5 })
    tone(fx, 950, 300, 0.16, 0.26)
  },
  sudsBounce: (fx) => {
    tone(fx, 300, 620, 0.06, 0.3, { wave: 'triangle' })
    tone(fx, 620, 420, 0.08, 0.2, { wave: 'triangle', at: 0.05 })
  },
  seeker: (fx) => {
    tone(fx, 300, 950, 0.28, 0.26, { wave: 'sawtooth', attack: 0.02 })
    noise(fx, 'bandpass', 1500, 4200, 0.3, 0.3, { q: 2, attack: 0.02 })
    tone(fx, 1900, 1900, 0.09, 0.18, { at: 0.26 })
  },
  seekerWarn: (fx) => {
    tone(fx, 1250, 1250, 0.07, 0.37, { wave: 'triangle', hold: 0.04 })
    tone(fx, 1250, 1250, 0.07, 0.37, { wave: 'triangle', hold: 0.04, at: 0.13 })
  },
  hit: (fx) => {
    noise(fx, 'lowpass', 2600, 300, 0.28, 0.43)
    tone(fx, 210, 58, 0.22, 0.4)
    tone(fx, 92, 80, 0.09, 0.15, { wave: 'square' })
  },
  waxOn: (fx) => {
    run(fx, [523, 659, 784, 1047, 1319, 1568, 2093], 0.05, 0.14, 0.2)
    noise(fx, 'highpass', 6000, 10000, 0.55, 0.1, { attack: 0.1 })
  },
  mudStorm: (fx) => {
    noise(fx, 'lowpass', 340, 80, 1.25, 0.8, { attack: 0.05 })
    tone(fx, 72, 38, 1.1, 0.5, { attack: 0.03 })
    noise(fx, 'lowpass', 1400, 300, 0.2, 0.3)
  },
  splat: (fx) => {
    noise(fx, 'lowpass', 1900, 220, 0.2, 0.44)
    tone(fx, 230, 88, 0.13, 0.28)
  },
  shieldPop: (fx) => {
    tone(fx, 1500, 300, 0.055, 0.3)
    noise(fx, 'highpass', 4000, 4000, 0.03, 0.15)
  },
  balloonPop: (fx) => {
    noise(fx, 'highpass', 1100, 700, 0.075, 0.44, { attack: 0.001 })
    tone(fx, 520, 110, 0.05, 0.28)
  },
  // the world
  gust: (fx) => noise(fx, 'bandpass', 480, 1300, 0.95, 0.66, { q: 1.2, attack: 0.32 }),
  critter: (fx) => {
    tone(fx, 1800, 2700, 0.06, 0.26)
    tone(fx, 2100, 1650, 0.08, 0.24, { at: 0.09 })
  },
  wash: (fx) => {
    noise(fx, 'highpass', 2400, 3600, 1.0, 0.2, { attack: 0.25 })
    noise(fx, 'lowpass', 520, 380, 0.9, 0.23, { attack: 0.2 })
  },
}

export const SFX_IDS = Object.keys(SFX) as SfxId[]

/** Schedule an effect at `t`. `volume` 0..1, `pan` -1..1, `pitch` a ratio. */
export function playSfx(kit: Kit, dest: AudioNode, id: SfxId, t: number, volume: number, pan: number, pitch: number): void {
  const make = SFX[id]
  if (!make) return
  const ctx = kit.ctx
  let out: AudioNode = dest
  if (volume !== 1 || pan !== 0) {
    const level = ctx.createGain()
    level.gain.value = Math.max(0, Math.min(1.5, volume))
    if (pan !== 0 && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner()
      panner.pan.value = Math.max(-1, Math.min(1, pan))
      level.connect(panner)
      panner.connect(dest)
    } else {
      level.connect(dest)
    }
    out = level
  }
  make({ kit, out, t, p: Math.max(0.25, Math.min(4, pitch)) })
}
