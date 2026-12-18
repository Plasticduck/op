// The song format, its compiler and its player.
//
// A song is sections of bars played in an order, each with a chord line, a pattern per voice
// and drum lines. Patterns are text, one token per step, bars split by `|`:
//
//   notes voices     "E5 - G5 E5 C5 . D5 E5"     a note name starts a note, `-` holds it, `.` rests;
//                                                "E5+C5" is two notes at once (the first is the tune)
//   degrees voices   "1 . 1 5_ 1 . 3 5"          chord tones of whatever chord is sounding:
//                                                1 root, 3 its third, 5 its fifth, 7 its seventh,
//                                                8 the octave; b3 #4 b7 ...; `_` an octave down, `^` up
//   chords voices    "x..x..x-"                  the whole chord: x hit, X accent, o soft, - hold
//   drums            "x...x...x...x..."          x hit, X accent, o ghost
//
// A bar's step length is the bar divided by its token count: 4 tokens are quarters, 8 eighths,
// 16 sixteenths, 12 triplets. `%` repeats the bar before; an empty bar rests; a pattern shorter
// than its section starts over. `!` after a note accents it, `?` plays it softly.
// `swing` pushes the off-beat eighths late (1/6 is a triplet shuffle); triplet bars are not swung.
// `swing16` does the same to the off-beat sixteenths instead: a funk shuffle.
// A section can be `like` another: it takes that one's chords, parts and drums and replaces
// only what it writes itself.
import { DRUM_IDS, playDrum, playNote, playStack } from './synth'
import type { DrumId, Kit, PatchId } from './synth'

export type VoiceKind = 'notes' | 'degrees' | 'chords'

export interface VoiceDef {
  kind: VoiceKind
  patch: PatchId
  /** 0..1. */
  vol: number
  /** -1..1. */
  pan?: number
  /** degrees: the lowest MIDI note a chord root may take. chords: the lowest note of the voicing. */
  low?: number
  /** How much of each note's length sounds, 0..1 (default 0.92). */
  gate?: number
  /** 0..1 of the voice sent to the song's echo. */
  echo?: number
  /** 0..1 of the voice sent to the room. */
  rev?: number
  /** Play every note again this many semitones away (12: in octaves), a little softer. */
  double?: number
  /** chords: leave the root to the bass when the chord has four notes or more. */
  rootless?: boolean
}

export interface SectionDef {
  /** Another section this one copies, replacing only the chords, parts and drums written here. */
  like?: string
  /** Needed unless the section is `like` another. */
  bars?: number
  chords?: string
  /** A pattern per voice name. A voice left out rests. */
  parts?: Record<string, string>
  drums?: Partial<Record<DrumId, string>>
}

export interface SongDef {
  bpm: number
  beatsPerBar?: number
  /** 0 straight .. 1/6 a triplet shuffle. */
  swing?: number
  /** The same for the sixteenths, in place of `swing`: 0 straight .. 1/6. */
  swing16?: number
  /** How loud the room answers (default 0.5); voices send to it with `rev`. */
  room?: number
  /** 0..1 of the drums sent to the room (default 0.1). */
  drumRev?: number
  /** dB, to level the songs with each other. */
  trim?: number
  /** A feedback delay voices can send to: its time in beats. */
  echo?: { beats: number; feedback: number; level?: number }
  drumVol?: number
  voices: Record<string, VoiceDef>
  /** The voice the range check treats as the tune (default: the first). */
  lead?: string
  sections: Record<string, SectionDef>
  order: string[]
  /** False for jingles. */
  loop?: boolean
}

export interface SongEvent {
  /** Beats from the start of the loop. */
  beat: number
  /** Beats; 0 for drums. */
  dur: number
  /** Index into voices; -1 for a drum. */
  voice: number
  midi: number
  vel: number
  drum: DrumId | null
  /** Every note struck together, when there is more than one (`midi` is the first). */
  stack?: number[]
}

export interface VoiceStats {
  name: string
  notes: number
  low: number
  high: number
  /** Bars in which the voice starts at least one note. */
  barsActive: number
}

export interface CompiledSong {
  id: string
  def: SongDef
  bpm: number
  beatsPerBar: number
  bars: number
  /** Loop length in beats. */
  beats: number
  loop: boolean
  events: SongEvent[]
  voiceNames: string[]
  stats: VoiceStats[]
  drumHits: number
  leadHigh: number
  /** For the checks: the chords of each bar in order, as a root (0..11) and semitones above it. */
  harmony: { root: number; tones: number[] }[][]
}

