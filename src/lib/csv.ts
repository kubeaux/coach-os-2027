import type { Checkin, Db, ExerciseLog, SetLog, Transaction, WorkoutLog } from '../types'
import { patchDaily } from './actions'
import { e1rm, uid, weekOf } from './calc'

// ---------- Lecture CSV ----------
export interface ParsedCsv {
  headers: string[]
  rows: string[][]
  delimiter: string
}

/** Lit un CSV (guillemets, retours à la ligne dans les champs, BOM) et devine le séparateur : , ; ou tabulation. */
export function parseCsv(text: string): ParsedCsv {
  const src = text.replace(/^\uFEFF/, '')
  const firstLine = src.split(/\r?\n/, 1)[0] ?? ''
  const count = (c: string) => {
    let n = 0
    let inQ = false
    for (const ch of firstLine) {
      if (ch === '"') inQ = !inQ
      else if (!inQ && ch === c) n++
    }
    return n
  }
  const cands = [',', ';', '\t']
  const delimiter = cands.reduce((best, c) => (count(c) > count(best) ? c : best), ',')

  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let inQ = false
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (inQ) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"'
          i++
        } else inQ = false
      } else cell += ch
    } else if (ch === '"') inQ = true
    else if (ch === delimiter) {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += ch
  }
  if (cell !== '' || row.length) {
    row.push(cell)
    rows.push(row)
  }
  const clean = rows.filter((r) => r.some((c) => c.trim() !== ''))
  const headers = (clean.shift() ?? []).map((h) => h.trim())
  return { headers, rows: clean.map((r) => headers.map((_, i) => (r[i] ?? '').trim())), delimiter }
}

export const norm = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

// ---------- Correspondance des colonnes ----------
export type SessionField = 'date' | 'workout' | 'exercise' | 'weight' | 'reps' | 'rir' | 'rpe' | 'setType'
export type DailyField = 'date' | 'weight' | 'steps' | 'sleep' | 'water' | 'restingHr' | 'hrv' | 'stress' | 'bodyFat'

export const SESSION_FIELDS: { key: SessionField; label: string; required?: boolean }[] = [
  { key: 'date', label: 'Date', required: true },
  { key: 'exercise', label: 'Exercice', required: true },
  { key: 'weight', label: 'Charge', required: true },
  { key: 'reps', label: 'Répétitions', required: true },
  { key: 'rir', label: 'RIR (reps en réserve)' },
  { key: 'rpe', label: 'RPE (si pas de RIR)' },
  { key: 'workout', label: 'Nom de la séance' },
  { key: 'setType', label: 'Type de série (échauffement…)' },
]

export const DAILY_FIELDS: { key: DailyField; label: string; required?: boolean }[] = [
  { key: 'date', label: 'Date', required: true },
  { key: 'weight', label: 'Poids' },
  { key: 'steps', label: 'Pas' },
  { key: 'sleep', label: 'Sommeil' },
  { key: 'water', label: 'Eau (L)' },
  { key: 'restingHr', label: 'Pouls au repos' },
  { key: 'hrv', label: 'HRV (ms)' },
  { key: 'stress', label: 'Stress' },
  { key: 'bodyFat', label: 'Masse grasse (%)' },
]

// Synonymes : CSV maison FR/EN, Strong, Hevy (comparés après normalisation).
const SESSION_SYN: Record<SessionField, string[]> = {
  date: ['date', 'jour', 'start time', 'workout date', 'date de la seance', 'datetime'],
  workout: ['workout name', 'workout', 'seance', 'nom de la seance', 'title', 'session'],
  exercise: ['exercise name', 'exercise title', 'exercise', 'exercice', 'nom de l exercice', 'mouvement'],
  weight: ['weight', 'weight kg', 'weight lbs', 'weight lb', 'charge', 'charge kg', 'poids', 'load'],
  reps: ['reps', 'repetitions', 'rep', 'nb reps'],
  rir: ['rir', 'reps en reserve', 'reps in reserve'],
  rpe: ['rpe'],
  setType: ['set type', 'type de serie', 'set order'],
}
const DAILY_SYN: Record<DailyField, string[]> = {
  date: ['date', 'jour', 'day', 'start date', 'startdate'],
  weight: ['weight', 'poids', 'weight kg', 'poids kg', 'body weight', 'body mass', 'masse corporelle'],
  steps: ['steps', 'pas', 'step count', 'nombre de pas'],
  sleep: ['sleep', 'sommeil', 'sleep hours', 'heures de sommeil', 'sleep h', 'sommeil h', 'sleep duration', 'duree du sommeil'],
  water: ['water', 'eau', 'hydratation', 'water l', 'eau l'],
  restingHr: ['pouls repos', 'pouls au repos', 'resting heart rate', 'resting hr', 'fc repos', 'frequence cardiaque au repos'],
  hrv: ['hrv ms', 'hrv', 'rmssd', 'vfc', 'heart rate variability'],
  stress: ['stress', 'stress moyen', 'average stress'],
  bodyFat: ['masse grasse pct', 'masse grasse', 'body fat', 'body fat percentage', 'taux de graisse'],
}

