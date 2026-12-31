// Transition végé puis végane : seuls le déjeuner et le dîner comptent. Seule source des calculs (Nutrition, Statut, briefing).
import type { Db, DietType, MainDiet, MainMealDay, MealKey, SafetyKey, VegeTransition } from '../types'
import { addDays, diffDays, range } from './dates'
import { mondayOf, nutritionOf } from './calc'
import { slotOfMeal } from './nutrition'

/** Régimes proposés sur un repas détaillé (le poisson compte comme « omni » dans la transition). */
export const DIETS: { id: DietType; label: string }[] = [
  { id: 'omni', label: 'Omni' },
  { id: 'pesco', label: 'Pesco' },
  { id: 'vege', label: 'Végé' },
  { id: 'vegan', label: 'Végan' },
]
export const MAIN_DIETS: { id: MainDiet; label: string }[] = [
  { id: 'omni', label: 'Omni' },
  { id: 'vege', label: 'Végé' },
  { id: 'vegan', label: 'Végan' },
]
export const MEALS: { id: MealKey; label: string; slot: 'dejeuner' | 'diner' }[] = [
  { id: 'lunch', label: 'Déjeuner', slot: 'dejeuner' },
  { id: 'dinner', label: 'Dîner', slot: 'diner' },
]
export const WINDOW = 28

/** Régime déduit des tags d'une recette ; aucun tag = inconnu. */
export function dietOfTags(tags: string[]): DietType | undefined {
  if (tags.includes('Végan')) return 'vegan'
  if (tags.includes('Végétarien')) return 'vege'
  if (tags.includes('Pescétarien')) return 'pesco'
  return tags.includes('Omnivore') ? 'omni' : undefined
}

/** Le repas type du même nom retient le régime, pour ne pas le ré-étiqueter à chaque ajout. */
export function rememberDiet(db: Db, name: string, dietType: DietType | undefined): Db {
  return { ...db, mealLibrary: db.mealLibrary.map((t) => (t.name === name ? { ...t, dietType } : t)) }
}

/** Un repas principal : la saisie rapide, sinon les repas détaillés de ce créneau qui ont un régime (le moins végétal l'emporte). */
export function mainMealOf(db: Db, date: string, meal: MealKey): { diet: MainDiet; from: 'saisie' | 'repas' } | null {
  const manual = db.vegeTransition.mainMeals[date]?.[meal]
  if (manual) return { diet: manual, from: 'saisie' }
  const slot = MEALS.find((m) => m.id === meal)!.slot
  const tags = db.meals.filter((m) => m.date === date && m.dietType && slotOfMeal(m) === slot).map((m) => m.dietType)
  if (!tags.length) return null
  return { diet: tags.some((t) => t === 'omni' || t === 'pesco') ? 'omni' : tags.includes('vege') ? 'vege' : 'vegan', from: 'repas' }
}

export function setMainMeal(db: Db, date: string, meal: MealKey, diet: MainDiet | null): Db {
  const day: MainMealDay = { ...db.vegeTransition.mainMeals[date], date }
  if (diet) day[meal] = diet
  else delete day[meal]
  const mainMeals = { ...db.vegeTransition.mainMeals }
  if (day.lunch || day.dinner) mainMeals[date] = day
  else delete mainMeals[date]
  return { ...db, vegeTransition: { ...db.vegeTransition, mainMeals } }
}

export interface Adherence {
  total: number
  vege: number
  vegan: number
  /** null = aucun repas noté (on n'affiche jamais 0 % faute de données). */
  vegePct: number | null
  veganPct: number | null
}
/** Adhésion sur les jours [from, to], déjeuners et dîners seulement. */
export function adherenceBetween(db: Db, from: string, to: string): Adherence {
  let total = 0
  let vege = 0
  let vegan = 0
  for (const date of range(from, to)) {
    for (const m of MEALS) {
      const x = mainMealOf(db, date, m.id)
      if (!x) continue
      total++
      if (x.diet !== 'omni') vege++
      if (x.diet === 'vegan') vegan++
    }
  }
  // Arrondi au plus proche, mais 100 % seulement si tout l'est.
  const pct = (n: number) => (!total ? null : n === total ? 100 : Math.min(99, Math.round((n / total) * 100)))
  return { total, vege, vegan, vegePct: pct(vege), veganPct: pct(vegan) }
}
export const adherence = (db: Db, today: string) => adherenceBetween(db, addDays(today, 1 - WINDOW), today)

