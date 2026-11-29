// The name entry, arcade style, an overlay its scene draws over itself (dimmed first, as with
// OPTIONS): NEW HIGH SCORE!, the score and where it lands, a field of twelve, and a grid of
// letters for the controller. The last name typed on this PC is filled in and selected, with the
// cursor on OK, so a returning player confirms with one press and a new one just types over it.
//
//   Controller  stick or D-pad move the cursor (held, they repeat), A types the letter under it
//               (or DEL, SPACE, OK), B deletes the last letter (a selected name all at once; on an
//               empty name B asks to skip), Menu jumps to OK and a second Menu saves.
//   Keyboard    letters, digits, space, . - ' type (the input's text mode: A D W S Z X M F type
//               and do nothing else), Backspace deletes, Enter saves, Esc asks to skip. The
//               arrows move the grid's cursor too, and then Enter presses the cell under it (on
//               OK it saves) until a key is typed again.
//   Touch       tap a cell; the on-screen pad and A and B work as on the controller.
//
// Then SAVING..., and SAVED! with the board and the new row flashing (a few seconds or a press),
// or NO CONNECTION (the score is kept on this PC and sent later; NOT JUST YET when the board
// answered but this login had posted too many in a row), or back to the field with PLEASE PICK
// ANOTHER NAME (it stays until the name changes) when the name is refused. SKIP? asks with NO
// under the cursor. `notice()` is the other face: a run that did not make the board, said
// kindly, one press.
//
// The office PC is shared, so the name filled in is usually the last player's, one press from
// being saved. That press has to be meant:
// - `open(..., { delay })` keeps the field away for a moment after the press that ended the
//   screen before (GAME OVER hurried along, END RUN or NEW GAME chosen), so that press and the
//   next one in the same rhythm never land on it;
// - then A, B, Menu, Enter, Esc and taps do nothing until CALM ticks have gone by with no press
//   of the first five (each starts it over), with OK and the cursor drawn dim, so a player still
//   mashing through the screen before gets nowhere and can see why. A key typed ends the calm.
// Buttons held from the screen before do nothing until let go, and a save that hangs gives up
// waiting after ten seconds (the score still goes in the background). Left alone for
// ENTRY_IDLE (the last ten seconds counted down on the panel) it closes by itself: a name typed
// here is saved, the one filled in from last time never is (the score is let go). Every other
// view leaves on a press or by itself after a few seconds.
//
// For checks the object reports `view`, `name`, `selected`, `prefilled`, `cell`, `message`,
// `result`, `calm` and `idle`.
import { NAME_MAX, VIEW_H, VIEW_W } from '../../contract'
import type { GameCtx, InputDevice, InputFrame, LeaderScope, RunResult, SubmitOutcome } from '../../contract'
import type { ShellInput } from '../../engine/input'
import { cleanName, nameChar, nameOk } from '../../engine/names'
import { measureText } from '../../engine/text'
import { PAL, createMenu, panel, stepRect } from '../../engine/ui'
import type { Menu, MenuDrawOpts } from '../../engine/ui'
import { anyInput, say } from '../title/kit'
import { ROW_PITCH, SCOPE_TOP, createBoardRows, drawRows, rowsLeft, score7 } from './board'
import { notOnBoard, rankLine } from './offer'

type G = CanvasRenderingContext2D

export type EntryView = 'opening' | 'entry' | 'skip' | 'saving' | 'saved' | 'queued' | 'notice' | ''
/** How it ended: saved, kept to send later, skipped (or left alone), or (notice) told it did not make the board. */
export type EntryEnd = 'saved' | 'queued' | 'skipped' | 'told' | ''

export interface NameEntryOpts {
  /** Said before the score instead of SCORE: 'THE LAST RUN SCORED' on the title. */
  lead?: string
  /** Ticks before the field comes up (nothing is drawn meanwhile): ENTRY_GAP after a press. */
  delay?: number
}

