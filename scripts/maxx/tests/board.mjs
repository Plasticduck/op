// The company leaderboard's game side, on the real scenes with a stand-in shell (nothing is
// drawn) and a stand-in board: every place a run is offered (game over, the ending, END RUN on
// the map, NEW GAME over a run left behind), the name entry on the controller and the keyboard,
// the name filled in from last time, skip, a name the server refuses, no connection and the
// later send, a run that misses the board, never the same run twice, and no board at all.
// Then what the office PC needs: the name from last time never saved by a press meant for the
// screen before (or by mashing), an entry left alone closing by itself, Enter after the arrows
// pressing the cell, a refused name staying refused, the queue shared by two tabs (each run sent
// once, none lost), a post surviving a fetch already out, a removed score leaving by itself,
// "yours" meaning the last score, too many posts in a row said as such, START on the attract
// boards, and TOP SCORE clear of the sound note. Also the play scene's record of the run
// (reached, finished, playTicks).
//   node scripts/maxx/tests/board.mjs [--only <text>]
// The tests wait on the board's promises, so they run here one by one (not through t.test).
import { readdirSync } from 'node:fs'
import { suite } from '../lib/testkit.mjs'
import { ASSETS_DIR } from '../paths.mjs'

const t = await suite('board')
const { createLeaderboard, noLeaderboard } = await t.loadModule('engine/leaderboard.ts')
const { createSave } = await t.loadModule('engine/save.ts')
const { measureText } = await t.loadModule('engine/text.ts')
const { CHOICE_IDLE, createGameOverScene } = await t.loadModule('scenes/gameover.ts')
const { createEndingScene } = await t.loadModule('scenes/ending.ts')
const { createMapScene } = await t.loadModule('scenes/map.ts')
const { MENU_FOOT, createTitleScene, footY } = await t.loadModule('scenes/title.ts')
const { FOR_SOUND } = await t.loadModule('scenes/title/kit.ts')
const { createPlayScene } = await t.loadModule('scenes/play.ts')
const { ENTRY_GAP, ENTRY_IDLE, ENTRY_TOP, cellRect, GRID_ROWS } = await t.loadModule('scenes/shared/nameEntry.ts')
const { VIEW_H, VIEW_W } = await t.loadModule('contract.ts')
const levels = await t.loadModule('levels/index.ts')

const atlases = {}
for (const f of readdirSync(ASSETS_DIR).filter((f) => f.endsWith('.atlas.ts'))) {
  const { atlas } = await t.loadModule('assets/' + f)
  atlases[atlas.name] = atlas
}
const frameOf = (name) => {
  const i = name.indexOf('/')
  return atlases[name.slice(0, i)]?.frames[name.slice(i + 1)] ?? null
}
const sprites = {
  has: (name) => !!frameOf(name),
  draw() {},
  frame: frameOf,
  source: () => null,
  anim: (a, name) => (atlases[a]?.anims?.[name] ?? []).map((f) => a + '/' + f),
  atlas: (name) => atlases[name] ?? null,
}

/** A board that answers like the app's: best first, ties to the earlier post; `mode` switches it. */
function fakeApi(seed = []) {
  const api = {
    mode: 'ok',
    list: seed.map((e, i) => ({ id: 'seed' + i, finished: false, level: 'mw03', at: new Date(Date.now() - 1000 * (60 - i)).toISOString(), ...e })),
    posts: 0,
    async top(scope, limit) {
      if (api.mode === 'offline') throw Object.assign(new Error('offline'), { code: 'offline' })
      return [...api.list].sort((a, b) => b.score - a.score || (a.at < b.at ? -1 : 1)).slice(0, limit)
    },
    async submit(run) {
      if (api.mode === 'offline') throw Object.assign(new Error('offline'), { code: 'offline' })
      if (api.mode === 'refuse') throw Object.assign(new Error('name'), { code: 'name' })
      if (api.mode === 'limit') throw Object.assign(new Error('limit'), { code: 'limit' })
      api.posts++
      const e = { id: 'p' + api.posts, name: run.name, score: run.score, level: run.level, finished: run.finished, at: new Date().toISOString() }
      api.list.push(e)
      const { id: _id, ...posted } = run
      api.last = posted
      api.lastId = _id
      for (const fn of api.listeners) fn()
      return e
    },
    listeners: new Set(),
    watch(fn) {
      api.listeners.add(fn)
      return () => api.listeners.delete(fn)
    },
    /** A change somewhere else (another PC, an Admin in the panel): the realtime notice. */
    notify() {
      for (const fn of api.listeners) fn()
    },
  }
  return api
}
const tenAbove = (score) => Array.from({ length: 10 }, (_, i) => ({ name: 'P' + i, score: score + 1000 * (10 - i) }))

const settle = () => new Promise((r) => setTimeout(r, 5))

/** A stand-in for the shell's GameCtx with a real cached leaderboard over `api` (null: no board). */
async function shell(api, opts = {}) {
  const stored = new Map()
  const storage = { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, v), removeItem: (k) => stored.delete(k) }
  const heard = []
  const audio = new Proxy({ locked: false }, { get: (o, k) => (k in o ? o[k] : (...a) => void heard.push(String(k) + ':' + String(a[0]))) })
  const input = {
    device: opts.device ?? 'gamepad',
    gamepadConnected: true,
    textMode: false,
    typed: '',
    tap: null,
    shoulder: 0,
    setTextMode(on) {
      input.textMode = !!on
    },
    rumble() {},
    setRumbleEnabled() {},
    glyph: () => 'pad_a',
    touchUsed() {},
    poll() {},
    destroy() {},
  }
  const lb = api ? createLeaderboard(api, { userId: 'boardtest' }) : noLeaderboard()
  const game = {
    audio,
    input,
    sprites,
    leaderboard: lb,
    save: createSave('board', storage, null),
    session: t.freshSession(opts.session),
    tick: 0,
    debug: !!opts.debug,
    gone: [],
    go(id, params = {}) {
      game.gone.push([id, params])
    },
    transitioning: false,
    toggleFullscreen() {},
    fullscreen: false,
    resetSession() {
      Object.assign(game.session, t.freshSession())
    },
    autoPause: false,
    fps: 60,
    irisAt() {},
    muted: false,
    setMuted() {},
    applySettings() {},
    heard,
  }
  if (api) {
    lb.refresh()
    await settle()
  }
  return game
}

/** Ticks of a scene: `held` each tick, with optional typed text and a tap on the first. */
function run(scene, game, frame, held, ticks = 1, extra = {}) {
  for (let i = 0; i < ticks; i++) {
    game.input.typed = i === 0 ? (extra.typed ?? '') : ''
    game.input.tap = i === 0 ? (extra.tap ?? null) : null
    scene.update(game, frame(typeof held === 'function' ? held(i) : held, { device: game.input.device }))
  }
  game.input.typed = ''
  game.input.tap = null
}
/** One press: down a tick, up a tick. */
function press(scene, game, frame, actions, extra) {
  run(scene, game, frame, actions, 1, extra)
  run(scene, game, frame, [], 1)
}
const goneTo = (game, id) => game.gone.find((g) => g[0] === id)

/** The game over scene, run to the moment its choice (or the name entry) is up. */
function gameOver(game, frame) {
  const go = createGameOverScene()
  go.enter(game, { from: 'mw04' })
  run(go, game, frame, [], 90)
  return go
}
/** Through the name entry's opening moment and its calm (A, B, Menu, Enter and Esc ignored until then). */
const calm = (scene, game, frame) => run(scene, game, frame, [], 100)
/** Through the moment after a press before the name entry comes up (open's delay). */
function throughOpening(scene, entry, game, frame) {
  for (let i = 0; i <= ENTRY_GAP && entry.view === 'opening'; i++) run(scene, game, frame, [], 1)
}

