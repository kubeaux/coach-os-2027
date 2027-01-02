// Mode de la journée (vert / orange / rouge, choisi à la main) et plan de 3 à 5 quêtes.
import { useMemo } from 'react'
import { ListChecks } from 'lucide-react'
import type { DayMode, TabId } from '../types'
import { useDb } from '../lib/store'
import { todayStr } from '../lib/dates'
import { remindersSync } from '../lib/api'
import { applyReminderCheck, dayPlan, hiddenPins, type PlanEntry } from '../lib/dayPlan'
import { MAX_PINS, bump, check, doneOn, needsComeback, pinnedCount, weekItems } from '../lib/harada'
import { bumpDay } from '../lib/habits'
import { dayMode } from '../lib/hunter'
import { wardrobeSummary } from '../lib/wardrobe'
import { useTaskToggle } from '../lib/taskSync'
import DailyQuest from './DailyQuest'
import { CheckBox, Counter } from './HabitsPanel'
import { Btn, Card, inputCls } from './ui'

const MODES: { id: DayMode; label: string; help: string; on: string }[] = [
  { id: 'vert', label: 'Vert', help: 'Journée normale.', on: 'border-emerald-500 bg-emerald-500/15' },
  { id: 'orange', label: 'Orange', help: 'Fatigue ou mauvaise nuit : version courte, pas de record.', on: 'border-amber-500 bg-amber-500/15' },
  { id: 'rouge', label: 'Rouge', help: 'Symptôme, mal de gorge, maladie ou blessure : repos, repos vocal, série protégée.', on: 'border-rose-500 bg-rose-500/15' },
]

