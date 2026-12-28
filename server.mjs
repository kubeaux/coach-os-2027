// Serveur local CoachOS 2027 — Node + Express + multer, port 4174.
// Sert /dist (production) + API /api/* + fichiers /uploads/*.
import express from 'express'
import multer from 'multer'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { buildSeed } from './server/seed.mjs'

const PORT = Number(process.env.PORT) || 4174
const HOST = process.env.HOST || 'localhost'
const ROOT = path.dirname(fileURLToPath(import.meta.url))
// COACH_DATA_DIR (facultatif) permet de tester sur une copie sans toucher à data/ ; par défaut : ./data
const DATA_DIR = process.env.COACH_DATA_DIR ? path.resolve(process.env.COACH_DATA_DIR) : path.join(ROOT, 'data')
const DB_FILE = path.join(DATA_DIR, 'coach-db.json')
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads')
const DIST_DIR = path.join(ROOT, 'dist')
const KNOWLEDGE_DIR = path.join(ROOT, 'knowledge')
const SUBDIRS = ['photos', 'meals', 'videos', 'sheets']

const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif'])
const VIDEO_EXT = new Set(['.mp4', '.mov', '.webm', '.m4v'])

const FFMPEG_MISSING =
  'FFmpeg est introuvable sur cet ordinateur. Installe-le puis relance l’application : ' +
  'sous Windows : winget install --id Gyan.FFmpeg -e — sous Mac : brew install ffmpeg.'

// ---------- Dossiers & base de départ (jamais d'écrasement d'une base existante) ----------
fs.mkdirSync(DATA_DIR, { recursive: true })
for (const d of SUBDIRS) fs.mkdirSync(path.join(UPLOADS_DIR, d), { recursive: true })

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
}

// ---------- Migration non destructive V1 -> V2 ----------
// Préserve 100 % des champs existants ; ajoute uniquement les clés V2 manquantes avec des valeurs par défaut sûres
// (vides : aucune donnée physiologique n'est inventée). Ne modifie jamais l'objet reçu et n'écrit rien sur le disque.
const WEEK_DAYS = ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim']
const isPlainObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const isMissingVal = (v) => v === undefined || v === null

export function migrateCoachDb(raw) {
  if (!isPlainObj(raw)) return raw
  const out = { ...raw }
  const fill = (key, make) => {
    if (isMissingVal(out[key])) out[key] = make()
  }
  // checkins : { 'AAAA-MM-JJ': { date, restingHr?, hrv?, stress?, morningEnergy?, perceivedLoad?, battery?, mood?, notes?, source } }
  fill('checkins', () => ({}))
  // soreness : { epaules?: { status: 'ok'|'tension'|'douleur', date, note? }, … } — zone absente = jamais renseignée
  fill('soreness', () => ({}))
  // bodyScans : [{ id, date, bodyFatPct?, leanMassKg?, source: 'saisi'|'estime'|'importe' }]
  fill('bodyScans', () => [])
  // recipes : [{ id, name, photoUrl, kcal, protein, carbs, fat, prepMinutes, tags, ingredients }]
  fill('recipes', () => [])
  fill('weeklyMenu', () => ({ days: Object.fromEntries(WEEK_DAYS.map((d) => [d, []])) }))
  if (isPlainObj(out.weeklyMenu)) {
    const days = isPlainObj(out.weeklyMenu.days) ? { ...out.weeklyMenu.days } : {}
    for (const d of WEEK_DAYS) if (isMissingVal(days[d])) days[d] = []
    out.weeklyMenu = { ...out.weeklyMenu, days }
  }
  // milestones : [{ id, title, targetDate, startDate, category, progressPct }]
  fill('milestones', () => [])
  fill('coachNotes', () => ({}))
  if (isPlainObj(out.coachNotes)) {
    const c = { ...out.coachNotes }
    if (isMissingVal(c.nutritionNote)) c.nutritionNote = ''
    if (isMissingVal(c.nutritionNoteUpdatedAt)) c.nutritionNoteUpdatedAt = null
    if (isMissingVal(c.weeklyNote)) c.weeklyNote = ''
    if (isMissingVal(c.weeklyNoteUpdatedAt)) c.weeklyNoteUpdatedAt = null
    out.coachNotes = c
  }
  return out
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
  // Contrôle de migration V2 : fusion en mémoire uniquement ; le fichier n'est réécrit qu'à ta prochaine modification.
  try {
    const raw = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'))
    const added = Object.keys(migrateCoachDb(raw)).filter((k) => !(k in raw))
    if (added.length) console.log(`Migration V2 (à la lecture, fichier inchangé) : ${added.join(', ')}`)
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

// ---------- Application ----------
const app = express()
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

app.get('/api/data', (_req, res) => {
  try {
    res.json(migrateCoachDb(JSON.parse(fs.readFileSync(DB_FILE, 'utf8'))))
  } catch (e) {
    console.error(e)
    res.status(500).json({ error: 'Impossible de lire la base de données (data/coach-db.json). Vérifie que le fichier existe et n’est pas corrompu.' })
  }
})

app.put('/api/data', (req, res) => {
  const b = req.body
  if (!b || typeof b !== 'object' || Array.isArray(b) || !isPlainObj(b.settings) || !isPlainObj(b.program)) {
    return res.status(400).json({ error: 'Données invalides : la sauvegarde a été refusée pour protéger ta base.' })
  }
  try {
    writeDbAtomic(migrateCoachDb(b))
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
const URL_RE = /\/uploads\/(?:photos|meals|videos|sheets)\/[A-Za-z0-9._-]+/g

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
  res.status(err.french ? 400 : err.status || 400).json({ error: err.french ? err.message : 'Requête invalide.' })
})

app.listen(PORT, HOST, () => {
  console.log(`CoachOS 2027 : http://localhost:${PORT}`)
})
