import { useEffect, useRef, useState } from 'react'
import { useLibrary } from './library'
import { Loading, type ViewProps } from './viewers'

// PowerPoint, drawn in the browser by @aiden0z/pptx-renderer (loaded only when a deck is
// opened), so people without PowerPoint can see the slides. The slides stack top to bottom
// and are drawn as they scroll into view. Charts keep their data but not always the deck's
// exact colors, and SmartArt isn't drawn; PowerPoint itself shows those.
export function PptxView({ path, onFail }: ViewProps) {
  const { api } = useLibrary()
  const scroller = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const fail = useRef(onFail)
  useEffect(() => {
    fail.current = onFail
  })
  const [slides, setSlides] = useState<number | null>(null)

  useEffect(() => {
    const box = stage.current
    const scroll = scroller.current
    if (!box || !scroll) return
    const ctrl = new AbortController()
    let viewer: { destroy(): void } | null = null
    void (async () => {
      try {
        const [blob, lib] = await Promise.all([api.blob(path), import('@aiden0z/pptx-renderer')])
        if (ctrl.signal.aborted) return
        if (!blob) return fail.current("Operator couldn't load this file.")
        const v = await lib.PptxViewer.open(blob, box, {
          // A deck from outside can't make the browser fetch anything, or unpack into gigabytes.
          externalMedia: 'block',
          zipLimits: lib.RECOMMENDED_ZIP_LIMITS,
          pdfjs: false,
          fitMode: 'contain',
          renderMode: 'list',
          listOptions: { windowed: true, showSlideLabels: false },
          scrollContainer: scroll,
          lazyMedia: true,
          lazySlides: true,
          signal: ctrl.signal,
        })
        if (ctrl.signal.aborted) return v.destroy()
        viewer = v
        setSlides(v.slideCount)
      } catch {
        if (!ctrl.signal.aborted) fail.current("This PowerPoint couldn't be read.")
      }
    })()
    return () => {
      ctrl.abort()
      viewer?.destroy()
      box.replaceChildren()
    }
  }, [path])

  return (
    <div ref={scroller} className="h-full overflow-y-auto">
      {slides === null && <Loading />}
      <div className="mx-auto w-full max-w-5xl px-3 py-4 sm:px-6">
        <div ref={stage} className="[&_.pptx-slide]:shadow-lg" />
        {slides !== null && (
          <p className="py-3 text-center text-xs text-ink-invert/60">
            {slides} {slides === 1 ? 'slide' : 'slides'}
          </p>
        )}
      </div>
    </div>
  )
}
