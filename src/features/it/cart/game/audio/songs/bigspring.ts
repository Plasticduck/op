import type { SongDef } from '../song'
import { first, last, seq, x } from './bars'

// Big Spring: the climb up the mesa. A heroic horn tune in E over a chugging guitar, strings
// and a driving rock beat; an overdriven guitar joins in harmony the second time and takes
// the bridge alone over the wide-open rise of C, D, E.
export const bigspring: SongDef = {
  bpm: 148,
  trim: -3.2,
  voices: {
    lead: { kind: 'notes', patch: 'brass', vol: 0.85, rev: 0.25, double: -12 },
    guitar: { kind: 'notes', patch: 'dist', vol: 1, rev: 0.25, echo: 0.2, pan: 0.2 },
    horns: { kind: 'chords', patch: 'horns', vol: 1, low: 59, gate: 0.6, pan: -0.3, rev: 0.2 },
    strings: { kind: 'chords', patch: 'strings', vol: 0.7, low: 56, pan: -0.2, rev: 0.3 },
    chug: { kind: 'degrees', patch: 'muted', vol: 1.25, low: 40, pan: 0.35 },
    bass: { kind: 'degrees', patch: 'pickBass', vol: 0.8, low: 38, gate: 0.85 },
  },
  echo: { beats: 0.75, feedback: 0.28, level: 0.5 },
  sections: {
    I: {
      bars: 4,
      chords: 'D | A | E | E',
      parts: {
        lead: 'A5 - - F#5 - - D5 - | E5 - - C#5 - - A4 - | B4 E5 G#5 B5 - - - - | . . . . B4 E5 G#5 B5',
        strings: 'x-------',
        chug: '1 1 1 1 1 1 1 1',
        bass: '1 - - 1 - - 1 1 | 1 - - 1 - - 1 1 | 1 1 1 1 1 1 1 1 | 1 1 1 1 1 1 5 8',
      },
      drums: {
        kick: 'x.....x.....x... | x.....x.....x... | x...x...x...x... | x...x...x...x...',
        tomL: 'x..x..x.x..x..x. | x..x..x.x..x..x. | | ',
        tomM: ' | | ..x...x...x...x. | ',
        snare: ' | | ....x.......x... | ....x...x.x.xxxx',
        crash: 'x............... | x............... | x............... | ',
      },
    },
    A: {
      bars: 8,
      chords: 'E | E | A | B | C#m7 | A | D A | B7sus4 B7',
      parts: {
        lead:
          'E5 - - G#5 - - B5 - | E6 - - - D#6 - B5 - | C#6 - - A5 - - E5 - | F#5 - - - . F#5 G#5 A5 | ' +
          'G#5 - - B5 - - E6 - | C#6 - - - A5 - E5 - | F#5 - A5 D6 - C#6 - A5 | B5 - - - . D#5 F#5 A5',
        horns: '......x. | x..x....',
        strings: 'x-------',
        chug: '1 1 1 1 1 1 1 1',
        bass: '1 1 1 1 1 1 1 8 | 1 1 1 1 1 1 5 8',
      },
      drums: {
        kick: 'x.....x.x.....x. | x.....x.x...x...',
        snare: seq(x(7, '....x.......x...'), '....x.......x.xx'),
        hat: 'x.x.x.x.x.x.x.x.',
        open: ' | ..............x.',
        crash: first(8, 'x...............'),
      },
    },
    A2: {
      like: 'A',
      chords: 'E | E | A | B | C#m7 | A | D A | E',
      parts: {
        lead:
          'E5 - - G#5 - - B5 - | E6 - - - D#6 - B5 - | C#6 - - A5 - - E5 - | F#5 - - - . F#5 G#5 A5 | ' +
          'G#5 - - B5 - - E6 - | C#6 - - - A5 - E5 - | F#5 - A5 D6 - C#6 - A5 | E6! - - - - - . .',
        guitar:
          'G#4 - - B4 - - E5 - | G#5 - - - F#5 - E5 - | E5 - - C#5 - - A4 - | D#5 - - - . D#5 E5 F#5 | ' +
          'E5 - - G#5 - - B5 - | E5 - - - C#5 - A4 - | D5 - F#5 A5 - A5 - E5 | G#5 - - - - - . .',
        bass: seq(x(3, '1 1 1 1 1 1 1 8 | 1 1 1 1 1 1 5 8'), '1 1 1 1 1 1 1 1 | 1 . 1 1 . 5 8 .'),
      },
      drums: {
        tamb: '..x...x...x...x.',
        snare: seq(x(7, '....x.......x...'), '....x...x.x.xxxx'),
        tomL: last(8, '..............xx'),
      },
    },
    B: {
      bars: 8,
      chords: 'C | D | E | E | C | D | F#m7 | B7',
      parts: {
        guitar:
          'E5 - - G5 - - C6 - | D6 - - - A5 - F#5 - | G#5 - - B5 - - E6 - | E6 - - - - - . . | ' +
          'E5 - - G5 - - C6 - | D6 - - - A5 - D6 - | E6 - - C#6 - - A5 - | B5 - - - A5 - F#5 D#5',
        horns: seq(x(3, ''), '..x.x.x-', x(3, ''), 'x--.x--.'),
        strings: 'x-------',
        chug: '1 1 1 1 1 1 1 1',
        bass: '1 - 1 1 - 1 1 8 | 1 - 1 1 - 1 5 8',
      },
      drums: {
        kick: 'x.....x.x.....x. | x.....x.x...x...',
        snare: seq(x(7, '....x.......x...'), '....x...x.x.xxxx'),
        ride: 'x.x.x.x.x.x.x.x.',
        tomM: x(2, ' | | | ............x.x.'),
        crash: seq('x...............', x(3, ''), 'x...............', x(3, '')),
      },
    },
  },
  order: ['I', 'A', 'A2', 'B'],
}
