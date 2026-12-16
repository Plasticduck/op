// Employee cards (employee_cards, migration 0292): what a manager knows about each
// person that a schedule has to respect. Pure helpers shared by the Employees pages and
// the Schedule grid; AI suggest has its own copy of the rules in
// supabase/functions/suggest-schedule/draft.ts (cardFor, availabilityProblem), so
// change both together. Checked by scripts/test-employee-card.mjs.

export type Weekday = '1' | '2' | '3' | '4' | '5' | '6' | '7' // ISO: 1 Monday, 7 Sunday
export type DayWindow = { off: true } | { from: string; to: string }
export type Availability = Partial<Record<Weekday, DayWindow>>
export type Employment = 'full_time' | 'part_time'
export type PreferredShift = 'opener' | 'mid' | 'closer' | 'evening'

export type CardFields = {
  availability: Availability
  employment: Employment | null
  min_week_hours: number | null
  max_week_hours: number | null
  max_days: number | null
  preferred_shift: PreferredShift | null
  also_positions: string[]
  can_open: boolean | null
  can_close: boolean | null
  notes: string
}

export const WEEKDAYS: { key: Weekday; short: string; letter: string; plural: string }[] = [
  { key: '1', short: 'Mon', letter: 'M', plural: 'Mondays' },
  { key: '2', short: 'Tue', letter: 'T', plural: 'Tuesdays' },
  { key: '3', short: 'Wed', letter: 'W', plural: 'Wednesdays' },
  { key: '4', short: 'Thu', letter: 'T', plural: 'Thursdays' },
  { key: '5', short: 'Fri', letter: 'F', plural: 'Fridays' },
  { key: '6', short: 'Sat', letter: 'S', plural: 'Saturdays' },
  { key: '7', short: 'Sun', letter: 'S', plural: 'Sundays' },
]

export const EMPLOYMENT_LABEL: Record<Employment, string> = { full_time: 'Full-time', part_time: 'Part-time' }
export const SHIFT_LABEL: Record<PreferredShift, string> = { opener: 'Opener', mid: 'Mid', closer: 'Closer', evening: 'Evening' }

// AI suggest builds shifts of 4 hours or more (suggest-schedule MIN_SHIFT_MIN), so a
// narrower window means it won't schedule that person that day.
export const AI_MIN_SHIFT_HOURS = 4

export const EMPTY_CARD: CardFields = {
  availability: {},
  employment: null,
  min_week_hours: null,
  max_week_hours: null,
  max_days: null,
  preferred_shift: null,
  also_positions: [],
  can_open: null,
  can_close: null,
  notes: '',
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

// What the database holds, read defensively: anything malformed counts as any time.
export function readAvailability(raw: unknown): Availability {
  const out: Availability = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const d of WEEKDAYS) {
    const v = (raw as Record<string, unknown>)[d.key] as Record<string, unknown> | undefined
    if (!v || typeof v !== 'object') continue
    if (v.off === true) out[d.key] = { off: true }
    else if (typeof v.from === 'string' && typeof v.to === 'string' && HHMM.test(v.from) && HHMM.test(v.to) && v.from < v.to) {
      out[d.key] = { from: v.from, to: v.to }
    }
  }
  return out
}

export function readCard(row: Partial<Record<keyof CardFields, unknown>> | null | undefined): CardFields {
  if (!row) return { ...EMPTY_CARD }
  const num = (v: unknown) => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v))
  const pick = <T extends string>(v: unknown, allowed: readonly T[]) => (allowed.includes(v as T) ? (v as T) : null)
  return {
    availability: readAvailability(row.availability),
    employment: pick(row.employment, ['full_time', 'part_time'] as const),
    min_week_hours: num(row.min_week_hours),
    max_week_hours: num(row.max_week_hours),
    max_days: num(row.max_days),
    preferred_shift: pick(row.preferred_shift, ['opener', 'mid', 'closer', 'evening'] as const),
    also_positions: Array.isArray(row.also_positions) ? row.also_positions.map(String) : [],
    can_open: typeof row.can_open === 'boolean' ? row.can_open : null,
    can_close: typeof row.can_close === 'boolean' ? row.can_close : null,
    notes: typeof row.notes === 'string' ? row.notes : '',
  }
}

