// Mighty Kart's songs, read as written (no sound): every song, jingle and the wax tune is
// compiled, and each note of a written tune is held against the chord under it.
//
//   node scripts/cart/song-lint.mjs [--only title,hobbs] [--all]
//
// Exit 1 if a song does not compile. The harmony lines never fail the run; they are for the
// writer: CLASH is a note a semitone above a chord tone held half a beat or more (it grates
// unless it is meant), "sus" a fourth held over a major chord. --all lists every note that
// is not a chord tone, with how long it lasts.
import { args, openGame } from './lib/load.mjs'

const a = args()
const only = typeof a.only === 'string' ? a.only.split(',') : []
const game = await openGame()
let code = 0
try {
  const { SONGS, JINGLES_FOR_LINT } = await game.load('audio/songs/index.ts')
  const { compileSong } = await game.load('audio/song.ts')
  const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
  const name = (m) => `${NAMES[m % 12]}${Math.floor(m / 12) - 1}`
  const all = [...Object.entries(SONGS), ...Object.entries(JINGLES_FOR_LINT)]
  for (const [id, def] of all) {
    if (only.length && !only.includes(id)) continue
    let song
    try {
      song = compileSong(id, def)
    } catch (err) {
      console.log(`${id}: DOES NOT COMPILE: ${err.message}`)
      code = 1
      continue
    }
    const seconds = (song.beats * 60) / song.bpm
    const lines = []
    for (const e of song.events) {
      if (e.drum) continue
      const voice = def.voices[song.voiceNames[e.voice]]
      if (voice.kind !== 'notes') continue
      const bar = Math.floor(e.beat / song.beatsPerBar + 1e-6)
      const inBar = e.beat - bar * song.beatsPerBar
      const list = song.harmony[bar]
      const chord = list[Math.min(list.length - 1, Math.floor((inBar / song.beatsPerBar) * list.length + 1e-6))]
      const tones = chord.tones.map((t) => t % 12)
      const dominant = tones.includes(4) && tones.includes(10)
      for (const midi of e.stack ?? [e.midi]) {
        const pc = (((midi - chord.root) % 12) + 12) % 12
        if (tones.includes(pc)) continue
        const above = tones.includes((pc + 11) % 12)
        const where = `${song.voiceNames[e.voice]} bar ${bar + 1} beat ${(inBar + 1).toFixed(2)}: ${name(midi)} over ${NAMES[chord.root]}[${tones.join(' ')}] for ${e.dur.toFixed(2)}`
        // Over a dominant chord the flat nine, sharp nine and flat thirteen are colours, not clashes.
        if (above && e.dur >= 0.45 && !(dominant && (pc === 1 || pc === 3 || pc === 8))) lines.push(`  CLASH ${where}`)
        else if (pc === 5 && tones.includes(4) && e.dur >= 0.9) lines.push(`  sus   ${where}`)
        else if (a.all) lines.push(`  pass  ${where}`)
      }
    }
    console.log(`${id}: ${song.bars} bars, ${seconds.toFixed(1)} s, ${song.events.length} events${lines.length ? '' : ', clean'}`)
    for (const line of lines) console.log(line)
  }
} finally {
  await game.close()
}
process.exit(code)