export function autoMap<K extends string>(headers: string[], syn: Record<K, string[]>): Record<K, number> {
  const nh = headers.map(norm)
  const out = {} as Record<K, number>
  const used = new Set<number>()
  for (const key of Object.keys(syn) as K[]) {
    const wanted = syn[key].map(norm)
    let idx = nh.findIndex((h, i) => !used.has(i) && wanted.includes(h))
    if (idx < 0) idx = nh.findIndex((h, i) => !used.has(i) && wanted.some((w) => w.length > 3 && h.includes(w)))
    out[key] = idx
    if (idx >= 0) used.add(idx)
  }
  return out
}
export const autoMapSessions = (h: string[]) => autoMap<SessionField>(h, SESSION_SYN)
export const autoMapDaily = (h: string[]) => autoMap<DailyField>(h, DAILY_SYN)

/** Le CSV a-t-il l'air d'un export en livres (colonne « Weight (lbs) ») ? */
export const looksLikeLbs = (headers: string[]) => headers.some((h) => /(^|[^a-z])(lb|lbs|pounds?)([^a-z]|$)/i.test(h))

// ---------- Valeurs ----------
const MONTHS: [string, number][] = [
  ['janv', 1], ['jan', 1], ['fev', 2], ['feb', 2], ['mars', 3], ['mar', 3], ['avr', 4], ['apr', 4], ['mai', 5], ['may', 5],
  ['juin', 6], ['jun', 6], ['juil', 7], ['jul', 7], ['aou', 8], ['aug', 8], ['sep', 9], ['oct', 10], ['nov', 11], ['dec', 12],
]
const monthFromName = (name: string): number | null => {
  const n = norm(name)
  for (const [k, v] of MONTHS) if (n.startsWith(k)) return v
  return null
}

function validDate(y: number, m: number, d: number): string | null {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** Accepte AAAA-MM-JJ (avec heure éventuelle), JJ/MM/AAAA, « 28 Dec 2026, 18:30 », « Dec 28, 2026 ». */
export function parseDate(raw: string): string | null {
  const s = raw.trim()
  if (!s) return null
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)
  if (m) return validDate(+m[1], +m[2], +m[3])
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/)
  if (m) {
    const a = +m[1]
    const b = +m[2]
    return b > 12 && a <= 12 ? validDate(+m[3], a, b) : validDate(+m[3], b, a) // JJ/MM par défaut, MM/JJ si évident
  }
  m = s.match(/^(\d{1,2})\s+([A-Za-zÀ-ÿ.]+)\s+(\d{4})/)
  if (m) {
    const mo = monthFromName(m[2])
    return mo ? validDate(+m[3], mo, +m[1]) : null
  }
  m = s.match(/^([A-Za-zÀ-ÿ.]+)\s+(\d{1,2}),?\s+(\d{4})/)
  if (m) {
    const mo = monthFromName(m[1])
    return mo ? validDate(+m[3], mo, +m[2]) : null
  }
  return null
}

