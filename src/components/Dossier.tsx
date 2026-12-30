// Acting Lab : dossier Classe Libre (pièces, prises chronométrées, dates de passage, prochaine action).
import { useEffect, useState } from 'react'
import { Play, Square, Trash2 } from 'lucide-react'
import type { PieceData } from '../types'
import { useDb } from '../lib/store'
import { fmtFull, fmtShort, todayStr } from '../lib/dates'
import { uid } from '../lib/calc'
import { PIECES, ROUNDS, countdown, currentRound, duration, emptyPiece, nextAction, piece, roundDate, type Piece } from '../lib/classeLibre'
import { Btn, Card, Field, NumField, inputCls } from './ui'

/** Modifie une pièce à partir de son état le plus récent. */
function useEditPiece(key: string) {
  const { update } = useDb()
  return (change: (p: PieceData) => Partial<PieceData>) =>
    update((d) => {
      const current = { ...emptyPiece(), ...d.actingLab.dossier[key] }
      return { ...d, actingLab: { ...d.actingLab, dossier: { ...d.actingLab.dossier, [key]: { ...current, ...change(current) } } } }
    })
}

const Text = ({ label, value, onSave, placeholder }: { label: string; value: string; onSave: (v: string) => void; placeholder?: string }) => (
  <input className={inputCls} key={value} defaultValue={value} aria-label={label} placeholder={placeholder} onBlur={(e) => e.target.value !== value && onSave(e.target.value)} />
)

