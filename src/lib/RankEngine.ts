// Rangs E → National. Un rang de force vient uniquement du mouvement correspondant (checkpoint ou série enregistrée) :
// jamais d'une presse, d'une machine ou d'haltères notés « par main ».
import type { Db, Rank } from '../types'
import { addDays, diffDays } from './dates'
import { dailyOf, fmt } from './calc'
import { norm } from './csv'
import { muscleSets, type MuscleId } from './muscles'

export const RANKS: Rank[] = ['E', 'D', 'C', 'B', 'A', 'S', 'National']
export const RANK_COLOR: Record<Rank, string> = {
  E: '#7C8294', D: '#10B981', C: '#7DD3FC', B: '#2563EB', A: '#8B5CF6', S: '#F59E0B', National: '#FF2D55',
}
export const UNRANKED_COLOR = '#262C38'

export type TestId = 'bench' | 'squat' | 'deadlift' | 'ohp' | 'pullup' | 'incline' | 'run5k' | 'plank'
export interface RankTest {
  id: TestId
  label: string
  /** ratio : e1RM / poids de corps ; pullup : (poids + lest) e1RM / poids ; minutes : plus bas = mieux ; secondes : plus haut = mieux. */
  kind: 'ratio' | 'pullup' | 'minutes' | 'seconds'
  /** Seuils D, C, B, A, S, National. */
  thresholds: number[]
  muscles: MuscleId[]
  match?: RegExp
  exclude?: RegExp
  /** Paliers proposés par l'application (les 4 mouvements principaux viennent de ton cahier des charges). */
  proposed?: boolean
}

const NOT_BARBELL = /haltere|\bdb\b|dumbbell|machine|smith|guide|poulie/

export const TESTS: RankTest[] = [
  { id: 'bench', label: 'Développé couché (barre)', kind: 'ratio', thresholds: [0.5, 0.75, 1.25, 1.75, 2.0, 2.25], muscles: ['chest', 'front_delts', 'triceps'], match: /developpe couche|bench press/, exclude: /incline|decline|serre/ },
  { id: 'squat', label: 'Squat (barre)', kind: 'ratio', thresholds: [0.75, 1.0, 1.75, 2.25, 2.5, 2.75], muscles: ['quads', 'glutes'], match: /\bsquat\b/, exclude: /bulgare|hack|goblet|front|belt/ },
  { id: 'deadlift', label: 'Soulevé de terre (barre)', kind: 'ratio', thresholds: [1.0, 1.25, 2.0, 2.5, 3.0, 3.15], muscles: ['hamstrings', 'glutes', 'lower_back', 'traps', 'upper_back'], match: /souleve de terre|deadlift/, exclude: /roumain|\brdl\b|jambes tendues|trap bar/ },
  { id: 'ohp', label: 'Développé militaire (barre)', kind: 'ratio', thresholds: [0.35, 0.5, 0.75, 1.0, 1.2, 1.35], muscles: ['front_delts', 'side_delts'], match: /developpe militaire|overhead press|\bohp\b/ },
  { id: 'pullup', label: 'Tractions strictes / lestées', kind: 'pullup', thresholds: [1.0, 1.2, 1.45, 1.7, 1.95, 2.15], muscles: ['upper_back', 'biceps'], match: /traction|pull.?up/, exclude: /assist|australienne|negati/, proposed: true },
  { id: 'incline', label: 'Développé incliné (barre)', kind: 'ratio', thresholds: [0.4, 0.65, 1.05, 1.5, 1.7, 1.95], muscles: ['chest_upper'], match: /developpe incline|incline bench/, proposed: true },
  { id: 'run5k', label: '5 km (course)', kind: 'minutes', thresholds: [35, 30, 25, 21, 18, 16], muscles: [], proposed: true },
  { id: 'plank', label: 'Gainage (planche)', kind: 'seconds', thresholds: [45, 90, 150, 210, 300, 420], muscles: ['abs'], proposed: true },
]
export const testOf = (id: string) => TESTS.find((t) => t.id === id)

export const thresholdsOf = (db: Db, t: RankTest): number[] => {
  const custom = db.settings.rankStandards?.[t.id]
  return custom?.length === t.thresholds.length ? custom : t.thresholds
}

