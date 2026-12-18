import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** The repo root (op/). */
export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
/** The game's folder. */
export const GAME = path.join(REPO, 'src', 'features', 'it', 'cart', 'game')
export const CHROME = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
].filter(Boolean)
