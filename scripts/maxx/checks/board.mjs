// The company leaderboard in the browser, on the dev page's fake board (game/dev/fakeBoard.ts,
// window.__maxxBoard): an empty board's invitation, every place a run is offered (game over on
// the keyboard, END RUN on the map with a stand-in Xbox pad, NEW GAME over a run left behind with
// the mouse on the letters, the ending), the name from last time filled in, a key held from the
// level typing nothing, skip, a name refused here and one refused by the server, no connection
// and the later send, a run that misses the board, the title's attract pages and TOP SCORE, the
// LEADERBOARD screen on the keyboard and the bumpers, and then, reloaded with lb=off, that
// nothing about a board shows anywhere. Also, for the office PC: A to hurry GAME OVER and A
// again on the pad saving nothing under the name from last time (the entry a moment late, its
// OK dim until the presses stop), an entry left alone closing by itself and game over then
// quitting to the title, Enter after the arrows pressing the cell, a refused name staying
// refused, too many posts in a row said as such, and START on an attract board opening the
// menu. Manual time throughout.
//   node scripts/maxx/serve.mjs --port 5901 -- node scripts/maxx/shot.mjs --port 5901 --w 1280 --h 830
//     --q "scene=title&manual=1&fresh=1&lbfresh=1&user=boardcheck" --script scripts/maxx/checks/board.mjs --out <folder>/end.png
// Pictures (1x, 640x360) and report.txt land in <folder>. Exit code 1 if any check fails.
import path from 'node:path'
import { mkdirSync, writeFileSync } from 'node:fs'
import { install, saver } from './lib.mjs'

