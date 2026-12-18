import type { SongDef } from '../song'
import type { JingleId } from '../types'

// The jingles: two or three bars each, played once over the song (or, for the final lap, in
// the gap where the song stops before it comes back faster).

/** The track's name card: a horn flourish up to a held chord. */
const intro: SongDef = {
  bpm: 150,
  trim: -2,
  loop: false,
  voices: {
    lead: { kind: 'notes', patch: 'brass', vol: 0.9, rev: 0.25 },
    harm: { kind: 'chords', patch: 'strings', vol: 0.55, low: 55, rev: 0.3 },
    bell: { kind: 'degrees', patch: 'bell', vol: 0.3, low: 72, rev: 0.3 },
    bass: { kind: 'degrees', patch: 'slapBass', vol: 0.85, low: 36 },
  },
  sections: {
    A: {
      bars: 2,
      chords: 'C F | G C',
      parts: {
        lead: 'G4 C5 E5 G5 - F5 A5 C6 | D6+B5 - . D6+B5 E6+C6! - - -',
        harm: 'x---x--- | x---x---',
        bell: '. . . . . . . . | . . . . 1 5 8 -',
        bass: '1 - 1 1 1 - 1 1 | 1 - 1 1 1 - - -',
      },
      drums: {
        crash: 'x............... | ........x.......',
        kick: 'x.....x.x.....x. | x.....x.x.......',
        snare: '....x.......x... | ....x.xx........',
        hat: 'x.x.x.x.x.x.x.x. | x.x.x.x.',
      },
    },
  },
  order: ['A'],
}

/** The last lap: the same figure pushed up a semitone at a time over a snare roll. */
const finalLap: SongDef = {
  bpm: 200,
  trim: -2,
  loop: false,
  voices: {
    lead: { kind: 'notes', patch: 'brass', vol: 0.9, gate: 0.75, rev: 0.2 },
    harm: { kind: 'chords', patch: 'horns', vol: 0.5, low: 60, gate: 0.5, rev: 0.2 },
    bass: { kind: 'degrees', patch: 'slapBass', vol: 0.85, low: 36, gate: 0.7 },
  },
  sections: {
    A: {
      bars: 2,
      chords: 'C Db | D',
      parts: {
        lead: 'E5 E5 . E5 F5 F5 . F5 | F#5 F#5 . F#5 A5 - D6! -',
        harm: 'xx.xxx.x | xx.xx-X-',
        bass: '1 1 . 1 1 1 . 1 | 1 1 . 1 1 - 1 -',
      },
      drums: {
        snare: 'x.x.x.x.x.x.x.x. | x.x.xxxxx...X...',
        kick: 'x...x...x...x... | x...x...x...x...',
        crash: ' | ............x...',
      },
    },
  },
  order: ['A'],
}

/** Home in the top three: up the chord, through flat-six and flat-seven, to a high one. */
const finishWin: SongDef = {
  bpm: 168,
  trim: -2,
  loop: false,
  voices: {
    lead: { kind: 'notes', patch: 'brass', vol: 0.9, rev: 0.25 },
    harm: { kind: 'chords', patch: 'strings', vol: 0.55, low: 55, rev: 0.3 },
    bell: { kind: 'degrees', patch: 'bell', vol: 0.3, low: 72, rev: 0.3 },
    bass: { kind: 'degrees', patch: 'slapBass', vol: 0.85, low: 36 },
  },
  sections: {
    A: {
      bars: 3,
      chords: 'C | Ab Bb | C',
      parts: {
        lead: 'C5 . C5 E5 G5 . C6 . | Eb6+C6 - Ab5 Eb6+C6 F6+D6 - Bb5 F6+D6 | G6+E6! - - - - - - -',
        harm: 'x..xx.x. | x---x--- | x-------',
        bell: ' | | 1 5 8 5 8 - - -',
        bass: '1 . 1 1 1 . 1 . | 1 - 1 1 1 - 1 1 | 1 - - - - - - -',
      },
      drums: {
        kick: 'x.....x.x....... | x...x...x...x... | x...............',
        snare: '....x.......x... | ....x.......xxxx | x...............',
        crash: 'x............... | | x...............',
        hat: 'x.x.x.x.x.x.x.x. | x.x.x.x.x.x.x.x. | ',
      },
    },
  },
  order: ['A'],
}

