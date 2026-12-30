// Vérification des formules Potentiel et Transition végé, sur les vraies fonctions de src/lib. Lancer : npm run verif
import type { Db, MainDiet } from '../src/types'
import defaults from '../server/v3-defaults.json'
import { addDays, range } from '../src/lib/dates'
import { caseyButtLb, ffmi, leanMass, potentialRange, potentialState, progressPct, setBaselineFromAverage, validateMonth, weight7d } from '../src/lib/potential'
import { adherence, extendPalier, gateOf, planOf, safetyOf, setMainMeal, validatePalier, vegeWeeks } from '../src/lib/transition'

let failures = 0
function check(name: string, got: unknown, expected: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(expected)
  if (!ok) failures++
  console.log(`${ok ? 'OK   ' : 'ÉCHEC'} ${name}${ok ? '' : ` — obtenu ${JSON.stringify(got)}, attendu ${JSON.stringify(expected)}`}`)
}
const r = (n: number | null, d = 1) => (n === null ? null : Math.round(n * 10 ** d) / 10 ** d)
const base = (): Db => ({ ...structuredClone(defaults), meals: [], daily: {}, measures: [], bodyScans: [], settings: { targets: { protein: 145 } } }) as unknown as Db
/** Note `n` repas principaux à partir de `from`, deux par jour, avec le régime donné par rang. */
function fill(db: Db, from: string, n: number, diet: (i: number) => MainDiet): Db {
  for (let i = 0; i < n; i++) db = setMainMeal(db, addDays(from, Math.floor(i / 2)), i % 2 ? 'dinner' : 'lunch', diet(i))
  return db
}
const protein = (db: Db, today: string, grams: number): Db => ({
  ...db,
  nutritionDailySync: Object.fromEntries(range(addDays(today, -7), addDays(today, -1)).map((date) => [date, { date, source: 'apple_health_nutrition' as const, protein: grams }])),
})

console.log('— 1. Masse maigre et progression')
const start = leanMass(73.5, 15)
const target = leanMass(85, 12)
check('73,5 kg @ 15 % = 62,475 kg', r(start, 3), 62.475)
check('85 kg @ 12 % = 74,8 kg', r(target, 3), 74.8)
check('80 kg @ 14 % = 68,8 kg', r(leanMass(80, 14), 3), 68.8)
check('80 kg @ 14 % ≈ 51 % du chemin', Math.round(progressPct(leanMass(80, 14), start, target)!), 51)
check('départ = 0 %', progressPct(start, start, target), 0)
check('plage au départ (±4 pts, FFMI 22 à 24, taille 181)', potentialRange(73.5, 15, 'photo', start, 181), [0, 30])
check('DEXA resserre la plage', potentialRange(73.5, 15, 'dexa', start, 181), [0, 15])

console.log('— 2. FFMI ajusté (Kouri, constante 6,1)')
check('80 kg @ 12 % à 1,81 m ≈ 21,4', r(ffmi(leanMass(80, 12), 181)), 21.4)

console.log('— 3. Casey Butt 2008')
const butt = caseyButtLb(69, 7.0, 8.7, 10)
check('69 in, 7,0 in, 8,7 in, 10 % → 173,7 lb (±0,1)', Math.abs(butt - 173.7) <= 0.1, true)

console.log('— 4. Transition végé')
check('0 repas → « — » (null), jamais 0 %', [adherence(base(), '2027-01-20').vegePct, adherence(base(), '2027-01-20').veganPct], [null, null])
{
  const db = base()
  db.meals = [
    { id: 'a', date: '2027-01-20', name: 'porridge', slot: 'petit-dej', dietType: 'omni', kcal: 1, protein: 1, carbs: 0, fat: 0 },
    { id: 'b', date: '2027-01-20', name: 'thon', slot: 'dejeuner', dietType: 'pesco', kcal: 1, protein: 1, carbs: 0, fat: 0 },
    { id: 'c', date: '2027-01-20', name: 'collation', slot: 'collation', dietType: 'vegan', kcal: 1, protein: 1, carbs: 0, fat: 0 },
    { id: 'd', date: '2027-01-20', name: 'dahl', slot: 'diner', dietType: 'vegan', kcal: 1, protein: 1, carbs: 0, fat: 0 },
  ]
  const a = adherence(db, '2027-01-20')
  check('petit-déjeuner et collation exclus, thon (pesco) compté omni', [a.total, a.vege, a.vegan], [2, 1, 1])
  check('la saisie du jour prime sur le repas détaillé', adherence(setMainMeal(db, '2027-01-20', 'lunch', 'vege'), '2027-01-20').vege, 2)
}
{
  const a = adherence(fill(base(), '2027-01-04', 14, (i) => (i < 6 ? 'vege' : 'omni')), '2027-01-31')
  check('6 végé sur 14 = 43 %, écarts omni comptés 0', [a.total, a.vege, a.vegePct], [14, 6, 43])
}
{
  let db = fill(base(), '2027-03-01', 20, () => 'vegan')
  db = fill(db, '2027-03-11', 4, () => 'omni')
  const before = adherence(db, '2027-03-14').veganPct
  check('B12 manquante : alerte (végan ≥ 80 %) sans baisser le %', [safetyOf(db, '2027-03-14').b12Alert, before, adherence(db, '2027-03-14').veganPct], [true, 83, 83])
  db.vegeTransition.nutritionSafety.b12 = '2027-03-14'
  check('B12 cochée : plus d’alerte, même %', [safetyOf(db, '2027-03-14').b12Alert, adherence(db, '2027-03-14').veganPct], [false, 83])
  check('bilan sanguin absent puis trop ancien', [safetyOf(db, '2027-03-14').bloodAlert, safetyOf({ ...db, vegeTransition: { ...db.vegeTransition, nutritionSafety: { ...db.vegeTransition.nutritionSafety, bloodTestDate: '2026-09-01' } } }, '2027-03-14').bloodAlert], ['absent', 'ancien'])
}

