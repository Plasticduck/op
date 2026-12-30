export const labelCls = 'text-sm font-medium text-ink'
export const areaCls = 'w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-accent'
export const errorCls = 'rounded-md bg-danger-soft px-3 py-2 text-sm text-danger'
export const said = (e: unknown) => (e instanceof Error ? e.message : "That couldn't be saved. Try again.")

// A typed day: blank is none, and undefined is not a day.
export function readDay(text: string): number | null | undefined {
  if (!text.trim()) return null
  const n = Number(text)
  return Number.isInteger(n) && n >= -365 && n <= 1000 ? n : undefined
}