const results = []
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1].toLowerCase() : null
async function test(title, fn) {
  if (only && !title.toLowerCase().includes(only)) return
  try {
    await fn()
    results.push(true)
    console.log(`PASS  board: ${title}`)
  } catch (err) {
    results.push(false)
    console.log(`FAIL  board: ${title}\n      ${String(err && err.stack ? err.stack : err).split('\n').slice(0, 6).join('\n      ')}`)
  }
}

const RUN = { score: 41250, reached: 'mw05', playTicks: 60 * 754 }

/* Game over */

await test('game over: a score that makes the board asks for a name, on the controller', async () => {
  const api = fakeApi(tenAbove(RUN.score).slice(0, 4))
  const game = await shell(api, { session: { ...RUN } })
  const frame = t.makeInput()
  const go = gameOver(game, frame)
  t.eq(go.entry.view, 'entry', 'the name entry is up')
  t.ok(!go.ready, 'the choice waits for it')
  t.eq(go.entry.heading, 'NEW HIGH SCORE!', 'heading')
  t.eq(go.entry.rank, '#5 THIS WEEK   #5 ALL TIME', 'where it lands')
  t.ok(game.input.textMode, 'the keyboard types while it is up')
  t.eq(go.entry.cell, 'A', 'no name from before: the cursor on A')
  calm(go, game, frame)
  // R: one row down, four right. A types it. Then A, then B deletes one, then M by walking left.
  press(go, game, frame, ['down'])
  for (let i = 0; i < 4; i++) press(go, game, frame, ['right'])
  t.eq(go.entry.cell, 'R', 'the D-pad walks the grid')
  press(go, game, frame, ['jump', 'confirm'])
  press(go, game, frame, ['up'])
  for (let i = 0; i < 4; i++) press(go, game, frame, ['left'])
  t.eq(go.entry.cell, 'A', 'back on A')
  press(go, game, frame, ['jump', 'confirm'])
  press(go, game, frame, ['jump', 'confirm'])
  t.eq(go.entry.name, 'RAA', 'typed with A')
  press(go, game, frame, ['spray', 'cancel'])
  t.eq(go.entry.name, 'RA', 'B deletes the last letter')
  press(go, game, frame, ['left'])
  t.eq(go.entry.cell, 'M', 'left from A wraps round to M')
  press(go, game, frame, ['jump', 'confirm'])
  press(go, game, frame, ['pause', 'confirm'])
  t.eq(go.entry.cell, 'OK', 'Menu jumps to OK')
  t.eq(go.entry.name, 'RAM', 'and types nothing')
  press(go, game, frame, ['pause', 'confirm'])
  t.eq(go.entry.view, 'saving', 'a second Menu saves')
  press(go, game, frame, ['pause', 'confirm'])
  await settle()
  run(go, game, frame, [], 40)
  t.eq(go.entry.view, 'saved', 'SAVED!')
  t.eq(api.posts, 1, 'posted once, the extra presses meant nothing')
  t.eq(JSON.stringify(api.last), JSON.stringify({ name: 'RAM', score: 41250, level: 'mw05', finished: false, seconds: 754 }), 'the run as posted')
  t.eq(go.entry.rank, '#5 THIS WEEK   #5 ALL TIME', 'its rank')
  t.ok(game.leaderboard.mine.has('p1'), 'the row is marked as this page’s')
  t.eq(game.leaderboard.lastName, 'RAM', 'the name is remembered on this PC')
  t.ok(!game.input.textMode, 'the keyboard stops typing')
  run(go, game, frame, [], 30)
  press(go, game, frame, ['jump', 'confirm'])
  t.eq(go.entry.view, '', 'a press closes the board')
  t.eq(go.entry.result, 'saved', 'saved')
  t.ok(go.ready, 'the choice is up')
  t.eq(go.index, 0, 'on CONTINUE')
  run(go, game, frame, [], 2)
  press(go, game, frame, ['jump', 'confirm'])
  t.ok(goneTo(game, 'map'), 'CONTINUE goes to the map')
  t.eq(game.session.score, 0, 'with a fresh run')
})

await test('game over: the keyboard types (Z, X, M and F among the letters), Backspace deletes, Enter saves', async () => {
  const api = fakeApi()
  const game = await shell(api, { session: { ...RUN }, device: 'keyboard' })
  const frame = t.makeInput()
  const go = gameOver(game, frame)
  calm(go, game, frame)
  run(go, game, frame, [], 1, { typed: 'mazxf' })
  t.eq(go.entry.name, 'MAZXF', 'typed, in capitals')
  run(go, game, frame, [], 1, { typed: '\b\b\b' })
  run(go, game, frame, [], 1, { typed: ' o’ b.' })
  t.eq(go.entry.name, "MA O' B.", 'space, apostrophe (a curly one too) and the dot')
  run(go, game, frame, [], 1, { typed: '!' })
  t.eq(go.entry.name, "MA O' B.", 'a character the board has not is not typed')
  run(go, game, frame, ['pause', 'confirm'], 1, { typed: '\n' })
  t.eq(go.entry.view, 'saving', 'Enter saves')
  await settle()
  run(go, game, frame, [], 40)
  t.eq(go.entry.view, 'saved', 'saved')
  t.eq(api.last.name, "MA O' B.", 'as typed')
})

await test('game over: the name from last time is filled in, selected, with the cursor on OK', async () => {
  const api = fakeApi()
  const game = await shell(api, { session: { ...RUN } })
  game.leaderboard.lastName = 'TINA R.'
  const frame = t.makeInput()
  const go = gameOver(game, frame)
  t.eq(go.entry.name, 'TINA R.', 'filled in')
  t.ok(go.entry.selected, 'selected')
  t.eq(go.entry.cell, 'OK', 'cursor on OK')
  // A player still mashing A through GAME OVER does not save it at once.
  run(go, game, frame, (i) => (i % 6 === 0 ? ['jump', 'confirm'] : []), 30)
  t.eq(go.entry.view, 'entry', 'a mash in the first moments saves nothing')
  calm(go, game, frame)
  press(go, game, frame, ['jump', 'confirm'])
  t.eq(go.entry.view, 'saving', 'one press of A saves the returning player')
  await settle()
  run(go, game, frame, [], 40)
  t.eq(api.last.name, 'TINA R.', 'under that name')
})

await test('game over: a new player types over the name from last time, or B clears it at once', async () => {
  const api = fakeApi()
  const game = await shell(api, { session: { ...RUN }, device: 'keyboard' })
  game.leaderboard.lastName = 'TINA R.'
  const frame = t.makeInput()
  const go = gameOver(game, frame)
  calm(go, game, frame)
  run(go, game, frame, [], 1, { typed: 'bo' })
  t.eq(go.entry.name, 'BO', 'typing replaces the selected name')
  const game2 = await shell(api, { session: { ...RUN, score: 50000 } })
  game2.leaderboard.lastName = 'TINA R.'
  const go2 = gameOver(game2, frame)
  calm(go2, game2, frame)
  press(go2, game2, frame, ['spray', 'cancel'])
  t.eq(go2.entry.name, '', 'B clears the whole selected name')
  t.eq(go2.entry.cell, 'A', 'and the cursor goes from OK back to A')
  t.eq(go2.entry.view, 'entry', 'and does not ask to skip')
})

await test('game over: buttons held from the level type nothing until let go', async () => {
  const game = await shell(fakeApi(), { session: { ...RUN } })
  const frame = t.makeInput()
  const go = createGameOverScene()
  go.enter(game, { from: 'mw04' })
  run(go, game, frame, ['jump', 'confirm', 'right'], 130)
  t.eq(go.entry.view, 'entry', 'the entry is up')
  t.eq(go.entry.name, '', 'A held all along typed nothing')
  t.eq(go.entry.cell, 'A', 'and right held all along moved nothing')
  calm(go, game, frame)
  press(go, game, frame, ['jump', 'confirm'])
  t.eq(go.entry.name, 'A', 'a fresh press types')
})

