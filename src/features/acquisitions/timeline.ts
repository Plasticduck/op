import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns'
import type { Group } from '@/lib/queries/acquisitions'

// The playbook counts in days: Day 1 is the takeover, 0 the day before it.

export const dayDate = (dayOne: string, day: number) => addDays(parseISO(dayOne), day - 1)

export function daysLabel(from: number | null, to: number | null): string {
  if (to != null && to <= 0) return 'Before Day 1'
  if (from == null && to == null) return ''
  if (from == null || to == null || from === to) return `${from == null ? 'By ' : ''}Day ${to ?? from}`
  return `Days ${from} to ${to}`
}

export function datesLabel(dayOne: string | null, from: number | null, to: number | null): string {
  if (!dayOne || (from == null && to == null)) return ''
  const show = (d: number) => format(dayDate(dayOne, d), 'MMM d')
  if (from == null || to == null || from === to) return `${from == null ? 'by ' : ''}${show((to ?? from)!)}`
  return `${show(from)} to ${show(to)}`
}

// Where the acquisition is today.
export function whereNow(dayOne: string | null, today: Date): string {
  if (!dayOne) return 'Day 1 not set'
  const day = differenceInCalendarDays(today, parseISO(dayOne)) + 1
  if (day >= 1) return `Day ${day}`
  return day === 0 ? 'Day 1 is tomorrow' : `${1 - day} days to Day 1`
}

export const openSteps = (g: Group) => g.steps.filter((s) => s.status === 'open').length

// "Not needed" steps count as finished.
export function progress(groups: Group[]): { finished: number; total: number } {
  const total = groups.reduce((n, g) => n + g.steps.length, 0)
  return { finished: total - groups.reduce((n, g) => n + openSteps(g), 0), total }
}

export type Timing = 'late' | 'now' | 'later' | null

export function timing(g: Group, dayOne: string | null, today: Date): Timing {
  const last = g.to ?? g.from
  if (!dayOne || last == null || !openSteps(g)) return null
  if (differenceInCalendarDays(today, dayDate(dayOne, last)) > 0) return 'late'
  // Work with no start, like getting ready for Day 1, is open from the beginning.
  return g.from == null || differenceInCalendarDays(today, dayDate(dayOne, g.from)) >= 0 ? 'now' : 'later'
}
