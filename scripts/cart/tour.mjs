// Pictures of a whole track in one go: a view from above, then the driver's view at points
// round the lap. For judging how a track looks, and for a before and after.
//
//   node scripts/cart/serve.mjs --port 5340 -- node scripts/cart/tour.mjs <track> --port 5340 --out <dir>
//     [--n 10]            driver's-view pictures, evenly round the lap (default 10)
//     [--at 0.1,0.42]     or at these fractions of the lap
//     [--look 0.3:12:6]   extra pictures from beside the road: fraction:metres-left:metres-up
//     [--ramps 0.3:1:0]   try jumps on it: at:power:gap, comma separated (the track's file is not touched);
//                         at:power:gap:lat0:lat1 for a narrow one, as track.mjs --ramps takes it
//     [--props town.gas_station:0.3:12]   try scenery on it: kind:at:off[:scale[:count[:step]]], comma separated
//     [--intro 0.1,0.4,0.8]   extra pictures from the introduction's camera at these moments (0..1)
//     [--arena]           <track> is a battle arena: a view from above and two from a kart
//     [--w 960 --h 540] [--kart 0] [--class 1]
//
// Writes <dir>/<track>-bird.png, <track>-00.png ... and prints draw calls and triangles for each.
// Exit 1 if the page threw or warned about a prop it does not know.
import path from 'node:path'
import { existsSync, mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
import { args, noHmr } from './lib/load.mjs'
import { CHROME } from './paths.mjs'

const a = args()
const track = process.argv[2]
if (!track || track.startsWith('--')) {
  console.error('usage: node scripts/cart/tour.mjs <track|arena> --port <p> --out <dir> [--n 10] [--arena]')
  process.exit(2)
}
const port = Number(a.port ?? 5340)
const out = path.resolve(String(a.out ?? '.'))
mkdirSync(out, { recursive: true })
const width = Number(a.w ?? 960)
const height = Number(a.h ?? 540)
const chrome = CHROME.find((p) => existsSync(p))
const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: true,
  protocolTimeout: 240000,
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--hide-scrollbars', '--autoplay-policy=no-user-gesture-required', `--window-size=${width},${height}`],
})
let failed = false
try {
  const page = await browser.newPage()
  await noHmr(page)
  await page.setViewport({ width, height })
  page.on('console', (m) => {
    const t = m.type()
    if (t === 'error' || t === 'warn') {
      console.log(`[page ${t}] ${m.text()}`)
      if (/no prop called/.test(m.text())) failed = true
    }
  })
  page.on('pageerror', (e) => {
    failed = true
    console.log(`[page threw] ${e.message}`)
  })
  const what = a.arena ? `arena=${track}` : `track=${track}`
  await page.goto(`http://localhost:${port}/dev/cart.html?view=1&${what}&manual=1&skip=${a.arena ? 600 : 470}&kart=${a.kart ?? 0}&class=${a.class ?? 1}${a.ramps ? `&ramps=${a.ramps}` : ''}${a.props ? `&props=${encodeURIComponent(String(a.props))}` : ''}`, { waitUntil: 'load', timeout: 120000 })
  await page.waitForFunction('window.__cartView && window.__cartView.ready', { timeout: 120000 })
  const shot = async (name) => {
    const file = path.join(out, `${track}-${name}.png`)
    await page.screenshot({ path: file })
    const s = await page.evaluate(() => window.__cartView.stats())
    console.log(`${file}   ${s.calls} draw calls, ${s.triangles} triangles`)
  }
  await page.evaluate(() => window.__cartView.camera('bird'))
  await shot('bird')
  await page.evaluate(() => window.__cartView.camera('chase'))
  if (a.arena) {
    await page.evaluate(() => window.__cartView.step(200))
    await shot('00')
    await page.evaluate(() => window.__cartView.step(500))
    await shot('01')
  } else {
    const n = Number(a.n ?? 10)
    const list = a.at ? String(a.at).split(',').map(Number) : Array.from({ length: n }, (_, i) => (i + 0.35) / n)
    for (let i = 0; i < list.length; i++) {
      await page.evaluate((f) => window.__cartView.goto(f), list[i])
      await shot(`${String(i).padStart(2, '0')}-at${Math.round(list[i] * 1000)}`)
    }
    const looks = a.look ? String(a.look).split(',') : []
    for (let i = 0; i < looks.length; i++) {
      const [f, side, up] = looks[i].split(':').map(Number)
      await page.evaluate((f, side, up) => window.__cartView.look(f, { side, up }), f, side || 0, up || 3)
      await shot(`look${i}`)
    }
    const intros = a.intro ? String(a.intro).split(',').map(Number) : []
    for (let i = 0; i < intros.length; i++) {
      await page.evaluate((t) => window.__cartView.intro(t), intros[i])
      await shot(`intro${Math.round(intros[i] * 100)}`)
    }
  }
} catch (err) {
  failed = true
  console.log(`[tour] ${err && err.message ? err.message : err}`)
} finally {
  await browser.close()
}
process.exit(failed ? 1 : 0)
