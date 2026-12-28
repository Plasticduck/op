// The site audit forms: the questions and how an audit is graded. A row's
// form_version says which one it was taken on (formFor). Every item is rated green
// (pass) or red (fail); form 1 also has yellow (needs attention: noted, takes nothing
// off), which Kevan took off form 2 on 2026-12-28. A red item in Safety fails the whole audit on both, whatever the points.
//
// Form 1, the old grading system (Nov 20 to Dec 28, 2026; its audits are at
// /app/site-audits/old): eight sections worth an equal share of 100 points
// (12.5). One red item fails its section, so the section earns nothing.
//
// Form 2, Site Audits (everyone since 2026-12-28): the GM bonus program's method.
// Six operational sections worth a sixth of 100% each, 32 items. One red item in a
// section takes off 3.125; two or more lose the whole section instead. Safety isn't
// worth points, it only passes or fails the audit. 70% or more earns that share of
// the $400 audit bonus.
//
// Answers are stored by itemKey, so renaming a label is safe but changing a key
// orphans old answers. An item on both forms has the same key on both. The emailed
// PDF has its own copy of both forms (supabase/functions/site-audit-new-notify/
// report.ts): change them together.

import type { SiteRm } from '@/lib/queries/siteAuditsV2'

export type Rating = 'pass' | 'warn' | 'fail'
export type ItemAnswer = { value: Rating | null; comments: string; photos: string[] }
export type AuditAnswers = Record<string, ItemAnswer>

// key: where the answer is stored, when it isn't `${section.id}.${item.id}`.
export type AuditItem = { id: string; label: string; key?: string }
export type AuditSection = { id: string; title: string; items: AuditItem[]; failsAudit?: boolean }

export const AUDIT_SECTIONS: AuditSection[] = [
  {
    id: 'site',
    title: 'SITE',
    items: [
      { id: 'lot_cleanliness', label: 'Lot Cleanliness' },
      { id: 'landscaping', label: 'Landscaping' },
      { id: 'dumpster_trash_cans', label: 'Dumpster and/or Trash Cans' },
      { id: 'lot_trash', label: 'Lot Trash' },
    ],
  },
  {
    id: 'msa',
    title: 'MSA',
    items: [
      { id: 'attended', label: 'Attended' },
      { id: 'smile_wave', label: 'Smile and Wave' },
      { id: 'greet', label: 'Greet' },
      { id: 'dress_code', label: 'Dress Code (vest included)' },
    ],
  },
  {
    id: 'prep',
    title: 'PREP',
    items: [
      { id: 'bam', label: 'B.A.M. (Big Arm Movements)' },
      { id: 'smile_wave', label: 'Smile and Wave' },
      { id: 'pass_off', label: 'Pass off to Loader' },
      { id: 'dress_code', label: 'Dress Code (vest & PPE included)' },
      { id: 'under_45_seconds', label: 'Under 45 Seconds' },
      { id: 'positioning', label: 'Positioning' },
    ],
  },
  {
    id: 'tunnel',
    title: 'TUNNEL EQUIPMENT & CLEANLINESS',
    items: [
      { id: 'cleanliness', label: 'Cleanliness' },
      { id: 'equipment_working', label: 'Equipment Working' },
    ],
  },
  {
    id: 'qc',
    title: 'QC',
    items: [
      { id: 'dress_code', label: 'Dress Code (vest & PPE included)' },
      { id: 'smile_wave', label: 'Smile and Wave' },
      { id: 'positioning', label: 'Positioning' },
    ],
  },
  {
    id: 'vacs',
    title: 'VACS',
    items: [
      { id: 'cleanliness', label: 'Cleanliness' },
      { id: 'suction', label: 'Suction' },
      { id: 'trash', label: 'Trash' },
      { id: 'vac_pads', label: 'Vac Pads' },
      { id: 'holsters', label: 'Holsters' },
      { id: 'hoses', label: 'Hoses' },
      { id: 'air_pressure', label: 'Air Pressure' },
    ],
  },
  {
    id: 'site_walk',
    title: 'SITE WALK',
    items: [
      { id: 'bathrooms', label: 'Bathrooms' },
      { id: 'office', label: 'Office' },
      { id: 'storage', label: 'Storage' },
      { id: 'vac_shed', label: 'Vac Shed' },
      { id: 'mechanical_room', label: 'Mechanical Room' },
    ],
  },
  {
    id: 'safety',
    title: 'SAFETY',
    failsAudit: true,
    items: [
      { id: 'fire_extinguishers', label: 'Fire Extinguishers' },
      { id: 'safety_supplies', label: 'Safety Supplies' },
      { id: 'first_aid_kits', label: '1st Aid Kits' },
      { id: 'hazmat_suits', label: 'Hazmat Suits' },
      { id: 'eye_wash_stations', label: 'Eye Wash Stations' },
    ],
  },
]

