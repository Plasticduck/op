// PLAY TOGETHER. One player hosts a room; up to three more join it by its four-letter code.
// A guest first tries a direct link to the host (WebRTC data channels, no STUN or TURN), which
// is the quickest road but only opens when the network lets two of its devices talk to each
// other. Many office networks do not (and Chrome hides each device's address behind a name the
// other must look up on the network, which those networks also block). So a guest whose direct
// link has not opened in DIRECT_MS asks the host to carry the game over the room's message
// channel instead (RelayLink): the same messages, half as often, through the server.
//
// Who decides what: every player's own machine drives that player's kart (no lag in the
// steering), and the host's machine runs everything else: the CPU racers, items, hazards,
// hits, laps and places. Guests send their kart twenty times a second and get the whole race
// back as often; a hit on a guest is decided by the host and delivered as an effect.
import type { CartApp, NetHook } from '../app'
import { SHORT_NAME } from '../roster'
import { newGroundSample } from '../sim/course'
import { angleDiff } from '../sim/mathx'
import { newAi } from '../sim/ai'
import { applyEffect } from '../sim/race'
import type { KartEffect, Race } from '../sim/race'
import { ARENAS, TRACKS } from '../tracks'
import { ITEM_IDS, TUNING } from '../tuning'
import { CHAR_IDS, DT, FX } from '../types'
import type { ArenaId, CharId, Entity, EntityKind, Kart, RaceEvent, RaceSetup, SpeedClass, TrackId } from '../types'
import type { NetProvider, RoomInfo, Signal, SignalMsg } from './types'

export const MAX_PLAYERS = 4
/** Ticks between network sends: 20 a second. */
const SEND_EVERY = 3
/** The same over the server: 10 a second, to stay well inside what the message channel allows. */
const SEND_EVERY_RELAY = 6
/** How long a guest gives the direct link before asking for the server's road. */
const DIRECT_MS = 4000
const CONNECT_MS = 15000
/** A player on the server's road who has said nothing for this long has gone. */
const RELAY_SILENCE_MS = 12000

export interface LobbyPlayer {
  id: string
  name: string
  char: CharId
  host: boolean
  you: boolean
}

export interface LobbySettings {
  mode: 'race' | 'battle'
  track: TrackId
  arena: ArenaId
  speedClass: SpeedClass
}

export interface LobbyState {
  role: 'none' | 'host' | 'guest'
  status: 'idle' | 'working' | 'open' | 'racing'
  code: string
  players: LobbyPlayer[]
  settings: LobbySettings
  error: string
  rooms: RoomInfo[]
  /** This player's link (a guest), or any guest's (the host), runs through the server. */
  relay: boolean
}

type GameMsg =
  | { t: 'join'; name: string; char: CharId }
  | { t: 'char'; c: CharId }
  | { t: 'lobby'; players: Omit<LobbyPlayer, 'you'>[]; settings: LobbySettings; racing: boolean }
  | { t: 'start'; setup: RaceSetup; you: number }
  | { t: 'ev'; ev: RaceEvent[] }
  | { t: 'fx'; e: KartEffect }
  | { t: 's'; ph: number; pt: number; rt: number; k: number[][]; e: number[][] }
  | { t: 'm'; k: number[]; i: number }
  | { t: 'end' }

const PHASES = ['intro', 'countdown', 'racing', 'finished'] as const
const KINDS: EntityKind[] = ['slick', 'suds', 'seeker', 'box', 'hazard']
/** Bits of a kart's fx that the host's rules set (the rest come from the kart's own driving). */
const HOST_FX = FX.itemBox | FX.rouletteStop | FX.hit | FX.shieldPop | FX.balloonPop | FX.lap | FX.finalLap | FX.finish | FX.waxOn | FX.mudded | FX.itemUse

const r2 = (v: number) => Math.round(v * 100) / 100
const r3 = (v: number) => Math.round(v * 1000) / 1000

/** One WebRTC link to another player: a reliable channel for what must arrive, a fast one for what must be fresh. */
class Link {
  readonly relay = false
  pc: RTCPeerConnection
  sure: RTCDataChannel | null = null
  fast: RTCDataChannel | null = null
  open = false
  closed = false
  onOpen: () => void = () => {}
  onClose: () => void = () => {}
  onMsg: (m: GameMsg) => void = () => {}
  readonly peer: string
  private signal: Signal
  private me: string
  /** Candidates that arrived before the other side's description: added once it is set. */
  private early: RTCIceCandidateInit[] = []

