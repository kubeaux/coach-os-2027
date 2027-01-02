// Lot 5 : méthode Harada, compteur hebdo, plan du jour, XP, import et résumé MCP. Données 100 % fictives,
// rien n'est lu dans data/. Lancer : npm run verif (COACH_TODAY permet d'essayer une autre date).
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

console.log('— Migration non destructive')
{
  const old = buildSeed()
  delete old.harada
  Object.assign(old, { hunterStats: { for: { xp: 3, level: 1 } }, targetMode: 'seche', quickMeals: [{ id: 'q' }], coachNotes: { nutritionNote: 'n', nutritionNoteUpdatedAt: null, weeklyNote: 'w', weeklyNoteUpdatedAt: null } })
  const m = migrateCoachDb(old)
  check('harada ajouté vide', [m.harada.actions.length, m.harada.pillars.length, m.harada.reviews.weekly.length, m.harada.mission.whys.selfTangible], [0, 0, 0, ''])
  check('coachNotes garde ses 4 clés', Object.keys(m.coachNotes).sort(), ['nutritionNote', 'nutritionNoteUpdatedAt', 'weeklyNote', 'weeklyNoteUpdatedAt'])
  check('champs hérités préservés', [m.hunterStats.for.xp, m.targetMode, m.quickMeals.length], [3, 'seche', 1])
  const partial = migrateCoachDb({ ...old, harada: { mission: { title: 'T' }, actions: [action('a')], reviews: { weekly: [{ week: '2027-W01' }] } } })
  check('sous-structures complétées sans rien effacer', [partial.harada.mission.title, partial.harada.mission.whys.othersTangible, partial.harada.mission.traps, partial.harada.reviews.weekly.length, partial.harada.reviews.quarterly, partial.harada.actions.length], ['T', '', [], 1, [], 1])
}

console.log('— Semaine ISO et compteur hebdo')
{
  check('samedi 02/01/2027 = 2026-W53, lundi 04/01 = 2027-W01', [core.isoWeek('2027-01-02'), core.isoWeek('2027-01-03'), core.isoWeek('2027-01-04'), core.isoWeek('2026-12-28')], ['2026-W53', '2026-W53', '2027-W01', '2026-W53'])
  let db = base([action('w', { type: 'weekly', targetPerWeek: 3 })])
  const count = (day) => core.weekCount(db, one(db, 'w'), day)
  check('0 / 3', [count('2027-01-02'), core.weekTarget(db, one(db, 'w'))], [0, 3])
  db = core.bump(db, 'w', '2026-12-31', 1)
  check('1 / 3', count('2027-01-02'), 1)
  db = core.bump(core.bump(db, 'w', '2027-01-02', 1), 'w', '2027-01-02', 1)
  check('3 / 3, deux le même jour', [count('2027-01-02'), one(db, 'w').logs['2027-01-02']], [3, 2])
  check('reset le lundi 04/01', count('2027-01-04'), 0)
  db = core.bump(db, 'w', '2027-01-02', -1)
  db = core.bump(db, 'w', '2027-01-02', -1)
  db = core.bump(db, 'w', '2027-01-03', -1)
  check('« − » retire d’aujourd’hui, sinon du dernier jour saisi', one(db, 'w').logs, {})
  check('à zéro, « − » ne change rien', core.bump(db, 'w', '2027-01-03', -1) === db, true)
  const lastWeek = core.bump(base([action('w', { type: 'weekly', targetPerWeek: 3, logs: { '2027-01-03': 1 } })]), 'w', '2027-01-04', -1)
  check('« − » ne touche pas la semaine précédente', one(lastWeek, 'w').logs, { '2027-01-03': 1 })
  const q = core.bumpDay(core.bumpDay(habit('h', { freq: 'weekly', target: 3 }), '2027-01-02', 1), '2027-01-02', 1)
  check('même compteur sur une quête hebdo, recurrence intacte', [q.log, q.completedDates, q.recurrence], [{ '2027-01-02': 2 }, ['2027-01-02'], 'quotidienne'])
}