export default async ({ page, maxx, outDir, settle }) => {
  const OUT = outDir
  mkdirSync(OUT, { recursive: true })
  const save = saver(OUT)
  const logs = []
  page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`))
  const report = []
  const problems = []
  const say = (...a) => {
    const line = a.map((v) => (typeof v === 'string' ? v : JSON.stringify(v))).join(' ')
    report.push(line)
    console.log(line)
  }
  const check = (ok, what) => {
    say(ok ? '  ok   ' : '  FAIL ', what)
    if (!ok) problems.push(what)
  }
  const ev = (fn, ...args) => page.evaluate(fn, ...args)
  const step = (n = 1) => ev((n) => window.__t.run(null, n), n)
  const tap = async (actions, wait = 2) => {
    await ev((a) => window.__maxx.tap(a), actions)
    await step(wait)
  }
  /** The fake board answers after 30 ms of real time: let it, then a tick for the game to see it. */
  const wait = async (ms = 120) => {
    await settle(ms)
    await step(1)
  }
  let n = 0
  const pic = async (name) => save(String(++n).padStart(2, '0') + '-' + name + '.png', await ev(() => window.__t.native()))
  const scene = () => ev(() => window.__maxx.scene())
  /** What the scene on screen and its name entry say. */
  const st = () =>
    ev(() => {
      const s = window.__maxx.sceneObject()
      const e = s && s.entry
      const map = s && typeof s.state === 'function' ? s.state() : null
      return {
        scene: window.__maxx.scene(),
        state: map ? map.phase : s?.state,
        page: s?.page,
        labels: s?.labels ? Array.from(s.labels) : undefined,
        index: s?.index,
        ready: s?.ready,
        phase: s?.phase,
        foot: s?.foot,
        scope: s?.board?.scope,
        ask: map ? map.ask : undefined,
        prompt: map ? map.bar.prompt : undefined,
        view: e ? e.view : '',
        name: e?.name,
        selected: e?.selected,
        cell: e?.cell,
        message: e?.message,
        heading: e?.heading,
        rank: e?.rank,
        result: e?.result,
        calm: e?.calm,
        idle: e?.idle,
        prefilled: e?.prefilled,
        text: window.__maxx.ctx.input.textMode,
      }
    })
  const lb = () =>
    ev(() => {
      const b = window.__maxx.ctx.leaderboard
      return { available: b.available, state: b.state, queued: b.queued, lastName: b.lastName, week: b.entries('week').map((e) => e.name + ':' + e.score), mine: b.mine.size }
    })
  const fake = () => ev(() => ({ mode: window.__maxxBoard?.mode, calls: window.__maxxBoard?.calls, all: (window.__maxxBoard?.all() ?? []).map((e) => `${e.name}:${e.score}:${e.level}:${e.finished}`) }))
  const setRun = (s) => ev((s) => Object.assign(window.__maxx.ctx.session, { lives: 3, coins: 0, pips: 3, turbo: false, finished: false, ...s }), s)
  /** Game over for the run in the session, to the moment its name entry (or choice) is up. */
  const gameOver = async () => {
    await ev(() => window.__maxx.go('gameover', { from: 'mw05' }))
    await step(100)
  }
  /** Through the entry's opening calm, when presses of A, B, Menu, Enter and Esc are ignored. */
  const calm = () => step(100)
  /** A press that opens the entry opens it a moment later (nameEntry's ENTRY_GAP): step through that moment. */
  const opened = async () => {
    for (let k = 0; k < 40 && (await st()).view === 'opening'; k++) await step(1)
  }
  /** A key pressed and let go, and a tick with it up (two presses in a row are two presses). */
  const key = async (k) => {
    await page.keyboard.press(k)
    await step(2)
  }
  const type = async (text) => {
    await page.keyboard.type(text)
    await step(1)
  }

  await install(maxx)

  /* ---------------- an empty board ---------------- */
  await step(80)
  let s = await st()
  let b = await lb()
  check(s.scene === 'title' && b.available && b.state === 'ok' && b.week.length === 0, 'the title, with an empty board fetched ' + JSON.stringify(b))
  check(!s.foot, 'no score yet: nothing at the foot (' + s.foot + ')')
  await step(20 * 60)
  s = await st()
  check(s.state === 'attract' && s.page === 'week', 'idle on PRESS START: the attract loop opens on THIS WEEK (' + s.state + ' ' + s.page + ')')
  await step(30)
  await pic('attract-empty')
  await tap('left')
  check((await st()).state === 'press', 'a press: PRESS START again')

  /* ---------------- game over on the keyboard ---------------- */
  await setRun({ score: 41250, reached: 'mw05', playTicks: 60 * 754 })
  // Z held from the level: it must type nothing when the field comes up.
  await page.keyboard.down('KeyZ')
  await gameOver()
  s = await st()
  check(s.scene === 'gameover' && s.view === 'entry', 'game over with a score: the name entry (' + s.view + ')')
  check(s.heading === 'NEW HIGH SCORE!' && s.rank === '#1 THIS WEEK   #1 ALL TIME', 'NEW HIGH SCORE!, #1 on both boards (' + s.heading + ' / ' + s.rank + ')')
  check(s.text, 'the keyboard is in text mode')
  check(!s.ready, 'the choice waits')
  await calm()
  check((await st()).name === '', 'Z held from the level typed nothing')
  await page.keyboard.up('KeyZ')
  await step(2)
  await pic('entry-keyboard-empty')
  await type('tina r.')
  s = await st()
  check(s.name === 'TINA R.', 'typed on the keyboard, in capitals (' + s.name + ')')
  await key('Backspace')
  await key('Backspace')
  await type('r.')
  check((await st()).name === 'TINA R.', 'Backspace deletes')
  await pic('entry-keyboard-typed')
  await key('Enter')
  check((await st()).view === 'saving', 'Enter saves: SAVING')
  await pic('entry-saving')
  await wait()
  await step(40)
  s = await st()
  check(s.view === 'saved' && s.rank === '#1 THIS WEEK   #1 ALL TIME', 'SAVED!, #1 (' + s.view + ' ' + s.rank + ')')
  check(!s.text, 'the keyboard stops typing')
  check((await fake()).all.includes('TINA R.:41250:mw05:false'), 'on the board')
  await step(20)
  await pic('entry-saved')
  await key('Enter')
  await step(2)
  s = await st()
  check(s.view === '' && s.result === 'saved' && s.ready, 'a press: the choice is up (' + s.view + ' ' + s.result + ' ' + s.ready + ')')
  await pic('gameover-after-save')
  await key('Enter')
  await step(30)
  check((await scene()) === 'map' && (await ev(() => window.__maxx.ctx.session.score)) === 0, 'CONTINUE: the map, a fresh run')

  /* ---------------- END RUN on the map, with a controller ---------------- */
  await ev(() => {
    const pad = { id: 'Xbox 360 Controller (XInput STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) }
    window.__pad = pad
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad, null, null, null] })
    window.__btn = (i, down) => {
      pad.buttons[i] = { pressed: !!down, touched: !!down, value: down ? 1 : 0 }
      pad.timestamp++
    }
  })
  const A = 0, B = 1, LB = 4, RB = 5, MENU = 9, UP = 12, DOWN = 13, LEFT = 14, RIGHT = 15
  const btn = async (i, times = 1) => {
    for (let k = 0; k < times; k++) {
      await ev((i) => window.__btn(i, true), i)
      await step(1)
      await ev((i) => window.__btn(i, false), i)
      await step(1)
    }
  }
  await step(2)
  await setRun({ score: 9000, reached: 'mw02', playTicks: 60 * 200 })
  await step(40)
  s = await st()
  check(s.prompt?.endsWith('{cancel} END RUN'), 'the map bar says how to end the run (' + s.prompt + ')')
  await btn(B)
  s = await st()
  check(s.state === 'ask' && s.ask.index === 0, 'B: the question, KEEP PLAYING under the cursor (' + s.state + ')')
  await step(10)
  await pic('map-ask')
  await btn(DOWN)
  await step(4)
  await pic('map-ask-end-run')
  await btn(A)
  s = await st()
  check(s.state === 'offer' && s.view === 'opening', 'END RUN: nothing on the tick after the press (' + s.state + ' ' + s.view + ')')
  await opened()
  s = await st()
  check(s.state === 'offer' && s.view === 'entry', 'END RUN: the name entry a moment later (' + s.state + ' ' + s.view + ')')
  check(s.name === 'TINA R.' && s.selected && s.cell === 'OK' && s.prefilled, 'the name from last time, selected, cursor on OK (' + s.name + ' ' + s.cell + ')')
  await calm()
  await pic('entry-pad-prefilled')
  await btn(B)
  s = await st()
  check(s.name === '' && s.cell === 'A', 'B clears the name from last time, the cursor back on A (' + s.cell + ')')
  // S A M: S is row 2 column 6, so down, right x5; then up, left x5 to A; then M is left of A.
  await btn(DOWN)
  await btn(RIGHT, 5)
  check((await st()).cell === 'S', 'the D-pad on S')
  await btn(A)
  await btn(UP)
  await btn(LEFT, 5)
  await btn(A)
  await btn(LEFT)
  await btn(A)
  s = await st()
  check(s.name === 'SAM', 'typed with the D-pad and A (' + s.name + ')')
  await pic('entry-pad-typed')
  await btn(MENU)
  check((await st()).cell === 'OK' && (await st()).view === 'entry', 'Menu jumps to OK')
  await btn(MENU)
  check((await st()).view === 'saving', 'a second Menu saves')
  await wait()
  await step(40)
  s = await st()
  check(s.view === 'saved', 'saved (' + s.view + ' ' + s.rank + ')')
  await step(30)
  await btn(A)
  await step(30)
  check((await scene()) === 'title' && (await ev(() => window.__maxx.ctx.session.score)) === 0, 'then the title, a fresh run')

  /* ---------------- the name from last time, and A, A as before the board ---------------- */
  // Someone else played last. A hurries GAME OVER and A again a moment later was CONTINUE: that
  // second A must not save this run under the last player's name.
  await ev(() => {
    window.__maxx.ctx.leaderboard.lastName = 'TINA R.'
  })
  await setRun({ score: 8000, reached: 'mw02', playTicks: 60 * 120 })
  await ev(() => window.__maxx.go('gameover', { from: 'mw02' }))
  await step(40)
  const callsAA = (await fake()).calls
  await btn(A)
  s = await st()
  check(s.view === 'opening' && !s.ready, 'A hurries GAME OVER: no entry on the next tick, nothing to choose (' + s.view + ')')
  await step(26)
  await btn(A)
  s = await st()
  check(s.view === 'entry' && s.calm && s.name === 'TINA R.', 'the second A falls on the entry while it is calm (' + s.view + ' ' + s.calm + ')')
  await pic('entry-calm-dim')
  await step(120)
  s = await st()
  check((await fake()).calls === callsAA && s.view === 'entry' && s.name === 'TINA R.' && s.cell === 'OK', 'nothing posted under TINA R.; the name waits on OK (' + s.view + ' ' + s.name + ')')
  check(!s.calm, 'once the presses stop, OK lights up')
  await pic('entry-calm-over')
  // Left alone: the last ten seconds counted down, then it closes; then game over quits to the title.
  await step(45 * 60 - 120 - 300)
  s = await st()
  check(s.view === 'entry' && s.idle > 45 * 60 - 600, 'left alone 40 s: still up, counting down (' + s.idle + ')')
  await pic('entry-countdown')
  await step(310)
  s = await st()
  check(s.view === '' && s.result === 'skipped' && s.ready && (await fake()).calls === callsAA, 'left alone 45 s: closed, nothing posted, the choice up (' + s.view + ' ' + s.result + ')')
  await step(60 * 60 + 40)
  check((await scene()) === 'title' && (await ev(() => window.__maxx.ctx.session.score)) === 0, 'and a minute on the choice with nobody there: the title')
  await ev(() => Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [null, null, null, null] }))
  await step(4)

  /* ---------------- NEW GAME over a run left behind, with the mouse ---------------- */
  await setRun({ score: 5000, reached: 'mw01', playTicks: 60 * 90 })
  await ev(() => window.__maxx.go('title'))
  await step(80)
  await key('Enter')
  await step(4)
  s = await st()
  check(s.labels.includes('LEADERBOARD'), 'the menu has LEADERBOARD ' + JSON.stringify(s.labels))
  for (let k = 0; k < 6 && (await st()).labels[(await st()).index] !== 'NEW GAME'; k++) await key('ArrowDown')
  await key('Enter')
  s = await st()
  if (s.state === 'ask') {
    await key('ArrowDown')
    await key('Enter')
  }
  await opened()
  s = await st()
  check(s.state === 'offer' && s.view === 'entry', 'NEW GAME: the last run first (' + s.state + ' ' + s.view + ')')
  await calm()
  // The mouse on the letters: where each cell is, from the module itself.
  const clickCell = async (label) => {
    const at = await ev(async (label) => {
      const m = await window.__t.mod('scenes/shared/nameEntry.ts')
      const all = m.GRID_ROWS.join('') + '\u0001\u0002\u0003'
      const i = label === 'OK' ? all.length - 1 : label === 'DEL' ? all.length - 2 : all.indexOf(label)
      const r = m.cellRect(i, m.ENTRY_TOP)
      const c = document.querySelector('canvas').getBoundingClientRect()
      return { x: c.left + ((r.x + r.w / 2) * c.width) / 640, y: c.top + ((r.y + r.h / 2) * c.height) / 360 }
    }, label)
    await page.mouse.click(at.x, at.y)
    await step(2)
  }
  await clickCell('B')
  await clickCell('E')
  await clickCell('X')
  await clickCell('DEL')
  await clickCell('N')
  s = await st()
  check(s.name === 'BEN', 'clicked on the letters, DEL too (' + s.name + ')')
  await ev(() => window.__maxx.ctx.input.touchUsed())
  // The page puts the touch buttons up and the picture moves: let it settle before the next click.
  await settle(300)
  await step(1)
  await pic('entry-last-run-touch')
  await clickCell('OK')
  await wait()
  await step(40)
  s = await st()
  check(s.view === 'saved' && (await fake()).all.includes('BEN:5000:mw01:false'), 'OK saves the last run (' + s.view + ')')
  await step(30)
  await key('Enter')
  await step(30)
  check((await scene()) === 'map' && (await ev(() => window.__maxx.ctx.session.score)) === 0, 'then the new game, a fresh run')

  /* ---------------- a run that misses the board ---------------- */
  await ev(() => {
    const now = Date.now()
    const list = JSON.parse(localStorage.getItem('smm.dev.board.v1') || '[]')
    for (let i = 0; i < 10; i++) list.push({ id: 'big' + i, name: 'BIG ' + i, score: 500000 + i * 25000, level: 'mw07', finished: i === 9, at: new Date(now - 60000 * (i + 1)).toISOString() })
    localStorage.setItem('smm.dev.board.v1', JSON.stringify(list))
    window.__maxx.ctx.leaderboard.refresh(0)
  })
  await wait()
  await setRun({ score: 12000, reached: 'mw03', playTicks: 60 * 300 })
  await gameOver()
  s = await st()
  check(s.view === '' && s.ready, 'game over below the board: no name entry, the choice at once')
  await pic('gameover-not-on-board')
  await key('Enter')
  await step(20)
  await setRun({ score: 3000, reached: 'mw02', playTicks: 60 * 90 })
  await ev(() => window.__maxx.go('map'))
  await step(40)
  await key('Escape')
  await key('ArrowDown')
  await key('Enter')
  s = await st()
  check(s.state === 'offer' && s.view === 'notice', 'END RUN below the board: said kindly (' + s.view + ' ' + s.heading + ')')
  await step(40)
  await pic('map-end-run-not-on-board')
  await key('Enter')
  await step(30)
  check((await scene()) === 'title', 'then the title')

  /* ---------------- refused names, skip ---------------- */
  await ev(() => {
    window.__maxx.ctx.leaderboard.lastName = ''
  })
  await setRun({ score: 640000, reached: 'mw08', playTicks: 60 * 1500 })
  await gameOver()
  await calm()
  const calls0 = (await fake()).calls
  await type('sh1t')
  await key('Enter')
  s = await st()
  check(s.view === 'entry' && s.message === 'PLEASE PICK ANOTHER NAME.' && s.selected, 'a name the board refuses: caught here (' + s.message + ')')
  check((await fake()).calls === calls0, 'and never sent')
  await step(220)
  s = await st()
  check(s.message === 'PLEASE PICK ANOTHER NAME.' && !s.prefilled, 'still said 220 ticks later, not NOT YOU? (' + s.message + ')')
  await pic('entry-refused')
  await ev(() => {
    window.__maxxBoard.mode = 'refuse'
  })
  await type('zed')
  await key('Enter')
  await wait()
  await step(40)
  s = await st()
  check(s.view === 'entry' && s.message === 'PLEASE PICK ANOTHER NAME.', 'refused by the server: back to the field (' + s.view + ')')
  check((await lb()).lastName === '', 'a name the server refused is not filled in for the next player (' + (await lb()).lastName + ')')
  await ev(() => {
    window.__maxxBoard.mode = 'local'
  })
  // The arrows on the keyboard: Enter then presses the cell under the cursor (DEL deletes), it does not save.
  await type('bobx')
  for (let k = 0; k < 3; k++) await key('ArrowDown')
  await key('ArrowRight')
  s = await st()
  check(s.cell === 'DEL' && s.name === 'BOBX', 'typed BOBX, the arrows on DEL (' + s.cell + ')')
  await pic('entry-keyboard-pick')
  const callsPick = (await fake()).calls
  await key('Enter')
  s = await st()
  check(s.view === 'entry' && s.name === 'BOB' && (await fake()).calls === callsPick, 'Enter on DEL deletes, and saves nothing (' + s.view + ' ' + s.name + ')')
  await key('Escape')
  s = await st()
  check(s.view === 'skip', 'Esc: SKIP?')
  await pic('entry-skip')
  await key('Escape')
  check((await st()).view === 'entry', 'Esc again backs out')
  await key('Escape')
  await key('ArrowDown')
  await key('Enter')
  s = await st()
  check(s.view === '' && s.result === 'skipped' && s.ready, 'YES: skipped, the choice is up')
  await key('ArrowRight')
  await key('Enter')
  await step(30)

  /* ---------------- no connection, and the later send ---------------- */
  await ev(() => {
    window.__maxxBoard.mode = 'offline'
  })
  await setRun({ score: 700000, reached: 'mw07', playTicks: 60 * 1300 })
  await gameOver()
  await calm()
  await type('kay')
  await key('Enter')
  await wait()
  await step(40)
  s = await st()
  b = await lb()
  check(s.view === 'queued' && b.queued === 1, 'NO CONNECTION: kept on this PC (' + s.view + ', ' + b.queued + ' waiting)')
  await pic('entry-no-connection')
  await key('Enter')
  await key('ArrowRight')
  await key('Enter')
  await step(30)
  await ev(() => window.__maxx.go('title'))
  await step(80)
  await key('Enter')
  for (let k = 0; k < 6 && (await st()).labels[(await st()).index] !== 'LEADERBOARD'; k++) await key('ArrowDown')
  await key('Enter')
  await wait()
  await step(10)
  s = await st()
  check(s.state === 'board' && s.scope === 'week', 'LEADERBOARD opens on THIS WEEK')
  await pic('leaderboard-offline')
  await key('Escape')
  await ev(() => {
    window.__maxxBoard.mode = 'local'
  })
  await ev(() => window.__maxx.go('title'))
  await wait(200)
  await wait(200)
  b = await lb()
  check(b.queued === 0 && (await fake()).all.includes('KAY:700000:mw07:false'), 'back online, the title sent it (' + b.queued + ' waiting)')

  /* ---------------- too many posts in a row ---------------- */
  // The board answers, but this login has posted six in two minutes: kept, and said so truthfully.
  await ev(() => {
    window.__maxxBoard.mode = 'limit'
  })
  await setRun({ score: 800000, reached: 'mw06', playTicks: 60 * 900 })
  await gameOver()
  await calm()
  await type('ana')
  await key('Enter')
  await wait()
  await step(40)
  s = await st()
  b = await lb()
  check(s.view === 'queued' && s.heading === 'NOT JUST YET.' && b.state === 'ok' && b.queued === 1, 'too many in a row: NOT JUST YET., kept to send later (' + s.view + ' ' + s.heading + ', board ' + b.state + ')')
  await pic('entry-too-many')
  await key('Enter')
  await key('ArrowRight')
  await key('Enter')
  await step(30)
  await ev(() => {
    window.__maxxBoard.mode = 'local'
  })
  await ev(() => window.__maxx.go('title'))
  await wait(200)
  await wait(200)
  check((await lb()).queued === 0 && (await fake()).all.includes('ANA:800000:mw06:false'), 'and the next visit to the title sent it')

  /* ---------------- the ending ---------------- */
  await setRun({ score: 912000, reached: 'mw08', finished: true, playTicks: 60 * 3000 })
  await ev(() => window.__maxx.go('ending'))
  await step(10)
  for (let k = 0; k < 80 && (await st()).phase !== 'end'; k++) {
    await ev(() => window.__maxx.tap(['confirm']))
    await step(45)
  }
  await step(70)
  s = await st()
  check(s.phase === 'end', 'THE END')
  await pic('ending-the-end')
  await key('Enter')
  check((await st()).view === 'opening', 'leaving THE END with a press: the entry a moment later')
  await opened()
  s = await st()
  check(s.view === 'entry', 'leaving THE END: the name entry (' + s.view + ')')
  check(s.name === 'ANA' && s.selected, 'the last name typed here, filled in (' + s.name + ')')
  await calm()
  await type('ace')
  await key('Enter')
  await wait()
  await step(60)
  s = await st()
  check(s.view === 'saved' && s.rank.startsWith('#1 THIS WEEK'), 'saved, #1 (' + s.rank + ')')
  await pic('ending-saved-trophy')
  check((await fake()).all.includes('ACE:912000:mw08:true'), 'posted as a run that beat the game')
  await key('Enter')
  await step(30)
  check((await scene()) === 'title' && (await ev(() => window.__maxx.ctx.session.score)) === 0, 'then the title, a fresh run')

  /* ---------------- the title shows the board ---------------- */
  await step(60)
  s = await st()
  check(s.foot === 'TOP SCORE 0912000 ACE', 'PRESS START names the top score (' + s.foot + ')')
  await pic('title-top-score')
  await step(20 * 60)
  s = await st()
  check(s.state === 'attract' && s.page === 'week', 'the attract loop: THIS WEEK')
  await step(40)
  await pic('attract-week')
  await step(8 * 60)
  s = await st()
  check(s.state === 'attract' && s.page === 'all', 'then ALL TIME')
  await step(40)
  await pic('attract-all')
  await step(8 * 60)
  check((await st()).page === 'story', 'then the story')
  await tap('confirm')
  await step(20)
  check((await st()).state === 'press', 'a press on the story: PRESS START')
  // The board pages say PRESS START TO PLAY: Start there opens the menu at once.
  await step(20 * 60)
  check((await st()).page === 'week', 'the attract loop again: THIS WEEK')
  await key('Enter')
  check((await st()).state === 'menu', 'Enter on TOP 10 THIS WEEK: the menu, at once (' + (await st()).state + ')')
  await key('Escape')
  await step(60)
  check((await st()).state === 'press', 'Esc: PRESS START, and the loop does not come straight back')

  /* ---------------- the LEADERBOARD screen ---------------- */
  await key('Enter')
  for (let k = 0; k < 6 && (await st()).labels[(await st()).index] !== 'LEADERBOARD'; k++) await key('ArrowDown')
  await key('Enter')
  await wait()
  s = await st()
  check(s.state === 'board' && s.scope === 'week', 'LEADERBOARD: THIS WEEK')
  await pic('leaderboard-week')
  await key('ArrowRight')
  check((await st()).scope === 'all', 'right: ALL TIME')
  await pic('leaderboard-all')
  // The same stand-in pad as on the map, plugged in again.
  await ev(() => Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [window.__pad, null, null, null] }))
  await step(2)
  await btn(LB)
  check((await st()).scope === 'week', 'LB: THIS WEEK')
  await btn(RB)
  check((await st()).scope === 'all', 'RB: ALL TIME')
  await pic('leaderboard-pad')
  await btn(B)
  s = await st()
  check(s.state === 'menu' && s.labels[s.index] === 'LEADERBOARD', 'B: back to the menu, on LEADERBOARD')
  await ev(() => Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [null, null, null, null] }))

  /* ---------------- no board at all ---------------- */
  const url = new URL(page.url())
  url.searchParams.set('lb', 'off')
  url.searchParams.set('user', 'boardoff')
  await page.goto(url.toString(), { waitUntil: 'load' })
  await page.waitForFunction('window.__maxx && window.__maxx.ready === true', { timeout: 30000 })
  // This reload is the check's own doing: tell shot.mjs this is the game to watch now.
  await ev(() => {
    window.__maxxRun = window.__maxx.handle
  })
  await install(maxx)
  await step(80)
  b = await lb()
  check(!b.available, 'lb=off: no board')
  s = await st()
  check(!s.foot?.startsWith('TOP SCORE'), 'no TOP SCORE (' + s.foot + ')')
  await key('Enter')
  s = await st()
  check(!s.labels.includes('LEADERBOARD'), 'no LEADERBOARD in the menu ' + JSON.stringify(s.labels))
  await key('Escape')
  await step(20 * 60 + 10)
  s = await st()
  check(s.state === 'attract' && s.page === 'story', 'the attract loop is the story alone (' + s.page + ')')
  await tap('left')
  await setRun({ score: 41250, reached: 'mw05', playTicks: 60 * 754 })
  await gameOver()
  s = await st()
  check(s.view === '' && s.ready && !s.text, 'game over: no name entry, the choice at once')
  await pic('gameover-no-board')
  await key('Enter')
  await step(30)
  await setRun({ score: 41250, reached: 'mw05' })
  await step(40)
  s = await st()
  check(s.prompt?.endsWith('{cancel} TITLE'), 'the map bar says TITLE (' + s.prompt + ')')
  await key('Escape')
  await step(30)
  check((await scene()) === 'title', 'cancel on the map goes straight to the title')

  const errors = await ev(() => Array.from(window.__maxx.errors))
  check(errors.length === 0, 'no scene errors ' + JSON.stringify(errors))
  const bad = logs.filter((l) => /^(warn|error|warning)/.test(l) && !l.includes('problem(s) in audio/songs'))
  check(bad.length === 0, 'no console warnings or errors ' + JSON.stringify(bad.slice(0, 5)))
  say(problems.length ? `PROBLEMS (${problems.length}):\n  ` + problems.join('\n  ') : 'ALL CHECKS PASSED')
  writeFileSync(path.join(OUT, 'report.txt'), report.join('\n') + '\n')
  if (problems.length) throw new Error(problems.length + ' checks failed')
}
