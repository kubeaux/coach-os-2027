import { classeLibreFunds } from './classeLibre'
import type { ConditioningSlot, Db, DailyEntry, ExerciseLog, ExerciseTpl, SessionTpl, SetLog, SplitId, WorkoutLog, Goal2027, NutritionSourceId } from '../types'
import { addDays, diffDays, range, weekdayOf } from './dates'

// ---------- Formats ----------
export function fmt(n: number | undefined | null, digits = 1): string {
  if (n === undefined || n === null || Number.isNaN(n)) return '—'
  return n.toLocaleString('fr-FR', { maximumFractionDigits: digits, minimumFractionDigits: 0 })
}

export const round1 = (n: number) => Math.round(n * 10) / 10
export const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n))
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

export function avg(arr: number[]): number | null {
  const a = arr.filter((x) => Number.isFinite(x))
  return a.length ? a.reduce((s, x) => s + x, 0) / a.length : null
}

// ---------- Bloc & semaines ----------
/** 0 = avant le début du bloc ; 1 = première semaine… */
export function weekOf(date: string, blockStart: string): number {
  const d = diffDays(blockStart, date)
  return d < 0 ? 0 : Math.floor(d / 7) + 1
}

export function blockEnd(blockStart: string, weeks: number): string {
  return addDays(blockStart, weeks * 7 - 1)
}

/** RIR cible selon le profil : S1-2 → 3, S3-4 → 2, S5+ → 1–2. */
export function targetRir(week: number): { label: string; max: number; min: number } {
  if (week <= 2) return { label: '3', min: 3, max: 3 }
  if (week <= 4) return { label: '2', min: 2, max: 2 }
  return { label: '1–2', min: 1, max: 2 }
}

export function stepsTarget(db: Db, date: string): number {
  const w = weekOf(date, db.settings.blockStart)
  return w >= 5 ? db.settings.targets.steps : db.settings.targets.stepsPhaseA
}

// ---------- Force ----------
/** Formule d'Epley : charge × (1 + reps / 30). */
export function e1rm(load: number, reps: number): number {
  if (!(load > 0) || !(reps > 0)) return 0
  return round1(load * (1 + reps / 30))
}

// ---------- Programme ----------
export const FOCUS_OPTIONS = [
  'Aucun', 'Haut des pecs', 'Pecs', 'Dos', 'Épaules/Delts', 'Arrière d’épaule',
  'Biceps', 'Triceps', 'Quadris', 'Ischios', 'Mollets', 'Abdos',
]

const FOCUS_GROUPS: Record<string, string> = { 'Haut des pecs': 'pecs', Pecs: 'pecs', Biceps: 'bras', Triceps: 'bras' }
export const focusGroup = (m: string) => FOCUS_GROUPS[m] ?? m
export const isFocused = (ex: ExerciseTpl, focus: string[]) => ex.muscles.some((m) => focus.includes(m))

export const SPLIT_LABELS: Record<SplitId, string> = {
  ul4: 'Upper/Lower 4 jours',
  ul3: 'Upper/Lower 3 jours',
  fb: 'Full Body Circuit (2–3 tours)',
}

export function activeSessions(db: Db): SessionTpl[] {
  return db.program.splits[db.program.split] ?? []
}

export function sessionForDate(db: Db, date: string): SessionTpl | null {
  const wd = weekdayOf(date)
  return activeSessions(db).find((s) => s.weekdays.includes(wd)) ?? null
}

export function nextSession(db: Db, from: string): { session: SessionTpl; date: string } | null {
  for (let i = 0; i < 8; i++) {
    const d = addDays(from, i)
    const s = sessionForDate(db, d)
    if (s) return { session: s, date: d }
  }
  return null
}

/** Semaines complètes (3 séances ou plus) d'affilée depuis le début du bloc : record et série en cours. */
export function phaseAWeeks(db: Db, today: string): { best: number; current: number } {
  const start = db.settings.blockStart
  const days = new Map<number, Set<string>>()
  for (const l of db.logs) {
    const w = weekOf(l.date, start)
    if (w < 1 || !l.exercises.some((e) => e.sets.length)) continue
    days.set(w, (days.get(w) ?? new Set<string>()).add(l.date))
  }
  const now = weekOf(today, start)
  let best = 0
  let current = 0
  for (let w = 1; w <= now; w++) {
    if ((days.get(w)?.size ?? 0) >= 3) best = Math.max(best, ++current)
    else if (w < now) current = 0 // la semaine en cours n'est pas encore ratée
  }
  return { best, current }
}

