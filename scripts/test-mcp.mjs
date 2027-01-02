// Test du serveur MCP sur une copie temporaire de la base (avec des repères financiers qui ne doivent jamais sortir).
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { migrateCoachDb } from '../server/migrate.mjs'
import { buildSeed } from '../server/seed.mjs'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const SERVER = path.join(ROOT, 'mcp-server.mjs')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'coachos-mcp-'))
const data = path.join(tmp, 'data')
const out = path.join(tmp, 'exports')
fs.mkdirSync(data)
const DB = path.join(data, 'coach-db.json')
const real = path.join(ROOT, 'data', 'coach-db.json')
const db = migrateCoachDb(fs.existsSync(real) ? JSON.parse(fs.readFileSync(real, 'utf8')) : buildSeed())
// Date figée : les attentes (échéance « Résonances ») ne périment pas. COACH_TODAY permet d’en essayer une autre.
const today = process.env.COACH_TODAY || '2027-01-20'
const CANARY = 'REPERE_PRIVE'
db.finances.accounts.push({ id: 'z', name: `${CANARY}_compte`, amount: 987654 })
db.goals2027.push({ id: 'zg', title: `${CANARY}_objectif`, current: 1, target: 987654, unit: '€', note: '', auto: 'savings', pillar: 'finances' })
db.quests.push({ id: 'zq', title: `${CANARY}_quete`, pillar: 'finances', xpReward: 10, completedDates: [today], active: true, top3: today })
db.tasks.push({ id: 'zt', title: `${CANARY}_tache`, pillar: 'finances', period: 'matin', xpReward: 10, done: false, top3: today, updatedAt: `${today}T00:00:00Z` })
db.tasks.push({ id: 'zu', title: `Verser 987654 € ${CANARY}_libre`, pillar: 'vie', period: 'matin', xpReward: 10, done: false, updatedAt: `${today}T00:00:00Z` })
const garment = (id, categorie) => ({ id, nom: `Pièce ${id}`, categorie, niveauCouche: 1, chaleur: 2, pluieOk: 'inconnu', contextesAutorises: ['bureau', 'florent', 'sortie', 'contenu'], brasLevesOk: 'inconnu', longueurOk: 'inconnu', confort: 'ok', statut: 'actif', quantite: 1, lieA: '', incompatibilites: [], couleurDominante: '', notes: `${CANARY}_note 987654 €`, aVerifier: [] })
db.wardrobe.pieces = [garment('haut-test', 'haut'), garment('bas-test', 'bas'), garment('chaussure-test', 'chaussures')]
db.wardrobe.wishlist = [{ id: 'w', nom: `${CANARY}_envie`, type: 'achat', priorite: 1, categorieManque: '', statut: 'ouvert', note: '987654 €' }]
db.wardrobe.settings.budgetMensuelEur = 987654
db.wardrobe.wearLogs = []
delete db.wardrobe.jour
db.finances.transactions.push({ id: 'zf', date: today, type: 'depense', category: `${CANARY}_categorie`, label: `${CANARY}_libelle`, amount: 12, account: 'z' })
db.finances.positions = [{ id: 'zp', accountId: 'z', name: `${CANARY}_ligne`, classe: 'ETF', quantity: 1, pru: 1, price: 1, priceDate: today }]
db.finances.liabilities = [{ id: 'zl', name: `${CANARY}_credit`, remaining: 1 }]
// Harada : le journal, les « pourquoi » et les actions d'argent portent le repère et ne doivent jamais sortir.
const action = (id, slot, title) => ({ id, pillarId: 'p', slot, title, robotCriteria: 'fait', type: 'daily', pinnedThisWeek: true, logs: {} })
db.harada = {
  ...db.harada,
  mission: { ...db.harada.mission, title: 'Mission fictive', whys: { ...db.harada.mission.whys, selfTangible: `${CANARY}_pourquoi` } },
  pillars: [{ id: 'p', index: 0, name: 'Études & Finances' }],
  actions: [action('a1', 0, 'Action fictive'), action('a2', 1, `Vérifier le budget ${CANARY}`)],
  journal: { [today]: { mode: 'express', worked: `${CANARY}_journal` } },
  areas: [{ id: 'd', name: 'Carrière & Finances', goals: [
    { id: 'g1', title: 'Objectif fictif', kind: 'input', target: 3, unit: 'films', progress: 1 },
    { id: 'g2', title: `Mettre 987654 € de côté ${CANARY}`, kind: 'outcome', target: 1, unit: '', progress: 0 },
    { id: 'g3', title: `Suivre le budget ${CANARY}`, kind: 'input', target: 1, unit: '', progress: 0 },
  ] }],
}
fs.writeFileSync(DB, JSON.stringify(db, null, 2))
fs.writeFileSync(path.join(data, 'coach-settings.json'), JSON.stringify({ webhookToken: `${CANARY}_jeton` }))

