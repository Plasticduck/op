// The mixing desk, the same live and in the offline checks: a music bus (with a duck for
// jingles), an effects bus, and a master with a gentle limiter and a ceiling behind it.
import { createKit } from './synth'
import type { Kit } from './synth'

export interface Mixer {
  ctx: BaseAudioContext
  kit: Kit
  /** Songs and the wax tune go in here: under the music volume and ducked by jingles. */
  song: GainNode
  /** Jingles: under the music volume, never ducked. */
  jingle: GainNode
  /** Effects and the engine. */
  sfx: GainNode
  musicVol: GainNode
  sfxVol: GainNode
  mute: GainNode
}

/** How far a jingle pushes the song down. */
export const DUCK = 0.16

export function createMixer(ctx: BaseAudioContext): Mixer {
  const kit = createKit(ctx)
  const song = ctx.createGain()
  const jingle = ctx.createGain()
  const sfx = ctx.createGain()
  const musicVol = ctx.createGain()
  const sfxVol = ctx.createGain()
  const pre = ctx.createGain()
  // Headroom: several voices, drums and an effect can land on one sample.
  pre.gain.value = 0.9
  // One-to-one FM (the electric piano) leaves a little DC behind; nothing below 22 Hz is music.
  const rumble = ctx.createBiquadFilter()
  rumble.type = 'highpass'
  rumble.frequency.value = 22
  rumble.Q.value = 0.7
  const limiter = ctx.createDynamicsCompressor()
  limiter.threshold.value = -6
  limiter.knee.value = 6
  limiter.ratio.value = 10
  limiter.attack.value = 0.003
  limiter.release.value = 0.12
  // The compressor adds make-up gain of its own (1.27 at these settings, measured); this takes
  // it back, so anything under the threshold leaves at the level it came in.
  const post = ctx.createGain()
  post.gain.value = 0.875
  // The limiter needs a few milliseconds to react, so a pile-up of effects can slip a peak past
  // it. This rounds off anything above 0.8 and can never put out more than 0.95: no clipping,
  // whatever lands together. Below 0.8 it changes nothing.
  const ceiling = ctx.createWaveShaper()
  const curve = new Float32Array(2049)
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1
    const m = Math.abs(x)
    curve[i] = Math.sign(x) * (m <= 0.8 ? m : 0.8 + 0.19 * Math.tanh((m - 0.8) / 0.19))
  }
  ceiling.curve = curve
  const mute = ctx.createGain()

  song.connect(musicVol)
  jingle.connect(musicVol)
  musicVol.connect(pre)
  sfx.connect(sfxVol)
  sfxVol.connect(pre)
  pre.connect(rumble)
  rumble.connect(limiter)
  limiter.connect(post)
  post.connect(ceiling)
  ceiling.connect(mute)
  mute.connect(ctx.destination)
  return { ctx, kit, song, jingle, sfx, musicVol, sfxVol, mute }
}
