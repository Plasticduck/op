import type { SongDef } from '../song'

// Hot Wax: the power-up. Eight frantic bars racing uphill in C over the flat-seven and
// flat-six, a synth lead in octaves, off-beat organ and an agogo, looping until the wax
// wears off.
export const wax: SongDef = {
  bpm: 184,
  trim: -2.5,
  voices: {
    lead: { kind: 'notes', patch: 'synth', vol: 0.75, gate: 0.8, double: 12, rev: 0.2 },
    organ: { kind: 'chords', patch: 'organ', vol: 0.5, low: 60, gate: 0.4, pan: 0.3 },
    bass: { kind: 'degrees', patch: 'slapBass', vol: 0.9, low: 36, gate: 0.7 },
  },
  sections: {
    A: {
      bars: 8,
      chords: 'C | C | Bb | Bb | Ab | Bb | C | G7',
      parts: {
        lead:
          'C5 E5 G5 C6 E6 C6 G5 E5 | C6 - G5 C6 E6 - C6 - | Bb4 D5 F5 Bb5 D6 Bb5 F5 D5 | Bb5 - F5 Bb5 D6 - Bb5 - | ' +
          'Ab4 C5 Eb5 Ab5 C6 Ab5 Eb5 C5 | Bb4 D5 F5 Bb5 D6 F6 D6 Bb5 | E6 - C6 - G5 - E6 - | D6 - B5 G5 F5 G5 B5 D6',
        organ: '.x.x.x.x',
        bass: '1 8 1 8 1 8 1 8',
      },
      drums: {
        kick: 'x...x...x...x...',
        snare: '....x.......x... | % | % | % | % | % | % | ....x...x.x.xxxx',
        hat: 'xoxoxoxoxoxoxoxo',
        agogoH: 'x.x..x...x..x...',
        agogoL: '...x...x..x...x.',
      },
    },
  },
  order: ['A'],
}