const bySection = (id: string) => AUDIT_SECTIONS.find((s) => s.id === id)!
const at = (section: string, id: string, label: string): AuditItem => ({ id: `${section}_${id}`, label, key: `${section}.${id}` })

const SECTIONS_2: AuditSection[] = [
  {
    id: 'prep_qc',
    title: 'PREP / QC',
    items: [
      at('prep', 'dress_code', 'Prep - Dress Code (Vest & PPE)'),
      at('prep', 'positioning', 'Prep - Positioning'),
      at('prep', 'bam', 'Prep - B.A.M. (Big Arm Movements)'),
      at('prep', 'pass_off', 'Prep - Pass Off to Loader'),
      at('prep', 'smile_wave', 'Prep - Smile and Wave'),
      at('prep', 'under_45_seconds', 'Prep - Under 45 Seconds'),
      at('qc', 'dress_code', 'QC - Dress Code (Vest & PPE)'),
      at('qc', 'positioning', 'QC - Positioning'),
      at('qc', 'smile_wave', 'QC - Smile and Wave'),
    ],
  },
  {
    id: 'msa',
    title: 'MSA',
    items: [
      { id: 'attended', label: 'Attended at Station' },
      { id: 'smile_wave', label: 'Smile and Wave' },
      { id: 'greet', label: 'Greet' },
      { id: 'dress_code', label: 'Dress Code (Vest Included)' },
    ],
  },
  { ...bySection('site'), items: [...bySection('site').items, { id: 'signage', label: 'Site Signage' }] },
  bySection('tunnel'),
  bySection('vacs'),
  bySection('site_walk'),
  {
    ...bySection('safety'),
    items: bySection('safety').items.map((it) => (it.id === 'first_aid_kits' ? { ...it, label: 'First Aid Kits' } : it)),
  },
]

export type AuditForm = {
  version: number
  name: string // the page
  doc: string // one audit, on its PDF
  path: string
  sections: AuditSection[]
  ratings: Rating[] // the buttons on each item
  asksOfficial: boolean // starting one asks Official or Unofficial; only official ones pay a bonus
  // What one red item takes off. Null: any red item loses its whole section.
  itemPoints: number | null
  sectionPoints: number
  // The GM bonus this audit decides: the share of `max` the score earns, from `passing` up.
  bonus: { max: number; passing: number } | null
}

// Where one audit opens, on either form (links in earlier emails point here).
export const AUDIT_PATH = '/app/site-audits'

export const OLD_FORM: AuditForm = {
  version: 1,
  name: 'Old Site Audits',
  doc: 'Site Audit (old grading system)',
  path: '/app/site-audits/old',
  sections: AUDIT_SECTIONS,
  ratings: ['pass', 'warn', 'fail'],
  asksOfficial: false,
  itemPoints: null,
  sectionPoints: 100 / AUDIT_SECTIONS.length,
  bonus: null,
}
export const CURRENT_FORM: AuditForm = {
  version: 2,
  name: 'Site Audits',
  doc: 'Site Audit',
  path: '/app/site-audits',
  sections: SECTIONS_2,
  ratings: ['pass', 'fail'],
  asksOfficial: true,
  itemPoints: 100 / 32,
  sectionPoints: 100 / SECTIONS_2.filter((s) => !s.failsAudit).length,
  bonus: { max: 400, passing: 70 },
}
export const formFor = (version: number | null | undefined): AuditForm => (version === 2 ? CURRENT_FORM : OLD_FORM)

