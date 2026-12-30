// Import Apple Santé (.zip / .xml) en flux : jamais le fichier entier en mémoire.
// Ce module lit et fusionne ; il n'écrit jamais lui-même sur le disque (c'est le rôle de server.mjs).
import fs from 'node:fs'
import crypto from 'node:crypto'
import { StringDecoder } from 'node:string_decoder'
import sax from 'sax'
import yauzl from 'yauzl'

const PREFIX = 'HKQuantityTypeIdentifier'
const TYPES = {
  [`${PREFIX}StepCount`]: 'steps',
  HKCategoryTypeIdentifierSleepAnalysis: 'sleep',
  [`${PREFIX}HeartRateVariabilitySDNN`]: 'hrv',
  [`${PREFIX}RestingHeartRate`]: 'restingHr',
  [`${PREFIX}BodyMass`]: 'weight',
  [`${PREFIX}BodyFatPercentage`]: 'bodyFat',
  [`${PREFIX}LeanBodyMass`]: 'leanMass',
  [`${PREFIX}ActiveEnergyBurned`]: 'energy',
  [`${PREFIX}DietaryEnergyConsumed`]: 'dietaryKcal',
  [`${PREFIX}DietaryProtein`]: 'proteinG',
  [`${PREFIX}DietaryCarbohydrates`]: 'carbsG',
  [`${PREFIX}DietaryFatTotal`]: 'fatG',
  [`${PREFIX}DietaryFiber`]: 'fiberG',
}
/** Champ reçu (webhook ou export) → clé rangée dans nutritionDailySync[date]. */
const NUTRITION = { dietaryKcal: 'kcal', proteinG: 'protein', carbsG: 'carbs', fatG: 'fat', fiberG: 'fiber' }
const LB = 0.45359237
const SESSION_GAP_MS = 90 * 60 * 1000
const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d
const userError = (message) => Object.assign(new Error(message), { french: true })

export function localDateStr(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number)
  return localDateStr(new Date(y, m - 1, d + n, 12))
}

/** « 2026-12-28 07:05:00 +0100 » (Apple) ou ISO. La date et l'heure locales sont lues telles quelles. */
export function parseStamp(value) {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/.exec(String(value ?? '').trim())
  if (!m) return null
  const [, date, hh, mm, ss = '00', zone = ''] = m
  const offset = !zone ? '' : zone === 'Z' ? 'Z' : `${zone.slice(0, 3)}:${zone.slice(-2)}`
  const epoch = Date.parse(`${date}T${hh}:${mm}:${ss}${offset}`)
  if (!Number.isFinite(epoch)) return null
  // « Z » = temps universel : on repasse en heure de la machine pour obtenir le bon jour.
  if (zone === 'Z') {
    const d = new Date(epoch)
    return { epoch, date: localDateStr(d), hour: d.getHours() }
  }
  return { epoch, date, hour: Number(hh) }
}

/** Fusionne des intervalles [début, fin] qui se chevauchent (plusieurs sources = jamais compté deux fois). */
export function mergeIntervals(intervals) {
  const sorted = [...intervals].sort((a, b) => a[0] - b[0])
  const out = []
  for (const [s, e] of sorted) {
    const last = out[out.length - 1]
    if (last && s <= last[1]) last[1] = Math.max(last[1], e)
    else out.push([s, e])
  }
  return out
}
const hours = (intervals) => round(mergeIntervals(intervals).reduce((a, [s, e]) => a + (e - s), 0) / 3600000, 2)

export function sleepKind(value) {
  const v = String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace('hkcategoryvaluesleepanalysis', '').trim()
  if (/in ?bed|au lit/.test(v)) return 'inBed'
  if (/awake|eveil/.test(v)) return null
  if (/deep|profond/.test(v)) return 'deep'
  if (/rem|paradoxal/.test(v)) return 'rem'
  if (/core|leger|principal/.test(v)) return 'core'
  if (/asleep|sommeil|endormi|sleep|unspecified/.test(v)) return 'asleep'
  return null
}

