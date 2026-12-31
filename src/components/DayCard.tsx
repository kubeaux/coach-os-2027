// Statut : score du jour, Top 3 et prochaine action Classe Libre.
import type { ReactNode } from 'react'
import { Clapperboard, Target, X } from 'lucide-react'
import type { TabId } from '../types'
import { useDb } from '../lib/store'
import { todayStr } from '../lib/dates'
import { dayScore, isActive, isAutoDone, isChecked, checkValue, top3Count, withValue } from '../lib/habits'
import { countdown, currentRound, nextAction, roundDate } from '../lib/classeLibre'
import { hasFlorent } from '../lib/schedule'
import { CheckBox } from './HabitsPanel'
import TaskSyncBadge from './TaskSyncBadge'
import { useTaskToggle } from '../lib/taskSync'
import { Btn, Card, inputCls } from './ui'

export default function DayCard({ goTab }: { goTab: (t: TabId) => void }) {
  const { db, update } = useDb()
  const checkTask = useTaskToggle()
  const today = todayStr()
  const score = dayScore(db, today)
  const tasks = db.tasks.filter((t) => t.top3 === today)
  const quests = db.quests.filter((q) => q.top3 === today)
  const round = currentRound(db, today)
  // La carte n'apparaît que si le dossier Classe Libre existe vraiment.
  const hasDossier = db.studies.some((s) => s.title.includes('Classe Libre')) || Object.keys(db.actingLab.dossier).length > 0 || Object.keys(db.actingLab.rounds).length > 0

  const freeTasks = db.tasks.filter((t) => !t.done && t.top3 !== today)
  const freeQuests = db.quests.filter((q) => q.status !== 'archived' && q.top3 !== today && isActive(q, today))
  const pick = (value: string) => {
    const [kind, id] = [value.slice(0, 1), value.slice(2)]
    update((d) =>
      kind === 't'
        ? { ...d, tasks: d.tasks.map((t) => (t.id === id ? { ...t, top3: today } : t)) }
        : { ...d, quests: d.quests.map((q) => (q.id === id ? { ...q, top3: today } : q)) },
    )
  }
  const remove = (kind: 'tasks' | 'quests', id: string) => update((d) => ({ ...d, [kind]: d[kind].map((x) => (x.id === id ? { ...x, top3: undefined } : x)) }))

  const line = (key: string, on: boolean, title: string, check: () => void, drop: () => void, badge?: ReactNode) => (
    <li key={key} className="flex items-center gap-2 py-1.5">
      <CheckBox on={on} onClick={check} label={title} />
      <span className="min-w-0 flex-1 text-sm"><span className={on ? 'line-through opacity-60' : ''}>{title}</span>{badge}</span>
      <button aria-label={`Retirer ${title} du Top 3`} className="muted rounded-lg p-1" onClick={drop}><X size={13} /></button>
    </li>
  )

  return (
    <Card title="Aujourd’hui" icon={<Target size={20} />} action={<span className="font-editorial text-3xl" title="Score du jour : habitudes quotidiennes et Top 3">{score === null ? '—' : `${score} %`}</span>}>
      <div className="h-2 overflow-hidden rounded-full bg-black/10 dark:bg-white/10" role="progressbar" aria-label="Score du jour" aria-valuemin={0} aria-valuemax={100} aria-valuenow={score ?? 0}>
        <div className="h-full rounded-full bg-sky-500 transition-all" style={{ width: `${score ?? 0}%` }} />
      </div>

      <h3 className="muted mt-3 text-xs font-semibold tracking-widest uppercase">Top 3 du jour</h3>
      <ul>
        {tasks.map((t) => line(t.id, t.done, t.title, () => checkTask(t, !t.done), () => remove('tasks', t.id), <TaskSyncBadge task={t} />))}
        {quests.map((q) => {
          const on = isChecked(db, q, today)
          return line(q.id, on, q.title, () => { if (!isAutoDone(db, q, today)) { const v = on ? 0 : checkValue(q); update((d) => ({ ...d, quests: d.quests.map((x) => (x.id === q.id ? withValue(x, today, v) : x)) })) } }, () => remove('quests', q.id))
        })}
      </ul>
      {top3Count(db, today) < 3 && (
        <select className={inputCls} value="" aria-label="Ajouter au Top 3" onChange={(e) => e.target.value && pick(e.target.value)}>
          <option value="">{freeTasks.length || freeQuests.length ? 'Ajouter au Top 3…' : 'Crée une tâche ou une quête pour la choisir ici'}</option>
          {freeTasks.length > 0 && <optgroup label="Tâches">{freeTasks.map((t) => <option key={t.id} value={`t:${t.id}`}>{t.title}</option>)}</optgroup>}
          {freeQuests.length > 0 && <optgroup label="Quêtes">{freeQuests.map((q) => <option key={q.id} value={`q:${q.id}`}>{q.title}</option>)}</optgroup>}
        </select>
      )}

      {hasDossier && round && (
        <div className="mt-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3">
          <p className="flex items-center gap-2 text-sm font-semibold"><Clapperboard size={15} /> Classe Libre · {round.title} <span className="ml-auto">{countdown(today, roundDate(db, round.n))}</span></p>
          <p className="mt-1 text-sm">{nextAction(db, round.n)}</p>
          <Btn variant="ghost" className="mt-1" onClick={() => goTab('projets')}>Ouvrir le dossier</Btn>
        </div>
      )}
      {hasFlorent(db, today) && <p className="muted mt-2 text-xs">Cours Florent ce soir, 19h30 – 22h30.{db.dayModes[today]?.mode === 'rouge' ? ' Journée rouge : repos vocal, préviens ton cours si besoin.' : ''}</p>}
    </Card>
  )
}
