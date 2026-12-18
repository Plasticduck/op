import type { SongDef } from '../song'
import { first, seq, x } from './bars'

// Lubbock: a big-band rockabilly shuffle in A, the home of the first cup. Twelve bars of
// twangy guitar with the horns answering, twelve more with the horn section riffing in
// thirds, then a bridge on the four chord. A boogie guitar and a walking upright never stop.
export const lubbock: SongDef = {
  bpm: 176,
  swing: 1 / 6,
  trim: -2.6,
  drumVol: 0.68,
  voices: {
    lead: { kind: 'notes', patch: 'twang', vol: 1.4, gate: 0.85, rev: 0.25, pan: 0.1 },
    brass: { kind: 'notes', patch: 'brass', vol: 1.35, gate: 0.85, rev: 0.22, pan: -0.15 },
    horns: { kind: 'chords', patch: 'horns', vol: 1.1, low: 61, gate: 0.55, rootless: true, pan: -0.3, rev: 0.2 },
    piano: { kind: 'chords', patch: 'piano', vol: 0.75, low: 57, gate: 0.4, pan: 0.35, rev: 0.15 },
    boogie: { kind: 'degrees', patch: 'muted', vol: 1.05, low: 45, pan: -0.35 },
    bass: { kind: 'degrees', patch: 'upright', vol: 0.72, low: 40, gate: 0.8 },
  },
  sections: {
    A: {
      bars: 12,
      chords: 'A6 | A6 | A6 | A7 | D9 | D9 | A6 | F#7 | B7 | E7 | A6 D7 | A6 E7',
      parts: {
        lead:
          'A4 C5 C#5 E5 . F#5 A5 . | A5 . F#5 E5 . C#5 A4 . | A4 C5 C#5 E5 . F#5 A5 . | G5 - - . E5 . C#5 . | ' +
          'D5 F5 F#5 A5 . B5 D6 . | C6 . A5 F#5 . D5 . . | A4 C5 C#5 E5 . F#5 A5 . | A#5 - - . C#6 . A#5 F#5 | ' +
          'B5 . A5 . F#5 . D#5 . | E5 . G#5 . B5 . D6 . | C#6 . A5 . C6 . A5 . | A5 - - . E5 . G#5 .',
        horns: seq(x(4, '........ | ....x.x.'), '.......x | -...x... | x..x..x. | x-......'),
        piano: '.x.x.x.x',
        boogie: '5 5 6 6 b7 b7 6 6',
        bass: '1 3 5 6 | 8 6 5 3',
      },
      drums: {
        kick: 'x.....x.....',
        snare: seq(x(11, '...x.....x..'), '...x..x..xxx'),
        ride: 'x..x.xx..x.x',
        hat: '...x.....x..',
        crash: first(12, 'x...........'),
      },
    },
    A2: {
      like: 'A',
      parts: {
        lead: seq('', '. . . . . . E5 A5', '', '. . . . . . . .', '', '. . . . . . F#5 A5', '', x(5, '')),
        brass:
          '. E5+C#5 F#5+C#5 A5+F#5 - F#5+C#5 A5+F#5 . | . . . . A5+F#5 . A5+F#5 . | . E5+C#5 F#5+C#5 A5+F#5 - F#5+C#5 A5+F#5 . | . . G5+E5 . G5+E5 - - . | ' +
          '. A5+F#5 B5+F#5 D6+A5 - B5+F#5 D6+A5 . | . . . . C6+A5 . C6+A5 . | . E5+C#5 F#5+C#5 A5+F#5 - F#5+C#5 A5+F#5 . | . . A#5+F#5 . C#6+A#5 - - . | ' +
          'B5+F#5 . A5+D#5 . F#5+D#5 . D#5+B4 . | E5+B4 . G#5+E5 . B5+G#5 . D6+B5 . | C#6+A5 . . C#6+A5 C6+A5 . . C6+A5 | A5+E5! - - . . . . .',
        horns: '',
      },
      drums: {
        snare: seq(x(11, '...x.....x..'), 'x.xx.xx.xxxx'),
        tamb: '...x.....x..',
      },
    },
    B: {
      bars: 8,
      chords: 'D9 | D9 | A6 | A6 | D9 | D9 | B7 | E7',
      parts: {
        lead:
          'F#5 - . . A5 C6 A5 F#5 | E5 . F#5 . A5 - . . | E5 - . . F#5 A5 F#5 E5 | C#5 . E5 . A5 - . . | ' +
          'F#5 - . . A5 C6 D6 C6 | A5 . F#5 . D5 - . . | D#5 F#5 A5 B5 - A5 F#5 D#5 | E5 G#5 B5 D6 - - . .',
        horns: seq(x(3, 'x....... | ......x.'), '...x...x | -..x..x-'),
        piano: '.x.x.x.x',
        boogie: seq(x(3, '1 . . . . . . . | 5 5 6 6 b7 b7 6 6'), x(2, '5 5 6 6 b7 b7 6 6')),
        bass: seq(x(3, '1 . . . | 1 3 5 6'), '1 3 5 6 | 8 6 5 3'),
      },
      drums: {
        kick: seq(x(3, 'x........... | x.....x.....'), x(2, 'x.....x.....')),
        snare: seq(x(3, '...x.....x.. | ...x.....x..'), '...x.....x..', 'x.xx.xx.xxxx'),
        hat: '...x.....x..',
        ride: seq(x(3, ' | x..x.xx..x.x'), x(2, 'x..x.xx..x.x')),
        crash: seq(x(3, 'x........... | '), '', ''),
      },
    },
  },
  order: ['A', 'A2', 'B'],
}
