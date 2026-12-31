// Check-in hebdo en Markdown : logique pure, partagée entre l'écran Bilans, le briefing et le serveur MCP.
import type { DataSource, Db, ScanMethod } from '../types'
import { JOINT_ZONES } from '../types'
import { ZONE_LABEL, hrvMetricOf } from './recovery'
import { addDays, fmtFull, fmtLong, fmtShort, range } from './dates'
import {
  acwr, activeSessions, avg, avgWeight, bestE1rm, dailyOf, fmt, logsSorted, metricDone, periodMacros, readiness, stepsTarget, targetRir, weekOf,
} from './calc'

export const METHOD_LABEL: Record<ScanMethod, string> = { balance: 'Balance impédancemètre', pince: 'Pince', dexa: 'DEXA', estime: 'Estimé' }

const SOURCE_TEXT: Record<DataSource, string> = { saisi: 'saisi', importe: 'importé', estime: 'estimé' }

export const plannedPerWeek = (db: Db) => activeSessions(db).reduce((s, x) => s + x.weekdays.length, 0)

export function logsBetween(db: Db, from: string, to: string) {
  return logsSorted(db).filter((l) => l.date >= from && l.date <= to && l.exercises.some((e) => e.sets.length))
}

/** Meilleur e1RM par exercice sur une période. */
export function bestByExercise(db: Db, from: string, to: string): Map<string, { e1rm: number; load: number }> {
  const m = new Map<string, { e1rm: number; load: number }>()
  for (const l of logsBetween(db, from, to)) {
    for (const e of l.exercises) {
      const b = bestE1rm(e)
      if (b <= 0) continue
      const cur = m.get(e.name)
      if (!cur || b > cur.e1rm) m.set(e.name, { e1rm: b, load: Math.max(...e.sets.map((s) => s.load)) })
    }
  }
  return m
}

export const signed = (n: number | null, digits = 1, unit = '') => (n === null ? '—' : `${n > 0 ? '+' : ''}${fmt(n, digits)}${unit}`)

