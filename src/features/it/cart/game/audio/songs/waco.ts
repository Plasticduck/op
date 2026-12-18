import type { SongDef } from '../song'
import { first, seq, x } from './bars'

// Waco: a river-town jazz-funk in G. A drawbar organ plays the blues over a scratching
// clav, a popping slap bass and horn stabs; the sax takes the second chorus, and the bridge
// climbs through a diminished chord back to the sharp-nine turnaround.
export const waco: SongDef = {
  bpm: 118,
  swing16: 0.045,
  trim: -2.5,
  drumVol: 0.58,
  voices: {
    organ: { kind: 'notes', patch: 'organ', vol: 1.15, rev: 0.22, pan: 0.1 },
    sax: { kind: 'notes', patch: 'sax', vol: 1, rev: 0.25, pan: -0.1 },
    clav: { kind: 'chords', patch: 'clav', vol: 1.1, low: 55, gate: 0.45, rootless: true, pan: 0.35 },
    horns: { kind: 'chords', patch: 'horns', vol: 1, low: 62, gate: 0.6, rootless: true, pan: -0.3, rev: 0.2 },
    bass: { kind: 'degrees', patch: 'slapBass', vol: 0.85, low: 36, gate: 0.75 },
  },
  sections: {
    A: {
      bars: 8,
      chords: 'G7 | G7 | C9 | G7 | G7 | Bb7 A7 | D7#9 | G7 D7#9',
      parts: {
        organ:
          '. . D5 F5 G5 - Bb5 B5 | D6 - B5 G5 - F5 G5 . | . . E5 G5 Bb5 - C6 Bb5 | G5 - F5 D5 - B4 D5 . | ' +
          '. . D5 F5 G5 - Bb5 B5 | D6 - - Bb5 C#6 - - A5 | F5 - F5 D5 . C5 A4 . | G4 - B4 D5 . . . .',
        clav: 'x.xx.x.xx.x.xx.x | .xx.x.xx.x.xx.x.',
        horns: seq(x(3, '................ | ..........x.x...'), '................ | ........x..x..x-'),
        bass: seq(x(5, '1 . . 1 . 8 . 1 . . b7 . 8 . b3 3'), '1 . . 1 . 8 . . 1 . . 1 . 8 . .', '1 . . 1 . 8 . 1 . . b7 . 8 . 5 .', '1 . . 1 . 8 . . 1 . 1 . 8 . b7 .'),
      },
      drums: {
        kick: 'x..x......x..x.. | x..x......x.x...',
        snare: '....x..o.o..x..o',
        hat: 'xoxoxoxoxoxoxoxo',
        open: ' | ..............x.',
        crash: first(8, 'x...............'),
      },
    },
    A2: {
      like: 'A',
      parts: {
        organ: seq(x(7, ''), '. . . . D5 F5 A5 C6'),
        sax:
          'G5 . G5 . F5 G5 . Bb5 | B5 - - G5 . D5 F5 G5 | Bb5 . Bb5 . G5 Bb5 . C6 | B5 - - G5 . D5 F5 . | ' +
          'G5 . G5 . F5 G5 . Bb5 | D6 - - F5 E5 - - C#5 | D5 F5 . D5 F5 . A5 C6 | B5 - G5 . . . . .',
      },
      drums: {
        cowbell: 'x...x...x...x...',
        snare: seq(x(7, '....x..o.o..x..o'), '....x..o.o..x.xx'),
      },
    },
    B: {
      bars: 8,
      chords: 'C9 | C9 | G7 | G7 | C9 | C#dim7 | G7 E7#9 | A7 D7#9',
      parts: {
        organ:
          'E5 - - G5 - - Bb5 - | D6 - C6 Bb5 - G5 E5 . | D5 - - F5 - - B5 - | D6 - B5 G5 - F5 D5 . | ' +
          'E5 - - G5 - - Bb5 - | E6 - C#6 Bb5 - G5 E5 . | D5 - G5 B5 - G#5 B5 D6 | C#6 - A5 G5 F5 - D5 .',
        sax: seq(x(3, ''), '. . . . . . G5 B5', x(4, '')),
        clav: 'x.xx.x.xx.x.xx.x | .xx.x.xx.x.xx.x.',
        horns: '....x.......x-.. | ....x.....x.x-..',
        bass: seq(x(5, '1 . . 1 . 8 . 1 . . b7 . 8 . b3 3'), '1 . . 1 . 8 . 1 . . 5 . 8 . 5 .', '1 . . 1 . 8 . . 1 . . 1 . 8 . .', '1 . . 1 . 8 . . 1 . 1 . 8 . b7 .'),
      },
      drums: {
        kick: 'x..x......x..x.. | x..x......x.x...',
        snare: seq(x(7, '....x..o.o..x..o'), '....x..o.o..xxxx'),
        hat: 'xoxoxoxoxoxoxoxo',
        clap: '....x.......x...',
        tamb: 'x.x.x.x.x.x.x.x.',
        crash: first(8, 'x...............'),
      },
    },
  },
  order: ['A', 'A2', 'B'],
}
