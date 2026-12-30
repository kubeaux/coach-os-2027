// Calendrier (alternance 3 semaines / 3 semaines, Florent) et cycles trimestriels de 12 semaines.
import type { Db, WeekType } from '../types'
import { addDays, diffDays, weekdayOf } from './dates'
import { mondayOfDay } from './habits'

export const WEEK_TYPES: Record<WeekType, { label: string; color: string }> = {
  aucun: { label: 'Aucun', color: 'transparent' },
  entreprise: { label: 'Entreprise', color: '#3B82F6' },
  cours: { label: 'Cours', color: '#22C55E' },
  concours: { label: 'Concours', color: '#8B5CF6' },
  vacances: { label: 'Vacances', color: '#F59E0B' },
}

/** Choix manuel en priorité, sinon alternance 3/3 jusqu'à septembre 2028. */
export function weekType(db: Db, monday: string): WeekType {
  if (db.weekTypes[monday]) return db.weekTypes[monday]
  const { nextBlockStart, nextBlockType } = db.schedule
  if (!nextBlockStart || monday > '2028-09-30') return 'aucun'
  const diff = Math.round(diffDays(nextBlockStart, monday) / 7)
  if (diff < 0) return 'aucun'
  const first = Math.floor(diff / 3) % 2 === 0
  return first ? nextBlockType : nextBlockType === 'cours' ? 'entreprise' : 'cours'
}

/** Cours Florent : lundi, mercredi et jeudi, sauf semaines marquées « Vacances ». */
export const hasFlorent = (db: Db, day: string) => [1, 3, 4].includes(weekdayOf(day)) && db.weekTypes[mondayOfDay(day)] !== 'vacances'

export interface QuarterInfo {
  key: string
  label: string
  start: string
  end: string
  /** 1 à 12, ou 13 pour la semaine de bilan ; 0 avant le début. */
  week: number
  daysBefore: number
}

export const QUARTER_STARTS = ['2027-01-04', '2027-04-05', '2027-07-05', '2027-10-04']

export function quarterAt(index: number, today: string): QuarterInfo {
  const start = QUARTER_STARTS[index]
  const since = diffDays(start, today)
  return {
    key: `2027-T${index + 1}`,
    label: `T${index + 1}`,
    start,
    end: addDays(start, 90),
    week: since < 0 ? 0 : Math.min(13, Math.floor(since / 7) + 1),
    daysBefore: Math.max(0, -since),
  }
}

/** Trimestre en cours, ou le prochain ; le dernier reste affiché après 2027. */
export function currentQuarter(today: string): QuarterInfo {
  const i = QUARTER_STARTS.findIndex((s) => today <= addDays(s, 90))
  return quarterAt(i < 0 ? 3 : i, today)
}

export const quarterBadge = (q: QuarterInfo) =>
  q.week === 0 ? `${q.label} commence dans ${q.daysBefore} j` : q.week === 13 ? `${q.label} · Semaine de bilan` : `${q.label} · Semaine ${q.week} / 12`
