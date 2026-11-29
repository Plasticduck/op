// Names on the company leaderboard: what a player may type, and what the board refuses.
//
// The board hangs in a corporate office, so the database checks every name itself:
// maxx_name_ok() in supabase/migrations/0261_maxx_scores_review.sql, plus the table's own check on
// the characters (0260). nameOk() here is the same rules, word for word, so the game can say PLEASE
// PICK ANOTHER NAME before sending one the server would refuse. scripts/maxx/tests/names.mjs reads
// every list out of the migration and fails the day they part.
//
// How a name is read, once for each way of reading its digits (1 is I or L; 6 and 9 are G; 2 is Z):
// - Words are its runs of letters; single letters in a row make one word, so A.S.S and F U C K
//   are words of their own.
// - Each word is also read squeezed: a letter three times or more counts twice (SHIIIT is SHIIT),
//   then a doubled vowel counts once (SHIIT is SHIT). Doubled consonants stay (BASS, PISS).
// - HARD words are refused anywhere in the letters run together: nobody's name holds them, so
//   NI GGER and FU CKER are refused too.
// - SOFT words are parts of real names when two words run together (JAMES LUTHER holds SLUT, JOSH
//   ITO holds SHIT, PEPE NISHI holds PENIS): refused inside a word, or across words only from where
//   a word starts (SH IT, PEN IS).
// - EDGE words are two everyday words joined (JACKASS) or words a real pair holds from its start
//   (MARI CONNOR, REED SKINNER): refused inside a word, or across words only from a word's start
//   to a word's end (JACK ASS, RED SKIN).
// - WHOLE words are refused only as a word of their own: they are also parts of real names
//   (Hancock, Sexton, Cassidy).
// - ALLOW: real names that hold a word (HARSHIT, YAMASHITA) are not refused for what is inside
//   them; ALLOW_PAIRS: two-word names that hold a WHOLE word (VAN DYKE).
// - 1488 is refused in the name's digits, however they are spaced; so are 8---D and the like.
import { NAME_CHARS, NAME_MAX } from '../contract'

