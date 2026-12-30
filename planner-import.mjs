// Import de l'ancien Planner 2027 : lecture seule de sa base, ajout sans écraser, rejouable.
// Un registre (db.plannerImported) retient tout ce qui a déjà été repris : ce qui est supprimé ou
// modifié dans CoachOS n'est jamais remis. Appelant : server.mjs (/api/planner/…).
import fs from 'node:fs'
import path from 'node:path'

const pid = (id) => `p27-${id}`
const list = (x) => (Array.isArray(x) ? x : [])
const obj = (x) => (x && typeof x === 'object' ? x : {})
const IMAGE = /\.(jpe?g|png|webp|gif|heic|avif)$/i

const HABIT_PILLAR = { acteur: 'acting', lecture: 'etudes', films: 'acting', sport: 'corps', planning: 'vie', budget: 'finances', revisions: 'etudes', guitare: 'vie', echecs: 'vie', poker: 'vie' }
const RECURRENCE = { daily: 'quotidienne', weekly: 'hebdo', monthly: 'mensuelle' }

export function mapPlanner(db, planner, { images = new Map() } = {}) {
  const ledger = new Set(list(db.plannerImported))
  const added = {}
  const titles = {}
  const stats = new Map()
  const stat = (label) => {
    if (!stats.has(label)) stats.set(label, { label, source: 0, imported: 0, present: 0, ignored: 0 })
    return stats.get(label)
  }
  const note = (label, title) => {
    stat(label).imported++
    added[label] = (added[label] ?? 0) + 1
    if (title) (titles[label] ??= []).push(String(title))
  }
  /** Vrai s'il faut ajouter l'élément : ni déjà repris une fois, ni déjà là. */
  const take = (label, key, exists) => {
    stat(label).source++
    const known = ledger.has(key) || exists
    ledger.add(key)
    if (known) stat(label).present++
    return !known
  }
  const ignore = (label, n = 1) => {
    if (!n) return
    stat(label).source += n
    stat(label).ignored += n
  }

  /** Listes d'éléments avec identifiant ; les exemples « demo » sont écartés. */
  const merge = (label, current, incoming, make, title) => {
    const known = new Set(current.map((x) => x.id))
    const out = [...current]
    for (const raw of list(incoming)) {
      if (raw.demo) {
        ignore(label)
        continue
      }
      const item = make(raw)
      if (take(label, `${label}:${item.id}`, known.has(item.id))) {
        out.push(item)
        note(label, title?.(item))
      }
    }
    return out
  }
  /** Dictionnaires : seules les clés absentes sont ajoutées. */
  const fill = (label, current, incoming, title) => {
    const out = { ...current }
    for (const [k, v] of Object.entries(obj(incoming))) {
      if (take(label, `${label}:${k}`, k in out)) {
        out[k] = v
        note(label, title?.(k, v))
      }
    }
    return out
  }

  // ---------- Habitudes et historique ----------
  const quests = [...db.quests]
  const demoLogs = obj(planner.demoLogs)
  for (const h of list(planner.habits)) {
    const id = `p27-h-${h.id}`
    let at = quests.findIndex((q) => q.id === id)
    if (take('habitudes', `habitudes:${id}`, at >= 0)) {
      quests.push({
        id, title: h.name, pillar: HABIT_PILLAR[h.id] ?? 'vie', xpReward: h.freq === 'monthly' ? 50 : 20, recurrence: RECURRENCE[h.freq] ?? 'quotidienne',
        freq: h.freq, unit: h.unit, target: h.target, min: h.min, color: h.color, note: h.note ?? '', status: h.status,
        periods: list(h.periods), pauses: list(h.pauses), log: {}, completedDates: [], active: h.status !== 'archived',
        createdAt: list(h.periods)[0]?.start, ...(h.id === 'sport' ? { auto: 'sport' } : {}),
      })
      at = quests.length - 1
      note('habitudes', h.name)
    }
    for (const [day, v] of Object.entries(obj(planner.logs?.[h.id]))) {
      if (demoLogs[`${h.id}|${day}`]) {
        ignore('entrées d’historique')
        continue
      }
      const q = quests[at]
      if (!take('entrées d’historique', `log:${id}:${day}`, !q || q.log?.[day] !== undefined)) continue
      const counts = q.freq === 'daily' ? v >= (q.unit === 'min' ? q.min : q.target) : v > 0
      quests[at] = { ...q, log: { ...q.log, [day]: v }, completedDates: counts ? [...new Set([...q.completedDates, day])] : q.completedDates }
      note('entrées d’historique', `${h.name} · ${day} : ${v}`)
    }
  }

  const tasks = merge('tâches', db.tasks, planner.tasks, (t) => ({
    id: pid(t.id), title: t.title, period: 'matin', ...(t.due ? { dueDate: t.due } : {}), ...(t.pinned ? { top3: t.pinned } : {}), done: !!t.done,
    ...(t.done && t.doneAt ? { doneAt: t.doneAt } : {}), xpReward: 10, pillar: 'vie', externalSource: 'planner_2027',
  }), (t) => t.title)
  const goals2027 = merge('objectifs', db.goals2027, planner.goals, (g) => ({ ...g, id: pid(g.id) }), (g) => g.title)
  const studies = merge('échéances', db.studies, planner.events, (e) => ({
    id: pid(e.id), title: e.title, kind: 'echeance', start: e.start, due: e.end, done: false, note: e.note ?? '', ...(e.indicative ? { indicative: true } : {}),
  }), (e) => `${e.title} (${e.due})`)

  // ---------- Acting Lab ----------
  const dossier = { ...db.actingLab.dossier }
  for (const [key, p] of Object.entries(obj(planner.dossier))) {
    const current = dossier[key]
    const { takes = [], ...fields } = p
    if (take('pièces du dossier', `piece:${key}`, !!current)) {
      dossier[key] = { text: '', author: '', partner: '', known: false, ...fields, takes: [] }
      note('pièces du dossier', p.text || key)
    } else if (current) {
      // Une pièce déjà créée ici reçoit seulement ce qui y est vide.
      const empty = Object.entries(fields).filter(([k, v]) => v && !current[k] && !ledger.has(`piece:${key}:${k}`))
      if (empty.length) dossier[key] = { ...current, ...Object.fromEntries(empty) }
    }
    for (const k of Object.keys(fields)) ledger.add(`piece:${key}:${k}`)
    for (const t of list(takes)) {
      const piece = dossier[key]
      if (!take('prises filmées', `take:${t.id}`, !piece || list(piece.takes).some((x) => x.id === t.id))) continue
      dossier[key] = { ...piece, takes: [...list(piece.takes), t] }
      note('prises filmées', `${key} · ${t.date}`)
    }
  }
  const actingLab = {
    ...db.actingLab,
    castings: merge('auditions', db.actingLab.castings, planner.castings, (c) => ({ ...c, id: pid(c.id) }), (c) => c.project),
    scenes: merge('scènes', db.actingLab.scenes, planner.scenes, (s) => ({ ...s, id: pid(s.id) }), (s) => s.title),
    dossier,
    rounds: fill('dates de passage', db.actingLab.rounds, planner.rounds, (k, v) => `Tour ${k} : ${v}`),
  }
  const contentPipeline = {
    ...db.contentPipeline,
    items: merge('contenus', db.contentPipeline.items, planner.content, (c) => ({ ...c, id: pid(c.id) }), (c) => c.title),
    balance: fill('semaines créer / consommer', db.contentPipeline.balance, planner.balance, (k) => `Semaine du ${k}`),
  }

  // ---------- Finances ----------
  const finances = {
    ...db.finances,
    accounts: merge('comptes', db.finances.accounts, planner.accounts, (a) => ({ ...a, id: pid(a.id) }), (a) => a.name),
    transactions: merge('opérations', db.finances.transactions, planner.transactions, (t) => ({ ...t, id: pid(t.id) }), (t) => `${t.date} · ${t.label}`),
    budgets: fill('budgets', db.finances.budgets, planner.budgets, (k) => k),
    noSpendDays: fill('jours sans dépense', db.finances.noSpendDays, planner.noSpend, (k) => k),
  }
  const settings = obj(planner.settings)
  const single = (label, key, current, value, set, title) => {
    if (value === undefined || value === null || value === '') return
    if (take(label, key, current !== undefined && current !== null && current !== '')) {
      set(value)
      note(label, title)
    }
  }
  single('réglages (objectif, moto, alternance)', 'set:savingsGoal', finances.savingsGoal, settings.savingsGoal, (v) => (finances.savingsGoal = v), `Objectif d’épargne : ${settings.savingsGoal} €`)
  single('réglages (objectif, moto, alternance)', 'set:motoPaid', finances.motoPaid, settings.motoPaid, (v) => (finances.motoPaid = v), `Moto ${settings.motoPaid ? 'payée' : 'non payée'}`)
  single('réglages (objectif, moto, alternance)', 'set:motoBudget', finances.motoBudget, settings.motoBudget, (v) => (finances.motoBudget = v), 'Budget moto')
  const schedule = { ...db.schedule }
  single('réglages (objectif, moto, alternance)', 'set:nextBlockStart', schedule.nextBlockStart, settings.nextBlockStart, (v) => {
    schedule.nextBlockStart = v
    schedule.nextBlockType = settings.nextBlockType ?? schedule.nextBlockType
  }, `Alternance 3/3 : ${settings.nextBlockType} à partir du ${settings.nextBlockStart}`)

  const weekTypes = fill('semaines marquées', db.weekTypes, planner.weekTypes, (k, v) => `${k} : ${v}`)
  const monthlyResets = fill('bilans mensuels', db.monthlyResets, planner.resets, (k) => k)
  const monthlyDrafts = fill('brouillons de bilan', db.monthlyDrafts, planner.resetDrafts, (k) => k)

  // ---------- Santé, repas, images ----------
  const daily = { ...db.daily }
  for (const [day, h] of Object.entries(obj(planner.health))) {
    if (h.demo) {
      ignore('jours de santé')
      continue
    }
    const fields = Object.entries(h).filter(([k, v]) => ['sleep', 'steps', 'water', 'weight'].includes(k) && v !== undefined)
    const missing = fields.filter(([k]) => daily[day]?.[k] === undefined)
    if (take('jours de santé', `health:${day}`, !missing.length)) {
      daily[day] = { ...daily[day], ...Object.fromEntries(missing) }
      note('jours de santé', day)
    }
  }
  const url = (src) => images.get(path.basename(String(src ?? '')))?.url
  const meals = merge('repas', db.meals, planner.meals, (m) => ({
    id: pid(m.id), date: m.date, name: m.name, kcal: m.kcal, protein: m.p, carbs: m.c, fat: m.f, ...(url(m.photo) ? { photo: url(m.photo) } : {}),
  }), (m) => `${m.date} · ${m.name}`)
  const visionBoard = merge('images du Vision Board', db.visionBoard, list(planner.vision).filter((v) => url(v.src)), (v) => ({ ...v, id: pid(v.id), src: url(v.src) }), (v) => v.caption || 'Sans légende')
  ignore('images du Vision Board', list(planner.vision).filter((v) => !url(v.src)).length)
  for (const [name, image] of images) {
    if (take('fichiers image', `img:${name}`, image.present)) note('fichiers image', name)
  }

  const skipped = []
  const ignored = [...stats.values()].reduce((s, x) => s + x.ignored, 0)
  if (ignored) skipped.push(`${ignored} exemple(s) « demo » ou image(s) introuvable(s)`)
  if (planner.settings?.targets) skipped.push('cibles santé (sommeil, pas, calories) : celles de CoachOS restent')

  return {
    db: { ...db, quests, tasks, goals2027, studies, actingLab, contentPipeline, finances, schedule, weekTypes, monthlyResets, monthlyDrafts, daily, meals, visionBoard, plannerImported: [...ledger] },
    added, titles, skipped, parity: [...stats.values()],
  }
}

