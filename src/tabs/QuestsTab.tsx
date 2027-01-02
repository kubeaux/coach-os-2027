import { useState } from 'react'
import { Plus, Smartphone, Star, Trash2 } from 'lucide-react'
import type { DayPeriod, Pillar, TabId, Task } from '../types'
import { useDb } from '../lib/store'
import { fmtLong, fmtShort, todayStr } from '../lib/dates'
import { uid } from '../lib/calc'
import { PILLARS, totalXp, xpEvents } from '../lib/hunter'
import { parseQuickAdd, type Parsed } from '../lib/quickAdd'
import { SyncButton } from '../components/RemindersPanel'
import TaskSyncBadge from '../components/TaskSyncBadge'
import { useTaskToggle } from '../lib/taskSync'
import HabitsPanel, { CheckBox } from '../components/HabitsPanel'
import { ActingQuestCard } from '../components/ActingCommon'
import SkinBlocks from '../components/SkinBlocks'
import DayPlanCard from '../components/DayPlanCard'
import HaradaBoard from '../components/HaradaBoard'
import HaradaCompass from '../components/HaradaCompass'
import { ritualDue } from '../lib/harada'
import HaradaJournal from '../components/HaradaJournal'
import { top3Count } from '../lib/habits'
import { Btn, Card, Field, PageTitle, inputCls } from '../components/ui'

const VIEWS = [{ id: 'jour', label: 'Mon jour' }, { id: 'boussole', label: 'Boussole 2027' }, { id: 'grille', label: 'Grille 81' }, { id: 'carnet', label: 'Carnet & Revues' }] as const