let failures = 0
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'OK   ' : 'ÉCHEC'} ${name}${ok ? '' : ` ${detail}`}`) }
const leaks = (s) => s.includes(CANARY) || s.includes('987654') || /987[\s ]654/.test(s)
const envFor = (write) => ({ PATH: process.env.PATH, COACH_DATA_DIR: data, COACHOS_EXPORT_DIR: out, COACH_TODAY: today, ...(write === undefined ? {} : { COACHOS_MCP_WRITE: write }) })

async function connect(write) {
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [SERVER], env: envFor(write), cwd: os.tmpdir(), stderr: 'ignore' }))
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args })
    return { error: !!r.isError, text: r.content[0].text }
  }
  return { client, call, names: (await client.listTools()).tools.map((t) => t.name) }
}

/** Sortie brute du processus : chaque ligne de stdout doit être un message JSON-RPC. */
function rawStdout(calls) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [SERVER], { env: envFor('1'), cwd: '/' })
    let stdout = ''
    child.stdout.on('data', (d) => (stdout += d))
    const messages = [
      { id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'brut', version: '1' } } },
      { method: 'notifications/initialized' },
      ...(calls ?? [
        { id: 2, method: 'tools/call', params: { name: 'coachos_get_status', arguments: {} } },
        { id: 3, method: 'tools/call', params: { name: 'coachos_add_quest', arguments: { title: 'Test brut' } } },
      ]),
    ]
    // Un seul envoi : les requêtes arrivent collées, comme des appels simultanés.
    child.stdin.write(messages.map((m) => JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n').join(''))
    setTimeout(() => { child.kill(); resolve(stdout) }, 2500)
  })
}

try {
  console.log('— Lecture seule (défaut)')
  const before = fs.readFileSync(DB, 'utf8')
  const ro = await connect()
  check('7 outils de lecture, aucun d’écriture', ro.names.length === 7 && ro.names.every((n) => n.startsWith('coachos_get_')), ro.names)
  check('aucun outil de finances', !ro.names.some((n) => /financ/i.test(n)), ro.names)
  for (const name of ro.names) {
    const r = await ro.call(name)
    check(`${name} répond, sans rien de financier`, !r.error && !leaks(r.text), r.text.slice(0, 300))
  }
  const harada = JSON.parse((await ro.call('coachos_get_quests')).text).harada
  check('quêtes : résumé Harada sans finances', harada.mission === 'Mission fictive' && harada.piliers.length === 1 && harada.piliers[0].nom === 'Études' && harada.epinglees.map((a) => a.titre).join() === 'Action fictive', JSON.stringify(harada))
  const brief = (await ro.call('coachos_get_briefing')).text
  check('briefing : mission et objectifs Harada, sans journal ni « pourquoi »', brief.includes('Mission fictive') && brief.includes('Objectif fictif (1/3 films)') && brief.includes('- Carrière :') && !leaks(brief), brief.slice(0, 300))
  const status = JSON.parse((await ro.call('coachos_get_status')).text)
  const acting = JSON.parse((await ro.call('coachos_get_acting')).text)
  check('statut daté du jour', status.date === today, status.date)
  check('acting : semaine interne et mesure de référence', acting.semaineInterne.debut === '2026-12-30' && acting.mesures.some((m) => m.date === '2026-12-30'), JSON.stringify(acting.semaineInterne))
  // Lectures simultanées : chaque réponse doit être identique à l'appel isolé du même outil.
  const four = ['coachos_get_status', 'coachos_get_nutrition', 'coachos_get_training', 'coachos_get_acting']
  const alone = []
  for (const name of four) alone.push((await ro.call(name)).text)
  let wrong = 0
  for (let i = 0; i < 25; i++) (await Promise.all(four.map((name) => ro.call(name)))).forEach((r, k) => { if (r.error || !r.text || r.text !== alone[k]) wrong++ })
  check('25 × 4 appels en parallèle (Promise.all), tous complets', wrong === 0, `${wrong} réponses fausses ou vides`)
  const second = await connect()
  const both = await Promise.all([ro, second].flatMap((c) => four.map((name) => c.call(name))))
  check('deux serveurs en même temps', both.every((r, k) => !r.error && r.text === alone[k % 4]))
  await second.client.close()
  const burst = (await rawStdout(four.map((name, k) => ({ id: k + 2, method: 'tools/call', params: { name, arguments: {} } })))).split('\n').filter(Boolean)
  const answers = burst.map((l) => { try { return JSON.parse(l) } catch { return null } })
  check('4 requêtes dans un seul envoi : 4 réponses pleines, stdout propre', answers.every((m) => m?.jsonrpc === '2.0') && new Set(answers.filter((m) => m.id >= 2 && m.result?.content?.[0]?.text).map((m) => m.id)).size === 4)
  const acted = JSON.parse(alone[3])
  check('acting : prochaine échéance de l’école enrichie', acted.echeanceEcole?.titre === 'Résonances' && acted.echeanceEcole.repertoire.length === 6 && acted.culture.films.length === 8, JSON.stringify(acted.echeanceEcole))

  check('days hors bornes refusé', (await ro.call('coachos_get_quests', { days: 500 })).error)
  check('outil d’écriture inconnu en lecture seule', (await ro.call('coachos_add_quest', { title: 'x' }).catch(() => ({ error: true }))).error)
  check('la base n’a pas bougé', fs.readFileSync(DB, 'utf8') === before)
  await ro.client.close()

  const fake = await connect('true')
  check('COACHOS_MCP_WRITE=true n’active rien', fake.names.length === 7)
  await fake.client.close()

  console.log('— Écriture (COACHOS_MCP_WRITE=1)')
  const rw = await connect('1')
  check('11 outils', rw.names.length === 11, rw.names)
  const read = () => JSON.parse(fs.readFileSync(DB, 'utf8'))
  const backups = () => (fs.existsSync(path.join(data, 'backups')) ? fs.readdirSync(path.join(data, 'backups')).filter((f) => f.startsWith('pre-mcp-')) : [])
  const start = read()
  for (const [name, args] of [
    ['coachos_set_nutrition_targets', { kcal: 900 }], ['coachos_set_nutrition_targets', {}], ['coachos_log_main_meal', { date: '2099-01-01', slot: 'lunch', type: 'vege' }],
    ['coachos_log_main_meal', { date: '2026-02-30', slot: 'lunch', type: 'vege' }], ['coachos_update_look_plan', { plan: { eveningRoutine: [{ step: 'Actif' }] } }],
    ['coachos_update_look_plan', { plan: { a: 1 } }], ['coachos_add_quest', { title: '   ' }], ['coachos_add_quest', { title: 'x', pillar: 'finances' }],
  ]) {
    const r = await rw.call(name, args).catch((e) => ({ error: true, text: e.message }))
    check(`refusé : ${name} ${JSON.stringify(args)}`, r.error, r.text)
  }
  check('refus : ni écriture ni copie', JSON.stringify(read()) === JSON.stringify(start) && backups().length === 0)

  const ok = [
    ['coachos_set_nutrition_targets', { kcal: 2900, protein: 150 }],
    ['coachos_log_main_meal', { date: today, slot: 'dinner', type: 'vegan' }],
    ['coachos_update_look_plan', { plan: { profile: { priorityOne: 'Test' }, eveningRoutine: [{ step: 'Hydratant', days: [1] }] } }],
    ['coachos_add_quest', { title: 'Tâche ajoutée par Claude' }],
  ]
  for (const [name, args] of ok) { const r = await rw.call(name, args); check(`${name} écrit`, !r.error && !leaks(r.text), r.text) }
  const end = read()
  check('modifications présentes', end.settings.targets.kcal === 2900 && end.vegeTransition.mainMeals[today].dinner === 'vegan' && end.lookAndSkincare.profile.priorityOne === 'Test' && end.tasks.some((t) => t.title === 'Tâche ajoutée par Claude'))
  check('finances, journaux et séances intacts', ['finances', 'logs', 'daily', 'actingRoutine'].every((k) => JSON.stringify(end[k]) === JSON.stringify(start[k])) && JSON.stringify(end.lookAndSkincare.logs) === JSON.stringify(start.lookAndSkincare.logs))
  check('une copie par écriture, égale à la base d’avant', backups().length === 4 && JSON.stringify(JSON.parse(fs.readFileSync(path.join(data, 'backups', backups().sort()[0]), 'utf8'))) === JSON.stringify(start))
  fs.writeFileSync(path.join(data, 'backups', 'coach-db-2026-01-01.json'), '{}')
  for (let i = 0; i < 20; i++) await rw.call('coachos_set_nutrition_targets', { kcal: 2900 + i })
  check('20 copies MCP gardées, copie quotidienne épargnée', backups().length === 20 && fs.existsSync(path.join(data, 'backups', 'coach-db-2026-01-01.json')), backups().length)
  await new Promise((r) => setTimeout(r, 1500))
  const live = path.join(out, 'coachos-live.md')
  check('briefing live écrit, sans rien de financier', fs.existsSync(live) && !leaks(fs.readFileSync(live, 'utf8')))
  check('aucun fichier temporaire oublié', !fs.readdirSync(data).some((f) => f.endsWith('.tmp')))

  fs.writeFileSync(DB, '{cassé')
  const broken = await rw.call('coachos_get_status')
  const brokenWrite = await rw.call('coachos_add_quest', { title: 'x' })
  check('base illisible : erreur claire, pas de plantage, rien écrasé', broken.error && brokenWrite.error && fs.readFileSync(DB, 'utf8') === '{cassé', broken.text)
  await rw.client.close()

  console.log('— stdout brut')
  fs.writeFileSync(DB, before)
  const lines = (await rawStdout()).split('\n').filter(Boolean)
  const clean = lines.every((l) => { try { return JSON.parse(l).jsonrpc === '2.0' } catch { return false } })
  check(`${lines.length} lignes, toutes JSON-RPC`, clean && lines.length === 3, lines.join('\n').slice(0, 300))
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}
console.log(failures ? `\n${failures} échec(s)` : '\nServeur MCP conforme.')
process.exit(failures ? 1 : 0)
