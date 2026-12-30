import { useState } from 'react'
import { ClipboardCopy, FileText, TrendingUp, TriangleAlert } from 'lucide-react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ChartTip } from '../components/ChartTip'
import type { DataSource, Db, Measure } from '../types'
import { JOINT_ZONES } from '../types'
import { ZONE_LABEL, hrvMetricOf } from '../lib/recovery'
import { METHOD_LABEL } from '../components/ScanModal'
import { useDb } from '../lib/store'
import { MonthReview, QuarterReviews } from '../components/PeriodReview'
import { addDays, fmtFull, fmtLong, fmtShort, range, todayStr } from '../lib/dates'
import {
  acwr, activeSessions, avg, avgWeight, bestE1rm, dailyOf, fmt, nutritionOf, logsSorted, metricDone, periodMacros, readiness, stepsTarget, targetRir, weekOf,
} from '../lib/calc'
import { Alert, Badge, Btn, Card, CopyButton, Empty, Field, PageTitle, inputCls } from '../components/ui'

const MEASURE_FIELDS: { key: keyof Omit<Measure, 'date'>; label: string }[] = [
  { key: 'waist', label: 'Taille' }, { key: 'chest', label: 'Poitrine' }, { key: 'shoulders', label: 'Épaules' },
  { key: 'armL', label: 'Bras G' }, { key: 'armR', label: 'Bras D' }, { key: 'thighL', label: 'Cuisse G' }, { key: 'thighR', label: 'Cuisse D' },
]

const SOURCE_TEXT: Record<DataSource, string> = { saisi: 'saisi', importe: 'importé', estime: 'estimé' }

const plannedPerWeek = (db: Db) => activeSessions(db).reduce((s, x) => s + x.weekdays.length, 0)

function logsBetween(db: Db, from: string, to: string) {
  return logsSorted(db).filter((l) => l.date >= from && l.date <= to && l.exercises.some((e) => e.sets.length))
}

