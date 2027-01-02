// Habitudes = quêtes à rythme. Règles (périodes, pauses, séries, score) reprises à l'identique du Planner 2027.
import type { Db, Freq, Quest } from '../types'
import { addDays, daysInMonth, weekdayOf } from './dates'
import { dailyOf, logsOn, stepsTarget, uid } from './calc'

export const RHYTHMS: { id: Freq; label: string; now: string; unit: string }[] = [
  { id: 'daily', label: 'Quotidiennes', now: 'aujourd’hui', unit: 'j' },
  { id: 'weekly', label: 'Hebdomadaires', now: 'cette semaine', unit: 'sem.' },
  { id: 'monthly', label: 'Mensuelles', now: 'ce mois', unit: 'mois' },
]

export const isHabit = (q: Quest) => !!q.freq
export const isRedDay = (db: Db, day: string) => db.dayModes?.[day]?.mode === 'rouge'

export const mondayOfDay = (d: string) => addDays(d, 1 - weekdayOf(d))
export const weekDaysOf = (d: string) => Array.from({ length: 7 }, (_, i) => addDays(mondayOfDay(d), i))
export function monthDaysOf(month: string): string[] {
  const [y, m] = month.split('-').map(Number)
  return Array.from({ length: daysInMonth(y, m - 1) }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)
}
const prevMonth = (month: string) => {
  const [y, m] = month.split('-').map(Number)
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
}

const within = (day: string, r: { start: string; end?: string }) => day >= r.start && (!r.end || day <= r.end)
export const isPaused = (q: Quest, day: string) => !!q.pauses?.some((p) => within(day, p))

/** À faire ce jour-là. Avant 2027, les habitudes de janvier sont ouvertes pour s'échauffer. */
export function isActive(q: Quest, day: string): boolean {
  if (!q.periods) return q.active
  return (
    q.status !== 'archived' &&
    !isPaused(q, day) &&
    (q.periods.some((p) => within(day, p)) || (day < '2027-01-01' && q.periods.some((p) => p.start === '2027-01-01')))
  )
}

/** Date de début d'une habitude pas encore débloquée, sinon null. */
export function upcomingStart(q: Quest, day: string): string | null {
  // Une habitude en pause reste dans sa liste, pour pouvoir la reprendre.
  if (isActive(q, day) || q.status === 'paused') return null
  const next = (q.periods ?? []).map((p) => p.start).filter((s) => s > day).sort()[0]
  return next ?? null
}

const autoValue = (db: Db, q: Quest, day: string): number => {
  if (q.auto === 'sport') return logsOn(db, day).length
  const d = dailyOf(db, day)
  const reached = q.auto === 'pas' ? (d.steps ?? 0) >= stepsTarget(db, day) : q.auto === 'sommeil' ? (d.sleep ?? 0) >= db.settings.targets.sleep : false
  return reached ? (q.target ?? 1) : 0
}

const manualValue = (q: Quest, day: string) => q.log?.[day] ?? (q.completedDates.includes(day) ? (q.target ?? 1) : 0)

/** Ce qui compte ce jour-là : la saisie, ou la mesure CoachOS si elle est plus haute (pas de double saisie). */
export const valueOn = (db: Db, q: Quest, day: string) => Math.max(manualValue(q, day), q.auto ? autoValue(db, q, day) : 0)
export const isAutoDone = (db: Db, q: Quest, day: string) => !!q.auto && autoValue(db, q, day) > 0 && manualValue(q, day) <= autoValue(db, q, day)

/** Seuil qui valide la journée : le minimum des jours chargés pour les minutes. */
export const threshold = (q: Quest) => (q.unit === 'min' ? (q.min ?? q.target ?? 1) : (q.target ?? 1))

export const isChecked = (db: Db, q: Quest, day: string) => {
  const v = valueOn(db, q, day)
  return (q.freq ?? 'daily') === 'daily' ? v >= threshold(q) : v > 0
}

export const periodOf = (q: Quest, day: string) => (q.freq === 'weekly' ? weekDaysOf(day) : q.freq === 'monthly' ? monthDaysOf(day.slice(0, 7)) : [day])
export const sumOn = (db: Db, q: Quest, days: string[]) => days.reduce((s, d) => s + valueOn(db, q, d), 0)
export const progress = (db: Db, q: Quest, day: string) => sumOn(db, q, periodOf(q, day))

/** Écrit une valeur et tient completedDates à jour (lu par le briefing et le nuage d'activité). */
export function withValue(q: Quest, day: string, v: number): Quest {
  const log = { ...q.log }
  if (v > 0) log[day] = Math.round(v * 100) / 100
  else delete log[day]
  const counts = (q.freq ?? 'daily') === 'daily' ? v >= threshold(q) : v > 0
  const others = q.completedDates.filter((d) => d !== day)
  return { ...q, log, completedDates: counts ? [...others, day] : others }
}

