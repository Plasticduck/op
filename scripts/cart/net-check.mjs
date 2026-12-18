// PLAY TOGETHER, end to end, between two pages of one headless Chrome: a host opens a room, a
// guest joins it over a real WebRTC link (the dev page passes the setup messages between tabs),
// they race, and the check compares what each machine believes.
//
//   node scripts/cart/serve.mjs --port 5332 -- node scripts/cart/net-check.mjs --port 5332 [--out <dir>] [--mode battle]
//                                                                             [--relay] [--block] [--net supabase]
//
// --block         the direct link is tried and cannot open (each page throws away the other's
//                 addresses, as a network that keeps its devices apart in effect does), so the
//                 guest must fall back to the message channel by itself, as it will in an office.
// --relay         the guest skips the direct link and the whole game goes over the message channel,
//                 as it does for players whose network keeps them apart.
// --net supabase  the page's real channel (Supabase Realtime) in place of the one between tabs. The
//                 server must be started with VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in its
//                 environment. With either flag the clocks are stepped in real time, since the
//                 messages then take real time to arrive.
//
// Exit 1 if any check fails.
import path from 'node:path'
import { existsSync, mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
import { args, noHmr } from './lib/load.mjs'
import { CHROME } from './paths.mjs'

const a = args()
const port = Number(a.port ?? 5332)
const out = a.out ? path.resolve(String(a.out)) : null
const extra = (a.relay ? '&relay=1' : '') + (a.net ? `&net=${a.net}` : '')
const paced = !!(a.relay || a.block || a.net)
const viaServer = !!(a.relay || a.block)
if (out) mkdirSync(out, { recursive: true })
const chrome = CHROME.find((p) => existsSync(p))
const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required', '--window-size=900,560'],
})
let failed = 0
let passed = 0
const check = (ok, what, detail = '') => {
  if (ok) passed++
  else failed++
  console.log(`${ok ? '  ok  ' : 'FAILED'} ${what}${detail ? `  (${detail})` : ''}`)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
// A tab in the background is not painted: bring it forward for its picture.
const shot = async (page, file) => {
  if (!out) return
  await page.bringToFront()
  await page.evaluate(() => window.__cart.step(0))
  await page.screenshot({ path: path.join(out, file) }).catch((e) => console.log('[shot] ' + e.message))
}
const until = async (fn, ms = 20000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await fn()) return true
    await sleep(100)
  }
  return false
}

