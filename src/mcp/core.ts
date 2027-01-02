// Ce que le serveur MCP peut lire et modifier. Lecture : liste blanche de champs (jamais de jetons ni de finances,
// et ni journal ni « pourquoi » de la méthode Harada).
// Regroupé par rolldown dans mcp-dist/core.mjs ; réutilise les mêmes calculs que l'application.
import type { Db, MainDiet, MealKey, Pillar, Task } from '../types'
import { normalizeDb } from '../lib/api'
import { addDays, diffDays, range, todayStr } from '../lib/dates'
import { bestE1rm, dailyOf, nutritionOf, targetRir, uid, weekOf } from '../lib/calc'
import { buildBriefing } from '../lib/briefing'
import { MUSCLES, MUSCLE_LABEL } from '../lib/muscles'
import { TESTS, globalRank, muscleRanks, testStatus } from '../lib/RankEngine'
import { potentialState, weight7d } from '../lib/potential'
import { dayMode, dayReadiness, streak, xpEvents } from '../lib/hunter'
import { dayPlan } from '../lib/dayPlan'
import { haradaSummary } from '../lib/harada'
import { wardrobeSummary } from '../lib/wardrobe'
import { adherence, gateOf, planOf, proteinHold, safetyOf, setMainMeal } from '../lib/transition'
import { currentQuarter, quarterBadge } from '../lib/schedule'
import { isActive, isChecked, isHabit, upcomingStart } from '../lib/habits'
import {
  WEEK_TARGET, alexandrinStatus, classeLibreReminder, coachAlerts, freshness, internalWeek, meanEffort, measuresSorted, mechanicalSignal, nextDeadline,
  orlAlert, passageDate, pendingPassage, validatedDays, weekLabel, nextSchoolDeadline, textTitle, videoGrid,
} from '../lib/actingRoutine'
import { adherence7, applyLookImport, maintenanceItems, parseLookImport, profileOf } from '../lib/look'

export const today = () => todayStr()
/** Pour la lecture : mêmes valeurs par défaut que l'application. L'écriture, elle, part de la base migrée brute. */
export const prepare = (migrated: unknown) => normalizeDb(migrated as Db)

// ---------- Filet de sécurité sur les textes libres ----------
const MONEY = /€|(^|[^\p{L}])(euros?|budget|épargne|iban|livret (?:a|jeune|d[’']épargne)|salaire|loyer|virement|découvert (?:bancaire|autorisé)|investissements? (?:financiers?|locatifs?|bancaires?)|crypto|pea|compte bancaire)(?![\p{L}])/iu
const HIDDEN = '[masqué : information financière]'
export function redact<T>(value: T): T {
  if (typeof value === 'string') return (value.includes('\n') ? value.split('\n').map((l) => (MONEY.test(l) ? HIDDEN : l)).join('\n') : MONEY.test(value) ? HIDDEN : value) as T
  if (Array.isArray(value)) return value.map(redact) as T
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [redact(k), redact(v)])) as T
  return value
}

const last = (now: string, days: number) => range(addDays(now, -(days - 1)), now)
const n = (v: number | null | undefined, d = 1) => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d)
const avg = (v: (number | null)[]) => {
  const k = v.filter((x): x is number => x !== null)
  return k.length ? n(k.reduce((a, b) => a + b, 0) / k.length) : null
}
const open = <T extends { pillar: Pillar }>(list: T[]) => list.filter((x) => x.pillar !== 'finances')

/** Totaux construits champ par champ : aucun nom, libellé ou numéro. Pas de `redact`, qui masquerait la note fixe. */

export const briefing = (db: Db, now: string) => redact(buildBriefing(db, now, { finances: false }))

function vege(db: Db, now: string) {
  const a = adherence(db, now)
  const p = planOf(db.vegeTransition, now)
  return {
    phase: p.phase, palier: p.palier, semaine: p.week, cibleSur14: p.target,
    vegetarien: { repas: a.vege, sur: a.total, pct: a.vegePct }, vegan: { repas: a.vegan, sur: a.total, pct: a.veganPct },
  }
}

