// Keyboard, Xbox controller and touch, merged into one driving input and a queue of menu
// presses. The game polls it once a frame.
import type { KartInput } from './types'

export type InputDevice = 'keyboard' | 'gamepad' | 'touch'
export type Nav = 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back' | 'pause'
export type TouchButton = 'left' | 'right' | 'accel' | 'brake' | 'drift' | 'item'

export interface CartInput {
  /** Read the devices. Call once a frame. */
  poll(): void
  /** The driving input after the last poll. */
  readonly drive: KartInput
  /** Menu presses since the last call, oldest first. */
  takeNav(): Nav[]
  readonly device: InputDevice
  readonly padConnected: boolean
  readonly padName: string
  /** On-screen buttons. */
  setTouch(button: TouchButton, down: boolean): void
  /** The on-screen steering pad, -1 (right) .. 1 (left). */
  setTouchSteer(value: number): void
  /** A finger went down on the game: touch is the device in use. */
  touchUsed(): void
  /** Phones: hold the accelerator down by itself. */
  autoAccel: boolean
  /** Let go of everything (the window lost focus, a menu opened). */
  clear(): void
  rumble(strength: number, ms: number): void
  destroy(): void
}

export interface InputOpts {
  /** A key, button or touch went down (the browser will now allow sound). */
  onGesture?: () => void
  onDevice?: (device: InputDevice) => void
  /** F and M, acted on inside the key event because fullscreen needs the gesture. */
  onSystemKey?: (key: 'fullscreen' | 'mute') => void
  /** Only take keys while this is true (the game is on screen and not covered). */
  active?: () => boolean
}

const DEAD = 0.22

const NAV_KEYS: Record<string, Nav> = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  Enter: 'confirm',
  NumpadEnter: 'confirm',
  Space: 'confirm',
  // Escape is one press with two meanings: it pauses a race and backs out of a menu. The game decides which.
  Escape: 'pause',
  Backspace: 'back',
  KeyP: 'pause',
}

/** Keys the game uses, so the page does not scroll or act on them while it has focus. */
const GAME_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyX', 'KeyZ', 'KeyE', 'ShiftLeft', 'ShiftRight', 'Enter', 'Escape', 'KeyP'])

const DIRS = ['up', 'down', 'left', 'right'] as const

/** A pad's button is down (a trigger counts from half way). */
function held(p: Gamepad, i: number): boolean {
  const b = p.buttons[i]
  return !!b && (b.pressed || b.value > 0.5)
}

/** How far a pad's trigger is pulled, 0..1. */
function pull(p: Gamepad, i: number): number {
  const b = p.buttons[i]
  return b ? b.value : 0
}

