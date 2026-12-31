// Finances & Patrimoine : import des relevés, cash-flow, patrimoine, revenus. Fonctions pures, calculs en centimes.
import type { Account, BankProfile, BankRule, Db, Finances, Position, Transaction } from '../types'
import { addDays, diffDays } from './dates'
import { norm, parseAmount, parseCsv, parseDate, parseNum, isAmbiguousAmount } from './csv'

const cents = (n: number) => Math.round(n * 100)
const euros = (c: number) => c / 100
const total = <T>(list: T[], f: (x: T) => number) => euros(list.reduce((s, x) => s + cents(f(x)), 0))

// ---------- Catégories ----------
export type Kind = 'actif' | 'annexe' | 'fixe' | 'variable' | 'epargne' | 'interne'
export const INTERNAL = 'Virement interne'
export const SAVINGS = 'Épargne & investissement'
/** Les noms des anciennes catégories ne changent pas : les budgets existants y sont rattachés. */
export const CATEGORY_KINDS: Record<string, Kind> = {
  'Revenu alternance': 'actif', 'Freelance & missions': 'annexe', 'Revente Vinted': 'annexe',
  Loyer: 'fixe', Abonnements: 'fixe',
  Alimentation: 'variable', 'Restaurants & takeout': 'variable', Transport: 'variable', 'Frais pro / cours / tournages': 'variable',
  'Acting / Florent': 'variable', 'Santé & sport': 'variable', 'Garde-robe': 'variable', 'Moto & permis': 'variable', Loisirs: 'variable', Autre: 'variable',
  [SAVINGS]: 'epargne', [INTERNAL]: 'interne',
}
export const ALL_CATEGORIES = Object.keys(CATEGORY_KINDS)

/** Le sens d'une opération : une épargne saisie à la main sort du compte. */
export const isCredit = (t: Transaction) => t.credit ?? t.type === 'revenu'

export type Flow = 'actif' | 'annexe' | 'fixe' | 'variable' | 'epargne' | 'interne'
/** Ce que pèse une opération. Un crédit dans une catégorie de dépense est un remboursement : il la diminue. */
export function flowOf(t: Transaction): { flow: Flow; value: number } {
  const kind = CATEGORY_KINDS[t.category]
  const credit = isCredit(t)
  if ((t.type === 'epargne' || kind === 'epargne') && !credit) return { flow: 'epargne', value: t.amount }
  if (t.interne || kind === 'interne' || kind === 'epargne' || t.type === 'epargne') return { flow: 'interne', value: t.amount }
  if (credit) {
    if (kind === 'fixe' || (kind === 'variable' && t.category !== 'Autre')) return { flow: kind, value: -t.amount }
    return { flow: kind === 'actif' ? 'actif' : 'annexe', value: t.amount }
  }
  return { flow: kind === 'fixe' ? 'fixe' : 'variable', value: t.amount }
}

export interface CashFlow {
  month: string
  actif: number
  annexe: number
  fixe: number
  variable: number
  epargne: number
  net: number
  /** null = aucun revenu connu ce mois-là. */
  taux: number | null
  operations: number
}
export function cashFlow(f: Finances, month: string): CashFlow {
  const list = f.transactions.filter((t) => t.date.startsWith(month)).map(flowOf)
  const sum = (flow: Flow) => total(list.filter((x) => x.flow === flow), (x) => x.value)
  const [actif, annexe, fixe, variable, epargne] = (['actif', 'annexe', 'fixe', 'variable', 'epargne'] as const).map(sum)
  const revenue = cents(actif) + cents(annexe)
  const net = revenue - cents(fixe) - cents(variable)
  return { month, actif, annexe, fixe, variable, epargne, net: euros(net), taux: revenue > 0 ? Math.round((net / revenue) * 100) : null, operations: list.length }
}
export const lastMonths = (today: string, n: number) =>
  Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 - (n - 1 - i), 1))
    return d.toISOString().slice(0, 7)
  })

