// Maintient exports/coachos-live.md (briefing sans finances). Lancer : node exports/update-live-briefing.mjs
// COACHOS_EXPORT_DIR : copie aussi le fichier dans ce dossier (Drive, iCloud…). Rien n'est envoyé sans cette variable.
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { ROOT, loadCore, readDb, todayOf } from '../mcp/io.mjs'

export async function updateLiveBriefing() {
  const extra = process.env.COACHOS_EXPORT_DIR
  // Une instance de test (COACH_DATA_DIR) n'écrase jamais le briefing réel.
  const dirs = [...new Set([process.env.COACH_DATA_DIR ? null : path.join(ROOT, 'exports'), extra ? path.resolve(extra) : null].filter(Boolean))]
  if (!dirs.length) return []
  const core = await loadCore()
  const text = core.briefing(core.prepare(readDb()), todayOf(core))
  return dirs.map((dir) => {
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, 'coachos-live.md')
    fs.writeFileSync(`${file}.${process.pid}.tmp`, text, { encoding: 'utf8', mode: 0o600 })
    fs.renameSync(`${file}.${process.pid}.tmp`, file)
    return file
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  updateLiveBriefing()
    .then((files) => console.error(files.length ? `Briefing à jour : ${files.join(', ')}` : 'Instance de test : aucun fichier écrit.'))
    .catch((e) => { console.error(e.message); process.exitCode = 1 })
}