/** « 1 234,5 », « 60.5 kg », « 60,5 » → nombre. */
export function parseNum(raw: string): number | null {
  let s = raw.trim().replace(/\s|\u00a0/g, '')
  if (!s) return null
  s = s.replace(/[a-zA-Z%]+$/, '')
  if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.')
  else if (/^-?\d{1,3}(,\d{3})+\.\d+$/.test(s)) s = s.replace(/,/g, '')
  else s = s.replace(',', '.')
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

/** « 7,5 », « 7h30 », « 7:30 », « 450 » (minutes) → heures. */
export function parseSleep(raw: string): number | null {
  const s = raw.trim().toLowerCase()
  if (!s) return null
  const hm = s.match(/^(\d{1,2})\s*(?:h|:)\s*(\d{1,2})?\s*(?:m|min)?$/)
  if (hm) return +hm[1] + (hm[2] ? +hm[2] / 60 : 0)
  const n = parseNum(s)
  if (n === null) return null
  return n > 24 ? n / 60 : n
}

const LB = 0.45359237
const r2 = (n: number) => Math.round(n * 100) / 100

// ---------- Aperçu commun ----------
export type RowStatus = 'new' | 'dup' | 'conflict' | 'error'
export interface PreviewRow {
  line: number
  status: RowStatus
  date: string
  label: string
  detail: string
  note?: string
}
export interface Counts {
  new: number
  dup: number
  conflict: number
  error: number
}
const countRows = (items: PreviewRow[]): Counts => {
  const c: Counts = { new: 0, dup: 0, conflict: 0, error: 0 }
  for (const i of items) c[i.status]++
  return c
}

// ---------- Séances ----------
export interface SessionOptions {
  lbs: boolean
  defaultRir: number
  skipWarmups: boolean
}

export interface SessionPreview {
  items: PreviewRow[]
  counts: Counts
  logs: WorkoutLog[]
}

const isWarmup = (v: string) => {
  const n = norm(v)
  return n === 'w' || n.includes('warm') || n.includes('echauff')
}

export function previewSessions(db: Db, parsed: ParsedCsv, map: Record<SessionField, number>, opt: SessionOptions): SessionPreview {
  const cell = (r: string[], k: SessionField) => (map[k] >= 0 ? r[map[k]] ?? '' : '')

  // Noms connus : programme + exercices déjà enregistrés → on réutilise le même nom et le même identifiant.
  const known = new Map<string, { id: string; name: string; repMin: number; repMax: number }>()
  const sessionIds = new Map<string, string>()
  for (const k of Object.keys(db.program.splits) as (keyof Db['program']['splits'])[]) {
    for (const s of db.program.splits[k]) {
      sessionIds.set(norm(s.name), s.id)
      for (const e of s.exercises) if (!known.has(norm(e.name))) known.set(norm(e.name), { id: e.id, name: e.name, repMin: e.repMin, repMax: e.repMax })
    }
  }
  for (const l of db.logs) for (const e of l.exercises) if (!known.has(norm(e.name))) known.set(norm(e.name), { id: e.exId, name: e.name, repMin: e.repMin, repMax: e.repMax })

  // Séries déjà présentes (date | exercice | charge | reps), avec multiplicité.
  const existing = new Map<string, number>()
  const key = (date: string, name: string, load: number, reps: number) => `${date}|${norm(name)}|${r2(load)}|${reps}`
  for (const l of db.logs) for (const e of l.exercises) for (const s of e.sets) {
    const k = key(l.date, e.name, s.load, s.reps)
    existing.set(k, (existing.get(k) ?? 0) + 1)
  }

  const items: PreviewRow[] = []
  type Group = { date: string; workout: string; exercises: Map<string, { name: string; sets: SetLog[] }> }
  const groups = new Map<string, Group>()

  parsed.rows.forEach((r, i) => {
    const line = i + 2
    const dateRaw = cell(r, 'date')
    const exRaw = cell(r, 'exercise').trim()
    const date = parseDate(dateRaw)
    const base = { line, date: date ?? dateRaw, label: exRaw || '—' }
    if (!date) return items.push({ ...base, status: 'error', detail: '', note: dateRaw ? `Date illisible (« ${dateRaw} »)` : 'Date manquante' })
    if (!exRaw) return items.push({ ...base, status: 'error', detail: '', note: 'Exercice manquant' })
    if (opt.skipWarmups && map.setType >= 0 && isWarmup(cell(r, 'setType'))) {
      return items.push({ ...base, status: 'error', detail: '', note: 'Série d’échauffement ignorée' })
    }
    let load = parseNum(cell(r, 'weight'))
    const reps = parseNum(cell(r, 'reps'))
    if (load === null) load = 0 // poids du corps
    if (reps === null || reps < 1 || reps > 100) return items.push({ ...base, status: 'error', detail: '', note: 'Répétitions manquantes ou invalides' })
    if (load < 0 || load > 1000) return items.push({ ...base, status: 'error', detail: '', note: 'Charge invalide' })
    if (opt.lbs) load = load * LB
    load = r2(load)
    const nReps = Math.round(reps)

    let rir = opt.defaultRir
    let rirNote = ''
    const rirRaw = parseNum(cell(r, 'rir'))
    const rpeRaw = parseNum(cell(r, 'rpe'))
    if (rirRaw !== null) rir = Math.min(4, Math.max(0, Math.round(rirRaw)))
    else if (rpeRaw !== null) rir = Math.min(4, Math.max(0, Math.round(10 - rpeRaw)))
    else rirNote = `RIR par défaut (${opt.defaultRir})`

    const k = known.get(norm(exRaw))
    const name = k?.name ?? exRaw
    const detail = `${load} kg × ${nReps} @${rir} RIR`
    const dupKey = key(date, name, load, nReps)
    const left = existing.get(dupKey) ?? 0
    if (left > 0) {
      existing.set(dupKey, left - 1)
      return items.push({ ...base, label: name, status: 'dup', detail, note: 'Déjà présente ce jour-là' })
    }
    items.push({ ...base, label: name, status: 'new', detail, note: rirNote || undefined })

    const workout = cell(r, 'workout').trim()
    const gk = `${date}|${norm(workout)}`
    const g = groups.get(gk) ?? { date, workout, exercises: new Map() }
    const ex = g.exercises.get(norm(name)) ?? { name, sets: [] }
    ex.sets.push({ load, reps: nReps, rir, pain: false, e1rm: e1rm(load, nReps) })
    g.exercises.set(norm(name), ex)
    groups.set(gk, g)
  })

  const logs: WorkoutLog[] = [...groups.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((g) => {
      const exercises: ExerciseLog[] = [...g.exercises.values()].map((e) => {
        const k = known.get(norm(e.name))
        return {
          exId: k?.id ?? `import:${norm(e.name).replace(/ /g, '-')}`,
          name: e.name,
          repMin: k?.repMin ?? 8,
          repMax: k?.repMax ?? 12,
          targetSets: e.sets.length,
          sets: e.sets,
        }
      })
      return {
        id: uid(),
        date: g.date,
        sessionId: sessionIds.get(norm(g.workout)) ?? 'import',
        sessionName: g.workout || 'Séance importée',
        week: weekOf(g.date, db.settings.blockStart),
        startedAt: `${g.date}T12:00:00.000Z`,
        endedAt: `${g.date}T12:00:00.000Z`,
        exercises,
        source: 'csv',
      }
    })
  return { items, counts: countRows(items), logs }
}

export function applySessions(db: Db, p: SessionPreview): Db {
  return { ...db, logs: [...db.logs, ...p.logs] }
}

// ---------- Quotidien et biométrie ----------
export interface DailyOptions {
  lbs: boolean
  overwrite: boolean
}
type DailyKey = Exclude<DailyField, 'date'>
export interface DailyPreview {
  items: PreviewRow[]
  counts: Counts
  patches: Record<string, Partial<Record<DailyKey, number>>>
  /** Le fichier note le stress sur 100 : converti en 1 à 5. */
  stressScaled: boolean
}

const DAILY_KEYS: DailyKey[] = ['weight', 'steps', 'sleep', 'water', 'restingHr', 'hrv', 'stress', 'bodyFat']
const DAILY_LABEL: Record<DailyKey, string> = { weight: 'poids', steps: 'pas', sleep: 'sommeil', water: 'eau', restingHr: 'pouls', hrv: 'HRV', stress: 'stress', bodyFat: 'masse grasse' }
const UNIT: Record<DailyKey, string> = { weight: ' kg', steps: ' pas', sleep: ' h', water: ' L', restingHr: ' bpm', hrv: ' ms', stress: ' / 5', bodyFat: ' %' }
const RANGE: Record<DailyKey, [number, number]> = { weight: [30, 300], steps: [0, 100000], sleep: [0, 24], water: [0, 15], restingHr: [30, 140], hrv: [5, 300], stress: [1, 5], bodyFat: [2, 60] }
const fmtVal = (k: DailyKey, v: number) => `${r2(v)}${UNIT[k]}`

function current(db: Db, date: string): Partial<Record<DailyKey, number>> {
  const d = db.daily[date]
  const c = db.checkins[date]
  const scan = db.bodyScans.find((x) => x.date === date && x.bodyFatPct !== undefined)
  const all = { weight: d?.weight, steps: d?.steps, sleep: d?.sleep, water: d?.water, restingHr: c?.restingHr, hrv: c?.hrv, stress: c?.stress, bodyFat: scan?.bodyFatPct }
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined))
}

