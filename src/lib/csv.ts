import type { DailyEntry, Db, ExerciseLog, SetLog, WorkoutLog } from '../types'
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
export type DailyField = 'date' | 'weight' | 'steps' | 'sleep' | 'water'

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

// ---------- Quotidien (poids / pas / sommeil / eau) ----------
export interface DailyOptions {
  lbs: boolean
  overwrite: boolean
}
export interface DailyPreview {
  items: PreviewRow[]
  counts: Counts
  patches: Record<string, Partial<DailyEntry>>
}

type DailyKey = Exclude<DailyField, 'date'>
const DAILY_LABEL: Record<DailyKey, string> = { weight: 'poids', steps: 'pas', sleep: 'sommeil', water: 'eau' }
const fmtVal = (k: DailyKey, v: number) =>
  k === 'weight' ? `${r2(v)} kg` : k === 'steps' ? `${Math.round(v)} pas` : k === 'sleep' ? `${r2(v)} h` : `${r2(v)} L`

export function previewDaily(db: Db, parsed: ParsedCsv, map: Record<DailyField, number>, opt: DailyOptions): DailyPreview {
  const cell = (r: string[], k: DailyField) => (map[k] >= 0 ? r[map[k]] ?? '' : '')
  const work: Record<string, DailyEntry> = {}
  const patches: Record<string, Partial<DailyEntry>> = {}
  const items: PreviewRow[] = []
  const fields: DailyKey[] = ['weight', 'steps', 'sleep', 'water']

  parsed.rows.forEach((r, i) => {
    const line = i + 2
    const dateRaw = cell(r, 'date')
    const date = parseDate(dateRaw)
    const base = { line, date: date ?? dateRaw, label: 'Journée' }
    if (!date) return items.push({ ...base, status: 'error', detail: '', note: dateRaw ? `Date illisible (« ${dateRaw} »)` : 'Date manquante' })

    const vals: Partial<Record<DailyKey, number>> = {}
    const bad: string[] = []
    for (const f of fields) {
      if (map[f] < 0) continue
      const raw = cell(r, f)
      if (raw.trim() === '') continue
      let v = f === 'sleep' ? parseSleep(raw) : parseNum(raw)
      if (v === null) { bad.push(`${DAILY_LABEL[f]} illisible`); continue }
      if (f === 'weight') { if (opt.lbs) v *= LB; v = r2(v); if (v < 30 || v > 300) { bad.push('poids hors plage (30–300 kg)'); continue } }
      if (f === 'steps') { v = Math.round(v); if (v < 0 || v > 100000) { bad.push('pas hors plage'); continue } }
      if (f === 'sleep') { v = r2(v); if (v < 0 || v > 24) { bad.push('sommeil hors plage (0–24 h)'); continue } }
      if (f === 'water') { v = r2(v); if (v < 0 || v > 15) { bad.push('eau hors plage'); continue } }
      vals[f] = v
    }
    const provided = Object.keys(vals) as DailyKey[]
    if (!provided.length) return items.push({ ...base, status: 'error', detail: '', note: bad.length ? bad.join(', ') : 'Aucune valeur sur cette ligne' })

    const cur = work[date] ?? { ...(db.daily[date] ?? {}) }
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
      } else conflicts.push(`${DAILY_LABEL[f]} : ${fmtVal(f, have)} déjà saisi (fichier : ${fmtVal(f, v)})`)
    }
    work[date] = cur
    const notes = [...(dups.length ? [`déjà identique : ${dups.join(', ')}`] : []), ...conflicts, ...bad]
    if (applied.length) items.push({ ...base, status: 'new', detail: applied.join(' · '), note: notes.join(' · ') || undefined })
    else if (conflicts.length) items.push({ ...base, status: 'conflict', detail: '', note: notes.join(' · ') })
    else items.push({ ...base, status: 'dup', detail: provided.map((f) => `${DAILY_LABEL[f]} ${fmtVal(f, vals[f] as number)}`).join(' · '), note: 'Déjà saisi à l’identique' })
  })
  return { items, counts: countRows(items), patches }
}

export function applyDaily(db: Db, p: DailyPreview): Db {
  const daily = { ...db.daily }
  for (const [date, patch] of Object.entries(p.patches)) daily[date] = { ...daily[date], ...patch }
  return { ...db, daily }
}

// ---------- Modèles de CSV ----------
export const TEMPLATE_SESSIONS = `date,seance,exercice,charge,reps,rir
2027-01-04,Lower A,Presse à cuisses,80,10,3
2027-01-04,Lower A,Presse à cuisses,80,9,3
2027-01-04,Lower A,Leg curl,35,12,3
`
export const TEMPLATE_DAILY = `date,poids,pas,sommeil,eau
2027-01-04,72.8,8200,7.25,2.5
2027-01-05,72.6,9100,7.5,2.2
`