/** Phase B (4 séances) : 4 semaines complètes de suite, en semaines 1 à 4 ou plus tard. */
export const phaseAComplete = (db: Db, today: string) => phaseAWeeks(db, today).best >= 4

export function recommendedSplit(db: Db, date: string): SplitId {
  const w = weekOf(date, db.settings.blockStart)
  if (db.program.split === 'fb') return 'fb'
  return w >= 5 && phaseAComplete(db, date) ? 'ul4' : 'ul3'
}

// ---------- Historique ----------
export function logsSorted(db: Db): WorkoutLog[] {
  return [...db.logs].sort((a, b) => (a.date === b.date ? a.startedAt.localeCompare(b.startedAt) : a.date.localeCompare(b.date)))
}

/** Dernière performance d'un exercice (même identifiant, sinon même nom). */
export function lastPerformance(db: Db, ex: { id: string; name: string }): { log: WorkoutLog; ex: ExerciseLog } | null {
  const sorted = logsSorted(db).reverse()
  for (const byId of [true, false]) {
    for (const l of sorted) {
      const e = l.exercises.find((x) => (byId ? x.exId === ex.id : x.name === ex.name) && x.sets.length > 0)
      if (e) return { log: l, ex: e }
    }
  }
  return null
}

/** Jours depuis la dernière fois que l'exercice a été fait, sous cet identifiant OU ce nom (0 si jamais fait). */
export function daysSinceExercise(db: Db, ex: { id: string; name: string }, today: string): number {
  const dates = db.logs.filter((l) => l.exercises.some((x) => (x.exId === ex.id || x.name === ex.name) && x.sets.length > 0)).map((l) => l.date)
  return dates.length ? diffDays(dates.sort()[dates.length - 1], today) : 0
}

export function bestE1rm(e: ExerciseLog): number {
  return Math.max(0, ...e.sets.map((s) => s.e1rm))
}

export type SuggestKind = 'first' | 'up' | 'reps' | 'down' | 'pain'

/** Au-delà de ce nombre de jours sans l'exercice, on reprend plus léger. */
const BREAK_DAYS = 21
/** Un cran qui dépasse cette part de la charge est trop brutal : on gagne d'abord des reps en plus. */
const BIG_JUMP = 0.2
const EXTRA_REPS = 3

export interface Suggestion {
  kind: SuggestKind
  text: string
  /** Charge et reps à préremplir (absentes la première fois). */
  load?: number
  reps?: number
}

