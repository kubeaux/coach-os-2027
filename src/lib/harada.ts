// Méthode Harada : compteurs, « % alive », plan du jour, XP et fichier local. Fonctions pures.
// Une action liée à une quête (questId) lit et écrit le journal de la quête : jamais de double compte.
// Ce module n'importe pas hunter.ts, qui l'utilise pour l'XP.
import type { Db, Harada, HaradaAction, HaradaPillar, HaradaType, Pillar, Quest } from '../types'
import { addDays } from './dates'
import { bumpDay, checkValue, isActive, isChecked, isHabit, mondayOfDay, valueOn, weekDaysOf, withValue } from './habits'

export const MAX_PILLARS = 8
export const MAX_ACTIONS = 64
export const MAX_PINS = 10
export const ACTION_XP = 10
export const TYPE_LABEL: Record<HaradaType, string> = { daily: 'Quotidienne', weekly: 'Hebdo', one_off: 'Une fois' }

const PAUSED_RED_IDS = ['voix-corps', 'jeu-scene', 'physique-nutrition']
const PAUSED_RED_LINKS: Pillar[] = ['corps', 'acting', 'nutrition']
const MONEY_HINT = /€|financ|budget|dépense|épargne|salaire|loyer|provision|virement|solde|bancaire|\bcsv\b/i

export function emptyHarada(): Harada {
  return {
    identities: [], visionLongTerm: '',
    mission: { title: '', deadline: '', whys: { selfTangible: '', selfIntangible: '', othersTangible: '', othersIntangible: '' }, strengths: [], traps: [] },
    areas: [], pillars: [], actions: [], journal: {}, reviews: { weekly: [], quarterly: [] },
  }
}

/** Semaine ISO « AAAA-Wss » : le jeudi de la semaine donne l'année. */
export function isoWeek(day: string): string {
  const thursday = addDays(mondayOfDay(day), 3)
  const year = thursday.slice(0, 4)
  const first = addDays(mondayOfDay(`${year}-01-04`), 3)
  const week = 1 + Math.round((Date.parse(thursday) - Date.parse(first)) / (7 * 86400000))
  return `${year}-W${String(week).padStart(2, '0')}`
}

export const activeActions = (h: Harada) => h.actions.filter((a) => !a.archivedAt)
export const pinnedCount = (h: Harada) => activeActions(h).filter((a) => a.pinnedThisWeek).length
export const pillarOf = (db: Db, a: HaradaAction): HaradaPillar | undefined => db.harada.pillars.find((p) => p.id === a.pillarId)
export const linkedQuest = (db: Db, a: HaradaAction): Quest | undefined => (a.questId ? db.quests.find((q) => q.id === a.questId) : undefined)
const isRed = (db: Db, day: string) => db.dayModes?.[day]?.mode === 'rouge'

/** − / + seulement sur un compteur en « fois » saisi à la main. */
export function stepsAllowed(db: Db, a: HaradaAction): boolean {
  const q = linkedQuest(db, a)
  return !q || (!q.auto && q.unit !== 'min')
}

export function valueOf(db: Db, a: HaradaAction, day: string): number {
  const q = linkedQuest(db, a)
  return q ? valueOn(db, q, day) : (a.logs[day] ?? 0)
}
export const weekCount = (db: Db, a: HaradaAction, day: string) => weekDaysOf(day).reduce((n, d) => n + valueOf(db, a, d), 0)
export const weekTarget = (db: Db, a: HaradaAction) => linkedQuest(db, a)?.target ?? a.targetPerWeek ?? 1

export function doneOn(db: Db, a: HaradaAction, day: string): boolean {
  if (a.type === 'one_off') return !!a.doneAt && a.doneAt <= day
  const q = linkedQuest(db, a)
  return q ? isChecked(db, q, day) : valueOf(db, a, day) > 0
}