/**
 * Regroupe les segments en sessions (écart ≤ 90 min), puis attribue chaque session à sa date de réveil.
 * Session finie après 18 h → nuit suivante, sauf sieste de moins de 3 h commencée le même jour avant 20 h.
 * segments : [{ start, end, kind }] où start/end viennent de parseStamp.
 */
export function sleepByDate(segments) {
  const sorted = segments.filter((s) => s.kind && s.end.epoch > s.start.epoch).sort((a, b) => a.start.epoch - b.start.epoch)
  const sessions = []
  for (const s of sorted) {
    const cur = sessions[sessions.length - 1]
    if (cur && s.start.epoch - cur.end.epoch <= SESSION_GAP_MS) {
      cur.items.push(s)
      if (s.end.epoch > cur.end.epoch) cur.end = s.end
    } else sessions.push({ start: s.start, end: s.end, items: [s] })
  }
  const byDate = new Map()
  for (const session of sessions) {
    const { start, end } = session
    const nap = end.epoch - start.epoch < 3 * 3600000 && start.date === end.date && start.hour < 20
    const date = end.hour >= 18 && !nap ? addDays(end.date, 1) : end.date
    const list = byDate.get(date) ?? []
    list.push(...session.items)
    byDate.set(date, list)
  }
  const out = new Map()
  for (const [date, items] of byDate) {
    const pick = (...kinds) => items.filter((i) => kinds.includes(i.kind)).map((i) => [i.start.epoch, i.end.epoch])
    const night = {}
    const asleep = pick('asleep', 'core', 'deep', 'rem')
    if (asleep.length) night.sleepHours = hours(asleep)
    for (const [kind, key] of [['deep', 'sleepDeepHours'], ['rem', 'sleepRemHours'], ['core', 'sleepCoreHours'], ['inBed', 'inBedHours']]) {
      const list = pick(kind)
      if (list.length) night[key] = hours(list)
    }
    out.set(date, night)
  }
  return out
}

/** Une seule source par jour : préférée si présente ce jour-là, sinon Watch, sinon iPhone, sinon le plus gros total. */
export function pickSource(bySource, preferred = '') {
  const names = Object.keys(bySource)
  if (!names.length) return null
  if (preferred && names.includes(preferred)) return preferred
  const biggest = (list) => list.sort((a, b) => bySource[b] - bySource[a])[0]
  for (const re of [/watch/i, /iphone/i]) {
    const found = names.filter((n) => re.test(n))
    if (found.length) return biggest(found)
  }
  return biggest(names)
}

/** Pas : la source préférée si présente ce jour-là, sinon la plus complète (une montre portée une heure ne doit pas masquer le téléphone). Jamais de somme. */
export function pickStepSource(bySource, preferred = '') {
  const names = Object.keys(bySource)
  if (!names.length) return null
  if (preferred && names.includes(preferred)) return preferred
  return names.reduce((best, n) => (bySource[n] > bySource[best] ? n : best))
}

/** Applique le choix de source aux pas et à l'énergie (modifie les jours reçus). */
export function applyStepSource(days, preferred = '') {
  for (const day of Object.values(days)) {
    if (day.stepsBySource) {
      day.stepSource = pickStepSource(day.stepsBySource, preferred)
      day.steps = Math.round(day.stepsBySource[day.stepSource])
    }
    if (day.energyBySource) day.activeKcal = Math.round(day.energyBySource[pickSource(day.energyBySource, preferred)])
  }
  return days
}

// ---------- Ouverture du fichier ----------
function openZip(filePath) {
  return new Promise((resolve, reject) => {
    yauzl.open(filePath, { lazyEntries: true, autoClose: false }, (err, zip) => {
      if (err) return reject(userError('Ce fichier .zip est illisible ou incomplet.'))
      resolve(zip)
    })
  })
}

