import type { SongDef } from '../song'
import { first, last, seq, x } from './bars'

// Hobbs: surf guitar in a spaghetti western. D minor walking down to A (Dm, C, Bb, A), a
// twangy tune thrown down an echo, mariachi trumpets in thirds answering and then taking the
// tune, castanets, and a galloping bass the whole way. The bridge opens out into F.
export const hobbs: SongDef = {
  bpm: 156,
  trim: -2.5,
  echo: { beats: 0.75, feedback: 0.32, level: 0.5 },
  lead: 'guitar',
  voices: {
    guitar: { kind: 'notes', patch: 'twang', vol: 1.05, gate: 0.95, echo: 0.3, rev: 0.3, pan: -0.1 },
    trumpet: { kind: 'notes', patch: 'trumpet', vol: 0.88, gate: 0.9, rev: 0.3, pan: 0.2 },
    whistle: { kind: 'notes', patch: 'whistle', vol: 0.6, echo: 0.4, rev: 0.4, pan: 0.25 },
    pad: { kind: 'chords', patch: 'strings', vol: 0.68, low: 53, rev: 0.3, pan: -0.25 },
    chop: { kind: 'chords', patch: 'twang', vol: 1, low: 57, gate: 0.25, pan: 0.35 },
    bass: { kind: 'degrees', patch: 'pickBass', vol: 0.85, low: 36, gate: 0.7 },
  },
  sections: {
    I: {
      bars: 4,
      chords: 'Dm | Dm | C | A7',
      parts: {
        whistle: 'D5 - - A5 - - - - | . . . . F5 G5 A5 - | G5 - - E5 - - C5 - | C#5 - - - - - . .',
        chop: '..x...x...x...x.',
        bass: '1 . 1 1 1 . 1 1 5 . 5 5 1 . 1 1',
      },
      drums: {
        kick: 'x.......x.......',
        cast: 'x.xxx.xxx.xxx.xx',
        tamb: '....x.......x...',
        tomL: last(4, '........x.x.xxxx'),
      },
    },
    A: {
      bars: 8,
      chords: 'Dm | Dm | C | C | Bb | Bb | A7 | A7',
      parts: {
        guitar:
          'D4 D4 F4 A4 D5 - C5 A4 | D5 - A4 F4 A4 - - . | C4 C4 E4 G4 C5 - Bb4 G4 | C5 - G4 E4 G4 - - . | ' +
          'Bb3 Bb3 D4 F4 Bb4 - A4 F4 | Bb4 - F4 D4 F4 - - . | A3 A3 C#4 E4 A4 - G4 E4 | A4 C#5 E5 G5 - E5 C#5 A4',
        trumpet: seq('', '. . . . . A5+F5 A5+F5 .', '', '. . . . . G5+E5 G5+E5 .', '', '. . . . . F5+D5 F5+D5 .', '', ''),
        chop: '..x...x...x...x.',
        bass: '1 . 1 1 1 . 1 1 5 . 5 5 1 . 1 1',
      },
      drums: {
        kick: 'x.....x.x.......',
        snare: '....x.x.....x...',
        cast: 'o.ooo.ooo.ooo.oo',
        hat: 'x.x.x.x.x.x.x.x.',
        crash: first(8, 'x...............'),
      },
    },
    A2: {
      like: 'A',
      parts: {
        trumpet:
          'A5+F5 - - D6+A5 - - A5+F5 - | F5+D5 - - - - - . . | G5+E5 - - C6+G5 - - G5+E5 - | E5+C5 - - - - - . . | ' +
          'F5+D5 - - Bb5+F5 - - F5+D5 - | D5+Bb4 - - F5+D5 - - - . | E5+C#5 - G5+E5 - A5+E5 - G5+E5 - | C#6+A5 - - - - - . .',
      },
      drums: {
        snare: seq(x(7, '....x.x.....x...'), '....x.x.x.xxxxxx'),
        tamb: '....x.......x...',
      },
    },
    B: {
      bars: 8,
      chords: 'F | C | Dm | A7 | F | C | Bb A7 | Dm',
      parts: {
        guitar:
          'A5 - - C6 - - F5 A5 | G5 - - - E5 - C5 E5 | F5 - - A5 - - D5 F5 | E5 - - - C#5 - A4 - | ' +
          'A5 - - C6 - - A5 C6 | E6 - - - C6 - G5 - | D6 - Bb5 - C#6 - A5 - | D6 - - - - - . .',
        trumpet: seq(x(6, ''), 'Bb5+F5 - - - A5+E5 - - - | A5+F5 - - . A5+F5 A5+F5 . .'),
        pad: 'x-------',
        chop: '..x...x...x...x.',
        bass: '1 . 1 1 1 . 1 1 5 . 5 5 1 . 1 1',
      },
      drums: {
        kick: 'x.....x.x.....x.',
        snare: seq(x(7, '....x.......x...'), '....x...x.x.xxxx'),
        ride: 'x.x.x.x.x.x.x.x.',
        cast: 'o.ooo.ooo.ooo.oo',
        tamb: '....x.......x...',
        crash: first(8, 'x...............'),
      },
    },
  },
  order: ['I', 'A', 'A2', 'B'],
}
