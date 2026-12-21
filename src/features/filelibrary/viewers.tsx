import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { loadPdfjs } from '@/lib/pdfThumb'
import { decodeHeic, releaseHeic } from '@/features/maintenance/inventory/tunnel/photos/heic'
import { extOf } from './fileTypes'
import { useFitWidth } from './fitWidth'
import { useLibrary } from './library'

// The built-in viewers. Each one is handed a stored copy and shows it in the page, so nobody
// has to download a file to see it. Word, PowerPoint and spreadsheets are read in the
// browser; nothing is sent anywhere else. A viewer that can't read a file calls onFail and
// the page offers the download instead.
export type ViewProps = { path: string; name: string; mime: string | null; onFail: (why?: string) => void }

export function Loading({ label = 'Opening…' }: { label?: string }) {
  return (
    <div className="grid h-full min-h-48 place-items-center text-ink-invert/80">
      <span className="flex items-center gap-2 text-sm">
        <Loader2 className="size-4 animate-spin" /> {label}
      </span>
    </div>
  )
}

// The latest onFail without making it an effect dependency (the page passes a new one each render).
function useFail(onFail: ViewProps['onFail']) {
  const ref = useRef(onFail)
  useLayoutEffect(() => {
    ref.current = onFail
  })
  return ref
}

function useBlob(path: string, onFail: ViewProps['onFail']): Blob | null {
  const { api } = useLibrary()
  const fail = useFail(onFail)
  const [blob, setBlob] = useState<{ path: string; blob: Blob } | null>(null)
  useEffect(() => {
    let live = true
    void api.blob(path).then((b) => {
      if (!live) return
      if (b) setBlob({ path, blob: b })
      else fail.current("Operator couldn't load this file.")
    })
    return () => {
      live = false
    }
  }, [api, path, fail])
  return blob?.path === path ? blob.blob : null
}

function useLink(path: string, onFail: ViewProps['onFail']): string | null {
  const { api } = useLibrary()
  const fail = useFail(onFail)
  const [link, setLink] = useState<{ path: string; url: string } | null>(null)
  useEffect(() => {
    let live = true
    void api.link(path).then((url) => {
      if (!live) return
      if (url) setLink({ path, url })
      else fail.current("Operator couldn't load this file.")
    })
    return () => {
      live = false
    }
  }, [api, path, fail])
  return link?.path === path ? link.url : null
}

// ------------------------------------------------------------------ PDF
// A mouse-and-keyboard browser shows a PDF in its own viewer (search, zoom, print). Phones and
// the iPhone app only show a PDF's first page that way, so there each page is drawn here.
const OWN_PDF_VIEWER =
  typeof window !== 'undefined' &&
  !!window.matchMedia?.('(pointer: fine)').matches &&
  !/iPad|iPhone|iPod/.test(navigator.userAgent)

export function PdfView(props: ViewProps) {
  return OWN_PDF_VIEWER ? <PdfFrame {...props} /> : <PdfPages {...props} />
}

function PdfFrame({ path, name, onFail }: ViewProps) {
  const blob = useBlob(path, onFail)
  // A local copy, so the browser's viewer opens it whatever headers storage sends.
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!blob) return
    const u = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }))
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])
  if (!url) return <Loading />
  return <iframe title={name} src={url} className="h-full w-full bg-white" />
}

const MAX_PDF_PAGES = 60

