// Skincare (rotation, adhérence, entretien) et import d'un plan « Look & Image ». Fonctions pures.
import type { Db, LookProfile, PlanItem, SkinLog, SkinStep } from '../types'
import defaults from '../../server/v3-defaults.json'
import { addDays, diffDays, range, weekdayOf } from './dates'
import { uid } from './calc'

export type Moment = 'morning' | 'evening'
export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6]
/** Ordre d'affichage lundi → dimanche ; valeurs au format 0 = dimanche. */
export const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0]
export const DAY_NAMES = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi']
/** Clair ou sombre, pour le contraste haut / bas. */
export const colorTone = (color: string): 'clair' | 'sombre' | null =>
  /blanc|beige|creme|bleu clair|gris$|dore|argent/.test(color) ? 'clair' : /noir|marine|anthracite|fonce|bordeaux|marron|brut/.test(color) ? 'sombre' : null
export const dayIndex = (date: string) => weekdayOf(date) % 7

export function profileOf(db: Db): LookProfile {
  const base = defaults.lookAndSkincare.profile as LookProfile
  const p = db.lookAndSkincare.profile
  return { ...base, ...p, palette: { ...base.palette, ...p?.palette } }
}

export function stepsFor(db: Db, moment: Moment, date: string): SkinStep[] {
  const list = moment === 'morning' ? db.lookAndSkincare.morningRoutine : db.lookAndSkincare.eveningRoutine
  return list.filter((s) => s.active && (moment === 'morning' || (s.days ?? ALL_DAYS).includes(dayIndex(date))))
}

export const isSpf = (s: SkinStep) => /spf|solaire/i.test(s.step)
export const skinLog = (db: Db, date: string): SkinLog => db.lookAndSkincare.logs[date] ?? { date, morningDoneIds: [], eveningDoneIds: [] }

function withDone(db: Db, date: string, moment: Moment, ids: string[]): Db {
  const log = { ...skinLog(db, date) }
  const steps = stepsFor(db, moment, date)
  const complete = steps.length > 0 && steps.every((s) => ids.includes(s.id))
  if (moment === 'morning') {
    Object.assign(log, { morningDoneIds: ids, morningComplete: complete })
    if (steps.some(isSpf)) log.spfApplied = steps.some((s) => isSpf(s) && ids.includes(s.id))
  } else Object.assign(log, { eveningDoneIds: ids, eveningComplete: complete })
  return { ...db, lookAndSkincare: { ...db.lookAndSkincare, logs: { ...db.lookAndSkincare.logs, [date]: log } } }
}
const doneIds = (db: Db, date: string, moment: Moment) => (moment === 'morning' ? skinLog(db, date).morningDoneIds : skinLog(db, date).eveningDoneIds)

export function toggleSkin(db: Db, date: string, moment: Moment, id: string): Db {
  const ids = doneIds(db, date, moment)
  return withDone(db, date, moment, ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id])
}
export const checkAllSkin = (db: Db, date: string, moment: Moment) =>
  withDone(db, date, moment, [...new Set([...doneIds(db, date, moment), ...stepsFor(db, moment, date).map((s) => s.id)])])

/** Jours complets sur les 7 derniers, d'après ce qui a été figé au cochage. */
export function adherence7(db: Db, today: string) {
  const logs = range(addDays(today, -6), today).map((d) => db.lookAndSkincare.logs[d])
  return {
    morning: logs.filter((l) => l?.morningComplete).length,
    evening: logs.filter((l) => l?.eveningComplete).length,
    spf: logs.filter((l) => l?.spfApplied).length,
  }
}

export type MaintenanceKey = 'lastBarberDate' | 'pillowcaseLastChanged' | 'lastFacePhotoDate'
export function maintenanceItems(db: Db, today: string) {
  const m = db.lookAndSkincare.maintenance
  const item = (key: MaintenanceKey, label: string, everyDays: number) => {
    const last = m[key]
    const next = last ? addDays(last, everyDays) : today
    return { key, label, last, next, due: !last || diffDays(last, today) >= everyDays }
  }
  return [
    item('lastBarberDate', 'Coiffeur / Barber', (m.barberEveryWeeks || 3) * 7),
    item('pillowcaseLastChanged', 'Taie d’oreiller', 7),
    item('lastFacePhotoDate', 'Photo visage (lumière naturelle, même angle)', 30),
  ]
}