  constructor(peer: string, signal: Signal, me: string, initiator: boolean) {
    this.peer = peer
    this.signal = signal
    this.me = me
    // No STUN or TURN servers on purpose: host candidates only, so the link is direct on one network.
    this.pc = new RTCPeerConnection({ iceServers: [] })
    this.pc.onicecandidate = (e) => {
      if (e.candidate) this.signal.send({ from: this.me, to: this.peer, kind: 'ice', data: e.candidate.toJSON() })
    }
    this.pc.onconnectionstatechange = () => {
      const s = this.pc.connectionState
      if (s === 'failed' || s === 'closed' || s === 'disconnected') this.close()
    }
    if (initiator) {
      this.adopt(this.pc.createDataChannel('sure', { ordered: true }))
      this.adopt(this.pc.createDataChannel('fast', { ordered: false, maxRetransmits: 0 }))
    } else {
      this.pc.ondatachannel = (e) => this.adopt(e.channel)
    }
  }

  private adopt(ch: RTCDataChannel): void {
    if (ch.label === 'sure') this.sure = ch
    else this.fast = ch
    ch.onopen = () => {
      if (!this.open && this.sure?.readyState === 'open' && this.fast?.readyState === 'open') {
        this.open = true
        this.onOpen()
      }
    }
    ch.onclose = () => this.close()
    ch.onmessage = (e) => {
      try {
        this.onMsg(JSON.parse(e.data as string) as GameMsg)
      } catch {
        // A message cut short: the next one replaces it.
      }
    }
  }

  async offer(): Promise<void> {
    const d = await this.pc.createOffer()
    await this.pc.setLocalDescription(d)
    this.signal.send({ from: this.me, to: this.peer, kind: 'offer', data: d })
  }

  async accept(offer: RTCSessionDescriptionInit): Promise<void> {
    await this.pc.setRemoteDescription(offer)
    await this.flush()
    const d = await this.pc.createAnswer()
    await this.pc.setLocalDescription(d)
    this.signal.send({ from: this.me, to: this.peer, kind: 'answer', data: d })
  }

  async answered(answer: RTCSessionDescriptionInit): Promise<void> {
    await this.pc.setRemoteDescription(answer)
    await this.flush()
  }

  async ice(c: RTCIceCandidateInit): Promise<void> {
    if (!this.pc.remoteDescription) {
      this.early.push(c)
      return
    }
    await this.pc.addIceCandidate(c).catch(() => {})
  }

  private async flush(): Promise<void> {
    const early = this.early
    this.early = []
    for (const c of early) await this.pc.addIceCandidate(c).catch(() => {})
  }

  send(m: GameMsg, fast = false): void {
    const ch = fast ? this.fast : this.sure
    if (!ch || ch.readyState !== 'open') return
    // A fast message that would only queue behind others is better dropped.
    if (fast && ch.bufferedAmount > 64000) return
    try {
      ch.send(JSON.stringify(m))
    } catch {
      // Closing: nothing to do.
    }
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.open = false
    try {
      this.pc.close()
    } catch {
      // Already gone.
    }
    this.onClose()
  }
}

/**
 * The same link carried by the room's message channel, for players the network keeps apart.
 * Nothing says when the other side has gone, so each says "still here" every two seconds
 * when it has nothing else to say, and a long silence closes the link.
 */
class RelayLink {
  readonly relay = true
  open = false
  closed = false
  onOpen: () => void = () => {}
  onClose: () => void = () => {}
  onMsg: (m: GameMsg) => void = () => {}
  readonly peer: string
  private signal: Signal
  private me: string
  private heard = 0
  private said = 0
  private timer = 0

  constructor(peer: string, signal: Signal, me: string) {
    this.peer = peer
    this.signal = signal
    this.me = me
  }

  start(): void {
    if (this.open || this.closed) return
    this.open = true
    this.heard = performance.now()
    this.timer = window.setInterval(() => {
      const now = performance.now()
      if (now - this.heard > RELAY_SILENCE_MS) this.close()
      else if (now - this.said > 1800) this.say({ from: this.me, to: this.peer, kind: 'ping' })
    }, 2000)
    this.onOpen()
  }

  private say(m: SignalMsg): void {
    this.said = performance.now()
    this.signal.send(m)
  }

  /** A data or ping message from the other side. */
  receive(m: SignalMsg): void {
    if (!this.open) return
    this.heard = performance.now()
    if (m.kind === 'data') this.onMsg(m.data as GameMsg)
  }

  send(m: GameMsg): void {
    if (this.open) this.say({ from: this.me, to: this.peer, kind: 'data', data: m })
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.open = false
    window.clearInterval(this.timer)
    this.onClose()
  }
}

type Wire = Link | RelayLink

interface Target {
  x: number
  y: number
  z: number
  yaw: number
  speed: number
  slip: number
  /** Its rise or fall, m/s, while its wheels are off the ground (0 on it: the ground's height comes with each report). */
  vy: number
  air: boolean
  /** Where on the course it was last looked up (a hint for the next look), -1 to search the whole of it. */
  idx: number
  fresh: boolean
}

const ground = newGroundSample()

/**
 * A kart's rise or fall as its report gives it, for carrying its height on between reports.
 * Only in the air: on the ground the number is the road's own slope under it, which can jump
 * for a tick at a kerb, and in a rescue's bubble it is left over from the fall.
 */
