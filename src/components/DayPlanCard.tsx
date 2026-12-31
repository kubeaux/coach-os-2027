// Mode de la journée (vert / orange / rouge, choisi à la main) et plan de 3 à 5 quêtes.
import { useMemo } from 'react'
import { ListChecks } from 'lucide-react'
import type { DayMode, TabId } from '../types'
import { useDb } from '../lib/store'
import { todayStr } from '../lib/dates'
import { applyReminderCheck, dayPlan, type PlanEntry } from '../lib/dayPlan'
import { dayMode } from '../lib/hunter'
import { wardrobeSummary } from '../lib/wardrobe'
import { useTaskToggle } from '../lib/taskSync'
import { CheckBox } from './HabitsPanel'
import { Btn, Card, inputCls } from './ui'

const MODES: { id: DayMode; label: string; help: string; on: string }[] = [
  { id: 'vert', label: 'Vert', help: 'Journée normale.', on: 'border-emerald-500 bg-emerald-500/15' },
  { id: 'orange', label: 'Orange', help: 'Fatigue ou mauvaise nuit : version courte, pas de record.', on: 'border-amber-500 bg-amber-500/15' },
  { id: 'rouge', label: 'Rouge', help: 'Symptôme, mal de gorge, maladie ou blessure : repos, repos vocal, série protégée.', on: 'border-rose-500 bg-rose-500/15' },
]

export default function DayPlanCard({ goTab }: { goTab?: (t: TabId) => void }) {
  const { db, update } = useDb()
  const checkTask = useTaskToggle()
  const today = todayStr()
  const mode = dayMode(db, today)
  const motif = db.dayModes[today]?.motif ?? ''
  const plan = dayPlan(db, today)
  // Recalculée seulement si la garde-robe ou la palette changent (pas à chaque case cochée).
  const tenue = useMemo(() => wardrobeSummary(db, today), [db.wardrobe, db.lookAndSkincare.profile, db.weekTypes, today])

  const setDay = (next: DayMode, reason = motif) =>
    update((d) => {
      const dayModes = { ...d.dayModes }
      if (next === 'vert') delete dayModes[today]
      else dayModes[today] = { mode: next, ...(reason ? { motif: reason } : {}) }
      return { ...d, dayModes }
    })

  const toggle = (e: PlanEntry) => {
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
      <ul className="mt-2">
        {plan.map((e) => (
          <li key={`${e.kind}:${e.id}`} className="flex items-center gap-2 py-1.5">
            {e.kind === 'quest' || e.kind === 'task' || e.kind === 'skin' || e.kind === 'epargne' ? <CheckBox on={e.done} label={e.title} onClick={() => toggle(e)} /> : <span className="w-6 shrink-0 text-center" aria-hidden>{e.done ? '✓' : '•'}</span>}
            <span className="min-w-0 flex-1 text-sm">
              <span className={e.done ? 'line-through opacity-60' : ''}>{e.title}</span>
              <span className="muted block text-xs">{e.when} · {e.xp} XP · {e.pillarLabel}</span>
            </span>
            {goTab && link[e.kind] && <Btn variant="ghost" onClick={() => goTab(link[e.kind]!)}>Ouvrir</Btn>}
          </li>
        ))}
      </ul>
      {!plan.length && <p className="muted text-sm">Rien de prévu : ajoute une quête ou une tâche.</p>}
      {tenue && (
        <p className="muted mt-2 text-xs">
          {tenue.ligne}
          {tenue.alertes.filter((a) => /pluie|sac/i.test(a) && !/inconnue/.test(a)).map((a) => <span key={a} className="block text-amber-700 dark:text-amber-300">{a}</span>)}
        </p>
      )}
    </Card>
  )
}