export function status(db: Db, now: string) {
  const w = weight7d(db, now)
  const ready = dayReadiness(db, now)
  const pot = potentialState(db, now)
  const muscles = muscleRanks(db, now)
  return redact({
    date: now,
    phase: db.settings.phase,
    bloc: { semaine: weekOf(now, db.settings.blockStart), sur: db.settings.blockWeeks, rirCible: targetRir(weekOf(now, db.settings.blockStart)).label },
    cycle: quarterBadge(currentQuarter(now)),
    poidsMoyen7j: w ? { kg: n(w.kg, 2), pesees: w.n } : null,
    modeJournee: dayMode(db, now),
    readiness: { pct: ready.score, origine: ready.from },
    santeRecente: last(now, 7).map((d) => {
      const day = dailyOf(db, d)
      const c = db.checkins[d]
      return { date: d, sommeilH: day.sleep ?? null, pas: day.steps ?? null, poidsKg: day.weight ?? null, poulsRepos: c?.restingHr ?? null, hrvMs: c?.hrv ?? null, hrvType: c?.hrv === undefined ? null : c.hrvMetric ?? 'non précisé' }
    }),
    rangs: {
      global: globalRank(db, now).rank ?? null,
      tests: TESTS.flatMap((t) => { const s = testStatus(db, t, now); return s.rank ? [{ test: t.label, rang: s.rank }] : [] }),
      muscles: Object.fromEntries(MUSCLES.map((m) => [MUSCLE_LABEL[m], muscles[m].rank ?? null])),
    },
    transitionVege: vege(db, now),
    potentielNaturel: { plagePct: pot.range, pointCentralPct: n(pot.central, 0), masseMaigreKg: n(pot.lean), provisoire: !pot.snapshot },
  })
}

export function nutrition(db: Db, now: string, days: number) {
  const t = db.settings.targets
  const jours = last(now, days).map((date) => {
    const x = nutritionOf(db, date)
    const v = (k: 'kcal' | 'protein' | 'carbs' | 'fat') => (x.known[k] ? n(x.totals[k]) : null)
    return { date, kcal: v('kcal'), proteines: v('protein'), glucides: v('carbs'), lipides: v('fat'), source: x.source }
  }).filter((j) => [j.kcal, j.proteines, j.glucides, j.lipides].some((v) => v !== null))
  const hold = proteinHold(db, now)
  const gate = gateOf(db, now)
  const safety = safetyOf(db, now)
  return redact({
    ...(jours.length ? {} : { information: `Aucun repas saisi sur ${days} jours.` }),
    cibles: { kcal: t.kcal, proteines: t.protein, glucides: t.carbs, lipides: t.fat },
    jours,
    moyennes: { joursSaisis: jours.length, kcal: avg(jours.map((j) => j.kcal)), proteines: avg(jours.map((j) => j.proteines)), glucides: avg(jours.map((j) => j.glucides)), lipides: avg(jours.map((j) => j.lipides)) },
    adhesion28j: vege(db, now),
    verrouProteines: { seuilG: hold.gate, moyenne7j: n(hold.avg), joursConnus: hold.days, tenu: hold.avg === null ? null : hold.avg >= hold.gate, palierValidable: gate ? gate.pass : null },
    securite: {
      alerteB12: safety.b12Alert, b12Depuis: db.vegeTransition.nutritionSafety.b12,
      bilanSanguin: { dernier: db.vegeTransition.nutritionSafety.bloodTestDate, alerte: safety.bloodAlert, referenceAvant: safety.bloodBefore },
      legumineusesGParJour: safety.legumesTarget,
    },
  })
}

