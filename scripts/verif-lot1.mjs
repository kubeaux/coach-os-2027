// Lot 1 : mode journée, plan du jour et pont Rappels « [COS:…] ». Rappels est simulé en mémoire : rien ne
// touche à l'application Rappels ni à data/. Données 100 % fictives. Lancer : npm run verif
import { createRemindersBridge } from '../apple-reminders-bridge.mjs'
import * as core from '../mcp-dist/core.mjs'
import { migrateCoachDb } from '../server/migrate.mjs'
import { buildSeed } from '../server/seed.mjs'

let failures = 0
function check(name, got, expected) {
  const ok = JSON.stringify(got) === JSON.stringify(expected)
  if (!ok) failures++
  console.log(`${ok ? 'OK   ' : 'ÉCHEC'} ${name}${ok ? '' : ` — obtenu ${JSON.stringify(got)}, attendu ${JSON.stringify(expected)}`}`)
}

const pad = (n) => String(n).padStart(2, '0')
const now = new Date()
const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
const habit = (id, extra = {}) => ({ id, title: `Quête ${id}`, pillar: 'vie', xpReward: 20, recurrence: 'quotidienne', completedDates: [], active: true, createdAt: '2026-01-01', freq: 'daily', unit: 'fois', target: 1, status: 'active', periods: [{ start: '2026-01-01' }], pauses: [], log: {}, ...extra })
function base() {
  const db = migrateCoachDb(buildSeed())
  return { ...db, tasks: [], quests: [habit('lire', { time: '08:00' }), habit('marche', { pillar: 'corps' })], remindersSettings: { enabled: false, listName: '' } }
}
const plan = (db, day = today) => core.quests(core.prepare(db), day, 7).planDuJour

console.log('— Mode journée et plan du jour')
{
  const green = plan(base(), '2027-01-05')
  check('3 à 5 entrées, avec horaire ou moment, XP et pilier', [green.length >= 3 && green.length <= 5, green.every((e) => e.when && Number.isFinite(e.xp) && e.pillarLabel)], [true, true])
  const many = base()
  many.quests = Array.from({ length: 9 }, (_, i) => habit(`q${i}`))
  check('jamais plus de 5', plan(many, '2027-01-05').length, 5)
  const red = { ...base(), dayModes: { '2027-01-05': { mode: 'rouge' } } }
  const ids = plan(red, '2027-01-05').map((e) => e.id)
  check('rouge : repos et repos vocal, ni séance ni acting ni quête physique', [ids.includes('rest-body'), ids.includes('rest-voice'), ids.some((i) => ['training', 'acting', 'marche'].includes(i))], [true, true, false])
  const series = { ...base(), quests: [habit('lire', { completedDates: ['2027-01-03', '2027-01-05'], log: { '2027-01-03': 1, '2027-01-05': 1 } })], settings: { ...base().settings, hunterSince: '2027-01-01' } }
  const run = (db) => core.quests(core.prepare(db), '2027-01-05', 7).serieJours
  check('sans mode rouge le trou casse la série ; avec, elle est protégée sans compter le jour', [run(series), run({ ...series, dayModes: { '2027-01-04': { mode: 'rouge' } } })], [1, 2])
}

/** Fausse application Rappels. */
function phone() {
  const items = []
  let n = 0
  const run = async (action, p) => {
    if (action === 'read') return { items: structuredClone(items) }
    const out = { created: [], completed: [], removed: [], errors: 0 }
    for (const c of p.removes ?? []) {
      items.splice(items.findIndex((i) => i.id === c.id), 1)
      out.removed.push(c)
    }
    for (const c of p.creates) {
      const id = `r${++n}`
      items.push({ id, name: c.name, body: c.body, completed: !!c.completed, completionDate: null, modificationDate: new Date().toISOString(), dueDate: null, alldayDueDate: null })
      out.created.push({ taskId: c.taskId, id, completed: !!c.completed })
    }
    for (const c of p.completes) {
      items.find((i) => i.id === c.id).completed = c.completed
      out.completed.push(c)
    }
    return out
  }
  const manual = (name, body = '') => items.push({ id: `m${++n}`, name, body, completed: false, completionDate: null, modificationDate: new Date().toISOString(), dueDate: null, alldayDueDate: null })
  const tick = (body, done = true) => {
    const item = items.find((i) => i.body === body)
    item.completed = done
    item.completionDate = done ? new Date().toISOString() : null
  }
  return { items, run, manual, tick }
}
function setup() {
  let db = base()
  let writes = 0
  const p = phone()
  const bridge = createRemindersBridge({ readDb: () => structuredClone(db), writeDb: (x) => { db = x; writes++ }, run: p.run, platform: 'darwin', cos: async () => ({ items: (d, day) => core.reminderItems(core.prepare(d), day), state: core.reminderState, apply: core.applyReminderCheck, suspended: core.reminderSuspended }) })
  return { p, bridge, get db() { return db }, set db(x) { db = x }, get writes() { return writes } }
}
const tag = (id) => `[COS:${today}:${id}]`
const quest = (s, id) => s.db.quests.find((q) => q.id === id)

