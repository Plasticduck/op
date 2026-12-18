// Loads the game's TypeScript in Node through Vite's own transform, so the tests run the very
// modules the browser does. `load('sim/race.ts')` is relative to the game folder.
import { createServer } from 'vite'
import { REPO } from '../paths.mjs'

export async function openGame() {
  const server = await createServer({
    root: REPO,
    configFile: false,
    logLevel: 'error',
    clearScreen: false,
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  })
  const load = (p) => server.ssrLoadModule(p.startsWith('/') ? p : `/src/features/it/cart/game/${p}`)
  return { load, close: () => server.close() }
}

export function args(argv = process.argv.slice(2)) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) continue
    const next = argv[i + 1]
    if (next === undefined || next.startsWith('--')) out[a.slice(2)] = true
    else {
      out[a.slice(2)] = next
      i++
    }
  }
  return out
}

/**
 * Cut a page off from the dev server's update socket, so it keeps the code it loaded with:
 * somebody saving a source file mid-run does not reload the game under a script.
 */
export async function noHmr(page) {
  await page.evaluateOnNewDocument(() => {
    const Real = window.WebSocket
    // A socket that never opens: the dev server's client waits on it for ever and does nothing.
    const Quiet = function (url, protocols) {
      const kind = Array.isArray(protocols) ? protocols[0] : protocols
      if (kind !== 'vite-hmr' && kind !== 'vite-ping') return new Real(url, protocols)
      return Object.assign(new EventTarget(), { url: String(url), readyState: 0, send() {}, close() {} })
    }
    Quiet.prototype = Real.prototype
    Object.assign(Quiet, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 })
    window.WebSocket = Quiet
  })
}
