import type { DailyEntry, DailySourced, DataSource, Db } from '../types'

const SOURCED: DailySourced[] = ['weight', 'sleep', 'steps', 'water']

/** Modifie une journée (poids, sommeil, pas…) sans toucher aux autres jours, en gardant la provenance de chaque valeur modifiée. */
export function patchDaily(d: Db, date: string, patch: Partial<DailyEntry>, source: DataSource = 'saisi'): Db {
  const prev = d.daily[date] ?? {}
  const sources = { ...prev.sources }
  for (const k of SOURCED) {
    if (!(k in patch) || patch[k] === prev[k]) continue
    if (patch[k] === undefined) delete sources[k]
    else sources[k] = source
  }
  const next: DailyEntry = { ...prev, ...patch }
  if (Object.keys(sources).length) next.sources = sources
  else delete next.sources
  return { ...d, daily: { ...d.daily, [date]: next } }
}
