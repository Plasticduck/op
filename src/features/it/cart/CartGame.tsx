import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { Gamepad2, Maximize, Volume2, VolumeX } from 'lucide-react'
import { cn } from '@/lib/utils'
import { CartApp } from './game/app'
import type { CartBoardApi } from './game/board'
import { NetSession } from './game/net/session'
import type { NetProvider } from './game/net/types'
import { charArt } from './game/render/art'
import { Hud } from './ui/Hud'
import { Lobby } from './ui/Lobby'
import { PauseMenu, Screens } from './ui/Menus'
import { TouchControls } from './ui/Touch'
import { notePointer, SpanCtx, TallCtx, UnitCtx } from './ui/nav'
import './cart.css'

// Hosts Mighty Kart: a dark stage that fills its parent, the 3D canvas, the HUD and the
// menus over it, a slim header, and touch buttons on touch screens. It takes nothing from
// the app but styling and what it is handed, so the dev page can mount it as is.

export interface CartGameProps {
  /** Whose progress to load and save. */
  userId: string
  /** The name shown to others in a network game. */
  userName?: string
  /** The company leaderboard. Read once, when the game starts. */
  board?: CartBoardApi
  /** How network games find each other. Read once. Without it, PLAY TOGETHER says it is unavailable. */
  net?: NetProvider
  /** Dev page: false skips the direct link between players and goes through the message channel at once. */
  netDirect?: boolean
  /** Dev page: no race behind the menus, and window.__cart. */
  quiet?: boolean
  debug?: boolean
  manual?: boolean
  headerExtra?: ReactNode
  className?: string
}

const headerButton =
  'inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-ink-invert-muted transition ' +
  'hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'

const XBOX: [string, string][] = [
  ['Stick', 'Steer'],
  ['A or RT', 'Gas'],
  ['B or LT', 'Brake'],
  ['RB', 'Hop, drift, trick at a ramp'],
  ['X or LB', 'Item'],
  ['Menu', 'Pause'],
]
const KEYBOARD: [string, string][] = [
  ['Arrows or W A S D', 'Drive'],
  ['Space or Shift', 'Hop, drift, trick at a ramp'],
  ['X or E', 'Item'],
  ['Esc', 'Pause'],
  ['F', 'Full screen'],
  ['M', 'Mute'],
]