export default function DayPlanCard({ goTab }: { goTab?: (t: TabId) => void }) {
  const { db, update, settle, refresh } = useDb()
  const checkTask = useTaskToggle()
  const today = todayStr()
  const mode = dayMode(db, today)
  const motif = db.dayModes[today]?.motif ?? ''
  const plan = dayPlan(db, today)
  const hidden = hiddenPins(db, today, plan)
  const week = weekItems(db, today, mode)
  const pins = pinnedCount(db.harada)
  // Recalculée seulement si la garde-robe ou la palette changent (pas à chaque case cochée).
  const tenue = useMemo(() => wardrobeSummary(db, today), [db.wardrobe, db.lookAndSkincare.profile, db.weekTypes, today])

  const setDay = (next: DayMode, reason = motif) => {
    update((d) => {
      const dayModes = { ...d.dayModes }
      if (next === 'vert') delete dayModes[today]
      else dayModes[today] = { mode: next, ...(reason ? { motif: reason } : {}) }
      return { ...d, dayModes }
    })
    // Entrer ou sortir du rouge retire ou remet les rappels tout de suite, sans attendre la synchro horaire.
    if ((next === 'rouge') !== (mode === 'rouge')) void settle().then(remindersSync).catch(() => {}).finally(() => refresh())
  }

  const toggle = (e: PlanEntry) => {
    if (e.kind === 'harada') return update((d) => check(d, e.id, today, !e.done))
    const task = e.kind === 'task' ? db.tasks.find((t) => t.id === e.id) : undefined
    if (task) return checkTask(task, !task.done)
    update((d) => applyReminderCheck(d, today, e.id, !e.done))
  }
  const link: Partial<Record<PlanEntry['kind'], TabId>> = { training: 'live', acting: 'projets' }

  return (
    <Card title="Plan du jour" icon={<ListChecks size={20} />}>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Mode de la journée">
        {MODES.map((m) => (
          <button key={m.id} aria-pressed={mode === m.id} title={m.help} onClick={() => setDay(m.id)} className={`rounded-full border px-3 py-1 text-sm font-medium ${mode === m.id ? m.on : 'border-[color:var(--border-soft)]'}`}>
            {m.label}
          </button>
        ))}
      </div>
      <p className="muted mt-1 text-xs">{MODES.find((m) => m.id === mode)!.help}{mode === 'rouge' && ' Si un symptôme persiste ou s’aggrave, consulte.'}</p>
      {mode !== 'vert' && (
        <input className={`${inputCls} mt-2`} aria-label="Motif (facultatif)" placeholder="Motif (facultatif)" maxLength={120} value={motif} onChange={(e) => setDay(mode, e.target.value)} />
      )}
      {needsComeback(db, today) && <p className="mt-2 rounded-xl border border-[color:var(--border-soft)] px-3 py-2 text-sm">1 loupé est humain — reprends au prochain créneau.</p>}
      <DailyQuest />
      <ul className="mt-2">
        {plan.map((e) => (
          <li key={`${e.kind}:${e.id}`} className="flex items-center gap-2 py-1.5">
            {e.kind === 'quest' || e.kind === 'task' || e.kind === 'skin' || e.kind === 'epargne' || e.kind === 'harada' ? <CheckBox on={e.done} label={e.title} onClick={() => toggle(e)} /> : <span className="w-6 shrink-0 text-center" aria-hidden>{e.done ? '✓' : '•'}</span>}
            <span className="min-w-0 flex-1 text-sm">
              <span className={e.done ? 'line-through opacity-60' : ''}>{e.title}</span>
              {e.hint && <span className="block text-xs text-amber-700 dark:text-amber-300">Version courte : {e.hint}</span>}
              <span className="muted block text-xs">{e.when} · {e.xp} XP · {e.pillarLabel}</span>
            </span>
            {goTab && link[e.kind] && <Btn variant="ghost" onClick={() => goTab(link[e.kind]!)}>Ouvrir</Btn>}
          </li>
        ))}
      </ul>
      {!plan.length && <p className="muted text-sm">Rien de prévu : ajoute une quête ou une tâche.</p>}
      {hidden.length > 0 && (
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer font-medium text-amber-700 dark:text-amber-300">{hidden.length} épingle(s) masquée(s) : le plan est plein</summary>
          <ul className="mt-1">
            {hidden.map((a) => (
              <li key={a.id} className="flex items-center gap-2 py-1">
                <CheckBox on={doneOn(db, a, today)} label={a.title} onClick={() => update((d) => check(d, a.id, today, !doneOn(d, a, today)))} />
                <span className="min-w-0 flex-1">{a.title}{mode === 'orange' && a.minVersion && <span className="block text-xs text-amber-700 dark:text-amber-300">Version courte : {a.minVersion}</span>}</span>
                {a.cueTime && <span className="muted text-xs">{a.cueTime}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {week.length > 0 && (
        <div className="mt-3 border-t border-[color:var(--border-soft)] pt-2">
          <p className="muted text-xs font-semibold tracking-widest uppercase">Cette semaine</p>
          <ul>
            {week.map((w) => (
              <li key={`${w.kind}:${w.id}`} className="flex items-center gap-2 py-1 text-sm">
                <span className="min-w-0 flex-1">{w.title}{w.hint && <span className="block text-xs text-amber-700 dark:text-amber-300">Version courte : {w.hint}</span>}</span>
                <Counter count={w.count} target={w.target} label={w.title} buttons={w.buttons}
                  onStep={(delta) => update((d) => (w.kind === 'action' ? bump(d, w.id, today, delta) : { ...d, quests: d.quests.map((q) => (q.id === w.id ? bumpDay(q, today, delta) : q)) }))} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {pins > MAX_PINS && <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">{pins} actions épinglées : au-delà de {MAX_PINS}, la semaine se disperse.</p>}
      {tenue && (
        <p className="muted mt-2 text-xs">
          {tenue.ligne}
          {tenue.alertes.filter((a) => /pluie|sac/i.test(a) && !/inconnue/.test(a)).map((a) => <span key={a} className="block text-amber-700 dark:text-amber-300">{a}</span>)}
        </p>
      )}
    </Card>
  )
}