export interface NameEntry {
  /** Ask for a name for this run: it makes the board, or the board is not known. */
  open(game: GameCtx, run: RunResult, opts?: NameEntryOpts): void
  /** Say kindly that this run did not make the board. One press, or a few seconds. */
  notice(game: GameCtx, run: RunResult, opts?: NameEntryOpts): void
  /** One tick. False once it has closed (or was never opened). */
  update(game: GameCtx, input: InputFrame): boolean
  /** Over whatever the scene drew; the scene dims first (only when `shown`). */
  draw(game: GameCtx, g: G): void
  /** Shut it now (the scene is leaving): the keyboard stops typing. */
  close(game: GameCtx): void
  readonly active: boolean
  /** Open and past its opening delay: drawn, and the scene dims behind it. */
  readonly shown: boolean
  readonly view: EntryView
  readonly result: EntryEnd
  readonly name: string
  /** The name is whole and selected (filled in from last time, or refused): typing replaces it. */
  readonly selected: boolean
  /** The name is the one filled in from last time, untouched: NOT YOU? is said under it. */
  readonly prefilled: boolean
  /** What is under the grid's cursor: a character, 'SPACE', 'DEL' or 'OK'. */
  readonly cell: string
  readonly message: string
  readonly heading: string
  /** Where the score lands ('#3 THIS WEEK'), as shown. */
  readonly rank: string
  /** The opening calm: A, B, Menu, Enter, Esc and taps do nothing yet, and OK is drawn dim. */
  readonly calm: boolean
  /** Ticks the field (or SKIP?) has been left alone; at ENTRY_IDLE it closes by itself. */
  readonly idle: number
}

/* The grid: three rows of thirteen characters, then SPACE, DEL and OK, each a few columns wide. */
export const GRID_ROWS = ['ABCDEFGHIJKLM', 'NOPQRSTUVWXYZ', "0123456789.-'"] as const
const COLS = 13
const CHARS = GRID_ROWS.length * COLS
const WIDE = [
  { label: 'SPACE', from: 0, to: 4 },
  { label: 'DEL', from: 5, to: 8 },
  { label: 'OK', from: 9, to: 12 },
] as const
const SPACE_CELL = CHARS
const DEL_CELL = CHARS + 1
const OK_CELL = CHARS + 2
const CELLS = CHARS + WIDE.length

/* Layout of the entry panel, from its top. */
const W = 440
const X = (VIEW_W - W) >> 1
const CX = VIEW_W >> 1
const ENTRY_H = 272
const HEAD_Y = 14
const SCORE_Y = 46
const RANK_Y = 66
const RULE_Y = 80
const FIELD_Y = 92
const MSG_Y = 120
const GRID_Y = 136
const SLOT = 18
const FIELD_X = CX - ((NAME_MAX * SLOT) >> 1)
const CELL_W = 24
const CELL_H = 21
const PITCH_X = 26
const PITCH_Y = 24
const GRID_X = CX - ((COLS * PITCH_X - (PITCH_X - CELL_W)) >> 1)
/** The saved view: its rows start this far down; the panel is as tall as the board. */
const SAVED_TOP_ROWS = 90
const SMALL_H = 164

/* Timing, in ticks. */
/** A scene opening the entry right after a press waits this long first (open's `delay`). */
export const ENTRY_GAP = 24
/**
 * After the field comes up, A, B, Menu, Enter, Esc and taps wait until this long has gone by with
 * no press of A, B, Menu, Enter or Esc (each starts it over, however long the mashing goes on: the
 * dim OK shows why, and a moment's pause lights it). A key typed ends it: typing is meant.
 */
const CALM = 72
/** Left alone this long, the field (or SKIP?) closes by itself. */
export const ENTRY_IDLE = 45 * 60
/** The last this many ticks of it are counted down on the panel. */
const COUNTDOWN = 10 * 60
const SAVING_MIN = 30
/** A save with no answer by now is left to finish in the background. */
const SAVING_MAX = 600
const SAVED_TICKS = 420
const SMALL_TICKS = 300
const PRESS_AFTER = 30
const MESSAGE_TICKS = 200

const ASK_LOOK: MenuDrawOpts = { scale: 2, rowHeight: 13, color: PAL.white, selectedColor: PAL.yellow[2], shadow: PAL.outline }