/** Index dans RANKS. D à S s'atteignent au seuil ; National exige de le dépasser. */
export function rankIndex(t: RankTest, thresholds: number[], value: number): number {
  const lower = t.kind === 'minutes'
  let i = 0
  thresholds.forEach((th, k) => {
    const strict = k === thresholds.length - 1
    const passed = lower ? (strict ? value < th : value <= th) : strict ? value > th : value >= th
    if (passed) i = k + 1
  })
  return i
}

/** Dernière pesée réelle connue à cette date (jamais le poids cible). */
export function bodyweightAt(db: Db, date: string): { kg: number; date: string } | null {
  let best = ''
  for (const d of Object.keys(db.daily)) if (d <= date && d > best && dailyOf(db, d).weight !== undefined) best = d
  return best ? { kg: dailyOf(db, best).weight as number, date: best } : null
}

/** Au-delà, la formule d'Epley surestime : ces séries ne comptent pas pour un rang. */
export const MAX_RANK_REPS = 12
const epley = (load: number, reps: number) => load * (1 + reps / 30)

export interface Attempt {
  date: string
  /** Ratio (ou minutes / secondes). */
  value: number
  e1rm?: number
  load?: number
  reps?: number
  bodyweight?: number
  from: 'checkpoint' | 'séance'
}

function fromSet(t: RankTest, date: string, load: number, reps: number, bw: number, from: Attempt['from']): Attempt | null {
  if (!(reps >= 1) || reps > MAX_RANK_REPS || !(bw > 0)) return null
  const total = t.kind === 'pullup' ? bw + load : load
  if (!(total > 0)) return null
  const e1rm = epley(total, reps)
  return { date, value: e1rm / bw, e1rm, load, reps, bodyweight: bw, from }
}

export function attempts(db: Db, t: RankTest, today: string): Attempt[] {
  const out: Attempt[] = []
  for (const c of db.checkpoints) {
    if (c.testId !== t.id || c.date > today) continue
    if (t.kind === 'minutes' || t.kind === 'seconds') out.push({ date: c.date, value: c.value, from: 'checkpoint' })
    else {
      const a = fromSet(t, c.date, c.load ?? 0, c.reps ?? 0, c.bodyweightKg ?? 0, 'checkpoint')
      if (a) out.push(a)
    }
  }
  if (t.match) {
    for (const log of db.logs) {
      if (log.date > today) continue
      const bw = bodyweightAt(db, log.date)?.kg
      if (!bw) continue
      for (const e of log.exercises) {
        const n = norm(e.name)
        if (!t.match.test(n) || t.exclude?.test(n) || (t.kind !== 'pullup' && NOT_BARBELL.test(n))) continue
        for (const s of e.sets) {
          if (s.pain) continue
          const a = fromSet(t, log.date, s.load, s.reps, bw, 'séance')
          if (a) out.push(a)
        }
      }
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date))
}

/** Fenêtre de réévaluation : à refaire à partir de 8 semaines, périmé à 12. */
export const RETEST_FROM = 56
export const RETEST_LATE = 84

export interface TestStatus {
  test: RankTest
  thresholds: number[]
  /** Meilleure performance des 12 dernières semaines, sinon la dernière connue. */
  current: Attempt | null
  record: Attempt | null
  rank: Rank | null
  daysSince: number | null
  due: 'ok' | 'à réévaluer' | 'en retard' | null
  next: { rank: Rank; threshold: number; text: string } | null
}

const better = (t: RankTest) => (a: Attempt, b: Attempt) => ((t.kind === 'minutes' ? b.value < a.value : b.value > a.value) ? b : a)

export function testStatus(db: Db, test: RankTest, today: string): TestStatus {
  const thresholds = thresholdsOf(db, test)
  const all = attempts(db, test, today)
  if (!all.length) return { test, thresholds, current: null, record: null, rank: null, daysSince: null, due: null, next: null }
  const recent = all.filter((a) => a.date >= addDays(today, -RETEST_LATE))
  const current = recent.length ? recent.reduce(better(test)) : all[all.length - 1]
  const i = rankIndex(test, thresholds, current.value)
  const daysSince = diffDays(all[all.length - 1].date, today)
  return {
    test,
    thresholds,
    current,
    record: all.reduce(better(test)),
    rank: RANKS[i],
    daysSince,
    due: daysSince >= RETEST_LATE ? 'en retard' : daysSince >= RETEST_FROM ? 'à réévaluer' : 'ok',
    next: i < thresholds.length ? { rank: RANKS[i + 1], threshold: thresholds[i], text: gapText(test, current, thresholds[i], i === thresholds.length - 1) } : null,
  }
}

