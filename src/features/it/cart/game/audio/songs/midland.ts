import type { SongDef } from '../song'
import { first, seq, x } from './bars'

// Midland: an oil-patch hoedown in G. A fiddle saws the tune over a rolling banjo, a
// boom-chick guitar and a two-beat upright, with a train beat nodding like the pumpjacks.
// A pedal steel sings the bridge on the four chord.
export const midland: SongDef = {
  bpm: 132,
  trim: -2.4,
  drumVol: 0.66,
  voices: {
    fiddle: { kind: 'notes', patch: 'fiddle', vol: 1.4, rev: 0.25, pan: -0.1 },
    steel: { kind: 'notes', patch: 'steel', vol: 1.25, rev: 0.35, echo: 0.2, pan: 0.15 },
    banjo: { kind: 'degrees', patch: 'banjo', vol: 0.85, low: 55, pan: 0.35, rev: 0.1 },
    guitar: { kind: 'chords', patch: 'twang', vol: 1.25, low: 55, gate: 0.3, pan: -0.35 },
    bass: { kind: 'degrees', patch: 'upright', vol: 1.05, low: 43, gate: 0.7 },
  },
  echo: { beats: 0.75, feedback: 0.25, level: 0.45 },
  sections: {
    I: {
      bars: 2,
      chords: 'G | D7',
      parts: {
        fiddle: ' | . . . . D5 E5 F#5 A5',
        banjo: '3 5 8 3 5 8 3 5 8 5 3 8 5 3 5 8',
        bass: '1 . . . 5_ . . . | 1 . . . 1 . 5_ .',
      },
      drums: {
        block: 'x...x...x...x...',
        kick: ' | x.......x.......',
        snare: ' | ........x.x.xxxx',
      },
    },
    A: {
      bars: 8,
      chords: 'G | G | C | G | G | Em | A7 | D7',
      parts: {
        fiddle:
          'B4 D5 G5 - B5 - A5 G5 | A5 G5 E5 D5 - B4 D5 - | E5 G5 C6 - B5 A5 G5 E5 | D5 - B4 D5 G5 - - . | ' +
          'B4 D5 G5 - B5 - A5 G5 | B5 - G5 E5 - G5 B5 - | C#6 - A5 G5 - E5 C#5 E5 | D5 F#5 A5 C6 - A5 F#5 D5',
        banjo: '3 5 8 3 5 8 3 5 8 5 3 8 5 3 5 8',
        guitar: '..x...x...x...x.',
        bass: '1 . . . 5_ . . . | 1 . . . 5_ . 5_ .',
      },
      drums: {
        kick: 'x.......x.......',
        snare: 'o.ooX.ooo.ooX.oo',
        hat: '..x...x...x...x.',
        crash: first(8, 'x...............'),
      },
    },
    A2: {
      like: 'A',
      chords: 'G | G | C | G | C | G | D7 | G',
      parts: {
        fiddle:
          'B4 D5 G5 - B5 - A5 G5 | A5 G5 E5 D5 - B4 D5 - | E5 G5 C6 - B5 A5 G5 E5 | D5 - B4 D5 G5 - - . | ' +
          'E5+C5 E5+C5 G5+E5 E5+C5 C6+G5 - G5+E5 E5+C5 | D5+B4 D5+B4 G5+D5 D5+B4 B5+G5 - G5+D5 D5+B4 | ' +
          'F#5 A5 D6 A5 F#5 A5 D6 A5 C6 A5 F#5 A5 C6 A5 F#5 D5 | G5 - . B5 G5 - . .',
        bass: seq(x(3, '1 . . . 5_ . . . | 1 . . . 5_ . 5_ .'), '1 . . . 5_ . . . | 1 . . 5_ 1 . . .'),
      },
      drums: {
        tamb: '....x.......x...',
        snare: seq(x(7, 'o.ooX.ooo.ooX.oo'), 'o.ooX.ooX.X.....'),
        kick: seq(x(7, 'x.......x.......'), 'x.......x.x.....'),
      },
    },
    B: {
      bars: 8,
      chords: 'C | C | G | G | C | C | A7 | D7',
      parts: {
        steel:
          'E5 - - - G5 - - - | C6 - - - - - A5 G5 | D5 - - - G5 - - - | B5 - - - - - . . | ' +
          'E5 - - - G5 - - - | C6 - - - - - D6 C6 | C#6 - - - A5 - G5 - | F#5 - - - A5 - C6 -',
        fiddle: seq(x(3, ''), '. . . . D5 G5 B5 D6', x(3, ''), 'D6 C6 A5 F#5 D5 F#5 A5 C6'),
        banjo: '3 5 8 3 5 8 3 5 8 5 3 8 5 3 5 8',
        guitar: '..x...x...x...x.',
        bass: '1 . . . 5_ . . . | 1 . . . 5_ . 5_ .',
      },
      drums: {
        kick: 'x.......x.......',
        snare: seq(x(7, 'o.ooX.ooo.ooX.oo'), 'o.ooX.ooX.xxXxxx'),
        hat: '..x...x...x...x.',
        cowbell: 'o...o...o...o...',
        crash: first(8, 'x...............'),
      },
    },
  },
  order: ['I', 'A', 'A2', 'B'],
}