function findExportEntry(zip) {
  return new Promise((resolve, reject) => {
    let fallback = null
    zip.on('error', () => reject(userError('Ce fichier .zip est illisible ou incomplet.')))
    zip.on('entry', (entry) => {
      const name = entry.fileName.toLowerCase()
      if (name.endsWith('export.xml')) return resolve(entry)
      // Export traduit : le plus gros .xml hors document clinique (la racine HealthData est vérifiée à la lecture).
      if (name.endsWith('.xml') && !name.endsWith('_cda.xml') && (!fallback || entry.uncompressedSize > fallback.uncompressedSize)) fallback = entry
      zip.readEntry()
    })
    zip.on('end', () => (fallback ? resolve(fallback) : reject(userError('Aucun fichier « export.xml » dans cette archive : ce n’est pas un export Apple Santé.'))))
    zip.readEntry()
  })
}

async function openSource(filePath, originalName) {
  const name = String(originalName || filePath).toLowerCase()
  if (name.endsWith('.xml')) {
    return { stream: fs.createReadStream(filePath), totalBytes: fs.statSync(filePath).size, close: () => {} }
  }
  if (!name.endsWith('.zip')) throw userError('Format non pris en charge : envoie le fichier .zip ou .xml exporté par l’app Santé.')
  const zip = await openZip(filePath)
  try {
    const entry = await findExportEntry(zip)
    const stream = await new Promise((resolve, reject) => {
      zip.openReadStream(entry, (err, s) => (err ? reject(userError('Impossible de décompresser ce .zip.')) : resolve(s)))
    })
    return { stream, totalBytes: entry.uncompressedSize, close: () => zip.close() }
  } catch (e) {
    zip.close()
    throw e
  }
}

/** Retire l'en-tête <!DOCTYPE HealthData [ … ]> (parfois mal formé) avant le parseur. */
function doctypeStripper() {
  let buffer = ''
  let done = false
  return (text) => {
    if (done) return text
    buffer += text
    const start = buffer.indexOf('<!DOCTYPE')
    if (start >= 0) {
      const end = buffer.indexOf(']>', start)
      if (end < 0) {
        if (buffer.length > 4_000_000) throw userError('En-tête du fichier Apple Santé illisible.')
        return ''
      }
      done = true
      return buffer.slice(0, start) + buffer.slice(end + 2)
    }
    // Pas de DOCTYPE une fois la racine atteinte : on relâche tout.
    if (buffer.includes('<HealthData') || buffer.length > 4_000_000) {
      done = true
      return buffer
    }
    return ''
  }
}

/**
 * Lit un export Apple Santé et agrège par jour.
 * daysWindow : nombre de jours conservés (30, 90, 365…) ou null pour tout l'historique.
 */
