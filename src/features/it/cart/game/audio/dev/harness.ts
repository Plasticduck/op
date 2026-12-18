// Mighty Kart's sound, on a page of its own with no sign-in: dev/cart-audio.html, served by
//   node scripts/cart/serve.mjs --port 5331
// A button for every song, jingle and effect, the final-lap and Hot Wax switches, and sliders
// that drive the engine. scripts/cart/audio-check.mjs drives it headless through
// window.__cartAudio:
//   ready                     true once this script has run
//   list()                    every song, jingle and effect id
//   compileErrors()           what is wrong with how any song is written (none, one hopes)
//   stats(kind, id)           how a song is written: bars, notes per voice, the lead's top note
//   tunes(kind, id)           the written tunes as pitches in order, for the likeness check
//   render(spec)              render it offline through the real mixer and measure it
//   scheduler()               the song player with its clock moved by hand: tempo, a stalled tab, pause, the loop
//   live()                    play the real module for a few seconds and report what it did
//   audio                     the CartAudio the page's buttons use
import { audioInternals, createCartAudio } from '../index'
import { createMixer } from '../mixer'
import { compileErrors, list, render, songStats, tunes } from '../offline'
import { FAST, LOOKAHEAD, createSongPlayer } from '../song'
import { songOf } from '../songs'
import type { CartAudio, EngineState, JingleId, SfxId, SongId } from '../types'

const audio = createCartAudio()
const ids = list()

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** The loudest 46 ms the desk puts out over the next `ms`. */
async function listen(a: CartAudio, ms: number): Promise<number> {
  const inner = audioInternals.get(a)?.()
  if (!inner?.ctx || !inner.mixer) return 0
  const tap = inner.ctx.createAnalyser()
  tap.fftSize = 2048
  inner.mixer.mute.connect(tap)
  const data = new Float32Array(tap.fftSize)
  let loudest = 0
  const until = performance.now() + ms
  while (performance.now() < until) {
    await wait(20)
    tap.getFloatTimeDomainData(data)
    let s = 0
    for (let i = 0; i < data.length; i++) s += data[i] * data[i]
    loudest = Math.max(loudest, Math.sqrt(s / data.length))
  }
  inner.mixer.mute.disconnect(tap)
  return loudest
}

/** The real module, start to finish, in real time. Needs a page allowed to play sound. */
async function live(): Promise<{ ok: boolean; log: string[] }> {
  const log: string[] = []
  const a = createCartAudio()
  const HEARD = 0.004
  let ok = true
  const expect = (what: string, pass: boolean, detail = '') => {
    log.push(`${pass ? 'ok  ' : 'FAIL'} ${what}${detail ? ` (${detail})` : ''}`)
    if (!pass) ok = false
  }
  const cruise: EngineState = { speed: 0.8, throttle: 1, drifting: false, boosting: false, offroad: false, airborne: false }
  try {
    // Locked: nothing may throw, and a jingle resolves at once.
    a.playSong('title')
    a.sfx('confirm')
    a.engine(cruise)
    a.setWax(true)
    a.setWax(false)
    const t0 = performance.now()
    await a.jingle('intro')
    expect('locked at first, and a jingle then resolves at once', a.locked && performance.now() - t0 < 200)

    a.unlock()
    a.unlock()
    await wait(400)
    expect('unlocked', !a.locked)
    let heard = await listen(a, 500)
    expect('the song asked for while locked is playing', heard > HEARD, heard.toFixed(4))

    a.playSong('title', { fast: true })
    a.playSong('title')
    a.playSong('lubbock')
    heard = await listen(a, 500)
    expect('a change of song plays', heard > HEARD, heard.toFixed(4))

    a.setPaused(true)
    await wait(350)
    heard = await listen(a, 250)
    expect('paused: the music holds', heard < HEARD, heard.toFixed(4))
    a.sfx('confirm')
    heard = await listen(a, 200)
    expect('paused: a menu effect still plays', heard > HEARD, heard.toFixed(4))
    a.setPaused(false)
    heard = await listen(a, 450)
    expect('resumed', heard > HEARD, heard.toFixed(4))

    a.setWax(true)
    heard = await listen(a, 450)
    expect('hot wax plays', heard > HEARD, heard.toFixed(4))
    a.setWax(false)
    heard = await listen(a, 450)
    expect('the song is back after the wax', heard > HEARD, heard.toFixed(4))

    const j0 = performance.now()
    await a.jingle('finalLap')
    const took = (performance.now() - j0) / 1000
    expect('a jingle resolves when it ends', took > 1.5 && took < 5, `${took.toFixed(2)} s`)

    // The last lap: the song gives way to the jingle and comes back.
    const lap = a.finalLap()
    await wait(250)
    heard = await listen(a, 300)
    expect('final lap: the jingle plays where the song stopped', heard > HEARD, heard.toFixed(4))
    await lap
    heard = await listen(a, 500)
    expect('final lap: the song is back after the jingle', heard > HEARD, heard.toFixed(4))

    a.setMuted(true)
    await wait(200)
    heard = await listen(a, 250)
    expect('muted', heard < 0.0005 && a.muted, heard.toFixed(5))
    a.setMuted(false)

    a.stopSong(80)
    await wait(700)
    for (let i = 0; i < 90; i++) {
      a.engine({ speed: i / 60, throttle: 1, drifting: i > 40 && i < 60, boosting: i > 70, offroad: i > 20 && i < 30, airborne: i > 60 && i < 66 })
      if (i % 30 === 0) await wait(60)
    }
    heard = await listen(a, 300)
    expect('the engine runs on its own', heard > 0.002, heard.toFixed(4))
    a.engine(null)
    await wait(700)
    heard = await listen(a, 250)
    expect('engine off and song stopped: silence', heard < HEARD, heard.toFixed(4))

    for (const id of ids.sfx) a.sfx(id as SfxId, { volume: 0.6, pan: 0.5, pitch: 1.1 })
    a.setVolumes(0.5, 0.5)
    await wait(200)

    a.destroy()
    a.destroy()
    a.playSong('menu')
    a.sfx('move')
    a.engine(cruise)
    a.unlock()
    await a.jingle('trophy')
    expect('destroyed: every call is still safe', a.locked)

    // The first click of a visit: unlock() and an effect in the same breath, with nothing else playing.
    const b = createCartAudio()
    b.unlock()
    b.sfx('countGo')
    await wait(60)
    heard = await listen(b, 500)
    expect('an effect asked for in the gesture that unlocks sound is heard', heard > HEARD, heard.toFixed(4))
    b.destroy()
  } catch (err) {
    expect(`threw: ${err instanceof Error ? err.message : String(err)}`, false)
    a.destroy()
  }
  return { ok, log }
}

