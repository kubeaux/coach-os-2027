import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { CardioEntry, DailySourced } from '../../types'
import { useDb } from '../../lib/store'
import { patchDaily } from '../../lib/actions'
import { todayStr } from '../../lib/dates'
import { dailyOf, fmt, stepsTarget, uid } from '../../lib/calc'
import { dailySource } from '../../lib/recovery'
import { Btn, Card, Field, NumField, inputCls } from '../../components/ui'
import { MUTED, Src } from './bits'

const TYPES = ['Boxe', 'Sled', 'Corde à sauter', 'Course', 'Vélo', 'Marche rapide', 'Autre']

/** Saisie détaillée d'un jour (y compris passé) : mesures et cardio. */
export default function DayLog() {
  const { db, update } = useDb()
  const t = db.settings.targets
  const [date, setDate] = useState(todayStr())
  const [type, setType] = useState('Vélo')
  const [min, setMin] = useState<number | undefined>(20)
  const [int, setInt] = useState<CardioEntry['intensity']>('Facile')
  const d = dailyOf(db, date)
  const set = (patch: Parameters<typeof patchDaily>[2]) => update((x) => patchDaily(x, date, patch))
  const add = () => {
    if (!min || min <= 0) return
    update((x) => patchDaily(x, date, { cardio: [...(dailyOf(x, date).cardio ?? []), { id: uid(), type, minutes: Math.round(min), intensity: int }] }))
  }
  const fields: { k: DailySourced; label: string; hint: string; step?: number }[] = [
    { k: 'weight', label: 'Poids (kg)', hint: 'à jeun', step: 0.1 },
    { k: 'sleep', label: 'Sommeil (h)', hint: `cible ${t.sleep}–9 h`, step: 0.25 },
    { k: 'steps', label: 'Pas', hint: `cible ${fmt(stepsTarget(db, date), 0)}` },
    { k: 'water', label: 'Hydratation (L)', hint: `cible ${fmt(t.water)} L`, step: 0.25 },
  ]

  return (
    <Card title="Journal du jour & cardio" action={<input type="date" className={`${inputCls} !w-auto`} value={date} max={todayStr()} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Jour à compléter" />}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {fields.map((f) => (
          <div key={`${date}-${f.k}`}>
            <Field label={f.label} hint={f.hint}><NumField value={d[f.k]} step={f.step} placeholder="—" onCommit={(v) => set({ [f.k]: v !== undefined && f.k === 'steps' ? Math.round(v) : v })} /></Field>
            <div className="mt-1 h-5" style={MUTED}><Src of={dailySource(db, date, f.k)} /></div>
          </div>
        ))}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="Cardio"><select className={inputCls} value={type} onChange={(e) => setType(e.target.value)}>{TYPES.map((x) => <option key={x}>{x}</option>)}</select></Field>
        <Field label="Durée (min)"><NumField value={min} onCommit={setMin} /></Field>
        <Field label="Intensité"><select className={inputCls} value={int} onChange={(e) => setInt(e.target.value as CardioEntry['intensity'])}><option>Facile</option><option>Modérée</option><option>Intense</option></select></Field>
        <div className="flex items-end"><Btn variant="primary" className="w-full" onClick={add}><Plus size={16} />Ajouter</Btn></div>
      </div>
      <ul className="mt-3 space-y-1.5">
        {(d.cardio ?? []).map((c) => (
          <li key={c.id} className="flex items-center justify-between rounded-xl bg-black/[0.03] px-3 py-2 text-sm dark:bg-white/[0.05]">
            <span><b>{c.type}</b> · {c.minutes} min · {c.intensity}</span>
            <button className="hover:text-rose-600" style={MUTED} onClick={() => set({ cardio: (d.cardio ?? []).filter((x) => x.id !== c.id) })} aria-label={`Supprimer ${c.type}`}><Trash2 size={14} /></button>
          </li>
        ))}
        {(d.cardio ?? []).length === 0 && <li className="text-sm" style={MUTED}>Aucun cardio ce jour-là.</li>}
      </ul>
    </Card>
  )
}