export async function parseAppleHealthFile({ filePath, originalName, daysWindow = null, preferredStepSource = '', onProgress, signal }) {
  const progress = { bytesRead: 0, totalBytes: 0, recordsMatched: 0, phase: 'opening' }
  const report = () => onProgress?.({ ...progress })
  report()
  const cutoff = daysWindow ? addDays(localDateStr(), -(daysWindow - 1)) : ''
  // Marge : un segment de sommeil du soir précédent compte pour le premier jour de la fenêtre.
  const rawCutoff = cutoff ? addDays(cutoff, -2) : ''

  const acc = new Map()
  const dayOf = (date) => {
    let d = acc.get(date)
    if (!d) acc.set(date, (d = {}))
    return d
  }
  const sleep = []
  const sources = new Set() // sources de pas (choix prioritaire)
  const allSources = new Set()

  const onRecord = (a) => {
    const kind = TYPES[a.type]
    if (!kind) return
    const startDate = String(a.startDate ?? '').slice(0, 10)
    const endDate = String(a.endDate ?? '').slice(0, 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || (rawCutoff && (endDate || startDate) < rawCutoff)) return
    const source = a.sourceName || 'Source inconnue'
    allSources.add(source)
    if (kind === 'sleep') {
      const k = sleepKind(a.value)
      const start = parseStamp(a.startDate)
      const end = parseStamp(a.endDate)
      if (!k || !start || !end) return
      sleep.push({ start, end, kind: k })
      progress.recordsMatched++
      return
    }
    let v = Number(a.value)
    if (!Number.isFinite(v) || v < 0 || (cutoff && startDate < cutoff)) return
    const unit = String(a.unit ?? '').toLowerCase()
    const day = dayOf(startDate)
    const at = parseStamp(a.endDate || a.startDate)
    const epoch = at ? at.epoch : 0
    const latest = (key, value) => {
      if (!day[key] || epoch >= day[key].epoch) day[key] = { value, epoch }
    }
    if (kind === 'steps') {
      sources.add(source)
      day.steps ??= new Map()
      day.steps.set(source, (day.steps.get(source) ?? 0) + v)
    } else if (kind === 'energy') {
      if (unit === 'kj') v /= 4.184
      day.energy ??= new Map()
      day.energy.set(source, (day.energy.get(source) ?? 0) + v)
    } else if (kind in NUTRITION) {
      if (kind === 'dietaryKcal' ? unit === 'kj' : unit === 'mg') v /= kind === 'dietaryKcal' ? 4.184 : 1000
      day.food ??= new Map()
      const totals = day.food.get(source) ?? {}
      totals[kind] = (totals[kind] ?? 0) + v
      day.food.set(source, totals)
    } else if (kind === 'hrv') {
      const start = parseStamp(a.startDate)
      day.hrv ??= { all: [0, 0], morning: [0, 0] }
      for (const bucket of start && start.hour < 11 ? ['all', 'morning'] : ['all']) {
        day.hrv[bucket][0] += v
        day.hrv[bucket][1]++
      }
    } else if (kind === 'restingHr') latest('restingHr', v)
    else if (kind === 'weight') latest('weight', unit === 'lb' ? v * LB : unit === 'g' ? v / 1000 : v)
    else if (kind === 'leanMass') latest('leanMass', unit === 'lb' ? v * LB : unit === 'g' ? v / 1000 : v)
    else if (kind === 'bodyFat') latest('bodyFat', v <= 1 ? v * 100 : v)
    progress.recordsMatched++
  }

  const source = await openSource(filePath, originalName)
  progress.totalBytes = source.totalBytes
  progress.phase = 'parsing'
  report()

  const parser = sax.createStream(true, { trim: true })
  let root = null
  let rootClosed = false
  // Les aliments d'un <Correlation> sont déjà présents au premier niveau : on ne les compte pas deux fois.
  let inCorrelation = 0
  parser.on('opentag', (node) => {
    root ??= node.name
    if (node.name === 'Correlation') inCorrelation++
    else if (node.name === 'Record' && !inCorrelation) onRecord(node.attributes)
  })
  parser.on('closetag', (name) => {
    if (name === 'Correlation') inCorrelation = Math.max(0, inCorrelation - 1)
    if (name === 'HealthData') rootClosed = true
  })
  // Un caractère non-XML venu d'une app tierce ne doit pas arrêter l'import.
  parser.on('error', () => {
    parser._parser.error = null
    parser._parser.resume()
  })

  const decoder = new StringDecoder('utf8')
  const strip = doctypeStripper()
  let lastReport = 0
  try {
    for await (const chunk of source.stream) {
      if (signal?.aborted) throw userError('Import annulé.')
      progress.bytesRead += chunk.length
      const text = strip(decoder.write(chunk))
      if (text) parser.write(text)
      if (root && root !== 'HealthData') throw userError('Ce fichier XML n’est pas un export Apple Santé.')
      if (progress.bytesRead - lastReport > 1_000_000) {
        lastReport = progress.bytesRead
        report()
      }
    }
    const rest = strip(decoder.end())
    if (rest) parser.write(rest)
    parser.end()
  } catch (e) {
    throw e.french ? e : userError('Lecture du fichier impossible : il est peut-être abîmé ou incomplet.')
  } finally {
    source.stream.destroy()
    source.close()
  }
  if (root !== 'HealthData') throw userError('Ce fichier n’est pas un export Apple Santé.')
  if (!rootClosed) throw userError('Fichier Apple Santé incomplet (fin manquante) : relance l’export ou attends la fin du téléchargement.')

  progress.phase = 'aggregating'
  report()
  const days = {}
  const out = (date) => (days[date] ??= {})
  for (const [date, d] of acc) {
    const day = {}
    if (d.steps) day.stepsBySource = Object.fromEntries([...d.steps].map(([k, v]) => [k, Math.round(v)]))
    if (d.energy) day.energyBySource = Object.fromEntries([...d.energy].map(([k, v]) => [k, Math.round(v)]))
    if (d.hrv) {
      const [sum, n] = d.hrv.morning[1] ? d.hrv.morning : d.hrv.all
      Object.assign(day, { hrvMs: round(sum / n), hrvMetric: 'SDNN', hrvCount: n })
    }
    if (d.food) {
      // Une seule source par jour pour les 5 valeurs (la plus complète en kcal) : jamais de somme Yazio + Cronometer.
      const [name, totals] = [...d.food].sort(([, a], [, b]) => (b.dietaryKcal ?? 0) - (a.dietaryKcal ?? 0) || (b.proteinG ?? 0) - (a.proteinG ?? 0))[0]
      for (const [key, v] of Object.entries(totals)) if (v > 0) day[key] = round(v, key === 'dietaryKcal' ? 0 : 1)
      day.nutritionSourceName = name
    }
    if (d.restingHr) day.restingHr = Math.round(d.restingHr.value)
    if (d.weight) day.weightKg = round(d.weight.value, 2)
    if (d.bodyFat) day.bodyFatPct = round(d.bodyFat.value)
    if (d.leanMass) day.leanMassKg = round(d.leanMass.value, 2)
    if (Object.keys(day).length) Object.assign(out(date), day)
  }
  const today = localDateStr()
  for (const [date, night] of sleepByDate(sleep)) {
    if ((cutoff && date < cutoff) || date > today || !Object.keys(night).length) continue
    Object.assign(out(date), night)
  }
  applyStepSource(days, preferredStepSource)

  const dates = Object.keys(days).sort()
  const detectedSources = [...sources].sort()
  const totals = {}
  for (const day of Object.values(days)) for (const [k, v] of Object.entries(day.stepsBySource ?? {})) totals[k] = (totals[k] ?? 0) + v
  progress.phase = 'done'
  report()
  return {
    days,
    detectedSources,
    allSources: [...allSources].sort().slice(0, 12),
    defaultStepSource: pickStepSource(totals, preferredStepSource) ?? '',
    summary: {
      firstDate: dates[0] ?? null,
      lastDate: dates[dates.length - 1] ?? null,
      totalDays: dates.length,
      totalRecordsMatched: progress.recordsMatched,
      fileSizeMb: round(fs.statSync(filePath).size / 1048576),
    },
  }
}