/**
 * The song player's timing with nothing played: its clock is moved by hand, so a tempo change,
 * a tab that stalls, a pause and the loop coming round are checked to the microsecond.
 */
function scheduler(): { ok: boolean; log: string[] } {
  const log: string[] = []
  let ok = true
  const expect = (what: string, pass: boolean, detail = '') => {
    log.push(`${pass ? 'ok  ' : 'FAIL'} ${what}${detail ? ` (${detail})` : ''}`)
    if (!pass) ok = false
  }
  const mixer = createMixer(new OfflineAudioContext(2, 44100, 44100))
  const song = songOf('title')
  const spb = 60 / song.bpm
  let now = 0
  const got: { time: number; beat: number; at: number }[] = []
  const player = createSongPlayer(mixer.kit, song, mixer.song, { trace: (time, beat) => got.push({ time, beat, at: now }) })
  const run = (until: number) => {
    for (; now < until; now += 0.025) player.tick(now)
  }
  const ordered = (list: typeof got) => list.every((g, i) => i === 0 || (g.time >= list[i - 1].time - 1e-9 && g.beat >= list[i - 1].beat - 1e-9))

  player.start(1, 1)
  run(11)
  expect('every note on its beat', got.length > 50 && got.every((g) => Math.abs(g.time - (1 + g.beat * spb)) < 1e-6), `${got.length} notes in 10 s`)
  expect('none handed over late, none further ahead than the lookahead', got.every((g) => g.time >= g.at - 0.011 && g.time <= g.at + LOOKAHEAD + 1e-6))

  // The final lap: faster from a bar line on, with no jump in time there.
  const asked = (now - 1) / spb
  let mark = got.length
  player.setTempo(FAST)
  run(21)
  const quick = got.slice(mark)
  const firstOff = quick.find((g) => Math.abs(g.time - (1 + g.beat * spb)) > 1e-6)
  const bar = firstOff ? Math.floor((firstOff.beat - 1e-6) / song.beatsPerBar) * song.beatsPerBar : -1
  const barTime = 1 + bar * spb
  expect('the tempo changes', !!firstOff)
  expect('from a bar line, soon after it was asked for', bar >= asked - 1e-6 && bar - asked <= song.beatsPerBar + LOOKAHEAD / spb + 0.01, `asked at beat ${asked.toFixed(2)}, changed at ${bar}`)
  expect(
    'every note after it on the faster grid, every note before it on the old one',
    quick.every((g) => Math.abs(g.time - (g.beat < bar ? 1 + g.beat * spb : barTime + ((g.beat - bar) * spb) / FAST)) < 1e-6),
  )

  // A tab that stalls for three seconds: the song carries on from there, with no burst of late notes.
  mark = got.length
  now += 3
  player.tick(now)
  const burst = got.slice(mark)
  expect('after a stall: nothing in the past, no burst', burst.length < 30 && burst.every((g) => g.time >= now - 0.011), `${burst.length} notes in the first tick`)
  run(now + 2)
  expect('and it keeps time afterwards', ordered(got.slice(mark)) && got.length - mark > 10)

  // Pause and resume.
  player.pause(now)
  mark = got.length
  run(now + 1)
  expect('paused: nothing is scheduled', got.length === mark)
  const back = now + 0.06
  player.resume(back)
  run(now + 2)
  const resumed = got.slice(mark)
  expect('resumed: the next notes, none before the resume', resumed.length > 5 && resumed.every((g) => g.time >= back - 1e-6) && ordered(got.slice(mark - 1)))

  // Round the loop.
  run(now + 60)
  const last = got[got.length - 1]
  expect('the loop comes round in order', last.beat > song.beats && ordered(got), `reached beat ${last.beat.toFixed(1)} of a ${song.beats}-beat loop`)
  return { ok, log }
}