export function createInput(target: HTMLElement, opts: InputOpts = {}): CartInput {
  const keys = new Set<string>()
  const touch: Record<TouchButton, boolean> = { left: false, right: false, accel: false, brake: false, drift: false, item: false }
  let touchSteer = 0
  const nav: Nav[] = []
  const drive: KartInput = { steer: 0, accel: 0, brake: 0, drift: false, item: false, back: false }
  let device: InputDevice = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 'touch' : 'keyboard'
  let padConnected = false
  let padName = ''
  let padIndex = -1
  // What the pad's menu buttons and stick were doing last poll, to find presses.
  const padPrev = { up: false, down: false, left: false, right: false, confirm: false, back: false, pause: false }
  /** The same for this poll: one object, filled in again each time. */
  const padCur = { up: false, down: false, left: false, right: false, confirm: false, back: false, pause: false }
  /** The pad `padName` was read from (its index), -1 for none. */
  let namedIndex = -1
  let repeatAt = 0
  let repeatDir: Nav | null = null

  const setDevice = (d: InputDevice) => {
    if (device === d) return
    device = d
    opts.onDevice?.(d)
  }
  const live = () => (opts.active ? opts.active() : true)

  const typing = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null
    return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (!live() || typing(e) || e.ctrlKey || e.metaKey || e.altKey) return
    opts.onGesture?.()
    setDevice('keyboard')
    if (e.code === 'KeyF' && !e.repeat) {
      opts.onSystemKey?.('fullscreen')
      e.preventDefault()
      return
    }
    if (e.code === 'KeyM' && !e.repeat) {
      opts.onSystemKey?.('mute')
      e.preventDefault()
      return
    }
    if (GAME_KEYS.has(e.code)) e.preventDefault()
    const n = NAV_KEYS[e.code]
    // A held arrow repeats in a menu; Enter and Escape do not.
    if (n && (!e.repeat || (n !== 'confirm' && n !== 'back' && n !== 'pause'))) nav.push(n)
    keys.add(e.code)
  }
  const onKeyUp = (e: KeyboardEvent) => {
    keys.delete(e.code)
  }
  const onBlur = () => api.clear()
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onBlur)

  // (poll() runs every frame: it and what it calls make no object, array, closure or string of their own.)
  const pad = (): Gamepad | null => {
    let pads: ArrayLike<Gamepad | null> | undefined
    try {
      pads = navigator.getGamepads?.()
    } catch {
      return null
    }
    if (!pads) return null
    let found = padIndex >= 0 && padIndex < pads.length ? pads[padIndex] : null
    if (!found || !found.connected) {
      found = null
      for (let i = 0; i < pads.length; i++) {
        const p = pads[i]
        if (p && p.connected && p.buttons.length >= 10) {
          found = p
          break
        }
      }
      padIndex = found ? found.index : -1
    }
    return found
  }

  const api: CartInput = {
    drive,
    autoAccel: false,
    get device() {
      return device
    },
    get padConnected() {
      return padConnected
    },
    get padName() {
      return padName
    },
    poll() {
      let steer = (keys.has('ArrowLeft') || keys.has('KeyA') ? 1 : 0) - (keys.has('ArrowRight') || keys.has('KeyD') ? 1 : 0)
      let accel = keys.has('ArrowUp') || keys.has('KeyW') ? 1 : 0
      let brake = keys.has('ArrowDown') || keys.has('KeyS') ? 1 : 0
      let drift = keys.has('Space') || keys.has('ShiftLeft') || keys.has('ShiftRight')
      let item = keys.has('KeyX') || keys.has('KeyE') || keys.has('KeyZ')
      let back = brake > 0

      const p = pad()
      const was = padConnected
      padConnected = !!p
      // Named once for each pad that turns up, not once a frame.
      const index = p ? p.index : -1
      if (index !== namedIndex) {
        namedIndex = index
        padName = p ? p.id.replace(/\s*\(.*\)\s*$/, '').slice(0, 40) : ''
      }
      if (was !== padConnected) opts.onDevice?.(device)
      if (p) {
        const ax = p.axes[0] ?? 0
        const ay = p.axes[1] ?? 0
        const stickX = Math.abs(ax) > DEAD ? (ax - Math.sign(ax) * DEAD) / (1 - DEAD) : 0
        const dpadX = (held(p, 14) ? 1 : 0) - (held(p, 15) ? 1 : 0)
        const padSteer = dpadX || -stickX
        const padAccel = Math.max(held(p, 0) ? 1 : 0, pull(p, 7))
        const padBrake = Math.max(held(p, 1) ? 1 : 0, pull(p, 6))
        const padDrift = held(p, 5)
        const padItem = held(p, 2) || held(p, 4) || held(p, 3)
        const any = padSteer !== 0 || padAccel > 0.1 || padBrake > 0.1 || padDrift || padItem || held(p, 9) || held(p, 12) || held(p, 13)
        if (any) {
          if (device !== 'gamepad') opts.onGesture?.()
          setDevice('gamepad')
        }
        if (device === 'gamepad') {
          steer = padSteer
          accel = padAccel
          brake = padBrake
          drift = padDrift
          item = padItem
          back = ay > 0.55 || held(p, 13)
        }
        // Menu presses: edges, with the stick and D-pad repeating while held.
        const now = performance.now()
        const cur = padCur
        cur.up = ay < -0.55 || held(p, 12)
        cur.down = ay > 0.55 || held(p, 13)
        cur.left = ax < -0.55 || held(p, 14)
        cur.right = ax > 0.55 || held(p, 15)
        cur.confirm = held(p, 0)
        cur.back = held(p, 1)
        cur.pause = held(p, 9)
        for (let i = 0; i < DIRS.length; i++) {
          const n = DIRS[i]
          if (cur[n] && !padPrev[n]) {
            nav.push(n)
            repeatDir = n
            repeatAt = now + 380
          } else if (cur[n] && repeatDir === n && now >= repeatAt) {
            nav.push(n)
            repeatAt = now + 130
          }
        }
        if (repeatDir && !cur[repeatDir as 'up']) repeatDir = null
        if (cur.confirm && !padPrev.confirm) nav.push('confirm')
        if (cur.back && !padPrev.back) nav.push('back')
        if (cur.pause && !padPrev.pause) nav.push('pause')
        padPrev.up = cur.up
        padPrev.down = cur.down
        padPrev.left = cur.left
        padPrev.right = cur.right
        padPrev.confirm = cur.confirm
        padPrev.back = cur.back
        padPrev.pause = cur.pause
      }

      if (device === 'touch') {
        steer = touchSteer || (touch.left ? 1 : 0) - (touch.right ? 1 : 0)
        accel = touch.accel || (api.autoAccel && !touch.brake) ? 1 : 0
        brake = touch.brake ? 1 : 0
        drift = touch.drift
        item = touch.item
        back = false
      }
      drive.steer = Math.max(-1, Math.min(1, steer))
      drive.accel = accel
      drive.brake = brake
      drive.drift = drift
      drive.item = item
      drive.back = back
    },
    takeNav() {
      if (!nav.length) return nav
      const out = nav.slice()
      nav.length = 0
      return out
    },
    setTouch(button, down) {
      touch[button] = down
      if (down) {
        setDevice('touch')
        opts.onGesture?.()
      }
    },
    setTouchSteer(value) {
      touchSteer = value
      if (value !== 0) setDevice('touch')
    },
    touchUsed() {
      setDevice('touch')
      opts.onGesture?.()
    },
    clear() {
      keys.clear()
      for (const b in touch) touch[b as TouchButton] = false
      touchSteer = 0
      nav.length = 0
    },
    rumble(strength, ms) {
      const p = pad()
      const act = (p as unknown as { vibrationActuator?: { playEffect?: (type: string, o: object) => Promise<unknown> } } | null)?.vibrationActuator
      if (device !== 'gamepad' || !act?.playEffect) return
      void act.playEffect('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: strength * 0.6 }).catch(() => {})
    },
    destroy() {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    },
  }
  void target
  return api
}
