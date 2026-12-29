import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { JointStatus, JointZone } from '../../types'
import { useDb } from '../../lib/store'
import { WEEKDAYS, todayStr, weekdayOf } from '../../lib/dates'
import { acwr, fmt, readiness } from '../../lib/calc'
import { ZONE_LABEL, batteryDay, batteryScore, lastDays, readinessTag, recoveryTime, checkinSource, dailySource } from '../../lib/recovery'
import { ZonePills } from '../../components/ZonePills'
import { Alert, Card } from '../../components/ui'
import { CardHead, MUTED, Src, dayLetter } from './bits'

const TONE = { green: 'var(--tx-sage)', amber: 'var(--tx-amber)', red: 'var(--tx-rose)', slate: 'var(--muted)' }

export default function TopRow() {
  const { db, update } = useDb()
  const today = todayStr()
  const rd = readiness(db, today)
  const rec = recoveryTime(db)
  // Readiness est un calcul ; « Importé » s'ajoute si une donnée du jour utilisée vient d'un import.
  const fed = [dailySource(db, today, 'sleep'), checkinSource(db, today, 'morningEnergy'), checkinSource(db, today, 'stress')].includes('importe')
  const load = acwr(db, today)
  const pain = (Object.keys(db.soreness) as JointZone[]).filter((z) => db.soreness[z]?.status === 'douleur')
  const setZone = (z: JointZone, status: JointStatus) => update((d) => ({ ...d, soreness: { ...d.soreness, [z]: { ...d.soreness[z], status, date: today } } }))

  const score = batteryScore(db, today)
  const week = lastDays(today, 7).map((date) => {
    const b = batteryDay(db, date)
    return { date, label: dayLetter(weekdayOf(date)), recharge: b.charge, depense: b.drain }
  })
  const best = (k: 'recharge' | 'depense') =>
    week.filter((w) => (w[k] ?? 0) > 0).sort((a, b) => (b[k] as number) - (a[k] as number))[0]
  const dayName = (date: string) => WEEKDAYS[weekdayOf(date) - 1].toLowerCase()
  const top = best('recharge')
  const cost = best('depense')

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <section className="card-paper p-4" aria-label="Readiness">
            <div className="text-xs font-semibold tracking-wide uppercase" style={MUTED}>Readiness</div>
            <div className="font-editorial mt-2 text-5xl leading-none">{rd.score ?? '—'}<span className="text-lg" style={MUTED}> / 100</span></div>
            {rd.score !== null ? (
              <>
                <div className="mt-2 flex items-center gap-1.5 text-sm font-semibold">{readinessTag(rd.score)} <Src of={['estime', fed ? 'importe' : null]} /></div>
                <div className="mt-1 text-xs" style={MUTED}>Calculé avec : {rd.parts.map((p) => p.label.toLowerCase()).join(', ')}</div>
              </>
            ) : <div className="mt-2 text-xs" style={MUTED}>Saisis ton sommeil ou ton énergie du matin.</div>}
          </section>
          <section className="card-paper p-4" aria-label="Temps de récupération estimé">
            <div className="text-xs font-semibold tracking-wide uppercase" style={MUTED}>Temps de récup estimé</div>
            <div className="font-editorial mt-2 text-5xl leading-none">{rec === null ? '—' : rec.hours === 0 ? 'Prêt' : <>{rec.hours}<span className="text-lg" style={MUTED}> h restantes</span></>}</div>
            <div className="mt-2 flex items-center gap-1.5 text-xs" style={MUTED}>{rec ? <><Src of="estime" /> d’après tes dernières séances</> : 'Aucune séance enregistrée pour l’instant.'}</div>
          </section>
          <section className="card-paper p-4" aria-label="Ratio de charge">
            <div className="text-xs font-semibold tracking-wide uppercase" style={MUTED}>Ratio de charge (ACWR)</div>
            <div className="font-editorial mt-2 text-5xl leading-none">{load.ratio === null ? '—' : fmt(load.ratio, 2)}</div>
            <div className="mt-2 text-sm font-semibold" style={{ color: TONE[load.tone] }}>{load.label}</div>
            <div className="mt-1 text-xs" style={MUTED}>{load.ratio === null ? 'Il faut 4 semaines de séances. ' : ''}Calculé depuis tes séances</div>
          </section>
        </div>

        <Card title="Zones sensibles / Articulaires" className="flex-1">
          <ZonePills value={db.soreness} onCycle={setZone} />
          <p className="mt-3 text-xs" style={MUTED}>Un clic : OK → Tension → Douleur. Une zone reste dans son état tant que tu ne la changes pas.</p>
          {pain.length > 0 && (
            <Alert tone="red" className="mt-3">
              <b>Précaution ({pain.map((z) => ZONE_LABEL[z]).join(', ')}) :</b> ne force pas sur le mouvement qui provoque la douleur, adapte ou substitue-le. Si elle persiste, demande un avis médical ou kiné.
            </Alert>
          )}
        </Card>
      </div>

      <section className="card-obsidian flex flex-col p-5" aria-label="Batterie corporelle">
        <CardHead title="Batterie Corporelle"><Src of="estime" /></CardHead>
        <div className="font-editorial mt-3 text-7xl leading-none">{score ?? '—'}<span className="text-xl" style={MUTED}> / 100</span></div>
        <p className="mt-1 text-xs" style={MUTED}>{score === null ? 'Saisis ton sommeil ou ton énergie ce matin.' : 'Sommeil, énergie, entraînement et stress.'}</p>
        {week.some((w) => w.recharge !== null || w.depense !== null) ? (
          <>
            <div className="mt-4 h-40 w-full">
              <ResponsiveContainer>
                <BarChart data={week} margin={{ top: 4, right: 0, bottom: 0, left: 0 }} barGap={2}>
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#A8A498' }} axisLine={false} tickLine={false} />
                  <YAxis hide domain={[0, 100]} />
                  <Tooltip cursor={{ fill: 'rgba(255,255,255,0.06)' }} contentStyle={{ background: '#20211C', border: 'none', borderRadius: 12, color: '#F3F1EC', fontSize: 12 }} />
                  <Bar name="Recharge" dataKey="recharge" fill="#74A87F" radius={[6, 6, 6, 6]} isAnimationActive={false} />
                  <Bar name="Dépense" dataKey="depense" fill="#D48436" radius={[6, 6, 6, 6]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <dl className="mt-3 space-y-1 border-t border-white/10 pt-3 text-sm">
              <div className="flex justify-between gap-2"><dt style={MUTED}><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#74A87F]" />Meilleure recharge</dt><dd className="font-semibold">{top ? `${dayName(top.date)} · +${top.recharge}` : '—'}</dd></div>
              <div className="flex justify-between gap-2"><dt style={MUTED}><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#D48436]" />Plus grosse dépense</dt><dd className="font-semibold">{cost ? `${dayName(cost.date)} · −${cost.depense}` : '—'}</dd></div>
            </dl>
          </>
        ) : <p className="mt-4 flex-1 rounded-2xl border border-dashed border-white/15 p-4 text-center text-sm" style={MUTED}>La semaine se dessine avec tes check-ins et tes séances.</p>}
      </section>
    </div>
  )
}