;(window as unknown as { __cartAudio?: unknown }).__cartAudio = { ready: true, fast: FAST, list: () => ids, compileErrors, stats: songStats, tunes, render, scheduler, live, audio }

// ---------------------------------------------------------------- the page

const root = document.getElementById('root')!
root.style.cssText = 'font: 14px/1.5 system-ui, sans-serif; padding: 16px; max-width: 980px; margin: 0 auto; color: #e5e7eb'
document.body.style.cssText = 'margin: 0; background: #111827'

const h = (tag: string, text = '', css = ''): HTMLElement => {
  const el = document.createElement(tag)
  el.textContent = text
  if (css) el.style.cssText = css
  return el
}
const button = (label: string, onClick: () => void): HTMLButtonElement => {
  const b = h('button', label, 'margin: 3px; padding: 5px 10px; border-radius: 6px; border: 1px solid #4b5563; background: #1f2937; color: inherit; cursor: pointer') as HTMLButtonElement
  b.addEventListener('click', () => {
    audio.unlock()
    onClick()
  })
  return b
}
const section = (title: string): HTMLElement => {
  root.append(h('h2', title, 'font-size: 15px; margin: 18px 0 6px; color: #93c5fd'))
  const box = h('div')
  root.append(box)
  return box
}

root.append(h('h1', 'Mighty Kart sound (dev only)', 'font-size: 18px; margin: 0'))
const out = h('pre', 'Click anything: the browser holds sound until the first click.', 'white-space: pre-wrap; color: #9ca3af; min-height: 3em')

let fast = false
let song: SongId | null = null
const songs = section('Songs')
for (const id of ids.songs) {
  songs.append(
    button(id, () => {
      song = id as SongId
      audio.playSong(song, { fast })
    }),
  )
}
songs.append(
  button('restart', () => song && audio.playSong(song, { fast, restart: true })),
  button('stop', () => {
    song = null
    audio.stopSong()
  }),
)

const switches = section('Switches')
const toggle = (label: string, set: (on: boolean) => void) => {
  let on = false
  const b = button(`${label}: off`, () => {
    on = !on
    b.textContent = `${label}: ${on ? 'ON' : 'off'}`
    set(on)
  })
  switches.append(b)
}
toggle('final lap (fast)', (on) => {
  fast = on
  if (song) audio.playSong(song, { fast })
})
switches.append(
  button('FINAL LAP, as in a race', () => {
    if (!song) return
    audio.playSong(song)
    void audio.finalLap()
  }),
)
toggle('hot wax', (on) => audio.setWax(on))
toggle('paused', (on) => audio.setPaused(on))
toggle('muted', (on) => audio.setMuted(on))

const jingles = section('Jingles')
for (const id of ids.jingles) jingles.append(button(id, () => void audio.jingle(id as JingleId)))

const effects = section('Effects')
for (const id of ids.sfx) effects.append(button(id, () => audio.sfx(id as SfxId)))

const motor = section('Engine')
const state: EngineState = { speed: 0, throttle: 0, drifting: false, boosting: false, offroad: false, airborne: false }
let motorOn = false
motor.append(
  button('engine on / off', () => {
    motorOn = !motorOn
    if (!motorOn) audio.engine(null)
  }),
)
for (const key of ['speed', 'throttle'] as const) {
  const slider = document.createElement('input')
  slider.type = 'range'
  slider.min = '0'
  slider.max = key === 'speed' ? '1.3' : '1'
  slider.step = '0.01'
  slider.value = '0'
  slider.addEventListener('input', () => {
    state[key] = Number(slider.value)
  })
  motor.append(h('label', ` ${key} `), slider)
}
for (const key of ['drifting', 'boosting', 'offroad', 'airborne'] as const) {
  const box = document.createElement('input')
  box.type = 'checkbox'
  box.addEventListener('change', () => {
    state[key] = box.checked
  })
  motor.append(h('label', ` ${key} `), box)
}
const frame = () => {
  if (motorOn) audio.engine(state)
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)

const checks = section('Measure')
checks.append(
  button('measure the song playing', () => {
    if (!song) return
    const id = song
    out.textContent = `rendering ${id}...`
    void render({ kind: 'song', id, fast }).then((s) => {
      out.textContent = `${id}${fast ? ' (fast)' : ''}\n${JSON.stringify(s, null, 1)}\n${JSON.stringify(songStats('song', id), null, 1)}`
    })
  }),
)
root.append(out)
