// Éléments d'acting partagés entre Quêtes, Statut et l'Acting Lab.
import { Drama } from 'lucide-react'
import type { ActingFormat } from '../types'
import { useDb } from '../lib/store'
import { todayStr } from '../lib/dates'
import { FORMATS, FORMAT_IDS, WEEK_TARGET, alexandrinStatus, checkAll, classeLibreReminder, weekLabel, exerciseOf, freshness, logOf, lunchNote, lunchOffered, minutesOf, patchLog, suggestedFormat, toggleStep, validatedDays } from '../lib/actingRoutine'
import { weekdayOf } from '../lib/dates'
import { CheckBox } from './HabitsPanel'
import { Alert, Btn, Card } from './ui'

export function FreshBanner() {
  const { db } = useDb()
  const f = freshness(db, todayStr())
  if (db.dayModes[todayStr()]?.mode === 'rouge') return <Alert tone="red"><b>Journée rouge : repos vocal.</b> Pas d’échauffement ni de filage ; ta série est protégée.</Alert>
  return f ? <Alert tone="blue"><b>Mode fraîcheur vocale ({f.title}) :</b> peu de filages pleine voix, priorité pensée / adresse / version courte.</Alert> : null
}

export function InternalWeek() {
  const { db } = useDb()
  const today = todayStr()
  const reminder = classeLibreReminder(db, today)
  return (
    <div>
      <p className="text-sm font-semibold">Semaine interne d’entraînement : {weekLabel(db, today)}</p>
      {reminder && <p className="muted text-xs">{reminder}</p>}
    </div>
  )
}

export function FormatPicker({ value, onPick }: { value: ActingFormat; onPick: (f: ActingFormat) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Format de la séance">
      {FORMAT_IDS.map((f) => (
        <Btn key={f} variant={f === value ? 'primary' : 'soft'} aria-pressed={f === value} title={`${FORMATS[f].name} · ${FORMATS[f].when}`} onClick={() => onPick(f)}>
          {f.toUpperCase()} · {Math.round(minutesOf(f))} min
        </Btn>
      ))}
    </div>
  )
}

export function AlexandrinTag() {
  const { db, update } = useDb()
  const today = todayStr()
  if (!db.actingRoutine.activeTexts.find((t) => t.id === 'alexandrin')?.active) return null
  const on = !!logOf(db, today)?.alexandrins
  return (
    <label className="flex items-center gap-2 text-sm">
      <CheckBox on={on} label="5 vers d’alexandrins" onClick={() => update((d) => patchLog(d, today, { alexandrins: !on }))} />
      5 vers d’alexandrins <span className="muted text-xs">· {alexandrinStatus(db, today)}</span>
    </label>
  )
}

export function ActingQuestCard({ onOpen }: { onOpen: () => void }) {
  const { db, update } = useDb()
  const today = todayStr()
  const log = logOf(db, today)
  const format = log?.format ?? suggestedFormat(db, today)
  const def = FORMATS[format]
  const done = def.steps.filter((s) => log?.completedStepIds.includes(`${format}:${s.code}`)).length
  if (db.dayModes[today]?.mode === 'rouge') {
    return (
      <Card title="Acting du jour" icon={<Drama size={20} />}>
        <FreshBanner />
      </Card>
    )
  }
  return (
    <Card title="Acting du jour" icon={<Drama size={20} />} action={<Btn variant="ghost" onClick={onOpen}>Minuteurs et fiches</Btn>}>
      <div className="space-y-2.5">
        <FreshBanner />
        <InternalWeek />
        <p className="text-sm"><b>{def.name}</b>{format === 'a' && weekdayOf(today) === 7 ? ' (facultative le dimanche)' : ''} · {validatedDays(db, today)} / {WEEK_TARGET} jours sur 7{log?.validated ? ' · ✓ jour validé' : ''}</p>
        <FormatPicker value={format} onPick={(f) => update((d) => patchLog(d, today, { format: f }))} />
        {def.note && <p className="muted text-xs">{def.note}</p>}
        {format === 'd' && <p className="muted text-xs">{lunchNote(db, today)}</p>}
        {format !== 'd' && lunchOffered(db, today) && (
          <p className="muted text-xs">À midi : <button className="font-semibold underline" onClick={() => update((d) => patchLog(d, today, { format: 'd' }))}>D · {Math.round(minutesOf('d'))} min</button>. {lunchNote(db, today)}</p>
        )}
        <details>
          <summary className="cursor-pointer text-sm">{done} / {def.steps.length} étapes</summary>
          <ul className="mt-1 grid gap-x-4 sm:grid-cols-2">
            {def.steps.map((s) => {
              const on = !!log?.completedStepIds.includes(`${format}:${s.code}`)
              return (
                <li key={s.code} className="flex items-center gap-2 py-1 text-sm">
                  <CheckBox on={on} label={exerciseOf(s.code).name} onClick={() => update((d) => toggleStep(d, today, format, s.code))} />
                  <span className={on ? 'line-through opacity-60' : ''}>{exerciseOf(s.code).name}</span>
                </li>
              )
            })}
          </ul>
        </details>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <AlexandrinTag />
          {!log?.validated && <Btn onClick={() => update((d) => checkAll(d, today, format))}>Tout cocher</Btn>}
        </div>
      </div>
    </Card>
  )
}