// ---------- Écritures ----------
const patchAction = (db: Db, id: string, patch: (a: HaradaAction) => HaradaAction): Db => ({
  ...db, harada: { ...db.harada, actions: db.harada.actions.map((a) => (a.id === id ? patch(a) : a)) },
})
const patchQuest = (db: Db, id: string, patch: (q: Quest) => Quest): Db => ({ ...db, quests: db.quests.map((q) => (q.id === id ? patch(q) : q)) })

const setLog = (logs: Record<string, number>, day: string, v: number) => {
  const out = { ...logs }
  if (v > 0) out[day] = v
  else delete out[day]
  return out
}

/** +1 aujourd'hui ; −1 retire d'aujourd'hui, sinon du dernier jour saisi de la semaine. */
export function bump(db: Db, id: string, day: string, delta: 1 | -1): Db {
  const a = db.harada.actions.find((x) => x.id === id)
  if (!a) return db
  const q = linkedQuest(db, a)
  if (q) return patchQuest(db, q.id, (x) => bumpDay(x, day, delta))
  const target = delta > 0 ? day : weekDaysOf(day).filter((d) => d <= day && (a.logs[d] ?? 0) > 0).pop()
  if (!target) return db
  return patchAction(db, id, (x) => ({ ...x, logs: setLog(x.logs, target, (x.logs[target] ?? 0) + delta) }))
}

/** Case à cocher : quotidienne ou action unique. */
export function check(db: Db, id: string, day: string, done: boolean): Db {
  const a = db.harada.actions.find((x) => x.id === id)
  if (!a) return db
  const q = linkedQuest(db, a)
  if (q && a.type !== 'one_off') {
    return patchQuest(db, q.id, (x) => {
      if (isHabit(x)) return withValue(x, day, done ? checkValue(x) : 0)
      const others = x.completedDates.filter((d) => d !== day)
      return { ...x, completedDates: done ? [...others, day] : others }
    })
  }
  return patchAction(db, id, (x) => {
    const next: HaradaAction = { ...x, logs: setLog(x.logs, day, done ? 1 : 0) }
    if (x.type !== 'one_off') return next
    if (done) next.doneAt = day
    else {
      // Décocher plus tard retire aussi la coche du jour où elle avait été faite.
      if (x.doneAt) delete next.logs[x.doneAt]
      delete next.doneAt
    }
    return next
  })
}

// ---------- « % alive » sur 14 jours ----------
export const ALIVE_DAYS = 14

const startOf = (db: Db, a: HaradaAction, today: string) => {
  const logged = Object.keys(linkedQuest(db, a)?.log ?? a.logs).sort()[0]
  return [a.createdAt ?? today, logged ?? today].sort()[0]
}

/** Entre 0 et 1, ou null quand rien ne peut encore être mesuré. Jours rouges et jour en cours non fait ignorés. */
export function actionAlive(db: Db, a: HaradaAction, today: string): number | null {
  if (a.type === 'one_off' || a.archivedAt) return null
  const from = [startOf(db, a, today), addDays(today, 1 - ALIVE_DAYS)].sort()[1]
  const window: string[] = []
  for (let d = from; d <= today; d = addDays(d, 1)) window.push(d)
  const days = window.filter((d) => !isRed(db, d) && (d < today || valueOf(db, a, d) > 0))
  if (!days.length) return null
  if (a.type === 'daily') return days.filter((d) => doneOn(db, a, d)).length / days.length
  // Hebdo : ce qui a été fait compte, même un jour rouge ; seuls les jours non rouges sont attendus.
  return Math.min(1, window.reduce((n, d) => n + valueOf(db, a, d), 0) / (weekTarget(db, a) * (days.length / 7)))
}

export function pillarAlive(db: Db, pillarId: string, today: string, actions = activeActions(db.harada)): number | null {
  const values = actions.filter((a) => a.pillarId === pillarId).map((a) => actionAlive(db, a, today)).filter((v): v is number => v !== null)
  return values.length ? Math.round((values.reduce((x, y) => x + y, 0) / values.length) * 100) : null
}

