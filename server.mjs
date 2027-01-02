// Serveur local CoachOS 2027 — Node + Express + multer, port 4174.
// Sert /dist (production) + API /api/* + fichiers /uploads/*.
import express from 'express'
import os from 'node:os'
import { parse as parseYaml } from 'yaml'
import multer from 'multer'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { buildSeed } from './server/seed.mjs'
import { isPlainObj, migrateCoachDb } from './server/migrate.mjs'
import { applyStepSource, localDateStr, mergeAppleHealthDays, normalizeShortcutPayload, parseAppleHealthFile } from './apple-health-importer.mjs'
import { createRemindersBridge } from './apple-reminders-bridge.mjs'
import { mapPlanner, planImages, readPlanner } from './planner-import.mjs'

const PORT = Number(process.env.PORT) || 4174
const ROOT = path.dirname(fileURLToPath(import.meta.url))
// COACH_DATA_DIR (facultatif) permet de tester sur une copie sans toucher à data/ ; par défaut : ./data
const DATA_DIR = process.env.COACH_DATA_DIR ? path.resolve(process.env.COACH_DATA_DIR) : path.join(ROOT, 'data')
const DB_FILE = path.join(DATA_DIR, 'coach-db.json')
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads')
const DIST_DIR = path.join(ROOT, 'dist')
const KNOWLEDGE_DIR = path.join(ROOT, 'knowledge')
const SUBDIRS = ['photos', 'meals', 'videos', 'sheets', 'vision']
const SETTINGS_FILE = path.join(DATA_DIR, 'coach-settings.json')
const TMP_DIR = path.join(DATA_DIR, 'tmp-imports')

const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif'])
const VIDEO_EXT = new Set(['.mp4', '.mov', '.webm', '.m4v'])

const FFMPEG_MISSING =
  'FFmpeg est introuvable sur cet ordinateur. Installe-le puis relance l’application : ' +
  'sous Windows : winget install --id Gyan.FFmpeg -e — sous Mac : brew install ffmpeg.'

// ---------- Dossiers & base de départ (jamais d'écrasement d'une base existante) ----------
fs.mkdirSync(DATA_DIR, { recursive: true })
for (const d of SUBDIRS) fs.mkdirSync(path.join(UPLOADS_DIR, d), { recursive: true })

// ---------- Sauvegardes datées ----------
// Une copie par jour (30 jours) dans data/backups, doublée hors du Mac dans iCloud Drive s'il existe.
// COACH_BACKUP_DIR choisit un autre dossier (vide = aucun) ; une instance de test (COACH_DATA_DIR) n'envoie rien dehors.
const ICLOUD = path.join(os.homedir(), 'Library', 'Mobile Documents', 'com~apple~CloudDocs')
const MIRROR_DIR =
  process.env.COACH_BACKUP_DIR ?? (!process.env.COACH_DATA_DIR && fs.existsSync(ICLOUD) ? path.join(ICLOUD, 'CoachOS-sauvegardes') : '')
const BACKUP_KEEP = 30

function backupDb() {
  let text
  try {
    text = fs.readFileSync(DB_FILE, 'utf8')
    JSON.parse(text) // une base illisible ne remplace jamais une bonne copie
  } catch {
    return
  }
  const name = `coach-db-${localDateStr()}.json`
  for (const dir of [path.join(DATA_DIR, 'backups'), MIRROR_DIR].filter(Boolean)) {
    try {
      fs.mkdirSync(dir, { recursive: true })
      const target = path.join(dir, name)
      fs.writeFileSync(target + '.tmp', text, 'utf8')
      fs.renameSync(target + '.tmp', target)
      const old = fs.readdirSync(dir).filter((f) => /^coach-db-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().slice(0, -BACKUP_KEEP)
      for (const f of old) fs.unlinkSync(path.join(dir, f))
    } catch (e) {
      console.warn(`Sauvegarde impossible dans ${dir} : ${e.message}`)
    }
  }
}

let backupTimer
/** Copie peu après la dernière écriture (et non à chaque clic). */
function scheduleBackup() {
  clearTimeout(backupTimer)
  backupTimer = setTimeout(() => {
    backupDb()
    // exports/coachos-live.md suit la base ; un échec n'affecte jamais l'enregistrement.
    execFile(process.execPath, [path.join(ROOT, 'exports', 'update-live-briefing.mjs')], (e) => e && console.warn(`Briefing live non mis à jour : ${e.message}`))
  }, 5000)
  backupTimer.unref()
}

function writeDbAtomic(obj) {
  // Écriture dans un fichier temporaire, vidage sur disque (fsync), puis renommage atomique :
  // coach-db.json est toujours soit l'ancienne version complète, soit la nouvelle, jamais un fichier coupé.
  const tmp = DB_FILE + '.tmp'
  const fd = fs.openSync(tmp, 'w')
  try {
    fs.writeFileSync(fd, JSON.stringify(obj, null, 2), 'utf8')
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
  fs.renameSync(tmp, DB_FILE)
  scheduleBackup()
}

if (!fs.existsSync(DB_FILE)) {
  // (la base de départ passe elle aussi par la migration)
  writeDbAtomic(migrateCoachDb(buildSeed()))
  console.log('Base de départ créée : data/coach-db.json')
} else {
  // Copie de sécurité au démarrage (la base elle-même n'est jamais modifiée ici).
  // Une base illisible ne doit jamais remplacer la dernière bonne copie.
  try {
    JSON.parse(fs.readFileSync(DB_FILE, 'utf8'))
    fs.copyFileSync(DB_FILE, path.join(DATA_DIR, 'coach-db.backup.json'))
  } catch {
    /* signalé juste après */
  }
  // Contrôle de migration V2/V3 : fusion en mémoire uniquement ; le fichier n'est réécrit qu'à ta prochaine modification.
  try {
    const raw = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'))
    const added = Object.keys(migrateCoachDb(raw)).filter((k) => !(k in raw))
    if (added.length) console.log(`Migration V2/V3 (à la lecture, fichier inchangé) : ${added.join(', ')}`)
  } catch {
    console.warn('Attention : data/coach-db.json est illisible. Une copie de sécurité existe dans data/coach-db.backup.json.')
  }
}

// ---------- Utilitaires ----------
const uid = () => crypto.randomBytes(6).toString('hex')

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { maxBuffer: 32 * 1024 * 1024, timeout: 180000, ...opts }, (err, stdout, stderr) => {
      if (err) {
        err.stderr = stderr
        reject(err)
      } else resolve({ stdout, stderr })
    })
  })
}