await test('game over: a name the board refuses is caught before sending, and one the server refuses after', async () => {
  const api = fakeApi()
  const game = await shell(api, { session: { ...RUN }, device: 'keyboard' })
  const frame = t.makeInput()
  const go = gameOver(game, frame)
  calm(go, game, frame)
  run(go, game, frame, [], 1, { typed: 'sh1t' })
  run(go, game, frame, ['pause', 'confirm'], 1, { typed: '\n' })
  t.eq(go.entry.view, 'entry', 'still on the entry')
  t.eq(go.entry.message, 'PLEASE PICK ANOTHER NAME.', 'refused here')
  t.ok(go.entry.selected, 'the name selected, so typing replaces it')
  t.eq(api.posts, 0, 'nothing sent')
  api.mode = 'refuse'
  run(go, game, frame, [], 1, { typed: 'ann' })
  run(go, game, frame, [], 1)
  run(go, game, frame, ['pause', 'confirm'], 1, { typed: '\n' })
  await settle()
  run(go, game, frame, [], 40)
  t.eq(go.entry.view, 'entry', 'back to the entry')
  t.eq(go.entry.message, 'PLEASE PICK ANOTHER NAME.', 'refused by the server')
  t.eq(game.leaderboard.queued, 0, 'a refused name is not kept to send later')
})

await test('game over: no connection keeps the score, says so, and a later look at the board sends it', async () => {
  const api = fakeApi()
  const game = await shell(api, { session: { ...RUN }, device: 'keyboard' })
  api.mode = 'offline'
  const frame = t.makeInput()
  const go = gameOver(game, frame)
  calm(go, game, frame)
  run(go, game, frame, [], 1, { typed: 'kay' })
  run(go, game, frame, ['pause', 'confirm'], 1, { typed: '\n' })
  await settle()
  run(go, game, frame, [], 40)
  t.eq(go.entry.view, 'queued', 'NO CONNECTION')
  t.eq(game.leaderboard.queued, 1, 'one score waiting')
  run(go, game, frame, [], 300)
  t.eq(go.entry.view, '', 'it goes on by itself after a few seconds')
  t.eq(go.entry.result, 'queued', 'queued')
  api.mode = 'ok'
  game.leaderboard.refresh(0)
  await settle()
  await settle()
  t.eq(game.leaderboard.queued, 0, 'sent once the board answers')
  t.ok(api.list.some((e) => e.name === 'KAY' && e.score === RUN.score), 'and it is on the board')
})

await test('game over: B on an empty name asks SKIP?, NO goes back, YES skips and posts nothing', async () => {
  const api = fakeApi()
  const game = await shell(api, { session: { ...RUN } })
  const frame = t.makeInput()
  const go = gameOver(game, frame)
  calm(go, game, frame)
  press(go, game, frame, ['spray', 'cancel'])
  t.eq(go.entry.view, 'skip', 'SKIP?')
  press(go, game, frame, ['jump', 'confirm'])
  t.eq(go.entry.view, 'entry', 'NO (under the cursor) goes back')
  press(go, game, frame, ['spray', 'cancel'])
  press(go, game, frame, ['down'])
  press(go, game, frame, ['jump', 'confirm'])
  t.eq(go.entry.view, '', 'YES')
  t.eq(go.entry.result, 'skipped', 'skipped')
  t.eq(api.posts, 0, 'nothing posted')
  t.ok(go.ready, 'the choice is up')
  // The same run, back on game over (a check jumping scenes): never offered twice.
  const again = gameOver(game, frame)
  t.eq(again.entry.view, '', 'not offered again')
})

await test('game over: Esc asks to skip on the keyboard, a second Esc backs out of the question', async () => {
  const game = await shell(fakeApi(), { session: { ...RUN }, device: 'keyboard' })
  const frame = t.makeInput()
  const go = gameOver(game, frame)
  calm(go, game, frame)
  run(go, game, frame, [], 1, { typed: 'jo' })
  run(go, game, frame, ['pause', 'cancel'], 1, { typed: '\x1b' })
  t.eq(go.entry.view, 'skip', 'Esc asks, even with a name typed')
  t.eq(go.entry.name, 'JO', 'and deleted nothing')
  run(go, game, frame, [], 1)
  run(go, game, frame, ['pause', 'cancel'], 1, { typed: '\x1b' })
  t.eq(go.entry.view, 'entry', 'Esc again backs out')
})

await test('game over: a score under every board says where the board starts, and asks nothing', async () => {
  const game = await shell(fakeApi(tenAbove(50000)), { session: { ...RUN } })
  const frame = t.makeInput()
  const go = gameOver(game, frame)
  t.eq(go.entry.view, '', 'no name entry')
  t.ok(go.ready, 'the choice is up at once')
})

await test('game over: a run that saw only the sandbox, or scored nothing, is not offered', async () => {
  const game = await shell(fakeApi(), { session: { ...RUN, reached: '' } })
  const frame = t.makeInput()
  t.eq(gameOver(game, frame).entry.view, '', 'no level: nothing')
  const game2 = await shell(fakeApi(), { session: { ...RUN, score: 0 } })
  t.eq(gameOver(game2, frame).entry.view, '', 'no score: nothing')
})

await test('touch: a tap on a letter types it, a tap on OK saves', async () => {
  const api = fakeApi()
  const game = await shell(api, { session: { ...RUN }, device: 'touch' })
  const frame = t.makeInput()
  const go = gameOver(game, frame)
  calm(go, game, frame)
  const at = (label) => {
    const i = label === 'OK' ? GRID_ROWS.length * 13 + 2 : GRID_ROWS.join('').indexOf(label)
    const r = cellRect(i, ENTRY_TOP)
    return { x: r.x + r.w / 2, y: r.y + r.h / 2 }
  }
  for (const ch of 'ZOE') press(go, game, frame, [], { tap: at(ch) })
  t.eq(go.entry.name, 'ZOE', 'tapped')
  press(go, game, frame, [], { tap: at('OK') })
  t.eq(go.entry.view, 'saving', 'OK saves')
  await settle()
  run(go, game, frame, [], 40)
  t.eq(api.last.name, 'ZOE', 'posted')
})

/* The map */

await test('map: cancel with a score asks; END RUN offers the run, then a fresh run and the title', async () => {
  const api = fakeApi()
  const game = await shell(api, { session: { ...RUN } })
  game.save.record('mw01').cleared = true
  game.save.data.unlocked = 2
  game.save.commit()
  const frame = t.makeInput()
  const map = createMapScene()
  map.enter(game, {})
  t.ok(map.state().bar.prompt.endsWith('{cancel} END RUN'), `the bar says how (${map.state().bar.prompt})`)
  press(map, game, frame, ['spray', 'cancel'])
  t.eq(map.state().phase, 'ask', 'a question, not the title')
  t.eq(map.state().ask.index, 0, 'KEEP PLAYING under the cursor')
  press(map, game, frame, ['spray', 'cancel'])
  t.eq(map.state().phase, 'idle', 'B again: back on the map')
  press(map, game, frame, ['spray', 'cancel'])
  press(map, game, frame, ['down'])
  press(map, game, frame, ['jump', 'confirm'])
  t.eq(map.state().phase, 'offer', 'END RUN')
  t.eq(map.state().entry, 'opening', 'the name entry, a moment after the press that chose END RUN')
  throughOpening(map, map.entry, game, frame)
  t.eq(map.state().entry, 'entry', 'the name entry')
  calm(map, game, frame)
  for (const _ of [1, 2]) press(map, game, frame, ['jump', 'confirm'])
  press(map, game, frame, ['pause', 'confirm'])
  press(map, game, frame, ['pause', 'confirm'])
  await settle()
  run(map, game, frame, [], 40)
  t.eq(map.state().entry, 'saved', 'saved')
  t.eq(api.last.name, 'AA', 'as typed')
  run(map, game, frame, [], 30)
  press(map, game, frame, ['jump', 'confirm'])
  t.ok(goneTo(game, 'title'), 'to the title')
  t.eq(game.session.score, 0, 'a fresh run')
})