/** Double progression : haut de la plage sur toutes les séries AU RIR prévu → on monte la charge, sinon +1 rep. */
export function suggest(last: ExerciseLog | undefined, ex: ExerciseTpl, week: number, daysSince = 0): Suggestion {
  const rir = targetRir(week)
  if (!last || last.sets.length === 0) {
    const start = ex.startLoad ? `Départ conseillé : ${ex.startLoad}. ` : ''
    return {
      kind: 'first',
      text: `Première fois. ${start}Choisis une charge qui laisse ${rir.label} rep(s) en réserve sur ${ex.repMin}–${ex.repMax} reps.`,
    }
  }
  // Charge de référence : celle faite sur le plus de séries (à égalité, la plus lourde). Un essai isolé ne compte pas.
  const count = (kg: number) => last.sets.filter((s) => s.load === kg).length
  const load = last.sets.map((s) => s.load).sort((a, b) => count(b) - count(a) || b - a)[0]
  const sets = last.sets.filter((s) => s.load === load)
  const reps = sets.map((s) => s.reps).join(' / ')
  const rirs = sets.map((s) => s.rir)
  const rMin = Math.min(...rirs)
  const rMax = Math.max(...rirs)
  const rirTxt = rMin === rMax ? String(rMin) : `${rMin}–${rMax}`
  const lastTxt = `Dernière fois : ${fmt(load, 2)} kg × ${reps} @${rirTxt} RIR`
  const same = { load, reps: sets[0].reps }
  // Environ -10 %, arrondi au cran de l'exercice ; jamais à zéro (charge minimale : inchangée).
  let back = Math.round((load * 0.9) / ex.increment) * ex.increment
  if (back >= load) back = load - ex.increment
  if (back <= 0) back = load
  const how = back < load ? `reprends à ${fmt(back, 2)} kg` : `reste à ${fmt(load, 2)} kg`
  const lighter = { load: back, reps: ex.repMin }
  if (last.sets.some((s) => s.pain)) {
    return { kind: 'pain', text: `${lastTxt} — douleur signalée : remplace cet exercice, ou ${how} seulement si c’est sans douleur.`, ...lighter }
  }
  if (daysSince > BREAK_DAYS) {
    return { kind: 'down', text: `${lastTxt}, il y a ${daysSince} jours → Après cette coupure, ${how} avec 3 reps en réserve.`, ...lighter }
  }
  if (Math.min(...sets.map((s) => s.reps)) < ex.repMin) {
    return { kind: 'down', text: `${lastTxt} → Charge un peu lourde : ${how} pour rester dans ${ex.repMin}–${ex.repMax} reps.`, ...lighter }
  }
  const enough = sets.length >= Math.min(2, ex.sets)
  if (enough && sets.every((s) => s.reps >= ex.repMax)) {
    if (rMin < rir.min) {
      return { kind: 'reps', text: `${lastTxt} → Haut de la plage, mais trop près de l’échec : refais ${fmt(load, 2)} kg avec RIR ${rir.label} avant de monter.`, ...same }
    }
    const goal = ex.repMax + EXTRA_REPS
    if (load > 0 && ex.increment / load > BIG_JUMP && sets.some((s) => s.reps < goal)) {
      return { kind: 'reps', text: `${lastTxt} → Le cran suivant est trop gros : reste à ${fmt(load, 2)} kg et monte jusqu’à ${goal} reps d’abord.`, ...same }
    }
    return { kind: 'up', text: `${lastTxt} → Passe à ${fmt(load + ex.increment, 2)} kg`, load: load + ex.increment, reps: ex.repMin }
  }
  if (rMin < rir.min) {
    return { kind: 'reps', text: `${lastTxt} → Trop près de l’échec : mêmes reps à ${fmt(load, 2)} kg avec RIR ${rir.label}, sans en ajouter.`, ...same }
  }
  return { kind: 'reps', text: `${lastTxt} → Vise +1 rep à ${fmt(load, 2)} kg`, ...same }
}

/** Exercices avec douleur sur les 2 dernières séances consécutives → kiné. */
export function painAlerts(db: Db): { name: string; twice: boolean; lastDate: string }[] {
  const byName = new Map<string, { date: string; pain: boolean }[]>()
  for (const l of logsSorted(db)) {
    for (const e of l.exercises) {
      if (!e.sets.length) continue
      const arr = byName.get(e.name) ?? []
      arr.push({ date: l.date, pain: e.sets.some((s) => s.pain) })
      byName.set(e.name, arr)
    }
  }
  const out: { name: string; twice: boolean; lastDate: string }[] = []
  for (const [name, arr] of byName) {
    const last = arr[arr.length - 1]
    if (last.pain) out.push({ name, twice: arr.length >= 2 && arr[arr.length - 2].pain, lastDate: last.date })
  }
  return out
}

/** Exercices dont la force baisse sur 2 séances de suite (signal de deload). */
export function declineFlags(db: Db): string[] {
  const byName = new Map<string, number[]>()
  for (const l of logsSorted(db)) {
    for (const e of l.exercises) {
      const b = bestE1rm(e)
      if (b <= 0) continue
      byName.set(e.name, [...(byName.get(e.name) ?? []), b])
    }
  }
  const out: string[] = []
  for (const [name, v] of byName) {
    const n = v.length
    if (n >= 3 && v[n - 1] < v[n - 2] && v[n - 2] < v[n - 3]) out.push(name)
  }
  return out
}

// ---------- Nutrition ----------
export interface Macros {
  kcal: number
  protein: number
  carbs: number
  fat: number
}

export const MACRO_KEYS = ['kcal', 'protein', 'carbs', 'fat'] as const

