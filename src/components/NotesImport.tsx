import { useState } from 'react'
import { useDb } from '../lib/store'
import { todayStr } from '../lib/dates'
import { fmt } from '../lib/calc'
import { norm } from '../lib/csv'
import { alreadyImported, parseNotes, programExercises, suggestName, toLog } from '../lib/notes'
import { Alert, Badge, Btn, inputCls } from './ui'

const PLACEHOLDER = `Séance 3 : Haut du corps

Incline DB Bench :
- 14kg x4 : échauffement
- 20kg x10 : pas de douleur, RIR 3`

/** Colle tes notes de séance : aperçu, date, correspondance des exercices, puis enregistrement. */
export default function NotesImport({ onDone }: { onDone: (count: number) => void }) {
  const { db, update } = useDb()
  const [text, setText] = useState('')
  const [dates, setDates] = useState<Record<number, string>>({})
  const [mapping, setMapping] = useState<Record<string, string>>({})
  const sessions = parseNotes(text)
  const names = [...programExercises(db).values()].map((e) => e.name)
  const today = todayStr()

  const rows = sessions.map((s, i) => {
    const date = dates[i] ?? s.date
    const log = date ? toLog(db, s, date, mapping) : null
    return { s, i, date, log, dup: !!log && alreadyImported(db, log), future: date > today }
  })
  const ready = rows.filter((r) => r.log && !r.dup && !r.future)
  const missingDate = rows.some((r) => !r.date)

  const save = () => {
    // Les correspondances que tu as changées sont retenues pour la prochaine fois.
    const aliases = Object.fromEntries(Object.entries(mapping).map(([from, to]) => [norm(from), to]))
    update((d) => ({
      ...d,
      logs: [...d.logs, ...ready.map((r) => r.log!)],
      settings: { ...d.settings, exerciseAliases: { ...d.settings.exerciseAliases, ...aliases } },
    }))
    onDone(ready.length)
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600 dark:text-slate-300">
        Copie une ou plusieurs séances depuis Notion et colle-les ici. Les échauffements sont ignorés. Un superset s’écrit « Exercice A X Exercice B », avec « + » entre les deux séries.
      </p>
      <textarea className={`${inputCls} min-h-40 font-mono !text-xs`} value={text} onChange={(e) => { setText(e.target.value); setDates({}) }} placeholder={PLACEHOLDER} aria-label="Notes de séance" />
      {text.trim() && !sessions.length && <Alert tone="amber">Aucune série reconnue. Chaque exercice doit finir par « : » et chaque série s’écrire « 20kg x10 » ou « PDC x12 ».</Alert>}

      {rows.map(({ s, i, date, dup, future }) => (
        <section key={i} className="rounded-2xl border border-[color:var(--border-soft)] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">{s.title}</h3>
            <label className="flex items-center gap-2 text-sm">
              Date
              <input type="date" max={today} className={`${inputCls} !w-auto`} value={date} onChange={(e) => setDates((d) => ({ ...d, [i]: e.target.value }))} />
            </label>
          </div>
          {dup && <p className="mt-1 text-sm text-amber-700 dark:text-amber-300">Déjà enregistrée à cette date : elle sera ignorée.</p>}
          {future && <p className="mt-1 text-sm text-rose-700 dark:text-rose-300">Cette date est dans le futur.</p>}
          <ul className="mt-2 space-y-2">
            {s.exercises.map((e) => {
              const value = mapping[e.name] ?? suggestName(db, e.name)
              return (
                <li key={e.name} className="rounded-xl bg-black/[0.03] p-2 dark:bg-white/[0.05]">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <b>{e.name}</b>
                    <span aria-hidden="true">→</span>
                    <select className={`${inputCls} !w-auto max-w-full !py-1`} value={value} onChange={(ev) => setMapping((m) => ({ ...m, [e.name]: ev.target.value }))} aria-label={`Exercice correspondant à ${e.name}`}>
                      <option value={e.name}>Garder « {e.name} »</option>
                      {[...new Set([...names, value])].filter((n) => n !== e.name).map((n) => <option key={n}>{n}</option>)}
                    </select>
                    {e.sets.some((x) => x.pain) && <Badge tone="red">Douleur</Badge>}
                  </div>
                  <div className="mt-1 text-xs tabular-nums text-slate-600 dark:text-slate-400">
                    {e.sets.map((x) => `${x.load ? `${fmt(x.load, 2)} kg` : 'PDC'} × ${x.reps} @${x.rir}${x.rirGuessed ? '?' : ''}`).join(' · ')}
                  </div>
                </li>
              )
            })}
          </ul>
          {s.ignored.length > 0 && <Alert tone="amber" className="mt-2 !text-xs">Lignes non lues : {s.ignored.join(' / ')}</Alert>}
        </section>
      ))}

      {sessions.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-500 dark:text-slate-400">{missingDate ? 'Indique la date de chaque séance. ' : ''}« @3 » = 3 reps en réserve ; « ? » = non noté.</p>
          <Btn variant="primary" disabled={!ready.length} onClick={save}>Enregistrer {ready.length} séance{ready.length > 1 ? 's' : ''}</Btn>
        </div>
      )}
    </div>
  )
}