function PieceCard({ def }: { def: Piece }) {
  const { db } = useDb()
  const data = piece(db, def.id)
  const edit = useEditPiece(def.id)
  const [start, setStart] = useState<number | null>(null)
  const [now, setNow] = useState(0)
  const [min, setMin] = useState<number>()
  const [sec, setSec] = useState<number>()
  const [note, setNote] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (start === null) return
    const timer = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(timer)
  }, [start])

  const chrono = () => {
    if (start === null) {
      setNow(Date.now())
      setStart(Date.now())
      return setError('')
    }
    const total = Math.max(1, Math.round((Date.now() - start) / 1000))
    setMin(Math.floor(total / 60))
    setSec(total % 60)
    setStart(null)
  }
  const addTake = () => {
    const seconds = Math.round((min ?? 0) * 60 + (sec ?? 0))
    if (start !== null) return setError('Arrête le chrono avant d’ajouter la prise.')
    if (seconds <= 0 || seconds > 1800) return setError('Indique la durée de la prise (30 minutes au plus).')
    setError('')
    const take = { id: uid(), date: todayStr(), seconds, note: note.trim() }
    edit((p) => ({ takes: [...p.takes, take] }))
    setMin(undefined)
    setSec(undefined)
    setNote('')
  }

  return (
    <section className="min-w-0 rounded-2xl border border-[color:var(--border-soft)] p-3" aria-label={`${def.name}, ${ROUNDS[def.round - 1].title}`}>
      <h3 className="text-sm font-semibold">{def.name} <span className="muted font-normal">· {def.max / 60} min maximum</span></h3>
      <p className="muted mb-2 text-xs">{def.rule}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <Text label="Texte choisi" placeholder="Texte choisi" value={data.text} onSave={(v) => edit(() => ({ text: v }))} />
        <Text label="Auteur ou autrice" placeholder="Auteur ou autrice" value={data.author} onSave={(v) => edit(() => ({ author: v }))} />
        {def.dialogue && <div className="sm:col-span-2"><Text label="Partenaire" placeholder="Partenaire" value={data.partner} onSave={(v) => edit(() => ({ partner: v }))} /></div>}
      </div>
      <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-sky-500" checked={data.known} onChange={(e) => { const known = e.target.checked; edit(() => ({ known })) }} /> Texte su</label>

      {data.takes.length > 0 && (
        <ul className="mt-2 space-y-2">
          {[...data.takes].reverse().map((t) => (
            <li key={t.id} className="rounded-xl bg-black/5 p-2 dark:bg-white/5">
              <div className="mb-1 flex items-center gap-2 text-xs">
                <span className="muted">{fmtShort(t.date)}</span><b>{duration(t.seconds)}</b>
                {t.seconds > def.max && <span className="text-rose-600">+{t.seconds - def.max} s au-dessus</span>}
                <button aria-label="Supprimer la prise" className="muted ml-auto" onClick={() => window.confirm('Supprimer cette prise ?') && edit((p) => ({ takes: p.takes.filter((x) => x.id !== t.id) }))}><Trash2 size={13} /></button>
              </div>
              <Text label="Retour sur la prise" placeholder="Retour : ce qui marche, ce que je retravaille" value={t.note} onSave={(v) => edit((p) => ({ takes: p.takes.map((x) => (x.id === t.id ? { ...x, note: v } : x)) }))} />
            </li>
          ))}
        </ul>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Btn onClick={chrono}>{start === null ? <Play size={14} /> : <Square size={14} />}{start === null ? 'Chronométrer' : `Arrêter · ${duration(Math.max(0, Math.round((now - start) / 1000)))}`}</Btn>
        <div className="w-16"><NumField value={min} onCommit={setMin} placeholder="min" /></div>
        <div className="w-16"><NumField value={sec} onCommit={setSec} placeholder="s" /></div>
        <Btn onClick={addTake}>Ajouter la prise</Btn>
      </div>
      <input className={`${inputCls} mt-2`} aria-label="Retour" placeholder="Retour sur cette prise (facultatif)" value={note} onChange={(e) => setNote(e.target.value)} />
      {error && <p role="alert" className="mt-1 text-xs text-rose-600">{error}</p>}
    </section>
  )
}

export default function Dossier() {
  const { db, update } = useDb()
  const today = todayStr()
  const [open, setOpen] = useState<number>(() => currentRound(db, today)?.n ?? 1)
  const editInterview = useEditPiece('entretien')
  const date = roundDate(db, open)
  const setDate = (value: string) =>
    update((d) => {
      const rounds = { ...d.actingLab.rounds }
      if (value) rounds[open] = value
      else delete rounds[open]
      return { ...d, actingLab: { ...d.actingLab, rounds } }
    })

  return (
    <Card title="Dossier Classe Libre" action={<div className="flex gap-1">{ROUNDS.map((r) => <Btn key={r.n} variant={open === r.n ? 'primary' : 'soft'} aria-pressed={open === r.n} onClick={() => setOpen(r.n)}>{r.title}</Btn>)}</div>}>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-editorial text-3xl">{countdown(today, date)}</p>
          <p className="muted text-xs">{!date ? 'Aucune date connue.' : date.confirmed ? `Passage le ${fmtFull(date.date)}` : `Période indicative : ${fmtFull(date.date)} au ${fmtFull(date.end)}`}</p>
        </div>
        <Field label="Ma date de passage"><input type="date" className={inputCls} key={open} defaultValue={db.actingLab.rounds[open] ?? ''} onBlur={(e) => e.target.value !== (db.actingLab.rounds[open] ?? '') && setDate(e.target.value)} /></Field>
      </div>
      <p className="mb-3 rounded-2xl bg-rose-500/10 px-4 py-2 text-sm"><b>Prochaine action :</b> {nextAction(db, open)}</p>
      <div className="grid items-start gap-3 lg:grid-cols-2">{PIECES.filter((p) => p.round === open).map((p) => <PieceCard key={p.id} def={p} />)}</div>
      {open === 3 && (
        <div className="mt-3">
          <p className="muted mb-1 text-xs">La création du 2e tour peut être redemandée : garde-la prête.</p>
          <Field label="Préparation de l’entretien avec le jury">
            <textarea className={inputCls} rows={4} key={db.actingLab.dossier.entretien?.notes ?? ''} defaultValue={db.actingLab.dossier.entretien?.notes ?? ''} onBlur={(e) => { const notes = e.target.value; if (notes !== (db.actingLab.dossier.entretien?.notes ?? '')) editInterview(() => ({ notes })) }} />
          </Field>
        </div>
      )}
      <p className="muted mt-3 text-xs">À tous les tours : pas de régie lumière ni son (prévois de quoi diffuser le tien), un piano est disponible, évite les gros changements de costume.</p>
    </Card>
  )
}