// ---------- Import JSON ----------
const TEXT_KEYS = ['faceShape', 'hairBrief', 'browBeardBrief', 'skinType', 'skinHypotheses', 'priorityOne', 'glassesFrames'] as const
export const TEXT_LABELS: Record<(typeof TEXT_KEYS)[number], string> = {
  faceShape: 'Forme du visage', hairBrief: 'Brief coiffure', browBeardBrief: 'Brief sourcils / barbe', skinType: 'Type de peau',
  skinHypotheses: 'Hypothèses peau', priorityOne: 'Priorité #1', glassesFrames: 'Montures',
}

export const IMPORT_EXAMPLE = JSON.stringify({
  profile: {
    faceShape: '', hairBrief: '', browBeardBrief: '', skinType: '', skinHypotheses: '', priorityOne: '',
    palette: { best: ['bleu marine'], avoid: ['orange vif'] }, clothingGuidelines: ['…'], glassesFrames: '',
    planNow: ['action cette semaine'], plan30to90: ['action plus tard'],
  },
  morningRoutine: [{ step: 'Nettoyant doux', note: '' }, { step: 'SPF matin', note: '' }],
  eveningRoutine: [{ step: 'Actif ciblé', note: '0 = dimanche … 6 = samedi', days: [1, 4] }],
}, null, 2)

export interface LookImport {
  profile: Partial<Omit<LookProfile, 'planNow' | 'plan30to90' | 'palette'>> & { palette?: Partial<LookProfile['palette']>; planNow?: string[]; plan30to90?: string[] }
  morningRoutine?: Omit<SkinStep, 'id'>[]
  eveningRoutine?: Omit<SkinStep, 'id'>[]
}
export type ParseResult = { ok: true; data: LookImport; summary: string[]; warnings: string[] } | { ok: false; error: string }

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