/** Quotidienne ratée les deux derniers jours non rouges : « ne jamais rater deux fois ». */
export function twoMissed(db: Db, a: HaradaAction, today: string): boolean {
  if (a.type !== 'daily' || a.archivedAt || isRed(db, today) || doneOn(db, a, today)) return false
  const from = startOf(db, a, today)
  const days: string[] = []
  for (let d = addDays(today, -1); days.length < 2 && d >= from; d = addDays(d, -1)) if (!isRed(db, d)) days.push(d)
  return days.length === 2 && days.every((d) => !doneOn(db, a, d))
}

/** Bandeau de reprise : rien de coché hier, alors qu'il y avait des actions. Jamais autour d'un jour rouge. */
export function needsComeback(db: Db, today: string): boolean {
  const yesterday = addDays(today, -1)
  if (isRed(db, today) || isRed(db, yesterday)) return false
  const existed = activeActions(db.harada).filter((a) => a.type !== 'one_off' && startOf(db, a, today) <= yesterday)
  if (!existed.length) return false
  return !existed.some((a) => doneOn(db, a, yesterday))
    && !db.quests.some((q) => isChecked(db, q, yesterday))
    && !db.tasks.some((t) => t.done && t.doneAt?.slice(0, 10) === yesterday)
}

/** Taux de la semaine ISO en cours, jusqu'à aujourd'hui (jours rouges ignorés). */
export function weekRate(db: Db, pillarId: string, today: string, actions = activeActions(db.harada)): number | null {
  const values = actions.filter((a) => a.pillarId === pillarId && a.type !== 'one_off').flatMap((a) => {
    if (a.type === 'weekly') return [Math.min(1, weekCount(db, a, today) / weekTarget(db, a))]
    const days = weekDaysOf(today).filter((d) => d <= today && d >= startOf(db, a, today) && !isRed(db, d) && (d < today || doneOn(db, a, d)))
    return days.length ? [days.filter((d) => doneOn(db, a, d)).length / days.length] : []
  })
  return values.length ? Math.round((values.reduce((x, y) => x + y, 0) / values.length) * 100) : null
}

// ---------- Plan du jour ----------
export function suspendedRed(db: Db, a: HaradaAction): boolean {
  const link = pillarOf(db, a)?.linkedPillar ?? linkedQuest(db, a)?.pillar
  return PAUSED_RED_IDS.includes(a.pillarId) || (!!link && PAUSED_RED_LINKS.includes(link))
}

/** Sert à tenir les finances hors du MCP. */
export function isMoney(db: Db, a: HaradaAction): boolean {
  return pillarOf(db, a)?.linkedPillar === 'finances' || linkedQuest(db, a)?.pillar === 'finances'
    || MONEY_HINT.test([a.title, a.robotCriteria, a.minVersion ?? ''].join(' '))
}

const cue = (a: HaradaAction) => a.cueTime || '99:99'

/** Épingles du jour (quotidiennes puis uniques), horaire le plus tôt d'abord. Ne dépend pas de ce qui est coché aujourd'hui. */
export function pinnedToday(db: Db, today: string): HaradaAction[] {
  const red = isRed(db, today)
  return activeActions(db.harada)
    .filter((a) => a.pinnedThisWeek && a.type !== 'weekly' && !(a.type === 'one_off' && a.doneAt && a.doneAt < today) && !(red && suspendedRed(db, a)))
    .sort((a, b) => (a.type === b.type ? cue(a).localeCompare(cue(b)) : a.type === 'daily' ? -1 : 1))
}

export interface WeekItem { id: string; kind: 'action' | 'quest'; title: string; hint: string; count: number; target: number; buttons: boolean }

