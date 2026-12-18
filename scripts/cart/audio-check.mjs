// Mighty Kart's sound, checked by numbers (nobody listens in CI): every song for one whole
// loop at both tempos, every jingle, every effect and the engine are rendered offline through
// the game's own mixer in headless Chrome and measured, then the real module is played live
// for a few seconds.
//
//   node scripts/cart/audio-check.mjs [--port 5331] [--only title,hobbs] [--skip-live] [--skip-render]
//                                     [--mix] [--compare] [--verbose]
//
// --mix          adds each song's voices rendered alone (slow: a render per voice), to see the balance.
// --compare      lists runs of five or more intervals a tune shares with a well-known one (the list
//                is the platformer's, read out of scripts/maxx/audio-render.mjs). LOOK lines want an
//                ear; it never fails the run.
// --skip-render  leaves the renders out: how the songs are written, the scheduler and the live run only.
//
// It starts its own dev server (the repo's Vite config, a dependency cache of its own) and
// stops it. Exit 1 on: clipping, silence, a throw, a song whose loudness is more than 2.5 dB
// from the median, a loop outside 40-70 s, a voice with no notes, a tune above MIDI 96, a
// jingle outside 1.5-5 s, an effect that never ends, two effects listed in APART (below) that
// cannot be told apart by length, brightness or shape, or a failed live step.
//
// --only also takes effect ids, to measure a few without the songs:
//   node scripts/cart/audio-check.mjs --only jump,boost,trick,sparkUp --skip-live
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import puppeteer from 'puppeteer-core'
import { createServer } from 'vite'
import { CHROME, REPO } from './paths.mjs'

const argv = process.argv.slice(2)
const arg = (name, fallback) => (argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : fallback)
const port = Number(arg('port', 5331))
const only = arg('only', '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)
const verbose = argv.includes('--verbose')
const chrome = CHROME.find((p) => existsSync(p))
if (!chrome) {
  console.error('Chrome not found. Set CHROME_PATH.')
  process.exit(2)
}

const failures = []
const fail = (what) => {
  failures.push(what)
}
const pad = (v, n) => String(v).padEnd(n)
const num = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : String(v))
const wanted = (id) => !only.length || only.includes(id)

/** Pairs of effects heard at moments close enough to be mixed up, and why each pair matters. */
const APART = [
  ['jump', 'boost', "a ramp's launch is not the boost whoosh it used to borrow"],
  ['jump', 'miniBoost', 'nor the whoosh of a drift let go on the ramp'],
  ['jump', 'hop', 'a launch is not a hop'],
  ['trick', 'sparkUp', "a trick is not the drift's spark, which it used to borrow"],
  ['trick', 'itemBox', 'a trick is not an item box'],
  ['landBig', 'land', "a ramp's landing is heavier than a hop's"],
  ['landBig', 'bump', 'a landing is not a bump from another kart'],
  ['landBig', 'wall', 'nor a wall'],
  ['trickLand', 'rouletteStop', "a landed trick is not the roulette's chime"],
  ['trickLand', 'lap', 'nor the lap bell'],
  ['placeUp', 'placeDown', 'a place won and a place lost'],
  ['placeUp', 'rouletteTick', "a place won is not the roulette's tick"],
  ['rouletteStop', 'lap', "the roulette's chime is not the lap bell"],
]

/** What is wrong with any render: the same rules for a song, a jingle and an effect. */
function sound(name, s) {
  if (s.bad) fail(`${name}: ${s.bad} samples are not numbers`)
  if (s.clipped) fail(`${name}: ${s.clipped} clipped samples (peak ${num(s.peak, 3)})`)
  if (s.peak < 0.02 || s.rmsDb < -50) fail(`${name}: silent (peak ${num(s.peak, 3)}, ${num(s.rmsDb)} dB)`)
  if (Math.abs(s.dc) > 0.01) fail(`${name}: DC offset ${num(s.dc, 4)}`)
}

