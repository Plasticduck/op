import { useContext, useEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import type { CartApp, GameMode, ResultRow, UiState } from '../game/app'
import { cleanName } from '../game/board'
import type { BoardKind, BoardRow } from '../game/board'
import type { Nav } from '../game/input'
import type { ArtSet } from '../game/render/art'
import { itemIcon } from '../game/render/icons'
import { ROSTER, SHORT_NAME } from '../game/roster'
import { clock, ordinal } from '../game/save'
import { ARENAS, CUPS, TRACKS } from '../game/tracks'
import { CLASS_NAMES, ITEM_IDS, ITEM_NAMES } from '../game/tuning'
import { CHAR_IDS } from '../game/types'
import type { ArenaId, CharId, CupDef, SpeedClass, TrackId } from '../game/types'
import { ArenaMap, Backdrop, Btn, Confetti, Count, Face, Frame, OptRow, Pips, Portrait, Prompts, Sprite, TrackMap, Trophy, Wordmark } from './bits'
import { byFinger, ITEM_HELP, pointerMoved, SpanCtx, TallCtx, useNav } from './nav'

// Every screen that is not the race itself. Each is a small component with its own
// highlighted option; the keyboard, a controller, the mouse and a finger all drive the same one.

interface P {
  app: CartApp
  ui: UiState
  art: ArtSet
}

const MEDAL_NAME = ['', 'BRONZE', 'SILVER', 'GOLD']
const MODE_NAME: Record<GameMode, string> = { gp: 'GRAND PRIX', battle: 'BATTLE', net: 'PLAY TOGETHER' }
/** How tall each racer stands beside Maxx. */
const TALL: Record<CharId, number> = { maxx: 1, tilly: 0.74, bubbles: 0.72, dusty: 0.95, sunny: 0.98, muddy: 0.7 }
const CUP_TONE: Record<string, [string, string]> = { suds: ['#27a9ee', '#1259b4'], shine: ['#ef3a3a', '#9c0f18'] }

function tone(a: string, b: string, i = 0): CSSProperties {
  return { '--tone': a, '--tone-d': b, '--i': i } as CSSProperties
}

function where(id: TrackId): string {
  const t = TRACKS[id]
  return t ? `${t.city.toUpperCase()}, ${t.state}` : id.toUpperCase()
}

/** Run something a moment from now, once: the choice plays out on screen first. */
function useLater(): [boolean, (fn: () => void, ms: number) => void] {
  const [busy, setBusy] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )
  const later = (fn: () => void, ms: number) => {
    if (timer.current) return
    setBusy(true)
    timer.current = setTimeout(fn, ms)
  }
  return [busy, later]
}

/**
 * False for a screen's first moments. The button that goes on from the results is the same one
 * that was the gas a second ago: a press still on its way from the race must not skip them.
 */
function useArmed(ms: number): boolean {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setArmed(true), ms)
    return () => clearTimeout(t)
  }, [ms])
  return armed
}

/** What has been chosen so far, up beside the ribbon. */
function Crumbs({ ui, art, cls, racer }: { ui: UiState; art: ArtSet; cls?: boolean; racer?: boolean }) {
  return (
    <>
      <span className="mk-crumb">{MODE_NAME[ui.mode]}</span>
      {cls && ui.mode === 'gp' && <span className="mk-crumb">{CLASS_NAMES[ui.speedClass]}</span>}
      {racer && (
        <span className="mk-crumb face">
          <Face art={art[ui.char]} size={1.5} />
          {SHORT_NAME[ui.char]}
        </span>
      )}
    </>
  )
}