/** Bloc « Cette semaine » : actions hebdo épinglées, puis quêtes hebdo qu'aucune d'elles ne représente. */
export function weekItems(db: Db, today: string, mode: string): WeekItem[] {
  const red = mode === 'rouge'
  const pinned = activeActions(db.harada).filter((a) => a.pinnedThisWeek && a.type === 'weekly' && !(red && suspendedRed(db, a)))
  const shown = new Set(pinned.map((a) => a.questId))
  return [
    ...pinned.map((a) => {
      return { id: a.id, kind: 'action' as const, title: a.title, hint: mode === 'orange' ? (a.minVersion ?? '') : '', count: weekCount(db, a, today), target: weekTarget(db, a), buttons: stepsAllowed(db, a) }
    }),
    ...db.quests
      .filter((q) => q.freq === 'weekly' && isActive(q, today) && !shown.has(q.id) && !(red && (q.pillar === 'corps' || q.pillar === 'acting')))
      .map((q) => ({ id: q.id, kind: 'quest' as const, title: q.title, hint: '', count: weekDaysOf(today).reduce((n, d) => n + valueOn(db, q, d), 0), target: q.target ?? 1, buttons: q.unit !== 'min' && !q.auto })),
  ]
}

// ---------- XP ----------
/** Une action non liée rapporte 10 XP par réalisation, jusqu'à l'objectif de la semaine. Liée : seule la quête paie. */
export function actionXp(db: Db): { date: string; xp: number; pillar: Pillar }[] {
  const out: { date: string; xp: number; pillar: Pillar }[] = []
  for (const a of db.harada.actions) {
    if (linkedQuest(db, a)) continue
    const pillar = pillarOf(db, a)?.linkedPillar ?? 'vie'
    const used: Record<string, number> = {}
    for (const date of Object.keys(a.logs).sort()) {
      let n = Math.min(1, a.logs[date])
      if (a.type === 'weekly') {
        const week = isoWeek(date)
        n = Math.max(0, Math.min(a.logs[date], (a.targetPerWeek ?? 1) - (used[week] ?? 0)))
        used[week] = (used[week] ?? 0) + n
      }
      if (n) out.push({ date, xp: ACTION_XP * n, pillar })
    }
  }
  return out
}

// ---------- Fichier local harada-2027.yaml ----------
export interface HaradaFile { data: Harada; errors: string[] }

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === 'number' ? String(v) : '')
const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
const oneOf = <T extends string>(v: unknown, allowed: readonly T[]) => (allowed.includes(v as T) ? (v as T) : undefined)
const texts = (v: unknown) => list(v).map(text).filter(Boolean)
const optional = <T extends object>(source: Record<string, unknown>, keys: string[]) =>
  Object.fromEntries(keys.map((k) => [k, text(source[k])]).filter(([, v]) => v)) as T

const LINKS: Pillar[] = ['corps', 'nutrition', 'acting', 'contenu', 'etudes', 'finances', 'vie']

