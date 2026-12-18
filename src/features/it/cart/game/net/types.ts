// How two browsers find each other for PLAY TOGETHER. The game first tries to talk player to
// player over WebRTC, which only connects when the network lets two of its devices reach each
// other. All that needs from outside is a way to pass a few short messages while the link is
// set up: that is a Signal. Where the direct link cannot be made (an office network that keeps
// its devices apart, two different sites) the game's own messages travel over the Signal
// instead. The page gives one over Supabase Realtime; the dev page gives one between tabs.

export interface SignalMsg {
  /** Who sent it (a random id made per session). */
  from: string
  /** Who it is for; missing means everyone in the room. */
  to?: string
  /**
   * hello, offer, answer, ice: setting up the direct link. relay / relayok: a guest asks to be
   * carried over this channel instead, and the host agrees. data: a game message on that road
   * (with no `to`, from the host to every guest on it). ping: still here.
   */
  kind: 'hello' | 'offer' | 'answer' | 'ice' | 'bye' | 'full' | 'relay' | 'relayok' | 'data' | 'ping'
  data?: unknown
  name?: string
}

export interface Signal {
  send(msg: SignalMsg): void
  /** One listener; set before sending anything. */
  onMessage(fn: (msg: SignalMsg) => void): void
  close(): void
}

/** A room someone has open, for the list on the lobby screen. */
export interface RoomInfo {
  code: string
  host: string
  players: number
  racing: boolean
}

export interface NetProvider {
  /** Join the message channel of a room. */
  signal(room: string): Promise<Signal>
  /** Watch the rooms open in this company. Returns how to stop. */
  watchRooms?(onChange: (rooms: RoomInfo[]) => void): () => void
  /** A host says its room is open (or, with null, closed). */
  announce?(room: RoomInfo | null): void
}