try {
  const open = async (user, name) => {
    const page = await browser.newPage()
    await noHmr(page)
    if (a.block) {
      await page.evaluateOnNewDocument(() => {
        RTCPeerConnection.prototype.addIceCandidate = async () => {}
      })
    }
    await page.setViewport({ width: 900, height: 560 })
    page.on('pageerror', (e) => {
      failed++
      console.log(`[${user} threw] ${e.message}`)
    })
    page.on('console', (m) => {
      if (m.type() === 'error') console.log(`[${user} error] ${m.text()}`)
    })
    await page.goto(`http://localhost:${port}/dev/cart.html?quiet=1&fresh=1&user=${user}&name=${name}${extra}`, { waitUntil: 'load', timeout: 90000 })
    await page.waitForFunction('window.__cart && window.__cart.ui.screen === "title" && window.__cartNet', { timeout: 90000 })
    await page.evaluate(() => {
      window.__cart.act({ t: 'start' })
      window.__cart.act({ t: 'mode', mode: 'net' })
    })
    return page
  }
  const A = await open('hosta', 'HOSTY')
  const B = await open('guestb', 'GUESTY')
  const net = (page, fn, ...rest) => page.evaluate(fn, ...rest)

  await net(A, () => window.__cartNet.host())
  const code = await net(A, () => window.__cartNet.state.code)
  check(/^[A-Z]{4}$/.test(code), 'the host has a four-letter room code', code)
  if (a.mode === 'battle') await net(A, () => window.__cartNet.setSettings({ mode: 'battle' }))
  await net(B, (c) => void window.__cartNet.join(c), code)
  check(await until(() => net(B, () => window.__cartNet.state.role === 'guest' && window.__cartNet.state.status === 'open')), viaServer ? (a.block ? 'the direct link is blocked and the guest still connects, through the message channel' : 'the guest connects through the message channel') : 'the guest connects over WebRTC')
  check((await net(B, () => window.__cartNet.state.relay)) === viaServer, viaServer ? 'and knows it is on the server road' : 'and the link is direct')
  check(await until(() => net(A, () => window.__cartNet.state.players.length === 2)), 'the host sees two players')
  check(await until(() => net(B, () => window.__cartNet.state.players.length === 2)), 'the guest sees two players')
  await net(B, () => window.__cartNet.setChar('tilly'))
  check(await until(() => net(A, () => window.__cartNet.state.players.some((p) => p.name === 'GUESTY' && p.char === 'tilly'))), "the host sees the guest's racer change")
  await shot(A, 'net-lobby-host.png')
  await shot(B, 'net-lobby-guest.png')

  // Both clocks are stepped by hand from here, so nothing depends on which tab is in front.
  await net(A, () => (window.__cart.manual = true))
  await net(B, () => (window.__cart.manual = true))
  await net(A, () => window.__cartNet.start())
  check(await until(() => net(B, () => window.__cart.ui.screen === 'race')), 'the guest is taken into the race')
  check(await net(A, () => window.__cart.ui.screen === 'race'), 'the host is in the race')
  const seats = { a: await net(A, () => window.__cart.me), b: await net(B, () => window.__cart.me) }
  check(seats.a !== seats.b && seats.a >= 0 && seats.b >= 0, 'each has a kart of their own', JSON.stringify(seats))
  check(await net(B, () => window.__cart.race.karts.every((k, i) => (i === window.__cart.me ? k.control === 'human' : k.control === 'remote'))), 'on the guest, every other kart is driven elsewhere')

  const hold = () => {
    window.__cart.input.setTouch('accel', true)
  }
  await net(A, hold)
  await net(B, hold)
  const step = async (ticks) => {
    for (let i = 0; i < ticks; i += 6) {
      const began = Date.now()
      await Promise.all([net(A, () => window.__cart.step(6)), net(B, () => window.__cart.step(6))])
      // Six ticks are a tenth of a second of the race: no faster than that when messages take real time.
      await sleep(paced ? Math.max(4, 100 - (Date.now() - began)) : 12)
    }
  }
  await step(60 * 9)
  check(await net(B, () => window.__cart.race.phase === 'racing'), 'the guest reaches GO with the host')
  const snap = (page) =>
    net(page, () => ({
      karts: window.__cart.race.karts.map((k) => ({ x: k.x, z: k.z, speed: k.speed, rank: k.rank, lap: k.lap })),
      ents: window.__cart.race.entities.length,
      tick: window.__cart.race.raceTick,
    }))
  const a0 = await snap(A)
  const b0 = await snap(B)
  await step(60 * 5)
  const sa = await snap(A)
  const sb = await snap(B)
  const far = sa.karts.map((k, i) => Math.hypot(k.x - sb.karts[i].x, k.z - sb.karts[i].z))
  check(Math.max(...far) < 9, 'both machines put every kart in about the same place', `worst ${Math.max(...far).toFixed(1)} m`)
  // How far each has seen the other's kart go in these five seconds. (Not its speed at this
  // instant: with only the gas held, a kart in an arena is as likely to be nosing off an island
  // as running.)
  const wentA = Math.hypot(sa.karts[seats.b].x - a0.karts[seats.b].x, sa.karts[seats.b].z - a0.karts[seats.b].z)
  const wentB = Math.hypot(sb.karts[seats.a].x - b0.karts[seats.a].x, sb.karts[seats.a].z - b0.karts[seats.a].z)
  check(wentA > 15, "the host sees the guest's kart moving", `${wentA.toFixed(0)} m in five seconds, now ${sa.karts[seats.b].speed.toFixed(1)} m/s (${sb.karts[seats.b].speed.toFixed(1)} on its own machine)`)
  check(wentB > 15, "the guest sees the host's kart moving", `${wentB.toFixed(0)} m in five seconds, now ${sb.karts[seats.a].speed.toFixed(1)} m/s (${sa.karts[seats.a].speed.toFixed(1)} on its own machine)`)
  const cpu = sa.karts.findIndex((_, i) => i !== seats.a && i !== seats.b)
  check(sb.karts[cpu].speed > 3 || a.mode === 'battle', 'the guest sees the CPU karts moving')
  check(sb.ents > 0 && Math.abs(sb.ents - sa.ents) <= 3, 'the guest has the item boxes and hazards', `${sb.ents} against ${sa.ents}`)
  {
    // Two karts side by side can swap places between one report and the next: look again a
    // few reports later before calling it a disagreement.
    let agree = sa.karts.every((k, i) => k.rank === sb.karts[i].rank)
    for (let tries = 0; !agree && tries < 4; tries++) {
      await step(12)
      const [x, y] = [await snap(A), await snap(B)]
      agree = x.karts.every((k, i) => k.rank === y.karts[i].rank)
    }
    check(agree, 'both agree on the places')
  }
  check(Math.abs(sa.tick - sb.tick) <= 12, 'the two clocks are within a fifth of a second', `${sa.tick} and ${sb.tick}`)
  await shot(A, 'net-race-host.png')
  await shot(B, 'net-race-guest.png')

  // The host decides a hit on the guest: it must arrive as a spin on the guest's own machine.
  await net(A, (seat) => {
    const r = window.__cart.race
    const k = r.karts[seat]
    k.safeT = 0
    k.shield = false
    k.waxT = 0
    r.entities.push({ id: r.nextId++, kind: 'slick', x: k.x, y: k.y, z: k.z, vx: 0, vz: 0, yaw: 0, owner: -1, age: 100, life: 0, a: 0, b: 0, c: 0, idx: k.idx, dead: false })
  }, seats.b)
  await step(30)
  check(await net(B, () => window.__cart.race.karts[window.__cart.me].spinT > 0 || window.__cart.race.karts[window.__cart.me].safeT > 0), 'a hit decided by the host spins the guest')

  // A flight. The host's kart goes up; the guest must draw it rising and falling with it, not
  // held at the last height it was told and then moved in steps. One tick at a time on both.
  await net(A, (seat) => {
    const k = window.__cart.race.karts[seat]
    k.spinT = 0
    k.grounded = false
    k.vy = 13
    k.y += 0.05
  }, seats.a)
  const flight = { host: [], guest: [] }
  for (let i = 0; i < 70; i++) {
    flight.host.push(await net(A, (seat) => (window.__cart.step(1), window.__cart.race.karts[seat].y), seats.a))
    await sleep(8)
    flight.guest.push(await net(B, (seat) => (window.__cart.step(1), window.__cart.race.karts[seat].y), seats.a))
  }
  {
    const h0 = flight.host[flight.host.length - 1]
    const peakH = Math.max(...flight.host) - h0
    const peakG = Math.max(...flight.guest) - flight.guest[flight.guest.length - 1]
    // While it is well off the ground on the host: how far off the guest's picture of it is, and
    // the most its height changes in a tick against the most the real one does.
    let worst = 0
    let stepH = 0
    let stepG = 0
    let still = 0
    // (From a tenth of a second into the flight: word that it has left the ground takes up to
    // three ticks to come, and the guest's picture then catches up over the next few.)
    for (let i = 7; i < flight.host.length; i++) {
      if (flight.host[i] - h0 < 0.5) continue
      worst = Math.max(worst, Math.abs(flight.guest[i] - flight.host[i]))
      stepH = Math.max(stepH, Math.abs(flight.host[i] - flight.host[i - 1]))
      stepG = Math.max(stepG, Math.abs(flight.guest[i] - flight.guest[i - 1]))
      // Standing still in the air for a tick while the real kart moved a hand's width or more.
      if (Math.abs(flight.host[i] - flight.host[i - 1]) > 0.08 && Math.abs(flight.guest[i] - flight.guest[i - 1]) < 0.02) still++
    }
    const sunk = h0 - Math.min(...flight.guest)
    if (a.verbose)
      console.log(
        JSON.stringify(
          await net(B, (seat) => {
            const c = window.__cart
            const k = c.race.karts[seat]
            const t = window.__cartNet.targets.get(seat)
            const g = { y: 0, surface: 'road', idx: -1, s: 0, lat: 0, halfW: 0, slope: 0, tx: 0, tz: 1, hole: false, ramp: -1 }
            c.course.sample(k.x, k.z, -1, g)
            return { t, ky: k.y, g }
          }, seats.a),
        ),
      )
    if (a.verbose) console.log(flight.host.map((y, i) => `${(y - h0).toFixed(2)}/${(flight.guest[i] - h0).toFixed(2)}`).join(' '))
    check(peakH > 2.5 && Math.abs(peakG - peakH) < 0.35, "the guest sees the host's kart fly as high as it does", `${peakH.toFixed(2)} m on the host, ${peakG.toFixed(2)} m on the guest`)
    // Through the real server a report is about a tenth of a second old when it lands, and a
    // kart leaving the ground at 13 m/s has risen over a metre in that time: the guest's picture
    // of another kart's jump runs that far behind for its first moments. Known, and only looks.
    const overNet = viaServer && !!a.net
    check(worst < (overNet ? 2 : 0.45), 'and at the height it is at, through the flight', `worst ${worst.toFixed(2)} m off`)
    // (Through the server the reports come half as often, so the catching-up steps are bigger.)
    check(stepG < stepH * (overNet ? 4 : paced ? 2 : 1.3) + 0.03 && still <= (overNet ? 2 : 0), 'moving every tick, in no bigger steps than the kart itself', `largest step ${stepG.toFixed(2)} m against ${stepH.toFixed(2)} m, ${still} ticks stood still`)
    check(sunk < 0.06, 'and it comes down onto the road, not into it', `${Math.max(0, sunk).toFixed(2)} m under at the lowest`)
  }

  // The roulette. The host rolls one for the guest: the guest must know what is coming (its reel
  // slows onto that icon) and count the time left every tick, not every third.
  await net(A, (seat) => {
    const k = window.__cart.race.karts[seat]
    k.item = null
    k.itemN = 0
    k.rouletteItem = 'wax'
    k.rouletteT = 100
  }, seats.b)
  const reel = []
  for (let i = 0; i < 24; i++) {
    await net(A, () => window.__cart.step(1))
    await sleep(8)
    reel.push(await net(B, () => (window.__cart.step(1), { t: window.__cart.race.karts[window.__cart.me].rouletteT, item: window.__cart.race.karts[window.__cart.me].rouletteItem })))
  }
  {
    const rolling = reel.filter((r) => r.t > 0)
    const distinct = new Set(rolling.map((r) => r.t)).size
    check(rolling.length >= 18 && rolling.slice(4).every((r) => r.item === 'wax'), 'the guest is told what its roulette will land on', `${rolling.filter((r) => r.item === 'wax').length} of ${rolling.length} ticks`)
    check(distinct >= rolling.length - 4, "the guest's roulette counts down every tick", `${distinct} different times left in ${rolling.length} ticks`)
  }
  await step(96)
  check(await net(B, () => window.__cart.race.karts[window.__cart.me].item === 'wax' && window.__cart.race.karts[window.__cart.me].rouletteItem === null), 'and it lands on that item')

  // Give the guest an item on the host and have the guest use it.
  await net(A, (seat) => {
    const k = window.__cart.race.karts[seat]
    k.item = 'shine'
    k.itemN = 1
    k.rouletteT = 0
  }, seats.b)
  await step(60 * 2)
  check(await net(B, () => window.__cart.race.karts[window.__cart.me].item === 'shine'), 'the guest holds the item the host gave it')
  await net(B, () => window.__cart.input.setTouch('item', true))
  await step(18)
  await net(B, () => window.__cart.input.setTouch('item', false))
  await step(12)
  check(await net(B, () => window.__cart.race.karts[window.__cart.me].item === null), "the guest's item press is used up on the host")

  // End it on the host and see both reach the results, then the room again.
  await net(A, () => {
    const race = window.__cart.race
    race.karts.forEach((k, i) => {
      k.finished = true
      k.finishTick = race.raceTick + i * 60
      k.progress = 1e6 - i
      if (!race.finishOrder.includes(k.id)) race.finishOrder.push(k.id)
    })
    race.holdT = 9999
  })
  await step(30)
  check(await until(() => net(A, () => window.__cart.ui.screen === 'results'), 5000), 'the host reaches the results')
  check(await until(() => net(B, () => window.__cart.ui.screen === 'results'), 5000), 'the guest reaches the results')
  await shot(B, 'net-results-guest.png')
  await net(A, () => window.__cart.act({ t: 'next' }))
  await net(B, () => window.__cart.act({ t: 'next' }))
  check(await net(A, () => window.__cart.ui.screen === 'lobby' && window.__cartNet.state.status === 'open'), 'the host is back in an open room')
  check(await until(() => net(B, () => window.__cart.ui.screen === 'lobby' && window.__cartNet.state.status === 'open'), 5000), 'the guest is back in the room')

  await net(B, () => window.__cartNet.leave())
  check(await until(() => net(A, () => window.__cartNet.state.players.length === 1), 8000), 'the host sees the guest leave')
  await net(B, () => void window.__cartNet.join('ZZZZ'))
  check(await until(() => net(B, () => /NO ROOM/.test(window.__cartNet.state.error)), 22000), 'a wrong code says no such room is open')
} catch (err) {
  failed++
  console.log(`[net-check] ${err && err.stack ? err.stack : err}`)
} finally {
  await browser.close()
}
console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