// ---------- Règles de catégorie ----------
const rule = (motif: string, category: string, sens?: 'debit' | 'credit'): BankRule => ({ id: `${norm(motif)}-${sens ?? ''}`, motif, category, sens })
/** Motifs génériques, modifiables dans l'interface. Le premier qui correspond gagne. */
export const DEFAULT_RULES: BankRule[] = [
  rule('virement interne', INTERNAL), rule('compte a compte', INTERNAL), rule('top up by', INTERNAL), rule('vers revolut', INTERNAL), rule('vers boursobank', INTERNAL), rule('vers lcl', INTERNAL),
  rule('salaire', 'Revenu alternance', 'credit'), rule('remuneration', 'Revenu alternance', 'credit'),
  rule('facture', 'Freelance & missions', 'credit'), rule('cachet', 'Freelance & missions', 'credit'),
  rule('vinted', 'Revente Vinted', 'credit'), rule('vinted', 'Garde-robe', 'debit'),
  rule('loyer', 'Loyer', 'debit'), rule('assurance', 'Loyer', 'debit'),
  rule('spotify', 'Abonnements'), rule('netflix', 'Abonnements'), rule('abonnement', 'Abonnements'),
  rule('uber eats', 'Restaurants & takeout'), rule('deliveroo', 'Restaurants & takeout'), rule('restaurant', 'Restaurants & takeout'), rule('mcdonald', 'Restaurants & takeout'),
  rule('carrefour', 'Alimentation'), rule('monoprix', 'Alimentation'), rule('franprix', 'Alimentation'), rule('lidl', 'Alimentation'), rule('boulangerie', 'Alimentation'),
  rule('vetements', 'Garde-robe'), rule('friperie', 'Garde-robe'),
  rule('florent', 'Acting / Florent'),
  rule('pharmacie', 'Santé & sport'), rule('salle de sport', 'Santé & sport'), rule('decathlon', 'Santé & sport'),
  rule('sncf', 'Transport'), rule('ratp', 'Transport'), rule('navigo', 'Transport'),
  rule('pea', SAVINGS, 'debit'), rule('livret', SAVINGS, 'debit'),
]
export const rulesOf = (f: Finances) => f.rules ?? DEFAULT_RULES
export function categorize(rules: BankRule[], label: string, credit: boolean): string {
  const text = ` ${norm(label)} `
  const hit = rules.find((r) => norm(r.motif) && (!r.sens || (r.sens === 'credit') === credit) && (text.includes(` ${norm(r.motif)} `) || text.includes(` ${norm(r.motif)}s `)))
  return hit?.category ?? 'Autre'
}

/** Nouvelle catégorie choisie à la main : le type suit, et la ligne n'est plus modifiée automatiquement. */
export function recategorize(t: Transaction, category: string): Transaction {
  const credit = isCredit(t)
  return { ...t, category, credit, type: category === SAVINGS && !credit ? 'epargne' : credit ? 'revenu' : 'depense', interne: false, manual: true }
}
/** Rejoue les règles sur les opérations importées qui n'ont pas été corrigées à la main. */
export function applyRules(f: Finances): Transaction[] {
  const rules = rulesOf(f)
  const list = f.transactions.map((t) => (t.manual || !t.account ? t : { ...recategorize(t, categorize(rules, t.label, isCredit(t))), manual: false }))
  return markTransfers(list, f.accounts)
}

// ---------- Profils de banque ----------
const profile = (id: string, label: string, p: Partial<BankProfile>): BankProfile => ({ id, label, header: true, date: '', libelle: '', montant: '', debit: '', credit: '', frais: '', solde: '', etat: '', devise: '', ...p })
/** Colonnes par nom (plusieurs variantes séparées par |) ou par numéro quand le fichier n'a pas d'en-têtes. */
export const DEFAULT_PROFILES: BankProfile[] = [
  profile('boursobank', 'BoursoBank', { date: 'dateOp|date operation|date', libelle: 'label|libelle', montant: 'amount|montant', solde: 'accountbalance|solde' }),
  profile('lcl', 'LCL', { header: false, date: '1', montant: '2', libelle: 'auto' }),
  profile('revolut', 'Revolut', { date: 'completed date|date de fin|started date|date de debut', libelle: 'description', montant: 'amount|montant', frais: 'fee|frais', solde: 'balance|solde', etat: 'state|etat', devise: 'currency|devise' }),
  profile('generique', 'Autre banque (CSV)', { date: 'date|date operation|date de comptabilisation|jour', libelle: 'libelle|label|description|intitule|nom', montant: 'montant|amount|somme|montant eur', debit: 'debit', credit: 'credit', solde: 'solde|balance' }),
]
export const profilesOf = (f: Finances) => DEFAULT_PROFILES.map((p) => ({ ...p, ...f.profiles?.[p.id] }))

export interface StatementRow {
  line: number
  date: string
  label: string
  /** Signé : négatif = débit. */
  amount: number
  solde: number | null
  ambiguous: boolean
  error?: string
}

