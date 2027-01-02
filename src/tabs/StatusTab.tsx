import { useMemo, useState } from 'react'
import { Bot, Dumbbell, Flame, ScrollText } from 'lucide-react'
import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ResponsiveContainer, Tooltip } from 'recharts'
import type { TabId } from '../types'
import { useDb } from '../lib/store'
import { todayStr } from '../lib/dates'
import { RANK_COLOR, globalRank } from '../lib/RankEngine'
import { ATTRIBUTES, attributeScores, dayReadiness, jarvis, levelFromXp, lifeBalance, streak, totalXp, xpEvents } from '../lib/hunter'
import MuscleBodyMap from '../components/MuscleBodyMap'
import { FreshBanner } from '../components/ActingCommon'
import { PotentialStatusCard, TransitionStatusCard } from '../components/TransitionCards'
import DayCard from '../components/DayCard'
import SkillsCard from '../components/SkillsCard'
import DayPlanCard from '../components/DayPlanCard'
import { currentQuarter, quarterBadge } from '../lib/schedule'
import { Btn, Card } from '../components/ui'

function EnergySlider({ today }: { today: string }) {
  const { db, update } = useDb()
  const { score, from } = dayReadiness(db, today)
  const [drag, setDrag] = useState<number | null>(null)
  const shown = drag ?? score
  // Enregistré au relâchement seulement. La provenance des autres mesures du jour (importées) ne change pas.
  const commit = () => {
    if (drag === null) return
    update((d) => {
      const c = d.checkins[today] ?? { date: today, source: 'saisi' as const }
      return { ...d, checkins: { ...d.checkins, [today]: { ...c, battery: drag, updatedAt: new Date().toISOString() } } }
    })
    setDrag(null)
  }
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <label htmlFor="energie" className="text-sm font-medium">Énergie / Readiness du jour</label>
        <span className="font-editorial text-4xl">{shown === null ? '—' : `${shown} %`}</span>
      </div>
      <input
        id="energie" type="range" min={0} max={100} step={5} value={shown ?? 50}
        onChange={(e) => setDrag(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit}
        className="mt-2 w-full accent-sky-500"
      />
      <p className="muted text-xs">
        {from === 'curseur' ? 'Saisi par toi.' : from === 'calcul' ? 'Estimé d’après ton sommeil et ton énergie — déplace le curseur pour le corriger.' : 'Aucune donnée aujourd’hui.'}
      </p>
    </div>
  )
}

