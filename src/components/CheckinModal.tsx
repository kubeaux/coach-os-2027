import { useState, type ReactNode } from 'react'
import { useDb } from '../lib/store'
import { patchDaily } from '../lib/actions'
import { todayStr } from '../lib/dates'
import { dailyOf } from '../lib/calc'
import type { Checkin, CheckinSourced, DailyEntry, Soreness } from '../types'
import { Btn, Field, Modal, NumField } from './ui'
import { ZonePills } from './ZonePills'

function Scale({ title, value, onPick, labels }: { title: string; value: number | undefined; onPick: (n: number | undefined) => void; labels: [string, string] }) {
  return (
    <fieldset>
      <legend className="mb-1 text-xs font-medium text-slate-500 dark:text-slate-400">{title}</legend>
      <div className="flex gap-1.5">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => onPick(value === n ? undefined : n)}
            aria-pressed={value === n}
            className={`h-9 flex-1 rounded-xl text-sm font-semibold transition ${
              value === n ? 'bg-[#1C3426] text-[#F4F1EA] dark:bg-[#74A87F] dark:text-[#10170F]' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            {n}
          </button>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-slate-500 dark:text-slate-400"><span>{labels[0]}</span><span>{labels[1]}</span></div>
    </fieldset>
  )
}

const Err = ({ children }: { children: ReactNode }) => <p className="text-sm text-rose-700 dark:text-rose-300" role="alert">{children}</p>

/** Check-in du matin : tout est facultatif, rien n'est enregistré à ta place. */
export default function CheckinModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { db, update } = useDb()
  const today = todayStr()
  const prev = db.checkins[today]
  const d = dailyOf(db, today)
  const [weight, setWeight] = useState<number | undefined>(d.weight)
  const [sleep, setSleep] = useState<number | undefined>(d.sleep)
  const [quality, setQuality] = useState<number | undefined>(prev?.sleepQuality)
  const [energy, setEnergy] = useState<number | undefined>(prev?.morningEnergy ?? d.fatigue)
  const [stress, setStress] = useState<number | undefined>(prev?.stress)
  const [hr, setHr] = useState<number | undefined>(prev?.restingHr)
  const [hrv, setHrv] = useState<number | undefined>(prev?.hrv)
  const [zones, setZones] = useState<Soreness>({})
  const [nothing, setNothing] = useState(false)

  const error =
    weight !== undefined && (weight < 30 || weight > 300) ? 'Poids : entre 30 et 300 kg.'
    : sleep !== undefined && (sleep < 0 || sleep > 16) ? 'Sommeil : entre 0 et 16 h.'
    : hr !== undefined && (hr < 30 || hr > 140) ? 'Pouls de repos : entre 30 et 140 bpm.'
    : hrv !== undefined && (hrv < 5 || hrv > 300) ? 'HRV : entre 5 et 300 ms.'
    : ''

  const save = () => {
    if (error) return
    const values: Record<CheckinSourced, number | undefined> = { restingHr: hr, hrv, stress, morningEnergy: energy, sleepQuality: quality }
    const changed = (Object.keys(values) as CheckinSourced[]).filter((k) => values[k] !== prev?.[k])
    const touched = Object.keys(zones).length > 0
    if (!changed.length && !touched && weight === d.weight && sleep === d.sleep && energy === d.fatigue) {
      if ([weight, sleep, ...Object.values(values)].every((v) => v === undefined)) return setNothing(true)
      return onClose()
    }
    update((x) => {
      // Seuls les champs réellement modifiés changent de provenance (« Saisi »).
      const patch: Partial<DailyEntry> = {}
      if (weight !== d.weight) patch.weight = weight
      if (sleep !== d.sleep) patch.sleep = sleep
      if (energy !== (prev?.morningEnergy ?? d.fatigue)) patch.fatigue = energy
      let n = Object.keys(patch).length ? patchDaily(x, today, patch) : x
      if (changed.length) {
        const c: Checkin = { ...n.checkins[today], date: today, source: n.checkins[today]?.source ?? 'saisi', updatedAt: new Date().toISOString() }
        const sources = { ...c.sources }
        for (const k of changed) {
          c[k] = values[k]
          if (values[k] === undefined) delete sources[k]
          else sources[k] = 'saisi'
          if (k === 'hrv') delete c.hrvMetric
        }
        c.sources = sources
        n = { ...n, checkins: { ...n.checkins, [today]: c } }
      }
      return touched ? { ...n, soreness: { ...n.soreness, ...zones } } : n
    })
    onClose()
  }

  return (
    <Modal open={open} title="Check-in matin · 15 secondes" onClose={onClose}>
      <div className="space-y-3">
        <p className="text-sm text-slate-600 dark:text-slate-300">Tout est facultatif : renseigne seulement ce que tu sais.</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Poids (kg)"><NumField value={weight} step={0.1} placeholder="—" onCommit={setWeight} /></Field>
          <Field label="Sommeil (h)"><NumField value={sleep} step={0.25} placeholder="—" onCommit={setSleep} /></Field>
          <Field label="Pouls repos (bpm)"><NumField value={hr} placeholder="facultatif" onCommit={setHr} /></Field>
          <Field label="HRV rMSSD (ms)"><NumField value={hrv} placeholder="facultatif" onCommit={setHrv} /></Field>
        </div>
        <Scale title="Qualité du sommeil" value={quality} onPick={setQuality} labels={['Très mauvaise', 'Excellente']} />
        <Scale title="Énergie au réveil" value={energy} onPick={setEnergy} labels={['Vidé', 'Plein d’énergie']} />
        <Scale title="Stress perçu" value={stress} onPick={setStress} labels={['Très calme', 'Très stressé']} />
        <div>
          <div className="mb-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">Zones articulaires (un clic : Tension, puis Douleur)</div>
          <ZonePills value={{ ...db.soreness, ...zones }} onCycle={(z, status) => setZones((s) => ({ ...s, [z]: { ...db.soreness[z], status, date: today } }))} />
        </div>
        {error && <Err>{error}</Err>}
        {nothing && !error && <Err>Renseigne au moins une valeur avant d’enregistrer.</Err>}
        <div className="flex justify-end gap-2">
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn variant="primary" onClick={save}>Enregistrer</Btn>
        </div>
      </div>
    </Modal>
  )
}
