// Appels au pont Apple Santé du serveur local.
import type { AppleHealthImport, Db } from '../types'
import { fmtShort, todayStr, toStr } from './dates'

export interface AppleSettings {
  webhookToken: string
  allowLanWebhook: boolean
  inboxEnabled: boolean
  inboxPath: string
  inboxDaysWindow: number | null
  preferredStepSource: string
  archiveProcessed: boolean
  localIps: string[]
  port: number
  restartRequired: boolean
}

export interface PreviewDay {
  steps?: number
  sleepHours?: number
  restingHr?: number
  hrvMs?: number
  weightKg?: number
  bodyFatPct?: number
  dietaryKcal?: number
  proteinG?: number
  carbsG?: number
  fatG?: number
  fiberG?: number
}

export interface PreviewChange {
  date: string
  field: string
  from: number | null
  to: number
  manual?: boolean
}

export interface JobState {
  status: 'running' | 'ready' | 'error'
  fileName: string
  error?: string
  progress: { phase: 'opening' | 'parsing' | 'aggregating' | 'done'; bytesRead: number; totalBytes: number; recordsMatched: number }
  preview?: {
    days: Record<string, PreviewDay>
    stepsTotal: number
    detectedSources: string[]
    summary: { firstDate: string | null; lastDate: string | null; totalDays: number; totalRecordsMatched: number; fileSizeMb: number }
    diff: {
      changes: PreviewChange[]
      totalChanges: number
      updatedDays: number
      insertedDays: number
      skippedManualFields: { date: string; field: string; kept: number; imported: number }[]
    }
  }
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, init)
  } catch {
    throw new Error('Le serveur local ne répond pas. Vérifie que CoachOS est lancé puis réessaie.')
  }
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null
  if (!res.ok || body === null) throw new Error(body?.error || `Le serveur a répondu avec une erreur (${res.status}).`)
  return body
}

const json = (method: string, data: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify(data),
})

export const getSettings = () => call<AppleSettings>('/api/apple-health/settings')
export const putSettings = (patch: Partial<AppleSettings> & { regenerateToken?: boolean }) => call<AppleSettings>('/api/apple-health/settings', json('PUT', patch))

/** Envoi avec progression (fetch ne la donne pas). */
export function uploadExport(file: File, daysWindow: string, onSent: (sent: number, total: number) => void) {
  const xhr = new XMLHttpRequest()
  const done = new Promise<string>((resolve, reject) => {
    xhr.upload.onprogress = (e) => e.lengthComputable && onSent(e.loaded, e.total)
    xhr.onload = () => {
      let body: { jobId?: string; error?: string } = {}
      try {
        body = JSON.parse(xhr.responseText)
      } catch {
        /* réponse vide */
      }
      if (xhr.status === 200 && body.jobId) resolve(body.jobId)
      else reject(new Error(body.error || 'Envoi du fichier impossible.'))
    }
    xhr.onerror = () => reject(new Error('Le serveur local ne répond pas. Vérifie que CoachOS est lancé puis réessaie.'))
    xhr.onabort = () => reject(new Error('Import annulé.'))
    const form = new FormData()
    form.append('daysWindow', daysWindow)
    form.append('file', file)
    xhr.open('POST', '/api/apple-health/upload')
    xhr.send(form)
  })
  return { done, abort: () => xhr.abort() }
}

export const getJob = (id: string, stepSource: string, overwrite: boolean) =>
  call<JobState>(`/api/apple-health/job/${id}?preferredStepSource=${encodeURIComponent(stepSource)}&overwriteManual=${overwrite}`)
export const commitJob = (id: string, preferredStepSource: string, overwriteManual: boolean) =>
  call<{ updatedDays: number; insertedDays: number; skippedManualFields: unknown[] }>(`/api/apple-health/job/${id}/commit`, json('POST', { preferredStepSource, overwriteManual }))
export const cancelJob = (id: string) => call<{ ok: boolean }>(`/api/apple-health/job/${id}`, { method: 'DELETE' }).catch(() => undefined)

/** Essai à blanc : vérifie le jeton et la fusion sans rien écrire. */
export const testWebhook = (token: string) =>
  call<{ ok: boolean; date: string; updatedFields: string[] }>(
    '/api/apple-health/ingest',
    json('POST', { dryRun: true, restingHr: 60, sleepHours: 7, steps: 5000, sourceName: 'Test CoachOS' }, { 'X-Coach-Token': token }),
  )

export const CHANNEL: Record<AppleHealthImport['via'], string> = { upload: 'Fichier', inbox: 'Dossier surveillé', raccourci_ios: 'Raccourci iOS' }

export function syncMoment(iso: string): string {
  const d = new Date(iso)
  const day = toStr(d)
  const time = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
  return `${day === todayStr() ? 'aujourd’hui' : fmtShort(day)} ${time}`
}

export function lastSyncText(db: Db): string {
  const last = db.appleHealthImports?.find((e) => !e.error)
  return last ? `Dernière synchro : ${syncMoment(last.at)} · ${CHANNEL[last.via]}` : 'Jamais synchronisé'
}