console.log('— Quête liée : un seul compteur, un seul XP')
{
  const films = habit('films', { freq: 'weekly', target: 3, recurrence: 'hebdo', xpReward: 20 })
  let db = base([action('c', { type: 'weekly', targetPerWeek: 5, questId: 'films' })], { quests: [films] })
  db = core.bump(db, 'c', today, 1)
  check('le compteur et l’objectif sont ceux de la quête', [one(db, 'c').logs, db.quests[0].log, core.weekCount(db, one(db, 'c'), today), core.weekTarget(db, one(db, 'c'))], [{}, { [today]: 1 }, 1, 3])
  check('XP de la quête seule', core.totalXp(core.xpEvents(db, today).filter((e) => e.date === today)), 20)
  check('pas en double dans le bloc semaine', core.weekItems(base([action('c', { type: 'weekly', questId: 'films', pinnedThisWeek: true })], { quests: [films] }), today, 'vert').map((w) => w.id), ['c'])
}

console.log('— Quête liée automatique ou en minutes')
{
  const link = (quest) => {
    const db = base([action('c', { type: 'weekly', targetPerWeek: 3, questId: 'h', pinnedThisWeek: true })], { quests: [habit('h', { freq: 'weekly', target: 3, ...quest })] })
    return [core.stepsAllowed(db, one(db, 'c')), core.weekItems(db, today, 'vert')[0].buttons]
  }
  check('« fois » saisie : boutons', link({}), [true, true])
  check('validation automatique : aucun bouton', link({ auto: 'sport' }), [false, false])
  check('en minutes : aucun bouton', link({ unit: 'min', target: 90 }), [false, false])
}

console.log('— Rappels iPhone des épingles')
{
  const quests = ['q1', 'q2', 'q3', 'q4', 'q5', 'jeu'].map((id) => habit(id))
  const db = base([
    action('lie', { questId: 'jeu', cueTime: '18:30', pinnedThisWeek: true }),
    action('libre', { slot: 1, cueTime: '08:15', pinnedThisWeek: true }),
    action('hebdo', { slot: 2, type: 'weekly', targetPerWeek: 3, pinnedThisWeek: true }),
    action('vieille', { slot: 3, pinnedThisWeek: true, archivedAt: today }),
    action('unique', { slot: 4, type: 'one_off', pinnedThisWeek: true }),
  ], { quests })
  const items = core.planReminders(db, today)
  const of = (id) => items.filter((i) => i.id === id)
  check('liée hors plan : un seul rappel, celui de la quête, à l’heure du geste', of('jeu').map((i) => [i.time, i.early]), [['18:30', true]])
  check('non liée : préfixée, à son heure', of('harada:libre').map((i) => i.time), ['08:15'])
  check('hebdo et archivée non envoyées', [of('harada:hebdo').length, of('harada:vieille').length, of('harada:lie').length], [0, 0, 0])
  const done = core.applyReminderCheck(db, today, 'harada:libre', true)
  const twice = core.applyReminderCheck(done, today, 'harada:libre', true)
  check('coche depuis l’iPhone, rejouée sans effet', [core.reminderState(twice, today, 'harada:libre'), one(twice, 'libre').logs[today]], [true, 1])
  check('décoche', core.reminderState(core.applyReminderCheck(done, today, 'harada:libre', false), today, 'harada:libre'), false)
  const u = core.applyReminderCheck(db, today, 'harada:unique', true)
  check('action unique faite : close aussi les autres jours', core.reminderState(u, addDays(today, 1), 'harada:unique'), true)
  check('archivée : identifiant inconnu', core.reminderState(db, today, 'harada:vieille'), null)
  const red = base([action('v', { pillarId: 'voix-corps', cueTime: '08:15', pinnedThisWeek: true })], { pillars: [pillar('voix-corps', 0)], dayModes: { [today]: { mode: 'rouge' } } })
  check('jour rouge : pilier suspendu non envoyé', core.planReminders(red, today).filter((i) => i.id === 'harada:v').length, 0)
}

console.log('— Jour rouge et place réservée')
{
  const quests = ['a', 'b', 'c', 'd', 'e'].map((id) => habit(id)).concat(habit('voix', { pillar: 'acting' }), habit('jeu', { pillar: 'acting' }))
  const tasks = [1, 2, 3, 4, 5].map((n) => ({ id: `t${n}`, title: `Tâche ${n}`, pillar: 'vie', period: 'matin', xpReward: 10, done: false, dueDate: today }))
  const db = base([action('r', { questId: 'jeu', cueTime: '18:30', pinnedThisWeek: true })], { quests, tasks })
  const ids = core.dayPlan(db, today).map((e) => e.id)
  check('plan plein de tâches : la quête d’acting épinglée reste, 5 entrées, sans doublon', [ids.includes('jeu'), ids.length, new Set(ids).size], [true, 5, 5])
  check('et son rappel part, à l’heure du geste', core.planReminders(db, today).filter((i) => i.id === 'jeu').map((i) => i.time), ['18:30'])
  const red = { ...db, dayModes: { [today]: { mode: 'rouge' } } }
  check('rouge : plus de quête d’acting au plan', core.dayPlan(red, today).some((e) => e.id === 'jeu' || e.id === 'voix'), false)
}

