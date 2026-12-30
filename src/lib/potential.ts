// Potentiel physique naturel : formules de Casey Butt (ossature) et FFMI ajusté à la taille.
import type { Db, Measure } from '../types'
import { bodyweightAt } from './RankEngine'

const IN = 2.54
const LB = 0.45359237

/** Masse maigre maximale estimée (kg). bfPct : masse grasse visée, en %. */
export function maxLeanMass(heightCm: number, wristCm: number, ankleCm: number, bfPct: number): number {
  const h = heightCm / IN
  return Math.pow(h, 1.5) * (Math.sqrt(wristCm / IN) / 22.667 + Math.sqrt(ankleCm / IN) / 17.0104) * (bfPct / 224 + 1) * LB
}

/**
 * Mensurations de référence (pouces → cm), autour de 8 à 10 % de masse grasse : [poignet, cheville, taille].
 * Coefficients poitrine, cuisse et mollet retrouvés dans une source publique ; bras, avant-bras et cou à vérifier.
 */
export const GIRTHS = [
  { id: 'chest', label: 'Poitrine', k: [1.6817, 1.3759, 0.3314], verified: true },
  { id: 'arm', label: 'Bras', k: [1.2033, 0, 0.1236], verified: false },
  { id: 'forearm', label: 'Avant-bras', k: [0.9626, 0, 0.0989], verified: false },
  { id: 'neck', label: 'Cou', k: [1.1424, 0, 0.1236], verified: false },
  { id: 'thigh', label: 'Cuisse', k: [0, 1.3868, 0.1805], verified: true },
  { id: 'calf', label: 'Mollet', k: [0, 0.9298, 0.121], verified: true },
] as const
export type GirthId = (typeof GIRTHS)[number]['id']

export const girthTarget = (g: (typeof GIRTHS)[number], heightCm: number, wristCm: number, ankleCm: number) =>
  (g.k[0] * (wristCm / IN) + g.k[1] * (ankleCm / IN) + g.k[2] * (heightCm / IN)) * IN

export const FFMI_MARKS = [
  { value: 18.9, label: 'Non entraîné' },
  { value: 21.8, label: 'Athlète compétitif' },
  { value: 24.9, label: 'Haut de fourchette génétique' },
]
export const ffmi = (leanKg: number, heightCm: number) => leanKg / Math.pow(heightCm / 100, 2) + 6.1 * (1.8 - heightCm / 100)

/** Masse grasse et masse maigre actuelles, à partir des bilans de composition. */
export function currentComposition(db: Db, today: string): { bf: number | null; lean: number | null; date: string | null } {
  const scans = db.bodyScans.filter((s) => s.date <= today).sort((a, b) => a.date.localeCompare(b.date))
  const fat = [...scans].reverse().find((s) => s.bodyFatPct !== undefined)
  const leanScan = [...scans].reverse().find((s) => s.leanMassKg !== undefined)
  if (leanScan && (!fat || leanScan.date >= fat.date)) return { bf: fat?.bodyFatPct ?? null, lean: leanScan.leanMassKg as number, date: leanScan.date }
  if (!fat) return { bf: null, lean: null, date: null }
  const bw = bodyweightAt(db, fat.date) ?? bodyweightAt(db, today)
  return { bf: fat.bodyFatPct as number, lean: bw ? bw.kg * (1 - (fat.bodyFatPct as number) / 100) : null, date: fat.date }
}

/** Dernière valeur connue de chaque mensuration ; bras et cuisse = moyenne gauche / droite. */
export function currentGirths(db: Db): Partial<Record<GirthId, { cm: number; date: string }>> {
  const sorted = [...db.measures].sort((a, b) => a.date.localeCompare(b.date))
  const last = (keys: (keyof Omit<Measure, 'date'>)[]) => {
    for (let i = sorted.length - 1; i >= 0; i--) {
      const v = keys.map((k) => sorted[i][k]).filter((x): x is number => x !== undefined)
      if (v.length) return { cm: v.reduce((a, b) => a + b, 0) / v.length, date: sorted[i].date }
    }
    return undefined
  }
  return { chest: last(['chest']), arm: last(['armL', 'armR']), forearm: last(['forearm']), neck: last(['neck']), thigh: last(['thighL', 'thighR']), calf: last(['calf']) }
}

/** Masse maigre estimée maximale et actuelle. Partagé par Statut et « Rangs & Potentiel ». */
export function potentialOf(db: Db, today: string) {
  const f = db.frameMeasurements
  const inRange = (v: number | undefined, min: number, max: number) => v !== undefined && v >= min && v <= max
  const ready = inRange(f.heightCm, 130, 230) && inRange(f.wristCm, 12, 25) && inRange(f.ankleCm, 17, 33)
  const targetBf = inRange(f.targetBodyFatPct, 4, 30) ? (f.targetBodyFatPct as number) : 10
  const comp = currentComposition(db, today)
  return { ready, targetBf, comp, lean: comp.lean, maxLean: ready ? maxLeanMass(f.heightCm!, f.wristCm!, f.ankleCm!, targetBf) : null }
}
