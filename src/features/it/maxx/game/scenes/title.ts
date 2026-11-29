// The title screen: the logo over a living Mighty Wash lot, PRESS START, then the menu
// CONTINUE (only with progress) / NEW GAME (asks before erasing progress) / LEADERBOARD (with a
// company board on the page) / HOW TO PLAY / OPTIONS, and SANDBOX on the dev page. Song 'title'.
//
// Left on PRESS START for a while, it plays a short attract loop over the lot, like an arcade
// cabinet: the company's TOP 10 THIS WEEK and ALL TIME (with a board), then the story; it comes
// back by itself or on a press. On a board page, which says PRESS START TO PLAY, confirm (Start,
// A, Enter) opens the menu at once; any other press, and any press on the story, goes back to
// PRESS START. PRESS START shows the company's best score (TOP SCORE, once the board is known),
// else this save's HI SCORE, at the foot on the right; when it would run into the line centred
// there (the sound note, the menu's keys) it moves up a line. Menus start on 'confirm' only:
// Start gives it too, and the shell's own pause press (leaving the tab) must not start the game.
//
// NEW GAME over a run someone walked away from (the session still has a score) offers that
// run to the board first (THE LAST RUN SCORED ...), then starts the new one. The name entry
// comes up a moment after the press that chose it (ENTRY_GAP).
//
// For checks: the scene object exposes `state` ('press' | 'menu' | 'ask' | 'options' |
// 'howto' | 'board' | 'offer' | 'attract' | 'leaving'), `page` (the attract page: 'week',
// 'all' or 'story'), `index` (the row under the cursor), `labels` (the menu's rows), `note`
// (the options screen's note), `carStage` (the car on the lot), `foot` (the score line at the
// foot), `entry` (the name entry) and `board` (the LEADERBOARD screen).
import { VIEW_H, VIEW_W } from '../contract'
import type { GameCtx, InputDevice, LeaderScope, Scene } from '../contract'
import { PAL, counter, createMenu, panel } from '../engine/ui'
import type { Menu, MenuDrawOpts, MenuItem } from '../engine/ui'
import { SCOPE_TOP, createBoardRows, drawEmpty, drawRows, rowsLeft, score7 } from './shared/board'
import { createBoardScreen } from './shared/boardScreen'
import type { BoardScreen } from './shared/boardScreen'
import { createHowTo } from './shared/howto'
import { measureText } from '../engine/text'
import { ENTRY_GAP, createNameEntry } from './shared/nameEntry'
import type { NameEntry } from './shared/nameEntry'
import { markOffered, runToOffer } from './shared/offer'
import { createOptions } from './shared/options'
import type { OptionsOverlay } from './shared/options'
import { FOR_SOUND, anyPress, dim, hasProgress, say } from './title/kit'
import { createLot } from './title/lot'
import { createLogo } from './title/logo'

type State = 'press' | 'menu' | 'ask' | 'options' | 'howto' | 'board' | 'offer' | 'attract' | 'leaving'
type Page = LeaderScope | 'story'

/** What checks read off the scene object. */
export interface TitleScene extends Scene {
  readonly state: State
  readonly index: number
  readonly labels: readonly string[]
  /** The note at the foot of the options ('refused', 'erased', 'locked', 'muted' or ''). */
  readonly note: string
  /** The dirt stage of the car on the lot, -1 for none. */
  readonly carStage: number
  /** The attract loop's page. */
  readonly page: Page
  /** The line at the foot of PRESS START and the menu: TOP SCORE ... or HI SCORE ..., '' for none. */
  readonly foot: string
  readonly entry: NameEntry
  readonly board: BoardScreen
}

const START_IS: Record<InputDevice, string> = {
  gamepad: '{pad_start} OR {pad_a} ON THE CONTROLLER',
  keyboard: '{key_ENTER} OR {key_SPACE} ON THE KEYBOARD',
  touch: 'TAP {touch_a} TO START',
}
const STORY = [
  'WEST TEXAS. HOT WIND, RED DIRT,',
  'AND A THOUSAND FILTHY CARS.',
  'MUD. BUGS. ROAD SALT.',
  'GRUMPY, EVERY ONE OF THEM.',
  'ONLY ONE BRUSH CAN WASH THEM ALL...',
]