export function mealTotals(db: Db, date: string): Macros {
  const t: Macros = { kcal: 0, protein: 0, carbs: 0, fat: 0 }
  for (const m of db.meals) {
    if (m.date !== date) continue
    t.kcal += m.kcal
    t.protein += m.protein
    t.carbs += m.carbs
    t.fat += m.fat
  }
  return t
}

/**
 * Source des totaux d'un jour : le choix fait à la main, sinon les repas détaillés, sinon l'import Apple Santé.
 * Jamais la somme des deux. `known` = valeurs réellement connues (un champ non reçu n'est pas 0).
 */
export function nutritionOf(db: Db, date: string) {
  const meals = db.meals.filter((m) => m.date === date)
  const sync = db.nutritionDailySync[date]
  const hasSync = !!sync && MACRO_KEYS.some((k) => sync[k] !== undefined)
  const detailed = meals.some((m) => MACRO_KEYS.some((k) => m[k] > 0))
  const choice = db.nutritionSource[date]
  const source: NutritionSourceId | null =
    choice === 'meals' && meals.length ? 'meals'
      : choice === 'sync' && hasSync ? 'sync'
        : detailed ? 'meals' : hasSync ? 'sync' : meals.length ? 'meals' : null
  const totals: Macros = source === 'sync'
    ? { kcal: sync.kcal ?? 0, protein: sync.protein ?? 0, carbs: sync.carbs ?? 0, fat: sync.fat ?? 0 }
    : mealTotals(db, date)
  const known = Object.fromEntries(MACRO_KEYS.map((k) => [k, source === 'meals' || (source === 'sync' && sync[k] !== undefined)])) as Record<keyof Macros, boolean>
  return { source, totals, known, sync: hasSync ? sync : undefined, meals, both: hasSync && meals.length > 0 }
}

export const dayTotals = (db: Db, date: string): Macros => nutritionOf(db, date).totals

/** Fibres : la saisie manuelle prime, sinon la valeur importée. */
export function fiberOf(db: Db, date: string): { grams: number | undefined; imported: boolean } {
  const manual = db.vegeLogs[date]?.fiberGrams
  if (manual !== undefined) return { grams: manual, imported: false }
  const grams = db.nutritionDailySync[date]?.fiber
  return { grams, imported: grams !== undefined }
}

/** Vrai si le jour a des totaux (repas ou import). */
export const hasNutrition = (db: Db, date: string) => nutritionOf(db, date).source !== null

/** Moyenne des jours d'une période ; chaque valeur ne compte que les jours où elle est connue (NaN si aucun). */
export function periodMacros(db: Db, from: string, to: string): { days: number; avg: Macros | null; counts: Macros } {
  const days = range(from, to).map((d) => nutritionOf(db, d)).filter((n) => n.source !== null)
  const counts: Macros = { kcal: 0, protein: 0, carbs: 0, fat: 0 }
  const sum: Macros = { ...counts }
  for (const n of days) {
    for (const k of MACRO_KEYS) {
      if (!n.known[k]) continue
      sum[k] += n.totals[k]
      counts[k]++
    }
  }
  if (!days.length) return { days: 0, avg: null, counts }
  const avg = Object.fromEntries(MACRO_KEYS.map((k) => [k, sum[k] / counts[k]])) as unknown as Macros
  return { days: days.length, avg, counts }
}

// ---------- Quotidien ----------
export const dailyOf = (db: Db, date: string): DailyEntry => db.daily[date] ?? {}

export interface ReadinessPart {
  label: string
  score: number
  detail: string
  weight: number
}

/**
 * Readiness % = sommeil + énergie au réveil + qualité de nuit + stress + hydratation et calories (veille).
 * Il faut au moins le sommeil ou l'énergie du jour : sans cela, aucun score n'est affiché.
 */
