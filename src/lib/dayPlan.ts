// Plan du jour (3 à 5 quêtes) et état des rappels « [COS:date:id] ». Fonctions pures : rien n'est inventé,
// tout vient des quêtes, tâches, séances, routine d'acting et skincare déjà présentes.
import type { Db, Pillar, Quest } from '../types'
import { checkValue, isActive, isChecked, isHabit, withValue } from './habits'
import { PILLARS, dayMode } from './hunter'
import { checkAllSkin, skinLog, stepsFor, toggleSkin, type Moment } from './look'
import { logOf, suggestedFormat } from './actingRoutine'
import { logHardSets, logsOn, sessionForDate } from './calc'
import { PAY_FIRST_ID, payFirstDone, setPayFirst } from './finances'
import { ACTION_XP, check, doneOn, isMoney, linkedQuest, pillarOf, pinnedToday, suspendedRed } from './harada'

export interface PlanEntry {
  id: string
  kind: 'quest' | 'task' | 'training' | 'acting' | 'skin' | 'rest' | 'epargne' | 'harada'
  title: string
  /** « HH:MM » quand il est connu, sinon le moment de la journée. */
  when: string
  xp: number
  pillar: Pillar
  pillarLabel: string
  done: boolean
  /** Version minimale de l'action, en journée orange. */
  hint?: string
}

export const PLAN_MAX = 5
const PAY_FIRST_TITLE = 'Se payer en premier : virement épargne'
const PERIOD = { matin: 'Matin', aprem: 'Après-midi', soir: 'Soir' } as const
const MOMENTS: Record<string, Moment> = { 'skin-am': 'morning', 'skin-pm': 'evening' }
const isTime = (s?: string) => !!s && /^\d{2}:\d{2}$/.test(s)
/** Ordre d'affichage : un horaire précis, ou le milieu de son moment. */
const rank = (when: string) => (isTime(when) ? when : ({ Matin: '09:00', Midi: '12:30', 'Après-midi': '15:00', Journée: '16:00', Soir: '21:00' }[when] ?? '16:00'))

const entry = (e: Omit<PlanEntry, 'pillarLabel'>): PlanEntry => ({ ...e, pillarLabel: PILLARS.find((p) => p.id === e.pillar)?.label ?? e.pillar })

const dailyQuest = (q: Quest, day: string) =>
  q.status !== 'archived' && q.status !== 'paused' && (isHabit(q) ? q.freq === 'daily' && isActive(q, day) : q.active && q.recurrence === 'quotidienne')