export function previewDaily(db: Db, parsed: ParsedCsv, map: Record<DailyField, number>, opt: DailyOptions): DailyPreview {
  const cell = (r: string[], k: DailyField) => (map[k] >= 0 ? r[map[k]] ?? '' : '')
  const work: Record<string, Partial<Record<DailyKey, number>>> = {}
  const patches: DailyPreview['patches'] = {}
  const items: PreviewRow[] = []
  // Une seule échelle pour tout le fichier : au-delà de 5, c'est une note sur 100.
  const stressScaled = map.stress >= 0 && parsed.rows.some((r) => (parseNum(cell(r, 'stress')) ?? 0) > 5)

  parsed.rows.forEach((r, i) => {
    const line = i + 2
    const dateRaw = cell(r, 'date')
    const date = parseDate(dateRaw)
    const base = { line, date: date ?? dateRaw, label: 'Journée' }
    if (!date) return items.push({ ...base, status: 'error', detail: '', note: dateRaw ? `Date illisible (« ${dateRaw} »)` : 'Date manquante' })

    const vals: Partial<Record<DailyKey, number>> = {}
    const bad: string[] = []
    for (const f of DAILY_KEYS) {
      if (map[f] < 0) continue
      const raw = cell(r, f)
      if (raw.trim() === '') continue
      let v = f === 'sleep' ? parseSleep(raw) : parseNum(raw)
      if (v === null) { bad.push(`${DAILY_LABEL[f]} illisible`); continue }
      if (f === 'weight' && opt.lbs) v *= LB
      if (f === 'stress' && stressScaled) {
        if (v < 0 || v > 100) { bad.push('stress hors plage'); continue }
        v = Math.min(5, Math.max(1, Math.round(1 + v / 25)))
      }
      v = f === 'steps' || f === 'restingHr' || f === 'stress' ? Math.round(v) : r2(v)
      if (v < RANGE[f][0] || v > RANGE[f][1]) { bad.push(`${DAILY_LABEL[f]} hors plage`); continue }
      vals[f] = v
    }
    const provided = Object.keys(vals) as DailyKey[]
    if (!provided.length) return items.push({ ...base, status: 'error', detail: '', note: bad.length ? bad.join(', ') : 'Aucune valeur sur cette ligne' })

    const cur = work[date] ?? current(db, date)
    const applied: string[] = []
    const dups: string[] = []
    const conflicts: string[] = []
    for (const f of provided) {
      const v = vals[f] as number
      const have = cur[f]
      if (have === undefined) {
        cur[f] = v
        patches[date] = { ...patches[date], [f]: v }
        applied.push(`${DAILY_LABEL[f]} ${fmtVal(f, v)}`)
      } else if (Math.abs(have - v) < 1e-6) dups.push(DAILY_LABEL[f])
      else if (opt.overwrite) {
        cur[f] = v
        patches[date] = { ...patches[date], [f]: v }
        applied.push(`${DAILY_LABEL[f]} ${fmtVal(f, have)} → ${fmtVal(f, v)}`)
      } else conflicts.push(`${DAILY_LABEL[f]} : ${fmtVal(f, have)} déjà enregistré (fichier : ${fmtVal(f, v)})`)
    }
    work[date] = cur
    const notes = [...(dups.length ? [`déjà identique : ${dups.join(', ')}`] : []), ...conflicts, ...bad]
    if (applied.length) items.push({ ...base, status: 'new', detail: applied.join(' · '), note: notes.join(' · ') || undefined })
    else if (conflicts.length) items.push({ ...base, status: 'conflict', detail: '', note: notes.join(' · ') })
    else items.push({ ...base, status: 'dup', detail: provided.map((f) => `${DAILY_LABEL[f]} ${fmtVal(f, vals[f] as number)}`).join(' · '), note: 'Déjà enregistré à l’identique' })
  })
  return { items, counts: countRows(items), patches, stressScaled }
}