export function CartGame({ userId, userName, board, net, netDirect = true, quiet = false, debug = false, manual = false, headerExtra, className }: CartGameProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [app, setApp] = useState<CartApp | null>(null)
  const [unit, setUnit] = useState(16)
  const [tall, setTall] = useState(false)
  const [span, setSpan] = useState({ w: 60, h: 34 })
  // Read once, like the board: a new object from a re-render must not restart the game.
  const boardRef = useRef(board)
  const netRef = useRef(net)
  const directRef = useRef(netDirect)
  const nameRef = useRef(userName)
  const [session, setSession] = useState<NetSession | null>(null)
  const art = useMemo(() => charArt(), [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const a = CartApp.create(canvas, { userId, board: boardRef.current, fullscreenTarget: rootRef.current, quiet })
    a.manual = manual
    setApp(a)
    // The room for PLAY TOGETHER lives as long as the game does: through the lobby, a race and back.
    const room = netRef.current ? new NetSession(a, netRef.current, nameRef.current ?? '', { direct: directRef.current }) : null
    setSession(room)
    if (debug) Object.assign(window, { __cart: a, __cartNet: room })
    canvas.focus({ preventScroll: true })
    return () => {
      room?.destroy()
      setSession(null)
      a.destroy()
      setApp(null)
      if (debug) Object.assign(window, { __cart: undefined, __cartNet: undefined })
    }
  }, [userId, quiet, debug, manual])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage || !app) return
    const fit = () => {
      const w = stage.clientWidth
      const h = stage.clientHeight
      app.resize(w, h)
      // The stage in em is one of two shapes, whichever comes out larger on this screen: wide
      // (34 tall, 58 or more across) or tall (30 across, 48 or more tall). A 16:9 screen and an
      // upright phone get exactly h / 34 and w / 30; a squarer one is fitted so neither layout
      // is squeezed.
      const wide = Math.min(h / 34, w / 58)
      const upright = Math.min(w / 30, h / 48)
      const px = Math.max(9, Math.min(64, Math.max(wide, upright)))
      setUnit(px)
      setTall(upright > wide)
      const ew = Math.round(w / px)
      const eh = Math.round(h / px)
      setSpan((s) => (s.w === ew && s.h === eh ? s : { w: ew, h: eh }))
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(stage)
    return () => ro.disconnect()
  }, [app])

  const subscribe = useCallback((fn: () => void) => (app ? app.subscribe(fn) : () => {}), [app])
  const ui = useSyncExternalStore(subscribe, () => (app ? app.getUi() : null))

  const fullscreen = ui?.fullscreen ?? false
  const muted = ui?.muted ?? false
  const device = ui?.device ?? 'keyboard'
  const racing = ui?.screen === 'race'
  const touchRace = device === 'touch' && racing && !ui?.paused
  const focusCanvas = () => canvasRef.current?.focus({ preventScroll: true })

  return (
    <div ref={rootRef} className={cn('flex h-full min-h-0 w-full touch-none select-none flex-col overflow-hidden text-ink-invert', fullscreen ? 'bg-black' : 'bg-shell', className)} onContextMenu={device === 'touch' ? (e) => e.preventDefault() : undefined}>
      {!fullscreen && (
        <header className="flex h-10 shrink-0 items-center gap-2 border-b border-white/10 px-3">
          <h1 className="min-w-0 truncate text-sm font-semibold tracking-wide text-white">Mighty Kart</h1>
          <span
            role="status"
            title={ui?.padConnected ? undefined : 'Press any button on the controller to wake it up'}
            className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium', ui?.padConnected ? 'bg-emerald-400/15 text-emerald-300' : 'bg-white/10 text-ink-invert-muted')}
          >
            <Gamepad2 className="size-3.5 shrink-0" aria-hidden />
            <span className={device === 'touch' && !ui?.padConnected ? 'sr-only' : 'sr-only sm:not-sr-only'}>{ui?.padConnected ? 'Controller connected' : 'No controller. Press any button on it.'}</span>
          </span>
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {headerExtra}
            <button
              type="button"
              className={headerButton}
              title="Sound (M)"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                app?.audio.unlock()
                app?.act({ t: 'mute' })
                focusCanvas()
              }}
            >
              {muted || ui?.audioLocked ? <VolumeX className="size-4" aria-hidden /> : <Volume2 className="size-4" aria-hidden />}
              <span className="sr-only sm:not-sr-only">{muted ? 'Sound off' : ui?.audioLocked ? (device === 'touch' ? 'Tap for sound' : 'Click for sound') : 'Sound on'}</span>
            </button>
            {typeof document !== 'undefined' && document.fullscreenEnabled && (
              <button
                type="button"
                className={headerButton}
                title="Full screen (F)"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  app?.act({ t: 'fullscreen' })
                  focusCanvas()
                }}
              >
                <Maximize className="size-4" aria-hidden />
                <span className="sr-only sm:not-sr-only">Full screen</span>
              </button>
            )}
          </div>
        </header>
      )}

      <div className="relative flex min-h-0 flex-1 flex-col">
        {/* An upright phone in a race: the picture on top at its own height, the buttons get the rest. */}
        <div
          ref={stageRef}
          className={cn('mc-stage min-h-0 flex-1', touchRace && 'mc-touchmode portrait:aspect-video portrait:flex-none')}
          style={{ fontSize: unit }}
          data-shape={tall ? 'tall' : 'wide'}
          onPointerDownCapture={(e) => notePointer(e)}
          onPointerDown={(e) => {
            app?.audio.unlock()
            if (e.pointerType === 'touch') app?.input.touchUsed()
            if ((e.target as HTMLElement).tagName !== 'INPUT') focusCanvas()
          }}
        >
          <canvas ref={canvasRef} className="mc-canvas" tabIndex={0} role="application" aria-label="Mighty Kart, a kart racing game. Arrow keys or W A S D to drive, Space to hop, drift and call a trick at a ramp, X to use an item, Escape to pause." />
          {app && ui && (
            <UnitCtx.Provider value={unit}>
              <Hud app={app} art={art} />
              <TallCtx.Provider value={tall}>
                {!racing && (
                  <div className="mc-layer">
                    <SpanCtx.Provider value={span}>
                      <Screens app={app} ui={ui} art={art} lobby={<Lobby app={app} ui={ui} art={art} session={session} />} />
                    </SpanCtx.Provider>
                  </div>
                )}
                {racing && ui.paused && (
                  <div className="mc-layer">
                    <PauseMenu app={app} ui={ui} net={!!app.net} />
                  </div>
                )}
              </TallCtx.Provider>
            </UnitCtx.Provider>
          )}
        </div>
        {app && ui && touchRace && (
          <div className="pointer-events-none portrait:relative portrait:min-h-0 portrait:flex-1 landscape:absolute landscape:inset-0" style={{ fontSize: Math.max(13, unit) }}>
            <TouchControls app={app} autoAccel={ui.save.autoAccel} />
          </div>
        )}
      </div>

      {/* How to drive, for the device in hand. The menus say what their own buttons do. */}
      {!fullscreen && device !== 'touch' && (
        <footer className="flex h-8 shrink-0 items-center justify-center overflow-hidden border-t border-white/10 px-3 text-[11px] leading-5 text-ink-invert-muted">{device === 'gamepad' ? <Legend title="Xbox controller" keys={XBOX} /> : <Legend title="Keyboard" keys={KEYBOARD} />}</footer>
      )}
    </div>
  )
}

function Legend({ title, keys }: { title: string; keys: [string, string][] }) {
  return (
    <div className="flex items-center justify-center gap-x-3 whitespace-nowrap">
      <span className="font-semibold uppercase tracking-wider text-white">{title}</span>
      {keys.map(([key, what]) => (
        <span key={what} className="whitespace-nowrap">
          <kbd className="rounded border border-white/15 bg-white/10 px-1.5 py-px font-sans text-[11px] font-medium text-ink-invert">{key}</kbd> {what}
        </span>
      ))}
    </div>
  )
}