/** Out of the top three: a slow slide down that lands with a thud. */
const finishLose: SongDef = {
  bpm: 112,
  trim: -2.5,
  loop: false,
  voices: {
    lead: { kind: 'notes', patch: 'sax', vol: 0.9, rev: 0.3 },
    harm: { kind: 'chords', patch: 'epiano', vol: 0.5, low: 52, rev: 0.25 },
    bass: { kind: 'degrees', patch: 'fingerBass', vol: 0.85, low: 36 },
  },
  sections: {
    A: {
      bars: 2,
      chords: 'Cm | G7 Cm',
      parts: {
        lead: 'Eb5 - - D5 - - Db5 - | C5 - - B4 C5 - - -',
        harm: 'x------- | x---x---',
        bass: '1 - - - - - 5_ - | 1 - - - 1 - - -',
      },
      drums: {
        tomM: 'x.......x....... | ',
        tomL: ' | x.......x.......',
        rim: '....x.......x... | ....x...........',
      },
    },
  },
  order: ['A'],
}

/** The cup ceremony: broad and grand, with bells. */
const trophy: SongDef = {
  bpm: 104,
  trim: -2,
  loop: false,
  voices: {
    lead: { kind: 'notes', patch: 'brass', vol: 0.9, rev: 0.3 },
    harm: { kind: 'chords', patch: 'strings', vol: 0.6, low: 55, rev: 0.3 },
    bell: { kind: 'degrees', patch: 'bell', vol: 0.35, low: 72, rev: 0.3 },
    bass: { kind: 'degrees', patch: 'pickBass', vol: 0.85, low: 36 },
  },
  sections: {
    A: {
      bars: 2,
      chords: 'C F | G C',
      parts: {
        lead: 'G4 C5 E5+C5 G5+E5 A5+F5 - C6+A5 - | B5+G5 - D6+B5 - E6+C6! - - -',
        harm: 'x---x---',
        bell: '1 5 8 5 1 5 8 5 | 1 5 8 5 8 - - -',
        bass: '1 - - - 1 - - - | 1 - - - 1 - - -',
      },
      drums: {
        tomL: 'x.x.x.x.x....... | x.x.x.x.x.......',
        crash: 'x............... | ........x.......',
        snare: '............xxxx | ......xx........',
      },
    },
  },
  order: ['A'],
}

/** A battle won: the arena's funk, landing on a bright major chord. */
const battleWin: SongDef = {
  bpm: 126,
  trim: -0.5,
  loop: false,
  voices: {
    lead: { kind: 'notes', patch: 'brass', vol: 0.9, rev: 0.25 },
    clav: { kind: 'chords', patch: 'clav', vol: 0.45, low: 52, gate: 0.5 },
    bass: { kind: 'degrees', patch: 'slapBass', vol: 0.85, low: 40, gate: 0.75 },
  },
  sections: {
    A: {
      bars: 2,
      chords: 'Em7 A7 | E',
      parts: {
        lead: 'E5 . G5 . A5 . C#6 . | E6+B5! - B5 G#5 E6+G#5 - - -',
        clav: 'x.xx.x.xx.xx.x.x | x...............',
        bass: '1 . 1 . 1 . 1 . | 1 - - 1 1 - - -',
      },
      drums: {
        kick: 'x.....x.x.....x. | x.......x.......',
        snare: '....x.......x.xx | x...............',
        hat: 'x.xxx.xxx.xxx.xx | ',
        crash: ' | x.......x.......',
      },
    },
  },
  order: ['A'],
}

/** A battle lost: the same funk, sinking. */
const battleLose: SongDef = {
  bpm: 110,
  trim: -1,
  loop: false,
  voices: {
    lead: { kind: 'notes', patch: 'sax', vol: 0.9, rev: 0.3 },
    harm: { kind: 'chords', patch: 'epiano', vol: 0.5, low: 52, rev: 0.25 },
    bass: { kind: 'degrees', patch: 'slapBass', vol: 0.8, low: 40 },
  },
  sections: {
    A: {
      bars: 2,
      chords: 'Em | B7 Em',
      parts: {
        lead: 'B5 - G5 - E5 - D#5 - | F#5 - D#5 - E5 - - -',
        harm: 'x------- | x---x---',
        bass: '1 - - 1 - - 5 - | 1 - - - 1 - - -',
      },
      drums: {
        kick: 'x.......x....... | x.......x.......',
        rim: '....x.......x... | ....x...........',
      },
    },
  },
  order: ['A'],
}

export const JINGLES: Record<JingleId, SongDef> = { intro, finalLap, finishWin, finishLose, trophy, battleWin, battleLose }