console.log('— Rappels [COS:…]')
{
  const s = setup()
  await s.bridge.sync()
  const bodies = s.p.items.map((i) => i.body).sort()
  check('quêtes du plan et skincare envoyées, avec la balise', [bodies.includes(tag('lire')), bodies.includes(tag('marche')), bodies.includes(tag('skin-am')), bodies.includes(tag('skin-pm')), bodies.every((b) => b.startsWith('[COS:'))], [true, true, true, true, true])
  const count = s.p.items.length
  const before = s.writes
  await s.bridge.sync()
  check('deuxième synchro : aucun doublon, aucune écriture', [s.p.items.length, s.writes], [count, before])

  s.p.tick(tag('lire'))
  s.p.tick(tag('skin-am'))
  const report = await s.bridge.sync()
  check('coché sur l’iPhone : quête et skincare faites, aucune tâche créée', [quest(s, 'lire').completedDates.includes(today), s.db.lookAndSkincare.logs[today].morningComplete, s.db.tasks.length, report.imported], [true, true, 0, 0])
  const snapshot = JSON.stringify(s.db)
  await s.bridge.sync()
  check('resynchroniser ne recrédite rien', JSON.stringify(s.db) === snapshot, true)

  s.p.tick(tag('lire'), false)
  await s.bridge.sync()
  check('décoché sur l’iPhone : quête décochée', quest(s, 'lire').completedDates.includes(today), false)
  s.db = core.applyReminderCheck(s.db, today, 'marche', true)
  await s.bridge.sync()
  check('coché dans CoachOS : rappel coché', s.p.items.find((i) => i.body === tag('marche')).completed, true)
  s.db = core.applyReminderCheck(s.db, today, 'marche', false)
  await s.bridge.sync()
  check('décoché dans CoachOS : rappel décoché', s.p.items.find((i) => i.body === tag('marche')).completed, false)

  s.p.items.splice(s.p.items.findIndex((i) => i.body === tag('lire')), 1)
  await s.bridge.sync()
  check('rappel supprimé sur l’iPhone : pas recréé, quête conservée', [s.p.items.some((i) => i.body === tag('lire')), !!quest(s, 'lire')], [false, true])

  s.p.manual('Balise inconnue', tag('disparue'))
  s.p.manual('Vieille balise', '[COS:2020-01-01:lire]')
  await s.bridge.sync()
  check('quête supprimée ou date ancienne : ignorée, jamais de tâche', s.db.tasks.length, 0)

  s.p.manual('Quête lire')
  await s.bridge.sync()
  check('rappel saisi à la main (même titre) : tâche à 10 XP', s.db.tasks.map((t) => t.xpReward), [10])

  s.db = { ...s.db, tasks: [...s.db.tasks, { id: 't1', title: 'Ancienne', pillar: 'vie', period: 'matin', xpReward: 20, done: false }] }
  s.p.manual('Ancienne', 'coachos:t1')
  await s.bridge.sync()
  check('ancienne balise coachos: toujours reliée, sans doublon', [s.db.tasks.length, !!s.db.tasks.find((t) => t.id === 't1').externalId], [2, true])
}
{
  const s = setup()
  const broken = createRemindersBridge({ readDb: () => s.db, writeDb: (x) => { s.db = x }, run: s.p.run, platform: 'darwin', cos: async () => { throw new Error('mcp-dist absent') } })
  s.p.manual('Quête', tag('lire'))
  const report = await broken.sync()
  check('logique des quêtes absente : avertissement et aucune tâche générique', [!!report.warning, s.db.tasks.length], [true, 0])
}