await test('map: TITLE SCREEN keeps the run for CONTINUE; no score, or no board, goes straight to the title', async () => {
  const game = await shell(fakeApi(), { session: { ...RUN } })
  const frame = t.makeInput()
  const map = createMapScene()
  map.enter(game, {})
  press(map, game, frame, ['spray', 'cancel'])
  press(map, game, frame, ['down'])
  press(map, game, frame, ['down'])
  t.eq(map.state().ask.index, 2, 'TITLE SCREEN')
  press(map, game, frame, ['jump', 'confirm'])
  t.ok(goneTo(game, 'title'), 'the title')
  t.eq(game.session.score, RUN.score, 'the run kept')
  for (const [api, session, what] of [[fakeApi(), { ...RUN, score: 0 }, 'no score'], [null, { ...RUN }, 'no board']]) {
    const g = await shell(api, { session })
    const m = createMapScene()
    m.enter(g, {})
    t.ok(m.state().bar.prompt.endsWith('{cancel} TITLE'), `${what}: the bar says TITLE`)
    press(m, g, frame, ['spray', 'cancel'])
    t.ok(goneTo(g, 'title'), `${what}: cancel goes to the title`)
  }
})

await test('map: END RUN with a score under the board says so kindly, then the title', async () => {
  const api = fakeApi(tenAbove(50000))
  const game = await shell(api, { session: { ...RUN } })
  const frame = t.makeInput()
  const map = createMapScene()
  map.enter(game, {})
  press(map, game, frame, ['spray', 'cancel'])
  press(map, game, frame, ['down'])
  press(map, game, frame, ['jump', 'confirm'])
  t.eq(map.state().entry, 'notice', 'NICE RUN!, and where the board starts')
  run(map, game, frame, [], 40)
  press(map, game, frame, ['jump', 'confirm'])
  t.ok(goneTo(game, 'title'), 'a press, and the title')
  t.eq(api.posts, 0, 'nothing posted')
  t.eq(game.session.score, 0, 'a fresh run')
})

/* The title */

function toMenu(title, game, frame) {
  title.enter(game, {})
  press(title, game, frame, ['jump', 'confirm'])
}

await test('title: NEW GAME over a run left behind offers it first, then starts the new game', async () => {
  const api = fakeApi()
  const game = await shell(api, { session: { ...RUN } })
  const frame = t.makeInput()
  const title = createTitleScene()
  toMenu(title, game, frame)
  t.eq(JSON.stringify(title.labels), JSON.stringify(['NEW GAME', 'LEADERBOARD', 'HOW TO PLAY', 'OPTIONS']), 'LEADERBOARD in the menu')
  press(title, game, frame, ['jump', 'confirm'])
  t.eq(title.state, 'offer', 'the last run first')
  throughOpening(title, title.entry, game, frame)
  t.eq(title.entry.view, 'entry', 'its name entry')
  calm(title, game, frame)
  press(title, game, frame, ['jump', 'confirm'])
  press(title, game, frame, ['pause', 'confirm'])
  press(title, game, frame, ['pause', 'confirm'])
  await settle()
  run(title, game, frame, [], 40)
  run(title, game, frame, [], 30)
  press(title, game, frame, ['jump', 'confirm'])
  t.ok(goneTo(game, 'map'), 'then the new game')
  t.eq(game.session.score, 0, 'fresh')
  t.eq(api.posts, 1, 'the last run posted')
})

await test('title: NEW GAME YES (erase) offers the run after the question, NO keeps both', async () => {
  const api = fakeApi()
  const game = await shell(api, { session: { ...RUN } })
  game.save.record('mw01').cleared = true
  game.save.data.unlocked = 2
  game.save.commit()
  const frame = t.makeInput()
  const title = createTitleScene()
  toMenu(title, game, frame)
  t.eq(title.labels[0], 'CONTINUE', 'CONTINUE first')
  press(title, game, frame, ['down'])
  press(title, game, frame, ['jump', 'confirm'])
  t.eq(title.state, 'ask', 'START A NEW GAME?')
  press(title, game, frame, ['jump', 'confirm'])
  t.eq(title.state, 'menu', 'NO: back, nothing offered')
  t.eq(game.session.score, RUN.score, 'the run still there')
  press(title, game, frame, ['jump', 'confirm'])
  press(title, game, frame, ['down'])
  press(title, game, frame, ['jump', 'confirm'])
  t.eq(title.state, 'offer', 'YES: the last run offered')
  calm(title, game, frame)
  press(title, game, frame, ['spray', 'cancel'])
  press(title, game, frame, ['down'])
  press(title, game, frame, ['jump', 'confirm'])
  t.ok(goneTo(game, 'map'), 'skipped: the new game starts')
  t.ok(!game.save.data.levels.mw01?.cleared, 'and the save was erased')
})

await test('title: the attract loop shows THIS WEEK and ALL TIME before the story; PRESS START names the top score', async () => {
  const game = await shell(fakeApi([{ name: 'TINA R.', score: 412300 }]))
  const frame = t.makeInput()
  const title = createTitleScene()
  title.enter(game, {})
  await settle()
  run(title, game, frame, [], 2)
  t.eq(title.foot, 'TOP SCORE 0412300 TINA R.', 'the company best at the foot')
  const seen = []
  for (let i = 0; i < 60 * 70 && seen.length < 5; i++) {
    run(title, game, frame, [], 1)
    const page = title.state === 'attract' ? title.page : title.state
    if (seen[seen.length - 1] !== page) seen.push(page)
  }
  t.eq(JSON.stringify(seen), JSON.stringify(['press', 'week', 'all', 'story', 'press']), 'the loop')
  const off = await shell(null)
  const plain = createTitleScene()
  plain.enter(off, {})
  const seen2 = []
  for (let i = 0; i < 60 * 40 && seen2.length < 3; i++) {
    run(plain, off, frame, [], 1)
    const page = plain.state === 'attract' ? plain.page : plain.state
    if (seen2[seen2.length - 1] !== page) seen2.push(page)
  }
  t.eq(JSON.stringify(seen2), JSON.stringify(['press', 'story', 'press']), 'no board: the story alone, as before')
  t.ok(!plain.labels.includes('LEADERBOARD'), 'and no LEADERBOARD')
})

await test('title: the LEADERBOARD screen switches boards with left and right (and LB, RB) and goes back', async () => {
  const game = await shell(fakeApi([{ name: 'TINA R.', score: 412300 }]))
  const frame = t.makeInput()
  const title = createTitleScene()
  toMenu(title, game, frame)
  press(title, game, frame, ['down'])
  press(title, game, frame, ['jump', 'confirm'])
  t.eq(title.state, 'board', 'LEADERBOARD opens')
  t.eq(title.board.scope, 'week', 'on THIS WEEK')
  press(title, game, frame, ['right'])
  t.eq(title.board.scope, 'all', 'right: ALL TIME')
  game.input.shoulder = -1
  run(title, game, frame, [], 1)
  game.input.shoulder = 0
  t.eq(title.board.scope, 'week', 'LB: THIS WEEK')
  press(title, game, frame, ['spray', 'cancel'])
  t.eq(title.state, 'menu', 'B goes back')
  t.eq(title.labels[title.index], 'LEADERBOARD', 'onto its row')
})

/* The ending */

