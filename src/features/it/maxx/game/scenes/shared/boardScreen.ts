// The LEADERBOARD screen, from the title's menu: the company's top 10 THIS WEEK and ALL TIME.
// Left and right (or LB and RB, or a tap on a tab) switch boards; B, Esc or confirm go back.
// Away from the network it shows the boards last fetched and says so, with the scores waiting
// on this computer counted. It asks the board for fresh scores as it opens and on each switch.
import { VIEW_H, VIEW_W } from '../../contract'
import type { GameCtx, InputDevice, LeaderScope } from '../../contract'
import type { ShellInput } from '../../engine/input'
import { measureText } from '../../engine/text'
import { PAL, panel } from '../../engine/ui'
import { say } from '../title/kit'
import { SCOPE_NAME, createBoardRows, drawEmpty, drawRows, rowsLeft } from './board'
import type { Overlay } from './options'

export interface BoardScreen extends Overlay {
  readonly scope: LeaderScope
}

const W = 480
const H = 344
const X = (VIEW_W - W) >> 1
const Y = (VIEW_H - H) >> 1
const CX = VIEW_W >> 1
const TAB_Y = Y + 46
const TAB_DX = 92
const ROWS_Y = Y + 80

const SWITCH: Record<InputDevice, [string, string]> = {
  gamepad: ['{pad_lb}', '{pad_rb}'],
  keyboard: ['{key_LEFT}', '{key_RIGHT}'],
  touch: ['{touch_left}', '{touch_right}'],
}

export function createBoardScreen(): BoardScreen {
  let scope: LeaderScope = 'week'
  let open = false
  let t = 0
  let confirmArmed = false
  let cancelArmed = false
  let note = ''
  let noteOf = -1
  const rows = createBoardRows()

  function show(game: GameCtx, next: LeaderScope): void {
    if (next === scope) return
    scope = next
    game.audio.sfx('menuMove')
    game.leaderboard.refresh()
  }

  /** The line under the rows: offline, and scores waiting to be sent. Made when the board changes. */
  function noteFor(game: GameCtx): string {
    const lb = game.leaderboard
    if (noteOf === lb.version) return note
    noteOf = lb.version
    const waiting = lb.queued > 0 ? (lb.queued === 1 ? '1 SCORE IS WAITING TO BE SENT.' : `${lb.queued} SCORES ARE WAITING TO BE SENT.`) : ''
    const offline = lb.state === 'offline' && lb.entries('all').length > 0 ? 'OFFLINE. THESE ARE THE LAST SCORES SEEN.' : ''
    note = offline && waiting ? `${offline} ${waiting}` : offline || waiting
    return note
  }

  const screen: BoardScreen = {
    get scope() {
      return scope
    },
    open(game) {
      open = true
      t = 0
      scope = 'week'
      confirmArmed = cancelArmed = false
      noteOf = -1
      game.leaderboard.refresh()
    },
    update(game, input) {
      t++
      const wasConfirm = confirmArmed
      const wasCancel = cancelArmed
      if (!input.held.confirm) confirmArmed = true
      if (!input.held.cancel) cancelArmed = true
      const shell = game.input as Partial<ShellInput>
      const tap = shell.tap ?? null
      if (tap && Math.abs(tap.y - (TAB_Y + 7)) < 16) {
        if (Math.abs(tap.x - (CX - TAB_DX)) < 80) show(game, 'week')
        else if (Math.abs(tap.x - (CX + TAB_DX)) < 80) show(game, 'all')
      }
      const turn = input.held.up || input.held.down ? 0 : input.pressed.left ? -1 : input.pressed.right ? 1 : (shell.shoulder ?? 0)
      if (turn) show(game, turn < 0 ? 'week' : 'all')
      if ((input.pressed.cancel && wasCancel) || (input.pressed.confirm && wasConfirm)) {
        game.audio.sfx('menuBack')
        open = false
      }
      return open
    },
    draw(game, g) {
      const lb = game.leaderboard
      const device = game.input.device
      panel(g, X, Y, W, H, 'dialog')
      say(g, 'LEADERBOARD', CX, Y + 12, 3, PAL.yellow[2], 'center', PAL.outline)
      for (const s of ['week', 'all'] as const) {
        const x = s === 'week' ? CX - TAB_DX : CX + TAB_DX
        const on = s === scope
        say(g, SCOPE_NAME[s], x, TAB_Y, 2, on ? PAL.yellow[2] : PAL.grey[4], 'center', PAL.outline)
        if (on) {
          const w = measureText(SCOPE_NAME[s], 2)
          g.fillStyle = PAL.yellow[2]
          g.fillRect(x - (w >> 1), TAB_Y + 17, w, 2)
        }
      }
      const sw = SWITCH[device]
      say(g, sw[0], CX - TAB_DX * 2 - 4, TAB_Y, 2, PAL.white, 'center')
      say(g, sw[1], CX + TAB_DX * 2 + 4, TAB_Y, 2, PAL.white, 'center')
      g.fillStyle = PAL.brandBlue
      g.fillRect(X + 16, Y + 70, W - 32, 1)
      const list = rows.rows(lb, scope)
      if (list.length) drawRows(g, list, rowsLeft(CX), ROWS_Y, t)
      else drawEmpty(g, lb, scope, CX, ROWS_Y + 10)
      const line = noteFor(game)
      if (line) say(g, line, CX, Y + H - 40, 1, PAL.orange[2])
      say(g, '{left}{right} THIS WEEK / ALL TIME    {cancel} BACK', CX, Y + H - 22, 1, PAL.blue[3])
    },
  }
  return screen
}
