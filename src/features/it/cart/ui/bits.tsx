import { useContext, useEffect, useId, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import type { CartApp, UiState } from '../game/app'
import type { CharArt, FaceId, SpriteFrame } from '../game/art/types'
import { frameStyle } from '../game/render/art'
import type { ArenaId, TrackId } from '../game/types'
import { arenaPlan, pointerMoved, trackOutline, UnitCtx } from './nav'

// The pieces every screen is built from: the characters' pictures, the wordmark, trophies,
// little maps, the frame round a screen and the bar that says what the buttons do.

/** One frame of a character atlas, `h` em tall. */
export function Sprite({ art, f, h, flip, className, style }: { art: CharArt; f: SpriteFrame; h: number; flip?: boolean; className?: string; style?: CSSProperties }) {
  const unit = useContext(UnitCtx)
  // Mirrored with `scale`, not `transform`: an animation of the transform must not undo it.
  return <span className={className} style={{ display: 'inline-block', flex: 'none', ...frameStyle(art, f, Math.round(h * unit)), scale: flip ? '-1 1' : undefined, ...style }} />
}

/** A character's portrait in a circle, `size` em across. */
export function Face({ art, face = 'happy', size, ring }: { art: CharArt; face?: FaceId; size: number; ring?: string }) {
  const unit = useContext(UnitCtx)
  const px = Math.round(size * unit)
  const f = art.faces[face]
  const s = frameStyle(art, f, px)
  const w = (f.w / f.h) * px
  return (
    <span className="mc-face" style={{ width: px, height: px, position: 'relative', overflow: 'hidden', display: 'inline-block', border: ring ? `${Math.max(2, px * 0.06)}px solid ${ring}` : undefined, boxSizing: 'border-box' }}>
      <span style={{ ...s, position: 'absolute', left: (px - w) / 2, top: 0 }} />
    </span>
  )
}

/** A character's portrait uncropped, as wide as it can be in a box `w` by `h` em, standing on the box's floor. */
export function Portrait({ art, face = 'happy', w, h }: { art: CharArt; face?: FaceId; w: number; h: number }) {
  const unit = useContext(UnitCtx)
  const f = art.faces[face]
  const tall = Math.round(Math.min(h, (w * f.h) / f.w) * unit)
  return (
    <span className="mk-portrait" style={{ width: Math.round(w * unit), height: Math.round(h * unit) }}>
      <span style={frameStyle(art, f, tall)} />
    </span>
  )
}

export function Btn({ on, onPick, onHover, children, tone, disabled, i }: { on?: boolean; onPick: () => void; onHover?: () => void; children: ReactNode; tone?: 'red' | 'ghost'; disabled?: boolean; i?: number }) {
  return (
    <button type="button" className={`mk-btn ${tone ?? ''}`} data-on={on ? 1 : 0} disabled={disabled} onClick={onPick} onPointerMove={onHover && ((e) => pointerMoved(e) && onHover())} tabIndex={-1} style={i === undefined ? undefined : ({ '--i': i } as CSSProperties)}>
      <span>{children}</span>
    </button>
  )
}

/** The MIGHTY KART wordmark: two stacked words on a wash of blue, with a checkered tail. `size` is its height in em. */
export function Wordmark({ size = 12 }: { size?: number }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  const word = (text: string, y: number, fs: number, len: number, fill: string) => (
    <>
      <text x="330" y={y + 13} fontSize={fs} textLength={len} lengthAdjust="spacingAndGlyphs" textAnchor="middle" fill="#0b1638" stroke="#0b1638" strokeWidth="40" strokeLinejoin="round">
        {text}
      </text>
      <text x="330" y={y} fontSize={fs} textLength={len} lengthAdjust="spacingAndGlyphs" textAnchor="middle" fill="#0b1638" stroke="#0b1638" strokeWidth="40" strokeLinejoin="round">
        {text}
      </text>
      <text x="330" y={y} fontSize={fs} textLength={len} lengthAdjust="spacingAndGlyphs" textAnchor="middle" fill="#fff" stroke="#fff" strokeWidth="19" strokeLinejoin="round">
        {text}
      </text>
      <text x="330" y={y} fontSize={fs} textLength={len} lengthAdjust="spacingAndGlyphs" textAnchor="middle" fill={fill}>
        {text}
      </text>
    </>
  )
  return (
    <svg className="mk-wordmark" viewBox="-14 0 744 392" style={{ height: `${size}em`, width: `${(size * 744) / 392}em` }} role="img" aria-label="Mighty Kart">
      <defs>
        <linearGradient id={`${id}r`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ff8a6b" />
          <stop offset="0.45" stopColor="#ee2b30" />
          <stop offset="1" stopColor="#a30d19" />
        </linearGradient>
        <linearGradient id={`${id}b`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#8fe3ff" />
          <stop offset="0.45" stopColor="#1f8bea" />
          <stop offset="1" stopColor="#0d3aa0" />
        </linearGradient>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#bdeeff" />
          <stop offset="0.4" stopColor="#35c0ff" />
          <stop offset="1" stopColor="#1557c8" />
        </linearGradient>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0.85" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <pattern id={`${id}c`} width="28" height="28" patternUnits="userSpaceOnUse">
          <rect width="28" height="28" fill="#fff" />
          <rect width="14" height="14" fill="#10131a" />
          <rect x="14" y="14" width="14" height="14" fill="#10131a" />
        </pattern>
        <clipPath id={`${id}k`}>
          <text x="330" y="150" fontSize="140" textLength="520" lengthAdjust="spacingAndGlyphs" textAnchor="middle">
            MIGHTY
          </text>
          <text x="330" y="318" fontSize="192" textLength="560" lengthAdjust="spacingAndGlyphs" textAnchor="middle">
            KART
          </text>
        </clipPath>
        <clipPath id={`${id}t`}>
          <rect x="0" y="0" width="660" height="98" />
          <rect x="0" y="170" width="660" height="78" />
        </clipPath>
      </defs>
      <g transform="translate(34 0) skewX(-9) rotate(-4 330 186)">
        {/* The flag that trails off the last letter, and the wash of blue under the words. */}
        <g transform="translate(540 172) rotate(-9) scale(1.25)">
          <path d="M0 0 C40 -22 78 18 122 -6 L122 78 C78 102 40 62 0 84 Z" fill={`url(#${id}c)`} stroke="#0b1638" strokeWidth="8" strokeLinejoin="round" />
        </g>
        <path d="M-8 340 C200 314 450 314 704 338 L696 362 C450 342 200 346 -2 378 Z" fill={`url(#${id}s)`} stroke="#0b1638" strokeWidth="8" strokeLinejoin="round" />
        <path d="M30 348 C230 326 440 325 670 342" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity="0.85" />
        {word('MIGHTY', 150, 140, 520, `url(#${id}r)`)}
        {word('KART', 318, 192, 560, `url(#${id}b)`)}
        {/* Gloss on the top half of each word, and a sheen that crosses now and then. */}
        <g clipPath={`url(#${id}k)`}>
          <g clipPath={`url(#${id}t)`}>
            <rect x="0" y="0" width="660" height="372" fill="#fff" opacity="0.22" />
          </g>
          <rect className="sheen" x="-80" y="0" width="90" height="372" fill={`url(#${id}g)`} transform="skewX(-20)" />
        </g>
        {/* Soap and shine. */}
        <g className="float">
          <circle cx="34" cy="64" r="20" fill="#35c0ff" fillOpacity="0.5" stroke="#fff" strokeWidth="4" />
          <circle cx="27" cy="57" r="5" fill="#fff" />
          <circle cx="66" cy="28" r="10" fill="#35c0ff" fillOpacity="0.5" stroke="#fff" strokeWidth="3" />
        </g>
        <g className="float b">
          <circle cx="626" cy="120" r="15" fill="#35c0ff" fillOpacity="0.5" stroke="#fff" strokeWidth="4" />
          <circle cx="621" cy="115" r="4" fill="#fff" />
          <circle cx="604" cy="84" r="8" fill="#35c0ff" fillOpacity="0.5" stroke="#fff" strokeWidth="3" />
        </g>
        <path className="twinkle" d="M586 20 L594 44 L618 52 L594 60 L586 84 L578 60 L554 52 L578 44 Z" fill="#fff6b8" stroke="#0b1638" strokeWidth="4" strokeLinejoin="round" />
        <path className="twinkle b" d="M92 196 L98 212 L114 218 L98 224 L92 240 L86 224 L70 218 L86 212 Z" fill="#fff" stroke="#0b1638" strokeWidth="4" strokeLinejoin="round" />
      </g>
    </svg>
  )
}

const CUP_METAL = [
  ['#3a4a86', '#27356b', '#1b2550'],
  ['#ffd2a6', '#d9843f', '#8a4513'],
  ['#ffffff', '#cfd8e3', '#7f8ea3'],
  ['#fff3a6', '#ffd21f', '#d98900'],
]

/** A trophy cup, `size` em tall: 3 gold, 2 silver, 1 bronze, 0 not won yet (a dark shape). */
export function Trophy({ level, size, emblem }: { level: number; size: number; emblem?: 'suds' | 'shine' }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  const [hi, mid, lo] = CUP_METAL[Math.max(0, Math.min(3, level))]
  const line = level ? '#0b1638' : 'rgba(190,210,255,0.7)'
  const mark = level ? '#0b1638' : 'rgba(190,210,255,0.6)'
  return (
    <svg className="mk-trophy" viewBox="0 0 100 112" style={{ height: `${size}em`, width: `${(size * 100) / 112}em` }} aria-hidden>
      <defs>
        <linearGradient id={`${id}m`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={hi} />
          <stop offset="0.5" stopColor={mid} />
          <stop offset="1" stopColor={lo} />
        </linearGradient>
      </defs>
      <g stroke={line} strokeWidth="4" strokeLinejoin="round" strokeLinecap="round">
        <path d="M24 22 C6 20 6 50 30 54" fill="none" strokeWidth="7" stroke={level ? lo : line} />
        <path d="M76 22 C94 20 94 50 70 54" fill="none" strokeWidth="7" stroke={level ? lo : line} />
        <path d="M22 10 H78 V34 C78 56 66 68 50 68 C34 68 22 56 22 34 Z" fill={`url(#${id}m)`} />
        <path d="M44 68 H56 V84 H44 Z" fill={`url(#${id}m)`} />
        <path d="M28 84 H72 L76 104 H24 Z" fill={`url(#${id}m)`} />
      </g>
      {level > 0 && <path d="M29 15 H37 V36 C37 48 40 56 44 61 C34 56 29 46 29 34 Z" fill="#fff" opacity="0.6" />}
      {emblem === 'suds' && (
        <g fill="none" stroke={mark} strokeWidth="3.4">
          <circle cx="46" cy="40" r="9" />
          <circle cx="62" cy="30" r="6" />
          <circle cx="60" cy="48" r="4" />
        </g>
      )}
      {emblem === 'shine' && <path d="M53 20 L57 34 L71 38 L57 42 L53 56 L49 42 L35 38 L49 34 Z" fill={mark} />}
    </svg>
  )
}

/** A track's circuit from above, `size` em square, the way the race's own map shows it. */
export function TrackMap({ id, size }: { id: TrackId; size: number }) {
  const o = trackOutline(id)
  return (
    <svg className="mk-map" viewBox="0 0 100 100" style={{ width: `${size}em`, height: `${size}em` }} aria-hidden>
      {o && (
        <>
          <path d={o.d} fill="none" stroke="#0b1638" strokeWidth={o.road + 5.5} strokeLinejoin="round" />
          <path d={o.d} fill="none" stroke="#fff" strokeWidth={o.road + 1.2} strokeLinejoin="round" />
          <g transform={`translate(${o.sx.toFixed(1)} ${o.sy.toFixed(1)}) rotate(${o.sdeg.toFixed(0)})`}>
            <rect x="-2.2" y={-(o.road / 2 + 3.4)} width="4.4" height={o.road + 6.8} rx="1" fill="#e8262d" stroke="#0b1638" strokeWidth="1.6" />
            <path d="M5.5 -4.6 L13.5 0 L5.5 4.6 Z" fill="#ffd21f" stroke="#0b1638" strokeWidth="1.6" strokeLinejoin="round" />
          </g>
        </>
      )}
    </svg>
  )
}

/** A battle arena from above, `size` em square. */
export function ArenaMap({ id, size }: { id: ArenaId; size: number }) {
  const p = arenaPlan(id)
  return (
    <svg className="mk-map" viewBox="0 0 100 100" style={{ width: `${size}em`, height: `${size}em` }} aria-hidden>
      {p && (
        <>
          <rect x={p.x} y={p.y} width={p.w} height={p.h} rx="4" fill="rgba(8,14,44,0.6)" stroke="#fff" strokeWidth="3.4" />
          {p.patches.map(([x, y, r, tint], i) => (
            <circle key={`p${i}`} cx={x} cy={y} r={r} fill={tint} opacity="0.85" />
          ))}
          {p.blocks.map(([x, y, w, h], i) => (
            <rect key={i} x={x} y={y} width={Math.max(2.2, w)} height={Math.max(2.2, h)} rx="0.8" fill="#fff" stroke="#0b1638" strokeWidth="0.9" />
          ))}
          {p.boxes.map(([x, y], i) => (
            <rect key={`b${i}`} x={x - 1.7} y={y - 1.7} width="3.4" height="3.4" rx="0.6" fill="#ffd21f" stroke="#0b1638" strokeWidth="0.8" transform={`rotate(45 ${x} ${y})`} />
          ))}
        </>
      )}
    </svg>
  )
}

/** A stat out of five, as slanted pips that light in turn. */
export function Pips({ n, of = 5 }: { n: number; of?: number }) {
  return (
    <span className="mk-stat">
      {Array.from({ length: of }, (_, k) => (
        <i key={k} className={k < n ? 'on' : ''} style={{ '--k': k } as CSSProperties} />
      ))}
    </span>
  )
}

/** A number that counts up to `to` after `delay` ms. */
export function Count({ to, from = 0, delay = 0, dur = 600, pre = '', post = '' }: { to: number; from?: number; delay?: number; dur?: number; pre?: string; post?: string }) {
  const [v, setV] = useState(from)
  useEffect(() => {
    let raf = 0
    const t0 = performance.now() + delay
    const tick = (now: number) => {
      const k = Math.max(0, Math.min(1, (now - t0) / Math.max(1, dur)))
      setV(Math.round(from + (to - from) * k))
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [to, from, delay, dur])
  return (
    <>
      {pre}
      {v}
      {post}
    </>
  )
}

const BUBBLES = [
  [6, 2.2, 15, 0],
  [17, 1.2, 21, -6],
  [29, 3, 18, -11],
  [43, 1.5, 24, -3],
  [56, 2.4, 17, -14],
  [68, 1.1, 22, -9],
  [79, 3.2, 20, -1],
  [91, 1.7, 16, -12],
]

/** The backdrop's moving parts: sunburst, halftone and rising bubbles. */
export function Backdrop() {
  return (
    <div className="mk-fx" aria-hidden>
      <div className="mk-rays" />
      <div className="mk-dots" />
      {BUBBLES.map(([left, size, secs, delay], i) => (
        <span key={i} className="mk-bub" style={{ left: `${left}%`, width: `${size}em`, height: `${size}em`, animationDuration: `${secs}s`, animationDelay: `${delay}s` }} />
      ))}
    </div>
  )
}

const CONFETTI_TINTS = ['#e8262d', '#ffd21f', '#35c0ff', '#ffffff', '#1f7ae0', '#ff8a6b']

/** Confetti over the whole screen, for the podium. */
export function Confetti({ n = 44 }: { n?: number }) {
  return (
    <div className="mk-fx mk-confetti" aria-hidden>
      {Array.from({ length: n }, (_, i) => {
        // The same scatter every time, from the piece's number: three irrational steps, so no two
        // pieces share a place, a speed and a moment (whole-number steps fell in visible threes).
        const a = (i * 0.618034) % 1
        const b = (i * 0.754878) % 1
        const c = (i * 0.569841) % 1
        const secs = 3 + c * 2.8
        return <i key={i} style={{ left: `${(a * 100).toFixed(1)}%`, background: CONFETTI_TINTS[i % CONFETTI_TINTS.length], animationDuration: `${secs.toFixed(2)}s`, animationDelay: `${(-b * secs).toFixed(2)}s`, '--sx': `${(c * 9 - 4.5).toFixed(1)}em`, '--rot': `${Math.round(200 + b * 900)}deg` } as CSSProperties} />
      })}
    </div>
  )
}

function PadGlyph() {
  return (
    <span className="mk-g">
      <svg viewBox="0 0 28 28" aria-hidden>
        <path d="M10 2 H18 V10 H26 V18 H18 V26 H10 V18 H2 V10 H10 Z" fill="#fff" stroke="#6f84b5" strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M14 4.6 L16.8 8.4 H11.2 Z M14 23.4 L16.8 19.6 H11.2 Z M4.6 14 L8.4 11.2 V16.8 Z M23.4 14 L19.6 11.2 V16.8 Z" fill="#0b1638" />
      </svg>
    </span>
  )
}

function SideGlyph() {
  return (
    <span className="mk-g">
      <svg viewBox="0 0 28 28" aria-hidden>
        <rect x="2" y="9" width="24" height="10" rx="2.4" fill="#fff" stroke="#6f84b5" strokeWidth="1.6" />
        <path d="M4.8 14 L9.4 10.8 V17.2 Z M23.2 14 L18.6 10.8 V17.2 Z" fill="#0b1638" />
      </svg>
    </span>
  )
}

export interface PromptSet {
  /** What moving the highlight does (default CHOOSE); null for a screen with nothing to move. */
  move?: string | null
  /** What left and right do, where that is its own thing (CHANGE, PAGE). */
  side?: string | null
  /** What confirm does (default OK); null where it does nothing. */
  ok?: string | null
  /** What back does (default BACK); null where there is no way back. */
  back?: string | null
  /** A touch screen gets the confirm button too: a tap on this screen only highlights. */
  tap?: boolean
}

/**
 * The bar along the bottom of every screen: a line about the highlighted choice on the left,
 * and on the right what the buttons do, drawn for the device in hand. The OK and BACK prompts
 * are buttons themselves, for a mouse. A touch screen gets only BACK, since everything else on
 * it is tapped where it is, unless the screen asks for the confirm button as well (`tap`).
 */
export function Prompts({ app, ui, hint, move = 'CHOOSE', side = null, ok = 'OK', back = 'BACK', tap = false }: PromptSet & { app: CartApp; ui: UiState; hint?: ReactNode }) {
  const d = ui.device
  return (
    <div className="mk-prompts">
      <div className="mk-hint">{hint}</div>
      <div className="mk-pr">
        {d !== 'touch' && move && (
          <span className="mk-p">
            <PadGlyph />
            {move}
          </span>
        )}
        {d !== 'touch' && side && (
          <span className="mk-p">
            <SideGlyph />
            {side}
          </span>
        )}
        {back && (
          <button type="button" tabIndex={-1} className={`mk-p ${d === 'touch' ? 'pill' : ''}`} onClick={() => app.press('back')}>
            {d === 'gamepad' ? <span className="mk-g round b">B</span> : d === 'keyboard' ? <span className="mk-g key">ESC</span> : null}
            {back}
          </button>
        )}
        {ok && (d !== 'touch' || tap) && (
          <button type="button" tabIndex={-1} className={`mk-p ${d === 'touch' ? 'pill go' : ''}`} onClick={() => app.press('confirm')}>
            {d === 'gamepad' ? <span className="mk-g round a">A</span> : d === 'keyboard' ? <span className="mk-g key">ENTER</span> : null}
            {ok}
          </button>
        )}
      </div>
    </div>
  )
}

/**
 * A screen: its name on the ribbon, what has been chosen so far beside it, the content, and
 * the prompt bar. `look` is what lies behind it: 'bg' the soap-blue backdrop, 'night' the
 * ceremony's, 'dim' and 'show' leave the race in view.
 */
export function Frame({
  app,
  ui,
  title,
  kick,
  crumbs,
  hint,
  look = 'bg',
  fx,
  over,
  top,
  children,
  ...prompts
}: PromptSet & {
  app: CartApp
  ui: UiState
  title: string
  kick?: string
  crumbs?: ReactNode
  hint?: ReactNode
  look?: 'bg' | 'night' | 'dim' | 'show'
  /** More for the backdrop, behind everything (spotlights). */
  fx?: ReactNode
  /** Something over the whole screen (confetti, the card shown while a track loads). */
  over?: ReactNode
  /** The content hangs from the top instead of sitting in the middle: a screen with pages, whose tabs must not jump as the pages change height. */
  top?: boolean
  children: ReactNode
}) {
  return (
    <div className={`mk-screen ${look}`}>
      {(look === 'bg' || look === 'night') && <Backdrop />}
      {fx}
      <div className="mk-wipe" aria-hidden />
      <div className="mk-head">
        <div className="mk-ribbon">
          {kick && <span className="kick">{kick}</span>}
          <h2>{title}</h2>
        </div>
        {crumbs && <div className="mk-crumbs">{crumbs}</div>}
      </div>
      <div className={top ? 'mk-body top' : 'mk-body'}>{children}</div>
      <Prompts app={app} ui={ui} hint={hint} {...prompts} />
      {over}
    </div>
  )
}

/** A row of an options list: a name, its value, and arrows where left and right change it. */
export function OptRow({ on, label, value, onLeft, onRight, onPick, onHover, tone, disabled, i }: { on: boolean; label: ReactNode; value?: ReactNode; onLeft?: () => void; onRight?: () => void; onPick: () => void; onHover?: () => void; tone?: 'red' | 'ghost'; disabled?: boolean; i?: number }) {
  const stop = (fn: () => void) => (e: { stopPropagation: () => void }) => {
    e.stopPropagation()
    if (!disabled) fn()
  }
  return (
    <div role="button" tabIndex={-1} aria-disabled={disabled || undefined} className={`mk-opt ${tone ?? ''} ${value === undefined ? 'center' : ''}`} data-on={on ? 1 : 0} style={{ '--i': i ?? 0 } as CSSProperties} onClick={() => !disabled && onPick()} onPointerMove={onHover && ((e) => pointerMoved(e) && onHover())}>
      <span className="lab">{label}</span>
      {value !== undefined && (
        <span className="val">
          {onLeft && <button type="button" tabIndex={-1} className="mk-arrow l" aria-label="Less" onClick={stop(onLeft)} />}
          {value}
          {onRight && <button type="button" tabIndex={-1} className="mk-arrow" aria-label="More" onClick={stop(onRight)} />}
        </span>
      )}
    </div>
  )
}
