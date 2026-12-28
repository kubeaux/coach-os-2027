import { useState } from 'react'
import { Bed, Plus, Trash2, Weight } from 'lucide-react'
import { CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from 'recharts'
import type { CardioEntry } from '../types'
import { useDb } from '../lib/store'
import { patchDaily } from '../lib/actions'
import { addDays, fmtLong, fmtShort, todayStr } from '../lib/dates'
import { avgWeight, dailyOf, fmt, stepsTarget, uid, weightSeries } from '../lib/calc'
import { ChartTip } from '../components/ChartTip'
import { Alert, Bar, Btn, Card, Empty, Field, NumField, PageTitle, inputCls } from '../components/ui'

type Row = { date: string; label: string; weight: number | null; avg7: number | null }
const TYPES = ['Boxe', 'Sled', 'Corde à sauter', 'Course', 'Vélo', 'Marche rapide', 'Autre']

export default function RecoveryTab() {
  const { db, update } = useDb()
  const t = db.settings.targets
  const today = todayStr()
  const [date, setDate] = useState(today)
  const d = dailyOf(db, date)
  const [cType, setCType] = useState('Vélo')
  const [cMin, setCMin] = useState<number | undefined>(20)
  const [cInt, setCInt] = useState<CardioEntry['intensity']>('Facile')
  const [days, setDays] = useState(42)

  const set = (patch: Parameters<typeof patchDaily>[2]) => update((x) => patchDaily(x, date, patch))
  const series = weightSeries(db, addDays(today, -(days - 1)), today)
  const data = series.map((s) => ({ ...s, label: fmtShort(s.date) }))
  const hasWeights = data.some((s) => s.weight !== null)
  const thisWeek = avgWeight(db, addDays(today, -6), today)
  const prevWeek = avgWeight(db, addDays(today, -13), addDays(today, -7))
  const delta = thisWeek !== null && prevWeek !== null ? thisWeek - prevWeek : null
  const pct = delta !== null && prevWeek ? (delta / prevWeek) * 100 : null

  const addCardio = () => {
    if (!cMin || cMin <= 0) return
    const e: CardioEntry = { id: uid(), type: cType, minutes: Math.round(cMin), intensity: cInt }
    update((x) => patchDaily(x, date, { cardio: [...(dailyOf(x, date).cardio ?? []), e] }))
  }

  const sleepTone = (d.sleep ?? 0) >= t.sleep ? 'green' : 'amber'
  const stepsT = stepsTarget(db, date)

  return (
    <div className="space-y-4">
      <PageTitle title="Récup & Cardio" subtitle="Saisie du matin : 30 secondes, tous les jours." />

      <Card title="Saisie du jour" icon={<Bed size={16} className="text-sky-500" />} action={<input type="date" className={`${inputCls} !w-auto`} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />}>
        <div className="mb-3 text-xs text-slate-500 dark:text-slate-400">{fmtLong(date)}</div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Poids du matin (kg)" hint="à jeun, après les toilettes"><NumField value={d.weight} step={0.1} placeholder="72,8" onCommit={(v) => set({ weight: v })} /></Field>
          <Field label="Sommeil (h)" hint={`cible ${t.sleep}–9 h`}><NumField value={d.sleep} step={0.25} placeholder="7,5" onCommit={(v) => set({ sleep: v })} /></Field>
          <Field label="Pas" hint={`cible ${fmt(stepsT, 0)}`}><NumField value={d.steps} placeholder="8000" onCommit={(v) => set({ steps: v === undefined ? undefined : Math.round(v) })} /></Field>
          <Field label="Hydratation (L)" hint={`cible ${fmt(t.water)} L`}><NumField value={d.water} step={0.25} placeholder="2,5" onCommit={(v) => set({ water: v })} /></Field>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div><div className="mb-1 flex justify-between text-xs text-slate-600 dark:text-slate-400"><span>Sommeil</span><span>{fmt(d.sleep ?? 0)} / {t.sleep} h</span></div><Bar value={d.sleep ?? 0} max={t.sleep} tone={sleepTone} /></div>
          <div><div className="mb-1 flex justify-between text-xs text-slate-600 dark:text-slate-400"><span>Pas</span><span>{fmt(d.steps ?? 0, 0)} / {fmt(stepsT, 0)}</span></div><Bar value={d.steps ?? 0} max={stepsT} /></div>
          <div><div className="mb-1 flex justify-between text-xs text-slate-600 dark:text-slate-400"><span>Eau</span><span>{fmt(d.water ?? 0)} / {fmt(t.water)} L</span></div><Bar value={d.water ?? 0} max={t.water} tone="blue" /></div>
        </div>
        {(d.sleep ?? 99) < 6 && <Alert tone="amber" className="mt-3">Nuit courte : c’est ton premier levier de récupération. Vise le lit à 23 h et une sieste de 20–30 min avant 15 h.</Alert>}
      </Card>

      <Card title="Cardio & conditionnement">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Type"><select className={inputCls} value={cType} onChange={(e) => setCType(e.target.value)}>{TYPES.map((x) => <option key={x}>{x}</option>)}</select></Field>
          <Field label="Durée (min)"><NumField value={cMin} onCommit={setCMin} placeholder="20" /></Field>
          <Field label="Intensité"><select className={inputCls} value={cInt} onChange={(e) => setCInt(e.target.value as CardioEntry['intensity'])}><option>Facile</option><option>Modérée</option><option>Intense</option></select></Field>
          <div className="flex items-end"><Btn variant="primary" className="w-full" onClick={addCardio}><Plus size={16} /> Ajouter</Btn></div>
        </div>
        <ul className="mt-3 space-y-1.5">
          {(d.cardio ?? []).map((c) => (
            <li key={c.id} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800/60">
              <span><b>{c.type}</b> · {c.minutes} min · {c.intensity}</span>
              <button className="text-slate-400 hover:text-rose-600" onClick={() => set({ cardio: (d.cardio ?? []).filter((x) => x.id !== c.id) })} aria-label="Supprimer"><Trash2 size={14} /></button>
            </li>
          ))}
          {(d.cardio ?? []).length === 0 && <li className="text-sm text-slate-500 dark:text-slate-400">Rien de saisi ce jour-là.</li>}
        </ul>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Profil : 1 × 20 min en zone 2 par semaine, facultatif en phase A. Évite l’intensité la veille d’une séance bas du corps.</p>
      </Card>

      <Card
        title="Poids : points quotidiens et moyenne 7 jours"
        icon={<Weight size={16} className="text-emerald-600" />}
        action={<select className={`${inputCls} !w-auto`} value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={14}>14 jours</option><option value={42}>6 semaines</option><option value={84}>12 semaines</option></select>}
      >
        <Alert tone="amber" className="mb-3">Ne change <b>jamais</b> tes calories sur un seul jour : l’eau, le sel et le glycogène font bouger la balance. Compare seulement les moyennes de 7 jours, sur 2 semaines de suite.</Alert>
        {hasWeights ? (
          <div className="h-72 w-full">
            <ResponsiveContainer>
              <ComposedChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -12 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.25} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="#94a3b8" interval="preserveStartEnd" minTickGap={24} />
                <YAxis domain={['dataMin - 0.5', 'dataMax + 0.5']} tick={{ fontSize: 11 }} stroke="#94a3b8" tickFormatter={(v: number) => fmt(v, 1)} />
                <Tooltip
                  cursor={{ stroke: '#94a3b8', strokeDasharray: '3 3' }}
                  content={(p) => (
                    <ChartTip<Row>
                      {...p}
                      render={(r) => (
                        <>
                          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">{fmtLong(r.date)}</div>
                          <div className="flex items-baseline justify-between gap-4">
                            <span className="text-slate-600 dark:text-slate-300">Pesée du jour</span>
                            <b className="tabular-nums text-lg">{r.weight === null ? '—' : `${fmt(r.weight, 1)} kg`}</b>
                          </div>
                          <div className="flex items-baseline justify-between gap-4">
                            <span className="text-emerald-700 dark:text-emerald-400">Moyenne 7 jours</span>
                            <b className="tabular-nums text-lg text-emerald-700 dark:text-emerald-400">{r.avg7 === null ? '—' : `${fmt(r.avg7, 1)} kg`}</b>
                          </div>
                          {r.weight !== null && r.avg7 !== null && (
                            <div className="mt-1 text-xs tabular-nums text-slate-600 dark:text-slate-300">
                              Écart à la moyenne : {r.weight - r.avg7 > 0 ? '+' : ''}{fmt(r.weight - r.avg7, 1)} kg
                            </div>
                          )}
                        </>
                      )}
                    />
                  )}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Scatter name="Pesée du jour" dataKey="weight" fill="#94a3b8" />
                <Line name="Moyenne 7 jours" type="monotone" dataKey="avg7" stroke="#10b981" strokeWidth={4} dot={false} connectNulls isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        ) : <Empty>Saisis ton poids du matin pour voir la courbe.</Empty>}
        <div className="mt-3 grid grid-cols-3 gap-2 text-center text-sm">
          <div className="rounded-2xl bg-slate-50 p-3 dark:bg-slate-800/60"><div className="text-xs text-slate-600 dark:text-slate-400">Moyenne 7 j</div><div className="text-lg font-bold">{fmt(thisWeek, 1)} kg</div></div>
          <div className="rounded-2xl bg-slate-50 p-3 dark:bg-slate-800/60"><div className="text-xs text-slate-600 dark:text-slate-400">Semaine d’avant</div><div className="text-lg font-bold">{fmt(prevWeek, 1)} kg</div></div>
          <div className="rounded-2xl bg-slate-50 p-3 dark:bg-slate-800/60"><div className="text-xs text-slate-500">Variation</div><div className="text-lg font-bold">{delta === null ? '—' : `${delta > 0 ? '+' : ''}${fmt(delta, 2)} kg`}</div><div className="text-[11px] text-slate-500 dark:text-slate-400">{pct === null ? '' : `${pct > 0 ? '+' : ''}${fmt(pct, 2)} % / sem. (cible +0,25 à +0,5 %)`}</div></div>
        </div>
      </Card>
    </div>
  )
}