/** La sélection ne dépend pas de ce qui est déjà coché : elle reste la même toute la journée. */
export function dayPlan(db: Db, today: string, { finances = true }: { finances?: boolean } = {}): PlanEntry[] {
  const red = dayMode(db, today) === 'rouge'
  const allowed = (p: Pillar) => finances || p !== 'finances'
  const session = sessionForDate(db, today)

  const quests = db.quests
    .filter((q) => dailyQuest(q, today) && allowed(q.pillar) && !(red && (q.pillar === 'corps' || q.pillar === 'acting')) && !(session && q.auto === 'sport'))
    .map((q) => ({ top: q.top3 === today, e: entry({ id: q.id, kind: 'quest', title: q.title, when: isTime(q.time) ? q.time! : 'Journée', xp: q.xpReward, pillar: q.pillar, done: isChecked(db, q, today) }) }))
  const tasks = db.tasks
    .filter((t) => allowed(t.pillar) && (t.top3 === today || (!!t.dueDate && t.dueDate <= today && (!t.done || t.doneAt?.slice(0, 10) === today))))
    .map((t) => ({ top: t.top3 === today, e: entry({ id: t.id, kind: 'task', title: t.title, when: isTime(t.dueTime) ? t.dueTime! : PERIOD[t.period], xp: t.xpReward, pillar: t.pillar, done: t.done }) }))

  const fixed: PlanEntry[] = []
  if (red) {
    fixed.push(entry({ id: 'rest-body', kind: 'rest', title: 'Repos ou marche légère', when: 'Journée', xp: 0, pillar: 'corps', done: false }))
    fixed.push(entry({ id: 'rest-voice', kind: 'rest', title: 'Repos vocal', when: 'Journée', xp: 0, pillar: 'acting', done: false }))
  } else {
    if (session) fixed.push(entry({ id: 'training', kind: 'training', title: `Séance ${session.name}`, when: 'Journée', xp: 50 + 2 * logsOn(db, today).reduce((n, l) => n + logHardSets(l), 0), pillar: 'corps', done: logsOn(db, today).length > 0 }))
    // La quête d'acting du jour a sa place réservée (celle d'une action épinglée d'abord) : les tâches ne l'évincent pas.
    const pinned = new Set(pinnedToday(db, today).map((a) => a.questId))
    const acting = quests.filter((q) => q.e.pillar === 'acting')
    const reserved = acting.find((q) => pinned.has(q.e.id)) ?? acting[0]
    if (reserved) {
      if (!reserved.top) fixed.push(reserved.e)
    } else {
      const format = logOf(db, today)?.format ?? suggestedFormat(db, today)
      fixed.push(entry({ id: 'acting', kind: 'acting', title: 'Routine voix & corps', when: format === 'c' ? '18:45' : format === 'd' ? 'Midi' : 'Journée', xp: 20, pillar: 'acting', done: !!logOf(db, today)?.validated }))
    }
  }

  const top = [...quests, ...tasks].filter((x) => x.top).map((x) => x.e)
  const others = [...tasks, ...quests].filter((x) => !x.top && !fixed.includes(x.e)).map((x) => x.e)
  // Le 1er du mois, « se payer en premier » ne peut pas être évincé par la limite.
  const pay = allowed('finances') && today.endsWith('-01') && db.finances.payFirst?.amount
    ? [entry({ id: PAY_FIRST_ID, kind: 'epargne', title: PAY_FIRST_TITLE, when: 'Matin', xp: 10, pillar: 'finances', done: payFirstDone(db.finances, today) })]
    : []
  // En rouge le repos passe devant ; sinon le Top 3 choisi passe devant.
  const picked = [...pay, ...(red ? [...fixed, ...top] : [...top, ...fixed]), ...others].slice(0, PLAN_MAX)
  // Sous 3 entrées, la skincare complète le plan.
  for (const id of ['skin-am', 'skin-pm']) {
    if (picked.length >= 3 || !stepsFor(db, MOMENTS[id], today).length) continue
    picked.push(entry({ id, kind: 'skin', title: skinTitle(id), when: id === 'skin-am' ? 'Matin' : 'Soir', xp: 3, pillar: 'vie', done: !!reminderState(db, today, id) }))
  }
  // Les actions Harada ne prennent que les places restantes : aucune quête, tâche ou skincare n'est évincée.
  const shown = new Set(picked.filter((e) => e.kind === 'quest').map((e) => e.id))
  for (const a of pinnedToday(db, today)) {
    if (picked.length >= PLAN_MAX) break
    const q = linkedQuest(db, a)
    const pillar = pillarOf(db, a)?.linkedPillar ?? q?.pillar ?? 'vie'
    if ((q && shown.has(q.id)) || !allowed(pillar) || (!finances && isMoney(db, a))) continue
    picked.push(entry({ id: a.id, kind: 'harada', title: a.title, when: isTime(a.cueTime) ? a.cueTime! : 'Journée', xp: q?.xpReward ?? ACTION_XP, pillar, done: doneOn(db, a, today) }))
  }
  if (dayMode(db, today) === 'orange') {
    for (const e of picked) {
      const action = db.harada.actions.find((a) => !a.archivedAt && (e.kind === 'harada' ? a.id === e.id : e.kind === 'quest' && a.questId === e.id))
      if (action?.minVersion) e.hint = action.minVersion
    }
  }
  return picked.sort((a, b) => rank(a.when).localeCompare(rank(b.when)))
}

/** Épingles du jour que le plan n'a pas pu afficher : la carte les montre à part. */
export function hiddenPins(db: Db, today: string, plan = dayPlan(db, today)) {
  const ids = new Set(plan.map((e) => e.id))
  return pinnedToday(db, today).filter((a) => !ids.has(a.id) && !(a.questId && ids.has(a.questId)))
}

// ---------- Rappels « [COS:date:id] » ----------
const skinTitle = (id: string) => (id === 'skin-am' ? 'Skincare du matin' : 'Skincare du soir')

/** Préfixe des actions Harada sans quête liée : évite toute collision avec l'identifiant d'une quête. */
const PIN = 'harada:'
export interface ReminderItem {
  id: string
  title: string
  time: string
  done: boolean
  /** Épingle à heure fixe : le rappel peut être créé la veille. */
  early?: boolean
}

/**
 * Ce qui est envoyé sur l'iPhone : les quêtes du plan, la skincare et les actions épinglées (même quand le plan
 * n'a plus de place). Les tâches ont déjà leur propre rappel.
 */
