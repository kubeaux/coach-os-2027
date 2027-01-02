// Lot 6 : mécanique du Système (quête quotidienne, coffre, compétences, annonces). Données 100 % fictives.
// Lancer : npm run verif
import * as core from '../mcp-dist/core.mjs'
import { migrateCoachDb } from '../server/migrate.mjs'
import { buildSeed } from '../server/seed.mjs'

let failures = 0
function check(name, got, expected) {
  const ok = JSON.stringify(got) === JSON.stringify(expected)
  if (!ok) failures++
  console.log(`${ok ? 'OK   ' : 'ÉCHEC'} ${name}${ok ? '' : ` — obtenu ${JSON.stringify(got)}, attendu ${JSON.stringify(expected)}`}`)
}

const today = process.env.COACH_TODAY || '2027-01-20'
const addDays = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10)
const pillar = (id, index, extra = {}) => ({ id, index, name: `Pilier ${id}`, ...extra })
const action = (id, extra = {}) => ({ id, pillarId: 'p', slot: 0, title: `Action ${id}`, robotCriteria: 'fait', type: 'daily', pinnedThisWeek: false, createdAt: addDays(today, -30), logs: {}, ...extra })
const habit = (id, extra = {}) => ({ id, title: `Quête ${id}`, pillar: 'vie', xpReward: 20, recurrence: 'quotidienne', completedDates: [], active: true, createdAt: '2026-01-01', freq: 'daily', unit: 'fois', target: 1, status: 'active', periods: [{ start: '2026-01-01' }], pauses: [], log: {}, ...extra })
function base(actions = [], { quests = [], pillars = [pillar('p', 0)], ...extra } = {}) {
  const db = migrateCoachDb(buildSeed())
  return core.prepare({ ...db, tasks: [], quests, logs: [], dayModes: {}, remindersSettings: { enabled: false, listName: '' }, settings: { ...db.settings, hunterSince: '2026-01-01' }, harada: { ...db.harada, pillars, actions }, ...extra })
}
const one = (db, id) => db.harada.actions.find((a) => a.id === id)

const done = (id, extra = {}) => habit(id, { log: { [today]: 1 }, completedDates: [today], ...extra })
const noSkin = (db) => ({ ...db, lookAndSkincare: { ...db.lookAndSkincare, morningRoutine: [], eveningRoutine: [] }, program: { ...db.program, startedOn: '2099-01-01' } })
const five = (make) => ['a', 'b', 'c', 'd', 'e'].map((id) => make(id))

// Cinq tâches du Top 3 : elles passent devant la séance et la routine, le plan est donc entièrement connu.
const dayTasks = (d, doneAt) => five((id) => ({ id, title: `Tâche ${id}`, pillar: 'vie', period: 'matin', xpReward: 10, done: !!doneAt, dueDate: d, top3: d, ...(doneAt ? { doneAt } : {}) }))

console.log('— Données')
{
  const old = buildSeed()
  delete old.dayQuests
  check('ancienne base : dayQuests ajouté vide', migrateCoachDb(old).dayQuests, {})
}

console.log('— Quête quotidienne et coffre')
{
  const open = noSkin(base([], { quests: five((id) => habit(id)) }))
  const q = core.questState(open, today)
  check('rien de fait : pas de coffre, rang E', [q.done, q.total, q.complete, q.rank], [0, 5, false, 'E'])
  check('coffre refusé tant que ce n’est pas fini', core.openChest(open, today, 'x').dayQuests, {})
  const full = noSkin(base([], { tasks: dayTasks(today, today) }))
  check('journée pleine : rang S', [core.questState(full, today).complete, core.questState(full, today).rank], [true, 'S'])
  const once = core.openChest(full, today, 'x')
  const twice = core.openChest(once, today, 'y')
  check('ouvert deux fois : un seul gain', [twice.dayQuests[today].openedAt, core.snapshot(twice, today).xp - core.snapshot(full, today).xp], ['x', 25])
  check('le coffre ne touche aucun attribut', core.snapshot(once, today).attrXp, core.snapshot(full, today).attrXp)
  const y = addDays(today, -1)
  const past = noSkin(base([], { tasks: dayTasks(y, y) }))
  check('coffre d’hier ouvrable', Object.keys(core.openChest(past, y, 'x').dayQuests), [y])
  const red = noSkin(base([], { quests: [habit('a')], dayModes: { [today]: { mode: 'rouge' } } }))
  const r = core.questState(red, today)
  check('rouge : récupération finissable, sans rang, même bonus', [r.recovery, r.complete, r.rank ?? null, core.openChest(red, today, 'x').dayQuests[today].xp], [true, true, null, 25])
  const empty = noSkin({ ...base([], { quests: [] }), actingRoutine: base().actingRoutine })
  const e = core.questState({ ...empty, quests: [done('voix', { pillar: 'acting', freq: 'weekly' })] }, today)
  check('un plan non fini ne donne rien', e.complete, false)
}

console.log('— Compétences')
{
  const days = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [addDays(today, -i), 1]))
  const db = base([
    action('lie', { questId: 'fois', skillName: 'Nom court', logs: {} }),
    action('seule', { slot: 1, logs: days(4) }),
    action('vide', { slot: 2 }),
  ], { quests: [habit('fois', { log: days(9) }), habit('min', { unit: 'min', target: 30, min: 10, log: { [today]: 45, [addDays(today, -1)]: 20 } })] })
  const s = core.skills(db, today)
  check('liée comptée une fois, sous son nom court ; minutes en jours ; vide absente', s.map((x) => [x.id, x.name, x.count, x.level]), [['fois', 'Nom court', 9, 3], ['harada:seule', 'Action seule', 4, 2], ['min', 'Quête min', 2, 1]])
  const auto = base([], { quests: [habit('sport', { auto: 'sport', log: {} })], logs: [{ id: 'l', date: today, week: 1, exercises: [{ id: 'e', sets: [{ reps: 8, weight: 20, rir: 2 }] }] }] })
  check('validation automatique comptée', core.skills(auto, today).map((x) => x.count), [1])
}

console.log('— Annonces')
{
  const before = noSkin(base([], { quests: [habit('a'), habit('w', { freq: 'weekly', target: 3 })] }))
  const after = { ...before, quests: [done('a'), before.quests[1]] }
  const news = core.announcements(core.snapshot(before, today), core.snapshot(after, today))
  check('un gain s’annonce (XP, attribut, compétence, série)', [news[0].startsWith('+20 XP'), news.some((n) => n.startsWith('Compétence : Quête a niv. 1')), news.some((n) => n.startsWith('Série'))], [true, true, true])
  check('décocher n’annonce rien', core.announcements(core.snapshot(after, today), core.snapshot(before, today)), [])
  const one3 = { ...before, quests: [before.quests[0], habit('w', { freq: 'weekly', target: 3, log: { [today]: 4 } })] }
  const two3 = { ...before, quests: [before.quests[0], habit('w', { freq: 'weekly', target: 3, log: { [today]: 5 } })] }
  check('au-delà de l’objectif, sans XP : la progression est montrée', core.announcements(core.snapshot(one3, today), core.snapshot(two3, today)), ['Quête w : 5/3'])
}

console.log(failures ? `\n${failures} échec(s)` : '\nTout est conforme (Lot 6).')
if (failures) process.exit(1)
