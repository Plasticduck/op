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

// As Graph lists them. A OneDrive link and an attached email have no contentBytes.
export type Attachment = { '@odata.type'?: string; name?: string; contentType?: string; contentBytes?: string }
const KINDS: Record<string, string> = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  xlsm: 'application/vnd.ms-excel.sheet.macroenabled.12',
  xlsb: 'application/vnd.ms-excel.sheet.binary.macroenabled.12',
  csv: 'text/csv',
}

// The report files on the email, leaving out logos and signatures. Goes by the file type and
// not by Graph's isInline flag, which some mail apps set on a normal attachment.
export function reportFiles(attachments: Attachment[]): { name: string; type: string; base64: string }[] {
  const out: { name: string; type: string; base64: string }[] = []
  for (const a of attachments) {
    if (!a.contentBytes) continue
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

// What to tell the page when nothing on the email could be kept.
export function whyNoFile(attachments: Attachment[]): string {
  const name = (a: Attachment) => `"${String(a.name ?? '').trim() || 'unnamed'}"`
  const link = attachments.find((a) => /referenceAttachment/i.test(a['@odata.type'] ?? ''))
  if (link) return `${name(link)} was sent as a OneDrive link, not a copy, so there was no file to read. In Outlook, choose "Attach as copy" and send it again.`
  const mail = attachments.find((a) => /itemAttachment/i.test(a['@odata.type'] ?? ''))
  if (mail) return `The report was inside another email (${name(mail)}). Attach the Excel file itself and send it again.`
  if (!attachments.length) return 'The email had no file attached.'
  return `The email had ${attachments.slice(0, 3).map(name).join(', ')}, which isn't an Excel file that can be read. Attach the report as Excel and send it again.`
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
    if (![...done].some(Boolean)) {
      const { error } = await svc.from('utility_reports').upsert({ ...base, file_name: '', problem: whyNoFile(attachments) }, { onConflict: 'account_id,message_id,file_name' })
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
  // Read again and the file is there this time: the "no file" line no longer holds.
  if (done.has('')) await svc.from('utility_reports').delete().eq('account_id', accountId).eq('message_id', email.messageId).eq('file_name', '')
  return saved
}