// Whether an audit counts (site_audits_v2.official); '' on a form that doesn't ask, or not picked yet.
export const officialText = (v: boolean | null | undefined) => (v == null ? '' : v ? 'Official' : 'Unofficial')

export const itemKey = (section: AuditSection, item: AuditItem) => item.key ?? `${section.id}.${item.id}`

// Every item on the form with a well-formed answer, whatever was stored (a draft
// saved mid-change, or one from an older form).
export function normalizeAnswers(raw: unknown, form: AuditForm): AuditAnswers {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const out: AuditAnswers = {}
  for (const s of form.sections) {
    for (const it of s.items) {
      const k = itemKey(s, it)
      const a = (src[k] && typeof src[k] === 'object' ? src[k] : {}) as Partial<Record<keyof ItemAnswer, unknown>>
      out[k] = {
        value: form.ratings.includes(a.value as Rating) ? (a.value as Rating) : null,
        comments: typeof a.comments === 'string' ? a.comments : '',
        photos: Array.isArray(a.photos) ? a.photos.filter((p): p is string => typeof p === 'string') : [],
      }
    }
  }
  return out
}

export type Grade = 'A' | 'B' | 'C' | 'D' | 'F'
// 'item': one red item on form 2, which takes off itemPoints but keeps the section.
export type SectionStatus = 'pass' | 'item' | 'fail' | 'open'
export type SectionResult = {
  section: AuditSection
  status: SectionStatus
  rated: number
  warns: number
  fails: number
  points: number
}
export type AuditResult = {
  form: AuditForm
  sections: SectionResult[]
  rated: number
  total: number
  complete: boolean
  points: number
  sectionsPassed: number
  safetyFailed: boolean
  failedSections: string[]
  // The GM bonus it earns, once every item is rated (or Safety failed); null on a form without one.
  bonus: number | null
  // F as soon as a Safety item is red; otherwise set once every item is rated.
  grade: Grade | null
}

// A school scale. On form 1 every failed section costs a letter (none failed A, one
// B, two C, three D, four or more F). On form 2, C or better is what earns a bonus.
export function gradeFor(points: number): Grade {
  if (points >= 90) return 'A'
  if (points >= 80) return 'B'
  if (points >= 70) return 'C'
  if (points >= 60) return 'D'
  return 'F'
}

// Sixths don't add up exactly, so 100 less one item would come out a hair under 96.875.
const exact = (n: number) => Math.round(n * 1e6) / 1e6

export function gradeAudit(answers: AuditAnswers, form: AuditForm): AuditResult {
  const sections: SectionResult[] = form.sections.map((section) => {
    let rated = 0
    let warns = 0
    let fails = 0
    for (const it of section.items) {
      const v = answers[itemKey(section, it)]?.value
      if (!v) continue
      rated++
      if (v === 'warn') warns++
      if (v === 'fail') fails++
    }
    const failsAt = form.itemPoints == null || section.failsAudit ? 1 : 2
    const status: SectionStatus = fails >= failsAt ? 'fail' : rated < section.items.length ? 'open' : fails ? 'item' : 'pass'
    const worth = form.itemPoints != null && section.failsAudit ? 0 : form.sectionPoints
    const points = status === 'pass' ? worth : status === 'item' ? worth - (form.itemPoints ?? 0) : 0
    return { section, status, rated, warns, fails, points }
  })
  const rated = sections.reduce((n, s) => n + s.rated, 0)
  const total = form.sections.reduce((n, s) => n + s.items.length, 0)
  const complete = rated === total
  const points = exact(sections.reduce((n, s) => n + s.points, 0))
  const safetyFailed = sections.some((s) => s.section.failsAudit && s.status === 'fail')
  const earns = !!form.bonus && complete && !safetyFailed && points >= form.bonus.passing
  return {
    form,
    sections,
    rated,
    total,
    complete,
    points,
    sectionsPassed: sections.filter((s) => s.status === 'pass').length,
    safetyFailed,
    failedSections: sections.filter((s) => s.status === 'fail').map((s) => s.section.title),
    bonus: !form.bonus || !(complete || safetyFailed) ? null : earns ? Math.round(points * form.bonus.max) / 100 : 0,
    grade: safetyFailed ? 'F' : complete ? gradeFor(points) : null,
  }
}

