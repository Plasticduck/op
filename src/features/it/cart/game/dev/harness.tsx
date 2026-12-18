// Mighty Kart's dev page: http://localhost:<port>/dev/cart.html (scripts/cart/serve.mjs).
// No sign-in. With ?view=1 it shows a bare track (see viewer.ts), with ?view=props every prop
// (propsheet.ts); otherwise the whole game.
import { startViewer } from './viewer'

const q = new URLSearchParams(location.search)
const root = document.getElementById('root')!
root.style.cssText = 'position:fixed;inset:0;background:#10131a'
document.body.style.margin = '0'

if (q.get('view') === '1') {
  void startViewer(root, q)
} else if (q.get('view') === 'props') {
  // Every prop on a table, for looking them over: see propsheet.ts.
  void import('./propsheet').then((m) => m.startPropSheet(root, q))
} else {
  void import('./game').then((m) => m.startGame(root, q))
}
