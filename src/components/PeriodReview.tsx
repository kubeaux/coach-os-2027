// Bilan mensuel (3 questions + chiffres automatiques, archivés) et bilan de trimestre, dans « Rapport ».
import { useState } from 'react'
import type { Db } from '../types'
import { useDb } from '../lib/store'
import { MONTHS, fmtFull, todayStr } from '../lib/dates'
import { avg, dailyOf, fmt, logsOn } from '../lib/calc'
import { dayScore, isActive, isHabit, monthDaysOf, sumOn, valueOn } from '../lib/habits'
import { QUARTER_STARTS, currentQuarter, quarterAt } from '../lib/schedule'
import { QuarterReview } from './QuarterCard'
import { Btn, Card, Field, inputCls } from './ui'

const num = (n: number | null, digits = 0) => (n === null ? '—' : fmt(n, digits))
const euro = (n: number) => `${fmt(n, 2)} €`

function monthMetrics(db: Db, days: string[]): [string, string][] {
  const set = new Set(days)
  const scores = days.map((d) => dayScore(db, d)).filter((s, i): s is number => s !== null && (s > 0 || days[i] >= '2027-01-01'))
  const values = (key: 'sleep' | 'steps' | 'water' | 'weight') => days.map((d) => dailyOf(db, d)[key]).filter((v): v is number => v !== undefined)
  const weights = values('weight')
  const money = (type: string) => euro(db.finances.transactions.filter((t) => t.type === type && set.has(t.date)).reduce((s, t) => s + t.amount, 0))
  return [
    ['Score quotidien moyen', scores.length ? `${num(avg(scores))} %` : '—'],
    ...db.quests
      .filter((q) => isHabit(q) && q.status !== 'archived' && days.some((d) => isActive(q, d) || valueOn(db, q, d) > 0))
      .map((q): [string, string] => {
        const total = sumOn(db, q, days)
        return [q.title, q.unit === 'min' ? `${num(total / 60, 1)} h` : `${num(total)} fois`]
      }),
    ['Tâches du Top 3 terminées', String(db.tasks.filter((t) => t.top3 && set.has(t.top3) && t.done).length)],
    ['Séances de sport', String(days.reduce((s, d) => s + logsOn(db, d).length, 0))],
    ['Sommeil moyen', `${num(avg(values('sleep')), 1)} h`],
    ['Pas moyens', num(avg(values('steps')))],
    ['Eau moyenne', `${num(avg(values('water')), 1)} L`],
    ['Poids', weights.length ? `${num(weights[0], 1)} → ${num(weights[weights.length - 1], 1)} kg` : '—'],
    ['Revenus', money('revenu')],
    ['Dépenses', money('depense')],
    ['Mis de côté', money('epargne')],
    ['Jours sans dépense inutile', String(days.filter((d) => db.finances.noSpendDays[d]).length)],
    ['Castings et auditions', String(db.actingLab.castings.filter((c) => set.has(c.date)).length)],
    ['Contenus publiés', String(db.contentPipeline.items.filter((c) => c.stage === 'publie' && set.has(c.publishedAt || c.date)).length)],
  ]
}

const monthName = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`

export function MonthReview() {
  const { db, update } = useDb()
  const today = todayStr()
  const [month, setMonth] = useState(today.slice(0, 7))
  const saved = db.monthlyResets[month]
  // Le brouillon est gardé en quittant chaque champ, puis retiré à l'archivage.
  const form = db.monthlyDrafts[month] ?? { worked: saved?.worked ?? '', blockers: saved?.blockers ?? '', priority: saved?.priority ?? '' }
  const live = () => monthMetrics(db, monthDaysOf(month).filter((d) => d <= today))
  const metrics = saved?.metrics ?? live()
  const questions = [['worked', '1. Qu’est-ce qui a fonctionné ?'], ['blockers', '2. Qu’est-ce qui a bloqué ?'], ['priority', '3. La priorité du mois suivant']] as const

  const draft = (key: 'worked' | 'blockers' | 'priority', value: string) =>
    update((d) => ({ ...d, monthlyDrafts: { ...d.monthlyDrafts, [month]: { ...form, ...d.monthlyDrafts[month], [key]: value } } }))
  const save = (rows: [string, string][]) =>
    update((d) => {
      const drafts = { ...d.monthlyDrafts }
      const answers = drafts[month] ?? form
      delete drafts[month]
      return { ...d, monthlyDrafts: drafts, monthlyResets: { ...d.monthlyResets, [month]: { ...answers, metrics: rows, savedAt: today } } }
    })
  const archived = Object.keys(db.monthlyResets).sort().reverse()

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2"><span className="muted text-sm">Mois</span><input type="month" className={`${inputCls} !w-auto`} value={month} max={today.slice(0, 7)} aria-label="Mois du bilan" onChange={(e) => e.target.value && setMonth(e.target.value)} /></div>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card title={`Mon bilan · ${monthName(month)}`}>
          <div key={month} className="space-y-3">
            {questions.map(([k, label]) => (
              <Field key={k} label={label}>
                <textarea className={inputCls} rows={3} defaultValue={form[k]} onBlur={(e) => e.target.value !== form[k] && draft(k, e.target.value)} />
              </Field>
            ))}
            <div className="flex flex-wrap items-center gap-2">
              <Btn variant="primary" onClick={() => save(metrics)}>{saved ? 'Mettre à jour' : 'Archiver ce mois'}</Btn>
              {saved && <Btn onClick={() => window.confirm('Remplacer les chiffres archivés par les chiffres actuels ?') && save(live())}>Actualiser les chiffres</Btn>}
              {saved && <span className="muted text-xs">Archivé le {fmtFull(saved.savedAt)}</span>}
            </div>
          </div>
        </Card>
        <Card title={saved ? 'Chiffres archivés' : 'Chiffres du mois (automatiques)'}>
          <dl>
            {metrics.map(([k, v], i) => (
              <div key={i} className="flex justify-between gap-3 border-b border-[color:var(--border-soft)] py-1.5 text-sm"><dt className="muted">{k}</dt><dd className="shrink-0 font-medium">{v}</dd></div>
            ))}
          </dl>
        </Card>
      </div>
      {archived.length > 0 && (
        <Card title="Archives"><div className="flex flex-wrap gap-2">{archived.map((m) => <Btn key={m} variant={m === month ? 'primary' : 'soft'} onClick={() => setMonth(m)}>{monthName(m)}</Btn>)}</div></Card>
      )}
    </div>
  )
}

export function QuarterReviews() {
  const today = todayStr()
  const [index, setIndex] = useState(() => QUARTER_STARTS.indexOf(currentQuarter(today).start))
  const quarter = quarterAt(index, today)
  return (
    <Card title={`Bilan ${quarter.label} 2027`} action={<div className="flex gap-1">{QUARTER_STARTS.map((s, i) => <Btn key={s} variant={i === index ? 'primary' : 'soft'} aria-pressed={i === index} onClick={() => setIndex(i)}>T{i + 1}</Btn>)}</div>}>
      <QuarterReview key={quarter.key} quarter={quarter} />
    </Card>
  )
}