function airSpeed(flags: number, rescueT: number, vy: number | undefined): number {
  return flags & 1 || rescueT > 0 || !Number.isFinite(vy) ? 0 : (vy as number)
}

function packEntity(e: Entity): number[] {
  return [e.id, KINDS.indexOf(e.kind), r2(e.x), r2(e.y), r2(e.z), r2(e.vx), r2(e.vz), r3(e.yaw), e.owner, e.a, e.b, e.c]
}

export class NetSession {
  state: LobbyState
  private app: CartApp
  private provider: NetProvider
  private name: string
  private me = Math.random().toString(36).slice(2, 10)
  private signal: Signal | null = null
  private links = new Map<string, Wire>()
  private hostLink: Wire | null = null
  private listeners = new Set<() => void>()
  private helloTimer = 0
  private giveUp = 0
  private directTimer = 0
  private relayTimer = 0
  /** The host answered this guest's hello: the room exists, whatever happens to the link. */
  private offered = false
  /** False only in the checks: skip the direct link and go by the server at once. */
  private direct: boolean
  private stopRooms: (() => void) | null = null
  // The race in progress.
  private kartOf = new Map<string, number>()
  private targets = new Map<number, Target>()
  private latest: (GameMsg & { t: 's' }) | null = null
  private latestOf = new Map<string, GameMsg & { t: 'm' }>()
  private fxAcc: number[] = []
  private evIn: RaceEvent[] = []
  private fxIn: KartEffect[] = []
  private myKart = -1
  private sent = 0

