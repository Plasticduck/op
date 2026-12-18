import type { SongDef } from '../song'
import { first, seq, x } from './bars'

// Carlsbad: the caverns. E minor leaning on its flat second (F) for the mystery: vibes and a
// flute trade a sparse tune down a long echo over a bubbling marimba, hand drums and a soft
// bass. The bridge lifts to C and D before the dominant pulls it back underground.
export const carlsbad: SongDef = {
  bpm: 126,
  trim: -2.4,
  drumVol: 0.55,
  room: 0.7,
  echo: { beats: 1.5, feedback: 0.42, level: 0.55 },
  voices: {
    vibes: { kind: 'notes', patch: 'vibes', vol: 1.05, echo: 0.45, rev: 0.4, pan: -0.2 },
    flute: { kind: 'notes', patch: 'flute', vol: 0.7, echo: 0.35, rev: 0.45, pan: 0.2 },
    marimba: { kind: 'degrees', patch: 'marimba', vol: 0.4, low: 52, echo: 0.15, rev: 0.25, pan: 0.3 },
    pad: { kind: 'chords', patch: 'pad', vol: 0.7, low: 52, rev: 0.4, pan: -0.25 },
    bass: { kind: 'degrees', patch: 'fingerBass', vol: 0.72, low: 40, gate: 0.85 },
  },
  sections: {
    A: {
      bars: 8,
      chords: 'Em9 | Em9 | Fmaj7 | Fmaj7 | Em9 | Cmaj7 | Am7 | B7',
      parts: {
        vibes:
          'B5 - - E6 - - D6 - | B5 - - - G5 - F#5 - | A5 - - C6 - - E6 - | C6 - - - A5 - - . | ' +
          'B5 - - E6 - - D6 - | B5 - - G5 - - E5 - | C6 - - A5 - - E5 G5 | F#5 - - D#5 - - . .',
        marimba: '1 . 5 8 . 5 3^ . 8 . 5 8 . 5 3^ 5',
        pad: 'x-------',
        bass: '1 - - 1 - - 5 - | 1 - - 1 - 8 5 -',
      },
      drums: {
        kick: 'x.....x...x.....',
        rim: '....x.......x...',
        shaker: 'o.oxo.oxo.oxo.ox',
        congaH: '..x..x.......xx.',
        congaL: '..........x.....',
        tomL: ' | | | ..............x.',
        splash: first(8, 'x...............'),
      },
    },
    A2: {
      like: 'A',
      parts: {
        flute:
          'E5 G5 B5 D6 - - B5 - | F#5 - - - . E5 F#5 G5 | F5 A5 C6 E6 - - C6 - | A5 - - - . . . . | ' +
          'E5 G5 B5 D6 - - B5 - | G5 - - E5 - - C5 E5 | A5 - - G5 - - E5 C5 | D#5 - - F#5 - - A5 -',
        vibes: 'B5 - - - - - - - | | A5 - - - - - - - | | B5 - - - - - - - | B5 - - - - - - - | C6 - - - - - - - | B5 - - - - - . .',
      },
      drums: {
        snare: seq(x(7, '....o.......x...'), '....o.....x.x.xx'),
        tamb: '....x.......x...',
      },
    },
    B: {
      bars: 8,
      chords: 'Cmaj7 | D | Em9 | Em9 | Cmaj7 | D | B7sus4 | B7',
      parts: {
        vibes:
          'G5 - - B5 - - E6 - | D6 - - - A5 - F#5 - | G5 - - B5 - - D6 - | B5 - - - - - . . | ' +
          'G5 - - B5 - - E6 - | F#6 - - - D6 - A5 - | E6 - - - B5 - A5 - | D#6 - - - - - . .',
        flute:
          'E5 - - - - - G5 - | F#5 - - - - - A5 - | G5 - - - - - B5 - | F#5 - - - . E5 F#5 A5 | ' +
          'E5 - - - - - G5 - | A5 - - - - - F#5 - | F#5 - - - - - - - | F#5 - - - - - . .',
        marimba: '1 . 5 8 . 5 3^ . 8 . 5 8 . 5 3^ 5',
        pad: 'x-------',
        bass: '1 - - 1 - - 5 - | 1 - - 1 - 8 5 -',
      },
      drums: {
        kick: 'x.....x...x.....',
        snare: seq(x(7, '....x.......x...'), '....x.......x.xx'),
        ride: 'x...x.x.x...x.x.',
        shaker: 'o.oxo.oxo.oxo.ox',
        congaH: '..x..x.......xx.',
        congaL: '..........x.....',
        crash: first(8, 'x...............'),
      },
    },
  },
  order: ['A', 'A2', 'B'],
}