await test('the ending: beating the game offers the run at the end, then a fresh run and the title', async () => {
  const api = fakeApi()
  const game = await shell(api, { session: { ...RUN, reached: 'mw08', finished: true, score: 512000 } })
  const frame = t.makeInput()
  const end = createEndingScene()
  end.enter(game, {})
  for (let i = 0; i < 6000 && end.phase !== 'end'; i++) run(end, game, frame, i % 50 === 0 ? ['jump', 'confirm'] : [], 1)
  t.eq(end.phase, 'end', 'THE END')
  run(end, game, frame, [], 60)
  press(end, game, frame, ['jump', 'confirm'])
  throughOpening(end, end.entry, game, frame)
  t.eq(end.entry.view, 'entry', 'the name entry over THE END')
  t.ok(!goneTo(game, 'title'), 'the title waits')
  calm(end, game, frame)
  press(end, game, frame, ['jump', 'confirm'])
  press(end, game, frame, ['pause', 'confirm'])
  press(end, game, frame, ['pause', 'confirm'])
  await settle()
  run(end, game, frame, [], 40)
  t.eq(JSON.stringify([api.last.level, api.last.finished]), JSON.stringify(['mw08', true]), 'posted as a finished run (the trophy)')
  run(end, game, frame, [], 30)
  press(end, game, frame, ['jump', 'confirm'])
  t.ok(goneTo(game, 'title'), 'then the title')
  t.eq(JSON.stringify([game.session.score, game.session.reached, game.session.finished]), JSON.stringify([0, '', false]), 'a fresh run')
})

await test('the ending with no board: straight to the title as before, the run over', async () => {
  const game = await shell(null, { session: { ...RUN, reached: 'mw08', finished: true } })
  const frame = t.makeInput()
  const end = createEndingScene()
  end.enter(game, {})
  for (let i = 0; i < 6000 && !game.gone.length; i++) run(end, game, frame, i % 50 === 0 ? ['jump', 'confirm'] : [], 1)
  t.ok(goneTo(game, 'title'), 'the title')
  t.eq(game.session.score, 0, 'the run is over')
})

/* The name from last time is one press from being saved: that press must be meant */

/** Game over with the name from last time, A pressed at tick 40 to hurry it, then held `second` `gap` ticks after it. */
async function hurryThen(gap, opts = {}) {
  const api = fakeApi()
  const device = opts.device ?? 'gamepad'
  const game = await shell(api, { session: { ...RUN }, device })
  game.leaderboard.lastName = 'TINA R.'
  const frame = t.makeInput()
  const go = createGameOverScene()
  go.enter(game, { from: 'mw04' })
  run(go, game, frame, [], 40)
  const keys = device === 'keyboard' ? ['pause', 'confirm'] : ['jump', 'confirm']
  // GAME OVER is not a text field: Enter there is only pause and confirm.
  press(go, game, frame, keys)
  run(go, game, frame, [], gap - 2)
  // The same button again, in the rhythm of A to hurry, A for CONTINUE (before the board).
  press(go, game, frame, keys, device === 'keyboard' ? { typed: '\n' } : {})
  run(go, game, frame, [], 120)
  await settle()
  return { api, game, go, frame }
}

await test('game over: A to hurry it, then A again a moment later, saves nothing under the name from last time', async () => {
  for (const gap of [15, 20, 25, 30, 45, 60, 75, 90]) {
    const { api, go } = await hurryThen(gap)
    t.eq(api.posts, 0, `A, then A ${gap} ticks later: nothing posted`)
    t.eq(`${go.entry.view} ${go.entry.name} ${go.entry.cell}`, 'entry TINA R. OK', `and the name waits, on OK (${gap})`)
  }
  // Waited for, and meant: one press still saves the returning player.
  const { api, game, go, frame } = await hurryThen(30)
  t.ok(!go.entry.calm, 'the calm is over: OK lit')
  press(go, game, frame, ['jump', 'confirm'])
  t.eq(go.entry.view, 'saving', 'one press of A after a moment saves')
  await settle()
  run(go, game, frame, [], 40)
  t.eq(api.last?.name, 'TINA R.', 'under the name from last time')
})

await test('game over on the keyboard: Enter to hurry it, then Enter again, saves nothing under the name from last time', async () => {
  for (const gap of [30, 60]) {
    const { api, go } = await hurryThen(gap, { device: 'keyboard' })
    t.eq(api.posts, 0, `Enter, then Enter ${gap} ticks later: nothing posted`)
    t.eq(go.entry.name, 'TINA R.', 'the name waits')
  }
})

await test('game over: the entry comes up a moment after the press that hurried it, dim until the presses stop', async () => {
  const game = await shell(fakeApi(), { session: { ...RUN } })
  game.leaderboard.lastName = 'TINA R.'
  const frame = t.makeInput()
  const go = createGameOverScene()
  go.enter(game, { from: 'mw04' })
  run(go, game, frame, [], 40)
  press(go, game, frame, ['jump', 'confirm'])
  t.eq(go.entry.view, 'opening', 'not on the tick after the press')
  t.ok(!go.ready && !go.entry.shown, 'nothing to choose, nothing drawn over the screen yet')
  run(go, game, frame, [], ENTRY_GAP)
  t.eq(go.entry.view, 'entry', `up ${ENTRY_GAP} ticks later`)
  t.ok(go.entry.calm, 'OK and the cursor dim at first')
  run(go, game, frame, [], 60)
  press(go, game, frame, ['jump', 'confirm'])
  run(go, game, frame, [], 60)
  t.ok(go.entry.calm, 'a press starts the calm over')
  run(go, game, frame, [], 20)
  t.ok(!go.entry.calm, 'then it ends')
})

await test('game over: mashing A five times a second for eight seconds saves nothing and types nothing', async () => {
  for (const last of ['TINA R.', '']) {
    const api = fakeApi()
    const game = await shell(api, { session: { ...RUN } })
    game.leaderboard.lastName = last
    const frame = t.makeInput()
    const go = createGameOverScene()
    go.enter(game, { from: 'mw04' })
    run(go, game, frame, (i) => (i % 12 === 0 ? ['jump', 'confirm'] : []), 60 * 9)
    await settle()
    t.eq(api.posts, 0, `${last || 'no name from last time'}: nothing posted`)
    t.eq(go.entry.name, last, `${last || 'no name'}: nothing typed`)
    t.ok(go.entry.view === 'entry' && go.entry.calm, 'still calm while the mashing goes on')
  }
})

await test('the ending: tapping A through THE END and on saves nothing under the name from last time', async () => {
  const api = fakeApi()
  const game = await shell(api, { session: { ...RUN, reached: 'mw08', finished: true, score: 912345 } })
  game.leaderboard.lastName = 'TINA R.'
  const frame = t.makeInput()
  const end = createEndingScene()
  end.enter(game, {})
  for (let i = 0; i < 6000 && end.phase !== 'end'; i++) run(end, game, frame, i % 20 === 0 ? ['jump', 'confirm'] : [], 1)
  run(end, game, frame, (i) => (i % 20 === 0 ? ['jump', 'confirm'] : []), 60 * 8)
  await settle()
  t.eq(end.entry.view, 'entry', 'the entry is up')
  t.eq(api.posts, 0, 'three taps a second: nothing posted')
  t.eq(end.entry.name, 'TINA R.', 'and the name waits')
})

await test('keyboard: a name typed the moment the entry comes up saves on the first Enter (typing ends the calm)', async () => {
  const api = fakeApi()
  const game = await shell(api, { session: { ...RUN }, device: 'keyboard' })
  game.leaderboard.lastName = 'TINA R.'
  const frame = t.makeInput()
  const go = gameOver(game, frame)
  t.ok(go.entry.calm, 'just up: calm')
  run(go, game, frame, [], 1, { typed: 'bo' })
  t.ok(!go.entry.calm, 'a key typed ends it')
  press(go, game, frame, ['pause', 'confirm'], { typed: '\n' })
  t.eq(go.entry.view, 'saving', 'Enter saves at once')
  await settle()
  run(go, game, frame, [], 40)
  t.eq(api.last?.name, 'BO', 'the name typed, not the one from last time')
})

/* Left alone */

