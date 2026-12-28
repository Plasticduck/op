// The emailed site audit PDF. Mirrors src/lib/reports/siteAuditNewPdf.ts (on
// the shared renderer src/lib/reports/siteReviewPdf.ts), so the email and the PDF
// button in the app show the same thing.

import autoTable from 'npm:jspdf-autotable@5.0.8'

// deno-lint-ignore no-explicit-any
type Any = any

// A copy of both forms in src/features/opssuite/siteauditnew/form.ts (ids, labels,
// where answers are stored, and the scoring; see the notes there). Change both together.
export type Section = { id: string; title: string; failsAudit?: boolean; items: { id: string; label: string; key?: string }[] }
const SECTIONS_1: Section[] = [
  { id: 'site', title: 'SITE', items: [
    { id: 'lot_cleanliness', label: 'Lot Cleanliness' },
    { id: 'landscaping', label: 'Landscaping' },
    { id: 'dumpster_trash_cans', label: 'Dumpster and/or Trash Cans' },
    { id: 'lot_trash', label: 'Lot Trash' },
  ] },
  { id: 'msa', title: 'MSA', items: [
    { id: 'attended', label: 'Attended' },
    { id: 'smile_wave', label: 'Smile and Wave' },
    { id: 'greet', label: 'Greet' },
    { id: 'dress_code', label: 'Dress Code (vest included)' },
  ] },
  { id: 'prep', title: 'PREP', items: [
    { id: 'bam', label: 'B.A.M. (Big Arm Movements)' },
    { id: 'smile_wave', label: 'Smile and Wave' },
    { id: 'pass_off', label: 'Pass off to Loader' },
    { id: 'dress_code', label: 'Dress Code (vest & PPE included)' },
    { id: 'under_45_seconds', label: 'Under 45 Seconds' },
    { id: 'positioning', label: 'Positioning' },
  ] },
  { id: 'tunnel', title: 'TUNNEL EQUIPMENT & CLEANLINESS', items: [
    { id: 'cleanliness', label: 'Cleanliness' },
    { id: 'equipment_working', label: 'Equipment Working' },
  ] },
  { id: 'qc', title: 'QC', items: [
    { id: 'dress_code', label: 'Dress Code (vest & PPE included)' },
    { id: 'smile_wave', label: 'Smile and Wave' },
    { id: 'positioning', label: 'Positioning' },
  ] },
  { id: 'vacs', title: 'VACS', items: [
    { id: 'cleanliness', label: 'Cleanliness' },
    { id: 'suction', label: 'Suction' },
    { id: 'trash', label: 'Trash' },
    { id: 'vac_pads', label: 'Vac Pads' },
    { id: 'holsters', label: 'Holsters' },
    { id: 'hoses', label: 'Hoses' },
    { id: 'air_pressure', label: 'Air Pressure' },
  ] },
  { id: 'site_walk', title: 'SITE WALK', items: [
    { id: 'bathrooms', label: 'Bathrooms' },
    { id: 'office', label: 'Office' },
    { id: 'storage', label: 'Storage' },
    { id: 'vac_shed', label: 'Vac Shed' },
    { id: 'mechanical_room', label: 'Mechanical Room' },
  ] },
  { id: 'safety', title: 'SAFETY', failsAudit: true, items: [
    { id: 'fire_extinguishers', label: 'Fire Extinguishers' },
    { id: 'safety_supplies', label: 'Safety Supplies' },
    { id: 'first_aid_kits', label: '1st Aid Kits' },
    { id: 'hazmat_suits', label: 'Hazmat Suits' },
    { id: 'eye_wash_stations', label: 'Eye Wash Stations' },
  ] },
]
const bySection = (id: string) => SECTIONS_1.find((s) => s.id === id)!
const at = (section: string, id: string, label: string) => ({ id: `${section}_${id}`, label, key: `${section}.${id}` })
const SECTIONS_2: Section[] = [
  { id: 'prep_qc', title: 'PREP / QC', items: [
    at('prep', 'dress_code', 'Prep - Dress Code (Vest & PPE)'),
    at('prep', 'positioning', 'Prep - Positioning'),
    at('prep', 'bam', 'Prep - B.A.M. (Big Arm Movements)'),
    at('prep', 'pass_off', 'Prep - Pass Off to Loader'),
    at('prep', 'smile_wave', 'Prep - Smile and Wave'),
    at('prep', 'under_45_seconds', 'Prep - Under 45 Seconds'),
    at('qc', 'dress_code', 'QC - Dress Code (Vest & PPE)'),
    at('qc', 'positioning', 'QC - Positioning'),
    at('qc', 'smile_wave', 'QC - Smile and Wave'),
  ] },
  { id: 'msa', title: 'MSA', items: [
    { id: 'attended', label: 'Attended at Station' },
    { id: 'smile_wave', label: 'Smile and Wave' },
    { id: 'greet', label: 'Greet' },
    { id: 'dress_code', label: 'Dress Code (Vest Included)' },
  ] },
  { ...bySection('site'), items: [...bySection('site').items, { id: 'signage', label: 'Site Signage' }] },
  bySection('tunnel'),
  bySection('vacs'),
  bySection('site_walk'),
  { ...bySection('safety'), items: bySection('safety').items.map((it) => (it.id === 'first_aid_kits' ? { ...it, label: 'First Aid Kits' } : it)) },
]

