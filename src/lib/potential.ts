// Potentiel physique naturel : FFMI ajusté (Kouri), Casey Butt (ossature), plage d'incertitude et relevé mensuel.
import type { BodyFatMethod, Db, Measure } from '../types'
import { addDays, diffDays, range } from './dates'
import { bodyweightAt } from './RankEngine'

const IN = 2.54
const LB = 0.45359237

/** Casey Butt 2008 : hauteur, poignet, cheville en pouces ; résultat en livres. */
export const caseyButtLb = (hIn: number, wristIn: number, ankleIn: number, bfPct: number) =>
  Math.pow(hIn, 1.5) * (Math.sqrt(wristIn) / 22.667 + Math.sqrt(ankleIn) / 17.0104) * (bfPct / 224 + 1)
/** Masse maigre maximale estimée (kg). bfPct : masse grasse visée, en %. */
export const maxLeanMass = (heightCm: number, wristCm: number, ankleCm: number, bfPct: number) =>
  caseyButtLb(heightCm / IN, wristCm / IN, ankleCm / IN, bfPct) * LB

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

/** FFMI ajusté à la taille (Kouri 1995 : constante 6,1). */
export const ffmi = (leanKg: number, heightCm: number) => leanKg / Math.pow(heightCm / 100, 2) + 6.1 * (1.8 - heightCm / 100)
/** Réciproque : masse maigre correspondant à un FFMI ajusté. */
export const leanForFfmi = (value: number, heightCm: number) => (value - 6.1 * (1.8 - heightCm / 100)) * Math.pow(heightCm / 100, 2)
export const leanMass = (weightKg: number, bfPct: number) => weightKg * (1 - bfPct / 100)
/** 0 % au départ, 100 % au plafond ; null si le plafond n'est pas au-dessus du départ. */
export const progressPct = (lean: number, start: number, ceiling: number) => (ceiling > start ? ((lean - start) / (ceiling - start)) * 100 : null)
const bounded = (v: number) => Math.min(100, Math.max(0, v))

export const CEILINGS = { probable: 22, optimiste: 24 }
export const bfError = (method: BodyFatMethod) => (method === 'dexa' ? 2 : 4)

/** Plage : les 4 combinaisons (masse grasse ± erreur, plafonds 22 et 24), bornées à 0–100 et arrondies à 5. */
export function potentialRange(weightKg: number, bfPct: number, method: BodyFatMethod, startLean: number, heightCm: number): [number, number] | null {
  const err = bfError(method)
  const values: number[] = []
  for (const bf of [bfPct - err, bfPct + err]) {
    for (const f of [CEILINGS.probable, CEILINGS.optimiste]) {
      const p = progressPct(leanMass(weightKg, bf), startLean, leanForFfmi(f, heightCm))
      if (p === null) return null
      values.push(bounded(p))
    }
  }
  const round5 = (v: number) => Math.round(v / 5) * 5
  return [round5(Math.min(...values)), round5(Math.max(...values))]
}

/** Moyenne des pesées des 7 derniers jours ; null sans aucune pesée. */
export function weight7d(db: Db, today: string): { kg: number; n: number } | null {
  const values = range(addDays(today, -6), today).map((d) => db.daily[d]?.weight).filter((v): v is number => v !== undefined)
  return values.length ? { kg: values.reduce((a, b) => a + b, 0) / values.length, n: values.length } : null
}
export const CHECK_EVERY_DAYS = 30

/** Tout ce que montrent Corps, Statut et le briefing. Après un relevé validé, poids et masse grasse viennent de ce relevé. */
export function potentialState(db: Db, today: string) {
  const bp = db.bodyPotential
  const f = db.frameMeasurements
  const heightCm = f.heightCm && f.heightCm >= 130 && f.heightCm <= 230 ? f.heightCm : 181
  const startLean = leanMass(bp.baselineWeightKg, bp.baselineBodyFatPct)
  const targetLean = leanMass(bp.targetWeightKg, bp.targetBodyFatPct)
  const live = weight7d(db, today)
  const snapshot = bp.monthlySnapshots[bp.monthlySnapshots.length - 1] ?? null
  const used = snapshot
    ? { weight: snapshot.weight7d, bf: snapshot.bfPct, method: snapshot.method }
    : { weight: live?.kg ?? bp.baselineWeightKg, bf: bp.currentBodyFatPct, method: bp.bodyFatMethod }
  const lean = leanMass(used.weight, used.bf)
  const central = progressPct(lean, startLean, targetLean)
  const butt = f.wristCm && f.ankleCm ? maxLeanMass(heightCm, f.wristCm, f.ankleCm, bp.targetBodyFatPct) : null
  return {
    heightCm,
    startLean,
    targetLean,
    lean,
    used,
    snapshot,
    live,
    ffmi: ffmi(lean, heightCm),
    central: central === null ? null : bounded(central),
    range: potentialRange(used.weight, used.bf, used.method, startLean, heightCm),
    probableLean: leanForFfmi(CEILINGS.probable, heightCm),
    optimisticLean: leanForFfmi(CEILINGS.optimiste, heightCm),
    buttLean: butt,
    nextCheckIn: bp.lastPotentialCheckDate ? Math.max(0, CHECK_EVERY_DAYS - diffDays(bp.lastPotentialCheckDate, today)) : 0,
  }
}

/** Le départ n'est confirmé qu'avec 7 pesées sur les 7 jours ; en dessous, la moyenne le remplace mais il reste provisoire. */
export function setBaselineFromAverage(db: Db, today: string): Db {
  const live = weight7d(db, today)
  if (!live) return db
  return { ...db, bodyPotential: { ...db.bodyPotential, baselineWeightKg: Math.round(live.kg * 100) / 100, baselineIsProvisional: live.n < 7 } }
}

/** Fige le relevé du mois (replace : corrige le dernier). Sans pesée sur 7 jours, rien n'est enregistré. */
export function validateMonth(db: Db, today: string, replace = false): Db {
  const live = weight7d(db, today)
  if (!live) return db
  const bp = db.bodyPotential
  // Une correction n'est possible que le jour même : sinon elle effacerait le relevé du mois passé.
  if (replace && bp.monthlySnapshots[bp.monthlySnapshots.length - 1]?.date !== today) return db
  const s = potentialState(db, today)
  const weight = Math.round(live.kg * 100) / 100
  const lm = leanMass(weight, bp.currentBodyFatPct)
  const snapshot = {
    date: today,
    weight7d: weight,
    bfPct: bp.currentBodyFatPct,
    method: bp.bodyFatMethod,
    lmKg: Math.round(lm * 100) / 100,
    ffmiNorm: Math.round(ffmi(lm, s.heightCm) * 100) / 100,
    rangePct: potentialRange(weight, bp.currentBodyFatPct, bp.bodyFatMethod, s.startLean, s.heightCm),
  }
  const history = replace ? bp.monthlySnapshots.slice(0, -1) : bp.monthlySnapshots
  return { ...db, bodyPotential: { ...bp, lastPotentialCheckDate: today, monthlySnapshots: [...history, snapshot] } }
}

/** Tour de taille et ratio épaules / taille : les deux mesurés le même jour. */
export function waistAndRatio(db: Db) {
  const sorted = [...db.measures].sort((a, b) => b.date.localeCompare(a.date))
  const waist = sorted.find((m) => m.waist)
  const both = sorted.find((m) => m.waist && m.shoulders)
  return {
    waist: waist ? { cm: waist.waist!, date: waist.date } : null,
    ratio: both ? { value: both.shoulders! / both.waist!, date: both.date } : null,
  }
}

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
