import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import type { TabId } from '../types'
import { useDb } from '../lib/store'
import { fmtFull, todayStr } from '../lib/dates'
import { fmt, uid } from '../lib/calc'
import { MAX_RANK_REPS, RANK_COLOR, TESTS, bodyweightAt, rankIndex, RANKS, testOf, testStatus, thresholdsOf, type TestId } from '../lib/RankEngine'
import PotentialPanel from '../components/PotentialPanel'
import { Alert, Badge, Btn, Card, Empty, Field, NumField, PageTitle, inputCls } from '../components/ui'

const DUE_TONE = { ok: 'green', 'à réévaluer': 'amber', 'en retard': 'red' } as const

function AddCheckpoint() {
  const { db, update } = useDb()
  const today = todayStr()
  const [testId, setTestId] = useState<TestId>('bench')
  const [date, setDate] = useState(today)
  const [load, setLoad] = useState<number>()
  const [reps, setReps] = useState<number>()
  const [time, setTime] = useState<number>()
  const [bwInput, setBwInput] = useState<number>()
  const [error, setError] = useState('')
  const test = testOf(testId)!
  const timed = test.kind === 'minutes' || test.kind === 'seconds'
  const known = bodyweightAt(db, date)
  const bw = bwInput ?? known?.kg

  const save = () => {
    if (!date || date > today) return setError('Choisis une date passée ou aujourd’hui.')
    let value: number
    if (timed) {
      if (!time || time <= 0) return setError('Saisis le temps réalisé.')
      value = time
    } else {
      const l = load ?? (test.kind === 'pullup' ? 0 : undefined)
      if (l === undefined || l < 0 || (test.kind !== 'pullup' && l === 0)) return setError('Saisis la charge.')
      if (!reps || !Number.isInteger(reps) || reps < 1 || reps > MAX_RANK_REPS) return setError(`Saisis 1 à ${MAX_RANK_REPS} répétitions (au-delà, l’estimation devient trop optimiste).`)
      if (!bw || bw <= 0) return setError('Saisis ton poids de corps le jour du test.')
      value = ((test.kind === 'pullup' ? bw + l : l) * (1 + reps / 30)) / bw
    }
    const rank = RANKS[rankIndex(test, thresholdsOf(db, test), value)]
    update((d) => ({
      ...d,
      checkpoints: [
        ...d.checkpoints,
        {
          id: uid(), date, testId, rank, value: Math.round(value * 1000) / 1000,
          unit: timed ? (test.kind === 'minutes' ? 'min' : 's') : '× PDC',
          ...(timed ? {} : { load: load ?? 0, reps, bodyweightKg: bw }),
        },
      ],
    }))
    setError('')
    setLoad(undefined)
    setReps(undefined)
    setTime(undefined)
  }

  return (
    <Card title="Nouveau checkpoint">
      <div className="grid items-end gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Field label="Test">
          <select className={inputCls} value={testId} onChange={(e) => { setTestId(e.target.value as TestId); setError('') }}>
            {TESTS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </Field>
        <Field label="Date"><input type="date" className={inputCls} max={today} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        {timed ? (
          <Field label={test.kind === 'minutes' ? 'Temps (minutes, 24,5 = 24 min 30)' : 'Tenue (secondes)'}><NumField value={time} onCommit={setTime} /></Field>
        ) : (
          <>
            <Field label={test.kind === 'pullup' ? 'Lest ajouté (kg)' : 'Charge totale (kg)'}><NumField value={load} onCommit={setLoad} placeholder={test.kind === 'pullup' ? '0' : ''} /></Field>
            <Field label="Répétitions"><NumField value={reps} onCommit={setReps} /></Field>
            <Field label="Poids de corps (kg)"><NumField value={bw} onCommit={setBwInput} /></Field>
          </>
        )}
        <Btn variant="primary" onClick={save}>Valider</Btn>
      </div>
      {!timed && known && bwInput === undefined && <p className="muted mt-2 text-xs">Poids repris de ta pesée du {fmtFull(known.date)}.</p>}
      {error && <Alert tone="red" className="mt-3">{error}</Alert>}
    </Card>
  )
}

function Tests({ goTab }: { goTab: (t: TabId) => void }) {
  const { db, update } = useDb()
  const today = todayStr()
  const history = [...db.checkpoints].sort((a, b) => b.date.localeCompare(a.date))
  return (
    <>
      <Card title="Rangs par test" action={<Btn variant="ghost" onClick={() => goTab('rangs')}>Ajuster les paliers</Btn>}>
        <ul className="divide-y divide-[color:var(--border-soft)]">
          {TESTS.map((t) => {
            const s = testStatus(db, t, today)
            const value = (v: number) => (t.kind === 'minutes' ? `${fmt(v, 2)} min` : t.kind === 'seconds' ? `${fmt(v, 0)} s` : `${fmt(v, 2)} × PDC`)
            return (
              <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5">
                <span className="w-20 shrink-0 font-editorial text-2xl" style={{ color: s.rank ? RANK_COLOR[s.rank] : undefined }}>{s.rank ?? '—'}</span>
                <div className="min-w-[14rem] flex-1">
                  <div className="text-sm font-medium">{t.label}{t.proposed && <span className="muted text-xs font-normal"> · paliers proposés</span>}</div>
                  {s.current && s.record ? (
                    <div className="muted text-xs">
                      {value(s.current.value)}{s.current.e1rm ? ` · e1RM ${fmt(s.current.e1rm, 1)} kg` : ''} ({s.current.from} du {fmtFull(s.current.date)}) · record {value(s.record.value)}
                    </div>
                  ) : (
                    <div className="muted text-xs">Non évalué.</div>
                  )}
                  {s.next && <div className="text-xs">Rang <b>{s.next.rank}</b> : {s.next.text}</div>}
                </div>
                {s.due && <Badge tone={DUE_TONE[s.due]}>{s.due === 'ok' ? `à jour · ${s.daysSince} j` : `${s.due} · ${s.daysSince} j`}</Badge>}
              </li>
            )
          })}
        </ul>
        <p className="muted mt-2 text-xs">Réévalue chaque test toutes les 8 à 12 semaines. PDC = poids de corps.</p>
      </Card>

      <AddCheckpoint />

      <Card title="Historique des checkpoints">
        {history.length === 0 && <Empty>Aucun checkpoint enregistré.</Empty>}
        <ul className="divide-y divide-[color:var(--border-soft)]">
          {history.map((c) => (
            <li key={c.id} className="flex items-center gap-3 py-1.5 text-sm">
              <span className="muted w-24 shrink-0">{fmtFull(c.date)}</span>
              <span className="min-w-0 flex-1">
                {testOf(c.testId)?.label ?? c.testId}
                {c.load !== undefined ? ` — ${fmt(c.load, 2)} kg × ${c.reps} à ${fmt(c.bodyweightKg, 1)} kg` : ` — ${fmt(c.value, 2)} ${c.unit}`}
              </span>
              <button aria-label="Supprimer ce checkpoint" className="rounded-lg p-1 hover:bg-black/5 dark:hover:bg-white/10" onClick={() => update((d) => ({ ...d, checkpoints: d.checkpoints.filter((x) => x.id !== c.id) }))}>
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      </Card>
    </>
  )
}

export default function CheckpointsTab({ goTab }: { goTab: (t: TabId) => void }) {
  return (
    <div className="space-y-4">
      <PageTitle title="Rangs & Potentiel" subtitle="Force relative au poids de corps, de E à National" />
      <Tests goTab={goTab} />
      <PotentialPanel goTab={goTab} />
    </div>
  )
}