const up = (x: number, step: number) => Math.ceil(x / step - 1e-9) * step

/** Ce qui manque exactement pour le rang suivant, à partir de la meilleure série actuelle. */
export function gapText(t: RankTest, a: Attempt, threshold: number, strict: boolean): string {
  if (t.kind === 'seconds') return `+${up(threshold - a.value + (strict ? 1 : 0), 1)} s`
  if (t.kind === 'minutes') {
    const s = up((a.value - threshold) * 60 + (strict ? 1 : 0), 1)
    return `−${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`
  }
  const bw = a.bodyweight as number
  const reps = a.reps as number
  const load = a.load as number
  const need = threshold * bw + (strict ? 0.01 : 0)
  const base = t.kind === 'pullup' ? bw + load : load
  const kg = up(need / (1 + reps / 30) - base, 0.5)
  const repsNeeded = up((need / base - 1) * 30, 1)
  const parts = [`+${fmt(kg, 1)} kg${t.kind === 'pullup' ? ' de lest' : ''} à ${reps} rep${reps > 1 ? 's' : ''}`]
  if (repsNeeded <= MAX_RANK_REPS && repsNeeded > reps) parts.push(`ou ${repsNeeded} reps à la même charge (+${repsNeeded - reps})`)
  return `${parts.join(' ')} · e1RM visée ${fmt(up(need, 0.5), 1)} kg`
}

// ---------- Rang par muscle ----------
/** Rang provisoire sans test de force : moyenne hebdomadaire de séries effectives sur 4 semaines. */
export const VOLUME_STANDARDS = [2, 5, 8, 11, 14, 18]

export interface MuscleRank {
  rank: Rank | null
  basis: 'force' | 'volume' | null
  status?: TestStatus
  next: { rank: Rank; text: string } | null
  /** Tests qui donneraient un vrai rang de force à ce muscle. */
  tests: RankTest[]
}

export function muscleRanks(db: Db, today: string): Record<MuscleId, MuscleRank> {
  const statuses = TESTS.map((t) => testStatus(db, t, today))
  const sets = muscleSets(db, today, 28)
  return Object.fromEntries(
    (Object.keys(sets) as MuscleId[]).map((m) => {
      const tests = TESTS.filter((t) => t.muscles.includes(m))
      const best = statuses
        .filter((s) => s.rank && s.test.muscles.includes(m))
        .sort((a, b) => RANKS.indexOf(b.rank as Rank) - RANKS.indexOf(a.rank as Rank))[0]
      if (best) {
        const next = best.next ? { rank: best.next.rank, text: `${best.test.label} : ${best.next.text}` } : null
        return [m, { rank: best.rank, basis: 'force', status: best, next, tests } satisfies MuscleRank]
      }
      const weekly = sets[m] / 4
      const last = VOLUME_STANDARDS.length - 1
      let i = 0
      VOLUME_STANDARDS.forEach((th, k) => {
        if (k === last ? weekly > th : weekly >= th) i = k + 1
      })
      const missing = i <= last ? up(VOLUME_STANDARDS[i] * 4 - sets[m] + (i === last ? 0.5 : 0), 0.5) : 0
      const next = i <= last ? { rank: RANKS[i + 1], text: `${fmt(missing, 1)} séries effectives de plus sur les 4 dernières semaines` } : null
      // Aucune série : non classé, mais on dit déjà ce qu'il manque pour le premier palier.
      return [m, { rank: weekly ? RANKS[i] : null, basis: weekly ? 'volume' : null, next, tests } satisfies MuscleRank]
    }),
  ) as Record<MuscleId, MuscleRank>
}

/** Rang global : médiane des rangs de force testés. Null tant qu'aucun test n'existe. */
export function globalRank(db: Db, today: string): { rank: Rank | null; tested: number } {
  const idx = TESTS.map((t) => testStatus(db, t, today).rank)
    .filter((r): r is Rank => r !== null)
    .map((r) => RANKS.indexOf(r))
    .sort((a, b) => a - b)
  return { rank: idx.length ? RANKS[idx[Math.floor((idx.length - 1) / 2)]] : null, tested: idx.length }
}
