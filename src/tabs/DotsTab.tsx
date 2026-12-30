import { useMemo, useState, type MouseEvent } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { Db } from '../types'
import { useDb } from '../lib/store'
import { isChecked, isHabit, isPaused, valueOn } from '../lib/habits'
import { MONTHS_SHORT, addDays, daysInMonth, fmtLong, todayStr, weekdayOf } from '../lib/dates'
import { FORMATS } from '../lib/actingRoutine'
import { metricDone, activeSessions, dailyOf, fmt, hasNutrition, nutritionOf, stepsTarget } from '../lib/calc'

interface Metric {
  id: string
  label: string
  sub: string
  color: string
}

const METRICS: Metric[] = [
  { id: 'muscu', label: 'Séances de muscu', sub: 'une séance enregistrée', color: '#34d399' },
  { id: 'proteines', label: 'Protéines tenues', sub: '90 % de la cible ou plus', color: '#fb923c' },
  { id: 'pas', label: 'Objectif de pas', sub: 'objectif du jour atteint', color: '#38bdf8' },
  { id: 'sommeil', label: 'Sommeil', sub: 'cible atteinte (7 h ou plus)', color: '#a78bfa' },
  { id: 'cardio', label: 'Cardio / Conditionnement', sub: 'au moins une séance', color: '#f472b6' },
  { id: 'acting', label: 'Acting (voix & corps)', sub: 'un format complet ou la version courte', color: '#e879f9' },
]

const pad = (n: number) => String(n).padStart(2, '0')
const mondayOf = (s: string) => addDays(s, -(weekdayOf(s) - 1))

interface Tip {
  x: number
  y: number
  date: string
  color: string
  label: string
  status: 'tenu' | 'non tenu' | 'à venir'
  lines: string[]
}

/** Les habitudes non archivées s'ajoutent aux mesures sport et santé. */
const habitMetrics = (db: Db): Metric[] =>
  db.quests
    .filter((q) => isHabit(q) && q.status !== 'archived')
    .map((q) => ({ id: q.id, label: q.title, sub: q.freq === 'daily' ? 'objectif ou minimum atteint' : 'jour avec une réalisation', color: q.color ?? '#38bdf8' }))

const isDoneOn = (db: Db, id: string, date: string) => {
  const quest = db.quests.find((q) => q.id === id)
  if (id === 'acting') return !!db.actingRoutine.logs[date]?.validated
  return quest ? isChecked(db, quest, date) : metricDone[id as keyof typeof metricDone](db, date)
}

/** Détail précis d'un jour pour un indicateur. */
function detail(db: Db, id: Metric['id'], date: string): string[] {
  const t = db.settings.targets
  const d = dailyOf(db, date)
  const quest = db.quests.find((q) => q.id === id)
  if (quest) {
    const v = valueOn(db, quest, date)
    if (isPaused(quest, date)) return ['En pause']
    return [v ? `${fmt(v, 0)} ${quest.unit === 'min' ? 'min' : 'fois'}` : 'Rien de saisi']
  }
  switch (id) {
    case 'acting': {
      const l = db.actingRoutine.logs[date]
      return l?.completedStepIds.length ? [`${FORMATS[l.format].name} · ${l.completedStepIds.length} étape(s)`] : ['Aucune séance notée']
    }
    case 'muscu': {
      const logs = db.logs.filter((l) => l.date === date && l.exercises.some((e) => e.sets.length))
      if (!logs.length) return ['Aucune séance enregistrée']
      return logs.map((l) => {
        const sets = l.exercises.reduce((a, e) => a + e.sets.length, 0)
        return `${l.sessionName} · ${l.exercises.length} exercices · ${sets} séries`
      })
    }
    case 'proteines': {
      const n = nutritionOf(db, date)
      if (!hasNutrition(db, date) || !n.known.protein) return ['Protéines non renseignées']
      const p = n.totals.protein
      return [...(n.source === 'sync' ? ['Importé · Yazio / Apple Santé'] : []), `${fmt(p, 0)} g / ${fmt(t.protein, 0)} g (${Math.round((p / t.protein) * 100)} %)`, 'Seuil : 90 % de la cible']
    }
    case 'pas': {
      const goal = stepsTarget(db, date)
      return d.steps === undefined ? [`Aucun pas saisi · objectif ${fmt(goal, 0)}`] : [`${fmt(d.steps, 0)} pas / objectif ${fmt(goal, 0)} (${Math.round((d.steps / goal) * 100)} %)`]
    }
    case 'sommeil':
      return d.sleep === undefined ? ['Nuit non saisie'] : [`${fmt(d.sleep, 2)} h / cible ${fmt(t.sleep, 0)} h`]
    case 'cardio': {
      const c = d.cardio ?? []
      return c.length ? c.map((x) => `${x.type} · ${x.minutes} min · ${x.intensity.toLowerCase()}`) : ['Aucun cardio saisi']
    }
    default:
      return []
  }
}