export function parseLookImport(raw: string): ParseResult {
  const fail = (error: string): ParseResult => ({ ok: false, error })
  let text = (/```(?:json)?\s*([\s\S]*?)```/i.exec(raw)?.[1] ?? raw).trim()
  if (!text.startsWith('{') && !text.startsWith('[')) text = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return fail('Ce texte n’est pas un JSON lisible. Copie le bloc en entier, accolades comprises.')
  }
  if (!isObj(json)) return fail('Le plan doit être un objet JSON (entre accolades).')
  // Variantes tolérées : objet enveloppé dans « lookAndSkincare », et « null » traité comme absent.
  if (isObj(json.lookAndSkincare)) json = json.lookAndSkincare
  const prune = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(prune) : isObj(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null).map(([k, x]) => [k, prune(x)])) : v
  const plain = prune(json) as Record<string, unknown>

  const errors: string[] = []
  const warnings: string[] = []
  const summary: string[] = []
  const src = isObj(plain.profile) ? { ...plain, ...plain.profile } : plain
  const data: LookImport = { profile: {} }

  const list = (v: unknown, name: string): string[] | undefined => {
    if (v === undefined) return undefined
    const items = Array.isArray(v) ? v.map((i) => (isObj(i) ? i.text : i)) : null
    if (!items || items.some((i) => typeof i !== 'string')) { errors.push(`« ${name} » doit être une liste de textes.`); return undefined }
    return (items as string[]).map((i) => i.trim()).filter(Boolean)
  }
  for (const k of TEXT_KEYS) {
    const v = src[k]
    if (v === undefined || v === null || v === '') continue
    if (typeof v === 'string') data.profile[k] = v.trim()
    else if (Array.isArray(v) && v.every((i) => typeof i === 'string')) data.profile[k] = v.join(' · ')
    else { errors.push(`« ${k} » doit être un texte.`); continue }
    summary.push(`${TEXT_LABELS[k]} : ${data.profile[k]}`)
  }
  if (src.palette !== undefined) {
    if (!isObj(src.palette)) errors.push('« palette » doit contenir « best » et « avoid ».')
    else {
      // Seules les listes fournies sont remplacées.
      const best = list(src.palette.best, 'palette.best')
      const avoid = list(src.palette.avoid, 'palette.avoid')
      if (best?.length || avoid?.length) {
        data.profile.palette = { ...(best?.length ? { best } : {}), ...(avoid?.length ? { avoid } : {}) }
        summary.push([best?.length && `Palette à privilégier : ${best.join(', ')}`, avoid?.length && `à éviter : ${avoid.join(', ')}`].filter(Boolean).join(' · '))
      }
    }
  }
  for (const [k, label] of [['clothingGuidelines', 'Vêtements'], ['planNow', 'Aujourd’hui / cette semaine'], ['plan30to90', '30–90 jours']] as const) {
    const v = list(src[k], k)
    if (v?.length) { data.profile[k] = v; summary.push(`${label} : ${v.join(' · ')}`) }
  }
  for (const [key, label] of [['morningRoutine', 'Matin'], ['eveningRoutine', 'Soir']] as const) {
    const v = plain[key]
    if (v === undefined) continue
    if (!Array.isArray(v)) { errors.push(`« ${key} » doit être une liste d’étapes.`); continue }
    const steps: Omit<SkinStep, 'id'>[] = []
    for (const [i, item] of v.entries()) {
      const s = typeof item === 'string' ? { step: item } : item
      if (!isObj(s) || typeof s.step !== 'string' || !s.step.trim()) { errors.push(`${label}, étape ${i + 1} : nom (« step ») manquant.`); continue }
      const step: Omit<SkinStep, 'id'> = { step: s.step.trim(), note: typeof s.note === 'string' ? s.note : '', active: s.active !== false }
      if (key === 'eveningRoutine') {
        if (s.days === undefined) { warnings.push(`« ${step.step} » (soir) n’a pas de jours : elle sera prévue TOUS les soirs.`); step.days = [...ALL_DAYS] }
        else if (Array.isArray(s.days) && s.days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) step.days = [...new Set(s.days as number[])]
        else { errors.push(`Soir, « ${step.step} » : « days » doit être une liste de nombres de 0 (dimanche) à 6 (samedi).`); continue }
      }
      steps.push(step)
    }
    if (steps.length) {
      data[key] = steps
      summary.push(`Routine ${label.toLowerCase()} : ${steps.map((s) => (s.days ? `${s.step} (${s.days.length === 7 ? 'tous les jours' : DAY_ORDER.filter((d) => s.days!.includes(d)).map((d) => DAY_NAMES[d]).join(', ') || 'aucun jour'})` : s.step)).join(' · ')}`)
    }
  }
  if (errors.length) return fail(errors.join(' '))
  const ignored = ['maintenance', 'logs'].filter((k) => plain[k] !== undefined)
  if (ignored.length) warnings.push(`Rubrique(s) ignorée(s), jamais remplacées par un import : ${ignored.join(', ')}.`)
  if (!summary.length) return fail('Aucun champ reconnu. Utilise « Copier le format attendu ».')
  return { ok: true, data, summary, warnings }
}

/** Ne remplace que ce qui est fourni ; les logs, l'entretien, les ids et les actions cochées sont conservés. */
export function applyLookImport(db: Db, data: LookImport, today: string): Db {
  const look = db.lookAndSkincare
  const { planNow, plan30to90, palette, ...rest } = data.profile
  const slug = (s: string) => s.toLocaleLowerCase('fr')
  const plan = (texts: string[] | undefined, old: PlanItem[]) =>
    texts ? [...new Set(texts)].map((text) => old.find((o) => slug(o.text) === slug(text)) ?? { id: uid(), text, done: false }) : old
  const routine = (steps: Omit<SkinStep, 'id'>[] | undefined, old: SkinStep[]) => {
    if (!steps) return old
    const used = new Set<string>()
    return steps.map((s) => {
      const match = old.find((o) => slug(o.step) === slug(s.step) && !used.has(o.id))
      const id = match?.id ?? uid()
      used.add(id)
      return { ...s, id }
    })
  }
  const current = profileOf(db)
  return {
    ...db,
    lookAndSkincare: {
      ...look,
      profile: { ...current, ...rest, palette: { ...current.palette, ...palette }, planNow: plan(planNow, current.planNow), plan30to90: plan(plan30to90, current.plan30to90), updatedAt: today },
      morningRoutine: routine(data.morningRoutine, look.morningRoutine),
      eveningRoutine: routine(data.eveningRoutine, look.eveningRoutine),
    },
  }
}