export function parseHarada(raw: unknown): HaradaFile {
  const root = obj(raw)
  const errors: string[] = []
  const data = emptyHarada()
  data.identities = texts(root.identities).slice(0, 5)
  data.visionLongTerm = text(root.visionLongTerm)
  const m = obj(root.mission)
  const whys = obj(m.whys)
  data.mission = {
    title: text(m.title), deadline: text(m.deadline),
    whys: { selfTangible: text(whys.selfTangible), selfIntangible: text(whys.selfIntangible), othersTangible: text(whys.othersTangible), othersIntangible: text(whys.othersIntangible) },
    strengths: texts(m.strengths),
    traps: list(m.traps).map((t) => ({ trap: text(obj(t).trap), parade: text(obj(t).parade) })).filter((t) => t.trap),
  }

  if (list(root.areas).length > 3) errors.push('Plus de 3 domaines : seuls les 3 premiers sont gardés.')
  data.areas = list(root.areas).slice(0, 3).map((item, i) => {
    const area = obj(item)
    const name = text(area.name)
    if (list(area.goals).length > 3) errors.push(`${name} : plus de 3 objectifs, seuls les 3 premiers sont gardés.`)
    return {
      id: text(area.id) || `domaine-${i + 1}`,
      name,
      goals: list(area.goals).slice(0, 3).map((g, j) => {
        const goal = obj(g)
        return {
          id: text(goal.id) || `objectif-${i + 1}-${j + 1}`, title: text(goal.title),
          kind: oneOf(goal.kind, ['outcome', 'input'] as const) ?? 'input',
          target: num(goal.target, 1), unit: text(goal.unit), progress: num(goal.progress), deadline: text(goal.deadline),
          status: oneOf(goal.status, ['active', 'paused', 'replaced'] as const) ?? 'active', quarterlyNote: text(goal.quarterlyNote),
        }
      }),
    }
  })

  for (const [i, item] of list(root.pillars).entries()) {
    const p = obj(item)
    const id = text(p.id) || `pilier-${i + 1}`
    const index = num(p.index, i)
    if (index < 0 || index >= MAX_PILLARS || data.pillars.some((x) => x.id === id || x.index === index)) {
      errors.push(`Pilier « ${id} » ignoré : place déjà prise ou hors de 0 à 7.`)
      continue
    }
    const link = oneOf(p.linkedPillar, LINKS)
    if (p.linkedPillar !== undefined && !link) errors.push(`Pilier « ${id} » : linkedPillar « ${text(p.linkedPillar)} » inconnu, ignoré.`)
    data.pillars.push({ id, index, name: text(p.name), ...(link ? { linkedPillar: link } : {}), ...(p.isLuckOrCharacter === true ? { isLuckOrCharacter: true } : {}) })
  }

  for (const item of list(root.actions)) {
    const a = obj(item)
    const title = text(a.title)
    const pillarId = text(a.pillarId)
    const slot = num(a.slot, -1)
    const id = text(a.id) || `${pillarId}-${slot}`
    const type = oneOf(a.type, ['daily', 'weekly', 'one_off'] as const)
    const reject = (why: string) => errors.push(`Action « ${id} » ignorée : ${why}.`)
    if (!title) reject('sans titre')
    else if (!data.pillars.some((p) => p.id === pillarId)) reject('pilier inconnu')
    else if (slot < 0 || slot > 7) reject('case hors de 0 à 7')
    else if (!type) reject('type attendu daily, weekly ou one_off')
    else if (data.actions.some((x) => x.id === id || (x.pillarId === pillarId && x.slot === slot))) reject('identifiant ou case en double')
    else if (data.actions.length >= MAX_ACTIONS) reject('plus de 64 actions')
    else {
      const target = num(a.targetPerWeek)
      data.actions.push({
        id, pillarId, slot, title, robotCriteria: text(a.robotCriteria), type,
        ...(type === 'weekly' ? { targetPerWeek: Math.max(1, Math.round(target || 1)) } : {}),
        ...optional<Partial<HaradaAction>>(a, ['cueTime', 'cueLocation', 'stackAfter', 'envRemove', 'envAdd', 'minVersion', 'questId', 'doneAt', 'createdAt']),
        pinnedThisWeek: a.pinnedThisWeek === true,
        logs: Object.fromEntries(Object.entries(obj(a.logs)).filter(([d, v]) => /^\d{4}-\d{2}-\d{2}$/.test(d) && num(v) > 0)) as Record<string, number>,
      })
    }
  }

  data.journal = obj(root.journal) as Harada['journal']
  const reviews = obj(root.reviews)
  data.reviews = { weekly: list(reviews.weekly) as Harada['reviews']['weekly'], quarterly: list(reviews.quarterly) as Harada['reviews']['quarterly'] }
  return { data, errors }
}

export interface Merge { harada: Harada; added: number; updated: number; archived: number }

/**
 * Le fichier apporte les définitions ; ce qui est vécu dans l'app reste : coches, épingles, liens, progression,
 * notes, journal et revues. Rejouable sans effet.
 */
