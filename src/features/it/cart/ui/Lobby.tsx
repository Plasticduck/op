import { useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import type { CartApp, UiState } from '../game/app'
import { MAX_PLAYERS } from '../game/net/session'
import type { NetSession } from '../game/net/session'
import type { ArtSet } from '../game/render/art'
import { ROSTER, SHORT_NAME } from '../game/roster'
import { ARENAS, TRACKS } from '../game/tracks'
import { CLASS_NAMES } from '../game/tuning'
import { CHAR_IDS } from '../game/types'
import type { ArenaId, SpeedClass, TrackId } from '../game/types'
import { ArenaMap, Face, Frame, OptRow, Portrait, TrackMap } from './bits'
import { TallCtx } from './nav'

// PLAY TOGETHER's waiting room: open a room or join one by its code, pick a racer, and (the
// host) pick what to play. Rows are chosen with up and down, changed with left and right.

function cycle<T>(list: readonly T[], cur: T, dir: number): T {
  const i = list.indexOf(cur)
  return list[(i + dir + list.length) % list.length]
}

export function Lobby({ app, ui, art, session }: { app: CartApp; ui: UiState; art: ArtSet; session: NetSession | null }) {
  if (!session) return <NoRoom app={app} ui={ui} />
  return <Room app={app} ui={ui} art={art} session={session} />
}

function NoRoom({ app, ui }: { app: CartApp; ui: UiState }) {
  useEffect(
    () =>
      app.onNav((n) => {
        if (n !== 'confirm' && n !== 'back') return false
        app.act({ t: 'back' })
        return true
      }),
    [app],
  )
  return (
    <Frame app={app} ui={ui} title="PLAY TOGETHER" hint="Playing together is not set up on this page." move={null} ok={null}>
      <div className="mk-sub">Playing together is not set up on this page.</div>
    </Frame>
  )
}

function Room({ app, ui, art, session }: { app: CartApp; ui: UiState; art: ArtSet; session: NetSession }) {
  const tall = useContext(TallCtx)
  const s = useSyncExternalStore(session.subscribe, session.getState)
  const [row, setRow] = useState(0)
  const [code, setCode] = useState('')
  const codeBox = useRef<HTMLInputElement>(null)
  const [askCode, setAskCode] = useState(0)
  useEffect(() => {
    if (askCode) codeBox.current?.focus({ preventScroll: true })
  }, [askCode])
  const tracks = Object.keys(TRACKS) as TrackId[]
  const arenas = Object.keys(ARENAS) as ArenaId[]
  const you = s.players.find((p) => p.you)
  const inRoom = s.role !== 'none'
  const host = s.role === 'host'

  // The rows on screen, top to bottom: what each is, and what left, right and confirm do to it.
  type Row = { key: string; label: string; value?: ReactNode; hint: string; change?: (dir: number) => void; pick?: () => void; tone?: 'red' | 'ghost' }
  const rows: Row[] = []
  if (!inRoom) {
    rows.push({ key: 'host', label: 'OPEN A ROOM', hint: 'You get a four-letter code to tell the others.', pick: () => void session.host(), tone: 'red' })
    for (const r of s.rooms.filter((x) => !x.racing && x.players < MAX_PLAYERS)) rows.push({ key: `room${r.code}`, label: `JOIN ${r.host}`, value: `${r.code}  ${r.players}/${MAX_PLAYERS}`, hint: 'A room open on this Wi-Fi right now.', pick: () => void session.join(r.code) })
    // With no code typed yet, JOIN puts the cursor in the box instead of asking for a room with no name.
    rows.push({ key: 'join', label: 'JOIN BY CODE', hint: 'Type the four letters the host can see, then JOIN.', pick: () => (code.length === 4 ? void session.join(code) : setAskCode((n) => n + 1)) })
  } else {
    rows.push({ key: 'char', label: 'YOUR RACER', value: you ? SHORT_NAME[you.char] : '', hint: you ? ROSTER[you.char].blurb : '', change: (d) => you && session.setChar(cycle(CHAR_IDS, you.char, d)) })
    if (host) {
      rows.push({ key: 'mode', label: 'GAME', value: s.settings.mode === 'race' ? 'RACE' : 'BATTLE', hint: 'A three-lap race, or a balloon battle.', change: () => session.setSettings({ mode: s.settings.mode === 'race' ? 'battle' : 'race' }) })
      if (s.settings.mode === 'race') rows.push({ key: 'track', label: 'TRACK', value: `${TRACKS[s.settings.track]?.site} ${TRACKS[s.settings.track]?.city.toUpperCase()}`, hint: TRACKS[s.settings.track]?.title ?? '', change: (d) => session.setSettings({ track: cycle(tracks, s.settings.track, d) }) })
      else rows.push({ key: 'arena', label: 'ARENA', value: ARENAS[s.settings.arena]?.title, hint: ARENAS[s.settings.arena]?.blurb ?? '', change: (d) => session.setSettings({ arena: cycle(arenas, s.settings.arena, d) }) })
      rows.push({ key: 'class', label: 'WASH', value: CLASS_NAMES[s.settings.speedClass], hint: 'The bigger the wash, the faster the race.', change: (d) => session.setSettings({ speedClass: cycle([0, 1, 2] as SpeedClass[], s.settings.speedClass, d) }) })
      rows.push({ key: 'go', label: s.status === 'racing' ? 'RACE IN PROGRESS' : 'START', hint: 'Everyone in the room sets off together. CPU racers fill the empty karts.', pick: () => session.start(), tone: 'red' })
    }
    rows.push({
      key: 'leave',
      label: 'LEAVE THE ROOM',
      hint: host ? 'Closes the room for everyone in it.' : 'Back to the menu. The others carry on.',
      pick: () => {
        session.leave()
        app.act({ t: 'back' })
      },
      tone: 'ghost',
    })
  }
  const at = Math.min(row, rows.length - 1)
  const live = useRef({ rows, at, inRoom })
  useEffect(() => {
    live.current = { rows, at, inRoom }
  })
  const move = (to: number) => {
    if (to === live.current.at) return
    app.audio.sfx('move')
    live.current = { ...live.current, at: to }
    setRow(to)
  }
  useEffect(
    () =>
      app.onNav((n) => {
        const { rows, at, inRoom } = live.current
        const r = rows[at]
        if (n === 'up') move((at - 1 + rows.length) % rows.length)
        else if (n === 'down') move((at + 1) % rows.length)
        else if (n === 'left' || n === 'right') {
          if (r?.change) {
            app.audio.sfx('move')
            r.change(n === 'left' ? -1 : 1)
          }
        } else if (n === 'confirm') {
          app.audio.sfx(r?.pick ? 'confirm' : 'move')
          ;(r?.pick ?? (() => r?.change?.(1)))()
        } else if (n === 'back') {
          if (inRoom) session.leave()
          app.act({ t: 'back' })
        } else return false
        return true
      }),
    // `move` reads the live values through the ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [app, session],
  )

  const working = s.status === 'working'
  const sub = inRoom
    ? host
      ? 'Tell the others the code. They open Mighty Kart, choose PLAY TOGETHER and join it. Everyone must be on the same Wi-Fi.'
      : s.status === 'racing'
        ? 'A race is on. You are in for the next one.'
        : 'Waiting for the host to start.'
    : 'Race up to three coworkers. Everyone must be on the same Wi-Fi as the one who opens the room.'
  const playing = s.settings.mode === 'race' ? TRACKS[s.settings.track] : null

  return (
    <Frame app={app} ui={ui} title="PLAY TOGETHER" kick={inRoom ? (host ? 'YOUR ROOM' : 'IN A ROOM') : undefined} hint={rows[at]?.hint} side={rows[at]?.change ? 'CHANGE' : null} back={inRoom ? 'LEAVE' : 'BACK'}>
      <div className="mk-room">
        {inRoom && (
          <div className="side">
            <div className="mk-roomcode">
              <span className="mc-tag">ROOM CODE</span>
              <div className="mk-code" aria-label={`Room code ${s.code}`}>
                {s.code.split('').map((ch, i) => (
                  <b key={i}>{ch}</b>
                ))}
              </div>
            </div>
            <div className="mk-seats">
              {Array.from({ length: MAX_PLAYERS }, (_, i) => s.players[i]).map((p, i) =>
                p ? (
                  <div key={p.id} className={`mk-seat ${p.you ? 'you' : ''}`} style={{ '--tint': ROSTER[p.char].tint } as CSSProperties}>
                    {p.host && <span className="mc-tag">HOST</span>}
                    <Portrait art={art[p.char]} face={p.you ? 'bold' : 'happy'} w={tall ? 6.2 : 7.8} h={tall ? 4.9 : 6.2} />
                    <span className="plate">{p.name}</span>
                  </div>
                ) : (
                  <div key={`empty${i}`} className="mk-seat open">
                    OPEN SEAT
                  </div>
                ),
              )}
            </div>
          </div>
        )}
        <div className="side">
          {!inRoom && (
            <div className="mk-duo big">
              <Face art={art.maxx} face="bold" size={5.4} ring="#fff" />
              <Face art={art.bubbles} face="happy" size={5.4} ring="#fff" />
              <Face art={art.dusty} face="happy" size={5.4} ring="#fff" />
            </div>
          )}
          {inRoom && !host && (
            <div className="mk-playing">
              {playing ? <TrackMap id={s.settings.track} size={4.4} /> : <ArenaMap id={s.settings.arena} size={4.4} />}
              <div>
                <div className="big mc-out">{playing ? `${playing.site} ${playing.city.toUpperCase()}` : ARENAS[s.settings.arena]?.title}</div>
                <div className="small">
                  {s.settings.mode === 'race' ? 'RACE' : 'BATTLE'} · {CLASS_NAMES[s.settings.speedClass]}
                </div>
              </div>
            </div>
          )}
          <div className="mk-sub" style={{ maxWidth: '27em' }}>
            {sub}
          </div>
          <div className="mk-opts">
            {rows.map((r, i) =>
              r.key === 'join' ? (
                <div key={r.key} className="mk-joinrow">
                  <input
                    ref={codeBox}
                    className="mk-name"
                    value={code}
                    maxLength={4}
                    placeholder="CODE"
                    spellCheck={false}
                    autoComplete="off"
                    aria-label="Room code"
                    onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void session.join(code)
                      else if (e.key === 'Escape' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                        // The game does not read keys aimed at a text box: these hand the keyboard back to the menu.
                        e.preventDefault()
                        e.currentTarget.blur()
                        if (e.key !== 'Escape') move((i + (e.key === 'ArrowUp' ? -1 : 1) + rows.length) % rows.length)
                      }
                    }}
                    onFocus={() => setRow(i)}
                  />
                  <OptRow i={i} on={i === at} label="JOIN" disabled={working} onPick={() => r.pick?.()} onHover={() => move(i)} />
                </div>
              ) : (
                <OptRow
                  key={r.key}
                  i={i}
                  on={i === at}
                  label={r.label}
                  value={r.value}
                  tone={r.tone}
                  disabled={working || (r.key === 'go' && s.status === 'racing')}
                  onLeft={r.change ? () => r.change?.(-1) : undefined}
                  onRight={r.change ? () => r.change?.(1) : undefined}
                  onPick={() => (r.pick ?? (() => r.change?.(1)))()}
                  onHover={() => move(i)}
                />
              ),
            )}
          </div>
          <div className="mk-note">{working ? 'CONNECTING...' : s.error}</div>
        </div>
      </div>
    </Frame>
  )
}