export function isEmptyCard(c: CardFields): boolean {
  return !Object.keys(c.availability).length && c.employment == null && c.min_week_hours == null && c.max_week_hours == null &&
    c.max_days == null && c.preferred_shift == null && !c.also_positions.length && c.can_open == null && c.can_close == null && !c.notes.trim()
}

// 07:00 -> 7a, 15:30 -> 3:30p
export function compactTime(t: string): string {
  const [h, m] = t.slice(0, 5).split(':').map(Number)
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}${m ? ':' + String(m).padStart(2, '0') : ''}${h < 12 ? 'a' : 'p'}`
}

export function windowLabel(w: DayWindow | undefined): string {
  if (!w) return 'Any time'
  if ('off' in w) return 'Not available'
  return `${compactTime(w.from)} to ${compactTime(w.to)}`
}

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))

export function windowHours(w: DayWindow | undefined): number | null {
  if (!w || 'off' in w) return null
  return (toMin(w.to) - toMin(w.from)) / 60
}

// ISO weekday of a 'yyyy-MM-dd' date.
export function weekdayOf(date: string): Weekday {
  const d = new Date(date + 'T12:00:00Z').getUTCDay()
  return String(d === 0 ? 7 : d) as Weekday
}

// Why a shift doesn't fit the card's availability, or null when it does.
export function availabilityProblem(card: CardFields | null | undefined, date: string, start: string, end: string): string | null {
  if (!card) return null
  const wd = weekdayOf(date)
  const w = card.availability[wd]
  if (!w) return null
  const name = WEEKDAYS.find((d) => d.key === wd)!.plural
  if ('off' in w) return `Not available ${name} (employee card)`
  const a = toMin(start)
  let b = toMin(end)
  if (b <= a) b += 1440
  if (a < toMin(w.from) || b > toMin(w.to)) return `Available ${windowLabel(w)} ${name} (employee card)`
  return null
}

// Short chips for a list or a card face, most useful first. Availability has its own
// week strip, so it isn't repeated here.
export function cardChips(c: CardFields): string[] {
  const out: string[] = []
  if (c.employment) out.push(EMPLOYMENT_LABEL[c.employment])
  const lo = c.min_week_hours
  const hi = c.max_week_hours
  if (lo != null && hi != null) out.push(lo === hi ? `${hi} h a week` : `${lo} to ${hi} h a week`)
  else if (hi != null) out.push(`Up to ${hi} h a week`)
  else if (lo != null) out.push(`At least ${lo} h a week`)
  if (c.max_days != null) out.push(`Up to ${c.max_days} day${c.max_days === 1 ? '' : 's'} a week`)
  if (c.preferred_shift) out.push(`Prefers ${SHIFT_LABEL[c.preferred_shift].toLowerCase()}`)
  if (c.can_open && c.can_close) out.push('Can open and close')
  else if (c.can_open) out.push('Can open')
  else if (c.can_close) out.push('Can close')
  if (c.can_open === false && c.can_close === false) out.push("Doesn't open or close")
  else if (c.can_open === false) out.push("Doesn't open")
  else if (c.can_close === false) out.push("Doesn't close")
  if (c.also_positions.length) out.push('Also ' + c.also_positions.join(', '))
  return out
}

// The available weekdays in a phrase: "Not available Sun", "Limited Mon, Tue".
export function availabilitySummary(a: Availability): string | null {
  const off = WEEKDAYS.filter((d) => a[d.key] && 'off' in a[d.key]!)
  const limited = WEEKDAYS.filter((d) => a[d.key] && !('off' in a[d.key]!))
  const parts: string[] = []
  if (off.length) parts.push('Off ' + off.map((d) => d.short).join(', '))
  if (limited.length) parts.push('Limited hours ' + limited.map((d) => d.short).join(', '))
  return parts.length ? parts.join(' · ') : null
}
