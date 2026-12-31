// Vérification Acting, Skincare et Look & Image sur les vraies fonctions de src/lib. Lancer : npm run verif
import type { Db } from '../src/types'
import defaults from '../server/v3-defaults.json'
import { addDays, range } from '../src/lib/dates'
import { xpEvents } from '../src/lib/hunter'
import { buildBriefing } from '../src/lib/briefing'
import { migrateCoachDb } from '../server/migrate.mjs'
import { buildSeed } from '../server/seed.mjs'
import * as A from '../src/lib/actingRoutine'
import { adherence7, applyLookImport, checkAllSkin, parseLookImport, profileOf, stepsFor, toggleSkin, IMPORT_EXAMPLE } from '../src/lib/look'

let failures = 0
function check(name: string, got: unknown, expected: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(expected)
  if (!ok) failures++
  console.log(`${ok ? 'OK   ' : 'ÉCHEC'} ${name}${ok ? '' : ` — obtenu ${JSON.stringify(got)}, attendu ${JSON.stringify(expected)}`}`)
}
const base = (): Db => ({ ...structuredClone(defaults), meals: [], daily: {}, weekTypes: {}, schedule: {}, measures: [], logs: [], bodyScans: [], checkins: {}, soreness: {}, settings: { targets: { protein: 145, sleep: 7, steps: 8000 }, hunterSince: '2027-01-01', blockStart: '2027-01-04', blockWeeks: 8 } }) as unknown as Db
const cha = (db: Db, today: string) => xpEvents(db, today).filter((e) => e.pillar === 'acting').reduce((s, e) => s + e.xp, 0)

console.log('— Formats')
check('durées a, b, c (min)', ['a', 'b', 'c'].map((f) => A.minutesOf(f as 'a')), [28, 10, 12])
check('séance longue entre 60 et 75 min ; midi entre 6 et 8', [A.minutesOf('e') >= 60 && A.minutesOf('e') <= 75, A.minutesOf('d') >= 6 && A.minutesOf('d') <= 8], [true, true])
check('21 fiches, 8 virelangues', [A.EXERCISES.length, A.TONGUE_TWISTERS.length], [21, 8])
check('format proposé du lundi 4 au dimanche 10 janvier 2027', range('2027-01-04', '2027-01-10').map((d) => A.suggestedFormat(base(), d)), ['c', 'a', 'c', 'c', 'a', 'e', 'a'])

console.log('— Validation et XP')
{
  const d = '2027-01-04'
  let db = base()
  db = A.toggleStep(db, d, 'd', 'C4')
  check('C4 coché à midi ne coche pas C4 de l’avant-cours', A.logOf(db, d).completedStepIds, ['d:C4'])
  db = A.checkAll(base(), d, 'b')
  check('version courte complète = jour validé, 20 XP CHA', [A.logOf(db, d).validated, cha(db, d)], [true, 20])
  check('effort 9 sur format long : aucun bonus', cha(A.patchLog(A.checkAll(base(), d, 'a'), d, { effortScore: 9 }), d), 20)
  check('effort 4 sur format long : petit bonus', cha(A.patchLog(A.checkAll(base(), d, 'a'), d, { effortScore: 4 }), d), 25)
  check('une seule étape : pas validé', A.logOf(A.toggleStep(base(), d, 'b', 'V1'), d).validated, false)
}

{
  const d = '2027-01-05'
  const withHabit = (minutes: number) => ({ ...base(), quests: [{ id: 'h', title: 'Travail d’acteur', pillar: 'acting', xpReward: 30, completedDates: [], freq: 'daily', target: 30, unit: 'min', createdAt: '2027-01-01', periods: [{ start: '2027-01-01' }], status: 'active', log: { [d]: minutes } }] }) as unknown as Db
  const alone = cha(withHabit(30), d)
  check('habitude + routine le même jour : le plus élevé, pas la somme', [alone > 0, cha(A.checkAll(withHabit(30), d, 'b'), d)], [true, Math.max(alone, 20)])
  check('prochaine échéance le 20/01 : Résonances', A.nextDeadline(base(), '2027-01-20'), { title: 'Résonances', date: '2027-01-28' })
  check('Classe Libre en période, sans date : signalée à part', A.pendingPassage(base(), '2027-01-20'), { end: '2027-03-04' })
}