/** Each pair is one reading: every digit of the first string read as the letter under it. */
export const DIGIT_READINGS: ReadonlyArray<readonly [string, string]> = [
  ['0134578', 'OIEASTB'],
  ['0134578', 'OLEASTB'],
  ['0134578692', 'OIEASTBGGZ'],
]
export const HARD: readonly string[] = [
  'FUCK', 'CUNT', 'NIGG', 'FAGG', 'FAGOT', 'BITCH', 'BASTARD', 'ASSHOLE', 'VAGINA', 'PUSSY', 'COCKSUCK', 'MOTHERF',
  'RETARD', 'RAPIST', 'JIZZ', 'BOLLOCK', 'BLOWJOB', 'HANDJOB', 'DICKHEAD', 'HITLER', 'KKK', 'WETBACK', 'BEANER',
  'TOWELHEAD', 'RAGHEAD', 'SANDMONKEY', 'PORCHMONKEY', 'JUNGLEBUNNY', 'JIGABOO', 'JIGGABOO', 'ZIPPERHEAD',
  'SLANTEYE', 'SHEMALE', 'NIGLET', 'NIGNOG', 'KNEEGROW', 'TARBABY', 'SIEGHEIL', 'WHITEPOWER', 'WHITEPRIDE', 'KLANSM',
  'NEONAZI', 'PEDOPHIL', 'BUTTHOLE', 'BUTTPLUG', 'BALLSACK', 'NUTSACK', 'BUKKAKE', 'FELLATIO', 'ORGASM', 'CUMSHOT',
  'CUMDUMP', 'CUMSLUT', 'MOTHAF', 'MUTHAF', 'FVCK', 'FCUK', 'BIATCH', 'BEOTCH', 'AZZHOLE', 'PENDEJ', 'CHINGATE',
  'MIERDA', 'CULERO', 'PUTAMADRE', 'HIJODEPUTA',
]
export const SOFT: readonly string[] = [
  'SHIT', 'SLUT', 'WANK', 'PORN', 'PISS', 'WHORE', 'PENIS', 'DILDO', 'MOLEST', 'INCEST', 'SCHLONG', 'SHLONG',
]
export const EDGE: readonly string[] = [
  'TITTIE', 'BOOBIE', 'BIGDICK', 'MYDICK', 'BIGCOCK', 'SEXGOD', 'HOTSEX', 'ANALSEX', 'JACKASS', 'DUMBASS', 'DUMASS',
  'FATASS', 'SMARTASS', 'KICKASS', 'ASSHAT', 'ASSWIPE', 'MYASS', 'DICKFACE', 'DICKWAD', 'RAHOWA', 'PUNETA', 'MARICON',
  'CHINGON', 'CHINGAD', 'DOTHEAD', 'REDSKIN',
]
export const WHOLE: readonly string[] = [
  'ASS', 'ASSES', 'ARSE', 'DICK', 'DICKS', 'COCK', 'COCKS', 'CUM', 'TIT', 'TITS', 'TITTY', 'BOOB', 'BOOBS', 'ANUS',
  'RAPE', 'SEX', 'SEXY', 'NAZI', 'NAZIS', 'CHINK', 'SPIC', 'KIKE', 'GOOK', 'WOP', 'FAG', 'FAGS', 'HOE', 'HOES',
  'CRAP', 'TWAT', 'PRICK', 'JAP', 'DYKE', 'TRANNY', 'HOMO', 'NEGRO', 'COON', 'POOP', 'DAMN',
  'ANAL', 'CLIT', 'MILF', 'DILF', 'THOT', 'SKANK', 'BONER', 'HORNY', 'ORGY', 'PEDO', 'PEDOS', 'SPERM', 'SEMEN',
  'QUEEF', 'PHUCK', 'FUK', 'FUQ', 'FUX', 'FCK', 'FUKK', 'FUKKER', 'FOOK', 'KUNT', 'CVNT', 'SHYT', 'BYTCH', 'NIGA',
  'NIGAS', 'NIGAH', 'NIGUH', 'NYGGA', 'NYGGER', 'NIBBA', 'NIGRA', 'FAGIT', 'FAGET', 'PHAG', 'AZZ', 'DIKHEAD', 'TARD',
  'RETART', 'SPAZ', 'WTF', 'STFU', 'GTFO', 'KYS', 'DTF', 'MOFO', 'MFER', 'SPICS', 'CHINKS', 'CHINKY', 'KIKES',
  'GOOKS', 'JAPS', 'HOMOS', 'TRANNIE', 'TRANNIES', 'NEGROS', 'NEGROES', 'PAKI', 'PAKIS', 'SQUAW', 'INJUN', 'SAMBO',
  'HEEB', 'YID', 'YIDS', 'LESBO', 'HONKY', 'MONGOLOID', 'KLAN', 'TITTIES', 'BOOBIES', 'PUTA', 'PUTAS', 'PUTO',
  'PUTOS', 'JOTO', 'JOTOS', 'VERGA', 'VERGAS', 'VERGON', 'CULO', 'CULOS', 'CABRON', 'CABRONA', 'CABRONES', 'MAMON',
  'MAMADA', 'MARICA', 'MAYATE', 'CHINGA', 'COJONES', 'NALGAS', 'TETAS', 'CHICHIS', 'CHUPAME',
]
export const ALLOW: readonly string[] = [
  'HARSHIT', 'HARSHITA', 'AKSHIT', 'AKSHITA', 'ISHITA', 'KSHITIJ', 'VARSHITA', 'DARSHIT', 'DARSHITA', 'NISHITA',
  'YAMASHITA', 'KINOSHITA', 'MATSUSHITA', 'MORISHITA', 'TAKESHITA', 'YOSHITAKA', 'YOSHITO', 'WANKHEDE',
]
export const ALLOW_PAIRS: readonly string[] = ['VAN DYKE', 'DEL NEGRO']
/** Refused wherever it appears among the name's digits. */
export const REFUSED_NUMBER = '1488'
/** Pictures typed with the board's characters. */
export const DRAWINGS: readonly RegExp[] = [/^8[-.']+D$/, /^B[-.']{2,}D$/]

const WHOLE_SET = new Set(WHOLE)
const ALLOW_SET = new Set(ALLOW)
const PAIR_SET = new Set(ALLOW_PAIRS)
const TIERS: ReadonlyArray<{ words: readonly string[]; across: (at: number, end: number, starts: Set<number>, ends: Set<number>) => boolean }> = [
  { words: HARD, across: () => true },
  { words: SOFT, across: (at, _end, starts) => starts.has(at) },
  { words: EDGE, across: (at, end, starts, ends) => starts.has(at) && ends.has(end) },
]
const ALLOWED = new Set(NAME_CHARS)
/** The table's own check on a name: 1 to NAME_MAX of NAME_CHARS, no space at either end. */
export const NAME_SHAPE = new RegExp(`^[A-Z0-9.'-]([A-Z0-9 .'-]{0,${NAME_MAX - 2}}[A-Z0-9.'-])?$`)
// Curly quotes from a keyboard layout that types them, and the like.
const LOOKALIKE: Record<string, string> = { '‘': "'", '’': "'", 'ʼ': "'", '`': "'", '‐': '-', '‑': '-', '–': '-', '−': '-', '_': '-' }