console.log('— Plan, verrou et prolongations')
const phase = (db: Db, d: string) => planOf(db.vegeTransition, d).phase
{
  const db = base()
  db.vegeTransition.validatedPaliers = 6
  check('limites de phases', ['2027-01-03', '2027-01-04', '2027-03-28', '2027-03-29', '2027-06-28', '2027-09-19', '2027-09-20'].map((d) => phase(db, d)),
    ['avant', 'transition-vege', 'transition-vege', 'stabilisation', 'transition-vegan', 'transition-vegan', 'vegan'])
}
{
  // Palier 1 : 24 repas végé sur 56 = exactement 6/14.
  const today = '2027-01-31'
  const meals = fill(base(), '2027-01-04', 56, (i) => (i < 24 ? 'vege' : 'omni'))
  check('avant la 4e semaine, pas de verrou', gateOf(meals, '2027-01-20'), null)
  check('protéines non mesurées : verrou fermé', gateOf(meals, today)?.pass, false)
  check('134 g/j : verrou fermé', gateOf(protein(meals, today, 134), today)?.pass, false)
  const ready = protein(meals, today, 135)
  check('24/56 et 135 g/j : palier 1 validable', gateOf(ready, today)?.pass, true)
  check('non validé : on reste au palier 1 après le 1er février', [planOf(ready.vegeTransition, '2027-02-10').palier, planOf(ready.vegeTransition, '2027-02-10').target, planOf(ready.vegeTransition, '2027-02-10').held], [1, 6, true])
  check('validé : palier 2, cible 9/14', planOf(validatePalier(ready, today).vegeTransition, '2027-02-10').target, 9)

  const extended = extendPalier(meals, today)
  check('prolongation du palier 1 : encore palier 1 le 10 février', [planOf(extended.vegeTransition, '2027-02-10').palier, extended.vegeTransition.extensionWeeks], [1, 2])
  let second = validatePalier(ready, today)
  second = extendPalier(second, '2027-02-28')
  check('puis prolongation du palier 2 : dates d’origine intactes, départ végan décalé', [second.vegeTransition.veganStartDate, second.vegeTransition.extensions.map((e) => e.palier), safetyOf(second, '2027-02-28').bloodBefore], ['2027-06-28', [2], '2027-07-12'])
}
check('12 semaines à 14/14 végé', vegeWeeks(fill(base(), '2027-03-29', 168, () => 'vege'), '2027-06-21'), 12)
check('un seul repas végé dans la semaine ne compte pas', vegeWeeks(fill(base(), '2027-03-29', 1, () => 'vege'), '2027-04-04'), 0)

console.log('— Relevé mensuel')
{
  let db = base()
  check('sans pesée sur 7 jours, rien n’est enregistré', validateMonth(db, '2027-01-10').bodyPotential.monthlySnapshots.length, 0)
  check('poignet et cheville vides par défaut', [db.frameMeasurements.wristCm ?? null, db.frameMeasurements.ankleCm ?? null, potentialState(db, '2027-01-10').buttLean], [null, null, null])
  db.daily = { '2027-01-10': { weight: 75 } }
  db = validateMonth(db, '2027-01-10')
  db.daily['2027-01-20'] = { weight: 80 }
  check('une nouvelle pesée ne change rien avant le relevé suivant', [potentialState(db, '2027-01-20').used.weight, potentialState(db, '2027-01-20').nextCheckIn], [75, 20])
}

{
  let db = base()
  for (let i = 0; i < 17; i++) db.daily[addDays('2026-07-01', i)] = { weight: 70 }
  db.daily['2027-01-09'] = { weight: 74 }
  db.daily['2027-01-10'] = { weight: 75 }
  const two = setBaselineFromAverage(db, '2027-01-10')
  check('17 anciennes pesées + 2 récentes → 2/7, départ toujours provisoire', [weight7d(db, '2027-01-10')?.n, two.bodyPotential.baselineWeightKg, two.bodyPotential.baselineIsProvisional], [2, 74.5, true])
  for (let i = 0; i < 7; i++) db.daily[addDays('2027-01-04', i)] = { weight: 74 }
  check('7 pesées sur 7 jours → départ confirmé', setBaselineFromAverage(db, '2027-01-10').bodyPotential.baselineIsProvisional, false)
  const month = validateMonth(db, '2027-01-10')
  month.daily['2027-02-04'] = { weight: 80 }
  check('correction 25 jours après : rien ne change', validateMonth(month, '2027-02-04', true).bodyPotential.monthlySnapshots, month.bodyPotential.monthlySnapshots)
}

console.log(failures ? `\n${failures} échec(s)` : '\nTout est conforme.')
if (failures) process.exit(1)