const LOGO_Y = 10
/** Idle on PRESS START this long, and the attract loop starts. */
const ATTRACT_AFTER = 20 * 60
const ATTRACT_TICKS = 13 * 60
/** Each board's page in the attract loop. */
const BOARD_PAGE_TICKS = 8 * 60
const BOARD_X = 96
const BOARD_W = VIEW_W - 2 * BOARD_X
const BOARD_Y = 14
const BOARD_H = 270
const LINE_EVERY = 80
const MENU_W = 236
const MENU_TOP = 146
const MENU_LOOK: MenuDrawOpts = { scale: 2, rowHeight: 12, align: 'center', color: PAL.white, selectedColor: PAL.yellow[2], shadow: PAL.outline }
const ASK_LOOK: MenuDrawOpts = { scale: 2, rowHeight: 13, color: PAL.white, selectedColor: PAL.yellow[2], shadow: PAL.outline }
/** The menu's keys, centred at the foot. */
export const MENU_FOOT = '{confirm} CHOOSE    {cancel} BACK'
/** The foot's line, and the one above it for a score line that would run into the centred one. */
const FOOT_Y = VIEW_H - 14
const FOOT_UP_Y = VIEW_H - 26
/** The score line keeps at least this far right of the centred line's end. */
const FOOT_GAP = 6

/**
 * Where the score line at the foot (right-aligned at the right edge) goes: on the foot's line,
 * or a line up when it would come within FOOT_GAP of `centred` (the sound note or the menu's
 * keys, centred on that line). A long TOP SCORE name ran into them.
 */
export function footY(foot: string, centred: string): number {
  if (!foot || !centred) return FOOT_Y
  const footLeft = VIEW_W - 12 - measureText(foot, 1)
  const centredRight = (VIEW_W >> 1) + Math.ceil(measureText(centred, 1) / 2)
  return footLeft < centredRight + FOOT_GAP ? FOOT_UP_Y : FOOT_Y
}