export function parseStatement(text: string, p: BankProfile): { headers: string[]; rows: StatementRow[] } {
  const wanted = (spec: string) => spec.split('|').map(norm).filter(Boolean)
  let lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  if (p.header) {
    const at = lines.slice(0, 10).findIndex((l) => l.split(/[;,\t]/).some((c) => wanted(p.date).includes(norm(c))))
    lines = lines.slice(Math.max(0, at))
  }
  const csv = parseCsv(lines.join('\n'))
  const body = p.header ? csv.rows : csv.headers.length ? [csv.headers, ...csv.rows] : []
  const column = (spec: string) => {
    if (/^\d+$/.test(spec)) return Number(spec) - 1
    for (const name of wanted(spec)) {
      const i = csv.headers.findIndex((h) => norm(h.replace(/\s*\(.*\)$/, '')) === name)
      if (i >= 0) return i
    }
    return -1
  }
  const at = { date: column(p.date), libelle: column(p.libelle), montant: column(p.montant), debit: column(p.debit), credit: column(p.credit), frais: column(p.frais), solde: column(p.solde), etat: column(p.etat), devise: column(p.devise) }
  const cell = (row: string[], i: number) => (i >= 0 ? (row[i] ?? '').trim() : '')
  const rows = body.map((row, i): StatementRow => {
    const date = parseDate(cell(row, at.date).replace(/^(\d{1,2}[/.-]\d{1,2}[/.-])(\d{2})$/, '$120$2'))
    const raw = cell(row, at.montant)
    let amount = at.montant >= 0 ? parseAmount(raw) : null
    if (at.montant < 0) {
      const debit = parseAmount(cell(row, at.debit))
      const credit = parseAmount(cell(row, at.credit))
      amount = debit ? -Math.abs(debit) : credit ? Math.abs(credit) : null
    }
    const fee = parseAmount(cell(row, at.frais))
    if (amount !== null && fee) amount = euros(cents(amount) - cents(Math.abs(fee)))
    const label = at.libelle >= 0 ? cell(row, at.libelle) : row.filter((c, n) => n !== at.date && n !== at.montant && c.trim() && parseAmount(c) === null && !parseDate(c)).join(' ').trim()
    const state = norm(cell(row, at.etat))
    const currency = cell(row, at.devise).toUpperCase()
    const error = !date ? 'Date illisible'
      : amount === null ? 'Montant illisible'
      : amount === 0 ? 'Montant nul'
      : state && !['completed', 'termine', 'terminee'].includes(state) ? 'Opération non finalisée'
      : currency && currency !== 'EUR' ? `Devise ${currency} non convertie`
      : undefined
    return { line: i + 1, date: date ?? cell(row, at.date), label, amount: amount ?? 0, solde: parseAmount(cell(row, at.solde)), ambiguous: isAmbiguousAmount(raw), error }
  })
  return { headers: csv.headers, rows }
}

/** Empreinte d'une opération : date, montant signé, libellé normalisé, compte. */
export const txKey = (date: string, signed: number, label: string, account: string) => `${date}|${cents(signed)}|${norm(label)}|${account}`

export interface ImportRow extends StatementRow {
  duplicate: boolean
  category: string
}
/** Marque les doublons. On compte les occurrences : deux achats identiques le même jour sont légitimes. */
export function importRows(f: Finances, rows: StatementRow[], account: string): ImportRow[] {
  const known = new Map<string, number>()
  for (const t of f.transactions) {
    const k = txKey(t.date, isCredit(t) ? t.amount : -t.amount, t.label, t.account ?? '')
    known.set(k, (known.get(k) ?? 0) + 1)
  }
  const take = (k: string) => {
    const left = known.get(k) ?? 0
    if (left > 0) known.set(k, left - 1)
    return left > 0
  }
  const rules = rulesOf(f)
  return rows.map((r) => ({
    ...r,
    category: categorize(rules, r.label, r.amount > 0),
    // Une opération saisie sans compte compte aussi comme déjà là.
    duplicate: !r.error && (take(txKey(r.date, r.amount, r.label, account)) || take(txKey(r.date, r.amount, r.label, ''))),
  }))
}

