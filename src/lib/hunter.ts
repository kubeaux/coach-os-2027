// XP, niveau, attributs et briefing : tout est recalculé à partir des actions réelles.
// Rien n'est incrémenté « à la main » : décocher ou supprimer retire les points.
import type { Db, DayMode, HunterAttribute, Pillar } from '../types'
import { addDays } from './dates'
import { acwr, dailyOf, logHardSets, logSetCount, metricDone, readiness } from './calc'
import { ZONE_LABEL } from './recovery'
import { habitXp, isHabit } from './habits'
import { actionXp } from './harada'

export const ATTRIBUTES: { id: HunterAttribute; code: string; label: string; source: string }[] = [
  { id: 'for', code: 'FOR', label: 'Force', source: 'Séances et checkpoints de force' },
  { id: 'end', code: 'END', label: 'Endurance', source: 'Cardio, objectif de pas, tests d’endurance' },
  { id: 'agi', code: 'AGI', label: 'Agilité', source: 'Routines de mobilité' },
  { id: 'vit', code: 'VIT', label: 'Vitalité', source: 'Sommeil, protéines, quêtes Nutrition et Vie' },
  { id: 'int', code: 'INT', label: 'Intelligence', source: 'Quêtes et tâches Études' },
  { id: 'cha', code: 'CHA', label: 'Charisme', source: 'Quêtes et tâches Jeu d’acteur et Contenu' },
  { id: 'ric', code: 'RIC', label: 'Richesse', source: 'Quêtes et tâches Finances, jours sans dépense' },
]

export const PILLARS: { id: Pillar; label: string; attr: HunterAttribute }[] = [
  { id: 'corps', label: 'Corps', attr: 'for' },
  { id: 'nutrition', label: 'Nutrition', attr: 'vit' },
  { id: 'acting', label: 'Jeu d’acteur', attr: 'cha' },
  { id: 'contenu', label: 'Contenu', attr: 'cha' },
  { id: 'etudes', label: 'Études', attr: 'int' },
  { id: 'finances', label: 'Finances', attr: 'ric' },
  { id: 'vie', label: 'Vie', attr: 'vit' },
]

export interface XpEvent {
  date: string
  xp: number
  attr?: HunterAttribute
  pillar?: Pillar
  /** Action cochée ou séance faite (compte pour la série de jours). */
  action: boolean
}

/** Points gagnés depuis l'activation du Système (l'historique importé ne gonfle pas le niveau). */
export function xpEvents(db: Db, today: string): XpEvent[] {
  const since = db.settings.hunterSince ?? today
  const inRange = (d: string) => d >= since && d <= today
  const out: XpEvent[] = []
  const add = (date: string, xp: number, attr: HunterAttribute, pillar: Pillar, action = false) => out.push({ date, xp, attr, pillar, action })
  const byPillar = (date: string, xp: number, pillar: Pillar) => add(date, xp, PILLARS.find((p) => p.id === pillar)?.attr ?? 'vit', pillar, true)

  for (const l of db.logs) if (inRange(l.date) && logSetCount(l) > 0) add(l.date, 50 + 2 * logHardSets(l), 'for', 'corps', true)
  for (const q of db.quests) {
    if (!isHabit(q)) {
      for (const d of q.completedDates) if (inRange(d)) byPillar(d, q.xpReward, q.pillar)
      continue
    }
    for (const d of Object.keys(q.log ?? {})) {
      const gained = inRange(d) ? habitXp(db, q, d) : 0
      if (gained) byPillar(d, gained, q.pillar)
    }
  }
  for (const t of db.tasks) if (t.done && t.doneAt && inRange(t.doneAt.slice(0, 10))) byPillar(t.doneAt.slice(0, 10), t.xpReward, t.pillar)
  for (const e of actionXp(db)) if (inRange(e.date)) byPillar(e.date, e.xp, e.pillar)
  // Coffre de la quête quotidienne : ni attribut ni pilier, pour ne fausser ni les stats ni l'équilibre de vie.
  for (const [d, chest] of Object.entries(db.dayQuests ?? {})) if (inRange(d)) out.push({ date: d, xp: chest.xp, action: false })
  for (const v of Object.values(db.vegeLogs)) if (inRange(v.date) && v.supplementsTaken.length) add(v.date, 2 * v.supplementsTaken.length, 'vit', 'nutrition')
  for (const c of db.checkpoints) if (inRange(c.date)) add(c.date, 100, c.testId === 'run5k' || c.testId === 'plank' ? 'end' : 'for', 'corps', true)
  // Acting : même base pour tous les formats ; aucun bonus si l'effort vocal est haut (ne jamais pousser au forçage).
  const actingHabits = db.quests.filter((q) => isHabit(q) && q.pillar === 'acting' && q.freq === 'daily')
  for (const l of Object.values(db.actingRoutine.logs)) {
    if (!inRange(l.date) || !(l.validated || l.alexandrins)) continue
    const long = l.format === 'a' || l.format === 'e'
    const own = (l.validated ? 20 + (long && (l.effortScore ?? 0) < 8 ? 5 : 0) : 0) + (l.alexandrins ? 5 : 0)
    // Pas de double paie avec l'habitude « Travail d'acteur » du même jour : seul le plus élevé compte.
    const habit = actingHabits.reduce((a, q) => a + (q.log?.[l.date] !== undefined ? habitXp(db, q, l.date) : 0), 0)
    add(l.date, Math.max(0, own - habit), 'cha', 'acting', !!l.validated)
  }
  // Skincare : petit gain, au plus 6 XP par jour, sans entretenir la série à lui seul.
  for (const l of Object.values(db.lookAndSkincare.logs)) {
    if (!inRange(l.date)) continue
    const gained = (l.morningComplete ? 3 : 0) + (l.eveningComplete ? 3 : 0)
    if (gained) add(l.date, gained, 'vit', 'vie')
  }
  for (const d of Object.values(db.finances.payFirst?.done ?? {})) if (inRange(d)) add(d, 10, 'ric', 'finances', true)
  for (let d = since; d <= today; d = addDays(d, 1)) {
    const day = dailyOf(db, d)
    if (metricDone.pas(db, d)) add(d, 10, 'end', 'corps')
    const cardio = (day.cardio ?? []).reduce((a, c) => a + c.minutes, 0)
    if (cardio) add(d, Math.round(cardio / 2), 'end', 'corps', true)
    if (day.mobility?.length) add(d, 10, 'agi', 'corps', true)
    if (metricDone.sommeil(db, d)) add(d, 10, 'vit', 'vie')
    if (metricDone.proteines(db, d)) add(d, 10, 'vit', 'nutrition')
    if (db.finances.noSpendDays[d]) add(d, 5, 'ric', 'finances', true)
  }
  return out
}

