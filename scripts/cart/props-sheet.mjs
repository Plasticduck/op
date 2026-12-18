// Photographs the prop sheet (dev/cart.html?view=props): every prop in a cell of its own with
// its name, its size and its cost. For judging the scenery library, and for PROPS.md's numbers.
//
//   node scripts/cart/serve.mjs --port 5344 -- node scripts/cart/props-sheet.mjs --port 5344 --out <dir>
//     [--set all|base|town|side|<file>]   which props (default all)
//     [--only town.diner,windmill]        just these     [--match water]  every name containing this
//     [--theme plains]                    the light: oilpatch, cavern and lot are dusk (windows lit)
//     [--pages 0,3]                       only these pages (default every page)
//     [--cols 4 --rows 3] [--w 1600 --h 1080]
//     [--az 28 --el 14]                   camera: degrees round from the front, and up
//     [--text WORDS] [--seed 3] [--scale 1] [--side -1] [--off 6] [--road]
//     [--noroad]                          tell the props there is no road, as in a battle arena
//     [--slope 0.12]                      tilt the ground under each prop (rise per metre toward +x)
//     [--advance 2]                       run the moving props this many seconds first
//     [--name shots]                      file name stem (default props-<set>-<theme>)
//     [--table props.json]                measure every prop and write the table; no pictures
//     [--street]                          not the sheet: the props standing down both sides of a road in
//                                         one sink, as on a track, photographed from a kart every
//                                         [--stride 40] m ([--from 0 --to 400], [--gap 5] between props,
//                                         [--eye 2.6] [--lane 0], [--repeat 5] to stand each prop five times
//                                         in a row). Prints each frame's draw calls and triangles.
//
// Prints a line a prop. Exit 1 if the page threw, or any prop warned or failed to build.
import path from 'node:path'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
import { args, noHmr } from './lib/load.mjs'
import { CHROME } from './paths.mjs'

const a = args()
const port = Number(a.port ?? 5344)
const out = path.resolve(String(a.out ?? '.'))
mkdirSync(out, { recursive: true })
const width = Number(a.w ?? 1600)
const height = Number(a.h ?? 1080)
const chrome = CHROME.find((p) => existsSync(p))
if (!chrome) {
  console.error('Chrome not found. Set CHROME_PATH.')
  process.exit(1)
}
const set = String(a.set ?? 'all')
const theme = String(a.theme ?? 'plains')
const stem = String(a.name ?? `props-${a.only ? 'only' : a.match ? a.match : set}-${theme}`)

const query = (page) => {
  const q = new URLSearchParams({ view: 'props', set, theme, manual: '1' })
  for (const k of ['only', 'match', 'cols', 'rows', 'az', 'el', 'text', 'seed', 'scale', 'side', 'off', 'halfw', 'slope']) if (a[k] !== undefined && a[k] !== true) q.set(k, String(a[k]))
  if (a.road) q.set('road', '1')
  if (a.noroad) q.set('noroad', '1')
  if (a.street) {
    q.set('street', '1')
    for (const k of ['gap', 'eye', 'lane', 'repeat']) if (a[k] !== undefined && a[k] !== true) q.set(k, String(a[k]))
  }
  if (a.table) q.set('table', '1')
  else q.set('page', String(page))
  return q.toString()
}

const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: true,
  protocolTimeout: 240000,
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--hide-scrollbars', `--window-size=${width},${height}`],
})
let failed = false
const line = (r) => {
  const w = Math.round((r.max[0] - r.min[0]) * 10) / 10
  const d = Math.round((r.max[2] - r.min[2]) * 10) / 10
  if (r.warn) failed = true
  return `${r.name.padEnd(30)} ${String(r.tris).padStart(6)} tris  +${r.calls} draw  ${String(w).padStart(6)} x ${String(d).padStart(5)} x ${String(r.max[1]).padStart(5)} m  front ${r.max[2]}${r.wave ? '  sways' : ''}${r.animated ? '  moves' : ''}${r.warn ? `  !! ${r.warn}` : ''}`
}
try {
  const page = await browser.newPage()
  await noHmr(page)
  await page.setViewport({ width, height })
  page.on('console', (m) => {
    const t = m.type()
    if (t === 'error' || t === 'warn') {
      console.log(`[page ${t}] ${m.text()}`)
      if (!/GPU stall|GL Driver Message/.test(m.text())) failed = true
    }
  })
  page.on('pageerror', (e) => {
    failed = true
    console.log(`[page threw] ${e.message}`)
  })
  const open = async (n) => {
    await page.goto(`http://localhost:${port}/dev/cart.html?${query(n)}`, { waitUntil: 'load', timeout: 120000 })
    await page.waitForFunction('window.__props && window.__props.ready', { timeout: 120000 })
  }
  if (a.street) {
    await open(0)
    const street = await page.evaluate(() => ({ length: window.__props.street.length, placed: window.__props.street.placed, sheets: window.__props.street.sheets, bad: window.__props.list }))
    for (const r of street.bad) console.log(`  ${line(r)}`)
    console.log(`${street.placed.length} props along ${Math.round(street.length)} m, their words on ${street.sheets} sheet(s)`)
    const stride = Number(a.stride ?? 40)
    let worst = { calls: 0, triangles: 0 }
    for (let x = Number(a.from ?? 0), n = 0; x < Math.min(street.length, Number(a.to ?? 1e9)); x += stride, n++) {
      const s = await page.evaluate((at) => window.__props.street.drive(at), x)
      worst = { calls: Math.max(worst.calls, s.calls), triangles: Math.max(worst.triangles, s.triangles) }
      const file = path.join(out, `${stem}-street-${String(n).padStart(2, '0')}.png`)
      await page.screenshot({ path: file })
      const near = street.placed.filter((p) => p.x > x + 8 && p.x < x + 60).map((p) => p.name).join(' ')
      console.log(`${file}   at ${x} m   ${s.calls} draw calls, ${s.triangles} triangles   ${near}`)
    }
    console.log(`worst frame: ${worst.calls} draw calls, ${worst.triangles} triangles`)
  } else if (a.table) {
    await open(0)
    const table = await page.evaluate(() => window.__props.table)
    for (const r of table) console.log(line(r))
    const file = path.resolve(String(a.table))
    writeFileSync(file, JSON.stringify(table, null, 1))
    console.log(`${table.length} props, ${file}`)
  } else {
    await open(0)
    const pages = await page.evaluate(() => window.__props.pages)
    const list = a.pages !== undefined && a.pages !== true ? String(a.pages).split(',').map(Number) : Array.from({ length: pages }, (_, i) => i)
    for (const n of list) {
      if (n !== 0 || list[0] !== 0) await open(n)
      await page.evaluate((s) => window.__props.advance(s), Number(a.advance ?? 0.5))
      const rows = await page.evaluate(() => window.__props.list)
      const file = path.join(out, `${stem}-${String(n).padStart(2, '0')}.png`)
      await page.screenshot({ path: file })
      console.log(file)
      for (const r of rows) console.log(`  ${line(r)}`)
    }
  }
} catch (err) {
  failed = true
  console.log(`[props-sheet] ${err && err.message ? err.message : err}`)
} finally {
  await browser.close()
}
process.exit(failed ? 1 : 0)