function dayStreaks(done: Set<string>, year: number, today: string) {
  let best = 0
  let run = 0
  for (let m = 0; m < 12; m++) {
    for (let d = 1; d <= daysInMonth(year, m); d++) {
      const k = `${year}-${pad(m + 1)}-${pad(d)}`
      if (k > today) break
      if (done.has(k)) { run++; best = Math.max(best, run) } else run = 0
    }
  }
  let cur = 0
  let k = today
  if (!done.has(k)) k = addDays(k, -1)
  while (done.has(k) && k.startsWith(String(year))) { cur++; k = addDays(k, -1) }
  return { cur, best }
}

/** Muscu : série en semaines complètes (toutes les séances prévues faites). */
function weekStreaks(db: Db, year: number, today: string) {
  const planned = activeSessions(db).reduce((s, x) => s + x.weekdays.length, 0) || 1
  const counts = new Map<string, number>()
  for (const l of db.logs) if (l.exercises.some((e) => e.sets.length)) counts.set(mondayOf(l.date), (counts.get(mondayOf(l.date)) ?? 0) + 1)
  const thisMonday = mondayOf(today)
  let best = 0
  let run = 0
  for (let w = mondayOf(`${year}-01-01`); w <= thisMonday; w = addDays(w, 7)) {
    if ((counts.get(w) ?? 0) >= planned) { run++; best = Math.max(best, run) }
    else if (w !== thisMonday) run = 0
  }
  let cur = 0
  for (let w = thisMonday; w >= `${year - 1}-12-25`; w = addDays(w, -7)) {
    if ((counts.get(w) ?? 0) >= planned) cur++
    else if (w !== thisMonday) break
  }
  return { cur, best }
}