const isMissing = (err) => err && err.code === 'ENOENT'

function makeUpload(subdir, allowed, maxMb) {
  return multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => cb(null, path.join(UPLOADS_DIR, subdir)),
      filename: (_req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase()
        cb(null, `${Date.now()}-${uid()}${ext}`)
      },
    }),
    limits: { fileSize: maxMb * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase()
      if (allowed.has(ext)) cb(null, true)
      else cb(Object.assign(new Error(`Format non pris en charge (${ext || 'inconnu'}). Formats acceptés : ${[...allowed].join(', ')}`), { french: true }))
    },
  })
}

const uploadPhoto = makeUpload('photos', IMAGE_EXT, 40)
const uploadMeal = makeUpload('meals', IMAGE_EXT, 40)
const uploadVision = makeUpload('vision', IMAGE_EXT, 40)
const uploadVideo = makeUpload('videos', VIDEO_EXT, 2048)

// Convertit une URL « /uploads/... » en chemin disque, uniquement à l'intérieur de data/uploads.
function uploadUrlToPath(url) {
  if (typeof url !== 'string' || !url.startsWith('/uploads/')) return null
  let rel
  try {
    rel = decodeURIComponent(url.slice('/uploads/'.length))
  } catch {
    return null
  }
  const full = path.resolve(UPLOADS_DIR, rel)
  if (!full.startsWith(UPLOADS_DIR + path.sep)) return null
  return full
}

const safeUnlink = (p) => {
  try {
    if (p && fs.existsSync(p)) fs.unlinkSync(p)
  } catch {
    /* ignore */
  }
}

// ---------- Réglages Apple Santé (data/coach-settings.json) ----------
const defaultSettings = () => ({
  webhookToken: crypto.randomBytes(24).toString('hex'),
  allowLanWebhook: false,
  inboxEnabled: true,
  inboxPath: path.join(DATA_DIR, 'apple-health-inbox'),
  inboxDaysWindow: 30,
  preferredStepSource: '',
  archiveProcessed: true,
})

function saveSettings(next) {
  const tmp = SETTINGS_FILE + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 })
  fs.renameSync(tmp, SETTINGS_FILE)
}

function loadSettings() {
  const defaults = defaultSettings()
  if (!fs.existsSync(SETTINGS_FILE)) {
    saveSettings(defaults)
    return defaults
  }
  try {
    const raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'))
    const merged = { ...defaults, ...raw }
    if (!merged.webhookToken) merged.webhookToken = defaults.webhookToken
    if (JSON.stringify(merged) !== JSON.stringify(raw)) saveSettings(merged)
    return merged
  } catch {
    console.warn('Attention : data/coach-settings.json est illisible. Réglages par défaut utilisés (fichier non modifié).')
    return defaults
  }
}

let settings = loadSettings()
const listenHost = process.env.COACH_HOST || (settings.allowLanWebhook === true ? '0.0.0.0' : '127.0.0.1')

// ---------- Écritures Apple Santé ----------
const userError = (message, status = 400) => Object.assign(new Error(message), { french: true, status })

function readDb() {
  try {
    return migrateCoachDb(JSON.parse(fs.readFileSync(DB_FILE, 'utf8')))
  } catch {
    throw userError('Base de données illisible : rien n’a été modifié.', 500)
  }
}

/** Lecture, fusion et écriture d'un seul tenant (aucun await : aucune autre écriture ne peut s'intercaler). */
function applyImport(days, { overwriteManual = false, sourceTag, log, backup = false }) {
  const current = readDb()
  if (backup) fs.copyFileSync(DB_FILE, path.join(DATA_DIR, 'coach-db.avant-import.json'))
  const { db, changes, report } = mergeAppleHealthDays(current, days, { overwriteManual, sourceTag })
  const entry = {
    id: uid(),
    at: new Date().toISOString(),
    ...log,
    updatedDays: report.updatedDays,
    insertedDays: report.insertedDays,
    insertedScans: report.insertedScans,
    skippedManualFields: report.skippedManualFields.length,
  }
  // Historique nutritionnel repris d'un fichier : l'XP se met à jour sans rafale de « LEVEL UP ».
  if (sourceTag !== 'raccourci_ios' && changes.some((c) => c.field === 'proteinG')) db.settings = { ...db.settings, quietLevelUp: true }
  db.appleHealthImports = [entry, ...db.appleHealthImports].slice(0, 50)
  writeDbAtomic(db)
  // Facultatif et sans attente : un échec de Rappels n’affecte jamais l’import.
  if (db.remindersSettings?.syncAfterImport) setImmediate(() => reminders.sync().catch((e) => console.warn(`Rappels après import : ${e.message}`)))
  return { changes, report, entry }
}

// ---------- Application ----------
const app = express()