export default function StatusTab({ goTab, goLive, openTransition }: { goTab: (t: TabId) => void; goLive: () => void; openTransition: () => void }) {
  const { db } = useDb()
  const today = todayStr()
  const events = useMemo(() => xpEvents(db, today), [db, today])
  const xp = totalXp(events)
  const { level, into, need } = levelFromXp(xp)
  const attrs = attributeScores(events)
  const balance = lifeBalance(events, today)
  const { rank, tested } = useMemo(() => globalRank(db, today), [db, today])
  const serie = streak(events, today, db.dayModes)

  return (
    <div className="space-y-4">
      <section className="rounded-3xl border border-sky-400/30 bg-[#0B0F17] p-5 text-white shadow-[0_0_30px_-12px_#38BDF8]">
        <div className="flex flex-wrap items-center gap-5">
          <div
            className="flex h-20 w-20 shrink-0 flex-col items-center justify-center rounded-2xl border-2"
            style={{ borderColor: rank ? RANK_COLOR[rank] : '#39445A', color: rank ? RANK_COLOR[rank] : '#8B93A7' }}
          >
            <span className={`font-editorial leading-none ${rank === 'National' ? 'text-base' : 'text-4xl'}`}>{rank ?? '—'}</span>
            <span className="text-[10px] tracking-widest uppercase">Rang</span>
          </div>
          <div className="min-w-[14rem] flex-1">
            <p className="flex flex-wrap items-center gap-2 text-xs tracking-[0.25em] text-[#38BDF8] uppercase">
              Chasseur
              <button onClick={() => goTab('objectifs')} className="rounded-full border border-[#F59E0B]/50 px-2 py-0.5 tracking-normal text-[#F59E0B] normal-case">{quarterBadge(currentQuarter(today))}</button>
            </p>
            <h1 className="font-editorial text-3xl leading-tight">{db.settings.firstName} · Niveau {level}</h1>
            <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-label="Expérience" aria-valuemin={0} aria-valuemax={need} aria-valuenow={into}>
              <div className="h-full rounded-full bg-gradient-to-r from-[#0EA5E9] to-[#7DD3FC] shadow-[0_0_10px_#38BDF8] transition-all duration-700" style={{ width: `${(into / need) * 100}%` }} />
            </div>
            <p className="mt-1 text-xs text-white/60">
              {into} / {need} XP avant le niveau {level + 1}
              {tested === 0 ? ' · rang non évalué : ajoute un checkpoint' : ` · rang médian de ${tested} test(s)`}
            </p>
          </div>
          <div className="flex items-center gap-2 text-[#F59E0B]" title="Jours d’affilée avec au moins une action">
            <Flame size={22} />
            <span className="font-editorial text-3xl">{serie}</span>
            <span className="text-xs text-white/60">jour{serie > 1 ? 's' : ''}</span>
          </div>
        </div>
      </section>

      <FreshBanner />

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <DayPlanCard goTab={goTab} />
        <DayCard goTab={goTab} />
        <PotentialStatusCard onOpen={() => goTab('checkpoints')} />
        <TransitionStatusCard onOpen={openTransition} />

        <Card title="Jarvis" icon={<Bot size={20} />}>
          <EnergySlider today={today} />
          <p className="mt-3 rounded-2xl border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-sm">{jarvis(db, today)}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Btn variant="primary" onClick={goLive}><Dumbbell size={15} /> Séance Live</Btn>
            <Btn onClick={() => goTab('quetes')}><ScrollText size={15} /> Quêtes</Btn>
          </div>
        </Card>

        <SkillsCard />

        <Card title="Attributs">
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {ATTRIBUTES.map((a) => (
              <li key={a.id} className="rounded-2xl border border-[color:var(--border-soft)] p-2.5 text-center" title={`${a.label} — ${a.source}`}>
                <div className="text-xs font-semibold tracking-widest text-sky-700 dark:text-sky-300">{a.code}</div>
                <div className="font-editorial text-3xl leading-tight">{attrs[a.id].level || '—'}</div>
                <div className="muted text-[11px]">{attrs[a.id].xp} XP</div>
              </li>
            ))}
          </ul>
          <p className="muted mt-2 text-xs">Calculés depuis le {db.settings.hunterSince?.split('-').reverse().join('/') ?? 'jour d’activation'} à partir de tes actions réelles. Survole un attribut pour voir ce qui le nourrit.</p>
        </Card>

        <Card title="Équilibre de vie · 30 jours">
          {balance.every((b) => b.xp === 0) ? (
            <p className="muted text-sm">La roue se dessine dès que tu coches des quêtes, des tâches ou que tu enregistres des séances.</p>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={balance} outerRadius="72%">
                  <PolarGrid stroke="#64748B55" />
                  <PolarAngleAxis dataKey="pillar" tick={{ fontSize: 11, fill: 'var(--muted)' }} />
                  <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
                  <Tooltip formatter={(_v, _n, p) => [`${(p.payload as { xp: number }).xp} XP`, 'Activité']} />
                  <Radar dataKey="value" stroke="#38BDF8" fill="#38BDF8" fillOpacity={0.3} />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card title="Carte musculaire · 7 jours" action={<Btn variant="ghost" onClick={() => goTab('muscles')}>Ouvrir</Btn>}>
          <MuscleBodyMap compact onOpen={() => goTab('muscles')} />
        </Card>
      </div>
    </div>
  )
}
