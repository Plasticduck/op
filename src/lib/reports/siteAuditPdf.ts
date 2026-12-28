import { format } from 'date-fns'
import type { SiteAuditItem, SiteAuditSchema, SiteAuditSection } from '@/features/opssuite/siteAuditSchema'
import { reconstructAuditAnswers, type StoredAudit } from '@/features/opssuite/siteAuditColumns'
import type { SiteReviewSchema } from '@/features/opssuite/siteReviewSchema'
import type { SiteReviewPdfInput } from './siteReviewPdf'
import { buildSiteReviewPdf } from './siteReviewPdf'
import type { PdfLogo } from '@/lib/pdfLogo'
import { siteAuditPhotos } from '@/lib/queries/opsSuite'

export { openPdfInNewTab, downloadBlob } from './siteReviewPdf'

type AuditRow = StoredAudit & {
  submitted_by_name: string | null
  created_at: string | null
  edited_by_name?: string | null
  edited_at?: string | null
  location?: { name: string } | null
}

export type AuditAttachment = { id: string; label: string | null; file_type: string | null; data_uri: string | null }

type PhotoImg = { url: string; dataUrl?: string; w?: number; h?: number }

// Decode an image source (storage blob URL or a base64 data URI) into a
// downscaled JPEG thumbnail with pixel size. Returns null on failure (e.g. HEIC),
// so one unreadable photo never fails the whole export.
async function imageToThumb(src: string): Promise<PhotoImg | null> {
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const im = new Image()
      im.onload = () => resolve(im)
      im.onerror = reject
      im.src = src
    })
    const maxDim = 1200
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1))
    const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale))
    const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(img, 0, 0, w, h)
    return { url: '', dataUrl: canvas.toDataURL('image/jpeg', 0.82), w, h }
  } catch {
    return null
  }
}

// New audits keep photo storage paths on each item's answer. Resolve them to
// embeddable thumbnails, keyed by the path (so the answers already reference them).
export async function resolveStoragePhotos(paths: string[]): Promise<Record<string, PhotoImg>> {
  const out: Record<string, PhotoImg> = {}
  // The original first; a format this browser can't decode (HEIC outside Safari,
  // TIFF) falls back to a copy from Storage's resizer, which reads them all.
  const load = async (url: string | null): Promise<PhotoImg | null> => {
    if (!url) return null
    const resp = await fetch(url)
    if (!resp.ok) return null
    const objUrl = URL.createObjectURL(await resp.blob())
    try {
      return await imageToThumb(objUrl)
    } finally {
      URL.revokeObjectURL(objUrl)
    }
  }
  await Promise.all(
    [...new Set(paths)].map(async (p) => {
      try {
        const thumb = (await load(await siteAuditPhotos.signedUrl(p, 3600)))
          ?? (await load(await siteAuditPhotos.signedUrl(p, 3600, 1200)))
        if (thumb) out[p] = thumb
      } catch {
        // Skip a single unreadable photo.
      }
    }),
  )
  return out
}

// Older audits kept photos as base64 in ops_attachments, keyed by the item id in
// `label`. Resolve those too, so their PDFs keep working.
async function resolveLegacyPhotos(attachments: AuditAttachment[]): Promise<{
  photosByItem: Record<string, string[]>
  photoImages: Record<string, PhotoImg>
}> {
  const photosByItem: Record<string, string[]> = {}
  const photoImages: Record<string, PhotoImg> = {}
  await Promise.all(
    attachments.map(async (a) => {
      if (!a.data_uri || !(a.file_type ?? '').startsWith('image/')) return
      const itemId = a.label ?? ''
      if (!itemId) return
      const thumb = await imageToThumb(a.data_uri)
      if (!thumb) return
      photoImages[a.id] = thumb
      ;(photosByItem[itemId] ??= []).push(a.id)
    }),
  )
  return { photosByItem, photoImages }
}