// Sécurité réseau : depuis une autre machine, seul le webhook est accessible.
const LOCAL_IPS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
app.use((req, res, next) => {
  if (LOCAL_IPS.has(req.socket.remoteAddress)) return next()
  if (req.method === 'POST' && req.path === '/api/apple-health/ingest') return next()
  res.status(403).json({ error: 'Accès refusé depuis le réseau.' })
})

// Le jeton est vérifié avant de lire le moindre octet du corps.
const sha = (v) => crypto.createHash('sha256').update(String(v)).digest()
function requireToken(req, res, next) {
  const given = req.get('x-coach-token') || /^Bearer\s+(.+)$/i.exec(req.get('authorization') || '')?.[1] || ''
  if (!given || !crypto.timingSafeEqual(sha(given.trim()), sha(settings.webhookToken))) {
    return res.status(401).json({ error: 'Jeton manquant ou incorrect.' })
  }
  next()
}

app.post('/api/apple-health/ingest', requireToken, express.json({ limit: '1mb', type: () => true }), (req, res, next) => {
  // Diagnostic Raccourcis iOS, sur demande : DEBUG_INGEST=1 npm start
  if (process.env.DEBUG_INGEST === '1') console.log('[INGEST BODY]', JSON.stringify(req.body))
  try {
    const { date, day, ignored, sourceName } = normalizeShortcutPayload(req.body)
    if (day.steps !== undefined) Object.assign(day, { stepsBySource: { [sourceName]: day.steps }, stepSource: sourceName })
    // Essai à blanc (bouton « Tester le webhook ») : mêmes contrôles et même fusion, rien n'est écrit.
    if (req.body?.dryRun === true) {
      const { changes, report } = mergeAppleHealthDays(readDb(), { [date]: day }, { sourceTag: 'raccourci_ios' })
      return res.json({ ok: true, dryRun: true, date, updatedFields: [...new Set(changes.map((c) => c.field))], keptManual: report.skippedManualFields.map((s) => s.field), ignored })
    }
    const { changes, report } = applyImport({ [date]: day }, { sourceTag: 'raccourci_ios', log: { via: 'raccourci_ios', sourceName, firstDate: date, lastDate: date, totalDays: 1 } })
    res.json({
      ok: true,
      date,
      updatedFields: [...new Set(changes.map((c) => c.field))],
      keptManual: report.skippedManualFields.map((s) => s.field),
      ignored,
    })
  } catch (e) {
    next(e)
  }
})

app.use(express.json({ limit: '50mb' }))

app.get('/api/health', async (_req, res) => {
  const probe = async (bin) => {
    try {
      await run(bin, ['-version'], { timeout: 8000 })
      return true
    } catch {
      return false
    }
  }
  res.json({ ok: true, ffmpeg: await probe('ffmpeg'), ffprobe: await probe('ffprobe') })
})

// Révision de la base : empêche un onglet ouvert d'écraser un import arrivé entre-temps.
const revisionOf = (text) => crypto.createHash('sha1').update(text).digest('hex')

app.get('/api/data', (_req, res) => {
  try {
    const text = fs.readFileSync(DB_FILE, 'utf8')
    res.set('X-Coach-Rev', revisionOf(text)).set('Cache-Control', 'no-store').json(migrateCoachDb(JSON.parse(text)))
  } catch (e) {
    console.error(e)
    res.status(500).json({ error: 'Impossible de lire la base de données (data/coach-db.json). Vérifie que le fichier existe et n’est pas corrompu.' })
  }
})

/** Vrai si la base reçue est en retard sur le disque. « * » = remplacement volontaire (import d'une sauvegarde). */
function isStale(rev, incoming) {
  if (rev === '*') return false
  let text
  try {
    text = fs.readFileSync(DB_FILE, 'utf8')
  } catch {
    return false
  }
  if (rev) return rev !== revisionOf(text)
  // Sans révision (ancien onglet) : refusé seulement s'il ignore le dernier import Apple Santé.
  try {
    const last = JSON.parse(text).appleHealthImports?.[0]?.id
    return !!last && !(incoming.appleHealthImports ?? []).some((e) => e.id === last)
  } catch {
    return false
  }
}

app.put('/api/data', (req, res) => {
  const b = req.body
  if (!b || typeof b !== 'object' || Array.isArray(b) || !isPlainObj(b.settings) || !isPlainObj(b.program)) {
    return res.status(400).json({ error: 'Données invalides : la sauvegarde a été refusée pour protéger ta base.' })
  }
  if (isStale(req.get('x-coach-rev'), b)) {
    return res.status(409).json({ error: 'La base a changé entre-temps (import de données) : rechargement nécessaire.' })
  }
  try {
    writeDbAtomic(migrateCoachDb(b))
    res.set('X-Coach-Rev', revisionOf(fs.readFileSync(DB_FILE, 'utf8')))
    res.json({ ok: true, savedAt: new Date().toISOString() })
  } catch (e) {
    console.error(e)
    res.status(500).json({ error: 'Écriture impossible sur le disque : la sauvegarde a échoué. Vérifie l’espace disque et les droits du dossier data.' })
  }
})

const sendUploaded = (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Aucun fichier reçu.' })
  res.json({ url: `/uploads/${path.basename(path.dirname(req.file.path))}/${req.file.filename}` })
}
app.post('/api/upload/photo', uploadPhoto.single('file'), sendUploaded)
app.post('/api/upload/meal', uploadMeal.single('file'), sendUploaded)
app.post('/api/upload/vision', uploadVision.single('file'), sendUploaded)