/** XP nécessaire pour passer du niveau n au suivant. */
export const xpForNext = (level: number) => 100 + (level - 1) * 50

export function levelFromXp(xp: number): { level: number; into: number; need: number } {
  let level = 1
  let rest = xp
  while (rest >= xpForNext(level)) rest -= xpForNext(level++)
  return { level, into: rest, need: xpForNext(level) }
}

export const totalXp = (events: XpEvent[]) => events.reduce((a, e) => a + e.xp, 0)

export function attributeScores(events: XpEvent[]): Record<HunterAttribute, { xp: number; level: number }> {
  return Object.fromEntries(
    ATTRIBUTES.map(({ id }) => {
      const xp = events.filter((e) => e.attr === id).reduce((a, e) => a + e.xp, 0)
      return [id, { xp, level: xp ? 1 + Math.floor(Math.sqrt(xp / 25)) : 0 }]
    }),
  ) as Record<HunterAttribute, { xp: number; level: number }>
}

export const dayMode = (db: Db, date: string): DayMode => db.dayModes?.[date]?.mode ?? 'vert'

/** Jours d'affilée avec au moins une action ; aujourd'hui pas encore fait, ou un jour rouge sans action, ne casse pas la série. */
export function streak(events: XpEvent[], today: string, modes: Db['dayModes'] = {}): number {
  const days = new Set(events.filter((e) => e.action).map((e) => e.date))
  let d = days.has(today) ? today : addDays(today, -1)
  let n = 0
  for (; days.has(d) || modes[d]?.mode === 'rouge'; d = addDays(d, -1)) if (days.has(d)) n++
  return n
}

/** Équilibre de vie sur 30 jours : part de l'activité de chaque pilier, rapportée au plus actif. */
export function lifeBalance(events: XpEvent[], today: string): { pillar: string; value: number; xp: number }[] {
  const from = addDays(today, -29)
  const xp = PILLARS.map((p) => events.filter((e) => e.pillar === p.id && e.date >= from).reduce((a, e) => a + e.xp, 0))
  const max = Math.max(...xp)
  return PILLARS.map((p, i) => ({ pillar: p.label, xp: xp[i], value: max ? Math.round((xp[i] / max) * 100) : 0 }))
}

/** Readiness du jour : ton curseur s'il est réglé, sinon le calcul sommeil / énergie. */
export function dayReadiness(db: Db, today: string): { score: number | null; from: 'curseur' | 'calcul' | null } {
  const slider = db.checkins[today]?.battery
  if (slider !== undefined) return { score: slider, from: 'curseur' }
  const score = readiness(db, today).score
  return { score, from: score === null ? null : 'calcul' }
}

/** Briefing déterministe. Douleur et charge élevée passent avant le score (comme le diagnostic de Corps & Récup). */
export function jarvis(db: Db, today: string): string {
  const pain = Object.entries(db.soreness).filter(([, v]) => v?.status === 'douleur').map(([k]) => ZONE_LABEL[k].toLowerCase())
  if (pain.length) return `Douleur signalée (${pain.join(', ')}) : évite le mouvement qui la déclenche, ne force pas, et consulte si elle persiste.`
  if (dayMode(db, today) === 'rouge') return 'Journée rouge : repos ou marche légère, repos vocal. Ta série est protégée. Si un symptôme persiste ou s’aggrave, consulte.'
  if (acwr(db, today).tone === 'red') return 'Charge élevée cette semaine : aucune série en plus aujourd’hui.'
  if (dayMode(db, today) === 'orange') return 'Journée orange : version courte, aucun record, garde de la marge.'
  const { score } = dayReadiness(db, today)
  if (score === null) return 'Je n’ai pas encore ta forme du jour. Règle le curseur d’énergie pour que je calibre la charge.'
  if (score < 60) return 'Readiness < 60 % : bascule en mode Récupération aujourd’hui, garde 1–2 RIR de marge et privilégie les quêtes légères.'
  if (score < 80) return `Readiness ${score} % : suis le plan prévu, sans chercher de record.`
  return `Readiness ${score} % : feu vert. Vise la progression prévue sur tes mouvements principaux.`
}