function PdfPages({ path, onFail }: ViewProps) {
  const blob = useBlob(path, onFail)
  const fail = useFail(onFail)
  const box = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<{ shown: number; total: number } | null>(null)
  useEffect(() => {
    const el = box.current
    if (!blob || !el) return
    let live = true
    let destroy: (() => void) | null = null
    void (async () => {
      try {
        const pdfjs = await loadPdfjs()
        const doc = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise
        destroy = () => void doc.destroy()
        if (!live) return
        const width = Math.max(240, el.clientWidth - 16)
        const dpr = window.devicePixelRatio || 1
        const count = Math.min(doc.numPages, MAX_PDF_PAGES)
        el.replaceChildren()
        for (let n = 1; n <= count && live; n++) {
          const page = await doc.getPage(n)
          const base = page.getViewport({ scale: 1 })
          const viewport = page.getViewport({ scale: (width / base.width) * dpr })
          const canvas = document.createElement('canvas')
          canvas.width = Math.ceil(viewport.width)
          canvas.height = Math.ceil(viewport.height)
          canvas.style.width = `${width}px`
          canvas.className = 'mx-auto mb-3 block bg-white shadow'
          el.appendChild(canvas)
          const ctx = canvas.getContext('2d')
          if (ctx) await page.render({ canvasContext: ctx, viewport, background: 'white' }).promise
          setState({ shown: n, total: doc.numPages })
        }
      } catch {
        if (live) fail.current("This PDF couldn't be read.")
      }
    })()
    return () => {
      live = false
      destroy?.()
    }
  }, [blob, fail])
  return (
    <div className="h-full overflow-y-auto p-2">
      {!state && <Loading />}
      <div ref={box} />
      {state && state.total > state.shown && state.shown === MAX_PDF_PAGES && (
        <p className="pb-4 text-center text-sm text-ink-invert/80">
          Showing the first {MAX_PDF_PAGES} of {state.total} pages. Download it to see the rest.
        </p>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ pictures
export function ImageView(props: ViewProps & { heic?: boolean }) {
  return props.heic ? <HeicView {...props} /> : <PictureView {...props} />
}

function PictureView({ path, name, onFail }: ViewProps) {
  const url = useLink(path, onFail)
  const [full, setFull] = useState(false)
  if (!url) return <Loading />
  return (
    <div className={cn('h-full w-full overflow-auto', !full && 'grid place-items-center p-4')}>
      <img
        src={url}
        alt={name}
        onError={() => onFail("This picture couldn't be shown.")}
        onClick={() => setFull((f) => !f)}
        className={cn(full ? 'max-w-none cursor-zoom-out' : 'max-h-full max-w-full cursor-zoom-in object-contain')}
      />
    </div>
  )
}

// iPhone photos: Safari shows them itself; elsewhere they're read in a worker (heic.ts).
function HeicView({ path, name, onFail }: ViewProps) {
  const blob = useBlob(path, onFail)
  const fail = useFail(onFail)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!blob) return
    const ctrl = new AbortController()
    void decodeHeic(new File([blob], name, { type: 'image/heic' }), ctrl.signal)
      .then((bmp) => {
        const c = canvas.current
        if (!c) return
        c.width = bmp.width
        c.height = bmp.height
        c.getContext('2d')?.drawImage(bmp, 0, 0)
        bmp.close()
        setReady(true)
      })
      .catch(() => {
        if (!ctrl.signal.aborted) fail.current("This iPhone photo couldn't be read.")
      })
    return () => {
      ctrl.abort()
      releaseHeic()
    }
  }, [blob, name, fail])
  return (
    <div className="grid h-full w-full place-items-center p-4">
      {!ready && <Loading />}
      <canvas ref={canvas} className={cn('max-h-full max-w-full object-contain', !ready && 'hidden')} />
    </div>
  )
}

// ------------------------------------------------------------------ video and audio
export function MediaView({ path, onFail, audio }: ViewProps & { audio?: boolean }) {
  const url = useLink(path, onFail)
  if (!url) return <Loading />
  if (audio)
    return (
      <div className="grid h-full place-items-center p-6">
        <audio src={url} controls className="w-full max-w-xl" onError={() => onFail("This audio can't be played here.")} />
      </div>
    )
  return (
    <div className="grid h-full place-items-center p-2">
      <video src={url} controls playsInline className="max-h-full max-w-full" onError={() => onFail("This video can't be played here.")} />
    </div>
  )
}

// ------------------------------------------------------------------ text
const TEXT_LIMIT = 2_000_000

export function TextView({ path, name, onFail }: ViewProps) {
  const blob = useBlob(path, onFail)
  const [text, setText] = useState<{ body: string; cut: boolean } | null>(null)
  useEffect(() => {
    if (!blob) return
    let live = true
    void blob
      .slice(0, TEXT_LIMIT)
      .text()
      .then((t) => {
        let body = t
        if (/\.(geo)?json$/i.test(name) && blob.size <= TEXT_LIMIT) {
          try {
            body = JSON.stringify(JSON.parse(t), null, 2)
          } catch {
            /* show it as it is */
          }
        }
        if (live) setText({ body, cut: blob.size > TEXT_LIMIT })
      })
    return () => {
      live = false
    }
  }, [blob, name])
  if (!text) return <Loading />
  return (
    <div className="h-full overflow-auto bg-card">
      {text.cut && <p className="border-b border-border bg-warn-soft px-4 py-2 text-xs text-ink">Showing the first 2 MB. Download it to see all of it.</p>}
      <pre className="whitespace-pre-wrap break-words p-4 font-mono text-[13px] leading-relaxed text-ink">{text.body}</pre>
    </div>
  )
}

// ------------------------------------------------------------------ spreadsheets
const MAX_ROWS = 2000
const MAX_COLS = 150

type Sheet = { name: string; rows: string[][]; firstRow: number; firstCol: number; cols: string[]; totalRows: number; totalCols: number }

export function SheetView({ path, name, onFail }: ViewProps) {
  const blob = useBlob(path, onFail)
  const fail = useFail(onFail)
  const [sheets, setSheets] = useState<Sheet[] | null>(null)
  const [active, setActive] = useState(0)
  useEffect(() => {
    if (!blob) return
    let live = true
    void (async () => {
      try {
        const XLSX = await import('xlsx')
        const wb = XLSX.read(new Uint8Array(await blob.arrayBuffer()), { type: 'array', cellDates: true, ...(extOf(name) === 'tsv' ? { FS: '\t' } : {}) })
        const out: Sheet[] = []
        wb.SheetNames.forEach((sheetName, i) => {
          if (wb.Workbook?.Sheets?.[i]?.Hidden) return
          const ws = wb.Sheets[sheetName]
          const ref = ws?.['!ref']
          if (!ws || !ref) {
            out.push({ name: sheetName, rows: [], firstRow: 0, firstCol: 0, cols: [], totalRows: 0, totalCols: 0 })
            return
          }
          const r = XLSX.utils.decode_range(ref)
          const end = { r: Math.min(r.e.r, r.s.r + MAX_ROWS - 1), c: Math.min(r.e.c, r.s.c + MAX_COLS - 1) }
          const rows = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1, raw: false, defval: '', blankrows: true, range: { s: r.s, e: end } })
          const cols: string[] = []
          for (let c = r.s.c; c <= end.c; c++) cols.push(XLSX.utils.encode_col(c))
          out.push({ name: sheetName, rows, firstRow: r.s.r, firstCol: r.s.c, cols, totalRows: r.e.r - r.s.r + 1, totalCols: r.e.c - r.s.c + 1 })
        })
        if (live) setSheets(out)
      } catch {
        if (live) fail.current("This spreadsheet couldn't be read.")
      }
    })()
    return () => {
      live = false
    }
  }, [blob, name, fail])
  if (!sheets) return <Loading />
  const sheet = sheets[active] ?? sheets[0]
  return (
    <div className="flex h-full flex-col bg-card">
      <div className="min-h-0 flex-1 overflow-auto">
        {!sheet || sheet.rows.length === 0 ? (
          <p className="p-6 text-sm text-ink-muted">This sheet is empty.</p>
        ) : (
          <table className="border-separate border-spacing-0 text-[13px] text-ink">
            <thead>
              <tr>
                <th className="sticky left-0 top-0 z-20 min-w-10 border-b border-r border-border bg-content" />
                {sheet.cols.map((c) => (
                  <th key={c} className="sticky top-0 z-10 min-w-20 border-b border-r border-border bg-content px-2 py-1 text-center text-xs font-medium text-ink-muted">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sheet.rows.map((row, i) => (
                <tr key={i}>
                  <th className="sticky left-0 z-10 border-b border-r border-border bg-content px-2 py-1 text-right text-xs font-medium text-ink-muted">
                    {sheet.firstRow + i + 1}
                  </th>
                  {sheet.cols.map((c, j) => (
                    <td key={c} className="max-w-96 truncate whitespace-pre border-b border-r border-border px-2 py-1" title={row[j] || undefined}>
                      {row[j] ?? ''}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {sheet && (sheet.totalRows > MAX_ROWS || sheet.totalCols > MAX_COLS) && (
          <p className="p-3 text-xs text-ink-muted">
            Showing the first {Math.min(sheet.totalRows, MAX_ROWS).toLocaleString()} rows and {Math.min(sheet.totalCols, MAX_COLS)} columns of{' '}
            {sheet.totalRows.toLocaleString()} rows and {sheet.totalCols} columns. Open it in Excel to see all of it.
          </p>
        )}
      </div>
      {sheets.length > 1 && (
        <div className="flex shrink-0 gap-1 overflow-x-auto border-t border-border bg-content px-2 py-1">
          {sheets.map((s, i) => (
            <button
              key={s.name}
              type="button"
              onClick={() => setActive(i)}
              className={cn(
                'shrink-0 rounded px-3 py-1 text-xs font-medium',
                i === active ? 'bg-card text-green-600 shadow-sm' : 'text-ink-muted hover:bg-card hover:text-ink',
              )}
            >
              {s.name}
            </button>
          ))}
        </div>
      )}
      <span className="sr-only">{name}</span>
    </div>
  )
}

// ------------------------------------------------------------------ Word
// docx-preview lays the document out as pages in the browser. A page wider than the screen
// is zoomed down to fit.
export function DocxView({ path, onFail }: ViewProps) {
  const blob = useBlob(path, onFail)
  const fail = useFail(onFail)
  const styles = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)
  const { outer, inner: body } = useFitWidth(ready, 'section.docx')
  useEffect(() => {
    const el = body.current
    const st = styles.current
    if (!blob || !el || !st) return
    let live = true
    void (async () => {
      try {
        const { renderAsync } = await import('docx-preview')
        await renderAsync(blob, el, st, {
          className: 'docx',
          inWrapper: true,
          breakPages: true,
          ignoreLastRenderedPageBreak: true,
          renderHeaders: true,
          renderFooters: true,
          renderFootnotes: true,
          renderEndnotes: true,
          renderComments: false,
          renderChanges: false,
          useBase64URL: true,
        })
        if (live) setReady(true)
      } catch {
        if (live) fail.current("This Word document couldn't be read.")
      }
    })()
    return () => {
      live = false
      el.replaceChildren()
      st.replaceChildren()
    }
  }, [blob, fail, body])
  return (
    <div ref={outer} className="h-full overflow-auto">
      {!ready && <Loading />}
      <div ref={styles} />
      <div ref={body} className="[&_.docx-wrapper]:!bg-transparent [&_.docx-wrapper]:!p-4 [&_section.docx]:!shadow-lg" />
    </div>
  )
}
