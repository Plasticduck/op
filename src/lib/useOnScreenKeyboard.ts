import { useEffect, useState } from 'react'

// Input types that open a picker or nothing at all rather than the keyboard.
const NO_KEYBOARD = new Set([
  'button', 'checkbox', 'color', 'date', 'datetime-local', 'file', 'hidden', 'image',
  'month', 'radio', 'range', 'reset', 'submit', 'time', 'week',
])

function opensKeyboard(el: Element | null): el is HTMLElement {
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled
  if (el instanceof HTMLInputElement) return !el.readOnly && !el.disabled && !NO_KEYBOARD.has(el.type)
  return el instanceof HTMLElement && el.isContentEditable
}

// A phone keyboard covers more than this; browser toolbars sliding away move the
// viewport by less.
const KEYBOARD_MIN_PX = 150
// The keyboard takes about a third of a second to slide up. A tapped field counts
// as having it until then, so bars give way as it rises rather than after.
const TAP_GRACE_MS = 1000

// True while the phone's on-screen keyboard is up over a focused text field.
// Browsers don't report the keyboard, so this reads it from the visual viewport
// shrinking. On iOS the page isn't resized for the keyboard: it slides up instead,
// carrying fixed bars with it. A field that merely has focus isn't enough, since
// a field focused on page load gets no keyboard on iOS.
export function useOnScreenKeyboard(): boolean {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const vv = window.visualViewport
    let tapTarget: EventTarget | null = null
    let tapAt = 0
    let frame = 0
    let timer = 0

    const keyboardShowing = () =>
      !!vv && document.documentElement.clientHeight - vv.height * vv.scale > KEYBOARD_MIN_PX

    const evaluate = () => {
      const el = document.activeElement
      if (!opensKeyboard(el)) return setOpen(false)
      const tapped = performance.now() - tapAt < TAP_GRACE_MS && tapTarget instanceof Element &&
        (el.contains(tapTarget) || tapTarget.closest('label')?.control === el)
      setOpen(tapped || keyboardShowing())
    }
    // Moving between fields fires focusout before focusin, so look a frame later
    // or the bars would flash back for an instant.
    const check = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(evaluate)
    }
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return
      tapTarget = e.target
      tapAt = performance.now()
      // Look again once the grace is up, in case no keyboard came (a hardware one).
      clearTimeout(timer)
      timer = window.setTimeout(check, TAP_GRACE_MS)
    }

    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('focusin', check)
    document.addEventListener('focusout', check)
    vv?.addEventListener('resize', check)
    check()
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('focusin', check)
      document.removeEventListener('focusout', check)
      vv?.removeEventListener('resize', check)
    }
  }, [])
  return open
}
