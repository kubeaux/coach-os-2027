// Lot 4 : import bancaire, virements internes, cash-flow, patrimoine. Données 100 % fictives, en mémoire. Lancer : npm run verif
import { migrateCoachDb } from '../server/migrate.mjs'
import { buildSeed } from '../server/seed.mjs'
import { normalizeDb } from '../src/lib/api'
import { classeLibreFunds } from '../src/lib/classeLibre'
import { applyReminderCheck, dayPlan, reminderItems, reminderState } from '../src/lib/dayPlan'
import { totalXp, xpEvents } from '../src/lib/hunter'
import {
  DEFAULT_PROFILES, SAVINGS, applyRules, recategorize, cashFlow, categorize, DEFAULT_RULES, financesSummary, futureValue, importRows, leaks, markTransfers, parsePositions, parseStatement, wardrobeSpend, wealth,
} from '../src/lib/finances'
import type { Db, Transaction } from '../src/types'

let failures = 0
function check(name: string, got: unknown, expected: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(expected)
  if (!ok) failures++
  console.log(`${ok ? 'OK   ' : 'ÉCHEC'} ${name}${ok ? '' : ` — obtenu ${JSON.stringify(got)}, attendu ${JSON.stringify(expected)}`}`)
}
const fresh = (): Db => normalizeDb(migrateCoachDb(buildSeed()) as Db)
const profile = (id: string) => DEFAULT_PROFILES.find((p) => p.id === id)!
const tx = (id: string, date: string, signed: number, label: string, account: string, category: string, extra: Partial<Transaction> = {}): Transaction => ({
  id, date, label, account, category, amount: Math.abs(signed), credit: signed > 0, type: signed > 0 ? 'revenu' : 'depense', ...extra,
})

console.log('— Lecture des relevés')
const bourso = parseStatement('dateOp;dateVal;label;category;amount;accountbalance\n2027-01-05;2027-01-05;"CARTE BOULANGERIE TEST";x;-4,20;1 250,30\n06/01/2027;06/01/2027;VIR TEST;x;"1 200,00";2 450,30', profile('boursobank'))
check('BoursoBank : dates FR/ISO et montants à virgule', bourso.rows.map((r) => [r.date, r.amount, r.solde]), [['2027-01-05', -4.2, 1250.3], ['2027-01-06', 1200, 2450.3]])
const lcl = parseStatement('05/01/2027;-12,50;Carte;CB TEST MARCHE\n06/01/2027;100,00;Virement;M TEST', profile('lcl'))
check('LCL sans en-têtes : la première ligne est gardée', lcl.rows.map((r) => [r.date, r.amount, r.label]), [['2027-01-05', -12.5, 'Carte CB TEST MARCHE'], ['2027-01-06', 100, 'Virement M TEST']])
const revolut = parseStatement('Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance\nCARD_PAYMENT,Current,2027-01-02 10:00:00,2027-01-03 09:00:00,Resto Test,-10.00,0.50,EUR,COMPLETED,89.50\nCARD_PAYMENT,Current,2027-01-04 10:00:00,,Annulé,-5.00,0.00,EUR,REVERTED,\nCARD_PAYMENT,Current,2027-01-05 10:00:00,2027-01-05 10:00:00,Dollars,-5.00,0.00,USD,COMPLETED,1.00', profile('revolut'))
check('Revolut : date de fin et frais inclus', [revolut.rows[0].date, revolut.rows[0].amount], ['2027-01-03', -10.5])
check('Revolut : annulée et devise étrangère écartées', revolut.rows.slice(1).map((r) => !!r.error), [true, true])
const generic = parseStatement('Date;Libellé;Débit;Crédit\n07/01/2027;Achat;15,90;\n08/01/2027;Remboursement;;3,00', profile('generique'))
check('Générique : colonnes Débit / Crédit', generic.rows.map((r) => r.amount), [-15.9, 3])

console.log('— Dédoublonnage')
const db = fresh()
db.finances.accounts = [{ id: 'a', name: 'Courant Test', amount: 100, risky: false, kind: 'courant' }, { id: 'b', name: 'Livret Test', amount: 500, risky: false }]
const january = parseStatement('date;libelle;montant\n2027-01-10;Café Test;-2,00\n2027-01-10;Café Test;-2,00\n2027-01-12;Vinted;-8,00', profile('generique')).rows
const first = importRows(db.finances, january, 'a')
check('deux opérations identiques le même jour sont gardées', first.map((r) => r.duplicate), [false, false, false])
db.finances.transactions = first.map((r, i) => tx(`t${i}`, r.date, r.amount, r.label, 'a', r.category))
const overlap = parseStatement('date;libelle;montant\n2027-01-10;CAFE TEST;-2,00\n2027-01-10;Café Test;-2,00\n2027-01-10;Café Test;-2,00\n2027-01-12;Vinted;8,00\n2027-01-13;Autre;-1,00', profile('generique')).rows
check('réimport chevauchant : seuls les nouveaux passent, un remboursement n’est pas un doublon', importRows(db.finances, overlap, 'a').map((r) => r.duplicate), [true, true, false, false, false])
check('même opération sur un autre compte : pas un doublon', importRows(db.finances, january, 'b').map((r) => r.duplicate), [false, false, false])
check('Vinted : achat en garde-robe, vente en revente', [categorize(DEFAULT_RULES, 'VINTED', false), categorize(DEFAULT_RULES, 'VINTED', true)], ['Garde-robe', 'Revente Vinted'])

