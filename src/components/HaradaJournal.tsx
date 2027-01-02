// Carnet & Revues : journal express ou complet, revue hebdo à partager, revue trimestrielle.
import type { HaradaEntry } from '../types'
import { useDb } from '../lib/store'
import { fmtShort, todayStr } from '../lib/dates'
import SundayRitual from './SundayRitual'
import { Card, Field, inputCls } from './ui'

const area = `${inputCls} min-h-16`

function Journal() {
  const { db, update } = useDb()
  const today = todayStr()
  const entry: HaradaEntry = db.harada.journal[today] ?? { mode: 'express' }
  const set = (patch: Partial<HaradaEntry>) =>
    update((d) => ({ ...d, harada: { ...d.harada, journal: { ...d.harada.journal, [today]: { ...(d.harada.journal[today] ?? { mode: 'express' }), ...patch } } } }))
  const text = (label: string, key: 'worked' | 'changeTomorrow' | 'scheduleNote' | 'mistakeAndFix' | 'gratitude') => (
    <Field label={label}><textarea className={area} maxLength={1000} value={entry[key] ?? ''} onChange={(e) => set({ [key]: e.target.value })} /></Field>
  )
  const past = Object.keys(db.harada.journal).filter((d) => d < today).sort().reverse().slice(0, 7)

  return (
    <Card title="Carnet du jour">
      <div className="mb-3 flex gap-1.5" role="group" aria-label="Longueur du carnet">
        {([['express', 'Express (2 lignes)'], ['full', 'Complet (5 questions)']] as const).map(([mode, label]) => (
          <button key={mode} aria-pressed={entry.mode === mode} onClick={() => set({ mode })} className={`rounded-full border px-3 py-1 text-sm ${entry.mode === mode ? 'border-emerald-600 bg-emerald-500/15' : 'border-[color:var(--border-soft)]'}`}>{label}</button>
        ))}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {entry.mode === 'express' ? (
          <>
            {text('Ce qui a marché', 'worked')}
            {text('Ce que je change demain', 'changeTomorrow')}
          </>
        ) : (
          <>
            <Field label="1. Ma journée sur 10">
              <select className={inputCls} value={entry.score10 ?? ''} onChange={(e) => set({ score10: e.target.value === '' ? undefined : Number(e.target.value) })}>
                <option value="">—</option>{Array.from({ length: 11 }, (_, i) => <option key={i} value={i}>{i}</option>)}
              </select>
            </Field>
            <Field label="2. Mes victoires, une par ligne">
              <textarea className={area} maxLength={1000} value={(entry.wins ?? []).join('\n')} onChange={(e) => set({ wins: e.target.value.split('\n') })} />
            </Field>
            {text('3. Une erreur et sa correction', 'mistakeAndFix')}
            {text('4. Merci pour…', 'gratitude')}
            {text('5. Emploi du temps de demain', 'scheduleNote')}
          </>
        )}
      </div>
      {past.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-medium">Jours précédents</summary>
          <ul className="mt-1 space-y-1">
            {past.map((d) => {
              const e = db.harada.journal[d]
              return <li key={d}><span className="muted">{fmtShort(d)} : </span>{[e.score10 !== undefined ? `${e.score10}/10` : '', e.worked, e.changeTomorrow, ...(e.wins ?? []), e.mistakeAndFix, e.gratitude, e.scheduleNote].filter(Boolean).join(' · ')}</li>
            })}
          </ul>
        </details>
      )}
    </Card>
  )
}

function Quarterly() {
  const { db, update } = useDb()
  const today = todayStr()
  const quarter = `${today.slice(0, 4)}-T${Math.ceil(Number(today.slice(5, 7)) / 3)}`
  const saved = db.harada.reviews.quarterly.find((r) => r.quarter === quarter)
  const save = (patch: { note?: string; changes?: string }) =>
    update((d) => {
      const old = d.harada.reviews.quarterly.find((r) => r.quarter === quarter)
      return { ...d, harada: { ...d.harada, reviews: { ...d.harada.reviews, quarterly: [...d.harada.reviews.quarterly.filter((r) => r.quarter !== quarter), { quarter, note: '', changes: '', ...old, ...patch }] } } }
    })
  const goals = db.harada.areas.flatMap((a) => a.goals).filter((g) => g.status === 'active')
  return (
    <Card title={`Revue trimestrielle · ${quarter}`}>
      {goals.length > 0 && <ul className="mb-2 text-sm">{goals.map((g) => <li key={g.id} className="flex justify-between gap-2 py-0.5"><span className="min-w-0">{g.title}</span><span className="muted whitespace-nowrap tabular-nums">{g.progress} / {g.target} {g.unit}</span></li>)}</ul>}
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Bilan du trimestre"><textarea className={area} maxLength={2000} value={saved?.note ?? ''} onChange={(e) => save({ note: e.target.value })} /></Field>
        <Field label="Ce que je change (objectifs, piliers, actions)"><textarea className={area} maxLength={2000} value={saved?.changes ?? ''} onChange={(e) => save({ changes: e.target.value })} /></Field>
      </div>
    </Card>
  )
}

export default function HaradaJournal() {
  return (
    <>
      <Journal />
      <SundayRitual />
      <Quarterly />
    </>
  )
}