console.log('— P1 et P4')
{
  let i = 0
  const seq = [0, 0.5, 0.999]
  check('trois dés indépendants', A.rollP1(() => seq[i++]), [1, 4, 6])
  let db = base()
  const put = (date: string, v: string) => { db = A.patchLog(db, date, { variationP4: v }) }
  put('2027-01-04', 'Lent assis'); put('2027-01-05', 'lent  ASSIS ')
  check('deux identiques : pas d’alerte', A.mechanicalSignal(db), false)
  put('2027-01-06', '   '); put('2027-01-07', 'lentassis')
  check('trois identiques (casse, espaces, vides ignorés) : alerte', A.mechanicalSignal(db), true)
  put('2027-01-08', 'vite debout')
  check('une nouvelle variation éteint l’alerte', A.mechanicalSignal(db), false)
}

console.log('— Mesures et alertes')
{
  const m = A.buildMeasure({ date: '2027-01-10', tmpSecTrials: [14.2, 17.5, 16], sSec: 18, zSec: 16 })
  check('TMP meilleur des 3 essais et ratio s/z', [m.tmpBestSec, m.szRatio], [17.5, 1.13])
  const empty = A.buildMeasure({ date: '2027-01-10', tmpSecTrials: [0, 0, 0], sSec: 12, zSec: 0 })
  check('essais vides et z nul : pas de valeur', [empty.tmpBestSec ?? null, empty.szRatio ?? null], [null, null])
  let db = A.saveMeasure(base(), '2027-03-01', { tmpSecTrials: [18] })
  db = A.saveMeasure(db, '2027-03-15', { tmpSecTrials: [16] })
  check('TMP : 2 semaines d’écart, pas d’alerte', A.coachAlerts(db, '2027-03-15').length, 0)
  db = A.saveMeasure(db, '2027-03-29', { tmpSecTrials: [17] })
  check('TMP en baisse sur 4 semaines : alerte', A.coachAlerts(db, '2027-03-29').length, 1)
  let effort = base()
  for (const d of ['2027-03-01', '2027-03-08']) effort = A.patchLog(effort, d, { effortScore: 7 })
  check('effort > 5 deux semaines de suite : alerte', A.coachAlerts(effort, '2027-03-10').length, 1)
  const hoarse = base()
  hoarse.actingRoutine.alerts.hoarseSinceDate = '2027-03-01'
  check('enrouement : rien à 7 jours, ORL à 8', [A.orlAlert(hoarse, '2027-03-08'), !!A.orlAlert(hoarse, '2027-03-09')], [null, true])
}

console.log('— Fraîcheur J-5')
check('22/01 non, 23/01 oui, 28/01 oui, 06/02 non', ['2027-01-22', '2027-01-23', '2027-01-28', '2027-02-06'].map((d) => A.freshness(base(), d)?.title ?? null), [null, 'Résonances', 'Résonances', null])
{
  const db = base()
  check('Classe Libre sans date de passage : pas de bandeau', A.freshness(db, '2027-01-14'), null)
  db.actingLab.rounds[1] = '2027-02-20'
  check('avec date de passage : J-5', [A.freshness(db, '2027-02-14'), A.freshness(db, '2027-02-15')?.title], [null, 'Classe Libre — 1er tour'])
}

