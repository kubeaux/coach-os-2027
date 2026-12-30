// Les 16 muscles de la carte, et la répartition de chaque exercice : primaire = 1, secondaire = 0,5.
import type { Db, ExerciseLog } from '../types'
import { addDays } from './dates'
import { isHardSet, logsOn, weekOf } from './calc'
import { norm } from './csv'

export const MUSCLES = [
  'chest_upper', 'chest', 'front_delts', 'side_delts', 'rear_delts', 'upper_back', 'traps', 'lower_back',
  'biceps', 'triceps', 'forearms', 'abs', 'quads', 'hamstrings', 'glutes', 'calves',
] as const
export type MuscleId = (typeof MUSCLES)[number]

export const MUSCLE_LABEL: Record<MuscleId, string> = {
  chest_upper: 'Haut des pecs', chest: 'Pectoraux', front_delts: 'Deltoïdes avant', side_delts: 'Deltoïdes latéraux',
  rear_delts: 'Deltoïdes arrière', upper_back: 'Haut du dos', traps: 'Trapèzes', lower_back: 'Bas du dos', biceps: 'Biceps',
  triceps: 'Triceps', forearms: 'Avant-bras', abs: 'Abdominaux', quads: 'Quadriceps', hamstrings: 'Ischios', glutes: 'Fessiers', calves: 'Mollets',
}

export type Weights = Partial<Record<MuscleId, number>>

const w = (primary: MuscleId[], secondary: MuscleId[] = []): Weights => ({
  ...Object.fromEntries(secondary.map((m) => [m, 0.5])),
  ...Object.fromEntries(primary.map((m) => [m, 1])),
})

// Ordre important : le premier motif reconnu l'emporte (« leg curl » avant « curl », « pec deck inversé » avant « pec deck »).
const RULES: [RegExp, Weights][] = [
  [/presse a cuisse|leg press|hack squat/, w(['quads'], ['glutes'])],
  [/bulgare|fente|lunge/, w(['quads', 'glutes'], ['hamstrings'])],
  [/leg ext/, w(['quads'])],
  [/leg curl|curl ischio|nordic/, w(['hamstrings'])],
  [/roumain|\brdl\b|jambes tendues/, w(['hamstrings', 'glutes'], ['lower_back'])],
  [/souleve de terre|deadlift/, w(['hamstrings', 'glutes', 'lower_back'], ['traps', 'upper_back', 'forearms'])],
  [/squat/, w(['quads', 'glutes'], ['lower_back'])],
  [/hip thrust|fessier|abduct/, w(['glutes'], ['hamstrings'])],
  [/mollet|calf/, w(['calves'])],
  [/crunch|abdo|releve de jambes|gainage|planche/, w(['abs'])],
  [/lombaire|hyperextension|extension du dos/, w(['lower_back'], ['glutes', 'hamstrings'])],
  [/oiseau|face ?pull|inverse|reverse|arriere d.epaule/, w(['rear_delts'], ['upper_back'])],
  [/elevation.* late|lateral raise/, w(['side_delts'], ['traps'])],
  [/elevation.* front/, w(['front_delts'])],
  [/shrug|haussement/, w(['traps'], ['forearms'])],
  [/poignet|wrist|avant.bras/, w(['forearms'])],
  [/marteau|hammer/, w(['biceps', 'forearms'])],
  [/curl/, w(['biceps'], ['forearms'])],
  [/triceps|pushdown|barre au front/, w(['triceps'])],
  [/developpe incline|incline bench|incline press/, w(['chest_upper'], ['chest', 'front_delts', 'triceps'])],
  [/ecarte.*bas en haut/, w(['chest_upper'], ['chest', 'front_delts'])],
  [/militaire|overhead|\bohp\b|developpe epaules|shoulder press/, w(['front_delts'], ['side_delts', 'triceps', 'traps'])],
  [/\bdips\b/, w(['chest', 'triceps'], ['front_delts'])],
  [/developpe|bench|pompe|chest press/, w(['chest'], ['front_delts', 'triceps'])],
  [/pec deck|ecarte|butterfly/, w(['chest'], ['front_delts'])],
  [/rowing|tirage horizontal/, w(['upper_back'], ['biceps', 'rear_delts', 'traps'])],
  [/tirage|traction|pulldown|pull.?up/, w(['upper_back'], ['biceps', 'forearms'])],
]