/** Loading the track takes a moment: say where we are going while it does. */
function Launch({ title, sub }: { title: string; sub?: string }) {
  return (
    <div className="mk-launch">
      <div className="in">
        <div className="mk-launch-t mc-out">{title}</div>
        {sub && <div className="mk-launch-s">{sub}</div>}
        <div className="mk-loading">
          <i />
          <i />
          <i />
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- title

function Castmate({ art, c, h, flip, pull, z, i }: { art: ArtSet; c: CharId; h: number; flip?: boolean; pull: number; z: number; i: number }) {
  const a = art[c]
  return (
    <span className="mk-castmate" style={{ marginLeft: `${pull}em`, zIndex: z }}>
      <Sprite className="spr" art={a} f={a.body.front34 ?? a.body.front} h={h * TALL[c]} flip={flip} style={{ animationDuration: `${1.5 + i * 0.17}s`, animationDelay: `${-i * 0.33}s` }} />
    </span>
  )
}

function Title({ app, ui, art }: P) {
  const tall = useContext(TallCtx)
  const options: [string, string, () => void][] = [['PLAY', 'Grand Prix, Battle, or race your coworkers.', () => app.act({ t: 'start' })]]
  if (ui.hasBoard) options.push(['LEADERBOARD', 'The fastest in the company, track by track.', () => app.act({ t: 'open', screen: 'boards' })])
  options.push(['HOW TO PLAY', 'The controls, the drift, the rocket start and every item.', () => app.act({ t: 'open', screen: 'howto' })], ['OPTIONS', 'Music, sound and the rest.', () => app.act({ t: 'open', screen: 'options' })])
  const [index, hover] = useNav(app, options.length, { onPick: (i) => options[i][2]() })
  // Three racers a side need about 19 em each side of the menu: in a squarer window they stand
  // smaller, all six still in view. On a short phone the logo and the cast give up height the
  // same way, so the last button is never under the prompt bar.
  const span = useContext(SpanCtx)
  const fit = tall ? Math.max(0.62, Math.min(1, (span.h - 27.5) / 23.8)) : 1
  const h = tall ? 9.2 * fit : Math.max(7.4, Math.min(11.6, (11.6 * (span.w - 29)) / 38))
  // How far each racer tucks behind the one before, which shrinks with them.
  const k = tall ? fit : h / 11.6
  const left = (
    <div className="mk-cast l">
      <Castmate art={art} c="bubbles" h={h} pull={0} z={1} i={2} />
      <Castmate art={art} c="tilly" h={h} pull={-2.6 * k} z={2} i={1} />
      <Castmate art={art} c="maxx" h={h} pull={(tall ? -2.8 : -3) * k} z={3} i={0} />
    </div>
  )
  const right = (
    <div className="mk-cast r">
      <Castmate art={art} c="dusty" h={h} pull={tall ? -0.6 : 0} z={3} i={3} flip />
      <Castmate art={art} c="sunny" h={h} pull={(tall ? -1 : -1.2) * k} z={2} i={4} flip />
      <Castmate art={art} c="muddy" h={h} pull={(tall ? -1.4 : -1.2) * k} z={1} i={5} flip />
    </div>
  )
  const lockup = (
    <div className="mk-lockup">
      <img className="mk-mw" src="/mighty-wash-logo.png" alt="Mighty Wash" draggable={false} />
      <Wordmark size={tall ? 14.6 * fit : 13.8} />
    </div>
  )
  const menu = (
    <div className="mk-menu">
      {options.map(([label, , pick], i) => (
        <Btn key={label} i={i} on={i === index} tone={i === 0 ? 'red' : undefined} onPick={pick} onHover={() => hover(i)}>
          {label}
        </Btn>
      ))}
    </div>
  )
  return (
    <div className="mk-screen show mk-titlescreen">
      {tall ? (
        <div className="mk-title-main">
          {lockup}
          <div className="mk-castrow">
            {left}
            {right}
          </div>
          {menu}
        </div>
      ) : (
        <div className="mk-title-main">
          {left}
          <div className="mk-title-mid">
            {lockup}
            {menu}
          </div>
          {right}
        </div>
      )}
      <Prompts app={app} ui={ui} hint={options[index][1]} back={null} />
    </div>
  )
}

// ---------------------------------------------------------------- choosing a game

function FlagsArt() {
  return (
    <svg viewBox="0 0 120 100" aria-hidden>
      <defs>
        <pattern id="mcflag" width="14" height="14" patternUnits="userSpaceOnUse">
          <rect width="14" height="14" fill="#fff" />
          <rect width="7" height="7" fill="#10131a" />
          <rect x="7" y="7" width="7" height="7" fill="#10131a" />
        </pattern>
      </defs>
      <g stroke="#0b1638" strokeWidth="3.4" strokeLinejoin="round" strokeLinecap="round">
        <g transform="rotate(-24 60 92)">
          <path d="M60 96 V10" />
          <path d="M60 12 C74 4 86 20 102 12 V44 C86 52 74 36 60 44 Z" fill="url(#mcflag)" />
        </g>
        <g transform="rotate(24 60 92)">
          <path d="M60 96 V10" />
          <path d="M60 12 C46 4 34 20 18 12 V44 C34 52 46 36 60 44 Z" fill="url(#mcflag)" />
        </g>
      </g>
    </svg>
  )
}

function BalloonsArt() {
  const balloon = (x: number, y: number, r: number, fill: string, k: number) => (
    <g key={k}>
      <path d={`M${x} ${y + r * 1.15} Q${x + (60 - x) * 0.3} ${y + r * 2.2} 60 92`} fill="none" stroke="#fff" strokeWidth="2" />
      <ellipse cx={x} cy={y} rx={r} ry={r * 1.16} fill={fill} stroke="#0b1638" strokeWidth="3.4" />
      <path d={`M${x - 4} ${y + r * 1.12} L${x + 4} ${y + r * 1.12} L${x} ${y + r * 1.34} Z`} fill={fill} stroke="#0b1638" strokeWidth="2.6" strokeLinejoin="round" />
      <ellipse cx={x - r * 0.36} cy={y - r * 0.42} rx={r * 0.2} ry={r * 0.32} fill="#fff" opacity="0.75" />
    </g>
  )
  return (
    <svg viewBox="0 0 120 100" aria-hidden>
      {balloon(32, 38, 19, '#35c0ff', 0)}
      {balloon(88, 36, 19, '#ffd21f', 1)}
      {balloon(60, 28, 23, '#e8262d', 2)}
    </svg>
  )
}

function ModePick({ app, ui, art }: P) {
  const tall = useContext(TallCtx)
  const modes: { mode: GameMode; note: string; tone: [string, string] }[] = [
    { mode: 'gp', note: 'Four races for a cup, against five CPU racers.', tone: ['#f2403c', '#9c0f18'] },
    { mode: 'battle', note: 'No laps. Pop their balloons before they pop yours.', tone: ['#f7a11c', '#b65400'] },
    { mode: 'net', note: 'Race your coworkers.', tone: ['#27a9ee', '#1259b4'] },
  ]
  // Coming back to this screen, the game last chosen is still the one highlighted.
  const [index, hover] = useNav(app, modes.length, { line: true, initial: modes.findIndex((m) => m.mode === ui.mode), onPick: (i) => app.act({ t: 'mode', mode: modes[i].mode }), onBack: () => app.act({ t: 'back' }) })
  return (
    <Frame app={app} ui={ui} title="CHOOSE A GAME" hint={modes[index].note}>
      <div className="mk-row mk-pick">
        {modes.map((m, i) => (
          <button key={m.mode} type="button" tabIndex={-1} className="mk-card" data-on={i === index ? 1 : 0} style={tone(m.tone[0], m.tone[1], i)} onClick={() => app.act({ t: 'mode', mode: m.mode })} onPointerMove={(e) => pointerMoved(e) && hover(i)}>
            <span className="art">
              {m.mode === 'gp' ? (
                <span className="mk-stack">
                  <FlagsArt />
                  <Trophy level={3} size={tall ? 4.8 : 5.6} />
                </span>
              ) : m.mode === 'battle' ? (
                <BalloonsArt />
              ) : (
                <span className="mk-duo">
                  <Face art={art.maxx} face="bold" size={tall ? 3.9 : 4.6} ring="#fff" />
                  <Face art={art.tilly} face="happy" size={tall ? 3.9 : 4.6} ring="#fff" />
                  <svg viewBox="0 0 60 34" aria-hidden>
                    <g fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round">
                      <path d="M8 22 C20 6 40 6 52 22" />
                      <path d="M18 28 C25 19 35 19 42 28" />
                    </g>
                    <circle cx="30" cy="31" r="3" fill="#fff" />
                  </svg>
                </span>
              )}
            </span>
            <span className="txt">
              <span className="name mc-out">{MODE_NAME[m.mode]}</span>
              <span className="note">{m.note}</span>
            </span>
          </button>
        ))}
      </div>
    </Frame>
  )
}

function SpeedoArt({ level }: { level: number }) {
  const deg = [-58, 0, 58][level]
  return (
    <svg viewBox="0 0 120 100" aria-hidden>
      <path d="M12 82 A48 48 0 0 1 108 82" fill="#0b1638" stroke="#0b1638" strokeWidth="13" strokeLinecap="round" />
      <path d="M12 82 A48 48 0 0 1 36 40.4" fill="none" stroke="#35c0ff" strokeWidth="9" strokeLinecap="round" />
      <path d="M40.5 38 A48 48 0 0 1 79.5 38" fill="none" stroke="#ffd21f" strokeWidth="9" />
      <path d="M84 40.4 A48 48 0 0 1 108 82" fill="none" stroke="#e8262d" strokeWidth="9" strokeLinecap="round" />
      <g transform={`rotate(${deg} 60 82)`}>
        <path d="M60 30 L66 82 H54 Z" fill="#fff" stroke="#0b1638" strokeWidth="3.4" strokeLinejoin="round" />
      </g>
      <circle cx="60" cy="82" r="10" fill="#fff" stroke="#0b1638" strokeWidth="3.4" />
      <circle cx="60" cy="82" r="3.4" fill="#0b1638" />
    </svg>
  )
}

function ClassPick({ app, ui, art }: P) {
  const notes = ['Easygoing. A good place to learn the tracks.', 'Quicker karts and sharper rivals.', 'Flat out. The CPU racers do not wait for you.']
  const tones: [string, string][] = [
    ['#27a9ee', '#1259b4'],
    ['#7b62ee', '#35239c'],
    ['#f2403c', '#9c0f18'],
  ]
  const [index, hover] = useNav(app, 3, { line: true, initial: ui.speedClass, onPick: (i) => app.act({ t: 'class', c: i as SpeedClass }), onBack: () => app.act({ t: 'back' }) })
  return (
    <Frame app={app} ui={ui} title="CHOOSE A WASH" crumbs={<Crumbs ui={ui} art={art} />} hint={`${notes[index]} The bigger the wash, the faster the race.`}>
      <div className="mk-row mk-pick">
        {CLASS_NAMES.map((name, i) => (
          <button key={name} type="button" tabIndex={-1} className="mk-card" data-on={i === index ? 1 : 0} style={tone(tones[i][0], tones[i][1], i)} onClick={() => app.act({ t: 'class', c: i as SpeedClass })} onPointerMove={(e) => pointerMoved(e) && hover(i)}>
            <span className="art">
              <SpeedoArt level={i} />
            </span>
            <span className="txt">
              <span className="name mc-out">{name}</span>
              <span className="mk-pips" title="Engine size">
                {[0, 1, 2].map((k) => (
                  <i key={k} className={k <= i ? 'on' : ''} />
                ))}
              </span>
              <span className="note">{notes[i]}</span>
              <span className="mk-trophies">
                {CUPS.map((c) => (
                  <span key={c.id}>
                    <Trophy level={ui.save.trophies[`${c.id}.${i}`] ?? 0} size={2.6} emblem={c.id} />
                    {c.name}
                  </span>
                ))}
              </span>
            </span>
          </button>
        ))}
      </div>
    </Frame>
  )
}

// ---------------------------------------------------------------- choosing a racer

function CharPick({ app, ui, art }: P) {
  const tall = useContext(TallCtx)
  const [picked, later] = useLater()
  const pick = (i: number) => {
    if (picked) return
    app.audio.sfx('pick')
    later(() => app.act({ t: 'char', c: CHAR_IDS[i], quiet: true }), 620)
  }
  const [index, hover] = useNav(app, CHAR_IDS.length, { cols: 3, initial: CHAR_IDS.indexOf(ui.char), locked: picked, onPick: pick, onBack: () => app.act({ t: 'back' }) })
  const sel = CHAR_IDS[index]
  const info = ROSTER[sel]
  const a = art[sel]
  const touch = ui.device === 'touch'
  return (
    <Frame app={app} ui={ui} title="CHOOSE YOUR RACER" crumbs={<Crumbs ui={ui} art={art} cls />} hint={touch ? `${info.blurb} Tap ${SHORT_NAME[sel]} again, or OK, to race.` : info.blurb} tap>
      <div className="mk-chars">
        <div className="mk-chargrid">
          {CHAR_IDS.map((c, i) => (
            <button
              key={c}
              type="button"
              tabIndex={-1}
              className="mk-chartile"
              data-on={i === index ? 1 : 0}
              data-picked={picked && i === index ? 1 : 0}
              style={{ '--tint': ROSTER[c].tint, '--i': i } as CSSProperties}
              onClick={() => {
                // A finger's first tap shows the racer; its second picks them. A mouse has looked already.
                const look = byFinger() && i !== index
                hover(i)
                if (!look) pick(i)
              }}
              onPointerMove={(e) => pointerMoved(e) && hover(i)}
            >
              {i === index && <span className="mk-you">YOU</span>}
              <Portrait art={art[c]} face={i === index ? (picked ? 'wow' : 'bold') : 'happy'} w={tall ? 8.2 : 8.3} h={tall ? 6.9 : 7.7} />
              <span className="plate">{SHORT_NAME[c]}</span>
            </button>
          ))}
        </div>
        <div className="mk-show" style={{ '--tint': info.tint } as CSSProperties} data-picked={picked ? 1 : 0}>
          <span className="burst" />
          <span className="stand" />
          {picked && <span className="mk-call">{info.call}</span>}
          <div className="who" key={sel}>
            <Sprite art={a} f={a.body.front34 ?? a.body.front} h={(tall ? 10.6 : 9.6) * (0.3 + 0.7 * TALL[sel])} />
          </div>
          <div className="info">
            <div className="mk-nameplate mc-out" key={sel}>
              <span>{info.name}</span>
            </div>
            <div className="blurb">{info.blurb}</div>
            <div className="mk-stats">
              <span>SPEED</span>
              <Pips n={info.speed} />
              <span>PICKUP</span>
              <Pips n={info.accel} />
              <span>STEERING</span>
              <Pips n={info.handling} />
              <span>WEIGHT</span>
              <Pips n={info.heft} />
              <span>OFF ROAD</span>
              <Pips n={info.offroad} />
            </div>
          </div>
        </div>
      </div>
    </Frame>
  )
}

// ---------------------------------------------------------------- choosing where

function TrackCard({ id, n, best, i }: { id: TrackId; n: number; best: number; i: number }) {
  const t = TRACKS[id]
  // On a phone the four cards are a column under the cups: the map gives up a little so all four fit a short screen.
  const tall = useContext(TallCtx)
  return (
    <div className="mk-track" style={{ '--i': i } as CSSProperties}>
      <span className="map">
        <TrackMap id={id} size={tall ? 4.6 : 5.4} />
      </span>
      <span className="t">
        <span className="n">
          RACE {n} · {t ? t.site : ''}
        </span>
        <span className="city mc-out">{where(id)}</span>
        <span className="ttl">{t ? t.title : 'COMING SOON'}</span>
        <span className="best">
          <small>BEST</small> {best ? clock(best) : '-:--.--'}
        </span>
      </span>
    </div>
  )
}

function CupPick({ app, ui, art }: P) {
  const tall = useContext(TallCtx)
  const [going, later] = useLater()
  const pick = (i: number) => {
    if (going) return
    app.audio.sfx('pick')
    later(() => app.act({ t: 'cup', cup: CUPS[i].id, quiet: true }), 450)
  }
  const [index, hover] = useNav(app, CUPS.length, { line: true, locked: going, onPick: pick, onBack: () => app.act({ t: 'back' }) })
  const cup = CUPS[index]
  const first = TRACKS[cup.tracks[0]]
  return (
    <Frame
      app={app}
      ui={ui}
      title="CHOOSE A CUP"
      crumbs={<Crumbs ui={ui} art={art} cls racer />}
      hint={ui.device === 'touch' ? `${cup.name}: four races, ${CLASS_NAMES[ui.speedClass]}. Tap it again, or START, to race.` : `${cup.name}: four races, ${CLASS_NAMES[ui.speedClass]}. The most points takes the trophy.`}
      ok="START"
      tap
      over={going && <Launch title={cup.name} sub={first ? `RACE 1: ${first.site} ${where(cup.tracks[0])}` : undefined} />}
    >
      <div className="mk-cups">
        <div className="mk-cuplist">
          {CUPS.map((c, i) => {
            const won = ui.save.trophies[`${c.id}.${ui.speedClass}`] ?? 0
            const [a, b] = CUP_TONE[c.id] ?? CUP_TONE.suds
            return (
              <button
                key={c.id}
                type="button"
                tabIndex={-1}
                className="mk-card mk-cup"
                data-on={i === index ? 1 : 0}
                style={tone(a, b, i)}
                onClick={() => {
                  // A finger's first tap shows the cup's four tracks; its second starts it.
                  const look = byFinger() && i !== index
                  hover(i)
                  if (!look) pick(i)
                }}
                onPointerMove={(e) => pointerMoved(e) && hover(i)}
              >
                <span className="art">
                  <Trophy level={3} size={tall ? 4.8 : 7.4} emblem={c.id} />
                </span>
                <span className="txt">
                  <span className="name mc-out">{c.name}</span>
                  <span className="mk-won">
                    <Trophy level={won} size={1.7} />
                    {won ? `${MEDAL_NAME[won]} WON` : 'NOT WON YET'}
                  </span>
                </span>
              </button>
            )
          })}
        </div>
        <div className="mk-tracks" key={cup.id}>
          {cup.tracks.map((id, i) => (
            <TrackCard key={id} id={id} n={i + 1} best={ui.save.best[id] ?? 0} i={i} />
          ))}
        </div>
      </div>
    </Frame>
  )
}

function ArenaPick({ app, ui, art }: P) {
  const ids = Object.keys(ARENAS) as ArenaId[]
  const tones: [string, string][] = [
    ['#27a9ee', '#1259b4'],
    ['#a8703c', '#5b3414'],
  ]
  const [going, later] = useLater()
  const pick = (i: number) => {
    app.audio.sfx('pick')
    later(() => app.act({ t: 'arena', arena: ids[i], quiet: true }), 450)
  }
  const [index, hover] = useNav(app, ids.length, { line: true, locked: going, onPick: pick, onBack: () => app.act({ t: 'back' }) })
  return (
    <Frame app={app} ui={ui} title="CHOOSE AN ARENA" crumbs={<Crumbs ui={ui} art={art} racer />} hint="Three balloons each. Last kart floating wins." over={going && <Launch title={ARENAS[ids[index]]!.title} sub="BATTLE" />}>
      <div className="mk-row mk-pick">
        {ids.map((id, i) => (
          <button
            key={id}
            type="button"
            tabIndex={-1}
            className="mk-card"
            data-on={i === index ? 1 : 0}
            style={tone(tones[i % 2][0], tones[i % 2][1], i)}
            onClick={() => {
              hover(i)
              pick(i)
            }}
            onPointerMove={(e) => pointerMoved(e) && hover(i)}
          >
            <span className="art">
              <ArenaMap id={id} size={8.4} />
            </span>
            <span className="txt">
              <span className="name mc-out">{ARENAS[id]!.title}</span>
              <span className="note">{ARENAS[id]!.blurb}</span>
            </span>
          </button>
        ))}
      </div>
    </Frame>
  )
}

// ---------------------------------------------------------------- after a race

function Pos({ rank }: { rank: number }) {
  return (
    <span className={`pos ${rank <= 3 ? `r${rank}` : ''}`}>
      <b>{rank}</b>
    </span>
  )
}

function mood(rank: number): 'bold' | 'happy' | 'wow' | 'sad' {
  return rank === 1 ? 'bold' : rank <= 3 ? 'happy' : rank === 4 ? 'wow' : 'sad'
}

/** Milliseconds between one place and the next arriving on the results. */
const ROW_GAP = 125

function Results({ app, ui, art }: P) {
  const rows = ui.results ?? []
  const battle = app.race?.setup.mode === 'battle'
  const gp = ui.mode === 'gp' ? ui.gp : null
  const mine = rows.find((r) => r.you)
  const track = ui.track && !battle ? TRACKS[ui.track] : null
  const armed = useArmed(700)
  const next = () => {
    if (armed) app.act({ t: 'next' })
  }
  useNav(app, 1, { onPick: next })
  // A new best time gets its own chime, as its badge lands.
  const best = ui.newBest > 0
  useEffect(() => {
    if (!best) return
    const t = setTimeout(() => app.audio.sfx('pick'), 950)
    return () => clearTimeout(t)
  }, [app, best])
  // The places come in one at a time (ROW_GAP apart: slow enough to read as first, second,
  // third, and all six in before the NEXT button), each with a tick a little higher than the
  // last; the player's own row lands with a brighter one.
  const board = ui.results
  useEffect(() => {
    if (!board) return
    const timers = board.map((r, i) => setTimeout(() => app.audio.sfx(r.you ? 'confirm' : 'move', { volume: r.you ? 0.8 : 0.7, pitch: 0.84 + i * 0.05 }), 170 + i * ROW_GAP))
    return () => timers.forEach(clearTimeout)
  }, [app, board])
  const title = battle ? (mine?.rank === 1 ? 'YOU WIN!' : 'BATTLE OVER') : 'RESULTS'
  const place = mine ? ordinal(mine.rank) : ''
  return (
    <Frame
      app={app}
      ui={ui}
      look="dim"
      title={title}
      kick={gp ? `RACE ${gp.index + 1} OF 4` : undefined}
      crumbs={<span className="mk-crumb">{track ? `${track.site} ${where(ui.track!)}` : ui.arena ? ARENAS[ui.arena]?.title : ''}</span>}
      hint={track ? track.title : undefined}
      move={null}
      back={null}
      ok="NEXT"
    >
      <div className="mk-res">
        {mine && (
          <div className="mk-hero">
            <span className="face">
              <Face art={art[mine.char]} face={mood(mine.rank)} size={7} ring="#fff" />
            </span>
            <span className="side">
              <span className={`place mc-out ${mine.rank === 1 ? '' : mine.rank === 2 ? 'p2' : mine.rank === 3 ? 'p3' : 'low'}`}>
                {place.slice(0, -2)}
                <small>{place.slice(-2)}</small>
              </span>
              {!battle && <span className="time mc-out">{mine.ticks ? clock(mine.ticks) : 'DID NOT FINISH'}</span>}
              {ui.newBest > 0 && <span className="mk-best">NEW BEST TIME!</span>}
            </span>
          </div>
        )}
        <div className="mk-board">
          {rows.map((r, i) => (
            <div key={r.char} className={`mk-rowr ${r.you ? 'you' : ''}`} style={{ '--d': `${160 + i * ROW_GAP}ms` } as CSSProperties}>
              <Pos rank={r.rank} />
              <Face art={art[r.char]} face={mood(r.rank)} size={2.2} />
              <span className="nm">{r.name}</span>
              <span className="num">{battle ? `${r.hits} HIT${r.hits === 1 ? '' : 'S'}` : r.ticks ? clock(r.ticks) : 'DID NOT FINISH'}</span>
              <span className="pts">{battle ? (r.balloons > 0 ? `${r.balloons} LEFT` : 'OUT') : gp ? <Count to={r.points} delay={560 + i * ROW_GAP} dur={420} pre="+" /> : ''}</span>
            </div>
          ))}
          <div className="mk-after">
            <Btn on tone="red" onPick={next}>
              NEXT
            </Btn>
          </div>
        </div>
      </div>
    </Frame>
  )
}

function Standings({ app, ui, art }: P) {
  const gp = ui.gp!
  const cup = CUPS.find((c) => c.id === gp.cup)!
  const rows = ui.results ?? []
  // Before this race, and after it: the rows slide from one order to the other.
  const before = rows.slice().sort((a, b) => b.total - b.points - (a.total - a.points) || a.rank - b.rank)
  const after = rows.slice().sort((a, b) => b.total - a.total || a.rank - b.rank)
  const first = gp.index === 0
  const [phase, setPhase] = useState(0)
  useEffect(() => {
    const a = setTimeout(() => setPhase((p) => Math.max(p, 1)), 700)
    const b = setTimeout(() => setPhase((p) => Math.max(p, 2)), 1750)
    return () => {
      clearTimeout(a)
      clearTimeout(b)
    }
  }, [])
  const moved = !first && after.some((r, i) => before[i] !== r)
  useEffect(() => {
    if (phase === 1) app.audio.sfx('move')
    else if (phase === 2 && moved) app.audio.sfx('pick')
  }, [app, phase, moved])
  const last = gp.index >= 3
  const nextId = last ? null : cup.tracks[gp.index + 1]
  const nextTrack = nextId ? TRACKS[nextId] : null
  const [going, later] = useLater()
  const next = () => {
    if (phase < 2) {
      setPhase(2)
      return
    }
    if (last) app.act({ t: 'next' })
    else {
      app.audio.sfx('confirm')
      later(() => app.act({ t: 'next', quiet: true }), 420)
    }
  }
  useNav(app, 1, { locked: going, onPick: next })
  const order = phase >= 2 || first ? after : before
  return (
    <Frame app={app} ui={ui} look="dim" title={cup.name} kick={`AFTER RACE ${gp.index + 1} OF 4`} crumbs={<span className="mk-crumb">{CLASS_NAMES[ui.speedClass]}</span>} hint={last ? 'That was the last race. To the podium!' : nextTrack ? `Next: ${nextTrack.title}` : undefined} move={null} back={null} ok={last ? 'PODIUM' : 'NEXT RACE'} over={going && nextId && nextTrack && <Launch title={`RACE ${gp.index + 2}`} sub={`${nextTrack.site} ${where(nextId)}`} />}>
      <div className="mk-res">
        <div className="mk-hero mk-nextup">
          {nextId && nextTrack ? (
            <>
              <span className="mc-tag">NEXT UP: RACE {gp.index + 2}</span>
              <span className="map">
                <TrackMap id={nextId} size={8.6} />
              </span>
              <span className="side">
                <span className="city mc-out">
                  {nextTrack.site} {where(nextId)}
                </span>
                <span className="mk-sub">{nextTrack.title}</span>
              </span>
            </>
          ) : (
            <>
              <span className="mc-tag">ALL FOUR RACES RUN</span>
              <Trophy level={3} size={8.6} emblem={cup.id} />
              <span className="side">
                <span className="city mc-out">TO THE PODIUM!</span>
              </span>
            </>
          )}
        </div>
        <div className="mk-board">
          <div className="mk-slots" style={{ '--n': rows.length } as CSSProperties}>
            {rows.map((r) => {
              const at = order.indexOf(r)
              const was = before.indexOf(r)
              const now = after.indexOf(r)
              return (
                <div key={r.char} className="mk-slot" style={{ '--at': at } as CSSProperties}>
                  <div className={`mk-rowr ${r.you ? 'you' : ''}`} style={{ '--d': `${was * 60}ms` } as CSSProperties}>
                    <Pos rank={at + 1} />
                    <Face art={art[r.char]} face={mood(now + 1)} size={2.2} />
                    <span className="nm">{r.name}</span>
                    <span className="num">{phase >= 1 && r.points > 0 ? `+${r.points}` : ''}</span>
                    <span className="pts">{phase >= 1 ? <Count key="up" from={r.total - r.points} to={r.total} dur={650} /> : r.total - r.points}</span>
                    {phase >= 2 && !first && now !== was && <span className={`mv ${now < was ? 'up' : 'dn'}`}>{now < was ? '▲' : '▼'}</span>}
                  </div>
                </div>
              )
            })}
          </div>
          <div className="mk-after">
            <Btn on tone="red" onPick={next}>
              {last ? 'TO THE PODIUM' : 'NEXT RACE'}
            </Btn>
          </div>
        </div>
      </div>
    </Frame>
  )
}

function Podium({ app, ui, art }: P) {
  const tall = useContext(TallCtx)
  // The ceremony gets its moment: the racers have to land on their steps before it can be left.
  const armed = useArmed(1500)
  const next = () => {
    if (armed) app.act({ t: 'next' })
  }
  useNav(app, 1, { onPick: next })
  const final = ui.final ?? []
  const mine = final.find((r) => r.you)
  const place = mine?.rank ?? 6
  const cup: CupDef | undefined = CUPS.find((c) => c.id === ui.gp?.cup)
  const won = place <= 3
  const steps: [ResultRow | undefined, string, number, string, string, number][] = [
    [final[1], '2ND', tall ? 5.5 : 6.2, '#f4f8fd', '#93a2b8', 1],
    [final[0], '1ST', tall ? 7.1 : 8.1, '#fff3a6', '#e09a00', 0],
    [final[2], '3RD', tall ? 4.3 : 4.8, '#ffc590', '#a9571c', 2],
  ]
  const h = tall ? 5.6 : 8
  return (
    <Frame
      app={app}
      ui={ui}
      look="night"
      title={cup ? cup.name : 'THE PODIUM'}
      kick="FINAL"
      crumbs={<span className="mk-crumb">{CLASS_NAMES[ui.speedClass]}</span>}
      hint={place === 1 ? 'Champion of the cup. Mighty.' : won ? 'On the podium. Nicely driven.' : 'No trophy this time. The cup will be here tomorrow.'}
      move={null}
      back={null}
      ok="CONTINUE"
      fx={
        <span className="mk-fx" aria-hidden>
          <span className="mk-spot" />
          <span className="mk-spot b" />
        </span>
      }
      over={won && <Confetti n={place === 1 ? 64 : 40} />}
    >
      <div className="mk-pod">
        <div className="mk-award">
          <span className="cupart">
            <Trophy level={won ? 4 - place : 0} size={tall ? 6.6 : 9.4} emblem={cup?.id} />
          </span>
          <span className="what mc-out">{won ? `${MEDAL_NAME[4 - place]} TROPHY!` : `${ordinal(place)} PLACE`}</span>
        </div>
        <div className="mk-podium">
          {steps.map(([r, label, height, c1, c2, n]) =>
            r ? (
              <div key={r.char} className={`step s${n + 1} ${r.you ? 'you' : ''}`}>
                <span className="racer" style={{ '--d': `${500 + (2 - n) * 260}ms` } as CSSProperties}>
                  <Sprite art={art[r.char]} f={art[r.char].body.front} h={h * (0.3 + 0.7 * TALL[r.char])} />
                </span>
                <div className="block" style={{ '--h': `${height}em`, '--c1': c1, '--c2': c2, '--g': `${(2 - n) * 160}ms`, color: '#0b1638' } as CSSProperties}>
                  <b>{label}</b>
                  <span className="who">{r.name}</span>
                  <small>{r.total} PTS</small>
                </div>
              </div>
            ) : null,
          )}
        </div>
        <div className="mk-rest">
          {final.slice(3).map((r, i) => (
            <div key={r.char} className={r.you ? 'you' : ''} style={{ '--d': `${1300 + i * 120}ms` } as CSSProperties}>
              <span className="r">{r.rank}</span>
              <Face art={art[r.char]} face="sad" size={1.9} />
              <span>{r.name}</span>
              <span className="pts">{r.total} PTS</span>
            </div>
          ))}
        </div>
      </div>
      <div className="mk-after">
        <Btn on tone="red" onPick={next}>
          CONTINUE
        </Btn>
      </div>
    </Frame>
  )
}

// ---------------------------------------------------------------- the leaderboard

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')
const ACTIONS = ['SPACE', 'DEL', 'SKIP', 'OK']

/** While typing: capitals and the allowed marks, spaces kept as they are typed. */
function cleanNameLoose(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9 .'-]/g, '')
    .slice(0, 12)
}

function Entry({ app, ui }: P) {
  const tall = useContext(TallCtx)
  const cols = tall ? 7 : 9
  const [name, setName] = useState(ui.save.lastName)
  // The keys in rows, as they are laid out: the letters, then the row of wide keys.
  const rows: string[][] = []
  for (let i = 0; i < LETTERS.length; i += cols) rows.push(LETTERS.slice(i, i + cols))
  rows.push(ACTIONS)
  // Someone at a keyboard types and presses Enter, and so does someone whose name is already
  // there: they start on OK. A controller with an empty box starts on the letters.
  const [at, setAt] = useState<[number, number]>(() => (ui.device === 'keyboard' || ui.save.lastName ? [99, ACTIONS.length - 1] : [0, 0]))
  // The highlight, kept inside the keys there are: the letters lay out again when a phone is turned.
  const row = Math.min(at[0], rows.length - 1)
  const col = Math.min(at[1], rows[row].length - 1)
  const live = useRef({ name, row, col, rows })
  useEffect(() => {
    live.current = { name, row, col, rows }
  })
  const box = useRef<HTMLInputElement>(null)
  const press = (cell: string) => {
    const status = app.ui.entry?.status
    if (status === 'sending' || status === 'done') return
    const n = live.current.name
    if (cell === 'OK') {
      const clean = cleanName(n)
      if (clean) app.act({ t: 'name', name: clean })
      else app.audio.sfx('back')
      return
    }
    if (cell === 'SKIP') {
      app.act({ t: 'skipName' })
      return
    }
    const to = cell === 'DEL' ? n.slice(0, -1) : cleanNameLoose(n + (cell === 'SPACE' ? ' ' : cell))
    app.audio.sfx(cell === 'DEL' ? 'back' : 'move')
    live.current = { ...live.current, name: to }
    setName(to)
  }
  // One handler for a controller, for the keys the game reads, and for the keys the name box
  // would otherwise keep to itself (the arrows, Enter and Escape while it has the focus).
  const nav = useRef<(n: Nav) => boolean>(() => false)
  useEffect(
    () => {
      const handle = (n: Nav): boolean => {
        const { row: r, col: c, rows } = live.current
        const go = (nr: number, nc: number) => {
          if (nr === r && nc === c) return
          app.audio.sfx('move')
          live.current = { ...live.current, row: nr, col: nc }
          setAt([nr, nc])
        }
        if (n === 'confirm') press(rows[r][c])
        else if (n === 'back') press('DEL')
        else if (n === 'left') go(r, (c - 1 + rows[r].length) % rows[r].length)
        else if (n === 'right') go(r, (c + 1) % rows[r].length)
        else if (n === 'up' || n === 'down') {
          const nr = (r + (n === 'up' ? -1 : 1) + rows.length) % rows.length
          // The same place across the row, whatever its number of keys.
          const nc = Math.min(rows[nr].length - 1, Math.max(0, Math.round(((c + 0.5) / rows[r].length) * rows[nr].length - 0.5)))
          go(nr, nc)
        } else return false
        return true
      }
      nav.current = handle
      return app.onNav(handle)
    },
    // `press` reads the live values through the ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [app],
  )
  // A letter typed while the box does not have the focus (a click anywhere takes it away) still
  // goes into the name: on this screen W, A, S, D, M and the rest are letters, not controls.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = box.current
      if (!el || el.disabled || e.target === el || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key.length !== 1 || !/[a-z0-9.'-]/i.test(e.key)) return
      e.stopPropagation()
      el.focus({ preventScroll: true })
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
  const entry = ui.entry
  const busy = entry?.status === 'sending' || entry?.status === 'done'
  const okAt: [number, number] = [rows.length - 1, ACTIONS.length - 1]
  const key = (cell: string, r: number, c: number) => (
    <button
      key={cell}
      type="button"
      tabIndex={-1}
      className={`mk-key ${cell.length > 1 ? 'wide' : ''} ${cell === 'OK' ? 'go' : ''}`}
      data-on={row === r && col === c ? 1 : 0}
      disabled={busy}
      onClick={() => press(cell)}
      onPointerMove={(e) => {
        if (!pointerMoved(e)) return
        live.current = { ...live.current, row: r, col: c }
        setAt([r, c])
      }}
    >
      {cell}
    </button>
  )
  return (
    <Frame app={app} ui={ui} title="ENTER YOUR NAME" kick="LEADERBOARD" hint="Your name for the company board. Type it, or pick the letters. Up to 12." move="CHOOSE" ok="PICK" back={ui.device === 'touch' ? null : 'ERASE'}>
      <input
        ref={box}
        className="mk-name"
        value={busy && !name ? ui.save.lastName : name}
        maxLength={12}
        // A phone's own keyboard would cover the letters: there it comes up only if the box is tapped.
        autoFocus={ui.device !== 'touch'}
        spellCheck={false}
        autoComplete="off"
        placeholder="YOUR NAME"
        aria-label="Name for the leaderboard"
        disabled={busy}
        onChange={(e) => {
          // Typed, so Enter means "that is my name": the highlight goes to OK.
          const to = cleanNameLoose(e.target.value)
          live.current = { ...live.current, name: to, row: okAt[0], col: okAt[1] }
          setName(to)
          setAt(okAt)
        }}
        onKeyDown={(e) => {
          // The game does not read keys aimed at a text box, so the box hands over the ones that are the menu's.
          const n: Nav | null = e.key === 'Enter' ? 'confirm' : e.key === 'Escape' ? 'back' : e.key === 'ArrowUp' ? 'up' : e.key === 'ArrowDown' ? 'down' : e.key === 'ArrowLeft' ? 'left' : e.key === 'ArrowRight' ? 'right' : null
          if (!n) return
          e.preventDefault()
          nav.current(n)
        }}
      />
      {entry?.status === 'done' ? (
        <div className="mk-stamp mc-out">POSTED!</div>
      ) : (
        <>
          <div className="mk-keypad">
            <div className="mk-keys">{rows.slice(0, -1).map((r, ri) => r.map((cell, c) => key(cell, ri, c)))}</div>
            <div className="mk-keyrow">{ACTIONS.map((cell, c) => key(cell, rows.length - 1, c))}</div>
          </div>
          <div className="mk-note">{entry?.status === 'sending' ? 'POSTING...' : (entry?.message ?? '')}</div>
        </>
      )}
    </Frame>
  )
}

function Boards({ app, ui, art }: P) {
  const boards: { kind: BoardKind; course: string; big: string; small: string }[] = [
    ...CUPS.flatMap((c) => c.tracks.filter((t) => TRACKS[t]).map((t) => ({ kind: 'race' as const, course: t as string, big: `${TRACKS[t]!.site} ${where(t)}`, small: `${TRACKS[t]!.title} · FASTEST THREE LAPS` }))),
    ...CUPS.map((c) => ({ kind: 'cup' as const, course: c.id as string, big: c.name, small: 'MOST GRAND PRIX POINTS' })),
  ]
  const [at, setAt] = useState(0)
  const [rows, setRows] = useState<BoardRow[] | null>(null)
  const [failed, setFailed] = useState(false)
  const liveAt = useRef(at)
  useEffect(() => {
    liveAt.current = at
  })
  const turn = (dir: number) => {
    const to = (liveAt.current + dir + boards.length) % boards.length
    app.audio.sfx('move')
    liveAt.current = to
    setRows(null)
    setAt(to)
  }
  useEffect(
    () =>
      app.onNav((n) => {
        if (n === 'back' || n === 'confirm') app.act({ t: 'back' })
        else if (n === 'left') turn(-1)
        else if (n === 'right') turn(1)
        else return false
        return true
      }),
    // `turn` reads the live page through the ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [app, boards.length],
  )
  const b = boards[at]
  useEffect(() => {
    let live = true
    app
      .board(b.kind, b.course)
      .then((r) => {
        if (live) {
          setRows(r)
          setFailed(false)
        }
      })
      .catch(() => {
        if (live) {
          setRows([])
          setFailed(true)
        }
      })
    return () => {
      live = false
    }
  }, [app, b.kind, b.course])
  return (
    <Frame app={app} ui={ui} title="LEADERBOARD" hint="The ten best in the company. Finish a Grand Prix to post your own." move={null} side="TRACK" ok={null}>
      <div className="mk-pager">
        <button type="button" tabIndex={-1} className="mk-arrow l" aria-label="Previous board" onClick={() => turn(-1)} />
        <div className="what" key={b.course}>
          {b.kind === 'race' ? <TrackMap id={b.course as TrackId} size={3.5} /> : <Trophy level={3} size={3.3} emblem={b.course as 'suds' | 'shine'} />}
          <div>
            <div className="big mc-out">{b.big}</div>
            <div className="small">{b.small}</div>
          </div>
        </div>
        <button type="button" tabIndex={-1} className="mk-arrow" aria-label="Next board" onClick={() => turn(1)} />
      </div>
      <div className="mk-dotsnav">
        {boards.map((x, i) => (
          <i key={x.course} className={`${i === at ? 'on' : ''} ${x.kind === 'cup' ? 'cup' : ''}`} />
        ))}
      </div>
      <div className="mk-lb" key={b.course}>
        {rows === null ? (
          <div className="mk-sub empty">LOADING...</div>
        ) : failed ? (
          <div className="mk-sub empty">COULDN'T REACH THE BOARD.</div>
        ) : (
          // Always ten places, on a board nobody has posted to as well: the open ones are there to be taken.
          Array.from({ length: 10 }, (_, i) => {
            const r = rows[i]
            return r ? (
              <div key={r.id} className="mk-rowr" style={{ '--d': `${i * 45}ms` } as CSSProperties}>
                <Pos rank={i + 1} />
                {art[r.char] ? <Face art={art[r.char]} size={2} /> : <span />}
                <span className="nm">{r.name}</span>
                <span className="mc-tag blue">{(CLASS_NAMES[r.speedClass] ?? '').replace(' WASH', '')}</span>
                <span className="pts">{b.kind === 'cup' ? `${r.points} PTS` : clock(Math.round((r.ms / 1000) * 60))}</span>
              </div>
            ) : (
              <div key={`open${i}`} className="mk-rowr open" style={{ '--d': `${i * 45}ms` } as CSSProperties}>
                <Pos rank={i + 1} />
                <span />
                <span className="nm">{i === rows.length ? 'YOUR NAME HERE' : 'OPEN'}</span>
                <span />
                <span className="pts">{b.kind === 'cup' ? '-- PTS' : '-:--.--'}</span>
              </div>
            )
          })
        )}
      </div>
    </Frame>
  )
}

// ---------------------------------------------------------------- options, how to play, pause

function Meter({ v }: { v: number }) {
  const n = Math.round(v * 10)
  return (
    <span className="mk-meter">
      {Array.from({ length: 10 }, (_, k) => (
        <i key={k} className={k < n ? 'on' : ''} />
      ))}
    </span>
  )
}

function Options({ app, ui }: P) {
  const hints = ['How loud the music is.', 'How loud the horns, hops and splats are.', 'On a touch screen, holds the gas down for you.', 'Fill the whole screen. The F key does it too.']
  const [index, setIndex] = useState(0)
  const live = useRef({ index, ui })
  useEffect(() => {
    live.current = { index, ui }
  })
  const change = (row: number, dir: number) => {
    const s = live.current.ui.save
    if (row === 0) app.act({ t: 'set', key: 'music', value: Math.round((s.music + dir * 0.1) * 10) / 10 })
    else if (row === 1) app.act({ t: 'set', key: 'sfx', value: Math.round((s.sfx + dir * 0.1) * 10) / 10 })
    else if (row === 2) app.act({ t: 'set', key: 'autoAccel', value: !s.autoAccel })
    else app.act({ t: 'fullscreen' })
    if (row !== 1) app.audio.sfx('move')
  }
  const move = (to: number) => {
    if (to === live.current.index) return
    app.audio.sfx('move')
    live.current = { ...live.current, index: to }
    setIndex(to)
  }
  useEffect(
    () =>
      app.onNav((n) => {
        const i = live.current.index
        if (n === 'up') move((i + 3) % 4)
        else if (n === 'down') move((i + 1) % 4)
        else if (n === 'left') change(i, -1)
        else if (n === 'right' || n === 'confirm') change(i, 1)
        else if (n === 'back') app.act({ t: 'back' })
        else return false
        return true
      }),
    // `change` and `move` read the live values through the ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [app],
  )
  const s = ui.save
  const onOff = (on: boolean) => <span className={`mk-switch ${on ? 'on' : ''}`}>{on ? 'ON' : 'OFF'}</span>
  return (
    <Frame app={app} ui={ui} title="OPTIONS" hint={hints[index]} side="CHANGE" ok={null}>
      <div className="mk-opts">
        <OptRow i={0} on={index === 0} label="MUSIC" value={<Meter v={s.music} />} onLeft={() => change(0, -1)} onRight={() => change(0, 1)} onPick={() => move(0)} onHover={() => move(0)} />
        <OptRow i={1} on={index === 1} label="SOUND" value={<Meter v={s.sfx} />} onLeft={() => change(1, -1)} onRight={() => change(1, 1)} onPick={() => move(1)} onHover={() => move(1)} />
        <OptRow i={2} on={index === 2} label="AUTO GAS" value={onOff(s.autoAccel)} onPick={() => change(2, 1)} onHover={() => move(2)} />
        <OptRow i={3} on={index === 3} label="FULL SCREEN" value={onOff(ui.fullscreen)} onPick={() => change(3, 1)} onHover={() => move(3)} />
      </div>
    </Frame>
  )
}

function K({ children }: { children: ReactNode }) {
  return <span className="mk-kbd">{children}</span>
}

/** A kart from above, nose to the right, for the how-to pictures. */
function TopKart({ x, y, deg = 0, fill = '#e8262d' }: { x: number; y: number; deg?: number; fill?: string }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${deg})`}>
      <g fill="#10131a">
        <rect x="-11" y="-10" width="7" height="4" rx="1" />
        <rect x="-11" y="6" width="7" height="4" rx="1" />
        <rect x="5" y="-10" width="7" height="4" rx="1" />
        <rect x="5" y="6" width="7" height="4" rx="1" />
      </g>
      <path d="M-12 -6 H6 L13 -3 V3 L6 6 H-12 Z" fill={fill} stroke="#0b1638" strokeWidth="1.6" strokeLinejoin="round" />
      <circle cx="-2" cy="0" r="4" fill="#ffe2b8" stroke="#0b1638" strokeWidth="1.4" />
    </g>
  )
}

function Spark({ x, y, r, fill }: { x: number; y: number; r: number; fill: string }) {
  const s = r * 0.32
  return <path d={`M${x} ${y - r} L${x + s} ${y - s} L${x + r} ${y} L${x + s} ${y + s} L${x} ${y + r} L${x - s} ${y + s} L${x - r} ${y} L${x - s} ${y - s} Z`} fill={fill} stroke="#0b1638" strokeWidth="1" strokeLinejoin="round" />
}

function RocketPic() {
  const lamp = (x: number, label: string, fill: string, lit: boolean) => (
    <g>
      {lit && <circle cx={x} cy="30" r="17" fill={fill} opacity="0.35" />}
      <circle cx={x} cy="30" r="12" fill={lit ? fill : '#27356b'} stroke="#0b1638" strokeWidth="2.4" />
      <text x={x} y="35.5" fontSize="14" textAnchor="middle" fill={lit ? '#0b1638' : '#6f84b5'}>
        {label}
      </text>
    </g>
  )
  return (
    <svg viewBox="0 0 150 90" aria-hidden>
      <rect width="150" height="90" fill="#16307e" />
      <rect x="8" y="12" width="134" height="36" rx="10" fill="#0b1638" />
      {lamp(28, '3', '#e8262d', false)}
      {lamp(59, '2', '#e8262d', false)}
      {lamp(90, '1', '#ffd21f', true)}
      {lamp(122, 'GO', '#39d05c', false)}
      <path d="M106 52 L112 64 H100 Z" fill="#ffd21f" stroke="#0b1638" strokeWidth="1.6" strokeLinejoin="round" />
      <rect x="74" y="64" width="64" height="18" rx="6" fill="#ffd21f" stroke="#0b1638" strokeWidth="2" />
      <text x="106" y="77.5" fontSize="12" textAnchor="middle" fill="#0b1638">
        GAS NOW
      </text>
      <TopKart x={30} y={72} />
    </svg>
  )
}

function DriftPic() {
  return (
    <svg viewBox="0 0 150 90" aria-hidden>
      <rect width="150" height="90" fill="#2f8f4a" />
      <path d="M-6 74 H46 A52 52 0 0 0 98 22 V-6" fill="none" stroke="#fff" strokeWidth="38" />
      <path d="M-6 74 H46 A52 52 0 0 0 98 22 V-6" fill="none" stroke="#4b5568" strokeWidth="33" />
      <path d="M-6 74 H46 A52 52 0 0 0 98 22 V-6" fill="none" stroke="#fff" strokeWidth="1.6" strokeDasharray="7 7" />
      <TopKart x={30} y={74} />
      <TopKart x={80} y={58} deg={-66} />
      <Spark x={64} y={68} r={5} fill="#5ab0ff" />
      <Spark x={72} y={75} r={4} fill="#5ab0ff" />
      <Spark x={92} y={46} r={6} fill="#ffd21f" />
      <Spark x={100} y={54} r={4.5} fill="#ffd21f" />
      <path d="M98 30 V12 M91 19 L98 10 L105 19" fill="none" stroke="#ffd21f" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="100" y="62" width="46" height="18" rx="6" fill="#ffd21f" stroke="#0b1638" strokeWidth="2" />
      <text x="123" y="75.5" fontSize="11" textAnchor="middle" fill="#0b1638">
        BOOST
      </text>
    </svg>
  )
}

/** A kart from the side, nose to the right. */
function SideKart({ x, y, deg = 0 }: { x: number; y: number; deg?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${deg})`}>
      <path d="M-15 3 H11 L16 0 V-4 L7 -6 H-9 L-15 -3 Z" fill="#e8262d" stroke="#0b1638" strokeWidth="1.6" strokeLinejoin="round" />
      <circle cx="-2" cy="-10" r="4.6" fill="#ffe2b8" stroke="#0b1638" strokeWidth="1.4" />
      <circle cx="-9" cy="4" r="4.2" fill="#10131a" stroke="#fff" strokeWidth="1.2" />
      <circle cx="9" cy="4" r="4.2" fill="#10131a" stroke="#fff" strokeWidth="1.2" />
    </g>
  )
}

function RampPic() {
  return (
    <svg viewBox="0 0 150 90" aria-hidden>
      <rect width="150" height="90" fill="#16307e" />
      <rect y="74" width="150" height="16" fill="#4b5568" />
      <path d="M0 74 H150" stroke="#fff" strokeWidth="2.4" />
      <path d="M10 74 H54 V52 Z" fill="#ffd21f" stroke="#0b1638" strokeWidth="2" strokeLinejoin="round" />
      <path d="M26 71 l6 -5 M36 71 l9 -8" stroke="#0b1638" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M56 49 Q92 -4 130 62" fill="none" stroke="#fff" strokeWidth="2" strokeDasharray="5 6" strokeLinecap="round" />
      <path d="M124 54 L131 64 L136 53" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <SideKart x={88} y={27} deg={-10} />
      <Spark x={66} y={22} r={6} fill="#ffd21f" />
      <Spark x={110} y={16} r={5} fill="#5ab0ff" />
      <Spark x={100} y={42} r={4} fill="#ffd21f" />
      <rect x="6" y="8" width="46" height="18" rx="6" fill="#ffd21f" stroke="#0b1638" strokeWidth="2" />
      <text x="29" y="21.5" fontSize="11" textAnchor="middle" fill="#0b1638">
        TRICK
      </text>
    </svg>
  )
}

function DraftPic() {
  return (
    <svg viewBox="0 0 150 90" aria-hidden>
      <rect width="150" height="90" fill="#2f8f4a" />
      <rect x="-4" y="22" width="158" height="46" fill="#4b5568" stroke="#fff" strokeWidth="2.4" />
      <path d="M0 45 H150" stroke="#fff" strokeWidth="1.6" strokeDasharray="8 8" />
      <TopKart x={112} y={45} fill="#1f7ae0" />
      <g fill="none" stroke="#cfeaff" strokeWidth="2.6" strokeLinecap="round">
        <path d="M94 34 H62" />
        <path d="M96 45 H56" />
        <path d="M94 56 H62" />
      </g>
      <TopKart x={38} y={45} />
      <path d="M8 45 H20 M15 39 L22 45 L15 51" fill="none" stroke="#ffd21f" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function KeysPic() {
  const cap = (x: number, y: number, w: number, label: string, gold = false) => (
    <g>
      <rect x={x} y={y + 2.5} width={w} height="15" rx="3.4" fill="#6f84b5" />
      <rect x={x} y={y} width={w} height="15" rx="3.4" fill={gold ? '#ffd21f' : '#fff'} stroke="#0b1638" strokeWidth="1.6" />
      <text x={x + w / 2} y={y + 11.2} fontSize="8.5" textAnchor="middle" fill="#0b1638">
        {label}
      </text>
    </g>
  )
  const arrow = (x: number, y: number, deg: number) => (
    <g>
      <rect x={x} y={y + 2.5} width="16" height="15" rx="3.4" fill="#6f84b5" />
      <rect x={x} y={y} width="16" height="15" rx="3.4" fill="#ffd21f" stroke="#0b1638" strokeWidth="1.6" />
      <path d="M-3.6 2.6 L0 -3.4 L3.6 2.6 Z" fill="#0b1638" transform={`translate(${x + 8} ${y + 7.5}) rotate(${deg})`} />
    </g>
  )
  return (
    <svg viewBox="0 0 150 90" aria-hidden>
      <rect width="150" height="90" fill="#16307e" />
      {cap(30, 12, 16, 'W')}
      {cap(12, 31, 16, 'A')}
      {cap(30, 31, 16, 'S')}
      {cap(48, 31, 16, 'D')}
      {arrow(104, 12, 0)}
      {arrow(86, 31, -90)}
      {arrow(104, 31, 180)}
      {arrow(122, 31, 90)}
      {cap(12, 60, 60, 'SPACE')}
      {cap(80, 60, 16, 'X')}
      {cap(104, 60, 34, 'ESC')}
    </svg>
  )
}

function PadPic() {
  const dot = (x: number, y: number, fill: string, label: string) => (
    <g>
      <circle cx={x} cy={y} r="6.4" fill={fill} stroke="#0b1638" strokeWidth="1.6" />
      <text x={x} y={y + 3} fontSize="8" textAnchor="middle" fill="#fff">
        {label}
      </text>
    </g>
  )
  return (
    <svg viewBox="0 0 150 90" aria-hidden>
      <rect width="150" height="90" fill="#16307e" />
      <rect x="26" y="13" width="26" height="10" rx="4" fill="#cfd8e3" stroke="#0b1638" strokeWidth="1.6" />
      <rect x="98" y="13" width="26" height="10" rx="4" fill="#ffd21f" stroke="#0b1638" strokeWidth="1.6" />
      <path d="M32 20 Q75 10 118 20 Q138 24 142 56 Q145 82 128 80 Q116 78 104 62 H46 Q34 78 22 80 Q5 82 8 56 Q12 24 32 20 Z" fill="#f4f7fd" stroke="#0b1638" strokeWidth="2.4" strokeLinejoin="round" />
      <circle cx="40" cy="38" r="10" fill="#cfd8e3" stroke="#0b1638" strokeWidth="1.6" />
      <circle cx="40" cy="38" r="5.4" fill="#0b1638" />
      <path d="M56 50 H62 V56 H68 V62 H62 V68 H56 V62 H50 V56 H56 Z" fill="#0b1638" />
      <circle cx="92" cy="60" r="8" fill="#cfd8e3" stroke="#0b1638" strokeWidth="1.6" />
      <circle cx="75" cy="34" r="3" fill="#0b1638" />
      {dot(112, 49, '#2fae4c', 'A')}
      {dot(124, 38, '#e8262d', 'B')}
      {dot(100, 38, '#1f7ae0', 'X')}
      {dot(112, 27, '#e0a400', 'Y')}
    </svg>
  )
}

function PhonePic() {
  return (
    <svg viewBox="0 0 150 90" aria-hidden>
      <rect width="150" height="90" fill="#16307e" />
      <rect x="12" y="11" width="126" height="68" rx="10" fill="#0b1638" stroke="#fff" strokeWidth="2.4" />
      <rect x="19" y="16" width="112" height="58" rx="4" fill="#5cc2ff" />
      <path d="M19 74 V52 H131 V74 Z" fill="#2f8f4a" />
      <path d="M52 74 L68 52 H82 L98 74 Z" fill="#4b5568" />
      <rect x="25" y="55" width="40" height="13" rx="6.5" fill="rgba(255,255,255,0.45)" stroke="#fff" strokeWidth="1.6" />
      <circle cx="38" cy="61.5" r="5" fill="#ffd21f" stroke="#0b1638" strokeWidth="1.6" />
      <circle cx="116" cy="60" r="10" fill="#ffd21f" stroke="#0b1638" strokeWidth="1.6" />
      <circle cx="98" cy="50" r="7.4" fill="#e8262d" stroke="#0b1638" strokeWidth="1.6" />
      <circle cx="120" cy="38" r="5.6" fill="#fff" stroke="#0b1638" strokeWidth="1.6" />
    </svg>
  )
}

function DeviceCard({ on, title, pic, children }: { on: boolean; title: string; pic: ReactNode; children: ReactNode }) {
  return (
    <div className="mk-tip mk-dev" data-on={on ? 1 : 0}>
      {pic}
      <h3>
        {title}
        {on && <span className="mc-tag">IN YOUR HANDS</span>}
      </h3>
      <div className="mk-devrows">{children}</div>
    </div>
  )
}

const HOW_TABS = ['CONTROLS', 'TRICKS', 'ITEMS']

function HowTo({ app, ui }: P) {
  const [tab, setTab] = useState(0)
  const live = useRef(tab)
  useEffect(() => {
    live.current = tab
  })
  const turn = (to: number) => {
    const t = (to + HOW_TABS.length) % HOW_TABS.length
    if (t === live.current) return
    app.audio.sfx('move')
    live.current = t
    setTab(t)
  }
  useEffect(
    () =>
      app.onNav((n) => {
        if (n === 'back') app.act({ t: 'back' })
        else if (n === 'left') turn(live.current - 1)
        else if (n === 'right' || n === 'confirm') turn(live.current + 1)
        else return false
        return true
      }),
    // `turn` reads the live page through the ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [app],
  )
  const d = ui.device
  return (
    <Frame app={app} ui={ui} title="HOW TO PLAY" hint={['Three laps. First over the line wins.', 'Four ways to go faster than the kart beside you.', 'Drive through an item box and the wheel spins. The further back you are, the better it lands.'][tab]} move={null} side="PAGE" ok={null} top>
      <div className="mk-tabs">
        {HOW_TABS.map((t, i) => (
          <button key={t} type="button" tabIndex={-1} className="mk-tab" data-on={i === tab ? 1 : 0} onClick={() => turn(i)}>
            <span>{t}</span>
          </button>
        ))}
      </div>
      {tab === 0 && (
        <div className="mk-help c3" key="c">
          <DeviceCard on={d === 'keyboard'} title="KEYBOARD" pic={<KeysPic />}>
            <span>STEER</span>
            <span>
              <K>ARROWS</K> or <K>A</K> <K>D</K>
            </span>
            <span>GAS</span>
            <span>
              <K>UP</K> or <K>W</K>
            </span>
            <span>BRAKE</span>
            <span>
              <K>DOWN</K> or <K>S</K>
            </span>
            <span>HOP, DRIFT, TRICK</span>
            <span>
              <K>SPACE</K> or <K>SHIFT</K>
            </span>
            <span>ITEM</span>
            <span>
              <K>X</K> or <K>E</K>
            </span>
            <span>PAUSE</span>
            <span>
              <K>ESC</K> or <K>P</K>
            </span>
          </DeviceCard>
          <DeviceCard on={d === 'gamepad'} title="XBOX CONTROLLER" pic={<PadPic />}>
            <span>STEER</span>
            <span>
              <K>STICK</K> or <K>D-PAD</K>
            </span>
            <span>GAS</span>
            <span>
              <K>A</K> or <K>RT</K>
            </span>
            <span>BRAKE</span>
            <span>
              <K>B</K> or <K>LT</K>
            </span>
            <span>HOP, DRIFT, TRICK</span>
            <span>
              <K>RB</K>
            </span>
            <span>ITEM</span>
            <span>
              <K>X</K> or <K>LB</K>
            </span>
            <span>PAUSE</span>
            <span>
              <K>MENU</K>
            </span>
          </DeviceCard>
          <DeviceCard on={d === 'touch'} title="PHONE" pic={<PhonePic />}>
            <span>STEER</span>
            <span>Slide the left pad</span>
            <span>GAS</span>
            <span>On by itself (AUTO GAS)</span>
            <span>BRAKE</span>
            <span>
              <K>BRAKE</K>
            </span>
            <span>HOP, DRIFT, TRICK</span>
            <span>
              <K>DRIFT</K>
            </span>
            <span>ITEM</span>
            <span>
              <K>ITEM</K>
            </span>
            <span>PAUSE</span>
            <span>
              <K>PAUSE</K>
            </span>
          </DeviceCard>
        </div>
      )}
      {tab === 1 && (
        <div className="mk-help c4" key="t">
          <div className="mk-tip">
            <RocketPic />
            <h3>ROCKET START</h3>
            <p>Hit the gas in the last moment before GO.</p>
          </div>
          <div className="mk-tip">
            <DriftPic />
            <h3>DRIFT BOOST</h3>
            <p>
              Hop while steering and keep it held. Sparks turn <b style={{ color: '#7cc2ff' }}>blue</b>, then <b style={{ color: '#ffd21f' }}>gold</b>. Let go for a boost.
            </p>
          </div>
          <div className="mk-tip">
            <RampPic />
            <h3>RAMP TRICKS</h3>
            <p>Press hop on a ramp, or just as you leave it, for a boost when you land. Keep it held and steer to land in a drift.</p>
          </div>
          <div className="mk-tip">
            <DraftPic />
            <h3>SLIPSTREAM</h3>
            <p>Tuck in behind another kart for a moment and it slings you past.</p>
          </div>
        </div>
      )}
      {tab === 2 && (
        <div className="mk-help c3 items" key="i">
          {ITEM_IDS.map((id) => (
            <div key={id} className="mk-item">
              <span className="ico">
                <img src={itemIcon(id)} alt="" />
              </span>
              <span>
                <h3>{ITEM_NAMES[id]}</h3>
                <p>
                  {ITEM_HELP[id].line} {ITEM_HELP[id].more}
                </p>
              </span>
            </div>
          ))}
        </div>
      )}
    </Frame>
  )
}

export function PauseMenu({ app, ui, net }: { app: CartApp; ui: UiState; net: boolean }) {
  const options: [string, string, () => void][] = [['RESUME', 'Back to the race.', () => app.act({ t: 'resume' })]]
  if (!net) options.push(['RESTART', 'Start this race again from the grid.', () => app.act({ t: 'restart' })])
  options.push(['QUIT', net ? 'Leave the race and the room.' : 'Give up the race and go back to the title.', () => app.act({ t: 'quit' })])
  const [index, hover] = useNav(app, options.length, { onPick: (i) => options[i][2](), onBack: () => app.act({ t: 'resume' }) })
  const d = ui.device
  return (
    <div className="mk-screen dim mk-pause">
      <span />
      <div className="mk-body">
        <div className="mk-pausebox">
          <div className="mk-ribbon">
            <h2>{net ? 'MENU' : 'PAUSED'}</h2>
          </div>
          <div className="mk-menu">
            {options.map(([label, , pick], i) => (
              <Btn key={label} on={i === index} tone={i === 0 ? 'red' : undefined} onPick={pick} onHover={() => hover(i)}>
                {label}
              </Btn>
            ))}
          </div>
          {d !== 'touch' && (
            <div className="mk-legend">
              {d === 'gamepad' ? (
                <>
                  <span>
                    <K>A</K> GAS
                  </span>
                  <span>
                    <K>B</K> BRAKE
                  </span>
                  <span>
                    <K>RB</K> HOP, DRIFT, TRICK AT A RAMP
                  </span>
                  <span>
                    <K>X</K> ITEM
                  </span>
                </>
              ) : (
                <>
                  <span>
                    <K>ARROWS</K> DRIVE
                  </span>
                  <span>
                    <K>SPACE</K> HOP, DRIFT, TRICK AT A RAMP
                  </span>
                  <span>
                    <K>X</K> ITEM
                  </span>
                  <span>
                    <K>F</K> FULL SCREEN
                  </span>
                  <span>
                    <K>M</K> SOUND
                  </span>
                </>
              )}
            </div>
          )}
        </div>
      </div>
      <Prompts app={app} ui={ui} hint={options[index][1]} back="RESUME" />
    </div>
  )
}

/**
 * Whether the display typeface has arrived. The logo is drawn in it: before it comes the browser
 * draws no letters at all, and the logo's shine and flag would hang over nothing.
 */
function useDisplayFont(): boolean {
  const [ready, setReady] = useState(() => typeof document === 'undefined' || !document.fonts || document.fonts.check("1em 'Titan One'"))
  useEffect(() => {
    if (ready) return
    let live = true
    const done = () => {
      if (live) setReady(true)
    }
    // A typeface that cannot be had is not waited for: the logo then comes up in the fallback face.
    document.fonts.load("1em 'Titan One'").then(done, done)
    return () => {
      live = false
    }
  }, [ready])
  return ready
}

const TIPS = [
  'Hit the gas in the last moment before GO for a rocket start.',
  'Hop while steering and keep it held to drift. Let go when the sparks turn gold.',
  'In a drift, steer in to tighten the turn and out to open it up.',
  'Press hop on a ramp for a boost when you land.',
  'Tuck in behind another kart and the slipstream slings you past.',
  'The further back you are, the better the items you draw.',
  'Rough ground is slow. A tire shine carries you straight across it.',
]

/** The first loading screen's bar: a kart on its way down the road to the wash, suds behind it. `p` is 0 to 1. */
function LoadBar({ p }: { p: number }) {
  return (
    <div className="mk-load" role="progressbar" aria-label="Loading Mighty Kart" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p * 100)} style={{ '--p': p } as CSSProperties}>
      <div className="road">
        <i className="suds" />
      </div>
      <svg className="kart" viewBox="-18 -17 36 27" aria-hidden>
        <SideKart x={0} y={0} />
      </svg>
      <svg className="wash" viewBox="0 0 80 60" aria-hidden>
        <rect x="14" y="16" width="62" height="42" rx="3" fill="#f4f8ff" stroke="#0b1638" strokeWidth="2.4" />
        <rect x="15.2" y="43" width="59.6" height="7" fill="#1f7ae0" />
        <path d="M15.2 56.8 V31 Q15.2 25 21 25 H38 Q44 25 44 31 V56.8 Z" fill="#0b1638" />
        {[17, 22, 27, 32, 37].map((x, i) => (
          <rect key={x} className="flap" x={x} y="25" width="4" height={i % 2 ? 9 : 12} rx="1" fill={i % 2 ? '#35c0ff' : '#e8262d'} style={{ animationDelay: `${-i * 0.17}s` }} />
        ))}
        <rect x="52" y="26" width="16" height="11" rx="2" fill="#9fdcff" stroke="#0b1638" strokeWidth="1.8" />
        <path d="M55 34 L61 28 M61 34 L65 30" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M8 19 V11 Q8 7 12 7 H74 Q78 7 78 11 V19 Z" fill="#e8262d" stroke="#0b1638" strokeWidth="2.4" strokeLinejoin="round" />
        <path d="M14 12 H72" stroke="#fff" strokeWidth="2" strokeLinecap="round" opacity="0.8" />
        <g className="pop">
          <circle cx="22" cy="0" r="4" fill="#35c0ff" fillOpacity="0.5" stroke="#fff" strokeWidth="1.4" />
          <circle cx="33" cy="-7" r="2.6" fill="#35c0ff" fillOpacity="0.5" stroke="#fff" strokeWidth="1.2" />
        </g>
        <g className="pop b">
          <circle cx="12" cy="-6" r="3" fill="#35c0ff" fillOpacity="0.5" stroke="#fff" strokeWidth="1.2" />
        </g>
      </svg>
    </div>
  )
}

/** The logo on the night backdrop, with whatever goes under it: the screen before there is a game to show. */
function Splash({ children, foot }: { children: ReactNode; foot?: ReactNode }) {
  const font = useDisplayFont()
  return (
    <div className="mk-screen night mk-splash">
      <Backdrop />
      <span />
      <div className="mk-body">
        {/* The logo's place is kept while its typeface is on the way, so nothing jumps when it lands. */}
        <div className="mk-splash-logo">{font && <Wordmark size={12} />}</div>
        {children}
      </div>
      {foot ?? <span />}
    </div>
  )
}

function Loading({ ui }: { ui: UiState }) {
  const [tip] = useState(() => TIPS[Math.floor(Math.random() * TIPS.length)])
  return (
    <Splash
      foot={
        <div className="mk-loadtip">
          <b>TIP</b>
          <span>{tip}</span>
        </div>
      }
    >
      <LoadBar p={ui.loaded} />
      <div className="mk-sub mk-loadsub">
        WARMING UP THE TUNNEL
        <span className="mk-loading" aria-hidden>
          <i />
          <i />
          <i />
        </span>
      </div>
    </Splash>
  )
}

export function Screens({ app, ui, art, lobby }: P & { lobby: ReactNode }) {
  switch (ui.screen) {
    case 'title':
      return <Title app={app} ui={ui} art={art} />
    case 'mode':
      return <ModePick app={app} ui={ui} art={art} />
    case 'class':
      return <ClassPick app={app} ui={ui} art={art} />
    case 'char':
      return <CharPick app={app} ui={ui} art={art} />
    case 'cup':
      return <CupPick app={app} ui={ui} art={art} />
    case 'arena':
      return <ArenaPick app={app} ui={ui} art={art} />
    case 'results':
      return <Results app={app} ui={ui} art={art} />
    case 'standings':
      return <Standings app={app} ui={ui} art={art} />
    case 'podium':
      return <Podium app={app} ui={ui} art={art} />
    case 'entry':
      return <Entry app={app} ui={ui} art={art} />
    case 'boards':
      return <Boards app={app} ui={ui} art={art} />
    case 'options':
      return <Options app={app} ui={ui} art={art} />
    case 'howto':
      return <HowTo app={app} ui={ui} art={art} />
    case 'lobby':
      return <>{lobby}</>
    case 'loading':
      return <Loading ui={ui} />
    case 'failed':
      return (
        <Splash>
          <div className="mk-sub">{ui.error}</div>
        </Splash>
      )
    default:
      return null
  }
}
