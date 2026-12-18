import type { SongDef } from '../song'
import { first, last, seq, x } from './bars'

// The title screen: a horn fanfare climbing flat-six, flat-seven, one (Bb, C, D), then a
// driving fusion theme in D over slap bass and a chugging guitar. The bridge hands the tune
// to a synth lead over strings before the fanfare comes round again.
export const title: SongDef = {
  bpm: 152,
  trim: -2.9,
  voices: {
    lead: { kind: 'notes', patch: 'brass', vol: 0.9, rev: 0.22 },
    synth: { kind: 'notes', patch: 'synth', vol: 1.4, rev: 0.3, echo: 0.2, pan: 0.1 },
    horns: { kind: 'chords', patch: 'horns', vol: 0.85, low: 62, gate: 0.6, rootless: true, pan: -0.3, rev: 0.2 },
    strings: { kind: 'chords', patch: 'strings', vol: 0.8, low: 57, pan: 0.25, rev: 0.3 },
    bell: { kind: 'degrees', patch: 'bell', vol: 0.25, low: 62, pan: -0.2, rev: 0.3 },
    chug: { kind: 'degrees', patch: 'muted', vol: 1.25, low: 38, pan: 0.35 },
    bass: { kind: 'degrees', patch: 'slapBass', vol: 0.75, low: 38, gate: 0.8 },
  },
  echo: { beats: 0.75, feedback: 0.25, level: 0.5 },
  sections: {
    I: {
      bars: 4,
      chords: 'Bb | C | D | D',
      parts: {
        lead: 'F4 Bb4 D5 F5 - D5 F5 Bb5 | G4 C5 E5 G5 - E5 G5 C6 | D6! - - A5 - F#5 A5 - | D6! . D6 D6! . . . .',
        horns: 'x--.x--. | x--.x--. | X---x--- | X.xX....',
        chug: seq(x(3, '1 1 1 1 1 1 1 1'), '1 . 1 1 . . . .'),
        bass: '1 - - 1 - - 1 1 | 1 - - 1 - - 1 1 | 1 - - 1 - - 8 5 | 1 . 1 1 . . . .',
      },
      drums: {
        kick: 'x.....x.....x... | x.....x.....x... | x.....x...x...x. | x...x.x.........',
        snare: '....x.......x... | ....x.......x... | ....x.......x... | X...x.X.x.xx....',
        tomH: last(4, '............xx..'),
        tomL: last(4, '..............xx'),
        crash: x(4, 'x...............'),
        hat: seq(x(3, 'x.x.x.x.x.x.x.x.'), ''),
      },
    },
    A: {
      bars: 8,
      chords: 'D | F#m7 | G | A7sus4 A7 | D | F#m7 Bm7 | Em7 A7 | D C',
      parts: {
        lead:
          'F#5 - - A5 - - F#5 D5 | E5 - - A5 - - . A4 | B4 D5 G5 - F#5 - E5 D5 | E5 - - - . A4 C#5 E5 | ' +
          'F#5 - - A5 - - F#5 D5 | E5 - - C#5 D5 - - F#5 | G5 - F#5 E5 - G5 - E5 | D5 - - - . E5 G5 A5',
        horns: '...x..x. | .x....x-',
        chug: '1 1 1 1 1 1 1 1',
        bass: '1 . 1 8 . 1 5 8 | 1 . 1 8 . 8 5 1',
      },
      drums: {
        kick: 'x.....x...x..... | x.....x...x...x.',
        snare: seq(x(7, '....x..o....x...'), '....x..o....xxxx'),
        hat: 'x.x.x.x.x.x.x.x.',
        open: ' | ..............x.',
        crash: first(8, 'x...............'),
      },
    },
    A2: {
      like: 'A',
      chords: 'D | F#m7 | G | A7sus4 A7 | Bm7 | G | Bb C | D',
      parts: {
        lead:
          'F#5 - - A5 - - F#5 D5 | E5 - - A5 - - . A4 | B4 D5 G5 - F#5 - E5 D5 | E5 - - - . A4 C#5 E5 | ' +
          'D6+B5 - - B5+F#5 - - F#5+D5 A5+F#5 | B5+G5 - - G5+D5 - - D5+B4 G5+D5 | D5+Bb4 F5+D5 Bb5+F5 - E5+C5 G5+E5 C6+G5 - | D6+A5! - - - - - . .',
        horns: seq(x(3, '...x..x. | .x....x-'), 'x--.x--. | X-----..'),
        bass: seq(x(3, '1 . 1 8 . 1 5 8 | 1 . 1 8 . 8 5 1'), '1 - - 1 1 - - 1 | 1 . 1 8 . 5 8 .'),
      },
      drums: {
        tamb: '..x...x...x...x.',
        snare: seq(x(6, '....x..o....x...'), '....x.......x.xx', '....x...x.xxxxxx'),
      },
    },
    B: {
      bars: 8,
      chords: 'G | A | F#m7 | Bm7 | G | A | Em7 | A7sus4 A7',
      parts: {
        synth:
          'B5 - - - A5 - G5 - | A5 - - - G5 - E5 - | A5 - - - F#5 - E5 - | D5 - - - . B4 D5 F#5 | ' +
          'B5 - - - A5 - G5 - | C#6 - - - B5 - A5 - | G5 - - B5 - - G5 E5 | E5 - - - - - . .',
        strings: 'x-------',
        bell: '1 5 8 5 3^ 5 8 5',
        horns: seq(x(6, ''), '......x. | x--.x-x.'),
        chug: '1 1 1 1 1 1 1 1',
        bass: '1 - 1 8 - 1 5 8 | 1 - 1 8 - 5 3 5',
      },
      drums: {
        kick: 'x.....x.x.....x.',
        snare: seq(x(7, '....x.......x...'), '....x...x.x.xxxx'),
        ride: 'x.x.x.x.x.x.x.x.',
        tamb: '....x.......x...',
        tomL: last(8, '..............xx'),
        crash: first(8, 'x...............'),
      },
    },
  },
  order: ['I', 'A', 'A2', 'B'],
}