export function createTitleScene(): TitleScene {
  const lot = createLot()
  const logo = createLogo()
  // Made as an Overlay; it also reports the note at its foot, for checks.
  const options = createOptions() as OptionsOverlay
  const howto = createHowTo()
  const boardScreen = createBoardScreen()
  const entry = createNameEntry()
  const rows = createBoardRows()
  let state: State = 'press'
  let stateT = 0
  let idle = 0
  let menu: Menu | null = null
  let ask: Menu | null = null
  let labels: string[] = []
  let hiText = ''
  let topText = ''
  let topOf = -1
  let pages: Page[] = ['story']
  let pageI = 0
  let pageT = 0
  /** What NEW GAME does once the last run has been offered to the board. */
  let afterOffer: (() => void) | null = null

  function setState(next: State): void {
    state = next
    stateT = 0
  }

  /**
   * `fresh`: a new run (three lives, no score). CONTINUE keeps a run that still has lives: the map's
   * cancel (B, which is also spray on a controller) brings a player here in the middle of one.
   */
  function leave(game: GameCtx, scene: 'map' | 'sandbox', fresh: boolean): void {
    setState('leaving')
    if (fresh) game.resetSession()
    game.go(scene, {}, 'fade')
  }

  /**
   * NEW GAME, after YES when it erases progress. A run left with a score (someone walked away
   * from it) is offered to the board first, so nobody's score is lost to the next player.
   */
  function startNew(game: GameCtx, erase: boolean): void {
    const go = () => {
      if (erase) game.save.reset()
      leave(game, 'map', true)
    }
    const run = runToOffer(game)
    if (!run) return go()
    markOffered(game)
    if (game.leaderboard.qualifies(run.score)) entry.open(game, run, { lead: 'THE LAST RUN SCORED', delay: ENTRY_GAP })
    else entry.notice(game, run, { lead: 'THE LAST RUN SCORED' })
    afterOffer = go
    setState('offer')
  }

  /** The best score on the company board, when it is known, for the foot of PRESS START. */
  function readTop(game: GameCtx): void {
    const lb = game.leaderboard
    if (lb.version === topOf) return
    topOf = lb.version
    const best = lb.available ? lb.entries('all')[0] : undefined
    topText = best ? `TOP SCORE ${score7(best.score)} ${best.name}` : ''
  }

  /** The attract loop: the boards (when there is one), then the story. */
  function startAttract(game: GameCtx): void {
    pages = game.leaderboard.available ? ['week', 'all', 'story'] : ['story']
    pageI = 0
    pageT = 0
    if (pages[0] !== 'story') game.leaderboard.refresh()
    setState('attract')
  }

  function drawBoardPage(game: GameCtx, g: CanvasRenderingContext2D, scope: LeaderScope): void {
    const cx = VIEW_W >> 1
    const lb = game.leaderboard
    panel(g, BOARD_X, BOARD_Y, BOARD_W, BOARD_H, 'dialog')
    say(g, SCOPE_TOP[scope], cx, BOARD_Y + 12, 3, PAL.yellow[2], 'center', PAL.outline)
    g.fillStyle = PAL.brandBlue
    g.fillRect(BOARD_X + 16, BOARD_Y + 44, BOARD_W - 32, 1)
    const list = rows.rows(lb, scope)
    if (list.length) drawRows(g, list, rowsLeft(cx), BOARD_Y + 54, pageT)
    else drawEmpty(g, lb, scope, cx, BOARD_Y + 64)
    if (pageT % 50 < 32) say(g, 'PRESS START TO PLAY', cx, BOARD_Y + BOARD_H - 20, 1, PAL.white)
  }

  /** The rows depend on the save (CONTINUE), the board (LEADERBOARD) and the page (SANDBOX): rebuilt whenever the menu comes up. */
  function buildMenu(game: GameCtx, at?: string): void {
    const items: MenuItem[] = []
    if (hasProgress(game.save.data)) items.push({ label: 'CONTINUE', onSelect: () => leave(game, 'map', !(game.session.lives > 0)) })
    items.push({
      label: 'NEW GAME',
      onSelect: () => {
        if (!hasProgress(game.save.data)) return startNew(game, false)
        setState('ask')
        ask!.reset(0)
      },
    })
    if (game.leaderboard.available) items.push({ label: 'LEADERBOARD', onSelect: () => openOverlay(game, 'board') })
    items.push({ label: 'HOW TO PLAY', onSelect: () => openOverlay(game, 'howto') })
    items.push({ label: 'OPTIONS', onSelect: () => openOverlay(game, 'options') })
    if (game.debug) items.push({ label: 'SANDBOX', onSelect: () => leave(game, 'sandbox', true) })
    labels = items.map((i) => i.label)
    menu!.items = items
    menu!.reset(Math.max(0, at ? labels.indexOf(at) : 0))
    const hi = game.save.data.hiScore
    hiText = hi > 0 ? 'HI SCORE ' + counter(hi, 7) : ''
  }

  function openOverlay(game: GameCtx, which: 'options' | 'howto' | 'board'): void {
    setState(which)
    ;(which === 'options' ? options : which === 'howto' ? howto : boardScreen).open(game)
  }

  function openMenu(game: GameCtx, at?: string): void {
    logo.land()
    buildMenu(game, at)
    setState('menu')
  }

  const scene: TitleScene = {
    get state() {
      return state
    },
    get index() {
      return state === 'ask' ? ask?.index ?? 0 : menu?.index ?? 0
    },
    get labels() {
      return labels
    },
    get note() {
      return options.note
    },
    get carStage() {
      return lot.carStage
    },
    get page() {
      return state === 'attract' ? pages[pageI] : 'story'
    },
    get foot() {
      return topText || hiText
    },
    entry,
    board: boardScreen,
    enter(game) {
      game.audio.music('title')
      game.audio.preload(['map'])
      menu = createMenu({ audio: game.audio, items: [], onCancel: () => setState('press') })
      ask = createMenu({
        audio: game.audio,
        wrap: false,
        items: [
          { label: 'NO', onSelect: () => openMenu(game, 'NEW GAME') },
          { label: 'YES', onSelect: () => startNew(game, true) },
        ],
        onCancel: () => openMenu(game, 'NEW GAME'),
      })
      buildMenu(game)
      logo.drop()
      setState('press')
      topOf = -1
      // A score kept on this PC while the board could not be reached goes on every visit here.
      game.leaderboard.refresh(game.leaderboard.queued > 0 ? 0 : undefined)
      readTop(game)
    },
    update(game, input) {
      stateT++
      lot.update()
      logo.update()
      readTop(game)
      if (state === 'leaving') return

      if (state === 'options' || state === 'howto' || state === 'board') {
        const ov = state === 'options' ? options : state === 'howto' ? howto : boardScreen
        if (!ov.update(game, input)) openMenu(game, state === 'options' ? 'OPTIONS' : state === 'howto' ? 'HOW TO PLAY' : 'LEADERBOARD')
        return
      }
      if (state === 'offer') {
        if (!entry.update(game, input)) {
          const next = afterOffer
          afterOffer = null
          next?.()
        }
        return
      }
      if (state === 'menu') {
        // Another tab of the game may have saved progress, or erased it, since the menu came up.
        if (hasProgress(game.save.data) !== (labels[0] === 'CONTINUE')) buildMenu(game, labels[menu!.index])
        menu!.update(input)
        return
      }
      if (state === 'ask') {
        ask!.update(input)
        return
      }
      if (state === 'attract') {
        pageT++
        if (input.pressed.confirm && pages[pageI] !== 'story') {
          // The board says PRESS START TO PLAY: Start does. The idle clock starts over, or backing
          // out of the menu would start the attract loop again on the next tick.
          game.audio.sfx('menuSelect')
          idle = 0
          openMenu(game)
          return
        }
        const pressed = anyPress(input)
        if (!pressed && pageT < (pages[pageI] === 'story' ? ATTRACT_TICKS : BOARD_PAGE_TICKS)) return
        if (!pressed && pageI + 1 < pages.length) {
          pageI++
          pageT = 0
          if (pages[pageI] !== 'story') game.leaderboard.refresh()
          return
        }
        logo.drop()
        idle = 0
        setState('press')
        return
      }
      // PRESS START.
      if (input.pressed.confirm) {
        game.audio.sfx('menuSelect')
        idle = 0
        openMenu(game)
        return
      }
      if (anyPress(input)) {
        // Any other button: the logo stops falling, and the clock to the attract loop starts over.
        logo.land()
        idle = 0
      } else if (++idle >= ATTRACT_AFTER && logo.landed) {
        startAttract(game)
      }
    },
    render(game, g) {
      lot.draw(g, game.sprites)

      const cx = VIEW_W >> 1
      const lift = state === 'attract' ? Math.min(160, stateT * 8) : 0
      logo.draw(g, game.sprites, cx, LOGO_Y, lift)
      const device = game.input.device

      if (state === 'attract' && pages[pageI] !== 'story') {
        drawBoardPage(game, g, pages[pageI] as LeaderScope)
      } else if (state === 'attract') {
        const shown = Math.min(STORY.length, 1 + Math.floor(pageT / LINE_EVERY))
        panel(g, 70, 28, VIEW_W - 140, 156, 'dark')
        for (let i = 0; i < shown; i++) say(g, STORY[i], cx, 46 + i * 20, 2, i === STORY.length - 1 ? PAL.yellow[2] : PAL.white, 'center', PAL.outline)
        if (pageT >= STORY.length * LINE_EVERY + 30) say(g, 'MIGHTY MAXX!', cx, 146, 3, PAL.red[4], 'center', PAL.navy, PAL.navy)
      } else if (state === 'press') {
        if (logo.landed) {
          if (stateT % 50 < 32) say(g, 'PRESS START', cx, 150, 2, PAL.yellow[2], 'center', PAL.navy, PAL.navy)
          say(g, START_IS[device], cx, 174, 1, PAL.white, 'center', undefined, PAL.navy)
        }
      } else if (state === 'menu' || state === 'ask' || state === 'leaving') {
        const rows = menu!.items.length
        const h = 36 + (rows - 1) * 24 + 16
        if (state === 'ask') {
          panel(g, cx - 160, MENU_TOP, 320, 118, 'dialog')
          say(g, 'START A NEW GAME?', cx, MENU_TOP + 16, 2, PAL.white, 'center', PAL.outline)
          say(g, 'YOUR SAVED PROGRESS WILL BE ERASED.', cx, MENU_TOP + 40, 1, PAL.orange[2])
          ask!.draw(g, cx - 34, MENU_TOP + 60, ASK_LOOK)
        } else {
          panel(g, cx - (MENU_W >> 1), MENU_TOP, MENU_W, h, 'dialog')
          menu!.draw(g, cx + 8, MENU_TOP + 18, MENU_LOOK)
        }
      }

      if (state === 'options' || state === 'howto' || state === 'board') {
        dim(g)
        ;(state === 'options' ? options : state === 'howto' ? howto : boardScreen).draw(game, g)
        return
      }
      if (state === 'offer') {
        if (entry.shown) {
          dim(g)
          entry.draw(game, g)
        }
        return
      }

      // The foot of the screen: the best score (the company's, or this save's), and how to get sound going.
      const foot = topText || hiText
      const centred = game.audio.locked ? FOR_SOUND[device] : state === 'menu' ? MENU_FOOT : ''
      if (foot && state !== 'attract') say(g, foot, VIEW_W - 12, footY(foot, centred), 1, PAL.navy, 'right')
      if (game.audio.locked) say(g, FOR_SOUND[device], cx, FOOT_Y, 1, PAL.white, 'center', undefined, PAL.navy)
      else if (state === 'menu') say(g, MENU_FOOT, cx, FOOT_Y, 1, PAL.navy)
    },
    exit(game) {
      entry.close(game)
    },
  }
  return scene
}
