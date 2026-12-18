import type { SongDef } from '../song'
import { first, last, seq, x } from './bars'

// The standings after a race: a feel-good fusion stroll in G. A sax sings over electric-piano
// sevenths and a light Latin kit, and the vibes take the bridge down through the four-minor.
export const results: SongDef = {
  bpm: 120,
  trim: -2.5,
  drumVol: 0.55,
  voices: {
    sax: { kind: 'notes', patch: 'sax', vol: 1.07, rev: 0.28, pan: -0.1 },
    vibes: { kind: 'notes', patch: 'vibes', vol: 0.85, rev: 0.35, pan: 0.2 },
    keys: { kind: 'chords', patch: 'epiano', vol: 0.65, low: 54, rootless: true, gate: 0.8, pan: 0.25, rev: 0.2 },
    bass: { kind: 'degrees', patch: 'fingerBass', vol: 0.9, low: 38, gate: 0.8 },
  },
  sections: {
    A: {
      bars: 8,
      chords: 'Gmaj7 | Bm7 E7 | Am7 | D7sus4 D7 | Bm7 | Em7 | Am7 | D7sus4 D7',
      parts: {
        sax:
          '. B5 - D6 - B5 G5 - | F#5 - A5 - G#5 - B5 - | . C6 - E6 - C6 A5 - | G5 - - - F#5 - D5 - | ' +
          '. B5 - D6 - B5 F#5 - | G5 - B5 - E6 - D6 B5 | C6 - - A5 - - E5 G5 | A5 - - - . D5 F#5 A5',
        keys: 'x..x..x. | .x..x.x.',
        bass: '1 . . 1 . . 5 . 1 . . 1 . 8 5 . | 1 . . 1 . . 5 . 1 . . 1 . . 5 .',
      },
      drums: {
        kick: 'x.....x.x.....x.',
        rim: '....x.......x...',
        hat: 'x.xxx.xxx.xxx.xx',
        congaH: '..x..x....x..x..',
        congaL: '......x.......x.',
        crash: first(8, 'x...............'),
      },
    },
    A2: {
      like: 'A',
      chords: 'Gmaj7 | Bm7 E7 | Am7 | D7sus4 D7 | Bm7 | Em7 | Am7 D7 | G69',
      parts: {
        sax:
          '. B5 - D6 - B5 G5 - | F#5 - A5 - G#5 - B5 - | . C6 - E6 - C6 A5 - | G5 - - - F#5 - D5 - | ' +
          '. B5 - D6 - B5 F#5 - | G5 - B5 - E6 - D6 B5 | C6 - A5 E5 F#5 - A5 C6 | B5 - - - - - . .',
        vibes: seq(x(3, ''), '. . . . . A5 C6 D6', x(3, ''), '. . D6 B5 A5 G5 E5 D5'),
      },
      drums: {
        snare: seq(x(7, '....x.......x...'), '....x.....x.x.xx'),
        tamb: '..x...x...x...x.',
        rim: '',
      },
    },
    B: {
      bars: 8,
      chords: 'Cmaj7 | Cm6 | Bm7 | E7b9 | Am7 | D7 | Gmaj7 Em7 | Am7 D7',
      parts: {
        vibes:
          'E6 - - - G5 - B5 - | Eb6 - - - G5 - A5 - | D6 - - - F#5 - A5 - | B5 - - - G#5 - F5 - | ' +
          'E5 - G5 - C6 - E6 - | D6 - - - C6 - A5 F#5 | B5 - - D6 - - B5 G5 | A5 - - - . . . .',
        sax: last(8, '. . . . D5 F#5 A5 C6'),
        keys: 'x--x--x- | -x--x-x-',
        bass: '1 . . 1 . . 5 . 1 . . 1 . 8 5 . | 1 . . 1 . . 5 . 1 . . 1 . . 5 .',
      },
      drums: {
        kick: 'x.....x.x.....x.',
        rim: '....x.......x...',
        ride: 'x...x.x.x...x.x.',
        shaker: 'xoxoxoxoxoxoxoxo',
        congaH: '..x..x....x..x..',
        congaL: '......x.......x.',
        crash: first(8, 'o...............'),
        timbale: last(8, '..........x.x.xx'),
      },
    },
  },
  order: ['A', 'A2', 'B'],
}