console.log('— Épingles Harada vers Rappels')
{
  const s = setup()
  const action = { id: 'voix', pillarId: 'p', slot: 0, title: 'Geste fictif', robotCriteria: 'fait', type: 'daily', cueTime: '08:15', pinnedThisWeek: true, createdAt: today, logs: {} }
  s.db = { ...s.db, harada: { ...s.db.harada, actions: [action] } }
  const next = new Date(now.getTime() + 86400000)
  const tomorrow = `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`
  const count = (body) => s.p.items.filter((i) => i.body === body).length
  await s.bridge.sync()
  await s.bridge.sync()
  check('aujourd’hui et demain, sans doublon', [count(tag('harada:voix')), count(`[COS:${tomorrow}:harada:voix]`)], [1, 1])
  check('demain : seulement les épingles à heure fixe', s.p.items.filter((i) => i.body.startsWith(`[COS:${tomorrow}:`)).length, 1)
  s.p.tick(tag('harada:voix'))
  await s.bridge.sync()
  await s.bridge.sync()
  check('coché sur l’iPhone : action validée une seule fois', s.db.harada.actions[0].logs, { [today]: 1 })
  s.p.tick(tag('harada:voix'), false)
  await s.bridge.sync()
  check('décoché sur l’iPhone', s.db.harada.actions[0].logs, {})
  s.db = { ...s.db, remindersSettings: { ...s.db.remindersSettings, cosSynced: {} } }
  await s.bridge.sync()
  check('état local perdu : le rappel de demain n’est pas recréé', count(`[COS:${tomorrow}:harada:voix]`), 1)
}

console.log('— Épingle retirée : le rappel de demain disparaît')
{
  const s = setup()
  const action = { id: 'voix', pillarId: 'p', slot: 0, title: 'Geste fictif', robotCriteria: 'fait', type: 'daily', cueTime: '08:15', pinnedThisWeek: true, createdAt: today, logs: {} }
  s.db = { ...s.db, harada: { ...s.db.harada, actions: [action] } }
  const next = new Date(now.getTime() + 86400000)
  const tomorrow = `[COS:${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}:harada:voix]`
  const count = (body) => s.p.items.filter((i) => i.body === body).length
  const pin = (pinnedThisWeek) => { s.db = { ...s.db, harada: { ...s.db.harada, actions: [{ ...s.db.harada.actions[0], pinnedThisWeek }] } } }
  await s.bridge.sync()
  pin(false)
  await s.bridge.sync()
  check('retirée : demain enlevé, aujourd’hui gardé', [count(tomorrow), count(tag('harada:voix'))], [0, 1])
  pin(true)
  await s.bridge.sync()
  await s.bridge.sync()
  check('remise : recréé une seule fois', count(tomorrow), 1)
}

console.log('— Jour rouge : rappels suspendus')
{
  const s = setup()
  const action = { id: 'voix', pillarId: 'voix-corps', slot: 0, title: 'Geste fictif', robotCriteria: 'fait', type: 'daily', cueTime: '08:15', pinnedThisWeek: true, createdAt: today, logs: {} }
  s.db = { ...s.db, quests: [habit('lire'), habit('jeu', { pillar: 'acting' }), habit('marche', { pillar: 'corps' })], harada: { ...s.db.harada, actions: [action] } }
  const has = (id) => s.p.items.filter((i) => i.body === tag(id)).length
  const mode = (m) => { s.db = { ...s.db, dayModes: m ? { [today]: { mode: m } } : {} } }
  await s.bridge.sync()
  s.p.tick(tag('marche'))
  await s.bridge.sync()
  mode('rouge')
  const report = await s.bridge.sync()
  check('rouge : acting et voix retirés ; lecture, skincare et rappel coché gardés', [has('jeu'), has('harada:voix'), has('lire'), has('skin-am'), has('marche'), report.removed], [0, 0, 1, 1, 1, 2])
  check('seconde synchro : rien à refaire', (await s.bridge.sync()).removed ?? 0, 0)
  mode()
  await s.bridge.sync()
  await s.bridge.sync()
  check('retour au vert : recréés une seule fois', [has('jeu'), has('harada:voix')], [1, 1])
  s.p.items.splice(s.p.items.findIndex((i) => i.body === tag('lire')), 1)
  mode('rouge')
  await s.bridge.sync()
  mode()
  await s.bridge.sync()
  check('rappel supprimé à la main : toujours pas recréé', has('lire'), 0)
}

console.log(failures ? `\n${failures} échec(s)` : '\nTout est conforme (Lot 1).')
if (failures) process.exit(1)
