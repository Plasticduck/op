// The input's text mode (engine/input.ts), which the leaderboard's name entry turns on: keys
// that type, type, and act as nothing else (A D W S Z X move, jump, spray; M mutes; F goes
// fullscreen; none of that while a name is typed), Backspace deletes rather than cancels,
// Enter and Escape keep their actions, a key held from before types nothing, Ctrl stays the
// browser's. And taps on the picture, and the bumpers. Run against a stand-in page.
//   node scripts/maxx/tests/input-text.mjs [--only <text>]
import { suite } from '../lib/testkit.mjs'

const t = await suite('input-text')
const { createInput } = await t.loadModule('engine/input.ts')

class FakeElement {
  closest() {
    return null
  }
}
class FakeCanvas extends FakeElement {}
const canvas = new FakeCanvas()

/** Runs fn with an input on a stand-in page; `down(code, key, mods)` and `up(code)` send key events. */
function onPage(fn) {
  const listeners = new Map()
  const target = {
    addEventListener: (type, f) => listeners.set(type, [...(listeners.get(type) ?? []), f]),
    removeEventListener: (type, f) => listeners.set(type, (listeners.get(type) ?? []).filter((g) => g !== f)),
  }
  const saved = ['window', 'document', 'Element', 'HTMLCanvasElement', 'navigator'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)])
  const pads = []
  Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => pads }, configurable: true, writable: true })
  Object.assign(globalThis, { window: target, document: { ...target, visibilityState: 'visible' }, Element: FakeElement, HTMLCanvasElement: FakeCanvas })
  const system = []
  const input = createInput({ onSystemKey: (k) => system.push(k) })
  const send = (type, code, key, mods = {}) => {
    const ev = { code, key, target: canvas, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, isComposing: false, repeat: false, defaultPrevented: false, ...mods }
    ev.preventDefault = () => {
      ev.defaultPrevented = true
    }
    ev.composedPath = () => [canvas]
    for (const f of listeners.get(type) ?? []) f(ev)
    return ev.defaultPrevented
  }
  const down = (code, key, mods) => send('keydown', code, key, mods)
  const up = (code, key) => send('keyup', code, key)
  try {
    fn({ input, down, up, system, pads })
  } finally {
    input.destroy()
    for (const [k, d] of saved) {
      if (d) Object.defineProperty(globalThis, k, d)
      else delete globalThis[k]
    }
  }
}

const tap = (p, code, key, mods) => {
  p.down(code, key, mods)
  p.up(code, key)
}

t.test('off, nothing changes: Z jumps and confirms, M mutes, F goes fullscreen, Backspace is cancel', () => {
  onPage((p) => {
    tap(p, 'KeyZ', 'z')
    let f = p.input.poll()
    t.ok(f.pressed.jump && f.pressed.confirm, 'Z jumps and confirms')
    t.eq(p.input.typed, '', 'and types nothing')
    tap(p, 'KeyM', 'm')
    tap(p, 'KeyF', 'f')
    t.eq(p.system.join(), 'mute,fullscreen', 'M and F are system keys')
    tap(p, 'Backspace', 'Backspace')
    f = p.input.poll()
    t.ok(f.pressed.cancel, 'Backspace is cancel')
  })
})

t.test('on: letters, digits and space type in capitals and are no action at all', () => {
  onPage((p) => {
    p.input.setTextMode(true)
    for (const [code, key] of [['KeyA', 'a'], ['KeyD', 'd'], ['KeyW', 'w'], ['KeyS', 's'], ['KeyZ', 'z'], ['KeyX', 'x'], ['KeyM', 'm'], ['KeyF', 'f'], ['KeyK', 'k'], ['KeyJ', 'j'], ['KeyP', 'p'], ['Space', ' '], ['Digit7', '7'], ['Quote', "'"], ['Period', '.'], ['Minus', '-']]) {
      t.ok(p.down(code, key), `${code} is kept from the browser`)
    }
    const f = p.input.poll()
    t.eq(p.input.typed, "ADWSZXMFKJP 7'.-", 'typed')
    for (const a of ['left', 'right', 'up', 'down', 'jump', 'confirm', 'spray', 'pause']) t.ok(!f.held[a] && !f.pressed[a], `no ${a}`)
    t.eq(p.system.length, 0, 'no mute, no fullscreen')
    t.eq(p.input.device, 'keyboard', 'the keyboard is the device in use')
    p.input.poll()
    t.eq(p.input.typed, '', 'typed is per poll')
  })
})

