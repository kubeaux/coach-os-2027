// « Copier mon Briefing complet pour Claude » : tout l'état en un Markdown. Appelé par SystemPanels.
import { accountValue, cashFlow, isRisky } from './finances'
import { dayScore, isActive, isChecked, progress, streak as habitStreak, upcomingStart } from './habits'
import { countdown, classeLibreFunds, currentRound, nextAction, roundDate } from './classeLibre'
import { currentQuarter, quarterBadge } from './schedule'
import type { Db } from '../types'
import { addDays, fmtFull, range } from './dates'
import { acwr, dailyOf, fiberOf, fmt, goalValue, periodMacros } from './calc'
import { MUSCLES, MUSCLE_LABEL } from './muscles'
import { TESTS, bodyweightAt, globalRank, muscleRanks, testStatus } from './RankEngine'
import { GIRTHS, bfError, currentGirths, girthTarget, potentialState, waistAndRatio, weight7d } from './potential'
import { ATTRIBUTES, attributeScores, dayReadiness, jarvis, levelFromXp, streak, totalXp, xpEvents, dayMode } from './hunter'
import { dayPlan } from './dayPlan'
import { wardrobeSummary } from './wardrobe'
import { proteinSplit, supplementsOf, vegeLogOf, vegeTargets, weekPlants } from './vege'
import { B12_ALERT, ESTABLISHED_WEEKS, PHASE_LABEL, adherence, gateOf, planOf, proteinHold, safetyOf, vegeWeeks } from './transition'
import { FORMATS, WEEK_TARGET, coachAlerts, dominantFormat, doneThisWeek, freshness, lastWith, meanEffort, mechanicalSignal, nextDeadline, orlAlert, pendingPassage, validatedDays, alexandrinStatus, classeLibreReminder, weekLabel } from './actingRoutine'
import { adherence7, maintenanceItems, profileOf } from './look'
import { buildCheckin } from './checkin'
import { haradaBrief } from './harada'

