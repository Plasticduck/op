import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, FileText, Info, Loader2, TriangleAlert, ZoomIn } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import { Modal } from '@/components/ui/Modal'
import { cn } from '@/lib/utils'
import { accountingProcesses, type Process, type ProcessBlock, type ProcessImage } from '@/lib/queries/accountingProcesses'
import { AREAS, areaPath } from './areas'
import { ProcessTable } from './ProcessTable'
import { VendorApprovals } from './VendorApprovals'

// One accounting process: its steps, screenshots and tables, drawn from the blocks saved
// with it.

const src = (i: ProcessImage) => `data:${i.mime};base64,${i.data}`
const sectionId = (index: number) => `section-${index}`

// The only markup the text carries is **bold**.
function rich(text: string): ReactNode {
  return text.split(/\*\*(.+?)\*\*/).map((part, i) => (i % 2 ? <strong key={i} className="font-semibold">{part}</strong> : part))
}

export default function ProcessPage() {
  const { slug = '' } = useParams<{ slug: string }>()
  // Kept with the slug it was loaded for, so one process never shows under another's address.
  const [loaded, setLoaded] = useState<{ slug: string; process: Process | null; failed: boolean } | null>(null)
  const [zoomed, setZoomed] = useState<ProcessImage | null>(null)
  const closeZoom = useCallback(() => setZoomed(null), [])
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let stale = false
    accountingProcesses.get(slug).then(
      (process) => { if (!stale) setLoaded({ slug, process, failed: false }) },
      () => { if (!stale) setLoaded({ slug, process: null, failed: true }) },
    )
    return () => { stale = true }
  }, [slug, attempt])

  const ready = loaded?.slug === slug ? loaded : null
  const process = ready?.process ?? null
  const area = AREAS.find((a) => a.key === process?.area) ?? AREAS[0]
  const sections = (process?.body ?? []).flatMap((b, i) => (b.type === 'heading' ? [{ id: sectionId(i), text: b.text }] : []))

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Link to={areaPath(area.key)} className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-ink-muted hover:text-ink">
          <ArrowLeft className="size-4" /> {area.label}
        </Link>
        {process && <PageHeader title={process.title} subtitle={process.summary} />}
      </div>

      {!ready && <p className="flex items-center gap-2 text-sm text-ink-muted" role="status"><Loader2 className="size-4 animate-spin" /> Loading</p>}
      {ready && !process && (ready.failed
        ? <EmptyState icon={FileText} title="This process couldn't be loaded." action={<Button variant="secondary" onClick={() => { setLoaded(null); setAttempt((n) => n + 1) }}>Try again</Button>} />
        : <EmptyState icon={FileText} title="There is no process at this address." description="It may have been renamed. Go back to the list to find it." />)}

      {process && (
        <div className={cn(sections.length > 1 && 'grid gap-6 lg:grid-cols-[minmax(0,1fr)_15rem] lg:gap-10')}>
          {sections.length > 1 && (
            <nav aria-label="On this page" className="h-fit rounded-lg border border-border bg-card p-4 lg:sticky lg:top-4 lg:order-2">
              <p className="text-xs font-medium text-ink-muted">On this page</p>
              <ul className="mt-2 space-y-1">
                {sections.map((s) => (
                  <li key={s.id}>
                    <button type="button" onClick={() => document.getElementById(s.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                      className="py-0.5 text-left text-sm text-accent hover:underline">
                      {s.text}
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
          )}
          <article className="flex min-w-0 flex-col gap-4">
            {process.body.map((b, i) => <Block key={i} block={b} id={sectionId(i)} first={i === 0} images={process.images} onZoom={setZoomed} />)}
          </article>
        </div>
      )}

      <Modal open={zoomed !== null} onClose={closeZoom} title={zoomed?.alt} size="xl">
        {/* On a phone the picture keeps its own size and scrolls sideways, so its text can be read. */}
        {zoomed && (
          <div className="overflow-x-auto">
            <img src={src(zoomed)} alt={zoomed.alt} width={zoomed.width} height={zoomed.height} className="mx-auto h-auto max-w-none sm:max-w-full" />
          </div>
        )}
      </Modal>
    </div>
  )
}

function Block({ block, id, first, images, onZoom }: {
  block: ProcessBlock
  id: string
  first: boolean
  images: Map<string, ProcessImage>
  onZoom: (i: ProcessImage) => void
}) {
  switch (block.type) {
    case 'heading':
      return (
        <h2 id={id} className={cn('flex scroll-mt-4 flex-wrap items-center gap-x-3 gap-y-1 text-base font-semibold text-ink', !first && 'mt-4')}>
          {block.text}
          {block.badge && <Badge tone="accent">{block.badge}</Badge>}
        </h2>
      )
    case 'text':
      return <p className="max-w-3xl text-sm leading-6 text-ink">{rich(block.text)}</p>
    case 'list':
      return (
        <ul className="max-w-3xl list-disc space-y-2 pl-5 text-sm leading-6 text-ink marker:text-ink-subtle">
          {block.items.map((t, i) => <li key={i}>{rich(t)}</li>)}
        </ul>
      )
    case 'note': {
      const warn = block.tone === 'warn'
      const Icon = warn ? TriangleAlert : Info
      return (
        <p className={cn('flex max-w-3xl items-start gap-2.5 rounded-md px-3 py-2.5 text-sm leading-6 text-ink', warn ? 'bg-warn-soft' : 'bg-accent-soft')}>
          <Icon className={cn('mt-1 size-4 shrink-0', warn ? 'text-warn' : 'text-accent')} />
          <span>{rich(block.text)}</span>
        </p>
      )
    }
    case 'table':
      return <ProcessTable columns={block.columns} rows={block.rows} search={block.search} />
    case 'vendor-approvals':
      return <VendorApprovals />
    case 'steps':
      return (
        <ol className="space-y-4">
          {block.items.map((s, i) => {
            const image = s.image ? images.get(s.image) : undefined
            return (
              <li key={i} className="flex gap-3 text-sm leading-6 text-ink">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-border/60 text-xs font-semibold tabular-nums">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="max-w-3xl">{rich(s.text)}</p>
                  {s.points && (
                    <ul className="mt-1.5 max-w-3xl list-disc space-y-1 pl-5 marker:text-ink-subtle">
                      {s.points.map((t, j) => <li key={j}>{rich(t)}</li>)}
                    </ul>
                  )}
                  {image && (
                    <button type="button" onClick={() => onZoom(image)} aria-label={`Enlarge: ${image.alt}`}
                      className="group mt-3 block max-w-full overflow-hidden rounded-md border border-border bg-card text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                      <img src={src(image)} alt={image.alt} width={image.width} height={image.height} className="block h-auto max-h-96 w-auto max-w-full" />
                      {/* Under the picture: the corners often hold the button a step is about. */}
                      <span className="flex items-center gap-1.5 border-t border-border px-2.5 py-1.5 text-xs font-medium text-ink-muted group-hover:text-accent"><ZoomIn className="size-3.5" /> Enlarge</span>
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ol>
      )
  }
}