// ---------- Fusion non destructive ----------
const SLEEP_EXTRAS = { sleepDeepHours: 'deepH', sleepRemHours: 'remH', sleepCoreHours: 'coreH', inBedHours: 'inBedH' }
const isManual = (source) => source === undefined || source === 'saisi' || source === 'estime'

/**
 * Fusionne les jours importés dans la base (renvoie une copie dans `db`, l'entrée n'est pas modifiée).
 * Clés alimentées : daily[date].{weight,sleep,steps,apple}, checkins[date].{restingHr,hrv,hrvMetric}, bodyScans[].
 */
export function mergeAppleHealthDays(input, days, { overwriteManual = false, sourceTag = 'import_apple_health' } = {}) {
  const db = { ...input, daily: { ...input.daily }, checkins: { ...input.checkins }, bodyScans: [...(input.bodyScans ?? [])], nutritionDailySync: { ...input.nutritionDailySync } }
  const changes = []
  const skippedManualFields = []
  let insertedDays = 0
  let updatedDays = 0
  let insertedScans = 0

  /** Décide pour un champ : écrit, ignore (identique) ou protège (saisie manuelle). */
  const decide = (date, field, current, next, source) => {
    if (current === next) return false
    if (current !== undefined && isManual(source) && !overwriteManual) {
      skippedManualFields.push({ date, field, kept: current, imported: next })
      return false
    }
    changes.push({ date, field, from: current ?? null, to: next, ...(current !== undefined && isManual(source) ? { manual: true } : {}) })
    return true
  }

  for (const date of Object.keys(days).sort()) {
    const day = days[date]
    const existed = !!(input.daily?.[date] || input.checkins?.[date] || input.nutritionDailySync?.[date])
    const before = changes.length
    let touched = false

    const daily = { ...db.daily[date] }
    const dailySources = { ...daily.sources }
    for (const [field, value] of [['weight', day.weightKg], ['sleep', day.sleepHours], ['steps', day.steps]]) {
      if (value === undefined || !decide(date, field, daily[field], value, dailySources[field])) continue
      daily[field] = value
      dailySources[field] = sourceTag
      touched = true
    }
    // Détails complémentaires, sans saisie manuelle possible : toujours à jour.
    const apple = { ...daily.apple }
    for (const [from, to] of Object.entries(SLEEP_EXTRAS)) if (day[from] !== undefined) apple[to] = day[from]
    for (const key of ['activeKcal', 'stepSource', 'stepsBySource']) if (day[key] !== undefined) apple[key] = day[key]
    if (Object.keys(apple).length && JSON.stringify(apple) !== JSON.stringify(daily.apple)) {
      daily.apple = apple
      touched = true
    }
    if (touched) {
      if (Object.keys(dailySources).length) daily.sources = dailySources
      db.daily[date] = daily
    }

    const prev = db.checkins[date]
    const check = { ...prev }
    const checkSources = { ...prev?.sources }
    let checkTouched = false
    for (const [field, value] of [['restingHr', day.restingHr], ['hrv', day.hrvMs]]) {
      const source = check[field] === undefined ? undefined : checkSources[field] ?? prev?.source
      if (value === undefined || !decide(date, field, check[field], value, source)) continue
      check[field] = value
      checkSources[field] = sourceTag
      if (field === 'hrv') check.hrvMetric = day.hrvMetric ?? 'SDNN'
      checkTouched = true
    }
    if (checkTouched) {
      db.checkins[date] = { ...check, date, source: prev?.source ?? sourceTag, sources: checkSources, updatedAt: new Date().toISOString() }
      touched = true
    }

    // Totaux nutritionnels : rangés à part, les repas saisis dans CoachOS ne sont jamais touchés.
    const food = Object.entries(NUTRITION).filter(([from]) => day[from] !== undefined)
    if (food.length) {
      const prev = db.nutritionDailySync[date]
      const name = day.nutritionSourceName
      // Un export complet venu d'une autre application remplace la journée ; un envoi partiel la complète.
      const replace = sourceTag === 'import_apple_health' && prev?.sourceName && name && prev.sourceName !== name
      const next = replace ? {} : { ...prev }
      let foodTouched = false
      for (const [from, to] of food) {
        if (next[to] === day[from]) continue
        changes.push({ date, field: from, from: prev?.[to] ?? null, to: day[from] })
        next[to] = day[from]
        foodTouched = true
      }
      if (foodTouched) {
        db.nutritionDailySync[date] = { ...next, date, source: 'apple_health_nutrition', via: sourceTag, ...(name ? { sourceName: name } : {}), updatedAt: new Date().toISOString() }
        touched = true
      }
    }

    for (const [field, value] of [['bodyFatPct', day.bodyFatPct], ['leanMassKg', day.leanMassKg]]) {
      if (value === undefined) continue
      const same = db.bodyScans.filter((s) => s.date === date)
      const holder = same.find((s) => s[field] !== undefined && isManual(s.source)) ?? same.find((s) => s[field] !== undefined)
      if (holder) {
        if (!decide(date, field, holder[field], value, holder.source)) continue
        db.bodyScans[db.bodyScans.indexOf(holder)] = { ...holder, [field]: value, source: 'importe', origin: sourceTag }
      } else {
        changes.push({ date, field, from: null, to: value })
        const open = same.find((s) => s.source === 'importe')
        if (open) db.bodyScans[db.bodyScans.indexOf(open)] = { ...open, [field]: value, origin: sourceTag }
        else {
          db.bodyScans.push({ id: crypto.randomBytes(6).toString('hex'), date, [field]: value, source: 'importe', origin: sourceTag })
          insertedScans++
        }
      }
      touched = true
    }

    if (touched || changes.length > before) {
      if (existed) updatedDays++
      else insertedDays++
    }
  }
  return { db, changes, report: { updatedDays, insertedDays, skippedManualFields, insertedScans } }
}