const PROMPT: Record<InputDevice, string> = {
  gamepad: '{pad_a} TYPE    {pad_b} DELETE    {pad_start} DONE',
  keyboard: 'TYPE YOUR NAME   {key_BACKSPACE} DELETE   {key_ENTER} DONE   {key_ESC} SKIP',
  touch: 'TAP THE LETTERS, THEN OK.   {touch_b} DELETE',
}
const PROMPT_EMPTY: Record<InputDevice, string> = {
  gamepad: '{pad_a} TYPE    {pad_b} SKIP    {pad_start} DONE',
  keyboard: 'TYPE YOUR NAME   {key_ENTER} DONE   {key_ESC} SKIP',
  touch: 'TAP THE LETTERS, THEN OK.   {touch_b} SKIP',
}
/** The keyboard after the arrows moved the cursor: Enter presses the cell under it. */
const PROMPT_PICK = '{key_ARROWS} MOVE   {key_ENTER} PICK   {key_BACKSPACE} DELETE   {key_ESC} SKIP'
const NOT_YOU: Record<InputDevice, string> = {
  gamepad: 'NOT YOU? {pad_b} CLEARS THE NAME.',
  keyboard: 'NOT YOU? JUST TYPE YOUR OWN.',
  touch: 'NOT YOU? TAP DEL.',
}
const REFUSED = 'PLEASE PICK ANOTHER NAME.'
/** The countdown's numbers, made once: the panel is drawn every frame. */
const SECONDS = Array.from({ length: COUNTDOWN / 60 + 1 }, (_, i) => String(i))

type Arm = 'confirm' | 'cancel' | 'pause' | 'left' | 'right' | 'up' | 'down'
const ARMS: readonly Arm[] = ['confirm', 'cancel', 'pause', 'left', 'right', 'up', 'down']

/** The cell's box on screen, for drawing and for taps. */
export function cellRect(i: number, top: number): { x: number; y: number; w: number; h: number } {
  if (i < CHARS) return { x: GRID_X + (i % COLS) * PITCH_X, y: top + GRID_Y + Math.floor(i / COLS) * PITCH_Y, w: CELL_W, h: CELL_H }
  const wide = WIDE[i - CHARS]
  return { x: GRID_X + wide.from * PITCH_X, y: top + GRID_Y + GRID_ROWS.length * PITCH_Y, w: (wide.to - wide.from) * PITCH_X + CELL_W, h: CELL_H }
}

// Every cell's box with the panel's top at 0, made once: the grid is drawn every frame.
const CELL_BOX = Array.from({ length: CELLS }, (_, i) => cellRect(i, 0))
const CELL_LABEL = Array.from({ length: CELLS }, (_, i) => cellLabel(i))

/** The label of a cell: a character, SPACE, DEL or OK. */
export function cellLabel(i: number): string {
  if (i < CHARS) return GRID_ROWS[Math.floor(i / COLS)][i % COLS]
  return WIDE[i - CHARS]?.label ?? ''
}

/** Where the entry panel's top is: checks tap its cells with cellRect(i, ENTRY_TOP). */
export const ENTRY_TOP = (VIEW_H - ENTRY_H) >> 1