export type Form = {
  version: number
  doc: string
  path: string
  sections: Section[]
  itemPoints: number | null // what one red item takes off; null: it loses the whole section
  sectionPoints: number
}
const FORM_1: Form = { version: 1, doc: 'Site Audit (old grading system)', path: '/app/site-audits', sections: SECTIONS_1, itemPoints: null, sectionPoints: 100 / SECTIONS_1.length }
const FORM_2: Form = { version: 2, doc: 'Site Audit', path: '/app/site-audits', sections: SECTIONS_2, itemPoints: 100 / 32, sectionPoints: 100 / 6 }
export const formFor = (version: unknown): Form => (version === 2 ? FORM_2 : FORM_1)
// The audit's name on its email, text and PDF. Form 2 says whether it's official (0315).
export const auditDoc = (form: Form, official: unknown): string => form.doc + (official === true ? ' (Official)' : official === false ? ' (Unofficial)' : '')
export const itemKey = (s: Section, it: Section['items'][number]) => it.key ?? `${s.id}.${it.id}`

export type Answer = { value: 'pass' | 'warn' | 'fail' | null; comments: string; photos: string[] }

export function normalizeAnswers(raw: unknown, form: Form): Record<string, Answer> {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, Any>) : {}
  const out: Record<string, Answer> = {}
  for (const s of form.sections) {
    for (const it of s.items) {
      const k = itemKey(s, it)
      const a = src[k] && typeof src[k] === 'object' ? src[k] : {}
      out[k] = {
        value: a.value === 'pass' || a.value === 'warn' || a.value === 'fail' ? a.value : null,
        comments: typeof a.comments === 'string' ? a.comments : '',
        photos: Array.isArray(a.photos) ? a.photos.filter((p: unknown): p is string => typeof p === 'string') : [],
      }
    }
  }
  return out
}

// Form 1: a red item fails its section. Form 2: one red item takes off itemPoints
// ('item'), two or more lose the section; Safety is worth no points on it.
export function sectionStatus(answers: Record<string, Answer>, form: Form) {
  return form.sections.map((s) => {
    const vals = s.items.map((it) => answers[itemKey(s, it)]?.value)
    const fails = vals.filter((v) => v === 'fail').length
    const status = fails >= (form.itemPoints == null || s.failsAudit ? 1 : 2) ? 'fail' : !vals.every(Boolean) ? 'open' : fails ? 'item' : 'pass'
    const worth = form.itemPoints != null && s.failsAudit ? 0 : form.sectionPoints
    return { section: s, status, fails, points: status === 'pass' ? worth : status === 'item' ? worth - (form.itemPoints ?? 0) : 0 }
  })
}

