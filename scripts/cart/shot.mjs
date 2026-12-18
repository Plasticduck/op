// Screenshots Mighty Kart's dev page (dev/cart.html) in headless Chrome. Run it through the
// dev server:
//   node scripts/cart/serve.mjs --port 5330 -- node scripts/cart/shot.mjs --port 5330 --out x.png --q "view=1&track=lubbock"
//
//   --q "<query>"     the dev page's query string
//   --w --h --dpr     window size (default 1280 x 720 at 1)
//   --touch           a phone: touch screen, coarse pointer
//   --wait <ms>       settle time before the picture (default 500)
//   --eval "<js>"     run in the page first; its value is printed
//   --script f.mjs    default async ({ page, shot, settle }) => {} for several pictures
//   --ready <expr>    what to wait for (default: the viewer or the game says ready, or the
//                     title screen is up when the query has quiet=1 and no go=)
// Exit 1 if the page threw or never became ready.
import path from 'node:path'
import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import puppeteer from 'puppeteer-core'
import { args, noHmr } from './lib/load.mjs'
import { CHROME } from './paths.mjs'

const a = args()
const chrome = CHROME.find((p) => existsSync(p))
if (!chrome) {
  console.error('Chrome not found. Set CHROME_PATH.')
  process.exit(1)
}
const port = Number(a.port ?? 5330)
const url = `http://localhost:${port}/dev/cart.html${a.q ? `?${a.q}` : ''}`
const out = path.resolve(String(a.out ?? 'cart.png'))
const width = Number(a.w ?? 1280)
const height = Number(a.h ?? 720)

const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--hide-scrollbars', '--autoplay-policy=no-user-gesture-required', `--window-size=${width},${height}`],
})
let failed = false
try {
  const page = await browser.newPage()
  await noHmr(page)
  await page.setViewport({ width, height, deviceScaleFactor: Number(a.dpr ?? 1), hasTouch: !!a.touch, isMobile: !!a.touch })
  page.on('console', (m) => {
    const t = m.type()
    if (t === 'error' || t === 'warn' || a.verbose) console.log(`[page ${t}] ${m.text()}`)
  })
  page.on('pageerror', (e) => {
    failed = true
    console.log(`[page threw] ${e.message}`)
  })
  page.on('requestfailed', (r) => console.log(`[request failed] ${r.url()} ${r.failure()?.errorText ?? ''}`))
  await page.goto(url, { waitUntil: 'load', timeout: 90000 })
  // The game counts as ready once a race is drawing. With quiet=1 and no go= it stays on the
  // title screen, whose own race it does not start: the title itself is then what to wait for.
  const ready =
    a.ready ??
    "(window.__cartView && window.__cartView.ready) || (window.__cart && (window.__cart.ready || (new URLSearchParams(location.search).get('quiet') === '1' && !new URLSearchParams(location.search).get('go') && window.__cart.ui.screen === 'title')))"
  await page.waitForFunction(String(ready), { timeout: Number(a.timeout ?? 90000) }).catch(() => {
    failed = true
    console.log('[shot] the page never became ready')
  })
  const settle = (ms) => new Promise((r) => setTimeout(r, ms))
  const shot = async (file) => {
    const p = path.resolve(path.dirname(out), file)
    await page.screenshot({ path: p })
    console.log(`[shot] ${p}`)
    return p
  }
  if (a.eval) console.log('[eval]', JSON.stringify(await page.evaluate(String(a.eval))))
  await settle(Number(a.wait ?? 500))
  if (a.script) {
    const mod = await import(pathToFileURL(path.resolve(String(a.script))).href)
    await mod.default({ page, shot, settle, outDir: path.dirname(out) })
  }
  await page.screenshot({ path: out })
  console.log(`[shot] ${out}`)
} catch (err) {
  failed = true
  console.log(`[shot] ${err && err.message ? err.message : err}`)
} finally {
  await browser.close()
}
process.exit(failed ? 1 : 0)
