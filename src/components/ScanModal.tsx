import { useState } from 'react'
import type { ScanMethod } from '../types'
import { useDb } from '../lib/store'
import { todayStr } from '../lib/dates'
import { uid } from '../lib/calc'
import { Btn, Field, Modal, NumField, inputCls } from './ui'

export const METHOD_LABEL: Record<ScanMethod, string> = { balance: 'Balance impédancemètre', pince: 'Pince', dexa: 'DEXA', estime: 'Estimé' }

export default function ScanModal({ onClose }: { onClose: () => void }) {
  const { update } = useDb()
  const today = todayStr()
  const [date, setDate] = useState(today)
  const [fat, setFat] = useState<number | undefined>()
  const [lean, setLean] = useState<number | undefined>()
  const [method, setMethod] = useState<ScanMethod>('balance')
  const fatOk = fat === undefined || (fat >= 2 && fat <= 60)
  const leanOk = lean === undefined || (lean >= 20 && lean <= 150)

  const save = () => {
    if (!fatOk || !leanOk || (fat === undefined && lean === undefined) || !date || date > today) return
    update((d) => ({ ...d, bodyScans: [...d.bodyScans, { id: uid(), date, bodyFatPct: fat, leanMassKg: lean, method, source: method === 'estime' ? 'estime' : 'saisi' }] }))
    onClose()
  }

  return (
    <Modal open title="Nouvelle mesure de composition" onClose={onClose}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date"><input type="date" className={inputCls} value={date} max={today} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Méthode"><select className={inputCls} value={method} onChange={(e) => setMethod(e.target.value as ScanMethod)}>{Object.entries(METHOD_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <Field label="Masse grasse (%)"><NumField value={fat} onCommit={setFat} placeholder="—" /></Field>
          <Field label="Masse maigre (kg)"><NumField value={lean} onCommit={setLean} placeholder="—" /></Field>
        </div>
        {!fatOk && <p className="text-sm text-rose-700 dark:text-rose-300" role="alert">Masse grasse : entre 2 et 60 %.</p>}
        {!leanOk && <p className="text-sm text-rose-700 dark:text-rose-300" role="alert">Masse maigre : entre 20 et 150 kg.</p>}
        <div className="flex justify-end gap-2">
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn variant="primary" onClick={save}>Enregistrer</Btn>
        </div>
      </div>
    </Modal>
  )
}
