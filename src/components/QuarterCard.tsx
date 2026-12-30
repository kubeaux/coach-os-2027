// Cycle de 12 semaines : 3 objectifs au plus, reliés au bloc, aux checkpoints ou aux objectifs 2027,
// puis un seul bilan de fin (checkpoints du trimestre + objectifs du suivant).
import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import type { Db, Quarter, QuarterGoal } from '../types'
import { useDb } from '../lib/store'
import { fmtShort, todayStr } from '../lib/dates'
import { fmt, goalValue, uid, weekOf } from '../lib/calc'
import { TESTS, testOf } from '../lib/RankEngine'
import { QUARTER_STARTS, currentQuarter, quarterAt, quarterBadge, type QuarterInfo } from '../lib/schedule'
import { Btn, Card, Field, inputCls } from './ui'

const EMPTY: Quarter = { goals: [] }

/** Où en est l'élément relié. */
function linkStatus(db: Db, link: string | undefined, today: string): string {
  if (!link) return ''
  if (link === 'bloc') {
    const w = weekOf(today, db.settings.blockStart)
    return w === 0 ? 'Bloc pas encore démarré' : `Bloc : semaine ${Math.min(w, db.settings.blockWeeks)} / ${db.settings.blockWeeks}`
  }
  const [kind, id] = link.split(/:(.*)/)
  if (kind === 'test') {
    const last = db.checkpoints.filter((c) => c.testId === id).sort((a, b) => b.date.localeCompare(a.date))[0]
    return last ? `Dernier test : ${fmt(last.value, 1)} ${last.unit}${last.rank ? ` · rang ${last.rank}` : ''} (${fmtShort(last.date)})` : 'Aucun test enregistré'
  }
  const goal = db.goals2027.find((g) => g.id === id)
  if (!goal) return ''
  const value = goalValue(db, goal)
  return `${value === null ? '—' : fmt(value, 1)} / ${fmt(goal.target, 1)} ${goal.unit}`
}

function Goals({ quarter }: { quarter: QuarterInfo }) {
  const { db, update } = useDb()
  const today = todayStr()
  const [title, setTitle] = useState('')
  const goals = db.quarters[quarter.key]?.goals ?? []
  const set = (fn: (l: QuarterGoal[]) => QuarterGoal[]) =>
    update((d) => {
      const q = d.quarters[quarter.key] ?? EMPTY
      return { ...d, quarters: { ...d.quarters, [quarter.key]: { ...q, goals: fn(q.goals) } } }
    })

  return (
    <>
      <ul className="space-y-2">
        {goals.map((g) => (
          <li key={g.id} className="flex flex-wrap items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-sky-500" checked={g.done} aria-label={`Atteint : ${g.title}`} onChange={(e) => { const done = e.target.checked; set((l) => l.map((x) => (x.id === g.id ? { ...x, done } : x))) }} />
            <span className={`min-w-[10rem] flex-1 ${g.done ? 'line-through opacity-60' : ''}`}>{g.title}<span className="muted block text-xs">{linkStatus(db, g.link, today)}</span></span>
            <select className={`${inputCls} !w-52`} aria-label={`Relier ${g.title}`} value={g.link ?? ''} onChange={(e) => { const link = e.target.value || undefined; set((l) => l.map((x) => (x.id === g.id ? { ...x, link } : x))) }}>
              <option value="">Non relié</option>
              <option value="bloc">Bloc d’entraînement</option>
              <optgroup label="Checkpoints">{TESTS.map((t) => <option key={t.id} value={`test:${t.id}`}>{t.label}</option>)}</optgroup>
              {db.goals2027.length > 0 && <optgroup label="Objectifs 2027">{db.goals2027.map((x) => <option key={x.id} value={`goal:${x.id}`}>{x.title}</option>)}</optgroup>}
            </select>
            <button aria-label={`Retirer ${g.title}`} className="muted rounded-lg p-1" onClick={() => set((l) => l.filter((x) => x.id !== g.id))}><X size={14} /></button>
          </li>
        ))}
      </ul>
      {goals.length < 3 && (
        <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); const t = title.trim(); if (t) set((l) => [...l, { id: uid(), title: t, done: false }].slice(0, 3)); setTitle('') }}>
          <input className={inputCls} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder={`Objectif majeur ${goals.length + 1} sur 3`} aria-label={`Nouvel objectif du trimestre ${quarter.label}`} />
          <Btn type="submit" aria-label="Ajouter l’objectif"><Plus size={14} /></Btn>
        </form>
      )}
    </>
  )
}