function translate(s: string, from: string, to: string): string {
  let out = ''
  for (const ch of s) {
    const i = from.indexOf(ch)
    out += i >= 0 ? to[i] : ch
  }
  return out
}

/** The name's words: runs of letters, with single letters in a row joined into one. */
function wordsOf(read: string): string[] {
  const out: string[] = []
  let singles = ''
  for (const w of read.split(/[^A-Z]+/)) {
    if (!w) continue
    if (w.length === 1) {
      singles += w
      continue
    }
    if (singles) out.push(singles)
    singles = ''
    out.push(w)
  }
  if (singles) out.push(singles)
  return out
}

/** A word as typed, with runs of three or more cut to two, and then with doubled vowels cut to one. */
function squeezes(w: string): [string, string, string] {
  const two = w.replace(/(.)\1{2,}/g, '$1$1')
  return [w, two, two.replace(/([AEIOUY])\1+/g, '$1')]
}

/** A refused word in these words, by its tier's rule. */
function wordHit(words: string[]): boolean {
  const squeezed = words.map(squeezes)
  for (let v = 0; v < 3; v++) {
    const parts = squeezed.map((s) => s[v])
    const joined = parts.join('')
    const startAt: number[] = []
    const endAt: number[] = []
    let at = 0
    for (const p of parts) {
      startAt.push(at)
      at += p.length
      endAt.push(at)
    }
    const starts = new Set(startAt)
    const ends = new Set(endAt)
    for (const tier of TIERS) {
      for (const w of tier.words) {
        for (let i = joined.indexOf(w); i >= 0; i = joined.indexOf(w, i + 1)) {
          const end = i + w.length
          const one = startAt.findIndex((s, k) => i >= s && end <= endAt[k])
          // Inside one word: refused unless that word is a real name on the allow list.
          if (one >= 0 ? !ALLOW_SET.has(words[one]) : tier.across(i, end, starts, ends)) return true
        }
      }
    }
  }
  return false
}

/** A WHOLE word as a word of its own, or as every letter of a name made of short pieces (A S S, AS S). */
function wholeHit(words: string[]): boolean {
  if (words.every((w) => w.length <= 2) && squeezes(words.join('')).some((s) => WHOLE_SET.has(s))) return true
  return words.some((w, k) => !ALLOW_SET.has(w) && !PAIR_SET.has(`${words[k - 1] ?? ''} ${w}`) && squeezes(w).some((s) => WHOLE_SET.has(s)))
}

/** One character as the board would take it ('' when it has none): capitals, no accents (JOSÉ is JOSE). */
export function nameChar(ch: string): string {
  if (!ch) return ''
  const plain = (LOOKALIKE[ch] ?? ch).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
  return plain.length === 1 && ALLOWED.has(plain) ? plain : ''
}

/**
 * What the board would show for `raw`: capitals, accents dropped, only NAME_CHARS, no space at
 * either end or twice in a row, at most NAME_MAX characters. Not a promise it passes nameOk().
 */
export function cleanName(raw: string): string {
  let out = ''
  for (const ch of String(raw ?? '')) {
    const c = /\s/.test(ch) ? ' ' : nameChar(ch)
    if (!c || (c === ' ' && (out === '' || out.endsWith(' ')))) continue
    out += c
  }
  return out.slice(0, NAME_MAX).trimEnd()
}

/** True when the board takes this name exactly as given (the database's own rules). */
export function nameOk(name: string): boolean {
  if (typeof name !== 'string' || !NAME_SHAPE.test(name) || name.includes('  ')) return false
  if (name.replace(/[^0-9]/g, '').includes(REFUSED_NUMBER)) return false
  if (DRAWINGS.some((re) => re.test(name))) return false
  for (const [from, to] of DIGIT_READINGS) {
    const words = wordsOf(translate(name, from, to))
    if (wordHit(words) || wholeHit(words)) return false
  }
  return true
}