// ---------- Plan ----------
export type Phase = 'avant' | 'transition-vege' | 'stabilisation' | 'transition-vegan' | 'vegan'
export const PHASE_LABEL: Record<Phase, string> = {
  avant: 'Avant départ',
  'transition-vege': 'Transition végé',
  stabilisation: 'Stabilisation végé',
  'transition-vegan': 'Transition végane',
  vegan: 'Végan établi',
}
/** Repas visés sur 14 (déjeuners + dîners d'une semaine), par palier de 4 semaines. */
export const PALIER_TARGETS = [6, 9, 12]
// Frise : 3 paliers végé, stabilisation, 3 paliers végans, végan établi.
const STEP_OF_PALIER = [0, 1, 2, 4, 5, 6]

/** Dates réellement appliquées : chaque prolongation décale tout ce qui suit, sans réécrire les dates d'origine. */
export function effectiveDates(vt: VegeTransition) {
  const shift = (vt.extensionWeeks || 0) * 7
  return {
    vegStart: vt.vegStartDate,
    vegComplete: addDays(vt.vegCompleteDate, shift),
    veganStart: addDays(vt.veganStartDate, shift),
    veganComplete: addDays(vt.veganCompleteDate, shift),
  }
}

function calendarStep(vt: VegeTransition, today: string): number {
  const d = effectiveDates(vt)
  if (today < d.vegStart) return -1
  if (today < d.vegComplete) return Math.min(2, Math.max(0, Math.floor(diffDays(vt.vegStartDate, addDays(today, -(vt.extensionWeeks || 0) * 7)) / 28)))
  if (today < d.veganStart) return 3
  if (today < d.veganComplete) return 4 + Math.min(2, Math.floor(diffDays(d.veganStart, today) / 28))
  return 7
}

/** Premier jour (effectif) du palier 1 à 6. */
function palierStart(vt: VegeTransition, palier: number): string {
  const shift = (vt.extensionWeeks || 0) * 7
  return palier <= 3 ? addDays(vt.vegStartDate, (palier - 1) * 28 + shift) : addDays(vt.veganStartDate, (palier - 4) * 28 + shift)
}

export interface Plan {
  phase: Phase
  /** Palier en cours (1 à 6), null en dehors des phases de transition. */
  palier: number | null
  /** Semaine de la phase (1 à 12) selon le calendrier, null hors transition. */
  week: number | null
  /** Repas visés sur 14. */
  target: number
  kind: 'vege' | 'vegan'
  /** Le calendrier est plus loin, mais un palier n'est pas validé. */
  held: boolean
}
export function planOf(vt: VegeTransition, today: string): Plan {
  const cal = calendarStep(vt, today)
  const validated = vt.validatedPaliers || 0
  const limit = validated >= 6 ? 7 : STEP_OF_PALIER[validated]
  if (cal < 0) return { phase: 'avant', palier: null, week: null, target: PALIER_TARGETS[0], kind: 'vege', held: false }
  const step = Math.min(cal, limit)
  const held = cal > limit
  if (step === 3) return { phase: 'stabilisation', palier: null, week: null, target: 14, kind: 'vege', held }
  if (step === 7) return { phase: 'vegan', palier: null, week: null, target: 14, kind: 'vegan', held }
  const palier = step < 3 ? step + 1 : step
  const vegan = palier > 3
  const start = palierStart(vt, vegan ? 4 : 1)
  const week = held ? null : Math.max(1, Math.floor(diffDays(start, today) / 7) + 1)
  return { phase: vegan ? 'transition-vegan' : 'transition-vege', palier, week, target: PALIER_TARGETS[(palier - 1) % 3], kind: vegan ? 'vegan' : 'vege', held }
}

/** Protéines : 7 jours complets (aujourd'hui exclu), seulement ceux dont la valeur est connue (repas ou import). */
export function proteinHold(db: Db, today: string) {
  const days = range(addDays(today, -7), addDays(today, -1)).map((d) => nutritionOf(db, d)).filter((n) => n.known.protein)
  const values = days.map((n) => n.totals.protein)
  return {
    imported: days.filter((n) => n.source === 'sync').length,
    days: values.length,
    avg: values.length ? values.reduce((a, b) => a + b, 0) / values.length : null,
    target: db.settings.targets.protein,
    gate: db.vegeTransition.proteinGateG,
  }
}