/** Meilleur e1RM par exercice sur une période. */
function bestByExercise(db: Db, from: string, to: string): Map<string, { e1rm: number; load: number }> {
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

const pct = (n: number, d: number) => (d > 0 ? `${Math.round((n / d) * 100)} %` : '—')
const signed = (n: number | null, digits = 1, unit = '') => (n === null ? '—' : `${n > 0 ? '+' : ''}${fmt(n, digits)}${unit}`)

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

type E1Row = { date: string; label: string; e1rm: number; load: number; reps: number; rir: number; pain: boolean; session: string }

function E1rmChart({ db }: { db: Db }) {
  const names = (() => {
    const c = new Map<string, number>()
    for (const l of db.logs) for (const e of l.exercises) if (bestE1rm(e) > 0) c.set(e.name, (c.get(e.name) ?? 0) + 1)
    return [...c.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n)
  })()
  const [sel, setSel] = useState('')
  const name = names.includes(sel) ? sel : names[0]
  if (!name) return <Empty>La courbe e1RM apparaît dès ta première séance enregistrée.</Empty>
  const rows: E1Row[] = []
  for (const l of logsSorted(db)) {
    const e = l.exercises.find((x) => x.name === name && bestE1rm(x) > 0)
    if (!e) continue
    const top = e.sets.reduce((a, b) => (b.e1rm > a.e1rm ? b : a))
    rows.push({ date: l.date, label: fmtShort(l.date), e1rm: top.e1rm, load: top.load, reps: top.reps, rir: top.rir, pain: e.sets.some((x) => x.pain), session: l.sessionName })
  }
  const first = rows[0]
  const last = rows[rows.length - 1]
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <select className={`${inputCls} !w-auto max-w-full`} value={name} onChange={(e) => setSel(e.target.value)} aria-label="Exercice">
          {names.map((n) => <option key={n}>{n}</option>)}
        </select>
        <div className="text-right">
          <div className="tabular-nums text-3xl font-extrabold leading-none text-slate-900 dark:text-white">{fmt(last.e1rm)}<span className="ml-1 text-sm font-semibold text-slate-600 dark:text-slate-300">kg e1RM</span></div>
          {rows.length > 1 && <div className={`text-xs font-semibold tabular-nums ${last.e1rm >= first.e1rm ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>{signed(last.e1rm - first.e1rm)} kg depuis le {fmtShort(first.date)}</div>}
        </div>
      </div>
      <div className="h-64 w-full">
        <ResponsiveContainer>
          <LineChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: -8 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.25} />
            <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="#94a3b8" />
            <YAxis domain={['dataMin - 5', 'dataMax + 5']} tick={{ fontSize: 11 }} stroke="#94a3b8" tickFormatter={(v: number) => fmt(v, 0)} />
            <Tooltip
              cursor={{ stroke: '#94a3b8', strokeDasharray: '3 3' }}
              content={(p) => (
                <ChartTip<E1Row>
                  {...p}
                  render={(r) => (
                    <>
                      <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">{fmtLong(r.date)} · {r.session}</div>
                      <div className="tabular-nums text-2xl font-extrabold text-emerald-700 dark:text-emerald-400">{fmt(r.e1rm)} <span className="text-sm font-semibold">kg e1RM</span></div>
                      <div className="mt-0.5 text-xs tabular-nums text-slate-700 dark:text-slate-300">Meilleure série : {fmt(r.load, 2)} kg × {r.reps} @{r.rir} RIR</div>
                      {r.pain && <div className="mt-1 text-xs font-semibold text-rose-700 dark:text-rose-400">⚠ Douleur signalée</div>}
                    </>
                  )}
                />
              )}
            />
            <Line type="monotone" dataKey="e1rm" stroke="#10b981" strokeWidth={3} isAnimationActive={false}
              dot={(d: { cx?: number; cy?: number; index?: number; payload?: E1Row }) => (
                <circle key={d.index} cx={d.cx} cy={d.cy} r={d.payload?.pain ? 6 : 4} fill={d.payload?.pain ? '#f43f5e' : '#10b981'} stroke="#fff" strokeWidth={1.5} />
              )}
              activeDot={{ r: 7 }} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">e1RM = charge × (1 + reps / 30), meilleure série de chaque séance. Point rouge : douleur signalée.</p>
    </div>
  )
}

function BlockReport() {
  const { db, update } = useDb()
  const today = todayStr()
  const { settings } = db
  const cw = weekOf(today, settings.blockStart)
  const windows = [1, 5, 9].filter((s) => s <= settings.blockWeeks)
  const defWin = cw <= 0 ? 1 : Math.max(...windows.filter((s) => s <= cw), 1)
  const [winStart, setWinStart] = useState(defWin)
  const [question, setQuestion] = useState(db.weeklyQuestion)

  const weeks = [0, 1, 2, 3].map((i) => winStart + i).filter((w) => w <= settings.blockWeeks)
  const wFrom = (w: number) => addDays(settings.blockStart, (w - 1) * 7)
  const wTo = (w: number) => addDays(wFrom(w), 6)
  const planned = plannedPerWeek(db)

  const rows = weeks.map((w) => {
    const from = wFrom(w)
    const to = wTo(w)
    const upTo = to > today ? today : to
    const ds = from > today ? [] : range(from, upTo)
    const done = logsBetween(db, from, to).length
    return {
      w, from, to, started: from <= today,
      done,
      weight: avgWeight(db, from, to),
      protein: ds.filter((d) => metricDone.proteines(db, d)).length,
      proteinDays: ds.length,
      steps: ds.filter((d) => metricDone.pas(db, d)).length,
      sleep: ds.filter((d) => metricDone.sommeil(db, d)).length,
      cardio: ds.filter((d) => metricDone.cardio(db, d)).length,
      kcal: periodMacros(db, from, upTo).avg?.kcal || undefined,
    }
  })

  const winFrom = wFrom(weeks[0])
  const winTo = wTo(weeks[weeks.length - 1])
  // mensurations : dernière mesure avant/au début vs dernière dans la fenêtre
  const ms = [...db.measures].sort((a, b) => a.date.localeCompare(b.date))
  const startM = [...ms].reverse().find((m) => m.date <= addDays(winFrom, 3)) ?? ms.find((m) => m.date >= winFrom && m.date <= winTo)
  const endM = [...ms].reverse().find((m) => m.date <= winTo && m.date >= winFrom)
  const e1Start = bestByExercise(db, winFrom, wTo(weeks[0]))
  const e1End = bestByExercise(db, wFrom(weeks[weeks.length - 1]), winTo)
  const e1Rows = [...new Set([...e1Start.keys(), ...e1End.keys()])].map((name) => ({ name, a: e1Start.get(name)?.e1rm, b: e1End.get(name)?.e1rm }))
  const painRows = logsBetween(db, winFrom, winTo).flatMap((l) => l.exercises.filter((e) => e.sets.some((s) => s.pain)).map((e) => ({ name: e.name, date: l.date })))

  const weightDelta = (() => {
    const first = rows.find((r) => r.weight !== null)
    const last = [...rows].reverse().find((r) => r.weight !== null)
    return first && last && first !== last && first.weight !== null && last.weight !== null ? last.weight - first.weight : null
  })()

  return (
    <div className="space-y-4">

      <Card
        title="Check-in hebdo pour ton coach"
        icon={<ClipboardCopy size={16} className="text-emerald-600" />}
        action={<CopyButton label="Copier mon Check-in Hebdo pour Claude" doneLabel="Check-in copié !" getText={() => buildCheckin(db, today)} />}
      >
        <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">Résumé des 7 derniers jours ({fmtShort(addDays(today, -6))} → {fmtShort(today)}) : séances détaillées, progression, poids, sommeil, pas, cardio, macros et douleurs. Colle-le dans ta conversation avec Claude.</p>
        <Field label="Question de la semaine (facultatif)">
          <input
            className={inputCls}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onBlur={() => update((d) => ({ ...d, weeklyQuestion: question }))}
            placeholder="ex. Dois-je monter les calories ou garder ce rythme ?"
          />
        </Field>
        <details className="mt-3 rounded-2xl bg-slate-50 p-3 text-sm dark:bg-slate-800/60">
          <summary className="cursor-pointer font-medium">Aperçu du texte copié</summary>
          <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap text-xs leading-relaxed">{buildCheckin({ ...db, weeklyQuestion: question }, today)}</pre>
        </details>
      </Card>

      <Card title="Courbe e1RM par exercice" icon={<TrendingUp size={16} className="text-emerald-600" />}>
        <E1rmChart db={db} />
      </Card>

      <Card
        title="Rapport de bloc"
        icon={<FileText size={16} className="text-sky-500" />}
        action={
          <div className="flex gap-1">
            {windows.map((s) => (
              <button key={s} onClick={() => setWinStart(s)} className={`rounded-full px-3 py-1 text-xs font-medium ${winStart === s ? 'bg-[#1C3426] text-[#F4F1EA] dark:bg-[#74A87F] dark:text-[#10170F]' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>
                S{s}–{Math.min(s + 3, settings.blockWeeks)}
              </button>
            ))}
          </div>
        }
      >
        {cw === 0 && <Alert tone="blue" className="mb-3">Le bloc démarre le {fmtFull(settings.blockStart)} : le rapport se remplira au fil des semaines.</Alert>}
        <div className="overflow-x-auto rounded-2xl border border-slate-100 dark:border-slate-800">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-600 dark:text-slate-400 dark:bg-slate-800">
              <tr>
                <th className="px-3 py-2">Indicateur</th>
                {rows.map((r) => <th key={r.w} className="px-3 py-2">S{r.w}<div className="font-normal text-slate-500 dark:text-slate-400">{fmtShort(r.from)}</div></th>)}
              </tr>
            </thead>
            <tbody className="[&_td]:px-3 [&_td]:py-2 [&_tr]:border-t [&_tr]:border-slate-100 dark:[&_tr]:border-slate-800">
              <tr><td className="font-medium">Séances faites / prévues</td>{rows.map((r) => <td key={r.w}>{r.started ? `${r.done} / ${planned}` : '—'}</td>)}</tr>
              <tr><td className="font-medium">Poids moyen (kg)</td>{rows.map((r) => <td key={r.w}>{fmt(r.weight, 2)}</td>)}</tr>
              <tr><td className="font-medium">Calories moyennes</td>{rows.map((r) => <td key={r.w}>{r.kcal ? fmt(r.kcal, 0) : '—'}</td>)}</tr>
              <tr><td className="font-medium">Protéines ≥ 90 %</td>{rows.map((r) => <td key={r.w}>{r.started ? `${r.protein}/${Math.max(r.proteinDays, 0)} j (${pct(r.protein, r.proteinDays)})` : '—'}</td>)}</tr>
              <tr><td className="font-medium">Objectif de pas</td>{rows.map((r) => <td key={r.w}>{r.started ? `${r.steps}/${r.proteinDays} j (${pct(r.steps, r.proteinDays)})` : '—'}</td>)}</tr>
              <tr><td className="font-medium">Sommeil ≥ {settings.targets.sleep} h</td>{rows.map((r) => <td key={r.w}>{r.started ? `${r.sleep}/${r.proteinDays} j (${pct(r.sleep, r.proteinDays)})` : '—'}</td>)}</tr>
              <tr><td className="font-medium">Jours de cardio</td>{rows.map((r) => <td key={r.w}>{r.started ? r.cardio : '—'}</td>)}</tr>
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Badge tone="blue">Variation du poids moyen sur la période : {signed(weightDelta, 2, ' kg')}</Badge>
        </div>

        <h3 className="mb-2 mt-5 text-sm font-semibold">Mensurations (cm)</h3>
        {startM && endM && startM.date !== endM.date ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {MEASURE_FIELDS.map((f) => {
              const a = startM[f.key]
              const b = endM[f.key]
              const dlt = a !== undefined && b !== undefined ? b - a : null
              return (
                <div key={f.key} className="rounded-2xl bg-slate-50 p-3 text-center dark:bg-slate-800/60">
                  <div className="text-xs text-slate-600 dark:text-slate-400">{f.label}</div>
                  <div className="font-bold">{fmt(b, 1)}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">{signed(dlt, 1)}</div>
                </div>
              )
            })}
          </div>
        ) : <Empty>Il faut au moins deux relevés de mensurations dans la période pour voir un écart.</Empty>}

        <h3 className="mb-2 mt-5 text-sm font-semibold">Évolution du e1RM (début → fin de période)</h3>
        {e1Rows.length ? (
          <ul className="space-y-1.5 text-sm">
            {e1Rows.map((r) => (
              <li key={r.name} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-800/60">
                <span className="truncate">{r.name}</span>
                <span className="ml-2 shrink-0 text-slate-600 dark:text-slate-400">{fmt(r.a)} → {fmt(r.b)} kg {r.a !== undefined && r.b !== undefined && <b className={r.b >= r.a ? 'text-emerald-600' : 'text-rose-600'}>{signed(r.b - r.a)}</b>}</span>
              </li>
            ))}
          </ul>
        ) : <Empty>Pas encore de séance dans cette période.</Empty>}

        <h3 className="mb-2 mt-5 flex items-center gap-1.5 text-sm font-semibold"><TriangleAlert size={14} className="text-amber-500" /> Exercices avec alerte douleur</h3>
        {painRows.length ? (
          <ul className="space-y-1 text-sm">{painRows.map((p, i) => <li key={i} className="rounded-xl bg-rose-50 px-3 py-2 text-rose-800 dark:bg-rose-950/50 dark:text-rose-200">{p.name} — {fmtShort(p.date)}</li>)}</ul>
        ) : <p className="text-sm text-slate-500 dark:text-slate-400">Aucune douleur signalée sur la période.</p>}
        <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">Calories du jour pour comparaison : {(() => { const n = nutritionOf(db, today); return n.source === 'sync' && !n.known.kcal ? '—' : fmt(n.totals.kcal, 0) })()} kcal aujourd’hui.</p>
      </Card>
    </div>
  )
}

const VIEWS = [['bloc', '4 semaines & check-in'], ['mois', 'Mois'], ['trimestre', 'Trimestre']] as const

/** Tous les bilans au même endroit. */
export default function ReportTab() {
  const [view, setView] = useState<(typeof VIEWS)[number][0]>('bloc')
  return (
    <div className="space-y-4">
      <PageTitle title="Bilans" subtitle="Tout est calculé à partir de ce que tu saisis." />
      <div className="flex flex-wrap gap-1">{VIEWS.map(([id, label]) => <Btn key={id} variant={view === id ? 'primary' : 'soft'} aria-pressed={view === id} onClick={() => setView(id)}>{label}</Btn>)}</div>
      {view === 'bloc' ? <BlockReport /> : view === 'mois' ? <MonthReview /> : <QuarterReviews />}
    </div>
  )
}