export const fmtPercent = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2)}%`

// Form 2: what took the points off, in a sentence or two (resultDetail in form.ts).
export function deductions(answers: Record<string, Answer>, form: Form): string {
  const results = sectionStatus(answers, form)
  const lost = results.filter((s) => s.status === 'fail' && !s.section.failsAudit).map((s) => s.section.title)
  const single = results.filter((s) => s.status === 'item').map((s) => s.section.title)
  if (!lost.length && !single.length) return 'Every operational section passed in full.'
  return [
    lost.length ? `${lost.length === 1 ? 'Section' : 'Sections'} lost: ${lost.join(', ')} (-${fmtPercent(form.sectionPoints)}${lost.length > 1 ? ' each' : ''}).` : '',
    single.length ? `One item failed in ${single.join(', ')} (-${form.itemPoints}%${single.length > 1 ? ' each' : ''}).` : '',
  ].filter(Boolean).join(' ')
}

export const fmtPoints = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1))

type Tone = 'ok' | 'warn' | 'danger' | 'muted'
const INK: Record<Tone, [number, number, number]> = { ok: [21, 128, 61], warn: [161, 98, 7], danger: [185, 28, 28], muted: [110, 116, 124] }
const FILL: Record<Tone, [number, number, number]> = { ok: [220, 252, 231], warn: [254, 249, 195], danger: [254, 226, 226], muted: [241, 243, 245] }

export function gradeTone(grade: string | null, safetyFailed: boolean): Tone {
  if (safetyFailed) return 'danger'
  if (grade === 'A' || grade === 'B') return 'ok'
  if (grade === 'C') return 'warn'
  return 'danger'
}

// A section's result on form 2 (sectionNote in form.ts).
function itemNote(r: ReturnType<typeof sectionStatus>[number], form: Form): { text: string; tone: Tone } {
  if (r.status === 'open') return { text: 'Not finished', tone: 'muted' }
  if (r.status === 'pass') return { text: 'Pass', tone: 'ok' }
  if (r.status === 'item') return { text: `1 failed  -${form.itemPoints}%`, tone: 'warn' }
  return { text: r.section.failsAudit ? 'Fail  fails the audit' : `${r.fails} failed  section lost, -${fmtPercent(form.sectionPoints)}`, tone: 'danger' }
}

function drawPhotoPlaceholder(doc: Any, x: number, y: number, w: number, h: number): void {
  doc.setDrawColor(210, 214, 220); doc.setFillColor(240, 242, 245); doc.rect(x, y, w, h, 'FD')
  doc.setFontSize(7); doc.setTextColor(140, 146, 154); doc.text('Photo', x + w / 2, y + h / 2, { align: 'center' })
}

export type RenderInput = {
  form: Form
  official?: boolean | null // form 2: goes in the title
  metaLine: string
  logo: { dataUrl: string; w: number; h: number } | null
  banner: { title: string; detail: string; tone: Tone }
  answers: Record<string, Answer>
  photoImages: Record<string, { url: string; dataUrl: string | null; fmt?: 'JPEG' | 'PNG' | 'WEBP'; w: number; h: number }>
  footer: string
  // The site's open MaintainX work orders saved when the audit was sent
  // (site_audits_v2.work_orders); null leaves the section off.
  workOrders?: Any | null
  // The follow-up (where the Regional Manager's acknowledgement stands, and their
  // answers to the red items once it's complete); null leaves it off.
  followUp?: { title: string; note: string; tone: Tone; message?: string; rows?: string[][] } | null
  // Date (and time) in Central, from the caller, which owns the time zone.
  fmtDate: (iso: string) => string
  fmtDateTime: (iso: string) => string
}

const WO_PRIORITY: Record<string, { label: string; tone: Tone }> = {
  HIGH: { label: 'High', tone: 'danger' },
  MEDIUM: { label: 'Medium', tone: 'warn' },
  LOW: { label: 'Low', tone: 'muted' },
  NONE: { label: '-', tone: 'muted' },
}
const WO_STATUS: Record<string, string> = { OPEN: 'Open', IN_PROGRESS: 'In progress', ON_HOLD: 'On hold' }

// A due date at exactly midnight UTC is a whole day (the app reads it the same way).
function dueDay(iso: string): Date {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})(?:T00:00:00(?:\.0+)?Z)?$/)
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59)) : new Date(iso)
}

export function renderAuditNew(doc: Any, input: RenderInput): void {
  doc.setFont('helvetica', 'normal')
  const marginX = 14, topMargin = 16
  const pageHeight = doc.internal.pageSize.getHeight()
  const pageWidth = doc.internal.pageSize.getWidth()
  const contentWidth = pageWidth - marginX * 2

  doc.setFontSize(18); doc.setFont('helvetica', 'bold'); doc.setTextColor(11, 15, 20)
  doc.text(auditDoc(input.form, input.official), marginX, topMargin)
  doc.setFontSize(10); doc.setFont('helvetica', 'normal'); doc.setTextColor(110, 116, 124)
  doc.text(input.metaLine, marginX, topMargin + 7)
  if (input.logo?.dataUrl) {
    const logoH = 18
    const logoW = input.logo.w > 0 && input.logo.h > 0 ? logoH * (input.logo.w / input.logo.h) : logoH
    try { doc.addImage(input.logo.dataUrl, 'PNG', pageWidth - marginX - logoW, 6, logoW, logoH) } catch { /* skip */ }
  }

  let y = topMargin + 14

  // The result box.
  {
    const { title, detail, tone } = input.banner
    doc.setFontSize(9.5); doc.setFont('helvetica', 'normal')
    const lines = doc.splitTextToSize(detail, contentWidth - 10) as string[]
    const h = 11 + lines.length * 4.6
    doc.setFillColor(...FILL[tone]); doc.setDrawColor(...INK[tone]); doc.setLineWidth(0.4)
    doc.roundedRect(marginX, y - 2, contentWidth, h, 2, 2, 'FD')
    doc.setFontSize(14); doc.setFont('helvetica', 'bold'); doc.setTextColor(...INK[tone])
    doc.text(title, marginX + 5, y + 5)
    doc.setFontSize(9.5); doc.setFont('helvetica', 'normal'); doc.setTextColor(40, 44, 52)
    doc.text(lines, marginX + 5, y + 10.5)
    y += h + 6
  }

  const ensureSpace = (needed: number) => { if (y + needed > pageHeight - 20) { doc.addPage(); y = topMargin } }
  const imgH = 28, gap = 3, topPad = 2, botPad = 2
  const layoutPhotos = (imgs: Any[]) => {
    const positions: Any[] = []
    let x = 0, row = 0
    for (const img of imgs) {
      const ratio = img.w && img.h ? img.w / img.h : 1
      const w = Math.max(12, Math.min(imgH * ratio, contentWidth))
      if (x > 0 && x + w > contentWidth) { x = 0; row += 1 }
      positions.push({ x, row, w, img })
      x += w + gap
    }
    return { positions, blockH: topPad + (row + 1) * imgH + row * gap + botPad }
  }
  const labelWidth = contentWidth * 0.42

  const { form } = input
  const results = sectionStatus(input.answers, form)
  results.forEach((r, si) => {
    const section = r.section
    const rows: string[][] = []
    const rowStatus: (string | null)[] = []
    const rowPhotos: Any[] = []
    for (const it of section.items) {
      const a = input.answers[itemKey(section, it)]
      const pf = a.value === 'pass' ? 'Pass' : a.value === 'warn' ? 'Needs attention' : a.value === 'fail' ? 'Fail' : '-'
      rows.push([it.label, pf, a.comments.trim() || '-'])
      rowStatus.push(a.value)
      const imgs = a.photos.map((p) => input.photoImages[p]).filter(Boolean)
      rowPhotos.push(imgs.length ? layoutPhotos(imgs) : null)
    }

    ensureSpace(14)
    doc.setFontSize(12); doc.setFont('helvetica', 'bold'); doc.setTextColor(11, 15, 20)
    doc.text(`${si + 1}. ${section.title}`, marginX, y)
    const pts = `${fmtPoints(r.points)} / ${fmtPoints(form.sectionPoints)} pts`
    const note = form.itemPoints != null ? itemNote(r, form) : r.status === 'pass' ? { text: `PASS  ${pts}`, tone: 'ok' as Tone }
      : r.status === 'fail' ? { text: `FAIL  ${pts}${section.failsAudit ? '  (fails the audit)' : ''}`, tone: 'danger' as Tone }
      : { text: `Not finished  ${pts}`, tone: 'muted' as Tone }
    doc.setFontSize(10); doc.setTextColor(...INK[note.tone])
    doc.text(note.text, pageWidth - marginX, y, { align: 'right' })
    y += 3

    // Cast: Deno types the npm default export as the module, though it's the function.
    ;(autoTable as Any)(doc, {
      startY: y + 2,
      head: [['Item', 'Pass/Fail', 'Comments']],
      body: rows,
      margin: { left: marginX, right: marginX },
      rowPageBreak: 'avoid',
      styles: { font: 'helvetica', fontSize: 9, cellPadding: 3 },
      headStyles: { fillColor: [11, 15, 20], textColor: [255, 255, 255] },
      alternateRowStyles: { fillColor: [247, 248, 250] },
      columnStyles: { 0: { cellWidth: labelWidth }, 1: { cellWidth: contentWidth * 0.18 }, 2: { cellWidth: contentWidth * 0.4 } },
      didParseCell: (data: Any) => {
        if (data.section !== 'body') return
        if (data.column.index === 1) {
          const v = rowStatus[data.row.index]
          const tone: Tone | null = v === 'pass' ? 'ok' : v === 'warn' ? 'warn' : v === 'fail' ? 'danger' : null
          if (tone) { data.cell.styles.textColor = INK[tone]; data.cell.styles.fontStyle = 'bold' }
        }
        const photosH = rowPhotos[data.row.index]?.blockH ?? 0
        if (photosH) data.cell.styles.cellPadding = { top: 3, right: 3, bottom: 3 + photosH, left: 3 }
      },
      didDrawCell: (data: Any) => {
        if (data.section !== 'body' || data.column.index !== 0) return
        const layout = rowPhotos[data.row.index]
        if (!layout) return
        const blockTop = data.cell.y + data.cell.height - layout.blockH + topPad
        for (const pos of layout.positions) {
          const xx = marginX + pos.x
          const yy = blockTop + pos.row * (imgH + gap)
          if (pos.img.dataUrl) {
            try { doc.addImage(pos.img.dataUrl, pos.img.fmt ?? 'JPEG', xx, yy, pos.w, imgH) } catch { drawPhotoPlaceholder(doc, xx, yy, pos.w, imgH) }
          } else { drawPhotoPlaceholder(doc, xx, yy, pos.w, imgH) }
          if (pos.img.url) doc.link(xx, yy, pos.w, imgH, { url: pos.img.url })
        }
      },
    })
    y = doc.lastAutoTable.finalY + 8
  })

  // ---- Follow-up: the Regional Manager's acknowledgement ----
  const fu = input.followUp
  if (fu) {
    ensureSpace(24)
    doc.setFontSize(12); doc.setFont('helvetica', 'bold'); doc.setTextColor(11, 15, 20)
    doc.text(fu.title, marginX, y)
    y += 5
    doc.setFontSize(9.5); doc.setFont('helvetica', 'bold'); doc.setTextColor(...INK[fu.tone])
    const noteLines = doc.splitTextToSize(fu.note, contentWidth) as string[]
    doc.text(noteLines, marginX, y)
    y += noteLines.length * 4.4
    if (fu.message) {
      doc.setFont('helvetica', 'normal'); doc.setTextColor(60, 64, 72)
      const lines = doc.splitTextToSize(fu.message, contentWidth) as string[]
      doc.text(lines, marginX, y + 1)
      y += lines.length * 4.4 + 4
    }
    if (fu.rows?.length) {
      ;(autoTable as Any)(doc, {
        startY: y,
        head: [['Red item', 'Auditor comments', 'Response']],
        body: fu.rows,
        margin: { left: marginX, right: marginX },
        rowPageBreak: 'avoid',
        styles: { font: 'helvetica', fontSize: 9, cellPadding: 3, valign: 'top' },
        headStyles: { fillColor: [11, 15, 20], textColor: [255, 255, 255] },
        alternateRowStyles: { fillColor: [247, 248, 250] },
        columnStyles: { 0: { cellWidth: 48 }, 1: { cellWidth: 52 }, 2: { cellWidth: contentWidth - 100 } },
      })
      y = doc.lastAutoTable.finalY + 8
    } else {
      y += 4
    }
  }

  // ---- Open work orders in MaintainX when the audit was sent ----
  const wo = input.workOrders
  if (wo) {
    ensureSpace(24)
    doc.setFontSize(12); doc.setFont('helvetica', 'bold'); doc.setTextColor(11, 15, 20)
    doc.text('Open work orders in MaintainX', marginX, y)
    const list: Any[] = Array.isArray(wo.workOrders) ? wo.workOrders : []
    const high = list.filter((w) => w.priority === 'HIGH').length
    const asOf = wo.fetchedAt ? `as of ${input.fmtDateTime(wo.fetchedAt)}` : ''
    const noteText = wo.error || !wo.matched ? asOf : `${list.length} open${high ? ` (${high} high)` : ''}, ${asOf}`
    doc.setFontSize(10); doc.setTextColor(...INK[high ? 'danger' : 'muted'])
    doc.text(noteText, pageWidth - marginX, y, { align: 'right' })
    y += 3
    const message = wo.error ? 'MaintainX could not be reached when this audit was sent.'
      : !wo.matched ? `${wo.site ?? 'This site'} isn't set up in MaintainX.`
      : !list.length ? 'No open work orders.'
      : null
    if (message) {
      doc.setFontSize(9.5); doc.setFont('helvetica', 'normal'); doc.setTextColor(60, 64, 72)
      doc.text(message, marginX, y + 5)
      y += 12
    } else {
      const now = Date.now()
      const body = list.map((w) => {
        const days = w.createdAt ? Math.max(0, Math.floor((now - new Date(w.createdAt).getTime()) / 86_400_000)) : null
        const opened = w.createdAt ? `${input.fmtDate(w.createdAt)}\n${days === 0 ? 'today' : `${days} day${days === 1 ? '' : 's'}`}` : '-'
        const due = w.dueDate ? dueDay(w.dueDate) : null
        const dueLine = due ? `\n${due.getTime() < now ? 'Overdue' : 'Due'} ${input.fmtDate(due.toISOString())}` : ''
        return [
          w.number != null ? `#${w.number}` : '-',
          (WO_PRIORITY[w.priority] ?? WO_PRIORITY.NONE).label,
          WO_STATUS[w.status] ?? String(w.status ?? '-'),
          `${w.title}${w.asset ? `\n${w.asset}` : ''}`,
          (w.assignees ?? []).join(', ') || 'Unassigned',
          opened + dueLine,
        ]
      })
      ;(autoTable as Any)(doc, {
        startY: y + 2,
        head: [['#', 'Priority', 'Status', 'Work order', 'Assigned to', 'Opened']],
        body,
        margin: { left: marginX, right: marginX },
        rowPageBreak: 'avoid',
        styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 2.5, valign: 'top' },
        headStyles: { fillColor: [11, 15, 20], textColor: [255, 255, 255] },
        alternateRowStyles: { fillColor: [247, 248, 250] },
        columnStyles: {
          0: { cellWidth: 15 },
          1: { cellWidth: 18 },
          2: { cellWidth: 21 },
          3: { cellWidth: contentWidth - 15 - 18 - 21 - 44 - 30 },
          4: { cellWidth: 44 },
          5: { cellWidth: 30 },
        },
        didParseCell: (data: Any) => {
          if (data.section !== 'body') return
          const w = list[data.row.index]
          if (data.column.index === 1) {
            data.cell.styles.textColor = INK[(WO_PRIORITY[w.priority] ?? WO_PRIORITY.NONE).tone]
            data.cell.styles.fontStyle = 'bold'
          }
          if (data.column.index === 5 && w.dueDate && dueDay(w.dueDate).getTime() < now) data.cell.styles.textColor = INK.danger
        },
      })
      y = doc.lastAutoTable.finalY + 8
    }
  }

  doc.setFontSize(8); doc.setFont('helvetica', 'normal'); doc.setTextColor(140, 146, 154)
  doc.text(input.footer, marginX, pageHeight - 8)
}