  constructor(app: CartApp, provider: NetProvider, name: string, opts: { direct?: boolean } = {}) {
    this.app = app
    this.provider = provider
    this.direct = opts.direct !== false
    this.name = (name || 'PLAYER').toUpperCase().replace(/[^A-Z0-9 .'-]/g, '').slice(0, 10) || 'PLAYER'
    const tracks = Object.keys(TRACKS) as TrackId[]
    const arenas = Object.keys(ARENAS) as ArenaId[]
    this.state = { role: 'none', status: 'idle', code: '', players: [], settings: { mode: 'race', track: tracks[0], arena: arenas[0], speedClass: 1 }, error: '', rooms: [], relay: false }
    this.stopRooms = provider.watchRooms?.((rooms) => this.set({ rooms })) ?? null
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  getState = (): LobbyState => this.state

  private set(patch: Partial<LobbyState>): void {
    this.state = { ...this.state, ...patch }
    for (const fn of this.listeners) fn()
  }

  private fail(error: string): void {
    // A guest that gives up says so, so the host forgets the half-made link and a second try is answered.
    if (this.state.role === 'none' && this.state.status === 'working') this.signal?.send({ from: this.me, kind: 'bye' })
    this.teardown()
    this.set({ role: 'none', status: 'idle', code: '', players: [], error, relay: false })
  }

  /** How many ticks between sends: fewer messages when any of them go through the server. */
  private sendEvery(): number {
    if (this.state.role === 'guest') return this.hostLink?.relay ? SEND_EVERY_RELAY : SEND_EVERY
    for (const l of this.links.values()) if (l.relay) return SEND_EVERY_RELAY
    return SEND_EVERY
  }

  /** The host, to every guest: each direct link gets its own copy, the server's road one for all. */
  private toAll(msg: GameMsg, fast = false): void {
    let relayed = false
    for (const l of this.links.values()) {
      if (l.relay) relayed = relayed || l.open
      else l.send(msg, fast)
    }
    if (relayed) this.signal?.send({ from: this.me, kind: 'data', data: msg })
  }

  // ---------------------------------------------------------------- hosting

  async host(): Promise<void> {
    if (this.state.role !== 'none') return
    const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
    let code = ''
    for (let i = 0; i < 4; i++) code += letters[Math.floor(Math.random() * letters.length)]
    this.set({ status: 'working', error: '' })
    try {
      this.signal = await this.provider.signal(code)
    } catch {
      this.fail("COULDN'T OPEN A ROOM. CHECK THE CONNECTION.")
      return
    }
    this.signal.onMessage((m) => void this.hostSignal(m))
    this.set({ role: 'host', status: 'open', code, players: [{ id: this.me, name: this.name, char: this.app.ui.char, host: true, you: true }] })
    this.announce()
  }

  private async hostSignal(m: SignalMsg): Promise<void> {
    if (m.to && m.to !== this.me) return
    const has = this.links.get(m.from)
    const noRoom = () => {
      if (this.state.players.length < MAX_PLAYERS && this.state.status !== 'racing') return false
      this.signal?.send({ from: this.me, to: m.from, kind: 'full', data: this.state.status === 'racing' ? 'racing' : 'full' })
      return true
    }
    if (m.kind === 'hello') {
      if (has || noRoom()) return
      const link = new Link(m.from, this.signal!, this.me, true)
      this.links.set(m.from, link)
      link.onMsg = (g) => this.hostGame(m.from, g)
      // Only while it is still this guest's link: one replaced by the server's road closes quietly.
      link.onClose = () => {
        if (this.links.get(m.from) === link) this.guestGone(m.from)
      }
      // Never opened: forget it so the guest can try again.
      setTimeout(() => {
        if (!link.open) link.close()
      }, CONNECT_MS)
      await link.offer().catch(() => link.close())
    } else if (m.kind === 'relay') {
      // The guest's direct link never opened: carry it over this channel instead.
      if (!(has instanceof RelayLink)) {
        if (has?.open || (!has && noRoom())) return
        const link = new RelayLink(m.from, this.signal!, this.me)
        this.links.set(m.from, link)
        has?.close()
        link.onMsg = (g) => this.hostGame(m.from, g)
        link.onClose = () => {
          if (this.links.get(m.from) === link) this.guestGone(m.from)
        }
        link.start()
        this.set({ relay: true })
      }
      this.signal?.send({ from: this.me, to: m.from, kind: 'relayok' })
    } else if (m.kind === 'data' || m.kind === 'ping') {
      if (has instanceof RelayLink) has.receive(m)
    } else if (m.kind === 'answer') {
      if (has instanceof Link) await has.answered(m.data as RTCSessionDescriptionInit).catch(() => {})
    } else if (m.kind === 'ice') {
      if (has instanceof Link) await has.ice(m.data as RTCIceCandidateInit)
    } else if (m.kind === 'bye') {
      has?.close()
    }
  }

  private hostGame(from: string, g: GameMsg): void {
    if (g.t === 'join') {
      if (this.state.players.some((p) => p.id === from)) return
      const name = (g.name || 'PLAYER').toUpperCase().replace(/[^A-Z0-9 .'-]/g, '').slice(0, 10) || 'PLAYER'
      const char = CHAR_IDS.includes(g.char) ? g.char : 'maxx'
      this.set({ players: [...this.state.players, { id: from, name, char, host: false, you: false }] })
      this.tellLobby()
    } else if (g.t === 'char') {
      if (!CHAR_IDS.includes(g.c)) return
      this.set({ players: this.state.players.map((p) => (p.id === from ? { ...p, char: g.c } : p)) })
      this.tellLobby()
    } else if (g.t === 'm') {
      this.latestOf.set(from, g)
    }
  }

  private guestGone(id: string): void {
    this.links.delete(id)
    this.latestOf.delete(id)
    if (this.state.role !== 'host') return
    // Mid-race, a CPU driver takes the empty seat.
    const race = this.app.race
    const kart = this.kartOf.get(id)
    if (race && kart !== undefined && this.state.status === 'racing') {
      const k = race.karts[kart]
      k.control = 'cpu'
      k.ai = newAi(race.rng, 0.95)
      k.name = SHORT_NAME[k.char]
    }
    this.kartOf.delete(id)
    this.set({ players: this.state.players.filter((p) => p.id !== id), relay: [...this.links.values()].some((l) => l.relay) })
    this.tellLobby()
  }

  private tellLobby(): void {
    const msg: GameMsg = { t: 'lobby', players: this.state.players.map(({ id, name, char, host }) => ({ id, name, char, host })), settings: this.state.settings, racing: this.state.status === 'racing' }
    this.toAll(msg)
    this.announce()
  }

  private announce(): void {
    if (this.state.role !== 'host') return
    this.provider.announce?.({ code: this.state.code, host: this.name, players: this.state.players.length, racing: this.state.status === 'racing' })
  }

  setSettings(patch: Partial<LobbySettings>): void {
    if (this.state.role !== 'host') return
    this.set({ settings: { ...this.state.settings, ...patch } })
    this.tellLobby()
  }

  /** The host presses GO: build the grid and send everyone their seat. */
  start(): void {
    if (this.state.role !== 'host' || this.state.status !== 'open') return
    const s = this.state.settings
    const humans = this.state.players
    const taken = new Set(humans.map((p) => p.char))
    const spare = CHAR_IDS.filter((c) => !taken.has(c))
    const racers: RaceSetup['racers'] = humans.map((p) => ({ char: p.char, control: 'remote' as const, slot: -1, name: p.name }))
    while (racers.length < 6) {
      const char = spare.shift() ?? CHAR_IDS[racers.length % CHAR_IDS.length]
      racers.push({ char, control: 'cpu', slot: -1, name: SHORT_NAME[char] })
    }
    // People start at the back in a race, as in a Grand Prix's first heat.
    if (s.mode === 'race') racers.reverse()
    const setup: RaceSetup = { mode: s.mode, track: s.mode === 'race' ? s.track : undefined, arena: s.mode === 'battle' ? s.arena : undefined, speedClass: s.speedClass, laps: s.mode === 'race' ? 3 : 0, seed: (Date.now() & 0xffff) + 1, racers }
    this.kartOf.clear()
    humans.forEach((p) => {
      const idx = racers.findIndex((r) => r.name === p.name && r.char === p.char && r.control === 'remote' && ![...this.kartOf.values()].includes(racers.indexOf(r)))
      this.kartOf.set(p.id, idx)
    })
    for (const [id, link] of this.links) {
      const you = this.kartOf.get(id)
      if (you !== undefined) link.send({ t: 'start', setup, you })
    }
    this.set({ status: 'racing' })
    this.tellLobby()
    this.begin(setup, this.kartOf.get(this.me) ?? 0, true)
  }

  // ---------------------------------------------------------------- joining

  async join(codeRaw: string): Promise<void> {
    if (this.state.role !== 'none') return
    const code = codeRaw.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4)
    if (code.length !== 4) {
      this.set({ error: 'A ROOM CODE IS FOUR LETTERS.' })
      return
    }
    this.set({ status: 'working', error: '', code })
    try {
      this.signal = await this.provider.signal(code)
    } catch {
      this.fail("COULDN'T REACH THE ROOM. CHECK THE CONNECTION.")
      return
    }
    this.signal.onMessage((m) => void this.guestSignal(m))
    this.offered = false
    this.giveUp = window.setTimeout(() => {
      // An answer to the hello but none to the request for the server's road: a host whose page
      // is older than that road.
      if (!this.hostLink?.open) this.fail(this.offered ? "COULDN'T CONNECT. HAVE THE HOST REFRESH THE PAGE AND OPEN THE ROOM AGAIN." : 'NO ROOM WITH THAT CODE IS OPEN.')
    }, CONNECT_MS)
    if (!this.direct) {
      this.askRelay()
      return
    }
    const hello = () => this.signal?.send({ from: this.me, kind: 'hello', name: this.name })
    hello()
    this.helloTimer = window.setInterval(() => {
      if (!this.hostLink) hello()
    }, 1500)
    this.directTimer = window.setTimeout(() => this.askRelay(), DIRECT_MS)
  }

  /** The direct link has not opened: drop it and ask the host for the server's road until it answers. */
  private askRelay(): void {
    if (this.hostLink?.open || !this.signal) return
    window.clearInterval(this.helloTimer)
    const old = this.hostLink
    this.hostLink = null
    if (old) {
      // It must not open now, a moment before the host lets go of its end.
      old.onOpen = () => {}
      old.onClose = () => {}
      old.close()
    }
    const ask = () => this.signal?.send({ from: this.me, kind: 'relay', name: this.name })
    ask()
    this.relayTimer = window.setInterval(ask, 1500)
  }

  /** A link to the host, by either road, once it opens and for as long as it lasts. */
  private wireHost(link: Wire): void {
    this.hostLink = link
    link.onOpen = () => {
      window.clearInterval(this.helloTimer)
      window.clearInterval(this.relayTimer)
      window.clearTimeout(this.directTimer)
      window.clearTimeout(this.giveUp)
      this.set({ role: 'guest', status: 'open', relay: link.relay })
      link.send({ t: 'join', name: this.name, char: this.app.ui.char })
    }
    link.onMsg = (g) => this.guestGame(g)
    link.onClose = () => {
      if (this.state.role === 'guest' && this.hostLink === link) {
        const racing = this.app.net !== null
        this.fail('THE HOST LEFT THE ROOM.')
        if (racing) this.app.act({ t: 'quit' })
      }
    }
  }

  private async guestSignal(m: SignalMsg): Promise<void> {
    const link = this.hostLink
    // From the host to every guest on the server's road.
    if (!m.to && m.kind === 'data' && link instanceof RelayLink && m.from === link.peer) {
      link.receive(m)
      return
    }
    if (m.to !== this.me) return
    if (m.kind === 'offer' && !link && !this.relayTimer) {
      this.offered = true
      const made = new Link(m.from, this.signal!, this.me, false)
      this.wireHost(made)
      await made.accept(m.data as RTCSessionDescriptionInit).catch(() => made.close())
    } else if (m.kind === 'ice') {
      if (link instanceof Link) await link.ice(m.data as RTCIceCandidateInit)
    } else if (m.kind === 'relayok') {
      if (link) return
      const made = new RelayLink(m.from, this.signal!, this.me)
      this.wireHost(made)
      made.start()
    } else if (m.kind === 'data' || m.kind === 'ping') {
      if (link instanceof RelayLink && m.from === link.peer) link.receive(m)
    } else if (m.kind === 'full') {
      this.fail(m.data === 'racing' ? 'THAT ROOM IS MID-RACE. TRY AGAIN IN A MINUTE.' : 'THAT ROOM IS FULL.')
    }
  }

  private guestGame(g: GameMsg): void {
    if (g.t === 'lobby') {
      const back = this.state.status === 'racing' && !g.racing
      this.set({ players: g.players.map((p) => ({ ...p, you: p.id === this.me })), settings: g.settings, status: g.racing ? 'racing' : 'open' })
      void back
      // Somebody left mid-race and a CPU driver has their kart: it goes by the racer's own name
      // again here too, as it does on the host (the name is what marks a kart as a person's).
      const race = this.app.net ? this.app.race : null
      if (race && g.racing) {
        for (const k of race.karts) {
          if (k.id !== this.myKart && k.name !== SHORT_NAME[k.char] && !g.players.some((p) => p.name === k.name && p.char === k.char)) k.name = SHORT_NAME[k.char]
        }
      }
    } else if (g.t === 'start') {
      // Everything but this player's own kart is driven somewhere else.
      const setup: RaceSetup = { ...g.setup, racers: g.setup.racers.map((r, i) => ({ ...r, control: i === g.you ? ('human' as const) : ('remote' as const), slot: i === g.you ? 0 : -1 })) }
      this.set({ status: 'racing' })
      this.begin(setup, g.you, false)
    } else if (g.t === 's') {
      this.latest = g
    } else if (g.t === 'ev') {
      this.evIn.push(...g.ev)
    } else if (g.t === 'fx') {
      this.fxIn.push(g.e)
    } else if (g.t === 'end') {
      if (this.app.net) this.app.act({ t: 'quit' })
    }
  }

  setChar(c: CharId): void {
    this.set({ players: this.state.players.map((p) => (p.you ? { ...p, char: c } : p)) })
    if (this.state.role === 'host') this.tellLobby()
    else this.hostLink?.send({ t: 'char', c })
  }

  // ---------------------------------------------------------------- the race

  private begin(setup: RaceSetup, me: number, authority: boolean): void {
    const local: RaceSetup = authority ? { ...setup, racers: setup.racers.map((r, i) => (i === me ? { ...r, control: 'human' as const, slot: 0 } : r)) } : setup
    this.myKart = me
    this.targets.clear()
    this.latest = null
    this.latestOf.clear()
    this.evIn = []
    this.fxIn = []
    this.fxAcc = setup.racers.map(() => 0)
    this.sent = 0
    this.app.set({ mode: 'net', arena: setup.arena ?? null, gp: null, speedClass: setup.speedClass, char: setup.racers[me].char })
    this.app.startRace(local, me, authority)
    const hook: NetHook = {
      before: (race) => (authority ? this.hostBefore(race) : this.guestBefore(race)),
      after: (race) => (authority ? this.hostAfter(race) : this.guestAfter(race)),
      end: () => this.leaveRace(),
    }
    this.app.net = hook
  }

  /** Slide a kart driven elsewhere toward where it was last said to be, carried on by its own speed. */
  private glide(k: Kart, t: Target): void {
    const fx = Math.sin(t.yaw)
    const fz = Math.cos(t.yaw)
    t.x += (fx * t.speed + fz * t.slip) * DT
    t.z += (fz * t.speed - fx * t.slip) * DT
    // In the air it goes on rising and falling between reports as a kart does (a ramp's flight
    // is three metres up and back in a second: held at its last reported height it is drawn
    // low on the way up and comes down in steps).
    if (t.air) {
      t.vy -= TUNING.jumpGravity * DT
      t.y += t.vy * DT
      // On the way down the word that it has landed is up to three ticks behind, and for those
      // it would be drawn sinking into the road: it stops at the road this machine has under it.
      // (Only within a wheel's height of the ground there, the rough beside the road included:
      // never a kart in a gap, off a cliff or under a bridge.)
      const course = this.app.course
      if (t.vy < 0 && course) {
        course.sample(t.x, t.z, t.idx, ground)
        t.idx = ground.idx
        if (!ground.hole && t.y < ground.y && t.y > ground.y - 1.5) {
          t.y = ground.y
          t.vy = 0
        }
      }
    }
    const far = Math.abs(t.x - k.x) + Math.abs(t.z - k.z) > 14
    const a = far ? 1 : 0.3
    k.x += (t.x - k.x) * a
    k.z += (t.z - k.z) * a
    // The drawn kart moves at that speed too, and only the difference is eased away.
    if (t.air && !far) k.y += t.vy * DT
    k.y += (t.y - k.y) * (far ? 1 : 0.4)
    k.vy = t.vy
    k.yaw += angleDiff(k.yaw, t.yaw) * (far ? 1 : 0.35)
    k.speed = t.speed
    k.slip = t.slip
  }

  private hostBefore(race: Race): void {
    for (const [id, kart] of this.kartOf) {
      if (id === this.me) continue
      const k = race.karts[kart]
      if (!k || k.control !== 'remote') continue
      const m = this.latestOf.get(id)
      let t = this.targets.get(kart)
      if (m) {
        this.latestOf.delete(id)
        const a = m.k
        if (!t) {
          t = { x: a[0], y: a[1], z: a[2], yaw: a[3], speed: a[4], slip: a[5], vy: 0, air: false, idx: -1, fresh: true }
          this.targets.set(kart, t)
        }
        t.x = a[0]
        t.y = a[1]
        t.z = a[2]
        t.yaw = a[3]
        t.speed = a[4]
        t.slip = a[5]
        t.vy = airSpeed(a[7], a[11], a[12])
        if (a[7] & 1) t.idx = -1
        t.air = !(a[7] & 1) && a[11] === 0
        k.steer = a[6]
        k.grounded = !!(a[7] & 1)
        k.drift = a[7] & 2 ? 1 : a[7] & 4 ? -1 : 0
        k.driftLevel = a[8]
        k.boostT = a[9]
        k.spinT = a[10]
        k.rescueT = a[11]
        k.fx |= a[13] & ~HOST_FX
        k.input.item = !!(m.i & 1)
        k.input.back = !!(m.i & 2)
      }
      if (t) this.glide(k, t)
    }
  }

  private hostAfter(race: Race): void {
    for (const k of race.karts) this.fxAcc[k.id] |= k.fx
    if (race.events.length) {
      this.toAll({ t: 'ev', ev: race.events.slice() })
    }
    for (const o of race.outbox) {
      for (const [id, kart] of this.kartOf) if (kart === o.kart) this.links.get(id)?.send({ t: 'fx', e: o.e })
    }
    if (++this.sent % this.sendEvery() !== 0) return
    const k = race.karts.map((c) => {
      const flags = (c.grounded ? 1 : 0) | (c.drift > 0 ? 2 : 0) | (c.drift < 0 ? 4 : 0) | (c.shield ? 8 : 0) | (c.trailing ? 16 : 0) | (c.finished ? 32 : 0) | (c.out ? 64 : 0) | (c.wrongT > 50 ? 128 : 0)
      const row = [r2(c.x), r2(c.y), r2(c.z), r3(c.yaw), r2(c.speed), r2(c.slip), r2(c.steer), flags, c.driftLevel, c.boostT, c.spinT, c.rescueT, c.safeT, c.waxT, c.mudT, c.item ? ITEM_IDS.indexOf(c.item) : -1, c.itemN, c.rouletteT, c.orbit, c.lap, c.rank, r2(c.progress), c.finishTick, c.balloons, c.hits, this.fxAcc[c.id], r2(c.vy), c.rouletteItem ? ITEM_IDS.indexOf(c.rouletteItem) : -1]
      this.fxAcc[c.id] = 0
      return row
    })
    const msg: GameMsg = { t: 's', ph: PHASES.indexOf(race.phase), pt: race.phaseT, rt: race.raceTick, k, e: race.entities.map(packEntity) }
    this.toAll(msg, true)
    if (race.over) this.raceDone()
  }

  private guestBefore(race: Race): void {
    const s = this.latest
    if (s) {
      this.latest = null
      const phase = PHASES[s.ph]
      if (phase !== race.phase) {
        // The host has moved on: follow. (stepRace's own clock would get there a tick or two later.)
        race.phase = phase
        race.phaseT = s.pt
      } else if (Math.abs(race.phaseT - s.pt) > 6) race.phaseT = s.pt
      if (Math.abs(race.raceTick - s.rt) > 6) race.raceTick = s.rt
      for (let i = 0; i < s.k.length && i < race.karts.length; i++) {
        const a = s.k[i]
        const k = race.karts[i]
        // What the host owns, for every kart: its state in the race and its item.
        k.shield = !!(a[7] & 8)
        k.trailing = !!(a[7] & 16)
        k.finished = !!(a[7] & 32)
        k.out = !!(a[7] & 64)
        k.safeT = a[12]
        k.waxT = a[13]
        k.mudT = a[14]
        k.item = a[15] >= 0 ? ITEM_IDS[a[15]] : null
        k.itemN = a[16]
        k.rouletteT = a[17]
        // What the roulette will give, so this machine's reel can slow onto it as the host's does.
        k.rouletteItem = a[17] > 0 && a[27] >= 0 ? (ITEM_IDS[a[27]] ?? null) : null
        k.orbit = a[18]
        k.lap = a[19]
        k.rank = a[20]
        k.progress = a[21]
        k.finishTick = a[22]
        k.balloons = a[23]
        k.hits = a[24]
        if (i === this.myKart) {
          k.wrongT = a[7] & 128 ? 60 : 0
          k.fx |= a[25] & HOST_FX
          continue
        }
        k.fx |= a[25]
        let t = this.targets.get(i)
        if (!t) {
          t = { x: a[0], y: a[1], z: a[2], yaw: a[3], speed: a[4], slip: a[5], vy: 0, air: false, idx: -1, fresh: true }
          this.targets.set(i, t)
          k.x = a[0]
          k.y = a[1]
          k.z = a[2]
          k.yaw = a[3]
        }
        t.x = a[0]
        t.y = a[1]
        t.z = a[2]
        t.yaw = a[3]
        t.speed = a[4]
        t.slip = a[5]
        t.vy = airSpeed(a[7], a[11], a[26])
        if (a[7] & 1) t.idx = -1
        t.air = !(a[7] & 1) && a[11] === 0
        k.steer = a[6]
        k.grounded = !!(a[7] & 1)
        k.drift = a[7] & 2 ? 1 : a[7] & 4 ? -1 : 0
        k.driftLevel = a[8]
        k.boostT = a[9]
        k.spinT = a[10]
        k.rescueT = a[11]
      }
      // The things on the course, as the host has them.
      const byId = new Map<number, Entity>()
      for (const e of race.entities) byId.set(e.id, e)
      const next: Entity[] = []
      for (const a of s.e) {
        let e = byId.get(a[0])
        if (!e) e = { id: a[0], kind: KINDS[a[1]], x: a[2], y: a[3], z: a[4], vx: 0, vz: 0, yaw: 0, owner: -1, age: 0, life: 0, a: 0, b: 0, c: 0, idx: -1, dead: false }
        e.x = a[2]
        e.y = a[3]
        e.z = a[4]
        e.vx = a[5]
        e.vz = a[6]
        e.yaw = a[7]
        e.owner = a[8]
        e.a = a[9]
        e.b = a[10]
        e.c = a[11]
        next.push(e)
      }
      race.entities.length = 0
      race.entities.push(...next)
    } else {
      // Between the host's reports, shots keep flying.
      for (const e of race.entities) {
        if (e.kind !== 'suds' && e.kind !== 'seeker') continue
        e.x += e.vx * DT
        e.z += e.vz * DT
      }
      // And every roulette keeps counting down, so a reel turns evenly and its ticks come one
      // at a time. Never to nothing: only the host says it has stopped, and on what.
      for (const k of race.karts) if (k.rouletteT > 1) k.rouletteT--
    }
    for (const [i, t] of this.targets) this.glide(race.karts[i], t)
    const me = race.karts[this.myKart]
    for (const e of this.fxIn) applyEffect(race, me, e)
    this.fxIn.length = 0
  }

  private guestAfter(race: Race): void {
    if (this.evIn.length) {
      for (const e of this.evIn) {
        race.events.push(e)
        if (e.t === 'over') race.over = true
      }
      this.evIn.length = 0
      if (race.over) this.raceDone()
    }
    if (++this.sent % this.sendEvery() !== 0) return
    const c = race.karts[this.myKart]
    const flags = (c.grounded ? 1 : 0) | (c.drift > 0 ? 2 : 0) | (c.drift < 0 ? 4 : 0)
    this.fxAcc[c.id] |= c.fx
    this.hostLink?.send({ t: 'm', k: [r2(c.x), r2(c.y), r2(c.z), r3(c.yaw), r2(c.speed), r2(c.slip), r2(c.steer), flags, c.driftLevel, c.boostT, c.spinT, c.rescueT, r2(c.vy), this.fxAcc[c.id]], i: (c.input.item ? 1 : 0) | (c.input.back ? 2 : 0) }, true)
    this.fxAcc[c.id] = 0
  }

  /** The race is over: the room opens again for the next one. */
  private raceDone(): void {
    if (this.state.status !== 'racing') return
    this.set({ status: 'open' })
    if (this.state.role === 'host') this.tellLobby()
  }

  /** The player quit to the title mid-race (or the app is closing). */
  private leaveRace(): void {
    this.app.net = null
    if (this.state.role !== 'none') this.leave()
  }

  // ---------------------------------------------------------------- leaving

  leave(): void {
    if (this.state.role === 'host') {
      this.toAll({ t: 'end' })
      this.provider.announce?.(null)
    } else if (this.state.role === 'guest') {
      this.signal?.send({ from: this.me, kind: 'bye' })
    }
    this.teardown()
    this.set({ role: 'none', status: 'idle', code: '', players: [], error: '', relay: false })
  }

  private teardown(): void {
    window.clearInterval(this.helloTimer)
    window.clearInterval(this.relayTimer)
    this.relayTimer = 0
    window.clearTimeout(this.directTimer)
    window.clearTimeout(this.giveUp)
    const role = this.state.role
    // Mark the room closed first, so closing the links is not read as the other side leaving.
    this.state = { ...this.state, role: 'none' }
    for (const l of this.links.values()) l.close()
    this.links.clear()
    this.hostLink?.close()
    this.hostLink = null
    this.signal?.close()
    this.signal = null
    this.kartOf.clear()
    this.targets.clear()
    void role
  }

  destroy(): void {
    this.leave()
    this.stopRooms?.()
    this.listeners.clear()
  }
}
