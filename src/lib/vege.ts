// Calculs du traqueur végé. Utilisé par VegeView et le briefing.
import type { Db, MealEntry, Supplement, VegeLog } from '../types'
import { addDays, range } from './dates'
import { mondayOf } from './calc'
import { norm } from './csv'

export const COMMON_PLANTS = [
  'Lentilles', 'Pois chiches', 'Haricots rouges', 'Tofu', 'Edamame', 'Flocons d’avoine', 'Riz', 'Quinoa', 'Pain complet', 'Brocoli', 'Épinards',
  'Carotte', 'Tomate', 'Poivron', 'Courgette', 'Oignon', 'Ail', 'Banane', 'Pomme', 'Fruits rouges', 'Orange', 'Amandes', 'Noix', 'Graines de chia', 'Cacahuètes',
]

const DEFAULT_SUPPLEMENTS: Supplement[] = [
  { id: 'vitd', name: 'Vitamine D', active: true },
  { id: 'magnesium', name: 'Magnésium', active: true },
  { id: 'omega3', name: 'Oméga-3', active: true },
  { id: 'creatine', name: 'Créatine', active: true },
]
/** La liste proposée tant que tu ne l'as pas modifiée. */
export const supplementsOf = (db: Db): Supplement[] =>
  db.settings.supplementsSeeded || db.supplementsCatalog.length ? db.supplementsCatalog : DEFAULT_SUPPLEMENTS

export const vegeTargets = (db: Db) => ({ portionTarget: 5, fiberTarget: 30, plantTarget: 30, ...db.settings.vege })
export const vegeLogOf = (db: Db, date: string): VegeLog => db.vegeLogs[date] ?? { date, plants: [], supplementsTaken: [] }

/** Plantes distinctes du lundi au dimanche : repart à zéro chaque lundi sans rien effacer. */
export function weekPlants(db: Db, date: string): string[] {
  const monday = mondayOf(date)
  const seen = new Map<string, string>()
  for (const d of range(monday, addDays(monday, 6))) for (const p of db.vegeLogs[d]?.plants ?? []) if (!seen.has(norm(p))) seen.set(norm(p), p)
  return [...seen.values()]
}

/** Protéines végétales d'un repas : saisies sur le repas, sinon sur sa recette. null = inconnu (jamais compté comme animal). */
export function plantProteinOf(db: Db, m: MealEntry): number | null {
  if (m.plantProteinG !== undefined) return Math.min(m.plantProteinG, m.protein)
  const r = m.recipeId ? db.recipes.find((x) => x.id === m.recipeId) : undefined
  if (!r) return null
  if (r.plantProteinG !== undefined) return Math.min(r.plantProteinG, m.protein)
  return r.tags.includes('Végan') ? m.protein : null
}

export function proteinSplit(db: Db, date: string): { plant: number; animal: number; unknown: number } {
  const out = { plant: 0, animal: 0, unknown: 0 }
  for (const m of db.meals.filter((x) => x.date === date)) {
    const p = plantProteinOf(db, m)
    if (p === null) out.unknown += m.protein
    else {
      out.plant += p
      out.animal += m.protein - p
    }
  }
  return out
}
