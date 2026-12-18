import type { SongDef } from '../song'
import { first, seq, x } from './bars'

// Dalhart: a Panhandle winter, as a cosy swing in D. A glockenspiel plays the tune over
// plucked strings, brushes and sleigh bells on every beat; the vibes answer it the second
// time, and a flute takes the bridge through the wistful four-minor.
export const dalhart: SongDef = {
  bpm: 132,
  swing: 1 / 6,
  trim: -1.8,
  drumVol: 0.78,
  voices: {
    glock: { kind: 'notes', patch: 'bell', vol: 1, rev: 0.4, pan: -0.15 },
    vibes: { kind: 'notes', patch: 'vibes', vol: 0.8, rev: 0.35, pan: 0.1 },
    flute: { kind: 'notes', patch: 'flute', vol: 0.75, rev: 0.4, pan: 0.15 },
    pizz: { kind: 'chords', patch: 'pizz', vol: 1.1, low: 57, rootless: true, pan: 0.3, rev: 0.25 },
    strings: { kind: 'chords', patch: 'strings', vol: 0.68, low: 54, pan: -0.25, rev: 0.35 },
    bass: { kind: 'degrees', patch: 'upright', vol: 0.95, low: 38, gate: 0.8 },
  },
  sections: {
    A: {
      bars: 8,
      chords: 'D6 | Bm7 | Em7 | A7 | D6 | B7 | Em7 A7 | D6 A7',
      parts: {
        glock:
          'F#5 - A5 - D6 - B5 A5 | F#5 - - D5 - - F#5 A5 | G5 - B5 - E6 - D6 B5 | A5 - - G5 - - E5 C#5 | ' +
          'F#5 - A5 - D6 - B5 A5 | D#6 - - B5 - - A5 F#5 | E5 G5 B5 D6 C#6 - A5 G5 | D5 - - - . C#5 E5 G5',
        pizz: '.x.x.x.x',
        bass: '1 . 5_ . | 1 . 5_ 3 | 1 . 5_ . | 1 . 3 5 | 1 . 5_ . | 1 . 3 5 | 1 5 1 5 | 1 . 1 3',
      },
      drums: {
        sleigh: 'x..x..x..x..',
        kick: 'x.....x.....',
        snare: 'o.oo.oo.oo.o',
        hat: '...x.....x..',
        crash: first(8, 'o...........'),
      },
    },
    A2: {
      like: 'A',
      chords: 'D6 | Bm7 | Em7 | A7 | D6 | B7 | Em7 A7 | D6',
      parts: {
        vibes:
          'A5 - F#5 - D5 - F#5 A5 | B5 - - A5 - - F#5 D5 | B5 - G5 - E5 - G5 B5 | C#6 - - A5 - - G5 E5 | ' +
          'A5 - F#5 - D5 - F#5 A5 | B5 - - D#6 - - B5 A5 | G5 - B5 D6 C#6 - A5 E5 | D5 - - - F#5 - . .',
        glock: 'D6 - - - - - - - | D6 - - - - - - - | E6 - - - - - - - | E6 - - - - - - - | D6 - - - - - - - | D#6 - - - - - - - | E6 - - - E6 - - - | D6 - - - - - . .',
        strings: 'x-------',
        bass: '1 . 5_ . | 1 . 5_ 3 | 1 . 5_ . | 1 . 3 5 | 1 . 5_ . | 1 . 3 5 | 1 5 1 5 | 1 . 1 .',
      },
      drums: {
        ride: 'x..x.xx..x.x',
        snare: seq(x(7, 'o.oo.oo.oo.o'), 'o.oo.ox..xxx'),
      },
    },
    B: {
      bars: 8,
      chords: 'G6 | Gm6 | D6 | B7 | Em7 | A7 | F#m7 B7 | Em7 A7',
      parts: {
        flute:
          'B5 - - - D6 - B5 - | Bb5 - - - D6 - Bb5 - | A5 - - - F#5 - D5 - | F#5 - - - - - A5 B5 | ' +
          'G5 - - - B5 - G5 - | E5 - - - - - G5 A5 | A5 - C#6 E6 D#6 - B5 A5 | G5 - - E5 - - C#5 -',
        glock: seq(x(3, ''), '. . . . D#6 - B5 -', x(4, '')),
        strings: 'x-------',
        pizz: '.x.x.x.x',
        bass: '1 . 5_ . | 1 . 5_ . | 1 . 5_ . | 1 . 3 5 | 1 . 5_ . | 1 . 3 5 | 1 5 1 5 | 1 5 1 3',
      },
      drums: {
        sleigh: 'x..x..x..x..',
        kick: 'x.....x.....',
        snare: seq(x(7, 'o.oo.oo.oo.o'), 'o.oo.ox..x.x'),
        hat: '...x.....x..',
        ride: 'x..x.xx..x.x',
        crash: first(8, 'o...........'),
      },
    },
  },
  order: ['A', 'A2', 'B'],
}
