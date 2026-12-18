// The player's kart motor: a few oscillators and two noise layers that run the whole race
// and are steered, never rebuilt. Every change is one smoothed parameter move, sent only
// when the number actually changed, so a call per frame costs next to nothing.
import type { Kit } from './synth'
import type { EngineState } from './types'

export interface EngineSynth {
  /** Steer the motor toward this state from `at` on. null lets it die away. */
  set(state: EngineState | null, at: number): void
  /** Paused: silent, but still where it was. */
  hold(on: boolean, at: number): void
  dispose(): void
}

/** How quickly the motor follows the numbers, as a time constant in seconds. */
const GLIDE = 0.06

export function createEngine(kit: Kit, dest: AudioNode): EngineSynth {
  const ctx = kit.ctx
  const now = ctx.currentTime

  const out = ctx.createGain()
  out.gain.value = 0
  const gate = ctx.createGain()
  gate.gain.value = 1
  out.connect(gate)
  gate.connect(dest)

  // The motor: a saw, a square an octave under it and a fifth above for the buzz.
  const tone = ctx.createBiquadFilter()
  tone.type = 'lowpass'
  tone.Q.value = 1.1
  tone.frequency.value = 500
  const putter = ctx.createGain()
  putter.gain.value = 0.8
  tone.connect(putter)
  putter.connect(out)

  const main = ctx.createOscillator()
  main.type = 'sawtooth'
  const sub = ctx.createOscillator()
  sub.type = 'square'
  const subLevel = ctx.createGain()
  subLevel.gain.value = 0.5
  const fifth = ctx.createOscillator()
  fifth.type = 'sawtooth'
  fifth.detune.value = 11
  const fifthLevel = ctx.createGain()
  fifthLevel.gain.value = 0.3
  // Boosting adds a strained octave on top.
  const scream = ctx.createOscillator()
  scream.type = 'sawtooth'
  scream.detune.value = -8
  const screamLevel = ctx.createGain()
  screamLevel.gain.value = 0
  main.connect(tone)
  sub.connect(subLevel)
  subLevel.connect(tone)
  fifth.connect(fifthLevel)
  fifthLevel.connect(tone)
  scream.connect(screamLevel)
  screamLevel.connect(tone)

  // The firing strokes: the level wobbles at a quarter of the motor's pitch.
  const stroke = ctx.createOscillator()
  stroke.type = 'sine'
  const strokeDepth = ctx.createGain()
  strokeDepth.gain.value = 0.2
  stroke.connect(strokeDepth)
  strokeDepth.connect(putter.gain)

  // Tyres: a scrub for the drift and a rumble for the rough.
  const hiss = ctx.createBufferSource()
  hiss.buffer = kit.noise
  hiss.loop = true
  const skidBand = ctx.createBiquadFilter()
  skidBand.type = 'bandpass'
  skidBand.frequency.value = 1900
  skidBand.Q.value = 3
  const skid = ctx.createGain()
  skid.gain.value = 0
  const roughBand = ctx.createBiquadFilter()
  roughBand.type = 'lowpass'
  roughBand.frequency.value = 190
  const rough = ctx.createGain()
  rough.gain.value = 0
  hiss.connect(skidBand)
  skidBand.connect(skid)
  skid.connect(out)
  hiss.connect(roughBand)
  roughBand.connect(rough)
  rough.connect(out)

  const oscs = [main, sub, fifth, scream, stroke]
  for (const o of oscs) o.start(now)
  hiss.start(now)

  // What each parameter was last told, so an unchanged number is not sent again.
  let hz = 0
  let cutoff = 0
  let level = -1
  let depth = -1
  let skidLevel = -1
  let roughLevel = -1
  let screamAmount = -1
  let disposed = false

  const pitch = (f: number, at: number) => {
    if (Math.abs(f - hz) < 0.4) return
    hz = f
    main.frequency.setTargetAtTime(f, at, GLIDE)
    sub.frequency.setTargetAtTime(f / 2, at, GLIDE)
    fifth.frequency.setTargetAtTime(f * 1.5, at, GLIDE)
    scream.frequency.setTargetAtTime(f * 2, at, GLIDE)
    stroke.frequency.setTargetAtTime(f / 4, at, GLIDE)
  }

  return {
    set(state, at) {
      if (disposed) return
      if (!state) {
        if (level !== 0) {
          level = 0
          out.gain.setTargetAtTime(0, at, 0.08)
        }
        return
      }
      const speed = state.speed < 0 ? 0 : state.speed > 1.4 ? 1.4 : state.speed
      const throttle = state.throttle < 0 ? 0 : state.throttle > 1 ? 1 : state.throttle
      // Revs: mostly speed, a little throttle; free-wheeling in the air, strained when boosting.
      let rev = 0.16 + 0.72 * speed + 0.1 * throttle
      if (state.airborne) rev += 0.1 + 0.08 * throttle
      if (state.boosting) rev *= 1.1
      pitch(54 * Math.pow(2, rev * 1.85), at)

      const bright = 380 + 1500 * speed + 1500 * throttle * (0.4 + 0.6 * speed) + (state.boosting ? 1500 : 0) + (state.airborne ? 500 : 0)
      if (Math.abs(bright - cutoff) > 12) {
        cutoff = bright
        tone.frequency.setTargetAtTime(bright, at, GLIDE)
      }
      const loud = (0.048 + 0.04 * throttle + 0.016 * speed) * (state.airborne ? 0.7 : 1)
      if (Math.abs(loud - level) > 0.001) {
        level = loud
        out.gain.setTargetAtTime(loud, at, GLIDE)
      }
      const wobble = state.offroad ? 0.45 : 0.2
      if (wobble !== depth) {
        depth = wobble
        strokeDepth.gain.setTargetAtTime(wobble, at, GLIDE)
      }
      const scrub = state.drifting && !state.airborne ? 0.5 + 0.9 * (speed > 1 ? 1 : speed) : 0
      if (Math.abs(scrub - skidLevel) > 0.01) {
        skidLevel = scrub
        skid.gain.setTargetAtTime(scrub, at, 0.04)
      }
      const rumble = state.offroad && !state.airborne ? 1.2 + 2.2 * (speed > 1 ? 1 : speed) : 0
      if (Math.abs(rumble - roughLevel) > 0.01) {
        roughLevel = rumble
        rough.gain.setTargetAtTime(rumble, at, 0.05)
      }
      const strain = state.boosting ? 0.55 : 0
      if (strain !== screamAmount) {
        screamAmount = strain
        screamLevel.gain.setTargetAtTime(strain, at, 0.05)
      }
    },
    hold(on, at) {
      if (disposed) return
      gate.gain.setTargetAtTime(on ? 0 : 1, at, 0.02)
    },
    dispose() {
      if (disposed) return
      disposed = true
      for (const o of oscs) {
        try {
          o.stop()
        } catch {
          // Never started in a closed context.
        }
      }
      try {
        hiss.stop()
        gate.disconnect()
      } catch {
        // Already gone with its context.
      }
    },
  }
}
