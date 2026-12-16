import { useEffect, useRef } from 'react'

// For documents laid out at their printed width (Word pages, slides): zooms the content down
// when its widest `selector` piece is wider than the space it has. Returns the refs to put on
// the scrolling box and on the content.
export function useFitWidth(ready: boolean, selector: string) {
  const outer = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const o = outer.current
    const i = inner.current
    if (!ready || !o || !i) return
    const fit = () => {
      i.style.zoom = ''
      let widest = 0
      i.querySelectorAll<HTMLElement>(selector).forEach((s) => {
        widest = Math.max(widest, s.offsetWidth)
      })
      const room = o.clientWidth - 32
      if (widest > 0 && room > 0 && widest > room) i.style.zoom = String(room / widest)
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(o)
    return () => ro.disconnect()
  }, [ready, selector])
  return { outer, inner }
}