await test('game over: an entry left alone closes by itself and saves nothing under the name from last time, then QUIT', async () => {
  const api = fakeApi()
  const game = await shell(api, { session: { ...RUN } })
  game.leaderboard.lastName = 'TINA R.'
  const frame = t.makeInput()
  const go = gameOver(game, frame)
  run(go, game, frame, [], ENTRY_IDLE - 300)
  t.eq(go.entry.view, 'entry', 'still up with five seconds to go (counted down on the panel)')
  run(go, game, frame, ['right'], 1)
  t.eq(go.entry.idle, 0, 'a touch of the stick starts it over')
  run(go, game, frame, [], ENTRY_IDLE - 1)
  t.eq(go.entry.view, 'entry', 'a tick before the end')
  run(go, game, frame, [], 2)
  t.eq(`${go.entry.view}|${go.entry.result}`, '|skipped', 'then closed, as skipped')
  await settle()
  t.eq(api.posts, 0, 'nothing posted under the name from last time')
  t.ok(go.ready, 'the choice is up')
  run(go, game, frame, [], CHOICE_IDLE - 10)
  t.ok(!goneTo(game, 'title'), 'the choice waits a minute')
  run(go, game, frame, [], 20)
  t.ok(goneTo(game, 'title'), 'then quits to the title, where the board shows')
  t.eq(game.session.score, 0, 'a fresh run')
})

await test('a name typed here and then left alone is saved when the entry closes by itself; a refused one is not', async () => {
  const api = fakeApi()
  const game = await shell(api, { session: { ...RUN }, device: 'keyboard' })
  game.leaderboard.lastName = 'TINA R.'
  const frame = t.makeInput()
  const go = gameOver(game, frame)
  calm(go, game, frame)
  run(go, game, frame, [], 1, { typed: 'bo' })
  run(go, game, frame, [], ENTRY_IDLE + 1)
  t.eq(go.entry.view, 'saving', 'typed and left: saving')
  await settle()
  run(go, game, frame, [], 40)
  t.eq(api.last?.name, 'BO', 'the name typed here')
  const api2 = fakeApi()
  const game2 = await shell(api2, { session: { ...RUN }, device: 'keyboard' })
  const go2 = gameOver(game2, frame)
  calm(go2, game2, frame)
  run(go2, game2, frame, [], 1, { typed: 'sh1t' })
  run(go2, game2, frame, ['pause', 'confirm'], 1, { typed: '\n' })
  run(go2, game2, frame, [], ENTRY_IDLE + 1)
  await settle()
  t.eq(`${go2.entry.view}|${go2.entry.result}|${api2.posts}`, '|skipped|0', 'a refused name left alone: let go')
})

await test('the ending left alone: THE END opens the entry by itself, nobody answers, and the title follows', async () => {
  const api = fakeApi()
  const game = await shell(api, { session: { ...RUN, reached: 'mw08', finished: true } })
  game.leaderboard.lastName = 'TINA R.'
  const frame = t.makeInput()
  const end = createEndingScene()
  end.enter(game, {})
  let opened = false
  for (let i = 0; i < 60 * 60 * 3 && !goneTo(game, 'title'); i++) {
    run(end, game, frame, [], 1)
    if (end.entry.view === 'entry') opened = true
  }
  t.ok(opened, 'the entry came up by itself')
  t.ok(goneTo(game, 'title'), 'and the title followed')
  t.eq(api.posts, 0, 'nothing posted')
  t.eq(game.session.score, 0, 'the run is over')
})

/* The keyboard and the grid */

await test('keyboard: after the arrows, Enter presses the cell under the cursor; on DEL it deletes, it never saves from it', async () => {
  const api = fakeApi()
  const game = await shell(api, { session: { ...RUN }, device: 'keyboard' })
  const frame = t.makeInput()
  const go = gameOver(game, frame)
  calm(go, game, frame)
  run(go, game, frame, [], 1, { typed: 'bobx' })
  for (let i = 0; i < 3; i++) press(go, game, frame, ['down'])
  press(go, game, frame, ['right'])
  t.eq(go.entry.cell, 'DEL', 'the arrows put the cursor on DEL')
  press(go, game, frame, ['pause', 'confirm'], { typed: '\n' })
  t.eq(`${go.entry.view} ${go.entry.name}`, 'entry BOB', 'Enter on DEL deleted the X')
  press(go, game, frame, ['left'])
  press(go, game, frame, ['up'])
  press(go, game, frame, ['pause', 'confirm'], { typed: '\n' })
  t.eq(go.entry.name, `BOB${go.entry.cell}`, 'Enter on a letter types it')
  t.eq(api.posts, 0, 'nothing posted')
  run(go, game, frame, [], 1, { typed: '\b' })
  press(go, game, frame, ['pause', 'confirm'], { typed: '\n' })
  t.eq(go.entry.view, 'saving', 'a key typed (Backspace) and Enter saves again')
  await settle()
  run(go, game, frame, [], 40)
  t.eq(api.last?.name, 'BOB', 'as BOB')
})

await test('keyboard: the name from last time, the arrows onto a letter, then Enter types it and posts nothing', async () => {
  const api = fakeApi()
  const game = await shell(api, { session: { ...RUN }, device: 'keyboard' })
  game.leaderboard.lastName = 'TINA R.'
  const frame = t.makeInput()
  const go = gameOver(game, frame)
  calm(go, game, frame)
  press(go, game, frame, ['up'])
  press(go, game, frame, ['up'])
  t.eq(go.entry.cell, 'X', 'up from OK twice: X')
  press(go, game, frame, ['pause', 'confirm'], { typed: '\n' })
  await settle()
  t.eq(`${go.entry.view} ${go.entry.name} ${api.posts}`, 'entry X 0', 'X typed over the name, nothing posted')
  // Without the arrows, Enter on the name from last time still saves it.
  const api2 = fakeApi()
  const game2 = await shell(api2, { session: { ...RUN }, device: 'keyboard' })
  game2.leaderboard.lastName = 'TINA R.'
  const go2 = gameOver(game2, frame)
  calm(go2, game2, frame)
  press(go2, game2, frame, ['pause', 'confirm'], { typed: '\n' })
  t.eq(go2.entry.view, 'saving', 'Enter on the name from last time saves it')
})

/* Refused names */

await test('a refused name keeps PLEASE PICK ANOTHER NAME. until it changes, never says NOT YOU?, and is never filled in next time', async () => {
  const api = fakeApi()
  const game = await shell(api, { session: { ...RUN }, device: 'keyboard' })
  game.leaderboard.lastName = 'TINA R.'
  const frame = t.makeInput()
  const go = gameOver(game, frame)
  t.ok(go.entry.prefilled, 'the name from last time: NOT YOU? under it')
  calm(go, game, frame)
  // A real first name the rules still refuse (NOTES 17.6; tests/names.mjs KNOWN_REFUSED).
  run(go, game, frame, [], 1, { typed: 'shital' })
  press(go, game, frame, ['pause', 'confirm'], { typed: '\n' })
  t.eq(go.entry.message, 'PLEASE PICK ANOTHER NAME.', 'refused here')
  run(go, game, frame, [], 220)
  t.eq(go.entry.message, 'PLEASE PICK ANOTHER NAME.', 'and still said 220 ticks later')
  t.ok(go.entry.selected && !go.entry.prefilled, 'selected to type over, and not taken for the name from last time')
  run(go, game, frame, [], 1, { typed: 'a' })
  t.eq(`${go.entry.name}|${go.entry.message}`, 'A|', 'typing replaces it, and the message goes')
  api.mode = 'refuse'
  run(go, game, frame, [], 1, { typed: 'nn' })
  press(go, game, frame, ['pause', 'confirm'], { typed: '\n' })
  await settle()
  run(go, game, frame, [], 40 + 220)
  t.eq(`${go.entry.view}|${go.entry.message}`, 'entry|PLEASE PICK ANOTHER NAME.', 'refused by the server, said until it changes')
  t.eq(game.leaderboard.lastName, 'TINA R.', 'a refused name is not remembered for the next player')
})

/* Too many posts in a row */

