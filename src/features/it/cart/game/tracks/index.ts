import type { ArenaDef, ArenaId, CupDef, TrackDef, TrackId } from '../types'
import { mudpit, vacuumlot } from './arenas'
import { bigspring } from './bigspring'
import { carlsbad } from './carlsbad'
import { dalhart } from './dalhart'
import { hobbs } from './hobbs'
import { lubbock } from './lubbock'
import { midland } from './midland'
import { sweetwater } from './sweetwater'
import { waco } from './waco'

// Every track is a Mighty Wash site. To add one: a file like these, an entry here and in a
// cup, a ThemeId if its part of the country is new (render/themes.ts), a song, and
// `node scripts/cart/track.mjs <id> --race --map out.png` until it reports no error.
export const TRACKS: Partial<Record<TrackId, TrackDef>> = { lubbock, midland, hobbs, waco, carlsbad, bigspring, sweetwater, dalhart }

export const ARENAS: Partial<Record<ArenaId, ArenaDef>> = { vacuumlot, mudpit }

export const CUPS: CupDef[] = [
  { id: 'suds', name: 'SUDS CUP', tracks: ['lubbock', 'midland', 'hobbs', 'waco'] },
  { id: 'shine', name: 'SHINE CUP', tracks: ['carlsbad', 'bigspring', 'sweetwater', 'dalhart'] },
]
