import v3Defaults from '../../server/v3-defaults.json'
import { WEEK_DAYS, type Db, type V3State, type VideoFrame, type WeatherData, type WeeklyMenu } from '../types'

/** fetch avec un message d'erreur français (jamais « Failed to fetch »). */
async function req(input: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init)
  } catch {
    throw new Error('Le serveur local ne répond pas. Vérifie qu’il est lancé (npm start) puis réessaie.')
  }
}

async function parse<T>(res: Response): Promise<T> {
  let body: unknown = null
  try {
    body = await res.json()
  } catch {
    /* corps vide */
  }
  if (!res.ok) {
    const msg = (body as { error?: string } | null)?.error
    throw new Error(msg || `Le serveur a répondu avec une erreur (${res.status}).`)
  }
  return body as T
}

/** Révision de la base sur laquelle s'appuient les données à l'écran. */
let revision = ''

/** La base a changé sur le disque depuis le dernier chargement (import Apple Santé, webhook iPhone). */
export class ConflictError extends Error {}

export async function fetchDb(): Promise<{ db: Db; rev: string }> {
  const res = await req('/api/data')
  const rev = res.headers.get('X-Coach-Rev') ?? ''
  return { db: normalizeDb(await parse<Db>(res)), rev }
}

/** À appeler seulement quand les données reçues remplacent bien celles à l'écran. */
export function adoptRevision(rev: string): boolean {
  const changed = rev !== revision
  revision = rev
  return changed
}

export async function loadDb(): Promise<Db> {
  const { db, rev } = await fetchDb()
  adoptRevision(rev)
  return db
}

/** force : remplacement volontaire de toute la base (restauration d'une sauvegarde). */
export async function saveDb(db: Db, { force = false } = {}): Promise<void> {
  const rev = force ? '*' : revision
  const res = await req('/api/data', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...(rev ? { 'X-Coach-Rev': rev } : {}) },
    body: JSON.stringify(db),
  })
  if (res.status === 409) throw new ConflictError('Mise à jour des données en cours…')
  await parse(res)
  adoptRevision(res.headers.get('X-Coach-Rev') ?? '')
}

export async function uploadImage(kind: 'photo' | 'meal' | 'vision', file: File): Promise<string> {
  const fd = new FormData()
  fd.append('file', file)
  const res = await req(`/api/upload/${kind}`, { method: 'POST', body: fd })
  return (await parse<{ url: string }>(res)).url
}

/** Supprime un média du disque. Ne lève jamais d'erreur (renvoie false) : les orphelins éventuels se nettoient depuis les réglages. */
export async function deleteFile(url: string): Promise<boolean> {
  try {
    const res = await fetch('/api/files', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    })
    return res.ok
  } catch {
    return false
  }
}

export async function deleteVideoOriginal(url: string): Promise<void> {
  const res = await req('/api/video-original', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  })
  await parse(res)
}

export interface ExtractResult {
  id: string
  duration: number
  timestamps: number[]
  sheetUrl: string
  frames: VideoFrame[]
  originalUrl: string | null
}

export async function extractVideoFrames(file: File, deleteOriginal: boolean): Promise<ExtractResult> {
  const fd = new FormData()
  fd.append('deleteOriginal', String(deleteOriginal))
  fd.append('video', file)
  const res = await req('/api/extract-video-frames', { method: 'POST', body: fd })
  return parse<ExtractResult>(res)
}

export interface KnowledgeDoc {
  id: string
  title: string
  content: string
}

export async function fetchKnowledge(): Promise<KnowledgeDoc[]> {
  return parse<KnowledgeDoc[]>(await req('/api/knowledge'))
}

export async function fetchHealth(): Promise<{ ok: boolean; ffmpeg: boolean; ffprobe: boolean }> {
  return parse(await req('/api/health'))
}

/** Complète une base ancienne ou importée avec les champs manquants (sans jamais rien supprimer). */
export function normalizeDb(raw: Db): Db {
  const d = raw as Db
  return {
    ...d,
    logs: d.logs ?? [],
    live: d.live ?? null,
    meals: d.meals ?? [],
    mealLibrary: d.mealLibrary ?? [],
    daily: d.daily ?? {},
    measures: d.measures ?? [],
    photoSets: d.photoSets ?? [],
    videos: (d.videos ?? []).map((v) => ({ ...v, analyses: v.analyses ?? [], frames: v.frames ?? [] })),
    weeklyQuestion: d.weeklyQuestion ?? '',
    program: { ...d.program, conditioning: d.program?.conditioning ?? [], focus: d.program?.focus ?? [] },
    // V2 : mêmes valeurs par défaut que migrateCoachDb (server.mjs)
    checkins: d.checkins ?? {},
    soreness: d.soreness ?? {},
    bodyScans: d.bodyScans ?? [],
    recipes: d.recipes ?? [],
    weeklyMenu: normalizeMenu(d.weeklyMenu),
    milestones: d.milestones ?? [],
    coachNotes: {
      nutritionNote: d.coachNotes?.nutritionNote ?? '',
      nutritionNoteUpdatedAt: d.coachNotes?.nutritionNoteUpdatedAt ?? null,
      weeklyNote: d.coachNotes?.weeklyNote ?? '',
      weeklyNoteUpdatedAt: d.coachNotes?.weeklyNoteUpdatedAt ?? null,
    },
    ...normalizeV3(d),
  }
}

