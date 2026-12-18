import type { SongDef } from '../song'
import { first, last, seq, x } from './bars'

// Sweetwater: the wind farm, as a breezy calypso in F. A steel pan plays the tune (in thirds
// the second time) over a bouncing marimba, an off-beat guitar and hand percussion; a flute
// floats over the bridge like the breeze the turbines turn in.
export const sweetwater: SongDef = {
  bpm: 132,
  trim: -2.3,
  drumVol: 0.6,
  voices: {
    pan: { kind: 'notes', patch: 'steelpan', vol: 1.3, rev: 0.28, pan: -0.1 },
    flute: { kind: 'notes', patch: 'flute', vol: 0.75, rev: 0.35, echo: 0.2, pan: 0.2 },
    marimba: { kind: 'chords', patch: 'marimba', vol: 0.5, low: 53, pan: 0.3, rev: 0.15 },
    guitar: { kind: 'chords', patch: 'twang', vol: 1.1, low: 60, gate: 0.25, pan: -0.35 },
    bass: { kind: 'degrees', patch: 'fingerBass', vol: 0.9, low: 36, gate: 0.8 },
  },
  echo: { beats: 0.75, feedback: 0.25, level: 0.45 },
  sections: {
    I: {
      bars: 2,
      chords: 'F | C7',
      parts: {
        pan: ' | . . . . C5 E5 G5 Bb5',
        marimba: 'x..x..x.x..x..x.',
        bass: '1 . . 1 . . 5 . 1 . . 1 . . 5 .',
      },
      drums: {
        shaker: 'xoxoxoxoxoxoxoxo',
        agogoH: 'x...x.....x.....',
        agogoL: '......x.......x.',
        timbale: ' | ........x.x.xx.x',
      },
    },
    A: {
      bars: 8,
      chords: 'F | F | Bb | C7 | F | Dm7 | Gm7 | C7',
      parts: {
        pan:
          'C6 - A5 C6 - A5 F5 - | A5 - - C6 - - A5 - | D6 - Bb5 D6 - Bb5 F5 - | E5 - G5 Bb5 - G5 E5 - | ' +
          'C6 - A5 C6 - A5 F5 - | A5 - - F5 - - D5 F5 | Bb5 - A5 G5 - Bb5 - D6 | C6 - - - . E5 G5 Bb5',
        marimba: 'x..x..x.x..x..x.',
        guitar: '..x...x...x...x.',
        bass: '1 . . 1 . . 5 . 1 . . 1 . . 5 . | 1 . . 1 . . 5 . 1 . . 5 . 3 5 .',
      },
      drums: {
        kick: 'x.......x.......',
        rim: '....x..x....x..x',
        shaker: 'xoxoxoxoxoxoxoxo',
        congaH: '..x..x....x..x..',
        congaL: '......x.......x.',
        agogoH: 'x...x.....x.....',
        agogoL: '......x.......x.',
        splash: first(8, 'x...............'),
      },
    },
    A2: {
      like: 'A',
      chords: 'F | F | Bb | C7 | F | Dm7 | Gm7 C7 | F',
      parts: {
        pan:
          'C6+A5 - A5+F5 C6+A5 - A5+F5 F5+C5 - | A5+F5 - - C6+A5 - - A5+F5 - | D6+Bb5 - Bb5+F5 D6+Bb5 - Bb5+F5 F5+D5 - | E5+C5 - G5+E5 Bb5+G5 - G5+E5 E5+C5 - | ' +
          'C6+A5 - A5+F5 C6+A5 - A5+F5 F5+C5 - | A5+F5 - - F5+D5 - - D5+A4 F5+D5 | Bb5+G5 - - G5+D5 E5+C5 - G5+E5 - | F5+C5 - - - A5+F5 - . .',
        flute: seq(x(3, ''), '. . . . . . . C6', x(3, ''), '. . . . . C6 F6 -'),
      },
      drums: {
        snare: seq(x(7, '....o.......o...'), '....o...x.x.xx.x'),
        tamb: '..x...x...x...x.',
      },
    },
    B: {
      bars: 8,
      chords: 'Bb | Bb | F | F | Gm7 | C7 | F Dm7 | Gm7 C7',
      parts: {
        flute:
          'D6 - - - F6 - D6 - | Bb5 - - - - - C6 D6 | C6 - - - A5 - F5 - | A5 - - - - - . . | ' +
          'Bb5 - - - D6 - Bb5 - | G5 - - - - - A5 Bb5 | C6 - A5 - D6 - A5 - | Bb5 - G5 - E5 - . .',
        pan: seq(x(3, ''), '. . . . C6 A5 F5 A5', x(3, ''), '. . . . . . C5 E5'),
        marimba: 'x..x..x.x..x..x.',
        guitar: '..x...x...x...x.',
        bass: '1 . . 1 . . 5 . 1 . . 1 . . 5 . | 1 . . 1 . . 5 . 1 . . 5 . 3 5 .',
      },
      drums: {
        kick: 'x.......x.......',
        rim: '....x..x....x..x',
        shaker: 'xoxoxoxoxoxoxoxo',
        congaH: '..x..x....x..x..',
        congaL: '......x.......x.',
        ride: 'x...x...x...x...',
        timbale: last(8, '........x.x.xx.x'),
        splash: first(8, 'x...............'),
      },
    },
  },
  order: ['I', 'A', 'A2', 'B'],
}