console.log('— Skincare')
{
  const db = base()
  db.lookAndSkincare.eveningRoutine = [{ id: 'x', step: 'Actif', note: '', active: true, days: [0, 3] }, { id: 'y', step: 'Hydratant', note: '', active: true, days: [0, 1, 2, 3, 4, 5, 6] }]
  check('rotation du lundi au dimanche (actif mercredi et dimanche)', range('2027-01-04', '2027-01-10').map((d) => stepsFor(db, 'evening', d).some((s) => s.id === 'x')), [false, false, true, false, false, false, true])
  let done = checkAllSkin(db, '2027-01-04', 'morning')
  check('tout cocher le matin : complet et SPF', [done.lookAndSkincare.logs['2027-01-04'].morningComplete, done.lookAndSkincare.logs['2027-01-04'].spfApplied], [true, true])
  done = checkAllSkin(done, '2027-01-04', 'evening')
  const vit = (x: Db) => xpEvents(x, '2027-01-04').filter((e) => e.attr === 'vit').reduce((s, e) => s + e.xp, 0)
  check('XP skincare plafonnée à 6', vit(done), 6)
  check('décocher le SPF le retire', toggleSkin(done, '2027-01-04', 'morning', 'm-spf').lookAndSkincare.logs['2027-01-04'].spfApplied, false)

  console.log('— Import Look & Image')
  for (const [name, raw] of [['texte', 'bonjour'], ['JSON cassé', '{"profile": '], ['tableau', '[{"priorityOne":"x"}]'], ['null', 'null'], ['objet inconnu', '{"a":1}'], ['jour 7', '{"eveningRoutine":[{"step":"x","days":[7]}]}'], ['mauvais type', '{"profile":{"palette":"bleu"}}']]) {
    check(`rejet propre : ${name}`, parseLookImport(raw).ok, false)
  }
  const raw = 'Voici ton plan :\n```json\n' + JSON.stringify({ profile: { priorityOne: 'Sommeil', palette: { best: ['navy'], avoid: ['orange'] }, planNow: ['Prendre RDV'] }, eveningRoutine: [{ step: 'Hydratant', days: [1] }, { step: 'Actif' }] }) + '\n```'
  const parsed = parseLookImport(raw)
  check('import valide dans un bloc ```json, avec avertissement « sans jours »', [parsed.ok, parsed.ok && parsed.warnings.length], [true, 1])
  check('le format d’exemple est accepté', parseLookImport(IMPORT_EXAMPLE).ok, true)
  if (parsed.ok) {
    const before = vit(done)
    let next = applyLookImport(done, parsed.data, '2027-01-04')
    check('profil rempli, matin inchangé, logs intacts', [profileOf(next).priorityOne, next.lookAndSkincare.morningRoutine.length, next.lookAndSkincare.logs], ['Sommeil', 3, done.lookAndSkincare.logs])
    check('même nom = même id ; XP passée identique', [next.lookAndSkincare.eveningRoutine[0].id, vit(next)], ['y', before])
    next.lookAndSkincare.profile.planNow[0].done = true
    check('réimport : action cochée conservée', applyLookImport(next, parsed.data, '2027-01-05').lookAndSkincare.profile.planNow[0].done, true)
  }
  {
    const apply = (db: Db, obj: unknown) => { const r = parseLookImport(JSON.stringify(obj)); if (!r.ok) throw new Error(r.error); return applyLookImport(db, r.data, '2027-01-04') }
    const palette = apply(apply(base(), { palette: { best: ['navy'], avoid: ['orange'] } }), { palette: { best: ['olive'] } })
    check('importer « best » seul conserve « avoid »', profileOf(palette).palette, { best: ['olive'], avoid: ['orange'] })
    let plans = apply(base(), { planNow: ['A'] })
    plans.lookAndSkincare.profile.planNow[0].done = true
    plans = apply(plans, { planNow: ['B', 'A'] })
    const items = profileOf(plans).planNow
    check('deux imports le même jour : ids uniques, A reste coché', [new Set(items.map((i) => i.id)).size, items.map((i) => i.done)], [2, [false, true]])
    const wrapped = parseLookImport(JSON.stringify({ lookAndSkincare: { profile: { priorityOne: 'x', palette: null, planNow: null }, eveningRoutine: null, logs: {} } }))
    check('objet enveloppé et valeurs null acceptés, logs signalés ignorés', [wrapped.ok, wrapped.ok && wrapped.warnings.length], [true, 1])
  }
  check('adhérence sur 7 jours', adherence7(done, addDays('2027-01-04', 2)), { morning: 1, evening: 1, spf: 1 })
}

console.log('— V3.5 : semaine interne, référence, briefing sans finances')
{
  const db = base()
  check('S1 du 30/12 au 05/01, S3 jusqu’au 19/01, S4 le 20/01', ['2026-12-29', '2026-12-30', '2027-01-05', '2027-01-06', '2027-01-19', '2027-01-20'].map((d) => A.internalWeek(db, d)), [0, 1, 1, 2, 3, 4])
  check('alexandrins optionnels puis recommandés', [A.alexandrinStatus(db, '2027-01-19').startsWith('optionnel'), A.alexandrinStatus(db, '2027-01-20')], [true, 'recommandé'])
  check('les échéances externes ne bougent pas', ['classe-libre-1', 'resonances', 'alexandrins', 'en-scene'].map((id) => db.actingRoutine.deadlines.find((d) => d.id === id)?.start), ['2027-01-15', '2027-01-28', '2027-03-31', '2027-06-07'])
  check('rappel Classe Libre jusqu’au 04/03', [!!A.classeLibreReminder(db, '2027-03-04'), A.classeLibreReminder(db, '2027-03-05')], [true, null])
  const once = migrateCoachDb(db) as Db
  const ref = once.actingRoutine.weeklyMeasures[0]
  check('référence du 30/12 insérée', [ref.date, ref.tmpBestSec, ref.sSec, ref.zSec, ref.szRatio, ref.tmpSecTrials], ['2026-12-30', 19.92, 15.76, 22.17, 0.71, [19.92, 19.05, 17.72]])
  check('une seule fois', (migrateCoachDb(once) as Db).actingRoutine.weeklyMeasures.length, 1)
  const mine = base()
  mine.actingRoutine.weeklyMeasures = [{ date: '2026-12-30', tmpSecTrials: [11], tmpBestSec: 11 }]
  check('une saisie à cette date n’est pas écrasée', (migrateCoachDb(mine) as Db).actingRoutine.weeklyMeasures, mine.actingRoutine.weeklyMeasures)
  const full = migrateCoachDb(buildSeed()) as Db
  const all = buildBriefing(full, '2027-01-10')
  const clean = buildBriefing(full, '2027-01-10', { finances: false })
  check('briefing : section Finances retirée sur demande seulement', [all.includes('## Finances'), clean.includes('## Finances'), /RIC \d/.test(clean), all.includes('S2 (cible 6/7)')], [true, false, false, true])
}