// ---------- Météo (Open-Meteo, sans clé) et inventaire local de la garde-robe ----------
const WEATHER_CACHE = path.join(DATA_DIR, 'weather-cache.json')
const meteo = async (endpoint, lat, lon, date, hourly) => {
  const url = `https://api.open-meteo.com/v1/${endpoint}?latitude=${lat}&longitude=${lon}&hourly=${hourly}&timezone=Europe%2FParis&start_date=${date}&end_date=${date}`
  const res = await fetch(url, { signal: AbortSignal.timeout(10000) })
  if (!res.ok) throw new Error(`Open-Meteo ${res.status}`)
  return (await res.json()).hourly
}
app.get('/api/weather', async (_req, res) => {
  try {
    const { lat, lon } = readDb().wardrobe.settings
    const coord = (v, fallback) => (Number.isFinite(v) && Math.abs(v) <= 180 ? Number(v.toFixed(3)) : fallback)
    const la = coord(lat, 48.857)
    const lo = coord(lon, 2.352)
    const date = localDateStr(new Date())
    const key = `${date}|${la}|${lo}`
    try {
      const cached = JSON.parse(fs.readFileSync(WEATHER_CACHE, 'utf8'))
      if (cached.key === key && Date.now() - Date.parse(cached.data.fetchedAt) < 60 * 60 * 1000) return res.json(cached.data)
    } catch {
      /* pas de cache lisible : on interroge le service */
    }
    // Ressentie et pluie en mm : modèle Météo-France (AROME), qui ne publie pas de probabilité de pluie ;
    // la probabilité vient du modèle par défaut d'Open-Meteo.
    const [arome, best] = await Promise.all([
      meteo('meteofrance', la, lo, date, 'apparent_temperature,precipitation'),
      meteo('forecast', la, lo, date, 'precipitation_probability'),
    ])
    const at = (serie, name, time) => serie[name]?.[serie.time.indexOf(time)] ?? null
    const data = {
      date,
      fetchedAt: new Date().toISOString(),
      hours: arome.time.map((time) => ({ heure: time.slice(11, 16), ressentie: at(arome, 'apparent_temperature', time), pluiePct: at(best, 'precipitation_probability', time), pluieMm: at(arome, 'precipitation', time) })),
    }
    fs.writeFileSync(WEATHER_CACHE, JSON.stringify({ key, data }))
    res.json(data)
  } catch (e) {
    console.warn(`Météo : ${e.message}`)
    res.status(502).json({ error: 'Météo indisponible pour le moment : saisis-la à la main.' })
  }
})
// Lecture seule du fichier déposé localement (data/ n'est jamais versionné).
app.get('/api/wardrobe/inventory', (_req, res) => {
  try {
    res.set('Cache-Control', 'no-store').json({ found: true, text: fs.readFileSync(path.join(DATA_DIR, 'imports', 'inventaire-garde-robe.md'), 'utf8') })
  } catch {
    res.json({ found: false })
  }
})

// Formules et corrections de style, dans le même dossier local que la base.
app.get('/api/wardrobe/style', (_req, res) => {
  res.set('Cache-Control', 'no-store')
  let text
  try {
    text = fs.readFileSync(path.join(DATA_DIR, 'wardrobe-style.yaml'), 'utf8')
  } catch {
    return res.json({ found: false })
  }
  try {
    res.json({ found: true, data: parseYaml(text) })
  } catch (e) {
    res.status(400).json({ error: `wardrobe-style.yaml illisible, ligne ${e.linePos?.[0]?.line ?? '?'} : vérifie l’indentation.` })
  }
})

// Méthode Harada : fichier local facultatif, même principe que le style de la garde-robe.
app.get('/api/harada/file', (_req, res) => {
  res.set('Cache-Control', 'no-store')
  let text
  try {
    text = fs.readFileSync(path.join(DATA_DIR, 'harada-2027.yaml'), 'utf8')
  } catch {
    return res.json({ found: false })
  }
  try {
    res.json({ found: true, data: parseYaml(text) })
  } catch (e) {
    res.status(400).json({ error: `harada-2027.yaml illisible, ligne ${e.linePos?.[0]?.line ?? '?'} : vérifie l’indentation.` })
  }
})

// ---------- Apple Rappels (macOS) ----------
// Une instance de test (COACH_DATA_DIR) ne touche jamais aux vrais Rappels, sauf demande explicite.
const reminders = createRemindersBridge({
  readDb,
  writeDb: writeDbAtomic,
  disabled: !!process.env.COACH_DATA_DIR && !process.env.COACH_REMINDERS_TEST,
})
app.get('/api/reminders/status', async (_req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store').json(await reminders.status())
  } catch (e) {
    next(e)
  }
})
app.post('/api/reminders/sync', async (req, res, next) => {
  // Exiger du JSON empêche une page web quelconque de déclencher la synchro par un simple formulaire.
  if (!req.is('application/json')) return res.status(415).json({ error: 'Requête refusée.' })
  try {
    res.json(await reminders.sync())
  } catch (e) {
    next(e)
  }
})
app.post('/api/reminders/toggle', express.json({ limit: '4kb' }), async (req, res, next) => {
  if (!req.is('application/json')) return res.status(415).json({ error: 'Requête refusée.' })
  const { taskId, externalId, done } = req.body ?? {}
  const text = (v) => typeof v === 'string' && v.length > 0 && v.length <= 300
  if (typeof done !== 'boolean' || !(text(taskId) || text(externalId))) return res.status(400).json({ error: 'Demande invalide : indique la tâche et son état (done).' })
  try {
    res.json(await reminders.toggle({ taskId: text(taskId) ? taskId : undefined, externalId: text(externalId) ? externalId : undefined, done }))
  } catch (e) {
    next(e)
  }
})
setInterval(() => {
  let enabled = false
  try {
    enabled = readDb().remindersSettings.enabled === true
  } catch {
    return
  }
  if (enabled) reminders.sync().catch((e) => console.warn(`Rappels : ${e.message}`))
}, 5 * 60 * 1000).unref()