console.log('— Rituel du dimanche')
{
  const w = (d) => [core.ritualWeek(d).week, core.ritualWeek(d).next]
  check('dimanche 3 janvier : revoit 2026-W53, prépare le 4', w('2027-01-03'), ['2026-W53', '2027-01-04'])
  check('lundi et mardi rattrapent la même semaine', [w('2027-01-04'), w('2027-01-05')], [['2026-W53', '2027-01-04'], ['2026-W53', '2027-01-04']])
  check('dès mercredi : la semaine en cours', w('2027-01-06'), ['2027-W01', '2027-01-11'])
  const db = base([action('a')], { quests: [habit('plan', { title: 'Planning du dimanche', freq: 'weekly' })] })
  db.harada.reviews.weekly = [{ week: '2026-W53', summary: '', note: 'ancienne' }]
  check('revue sans « terminé » : bandeau toujours dû', [core.ritualDue(db, '2027-01-03'), core.ritualDue(db, '2027-01-02')], [true, false])
  const once = core.closeRitual(db, '2027-01-04', 'résumé')
  const twice = core.closeRitual(once, '2027-01-05', 'résumé')
  const q = twice.quests[0]
  check('terminé deux fois : habitude cochée une seule fois, au dimanche revu, note gardée', [q.log, twice.harada.reviews.weekly.length, twice.harada.reviews.weekly[0].note, twice.harada.reviews.weekly[0].doneAt], [{ '2027-01-03': 1 }, 1, 'ancienne', '2027-01-04'])
  check('terminé : plus de bandeau', core.ritualDue(twice, '2027-01-05'), false)
}

console.log('— XP et série')
{
  const monday = '2027-01-11'
  const logs = Object.fromEntries([0, 1, 2, 3].map((i) => [addDays(monday, i), 1]))
  const db = base([action('w', { type: 'weekly', targetPerWeek: 3, logs }), action('d', { slot: 1, logs: { [monday]: 1 } })])
  check('10 XP par réalisation, hebdo plafonné à 3', core.actionXp(db).reduce((n, e) => n + e.xp, 0), 40)
  const run = base([action('d', { logs: { [addDays(today, -1)]: 1, [today]: 1 } })])
  check('des coches Harada seules entretiennent la série', core.streak(core.xpEvents(run, today), today, {}), 2)
}

console.log('— « % alive » sur 14 jours')
{
  const days = (n, step = 1) => Object.fromEntries(Array.from({ length: n }, (_, i) => [addDays(today, -1 - i * step), 1]))
  const alive = (a, extra) => core.pillarAlive(base([a], extra), 'p', today)
  check('7 jours faits sur 13 clos', alive(action('d', { logs: days(7) })), 54)
  check('aujourd’hui fait compte', alive(action('d', { logs: { ...days(13), [today]: 1 } })), 100)
  const red = Object.fromEntries([8, 9, 10, 11, 12, 13].map((i) => [addDays(today, -i), { mode: 'rouge' }]))
  check('les jours rouges sont ignorés', alive(action('d', { logs: days(7) }), { dayModes: red }), 100)
  const onRed = { [addDays(today, -1)]: { mode: 'rouge' } }
  check('hebdo : une réalisation un jour rouge compte', alive(action('w', { type: 'weekly', targetPerWeek: 2, logs: { [addDays(today, -1)]: 2 } }), { dayModes: onRed }), 58)
  check('une action créée aujourd’hui ne part pas à 0 %', alive(action('d', { createdAt: today })), null)
  check('pilier vide ou action unique : pas de mesure', [core.pillarAlive(base(), 'p', today), alive(action('o', { type: 'one_off' }))], [null, null])
  check('hebdo : réalisations rapportées à l’attendu', alive(action('w', { type: 'weekly', targetPerWeek: 2, logs: days(2, 5) })), 54)
  const twice = base([action('d', { logs: days(1) })])
  check('deux jours ratés de suite détectés', [core.twoMissed(twice, one(twice, 'd'), today), core.twoMissed(twice, one(twice, 'd'), addDays(today, 2))], [false, true])
}