/** `finances: false` (serveur MCP, fichier partagé) : ni section Finances, ni rien du pilier finances. */
export function buildBriefing(db: Db, today: string, { finances = true }: { finances?: boolean } = {}): string {
  const shown = <T extends { pillar?: string }>(list: T[]) => (finances ? list : list.filter((x) => x.pillar !== 'finances'))
  const L: string[] = [`# Briefing complet CoachOS — ${fmtFull(today)}`, '']
  const week = range(addDays(today, -6), today)
  const soon = addDays(today, 60)

  L.push('## Plan du jour', `- Mode de la journée : ${dayMode(db, today)}${db.dayModes?.[today]?.motif ? ` (${db.dayModes[today].motif})` : ''}`)
  L.push(...dayPlan(db, today, { finances }).map((i) => `- ${i.when} · ${i.title} · ${i.xp} XP · ${i.pillarLabel}${i.done ? ' (fait)' : ''}`))
  const look = wardrobeSummary(db, today)
  if (look) L.push(`- ${look.ligne} (météo ${look.meteo})`, ...look.alertes.filter((a) => /pluie|sac/i.test(a) && !/inconnue/.test(a)).map((a) => `- ${a}`))
  L.push('')

  const events = xpEvents(db, today)
  const { level } = levelFromXp(totalXp(events))
  const attrs = attributeScores(events)
  L.push('## Niveau, XP et rangs')
  L.push(`- Niveau ${level} · ${totalXp(events)} XP · série de ${streak(events, today, db.dayModes)} jour(s) · rang global ${globalRank(db, today).rank ?? 'non évalué'}`)
  L.push(`- Attributs (XP) : ${ATTRIBUTES.filter((a) => finances || a.id !== 'ric').map((a) => `${a.code} ${attrs[a.id].xp}`).join(', ')}`)
  for (const t of TESTS) {
    const s = testStatus(db, t, today)
    if (s.rank) L.push(`- ${t.label} : rang ${s.rank} (${fmtFull(s.current!.date)})${s.next ? `, pour ${s.next.rank} : ${s.next.text}` : ''}`)
  }
  const ranks = muscleRanks(db, today)
  L.push(`- Muscles : ${MUSCLES.map((m) => `${MUSCLE_LABEL[m]} ${ranks[m].rank ?? '—'}${ranks[m].basis === 'volume' ? ' (volume)' : ''}`).join(' · ')}`, '')

  L.push('## Potentiel naturel (estimation statistique)')
  const f = db.frameMeasurements
  const bp = db.bodyPotential
  const pot = potentialState(db, today)
  L.push(`- Plage : ${pot.range ? `entre ${pot.range[0]} et ${pot.range[1]} %` : 'non calculable'} du chemin · point central vers ${fmt(bp.targetWeightKg, 0)} kg à ${fmt(bp.targetBodyFatPct, 0)} % : ${pot.central === null ? '—' : `${fmt(pot.central, 0)} %`} (${pot.snapshot ? `relevé du ${fmtFull(pot.snapshot.date)}` : 'provisoire, aucun relevé validé'})`)
  L.push(`- Masse maigre ${fmt(pot.lean, 1)} kg (départ ${fmt(pot.startLean, 1)}, cible ${fmt(pot.targetLean, 1)}) · ${fmt(pot.used.weight, 1)} kg à ${fmt(pot.used.bf, 1)} % (${pot.used.method}, ±${bfError(pot.used.method)} pts) · FFMI ajusté ${fmt(pot.ffmi, 1)}`)
  L.push(`- Plafonds (masse maigre) : probable ${fmt(pot.probableLean, 1)} kg (FFMI 22), optimiste ${fmt(pot.optimisticLean, 1)} kg (FFMI 24)${pot.buttLean ? `, élite ${fmt(pot.buttLean, 1)} kg (Casey Butt, non validé par les pairs)` : ''}`)
  L.push('- Jalon fin 2027 : 80 kg à 14–15 % · jalon 2–3 ans : 80 kg à 12 %')
  const body = waistAndRatio(db)
  L.push(`- Tour de taille : ${body.waist ? `${fmt(body.waist.cm, 1)} cm` : 'non mesuré'} · ratio épaules/taille : ${body.ratio ? fmt(body.ratio.value, 2) : 'non mesuré'}`)
  const missing = [!f.wristCm && 'poignet', !f.ankleCm && 'cheville', (weight7d(db, today)?.n ?? 0) < 7 && `7 pesées à jeun sur 7 jours (${weight7d(db, today)?.n ?? 0}/7)`, bp.baselineIsProvisional && 'poids de départ à confirmer'].filter(Boolean)
  if (missing.length) L.push(`- À compléter : ${missing.join(', ')}`)
  if (f.wristCm && f.ankleCm) {
    const now = currentGirths(db)
    const gaps = GIRTHS.filter((g) => now[g.id]).map((g) => `${g.label} ${fmt(now[g.id]!.cm, 1)}/${fmt(girthTarget(g, pot.heightCm, f.wristCm!, f.ankleCm!), 1)} cm`)
    if (gaps.length) L.push(`- Mensurations / cibles : ${gaps.join(', ')}`)
  }
  L.push('')

  const ready = dayReadiness(db, today)
  const load = acwr(db, today)
  L.push('## Readiness & Apple Santé (7 derniers jours)')
  L.push(`- Readiness : ${ready.score === null ? 'non renseignée' : `${ready.score} % (${ready.from})`} · Jarvis : ${jarvis(db, today)}`)
  L.push(`- ACWR : ${load.ratio ?? '—'} (${load.label})`)
  for (const d of week) {
    const day = dailyOf(db, d)
    const c = db.checkins[d]
    const parts = [
      day.sleep !== undefined && `sommeil ${fmt(day.sleep, 1)} h`,
      day.steps !== undefined && `${fmt(day.steps, 0)} pas`,
      c?.hrv !== undefined && `HRV ${c.hrvMetric ?? '(méthode non précisée)'} ${fmt(c.hrv, 0)} ms`,
      c?.restingHr !== undefined && `pouls ${fmt(c.restingHr, 0)}`,
      day.weight !== undefined && `${fmt(day.weight, 1)} kg`,
    ].filter(Boolean)
    if (parts.length) L.push(`- ${fmtFull(d)} : ${parts.join(', ')}`)
  }
  const bw = bodyweightAt(db, today)
  if (bw) L.push(`- Dernière pesée : ${fmt(bw.kg, 1)} kg le ${fmtFull(bw.date)}`)
  L.push('')

  const macros = periodMacros(db, week[0], today)
  const targets = vegeTargets(db)
  const names = new Map(supplementsOf(db).map((s) => [s.id, s.name]))
  L.push('## Nutrition, végé & micronutriments')
  L.push(macros.avg ? `- Moyenne sur ${macros.days} jour(s) : ${fmt(macros.avg.kcal, 0)} kcal, P ${fmt(macros.avg.protein, 0)}, G ${fmt(macros.avg.carbs, 0)}, L ${fmt(macros.avg.fat, 0)}` : '- Aucun repas saisi sur 7 jours.')
  L.push(`- Diversité végétale de la semaine : ${weekPlants(db, today).length}/${targets.plantTarget} (${weekPlants(db, today).join(', ') || 'aucune'})`)
  for (const d of week) {
    const fiber = fiberOf(db, d)
    if (!db.vegeLogs[d] && fiber.grams === undefined) continue
    const v = vegeLogOf(db, d)
    const p = proteinSplit(db, d)
    L.push(`- ${fmtFull(d)} : ${v.vegFruitPortions ?? 0} portions, fibres ${fiber.grams === undefined ? '—' : `${fmt(fiber.grams, 0)} g${fiber.imported ? ' (importé)' : ''}`}, ${p.plant + p.animal > 0 ? `protéines végé ${fmt(p.plant, 0)} g / animales ${fmt(p.animal, 0)} g, ` : ''}compléments : ${v.supplementsTaken.map((id) => names.get(id) ?? id).join(', ') || 'aucun'}`)
  }
  L.push('')

  const vt = db.vegeTransition
  const adh = adherence(db, today)
  const plan = planOf(vt, today)
  const gate = gateOf(db, today)
  const hold = proteinHold(db, today)
  const safety = safetyOf(db, today)
  const pct = (v: number | null) => (v === null ? '—' : `${v} %`)
  L.push('## Transition végé (déjeuners et dîners, 28 jours)')
  L.push(`- Végétarien : ${pct(adh.vegePct)} (${adh.vege}/${adh.total} repas) · Végan : ${pct(adh.veganPct)} (${adh.vegan}/${adh.total} repas)`)
  L.push(`- Plan : ${PHASE_LABEL[plan.phase]}${plan.palier ? `, palier ${(plan.palier - 1) % 3 + 1}/3${plan.week ? `, semaine ${plan.week}/12` : ' en attente de validation'}` : ''} · cible ${plan.target}/14 · végétarien établi ${vegeWeeks(db, today)}/${ESTABLISHED_WEEKS} sem.${vt.extensionWeeks ? ` · +${vt.extensionWeeks} sem. de prolongation` : ''}`)
  L.push(`- Verrou protéines (≥ ${hold.gate} g/j) : ${hold.avg === null ? 'non mesuré (ni repas détaillés ni import sur 7 jours)' : `${fmt(hold.avg, 0)} g/j (${hold.days}/7 jours${hold.imported ? `, dont ${hold.imported} importés` : ''}) ${hold.avg >= hold.gate ? 'tenu' : 'non tenu'}`}${gate ? ` · palier ${gate.pass ? 'à valider' : 'non validé'}` : ''}`)
  L.push('- Sécurité nutritionnelle (hors pourcentages) :')
  if (safety.b12Alert) L.push(`  - ⚠️ ${B12_ALERT}`)
  L.push(`  - B12 : ${vt.nutritionSafety.b12 ? `cochée depuis le ${fmtFull(vt.nutritionSafety.b12)}` : 'non cochée'} · légumineuses ${safety.legumesTarget} g/j`)
  L.push(`  - Bilan sanguin : ${vt.nutritionSafety.bloodTestDate ? fmtFull(vt.nutritionSafety.bloodTestDate) : 'aucun noté'}${safety.bloodAlert ? ` — à prévoir (${today <= safety.bloodBefore ? `avant le ${fmtFull(safety.bloodBefore)}, puis 3 à 6 mois après` : '3 à 6 mois après le départ végan'} : B12/holotranscobalamine, ferritine, 25-OH vitamine D)` : ''}`, '')

  L.push('## Quêtes et tâches (7 derniers jours)')
  const score = dayScore(db, today)
  const top = [...shown(db.tasks).filter((t) => t.top3 === today).map((t) => `${t.title}${t.done ? ' (fait)' : ''}`), ...shown(db.quests).filter((q) => q.top3 === today).map((q) => `${q.title}${isChecked(db, q, today) ? ' (fait)' : ''}`)]
  L.push(`- Score du jour : ${score === null ? 'non calculé' : `${score} %`} · Top 3 : ${top.join(', ') || 'non choisi'}`)
  L.push(`- Cycle : ${quarterBadge(currentQuarter(today))}${(db.quarters[currentQuarter(today).key]?.goals ?? []).map((g) => ` · ${g.title}${g.done ? ' (atteint)' : ''}`).join('')}`)
  const round = currentRound(db, today)
  if (round && db.studies.some((s) => s.title.includes('Classe Libre'))) L.push(`- Classe Libre ${round.title} : ${countdown(today, roundDate(db, round.n))} · prochaine action : ${nextAction(db, round.n)}`)
  for (const q of shown(db.quests).filter((x) => x.status !== 'archived' && (x.freq ? true : x.active))) {
    const upcoming = upcomingStart(q, today)
    if (upcoming) continue
    if (q.status === 'paused') {
      L.push(`- ${q.title} : en pause`)
    } else if (q.freq === 'weekly' || q.freq === 'monthly') {
      L.push(`- ${q.title} : ${fmt(progress(db, q, today), 0)}/${q.target} ${q.freq === 'weekly' ? 'cette semaine' : 'ce mois'} · série ${habitStreak(db, q, today)}`)
    } else {
      // Les jours d'avant la création ne comptent pas comme manqués ; aujourd'hui seulement s'il est fait.
      const due = week.filter((d) => isChecked(db, q, d) || (d < today && d >= (q.createdAt ?? today) && (!q.freq || isActive(q, d))))
      const done = due.filter((d) => isChecked(db, q, d)).length
      L.push(`- ${q.title} : ${done} faite(s), ${due.length - done} manquée(s)${q.freq ? ` · série ${habitStreak(db, q, today)}` : ''}`)
    }
  }
  L.push(`- Tâches terminées : ${shown(db.tasks).filter((t) => t.done && (t.doneAt ?? '') >= week[0]).map((t) => t.title).join(', ') || 'aucune'}`)
  L.push(`- Tâches en retard : ${shown(db.tasks).filter((t) => !t.done && t.dueDate && t.dueDate < today).map((t) => `${t.title} (${fmtFull(t.dueDate!)})`).join(', ') || 'aucune'}`)
  for (const g of shown(db.goals2027).filter((x) => finances || x.auto !== 'savings')) {
    const steps = g.steps ?? []
    L.push(`- Objectif « ${g.title} » : ${steps.length ? `${steps.filter((s) => s.done).length}/${steps.length} étapes` : `${goalValue(db, g) === null ? '—' : fmt(goalValue(db, g)!, 1)}/${fmt(g.target, 1)} ${g.unit}${g.auto === 'savings' && classeLibreFunds(db).unknown ? ' (budget moto inconnu)' : ''}`}`)
  }
  L.push('')

  const ar = db.actingRoutine
  const weekLogs = week.map((d) => ar.logs[d]).filter(Boolean)
  const format = dominantFormat(db, today)
  const effort = meanEffort(db, week)
  const tmp = lastWith(db, 'tmpBestSec')
  const sz = lastWith(db, 'szRatio')
  const fresh = freshness(db, today)
  const next = nextDeadline(db, today)
  L.push('## Acting & Voix (7 jours)')
  L.push(`- Semaine interne d’entraînement : ${weekLabel(db, today)} · alexandrins : ${alexandrinStatus(db, today)}`)
  const reminder = classeLibreReminder(db, today)
  if (reminder) L.push(`- ${reminder}`)
  L.push(`- Régularité : ${validatedDays(db, today)}/7 jours (cible ${WEEK_TARGET}/7) · format dominant : ${format ? FORMATS[format].name : '—'} · effort vocal moyen : ${effort === null ? '—' : `${fmt(effort, 1)}/10`}`)
  L.push(`- Dernier TMP : ${tmp ? `${fmt(tmp.tmpBestSec, 1)} s (${fmtFull(tmp.date)})` : '—'} · s/z : ${sz ? fmt(sz.szRatio, 2) : '—'}`)
  L.push(`- Variations P4 : ${weekLogs.filter((l) => l.variationP4?.trim()).length}${mechanicalSignal(db) ? ' — ⚠️ signal de mécanique (3 identiques)' : ''}`)
  L.push(`- Meisner à deux cette semaine : ${doneThisWeek(ar.alerts?.partnerMeisnerDoneDates ?? [], today) ? 'fait' : 'pas fait'} · version absurde : ${doneThisWeek(ar.alerts?.weirdVersionWeekDates ?? [], today) ? 'faite' : 'pas faite'}`)
  L.push(`- Prochaine échéance : ${next ? `${next.title} le ${fmtFull(next.date)}` : '—'}${fresh ? ` · ⚠️ mode fraîcheur vocale J-5 (${fresh.title})` : ''}`)
  const pending = pendingPassage(db, today)
  if (pending) L.push(`- Classe Libre : période en cours jusqu’au ${fmtFull(pending.end)}, date de passage à renseigner`)
  for (const a of [orlAlert(db, today), ...coachAlerts(db, today)]) if (a) L.push(`- ⚠️ ${a}`)
  L.push('')

  const skin = adherence7(db, today)
  const care = maintenanceItems(db, today)
  const when = (key: string) => { const i = care.find((c) => c.key === key)!; return i.due ? 'à faire' : `le ${fmtFull(i.next)}` }
  L.push('## Skincare & Look (7 jours)')
  L.push(`- Matin : ${skin.morning}/7 · Soir : ${skin.evening}/7 · SPF : ${skin.spf}/7`)
  L.push(`- Priorité #1 : ${profileOf(db).priorityOne || 'non définie'}`)
  L.push(`- Barber : ${when('lastBarberDate')} · photo visage : ${when('lastFacePhotoDate')}`, '')

  L.push(...haradaBrief(db, today))

  L.push('## Échéances Acting / Études / Contenu (60 jours)')
  const due = [
    ...db.studies.filter((s) => !s.done && s.due >= today && (s.start ?? s.due) <= soon).map((s) => ({ d: s.due, t: `${s.title}${s.note ? ` — ${s.note}` : ''}` })),
    ...db.actingLab.castings.filter((c) => c.status !== 'clos' && c.date >= today && c.date <= soon).map((c) => ({ d: c.date, t: `Audition ${c.project} (${c.status})` })),
    ...db.contentPipeline.items.filter((c) => c.stage !== 'publie' && c.date >= today && c.date <= soon).map((c) => ({ d: c.date, t: `Contenu ${c.title} (${c.stage})` })),
  ].sort((a, b) => a.d.localeCompare(b.d))
  L.push(...(due.length ? due.map((x) => `- ${fmtFull(x.d)} : ${x.t}`) : ['- Aucune échéance datée.']), '')

  if (finances) {
    const fin = db.finances
    const month = cashFlow(fin, today.slice(0, 7))
    const savings = fin.accounts.filter((a) => a.kind !== 'courant')
    const sum = (list: typeof savings) => list.reduce((a, x) => a + accountValue(fin, x), 0)
    L.push('## Finances')
    L.push(`- Épargne : ${fmt(sum(savings), 0)} € dont ${fmt(sum(savings.filter((a) => !isRisky(fin, a))), 0)} € sans risque${fin.savingsGoal ? ` (objectif ${fmt(fin.savingsGoal, 0)} €)` : ''}`)
    L.push(`- Ce mois : revenus ${fmt(month.actif + month.annexe, 0)} €, dépenses ${fmt(month.fixe + month.variable, 0)} €, mis de côté ${fmt(month.epargne, 0)} €`)
    L.push(`- Jours sans dépense inutile ce mois : ${Object.keys(fin.noSpendDays).filter((d) => d.startsWith(today.slice(0, 7))).length}`, '')

  }

  L.push('---', '', buildCheckin(db, today))
  return L.join('\n')
}
