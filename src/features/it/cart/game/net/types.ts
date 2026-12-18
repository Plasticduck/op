// How two browsers find each other for PLAY TOGETHER. The game talks player to player over
// WebRTC with no relay servers, so it connects when both are on the same network (the same
// Wi-Fi) and not otherwise. All it needs from outside is a way to pass a few short messages
// while the link is set up: that is a Signal. The page gives one over Supabase Realtime; the
// dev page gives one between tabs.

export interface SignalMsg {
  /** Who sent it (a random id made per session). */
  from: string
  /** Who it is for; missing means everyone in the room. */
  to?: string
  kind: 'hello' | 'offer' | 'answer' | 'ice' | 'bye' | 'full'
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