await test("too many scores in a row: kept to send later, and said as such, not as 'no connection'", async () => {
  const api = fakeApi()
  const game = await shell(api, { session: { ...RUN }, device: 'keyboard' })
  api.mode = 'limit'
  const frame = t.makeInput()
  const go = gameOver(game, frame)
  calm(go, game, frame)
  run(go, game, frame, [], 1, { typed: 'ana' })
  press(go, game, frame, ['pause', 'confirm'], { typed: '\n' })
  await settle()
  run(go, game, frame, [], 40)
  t.eq(`${go.entry.view}|${go.entry.heading}|${game.leaderboard.queued}`, 'queued|NOT JUST YET.|1', 'kept, and NOT JUST YET.')
  const lb = createLeaderboard(Object.assign(fakeApi(), { mode: 'limit' }), { userId: 'limit' })
  t.eq((await lb.submit({ name: 'ANA', score: 5, level: 'mw01', finished: false, seconds: 1 })).reason, 'limit', "the outcome's reason: limit")
  const off = createLeaderboard(Object.assign(fakeApi(), { mode: 'offline' }), { userId: 'limit' })
  t.eq((await off.submit({ name: 'ANA', score: 5, level: 'mw01', finished: false, seconds: 1 })).reason, 'offline', 'and offline when it is')
})

/* "Yours" on the board */

await test('the board marks only the score posted last from this PC as yours, and only for ten minutes', async () => {
  const clock = { t: 1e9 }
  const lb = createLeaderboard(fakeApi(), { userId: 'mine', now: () => clock.t })
  const ids = []
  for (const name of ['AL', 'BO', 'CY']) ids.push((await lb.submit({ name, score: 1000, level: 'mw01', finished: false, seconds: 9 })).entry.id)
  t.eq(JSON.stringify([...lb.mine]), JSON.stringify([ids[2]]), 'three players one after another: only the last is yours')
  clock.t += 9 * 60_000
  lb.refresh(Infinity)
  t.eq(lb.mine.size, 1, 'still yours nine minutes on')
  clock.t += 60_000
  lb.refresh(Infinity)
  t.eq(lb.mine.size, 0, 'not after ten')
})

/* The queue, shared by every tab of the game on one PC */

/** One localStorage for the games made inside `fn`: two tabs of one browser, or a game left and opened again. */
async function onePC(fn) {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const stored = new Map()
  const storage = { getItem: (k) => (stored.has(k) ? stored.get(k) : null), setItem: (k, v) => void stored.set(k, String(v)), removeItem: (k) => void stored.delete(k) }
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true })
  try {
    await fn(stored)
  } finally {
    if (had) Object.defineProperty(globalThis, 'localStorage', had)
    else delete globalThis.localStorage
  }
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
/** A board that answers after `delay` ms. `ids`: it stores a run under the run's own id (as the app's does). `lostAnswer`: the next insert lands but its answer never comes back. */
function server({ ids = false } = {}) {
  const s = {
    offline: false,
    delay: 0,
    topDelay: 0,
    lostAnswer: false,
    rows: [],
    tops: 0,
    async top(scope, limit) {
      if (s.offline) throw new Error('Failed to fetch')
      s.tops++
      await wait(s.delay)
      const snap = [...s.rows]
      await wait(s.topDelay)
      return snap.sort((a, b) => b.score - a.score || (a.at < b.at ? -1 : 1)).slice(0, limit)
    },
    async submit(run) {
      if (s.offline) throw new Error('Failed to fetch')
      await wait(s.delay)
      const had = ids && run.id ? s.rows.find((r) => r.id === run.id) : null
      const e = had ?? { id: ids && run.id ? run.id : 'row' + (s.rows.length + 1), name: run.name, score: run.score, level: run.level, finished: run.finished, at: new Date(Date.now() + s.rows.length).toISOString() }
      if (!had) s.rows.push(e)
      if (s.lostAnswer) {
        s.lostAnswer = false
        throw new Error('Failed to fetch')
      }
      return e
    },
  }
  return s
}
const aRun = (name, score) => ({ name, score, level: 'mw04', finished: false, seconds: 240 })
const rowsOf = (s, name) => s.rows.filter((r) => r.name === name).length

await test('two tabs: a run kept offline in one is posted once when both are back, one after the other or at once', async () => {
  await onePC(async () => {
    const s = server()
    s.offline = true
    const a = createLeaderboard(s, { userId: 'pc' })
    t.ok((await a.submit(aRun('ONA', 77000))).queued, 'tab A, offline: kept')
    const b = createLeaderboard(s, { userId: 'pc' })
    t.eq(b.queued, 1, 'tab B, opened meanwhile, sees it waiting')
    s.offline = false
    b.refresh(0)
    await wait(60)
    t.eq(rowsOf(s, 'ONA'), 1, 'B sends it')
    t.eq(a.queued, 0, 'and A sees it gone')
    a.refresh(0)
    await wait(60)
    t.eq(rowsOf(s, 'ONA'), 1, 'A, later, does not send it again')
    a.dispose()
    b.dispose()
  })
  await onePC(async () => {
    const s = server()
    s.offline = true
    const a = createLeaderboard(s, { userId: 'pc' })
    await a.submit(aRun('ONA', 77000))
    const b = createLeaderboard(s, { userId: 'pc' })
    s.offline = false
    s.delay = 40
    a.refresh(0)
    b.refresh(0)
    await wait(300)
    t.eq(rowsOf(s, 'ONA'), 1, 'both back at once: still one row')
    t.eq(a.queued + b.queued, 0, 'and nothing left waiting')
    a.dispose()
    b.dispose()
  })
})

await test('two tabs offline: each keeps its own run, and the next visit posts both', async () => {
  await onePC(async () => {
    const s = server()
    s.offline = true
    const a = createLeaderboard(s, { userId: 'pc' })
    const b = createLeaderboard(s, { userId: 'pc' })
    await a.submit(aRun('XAVI', 33000))
    await b.submit(aRun('YOLI', 40000))
    t.eq(a.queued, 2, 'both kept, whichever tab is asked')
    a.dispose()
    b.dispose()
    s.offline = false
    const later = createLeaderboard(s, { userId: 'pc' })
    later.refresh(0)
    await wait(60)
    t.eq(`${rowsOf(s, 'XAVI')} ${rowsOf(s, 'YOLI')} ${later.queued}`, '1 1 0', 'XAVI and YOLI posted once each')
    later.dispose()
  })
})

await test('a game left while its kept run is being sent, and opened again, posts it once', async () => {
  await onePC(async () => {
    const s = server()
    s.offline = true
    const first = createLeaderboard(s, { userId: 'pc' })
    await first.submit(aRun('MARCUS', 40100))
    s.offline = false
    s.delay = 150
    first.refresh(0)
    await wait(30)
    first.dispose()
    const second = createLeaderboard(s, { userId: 'pc' })
    second.refresh(second.queued > 0 ? 0 : undefined)
    await wait(600)
    t.eq(rowsOf(s, 'MARCUS'), 1, 'one row')
    t.eq(second.queued, 0, 'nothing left waiting')
    second.dispose()
  })
})

await test('an answer lost after the insert: the run is sent again under the same id, and the board keeps one row', async () => {
  await onePC(async () => {
    const s = server({ ids: true })
    s.lostAnswer = true
    const lb = createLeaderboard(s, { userId: 'pc' })
    t.ok((await lb.submit(aRun('DANA', 25000))).queued, 'no answer: kept to send later')
    lb.refresh(0)
    await wait(60)
    t.eq(`${rowsOf(s, 'DANA')} ${lb.queued}`, '1 0', 'sent again, recognised: one row, nothing waiting')
    t.ok(/^[0-9a-f-]{36}$/.test(s.rows[0].id), 'stored under the run’s own uuid')
    lb.dispose()
  })
  await onePC(async (stored) => {
    // A run kept by a build that gave runs no id: it gets one, and goes once.
    stored.set('smm.board.queue.v1.pc', JSON.stringify([aRun('OLD', 1234)]))
    const s = server({ ids: true })
    const lb = createLeaderboard(s, { userId: 'pc' })
    lb.refresh(0)
    await wait(60)
    t.eq(`${rowsOf(s, 'OLD')} ${lb.queued}`, '1 0', 'an old kept run: posted once')
    lb.dispose()
  })
})