const TRANSFER_WORDS = /\b(vir|virement|transfer|transfert|top up|topup|recharge)/
/** Deux montants opposés sur deux comptes à quelques jours d'écart, l'un parlant de virement : transfert interne. */
export function markTransfers(list: Transaction[], accounts: Account[]): Transaction[] {
  const names = accounts.map((a) => norm(a.name)).filter((n) => n.length > 2)
  const talks = (t: Transaction) => TRANSFER_WORDS.test(norm(t.label)) || names.some((n) => norm(t.label).includes(n))
  const paired = new Set<string>()
  const saved = new Set<string>()
  const kindOf = (id?: string) => accounts.find((a) => a.id === id)?.kind
  const free = (t: Transaction) => !t.manual && !!t.account && !t.interne && !paired.has(t.id)
  for (const a of list) {
    if (!free(a) || isCredit(a)) continue
    const b = list.find((x) => free(x) && isCredit(x) && x.account !== a.account && cents(x.amount) === cents(a.amount) && Math.abs(diffDays(a.date, x.date)) <= 4 && (talks(a) || talks(x)))
    if (!b) continue
    paired.add(a.id).add(b.id)
    // Du compte courant vers un livret ou un placement : c'est de l'argent mis de côté.
    if (kindOf(a.account) === 'courant' && kindOf(b.account) !== 'courant' && ['Autre', INTERNAL].includes(a.category)) saved.add(a.id)
  }
  return list.map((t) => (!paired.has(t.id) ? t : saved.has(t.id) ? { ...t, interne: true, category: SAVINGS, type: 'epargne' as const } : { ...t, interne: true }))
}

// ---------- Patrimoine ----------
export const positionsOf = (f: Finances, accountId: string) => (f.positions ?? []).filter((p) => p.accountId === accountId)
export const isInvest = (f: Finances, a: Account) => a.kind === 'invest' || positionsOf(f, a.id).length > 0
export const holdingsValue = (list: Pick<Position, 'quantity' | 'price'>[]) => total(list, (p) => p.quantity * p.price)
/** Avec des lignes suivies : espèces + lignes (le solde global est ignoré pour ne rien compter deux fois). */
export const accountValue = (f: Finances, a: Account) => {
  const lines = positionsOf(f, a.id)
  return lines.length ? euros(cents(holdingsValue(lines)) + cents(a.cash ?? 0)) : a.amount
}

/** Un placement n'est jamais de l'argent sans risque, quel que soit le réglage d'origine du compte. */
export const isRisky = (f: Finances, a: Account) => a.risky || isInvest(f, a)

export function wealth(db: Db) {
  const f = db.finances
  const liquidites = total(f.accounts.filter((a) => !isInvest(f, a)), (a) => a.amount)
  const investissements = total(f.accounts.filter((a) => isInvest(f, a)), (a) => accountValue(f, a))
  const forSale = db.wardrobe.pieces.filter((p) => p.statut === 'a_vendre')
  const aRevendre = total(forSale, (p) => f.resale?.[p.id] ?? 0)
  const passifs = total(f.liabilities ?? [], (l) => l.remaining)
  const actifs = euros(cents(liquidites) + cents(investissements) + cents(aRevendre))
  return { liquidites, investissements, aRevendre, actifs, passifs, net: euros(cents(actifs) - cents(passifs)) }
}

export function parsePositions(text: string): { name: string; quantity: number; pru: number; price: number }[] {
  const csv = parseCsv(text)
  const col = (names: string[]) => csv.headers.findIndex((h) => names.includes(norm(h)))
  const at = {
    name: col(['name', 'nom', 'libelle', 'valeur', 'ticker', 'instrument']),
    quantity: col(['quantity', 'quantite', 'qte', 'qty']),
    pru: col(['buyingprice', 'pru', 'prix de revient', 'prix de revient unitaire', 'average price']),
    price: col(['lastprice', 'cours', 'dernier cours', 'prix', 'price']),
  }
  if (Object.values(at).some((i) => i < 0)) return []
  return csv.rows.flatMap((r) => {
    const [quantity, pru, price] = [parseNum(r[at.quantity]), parseNum(r[at.pru]), parseNum(r[at.price])]
    return r[at.name] && quantity && pru !== null && price !== null ? [{ name: r[at.name], quantity, pru, price }] : []
  })
}

// ---------- Fuites, garde-robe, revenus ----------
const merchant = (label: string) => norm(label).replace(/\b\w*\d\w*\b/g, '').replace(/\s+/g, ' ').trim()

export function leaks(f: Finances, today: string) {
  const spent = f.transactions.filter((t) => t.date <= today && !isCredit(t) && ['fixe', 'variable'].includes(flowOf(t).flow) && t.category !== 'Loyer')
  const groups = new Map<string, Transaction[]>()
  for (const t of spent.filter((x) => x.date > addDays(today, -125))) {
    const k = merchant(t.label)
    if (k) groups.set(k, [...(groups.get(k) ?? []), t])
  }
  const abonnements = [...groups.values()].flatMap((list) => {
    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date))
    const last = sorted[sorted.length - 1]
    const months = new Set(list.map((t) => t.date.slice(0, 7))).size
    // Un abonnement : au moins deux mois, une fois par mois, à montant stable (ou déjà classé comme tel).
    const stable = list.every((t) => Math.abs(t.amount - last.amount) <= last.amount * 0.1)
    return months >= 2 && list.length <= months && (stable || last.category === 'Abonnements') ? [{ label: last.label, amount: last.amount, months }] : []
  }).sort((a, b) => b.amount - a.amount)
  const impulse = (days: number) => total(spent.filter((t) => t.date > addDays(today, -days) && ['Restaurants & takeout', 'Loisirs'].includes(t.category)), (t) => t.amount)
  return { abonnements, abonnementsTotal: total(abonnements, (a) => a.amount), impulsif30: impulse(30), impulsif90: impulse(90) }
}