console.log('— Reprise, jour rouge, une fois')
{
  const idle = [action('d', { logs: { [addDays(today, -3)]: 1 } })]
  check('bandeau quand rien n’est coché hier', core.needsComeback(base(idle), today), true)
  check('jamais en rouge, ni après un jour rouge', [core.needsComeback(base(idle, { dayModes: { [today]: { mode: 'rouge' } } }), today), core.needsComeback(base(idle, { dayModes: { [addDays(today, -1)]: { mode: 'rouge' } } }), today)], [false, false])
  check('pas de bandeau pour des actions créées aujourd’hui', core.needsComeback(base([action('d', { createdAt: today })]), today), false)
  let db = base([action('o', { type: 'one_off', pinnedThisWeek: true })])
  db = core.check(db, 'o', addDays(today, -1), true)
  check('action unique cochée : faite, et sortie du plan le lendemain', [one(db, 'o').doneAt, core.doneOn(db, one(db, 'o'), today), core.pinnedToday(db, today).length], [addDays(today, -1), true, 0])
  db = core.check(db, 'o', today, false)
  check('décochée : rien ne reste', [one(db, 'o').doneAt ?? null, one(db, 'o').logs], [null, {}])
}

console.log('— Plan du jour')
{
  const pins = ['18:00', '07:00', '', '12:00', '09:00', '22:00'].map((cueTime, i) => action(`a${i}`, { slot: i, cueTime, pinnedThisWeek: true, minVersion: `mini ${i}` }))
  const quests = [habit('q1'), habit('q2'), habit('q3')]
  const without = core.dayPlan(base([], { quests }), today)
  const db = base(pins, { quests })
  const plan = core.dayPlan(db, today)
  check('5 entrées au plus, et aucune entrée existante évincée', [plan.length, without.every((e) => plan.some((x) => x.id === e.id))], [5, true])
  const shown = plan.filter((e) => e.kind === 'harada').map((e) => e.when)
  check('les épingles au plus tôt d’abord', shown, ['07:00', '09:00', '12:00', '18:00', '22:00'].slice(0, shown.length))
  check('les autres sont signalées comme masquées', core.hiddenPins(db, today).length, pins.length - shown.length)
  const ids0 = core.planReminders(base([], { quests }), today).map((r) => r.id)
  const ids1 = core.planReminders(db, today).map((r) => r.id)
  check('rappels : les anciens restent, les épingles s’ajoutent même plan plein', [ids0.every((id) => ids1.includes(id)), ids1.length - ids0.length], [true, pins.length])
  check('vert : pas de version courte', plan.some((e) => e.hint), false)
  const orange = core.dayPlan(base(pins, { quests, dayModes: { [today]: { mode: 'orange' } } }), today)
  check('orange : minVersion remontée', orange.filter((e) => e.kind === 'harada').every((e) => e.hint?.startsWith('mini')), true)
  const linked = base([action('l', { questId: 'q1', pinnedThisWeek: true })], { quests })
  check('une quête liée n’apparaît pas deux fois', [core.dayPlan(linked, today).filter((e) => e.id === 'l').length, core.hiddenPins(linked, today).length], [0, 0])

  const ids = ['voix-corps', 'jeu-scene', 'physique-nutrition', 'autre']
  const pillars = ids.map((id, i) => pillar(id, i))
  const actions = ids.flatMap((id, i) => [action(`d${i}`, { pillarId: id, pinnedThisWeek: true }), action(`w${i}`, { pillarId: id, slot: 1, type: 'weekly', targetPerWeek: 2, pinnedThisWeek: true })])
  const red = base(actions, { pillars, dayModes: { [today]: { mode: 'rouge' } } })
  check('rouge : voix, jeu et physique suspendus', [core.pinnedToday(red, today).map((a) => a.id), core.weekItems(red, today, 'rouge').map((w) => w.id)], [['d3'], ['w3']])
}

