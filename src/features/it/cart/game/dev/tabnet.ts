// Dev only: PLAY TOGETHER between tabs of one browser, with a BroadcastChannel standing in
// for the company's message channel.
import type { NetProvider, Signal, SignalMsg } from '../net/types'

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
