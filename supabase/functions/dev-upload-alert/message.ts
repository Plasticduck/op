// The words of a Development upload alert: the text, and the email's subject and body.
// Kept apart from the sending so it can be tested on its own (message_test.ts).

export type NewFile = { id: string; name: string; size: number; folderId: string | null; folder: string }
export type Alert = { subject: string; text: string; html: string }

// Texts stay within two segments. No link in them: carriers filtered texts from this
// sender that had one (Twilio 30007); the email carries the links.
const TEXT_MAX = 300

export function composeAlert(files: NewFile[], uploader: string, when: Date, app: string): Alert {
  const n = files.length
  const folders = groupByFolder(files)
  const who = uploader || 'Someone'
  let text: string
  let subject: string
  if (n === 1) {
    const f = files[0]
    text = `New file in Operator: "${f.name}" was added to ${f.folder} by ${who}.`
    subject = `New file in Development: ${f.name}`
  } else if (folders.length === 1) {
    text = fit(`${n} new files in Operator, added to ${folders[0].folder} by ${who}: `, files.map((f) => f.name))
    subject = `${n} new files in Development`
  } else {
    text = fit(`${n} new files in Operator, added by ${who} to `, folders.map((g) => `${g.folder} (${g.files.length})`))
    subject = `${n} new files in Development`
  }

  const link = (f: NewFile) => `${app}/app/development?${f.folderId ? `folder=${f.folderId}&` : ''}file=${f.id}`
  const rows = files
    .map(
      (f) => `<tr>
        <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;"><a href="${esc(link(f))}" style="color:#2563eb;font-weight:600;text-decoration:none;">${esc(f.name)}</a></td>
        <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;color:#374151;">${esc(f.folder)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;color:#6b7280;white-space:nowrap;">${esc(fileSize(f.size))}</td>
      </tr>`,
    )
    .join('')
  const lead =
    n === 1
      ? `<b>${esc(files[0].name)}</b> was added to <b>${esc(files[0].folder)}</b>.`
      : folders.length === 1
        ? `${n} files were added to <b>${esc(folders[0].folder)}</b>.`
        : `${n} files were added to ${folders.length} folders.`
  const html = `
  <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#111;max-width:600px;margin:0 auto;padding:24px;">
    <h2 style="margin:0 0 12px;font-size:20px;">${n === 1 ? 'New file in Development' : `${n} new files in Development`}</h2>
    <p style="margin:0 0 4px;font-size:15px;">${lead}</p>
    <p style="margin:0 0 16px;font-size:14px;color:#6b7280;">Uploaded by ${esc(who)}, ${esc(central(when))}.</p>
    <table style="border-collapse:collapse;width:100%;font-size:14px;">
      <tr style="text-align:left;color:#6b7280;font-size:12px;text-transform:uppercase;letter-spacing:.04em;">
        <th style="padding:6px 10px;border-bottom:1px solid #e5e7eb;">File</th>
        <th style="padding:6px 10px;border-bottom:1px solid #e5e7eb;">Folder</th>
        <th style="padding:6px 10px;border-bottom:1px solid #e5e7eb;">Size</th>
      </tr>
      ${rows}
    </table>
    <p style="margin:20px 0 0;"><a href="${esc(`${app}/app/development${folders.length === 1 && folders[0].folderId ? `?folder=${folders[0].folderId}` : ''}`)}" style="display:inline-block;background:#2563eb;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;font-weight:600;font-size:14px;">Open Development</a></p>
    <p style="margin:20px 0 0;font-size:12px;color:#9ca3af;">You get this because you're a member of the Development page in Operator.</p>
  </div>`
  return { subject, text, html }
}

function groupByFolder(files: NewFile[]): { folder: string; folderId: string | null; files: NewFile[] }[] {
  const out: { folder: string; folderId: string | null; files: NewFile[] }[] = []
  for (const f of files) {
    const g = out.find((x) => x.folderId === f.folderId)
    if (g) g.files.push(f)
    else out.push({ folder: f.folder, folderId: f.folderId, files: [f] })
  }
  return out
}

// "<start>a, b, c." and, when that's too long, "<start>a, b, and 9 more."
function fit(start: string, items: string[]): string {
  for (let k = items.length; k >= 1; k--) {
    const rest = items.length - k
    const s = `${start}${items.slice(0, k).join(', ')}${rest ? `, and ${rest} more` : ''}.`
    if (s.length <= TEXT_MAX) return s
  }
  return `${start.replace(/[:\s]+$/, '')}.`.slice(0, TEXT_MAX)
}

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB']
  let v = bytes / 1024
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`
}

export function central(d: Date): string {
  return d.toLocaleString('en-US', {
    timeZone: 'America/Chicago',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  })
}

export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