export function createNameEntry(): NameEntry {
  let view: EntryView = ''
  let result: EntryEnd = ''
  let run: RunResult | null = null
  let name = ''
  let selected = false
  let prefilled = false
  /** The name was refused, here or by the server: PLEASE PICK ANOTHER NAME. stays until it changes. */
  let refused = false
  /** Something was typed or deleted since it opened: a time-out saves only a name typed here. */
  let edited = false
  /** The keyboard's arrows moved the cursor since the last key typed: Enter presses the cell. */
  let picking = false
  let cursor = 0
  /** The column the cursor keeps while it is on the wide row, for the way back up. */
  let col = 0
  let t = 0
  let viewT = 0
  let calm = 0
  let opening = 0
  let idle = 0
  let message = ''
  let messageT = 0
  let messageBad = false
  let heading = ''
  let rank = ''
  let lead = 'SCORE'
  let scoreText = ''
  let notOn: readonly [string, string] | null = null
  let outcome: SubmitOutcome | null = null
  let serial = 0
  let slow = false
  /** Why the score was kept to send later: no connection, or too many posts in a row by this login. */
  let keptFor: 'offline' | 'limit' = 'offline'
  let hot = ''
  let savedScope: LeaderScope = 'week'
  let savedLine = ''
  /** How many scores wait on this PC, when more than the one just kept: made as NO CONNECTION comes up. */
  let waiting = ''
  const arm: Record<Arm, boolean> = { confirm: false, cancel: false, pause: false, left: false, right: false, up: false, down: false }
  const was: Record<Arm, boolean> = { confirm: false, cancel: false, pause: false, left: false, right: false, up: false, down: false }
  const board = createBoardRows()
  // SKIP?, NO first: a second press of the button that asked backs out. Made with the game's sound.
  let ask: Menu | null = null
  let game: GameCtx | null = null

  const text = (g: GameCtx, on: boolean) => (g.input as Partial<ShellInput>).setTextMode?.(on)
  // A function, not `view !== ''` inline: after a branch on view, TypeScript thinks it cannot have changed.
  const isOpen = (): boolean => view !== ''

  function setView(next: EntryView): void {
    view = next
    viewT = 0
    idle = 0
    for (const a of ARMS) arm[a] = false
    if (next === 'skip') ask?.reset(0)
    if (game) text(game, next === 'entry' || next === 'skip')
  }

  function say1(msg: string, bad: boolean): void {
    message = msg
    messageBad = bad
    messageT = MESSAGE_TICKS
  }

  function begin(g: GameCtx, r: RunResult, opts: NameEntryOpts | undefined): void {
    game = g
    run = r
    result = ''
    outcome = null
    slow = false
    hot = ''
    serial++
    t = 0
    calm = CALM
    opening = Math.max(0, Math.floor(opts?.delay ?? 0))
    message = ''
    messageT = 0
    refused = false
    edited = false
    picking = false
    lead = opts?.lead ?? 'SCORE'
    scoreText = score7(r.score)
    g.leaderboard.refresh(15_000)
    ask ??= createMenu({
      audio: g.audio,
      wrap: false,
      items: [
        { label: 'NO', onSelect: () => toEntry() },
        { label: 'YES', onSelect: () => finish('skipped') },
      ],
      onCancel: () => toEntry(),
    })
  }

  /** The heading and the rank line follow the board: it may arrive while the name is typed. */
  function readBoard(g: GameCtx): void {
    if (!run) return
    const at = g.leaderboard.rankFor(run.score)
    rank = rankLine(at.week, at.all)
    heading = rank ? 'NEW HIGH SCORE!' : 'SAVE YOUR SCORE'
  }

  function toEntry(): void {
    setView('entry')
  }

  function finish(end: EntryEnd): void {
    result = end
    if (game) text(game, false)
    view = ''
    if (end === 'skipped') game?.audio.sfx('menuBack')
  }

  /** The name has changed: whatever was said about the old one no longer holds. */
  function changed(): void {
    prefilled = false
    refused = false
    edited = true
    // Only keys typed get here during the calm (presses wait it out), and typing is meant: the
    // name from last time is gone, so Enter right after a quickly typed name counts.
    calm = 0
  }

  function refuse(): void {
    selected = true
    prefilled = false
    refused = true
    say1(REFUSED, true)
  }

  function moveTo(i: number): void {
    if (i === cursor) return
    cursor = i
    if (i < CHARS) col = i % COLS
    else if (col < WIDE[i - CHARS].from || col > WIDE[i - CHARS].to) col = (WIDE[i - CHARS].from + WIDE[i - CHARS].to) >> 1
    game?.audio.sfx('menuMove')
  }

  function step(dx: number, dy: number): void {
    const row = cursor < CHARS ? Math.floor(cursor / COLS) : GRID_ROWS.length
    if (dx) {
      if (row < GRID_ROWS.length) moveTo(row * COLS + ((cursor % COLS) + dx + COLS) % COLS)
      else moveTo(CHARS + ((cursor - CHARS + dx + WIDE.length) % WIDE.length))
      return
    }
    const next = (row + dy + GRID_ROWS.length + 1) % (GRID_ROWS.length + 1)
    if (next < GRID_ROWS.length) {
      const c = col
      moveTo(next * COLS + c)
      col = c
    } else {
      const c = col
      moveTo(CHARS + Math.max(0, WIDE.findIndex((w) => c >= w.from && c <= w.to)))
      col = c
    }
  }

  function type(ch: string): void {
    const g = game!
    if (selected) {
      name = ''
      selected = false
      changed()
    }
    if (ch === ' ' && (!name || name.endsWith(' '))) return void g.audio.sfx('locked')
    if (name.length >= NAME_MAX) {
      say1(`${NAME_MAX} LETTERS AT MOST.`, true)
      return void g.audio.sfx('locked')
    }
    name += ch
    changed()
    if (messageBad) messageT = 0
    g.audio.sfx('menuSelect')
    // Full: OK is the only thing left to press.
    if (name.length === NAME_MAX) {
      const c = col
      moveTo(OK_CELL)
      col = c
    }
  }

  function erase(): void {
    if (!name) return
    if (selected) {
      // Somebody else's name (or a refused one) cleared: a new name starts at A, not on an OK with nothing to save.
      name = ''
      selected = false
      if (cursor === OK_CELL) {
        cursor = 0
        col = 0
      }
    } else {
      name = name.slice(0, -1)
    }
    changed()
    if (messageBad) messageT = 0
    game!.audio.sfx('menuBack')
  }

  function submit(): void {
    const g = game!
    const clean = cleanName(name)
    if (!clean) {
      say1('TYPE YOUR NAME FIRST.', true)
      return void g.audio.sfx('locked')
    }
    if (!nameOk(clean)) {
      name = clean
      refuse()
      return void g.audio.sfx('locked')
    }
    name = clean
    selected = false
    g.audio.sfx('menuSelect')
    setView('saving')
    const mine = ++serial
    const done = (o: SubmitOutcome) => {
      if (mine === serial) outcome = o
    }
    g.leaderboard.submit({ ...run!, name: clean }).then(done, () => done({ entry: null, week: null, all: null, queued: true }))
  }

  /** Left alone too long: a name typed here (and allowed) is saved; otherwise the score is let go. */
  function timeUp(): boolean {
    const clean = cleanName(name)
    if (view === 'entry' && edited && !refused && clean && nameOk(clean)) {
      submit()
      return true
    }
    finish('skipped')
    return false
  }

  function press(i: number): void {
    if (i < CHARS) type(cellLabel(i))
    else if (i === SPACE_CELL) type(' ')
    else if (i === DEL_CELL) {
      if (name) erase()
      else game!.audio.sfx('locked')
    } else submit()
  }

  function tapped(g: GameCtx): { x: number; y: number } | null {
    return (g.input as Partial<ShellInput>).tap ?? null
  }

  /** The entry view's tick. */
  function edit(g: GameCtx, input: InputFrame, held: Record<Arm, boolean>): void {
    // Keys first: Enter and Escape also arrive as confirm and cancel, which must not act twice.
    const typed = (g.input as Partial<ShellInput>).typed ?? ''
    let keyed = false
    for (const ch of typed) {
      if (ch === '\b') {
        picking = false
        erase()
      } else if (ch === '\n') {
        keyed = true
        // After the arrows, Enter presses what the cursor is on, as A does: the grid is not just for show.
        if (calm <= 0) {
          if (picking && cursor !== OK_CELL) press(cursor)
          else submit()
        }
      } else if (ch === '\x1b') {
        keyed = true
        if (calm <= 0) setView('skip')
      } else {
        picking = false
        const c = nameChar(ch)
        if (c) type(c)
        else g.audio.sfx('locked')
      }
      if (view !== 'entry') return
    }
    const r = input.repeat
    const before = cursor
    if (held.left && r.left) step(-1, 0)
    else if (held.right && r.right) step(1, 0)
    else if (held.up && r.up) step(0, -1)
    else if (held.down && r.down) step(0, 1)
    if (cursor !== before && input.device === 'keyboard') picking = true
    if (keyed) return
    const p = input.pressed
    if (calm > 0) return
    const tap = tapped(g)
    if (tap) {
      for (let i = 0; i < CELLS; i++) {
        const c = CELL_BOX[i]
        const y = ENTRY_TOP + c.y
        if (tap.x >= c.x - 1 && tap.x < c.x + c.w + 1 && tap.y >= y - 1 && tap.y < y + c.h + 2) {
          cursor = i
          if (i < CHARS) col = i % COLS
          press(i)
          return
        }
      }
    }
    if (held.pause && p.pause && !g.autoPause) {
      // Menu (and Enter, handled above): to OK, and from OK it saves.
      if (cursor === OK_CELL) submit()
      else moveTo(OK_CELL)
    } else if (held.confirm && p.confirm) press(cursor)
    else if (held.cancel && p.cancel) {
      if (name) erase()
      else setView('skip')
    } else if (held.cancel && r.cancel && name) erase()
  }

  const entry: NameEntry = {
    get active() {
      return isOpen()
    },
    get shown() {
      return view !== '' && view !== 'opening'
    },
    get view() {
      return view
    },
    get result() {
      return result
    },
    get name() {
      return name
    },
    get selected() {
      return selected
    },
    get prefilled() {
      return prefilled
    },
    get cell() {
      return cellLabel(cursor)
    },
    get message() {
      return refused ? REFUSED : messageT > 0 ? message : ''
    },
    get heading() {
      if (view === 'saved') return 'SAVED!'
      if (view === 'queued') return slow ? 'STILL SENDING...' : keptFor === 'limit' ? 'NOT JUST YET.' : 'NO CONNECTION.'
      return view === 'notice' ? 'NICE RUN!' : heading
    },
    get rank() {
      return view === 'saved' ? savedLine : rank
    },
    get calm() {
      return view === 'opening' || (view === 'entry' && calm > 0)
    },
    get idle() {
      return idle
    },

    open(g, r, opts) {
      begin(g, r, opts)
      readBoard(g)
      const last = cleanName(g.leaderboard.lastName)
      const known = !!last && last === g.leaderboard.lastName && nameOk(last)
      name = known ? last : ''
      selected = known
      prefilled = known
      cursor = known ? OK_CELL : 0
      col = known ? (WIDE[2].from + WIDE[2].to) >> 1 : 0
      setView(opening > 0 ? 'opening' : 'entry')
    },

    notice(g, r, opts) {
      begin(g, r, { ...opts, delay: 0 })
      notOn = notOnBoard(g.leaderboard)
      name = ''
      selected = false
      prefilled = false
      setView('notice')
    },

    update(g, input) {
      game = g
      if (!view) return false
      if (view === 'opening') {
        // Nothing yet: the press that ended the screen before, and the next one, fall on nothing.
        if (--opening <= 0) setView('entry')
        return true
      }
      t++
      viewT++
      if (messageT > 0) messageT--
      // What may act this tick: a button seen up since this view came up, and still pressed now.
      for (const a of ARMS) {
        was[a] = arm[a]
        if (!input.held[a]) arm[a] = true
      }
      const p = input.pressed
      if (calm > 0) {
        calm--
        // Counted from the last press: a player still mashing through the screen before gets nowhere.
        if (p.confirm || p.cancel || p.pause) calm = CALM
      }
      if (view === 'entry' || view === 'skip') {
        idle = anyInput(g, input) ? 0 : idle + 1
        if (idle >= ENTRY_IDLE) return timeUp()
      }
      if (view === 'entry') {
        if (t % 30 === 0) readBoard(g)
        edit(g, input, was)
        return isOpen()
      }
      if (view === 'skip') {
        const tap = tapped(g)
        if (tap && Math.abs(tap.x - CX) < 70) {
          const row = Math.floor((tap.y - (ENTRY_TOP + 148)) / 26)
          if (row === 0) toEntry()
          else if (row === 1) finish('skipped')
          return isOpen()
        }
        // Esc again on the question backs out of it, as cancel does.
        ask?.update(input)
        return isOpen()
      }
      if (view === 'saving') {
        if (outcome && viewT >= SAVING_MIN) {
          const o = outcome
          outcome = null
          if (o.refused === 'name') {
            refuse()
            g.audio.sfx('locked')
            setView('entry')
          } else if (o.entry) {
            hot = o.entry.id
            savedScope = o.week ? 'week' : o.all ? 'all' : 'week'
            savedLine = rankLine(o.week, o.all) || 'YOUR SCORE IS IN.'
            g.audio.sfx('powerup')
            setView('saved')
          } else {
            const q = g.leaderboard.queued
            waiting = q > 1 ? `${q} SCORES ARE WAITING ON THIS COMPUTER.` : ''
            keptFor = o.reason === 'limit' ? 'limit' : 'offline'
            setView('queued')
          }
        } else if (!outcome && viewT >= SAVING_MAX) {
          // Still no answer: leave it to finish in the background (or to be queued if it fails).
          slow = true
          serial++
          waiting = ''
          setView('queued')
        }
        return true
      }
      // SAVED!, NO CONNECTION and the notice: a press, a tap or a few seconds.
      const limit = view === 'saved' ? SAVED_TICKS : SMALL_TICKS
      const pressed = viewT >= PRESS_AFTER && ((was.confirm && p.confirm) || (was.cancel && p.cancel) || (was.pause && p.pause && !g.autoPause) || !!tapped(g))
      if (pressed || viewT >= limit) {
        if (pressed) g.audio.sfx('menuSelect')
        finish(view === 'saved' ? 'saved' : view === 'queued' ? 'queued' : 'told')
      }
      return isOpen()
    },

    draw(g, c) {
      if (!view || view === 'opening' || !run) return
      const device = g.input.device
      if (view === 'saved') return drawSaved(g, c)
      if (view === 'queued' || view === 'notice') return drawSmall(c, device)
      const top = ENTRY_TOP
      panel(c, X, top, W, ENTRY_H, 'dialog')
      const blink = heading === 'NEW HIGH SCORE!' && (t >> 3) & 1
      say(c, heading, CX, top + HEAD_Y, 3, blink ? PAL.white : PAL.yellow[2], 'center', PAL.outline)
      // Left alone: the last seconds counted down in the corner, arcade style.
      const left = ENTRY_IDLE - idle
      if (left <= COUNTDOWN) say(c, SECONDS[Math.ceil(left / 60)] ?? '', X + W - 14, top + HEAD_Y + 4, 2, PAL.orange[2], 'right', PAL.outline)
      drawScore(c, top + SCORE_Y)
      if (rank) say(c, rank, CX, top + RANK_Y, 1, PAL.blue[3])
      c.fillStyle = PAL.brandBlue
      c.fillRect(X + 16, top + RULE_Y, W - 32, 1)

      if (view === 'skip') {
        say(c, 'SKIP?', CX, top + 96, 2, PAL.white, 'center', PAL.outline)
        say(c, 'THIS SCORE WILL NOT BE SAVED.', CX, top + 122, 1, PAL.orange[2])
        ask?.draw(c, CX - 34, top + 148, ASK_LOOK)
        say(c, '{confirm} CHOOSE    {cancel} BACK', CX, top + ENTRY_H - 22, 1, PAL.blue[3])
        return
      }
      drawField(c, top)
      if (view === 'saving') {
        const dots = (viewT >> 4) & 3
        say(c, dots === 0 ? 'SAVING' : dots === 1 ? 'SAVING.' : dots === 2 ? 'SAVING..' : 'SAVING...', CX - 50, top + GRID_Y + 36, 2, PAL.white, 'left', PAL.outline)
        return
      }
      if (refused) say(c, REFUSED, CX, top + MSG_Y, 1, PAL.orange[2])
      else if (messageT > 0) say(c, message, CX, top + MSG_Y, 1, messageBad ? PAL.orange[2] : PAL.blue[3])
      else if (selected && prefilled && name) say(c, NOT_YOU[device], CX, top + MSG_Y, 1, PAL.blue[3])
      drawGrid(c, top, calm > 0)
      const prompt = device === 'keyboard' && picking && cursor !== OK_CELL ? PROMPT_PICK : name ? PROMPT[device] : PROMPT_EMPTY[device]
      say(c, prompt, CX, top + ENTRY_H - 22, 1, PAL.blue[3])
    },

    close(g) {
      if (view) text(g, false)
      view = ''
      serial++
    },
  }

  function drawScore(c: G, y: number): void {
    const lw = measureText(lead, 2)
    const sw = measureText(scoreText, 2)
    const gap = 12
    const left = CX - ((lw + gap + sw) >> 1)
    say(c, lead, left, y, 2, PAL.white, 'left', PAL.outline)
    say(c, scoreText, left + lw + gap, y, 2, PAL.yellow[2], 'left', PAL.outline)
  }

  function drawField(c: G, top: number): void {
    const y = top + FIELD_Y
    stepRect(c, FIELD_X - 10, y - 7, NAME_MAX * SLOT + 20, 30, 2, PAL.black)
    if (selected && name) stepRect(c, FIELD_X - 2, y - 3, name.length * SLOT + 4, 22, 1, PAL.blue[1])
    const caret = view === 'entry' && name.length < NAME_MAX && !selected && (t >> 4) & 1 ? name.length : -1
    for (let i = 0; i < NAME_MAX; i++) {
      const sx = FIELD_X + i * SLOT
      // Lines under the empty places only: under a typed space one would read as an underscore.
      if (i < name.length) say(c, name[i], sx + (SLOT >> 1), y, 2, PAL.white, 'center', PAL.outline)
      else {
        c.fillStyle = i === caret ? PAL.yellow[2] : PAL.blue[1]
        c.fillRect(sx + 2, y + 17, SLOT - 4, 2)
      }
    }
  }

  /** `quiet`: the opening calm, when a press does nothing yet; the cursor and OK say so by being dim. */
  function drawGrid(c: G, top: number, quiet: boolean): void {
    for (let i = 0; i < CELLS; i++) {
      const r = CELL_BOX[i]
      const y = top + r.y
      const on = i === cursor
      if (on) {
        stepRect(c, r.x - 1, y - 1, r.w + 2, r.h + 2, 2, quiet ? PAL.grey[3] : PAL.yellow[2])
        stepRect(c, r.x + 1, y + 1, r.w - 2, r.h - 2, 1, quiet ? PAL.grey[1] : PAL.blue[1])
      } else {
        stepRect(c, r.x, y, r.w, r.h, 2, i !== OK_CELL ? PAL.blue[0] : quiet ? PAL.grey[1] : PAL.green[1])
      }
      const label = on ? (quiet ? PAL.grey[4] : PAL.yellow[2]) : quiet && i === OK_CELL ? PAL.grey[3] : PAL.white
      say(c, CELL_LABEL[i], r.x + (r.w >> 1), y + 3, 2, label, 'center', PAL.outline)
    }
  }

  function drawSaved(g: GameCtx, c: G): void {
    const rows = board.rows(g.leaderboard, savedScope)
    // As tall as the board it shows: a new board with one row is a small card.
    const h = SAVED_TOP_ROWS + Math.max(1, rows.length) * ROW_PITCH + 32
    const top = (VIEW_H - h) >> 1
    panel(c, X - 20, top, W + 40, h, 'dialog')
    say(c, 'SAVED!', CX, top + 12, 3, (viewT >> 3) & 1 ? PAL.white : PAL.yellow[2], 'center', PAL.outline)
    say(c, savedLine, CX, top + 44, 2, PAL.white, 'center', PAL.outline)
    c.fillStyle = PAL.brandBlue
    c.fillRect(X - 4, top + 66, W + 8, 1)
    say(c, SCOPE_TOP[savedScope], CX, top + 74, 1, PAL.blue[3])
    drawRows(c, rows, rowsLeft(CX), top + SAVED_TOP_ROWS, viewT, hot)
    if (viewT >= PRESS_AFTER) say(c, '{confirm} OK', CX, top + h - 20, 1, PAL.blue[3])
  }

  function drawSmall(c: G, device: InputDevice): void {
    const top = (VIEW_H - SMALL_H) >> 1
    panel(c, X, top, W, SMALL_H, 'dialog')
    if (view === 'queued') {
      // The board answered but this login has posted a lot just now: no use saying it cannot be reached.
      const limit = !slow && keptFor === 'limit'
      say(c, slow ? 'STILL SENDING...' : limit ? 'NOT JUST YET.' : 'NO CONNECTION.', CX, top + 16, 3, PAL.orange[2], 'center', PAL.outline)
      say(c, slow ? 'THE BOARD IS SLOW TO ANSWER.' : limit ? 'LOTS OF SCORES WERE SENT FROM HERE AT ONCE.' : 'THE BOARD CANNOT BE REACHED.', CX, top + 58, 1, PAL.white)
      say(c, slow ? 'YOUR SCORE WILL GET THERE BY ITSELF.' : 'YOUR SCORE WILL BE SENT LATER.', CX, top + 76, 2, PAL.white, 'center', PAL.outline)
      if (waiting) say(c, waiting, CX, top + 102, 1, PAL.blue[3])
    } else {
      say(c, 'NICE RUN!', CX, top + 14, 3, PAL.yellow[2], 'center', PAL.outline)
      drawScore(c, top + 48)
      if (notOn) {
        say(c, notOn[0], CX, top + 78, 1, PAL.white)
        say(c, notOn[1], CX, top + 92, 1, PAL.blue[3])
      }
    }
    if (viewT >= PRESS_AFTER) say(c, device === 'touch' ? 'TAP TO GO ON' : '{confirm} OK', CX, top + SMALL_H - 22, 1, PAL.blue[3])
  }

  return entry
}
