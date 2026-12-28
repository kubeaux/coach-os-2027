import type { DailyEntry, Db } from '../types'

/** Modifie une journée (poids, sommeil, pas…) sans toucher aux autres jours. */
export function patchDaily(d: Db, date: string, patch: Partial<DailyEntry>): Db {
  return { ...d, daily: { ...d.daily, [date]: { ...d.daily[date], ...patch } } }
}
