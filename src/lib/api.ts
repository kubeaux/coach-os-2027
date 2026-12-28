import { WEEK_DAYS, type Db, type VideoFrame, type WeeklyMenu } from '../types'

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

export async function loadDb(): Promise<Db> {
  const res = await req('/api/data')
  return normalizeDb(await parse<Db>(res))
}

export async function saveDb(db: Db): Promise<void> {
  const res = await req('/api/data', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(db),
  })
  await parse(res)
}

export async function uploadImage(kind: 'photo' | 'meal', file: File): Promise<string> {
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
  }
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