console.log('— V3.6 : programme Cours Florent')
{
  const old = base()
  old.actingRoutine.deadlines = [{ id: 'resonances', title: 'Résonances', start: '2027-01-29', end: '2027-02-05', partnerName: 'A' }]
  old.actingRoutine.weeklyMeasures = []
  const once = migrateCoachDb(old) as Db
  const r = once.actingRoutine.deadlines.find((d) => d.id === 'resonances')!
  check('date modifiée et binôme conservés, métadonnées ajoutées', [r.start, r.partnerName, r.duration, r.repertoire?.length], ['2027-01-29', 'A', '6 min au total', 6])
  check('échéances manquantes ajoutées', once.actingRoutine.deadlines.map((d) => d.id).sort(), ['alexandrins', 'en-scene', 'mises-en-jeu', 'resonances'])
  check('deux passages identiques', JSON.stringify(migrateCoachDb(once)), JSON.stringify(once))
  check('19 auteurs pour En scène !', once.actingRoutine.deadlines.find((d) => d.id === 'en-scene')!.repertoire?.length, 19)
  check('Mises en jeu passée : ni J-5 ni prochaine échéance', [A.freshness(once, '2026-12-30'), A.nextSchoolDeadline(once, '2026-12-30')?.id], [null, 'resonances'])
  check('attendus officiels : 4, 8 et 6', ['resonances', 'alexandrins', 'en-scene'].map((id) => once.actingRoutine.deadlines.find((d) => d.id === id)!.criteria?.length), [4, 8, 6])
  const empty = base()
  empty.actingRoutine.deadlines = [{ id: 'alexandrins', title: 'Alexandrins', start: '2027-03-31', end: '2027-04-02', criteria: [], repertoire: [] }]
  check('liste enregistrée vide : reprise du programme', (migrateCoachDb(empty) as Db).actingRoutine.deadlines.find((d) => d.id === 'alexandrins')!.criteria?.length, 8)
  empty.actingRoutine.deadlines[0].criteria = ['À moi']
  check('saisie non vide : jamais écrasée', (migrateCoachDb(empty) as Db).actingRoutine.deadlines.find((d) => d.id === 'alexandrins')!.criteria, ['À moi'])
  const culture = base()
  culture.actingLab.cultureBacklog = { films: ['x'], books: [], resources: [] }
  check('ressources vides complétées, films conservés', [(migrateCoachDb(culture) as Db).actingLab.cultureBacklog!.resources.length, (migrateCoachDb(culture) as Db).actingLab.cultureBacklog!.films], [15, ['x']])
  culture.actingLab.cultureBacklog.resources = ['mienne']
  check('ressources saisies conservées', (migrateCoachDb(culture) as Db).actingLab.cultureBacklog!.resources, ['mienne'])
  r.criteria = []
  check('sans attendus : grille de Mises en jeu annoncée', [A.videoGrid(once, '2026-12-30').criteria.length, A.videoGrid(once, '2026-12-30').note.includes('à renseigner')], [6, true])
  r.criteria = ['Écoute du binôme']
  check('avec attendus : grille de l’échéance', A.videoGrid(once, '2026-12-30').criteria, [{ id: 'resonances:Écoute du binôme', label: 'Écoute du binôme' }])
}

console.log(failures ? `\n${failures} échec(s)` : '\nTout est conforme (V3.4).')
if (failures) process.exit(1)