export function readiness(db: Db, date: string): { score: number | null; parts: ReadinessPart[] } {
  const t = db.settings.targets
  const d = dailyOf(db, date)
  const c = db.checkins[date]
  const yesterday = addDays(date, -1)
  const parts: ReadinessPart[] = []
  if (d.sleep !== undefined) {
    parts.push({ label: 'Sommeil', score: clamp(((d.sleep - 4) / Math.max(1, t.sleep - 4)) * 100, 0, 100), detail: `${fmt(d.sleep)} h`, weight: 0.35 })
  }
  const energy = c?.morningEnergy ?? d.fatigue
  if (energy !== undefined) parts.push({ label: 'Énergie au réveil', score: ((energy - 1) / 4) * 100, detail: `${energy} / 5`, weight: 0.3 })
  // Le curseur « Énergie / Readiness » de l'écran Statut prime sur le calcul ; le détail reste affiché.
  const slider = c?.battery
  if (d.sleep === undefined && energy === undefined) return { score: slider ?? null, parts: [] }
  if (c?.sleepQuality !== undefined) parts.push({ label: 'Qualité du sommeil', score: ((c.sleepQuality - 1) / 4) * 100, detail: `${c.sleepQuality} / 5`, weight: 0.15 })
  if (c?.stress !== undefined) parts.push({ label: 'Stress', score: ((5 - c.stress) / 4) * 100, detail: `${c.stress} / 5`, weight: 0.2 })
  const water = dailyOf(db, yesterday).water
  if (water !== undefined) parts.push({ label: 'Hydratation (veille)', score: clamp((water / t.water) * 100, 0, 100), detail: `${fmt(water)} L`, weight: 0.1 })
  if (nutritionOf(db, yesterday).known.kcal) {
    const r = dayTotals(db, yesterday).kcal / t.kcal
    const dev = Math.abs(r - 1)
    parts.push({ label: 'Calories (veille)', score: clamp(dev <= 0.1 ? 100 : 100 - (dev - 0.1) * 250, 0, 100), detail: `${Math.round(r * 100)} % de la cible`, weight: 0.15 })
  }
  const w = parts.reduce((s, p) => s + p.weight, 0)
  return { score: slider ?? Math.round(parts.reduce((s, p) => s + p.score * p.weight, 0) / w), parts }
}

export function weightSeries(db: Db, from: string, to: string): { date: string; weight: number | null; avg7: number | null }[] {
  return range(from, to).map((date) => {
    const w = dailyOf(db, date).weight
    const window = range(addDays(date, -6), date)
      .map((x) => dailyOf(db, x).weight)
      .filter((x): x is number => typeof x === 'number')
    return {
      date,
      weight: typeof w === 'number' ? w : null,
      avg7: window.length >= 2 ? round1(window.reduce((s, x) => s + x, 0) / window.length) : null,
    }
  })
}

export function avgWeight(db: Db, from: string, to: string): number | null {
  return avg(range(from, to).map((d) => dailyOf(db, d).weight).filter((x): x is number => typeof x === 'number'))
}

// ---------- Indicateurs « points » ----------
export const metricDone = {
  muscu: (db: Db, d: string) => db.logs.some((l) => l.date === d && l.exercises.some((e) => e.sets.length > 0)),
  proteines: (db: Db, d: string) => {
    const n = nutritionOf(db, d)
    return n.known.protein && n.totals.protein >= db.settings.targets.protein * 0.9
  },
  pas: (db: Db, d: string) => (dailyOf(db, d).steps ?? 0) >= stepsTarget(db, d),
  sommeil: (db: Db, d: string) => (dailyOf(db, d).sleep ?? 0) >= db.settings.targets.sleep,
  cardio: (db: Db, d: string) => (dailyOf(db, d).cardio?.length ?? 0) > 0,
}

// ---------- Tonnage, séries dures, charge ----------
export const setTonnage = (s: SetLog) => (s.load > 0 && s.reps > 0 ? s.load * s.reps : 0)
export const logTonnage = (l: WorkoutLog) => l.exercises.reduce((a, e) => a + e.sets.reduce((b, s) => b + setTonnage(s), 0), 0)
export const logSetCount = (l: WorkoutLog) => l.exercises.reduce((a, e) => a + e.sets.length, 0)
/** Série « dure » = tenue à la réserve visée par le bloc (RIR de la semaine ou moins). */
export const isHardSet = (s: SetLog, week: number) => s.rir <= targetRir(week).max
export const logHardSets = (l: WorkoutLog) => l.exercises.reduce((a, e) => a + e.sets.filter((s) => isHardSet(s, l.week)).length, 0)
export const logsOn = (db: Db, date: string) => db.logs.filter((l) => l.date === date && logSetCount(l) > 0)
export const dayTonnage = (db: Db, date: string) => logsOn(db, date).reduce((a, l) => a + logTonnage(l), 0)
export const mondayOf = (date: string) => addDays(date, -(weekdayOf(date) - 1))