/** Même règle que migrateCoachDb : utile tant qu'un serveur pas encore redémarré ne fournit pas les clés V3. */
function normalizeV3(d: Db): V3State {
  const out: Record<string, unknown> = {}
  for (const [key, empty] of Object.entries(structuredClone(v3Defaults))) {
    const value: unknown = d[key as keyof V3State]
    const isObject = (v: unknown) => v !== null && typeof v === 'object' && !Array.isArray(v)
    out[key] = isObject(empty) && isObject(value) ? { ...(empty as object), ...(value as object) } : (value ?? empty)
  }
  const state = out as unknown as V3State
  state.vegeTransition.windowDays = 28
  const settings = state.wardrobe.settings as Partial<V3State['wardrobe']['settings']> | undefined
  state.wardrobe.settings = { ...v3Defaults.wardrobe.settings, ...settings, horairesTrajets: { ...v3Defaults.wardrobe.settings.horairesTrajets, ...settings?.horairesTrajets } }
  state.finances.payFirst = { ...v3Defaults.finances.payFirst, ...state.finances.payFirst }
  const h = state.harada
  h.mission = { ...v3Defaults.harada.mission, ...h.mission, whys: { ...v3Defaults.harada.mission.whys, ...h.mission?.whys } }
  h.reviews = { ...(structuredClone(v3Defaults.harada.reviews) as typeof h.reviews), ...h.reviews }
  return state
}

function normalizeMenu(m: WeeklyMenu | undefined): WeeklyMenu {
  const days = {} as WeeklyMenu['days']
  for (const k of WEEK_DAYS) days[k] = m?.days?.[k] ?? []
  return { ...m, days }
}

export interface OrphanReport {
  count: number
  bytes: number
  recent: number
  files: string[]
}

export async function fetchOrphans(): Promise<OrphanReport> {
  return parse<OrphanReport>(await req('/api/orphans'))
}

export async function cleanOrphans(): Promise<{ deleted: number; freed: number }> {
  return parse(await req('/api/orphans/clean', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }))
}

// ---------- Apple Rappels & ancien planner ----------
export interface RemindersStatus {
  supported: boolean
  access: boolean
  listName: string
  lastSyncAt: string | null
  lastError: string
  message: string
}
export interface SyncReport {
  removed?: number
  imported: number
  checkedFromPhone: number
  uncheckedFromPhone: number
  pushed: number
  unlinked: number
  warning?: string
}
export interface PlannerReport {
  found: boolean
  added: Record<string, number>
  titles: Record<string, string[]>
  skipped: string[]
  parity: { label: string; source: number; imported: number; present: number; ignored: number }[]
}
const postJson = (url: string) => req(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
export const remindersStatus = async () => parse<RemindersStatus>(await req('/api/reminders/status'))
export const remindersSync = async () => parse<SyncReport>(await postJson('/api/reminders/sync'))
export const remindersToggle = async (body: { taskId: string; externalId?: string; done: boolean }) =>
  parse<{ ok: boolean }>(await req('/api/reminders/toggle', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }))
export const plannerPreview = async () => parse<PlannerReport>(await req('/api/planner/preview'))
export const plannerImport = async () => parse<PlannerReport>(await postJson('/api/planner/import'))

// ---------- Garde-robe : météo (Open-Meteo via le serveur local) et inventaire local ----------
export async function fetchWeather(): Promise<WeatherData> {
  const data = await parse<WeatherData | null>(await req('/api/weather'))
  // Un serveur pas encore redémarré répond la page de l'application, sans les heures.
  if (!data?.hours?.length) throw new Error('Météo indisponible : redémarre CoachOS, ou saisis-la à la main.')
  return data
}
export async function fetchInventory(): Promise<string> {
  const data = await parse<{ found: boolean; text?: string } | null>(await req('/api/wardrobe/inventory'))
  if (!data) throw new Error('Redémarre CoachOS pour lire le fichier local, ou colle son contenu.')
  if (!data.found || !data.text) throw new Error('Aucun fichier data/imports/inventaire-garde-robe.md sur ce Mac : colle son contenu.')
  return data.text
}
/** Fichier local data/harada-2027.yaml, déjà lu par le serveur ; null s'il n'existe pas. */
export async function fetchHaradaFile(): Promise<unknown> {
  const res = await fetch('/api/harada/file', { cache: 'no-store' })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error || 'Lecture du fichier impossible : redémarre CoachOS.')
  return body.found ? body.data : null
}

export async function fetchStyle(): Promise<unknown> {
  const data = await parse<{ found: boolean; data?: unknown } | null>(await req('/api/wardrobe/style'))
  if (!data) throw new Error('Redémarre CoachOS pour lire wardrobe-style.yaml.')
  if (!data.found) throw new Error('Aucun fichier data/wardrobe-style.yaml sur ce Mac.')
  return data.data
}