export function buildCheckin(db: Db, today: string): string {
  const { settings } = db
  const t = settings.targets
  const from = addDays(today, -6)
  const prevFrom = addDays(today, -13)
  const prevTo = addDays(today, -7)
  const week = weekOf(today, settings.blockStart)
  const rir = targetRir(week)
  const logs = logsBetween(db, from, today)
  const planned = plannedPerWeek(db)
  const prevBest = bestByExercise(db, prevFrom, prevTo)
  const days = range(from, today)
  const L: string[] = []

  L.push(`# Check-in hebdo — ${settings.firstName} — du ${fmtFull(from)} au ${fmtFull(today)}`)
  L.push(`Phase : ${settings.phase} · ${week === 0 ? 'bloc pas encore démarré' : `semaine ${week} / ${settings.blockWeeks}`} · RIR cible ${rir.label} · Focus : ${db.program.focus.join(', ') || 'aucun'} · Poids cible ${fmt(t.weight)} kg`)
  L.push('')
  L.push('Analyse ce check-in en suivant mes règles : moyenne de poids sur 7 jours (jamais un seul matin), double progression, 2 séries dures par exercice, deload seulement si la performance baisse sur 2 séances de suite. Réponds avec : 1) bilan de la semaine, 2) ajustements précis (kcal, volume, charges), 3) priorité n°1 de la semaine prochaine.')
  L.push('')
  L.push(`## Séances : ${logs.length} faite(s) sur ${planned} prévue(s)`)
  if (!logs.length) L.push('Aucune séance enregistrée cette semaine.')
  for (const l of logs) {
    L.push(`### ${l.sessionName} — ${fmtLong(l.date)}`)
    for (const e of l.exercises) {
      if (!e.sets.length) continue
      const sets = e.sets.map((s) => `${fmt(s.load, 2)} kg × ${s.reps} @${s.rir} RIR${s.pain ? ' ⚠ DOULEUR' : ''}`).join(' | ')
      L.push(`- ${e.name} (${e.repMin}–${e.repMax}) : ${sets} · e1RM ${fmt(bestE1rm(e))} kg`)
    }
  }
  L.push('')
  L.push('## Progression vs semaine précédente (meilleur e1RM)')
  const cur = bestByExercise(db, from, today)
  if (!cur.size) L.push('Pas de données.')
  for (const [name, v] of cur) {
    const p = prevBest.get(name)
    if (p) L.push(`- ${name} : ${fmt(v.e1rm)} kg (S-1 : ${fmt(p.e1rm)} kg, ${signed(v.e1rm - p.e1rm)} kg ; charge max ${fmt(v.load, 2)} kg vs ${fmt(p.load, 2)} kg)`)
    else L.push(`- ${name} : ${fmt(v.e1rm)} kg (pas de référence S-1)`)
  }
  L.push('')
  L.push('## Poids')
  const w = avgWeight(db, from, today)
  const wp = avgWeight(db, prevFrom, prevTo)
  const nW = days.filter((d) => dailyOf(db, d).weight !== undefined).length
  const dW = w !== null && wp !== null ? w - wp : null
  L.push(`- Moyenne 7 j : ${fmt(w, 2)} kg (S-1 : ${fmt(wp, 2)} kg) → variation ${signed(dW, 2, ' kg')}${dW !== null && wp ? ` soit ${signed((dW / wp) * 100, 2, ' %')} / sem. (cible +0,25 à +0,5 %)` : ''}`)
  L.push(`- Pesées : ${nW}/7 · valeurs : ${days.map((d) => dailyOf(db, d).weight).filter((x) => x !== undefined).map((x) => fmt(x as number, 1)).join(', ') || '—'}`)
  L.push('')
  L.push('## Récupération & activité')
  const sl = avg(days.map((d) => dailyOf(db, d).sleep).filter((x): x is number => x !== undefined))
  const slp = avg(range(prevFrom, prevTo).map((d) => dailyOf(db, d).sleep).filter((x): x is number => x !== undefined))
  const st = avg(days.map((d) => dailyOf(db, d).steps).filter((x): x is number => x !== undefined))
  const stp = avg(range(prevFrom, prevTo).map((d) => dailyOf(db, d).steps).filter((x): x is number => x !== undefined))
  L.push(`- Sommeil moyen : ${fmt(sl, 2)} h (S-1 : ${fmt(slp, 2)} h, cible ≥ ${t.sleep} h) · nuits ≥ ${t.sleep} h : ${days.filter((d) => metricDone.sommeil(db, d)).length}/7`)
  L.push(`- Pas moyens : ${fmt(st, 0)} (S-1 : ${fmt(stp, 0)}, cible ${fmt(stepsTarget(db, today), 0)}) · jours à l’objectif : ${days.filter((d) => metricDone.pas(db, d)).length}/7`)
  const cardio = days.flatMap((d) => (dailyOf(db, d).cardio ?? []).map((c) => `${c.type} ${c.minutes} min (${c.intensity.toLowerCase()}, ${fmtShort(d)})`))
  L.push(`- Cardio / conditionnement : ${cardio.join(' ; ') || 'aucun'}`)
  const fat = days.map((d) => dailyOf(db, d).fatigue).filter((x): x is number => x !== undefined)
  L.push(`- Forme ressentie moyenne : ${fat.length ? fmt(avg(fat), 1) + ' / 5' : '—'}`)
  L.push('')
  L.push('## Nutrition (moyenne des jours saisis)')
  const mm = periodMacros(db, from, today)
  if (mm.avg) {
    L.push(`- ${fmt(mm.avg.kcal, 0)} kcal (cible ${fmt(t.kcal, 0)}) · P ${fmt(mm.avg.protein, 0)} g (cible ${fmt(t.protein, 0)}) · G ${fmt(mm.avg.carbs, 0)} g (cible ${fmt(t.carbs, 0)}) · L ${fmt(mm.avg.fat, 0)} g (cible ${fmt(t.fat, 0)}) — ${mm.days}/7 jours saisis`)
    L.push(`- Jours protéines ≥ 90 % de la cible : ${days.filter((d) => metricDone.proteines(db, d)).length}/7`)
  } else L.push('- Aucun repas saisi.')
  L.push('')
  L.push('## Readiness, charge et biométrie')
  const scores = days.map((d) => readiness(db, d).score).filter((x): x is number => x !== null)
  L.push(`- Readiness moyen (estimé) : ${scores.length ? `${fmt(avg(scores), 0)} / 100 sur ${scores.length}/7 jours renseignés` : 'non calculable (ni sommeil ni énergie saisis)'}`)
  const load = acwr(db, today)
  L.push(`- Ratio de charge ACWR (calculé depuis les séances) : ${load.ratio === null ? 'pas assez d’historique (4 semaines nécessaires)' : `${fmt(load.ratio, 2)} · ${load.label}`}`)
  for (const [key, label, unit] of [['hrv', 'HRV', 'ms'], ['restingHr', 'Pouls au repos', 'bpm']] as const) {
    const metric = key === 'hrv' ? hrvMetricOf(db, today) : null
    const kept = days.filter((d) => db.checkins[d]?.[key] !== undefined && (metric === null || (db.checkins[d].hrvMetric === 'SDNN') === (metric === 'SDNN')))
    const vals = kept.map((d) => db.checkins[d][key] as number)
    // Origine exacte : un import Apple Santé se distingue d'un fichier CSV.
    const src = [...new Set(kept.map((d) => {
      const raw = db.checkins[d].sources?.[key] ?? db.checkins[d].source
      return raw === 'import_apple_health' || raw === 'raccourci_ios' ? 'importé Apple Santé' : SOURCE_TEXT[raw]
    }))].join(' et ')
    const name = !vals.length ? label : metric === 'SDNN' ? 'HRV SDNN' : metric ? 'HRV (méthode non précisée)' : label
    L.push(`- ${name} moy. 7 j : ${vals.length ? `${fmt(avg(vals), 0)} ${unit} (${vals.length} mesure(s)) · ${src}` : 'non renseigné'}`)
  }
  const scans = [...db.bodyScans].filter((s) => s.date <= today).sort((a, b) => a.date.localeCompare(b.date))
  for (const [key, label, unit] of [['bodyFatPct', 'Masse grasse', '%'], ['leanMassKg', 'Masse maigre', 'kg']] as const) {
    const list = scans.filter((s) => s[key] !== undefined)
    const last = list[list.length - 1]
    if (!last) {
      L.push(`- ${label} : aucun scan`)
      continue
    }
    const prev = list.slice(0, -1).filter((s) => s.method === last.method).pop()
    const how = [last.method ? METHOD_LABEL[last.method] : null, last.origin ? 'importé Apple Santé' : SOURCE_TEXT[last.source]].filter(Boolean).join(', ')
    L.push(`- ${label} : ${fmt(last[key], 1)} ${unit} le ${fmtShort(last.date)} (${how})${prev ? ` · ${signed(last[key]! - prev[key]!, 1, unit === '%' ? ' pt' : ` ${unit}`)} depuis le ${fmtShort(prev.date)}` : ''}`)
  }
  const zones = JOINT_ZONES.flatMap((z) => {
    const s = db.soreness[z]
    return s && s.status !== 'ok' ? [`${ZONE_LABEL[z]} : ${s.status} (depuis le ${fmtShort(s.date)})`] : []
  })
  L.push(`- Zones articulaires en tension ou douleur : ${zones.join(' ; ') || 'aucune signalée'}`)
  L.push('')
  L.push('## Alertes douleur')
  const pains = logs.flatMap((l) => l.exercises.filter((e) => e.sets.some((s) => s.pain)).map((e) => `${e.name} (${fmtShort(l.date)})`))
  for (const z of JOINT_ZONES) if (db.soreness[z]?.status === 'douleur') pains.push(`${ZONE_LABEL[z]} (zone articulaire)`)
  L.push(pains.length ? pains.map((p) => `- ⚠ ${p}`).join('\n') : '- Aucune douleur signalée.')
  L.push('')
  L.push('## Question de la semaine')
  L.push(db.weeklyQuestion.trim() || 'Que dois-je ajuster la semaine prochaine (calories, volume, exercices) ?')
  return L.join('\n')
}
