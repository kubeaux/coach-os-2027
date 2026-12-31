import type { Db, MealEntry, MealSlot, Recipe, WeekDay } from '../types'
import { addDays, fmtLong, todayStr, weekdayOf } from './dates'
import { avgWeight, dailyOf, dayTotals, fmt, nutritionOf, periodMacros, uid } from './calc'
import { dietOfTags } from './transition'
import { hasFlorent } from './schedule'

export const SLOTS: MealSlot[] = ['petit-dej', 'dejeuner', 'collation', 'diner']
export const SLOT_LABEL: Record<MealSlot, string> = { 'petit-dej': 'Petit-déj', dejeuner: 'Déjeuner', collation: 'Collation', diner: 'Dîner' }
export const DAY_LABEL: Record<WeekDay, string> = { lun: 'Lundi', mar: 'Mardi', mer: 'Mercredi', jeu: 'Jeudi', ven: 'Vendredi', sam: 'Samedi', dim: 'Dimanche' }

export const slotForHour = (h: number): MealSlot => (h < 10 ? 'petit-dej' : h < 15 ? 'dejeuner' : h < 18 ? 'collation' : 'diner')
export const nowTime = () => {
  const d = new Date()
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
export const currentSlot = (): MealSlot => slotForHour(new Date().getHours())

/** Créneau d'un repas : celui saisi, sinon déduit de l'heure, sinon inconnu (repas d'avant la V2). */
export function slotOfMeal(m: MealEntry): MealSlot | null {
  if (m.slot) return m.slot
  if (m.time && /^\d{2}:\d{2}$/.test(m.time)) return slotForHour(Number(m.time.slice(0, 2)))
  return null
}

/** Ordre d'affichage d'une journée : créneau, puis heure. */
export function compareMeals(a: MealEntry, b: MealEntry): number {
  const rank = (m: MealEntry) => {
    const s = slotOfMeal(m)
    return s ? SLOTS.indexOf(s) : SLOTS.length
  }
  return rank(a) - rank(b) || (a.time ?? '').localeCompare(b.time ?? '')
}

export type NewMeal = Pick<MealEntry, 'name' | 'kcal' | 'protein' | 'carbs' | 'fat'> & Partial<Pick<MealEntry, 'photo' | 'slot' | 'recipeId' | 'time' | 'dietType'>>

/** Ajoute un repas à une date (heure et créneau déduits de l'instant présent si on logue aujourd'hui). */
export function logMeal(d: Db, date: string, m: NewMeal): Db {
  const isToday = date === todayStr()
  // Régime explicite, sinon celui des tags de la recette.
  const dietType = m.dietType ?? dietOfTags(d.recipes.find((x) => x.id === m.recipeId)?.tags ?? [])
  const entry: MealEntry = {
    ...m,
    ...(dietType ? { dietType } : {}),
    id: uid(),
    date,
    slot: m.slot ?? (isToday ? currentSlot() : undefined),
    // Un repas logué pour un autre créneau que l'actuel n'a pas d'heure inventée.
    time: m.time ?? (isToday && (!m.slot || m.slot === currentSlot()) ? nowTime() : undefined),
  }
  return { ...d, meals: [...d.meals, entry] }
}

/** Une photo ne doit être effacée du disque que si plus aucun repas ni recette ne l'utilise. */
export function isUrlReferenced(db: Db, url: string, excludeMealId?: string): boolean {
  return db.meals.some((m) => m.id !== excludeMealId && m.photo === url) || db.recipes.some((r) => r.photoUrl === url)
}

export function remaining(db: Db, date: string) {
  const t = db.settings.targets
  const s = dayTotals(db, date)
  return { kcal: t.kcal - s.kcal, protein: t.protein - s.protein, carbs: t.carbs - s.carbs, fat: t.fat - s.fat }
}

// ---------- Recettes de départ (proposées une seule fois, si le catalogue est vide) ----------
const r = (id: string, name: string, kcal: number, protein: number, carbs: number, fat: number, prepMinutes: number, tags: string[], ingredients: string[]): Recipe =>
  ({ id, name, photoUrl: '', kcal, protein, carbs, fat, prepMinutes, tags, ingredients })

export const SEED_RECIPES: Recipe[] = [
  r('seed-bowl-poulet', 'Bowl poulet miel-épicé & patate douce', 550, 52, 60, 11, 30, ['Riche en protéines', 'Meal Prep', 'Post-séance'], [
    '150 g de blanc de poulet cuit', '250 g de patate douce rôtie', '10 g de miel', '5 ml d’huile d’olive', 'Paprika, cumin, piment doux', '60 g de roquette et concombre',
  ]),
  r('seed-skyr-avoine', 'Bol skyr, fruits rouges & avoine', 450, 37, 49, 9, 5, ['Riche en protéines', 'Rapide < 15 min', 'Végétarien'], [
    '250 g de skyr nature (version sans lactose si besoin)', '50 g de flocons d’avoine', '100 g de fruits rouges', '10 g d’amandes',
  ]),
  r('seed-wrap-oeufs', 'Wrap œufs, dinde & pommes de terre rôties', 715, 49, 68, 27, 25, ['Riche en protéines', 'Meal Prep'], [
    '3 œufs brouillés', '100 g de blanc de dinde en tranches', '1 grande tortilla de blé (60 g)', '200 g de pommes de terre rôties', '5 ml d’huile d’olive',
  ]),
  r('seed-poulet-curry', 'Poulet sauce curry-yaourt & riz basmati', 715, 62, 78, 16, 35, ['Riche en protéines', 'Meal Prep', 'Post-séance'], [
    '150 g de blanc de poulet cuit', '250 g de riz basmati cuit', '100 g de yaourt grec sans lactose (ou yaourt soja nature)', 'Curry, oignon, ail', '5 ml d’huile',
  ]),
  r('seed-shaker-dattes', 'Shaker whey & dattes pré-séance', 285, 25, 47, 2, 2, ['Pré-séance', 'Rapide < 15 min'], [
    '30 g de whey isolate (pas de concentrée : lactose)', '3 dattes Medjool (60 g)', '300 ml d’eau',
  ]),
  r('seed-boeuf-haricots', 'Bœuf 5 %, haricots verts & riz', 540, 40, 65, 13, 25, ['Riche en protéines', 'Meal Prep', 'Post-séance'], [
    '150 g de bœuf haché 5 % (cru)', '200 g de riz cuit', '150 g de haricots verts', '5 ml d’huile d’olive', 'Ail, sel, poivre',
  ]),
]

/** Renvoie la base avec les recettes de départ si (et seulement si) le catalogue est vide et n'a jamais été amorcé. */
export function seeded(d: Db): Db | null {
  if (d.settings.recipesSeeded) return null
  if (d.recipes.length > 0) return { ...d, settings: { ...d.settings, recipesSeeded: true } }
  return { ...d, recipes: SEED_RECIPES.map((x) => ({ ...x, tags: [...x.tags], ingredients: [...x.ingredients] })), settings: { ...d.settings, recipesSeeded: true } }
}

export const DIET_FILTERS = ['Tous régimes', 'Végé', 'Végan', 'Omnivore'] as const
/** D'après les tags seulement : une recette sans tag de régime n'est classée nulle part. */
export function recipeMatchesDiet(x: Recipe, f: string): boolean {
  if (f === 'Végan') return x.tags.includes('Végan')
  if (f === 'Végé') return x.tags.includes('Végan') || x.tags.includes('Végétarien')
  if (f === 'Omnivore') return x.tags.includes('Omnivore')
  return true
}

export const RECIPE_FILTERS = ['Tous', 'Riche en protéines', 'Pré-séance', 'Post-séance', 'Rapide < 15 min', 'Meal Prep'] as const
export function recipeMatchesFilter(x: Recipe, f: string): boolean {
  if (f === 'Tous') return true
  if (x.tags.includes(f)) return true
  if (f === 'Riche en protéines') return x.protein >= 35
  if (f === 'Rapide < 15 min') return x.prepMinutes > 0 && x.prepMinutes < 15
  return false
}

// ---------- Soirs de semaine : rien de tardif avant un coucher à 22 h 30 ----------
export const isWeekday = (date: string) => weekdayOf(date) <= 5
/** Dernière heure pour manger : avant le départ au cours, sinon 21 h 30 en semaine ; aucune le week-end. */
export const cutoffOf = (db: Db, date: string): string | null => (hasFlorent(db, date) ? '19:30' : isWeekday(date) ? '21:30' : null)
export const cutoffLabel = (cutoff: string) => cutoff.replace(':', ' h ')
export const afterCutoff = (db: Db, date: string, time: string) => {
  const c = cutoffOf(db, date)
  return c !== null && time >= c
}

// ---------- Coach Nutrition : tout est calculé ici, sur ta machine ----------
export interface CoachAdvice {
  headline: string
  lines: { id: string; text: string; tone: 'ok' | 'warn' | 'info' }[]
  suggestion: Recipe | null
  noSuggestionReason: string | null
}

export function coachAdvice(db: Db, date: string, now = nowTime(), today = todayStr()): CoachAdvice {
  const isToday = date === today
  const t = db.settings.targets
  const left = remaining(db, date)
  const n = nutritionOf(db, date)
  const totals = n.totals
  const lines: CoachAdvice['lines'] = []
  const cutoff = cutoffOf(db, date)
  const late = isToday && afterCutoff(db, date, now)

  // 1) Protéines restantes
  if (n.source === 'sync' && !n.known.protein) {
    lines.push({ id: 'protein', tone: 'info', text: 'Protéines non reçues d’Apple Santé pour ce jour.' })
  } else if (left.protein > 1) {
    lines.push({
      id: 'protein',
      tone: 'info',
      text: late
        ? `Il manque ${fmt(left.protein, 0)} g de protéines, mais plus rien à ajouter après ${cutoffLabel(cutoff!)} : anticipe-les demain.`
        : isToday ? `Encore ${fmt(left.protein, 0)} g de protéines à placer ${cutoff ? `avant ${cutoffLabel(cutoff)}` : 'dans la journée'}.` : `Protéines : ${fmt(totals.protein, 0)} g sur ${fmt(t.protein, 0)} g ce jour-là.`,
    })
  } else {
    lines.push({ id: 'protein', tone: 'ok', text: `Objectif protéines atteint : ${fmt(totals.protein, 0)} g sur ${fmt(t.protein, 0)} g.` })
  }

  // 2) Écart de calories moyen sur 7 jours
  // Sur 7 journées terminées : celle en cours, incomplète, fausserait la moyenne.
  const week = periodMacros(db, addDays(today, -7), addDays(today, -1))
  if (week.avg && week.counts.kcal >= 3) {
    const dev = (week.avg.kcal - t.kcal) / t.kcal
    const pct = Math.round(Math.abs(dev) * 100)
    if (Math.abs(dev) > 0.1) {
      lines.push({
        id: 'gap',
        tone: 'warn',
        text: `Moyenne des 7 derniers jours terminés : ${fmt(week.avg.kcal, 0)} kcal, soit ${pct} % ${dev < 0 ? 'sous' : 'au-dessus de'} ta cible. Ne corrige pas sur un seul jour : regarde la tendance sur 2 semaines.`,
      })
    } else {
      lines.push({ id: 'gap', tone: 'ok', text: `Moyenne des 7 derniers jours terminés : ${fmt(week.avg.kcal, 0)} kcal, dans ta cible (±10 %).` })
    }
  } else {
    lines.push({ id: 'gap', tone: 'info', text: 'Il faut 3 jours de repas saisis pour comparer ta moyenne à la cible.' })
  }

  // 3) Règle des 80 % de repas prévisibles
  const known = new Set([...db.mealLibrary.map((m) => m.name.toLowerCase()), ...db.recipes.map((x) => x.name.toLowerCase())])
  const last7 = db.meals.filter((m) => m.date >= addDays(today, -6) && m.date <= today)
  if (last7.length >= 3) {
    const predictable = last7.filter((m) => !!m.recipeId || known.has(m.name.toLowerCase())).length
    const share = Math.round((predictable / last7.length) * 100)
    lines.push({
      id: 'rule80',
      tone: share >= 80 ? 'ok' : 'info',
      text: `Règle des 80 % : ${share} % de tes repas sur 7 j sont des repas types ou des recettes du catalogue (cible 80 %, le reste = souplesse).`,
    })
  } else {
    lines.push({ id: 'rule80', tone: 'info', text: 'Règle des 80 % : des repas simples, pesés et répétés ; 20 % de souplesse.' })
  }

  // Suggestion issue du catalogue, uniquement pour aujourd'hui
  let suggestion: Recipe | null = null
  let noSuggestionReason: string | null = null
  if (isToday) {
    if (late) {
      noSuggestionReason = `Après ${cutoffLabel(cutoff!)}, pas de nouvelle collation : priorité au sommeil.`
    } else if (db.recipes.length === 0) {
      noSuggestionReason = 'Ajoute des recettes au catalogue pour recevoir une idée adaptée.'
    } else if (n.source === 'sync' && !n.known.kcal) {
      noSuggestionReason = 'Calories non reçues d’Apple Santé : impossible de proposer un plat adapté.'
    } else if (left.kcal < 150) {
      noSuggestionReason = 'Il reste très peu de calories : rien à ajouter, sauf une collation protéinée si tu es en dessous de ta cible.'
    } else {
      const fits = db.recipes
        .filter((x) => x.kcal > 0 && x.kcal <= left.kcal * 1.05 && x.carbs <= Math.max(left.carbs, 0) * 1.2 + 10 && x.fat <= Math.max(left.fat, 0) * 1.3 + 5)
        .sort((a, b) => Math.min(b.protein, Math.max(left.protein, 0)) - Math.min(a.protein, Math.max(left.protein, 0)) || a.kcal - b.kcal)
      suggestion = fits[0] ?? null
      if (!suggestion) noSuggestionReason = 'Aucune recette du catalogue ne rentre dans tes macros restantes : choisis un repas plus léger.'
    }
  }

  const headline = n.source === 'sync' && !n.known.kcal
    ? 'Calories non reçues d’Apple Santé pour ce jour.'
    : late && left.kcal >= 0
    ? `Journée bouclée à ${fmt(totals.kcal, 0)} kcal : on reprend demain, sans compenser ce soir.`
    : n.source === null
    ? isToday ? `Il te reste ${fmt(Math.max(0, left.kcal), 0)} kcal à placer aujourd’hui.` : 'Aucun repas enregistré ce jour-là.'
    : left.kcal < 0
      ? `Tu as dépassé ta cible de ${fmt(-left.kcal, 0)} kcal. Pas de panique : on regarde la moyenne sur 7 jours.`
      : isToday
        ? `Il te reste ${fmt(left.kcal, 0)} kcal et ${n.known.protein || n.source === null ? fmt(Math.max(0, left.protein), 0) : '—'} g de protéines.`
        : `Total du jour : ${fmt(totals.kcal, 0)} kcal et ${n.known.protein ? fmt(totals.protein, 0) : '—'} g de protéines.`
  return { headline, lines, suggestion, noSuggestionReason }
}

/** Texte prêt à coller dans le Projet Claude Pro. */
export function buildNutritionReport(db: Db, date: string): string {
  const t = db.settings.targets
  const tot = dayTotals(db, date)
  const meals = db.meals.filter((m) => m.date === date)
  const n = nutritionOf(db, date)
  const left = remaining(db, date)
  const week = periodMacros(db, addDays(todayStr(), -6), todayStr())
  const water = dailyOf(db, date).water
  const w7 = avgWeight(db, addDays(todayStr(), -6), todayStr())
  const L: string[] = []
  L.push(`# Bilan nutrition — ${fmtLong(date)}`)
  L.push('')
  L.push(`Phase : ${db.settings.phase}`)
  if (n.source === 'sync') L.push('Totaux importés d’Yazio / Apple Santé (les repas listés plus bas ne sont pas additionnés).')
  const got = (k: 'kcal' | 'protein' | 'carbs' | 'fat', v: number) => (n.source === 'sync' && !n.known[k] ? '—' : fmt(v, 0))
  L.push(`Calories : ${got('kcal', tot.kcal)} / ${fmt(t.kcal, 0)} kcal`)
  L.push(`Protéines : ${got('protein', tot.protein)} / ${fmt(t.protein, 0)} g · Glucides : ${got('carbs', tot.carbs)} / ${fmt(t.carbs, 0)} g · Lipides : ${got('fat', tot.fat)} / ${fmt(t.fat, 0)} g`)
  L.push(`Hydratation : ${water === undefined ? 'non renseignée' : `${fmt(water, 2)} / ${fmt(t.water, 1)} L`}`)
  L.push(`Reste : ${got('kcal', left.kcal)} kcal · ${got('protein', left.protein)} g P · ${got('carbs', left.carbs)} g G · ${got('fat', left.fat)} g L`)
  L.push('')
  L.push('## Repas')
  if (!meals.length) L.push('- Aucun repas enregistré')
  for (const m of meals) {
    const s = slotOfMeal(m)
    L.push(`- ${s ? SLOT_LABEL[s] : 'Repas'}${m.time ? ` (${m.time})` : ''} : ${m.name} — ${fmt(m.kcal, 0)} kcal, P ${fmt(m.protein, 0)} g, G ${fmt(m.carbs, 0)} g, L ${fmt(m.fat, 0)} g`)
  }
  L.push('')
  L.push('## Tendance')
  L.push(week.avg ? `Moyenne 7 j (${week.days} j renseignés) : ${fmt(week.avg.kcal, 0)} kcal · P ${fmt(week.avg.protein, 0)} g · G ${fmt(week.avg.carbs, 0)} g · L ${fmt(week.avg.fat, 0)} g` : 'Moyenne 7 j : pas assez de données')
  L.push(`Poids moyen 7 j : ${w7 === null ? 'non renseigné' : `${fmt(w7, 1)} kg`}`)
  return L.join('\n')
}

export const TAG_SUGGESTIONS = ['Riche en protéines', 'Pré-séance', 'Post-séance', 'Rapide < 15 min', 'Meal Prep', 'Végétarien', 'Végan', 'Pescétarien', 'Omnivore']
