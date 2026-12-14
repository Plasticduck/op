// The monthly utility report shares the invoice mailbox: an email with its subject goes to
// Finance > Utility Accruals (utility_reports, migration 0285) instead of Invoice Approval.

// deno-lint-ignore no-explicit-any
type Any = any

// Kevan, 2026-12-14: the subject is always this. It reads like QuickBooks' standard subject
// for an emailed report, so any other report QuickBooks sends to this inbox matches too.
const SUBJECT = 'report from mightywash operations, llc'

export function isUtilityReport(subject: unknown): boolean {
  const s = String(subject ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
  return s.replace(/^((fw|fwd|re): ?)+/, '').startsWith(SUBJECT)
}

export type Attachment = { name?: string; contentType?: string; contentBytes: string }
const KINDS: Record<string, string> = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  csv: 'text/csv',
}

// The report files on the email, leaving out logos and signatures.
export function reportFiles(attachments: Attachment[]): { name: string; type: string; base64: string }[] {
  const out: { name: string; type: string; base64: string }[] = []
  for (const a of attachments) {
    const name = String(a.name ?? '').trim() || 'report'
    const ext = name.toLowerCase().match(/\.([a-z]+)$/)?.[1] ?? ''
    const kind = KINDS[ext] ? ext : Object.keys(KINDS).find((k) => KINDS[k] === String(a.contentType ?? '').split(';')[0].trim().toLowerCase())
    if (!kind) continue
    const full = KINDS[ext] ? name : `${name}.${kind}`
    // Two files with one name are both kept, numbered the same way on every read.
    const same = out.filter((f) => f.name === full || f.name.endsWith(`) ${full}`)).length
    out.push({ name: same ? `(${same + 1}) ${full}` : full, type: KINDS[kind], base64: a.contentBytes })
  }
  return out
}

export type Email = { messageId: string; subject: string; receivedAt: string | null; from: { name: string; email: string } }

// Keeps each file and lists it on the page. Throws if anything wasn't saved, so the email
// stays unread and is tried again; files already saved are skipped the next time.
export async function fileUtilityReport(svc: Any, accountId: string, email: Email, attachments: Attachment[]): Promise<string[]> {
  const base = {
    account_id: accountId,
    ...(email.receivedAt ? { received_at: email.receivedAt } : {}),
    sender_name: email.from.name,
    sender_email: email.from.email,
    subject: email.subject,
    message_id: email.messageId,
  }
  const had = await svc.from('utility_reports').select('file_name').eq('account_id', accountId).eq('message_id', email.messageId)
  if (had.error) throw new Error(had.error.message)
  const done = new Set((had.data as { file_name: string }[]).map((r) => r.file_name))
  const files = reportFiles(attachments)

  if (!files.length) {
    // Still listed, so a report that came without its file is noticed.
    if (!done.size) {
      const { error } = await svc.from('utility_reports').insert(base)
      if (error) throw new Error(error.message)
    }
    return []
  }

  const saved: string[] = []
  for (const f of files) {
    if (done.has(f.name)) continue
    done.add(f.name)
    const bytes = Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0))
    const path = `${accountId}/${crypto.randomUUID()}/${f.name.replace(/[^A-Za-z0-9._-]+/g, '_').slice(-120)}`
    const up = await svc.storage.from('utility-reports').upload(path, bytes, { contentType: f.type })
    if (up.error) throw new Error(up.error.message)
    const { error } = await svc.from('utility_reports').insert({ ...base, file_name: f.name, file_path: path, content_type: f.type, file_size: bytes.length })
    if (error) {
      await svc.storage.from('utility-reports').remove([path])
      throw new Error(error.message)
    }
    saved.push(f.name)
  }
  return saved
}
