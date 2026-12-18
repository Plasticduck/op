import type { SongDef } from '../song'
import { first, last, seq, x } from './bars'

// The battle arena: a tight E minor funk. The horn section punches out a riff over a
// scratching clav and a slap bass, a synth answers in the gaps the second time, and the
// bridge runs a circle of fifths under a long synth line before the sharp nine snaps it back.
export const battle: SongDef = {
  bpm: 126,
  swing16: 0.04,
  trim: -2.5,
  drumVol: 0.6,
  lead: 'brass',
  voices: {
    brass: { kind: 'notes', patch: 'brass', vol: 1.55, gate: 0.8, rev: 0.22, double: -12, pan: -0.1 },
    synth: { kind: 'notes', patch: 'synth', vol: 1.35, rev: 0.3, echo: 0.25, pan: 0.2 },
    clav: { kind: 'chords', patch: 'clav', vol: 1.1, low: 52, gate: 0.45, rootless: true, pan: 0.35 },
    keys: { kind: 'chords', patch: 'epiano', vol: 0.6, low: 55, rootless: true, pan: -0.3, rev: 0.2 },
    bass: { kind: 'degrees', patch: 'slapBass', vol: 0.95, low: 40, gate: 0.75 },
  },
  echo: { beats: 0.75, feedback: 0.3, level: 0.5 },
  sections: {
    A: {
      bars: 8,
      chords: 'Em7 | Em7 | A7 | A7 | Em7 | Em7 | Cmaj7 | B7#9',
      parts: {
        brass:
          'E5 . . E5 . G5 . A5 - . B5 . A5 G5 E5 . | . . . . . . . . . . B4 D5 E5 . D5 E5 | ' +
          'C#5 . . C#5 . E5 . G5 - . A5 . G5 E5 C#5 . | . . . . . . . . . . A4 C#5 E5 . G5 E5 | ' +
          'E5 . . E5 . G5 . A5 - . B5 . A5 G5 E5 . | . . . . . . . . . . B5 D6 E6 . D6 B5 | ' +
          'G5 - - . E5 - - . G5 - - B5 - - . . | A5 - - . F#5 - - . D#5 . D#5 F#5 A5 . B5 .',
        clav: 'x.xx.x.xx.x.xx.x | .xx.x.xx.x.xx.x.',
        bass: seq(x(6, '1 . . 1 . b7_ 1 . . . 8 . b7 . 5 .'), '1 . . 1 . 5_ 1 . . . 8 . 7 . 5 .', '1 . . 1 . b7_ 1 . . 1 . 1 8 . b7 .'),
      },
      drums: {
        kick: 'x..x......x..x.. | x..x...x..x.....',
        snare: '....x..o.o..x...',
        hat: 'x.xxx.xxx.xxx.xx',
        open: ' | ..............x.',
        crash: first(8, 'x...............'),
      },
    },
    A2: {
      like: 'A',
      parts: {
        synth: seq('', '. . B5 D6 E6 - D6 B5 A5 - . . . . . .', '', '. . A5 C#6 E6 - C#6 A5 G5 - . . . . . .', '', '. . E6 D6 B5 - A5 G5 E5 - . . . . . .', '', ''),
      },
      drums: {
        cowbell: 'x...x...x...x...',
        snare: seq(x(7, '....x..o.o..x...'), '....x..o.o..xxxx'),
        timbale: last(8, '........x.x.....'),
      },
    },
    B: {
      bars: 8,
      chords: 'Am7 | D7 | Gmaj7 | Cmaj7 | F#m7b5 | B7#9 | Em7 | Em7 B7#9',
      parts: {
        synth:
          'C6 - - E6 - - C6 A5 | F#5 - - A5 - - C6 - | B5 - - D6 - - B5 G5 | E5 - - G5 - - B5 - | ' +
          'A5 - - C6 - - A5 F#5 | D#5 - - F#5 - - A5 - | G5 - - B5 - - E6 - | E6 - - - . F#5 A5 B5',
        brass: seq(x(3, ''), '. . . . . . . . . . . . G5 . B5 .', x(3, ''), '. . . . . . . . D#5 . D#5 F#5 A5 . B5 .'),
        keys: 'x--x--x- | -x--x-x-',
        clav: 'x.xx.x.xx.x.xx.x | .xx.x.xx.x.xx.x.',
        bass: '1 . . 1 . . 8 . . 1 . 5 . 8 . .',
      },
      drums: {
        kick: 'x..x......x..x.. | x..x...x..x.....',
        snare: seq(x(7, '....x..o.o..x...'), '....x..o.o..xxxx'),
        hat: 'x.xxx.xxx.xxx.xx',
        clap: '....x.......x...',
        tamb: 'x.x.x.x.x.x.x.x.',
        crash: first(8, 'x...............'),
      },
    },
  },
  order: ['A', 'A2', 'B'],
}
