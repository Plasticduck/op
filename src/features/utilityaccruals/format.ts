import { UTILITIES } from '@/lib/utilityAccruals'

export const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const monthName = (m: string, short = false) => new Date(`${m.slice(0, 7)}-15T12:00:00`).toLocaleDateString('en-US', { month: short ? 'short' : 'long', year: 'numeric' })
export const utilityName = (gl: string) => UTILITIES.find((u) => u.gl === gl)?.name ?? gl