// ---------- Webhook Raccourcis iOS ----------
const PAYLOAD_FIELDS = {
  // 0 pas ou 0 h de sommeil = raccourci sans donnée : on n'écrase rien.
  steps: [1, 200000, 0],
  sleepHours: [0.25, 24, 2],
  restingHr: [25, 220, 0],
  hrvMs: [1, 400, 1],
  weightKg: [20, 400, 2],
  bodyFatPct: [2, 70, 1],
  leanMassKg: [15, 200, 2],
  activeKcal: [0, 20000, 0],
  // Nutrition : 0 = raccourci sans donnée, jamais enregistré.
  dietaryKcal: [1, 15000, 0],
  proteinG: [0.1, 800, 1],
  carbsG: [0.1, 2000, 1],
  fatG: [0.1, 800, 1],
  fiberG: [0.1, 300, 1],
}

const isBlank = (v) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '')

/**
 * Nombre envoyé par Raccourcis (anglais ou français) : « 1,234 », « 74,2 kg », « 52 count/min », « 9 450 pas »…
 * Renvoie { value } ou { reason } quand la valeur est inexploitable.
 */
export function parseShortcutNumber(raw, [min, max] = [0, Infinity]) {
  let v = raw
  if (Array.isArray(v)) {
    const items = v.filter((x) => !isBlank(x))
    if (items.length > 1) return { reason: 'plusieurs valeurs' }
    v = items[0]
  }
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? { value: v, unit: '' } : { reason: 'nulle ou invalide' }
  if (typeof v !== 'string') return { reason: 'type non pris en charge' }
  // Une liste d'échantillons arrive sur plusieurs lignes : on ne les colle jamais entre elles.
  const lines = v.split(/[\r\n]+/).map((x) => x.trim()).filter(Boolean)
  if (lines.length > 1) return { reason: 'plusieurs valeurs' }
  const m = /^\+?(\d[\d.,]*)([^\d]*)$/.exec((lines[0] ?? '').replace(/[\s\u00a0\u202f]/g, ''))
  if (!m) return { reason: 'pas un nombre' }
  const [, text, unit] = m
  const candidates = []
  if (/^[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(text)) candidates.push(text.replace(/,/g, '')) // milliers anglais
  if (/^[1-9]\d{0,2}(\.\d{3})+,\d+$/.test(text)) candidates.push(text.replace(/\./g, '').replace(',', '.')) // 1.234,5
  candidates.push(text.replace(',', '.')) // virgule décimale
  // « 74,250 » est ambigu : on retient la lecture qui tombe dans les bornes du champ.
  const numbers = candidates.map(Number).filter((n) => Number.isFinite(n) && n > 0)
  if (!numbers.length) return { reason: 'nulle ou invalide' }
  return { value: numbers.find((n) => n >= min && n <= max) ?? numbers[0], unit: unit.toLowerCase() }
}

/** Tableau d'objets, ou le même tableau encodé en texte (JSON, ou un objet par ligne). null = illisible. */
function parseSegments(raw) {
  const fromText = (text) => {
    for (const attempt of [text, `[${text.split(/[\r\n]+/).map((x) => x.trim().replace(/,$/, '')).filter(Boolean).join(',')}]`]) {
      try {
        return JSON.parse(attempt)
      } catch {
        /* essai suivant */
      }
    }
    return null
  }
  const value = typeof raw === 'string' ? fromText(raw.trim()) : raw
  if (value === null || typeof value !== 'object') return null
  return (Array.isArray(value) ? value : [value])
    .flatMap((item) => (typeof item === 'string' && item.trim() ? [fromText(item.trim())].flat() : [item]))
    .filter((item) => item && typeof item === 'object' && Object.keys(item).length)
}

const TYPE_LABEL = (v) => (v === null ? 'vide' : Array.isArray(v) ? `liste de ${v.length}` : { string: v.trim() ? 'texte' : 'texte vide', number: 'nombre', boolean: 'oui/non', object: 'dictionnaire' }[typeof v] ?? typeof v)

/** Champs absents ou vides ignorés ; voir parseShortcutNumber pour les formats acceptés. */
export function normalizeShortcutPayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw userError('Corps JSON attendu.')
  const empty = isBlank
  const given = empty(body.date) ? '' : String(body.date).trim().slice(0, 10)
  if (given && (!/^\d{4}-\d{2}-\d{2}$/.test(given) || addDays(given, 0) !== given)) throw userError('Date attendue au format AAAA-MM-JJ.')
  const date = given || localDateStr()
  if (date > addDays(localDateStr(), 1)) throw userError('La date est dans le futur.')

  const day = {}
  const ignored = []
  const reasons = []
  for (const [key, [min, max, digits]] of Object.entries(PAYLOAD_FIELDS)) {
    if (empty(body[key])) continue
    const parsed = parseShortcutNumber(body[key], key === 'bodyFatPct' ? [0, max] : [min, max])
    let n = parsed.value
    if (n !== undefined) {
      if (/^lbs?\b|^livres?/.test(parsed.unit) && (key === 'weightKg' || key === 'leanMassKg')) n *= LB
      if ((key === 'activeKcal' || key === 'dietaryKcal') && parsed.unit === 'kj') n /= 4.184
      if (key in NUTRITION && parsed.unit === 'mg') n /= 1000
      if (key === 'bodyFatPct' && n <= 1) n *= 100
    }
    if (n === undefined || n < min || n > max) {
      ignored.push(key)
      reasons.push(`${key} : ${parsed.reason ?? 'hors limites'}`)
    } else day[key] = round(n, digits)
  }
  if (!empty(body.sleepSegments)) {
    const list = parseSegments(body.sleepSegments)
    const segments = (list ?? []).slice(0, 2000).map((s) => ({ start: parseStamp(s.start), end: parseStamp(s.end), kind: sleepKind(s.value) }))
    const night = sleepByDate(segments.filter((s) => s.start && s.end && s.kind && s.end.epoch - s.start.epoch <= 24 * 3600000)).get(date)
    if (night && (night.sleepHours === undefined || night.sleepHours <= 24)) Object.assign(day, night)
    else if (list === null || list.length) ignored.push('sleepSegments')
  }
  if (day.hrvMs !== undefined) day.hrvMetric = 'SDNN'
  if (!Object.keys(day).length) {
    const received = Object.entries(body).map(([k, v]) => `${k} (${TYPE_LABEL(v)})`).join(', ') || 'rien'
    throw userError(`Aucune valeur exploitable reçue${reasons.length ? ` — ${reasons.join(' ; ')}` : ''}. Champs reçus : ${received}.`)
  }
  const sourceName = String(body.sourceName || 'Raccourci iOS').slice(0, 60)
  if (Object.keys(NUTRITION).some((k) => day[k] !== undefined)) day.nutritionSourceName = sourceName
  return { date, day, ignored, sourceName }
}