export function mergeHarada(current: Harada, file: Harada, today: string): Merge {
  const active = activeActions(current)
  const taken = new Set<string>()
  const ids = new Set(current.actions.map((a) => a.id))
  let added = 0
  let updated = 0
  const merged = file.actions.map((next) => {
    // Même action : même titre, au même identifiant ou à la même case. Un autre titre est une autre action.
    const old = active.find((a) => !taken.has(a.id) && a.title === next.title && (a.id === next.id || (a.pillarId === next.pillarId && a.slot === next.slot)))
    if (old) {
      taken.add(old.id)
      updated++
      const { logs, doneAt, createdAt, pinnedThisWeek, questId, ...definition } = next
      return { ...old, ...definition, id: old.id, ...(questId && !old.questId ? { questId } : {}), logs: { ...logs, ...old.logs } }
    }
    added++
    let id = next.id
    for (let n = 2; ids.has(id); n++) id = `${next.id}-${n}`
    ids.add(id)
    return { ...next, id, createdAt: next.createdAt ?? today }
  })
  const slots = new Set(merged.map((a) => `${a.pillarId}:${a.slot}`))
  let archived = 0
  const rest = current.actions.flatMap((a) => {
    if (taken.has(a.id)) return []
    if (a.archivedAt || !slots.has(`${a.pillarId}:${a.slot}`)) return [a]
    archived++
    return [{ ...a, archivedAt: today, pinnedThisWeek: false }]
  })

  const areas = file.areas.length
    ? file.areas.map((area) => ({
        ...area,
        goals: area.goals.map((g) => {
          const old = current.areas.flatMap((x) => x.goals).find((x) => x.id === g.id)
          return old ? { ...g, progress: old.progress || g.progress, quarterlyNote: old.quarterlyNote || g.quarterlyNote, status: old.status } : g
        }),
      }))
    : current.areas
  const pillars = [
    ...file.pillars.map((p) => ({ ...current.pillars.find((x) => x.id === p.id), ...p })),
    ...current.pillars.filter((x) => !file.pillars.some((p) => p.id === x.id || p.index === x.index)),
  ].sort((a, b) => a.index - b.index).slice(0, MAX_PILLARS)
  const byKey = <T,>(mine: T[], theirs: T[], key: (x: T) => string) => [...mine, ...theirs.filter((t) => !mine.some((m) => key(m) === key(t)))]
  const pick = (a: string, b: string) => a || b
  const m = file.mission
  const harada: Harada = {
    identities: file.identities.length ? file.identities : current.identities,
    visionLongTerm: pick(file.visionLongTerm, current.visionLongTerm),
    mission: {
      title: pick(m.title, current.mission.title),
      deadline: pick(m.deadline, current.mission.deadline),
      whys: {
        selfTangible: pick(m.whys.selfTangible, current.mission.whys.selfTangible),
        selfIntangible: pick(m.whys.selfIntangible, current.mission.whys.selfIntangible),
        othersTangible: pick(m.whys.othersTangible, current.mission.whys.othersTangible),
        othersIntangible: pick(m.whys.othersIntangible, current.mission.whys.othersIntangible),
      },
      strengths: m.strengths.length ? m.strengths : current.mission.strengths,
      traps: m.traps.length ? m.traps : current.mission.traps,
    },
    areas,
    pillars,
    actions: [...merged, ...rest],
    journal: { ...file.journal, ...current.journal },
    reviews: {
      weekly: byKey(current.reviews.weekly, file.reviews.weekly, (r) => r.week),
      quarterly: byKey(current.reviews.quarterly, file.reviews.quarterly, (r) => r.quarter),
    },
  }
  return { harada, added, updated, archived }
}