console.log('— Fichier local')
{
  const file = {
    identities: ['un', 'deux', 'trois', 'quatre', 'cinq', 'six'],
    mission: { title: 'Mission fictive', deadline: '2027-06-30', whys: { selfTangible: 'x' }, traps: [{ trap: 'piège', parade: 'parade' }] },
    areas: [{ id: 'z', name: 'Domaine', goals: [{ id: 'g', title: 'Objectif', kind: 'outcome', target: 1 }] }],
    pillars: Array.from({ length: 9 }, (_, i) => ({ id: `p${i}`, index: i, name: `P${i}` })),
    actions: Array.from({ length: 70 }, (_, i) => ({ id: `a${i}`, pillarId: `p${Math.floor(i / 8)}`, slot: i % 8, title: `T${i}`, type: 'daily', pinnedThisWeek: i === 0, logs: {} })),
  }
  const parsed = core.parseHarada(file)
  check('plafonds : 8 piliers, 64 actions, 5 identités', [parsed.data.pillars.length, parsed.data.actions.length, parsed.data.identities.length, parsed.errors.length > 0], [8, 64, 5, true])
  check('linkedPillar absent : accepté', core.parseHarada({ pillars: [{ id: 'a', index: 0, name: 'A' }] }).errors, [])
  const empty = base([], { pillars: [] }).harada
  const first = core.mergeHarada(empty, parsed.data, today)
  check('premier import', [first.added, first.updated, first.archived], [64, 0, 0])
  let db = { ...base(), harada: first.harada }
  db = core.check(db, 'a0', today, true)
  db.harada = { ...db.harada, journal: { [today]: { mode: 'express', worked: 'gardé' } }, actions: db.harada.actions.map((a) => (a.id === 'a0' ? { ...a, pinnedThisWeek: false, questId: 'q' } : a)) }
  db.harada.areas[0].goals[0] = { ...db.harada.areas[0].goals[0], progress: 1, quarterlyNote: 'note' }
  const again = core.mergeHarada(db.harada, parsed.data, addDays(today, 1))
  const a0 = again.harada.actions.find((a) => a.id === 'a0')
  check('réimport : coches, épingle, lien, progression et journal gardés', [a0.logs, a0.pinnedThisWeek, a0.questId, again.harada.areas[0].goals[0].progress, again.harada.areas[0].goals[0].quarterlyNote, again.harada.journal[today].worked], [{ [today]: 1 }, false, 'q', 1, 'note', 'gardé'])
  check('réimport idempotent', core.mergeHarada(again.harada, parsed.data, addDays(today, 2)).harada, again.harada)
  const retitled = { ...parsed.data, actions: parsed.data.actions.map((a) => (a.id === 'a0' ? { ...a, title: 'Autre action' } : a)) }
  const swapped = core.mergeHarada(again.harada, retitled, today)
  const fresh = swapped.harada.actions.find((a) => a.title === 'Autre action')
  check('titre changé : nouvelle action sans l’ancien historique, l’ancienne archivée', [fresh.logs, fresh.id !== 'a0', swapped.archived, !!swapped.harada.actions.find((a) => a.id === 'a0').archivedAt], [{}, true, 1, true])
}

console.log('— Résumé MCP')
{
  const secret = 'REPERE_PRIVE'
  const pillars = [pillar('p', 0, { name: 'Travail & Finances' }), pillar('f', 1, { linkedPillar: 'finances', name: `${secret} argent` })]
  const db = base([
    action('ok', { pinnedThisWeek: true }),
    action('m', { slot: 1, title: `Contrôler le budget ${secret}`, pinnedThisWeek: true }),
    action('f', { pillarId: 'f', title: `${secret} placement`, pinnedThisWeek: true }),
  ], { pillars })
  db.harada = { ...db.harada, mission: { ...db.harada.mission, title: 'Mission fictive', whys: { ...db.harada.mission.whys, selfTangible: secret } }, journal: { [today]: { mode: 'express', worked: secret } } }
  const out = core.quests(db, today, 7)
  check('mission, piliers et épingles', [out.harada.mission, out.harada.piliers.map((p) => p.nom), out.harada.epinglees.map((a) => a.titre)], ['Mission fictive', ['Travail'], ['Action ok']])
  check('ni finances, ni journal, ni « pourquoi »', JSON.stringify(out).includes(secret), false)
}

console.log(failures ? `\n${failures} échec(s)` : '\nTout est conforme (Lot 5).')
process.exit(failures ? 1 : 0)