// ---------- Import de l'ancien Planner 2027 (lecture seule) ----------
const PLANNER_DIR = process.env.COACH_PLANNER_DIR || path.join(os.homedir(), 'dev', 'planner-2027')
function plannerImport(write) {
  const planner = readPlanner(PLANNER_DIR)
  if (!planner) return { found: false, added: {}, titles: {}, skipped: [], parity: [] }
  const current = readDb()
  const { db, ...report } = mapPlanner(current, planner, { images: planImages(PLANNER_DIR, UPLOADS_DIR, write, current.plannerImported) })
  if (write && JSON.stringify(db) !== JSON.stringify(current)) {
    // Copie d'avant le premier import : un second clic ne la remplace pas.
    const safety = path.join(DATA_DIR, 'coach-db.avant-planner.json')
    if (!fs.existsSync(safety)) fs.copyFileSync(DB_FILE, safety)
    // L'XP importée ajuste le niveau sans annonce « Level up ».
    if (Object.keys(report.added).length) db.settings = { ...db.settings, quietLevelUp: true }
    writeDbAtomic(db)
  }
  return { found: true, ...report }
}
app.get('/api/planner/preview', (_req, res, next) => {
  try {
    res.json(plannerImport(false))
  } catch (e) {
    next(e)
  }
})
app.post('/api/planner/import', (req, res, next) => {
  if (!req.is('application/json')) return res.status(415).json({ error: 'Requête refusée.' })
  try {
    res.json(plannerImport(true))
  } catch (e) {
    next(e)
  }
})

app.delete('/api/files', (req, res) => {
  const p = uploadUrlToPath(req.body?.url)
  if (!p) return res.status(400).json({ error: 'Chemin refusé.' })
  safeUnlink(p)
  res.json({ ok: true })
})

app.delete('/api/video-original', (req, res) => {
  const p = uploadUrlToPath(req.body?.url)
  if (!p || !p.startsWith(path.join(UPLOADS_DIR, 'videos') + path.sep)) {
    return res.status(400).json({ error: 'Chemin refusé.' })
  }
  safeUnlink(p)
  res.json({ ok: true })
})

app.get('/api/knowledge', (_req, res) => {
  const out = []
  const read = (file, id) => {
    try {
      const content = fs.readFileSync(file, 'utf8')
      const m = content.match(/^#\s+(.+)$/m)
      out.push({ id, title: m ? m[1].trim() : id, content })
    } catch {
      /* fichier absent */
    }
  }
  try {
    for (const f of fs.readdirSync(KNOWLEDGE_DIR).filter((n) => n.endsWith('.md')).sort()) {
      read(path.join(KNOWLEDGE_DIR, f), f.replace(/\.md$/, ''))
    }
  } catch {
    /* dossier absent */
  }
  read(path.join(DATA_DIR, 'athlete-profile.md'), 'athlete-profile')
  res.json(out)
})

// ---------- Fichiers orphelins (médias que plus aucune donnée ne référence) ----------
const URL_RE = /\/uploads\/(?:photos|meals|videos|sheets|vision)\/[A-Za-z0-9._-]+/g

function findOrphans(minAgeMin) {
  let referenced
  try {
    referenced = new Set(fs.readFileSync(DB_FILE, 'utf8').match(URL_RE) ?? [])
  } catch {
    return { error: 'Base illisible : nettoyage refusé par sécurité.' }
  }
  const now = Date.now()
  const orphans = []
  let recent = 0
  for (const d of SUBDIRS) {
    for (const name of fs.readdirSync(path.join(UPLOADS_DIR, d))) {
      const full = path.join(UPLOADS_DIR, d, name)
      const st = fs.statSync(full)
      if (!st.isFile()) continue
      const url = `/uploads/${d}/${name}`
      if (referenced.has(url)) continue
      // Les fichiers très récents peuvent appartenir à une action pas encore enregistrée : on les épargne.
      if ((now - st.mtimeMs) / 60000 < minAgeMin) {
        recent++
        continue
      }
      orphans.push({ url, path: full, size: st.size })
    }
  }
  return { orphans, recent }
}

const minAgeOf = (v) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Math.max(0, Number(v)) : 10)

app.get('/api/orphans', (req, res) => {
  const r = findOrphans(minAgeOf(req.query.minAge))
  if (r.error) return res.status(500).json({ error: r.error })
  res.json({ count: r.orphans.length, bytes: r.orphans.reduce((s, o) => s + o.size, 0), recent: r.recent, files: r.orphans.map((o) => o.url) })
})

app.post('/api/orphans/clean', (req, res) => {
  const r = findOrphans(minAgeOf(req.body?.minAge))
  if (r.error) return res.status(500).json({ error: r.error })
  let freed = 0
  for (const o of r.orphans) {
    safeUnlink(o.path)
    freed += o.size
  }
  res.json({ deleted: r.orphans.length, freed })
})