const BY_TAG: Record<string, MuscleId> = {
  'Haut des pecs': 'chest_upper', Pecs: 'chest', Dos: 'upper_back', 'Épaules/Delts': 'side_delts', 'Arrière d’épaule': 'rear_delts',
  Biceps: 'biceps', Triceps: 'triceps', Quadris: 'quads', Ischios: 'hamstrings', Mollets: 'calves', Abdos: 'abs',
}

/** Nom d'abord (précis), puis les étiquettes de muscles du programme. {} = exercice non reconnu. */
export function musclesFor(name: string, tags: string[] = []): Weights {
  const n = norm(name)
  const rule = RULES.find(([re]) => re.test(n))
  if (rule) return rule[1]
  return w(tags.map((t) => BY_TAG[t]).filter(Boolean))
}

function tagIndex(db: Db) {
  const map = new Map<string, string[]>()
  for (const list of Object.values(db.program.splits)) {
    for (const s of list) for (const e of s.exercises) map.set(e.id, e.muscles).set(norm(e.name), e.muscles)
  }
  return (e: ExerciseLog) => musclesFor(e.name, map.get(e.exId) ?? map.get(norm(e.name)))
}

const zero = () => Object.fromEntries(MUSCLES.map((m) => [m, 0])) as Record<MuscleId, number>

/** Séries effectives (tenues à la réserve visée) pondérées, sur les `days` jours finissant à `to`. */
export function muscleSets(db: Db, to: string, days: number): Record<MuscleId, number> {
  const out = zero()
  const of = tagIndex(db)
  const from = addDays(to, -(days - 1))
  for (const log of db.logs) {
    if (log.date < from || log.date > to) continue
    const week = log.week || weekOf(log.date, db.settings.blockStart)
    for (const e of log.exercises) {
      const n = e.sets.filter((s) => isHardSet(s, week)).length
      if (!n) continue
      for (const [m, k] of Object.entries(of(e))) out[m as MuscleId] += n * k
    }
  }
  return out
}

/** Repère hebdomadaire pour les muscles absents du programme. */
export const DEFAULT_WEEKLY_SETS = 8

/** Cible hebdomadaire : séries prévues par le programme actif, pondérées ; sinon le repère ci-dessus. */
export function weeklyTargets(db: Db): Record<MuscleId, { sets: number; planned: boolean }> {
  const t = zero()
  for (const s of db.program.splits[db.program.split] ?? []) {
    for (const e of s.exercises) {
      for (const [m, k] of Object.entries(musclesFor(e.name, e.muscles))) t[m as MuscleId] += e.sets * k * s.weekdays.length
    }
  }
  return Object.fromEntries(MUSCLES.map((m) => [m, t[m] > 0 ? { sets: t[m], planned: true } : { sets: DEFAULT_WEEKLY_SETS, planned: false }])) as Record<
    MuscleId,
    { sets: number; planned: boolean }
  >
}

/** Exercices enregistrés qui travaillent un muscle : dernière e1RM et record. */
export function linkedExercises(db: Db, muscle: MuscleId, today: string) {
  const of = tagIndex(db)
  const byName = new Map<string, { name: string; weight: number; last: number; lastDate: string; record: number; recordDate: string }>()
  const logs = db.logs.filter((l) => l.date <= today && logsOn(db, l.date).length).sort((a, b) => a.date.localeCompare(b.date))
  for (const log of logs) {
    for (const e of log.exercises) {
      const weight = of(e)[muscle]
      const best = Math.max(0, ...e.sets.map((s) => s.e1rm))
      if (!weight || !e.sets.length) continue
      const cur = byName.get(e.name) ?? { name: e.name, weight, last: 0, lastDate: '', record: 0, recordDate: '' }
      cur.last = best
      cur.lastDate = log.date
      if (best > cur.record) Object.assign(cur, { record: best, recordDate: log.date })
      byName.set(e.name, cur)
    }
  }
  return [...byName.values()].sort((a, b) => b.weight - a.weight || b.lastDate.localeCompare(a.lastDate))
}