/** Verrou du prochain palier à valider. Ouvert à partir de sa dernière semaine (la 4e). */
export function gateOf(db: Db, today: string) {
  const vt = db.vegeTransition
  const palier = (vt.validatedPaliers || 0) + 1
  if (palier > 6 || today < addDays(palierStart(vt, palier), 21)) return null
  const a = adherence(db, today)
  const kind: 'vege' | 'vegan' = palier > 3 ? 'vegan' : 'vege'
  const count = kind === 'vegan' ? a.vegan : a.vege
  const target = PALIER_TARGETS[(palier - 1) % 3]
  const p = proteinHold(db, today)
  // Comparaison en entiers : 24/56 vaut exactement 6/14.
  const adherenceOk = a.total > 0 && count * 14 >= target * a.total
  const proteinOk = p.avg !== null && p.avg >= p.gate
  return { palier, kind, target, count, total: a.total, adherenceOk, proteinOk, protein: p, pass: adherenceOk && proteinOk }
}

export function validatePalier(db: Db, today: string): Db {
  const g = gateOf(db, today)
  return g?.pass ? { ...db, vegeTransition: { ...db.vegeTransition, validatedPaliers: g.palier } } : db
}
export function extendPalier(db: Db, today: string): Db {
  const vt = db.vegeTransition
  const palier = (vt.validatedPaliers || 0) + 1
  return { ...db, vegeTransition: { ...vt, extensionWeeks: (vt.extensionWeeks || 0) + 2, extensions: [...vt.extensions, { palier, weeks: 2, at: today }] } }
}
export function cancelExtension(db: Db): Db {
  const vt = db.vegeTransition
  const last = vt.extensions[vt.extensions.length - 1]
  if (!last) return db
  return { ...db, vegeTransition: { ...vt, extensionWeeks: Math.max(0, vt.extensionWeeks - last.weeks), extensions: vt.extensions.slice(0, -1) } }
}

/** Semaines d'affilée à 14/14 végétariens (lundi à dimanche) ; la semaine en cours ne compte qu'une fois complète. */
export function vegeWeeks(db: Db, today: string): number {
  const full = (monday: string) => {
    const a = adherenceBetween(db, monday, addDays(monday, 6))
    return a.total === 14 && a.vege === 14
  }
  let monday = mondayOf(today)
  let n = full(monday) ? 1 : 0
  for (monday = addDays(monday, -7); n < 520 && full(monday); monday = addDays(monday, -7)) n++
  return n
}
export const ESTABLISHED_WEEKS = 12

/** 28 jours pour la frise ; null = rien noté. */
export function heatmap(db: Db, today: string) {
  return range(addDays(today, 1 - WINDOW), today).map((date) => {
    const a = adherenceBetween(db, date, date)
    return { date, meals: a.total, pct: a.vegePct }
  })
}
/** Semaines du lundi au dimanche ; une semaine vide reste un trou. */
export function weeklyCurve(db: Db, today: string, weeks = 12) {
  return Array.from({ length: weeks }, (_, i) => {
    const monday = addDays(mondayOf(today), -7 * (weeks - 1 - i))
    const a = adherenceBetween(db, monday, addDays(monday, 6))
    return { week: monday, vege: a.vegePct, vegan: a.veganPct }
  })
}
/** Anciens compteurs (sans déjeuner/dîner) : conservés, jamais comptés. */
export const legacyDays = (db: Db) => Object.keys(db.vegeTransition.quickMeals).sort()

