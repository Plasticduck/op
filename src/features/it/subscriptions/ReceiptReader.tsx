import { useRef, useState } from 'react'
import { FileText, Loader2, Sparkles, Upload, X } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { fnErrorMessage } from '@/lib/fnError'
import { cn } from '@/lib/utils'
import { subscriptions, type Extracted } from '@/lib/queries/subscriptions'
import { AttachError, prepareFile } from '@/features/ask/attachFiles'
import { areaCls } from './styles'

const toBase64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const r = new FileReader()
  r.onload = () => resolve(String(r.result).replace(/^data:[^;]+;base64,/, ''))
  r.onerror = () => reject(r.error)
  r.readAsDataURL(blob)
})

// Reads a receipt, invoice or renewal notice and hands back what it says, with the file to
// attach once the subscription is saved. Nothing is saved here.
export function ReceiptReader({ onClose, onRead }: { onClose: () => void; onRead: (x: Extracted, file: File | null) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [drag, setDrag] = useState(false)

  const read = async () => {
    setError(null)
    setBusy(true)
    try {
      const body: { text?: string; file?: string; media_type?: string } = {}
      if (file) {
        const prepared = await prepareFile(file)
        if (prepared.kind === 'pdf' || prepared.kind === 'image') {
          if (prepared.blob.size > 10 * 1024 * 1024) throw new AttachError('That file is over 10 MB.')
          body.file = await toBase64(prepared.blob)
          body.media_type = prepared.type
        } else {
          body.text = (await prepared.blob.text()).slice(0, 60_000)
        }
      }
      if (text.trim()) body.text = [body.text, text.trim()].filter(Boolean).join('\n\n').slice(0, 60_000)
      const { data, error: e } = await subscriptions.extract(body)
      if (e || !data?.fields) throw new Error(await fnErrorMessage(e, data as { message?: string } | null, "Couldn't read it."))
      onRead(data.fields, file)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read it.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open onClose={onClose} size="lg" title="Add from a receipt"
      description="Drop in an invoice, receipt, order confirmation or renewal notice, or paste the email. The form fills in for you to check.">
      <div className="flex flex-col gap-4" data-testid="subs-receipt">
        <div
          onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files?.[0]; if (f) setFile(f) }}
          className={cn('flex flex-col items-center gap-2 rounded-lg border-2 border-dashed px-4 py-6 text-center text-sm', drag ? 'border-accent bg-accent-soft' : 'border-border')}>
          {file ? (
            <span className="inline-flex items-center gap-2 text-ink">
              <FileText className="size-4 text-ink-muted" /> {file.name}
              <button type="button" aria-label="Remove file" onClick={() => setFile(null)} className="rounded p-0.5 text-ink-muted hover:bg-content hover:text-ink"><X className="size-4" /></button>
            </span>
          ) : (
            <>
              <Upload className="size-5 text-ink-muted" />
              <span className="text-ink-muted">Drop a PDF or photo here, or</span>
              <Button size="sm" variant="secondary" onClick={() => input.current?.click()}>Choose a file</Button>
            </>
          )}
          <input ref={input} type="file" accept="application/pdf,image/*,.heic,.heif,.txt,.eml,.docx" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) setFile(f); e.target.value = '' }} />
        </div>
        <textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} className={areaCls}
          placeholder="Or paste the email here: the whole thing, including the amount and dates." />
        <p className="text-xs text-ink-subtle">The file and text are read by Claude to fill in the form, then the file is attached to the subscription when you save. Nothing else is kept.</p>
        {error && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button disabled={busy || (!file && !text.trim())} onClick={() => void read()} data-testid="subs-receipt-read">
            {busy ? <><Loader2 className="size-4 animate-spin" /> Reading…</> : <><Sparkles className="size-4" /> Read it</>}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