// ---------- Extracteur vidéo : 8 images clés + planche contact 4x2 ----------
app.post('/api/extract-video-frames', uploadVideo.single('video'), async (req, res) => {
  const file = req.file
  if (!file) return res.status(400).json({ error: 'Aucune vidéo reçue.' })
  const id = `${Date.now()}-${uid()}`
  const sheetsDir = path.join(UPLOADS_DIR, 'sheets')
  const created = []
  const dropOriginal = String(req.body?.deleteOriginal) === 'true'
  try {
    // 1) Durée exacte D
    let duration = NaN
    try {
      const { stdout } = await run('ffprobe', [
        '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', file.path,
      ])
      duration = parseFloat(stdout.trim())
    } catch (e) {
      if (isMissing(e)) throw Object.assign(new Error(FFMPEG_MISSING), { status: 503 })
      throw Object.assign(new Error('Impossible de lire cette vidéo. Essaie un autre fichier (mp4, mov, webm, m4v).'), { status: 422 })
    }
    if (!Number.isFinite(duration) || duration <= 0) {
      throw Object.assign(new Error('Durée de la vidéo illisible. Essaie un autre fichier.'), { status: 422 })
    }

    // 2) 8 timestamps régulièrement espacés entre 5 % et 95 % de D
    const timestamps = Array.from({ length: 8 }, (_, i) => Math.round(duration * (0.05 + (i * 0.9) / 7) * 1000) / 1000)

    // 3) Une image par timestamp (largeur max 640 px), seek rapide (-ss avant -i)
    const framePaths = timestamps.map((_, i) => path.join(sheetsDir, `${id}-f${i + 1}.jpg`))
    framePaths.forEach((p) => created.push(p))
    try {
      await Promise.all(
        timestamps.map((t, i) =>
          run('ffmpeg', [
            '-y', '-v', 'error', '-ss', t.toFixed(3), '-i', file.path,
            '-frames:v', '1', '-vf', "scale='min(640,iw)':-2", '-q:v', '3', framePaths[i],
          ]),
        ),
      )
    } catch (e) {
      if (isMissing(e)) throw Object.assign(new Error(FFMPEG_MISSING), { status: 503 })
      throw Object.assign(new Error('FFmpeg n’a pas réussi à extraire les images de cette vidéo.'), { status: 422 })
    }
    if (!framePaths.every((p) => fs.existsSync(p))) {
      throw Object.assign(new Error('Certaines images n’ont pas pu être extraites. Essaie une vidéo plus longue ou un autre format.'), { status: 422 })
    }

    // 4) Planche contact 4x2 (aucun drawtext : les numéros sont dessinés côté interface)
    const sheetPath = path.join(sheetsDir, `${id}-sheet.jpg`)
    created.push(sheetPath)
    await run('ffmpeg', [
      '-y', '-v', 'error', '-framerate', '1', '-start_number', '1',
      '-i', path.join(sheetsDir, `${id}-f%d.jpg`),
      '-vf', 'tile=4x2', '-frames:v', '1', '-q:v', '2', sheetPath,
    ])

    const originalUrl = `/uploads/videos/${file.filename}`
    if (dropOriginal) safeUnlink(file.path)

    res.json({
      id,
      duration,
      timestamps,
      sheetUrl: `/uploads/sheets/${id}-sheet.jpg`,
      frames: timestamps.map((t, i) => ({ index: i + 1, t, url: `/uploads/sheets/${id}-f${i + 1}.jpg` })),
      originalUrl: dropOriginal ? null : originalUrl,
    })
  } catch (e) {
    created.forEach(safeUnlink)
    safeUnlink(file.path)
    const status = e.status || (isMissing(e) ? 503 : 500)
    if (!e.status) console.error(e)
    res.status(status).json({ error: isMissing(e) ? FFMPEG_MISSING : e.status ? e.message : 'Erreur pendant l’analyse de la vidéo.' })
  }
})

// ---------- Apple Santé : réglages ----------
const lanAddresses = () =>
  Object.values(os.networkInterfaces())
    .flat()
    .filter((n) => n && n.family === 'IPv4' && !n.internal)
    .map((n) => n.address)

const settingsView = () => ({
  ...settings,
  localIps: lanAddresses(),
  port: PORT,
  listeningHost: listenHost,
  restartRequired: !process.env.COACH_HOST && (settings.allowLanWebhook === true) !== (listenHost === '0.0.0.0'),
})

/** null = tout l'historique. */
function parseWindow(value, fallback) {
  if (value === undefined) return fallback
  if (value === null || ['', 'all', 'null', '0', 0].includes(value)) return null
  const n = Number(value)
  if (!Number.isInteger(n) || n < 1 || n > 36500) throw userError('Période d’import invalide.')
  return n
}

app.get('/api/apple-health/settings', (_req, res) => res.set('Cache-Control', 'no-store').json(settingsView()))

