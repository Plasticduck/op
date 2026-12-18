import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
// Types only, so no page that imports this pulls in the game.
import type { NetProvider, RoomInfo, Signal, SignalMsg } from '@/features/it/cart/game/net/types'

// Mighty Kart, PLAY TOGETHER: how two players' browsers find each other. The race itself runs
// player to player (WebRTC, same Wi-Fi only; see game/net/session.ts). All that passes through
// Supabase Realtime is the handful of short messages that set the link up, on a channel named
// for the account and the room's code, and a presence list of the rooms open in the company.
// Nothing is stored.

function subscribed(ch: RealtimeChannel): Promise<void> {
  return new Promise((resolve, reject) => {
    ch.subscribe((status) => {
      if (status === 'SUBSCRIBED') resolve()
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') reject(new Error(status))
    })
  })
}

export function createCartNet(accountId: string): NetProvider {
  let lobby: RealtimeChannel | null = null
  let lobbyReady: Promise<void> | null = null
  const watchers = new Set<(rooms: RoomInfo[]) => void>()
  let mine: RoomInfo | null = null

  const rooms = (): RoomInfo[] => {
    if (!lobby) return []
    const state = lobby.presenceState() as Record<string, (Partial<RoomInfo> & { presence_ref?: string })[]>
    const out: RoomInfo[] = []
    for (const key in state) {
      for (const p of state[key]) {
        if (typeof p.code === 'string' && /^[A-Z]{4}$/.test(p.code) && p.code !== mine?.code) out.push({ code: p.code, host: String(p.host ?? 'SOMEONE').slice(0, 10), players: Number(p.players) || 1, racing: !!p.racing })
      }
    }
    return out
  }
  const tell = () => {
    const list = rooms()
    for (const w of watchers) w(list)
  }
  const openLobby = (): Promise<void> => {
    if (!lobby) {
      lobby = supabase.channel(`cart-lobby:${accountId}`)
      lobby.on('presence', { event: 'sync' }, tell)
      lobbyReady = subscribed(lobby).catch(() => {
        // No room list: joining by code still works.
      })
    }
    return lobbyReady!
  }
  const closeLobby = () => {
    if (lobby && !watchers.size && !mine) {
      void supabase.removeChannel(lobby)
      lobby = null
      lobbyReady = null
    }
  }

  return {
    async signal(room): Promise<Signal> {
      const ch = supabase.channel(`cart-room:${accountId}:${room}`, { config: { broadcast: { self: false, ack: false } } })
      let listener: ((m: SignalMsg) => void) | null = null
      ch.on('broadcast', { event: 'sig' }, ({ payload }) => listener?.(payload as SignalMsg))
      await subscribed(ch)
      return {
        send: (m) => void ch.send({ type: 'broadcast', event: 'sig', payload: m }),
        onMessage: (fn) => {
          listener = fn
        },
        close: () => void supabase.removeChannel(ch),
      }
    },
    watchRooms(onChange) {
      watchers.add(onChange)
      void openLobby().then(tell)
      return () => {
        watchers.delete(onChange)
        closeLobby()
      }
    },
    announce(room) {
      mine = room
      void openLobby().then(() => {
        if (!lobby) return
        if (room) void lobby.track(room)
        else {
          void lobby.untrack()
          closeLobby()
        }
      })
    },
  }
}
