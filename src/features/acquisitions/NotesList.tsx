import { Info } from 'lucide-react'

export function NotesList({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="rounded-md border border-border bg-content px-4 py-3">
      <h4 className="flex items-center gap-2 text-sm font-semibold text-ink"><Info className="size-4 text-ink-muted" /> {title}</h4>
      <ul className="mt-2 list-disc space-y-1.5 pl-6 text-sm text-ink marker:text-ink-subtle">{items.map((t, i) => <li key={i}>{t}</li>)}</ul>
    </div>
  )
}