let server
let browser
let code = 0
try {
  server = await createServer({
    root: REPO,
    cacheDir: path.join(REPO, 'node_modules', '.vite-cart', String(port)),
    server: { port, strictPort: true, host: 'localhost' },
    logLevel: 'error',
    clearScreen: false,
  })
  await server.listen()

  browser = await puppeteer.launch({
    executablePath: chrome,
    headless: true,
    protocolTimeout: 600000,
    args: ['--autoplay-policy=no-user-gesture-required', '--hide-scrollbars', '--mute-audio'],
  })
  const page = await browser.newPage()
  page.on('console', (m) => {
    if (m.type() === 'error' || verbose) console.log(`[page ${m.type()}] ${m.text()}`)
  })
  page.on('pageerror', (e) => fail(`the page threw: ${e.message}`))
  await page.goto(`http://localhost:${port}/dev/cart-audio.html`, { waitUntil: 'load', timeout: 120000 })
  await page.waitForFunction('window.__cartAudio && window.__cartAudio.ready === true', { timeout: 120000 })

  const ids = await page.evaluate(() => window.__cartAudio.list())
  const fastMul = await page.evaluate(() => window.__cartAudio.fast)
  const written = await page.evaluate(() => window.__cartAudio.compileErrors())
  if (written.length) {
    for (const w of written) fail(w)
    throw new Error('a song is written wrong; nothing was rendered')
  }
  const render = (spec) => page.evaluate((s) => window.__cartAudio.render(s), spec)
  const stats = (kind, id) => page.evaluate((k, i) => window.__cartAudio.stats(k, i), kind, id)

  if (!argv.includes('--skip-render')) {
    // ---------------------------------------------------------------- songs
    console.log('\nSONGS (one whole loop)')
    console.log(`${pad('song', 11)}${pad('bpm', 5)}${pad('bars', 6)}${pad('loop s', 8)}${pad('rms dB', 8)}${pad('peak', 7)}${pad('fast dB', 9)}${pad('fast pk', 9)}${pad('seam', 12)}${pad('gap s', 7)}top`)
    const loud = []
    const notes = []
    // Two songs at a time, each at both tempos: the renders run on threads of their own.
    const songIds = ids.songs.filter(wanted)
    const rendered = new Map()
    let nextSong = 0
    const worker = async () => {
      while (nextSong < songIds.length) {
        const id = songIds[nextSong++]
        const [st, normal, quick] = await Promise.all([stats('song', id), render({ kind: 'song', id }), render({ kind: 'song', id, fast: true })])
        rendered.set(id, { st, normal, quick })
      }
    }
    await Promise.all([worker(), worker()])
    for (const id of songIds) {
      const { st, normal, quick } = rendered.get(id)
      loud.push([id, normal.rmsDb])
      console.log(
        `${pad(id, 11)}${pad(st.bpm, 5)}${pad(st.bars, 6)}${pad(num(st.loopSeconds), 8)}${pad(num(normal.rmsDb), 8)}${pad(num(normal.peak, 3), 7)}` +
          `${pad(num(quick.rmsDb), 9)}${pad(num(quick.peak, 3), 9)}${pad(normal.seam, 12)}${pad(num(normal.longestSilence, 2), 7)}${st.leadHigh}`,
      )
      notes.push(`${pad(id, 11)}${st.voices.map((v) => `${v.name} ${v.notes} (${v.perBar}/bar, ${v.barsActive}/${st.bars} bars, ${v.low}-${v.high})`).join('  ')}  drums ${st.drumHits}`)
      sound(id, normal)
      sound(`${id} (fast)`, quick)
      if (st.loopSeconds < 40 || st.loopSeconds > 70) fail(`${id}: a ${num(st.loopSeconds)} s loop (40-70 wanted)`)
      if (normal.seam === 'click') fail(`${id}: a click where the loop comes round`)
      if (normal.longestSilence > 1.5) fail(`${id}: ${num(normal.longestSilence, 2)} s of silence inside the loop`)
      if (st.leadHigh > 96) fail(`${id}: the tune reaches MIDI ${st.leadHigh}`)
      if (!st.drumHits) fail(`${id}: no drums`)
      for (const v of st.voices) if (!v.notes) fail(`${id}: voice "${v.name}" never plays`)
      if (Math.abs(quick.seconds - normal.seconds / fastMul) > 0.05) fail(`${id}: the fast loop is ${num(quick.seconds)} s, not ${num(normal.seconds / fastMul)}`)
    }
    if (loud.length > 2) {
      const sorted = loud.map((l) => l[1]).sort((a, b) => a - b)
      const median = (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.ceil((sorted.length - 1) / 2)]) / 2
      console.log(`median loudness ${num(median)} dB`)
      for (const [id, dbv] of loud) {
        const off = dbv - median
        if (Math.abs(off) > 2.5) fail(`${id}: ${num(off)} dB from the median loudness (set trim ${num(-off)} dB further)`)
        else if (verbose) console.log(`  ${pad(id, 11)}${off >= 0 ? '+' : ''}${num(off)} dB`)
      }
    }
    console.log('\nNOTES PER VOICE (notes, per bar, bars with a note, MIDI range)')
    for (const line of notes) console.log(line)

    // ---------------------------------------------------------------- wax, jingles
    if (!only.length || only.includes('wax')) {
      const st = await stats('wax')
      const s = await render({ kind: 'wax' })
      console.log(`\nHOT WAX   ${st.bpm} bpm, ${num(st.loopSeconds)} s loop, ${num(s.rmsDb)} dB, peak ${num(s.peak, 3)}, seam ${s.seam}`)
      sound('wax', s)
      for (const v of st.voices) if (!v.notes) fail(`wax: voice "${v.name}" never plays`)
    }
    console.log('\nJINGLES')
    for (const id of ids.jingles.filter(wanted)) {
      const s = await render({ kind: 'jingle', id })
      console.log(`${pad(id, 12)}${pad(`${num(s.soundSeconds, 2)} s`, 9)}${pad(`${num(s.rmsDb)} dB`, 10)}peak ${num(s.peak, 3)}`)
      sound(`jingle ${id}`, s)
      if (s.soundSeconds < 1.5 || s.soundSeconds > 5.5) fail(`jingle ${id}: ${num(s.soundSeconds, 2)} s long`)
    }

    // ---------------------------------------------------------------- effects, engine
    console.log('\nEFFECTS')
    let row = ''
    const effects = new Map()
    for (const id of ids.sfx.filter(wanted)) {
      const s = await render({ kind: 'sfx', id })
      effects.set(id, s)
      row += `${pad(id, 13)}${pad(`${num(s.soundSeconds, 2)}s`, 7)}${pad(num(s.peak, 2), 6)}`
      if (row.length > 75) {
        console.log(row)
        row = ''
      }
      if (s.bad) fail(`effect ${id}: ${s.bad} samples are not numbers`)
      if (s.clipped) fail(`effect ${id}: ${s.clipped} clipped samples`)
      if (s.peak < 0.03) fail(`effect ${id}: silent (peak ${num(s.peak, 3)})`)
      if (s.soundSeconds > 1.7) fail(`effect ${id}: ${num(s.soundSeconds, 2)} s long`)
    }
    if (row) console.log(row)

    // Effects that play at moments easy to mix up must not sound alike. By numbers that means at
    // least one of: a quarter longer, a quarter brighter (zero crossings a second), half as loud
    // again, or its loudness spread differently over its length (a third of its energy
    // somewhere else). (A trick's call and its landing are not in the list: they are one tune
    // on purpose, and never heard except one after the other.)
    console.log('\nTOLD APART (length s, brightness in crossings a second, peak, where the energy lies)')
    for (const [one, other, why] of APART) {
      const p = effects.get(one)
      const q = effects.get(other)
      if (!p || !q) {
        if (!only.length) fail(`told apart: no effect called ${p ? other : one}`)
        continue
      }
      const ratio = (x, y) => Math.max(x, y) / Math.max(1e-6, Math.min(x, y))
      const length = ratio(p.soundSeconds, q.soundSeconds)
      const bright = ratio(p.crossings, q.crossings)
      const loud = ratio(p.peak, q.peak)
      const moved = p.shape.reduce((sum, v, i) => sum + Math.abs(v - q.shape[i]), 0) / 2
      const apart = length >= 1.25 || bright >= 1.25 || loud >= 1.5 || moved >= 0.33
      console.log(
        `${apart ? '  ok  ' : 'FAILED'} ${pad(`${one} / ${other}`, 26)}${pad(`${num(p.soundSeconds, 2)} / ${num(q.soundSeconds, 2)}`, 14)}${pad(`${Math.round(p.crossings)} / ${Math.round(q.crossings)}`, 14)}` +
          `${pad(`${num(p.peak, 2)} / ${num(q.peak, 2)}`, 14)}${pad(`${Math.round(moved * 100)}% moved`, 11)}${why}`,
      )
      if (!apart) fail(`effects ${one} and ${other} are too alike (${why})`)
    }
    if (!only.length || only.includes('engine')) {
      const s = await render({ kind: 'engine' })
      console.log(`\nENGINE    ${num(s.rmsDb)} dB over a scripted lap, peak ${num(s.peak, 3)}, quiet again at ${num(s.soundSeconds, 2)} s`)
      sound('engine', s)
      if (s.soundSeconds > 8.3) fail('engine: still sounding after engine(null)')
    }
    if (!only.length) {
      const s = await render({ kind: 'pile' })
      console.log(`\nEVERYTHING AT ONCE (a song, a jingle, the engine flat out, seven big effects on one instant)   peak ${num(s.peak, 3)}, ${s.clipped} clipped`)
      if (s.clipped || s.bad) fail(`everything at once: ${s.clipped} clipped samples (peak ${num(s.peak, 3)})`)
    }
  }

  // ---------------------------------------------------------------- the balance inside each song
  if (argv.includes('--mix')) {
    console.log('\nMIX (each voice alone, dB)')
    const jobs = []
    for (const id of ids.songs.filter(wanted)) {
      const st = await stats('song', id)
      for (const name of [...st.voices.map((v) => v.name), 'drums']) jobs.push({ id, name })
    }
    const levels = new Map()
    let nextJob = 0
    const mixWorker = async () => {
      while (nextJob < jobs.length) {
        const job = jobs[nextJob++]
        const s = await render({ kind: 'song', id: job.id, only: job.name })
        levels.set(`${job.id}/${job.name}`, s.rmsDb)
      }
    }
    await Promise.all([mixWorker(), mixWorker(), mixWorker()])
    for (const id of ids.songs.filter(wanted)) {
      const row = jobs.filter((j) => j.id === id).map((j) => `${j.name} ${num(levels.get(`${id}/${j.name}`))}`)
      console.log(pad(id, 11) + row.join('  '))
    }
  }

  // ---------------------------------------------------------------- likeness to tunes people know
  if (argv.includes('--compare')) {
    console.log('\nLIKENESS (five or more intervals in a row shared with a well-known tune)')
    const source = readFileSync(path.join(REPO, 'scripts', 'maxx', 'audio-render.mjs'), 'utf8')
    const block = /const FAMOUS = (\{[\s\S]*?\n\})\n/.exec(source)
    if (!block) {
      console.log('  the list was not found in scripts/maxx/audio-render.mjs: skipped')
    } else {
      const famous = new Function(`return ${block[1]}`)()
      const all = [...ids.songs.map((id) => ['song', id]), ['wax', undefined], ...ids.jingles.map((id) => ['jingle', id])]
      let found = 0
      for (const [kind, id] of all) {
        if (id && !wanted(id)) continue
        const voices = await page.evaluate((k, i) => window.__cartAudio.tunes(k, i), kind, id)
        for (const v of voices) {
          const ours = v.midi.slice(1).map((p, j) => p - v.midi[j])
          for (const [name, theirs] of Object.entries(famous)) {
            let best = { n: 0, i: 0, j: 0 }
            for (let i = 0; i < ours.length; i++) {
              for (let j = 0; j < theirs.length; j++) {
                let n = 0
                while (i + n < ours.length && j + n < theirs.length && ours[i + n] === theirs[j + n]) n++
                if (n > best.n) best = { n, i, j }
              }
            }
            if (best.n < 5) continue
            found++
            // Six in a row, or five from where the known tune begins, is how a tune gets recognised.
            const look = best.n >= 6 || best.j === 0
            console.log(`  ${look ? 'LOOK' : 'near'} ${id ?? kind} ${v.voice} bar ${v.bars[best.i]}: ${best.n} intervals like ${name} (${theirs.slice(best.j, best.j + best.n).join(' ')})`)
          }
        }
      }
      if (!found) console.log(`  none, against ${Object.keys(famous).length} tunes`)
    }
  }

  // ---------------------------------------------------------------- the clock
  {
    console.log('\nSCHEDULER (the song player, its clock moved by hand)')
    const result = await page.evaluate(() => window.__cartAudio.scheduler())
    for (const line of result.log) console.log(`  ${line}`)
    if (!result.ok) fail('the scheduler')
  }

  // ---------------------------------------------------------------- the real thing
  if (!argv.includes('--skip-live')) {
    console.log('\nLIVE (the real module, in real time)')
    const result = await page.evaluate(() => window.__cartAudio.live())
    for (const line of result.log) console.log(`  ${line}`)
    if (!result.ok) fail('the live run')
  }
} catch (err) {
  fail(`the check itself failed: ${err && err.stack ? err.stack : err}`)
} finally {
  await browser?.close().catch(() => {})
  await server?.close().catch(() => {})
}

if (failures.length) {
  console.log(`\nFAILED (${failures.length})`)
  for (const f of failures) console.log(`  ${f}`)
  code = 1
} else {
  console.log('\nOK')
}
process.exit(code)