export function applyDaily(db: Db, p: DailyPreview): Db {
  let out = db
  for (const [date, patch] of Object.entries(p.patches)) {
    const { weight, steps, sleep, water, restingHr, hrv, stress, bodyFat } = patch
    const daily = Object.fromEntries(Object.entries({ weight, steps, sleep, water }).filter(([, v]) => v !== undefined))
    if (Object.keys(daily).length) out = patchDaily(out, date, daily, 'importe')

    const bio = Object.entries({ restingHr, hrv, stress }).filter((e): e is [string, number] => e[1] !== undefined)
    if (bio.length) {
      const prev = out.checkins[date]
      const c: Checkin = { ...prev, date, source: prev?.source ?? 'importe', updatedAt: new Date().toISOString() }
      c.sources = { ...prev?.sources }
      for (const [k, v] of bio) {
        const key = k as 'restingHr' | 'hrv' | 'stress'
        c[key] = v
        c.sources[key] = 'importe'
        if (key === 'hrv') delete c.hrvMetric
      }
      out = { ...out, checkins: { ...out.checkins, [date]: c } }
    }

    if (bodyFat !== undefined) {
      const old = out.bodyScans.find((x) => x.date === date && x.bodyFatPct !== undefined)
      out = {
        ...out,
        bodyScans: old
          ? out.bodyScans.map((x) => (x === old ? { ...x, bodyFatPct: bodyFat, source: 'importe' } : x))
          : [...out.bodyScans, { id: uid(), date, bodyFatPct: bodyFat, source: 'importe' }],
      }
    }
  }
  return out
}

