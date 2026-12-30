import { useState } from 'react'
import { Check, Pin, Plus, Smartphone, Trash2 } from 'lucide-react'
import type { DayPeriod, Pillar, Quest, Task } from '../types'
import { useDb } from '../lib/store'
import { fmtLong, fmtShort, todayStr } from '../lib/dates'
import { uid } from '../lib/calc'
import { PILLARS, totalXp, xpEvents } from '../lib/hunter'
import { parseQuickAdd, type Parsed } from '../lib/quickAdd'
import { SyncButton } from '../components/RemindersPanel'
import { Btn, Card, Empty, Field, PageTitle, inputCls } from '../components/ui'

const PERIODS: { id: DayPeriod; label: string }[] = [
  { id: 'matin', label: 'Matin' },
  { id: 'aprem', label: 'Après-midi' },
  { id: 'soir', label: 'Soir' },
]
const MAX_PINS = 5

const SUGGESTIONS: [string, Pillar, number][] = [
  ['10 min de mobilité', 'corps', 15],
  ['Préparer une source de protéines', 'nutrition', 10],
  ['30 min de travail d’acteur', 'acting', 30],
  ['20 min de lecture', 'etudes', 20],
  ['Noter mes dépenses du jour', 'finances', 10],
]

const pillarLabel = (p: Pillar) => PILLARS.find((x) => x.id === p)?.label ?? p