// ---------- Sécurité nutritionnelle (hors pourcentages) ----------
export const BLOOD_TEST_MAX_DAYS = 183
export function safetyOf(db: Db, today: string) {
  const vt = db.vegeTransition
  const s = vt.nutritionSafety
  const plan = planOf(vt, today)
  const a = adherence(db, today)
  const veganPlan = plan.phase === 'transition-vegan' || plan.phase === 'vegan'
  const veganMostly = a.total > 0 && a.vegan * 100 >= 80 * a.total
  return {
    b12Alert: (veganPlan || veganMostly) && !s.b12,
    bloodAlert: !s.bloodTestDate ? ('absent' as const) : diffDays(s.bloodTestDate, today) > BLOOD_TEST_MAX_DAYS ? ('ancien' as const) : null,
    bloodBefore: effectiveDates(vt).veganStart,
    legumesTarget: veganPlan ? Math.max(120, s.legumesDailyGTarget) : s.legumesDailyGTarget,
  }
}
export const B12_ALERT = 'B12 non cochée alors que tu es en végan (ou presque). Le supplément est obligatoire : vois la posologie avec ton médecin ou ton pharmacien. La spiruline et le nori ne comptent pas.'

// ---------- Assiette et priorités selon le palier (suit planOf : un palier non validé n'avance pas) ----------
export type PlateStage = 'omni' | 'vege' | 'vegan'
export interface PlateFoods { proteines: string; feculents: string; legumes: string; laitage: string }
const COMMON = { feculents: 'Riz ou pâtes complètes, pommes de terre, pain complet, quinoa', legumes: 'Brocoli, carottes, tomates, épinards, fruits de saison' }
export const PLATE_FOODS: Record<PlateStage, PlateFoods> = {
  omni: { ...COMMON, proteines: 'Poulet, œufs, skyr, poisson', laitage: 'Lait, yaourt ou skyr (sans lactose si besoin), ou équivalent végétal enrichi en calcium' },
  vege: { ...COMMON, proteines: 'Œufs, lentilles, pois chiches, tofu, skyr', laitage: 'Lait, yaourt ou fromage (sans lactose si besoin), ou équivalent végétal enrichi en calcium' },
  vegan: { ...COMMON, proteines: 'Tofu, tempeh, seitan, yaourt soja enrichi, lentilles + riz', laitage: 'Boisson ou yaourt soja enrichi en calcium' },
}
export const plateStage = (plan: Plan): PlateStage => (plan.phase === 'avant' ? 'omni' : plan.kind)

export function plateGuide(db: Db, today: string) {
  const plan = planOf(db.vegeTransition, today)
  const stage = plateStage(plan)
  // Ce qui reste au menu pour les repas hors objectif : rien ne bascule d'un coup.
  const others: PlateStage | null = stage === 'omni' || plan.target >= 14 ? null : stage === 'vege' ? 'omni' : 'vege'
  return { plan, stage, foods: PLATE_FOODS[stage], others, otherFoods: others ? PLATE_FOODS[others] : null }
}

const winter = (date: string) => [10, 11, 12, 1, 2, 3].includes(Number(date.slice(5, 7)))

/** Points à surveiller maintenant et pas encore cochés. Ils s'ajoutent palier après palier. */
export function microFocus(db: Db, today: string): { id: SafetyKey; why: string }[] {
  const plan = planOf(db.vegeTransition, today)
  const level = plan.phase === 'avant' ? 0 : plan.phase === 'stabilisation' ? 3 : plan.phase === 'vegan' ? 6 : plan.palier!
  const all: { id: SafetyKey; why: string; on: boolean }[] = [
    { id: 'vitD', why: 'Vitamine D : peu de synthèse par la peau l’hiver à Paris.', on: winter(today) },
    { id: 'ironVitC', why: 'Fer d’origine végétale (non héminique) : associe une source de vitamine C au même repas.', on: level >= 1 },
    { id: 'zincTarget', why: 'Zinc : légumineuses, céréales complètes, graines.', on: level >= 1 },
    { id: 'iodizedSalt', why: 'Iode : sel iodé quand le poisson recule.', on: level >= 2 },
    { id: 'omega3Algae', why: 'Oméga-3 EPA et DHA : huile d’algue quand le poisson recule.', on: level >= 2 },
    { id: 'b12', why: 'Vitamine B12 : supplément obligatoire avant de passer au végan.', on: level >= 3 },
    { id: 'calciumFortified', why: 'Calcium : boissons et yaourts végétaux enrichis quand les laitages sortent.', on: level >= 4 },
  ]
  return all.filter((x) => x.on && !db.vegeTransition.nutritionSafety[x.id]).map(({ id, why }) => ({ id, why }))
}