// ---------- Modèles de CSV ----------
export const TEMPLATE_SESSIONS = `date,seance,exercice,charge,reps,rir
2027-01-04,Lower A,Presse à cuisses,80,10,3
2027-01-04,Lower A,Presse à cuisses,80,9,3
2027-01-04,Lower A,Leg curl,35,12,3
`
export const TEMPLATE_DAILY = `date,sommeil_h,pas,pouls_repos,hrv_ms,stress,poids_kg,masse_grasse_pct
`

// ---------- Relevés bancaires (porté du Planner 2027) ----------
/** UTF-8, sinon Windows-1252 (exports de banques françaises). */
export function decodeText(buffer: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch {
    return new TextDecoder('windows-1252').decode(buffer)
  }
}

const BANK_DATES = ['date', 'date operation', 'date de l operation', 'date d operation', 'dateop', 'date de comptabilisation', 'jour']

/** Ignore les lignes placées avant les en-têtes (nom du compte, solde…). */
export function parseBankCsv(text: string): ParsedCsv {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  const header = lines.slice(0, 10).findIndex((l) => {
    const cells = l.split(/[;,\t]/)
    return cells.length > 1 && cells.some((c) => BANK_DATES.includes(norm(c)))
  })
  return parseCsv(lines.slice(Math.max(0, header)).join('\n'))
}

/** « 1 234,56 », « 1.234,56 », « -12,50 € », « (8.00) ». Un séparateur suivi de 3 chiffres = milliers. */
const cleanAmount = (raw: string) => raw.replace(/[\s€$]|EUR/gi, '').replace(/−/g, '-')

/** « 12.500 » : douze mille cinq cents ou douze euros cinquante ? On le signale. */
export const isAmbiguousAmount = (raw: string) => /^\d{1,3}[.,]\d{3}$/.test(cleanAmount(raw).replace(/^\((.*)\)$/, '$1').replace(/^[+-]/, ''))

export function parseAmount(raw: string): number | null {
  let s = cleanAmount(raw)
  let sign = 1
  if (/^\(.*\)$/.test(s)) {
    sign = -1
    s = s.slice(1, -1)
  }
  if (/^[+-]/.test(s)) {
    if (s[0] === '-') sign = -sign
    s = s.slice(1)
  }
  if (!/^\d[\d.,]*$/.test(s)) return null
  const last = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'))
  const decimals = last < 0 ? 0 : s.length - last - 1
  const isDecimal = last >= 0 && decimals <= 2
  const whole = isDecimal ? s.slice(0, last) : s
  if (!isDecimal && last >= 0 && /^0\d*[.,]/.test(s)) return null // « 0,500 » n'est pas 500
  if (/[.,]/.test(whole) && !/^\d{1,3}([.,]\d{3})+$/.test(whole)) return null
  if (last >= 0 && !isDecimal && decimals !== 3) return null
  const n = Number(whole.replace(/[.,]/g, '') + (isDecimal ? `.${s.slice(last + 1)}` : ''))
  return Number.isFinite(n) ? sign * n : null
}