function CheckBox({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button
      role="checkbox" aria-checked={on} aria-label={label} onClick={onClick}
      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border-2 ${on ? 'border-sky-500 bg-sky-500 text-white' : 'border-slate-300 dark:border-slate-600'}`}
    >
      {on && <Check size={14} />}
    </button>
  )
}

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

export default function QuestsTab() {
  const { db, update } = useDb()
  const today = todayStr()
  const [newQuest, setNewQuest] = useState('')
  const [questPillar, setQuestPillar] = useState<Pillar>('corps')
  const [pinError, setPinError] = useState('')
  const quests = db.quests.filter((q) => q.active).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned))
  const pinned = quests.filter((q) => q.pinned)
  // Du jour : sans date, ou échéance atteinte ; les faites un autre jour sortent. Le futur est dans le Calendrier.
  const tasks = db.tasks.filter((t) => (t.done ? t.doneAt?.slice(0, 10) === today : !t.dueDate || t.dueDate <= today))
  const later = db.tasks.filter((t) => !t.done && t.dueDate && t.dueDate > today).sort((a, b) => a.dueDate!.localeCompare(b.dueDate!))
  const xp = totalXp(xpEvents(db, today))

  const make = (title: string, pillar: Pillar, xpReward: number): Quest => ({ id: uid(), title, pillar, xpReward, recurrence: 'quotidienne', completedDates: [], active: true, createdAt: today })
  const setQuest = (id: string, patch: (q: Quest) => Partial<Quest>) => update((d) => ({ ...d, quests: d.quests.map((q) => (q.id === id ? { ...q, ...patch(q) } : q)) }))
  // Valeur visée explicite : si la modification est rejouée après une synchro iPhone, elle ne s'inverse pas.
  const checkQuest = (id: string, done: boolean) =>
    setQuest(id, (q) => ({ completedDates: done ? [...new Set([...q.completedDates, today])] : q.completedDates.filter((x) => x !== today) }))
  const checkTask = (id: string, done: boolean) =>
    update((d) => ({ ...d, tasks: d.tasks.map((t) => (t.id !== id ? t : { ...t, done, doneAt: done ? today : undefined, updatedAt: new Date().toISOString() })) }))
  const removeTask = (task: Task) =>
    update((d) => ({
      ...d,
      tasks: d.tasks.filter((t) => t.id !== task.id),
      // Sans ça, la prochaine synchro réimporterait le rappel.
      remindersSettings: task.externalId ? { ...d.remindersSettings, ignoredIds: [...(d.remindersSettings.ignoredIds ?? []), task.externalId] } : d.remindersSettings,
    }))
  const pin = (q: Quest) => {
    if (!q.pinned && pinned.length >= MAX_PINS) return setPinError(`${MAX_PINS} quêtes prioritaires au maximum : désépingle-en une d’abord.`)
    setPinError('')
    setQuest(q.id, () => ({ pinned: !q.pinned }))
  }

  const iconBtn = 'rounded-lg p-1 text-slate-500 hover:bg-black/5 dark:text-slate-400 dark:hover:bg-white/10'

  return (
    <div className="space-y-4">
      <PageTitle title="Quêtes" subtitle={`${fmtLong(today)} · ${xp} XP au total`} />
      <QuickAdd />

      <Card title="Quêtes quotidiennes" action={<span className="muted text-xs">{pinned.length} / {MAX_PINS} épinglées · {quests.filter((q) => q.completedDates.includes(today)).length} / {quests.length} faites</span>}>
        {quests.length === 0 && (
          <Empty>
            Aucune quête pour l’instant.{' '}
            <button className="font-medium underline" onClick={() => update((d) => ({ ...d, quests: [...d.quests, ...SUGGESTIONS.map((s) => make(...s))] }))}>Ajouter 5 quêtes proposées</button>
          </Empty>
        )}
        <ul className="divide-y divide-[color:var(--border-soft)]">
          {quests.map((q) => {
            const done = q.completedDates.includes(today)
            return (
              <li key={q.id} className="flex items-center gap-3 py-2">
                <CheckBox on={done} onClick={() => checkQuest(q.id, !done)} label={q.title} />
                <span className={`min-w-0 flex-1 text-sm ${done ? 'line-through opacity-60' : ''} ${q.pinned ? 'font-semibold' : ''}`}>{q.title}</span>
                <span className="muted text-xs whitespace-nowrap">{pillarLabel(q.pillar)} · {q.xpReward} XP</span>
                <button onClick={() => pin(q)} aria-pressed={!!q.pinned} aria-label={`Épingler ${q.title}`} className={`${iconBtn} ${q.pinned ? '!text-amber-500' : ''}`}><Pin size={14} /></button>
                {/* Désactivée, pas effacée : l'XP déjà gagnée reste. */}
                <button onClick={() => setQuest(q.id, () => ({ active: false, pinned: false }))} aria-label={`Retirer ${q.title}`} className={iconBtn}><Trash2 size={14} /></button>
              </li>
            )
          })}
        </ul>
        {pinError && <p className="mt-2 text-xs text-amber-700 dark:text-amber-300" role="alert">{pinError}</p>}
        <form className="mt-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (newQuest.trim()) update((d) => ({ ...d, quests: [...d.quests, make(newQuest.trim(), questPillar, 20)] })); setNewQuest('') }}>
          <input className={`${inputCls} min-w-[12rem] flex-1`} value={newQuest} onChange={(e) => setNewQuest(e.target.value)} placeholder="Nouvelle quête quotidienne" aria-label="Nouvelle quête quotidienne" maxLength={160} />
          <select className={`${inputCls} !w-auto`} value={questPillar} onChange={(e) => setQuestPillar(e.target.value as Pillar)} aria-label="Pilier de la quête">{PILLARS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
          <Btn type="submit"><Plus size={15} /> Ajouter</Btn>
        </form>
      </Card>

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
                      <CheckBox on={t.done} onClick={() => checkTask(t.id, !t.done)} label={t.title} />
                      <span className={`min-w-0 flex-1 text-sm ${t.done ? 'line-through opacity-60' : ''}`}>
                        {t.title}
                        <span className="muted block text-xs">
                          {t.xpReward} XP{t.dueTime ? ` · ${t.dueTime}` : ''}{t.dueDate && t.dueDate < today && !t.done ? ` · en retard (${fmtShort(t.dueDate)})` : ''}
                          {t.syncToPhone ? <Smartphone size={11} className="ml-1 inline" aria-label="Synchronisée avec l’iPhone" /> : null}
                        </span>
                      </span>
                      {!t.syncToPhone && !t.externalId && !t.done && (
                        <button className={iconBtn} aria-label={`Envoyer ${t.title} sur l’iPhone`} onClick={() => update((d) => ({ ...d, tasks: d.tasks.map((x) => (x.id === t.id ? { ...x, syncToPhone: true } : x)) }))}><Smartphone size={14} /></button>
                      )}
                      <button onClick={() => removeTask(t)} aria-label={`Supprimer ${t.title}`} className={iconBtn}><Trash2 size={14} /></button>
                    </li>
                  ))}
                </ul>
                {!list.length && <p className="muted py-2 text-sm">Rien de prévu.</p>}
              </section>
            )
          })}
        </div>
        {later.length > 0 && <p className="muted mt-3 text-xs">{later.length} tâche(s) à venir, visibles dans le Calendrier. Prochaine : {later[0].title} ({fmtShort(later[0].dueDate!)}).</p>}
      </Card>
    </div>
  )
}