const PERIODS: { id: DayPeriod; label: string }[] = [
  { id: 'matin', label: 'Matin' },
  { id: 'aprem', label: 'Après-midi' },
  { id: 'soir', label: 'Soir' },
]
function QuickAdd() {
  const { update } = useDb()
  const today = todayStr()
  const [text, setText] = useState('')
  const [edit, setEdit] = useState<Partial<Parsed>>({})
  const [toPhone, setToPhone] = useState(false)
  const p: Parsed = { ...parseQuickAdd(text, today), ...edit }

  const add = () => {
    if (!p.title) return
    const task: Task = {
      id: uid(), title: p.title, period: p.period, pillar: p.pillar, xpReward: p.xpReward, done: false, updatedAt: new Date().toISOString(),
      ...(p.dueDate ? { dueDate: p.dueDate } : {}),
      ...(p.dueDate && p.dueTime ? { dueTime: p.dueTime } : {}),
      ...(toPhone ? { syncToPhone: true } : {}),
    }
    update((d) => ({ ...d, tasks: [...d.tasks, task] }))
    setText('')
    setEdit({})
  }

  return (
    <Card>
      <form onSubmit={(e) => { e.preventDefault(); add() }}>
        <input
          className={`${inputCls} !py-3 !text-base`} value={text} maxLength={200} aria-label="Ajout rapide"
          onChange={(e) => { setText(e.target.value); setEdit({}) }}
          placeholder="Tape comme tu le penses… « Séance Push demain 18h #sport »"
        />
        {text.trim() && (
          <div className="mt-3 grid items-end gap-2 sm:grid-cols-6" aria-label="Aperçu avant validation">
            <div className="sm:col-span-2"><Field label="Titre"><input className={inputCls} value={p.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></Field></div>
            <Field label="Date"><input type="date" className={inputCls} value={p.dueDate ?? ''} onChange={(e) => setEdit({ ...edit, dueDate: e.target.value || undefined })} /></Field>
            <Field label={p.dueTime ? `Moment (${p.dueTime})` : 'Moment'}>
              <select className={inputCls} value={p.period} onChange={(e) => setEdit({ ...edit, period: e.target.value as DayPeriod })}>{PERIODS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
            </Field>
            <Field label="Pilier">
              <select className={inputCls} value={p.pillar} onChange={(e) => setEdit({ ...edit, pillar: e.target.value as Pillar })}>{PILLARS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
            </Field>
            <Field label="XP">
              <select className={inputCls} value={p.xpReward} onChange={(e) => setEdit({ ...edit, xpReward: Number(e.target.value) })}>{[10, 20, 30, 50].map((n) => <option key={n}>{n}</option>)}</select>
            </Field>
            <label className="flex items-center gap-2 text-sm sm:col-span-4">
              <input type="checkbox" className="h-4 w-4 accent-sky-500" checked={toPhone} onChange={(e) => setToPhone(e.target.checked)} /> Envoyer aussi sur l’iPhone (Rappels)
            </label>
            <Btn type="submit" variant="primary" className="sm:col-span-2" disabled={!p.title}><Plus size={15} /> Ajouter</Btn>
          </div>
        )}
      </form>
    </Card>
  )
}

export default function QuestsTab({ goTab }: { goTab: (t: TabId) => void }) {
  const { db, update } = useDb()
  const today = todayStr()
  const [view, setView] = useState<(typeof VIEWS)[number]['id']>('jour')
  // Du jour : sans date, ou échéance atteinte ; les faites un autre jour sortent. Le futur est dans le Calendrier.
  const tasks = db.tasks.filter((t) => (t.done ? t.doneAt?.slice(0, 10) === today : !t.dueDate || t.dueDate <= today))
  const later = db.tasks.filter((t) => !t.done && t.dueDate && t.dueDate > today).sort((a, b) => a.dueDate!.localeCompare(b.dueDate!))
  const xp = totalXp(xpEvents(db, today))

  const checkTask = useTaskToggle()
  const removeTask = (task: Task) =>
    update((d) => ({
      ...d,
      tasks: d.tasks.filter((t) => t.id !== task.id),
      // Sans ça, la prochaine synchro réimporterait le rappel.
      remindersSettings: task.externalId ? { ...d.remindersSettings, ignoredIds: [...(d.remindersSettings.ignoredIds ?? []), task.externalId] } : d.remindersSettings,
    }))
  const iconBtn = 'rounded-lg p-1 text-slate-500 hover:bg-black/5 dark:text-slate-400 dark:hover:bg-white/10'

  return (
    <div className="space-y-4">
      <PageTitle title="Quêtes" subtitle={`${fmtLong(today)} · ${xp} XP au total`} />
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Vue des quêtes">
        {VIEWS.map((v) => (
          <button key={v.id} aria-pressed={view === v.id} onClick={() => setView(v.id)} className={`rounded-full border px-3 py-1.5 text-sm font-medium ${view === v.id ? 'border-emerald-600 bg-emerald-500/15' : 'border-[color:var(--border-soft)]'}`}>
            {v.label}
          </button>
        ))}
      </div>
      {view === 'boussole' && <HaradaCompass />}
      {view === 'grille' && <HaradaBoard />}
      {view === 'carnet' && <HaradaJournal />}
      {view === 'jour' && <>
      {ritualDue(db, today) && (
        <button onClick={() => setView('carnet')} className="w-full rounded-2xl border border-emerald-600 bg-emerald-500/15 px-4 py-3 text-left text-sm font-medium">
          Rituel du dimanche : revue de la semaine, planning et épingles (10 min) →
        </button>
      )}
      <QuickAdd />

      <DayPlanCard goTab={goTab} />

      <ActingQuestCard onOpen={() => goTab('projets')} />

      <HabitsPanel />

      <Card title="À faire aujourd’hui" action={<SyncButton />}>
        <div className="grid gap-4 md:grid-cols-3">
          {PERIODS.map((p) => {
            const list = tasks.filter((t) => t.period === p.id)
            return (
              <section key={p.id}>
                <h3 className="muted text-xs font-semibold tracking-widest uppercase">{p.label}</h3>
                <ul className="divide-y divide-[color:var(--border-soft)]">
                  {list.map((t) => (
                    <li key={t.id} className="flex items-center gap-2 py-2">
                      <CheckBox on={t.done} onClick={() => checkTask(t, !t.done)} label={t.title} />
                      <span className="min-w-0 flex-1 text-sm">
                        <span className={`block ${t.done ? 'line-through opacity-60' : ''}`}>
                        {t.title}
                        <span className="muted block text-xs">
                          {t.xpReward} XP{t.dueTime ? ` · ${t.dueTime}` : ''}{t.dueDate && t.dueDate < today && !t.done ? ` · en retard (${fmtShort(t.dueDate)})` : ''}
                          {t.syncToPhone ? <Smartphone size={11} className="ml-1 inline" aria-label="Synchronisée avec l’iPhone" /> : null}
                        </span>
                        </span>
                        <TaskSyncBadge task={t} />
                      </span>
                      {!t.syncToPhone && !t.externalId && !t.done && (
                        <button className={iconBtn} aria-label={`Envoyer ${t.title} sur l’iPhone`} onClick={() => update((d) => ({ ...d, tasks: d.tasks.map((x) => (x.id === t.id ? { ...x, syncToPhone: true } : x)) }))}><Smartphone size={14} /></button>
                      )}
                      <button className={`${iconBtn} ${t.top3 === today ? '!text-amber-500' : ''}`} aria-pressed={t.top3 === today} aria-label={`Top 3 : ${t.title}`} title="Top 3 du jour" disabled={t.top3 !== today && top3Count(db, today) >= 3}
                        onClick={() => update((d) => ({ ...d, tasks: d.tasks.map((x) => (x.id === t.id ? { ...x, top3: x.top3 === today ? undefined : today } : x)) }))}><Star size={14} /></button>
                      <button onClick={() => removeTask(t)} aria-label={`Supprimer ${t.title}`} className={iconBtn}><Trash2 size={14} /></button>
                    </li>
                  ))}
                </ul>
                {!list.length && <p className="muted py-2 text-sm">Rien de prévu.</p>}
              </section>
            )
          })}
        </div>
        <SkinBlocks />
        {later.length > 0 && <p className="muted mt-3 text-xs">{later.length} tâche(s) à venir, visibles dans le Calendrier. Prochaine : {later[0].title} ({fmtShort(later[0].dueDate!)}).</p>}
      </Card>
      </>}
    </div>
  )
}
