// Transition végé 0 → 100 % : seule source des calculs (Statut, Nutrition, briefing).
import type { Db, DietType, TransitionMode } from '../types'
import { addDays, range } from './dates'
import { mondayOf, nutritionOf } from './calc'
import { norm } from './csv'
import { supplementsOf, vegeLogOf } from './vege'

export const DIETS: { id: DietType; label: string }[] = [
  { id: 'omni', label: 'Omni' },
  { id: 'pesco', label: 'Pesco' },
  { id: 'vege', label: 'Végé' },
  { id: 'vegan', label: 'Végan' },
]
// Entiers : les seuils se comparent sans erreur d'arrondi.
const POINTS: Record<TransitionMode, Record<DietType, number>> = {
  vegetarien: { omni: 0, pesco: 50, vege: 100, vegan: 100 },
  vegan: { omni: 0, pesco: 25, vege: 65, vegan: 100 },
}
export type TransitionRank = 'E' | 'D' | 'C' | 'B' | 'A' | 'S'
export const modeOf = (db: Db): TransitionMode => (db.vegeTransition.targetMode === 'vegan' ? 'vegan' : 'vegetarien')
export const windowOf = (db: Db): 14 | 30 => (db.vegeTransition.windowDays === 14 ? 14 : 30)

export type Counts = Record<DietType, number>
const zero = (): Counts => ({ omni: 0, pesco: 0, vege: 0, vegan: 0 })

/** Régime déduit des tags d'une recette ; aucun tag = inconnu. */
export function dietOfTags(tags: string[]): DietType | undefined {
  if (tags.includes('Végan')) return 'vegan'
  if (tags.includes('Végétarien')) return 'vege'
  if (tags.includes('Pescétarien')) return 'pesco'
  return tags.includes('Omnivore') ? 'omni' : undefined
}

export function taggedCounts(db: Db, date: string): Counts {
  const c = zero()
  for (const m of db.meals) if (m.date === date && m.dietType) c[m.dietType]++
  return c
}

/** Sans double comptage : pour chaque type, le plus grand du total noté à la main et des repas étiquetés. */
export function countsOf(db: Db, date: string): Counts {
  const tagged = taggedCounts(db, date)
  const quick = db.vegeTransition.quickMeals[date]
  const out = zero()
  for (const { id } of DIETS) out[id] = Math.max(tagged[id], quick?.[id] ?? 0)
  return out
}

/** Ajoute ou retire un repas noté. Le total ne descend jamais sous les repas étiquetés du jour. */
export function bumpMeal(db: Db, date: string, diet: DietType, delta: 1 | -1): Db {
  const next = Math.max(taggedCounts(db, date)[diet], countsOf(db, date)[diet] + delta)
  const current = db.vegeTransition.quickMeals[date] ?? { date, ...zero() }
  return {
    ...db,
    vegeTransition: { ...db.vegeTransition, quickMeals: { ...db.vegeTransition.quickMeals, [date]: { ...current, date, [diet]: next } } },
  }
}

interface Day {
  date: string
  meals: number
  points: number
  perfect: boolean
}
function dayOf(date: string, c: Counts, mode: TransitionMode): Day {
  const meals = c.omni + c.pesco + c.vege + c.vegan
  const points = DIETS.reduce((s, { id }) => s + c[id] * POINTS[mode][id], 0)
  return { date, meals, points, perfect: meals > 0 && points === meals * 100 }
}

/** Jours avec au moins un repas, du plus récent au plus ancien. */
function loggedDays(db: Db, today: string): Day[] {
  const dates = new Set([...Object.keys(db.vegeTransition.quickMeals), ...db.meals.filter((m) => m.dietType).map((m) => m.date)])
  const mode = modeOf(db)
  return [...dates]
    .filter((d) => d <= today)
    .sort()
    .reverse()
    .map((d) => dayOf(d, countsOf(db, d), mode))
    .filter((d) => d.meals > 0)
}

function summarize(days: Day[], size: number) {
  const win = days.slice(0, size)
  const meals = win.reduce((s, d) => s + d.meals, 0)
  const points = win.reduce((s, d) => s + d.points, 0)
  const complete = win.length >= size
  let rank: TransitionRank | null = null
  if (meals) {
    // Comparaisons sur le total exact ; S exige 100 % sur la fenêtre complète.
    if (points === meals * 100 && complete) rank = 'S'
    else rank = points >= 80 * meals ? 'A' : points >= 60 * meals ? 'B' : points >= 40 * meals ? 'C' : points >= 20 * meals ? 'D' : 'E'
  }
  return { days: win.length, meals, points, complete, rank, pct: meals ? points / meals : null }
}