/** Durée estimée : travail ~45 s par série + repos prévu + 8 min d'échauffement, arrondie à 5 min. */
export function estimateMinutes(s: SessionTpl): number {
  const sec = s.exercises.reduce((a, e) => a + e.sets * (45 + e.restSec), 0)
  return Math.max(10, Math.round((sec / 60 + 8) / 5) * 5)
}
export const sessionSets = (s: SessionTpl) => s.exercises.reduce((a, e) => a + e.sets, 0)
export function findTemplate(db: Db, sessionId: string): SessionTpl | undefined {
  for (const list of Object.values(db.program.splits)) {
    const t = list.find((x) => x.id === sessionId)
    if (t) return t
  }
  return undefined
}

// ---------- Planning (séances + conditionnement) ----------
export type Kind = 'Force' | 'Focus' | 'Cardio' | 'Récup'
export const KIND_COLOR: Record<Kind, string> = { Force: '#74A87F', Focus: '#D48436', Cardio: '#E07C93', Récup: '#A8A498' }
export const sessionKind = (s: SessionTpl, focus: string[]): Kind => (s.exercises.some((e) => isFocused(e, focus)) ? 'Focus' : 'Force')
export const condKind = (c: ConditioningSlot): Kind => (c.intensity === 'Facile' ? 'Récup' : 'Cardio')

export interface PlanItem {
  key: string
  date: string
  type: 'muscu' | 'cond'
  title: string
  kind: Kind
  session?: SessionTpl
  cond?: ConditioningSlot
  exos: number
  sets: number
  minutes: number
  /** Réserve visée (muscu) ou intensité (cardio). */
  effort: string
  done: boolean
}

export function planForDate(db: Db, date: string): PlanItem[] {
  const out: PlanItem[] = []
  const week = weekOf(date, db.settings.blockStart)
  const s = sessionForDate(db, date)
  if (s) {
    out.push({
      key: `${date}-${s.id}`, date, type: 'muscu', title: s.name, kind: sessionKind(s, db.program.focus), session: s,
      exos: s.exercises.length, sets: sessionSets(s), minutes: estimateMinutes(s), effort: `RIR ${targetRir(week).label}`,
      done: logsOn(db, date).length > 0,
    })
  }
  const wd = weekdayOf(date)
  for (const c of db.program.conditioning.filter((x) => x.weekday === wd)) {
    out.push({
      key: `${date}-${c.id}`, date, type: 'cond', title: c.type, kind: condKind(c), cond: c,
      exos: 0, sets: 0, minutes: c.minutes, effort: c.intensity, done: (dailyOf(db, date).cardio?.length ?? 0) > 0,
    })
  }
  return out
}

export const planRange = (db: Db, from: string, days: number): PlanItem[] =>
  Array.from({ length: days }, (_, i) => planForDate(db, addDays(from, i))).flat()

/** Séances à venir (aujourd'hui compris, hors déjà terminées). */
export const upcomingPlan = (db: Db, from: string, horizonDays = 14): PlanItem[] => planRange(db, from, horizonDays).filter((p) => !p.done)

// ---------- Volume hebdomadaire ----------
export interface WeekDayStat {
  date: string
  sets: number
  plannedSets: number
  tonnage: number
}
export function weekStats(db: Db, date: string) {
  const mon = mondayOf(date)
  const days: WeekDayStat[] = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(mon, i)
    const s = sessionForDate(db, d)
    const logs = logsOn(db, d)
    return { date: d, sets: logs.reduce((a, l) => a + logHardSets(l), 0), plannedSets: s ? sessionSets(s) : 0, tonnage: logs.reduce((a, l) => a + logTonnage(l), 0) }
  })
  const plannedSessions = days.filter((d) => d.plannedSets > 0).length
  const doneSessions = days.filter((d) => logsOn(db, d.date).length > 0).length
  return {
    days,
    sets: days.reduce((a, d) => a + d.sets, 0),
    plannedSets: days.reduce((a, d) => a + d.plannedSets, 0),
    tonnage: days.reduce((a, d) => a + d.tonnage, 0),
    plannedSessions,
    doneSessions,
  }
}