export function training(db: Db, now: string, days: number) {
  const from = addDays(now, -(days - 1))
  const logs = db.logs.filter((l) => l.date >= from && l.date <= now && l.exercises.some((e) => e.sets.length)).sort((a, b) => a.date.localeCompare(b.date))
  const history = new Map<string, { date: string; e1rm: number }[]>()
  for (const l of logs) for (const e of l.exercises) if (bestE1rm(e) > 0) history.set(e.name, [...(history.get(e.name) ?? []), { date: l.date, e1rm: bestE1rm(e) }])
  return redact({
    ...(logs.length ? {} : { information: `Aucune séance d’entraînement saisie sur ${days} jours.` }),
    periode: { du: from, au: now },
    seances: logs.map((l) => ({
      date: l.date, seance: l.sessionName,
      exercices: l.exercises.filter((e) => e.sets.length).map((e) => ({ nom: e.name, series: e.sets.map((s) => ({ kg: s.load, reps: s.reps, rir: s.rir, ...(s.pain ? { douleur: true } : {}) })), e1rmKg: n(bestE1rm(e)) })),
    })),
    progressions: [...history.entries()].filter(([, h]) => h.length > 1)
      .map(([nom, h]) => ({ nom, de: n(h[0].e1rm), a: n(h[h.length - 1].e1rm), gainKg: n(h[h.length - 1].e1rm - h[0].e1rm) }))
      .sort((a, b) => b.gainKg! - a.gainKg!).slice(0, 8),
  })
}

export function actingReport(db: Db, now: string, days: number) {
  const from = addDays(now, -(days - 1))
  const logs = Object.values(db.actingRoutine.logs).filter((l) => l.date >= from && l.date <= now).sort((a, b) => a.date.localeCompare(b.date))
  const school = nextSchoolDeadline(db, now)
  const grid = videoGrid(db, now)
  return redact({
    ...(logs.length ? {} : { information: `Aucune séance d’acting saisie sur ${days} jours.` }),
    echeanceEcole: school && {
      titre: school.title, debut: school.start, fin: school.end, joursAvant: Math.max(0, diffDays(now, school.start)),
      format: school.format ?? null, duree: school.duration ?? null, contraintes: school.constraints ?? null,
      attendusOfficiels: school.criteria?.length ? school.criteria : 'non renseignés', grilleVideo: { note: grid.note, criteres: grid.criteria.map((c) => c.label) },
      repertoire: school.repertoire ?? [],
      suivi: { binome: school.partnerName || null, piece: school.chosenPiece || null, resonance: school.resonanceIdea || null, sonPret: school.id === 'resonances' ? !!school.soundCueReady : null, chorale: school.choraleNotes || null, repliquePour: school.replicaPartner || null },
    },
    cartesBlanches: (db.actingLab.cartesBlanches ?? []).map((c) => ({ titre: c.title, date: c.date || null, statut: c.status })),
    culture: db.actingLab.cultureBacklog ?? null,
    textesActifs: db.actingRoutine.activeTexts.filter((t) => t.active).map((t) => textTitle(t.title)),
    semaineInterne: { numero: internalWeek(db, now), libelle: weekLabel(db, now), debut: db.actingRoutine.trainingStartDate, alexandrins: alexandrinStatus(db, now) },
    echeances: db.actingRoutine.deadlines.map((d) => ({ titre: d.title, debut: d.start, fin: d.end, passage: passageDate(db, d.id), joursAvant: diffDays(now, passageDate(db, d.id) ?? d.start), format: d.format ?? null, duree: d.duration ?? null, contraintes: d.constraints ?? null })),
    prochaineEcheance: nextDeadline(db, now),
    classeLibre: { rappel: classeLibreReminder(db, now), passageARenseigner: !!pendingPassage(db, now) },
    modeFraicheurJ5: freshness(db, now),
    regularite7j: { joursValides: validatedDays(db, now), cible: WEEK_TARGET },
    effortVocalMoyen7j: n(meanEffort(db, last(now, 7))),
    seances: logs.map((l) => ({ date: l.date, format: l.format, valide: !!l.validated, effort: l.effortScore ?? null, plaisir: l.pleasureScore ?? null, variationP4: l.variationP4 || null, alexandrins: !!l.alexandrins })),
    signalMecanique: mechanicalSignal(db),
    mesures: measuresSorted(db).map((m) => ({ date: m.date, tmpMeilleurSec: m.tmpBestSec ?? null, essais: m.tmpSecTrials.filter((v) => v > 0), sSec: m.sSec ?? null, zSec: m.zSec ?? null, ratioSZ: m.szRatio ?? null, note: m.notes ?? null })),
    alertes: [orlAlert(db, now), ...coachAlerts(db, now)].filter(Boolean),
  })
}

