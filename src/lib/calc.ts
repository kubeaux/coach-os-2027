import type { Db, DailyEntry, ExerciseLog, ExerciseTpl, SessionTpl, SplitId, WorkoutLog } from '../types'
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

/** Phase B (4 séances) conseillée à partir de la semaine 5 si les 12 séances de la phase A sont faites. */
export function phaseAComplete(db: Db): boolean {
  const start = db.settings.blockStart
  const n = db.logs.filter((l) => l.date >= start && weekOf(l.date, start) >= 1 && weekOf(l.date, start) <= 4).length
  return n >= 12
}

export function recommendedSplit(db: Db, date: string): SplitId {
  const w = weekOf(date, db.settings.blockStart)
  if (db.program.split === 'fb') return 'fb'
  return w >= 5 && phaseAComplete(db) ? 'ul4' : 'ul3'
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

export function bestE1rm(e: ExerciseLog): number {
  return Math.max(0, ...e.sets.map((s) => s.e1rm))
}

export type SuggestKind = 'first' | 'up' | 'reps' | 'down' | 'pain'

/** Double progression : haut de la plage sur toutes les séries → on monte la charge, sinon +1 rep. */
export function suggest(last: ExerciseLog | undefined, ex: ExerciseTpl, week: number): { kind: SuggestKind; text: string } {
  const rir = targetRir(week)
  if (!last || last.sets.length === 0) {
    const start = ex.startLoad ? `Départ conseillé : ${ex.startLoad}. ` : ''
    return {
      kind: 'first',
      text: `Première fois. ${start}Choisis une charge qui laisse ${rir.label} rep(s) en réserve sur ${ex.repMin}–${ex.repMax} reps.`,
    }
  }
  const sets = last.sets
  const load = Math.max(...sets.map((s) => s.load))
  const reps = sets.map((s) => s.reps).join(' / ')
  const rirs = sets.map((s) => s.rir)
  const rMin = Math.min(...rirs)
  const rMax = Math.max(...rirs)
  const rirTxt = rMin === rMax ? String(rMin) : `${rMin}–${rMax}`
  const lastTxt = `Dernière fois : ${fmt(load, 2)} kg × ${reps} @${rirTxt} RIR`
  if (sets.some((s) => s.pain)) {
    return { kind: 'pain', text: `${lastTxt} — douleur signalée : allège nettement ou remplace cet exercice.` }
  }
  const enough = sets.length >= Math.min(2, ex.sets)
  if (enough && sets.every((s) => s.reps >= ex.repMax)) {
    return { kind: 'up', text: `${lastTxt} → Passe à ${fmt(load + ex.increment, 2)} kg` }
  }
  if (Math.min(...sets.map((s) => s.reps)) < ex.repMin) {
    return { kind: 'down', text: `${lastTxt} → Charge un peu lourde : allège légèrement pour rester dans ${ex.repMin}–${ex.repMax} reps.` }
  }
  return { kind: 'reps', text: `${lastTxt} → Vise +1 rep à ${fmt(load, 2)} kg` }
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

export function dayTotals(db: Db, date: string): Macros {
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

export const hasMeals = (db: Db, date: string) => db.meals.some((m) => m.date === date)

/** Moyenne des macros sur les jours renseignés d'une période. */
export function periodMacros(db: Db, from: string, to: string): { days: number; avg: Macros | null } {
  const days = range(from, to).filter((d) => hasMeals(db, d))
  if (!days.length) return { days: 0, avg: null }
  const sum = days.reduce((s, d) => {
    const t = dayTotals(db, d)
    return { kcal: s.kcal + t.kcal, protein: s.protein + t.protein, carbs: s.carbs + t.carbs, fat: s.fat + t.fat }
  }, { kcal: 0, protein: 0, carbs: 0, fat: 0 })
  const n = days.length
  return { days: n, avg: { kcal: sum.kcal / n, protein: sum.protein / n, carbs: sum.carbs / n, fat: sum.fat / n } }
}

// ---------- Quotidien ----------
export const dailyOf = (db: Db, date: string): DailyEntry => db.daily[date] ?? {}

export interface ReadinessPart {
  label: string
  score: number
  detail: string
  weight: number
}

/** Readiness % = sommeil + forme ressentie + hydratation + tenue des calories (veille). */
export function readiness(db: Db, date: string): { score: number | null; parts: ReadinessPart[] } {
  const t = db.settings.targets
  const d = dailyOf(db, date)
  const parts: ReadinessPart[] = []
  if (d.sleep !== undefined) {
    parts.push({ label: 'Sommeil', score: clamp(((d.sleep - 4) / (t.sleep - 4)) * 100, 0, 100), detail: `${fmt(d.sleep)} h`, weight: 0.35 })
  }
  if (d.fatigue !== undefined) {
    parts.push({ label: 'Forme ressentie', score: ((d.fatigue - 1) / 4) * 100, detail: `${d.fatigue} / 5`, weight: 0.3 })
  }
  if (d.water !== undefined) {
    parts.push({ label: 'Hydratation', score: clamp((d.water / t.water) * 100, 0, 100), detail: `${fmt(d.water)} L`, weight: 0.15 })
  }
  const yesterday = addDays(date, -1)
  const calDay = hasMeals(db, date) && dayTotals(db, date).kcal > t.kcal * 0.8 ? date : hasMeals(db, yesterday) ? yesterday : null
  if (calDay) {
    const r = dayTotals(db, calDay).kcal / t.kcal
    const dev = Math.abs(r - 1)
    parts.push({
      label: 'Calories tenues',
      score: clamp(dev <= 0.1 ? 100 : 100 - (dev - 0.1) * 250, 0, 100),
      detail: `${Math.round(r * 100)} % de la cible`,
      weight: 0.2,
    })
  }
  if (!parts.length) return { score: null, parts }
  const w = parts.reduce((s, p) => s + p.weight, 0)
  return { score: Math.round(parts.reduce((s, p) => s + p.score * p.weight, 0) / w), parts }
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
  proteines: (db: Db, d: string) => hasMeals(db, d) && dayTotals(db, d).protein >= db.settings.targets.protein * 0.9,
  pas: (db: Db, d: string) => (dailyOf(db, d).steps ?? 0) >= stepsTarget(db, d),
  sommeil: (db: Db, d: string) => (dailyOf(db, d).sleep ?? 0) >= db.settings.targets.sleep,
  cardio: (db: Db, d: string) => (dailyOf(db, d).cardio?.length ?? 0) > 0,
}
