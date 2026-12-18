// Dev only: PLAY TOGETHER between tabs of one browser, with a BroadcastChannel standing in
// for the company's message channel.
import type { NetProvider, Signal, SignalMsg } from '../net/types'

/**
 * The page's own provider (Supabase Realtime), for the checks: loaded only when asked for, as
 * it needs the project's address and key in the environment, which a plain dev page has not.
 */
export function realNet(account: string): NetProvider {
  let made: Promise<NetProvider> | null = null
  const get = () => (made ??= import('@/lib/queries/cartNet').then((m) => m.createCartNet(account)))
  return { signal: async (room) => (await get()).signal(room) }
}

export function tabNet(): NetProvider {
  return {
    signal: async (room) => {
      const ch = new BroadcastChannel(`mightycart.dev.room.${room}`)
      let listener: ((m: SignalMsg) => void) | null = null
      ch.onmessage = (e) => listener?.(e.data as SignalMsg)
      const s: Signal = {
        send: (m) => ch.postMessage(m),
        onMessage: (fn) => {
          listener = fn
        },
        close: () => ch.close(),
      }
      return s
    },
  }
}
