import type { BonusDepartment } from '@/lib/queries/bonusNew'

// "Al Rodriguez, Heather Murry", with anyone who has no login yet from the note.
export const inCharge = (d: BonusDepartment) =>
  [...d.reviewer_names, d.reviewer_note].filter(Boolean).join(', ') || 'nobody chosen yet'
