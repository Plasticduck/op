// Small helpers for writing patterns: a section's bars are joined by `|`.

/** The same bar `n` times. */
export const x = (n: number, bar: string): string => Array.from({ length: n }, () => bar).join(' | ')

/** Bars in order. */
export const seq = (...bars: string[]): string => bars.join(' | ')

/** `bar` once, then rests to fill `n` bars: a crash on the section's first beat. */
export const first = (n: number, bar: string): string => seq(bar, ...Array.from({ length: n - 1 }, () => ''))

/** Rests, then `bar` as the last of `n`: a fill. */
export const last = (n: number, bar: string): string => seq(...Array.from({ length: n - 1 }, () => ''), bar)