export function wardrobeSpend(db: Db, month: string) {
  const list = db.finances.transactions.filter((t) => t.date.startsWith(month) && t.category === 'Garde-robe').map(flowOf).filter((x) => x.flow === 'variable')
  return { depense: total(list, (x) => x.value), enveloppe: db.wardrobe.settings.budgetMensuelEur }
}

export const LEVERS = { mission: 'Projets & missions', contenu: 'Contenu monétisable', vinted: 'Revente Vinted', autre: 'Autre' } as const
export function leverStats(f: Finances, from: string) {
  return (Object.keys(LEVERS) as (keyof typeof LEVERS)[]).flatMap((lever) => {
    const list = (f.incomeLog ?? []).filter((x) => x.lever === lever && x.date >= from)
    if (!list.length) return []
    const revenus = total(list, (x) => x.revenue)
    const heures = Math.round(list.reduce((s, x) => s + x.hours, 0) * 10) / 10
    return [{ lever, label: LEVERS[lever], revenus, heures, tauxHoraire: heures > 0 ? Math.round((revenus / heures) * 100) / 100 : null }]
  }).sort((a, b) => (b.tauxHoraire ?? -1) - (a.tauxHoraire ?? -1))
}

/** Capital au bout de `years` ans : versement en fin de mois, intérêts composés chaque mois. Hypothèse, pas une promesse. */
export function futureValue(start: number, monthly: number, ratePct: number, years: number): number {
  const n = years * 12
  const r = ratePct / 100 / 12
  const growth = (1 + r) ** n
  return Math.round((start * growth + (r ? monthly * ((growth - 1) / r) : monthly * n)) * 100) / 100
}

// ---------- Se payer en premier ----------
export const PAY_FIRST_ID = 'pay-first'
export const payFirstDone = (f: Finances, date: string) => !!f.payFirst?.done?.[date.slice(0, 7)]
export function setPayFirst(db: Db, date: string, done: boolean): Db {
  const current = db.finances.payFirst ?? { amount: null, done: {} }
  const next = { ...current.done }
  if (done) next[date.slice(0, 7)] = date
  else delete next[date.slice(0, 7)]
  return { ...db, finances: { ...db.finances, payFirst: { ...current, done: next } } }
}

// ---------- Résumé pour Claude : des totaux seulement, aucun libellé ni nom ----------
export function financesSummary(db: Db, today: string) {
  const f = db.finances
  const month = today.slice(0, 7)
  const w = wealth(db)
  const l = leaks(f, today)
  const round = Math.round
  const flow = (c: CashFlow) => ({ mois: c.month, revenusActifs: round(c.actif), revenusAnnexes: round(c.annexe), depensesFixes: round(c.fixe), depensesVariables: round(c.variable), cashFlowNet: round(c.net), tauxEpargnePct: c.taux, misDeCote: round(c.epargne), operations: c.operations })
  const robe = wardrobeSpend(db, month)
  return {
    cashFlow: lastMonths(today, 3).map((m) => flow(cashFlow(f, m))),
    patrimoine: { liquidites: round(w.liquidites), investissements: round(w.investissements), aRevendreEstime: round(w.aRevendre), passifs: round(w.passifs), net: round(w.net) },
    sePayerEnPremier: { configure: !!f.payFirst?.amount, faitCeMois: payFirstDone(f, today) },
    fuites: { abonnements: l.abonnements.length, totalMensuelAbonnements: round(l.abonnementsTotal), restaurantsEtLoisirs30j: round(l.impulsif30), restaurantsEtLoisirs90j: round(l.impulsif90) },
    gardeRobeMois: { depense: round(robe.depense), enveloppe: robe.enveloppe },
    revenusParLevier12Mois: leverStats(f, addDays(today, -365)).map(({ lever, revenus, heures, tauxHoraire }) => ({ type: lever, revenus: round(revenus), heures, tauxHoraire })),
    note: 'Totaux en euros arrondis. Suivi pédagogique, pas un conseil financier.',
  }
}