export default function DotsTab() {
  const { db } = useDb()
  const today = todayStr()
  const [year, setYear] = useState(Number(today.slice(0, 4)))
  const [tip, setTip] = useState<Tip | null>(null)
  const showTip = (e: MouseEvent<HTMLElement>, m: Metric, k: string, isDone: boolean, future: boolean) => {
    const r = e.currentTarget.getBoundingClientRect()
    setTip({ x: r.left + r.width / 2, y: r.top, date: k, color: m.color, label: m.label, status: isDone ? 'tenu' : future ? 'à venir' : 'non tenu', lines: future ? [] : detail(db, m.id, k) })
  }

  const stats = useMemo(() => {
    return [...METRICS, ...habitMetrics(db)].map((m) => {
      const done = new Set<string>()
      for (let mo = 0; mo < 12; mo++) {
        for (let d = 1; d <= daysInMonth(year, mo); d++) {
          const k = `${year}-${pad(mo + 1)}-${pad(d)}`
          if (k <= today && isDoneOn(db, m.id, k)) done.add(k)
        }
      }
      const streak = m.id === 'muscu' ? weekStreaks(db, year, today) : dayStreaks(done, year, today)
      return { m, done, total: done.size, ...streak }
    })
  }, [db, year, today])

  return (
    <div className="-mx-1 rounded-3xl bg-zinc-950 p-4 text-zinc-100 shadow-xl sm:p-6">
      <div className="mb-5 flex items-center justify-between">
        <div>
          <h1 className="font-editorial text-4xl leading-none">Year in Dots</h1>
          <p className="text-sm text-zinc-400">Chaque point est un jour tenu. Ne casse pas la chaîne.</p>
        </div>
        <div className="flex items-center gap-1 rounded-full bg-zinc-900 px-1 py-1">
          <button className="rounded-full p-1.5 hover:bg-zinc-800" onClick={() => setYear((y) => y - 1)} aria-label="Année précédente"><ChevronLeft size={16} /></button>
          <span className="w-12 text-center text-sm font-semibold tabular-nums">{year}</span>
          <button className="rounded-full p-1.5 hover:bg-zinc-800" onClick={() => setYear((y) => y + 1)} aria-label="Année suivante"><ChevronRight size={16} /></button>
        </div>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {stats.map(({ m, total, cur, best }) => (
          <div key={m.id} className="rounded-2xl bg-zinc-900 p-3">
            <div className="flex items-center gap-1.5 text-xs text-zinc-400"><span className="h-2 w-2 rounded-full" style={{ background: m.color }} />{m.label}</div>
            <div className="mt-1 text-2xl font-bold tabular-nums" style={{ color: m.color }}>{total}<span className="ml-1 text-xs font-normal text-zinc-400">{m.id === 'muscu' ? 'séances' : 'jours'}</span></div>
            <div className="text-xs text-zinc-400">{cur > 0 ? '🔥 ' : ''}{cur} {m.id === 'muscu' ? 'sem.' : 'j'} d’affilée · record {best}</div>
          </div>
        ))}
      </div>

      <div className="space-y-7">
        {stats.map(({ m, done }) => (
          <section key={m.id}>
            <div className="mb-2 flex items-baseline gap-2">
              <h2 className="text-sm font-semibold" style={{ color: m.color }}>{m.label}</h2>
              <span className="text-xs text-zinc-400">{m.sub}</span>
            </div>
            <div className="overflow-x-auto pb-1">
              <div className="min-w-[470px]">
                {Array.from({ length: 12 }, (_, mo) => (
                  <div key={mo} className="flex items-center gap-2 py-[3px]">
                    <span className="w-8 shrink-0 text-[11px] text-zinc-400">{MONTHS_SHORT[mo]}</span>
                    <div className="grid flex-1 grid-cols-[repeat(31,minmax(0,1fr))] gap-[3px]">
                      {Array.from({ length: 31 }, (_, di) => {
                        const d = di + 1
                        if (d > daysInMonth(year, mo)) return <span key={di} />
                        const k = `${year}-${pad(mo + 1)}-${pad(d)}`
                        const isDone = done.has(k)
                        const future = k > today
                        const isToday = k === today
                        return (
                          <span
                            key={di}
                            role="img"
                            aria-label={`${fmtLong(k)} — ${m.label} : ${isDone ? 'tenu' : future ? 'à venir' : 'non tenu'}`}
                            onMouseEnter={(e) => showTip(e, m, k, isDone, future)}
                            onMouseLeave={() => setTip(null)}
                            onClick={(e) => showTip(e, m, k, isDone, future)}
                            className={`aspect-square w-full max-w-[14px] cursor-pointer justify-self-center rounded-full transition-transform hover:scale-150 ${isDone ? 'dot-glow' : ''} ${isToday ? 'ring-1 ring-white ring-offset-1 ring-offset-zinc-950' : ''}`}
                            style={{
                              background: isDone ? m.color : future ? '#18181b' : '#3f3f46',
                              color: m.color,
                            }}
                          />
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        ))}
      </div>
      {tip && (
        <div
          className="pointer-events-none fixed z-50 w-max max-w-[16rem] -translate-x-1/2 -translate-y-full rounded-2xl border border-zinc-600 bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-100 shadow-2xl"
          style={{ left: Math.min(Math.max(tip.x, 130), window.innerWidth - 130), top: tip.y - 10 }}
          role="tooltip"
        >
          <div className="text-xs font-semibold uppercase tracking-wide text-zinc-300">{fmtLong(tip.date)}</div>
          <div className="mt-0.5 flex items-center gap-2 font-bold" style={{ color: tip.color }}>
            <span className="h-2 w-2 rounded-full" style={{ background: tip.color }} />
            {tip.label} · {tip.status}
          </div>
          {tip.lines.map((l, i) => <div key={i} className="mt-0.5 tabular-nums text-zinc-200">{l}</div>)}
        </div>
      )}
      <p className="mt-6 text-center text-xs text-zinc-400">Les points s’allument automatiquement à partir de tes séances, repas, pas, sommeil, cardio et habitudes.</p>
    </div>
  )
}
