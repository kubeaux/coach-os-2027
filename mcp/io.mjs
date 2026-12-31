// Accès disque du serveur MCP et du briefing « live » : lecture, sauvegarde puis écriture atomique.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { migrateCoachDb } from '../server/migrate.mjs'

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
export const DATA_DIR = process.env.COACH_DATA_DIR ? path.resolve(process.env.COACH_DATA_DIR) : path.join(ROOT, 'data')
const DB_FILE = path.join(DATA_DIR, 'coach-db.json')
const KEEP = 20

export async function loadCore() {
  const file = path.join(ROOT, 'mcp-dist', 'core.mjs')
  if (!fs.existsSync(file)) throw new Error('mcp-dist/core.mjs absent : lance « npm run build » dans le dossier CoachOS.')
  return import(pathToFileURL(file).href)
}

const readText = () => {
  try {
    return fs.readFileSync(DB_FILE, 'utf8')
  } catch {
    throw new Error('Base CoachOS introuvable (data/coach-db.json).')
  }
}
const parse = (text) => {
  try {
    return migrateCoachDb(JSON.parse(text))
  } catch {
    throw new Error('Base CoachOS illisible : rien n’a été modifié.')
  }
}
export const readDb = () => parse(readText())

/** Date du jour ; COACH_TODAY la fige, uniquement sur une copie de la base (COACH_DATA_DIR), pour les tests. */
export const todayOf = (core) => {
  const forced = process.env.COACH_TODAY
  return process.env.COACH_DATA_DIR && /^\d{4}-\d{2}-\d{2}$/.test(forced ?? '') ? forced : core.today()
}

/** Copie datée avant écriture ; seules les copies du même préfixe sont renouvelées (les quotidiennes restent). */
function backup(text, tag) {
  const dir = path.join(DATA_DIR, 'backups')
  fs.mkdirSync(dir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  fs.writeFileSync(path.join(dir, `${tag}-${stamp}-${crypto.randomBytes(2).toString('hex')}.json`), text, { encoding: 'utf8', flag: 'wx', mode: 0o600 })
  const old = fs.readdirSync(dir).filter((f) => f.startsWith(`${tag}-`) && f.endsWith('.json')).sort().slice(0, -KEEP)
  for (const f of old) fs.unlinkSync(path.join(dir, f))
}

/** Sauvegarde, puis fichier temporaire unique et renommage. Recommence si la base a changé entre-temps. */
export function writeDb(mutate, tag = 'pre-mcp') {
  for (let attempt = 0; attempt < 3; attempt++) {
    const text = readText()
    const { db, result } = mutate(parse(text))
    backup(text, tag)
    const tmp = `${DB_FILE}.mcp-${process.pid}-${crypto.randomBytes(3).toString('hex')}.tmp`
    const fd = fs.openSync(tmp, 'wx')
    try {
      fs.writeFileSync(fd, JSON.stringify(db, null, 2), 'utf8')
      fs.fsyncSync(fd)
    } finally {
      fs.closeSync(fd)
    }
    if (readText() === text) {
      fs.renameSync(tmp, DB_FILE)
      return result
    }
    fs.unlinkSync(tmp)
  }
  throw new Error('La base change en ce moment (CoachOS l’enregistre) : réessaie dans un instant.')
}