// ---------------------------------------------------------------- chords

const QUALITIES: Record<string, number[]> = {
  '': [0, 4, 7],
  m: [0, 3, 7],
  '7': [0, 4, 7, 10],
  m7: [0, 3, 7, 10],
  maj7: [0, 4, 7, 11],
  '6': [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  '9': [0, 4, 7, 10, 14],
  sus4: [0, 5, 7],
  sus2: [0, 2, 7],
  dim: [0, 3, 6],
  aug: [0, 4, 8],
  '5': [0, 7],
  add9: [0, 4, 7, 14],
  m7b5: [0, 3, 6, 10],
  maj9: [0, 4, 7, 11, 14],
  m9: [0, 3, 7, 10, 14],
  m11: [0, 3, 7, 10, 17],
  '69': [0, 4, 7, 9, 14],
  '11': [0, 7, 10, 14, 17],
  '13': [0, 4, 10, 14, 21],
  '7sus4': [0, 5, 7, 10],
  '7#9': [0, 4, 7, 10, 15],
  '7b9': [0, 4, 7, 10, 13],
  dim7: [0, 3, 6, 9],
}

const PITCH: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

interface Chord {
  root: number
  tones: number[]
}

function pitchClass(letter: string, accidental: string): number {
  return (PITCH[letter] + (accidental === '#' ? 1 : accidental === 'b' ? -1 : 0) + 12) % 12
}

function parseChord(text: string, where: string): Chord {
  const m = /^([A-G])([#b]?)(maj9|maj7|m7b5|m11|m9|m7|m6|m|7sus4|7#9|7b9|dim7|dim|aug|sus4|sus2|add9|69|13|11|9|7|6|5)?$/.exec(text)
  if (!m) throw new Error(`${where}: "${text}" is not a chord`)
  return { root: pitchClass(m[1], m[2]), tones: QUALITIES[m[3] ?? ''] }
}

// Semitones above the root of the major scale's degrees 1..9.
const MAJOR = [0, 0, 2, 4, 5, 7, 9, 11, 12, 14]

function degreeOffset(chord: Chord, accidental: string, degree: number): number {
  if (accidental) return MAJOR[degree] + (accidental === '#' ? 1 : -1)
  const has = (n: number) => chord.tones.some((tone) => tone % 12 === n)
  if (degree === 3) return has(4) ? 4 : has(3) ? 3 : has(5) ? 5 : has(2) ? 2 : 4
  if (degree === 5) return has(7) ? 7 : has(6) ? 6 : has(8) ? 8 : 7
  if (degree === 7) return has(11) ? 11 : has(10) || has(3) ? 10 : has(9) && has(6) ? 9 : 11
  return MAJOR[degree]
}

// ---------------------------------------------------------------- patterns

function barsOf(pattern: string | undefined, count: number, where: string): string[] {
  if (pattern === undefined) return new Array<string>(count).fill('')
  const written = pattern.split('|').map((b) => b.trim())
  if (written.length > count) throw new Error(`${where}: ${written.length} bars written for a ${count}-bar section`)
  for (let i = 0; i < written.length; i++) {
    if (written[i] !== '%') continue
    if (i === 0) throw new Error(`${where}: the first bar cannot be %`)
    written[i] = written[i - 1]
  }
  const out: string[] = []
  for (let i = 0; i < count; i++) out.push(written[i % written.length])
  return out
}

const STEPS_OK = [1, 2, 3, 4, 6, 8, 12, 16, 24]

function stepsIn(tokens: number, beatsPerBar: number, where: string): number {
  if (!STEPS_OK.includes(tokens)) throw new Error(`${where}: a bar of ${tokens} steps does not divide evenly`)
  return beatsPerBar / tokens
}

function warp(beat: number, swing: number): number {
  const whole = Math.floor(beat + 1e-9)
  const f = beat - whole
  const mid = 0.5 + swing
  return whole + (f < 0.5 ? (f * mid) / 0.5 : mid + ((f - 0.5) * (1 - mid)) / 0.5)
}

/** The same within each half beat: the second and fourth sixteenths come late. */
function warp16(beat: number, swing: number): number {
  return warp(beat * 2, swing) / 2
}

interface Whole {
  bars: number
  chords: string
  parts: Record<string, string>
  drums: Partial<Record<DrumId, string>>
}

/** A section with what it copies filled in. */
function resolve(id: string, def: SongDef, name: string, depth = 0): Whole {
  const section = def.sections[name]
  if (!section) throw new Error(`${id}: no section "${name}"`)
  if (depth > 4) throw new Error(`${id}: section "${name}" copies itself`)
  const base = section.like ? resolve(id, def, section.like, depth + 1) : null
  const bars = section.bars ?? base?.bars
  const chords = section.chords ?? base?.chords
  if (!bars || chords === undefined) throw new Error(`${id}: section "${name}" needs bars and chords`)
  return { bars, chords, parts: { ...base?.parts, ...section.parts }, drums: { ...base?.drums, ...section.drums } }
}

function velOf(mark: string): number {
  return mark === '!' ? 1 : mark === '?' ? 0.5 : 0.8
}

// A note being written: its end can still be pushed out by `-`.
interface Open {
  event: SongEvent
  start: number
  end: number
  swung: boolean
}

export function compileSong(id: string, def: SongDef): CompiledSong {
  const beatsPerBar = def.beatsPerBar ?? 4
  const swing = def.swing ?? 0
  const swing16 = def.swing16 ?? 0
  // Where a moment written on the grid really falls.
  const place = (beat: number, swung: boolean) => (!swung ? beat : swing16 ? warp16(beat, swing16) : warp(beat, swing))
  const swings = (step: number) => (swing16 ? Math.abs(step - 0.25) < 1e-6 : swing ? Math.abs(step - 0.5) < 1e-6 || Math.abs(step - 0.25) < 1e-6 : false)
  const harmony: Chord[][] = []
  const voiceNames = Object.keys(def.voices)
  const events: SongEvent[] = []
  const stats: VoiceStats[] = voiceNames.map((name) => ({ name, notes: 0, low: 127, high: 0, barsActive: 0 }))
  const activeBars = voiceNames.map(() => new Set<number>())
  const open: Array<Open | null> = voiceNames.map(() => null)
  let drumHits = 0
  let barBase = 0

  const close = (v: number) => {
    const o = open[v]
    if (!o) return
    open[v] = null
    const gate = def.voices[voiceNames[v]].gate ?? 0.92
    const a = place(o.start, o.swung)
    const b = place(o.end, o.swung)
    o.event.beat = a
    o.event.dur = Math.max(0.06, (b - a) * gate)
  }

  for (const sectionName of def.order) {
    const section = resolve(id, def, sectionName)
    const at = `${id} ${sectionName}`
    for (const name of Object.keys(section.parts)) if (!def.voices[name]) throw new Error(`${at}: no voice "${name}"`)

    // The chord sounding at each moment of the section.
    const chordBars = barsOf(section.chords, section.bars, `${at} chords`).map((bar, i) => {
      const names = bar.split(/\s+/).filter(Boolean)
      if (!names.length) throw new Error(`${at} chords bar ${i + 1}: empty`)
      return names.map((n) => parseChord(n, `${at} chords bar ${i + 1}`))
    })
    for (const list of chordBars) harmony.push(list)
    const chordAt = (bar: number, beatInBar: number): Chord => {
      const list = chordBars[bar]
      return list[Math.min(list.length - 1, Math.floor((beatInBar / beatsPerBar) * list.length + 1e-9))]
    }

    voiceNames.forEach((name, v) => {
      const voice = def.voices[name]
      const bars = barsOf(section.parts[name], section.bars, `${at} ${name}`)
      bars.forEach((bar, b) => {
        const where = `${at} ${name} bar ${b + 1}`
        const tokens = voice.kind === 'chords' ? bar.replace(/\s+/g, '').split('') : bar.split(/\s+/).filter(Boolean)
        if (!tokens.length) {
          close(v)
          return
        }
        const step = stepsIn(tokens.length, beatsPerBar, where)
        tokens.forEach((token, i) => {
          const inBar = i * step
          const start = (barBase + b) * beatsPerBar + inBar
          if (token === '.') {
            close(v)
            return
          }
          if (token === '-') {
            const o = open[v]
            if (o) o.end = start + step
            return
          }
          close(v)
          const chord = chordAt(b, inBar)
          const midis: number[] = []
          let vel: number
          if (voice.kind === 'notes') {
            const mark = /[!?]$/.exec(token)
            for (const name of (mark ? token.slice(0, -1) : token).split('+')) {
              const m = /^([A-G])([#b]?)(-?\d)$/.exec(name)
              if (!m) throw new Error(`${where}: "${token}" is not a note`)
              midis.push(pitchClass(m[1], m[2]) + 12 * (Number(m[3]) + 1) + (m[2] === 'b' && m[1] === 'C' ? -12 : 0) + (m[2] === '#' && m[1] === 'B' ? 12 : 0))
            }
            vel = velOf(mark ? mark[0] : '')
          } else if (voice.kind === 'degrees') {
            const m = /^([b#]?)([1-9])([_^]*)([!?]?)$/.exec(token)
            if (!m) throw new Error(`${where}: "${token}" is not a degree`)
            const low = voice.low ?? 36
            const root = low + ((((chord.root - low) % 12) + 12) % 12)
            let shift = 0
            for (const c of m[3]) shift += c === '^' ? 12 : -12
            midis.push(root + degreeOffset(chord, m[1], Number(m[2])) + shift)
            vel = velOf(m[4])
          } else {
            if (token !== 'x' && token !== 'X' && token !== 'o') throw new Error(`${where}: "${token}" is not x, X, o, - or .`)
            const low = voice.low ?? 55
            const tones = voice.rootless && chord.tones.length >= 4 ? chord.tones.filter((tone) => tone % 12 !== 0) : chord.tones
            for (const tone of tones) midis.push(low + ((((chord.root + tone - low) % 12) + 12) % 12))
            midis.sort((x, y) => x - y)
            vel = token === 'X' ? 1 : token === 'o' ? 0.5 : 0.75
          }
          const made: SongEvent = { beat: start, dur: step, voice: v, midi: midis[0], vel, drum: null }
          if (midis.length > 1) made.stack = midis
          events.push(made)
          for (const midi of midis) {
            stats[v].notes++
            stats[v].low = Math.min(stats[v].low, midi)
            stats[v].high = Math.max(stats[v].high, midi)
          }
          activeBars[v].add(barBase + b)
          open[v] = { event: made, start, end: start + step, swung: swings(step) }
        })
      })
    })

    for (const drum of Object.keys(section.drums) as DrumId[]) {
      if (!DRUM_IDS.includes(drum)) throw new Error(`${at}: no drum "${drum}"`)
      const bars = barsOf(section.drums[drum], section.bars, `${at} ${drum}`)
      bars.forEach((bar, b) => {
        const chars = bar.replace(/\s+/g, '').split('')
        if (!chars.length) return
        const step = stepsIn(chars.length, beatsPerBar, `${at} ${drum} bar ${b + 1}`)
        chars.forEach((c, i) => {
          if (c === '.') return
          if (c !== 'x' && c !== 'X' && c !== 'o') throw new Error(`${at} ${drum} bar ${b + 1}: "${c}" is not x, X, o or .`)
          const raw = (barBase + b) * beatsPerBar + i * step
          events.push({ beat: place(raw, swings(step)), dur: 0, voice: -1, midi: 0, vel: c === 'X' ? 1 : c === 'o' ? 0.42 : 0.8, drum })
          drumHits++
        })
      })
    }
    barBase += section.bars
  }
  voiceNames.forEach((_, v) => close(v))
  stats.forEach((s, v) => {
    s.barsActive = activeBars[v].size
    if (!s.notes) s.low = 0
  })
  events.sort((a, b) => a.beat - b.beat)
  const lead = def.lead ?? voiceNames[0]
  return {
    id,
    def,
    bpm: def.bpm,
    beatsPerBar,
    bars: barBase,
    beats: barBase * beatsPerBar,
    loop: def.loop !== false,
    events,
    voiceNames,
    stats,
    drumHits,
    leadHigh: stats[voiceNames.indexOf(lead)]?.high ?? 0,
    harmony,
  }
}

// ---------------------------------------------------------------- the player

/** How far ahead of the clock notes are handed to Web Audio. */
export const LOOKAHEAD = 0.16
/** The final lap: a little faster, and a semitone up. */
export const FAST = 1.08
export const FAST_KEY = 1

export interface SongPlayer {
  readonly song: CompiledSong
  readonly paused: boolean
  /** A song that does not loop has played its last note. */
  readonly done: boolean
  /** Begin at `at` (context time). `mul` is the tempo multiplier, `key` semitones up or down. */
  start(at: number, mul: number, key?: number): void
  /** Hand over every note due before now + LOOKAHEAD. Call often. */
  tick(now: number): void
  /** Change tempo (and key, if given) at the next bar line. */
  setTempo(mul: number, key?: number): void
  pause(now: number): void
  resume(at: number): void
  /** Fade out and let go of every node. */
  stop(now: number, fade: number): void
  /** Offline: schedule `beats` of the song from `at` in one go. Returns when they end. */
  scheduleAll(at: number, beats: number, mul: number, key?: number): number
}

/** For the checks: hear one voice alone, or watch the schedule instead of playing it. */
export interface PlayerOpts {
  /** A voice name, or 'drums': everything else is silent. */
  only?: string
  /** Called with each note's time and its beat since the start, in place of playing it. */
  trace?: (time: number, beat: number) => void
}

export function createSongPlayer(kit: Kit, song: CompiledSong, dest: AudioNode, opts: PlayerOpts = {}): SongPlayer {
  const ctx = kit.ctx
  const def = song.def
  const baseSpb = 60 / song.bpm

  // Each voice: its level, its place left to right, and a send to the echo.
  const trim = ctx.createGain()
  trim.gain.value = Math.pow(10, (def.trim ?? 0) / 20)
  const fader = ctx.createGain()
  fader.gain.value = 1
  trim.connect(fader)
  fader.connect(dest)

  let delay: DelayNode | null = null
  const echo = def.echo
  if (echo) {
    delay = ctx.createDelay(2)
    delay.delayTime.value = Math.min(1.9, echo.beats * baseSpb)
    const tone = ctx.createBiquadFilter()
    tone.type = 'lowpass'
    tone.frequency.value = 2600
    const feedback = ctx.createGain()
    feedback.gain.value = Math.min(0.8, echo.feedback)
    const wet = ctx.createGain()
    wet.gain.value = echo.level ?? 0.6
    delay.connect(tone)
    tone.connect(feedback)
    feedback.connect(delay)
    tone.connect(wet)
    wet.connect(trim)
  }

  // The room: one echo for every voice that sends to it, so the band sounds in one place.
  let room: ConvolverNode | null = null
  const drumRev = def.drumRev ?? 0.1
  if ((def.room ?? 0.5) > 0 && (drumRev > 0 || song.voiceNames.some((name) => def.voices[name].rev))) {
    room = ctx.createConvolver()
    room.buffer = kit.room
    const wet = ctx.createGain()
    wet.gain.value = def.room ?? 0.5
    room.connect(wet)
    wet.connect(trim)
  }

  const inputs: AudioNode[] = song.voiceNames.map((name) => {
    const voice = def.voices[name]
    const level = ctx.createGain()
    level.gain.value = opts.only && opts.only !== name ? 0 : voice.vol
    let tail: AudioNode = level
    if (voice.pan && typeof ctx.createStereoPanner === 'function') {
      const pan = ctx.createStereoPanner()
      pan.pan.value = voice.pan
      level.connect(pan)
      tail = pan
    }
    tail.connect(trim)
    if (delay && voice.echo) {
      const send = ctx.createGain()
      send.gain.value = voice.echo
      tail.connect(send)
      send.connect(delay)
    }
    if (room && voice.rev) {
      const send = ctx.createGain()
      send.gain.value = voice.rev
      tail.connect(send)
      send.connect(room)
    }
    return level
  })
  const drums = ctx.createGain()
  drums.gain.value = opts.only && opts.only !== 'drums' ? 0 : (def.drumVol ?? 0.62)
  drums.connect(trim)
  if (room && drumRev > 0) {
    const send = ctx.createGain()
    send.gain.value = drumRev
    drums.connect(send)
    send.connect(room)
  }

  const events = song.events
  let running = false
  let paused = false
  let done = false
  let idx = 0
  let loopBase = 0
  let anchorTime = 0
  let anchorBeat = 0
  let mul = 1
  let key = 0
  let spb = baseSpb
  let pendingMul = 0
  let pendingKey = 0
  let pendingBeat = 0
  let pausedBeat = 0
  let lastTime = 0

  const emit = (e: SongEvent, time: number, beat: number) => {
    if (opts.trace) {
      opts.trace(time, beat)
      return
    }
    if (e.drum) {
      playDrum(kit, drums, e.drum, time, e.vel)
      return
    }
    const voice = def.voices[song.voiceNames[e.voice]]
    const dest = inputs[e.voice]
    const dur = e.dur * spb
    if (e.stack) playStack(kit, dest, voice.patch, time, key ? e.stack.map((m) => m + key) : e.stack, dur, e.vel)
    else playNote(kit, dest, voice.patch, time, e.midi + key, dur, e.vel)
    if (voice.double) playNote(kit, dest, voice.patch, time, e.midi + key + voice.double, dur, e.vel * 0.6)
  }

  const retime = (m: number, k: number, atBeat: number) => {
    anchorTime += (atBeat - anchorBeat) * spb
    anchorBeat = atBeat
    mul = m
    key = k
    spb = baseSpb / m
    if (delay && echo) delay.delayTime.setTargetAtTime(Math.min(1.9, echo.beats * spb), anchorTime, 0.05)
  }

  return {
    song,
    get paused() {
      return paused
    },
    get done() {
      return done
    },
    start(at, m, k = 0) {
      key = k
      running = true
      paused = false
      done = false
      idx = 0
      loopBase = 0
      anchorTime = at
      anchorBeat = 0
      mul = m
      spb = baseSpb / m
      pendingMul = 0
      lastTime = at
      if (delay && echo) delay.delayTime.value = Math.min(1.9, echo.beats * spb)
    },
    tick(now) {
      if (!running || paused || !events.length) return
      for (let guard = 0; guard < 4000; guard++) {
        if (idx >= events.length) {
          if (!song.loop) {
            if (now > lastTime + 0.05) done = true
            return
          }
          idx = 0
          loopBase += song.beats
        }
        const e = events[idx]
        const beat = loopBase + e.beat
        if (pendingMul && beat >= pendingBeat - 1e-6) {
          retime(pendingMul, pendingKey, pendingBeat)
          pendingMul = 0
        }
        let time = anchorTime + (beat - anchorBeat) * spb
        if (time > now + LOOKAHEAD) return
        if (time < now - 0.01) {
          // The timer fell behind (a throttled tab): carry on from here, never a burst of late notes.
          const late = now + 0.02 - time
          anchorTime += late
          time += late
        }
        emit(e, time, beat)
        lastTime = time + e.dur * spb
        idx++
      }
    },
    setTempo(m, k = key) {
      if (!running) return
      if (m === mul && k === key && !pendingMul) return
      if (m === mul && k === key) {
        pendingMul = 0
        return
      }
      pendingKey = k
      const next = loopBase + (idx < events.length ? events[idx].beat : song.beats)
      pendingMul = m
      pendingBeat = Math.ceil(next / song.beatsPerBar - 1e-6) * song.beatsPerBar
    },
    pause(now) {
      if (!running || paused) return
      paused = true
      pausedBeat = anchorBeat + (now - anchorTime) / spb
      fader.gain.cancelScheduledValues(now)
      fader.gain.setTargetAtTime(0, now, 0.015)
    },
    resume(at) {
      if (!running || !paused) return
      paused = false
      anchorTime = at
      anchorBeat = pausedBeat
      fader.gain.cancelScheduledValues(at)
      fader.gain.setTargetAtTime(1, at, 0.02)
    },
    stop(now, fade) {
      running = false
      fader.gain.cancelScheduledValues(now)
      fader.gain.setTargetAtTime(0, now, Math.max(0.005, fade / 4))
      const free = () => {
        try {
          fader.disconnect()
        } catch {
          // Already gone with its context.
        }
      }
      if (typeof setTimeout === 'function') setTimeout(free, (fade + 0.4) * 1000)
      else free()
    },
    scheduleAll(at, beats, m, k = 0) {
      const s = baseSpb / m
      spb = s
      key = k
      if (delay && echo) delay.delayTime.value = Math.min(1.9, echo.beats * s)
      if (!events.length) return at + beats * s
      for (let base = 0; base < beats; base += song.beats) {
        for (const e of events) {
          const beat = base + e.beat
          if (beat >= beats) break
          emit(e, at + beat * s, beat)
        }
        if (!song.loop) break
      }
      return at + beats * s
    },
  }
}