export type Tone = 'ok' | 'warn' | 'danger'

// Green for A and B, yellow for C, red for D, F and any Safety fail.
export function gradeTone(grade: string | null | undefined, safetyFailed?: boolean | null): Tone {
  if (safetyFailed) return 'danger'
  if (grade === 'A' || grade === 'B') return 'ok'
  if (grade === 'C') return 'warn'
  return 'danger'
}

export const RATING_LABEL: Record<Rating, string> = { pass: 'Pass', warn: 'Needs attention', fail: 'Fail' }

// The red items: what the Regional Manager answers before the audit is complete.
export type RedItem = { key: string; section: AuditSection; item: AuditItem; answer: ItemAnswer }
export function redItems(answers: AuditAnswers, form: AuditForm): RedItem[] {
  const out: RedItem[] = []
  for (const section of form.sections) {
    for (const item of section.items) {
      const key = itemKey(section, item)
      if (answers[key]?.value === 'fail') out.push({ key, section, item, answer: answers[key] })
    }
  }
  return out
}

// Why a site has no Regional Manager to answer its red items (an Admin does).
export function noRmReason(rm: SiteRm | null | undefined): string {
  if (rm?.name) return `${rm.name} has no Regional Manager login`
  if (rm?.region) return `${rm.region} has no Regional Manager`
  return 'This site is in no region'
}

// Just the name, for lists: the RM, or why there's none.
export function rmShort(rm: SiteRm | null | undefined): string {
  if (rm?.name) return rm.name
  return rm?.region ? `No RM (${rm.region})` : 'No RM (no region)'
}

// The RM's saved answers ({ "section.item": text }), whatever was stored.
export function normalizeResponses(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) if (typeof v === 'string') out[k] = v
  }
  return out
}

export const fmtPoints = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1))
export const fmtPercent = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2)}%`

// The score as each form shows it: "87.5 / 100", or "83.33%" on form 2.
export const fmtScore = (n: number, form: AuditForm) => (form.itemPoints == null ? `${fmtPoints(n)} / 100` : fmtPercent(n))

// A section's result in a few words (screen and PDF).
export function sectionNote(r: SectionResult, form: AuditForm): { text: string; tone: Tone | 'muted' } {
  const tone = r.status === 'pass' ? 'ok' : r.status === 'item' ? 'warn' : r.status === 'fail' ? 'danger' : 'muted'
  if (r.status === 'open') return { text: `${r.rated} of ${r.section.items.length} rated`, tone }
  if (form.itemPoints == null) return { text: `${r.status === 'pass' ? 'Pass' : 'Fail'} · ${fmtPoints(r.points)} pts`, tone }
  if (r.status === 'pass') return { text: 'Pass', tone }
  if (r.status === 'item') return { text: `1 failed · -${form.itemPoints}%`, tone }
  return { text: r.section.failsAudit ? 'Fail · fails the audit' : `${r.fails} failed · section lost, -${fmtPercent(form.sectionPoints)}`, tone }
}

// What took the points off, in a sentence or two.
export function resultDetail(r: AuditResult): string {
  if (r.form.itemPoints == null) {
    return `${r.sectionsPassed} of ${r.sections.length} sections passed. ${r.failedSections.length ? `Failed: ${r.failedSections.join(', ')}.` : 'Every section passed.'}`
  }
  const lost = r.sections.filter((s) => s.status === 'fail' && !s.section.failsAudit).map((s) => s.section.title)
  const single = r.sections.filter((s) => s.status === 'item').map((s) => s.section.title)
  if (!lost.length && !single.length) return 'Every operational section passed in full.'
  return [
    lost.length ? `${lost.length === 1 ? 'Section' : 'Sections'} lost: ${lost.join(', ')} (-${fmtPercent(r.form.sectionPoints)}${lost.length > 1 ? ' each' : ''}).` : '',
    single.length ? `One item failed in ${single.join(', ')} (-${r.form.itemPoints}%${single.length > 1 ? ' each' : ''}).` : '',
  ].filter(Boolean).join(' ')
}
