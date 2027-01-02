// Mécanique du « Système » : quête quotidienne avec coffre, compétences, et annonces de progression.
// Fonctions pures. Seule l'ouverture du coffre est enregistrée ; tout le reste se calcule.
import type { Db, HaradaAction, Quest } from '../types'
import { addDays } from './dates'
import { dayPlan, hiddenPins, type PlanEntry } from './dayPlan'
import { isHabit, progress, valueOn } from './habits'
import { ATTRIBUTES, attributeScores, dayMode, levelFromXp, streak, totalXp, xpEvents } from './hunter'
import { activeActions, doneOn } from './harada'

export const CHEST_XP = 25
export type DayRank = 'E' | 'D' | 'C' | 'B' | 'A' | 'S'

/** La quête du jour, c'est le plan du jour. En jour rouge, c'est se reposer : toujours réussissable. */
export function questState(db: Db, day: string) {
  const plan: PlanEntry[] = dayPlan(db, day)
  const recovery = dayMode(db, day) === 'rouge'
  const items = plan.filter((e) => e.kind !== 'rest')
  const done = items.filter((e) => e.done).length
  const total = items.length
  const complete = recovery || (total > 0 && done === total)
  const ratio = total ? done / total : 0
  // S : journée pleine (5 quêtes) entièrement faite, sans épingle du jour laissée de côté.
  const full = complete && total >= 5 && hiddenPins(db, day, plan).every((a) => doneOn(db, a, day))
  const rank: DayRank | undefined = recovery ? undefined : full ? 'S' : ratio === 1 ? 'A' : ratio >= 0.75 ? 'B' : ratio >= 0.5 ? 'C' : ratio >= 0.25 ? 'D' : 'E'
  return { recovery, done, total, complete, rank, opened: db.dayQuests?.[day] }
}

/** Ouvre le coffre une seule fois. Le gain est figé : le plan change ensuite et ne se recalcule pas. */
export function openChest(db: Db, day: string, now: string): Db {
  const q = questState(db, day)
  if (q.opened || !q.complete) return db
  const record = { openedAt: now, xp: CHEST_XP, done: q.done, total: q.total, ...(q.rank ? { rank: q.rank } : {}), ...(q.recovery ? { recovery: true } : {}) }
  return { ...db, dayQuests: { ...db.dayQuests, [day]: record } }
}

// ---------- Compétences ----------
export interface Skill { id: string; name: string; count: number; level: number; into: number; need: number; progress: string }

const levelled = (id: string, name: string, count: number, progressText: string): Skill => {
  const level = Math.floor(Math.sqrt(count))
  return { id, name, count, level, into: count - level ** 2, need: 2 * level + 1, progress: progressText }
}

/** Nombre de fois (« fois ») ou de jours pratiqués (minutes, validation automatique). */
function questCount(db: Db, q: Quest, today: string): number {
  const days = new Set([...Object.keys(q.log ?? {}), ...q.completedDates])
  if (q.auto) {
    const since = db.settings.hunterSince ?? today
    for (let d = since; d <= today; d = addDays(d, 1)) if (valueOn(db, q, d) > 0) days.add(d)
  }
  const list = [...days].filter((d) => d <= today)
  if (q.unit === 'min' || q.auto) return list.filter((d) => valueOn(db, q, d) > 0).length
  return Math.floor(list.reduce((n, d) => n + valueOn(db, q, d), 0))
}

const shortName = (a: HaradaAction | undefined, fallback: string) => a?.skillName?.trim() || fallback

/** Une compétence par geste répété : habitudes, puis actions Harada sans quête liée (une liée compte via sa quête). */
export function skills(db: Db, today: string): Skill[] {
  const actions = activeActions(db.harada)
  const quests = db.quests.filter((q) => isHabit(q) && q.status !== 'archived').map((q) => {
    const named = actions.find((a) => a.questId === q.id && a.skillName?.trim())
    const target = q.freq === 'weekly' || q.freq === 'monthly' ? `${progress(db, q, today)}/${q.target ?? 1}` : ''
    return levelled(q.id, shortName(named, q.title), questCount(db, q, today), target)
  })
  const own = actions.filter((a) => !a.questId || !db.quests.some((q) => q.id === a.questId))
    .map((a) => levelled(`harada:${a.id}`, shortName(a, a.title), Math.floor(Object.values(a.logs).reduce((n, v) => n + v, 0)), ''))
  return [...quests, ...own].filter((s) => s.count > 0).sort((a, b) => b.level - a.level || b.count - a.count)
}

// ---------- Annonces ----------
export interface Snapshot {
  xp: number
  level: number
  streak: number
  attrs: Record<string, number>
  attrXp: Record<string, number>
  skills: Record<string, Skill>
  chests: string[]
}

export function snapshot(db: Db, today: string): Snapshot {
  const events = xpEvents(db, today)
  const scores = attributeScores(events)
  return {
    xp: totalXp(events),
    level: levelFromXp(totalXp(events)).level,
    streak: streak(events, today, db.dayModes),
    attrs: Object.fromEntries(ATTRIBUTES.map((a) => [a.id, scores[a.id].level])),
    attrXp: Object.fromEntries(ATTRIBUTES.map((a) => [a.id, scores[a.id].xp])),
    skills: Object.fromEntries(skills(db, today).map((s) => [s.id, s])),
    chests: Object.keys(db.dayQuests ?? {}),
  }
}

/** Ce qui vient de progresser. Une baisse (case décochée) n'annonce rien. */
export function announcements(before: Snapshot, after: Snapshot): string[] {
  const out: string[] = []
  if (after.chests.some((d) => !before.chests.includes(d))) out.push('Quête quotidienne accomplie')
  const gained = after.xp - before.xp
  if (gained > 0) {
    const up = ATTRIBUTES.filter((a) => after.attrXp[a.id] > before.attrXp[a.id]).map((a) => a.label)
    out.push(`+${gained} XP${up.length ? ` · ${up.join(', ')}` : ''}`)
  }
  for (const a of ATTRIBUTES) if (after.attrs[a.id] > before.attrs[a.id]) out.push(`Attribut amélioré : ${a.label} niv. ${after.attrs[a.id]}`)
  for (const s of Object.values(after.skills)) {
    const old = before.skills[s.id]
    if (s.level > (old?.level ?? 0)) out.push(`Compétence : ${s.name} niv. ${s.level}`)
    // Pas d'XP avant l'objectif atteint : on montre quand même que le geste compte.
    else if (gained <= 0 && s.count > (old?.count ?? 0) && s.progress) out.push(`${s.name} : ${s.progress}`)
  }
  if (after.streak > before.streak) out.push(`Série : ${after.streak} jour${after.streak > 1 ? 's' : ''}`)
  return out
}
