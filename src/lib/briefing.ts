// « Copier mon Briefing complet pour Claude » : tout l'état en un Markdown. Appelé par SystemPanels.
import type { Db } from '../types'
import { addDays, fmtFull, range } from './dates'
import { acwr, dailyOf, fmt, goalValue, periodMacros } from './calc'
import { MUSCLES, MUSCLE_LABEL } from './muscles'
import { TESTS, bodyweightAt, globalRank, muscleRanks, testStatus } from './RankEngine'
import { FFMI_MARKS, GIRTHS, currentComposition, currentGirths, ffmi, girthTarget, maxLeanMass } from './potential'
import { ATTRIBUTES, attributeScores, dayReadiness, jarvis, levelFromXp, streak, totalXp, xpEvents } from './hunter'
import { proteinSplit, supplementsOf, vegeLogOf, vegeTargets, weekPlants } from './vege'
import { proteinHold, transitionStats } from './transition'
import { buildCheckin } from '../tabs/ReportTab'

export function buildBriefing(db: Db, today: string): string {
  const L: string[] = [`# Briefing complet CoachOS — ${fmtFull(today)}`, '']
  const week = range(addDays(today, -6), today)
  const soon = addDays(today, 60)

  const events = xpEvents(db, today)
  const { level } = levelFromXp(totalXp(events))
  const attrs = attributeScores(events)
  L.push('## Niveau, XP et rangs')
  L.push(`- Niveau ${level} · ${totalXp(events)} XP · série de ${streak(events, today)} jour(s) · rang global ${globalRank(db, today).rank ?? 'non évalué'}`)
  L.push(`- Attributs (XP) : ${ATTRIBUTES.map((a) => `${a.code} ${attrs[a.id].xp}`).join(', ')}`)
  for (const t of TESTS) {
    const s = testStatus(db, t, today)
    if (s.rank) L.push(`- ${t.label} : rang ${s.rank} (${fmtFull(s.current!.date)})${s.next ? `, pour ${s.next.rank} : ${s.next.text}` : ''}`)
  }
  const ranks = muscleRanks(db, today)
  L.push(`- Muscles : ${MUSCLES.map((m) => `${MUSCLE_LABEL[m]} ${ranks[m].rank ?? '—'}${ranks[m].basis === 'volume' ? ' (volume)' : ''}`).join(' · ')}`, '')

  L.push('## Potentiel naturel (estimation statistique)')
  const f = db.frameMeasurements
  const comp = currentComposition(db, today)
  if (f.heightCm && f.wristCm && f.ankleCm) {
    const max = maxLeanMass(f.heightCm, f.wristCm, f.ankleCm, f.targetBodyFatPct ?? 10)
    L.push(`- Masse maigre : ${comp.lean ? `${fmt(comp.lean, 1)} kg` : 'non mesurée'} sur ${fmt(max, 1)} kg estimés${comp.lean ? ` (écart ${fmt(max - comp.lean, 1)} kg)` : ''}`)
    if (comp.lean) L.push(`- FFMI ajusté : ${fmt(ffmi(comp.lean, f.heightCm), 1)} (repères ${FFMI_MARKS.map((m) => `${fmt(m.value, 1)} ${m.label.toLowerCase()}`).join(', ')})`)
    const now = currentGirths(db)
    const gaps = GIRTHS.filter((g) => now[g.id]).map((g) => `${g.label} ${fmt(now[g.id]!.cm, 1)}/${fmt(girthTarget(g, f.heightCm!, f.wristCm!, f.ankleCm!), 1)} cm`)
    if (gaps.length) L.push(`- Mensurations / cibles : ${gaps.join(', ')}`)
  } else L.push('- Non calculé : taille, poignet ou cheville manquants.')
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
    if (!db.vegeLogs[d]) continue
    const v = vegeLogOf(db, d)
    const p = proteinSplit(db, d)
    L.push(`- ${fmtFull(d)} : ${v.vegFruitPortions ?? 0} portions, fibres ${v.fiberGrams === undefined ? '—' : `${fmt(v.fiberGrams, 0)} g`}, ${p.plant + p.animal > 0 ? `protéines végé ${fmt(p.plant, 0)} g / animales ${fmt(p.animal, 0)} g, ` : ''}compléments : ${v.supplementsTaken.map((id) => names.get(id) ?? id).join(', ') || 'aucun'}`)
  }
  L.push('')

  const t = transitionStats(db, today)
  const hold = proteinHold(db, today)
  L.push('## Transition végé')
  L.push(`- Objectif : ${t.mode === 'vegan' ? 'végan' : 'végétarien'} · fenêtre ${t.size} jours`)
  L.push(t.pct === null ? '- Aucun repas noté.' : `- Transition : ${t.shown} % · rang ${t.rank} · ${t.days}/${t.size} jours renseignés (${t.meals} repas) · série ${t.streak} jour(s)`)
  if (t.pct !== null) L.push(`- Palier suivant : ${t.next.text}`)
  L.push(`- Protéines : ${hold.avg === null ? 'non mesurées (pas de repas détaillés dans CoachOS sur 7 jours)' : `${fmt(hold.avg, 0)} g/j sur ${fmt(hold.target, 0)} g visés (${hold.days}/7 jours)`}`, '')

  L.push('## Quêtes et tâches (7 derniers jours)')
  for (const q of db.quests.filter((x) => x.active)) {
    // Les jours d'avant la création de la quête ne comptent pas comme manqués.
    // Aujourd'hui n'est pas fini : il ne compte que s'il est déjà fait.
    const due = week.filter((d) => d >= (q.createdAt ?? today) && (d < today || q.completedDates.includes(d)))
    const done = due.filter((d) => q.completedDates.includes(d)).length
    L.push(`- ${q.title} : ${done} faite(s), ${due.length - done} manquée(s)`)
  }
  L.push(`- Tâches terminées : ${db.tasks.filter((t) => t.done && (t.doneAt ?? '') >= week[0]).map((t) => t.title).join(', ') || 'aucune'}`)
  L.push(`- Tâches en retard : ${db.tasks.filter((t) => !t.done && t.dueDate && t.dueDate < today).map((t) => `${t.title} (${fmtFull(t.dueDate!)})`).join(', ') || 'aucune'}`)
  for (const g of db.goals2027) {
    const steps = g.steps ?? []
    L.push(`- Objectif « ${g.title} » : ${steps.length ? `${steps.filter((s) => s.done).length}/${steps.length} étapes` : `${goalValue(db, g) === null ? '—' : fmt(goalValue(db, g)!, 1)}/${fmt(g.target, 1)} ${g.unit}${g.auto === 'savings' ? ' (moto non déduite)' : ''}`}`)
  }
  L.push('')

  L.push('## Échéances Acting / Études / Contenu (60 jours)')
  const due = [
    ...db.studies.filter((s) => !s.done && s.due >= today && (s.start ?? s.due) <= soon).map((s) => ({ d: s.due, t: `${s.title}${s.note ? ` — ${s.note}` : ''}` })),
    ...db.actingLab.castings.filter((c) => c.status !== 'clos' && c.date >= today && c.date <= soon).map((c) => ({ d: c.date, t: `Audition ${c.project} (${c.status})` })),
    ...db.contentPipeline.items.filter((c) => c.stage !== 'publie' && c.date >= today && c.date <= soon).map((c) => ({ d: c.date, t: `Contenu ${c.title} (${c.stage})` })),
  ].sort((a, b) => a.d.localeCompare(b.d))
  L.push(...(due.length ? due.map((x) => `- ${fmtFull(x.d)} : ${x.t}`) : ['- Aucune échéance datée.']), '')

  const fin = db.finances
  const month = fin.transactions.filter((t) => t.date.startsWith(today.slice(0, 7)))
  const sum = (type: string) => month.filter((t) => t.type === type).reduce((a, t) => a + t.amount, 0)
  const safe = fin.accounts.filter((a) => !a.risky).reduce((a, x) => a + x.amount, 0)
  L.push('## Finances')
  L.push(`- Épargne : ${fmt(fin.accounts.reduce((a, x) => a + x.amount, 0), 0)} € dont ${fmt(safe, 0)} € sans risque${fin.savingsGoal ? ` (objectif ${fmt(fin.savingsGoal, 0)} €)` : ''}`)
  L.push(`- Ce mois : revenus ${fmt(sum('revenu'), 0)} €, dépenses ${fmt(sum('depense'), 0)} €, mis de côté ${fmt(sum('epargne'), 0)} €`)
  L.push(`- Jours sans dépense inutile ce mois : ${Object.keys(fin.noSpendDays).filter((d) => d.startsWith(today.slice(0, 7))).length}`, '')

  L.push('---', '', buildCheckin(db, today))
  return L.join('\n')
}
