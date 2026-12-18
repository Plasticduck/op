import type { SongDef } from '../song'
import { first, last, seq, x } from './bars'

// The select screens: a lounge bossa in F. Vibes carry the tune over electric-piano
// sevenths, a flute takes the bridge through a chain of two-fives, and the rhythm is all
// rim clicks, congas and a shaker: easy to sit on while choosing.
export const menu: SongDef = {
  bpm: 116,
  trim: -2.4,
  drumVol: 0.55,
  voices: {
    vibes: { kind: 'notes', patch: 'vibes', vol: 1.1, rev: 0.35, pan: -0.1 },
    flute: { kind: 'notes', patch: 'flute', vol: 0.8, rev: 0.35, pan: 0.15 },
    keys: { kind: 'chords', patch: 'epiano', vol: 0.65, low: 53, rootless: true, gate: 0.8, pan: 0.25, rev: 0.2 },
    bass: { kind: 'degrees', patch: 'fingerBass', vol: 0.75, low: 36, gate: 0.85 },
  },
  sections: {
    A: {
      bars: 8,
      chords: 'Fmaj7 | Em7b5 A7 | Dm7 | Cm7 F7 | Bbmaj7 | Am7 D7 | Gm7 | C7sus4 C7',
      parts: {
        vibes:
          'A5 - - C6 - - A5 - | G5 - - Bb5 - A5 - - | F5 - - A5 - - F5 D5 | Eb5 - - G5 - F5 - - | ' +
          'D5 - F5 A5 - - F5 - | E5 - G5 C6 - - A5 F#5 | G5 - - Bb5 - - D6 - | C6 - - - . G5 Bb5 C6',
        keys: 'x..x..x. | .x..x.x.',
        bass: '1 - - 5 - - 8 5 | 1 - - 1 1 - - 5 | 1 - - 5 - - 8 5 | 1 - - 1 1 - - 5 | 1 - - 5 - - 8 5 | 1 - - 1 1 - - 5 | 1 - - 5 - - 8 5 | 1 - - 1 1 - - 5',
      },
      drums: {
        kick: 'x.....x.x.....x.',
        rim: 'x..x..x...x..x..',
        shaker: 'xoxoxoxoxoxoxoxo',
        congaH: '....x.......x.x.',
        congaL: '..........x.....',
      },
    },
    A2: {
      like: 'A',
      chords: 'Fmaj7 | Em7b5 A7 | Dm7 | Cm7 F7 | Bbmaj7 | Am7 D7 | Gm7 C7 | F69',
      parts: {
        vibes:
          'A5 - - C6 - - A5 - | G5 - - Bb5 - A5 - - | F5 - - A5 - - F5 D5 | Eb5 - - G5 - F5 - - | ' +
          'D5 - F5 A5 - - F5 - | E5 - G5 C6 - - A5 F#5 | Bb5 - A5 G5 - - E5 - | F5 - - - - - . .',
        flute: seq(x(3, ''), '. . . . . . C6 Eb6', x(3, ''), '. . . . C6 D6 F6 -'),
        bass: '1 - - 5 - - 8 5 | 1 - - 1 1 - - 5 | 1 - - 5 - - 8 5 | 1 - - 1 1 - - 5 | 1 - - 5 - - 8 5 | 1 - - 1 1 - - 5 | 1 - - 1 1 - - 5 | 1 - - 5 - - 1 .',
      },
      drums: {
        hat: last(8, '........x.x.x.xx'),
      },
    },
    B: {
      bars: 8,
      chords: 'Bbmaj7 | Bbm7 Eb7 | Am7 | D7 | Gm7 | C7 | Am7 D7 | Gm7 C7',
      parts: {
        flute:
          'D6 - - - C6 - Bb5 A5 | Ab5 - - - G5 - F5 Eb5 | E5 - - G5 - - C6 - | A5 - - - F#5 - D5 - | ' +
          'Bb5 - - - A5 - G5 F5 | E5 - - - G5 - Bb5 - | A5 - C6 E6 - - D6 C6 | Bb5 - - A5 - - G5 -',
        vibes: seq(x(3, ''), '. . . . . C6 A5 F#5', x(4, '')),
        keys: 'x--x--x- | -x--x-x-',
        bass: '1 - - 5 - - 8 5 | 1 - - 1 1 - - 5 | 1 - - 5 - - 8 5 | 1 - - 5 - - 8 5 | 1 - - 5 - - 8 5 | 1 - - 5 - - 8 5 | 1 - - 1 1 - - 5 | 1 - - 1 1 - - 5',
      },
      drums: {
        kick: 'x.....x.x.....x.',
        rim: 'x..x..x...x..x..',
        ride: 'x...x.x.x...x.x.',
        shaker: 'xoxoxoxoxoxoxoxo',
        congaH: '....x.......x.x.',
        congaL: '..........x.....',
        tamb: '....x.......x...',
        crash: first(8, 'o...............'),
        timbale: last(8, '..........x.x.xx'),
      },
    },
  },
  order: ['A', 'A2', 'B'],
}