// Build the review-PDF input for one audit: reconstruct the answers, resolve both
// storage-path photos (new) and legacy ops_attachments photos (old), attach them
// to each item, drop attachment-only sections, and add an audit-specific meta
// line. The shared builder then renders it (with the logo top-right).
export async function buildAuditPdfInput(
  audit: AuditRow,
  schema: SiteAuditSchema,
  attachments: AuditAttachment[],
  logo: PdfLogo | null,
): Promise<SiteReviewPdfInput> {
  const answers = reconstructAuditAnswers(schema, audit) as Record<string, { value?: unknown; comments?: unknown; photos?: string[] }>
  // Photo storage paths already sit on each item's answer (new audits).
  const storagePaths: string[] = []
  for (const v of Object.values(answers)) if (Array.isArray(v?.photos)) storagePaths.push(...(v.photos as string[]))
  const [storageImages, legacy] = await Promise.all([
    resolveStoragePhotos(storagePaths),
    resolveLegacyPhotos(attachments),
  ])
  // Append legacy attachment keys to their item (they carry their own images).
  for (const [itemId, keys] of Object.entries(legacy.photosByItem)) {
    const existing = (answers[itemId] ?? {}) as { photos?: string[] }
    answers[itemId] = { ...existing, photos: [...(existing.photos ?? []), ...keys] }
  }
  const photoImages = { ...storageImages, ...legacy.photoImages }
  // Only render sections that have at least one non-attachment item (skips the
  // empty "Attachments" section, since photos hang off their own items).
  const sections = schema.sections.filter((s) => s.items.some((it) => it.type !== 'attachment'))
  const unlisted = unlistedSection(schema, answers)
  if (unlisted) sections.push(unlisted)
  const dateStr = audit.created_at
  const dateLabel = dateStr && !Number.isNaN(new Date(dateStr).getTime()) ? format(new Date(dateStr), 'MMM d, yyyy') : '-'
  const meta = ['Site: ' + (audit.location?.name ?? '-'), 'Date: ' + dateLabel, 'Auditor: ' + (audit.submitted_by_name ?? '-')].join('  |  ')
  return {
    title: 'Site Audit (old grading system)',
    siteName: audit.location?.name ?? null,
    date: dateStr,
    metaLine: meta,
    titleNote: audit.edited_at ? 'Edited by ' + (audit.edited_by_name ?? '-') + ' on ' + format(new Date(audit.edited_at), 'MMM d, yyyy') : undefined,
    schema: { ...schema, sections } as unknown as SiteReviewSchema,
    answers,
    submitterName: audit.submitted_by_name,
    photoImages,
    logo,
    showHelpText: true,
  }
}

// Answers to questions that aren't on the form (it was customized after the
// audit was taken), so nothing the auditor answered is left off the PDF. Only ids
// the form builder makes count: audits from before this form kept answers by
// position ("0", "1") and old photos as "primary / 4", with no question to show.
// Same rule as unlistedSection in supabase/functions/email-site-audit/report.ts.
function unlistedSection(
  schema: SiteAuditSchema,
  answers: Record<string, { value?: unknown; photos?: string[] }>,
): SiteAuditSection | null {
  const onForm = new Set(schema.sections.flatMap((s) => s.items.map((it) => it.id)))
  const items: SiteAuditItem[] = []
  for (const [id, a] of Object.entries(answers)) {
    if (onForm.has(id) || !/^[a-z0-9_]+$/.test(id) || /^\d+$/.test(id)) continue
    if (!a || typeof a !== 'object' || Array.isArray(a)) continue
    const v = a.value
    const hasPhotos = Array.isArray(a.photos) && a.photos.length > 0
    if ((v == null || v === '') && !hasPhotos) continue
    const label = id.replace(/_+/g, ' ').trim()
    items.push({
      id,
      label: label.charAt(0).toUpperCase() + label.slice(1),
      type: v === 'pass' || v === 'warn' || v === 'fail' ? 'pass_fail' : 'comments',
    })
  }
  return items.length ? { id: '_unlisted', title: 'Other answers (not on the current form)', items } : null
}

export async function buildSiteAuditPdf(input: SiteReviewPdfInput): Promise<Blob> {
  return buildSiteReviewPdf(input)
}