/* The cache and the board's changes */

await test('a score posted while a board fetch is out stays on the board when that fetch lands, and the next refresh fetches again', async () => {
  const s = server()
  for (let i = 0; i < 5; i++) s.rows.push({ id: 'seed' + i, name: 'SEED' + i, score: 1000 * (i + 1), level: 'mw02', finished: false, at: new Date(Date.now() - 1e6 + i).toISOString() })
  const clock = { t: 1e9 }
  const lb = createLeaderboard(s, { userId: 'race', now: () => clock.t })
  lb.refresh(0)
  await wait(20)
  clock.t += 30_000
  s.topDelay = 200
  lb.refresh(15_000)
  await wait(20)
  await lb.submit(aRun('KEVAN', 9000))
  t.ok(lb.entries('week').some((e) => e.name === 'KEVAN'), 'saved: on the board at once')
  await wait(300)
  t.ok(lb.entries('week').some((e) => e.name === 'KEVAN'), 'still there when the older fetch lands')
  s.topDelay = 0
  const tops = s.tops
  clock.t += 1_000
  lb.refresh()
  await wait(20)
  t.ok(s.tops > tops, 'and the next refresh fetches again, whatever its age')
  lb.dispose()
})

await test('a score removed elsewhere (an Admin in the panel) leaves TOP SCORE by itself, without leaving the title', async () => {
  const api = fakeApi([{ name: 'TINA R.', score: 412300 }, { name: 'MARCUS', score: 301250 }])
  const game = await shell(api)
  const frame = t.makeInput()
  const title = createTitleScene()
  title.enter(game, {})
  await settle()
  run(title, game, frame, [], 2)
  t.eq(title.foot, 'TOP SCORE 0412300 TINA R.', 'before')
  api.list = api.list.filter((e) => e.name !== 'TINA R.')
  api.notify()
  // Someone keeps pressing on the title: the attract loop (which used to be the next fetch) never starts.
  for (let k = 0; k < 4; k++) {
    await wait(200)
    press(title, game, frame, ['left'])
  }
  t.eq(title.foot, 'TOP SCORE 0301250 MARCUS', 'after: the next best, with nobody leaving the title')
})

/* The title */

await test('title: START on a board page of the attract loop opens the menu; backing out does not start the loop again at once', async () => {
  const game = await shell(fakeApi([{ name: 'TINA R.', score: 412300 }]))
  const frame = t.makeInput()
  const title = createTitleScene()
  title.enter(game, {})
  await settle()
  for (let i = 0; i < 60 * 25 && title.state !== 'attract'; i++) run(title, game, frame, [], 1)
  t.eq(`${title.state} ${title.page}`, 'attract week', 'TOP 10 THIS WEEK')
  press(title, game, frame, ['pause', 'confirm'])
  t.eq(title.state, 'menu', 'Start: the menu, at once')
  press(title, game, frame, ['spray', 'cancel'])
  t.eq(title.state, 'press', 'B: PRESS START')
  run(title, game, frame, [], 60)
  t.eq(title.state, 'press', 'and the attract loop does not come straight back')
  for (let i = 0; i < 60 * 60 && !(title.state === 'attract' && title.page === 'story'); i++) run(title, game, frame, [], 1)
  t.eq(title.page, 'story', 'the story page')
  press(title, game, frame, ['jump', 'confirm'])
  t.eq(title.state, 'press', 'any press on the story goes back to PRESS START, as before')
})

await test('title: a long TOP SCORE name moves up a line rather than run into the sound note or the menu keys', async () => {
  const centredRight = (s) => (VIEW_W >> 1) + Math.ceil(measureText(s, 1) / 2)
  const feet = ['TOP SCORE 9999999 WWWWWWWWWWWW', 'TOP SCORE 0412300 MARY-JO SAEZ', 'TOP SCORE 0412300 JOSE GARCIA', 'TOP SCORE 0412300 TINA R.', 'HI SCORE 0412300']
  const lines = { ...FOR_SOUND, menu: MENU_FOOT }
  for (const foot of feet) {
    for (const [what, line] of Object.entries(lines)) {
      const y = footY(foot, line)
      const left = VIEW_W - 12 - measureText(foot, 1)
      t.ok(y !== VIEW_H - 14 || left > centredRight(line), `${foot} beside ${what}: ${y === VIEW_H - 14 ? 'on the foot, clear' : 'a line up'}`)
    }
  }
  t.eq(footY('TOP SCORE 9999999 WWWWWWWWWWWW', FOR_SOUND.gamepad), VIEW_H - 26, 'the widest name moves up')
  t.eq(footY('TOP SCORE 0412300 TINA R.', FOR_SOUND.gamepad), VIEW_H - 14, 'a short one stays on the foot')
  t.eq(footY('TOP SCORE 9999999 WWWWWWWWWWWW', ''), VIEW_H - 14, 'with nothing centred, the foot')
})

/* The play scene keeps the run */

await test('play: the run records the furthest level, a beaten MW08 and its time, and EXIT TO MAP keeps them', async () => {
  levels.standIn('mw08', 'dev-rivals-a')
  try {
    const game = await shell(null, { session: { reached: 'mw03' }, debug: true })
    const frame = t.makeInput()
    const play = createPlayScene()
    play.enter(game, { level: 'mw08', area: 'out', col: 5, card: false })
    t.eq(game.session.reached, 'mw08', 'MW08 entered')
    for (let i = 0; i < 60 && play.state().phase !== 'run'; i++) play.update(game, frame([]))
    for (let i = 0; i < 600 && play.world.status !== 'clear'; i++) play.update(game, frame(['right']))
    t.ok(game.session.finished, 'cleared: finished')
    t.ok(game.session.playTicks > 30, `ticks counted (${game.session.playTicks})`)
  } finally {
    levels.standIn('mw08', null)
  }
  const game = await shell(null, { session: { reached: 'mw05' } })
  const frame = t.makeInput()
  const play = createPlayScene()
  play.enter(game, { level: 'rivals', card: false })
  t.eq(game.session.reached, 'mw05', 'Rival Row after MW05: still MW05')
  for (let i = 0; i < 60 && play.state().phase !== 'run'; i++) play.update(game, frame([]))
  play.update(game, frame([]))
  const ticks = game.session.playTicks
  t.ok(ticks > 0, 'counting')
  // Pause, EXIT TO MAP, YES: the visit's points go, the run's record stays.
  press(play, game, frame, ['pause'])
  t.ok(play.state().paused, 'paused')
  const before = game.session.playTicks
  run(play, game, frame, [], 30)
  t.eq(game.session.playTicks, before, 'a pause does not count')
  for (let k = 0; k < 4; k++) press(play, game, frame, ['down'])
  press(play, game, frame, ['jump', 'confirm'])
  press(play, game, frame, ['down'])
  press(play, game, frame, ['jump', 'confirm'])
  t.ok(goneTo(game, 'map'), 'exited to the map')
  t.eq(game.session.reached, 'mw05', 'reached kept')
  t.ok(game.session.playTicks >= ticks, 'time kept')
  const fresh = await shell(null)
  createPlayScene().enter(fresh, { level: 'rivals', card: false })
  t.eq(fresh.session.reached, 'rivals', 'a run that has entered only Rival Row: rivals')
  createPlayScene().enter(fresh, { level: 'mw02', card: false })
  t.eq(fresh.session.reached, 'mw02', 'then a main level takes over')
  createPlayScene().enter(fresh, { level: 'sandbox', card: false })
  t.eq(fresh.session.reached, 'mw02', 'the sandbox changes nothing')
})

await t.close()
const failed = results.filter((ok) => !ok).length
console.log(`board: ${results.length - failed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
