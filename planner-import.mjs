// Import de l'ancien Planner 2027 : lecture seule de sa base, ajout sans écraser, rejouable.
// Appelant : server.mjs (/api/planner/…).
import fs from 'node:fs'
import path from 'node:path'

const real = (list) => (Array.isArray(list) ? list.filter((x) => !x.demo) : [])
const pid = (id) => `p27-${id}`

export function mapPlanner(db, planner, { copyImage = () => null } = {}) {
  const added = {}
  const merge = (current, incoming, label) => {
    const known = new Set(current.map((x) => x.id))
    const fresh = incoming.filter((x) => !known.has(x.id))
    if (fresh.length) added[label] = fresh.length
    return [...current, ...fresh]
  }
  const fillKeys = (current, incoming, label) => {
    const fresh = Object.entries(incoming ?? {}).filter(([k]) => !(k in current))
    if (fresh.length) added[label] = fresh.length
    return { ...current, ...Object.fromEntries(fresh) }
  }

  const tasks = merge(db.tasks, real(planner.tasks).map((t) => ({
    id: pid(t.id), title: t.title, period: 'matin', ...(t.due ? { dueDate: t.due } : {}), done: !!t.done,
    ...(t.done && t.doneAt ? { doneAt: t.doneAt } : {}), xpReward: 10, pillar: 'vie', externalSource: 'planner_2027',
  })), 'tâches')
  const goals2027 = merge(db.goals2027, real(planner.goals).map((g) => ({ ...g, id: pid(g.id) })), 'objectifs')
  const actingLab = {
    ...db.actingLab,
    castings: merge(db.actingLab.castings, real(planner.castings).map((c) => ({ ...c, id: pid(c.id) })), 'auditions'),
    scenes: merge(db.actingLab.scenes, real(planner.scenes).map((s) => ({ ...s, id: pid(s.id) })), 'scènes'),
    dossier: fillKeys(db.actingLab.dossier, planner.dossier, 'pièces du dossier'),
    rounds: fillKeys(db.actingLab.rounds, planner.rounds, 'dates de tour'),
  }
  const contentPipeline = {
    ...db.contentPipeline,
    items: merge(db.contentPipeline.items, real(planner.content).map((c) => ({ ...c, id: pid(c.id) })), 'contenus'),
    balance: fillKeys(db.contentPipeline.balance, planner.balance, 'semaines créer / consommer'),
  }
  const finances = {
    ...db.finances,
    accounts: merge(db.finances.accounts, real(planner.accounts).map((a) => ({ ...a, id: pid(a.id) })), 'comptes'),
    transactions: merge(db.finances.transactions, real(planner.transactions).map((t) => ({ ...t, id: pid(t.id) })), 'opérations'),
    budgets: fillKeys(db.finances.budgets, planner.budgets, 'budgets'),
    noSpendDays: fillKeys(db.finances.noSpendDays, planner.noSpend, 'jours sans dépense'),
    savingsGoal: db.finances.savingsGoal ?? planner.settings?.savingsGoal,
  }
  const studies = merge(db.studies, real(planner.events).map((e) => ({
    id: pid(e.id), title: e.title, kind: 'echeance', start: e.start, due: e.end, done: false,
    note: [e.indicative ? 'Dates indicatives.' : '', e.note].filter(Boolean).join(' '),
  })), 'échéances')
  const known = new Set(db.visionBoard.map((v) => v.id))
  const images = []
  for (const v of real(planner.vision)) {
    if (!v.src || known.has(pid(v.id))) continue
    const src = copyImage(v.src)
    if (src) images.push({ ...v, id: pid(v.id), src })
  }
  const visionBoard = merge(db.visionBoard, images, 'images du Vision Board')
  const monthlyResets = fillKeys(db.monthlyResets, planner.resets, 'bilans mensuels')

  const skipped = []
  if (planner.habits?.length) skipped.push(`${planner.habits.length} habitudes et leurs minutes`)
  if (Object.keys(planner.weekTypes ?? {}).length) skipped.push('types de semaine (cours / entreprise)')
  if (real(planner.meals).length || Object.keys(planner.health ?? {}).length) skipped.push('repas et santé (déjà suivis ici)')

  return { db: { ...db, tasks, goals2027, actingLab, contentPipeline, finances, studies, visionBoard, monthlyResets }, added, skipped }
}

export function readPlanner(dir) {
  const file = path.join(dir, 'data', 'db.json')
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
}

/** Copie une image du planner vers data/uploads/vision ; renvoie sa nouvelle URL. */
export function imageCopier(dir, uploadsDir) {
  return (src) => {
    const name = path.basename(String(src))
    const from = path.join(dir, 'data', 'uploads', name)
    if (!/^[A-Za-z0-9._-]+$/.test(name) || !fs.existsSync(from)) return null
    const to = path.join(uploadsDir, 'vision', name)
    if (!fs.existsSync(to)) fs.copyFileSync(from, to)
    return `/uploads/vision/${name}`
  }
}
