import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { CartesianGrid, ComposedChart, Legend, Line, LineChart, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from 'recharts'
import type { BodyScan } from '../../types'
import { useDb } from '../../lib/store'
import { addDays, fmtFull, fmtLong, fmtShort, todayStr } from '../../lib/dates'
import { avgWeight, fmt, weightSeries } from '../../lib/calc'
import { dailySource, lastDays } from '../../lib/recovery'
import { ChartTip } from '../../components/ChartTip'
import ScanModal from '../../components/ScanModal'
import { METHOD_LABEL } from '../../lib/checkin'
import { Btn, Card, Confirm, Empty, inputCls } from '../../components/ui'
import { MUTED, Src } from './bits'

type Row = { date: string; label: string; weight: number | null; avg7: number | null }

function Mini({ label, unit, color, data }: { label: string; unit: string; color: string; data: { s: BodyScan; v: number }[] }) {
  const last = data[data.length - 1]
  // Delta uniquement entre deux mesures de même méthode (sinon il ne veut rien dire).
  const prev = last && data.slice(0, -1).filter((x) => x.s.method === last.s.method).pop()
  const delta = last && prev ? Math.round((last.v - prev.v) * 10) / 10 : null
  return (
    <div className="rounded-2xl bg-black/[0.03] p-3 dark:bg-white/[0.05]">
      <div className="flex items-center justify-between text-xs font-semibold tracking-wide uppercase" style={MUTED}>{label}{last && <Src of={last.s.source} />}</div>
      {last ? (
        <>
          <div className="font-editorial mt-1 text-3xl leading-none">{fmt(last.v, 1)}<span className="text-base"> {unit}</span></div>
          <div className="mt-1 text-xs" style={MUTED}>{delta === null ? 'Pas de mesure comparable' : `${delta > 0 ? '+' : ''}${fmt(delta, 1)} ${unit === '%' ? 'pt' : unit} vs ${fmtShort(prev!.s.date)}`}</div>
          {data.length > 1 && (
            <div className="mt-2 h-12">
              <ResponsiveContainer>
                <LineChart data={data.map((x) => ({ d: fmtShort(x.s.date), v: x.v }))} margin={{ top: 4, right: 4, bottom: 4, left: 4 }}>
                  <YAxis hide domain={['dataMin', 'dataMax']} />
                  <XAxis hide dataKey="d" />
                  <Tooltip />
                  <Line name={label} dataKey="v" stroke={color} strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </>
      ) : <div className="mt-2 text-sm" style={MUTED}>Aucune mesure</div>}
    </div>
  )
}

export default function BodyComp() {
  const { db, update } = useDb()
  const today = todayStr()
  const [days, setDays] = useState(42)
  const [add, setAdd] = useState(false)
  const [del, setDel] = useState<BodyScan | null>(null)
  const data = weightSeries(db, addDays(today, -(days - 1)), today).map((s) => ({ ...s, label: fmtShort(s.date) }))
  const thisWeek = avgWeight(db, addDays(today, -6), today)
  const prevWeek = avgWeight(db, addDays(today, -13), addDays(today, -7))
  const delta = thisWeek !== null && prevWeek !== null ? thisWeek - prevWeek : null
  const scans = [...db.bodyScans].sort((a, b) => a.date.localeCompare(b.date))
  const fats = scans.filter((s) => s.bodyFatPct !== undefined).map((s) => ({ s, v: s.bodyFatPct! }))
  const leans = scans.filter((s) => s.leanMassKg !== undefined).map((s) => ({ s, v: s.leanMassKg! }))

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      <Card
        title="Poids : quotidien et moyenne 7 jours"
        action={<select className={`${inputCls} !w-auto`} value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Période"><option value={14}>14 jours</option><option value={42}>6 semaines</option><option value={84}>12 semaines</option></select>}
      >
        <div className="mb-2 flex items-center gap-2 text-xs" style={MUTED}><Src of={lastDays(today, days).map((d) => dailySource(db, d, 'weight'))} />Ne change jamais tes calories sur un seul matin.</div>
        {data.some((s) => s.weight !== null) ? (
          <div className="h-64 w-full">
            <ResponsiveContainer>
              <ComposedChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -12 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.25} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="#94a3b8" interval="preserveStartEnd" minTickGap={24} />
                <YAxis domain={['dataMin - 0.5', 'dataMax + 0.5']} tick={{ fontSize: 11 }} stroke="#94a3b8" tickFormatter={(v: number) => fmt(v, 1)} />
                <Tooltip content={(p) => (
                  <ChartTip<Row> {...p} render={(r) => (
                    <>
                      <div className="mb-1 text-xs font-semibold uppercase">{fmtLong(r.date)}</div>
                      <div className="flex justify-between gap-4"><span>Pesée</span><b>{r.weight === null ? '—' : `${fmt(r.weight, 1)} kg`}</b></div>
                      <div className="flex justify-between gap-4"><span>Moyenne 7 j</span><b>{r.avg7 === null ? '—' : `${fmt(r.avg7, 1)} kg`}</b></div>
                    </>
                  )} />
                )} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Scatter name="Pesée du jour" dataKey="weight" fill="#94a3b8" />
                <Line name="Moyenne 7 jours" type="monotone" dataKey="avg7" stroke="#4E7E56" strokeWidth={4} dot={false} connectNulls isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        ) : <Empty>Saisis ton poids au check-in pour voir la courbe.</Empty>}
        <div className="mt-3 grid grid-cols-3 gap-2 text-center text-sm">
          {[['Moyenne 7 j', thisWeek === null ? '—' : `${fmt(thisWeek, 1)} kg`], ['Semaine d’avant', prevWeek === null ? '—' : `${fmt(prevWeek, 1)} kg`], ['Variation', delta === null ? '—' : `${delta > 0 ? '+' : ''}${fmt(delta, 2)} kg`]].map(([l, v]) => (
            <div key={l} className="rounded-2xl bg-black/[0.03] p-3 dark:bg-white/[0.05]"><div className="text-xs" style={MUTED}>{l}</div><div className="text-lg font-bold">{v}</div></div>
          ))}
        </div>
      </Card>

      <Card title="Scans Corporels" action={<Btn onClick={() => setAdd(true)}><Plus size={14} />Ajouter</Btn>}>
        <div className="grid grid-cols-2 gap-2">
          <Mini label="Masse grasse" unit="%" color="#C95B6E" data={fats} />
          <Mini label="Masse maigre" unit="kg" color="#4E7E56" data={leans} />
        </div>
        {scans.length === 0 ? <p className="mt-3 text-xs" style={MUTED}>Aucun scan : saisis-le à la main ou importe-le. Rien n’est estimé à ta place.</p> : (
          <ul className="mt-3 max-h-48 divide-y divide-[color:var(--border-soft)] overflow-auto text-sm">
            {[...scans].reverse().map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <div className="font-medium">{fmtFull(s.date)}</div>
                  <div className="text-xs" style={MUTED}>{s.method ? METHOD_LABEL[s.method] : s.source === 'importe' ? 'Import' : 'Méthode non précisée'}</div>
                </div>
                <div className="ml-auto text-right text-xs tabular-nums">{s.bodyFatPct !== undefined && <div>{fmt(s.bodyFatPct, 1)} % gras</div>}{s.leanMassKg !== undefined && <div>{fmt(s.leanMassKg, 1)} kg maigre</div>}</div>
                <button onClick={() => setDel(s)} className="p-1.5 hover:text-rose-600" style={MUTED} aria-label={`Supprimer le scan du ${fmtFull(s.date)}`}><Trash2 size={14} /></button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {add && <ScanModal onClose={() => setAdd(false)} />}
      <Confirm open={!!del} danger title="Supprimer ce scan ?" message={del ? `La mesure du ${fmtFull(del.date)} sera retirée.` : ''} confirmLabel="Supprimer" onCancel={() => setDel(null)} onConfirm={() => { update((d) => ({ ...d, bodyScans: d.bodyScans.filter((x) => x.id !== del!.id) })); setDel(null) }} />
    </div>
  )
}