export function look(db: Db, now: string, days: number) {
  const logs = last(now, days).map((d) => db.lookAndSkincare.logs[d])
  const p = profileOf(db)
  const step = (s: { step: string; note: string; active: boolean; days?: number[] }) => ({ etape: s.step, note: s.note, active: s.active, ...(s.days ? { days: s.days } : {}) })
  return redact({
    priorite1: p.priorityOne || null,
    gardeRobe: wardrobeForMcp(db, now),
    matin: db.lookAndSkincare.morningRoutine.map(step),
    soir: db.lookAndSkincare.eveningRoutine.map(step),
    conventionDays: '0 = dimanche … 6 = samedi',
    adherence7j: adherence7(db, now),
    periode: { jours: days, matinsComplets: logs.filter((l) => l?.morningComplete).length, soirsComplets: logs.filter((l) => l?.eveningComplete).length, spf: logs.filter((l) => l?.spfApplied).length },
    entretiensDus: maintenanceItems(db, now).filter((i) => i.due).map((i) => ({ quoi: i.label, dernier: i.last ?? null })),
    plan: { maintenant: p.planNow.map((i) => ({ action: i.text, fait: i.done })), jours30a90: p.plan30to90.map((i) => ({ action: i.text, fait: i.done })) },
  })
}

/** Liste blanche : noms des pièces et règles ; ni notes, ni wishlist, ni budget. */
function wardrobeForMcp(db: Db, now: string) {
  const s = wardrobeSummary(db, now)
  if (!s) return null
  return {
    contextes: s.contextes,
    meteo: s.meteo,
    propositions: s.propositions,
    alertes: s.alertes,
    regles: [`Pluie au-delà de ${db.wardrobe.settings.seuilPluiePct} % : chaussures et couche extérieure adaptées`, 'Répétition : 10 jours ouvrés au bureau, 21 jours en cours, 30 jours à l’image', 'Pièces à retoucher, à entretenir, à vendre ou non aimées exclues', 'Silhouette : sport pur à la salle seulement, pas de street sous un manteau long, un seul accent'],
  }
}

export function quests(db: Db, now: string, days: number) {
  const events = xpEvents(db, now)
  const habits = open(db.quests).filter((q) => q.status !== 'archived' && !upcomingStart(q, now) && (isHabit(q) ? isActive(q, now) : q.active))
  return redact({
    date: now,
    serieJours: streak(events, now, db.dayModes),
    modeJournee: dayMode(db, now),
    planDuJour: dayPlan(db, now, { finances: false }),
    harada: haradaSummary(db, now),
    quetes: habits.map((q) => ({ titre: q.title, pilier: q.pillar, rythme: q.freq ?? 'daily', faiteAujourdhui: isChecked(db, q, now), enPause: q.status === 'paused' })),
    taches: open(db.tasks).filter((t) => (t.done ? t.doneAt?.slice(0, 10) === now : !t.dueDate || t.dueDate <= now)).map((t) => ({ titre: t.title, moment: t.period, echeance: t.dueDate ?? null, faite: t.done })),
    historique: last(now, days).map((d) => ({
      date: d,
      quetesFaites: open(db.quests).filter((q) => isChecked(db, q, d)).map((q) => q.title),
      tachesFaites: open(db.tasks).filter((t) => t.done && t.doneAt?.slice(0, 10) === d).map((t) => t.title),
    })),
  })
}

// ---------- Harada (vérifications) ----------
export * from '../lib/harada'
export { bumpDay } from '../lib/habits'
export { dayPlan, hiddenPins, reminderItems as planReminders } from '../lib/dayPlan'
export { totalXp, streak, xpEvents } from '../lib/hunter'

