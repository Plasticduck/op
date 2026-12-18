// The sound contract: what the game asks of the audio module (audio/index.ts makes one with
// createCartAudio()). Everything is synthesized with Web Audio; there are no sound files.

/** Music that loops until another song or stopSong(). One per track, plus the menus. */
export type SongId =
  | 'title'
  | 'menu'
  | 'lubbock'
  | 'midland'
  | 'hobbs'
  | 'waco'
  | 'carlsbad'
  | 'bigspring'
  | 'sweetwater'
  | 'dalhart'
  | 'battle'
  | 'results'

/** Short tunes that play once. While one plays, the song under it is ducked or held. */
export type JingleId =
  | 'intro' // the track's name card before the countdown
  | 'finalLap'
  | 'finishWin' // crossed the line in the top three
  | 'finishLose'
  | 'trophy' // the cup ceremony
  | 'battleWin'
  | 'battleLose'

export type SfxId =
  // menus
  | 'move'
  | 'confirm'
  | 'back'
  | 'pick' // a character or cup chosen
  // the start
  | 'countBeep' // 3, 2, 1
  | 'countGo'
  | 'rocketStart' // a boost off the line
  // driving
  | 'hop'
  | 'driftStart'
  | 'sparkUp' // the drift charge reaches its next level
  | 'miniBoost'
  | 'boost' // tire shine, boost pads
  | 'bump' // kart against kart
  | 'wall'
  | 'land'
  | 'jump' // thrown off a ramp's lip
  | 'trick' // a trick called at the lip
  | 'landBig' // down from a ramp's flight
  | 'trickLand' // a trick landed: its boost is paid
  | 'placeUp' // passed somebody
  | 'placeDown' // passed by somebody
  | 'spin' // spun out by a slick or a shot
  | 'fall' // off the track
  | 'rescue' // the bubble that carries a kart back
  | 'lap'
  // items
  | 'itemBox'
  | 'rouletteTick' // an icon passes the window; pitched down by the caller as the reel slows
  | 'rouletteStop'
  | 'slickDrop'
  | 'sudsShot'
  | 'sudsBounce'
  | 'seeker'
  | 'seekerWarn' // a seeker is closing in on the player
  | 'hit' // something hit a kart
  | 'waxOn'
  | 'mudStorm'
  | 'splat' // mud on the screen
  | 'shieldPop'
  | 'balloonPop'
  // the world
  | 'gust'
  | 'critter' // a prairie dog, a cow, a bat
  | 'wash' // driving through the tunnel's foam and brushes

export interface SfxOpts {
  /** 0..1, default 1. */
  volume?: number
  /** -1 (left) .. 1 (right), default 0. */
  pan?: number
  /** Playback pitch as a ratio, default 1. */
  pitch?: number
}

/** The player's own kart, sent every frame while a race runs. */
export interface EngineState {
  /** Speed as a fraction of the kart's top speed; above 1 while boosting. */
  speed: number
  /** 0..1, how hard the accelerator is held. */
  throttle: number
  drifting: boolean
  boosting: boolean
  offroad: boolean
  /** Wheels off the ground. */
  airborne: boolean
}

export interface CartAudio {
  /** True until a user gesture has let the browser start sound. */
  readonly locked: boolean
  /** Call from inside a key, button or touch event. Safe to call again and again. */
  unlock(): void
  setMuted(muted: boolean): void
  readonly muted: boolean
  /** Each 0..1. */
  setVolumes(music: number, sfx: number): void
  /**
   * Start a song (looping). Asking for the song already playing does nothing unless `restart`.
   * `fast` plays it at the final-lap tempo and key; switching `fast` on the playing song
   * changes both at the next bar without starting over.
   */
  playSong(id: SongId, opts?: { fast?: boolean; restart?: boolean }): void
  stopSong(fadeMs?: number): void
  /**
   * The last lap begins: the song stops, the final-lap jingle plays, and the song starts again
   * from the top, a little faster and a semitone up. Resolves when the song is back.
   */
  finalLap(): Promise<void>
  /** Play a jingle over the song. Resolves when it ends (at once if sound is locked or muted). */
  jingle(id: JingleId): Promise<void>
  sfx(id: SfxId, opts?: SfxOpts): void
  /** The player's engine: null turns it off (menus, a finished race). */
  engine(state: EngineState | null): void
  /** Hot Wax: while on, its own looping tune replaces the song. */
  setWax(on: boolean): void
  /** The game is paused: music and engine hold, menu effects still play. */
  setPaused(paused: boolean): void
  destroy(): void
}