t.test('on: Backspace types \\b and is not cancel; Enter and Escape type and keep their actions; arrows move', () => {
  onPage((p) => {
    p.input.setTextMode(true)
    tap(p, 'Backspace', 'Backspace')
    let f = p.input.poll()
    t.eq(p.input.typed, '\b', 'Backspace')
    t.ok(!f.pressed.cancel, 'not cancel')
    tap(p, 'Enter', 'Enter')
    f = p.input.poll()
    t.eq(p.input.typed, '\n', 'Enter types')
    t.ok(f.pressed.confirm && f.pressed.pause, 'and confirms')
    p.input.poll()
    tap(p, 'Escape', 'Escape')
    f = p.input.poll()
    t.eq(p.input.typed, '\x1b', 'Escape types')
    t.ok(f.pressed.cancel && f.pressed.pause, 'and cancels')
    p.down('ArrowLeft', 'ArrowLeft')
    f = p.input.poll()
    t.ok(f.pressed.left && p.input.typed === '', 'an arrow moves and types nothing')
    p.up('ArrowLeft', 'ArrowLeft')
    p.down('ShiftLeft', 'Shift')
    f = p.input.poll()
    t.ok(!f.held.spray, 'Shift alone does not spray')
    p.up('ShiftLeft', 'Shift')
  })
})

t.test('on: a key held from before types nothing, even as it repeats; one pressed now repeats', () => {
  onPage((p) => {
    p.down('KeyZ', 'z')
    p.input.poll()
    p.input.setTextMode(true)
    p.down('KeyZ', 'z', { repeat: true })
    p.down('KeyZ', 'z', { repeat: true })
    let f = p.input.poll()
    t.eq(p.input.typed, '', 'the held Z typed nothing')
    t.ok(f.held.jump, 'it is still the held jump from before, until let go')
    p.up('KeyZ', 'z')
    f = p.input.poll()
    t.ok(!f.held.jump, 'let go')
    p.down('KeyB', 'b')
    p.down('KeyB', 'b', { repeat: true })
    p.down('Backspace', 'Backspace')
    p.down('Backspace', 'Backspace', { repeat: true })
    p.input.poll()
    t.eq(p.input.typed, 'BB\b\b', 'a letter and Backspace repeat when held in the field')
    p.down('Enter', 'Enter')
    p.down('Enter', 'Enter', { repeat: true })
    p.input.poll()
    t.eq(p.input.typed, '\n', 'Enter does not')
  })
})

t.test('on: Ctrl and Alt combinations stay the browser’s; off again, letters act again', () => {
  onPage((p) => {
    p.input.setTextMode(true)
    t.ok(!p.down('KeyC', 'c', { ctrlKey: true }), 'Ctrl+C is left alone')
    t.ok(!p.down('KeyK', 'k', { metaKey: true }), 'Cmd+K is left alone')
    p.input.poll()
    t.eq(p.input.typed, '', 'and types nothing')
    p.down('KeyQ', 'q')
    p.input.setTextMode(false)
    p.input.poll()
    t.eq(p.input.typed, '', 'switched off: what was typed and not read is dropped')
    tap(p, 'KeyZ', 'z')
    const f = p.input.poll()
    t.ok(f.pressed.jump, 'Z jumps again')
    t.ok(!p.input.textMode, 'off')
  })
})

t.test('taps on the picture, one poll each; the bumpers', () => {
  onPage((p) => {
    p.input.tapAt(100.5, 200)
    p.input.poll()
    t.eq(JSON.stringify(p.input.tap), JSON.stringify({ x: 100.5, y: 200 }), 'the tap')
    p.input.poll()
    t.eq(p.input.tap, null, 'gone on the next poll')
    p.input.tapAt(NaN, 3)
    p.input.poll()
    t.eq(p.input.tap, null, 'a tap with no place is no tap')
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }))
    p.pads.push({ index: 0, id: 'Xbox Wireless Controller (STANDARD GAMEPAD)', connected: true, mapping: 'standard', buttons, axes: [0, 0, 0, 0] })
    p.input.poll()
    buttons[4] = { pressed: true, value: 1 }
    p.input.poll()
    t.eq(p.input.shoulder, -1, 'LB')
    p.input.poll()
    t.eq(p.input.shoulder, 0, 'once')
    buttons[4] = { pressed: false, value: 0 }
    buttons[5] = { pressed: true, value: 1 }
    const f = p.input.poll()
    t.eq(p.input.shoulder, 1, 'RB')
    t.ok(f.held.spray, 'which is still spray')
  })
})

await t.finish()