/** Ratio charge aiguë (7 j) / chronique (28 j ÷ 4), en tonnage. Null tant qu'il n'y a pas 28 jours d'historique. */
export function acwr(db: Db, date: string): { ratio: number | null; label: string; tone: 'green' | 'amber' | 'red' | 'slate' } {
  const none = { ratio: null, label: 'Pas assez d’historique', tone: 'slate' as const }
  const first = db.logs.filter((l) => logSetCount(l) > 0).map((l) => l.date).sort()[0]
  if (!first || diffDays(first, date) < 27) return none
  const sum = (from: string, to: string) => range(from, to).reduce((a, d) => a + dayTonnage(db, d), 0)
  const chronic = sum(addDays(date, -27), date) / 4
  if (chronic <= 0) return none
  const r = Math.round((sum(addDays(date, -6), date) / chronic) * 100) / 100
  if (r < 0.8) return { ratio: r, label: 'Sous-charge', tone: 'amber' }
  if (r <= 1.3) return { ratio: r, label: 'Optimal', tone: 'green' }
  if (r <= 1.35) return { ratio: r, label: 'Limite haute', tone: 'amber' }
  return { ratio: r, label: 'Charge élevée', tone: 'red' }
}

// ---------- Analyse d'une séance terminée ----------
export function analyzeLog(db: Db, log: WorkoutLog) {
  const sorted = logsSorted(db)
  const idx = sorted.findIndex((l) => l.id === log.id)
  const before = idx >= 0 ? sorted.slice(0, idx) : sorted
  let progressed = 0
  let compared = 0
  const pain: string[] = []
  const rirs: number[] = []
  for (const e of log.exercises) {
    if (!e.sets.length) continue
    rirs.push(...e.sets.map((s) => s.rir))
    if (e.sets.some((s) => s.pain)) pain.push(e.name)
    let prev: ExerciseLog | undefined
    for (let i = before.length - 1; i >= 0 && !prev; i--) {
      prev = before[i].exercises.find((x) => (x.exId === e.exId || x.name === e.name) && x.sets.length > 0)
    }
    if (!prev) continue
    compared++
    const load = Math.max(...e.sets.map((s) => s.load))
    const pLoad = Math.max(...prev.sets.map((s) => s.load))
    const reps = e.sets.reduce((a, s) => a + s.reps, 0)
    const pReps = prev.sets.reduce((a, s) => a + s.reps, 0)
    if (load > pLoad || (load === pLoad && reps > pReps)) progressed++
  }
  const avgRir = avg(rirs)
  const parts: string[] = []
  if (compared === 0) parts.push('Séance de référence : première trace de ces exercices')
  else if (progressed > 0) parts.push(`Double progression validée sur ${progressed} exo${progressed > 1 ? 's' : ''}`)
  else parts.push('Pas de progression cette fois : garde les mêmes charges')
  if (avgRir !== null) parts.push(`RIR moyen ${fmt(avgRir, 1)}`)
  if (pain.length) parts.push(`douleur signalée : ${pain.join(', ')}`)
  // Tendance : tonnage des dernières séances du même type, jusqu'à celle-ci
  const trend = [...before.filter((l) => l.sessionId === log.sessionId && logTonnage(l) > 0).slice(-5), log].map(logTonnage)
  return { text: parts.join(' · '), trend, progressed, pain }
}

export const MOBILITY_ITEMS = [
  { id: 'echauffement', label: 'Échauffement articulaire', detail: '5 min' },
  { id: 'epaules', label: 'Épaules & omoplates', detail: '3 min' },
  { id: 'hanches', label: 'Hanches & chevilles', detail: '3 min' },
  { id: 'dos', label: 'Gainage & bas du dos', detail: '3 min' },
]

/** Valeur d'un objectif : calculée pour ceux repris de l'ancien planner (épargne, poids), saisie sinon. null = pas de donnée. */
export function goalValue(db: Db, g: Goal2027): number | null {
  if (g.auto === 'savings') return db.finances.accounts.length ? classeLibreFunds(db).amount : null
  if (g.auto === 'weight') {
    const last = Object.keys(db.daily).filter((d) => db.daily[d].weight !== undefined).sort().pop()
    return last ? db.daily[last].weight! : null
  }
  return g.current
}