export interface BankMapping {
  date: number
  label: number
  amount: number
  category: number
  debit: number
  credit: number
}

const findColumn = (headers: string[], names: string[]) => headers.findIndex((h) => names.includes(norm(h.replace(/\s*\(.*\)$/, ''))))

export const guessBankMapping = (headers: string[]): BankMapping => ({
  date: findColumn(headers, BANK_DATES),
  label: findColumn(headers, ['libelle', 'label', 'description', 'intitule', 'libelle operation', 'libelle simplifie', 'nom']),
  amount: findColumn(headers, ['montant', 'amount', 'somme', 'montant eur']),
  category: findColumn(headers, ['categorie', 'category']),
  debit: findColumn(headers, ['debit']),
  credit: findColumn(headers, ['credit']),
})

export interface BankRow {
  line: number
  error?: string
  duplicate: boolean
  ambiguous: boolean
  date: string
  label: string
  amount: number
  type: Transaction['type']
  category: string
  unknownCategory: string
}

const txKey = (date: string, amount: number, label: string) => `${date}|${Math.round(Math.abs(amount) * 100)}|${norm(label)}`

export function bankRows(csv: ParsedCsv, map: BankMapping, positiveIs: 'depense' | 'revenu', existing: Transaction[], categories: string[]) {
  const cell = (row: string[], i: number) => (i >= 0 ? (row[i] ?? '') : '')
  const signedAmount = (row: string[]) => {
    if (map.amount >= 0) return parseAmount(cell(row, map.amount))
    const debit = parseAmount(cell(row, map.debit))
    if (debit) return -Math.abs(debit)
    const credit = parseAmount(cell(row, map.credit))
    return credit ? Math.abs(credit) : null
  }
  const hasNegative = map.amount < 0 || csv.rows.some((r) => (signedAmount(r) ?? 0) < 0)

  // On compte les occurrences : deux cafés identiques le même jour sont légitimes.
  const known = new Map<string, number>()
  for (const t of existing) {
    const k = txKey(t.date, t.amount, t.label)
    known.set(k, (known.get(k) ?? 0) + 1)
  }

  const rows = csv.rows.map((row, i): BankRow => {
    // Certaines banques écrivent l'année sur deux chiffres (28/12/26).
    const date = parseDate(cell(row, map.date).replace(/^(\d{1,2}[/.-]\d{1,2}[/.-])(\d{2})$/, '$120$2'))
    const amount = signedAmount(row)
    const used = map.amount >= 0 ? map.amount : parseAmount(cell(row, map.debit)) ? map.debit : map.credit
    const label = cell(row, map.label)
    const raw = cell(row, map.category)
    const match = categories.find((c) => norm(c) === norm(raw))
    const savings = ['epargne', 'savings'].includes(norm(raw))
    let type: Transaction['type'] = hasNegative ? ((amount ?? 0) < 0 ? 'depense' : 'revenu') : positiveIs
    if (savings) type = 'epargne'
    const error = !date ? 'Date illisible' : amount === null ? 'Montant illisible' : amount === 0 ? 'Montant nul' : undefined
    let duplicate = false
    if (!error) {
      const k = txKey(date!, amount!, label)
      const left = known.get(k) ?? 0
      if (left > 0) {
        duplicate = true
        known.set(k, left - 1)
      }
    }
    return {
      line: i + 1, error, duplicate, ambiguous: amount !== null && isAmbiguousAmount(cell(row, used)), label, type,
      date: date ?? cell(row, map.date),
      amount: Math.abs(amount ?? 0),
      category: match ?? (categories.includes('Autre') ? 'Autre' : categories[0]),
      unknownCategory: !match && !savings ? raw : '',
    }
  })
  return { rows, hasNegative }
}