export function QuarterReview({ quarter }: { quarter: QuarterInfo }) {
  const { db, update } = useDb()
  const today = todayStr()
  const review = db.quarters[quarter.key]?.review
  const index = QUARTER_STARTS.indexOf(quarter.start)
  const next = index < 3 ? quarterAt(index + 1, today) : null
  const tests = db.checkpoints.filter((c) => c.date >= quarter.start && c.date <= quarter.end)
  const goals = db.quarters[quarter.key]?.goals ?? []
  const save = (patch: { worked?: string; blockers?: string; priority?: string }) =>
    update((d) => {
      const q = d.quarters[quarter.key] ?? EMPTY
      const metrics: [string, string][] = [['Objectifs atteints', `${q.goals.filter((g) => g.done).length} / ${q.goals.length}`], ['Checkpoints passés', String(tests.length)]]
      return { ...d, quarters: { ...d.quarters, [quarter.key]: { ...q, review: { worked: '', blockers: '', priority: '', ...q.review, ...patch, metrics, savedAt: today } } } }
    })
  const questions = [['worked', 'Qu’est-ce qui a fonctionné ?'], ['blockers', 'Qu’est-ce qui a bloqué ?'], ['priority', 'La priorité du trimestre suivant']] as const

  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-sm font-semibold">Checkpoints du {quarter.label}</h3>
        {!tests.length ? <p className="muted text-sm">Aucun test sur ce trimestre : passe-les dans Corps › Checkpoints.</p> : (
          <ul className="text-sm">{tests.map((c, i) => <li key={i}>{testOf(c.testId)?.label ?? c.testId} : {fmt(c.value, 1)} {c.unit}{c.rank ? ` · rang ${c.rank}` : ''} <span className="muted">({fmtShort(c.date)})</span></li>)}</ul>
        )}
        <p className="muted text-xs">{goals.filter((g) => g.done).length} objectif(s) atteint(s) sur {goals.length}.</p>
      </div>
      {questions.map(([k, label]) => (
        <Field key={k} label={label}>
          <textarea className={inputCls} rows={2} key={review?.[k] ?? ''} defaultValue={review?.[k] ?? ''} onBlur={(e) => e.target.value !== (review?.[k] ?? '') && save({ [k]: e.target.value })} />
        </Field>
      ))}
      {next && (
        <div>
          <h3 className="mb-2 text-sm font-semibold">Objectifs du {next.label}</h3>
          <Goals quarter={next} />
        </div>
      )}
    </div>
  )
}

export default function QuarterCard() {
  const today = todayStr()
  const quarter = currentQuarter(today)
  const [review, setReview] = useState(false)
  return (
    <Card title={quarterBadge(quarter)} action={<Btn variant="ghost" onClick={() => setReview(!review)}>{review ? 'Fermer le bilan' : 'Bilan du trimestre'}</Btn>}>
      <div className="mb-3 h-2 overflow-hidden rounded-full bg-black/10 dark:bg-white/10" role="progressbar" aria-label="Avancée du trimestre" aria-valuemin={0} aria-valuemax={12} aria-valuenow={Math.min(12, quarter.week)}>
        <div className="h-full rounded-full bg-amber-500" style={{ width: `${(Math.min(12, quarter.week) / 12) * 100}%` }} />
      </div>
      {quarter.week >= 12 && !review && <p className="mb-2 text-sm">C’est le moment du bilan de trimestre.</p>}
      {review ? <QuarterReview quarter={quarter} /> : <Goals quarter={quarter} />}
    </Card>
  )
}