check('mots entiers : un péage n’est pas un PEA', [categorize(DEFAULT_RULES, 'PEAGE AUTOROUTE', false), categorize(DEFAULT_RULES, 'VERSEMENT PEA', false), categorize(DEFAULT_RULES, 'MCDONALDS', false)], ['Autre', SAVINGS, 'Restaurants & takeout'])
const imported = tx('k', '2027-01-03', -12, 'PEAGE TEST', 'a', 'Autre')
const fixed = recategorize(imported, 'Transport')
check('correction à la main', [fixed.category, fixed.type, fixed.manual, fixed.interne], ['Transport', 'depense', true, false])
const rerun = applyRules({ ...db.finances, rules: [{ id: 'r', motif: 'peage', category: 'Loisirs' }], transactions: [imported, fixed] })
check('règles rejouées, sauf les lignes corrigées', rerun.map((t) => t.category), ['Loisirs', 'Transport'])

console.log('— Virements internes')
const out = tx('o', '2027-01-03', -200, 'VIR vers compte', 'a', 'Autre')
const inc = tx('i', '2027-01-05', 200, 'Virement recu', 'b', 'Autre')
const flags = (list: Transaction[]) => Object.fromEntries(markTransfers(list, db.finances.accounts).map((t) => [t.id, !!t.interne]))
check('paire reconnue dans les deux ordres d’import', [flags([out, inc]), flags([inc, out])], [{ o: true, i: true }, { i: true, o: true }])
check('virement à un tiers (aucune contrepartie) : reste une dépense', flags([tx('x', '2027-01-03', -50, 'VIR AMI', 'a', 'Autre')]), { x: false })
check('mêmes montants sans le mot virement : pas appariés', flags([tx('p', '2027-01-03', -30, 'Achat', 'a', 'Autre'), tx('q', '2027-01-03', 30, 'Cadeau', 'b', 'Autre')]), { p: false, q: false })
check('une saisie manuelle n’est jamais modifiée', flags([{ ...out, manual: true }, inc]), { o: false, i: false })

const toSavings = markTransfers([out, inc], db.finances.accounts)[0]
check('courant vers livret : compté comme mis de côté', [toSavings.category, cashFlow({ ...db.finances, transactions: markTransfers([out, inc], db.finances.accounts) }, '2027-01').epargne], [SAVINGS, 200])

console.log('— Cash-flow')
db.finances.transactions = [
  tx('1', '2027-01-01', 1000, 'Salaire', 'a', 'Revenu alternance'),
  tx('2', '2027-01-02', 100, 'Vente', 'a', 'Revente Vinted'),
  tx('3', '2027-01-03', -300, 'Loyer', 'a', 'Loyer'),
  tx('4', '2027-01-04', -200, 'Courses', 'a', 'Alimentation'),
  tx('5', '2027-01-05', 20, 'Avoir', 'a', 'Alimentation'),
  tx('6', '2027-01-06', -150, 'Vers PEA', 'a', SAVINGS, { type: 'epargne' }),
  tx('7', '2027-01-06', 150, 'Recu', 'b', SAVINGS),
  { ...out, interne: true }, { ...inc, interne: true },
  { id: 'm', date: '2027-01-07', type: 'epargne', category: 'Autre', label: 'Saisie ancienne', amount: 50 },
]
const c = cashFlow(db.finances, '2027-01')
check('actifs, annexes, fixes, variables, épargne', [c.actif, c.annexe, c.fixe, c.variable, c.epargne], [1000, 100, 300, 180, 200])
check('net et taux d’épargne, virements exclus', [c.net, c.taux], [620, 56])
check('mois sans revenu : taux inconnu', cashFlow(db.finances, '2026-02').taux, null)