export function reminderItems(db: Db, today: string): ReminderItem[] {
  const plan = dayPlan(db, today)
  const quests: ReminderItem[] = plan.filter((e) => e.kind === 'quest').map((e) => ({ id: e.id, title: e.title, time: isTime(e.when) ? e.when : '', done: e.done }))
  const skin = ['skin-am', 'skin-pm'].filter((id) => stepsFor(db, MOMENTS[id], today).length).map((id) => ({ id, title: skinTitle(id), time: '', done: !!reminderState(db, today, id) }))
  const pay = plan.filter((e) => e.kind === 'epargne').map((e) => ({ id: e.id, title: e.title, time: '', done: e.done }))

  const pins: ReminderItem[] = []
  const merged = new Set<string>()
  for (const a of pinnedToday(db, today)) {
    const time = isTime(a.cueTime) ? a.cueTime! : ''
    const q = a.type === 'daily' ? linkedQuest(db, a) : undefined
    if (!q) {
      pins.push({ id: PIN + a.id, title: a.title, time, done: !!reminderState(db, today, PIN + a.id), early: !!time })
      continue
    }
    // Action liée : un seul rappel, celui de la quête, au nom et à l'heure du geste épinglé.
    if (merged.has(q.id)) continue
    merged.add(q.id)
    let item = quests.find((i) => i.id === q.id)
    if (!item) {
      if (!dailyQuest(q, today)) continue
      item = { id: q.id, title: q.title, time: isTime(q.time) ? q.time! : '', done: isChecked(db, q, today) }
      quests.push(item)
    }
    item.title = `${item.title} : ${a.title}`
    item.time ||= time
    item.early = !!item.time
  }
  return [...pay, ...quests, ...skin, ...pins]
}

const pinOf = (db: Db, id: string) => (id.startsWith(PIN) ? db.harada?.actions.find((a) => !a.archivedAt && a.id === id.slice(PIN.length)) : undefined)

/** Jour rouge : ce rappel n'a plus lieu d'être (même règle que le plan : corps, acting, piliers Harada suspendus). */
export function reminderSuspended(db: Db, date: string, id: string): boolean {
  if (dayMode(db, date) !== 'rouge') return false
  if (id.startsWith(PIN)) {
    const a = pinOf(db, id)
    return !!a && suspendedRed(db, a)
  }
  const q = db.quests.find((x) => x.id === id)
  return !!q && (q.pillar === 'corps' || q.pillar === 'acting')
}

/** Coché ou non ; null = identifiant inconnu (quête supprimée). */
export function reminderState(db: Db, date: string, id: string): boolean | null {
  if (id === PAY_FIRST_ID) return db.finances.payFirst?.amount ? payFirstDone(db.finances, date) : null
  if (id.startsWith(PIN)) {
    const a = pinOf(db, id)
    if (!a) return null
    return a.type === 'one_off' ? !!a.doneAt : doneOn(db, a, date)
  }
  if (MOMENTS[id]) return !!(MOMENTS[id] === 'morning' ? skinLog(db, date).morningComplete : skinLog(db, date).eveningComplete)
  const q = db.quests.find((x) => x.id === id)
  return q ? isChecked(db, q, date) : null
}

/** Applique un cochage venu de l'iPhone. Rejouable sans effet : l'XP est recalculée, jamais ajoutée deux fois. */
export function applyReminderCheck(db: Db, date: string, id: string, done: boolean): Db {
  const state = reminderState(db, date, id)
  if (state === null || state === done) return db
  if (id === PAY_FIRST_ID) return setPayFirst(db, date, done)
  if (id.startsWith(PIN)) return check(db, id.slice(PIN.length), date, done)
  const moment = MOMENTS[id]
  if (moment) {
    if (done) return checkAllSkin(db, date, moment)
    const ids = moment === 'morning' ? skinLog(db, date).morningDoneIds : skinLog(db, date).eveningDoneIds
    return ids.reduce((acc, stepId) => toggleSkin(acc, date, moment, stepId), db)
  }
  const change = (q: Quest): Quest => {
    if (isHabit(q)) return withValue(q, date, done ? checkValue(q) : 0)
    const others = q.completedDates.filter((d) => d !== date)
    return { ...q, completedDates: done ? [...others, date] : others }
  }
  return { ...db, quests: db.quests.map((q) => (q.id === id ? change(q) : q)) }
}
