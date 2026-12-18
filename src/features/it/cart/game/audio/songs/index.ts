import { compileSong } from '../song'
import type { CompiledSong, SongDef } from '../song'
import type { JingleId, SongId } from '../types'
import { battle } from './battle'
import { bigspring } from './bigspring'
import { carlsbad } from './carlsbad'
import { dalhart } from './dalhart'
import { hobbs } from './hobbs'
import { JINGLES } from './jingles'
import { lubbock } from './lubbock'
import { menu } from './menu'
import { midland } from './midland'
import { results } from './results'
import { sweetwater } from './sweetwater'
import { title } from './title'
import { waco } from './waco'
import { wax } from './wax'

export const SONGS: Record<SongId, SongDef> = { title, menu, lubbock, midland, hobbs, waco, carlsbad, bigspring, sweetwater, dalhart, battle, results }

export const SONG_IDS = Object.keys(SONGS) as SongId[]
export const JINGLE_IDS = Object.keys(JINGLES) as JingleId[]

// Compiled the first time it is asked for: a song nobody plays costs nothing.
const cache = new Map<string, CompiledSong>()

function compiled(key: string, def: SongDef): CompiledSong {
  let song = cache.get(key)
  if (!song) {
    song = compileSong(key, def)
    cache.set(key, song)
  }
  return song
}

export const songOf = (id: SongId): CompiledSong => compiled(id, SONGS[id])
export const jingleOf = (id: JingleId): CompiledSong => compiled(`jingle:${id}`, JINGLES[id])
export const waxSong = (): CompiledSong => compiled('wax', wax)

/** How long a jingle takes: its bars and a moment for the last note to ring. */
export function jingleSeconds(id: JingleId): number {
  const song = jingleOf(id)
  return (song.beats * 60) / song.bpm + 0.35
}

/** For scripts/cart/song-lint.mjs: the jingles and the wax tune as written, by name. */
export const JINGLES_FOR_LINT: Record<string, SongDef> = { ...Object.fromEntries(Object.entries(JINGLES).map(([id, def]) => [`jingle:${id}`, def])), wax }