app.put('/api/apple-health/settings', (req, res, next) => {
  try {
    const b = isPlainObj(req.body) ? req.body : {}
    const nextSettings = { ...settings }
    for (const key of ['allowLanWebhook', 'inboxEnabled', 'archiveProcessed']) if (typeof b[key] === 'boolean') nextSettings[key] = b[key]
    if (typeof b.preferredStepSource === 'string') nextSettings.preferredStepSource = b.preferredStepSource.slice(0, 100)
    if ('inboxDaysWindow' in b) nextSettings.inboxDaysWindow = parseWindow(b.inboxDaysWindow, settings.inboxDaysWindow)
    if (typeof b.inboxPath === 'string' && b.inboxPath !== settings.inboxPath) {
      // Guillemets d'un copier-coller Windows et raccourci « ~/ » acceptés.
      const typed = b.inboxPath.trim().replace(/^["']|["']$/g, '').replace(/^~(?=[/\\]|$)/, os.homedir())
      if (typed && !path.isAbsolute(typed)) throw userError('Indique le chemin complet du dossier.')
      const p = path.resolve(typed || defaultSettings().inboxPath)
      if (p === path.parse(p).root || p === DATA_DIR || p === os.homedir() || p === TMP_DIR || p.startsWith(UPLOADS_DIR)) {
        throw userError('Choisis un dossier réservé aux exports Apple Santé.')
      }
      fs.mkdirSync(p, { recursive: true })
      nextSettings.inboxPath = p
    }
    if (b.regenerateToken === true) nextSettings.webhookToken = crypto.randomBytes(24).toString('hex')
    saveSettings(nextSettings)
    settings = nextSettings
    res.json(settingsView())
  } catch (e) {
    next(e)
  }
})

// ---------- Apple Santé : import d'un fichier (tâche de fond, aperçu puis validation) ----------
fs.mkdirSync(TMP_DIR, { recursive: true })
// Restes d'un arrêt en cours d'import.
for (const name of fs.readdirSync(TMP_DIR)) safeUnlink(path.join(TMP_DIR, name))

const jobs = new Map()
setInterval(() => {
  for (const [id, job] of jobs) if (job.status !== 'running' && Date.now() - job.createdAt > 3600000) jobs.delete(id)
}, 300000).unref()

const uploadHealth = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, TMP_DIR),
    filename: (_req, file, cb) => cb(null, `${Date.now()}-${uid()}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 4 * 1024 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (['.zip', '.xml'].includes(path.extname(file.originalname).toLowerCase())) cb(null, true)
    else cb(userError('Envoie le fichier .zip ou .xml exporté par l’app Santé.'))
  },
})

app.post('/api/apple-health/upload', uploadHealth.single('file'), (req, res, next) => {
  const file = req.file
  if (!file) return res.status(400).json({ error: 'Aucun fichier reçu.' })
  try {
    const daysWindow = parseWindow(req.body?.daysWindow, settings.inboxDaysWindow)
    const preferredStepSource = String(req.body?.preferredStepSource ?? settings.preferredStepSource).slice(0, 100)
    const originalName = Buffer.from(file.originalname, 'latin1').toString('utf8')
    const id = crypto.randomUUID()
    const job = { status: 'running', progress: { phase: 'opening', bytesRead: 0, totalBytes: 0, recordsMatched: 0 }, originalName, preferredStepSource, controller: new AbortController(), createdAt: Date.now() }
    jobs.set(id, job)
    job.done = parseAppleHealthFile({
      filePath: file.path,
      originalName,
      daysWindow,
      preferredStepSource,
      signal: job.controller.signal,
      onProgress: (p) => (job.progress = p),
    })
      .then((result) => Object.assign(job, { status: 'ready', result }))
      .catch((e) => {
        if (!e.french) console.error(e)
        Object.assign(job, { status: 'error', error: e.french ? e.message : 'Import impossible : fichier illisible.' })
      })
      .finally(() => safeUnlink(file.path))
    res.json({ jobId: id })
  } catch (e) {
    safeUnlink(file.path)
    next(e)
  }
})

/** Jours du job avec la source de pas choisie (sans modifier le résultat gardé en mémoire). */
const daysFor = (job, preferred) =>
  applyStepSource(Object.fromEntries(Object.entries(job.result.days).map(([d, v]) => [d, { ...v }])), preferred)

app.get('/api/apple-health/job/:jobId', (req, res, next) => {
  const job = jobs.get(req.params.jobId)
  if (!job) return res.status(404).json({ error: 'Import introuvable ou déjà terminé.' })
  const base = { status: job.status, fileName: job.originalName, progress: job.progress }
  if (job.status === 'error') return res.json({ ...base, error: job.error })
  if (job.status !== 'ready') return res.json(base)
  try {
    const preferred = String(req.query.preferredStepSource ?? job.preferredStepSource)
    const days = daysFor(job, preferred)
    const shown = Object.keys(days).sort().slice(-14)
    const { changes, report } = mergeAppleHealthDays(readDb(), days, { overwriteManual: req.query.overwriteManual === 'true' })
    res.json({
      ...base,
      preview: {
        days: Object.fromEntries(shown.map((d) => [d, days[d]])),
        summary: job.result.summary,
        stepsTotal: Object.values(days).reduce((a, d) => a + (d.steps ?? 0), 0),
        detectedSources: job.result.detectedSources,
        defaultStepSource: job.result.defaultStepSource,
        diff: { ...report, changes: changes.filter((c) => shown.includes(c.date)), totalChanges: changes.length },
      },
    })
  } catch (e) {
    next(e)
  }
})

app.post('/api/apple-health/job/:jobId/commit', (req, res, next) => {
  const job = jobs.get(req.params.jobId)
  if (!job) return res.status(404).json({ error: 'Import introuvable ou déjà terminé.' })
  if (job.status !== 'ready') return res.status(409).json({ error: job.error || 'La lecture du fichier n’est pas terminée.' })
  try {
    const preferred = String(req.body?.preferredStepSource ?? job.preferredStepSource)
    const { report } = applyImport(daysFor(job, preferred), {
      overwriteManual: req.body?.overwriteManual === true,
      sourceTag: 'import_apple_health',
      backup: true,
      log: { via: 'upload', fileName: job.originalName, sources: job.result.allSources, firstDate: job.result.summary.firstDate, lastDate: job.result.summary.lastDate, totalDays: job.result.summary.totalDays },
    })
    jobs.delete(req.params.jobId)
    res.json({ ok: true, ...report })
  } catch (e) {
    next(e)
  }
})

app.delete('/api/apple-health/job/:jobId', async (req, res) => {
  const job = jobs.get(req.params.jobId)
  if (!job) return res.status(404).json({ error: 'Import introuvable ou déjà terminé.' })
  jobs.delete(req.params.jobId)
  job.controller.abort()
  await job.done // le flux est fermé et le fichier temporaire supprimé
  res.json({ ok: true })
})

app.get('/api/apple-health/history', (_req, res, next) => {
  try {
    res.json(readDb().appleHealthImports)
  } catch (e) {
    next(e)
  }
})

// ---------- Apple Santé : dossier surveillé ----------
const inboxSizes = new Map() // chemin -> taille au relevé précédent
const inboxBlocked = new Set() // fichiers en échec ou impossibles à déplacer : pas de nouvel essai tant qu'ils ne changent pas
let inboxBusy = false

async function importInboxFile(filePath, name) {
  const result = await parseAppleHealthFile({ filePath, originalName: name, daysWindow: settings.inboxDaysWindow, preferredStepSource: settings.preferredStepSource })
  const { report } = applyImport(result.days, {
    sourceTag: 'import_apple_health',
    backup: true,
    log: { via: 'inbox', fileName: name, sources: result.allSources, firstDate: result.summary.firstDate, lastDate: result.summary.lastDate, totalDays: result.summary.totalDays },
  })
  console.log(`Apple Santé : « ${name} » importé (${report.insertedDays} jour(s) ajouté(s), ${report.updatedDays} mis à jour).`)
}

function archive(filePath, name) {
  if (!settings.archiveProcessed) return fs.unlinkSync(filePath)
  const dir = path.join(path.dirname(filePath), 'processed')
  fs.mkdirSync(dir, { recursive: true })
  const now = new Date()
  const stamp = `${localDateStr(now)}_${String(now.getHours()).padStart(2, '0')}-${String(now.getMinutes()).padStart(2, '0')}`
  let target = path.join(dir, `${stamp}_${name}`)
  if (fs.existsSync(target)) target = path.join(dir, `${stamp}_${uid()}_${name}`)
  fs.renameSync(filePath, target)
}

async function scanInbox() {
  if (inboxBusy || !settings.inboxEnabled) return
  inboxBusy = true
  try {
    const dir = settings.inboxPath
    fs.mkdirSync(dir, { recursive: true })
    const seen = new Set()
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile() || entry.name.startsWith('.') || !/\.(zip|xml)$/i.test(entry.name)) continue
      const full = path.join(dir, entry.name)
      const st = fs.statSync(full)
      const signature = `${full}|${st.size}|${st.mtimeMs}`
      seen.add(full)
      const previous = inboxSizes.get(full)
      inboxSizes.set(full, st.size)
      if (previous !== st.size || st.size === 0 || inboxBlocked.has(signature)) continue
      try {
        await importInboxFile(full, entry.name)
        inboxBlocked.add(signature)
        archive(full, entry.name)
      } catch (e) {
        const message = e.french ? e.message : 'Import impossible : fichier illisible ou non déplaçable.'
        console.warn(`Apple Santé : « ${entry.name} » — ${message}`)
        if (!inboxBlocked.has(signature)) {
          inboxBlocked.add(signature)
          try {
            applyImport({}, { sourceTag: 'import_apple_health', log: { via: 'inbox', fileName: entry.name, error: message } })
          } catch {
            /* base illisible : déjà signalé */
          }
        }
      }
    }
    for (const key of inboxSizes.keys()) if (!seen.has(key)) inboxSizes.delete(key)
  } catch {
    console.warn('Apple Santé : dossier surveillé inaccessible.')
  } finally {
    inboxBusy = false
  }
}
setInterval(scanInbox, Number(process.env.COACH_INBOX_MS) || 10000).unref()

app.use('/api', (_req, res) => res.status(404).json({ error: 'Route inconnue.' }))

// ---------- Fichiers statiques ----------
app.use('/uploads', express.static(UPLOADS_DIR, { maxAge: '1h' }))

if (fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
  app.use(express.static(DIST_DIR))
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) return next()
    res.sendFile(path.join(DIST_DIR, 'index.html'))
  })
} else {
  app.get('/', (_req, res) =>
    res
      .status(200)
      .type('html')
      .send('<meta charset="utf-8"><body style="font-family:sans-serif;padding:2rem"><h2>CoachOS 2027</h2><p>L’application n’est pas encore construite. Lance <code>npm run build</code> puis relance <code>npm start</code>.</p>'),
  )
}

// Erreurs (multer, JSON invalide…) — toujours en JSON et en français
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError) {
    const msg = err.code === 'LIMIT_FILE_SIZE' ? 'Fichier trop volumineux.' : 'Envoi du fichier impossible : champ ou nombre de fichiers inattendu.'
    return res.status(413).json({ error: msg })
  }
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Données trop volumineuses pour être enregistrées.' })
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Données illisibles (JSON invalide).' })
  // Les messages que nous écrivons nous-mêmes sont déjà en français ; on ne laisse jamais passer un message technique anglais.
  res.status(err.status || 400).json({ error: err.french ? err.message : 'Requête invalide.' })
})

const server = app.listen(PORT, listenHost, (error) => {
  // Express 5 signale ici les échecs d'écoute : sans ce test, un port occupé passait pour un démarrage réussi.
  if (error) {
    console.error(error.code === 'EADDRINUSE'
      ? `CoachOS n’a pas démarré : le port ${PORT} est déjà utilisé (un autre CoachOS tourne sans doute). Ferme-le, puis relance.`
      : `CoachOS n’a pas démarré : ${error.message}`)
    process.exit(1)
  }
  backupDb()
  if (MIRROR_DIR) console.log(`Sauvegardes : data/backups et ${MIRROR_DIR}`)
  console.log(`CoachOS 2027 : http://localhost:${PORT}`)
  if (listenHost === '0.0.0.0') {
    console.log(`Webhook iPhone : ACTIVÉ sur le réseau local — ${lanAddresses().map((ip) => `http://${ip}:${PORT}/api/apple-health/ingest`).join(' , ') || 'aucune adresse détectée'}`)
  } else {
    console.log('Webhook iPhone : désactivé sur le réseau (accessible depuis cet ordinateur uniquement).')
  }
})
// Un export de plusieurs gigaoctets peut dépasser les 5 minutes par défaut.
server.requestTimeout = 30 * 60 * 1000