/** +1 ce jour ; −1 retire de ce jour, sinon du dernier jour saisi de la même période. */
export function bumpDay(q: Quest, day: string, delta: 1 | -1): Quest {
  const target = delta > 0 ? day : periodOf(q, day).filter((d) => d <= day && manualValue(q, d) > 0).pop()
  return target ? withValue(q, target, manualValue(q, target) + delta) : q
}

/** Ce qu'un clic sur la case enregistre. */
export const checkValue = (q: Quest) => (q.unit === 'min' || (q.freq ?? 'daily') === 'daily' ? (q.target ?? 1) : 1)

export function streak(db: Db, q: Quest, today: string): number {
  const logged = [...Object.keys(q.log ?? {}), ...q.completedDates]
  if (q.auto === 'sport') logged.push(...db.logs.map((l) => l.date))
  else if (q.auto) logged.push(...Object.keys(db.daily))
  if (!logged.length) return 0
  const first = logged.sort()[0]
  const need = q.freq === 'daily' ? (q.min ?? q.target ?? 1) : (q.target ?? 1)
  let count = 0
  let cursor = q.freq === 'weekly' ? mondayOfDay(today) : q.freq === 'monthly' ? `${today.slice(0, 7)}-01` : today
  let current = true
  for (let i = 0; i < 1500; i++) {
    const days = periodOf(q, cursor)
    if (days[days.length - 1] < first) break
    const met = sumOn(db, q, days) >= need
    // Un jour rouge gèle la série des habitudes quotidiennes, comme une pause.
    const fullyActive = days.every((d) => isActive(q, d)) && !(q.freq === 'daily' && isRedDay(db, cursor))
    if (met) count++
    // Une période en pause ou hors dates est sautée : la série est gelée, pas cassée.
    else if (fullyActive && !current) break
    current = false
    cursor = q.freq === 'monthly' ? `${prevMonth(cursor.slice(0, 7))}-01` : addDays(cursor, q.freq === 'weekly' ? -7 : -1)
  }
  return count
}

/** XP gagnés un jour donné. Une séance ou une mesure déjà récompensée ne repaie pas. */
export function habitXp(db: Db, q: Quest, day: string): number {
  const manual = q.log?.[day] ?? 0
  const free = q.auto ? autoValue(db, q, day) : 0
  if (manual <= free) return 0
  if ((q.freq ?? 'daily') === 'daily') {
    if (manual >= (q.target ?? 1)) return q.xpReward
    return manual >= threshold(q) ? Math.round(q.xpReward / 2) : 0
  }
  // Hebdo et mensuel : chaque réalisation compte, jusqu'à l'objectif de la période.
  const before = sumOn(db, q, periodOf(q, day).filter((d) => d < day))
  const counted = Math.max(0, Math.min(manual - free, (q.target ?? 1) - before))
  return Math.round(q.xpReward * (q.unit === 'min' ? counted / (q.target ?? 1) : counted))
}

/** Score du jour : habitudes quotidiennes actives + Top 3, chaque élément compté une fois. */
export function dayScore(db: Db, day: string): number | null {
  const daily = db.quests.filter((q) => q.freq === 'daily' && isActive(q, day))
  const parts = [
    ...daily.map((q) => Math.min(1, valueOn(db, q, day) / (threshold(q) || 1))),
    ...db.tasks.filter((t) => t.top3 === day).map((t) => (t.done ? 1 : 0)),
    ...db.quests.filter((q) => q.top3 === day && !daily.includes(q)).map((q) => (isChecked(db, q, day) ? 1 : 0)),
  ]
  return parts.length ? Math.round((parts.reduce<number>((a, b) => a + b, 0) / parts.length) * 100) : null
}

export const top3Count = (db: Db, day: string) => db.tasks.filter((t) => t.top3 === day).length + db.quests.filter((q) => q.top3 === day).length

export const newHabit = (today: string): Quest => ({
  id: uid(), title: '', pillar: 'vie', xpReward: 20, recurrence: 'quotidienne', completedDates: [], active: true, createdAt: today,
  freq: 'daily', unit: 'min', target: 20, min: 10, color: '#38BDF8', note: '', status: 'active', periods: [{ start: today }], pauses: [], log: {},
})

/** Pause, reprise, archivage : la pause garde ses dates, pour que la série reste gelée après coup. */
export function withStatus(q: Quest, status: 'active' | 'paused' | 'archived', today: string): Quest {
  let pauses = [...(q.pauses ?? [])]
  const open = pauses.find((p) => !p.end)
  if (status === 'active' && open) pauses = open.start >= today ? pauses.filter((p) => p !== open) : pauses.map((p) => (p === open ? { ...p, end: addDays(today, -1) } : p))
  if (status === 'paused' && !open) pauses.push({ start: today })
  return { ...q, status, pauses, active: status !== 'archived' }
}
