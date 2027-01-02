// Rituel du dimanche : revue de la semaine, tâches à solder, semaine à venir, épingles. Un seul écran.
import { useState } from 'react'
import type { HaradaAction, Task, WeekType } from '../types'
import { useDb } from '../lib/store'
import { addDays, fmtLong, fmtShort, range, todayStr } from '../lib/dates'
import { remindersSync } from '../lib/api'
import { sessionForDate } from '../lib/calc'
import { dayPlan, hiddenPins } from '../lib/dayPlan'
import { mondayOfDay } from '../lib/habits'
import { activeActions, closeRitual, doneOn, isMoney, linkedQuest, ritualWeek, weekCount, weekRate, weekTarget } from '../lib/harada'
import { WEEK_TYPES, weekType } from '../lib/schedule'
import { useTaskToggle } from '../lib/taskSync'
import { CheckBox } from './HabitsPanel'
import { Btn, Card, Field, inputCls } from './ui'

const area = `${inputCls} min-h-16`
const heading = 'muted mt-4 mb-1 text-xs font-semibold tracking-widest uppercase'

export default function SundayRitual() {
  const { db, update, settle, refresh } = useDb()
  const checkTask = useTaskToggle()
  const today = todayStr()
  const { sunday, week, next } = ritualWeek(today)
  const h = db.harada
  const saved = h.reviews.weekly.find((r) => r.week === week)
  const [message, setMessage] = useState('')

  // 1. Revue. Rien d'argent dans ce qui se partage.
  const actions = activeActions(h).filter((a) => !isMoney(db, a))
  const rates = [...h.pillars].filter((p) => p.linkedPillar !== 'finances').sort((a, b) => a.index - b.index).map((p) => ({ name: p.name, rate: weekRate(db, p.id, sunday, actions) }))
  const finished = actions.filter((a) => a.type === 'one_off' && a.doneAt)
  const firstDay = activeActions(h).map((a) => a.createdAt ?? sunday).sort()[0]
  const partial = !!firstDay && firstDay > mondayOfDay(sunday)
  const summary = [
    `Revue ${week}`,
    ...rates.map((r) => `- ${r.name} : ${r.rate === null ? '—' : `${r.rate} %`}`),
    finished.length ? `Terminées, à remplacer : ${finished.map((a) => a.title).join(' ; ')}` : '',
    h.mission.traps.length ? `Pièges à surveiller : ${h.mission.traps.map((t) => t.trap).join(' ; ')}` : '',
  ].filter(Boolean).join('\n')

  const save = (patch: { note?: string; swappedActions?: string }) =>
    update((d) => {
      const old = d.harada.reviews.weekly.find((r) => r.week === week)
      const review = { week, note: '', ...old, ...patch, summary }
      return { ...d, harada: { ...d.harada, reviews: { ...d.harada.reviews, weekly: [...d.harada.reviews.weekly.filter((r) => r.week !== week), review] } } }
    })
  const share = () => {
    const text = [summary, saved?.note, saved?.swappedActions && `Actions remplacées : ${saved.swappedActions}`].filter(Boolean).join('\n')
    navigator.clipboard.writeText(text).then(() => setMessage('Copié : colle-le dans ton message.'), () => setMessage('Copie refusée : sélectionne le texte à la main.'))
  }

  // 2. Tâches non faites jusqu'au dimanche revu.
  const late = db.tasks.filter((t) => !t.done && t.dueDate && t.dueDate <= sunday).sort((a, b) => a.dueDate!.localeCompare(b.dueDate!))
  const move = (task: Task, dueDate: string) =>
    update((d) => ({ ...d, tasks: d.tasks.map((t) => (t.id === task.id ? { ...t, dueDate: dueDate || undefined, updatedAt: new Date().toISOString() } : t)) }))

  // 3. Semaine à venir et échéances des trois prochaines semaines.
  const until = addDays(next, 20)
  const deadlines = [
    ...db.studies.filter((s) => !s.done).map((s) => ({ title: s.title, start: s.start ?? s.due, end: s.due })),
    ...db.actingRoutine.deadlines.map((d) => ({ title: d.title, start: d.start, end: d.end })),
  ]
    .filter((d) => d.end && d.end >= next && d.start <= until)
    .filter((d, i, all) => all.findIndex((x) => x.start === d.start && x.end === d.end) === i)
    .sort((a, b) => a.start.localeCompare(b.start))

  // 4. Épingles.
  const pin = (id: string) => update((d) => ({ ...d, harada: { ...d.harada, actions: d.harada.actions.map((a) => (a.id === id ? { ...a, pinnedThisWeek: !a.pinnedThisWeek } : a)) } }))
  const result = (a: HaradaAction) => {
    if (a.type === 'weekly') return `${weekCount(db, a, sunday)}/${weekTarget(db, a)}`
    if (a.type === 'one_off') return a.doneAt ? 'faite' : 'à faire'
    return `${range(mondayOfDay(sunday), sunday).filter((d) => doneOn(db, a, d)).length}/7 j`
  }
  const row = (a: HaradaAction) => (
    <li key={a.id}>
      <label className="flex items-center gap-2 py-1 text-sm">
        <input type="checkbox" className="h-4 w-4 shrink-0 accent-sky-500" checked={a.pinnedThisWeek} onChange={() => pin(a.id)} />
        <span className="min-w-0 flex-1">{a.title}{linkedQuest(db, a) && <span className="muted"> · {linkedQuest(db, a)!.title}</span>}</span>
        <span className="muted whitespace-nowrap tabular-nums">{result(a)}</span>
      </label>
    </li>
  )
  const pinned = activeActions(h).filter((a) => a.pinnedThisWeek)
  const plan = dayPlan(db, next)
  const hidden = hiddenPins(db, next, plan)

  const finish = async () => {
    update((d) => closeRitual(d, today, summary))
    setMessage('Rituel terminé. Envoi vers l’iPhone…')
    try {
      await settle()
      await remindersSync()
      setMessage('Rituel terminé, rappels à jour.')
    } catch {
      setMessage('Rituel terminé. Les rappels partiront à la prochaine synchro.')
    } finally {
      await refresh()
    }
  }

  return (
    <Card title={`Rituel du dimanche · ${week}`}>
      <h3 className={heading}>1. La semaine écoulée</h3>
      {partial && <p className="muted mb-1 text-xs">Semaine incomplète : ta grille a commencé en cours de route, les taux bas ne veulent rien dire.</p>}
      <pre className="rounded-xl border border-[color:var(--border-soft)] p-3 font-sans text-sm whitespace-pre-wrap">{summary}</pre>
      <div className="mt-2 grid gap-3 md:grid-cols-2">
        <Field label="Ma note : ce qui a bloqué, ma parade lundi"><textarea className={area} maxLength={1000} value={saved?.note ?? ''} onChange={(e) => save({ note: e.target.value })} /></Field>
        <Field label="Actions remplacées"><textarea className={area} maxLength={500} value={saved?.swappedActions ?? ''} onChange={(e) => save({ swappedActions: e.target.value })} /></Field>
      </div>
      <div className="mt-2"><Btn onClick={share}>Copier pour mon mentor</Btn></div>

      <h3 className={heading}>2. Tâches à solder ({late.length})</h3>
      <ul className="divide-y divide-[color:var(--border-soft)]">
        {late.map((t) => (
          <li key={t.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
            <CheckBox on={t.done} onClick={() => checkTask(t, true)} label={t.title} />
            <span className="min-w-[12rem] flex-1">{t.title}<span className="muted block text-xs">prévue le {fmtShort(t.dueDate!)}</span></span>
            {t.externalId ? <span className="muted text-xs">À reporter dans Rappels</span> : (
              <>
                <input type="date" className={`${inputCls} !w-auto`} aria-label={`Reporter : ${t.title}`} min={today} value="" onChange={(e) => e.target.value && move(t, e.target.value)} />
                <Btn onClick={() => move(t, '')}>Sans date</Btn>
              </>
            )}
          </li>
        ))}
      </ul>
      {!late.length && <p className="muted text-sm">Rien en retard.</p>}

      <h3 className={heading}>3. La semaine du {fmtShort(next)}</h3>
      <Field label="Type de semaine">
        <select className={inputCls} value={weekType(db, next)} onChange={(e) => update((d) => ({ ...d, weekTypes: { ...d.weekTypes, [next]: e.target.value as WeekType } }))}>
          {Object.entries(WEEK_TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
      </Field>
      <ul className="mt-2 text-sm">
        {range(next, addDays(next, 6)).map((d) => {
          const items = [sessionForDate(db, d)?.name && `Séance ${sessionForDate(db, d)!.name}`, ...db.tasks.filter((t) => !t.done && t.dueDate === d).map((t) => t.title)].filter(Boolean)
          return <li key={d} className="py-0.5"><span className="font-medium capitalize">{fmtLong(d)}</span><span className="muted"> : {items.join(' · ') || 'libre'}</span></li>
        })}
      </ul>
      {deadlines.length > 0 && (
        <>
          <p className="mt-2 text-sm font-medium">Échéances des 3 prochaines semaines</p>
          <ul className="text-sm">{deadlines.map((d) => <li key={`${d.title}${d.start}`}>{d.title} <span className="muted">· {d.start === d.end ? fmtShort(d.end) : `${fmtShort(d.start)} au ${fmtShort(d.end)}`}</span></li>)}</ul>
        </>
      )}

      <h3 className={heading}>4. Les épingles de la semaine ({pinned.length})</h3>
      <ul>{pinned.map(row)}</ul>
      {h.pillars.map((p) => {
        const others = activeActions(h).filter((a) => a.pillarId === p.id && !a.pinnedThisWeek)
        return others.length > 0 && (
          <details key={p.id} className="text-sm">
            <summary className="cursor-pointer py-1 font-medium">{p.name}</summary>
            <ul>{others.map(row)}</ul>
          </details>
        )
      })}
      <div className="mt-2 rounded-xl border border-[color:var(--border-soft)] p-3 text-sm">
        <p className="font-medium">Aperçu du plan de {fmtLong(next)}</p>
        <ul>{plan.map((e) => <li key={e.id}><span className="muted">{e.when} · </span>{e.title}</li>)}</ul>
        {hidden.length > 0 && <p className="mt-1 text-amber-700 dark:text-amber-300">Sans place dans le plan : {hidden.map((a) => a.title).join(' ; ')}</p>}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Btn variant="primary" onClick={() => void finish()}>Terminer le rituel</Btn>
        <span role="status" className="muted text-xs">{message || (saved?.doneAt ? `Terminé le ${fmtShort(saved.doneAt)}.` : '')}</span>
      </div>
    </Card>
  )
}