// ---------- Garde-robe (vérifications) ----------
export { applyStyle, parseStyle, styleOf } from '../lib/wardrobeStyle'
export { feedbackFix, mergeInventory, rejectOutfit, parseInventory, propose, sortedWishlist, summarizeWeather, toYaml, workdaysBetween } from '../lib/wardrobe'

// ---------- Rappels « [COS:…] » (utilisé par le pont, jamais exposé par MCP) ----------
export { applyReminderCheck, reminderItems, reminderState, reminderSuspended } from '../lib/dayPlan'
export { closeRitual, ritualDue, ritualWeek } from '../lib/harada'
export { announcements, openChest, questState, skills, snapshot } from '../lib/systeme'

// ---------- Écriture (base migrée complète en entrée, jamais la version filtrée) ----------
export interface Write { db: Db; result: Record<string, unknown> }
const realDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(`${s}T12:00:00Z`).toISOString().slice(0, 10) === s

export function setTargets(db: Db, patch: { kcal?: number; protein?: number; carbs?: number; fat?: number }): Write {
  const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))
  if (!Object.keys(clean).length) throw new Error('Aucune cible fournie.')
  const targets = { ...db.settings.targets, ...clean }
  const fromMacros = 4 * targets.protein + 4 * targets.carbs + 9 * targets.fat
  return {
    db: { ...db, settings: { ...db.settings, targets } },
    result: {
      avant: { kcal: db.settings.targets.kcal, proteines: db.settings.targets.protein, glucides: db.settings.targets.carbs, lipides: db.settings.targets.fat },
      apres: { kcal: targets.kcal, proteines: targets.protein, glucides: targets.carbs, lipides: targets.fat },
      ...(Math.abs(fromMacros - targets.kcal) > targets.kcal * 0.1 ? { attention: `Les macros totalisent environ ${fromMacros} kcal pour une cible de ${targets.kcal}.` } : {}),
    },
  }
}

export function logMainMeal(db: Db, now: string, { date, slot, type }: { date: string; slot: MealKey; type: MainDiet }): Write {
  if (!realDate(date)) throw new Error('Date invalide (format AAAA-MM-JJ).')
  if (date > now || diffDays(date, now) > 365) throw new Error('La date doit être passée ou aujourd’hui, à moins d’un an.')
  const before = db.vegeTransition.mainMeals[date]?.[slot] ?? null
  return { db: setMainMeal(db, date, slot, type), result: { date, repas: slot, type, remplace: before } }
}

export function updateLookPlan(db: Db, now: string, plan: Record<string, unknown>): Write {
  const src = (plan.lookAndSkincare ?? plan) as Record<string, unknown>
  const evening = src.eveningRoutine
  if (Array.isArray(evening) && evening.some((s) => !s || typeof s !== 'object' || !Array.isArray((s as { days?: unknown }).days))) {
    throw new Error('Chaque étape du soir doit préciser « days » (0 = dimanche … 6 = samedi), pour ne pas appliquer un actif tous les soirs par erreur.')
  }
  const parsed = parseLookImport(JSON.stringify(plan))
  if (!parsed.ok) throw new Error(parsed.error)
  return { db: applyLookImport(db, parsed.data, now), result: { misAJour: parsed.summary, remarques: parsed.warnings } }
}

export function addQuest(db: Db, now: string, input: { title: string; dueDate?: string; period?: Task['period']; pillar?: Exclude<Pillar, 'finances'>; xp?: number }): Write {
  const title = input.title.trim()
  if (!title) throw new Error('Titre vide.')
  if (input.dueDate && (!realDate(input.dueDate) || input.dueDate < now)) throw new Error('Échéance invalide ou passée.')
  const task: Task = {
    id: uid(), title, period: input.period ?? 'matin', pillar: input.pillar ?? 'vie', xpReward: input.xp ?? 10, done: false, updatedAt: new Date().toISOString(),
    ...(input.dueDate ? { dueDate: input.dueDate } : {}),
  }
  return { db: { ...db, tasks: [...db.tasks, task] }, result: { ajoutee: { titre: title, echeance: task.dueDate ?? null, moment: task.period, pilier: task.pillar, xp: task.xpReward } } }
}