console.log('— Patrimoine')
db.finances.accounts.push({ id: 'p', name: 'PEA Test', amount: 9999, risky: true, kind: 'invest', cash: 10 })
db.finances.positions = [{ id: 'l', accountId: 'p', name: 'ETF Test', classe: 'ETF', quantity: 2.5, pru: 4, price: 5.1234, priceDate: '2027-01-01' }]
db.finances.liabilities = [{ id: 'd', name: 'Test', remaining: 100 }]
db.wardrobe.pieces = [{ id: 'v', statut: 'a_vendre' }] as Db['wardrobe']['pieces']
db.finances.resale = { v: 25, autre: 500 }
const w = wealth(db)
check('lignes + espèces, sans recompter le solde', w.investissements, 22.81)
check('patrimoine net', [w.liquidites, w.aRevendre, w.passifs, w.net], [600, 25, 100, 547.81])
check('Classe Libre : le compte courant n’est pas de l’épargne', classeLibreFunds({ ...db, finances: { ...db.finances, motoPaid: true } }).amount, 500)
const funds = (kind?: 'courant' | 'invest') => classeLibreFunds({ ...db, finances: { ...db.finances, motoPaid: true, accounts: db.finances.accounts.map((a) => (a.id === 'b' ? { ...a, kind } : a)) } }).amount
check('épargne → investissement → épargne : rien n’est perdu', [funds(), funds('invest'), funds()], [500, 0, 500])
check('CSV courtier : cours à 4 décimales', parsePositions('name;quantity;buyingPrice;lastPrice\nETF Test;2,5;4,0000;5,1234'), [{ name: 'ETF Test', quantity: 2.5, pru: 4, price: 5.1234 }])

console.log('— Fuites, enveloppe, projection')
db.finances.transactions.push(tx('s1', '2026-11-05', -9.99, 'PRLV MUSIQUE 111', 'a', 'Abonnements'), tx('s2', '2026-12-05', -9.99, 'PRLV MUSIQUE 222', 'a', 'Abonnements'), tx('r', '2027-01-18', -25, 'Resto', 'a', 'Restaurants & takeout'), tx('g', '2027-01-08', -60, 'Habits', 'a', 'Garde-robe'))
const l = leaks(db.finances, '2027-01-20')
check('abonnement détecté, restaurants sur 30 jours', [l.abonnements.map((a) => a.amount), l.impulsif30], [[9.99], 25])
check('dépense garde-robe du mois', wardrobeSpend(db, '2027-01').depense, 60)
check('projection à 0 % = somme versée', futureValue(100, 50, 0, 3), 1900)
check('projection à 12 % sur 1 an', futureValue(0, 100, 12, 1), 1268.25)

console.log('— Se payer en premier')
const pay = fresh()
pay.finances.payFirst = { amount: 75, done: {} }
const firstDay = '2027-02-01'
const inPlan = (d: Db, day: string, finances = true) => dayPlan(d, day, { finances }).filter((e) => e.kind === 'epargne')
check('le 1er du mois seulement, sans montant dans le titre', [inPlan(pay, firstDay).length, inPlan(pay, '2027-02-02').length, /\d/.test(inPlan(pay, firstDay)[0]?.title ?? '')], [1, 0, false])
check('absent du plan sans finances (MCP)', inPlan(pay, firstDay, false).length, 0)
check('envoyé aux Rappels', reminderItems(pay, firstDay)[0]?.id, 'pay-first')
const done = applyReminderCheck(pay, firstDay, 'pay-first', true)
check('cochage, puis XP comptée une seule fois', [reminderState(done, firstDay, 'pay-first'), applyReminderCheck(done, firstDay, 'pay-first', true) === done, totalXp(xpEvents(done, firstDay)) - totalXp(xpEvents(pay, firstDay))], [true, true, 10])
check('sans montant configuré : aucune quête', inPlan(fresh(), firstDay).length, 0)

console.log('— Résumé pour Claude')
db.finances.transactions.push(tx('z', '2027-01-09', -7, 'REPERE_PRIVE libellé', 'a', 'REPERE_PRIVE catégorie'))
db.finances.incomeLog = [{ id: 'e', date: '2027-01-02', lever: 'mission', revenue: 100, hours: 4 }]
const summary = financesSummary(db, '2027-01-20')
check('aucun nom ni libellé', /REPERE_PRIVE|Test|MUSIQUE/.test(JSON.stringify(summary)), false)
check('taux horaire', summary.revenusParLevier12Mois[0]?.tauxHoraire, 25)

console.log('— Base existante')
const old = buildSeed() as unknown as { finances: Record<string, unknown> }
old.finances = { accounts: [{ id: '1', name: 'Ancien', amount: 5, risky: false }], transactions: [], budgets: { Loyer: 1 }, noSpendDays: {}, payFirst: { amount: 20 } }
const migrated = migrateCoachDb(old).finances
check('migration : rien d’effacé, clés ajoutées', [migrated.accounts, migrated.budgets, migrated.positions, migrated.payFirst], [[{ id: '1', name: 'Ancien', amount: 5, risky: false }], { Loyer: 1 }, [], { amount: 20, done: {} }])

console.log(failures ? `\n${failures} échec(s)` : '\nLot 4 conforme.')
process.exit(failures ? 1 : 0)
