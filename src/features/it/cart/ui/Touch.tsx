import { useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, ReactNode, Ref } from 'react'
import type { CartApp } from '../game/app'
import type { TouchButton } from '../game/input'
import { itemIcon } from '../game/render/icons'
import { ITEM_IDS, ITEM_NAMES } from '../game/tuning'
import type { ItemId } from '../game/types'
import { ITEM_HELP } from './nav'
import './hud.css'

// On-screen controls for phones: a steering pad under the left thumb, drift and item under
// the right, a brake. The accelerator holds itself down unless that is switched off in Options.
// The ITEM button wears the item you hold, and at a ramp the DRIFT button turns gold and reads
// TRICK for as long as a press would call one. Held upright, a phone has room under the picture,
// and a card there says what you hold and what it does in a line. Their styles are at the end
// of hud.css; the HUD keeps its gauges clear of them there too.

/** What each item does, for the card: the one line HOW TO PLAY opens with (ui/nav.ts), in the card's capitals. */
const ITEM_LINE = Object.fromEntries(ITEM_IDS.map((id) => [id, ITEM_HELP[id].line.replace(/\.$/, '').toUpperCase()])) as Record<ItemId, string>
const DASH_STATE = ['0', '1', '2', '3']

function Pad({ app, button, className, children, label, padRef }: { app: CartApp; button: TouchButton; className: string; children: ReactNode; label: string; padRef?: Ref<HTMLButtonElement> }) {
  const [down, setDown] = useState(false)
  const set = (on: boolean) => {
    setDown(on)
    app.input.setTouch(button, on)
  }
  useEffect(() => () => app.input.setTouch(button, false), [app, button])
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={label}
      className={`mt-pad ${className}`}
      data-down={down ? 1 : 0}
      ref={padRef}
      onPointerDown={(e) => {
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        set(true)
      }}
      onPointerUp={() => set(false)}
      onPointerCancel={() => set(false)}
      onLostPointerCapture={() => set(false)}
    >
      {children}
    </button>
  )
}

export function TouchControls({ app, autoAccel }: { app: CartApp; autoAccel: boolean }) {
  const knob = useRef<HTMLSpanElement>(null)
  const itemPad = useRef<HTMLButtonElement>(null)
  const itemImg = useRef<HTMLImageElement>(null)
  const dash = useRef<HTMLDivElement>(null)
  const dashImg = useRef<HTMLImageElement>(null)
  const dashName = useRef<HTMLElement>(null)
  const dashLine = useRef<HTMLSpanElement>(null)
  const driftPad = useRef<HTMLButtonElement>(null)
  const driftWord = useRef<HTMLSpanElement>(null)
  useEffect(() => () => app.input.setTouchSteer(0), [app])

  // The ITEM button and the card show what a tap would use: nothing, the roulette rolling, or
  // the item. Written only on a change.
  useEffect(() => {
    let raf = 0
    let shown: ItemId | null = null
    let named: ItemId | null = null
    let state = -1
    let cardState = -1
    let trick = false
    const loop = () => {
      raf = requestAnimationFrame(loop)
      const race = app.race
      // On a ramp the DRIFT button calls a trick: it says so while it would.
      const open = app.hud.on && app.hud.trickOpen
      if (open !== trick) {
        trick = open
        if (driftPad.current) driftPad.current.dataset.trick = open ? '1' : '0'
        if (driftWord.current) driftWord.current.textContent = open ? 'TRICK' : 'DRIFT'
      }
      const me = race && app.me >= 0 ? race.karts[app.me] : null
      const done = !me || me.finished || me.out
      const item = me && !done ? me.item : null
      const next = done ? 0 : me.rouletteT > 0 ? 2 : item ? 1 : 0
      // The card's own states: 3 is before the start and after the end, when there is nothing to say.
      const card = done || !race || race.phase === 'intro' ? 3 : next
      if (item && item !== shown) {
        shown = item
        const url = itemIcon(item)
        if (itemImg.current) itemImg.current.src = url
        if (dashImg.current) dashImg.current.src = url
      }
      if (next !== state || (next === 1 && item !== named)) {
        state = next
        named = next === 1 ? item : null
        if (itemPad.current) itemPad.current.dataset.item = DASH_STATE[next]
        if (dashName.current) dashName.current.textContent = next === 1 && item ? ITEM_NAMES[item] : next === 2 ? 'ROLLING' : 'NO ITEM'
        if (dashLine.current) dashLine.current.textContent = next === 1 && item ? ITEM_LINE[item] : next === 2 ? 'TAP ITEM TO STOP IT EARLY' : 'DRIVE THROUGH AN ITEM BOX'
      }
      if (card !== cardState) {
        cardState = card
        if (dash.current) dash.current.dataset.item = DASH_STATE[card]
      }
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [app])

  const steer = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    // Across the pad, -1 at its left end to 1 at its right, with a little dead middle.
    let v = ((e.clientX - r.left) / r.width) * 2 - 1
    v = Math.max(-1, Math.min(1, v * 1.25))
    if (Math.abs(v) < 0.08) v = 0
    // The game steers left with a positive number.
    app.input.setTouchSteer(-v)
    if (knob.current) knob.current.style.transform = `translateX(${v * r.width * 0.34}px)`
  }
  const release = () => {
    app.input.setTouchSteer(0)
    if (knob.current) knob.current.style.transform = ''
  }

  return (
    <div className="mc-touch">
      <div className="mt-dash" ref={dash} data-item="3">
        <span className="tile">
          <img ref={dashImg} alt="" />
        </span>
        <span className="txt">
          <span className="k">YOU HOLD</span>
          <b ref={dashName} />
          <span className="l" ref={dashLine} />
        </span>
      </div>
      <div
        className="mt-steer"
        role="slider"
        aria-label="Steer"
        aria-valuemin={-1}
        aria-valuemax={1}
        aria-valuenow={0}
        onPointerDown={(e) => {
          e.preventDefault()
          e.currentTarget.setPointerCapture(e.pointerId)
          app.input.touchUsed()
          steer(e)
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) steer(e)
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
      >
        <span className="knob" ref={knob} />
      </div>
      <div className="mt-pads">
        <Pad app={app} button="brake" className="small" label="Brake">
          <span className="o">BRAKE</span>
        </Pad>
        <Pad app={app} button="item" className="item" label="Use item" padRef={itemPad}>
          <img ref={itemImg} alt="" />
          <span className="o">ITEM</span>
        </Pad>
        {autoAccel ? (
          <span />
        ) : (
          <Pad app={app} button="accel" className="small" label="Accelerate">
            <span className="o">GAS</span>
          </Pad>
        )}
        <Pad app={app} button="drift" className="" label="Hop, drift, and trick at a ramp" padRef={driftPad}>
          <span className="o" ref={driftWord}>
            DRIFT
          </span>
        </Pad>
      </div>
      <button type="button" tabIndex={-1} className="mt-pause" onClick={() => app.act({ t: 'pause' })}>
        PAUSE
      </button>
    </div>
  )
}