const NEXT: Record<'E' | 'D' | 'C' | 'B', { rank: TransitionRank; min: number }> = {
  E: { rank: 'D', min: 20 },
  D: { rank: 'C', min: 40 },
  C: { rank: 'B', min: 60 },
  B: { rank: 'A', min: 80 },
}
const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`

/** Ce qu'il manque pour le rang suivant, en simulant de vrais repas ajoutés aujourd'hui. */
function nextStep(days: Day[], size: number, today: string, mode: TransitionMode): { count: number | null; text: string } {
  const { rank } = summarize(days, size)
  if (!rank) return { count: null, text: 'Note un premier repas pour obtenir ton rang.' }
  if (rank === 'S') return { count: 0, text: 'Rang S : 100 % tenu sur toute la fenêtre.' }
  if (rank === 'A') {
    // Les anciens repas doivent sortir de la fenêtre : on compte des jours, pas des repas.
    const broken = days.findIndex((d) => !d.perfect)
    const count = size - (broken === -1 ? days.length : broken)
    return { count, text: `Encore ${plural(count, 'jour')} à 100 % pour le rang S.` }
  }
  const goal = NEXT[rank]
  const diet: DietType = mode === 'vegan' ? 'vegan' : 'vege'
  const current = days[0]?.date === today ? days[0] : null
  const past = current ? days.slice(1) : days
  for (let x = 1; x <= 5000; x++) {
    const boosted: Day = { date: today, meals: (current?.meals ?? 0) + x, points: (current?.points ?? 0) + x * POINTS[mode][diet], perfect: false }
    const s = summarize([boosted, ...past], size)
    if (s.points >= goal.min * s.meals) {
      const word = mode === 'vegan' ? `repas végan${x > 1 ? 's' : ''}` : `repas végétarien${x > 1 ? 's' : ''}`
      return { count: x, text: `Encore ${x} ${word} pour le rang ${goal.rank}.` }
    }
  }
  return { count: null, text: `Continue pour atteindre le rang ${goal.rank}.` }
}

/** Jours d'affilée à 100 %. Aujourd'hui pas encore noté ne casse rien ; un jour passé vide, si. */
function streakOf(days: Day[], today: string): number {
  const byDate = new Map(days.map((d) => [d.date, d]))
  let date = byDate.has(today) ? today : addDays(today, -1)
  let n = 0
  while (byDate.get(date)?.perfect) {
    n++
    date = addDays(date, -1)
  }
  return n
}

export function transitionStats(db: Db, today: string) {
  const size = windowOf(db)
  const mode = modeOf(db)
  const days = loggedDays(db, today)
  const s = summarize(days, size)
  return {
    ...s,
    mode,
    size,
    /** Affichage : jamais arrondi vers le haut (99,6 reste 99). */
    shown: s.pct === null ? null : Math.floor(s.pct),
    next: nextStep(days, size, today, mode),
    streak: streakOf(days, today),
  }
}

const pctOf = (days: Day[]) => {
  const meals = days.reduce((s, d) => s + d.meals, 0)
  return meals ? Math.floor(days.reduce((s, d) => s + d.points, 0) / meals) : null
}

/** 30 jours calendaires pour la frise ; null = rien noté. */
export function heatmap(db: Db, today: string): { date: string; pct: number | null; meals: number }[] {
  const mode = modeOf(db)
  return range(addDays(today, -29), today).map((date) => {
    const d = dayOf(date, countsOf(db, date), mode)
    return { date, meals: d.meals, pct: pctOf([d]) }
  })
}

/** Semaines du lundi au dimanche ; une semaine vide reste un trou. */
export function weeklyCurve(db: Db, today: string, weeks = 8): { week: string; pct: number | null }[] {
  const days = loggedDays(db, today)
  return Array.from({ length: weeks }, (_, i) => {
    const monday = addDays(mondayOf(today), -7 * (weeks - 1 - i))
    const sunday = addDays(monday, 6)
    return { week: monday, pct: pctOf(days.filter((d) => d.date >= monday && d.date <= sunday)) }
  })
}

/** Verrou Athlète : 7 jours complets (aujourd'hui exclu), seulement ceux dont les protéines sont connues (repas ou import). */
export function proteinHold(db: Db, today: string) {
  const days = range(addDays(today, -7), addDays(today, -1)).map((d) => nutritionOf(db, d)).filter((n) => n.known.protein)
  const values = days.map((n) => n.totals.protein)
  return { imported: days.filter((n) => n.source === 'sync').length, days: values.length, avg: values.length ? values.reduce((a, b) => a + b, 0) / values.length : null, target: db.settings.targets.protein }
}

export const NUTRIENTS: { id: string; label: string; match: RegExp; add?: string; food: string }[] = [
  { id: 'b12', label: 'Vitamine B12', match: /\bb ?12\b/, add: 'Vitamine B12', food: 'Aliments enrichis ou complément : les végétaux seuls n’en apportent pas de façon fiable.' },
  // Pas d'ajout en un clic : un complément en fer ne se prend que sur avis médical.
  { id: 'fer', label: 'Fer + Vitamine C', match: /\bfer\b|\bvit(amine)? ?c\b/, food: 'Légumineuses, tofu, avec un fruit ou un légume riche en vitamine C. Fer en complément : sur avis médical seulement.' },
  { id: 'omega', label: 'Oméga-3', match: /omega/, add: 'Oméga-3', food: 'Noix, lin, chia, colza ; l’huile d’algues apporte EPA et DHA.' },
  { id: 'zinc', label: 'Zinc / Calcium', match: /zinc|calcium/, add: 'Zinc / Calcium', food: 'Graines de courge, légumineuses, tofu au calcium, choux, boissons enrichies.' },
]
/** Seuil d'activation du bandeau micronutriments. */
export const NUTRIENTS_FROM = 50

export function nutrientStatus(db: Db, today: string) {
  const catalog = supplementsOf(db)
  const taken = vegeLogOf(db, today).supplementsTaken
  return NUTRIENTS.map((n) => {
    const items = catalog.filter((s) => n.match.test(norm(s.name)))
    const state = items.some((s) => taken.includes(s.id)) ? 'coche' : items.length ? 'liste' : 'absent'
    // Les noms exacts : cocher la vitamine C ne veut pas dire que le fer est pris.
    const names = items.filter((s) => state !== 'coche' || taken.includes(s.id)).map((s) => s.name)
    return { ...n, names, state: state as 'coche' | 'liste' | 'absent' }
  })
}

/** Le repas type du même nom retient le régime, pour ne pas le ré-étiqueter à chaque ajout. */
export function rememberDiet(db: Db, name: string, dietType: DietType | undefined): Db {
  return { ...db, mealLibrary: db.mealLibrary.map((t) => (t.name === name ? { ...t, dietType } : t)) }
}
