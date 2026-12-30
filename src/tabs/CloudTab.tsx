// Nuage de points annuel : un point par jour, d'autant plus haut et lumineux que la journée a été active.
import { useMemo, useState } from 'react'
import { useDb } from '../lib/store'
import { MONTHS_SHORT, addDays, diffDays, fmtLong, range, todayStr } from '../lib/dates'
import { dailyOf, logsOn, metricDone } from '../lib/calc'
import { Card, Empty, PageTitle, inputCls } from '../components/ui'

export default function CloudTab() {
  const { db } = useDb()
  const today = todayStr()
  const years = useMemo(() => {
    const all = [...Object.keys(db.daily), ...db.logs.map((l) => l.date), today].map((d) => d.slice(0, 4))
    return [...new Set(all)].sort().reverse()
  }, [db, today])
  const [year, setYear] = useState(today.slice(0, 4))
  const [hover, setHover] = useState('')

  // Activité réelle du jour : une unité par signal présent.
  const points = useMemo(() => {
    const end = `${year}-12-31` < today ? `${year}-12-31` : today
    if (`${year}-01-01` > end) return []
    return range(`${year}-01-01`, end).map((date) => {
      const signals = [
        logsOn(db, date).length > 0 && 'séance',
        metricDone.pas(db, date) && 'objectif de pas',
        metricDone.sommeil(db, date) && 'sommeil tenu',
        (dailyOf(db, date).cardio?.length ?? 0) > 0 && 'cardio',
        db.meals.some((m) => m.date === date) && 'repas suivis',
        !!db.checkins[date] && 'check-in',
        db.quests.some((q) => q.completedDates.includes(date)) && 'quêtes',
        db.tasks.some((t) => t.done && t.doneAt === date) && 'tâches',
        !!db.vegeLogs[date] && 'végé',
      ].filter((x): x is string => !!x)
      return { date, signals }
    })
  }, [db, year, today])

  const max = Math.max(1, ...points.map((p) => p.signals.length))
  const length = diffDays(`${year}-01-01`, `${year}-12-31`) + 1
  const active = points.filter((p) => p.signals.length > 0)
  const shown = points.find((p) => p.date === hover)

  return (
    <div className="space-y-4">
      <PageTitle title="Nuage d’activité" subtitle="Ton année, un point par jour actif" />
      <select className={`${inputCls} !w-auto`} value={year} onChange={(e) => { setYear(e.target.value); setHover('') }} aria-label="Année">{years.map((y) => <option key={y}>{y}</option>)}</select>
      {!active.length && <Empty>Aucune activité enregistrée en {year}.</Empty>}
      <section className="rounded-3xl bg-[#0B0F17] p-4 text-white">
        <svg viewBox="0 0 1000 340" className="h-auto w-full" role="img" aria-label={`${active.length} jours actifs en ${year}`} onMouseLeave={() => setHover('')}>
          {MONTHS_SHORT.map((m, i) => {
            const x = 20 + (diffDays(`${year}-01-01`, `${year}-${String(i + 1).padStart(2, '0')}-01`) / length) * 960
            return <text key={m} x={x} y={332} fontSize="11" fill="#64748B">{m}</text>
          })}
          {active.map((p) => {
            const i = diffDays(`${year}-01-01`, p.date)
            const k = p.signals.length / max
            // Léger décalage stable (dérivé de la date) pour l'effet nuage.
            const jitter = ((i * 37) % 23) - 11
            const color = k > 0.75 ? '#F59E0B' : k > 0.4 ? '#38BDF8' : '#6366F1'
            return (
              <circle
                key={p.date} cx={20 + (i / length) * 960} cy={295 - k * 260 + jitter} r={2.5 + k * 3.5} fill={color} opacity={0.45 + k * 0.55}
                style={{ filter: `drop-shadow(0 0 ${2 + k * 5}px ${color})` }} onMouseEnter={() => setHover(p.date)}
              />
            )
          })}
        </svg>
        <p className="mt-2 min-h-5 text-sm text-white/70" aria-live="polite">
          {shown ? `${fmtLong(shown.date)} : ${shown.signals.join(', ')}` : `${active.length} jour(s) actif(s)${points.length ? ` sur ${points.length}` : ''}. Survole un point pour le détail.`}
        </p>
      </section>
      <Card><p className="muted text-sm">Signaux comptés : séance, pas, sommeil, cardio, repas, check-in, quêtes, tâches et suivi végé. Les jours d’avant CoachOS viennent d’Apple Santé. Depuis le {addDays(today, -29).split('-').reverse().join('/')} : {active.filter((p) => p.date >= addDays(today, -29)).length} jour(s) actif(s).</p></Card>
    </div>
  )
}