export function readPlanner(dir) {
  const file = path.join(dir, 'data', 'db.json')
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
}

/**
 * Toutes les images de data/uploads du planner, avec leur place dans data/uploads/vision.
 * `write` copie ; sinon rien n'est écrit. Un fichier CoachOS du même nom n'est jamais remplacé.
 */
export function planImages(dir, uploadsDir, write = false, ledger = []) {
  const from = path.join(dir, 'data', 'uploads')
  const out = new Map()
  if (!fs.existsSync(from)) return out
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (!entry.isFile() || !IMAGE.test(entry.name) || !/^[A-Za-z0-9._-]+$/.test(entry.name)) continue
    const data = fs.readFileSync(path.join(from, entry.name))
    const ext = path.extname(entry.name)
    const stem = entry.name.slice(0, -ext.length)
    for (let i = 0; i < 100; i++) {
      const name = i === 0 ? entry.name : `${stem}-p27-${i}${ext}`
      const to = path.join(uploadsDir, 'vision', name)
      const present = fs.existsSync(to)
      if (present && !fs.readFileSync(to).equals(data)) continue
      // Déjà reprise une fois puis supprimée ici : on ne la recopie pas.
      if (!present && write && !ledger.includes(`img:${entry.name}`)) fs.writeFileSync(to, data, { flag: 'wx' })
      out.set(entry.name, { url: `/uploads/vision/${name}`, present })
      break
    }
  }
  return out
}