// ---------- Résumé pour le MCP : ni finances, ni journal, ni « pourquoi » ----------
export function haradaSummary(db: Db, today: string) {
  const h = db.harada
  const actions = activeActions(h).filter((a) => !isMoney(db, a))
  return {
    mission: h.mission.title,
    piliers: [...h.pillars]
      .filter((p) => p.linkedPillar !== 'finances')
      .sort((a, b) => a.index - b.index)
      .map((p) => ({ nom: p.name.replace(/\s*(,|&|et)\s*finances?\b|\bfinances?\s*(,|&|et)?\s*/gi, '').trim(), vivant14j: pillarAlive(db, p.id, today, actions) })),
    epinglees: actions
      .filter((a) => a.pinnedThisWeek)
      .map((a) => ({
        titre: a.title,
        type: a.type,
        semaine: weekCount(db, a, today),
        objectif: a.type === 'weekly' ? weekTarget(db, a) : a.type === 'daily' ? 7 : 1,
        faiteAujourdhui: doneOn(db, a, today),
      })),
  }
}

/** Section du briefing pour Claude. Même filtre que le résumé MCP : ni finances, ni journal, ni « pourquoi ». */
export function haradaBrief(db: Db, today: string): string[] {
  const s = haradaSummary(db, today)
  const clean = (name: string) => name.replace(/\s*(,|&|et)\s*finances?\b|\bfinances?\s*(,|&|et)?\s*/gi, '').trim()
  const areas = db.harada.areas.flatMap((area) => {
    const goals = area.goals.filter((g) => !MONEY_HINT.test(`${g.title} ${g.unit}`))
    return goals.length ? [`- ${clean(area.name)} : ${goals.map((g) => `${g.title} (${g.progress}/${g.target}${g.unit ? ` ${g.unit}` : ''})`).join(' ; ')}`] : []
  })
  if (!s.mission && !s.piliers.length && !areas.length) return []
  return [
    '## Mission et méthode Harada 2027',
    ...(s.mission ? [`- Mission : ${s.mission}`] : []),
    ...(s.piliers.length ? [`- Piliers (% vivant sur 14 jours) : ${s.piliers.map((p) => `${p.nom} ${p.vivant14j === null ? '—' : `${p.vivant14j} %`}`).join(' · ')}`] : []),
    ...s.epinglees.map((a) => `- Épinglée : ${a.titre} (${a.semaine}/${a.objectif} cette semaine${a.faiteAujourdhui ? ', faite aujourd’hui' : ''})`),
    ...(areas.length ? ['Objectifs par domaine (progression saisie à la main : 0 veut souvent dire « pas encore mise à jour ») :', ...areas] : []),
    '',
  ]
}

// ---------- Rituel du dimanche ----------
/** Lundi et mardi, on rattrape la semaine passée ; sinon on clôt la semaine en cours. */
export function ritualWeek(today: string) {
  const monday = mondayOfDay(today)
  const sunday = today <= addDays(monday, 1) ? addDays(monday, -1) : addDays(monday, 6)
  return { sunday, week: isoWeek(sunday), next: addDays(sunday, 1) }
}

/** Bandeau : du dimanche au mardi, tant que le rituel n'est pas terminé. */
export function ritualDue(db: Db, today: string): boolean {
  const { sunday, week } = ritualWeek(today)
  if (today < sunday || !activeActions(db.harada).length) return false
  return !db.harada.reviews.weekly.find((r) => r.week === week)?.doneAt
}

/** Termine la revue et coche l'habitude hebdomadaire du dimanche si elle existe. Rejouable sans effet. */
export function closeRitual(db: Db, today: string, summary: string): Db {
  const { sunday, week } = ritualWeek(today)
  const old = db.harada.reviews.weekly.find((r) => r.week === week)
  const review = { note: '', ...old, week, summary, doneAt: old?.doneAt ?? today }
  const day = today < sunday ? today : sunday
  const habit = db.quests.find((q) => q.freq === 'weekly' && q.status !== 'archived' && /dimanche/i.test(q.title))
  return {
    ...db,
    quests: habit && !isChecked(db, habit, day) ? db.quests.map((q) => (q === habit ? withValue(q, day, checkValue(q)) : q)) : db.quests,
    harada: { ...db.harada, reviews: { ...db.harada.reviews, weekly: [...db.harada.reviews.weekly.filter((r) => r.week !== week), review] } },
  }
}
