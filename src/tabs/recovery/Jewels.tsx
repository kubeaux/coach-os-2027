import { Area, AreaChart, Bar, BarChart, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useDb } from '../../lib/store'
import { fmtShort, todayStr, weekdayOf } from '../../lib/dates'
import { avg, dailyOf, fmt } from '../../lib/calc'
import { checkinSource, dailySource, hrvMetricOf, hrvStatus, lastDays, series } from '../../lib/recovery'
import HrvLabel from '../../components/HrvLabel'
import { CardHead, MUTED, Src, dayLetter } from './bits'

const TIP = { background: '#20211C', border: 'none', borderRadius: 12, color: '#F3F1EC', fontSize: 12 }
const Blank = ({ children }: { children: React.ReactNode }) => <p className="mt-4 rounded-2xl border border-dashed border-white/15 p-4 text-center text-sm" style={MUTED}>{children}</p>
const stressColor = (s: number) => (s <= 2 ? '#74A87F' : s === 3 ? '#D48436' : '#E0707C')

export default function Jewels() {
  const { db } = useDb()
  const today = todayStr()
  const target = db.settings.targets.sleep

  // Sommeil
  const week = lastDays(today, 7)
  const nights = week.map((date) => ({ date, label: dayLetter(weekdayOf(date)), h: dailyOf(db, date).sleep ?? null }))
  const sleepAvg = avg(nights.map((n) => n.h).filter((x): x is number => x !== null))
  const quality = avg(week.map((d) => db.checkins[d]?.sleepQuality).filter((x): x is number => x !== undefined))

  // HRV, sinon pouls au repos
  const hrv = hrvStatus(db, today)
  const rhr7 = avg(week.map((d) => db.checkins[d]?.restingHr).filter((x): x is number => x !== undefined))
  const metric = hrv ? 'hrv' : 'restingHr'
  const sdnn = hrv !== null && hrvMetricOf(db, today) === 'SDNN'
  const curve = series(db, today, 30, metric).map((p) => ({ ...p, label: fmtShort(p.date) }))
  const known = curve.filter((p) => p.value !== null)
  const mean = avg(known.map((p) => p.value as number))
  const lastRhr = known[known.length - 1]?.value ?? null
  const hasHeart = known.length > 0

  // Stress 14 jours
  const stress = lastDays(today, 14).map((date) => ({ date, v: db.checkins[date]?.stress }))
  const hasStress = stress.some((s) => s.v !== undefined)

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <section className="card-olive flex flex-col p-5" aria-label="Sommeil et récupération">
        <CardHead title="Sommeil & Récupération"><Src of={week.map((d) => dailySource(db, d, 'sleep'))} /></CardHead>
        {sleepAvg === null ? <Blank>Renseigne tes heures de sommeil au check-in ou importe-les.</Blank> : (
          <>
            <div className="font-editorial mt-3 text-5xl leading-none">{fmt(sleepAvg, 1)}<span className="text-xl" style={MUTED}> h · moy. 7 j</span></div>
            <div className="mt-1 text-xs" style={MUTED}>Cible {fmt(target, 1)}–9 h · qualité {quality === null ? 'non renseignée' : `${fmt(quality, 1)} / 5`}</div>
            <div className="mt-4 h-28 w-full">
              <ResponsiveContainer>
                <BarChart data={nights} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#A8A498' }} axisLine={false} tickLine={false} />
                  <YAxis hide domain={[0, 10]} />
                  <Tooltip cursor={{ fill: 'rgba(255,255,255,0.06)' }} contentStyle={TIP} />
                  <ReferenceLine y={target} stroke="#F1F0EA" strokeOpacity={0.45} strokeDasharray="4 4" />
                  <Bar name="Sommeil (h)" dataKey="h" radius={[6, 6, 6, 6]} isAnimationActive={false}>
                    {nights.map((n) => <Cell key={n.date} fill={(n.h ?? 0) >= target ? '#74A87F' : '#D48436'} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </section>

      <section className="card-wine flex flex-col p-5" aria-label="HRV et pouls">
        <CardHead title={hrv || !hasHeart ? 'HRV & Pouls' : 'Pouls au repos'}><Src of={curve.map((p) => checkinSource(db, p.date, metric))} /></CardHead>
        {hrv && <HrvLabel sdnn={sdnn} />}
        {!hasHeart ? <Blank>Renseigne ton pouls/HRV au check-in ou synchronise Apple Santé.</Blank> : (
          <>
            <div className="mt-3 flex flex-wrap items-baseline gap-x-3">
              <span className="font-editorial text-5xl leading-none">{hrv ? fmt(hrv.value, 0) : fmt(lastRhr, 0)}<span className="text-xl" style={MUTED}> {hrv ? 'ms' : 'bpm'}</span></span>
              {hrv && <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-semibold">{hrv.label ?? 'Référence en cours'}</span>}
            </div>
            <div className="mt-1 text-xs" style={MUTED}>
              Pouls repos · moy. 7 j : {rhr7 === null ? 'non renseigné' : `${fmt(rhr7, 0)} bpm`}{' '}
              {hrv && <Src of={week.map((d) => checkinSource(db, d, 'restingHr'))} />}
              {hrv && !hrv.label && ` · ${hrv.count}/8 mesures pour comparer`}
            </div>
            <div className="mt-4 h-28 w-full">
              <ResponsiveContainer>
                <AreaChart data={curve} margin={{ top: 6, right: 4, bottom: 0, left: 4 }}>
                  <defs><linearGradient id="rose" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#E07C93" stopOpacity={0.45} /><stop offset="1" stopColor="#E07C93" stopOpacity={0} /></linearGradient></defs>
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#C9B3BA' }} axisLine={false} tickLine={false} minTickGap={30} />
                  <YAxis hide domain={['dataMin - 4', 'dataMax + 4']} />
                  <Tooltip contentStyle={TIP} />
                  {mean !== null && <ReferenceLine y={mean} stroke="#FBF5F7" strokeOpacity={0.45} strokeDasharray="4 4" />}
                  <Area name={hrv ? (sdnn ? 'HRV SDNN (ms)' : 'HRV (ms)') : 'Pouls (bpm)'} type="monotone" dataKey="value" stroke="#E07C93" strokeWidth={2.5} fill="url(#rose)" connectNulls dot={known.length < 3} isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </section>

      <section className="card-olive flex flex-col p-5" aria-label="Stress et récupération">
        <CardHead title="Stress & Récup"><Src of={stress.map((s) => checkinSource(db, s.date, 'stress'))} /></CardHead>
        {!hasStress ? <Blank>Note ton stress au check-in : 14 jours se dessinent ici.</Blank> : (
          <>
            <ul className="mt-5 flex h-36 items-end justify-between gap-1" aria-label="Stress des 14 derniers jours">
              {stress.map((s) => (
                <li key={s.date} className="flex h-full flex-1 flex-col items-center justify-end gap-1" title={`${fmtShort(s.date)} : ${s.v === undefined ? 'non renseigné' : `stress ${s.v} / 5`}`}>
                  <span className={`w-full max-w-3 rounded-full ${s.v === undefined ? 'border border-dashed border-white/20' : ''}`} style={s.v === undefined ? { height: '12%' } : { height: `${20 + s.v * 16}%`, background: stressColor(s.v) }} />
                  <span className="text-[9px]" style={MUTED}>{dayLetter(weekdayOf(s.date))}</span>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex flex-wrap gap-3 text-xs" style={MUTED}>
              {[['#74A87F', 'Repos / récup'], ['#D48436', 'Modéré'], ['#E0707C', 'Élevé']].map(([c, l]) => <span key={l} className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: c }} />{l}</span>)}
            </div>
          </>
        )}
      </section>
    </div>
  )
}
