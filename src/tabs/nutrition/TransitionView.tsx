// Nutrition › Transition Végé : compteur du jour, frise, courbe, garde-fou santé.
import { useState, type CSSProperties } from 'react'
import { Minus, Plus } from 'lucide-react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { DietType } from '../../types'
import { useDb } from '../../lib/store'
import { fmtLong, fmtShort, todayStr } from '../../lib/dates'
import { uid } from '../../lib/calc'
import { supplementsOf } from '../../lib/vege'
import { DIETS, NUTRIENTS_FROM, bumpMeal, countsOf, heatmap, nutrientStatus, rememberDiet, taggedCounts, transitionStats, weeklyCurve } from '../../lib/transition'
import { ModeSwitch, ProteinHold, TransitionBar } from '../../components/TransitionCards'
import { Alert, Btn, Card, inputCls } from '../../components/ui'

// Couleurs fixes : le thème Système recolore les classes « emerald » en bleu.
const heat = (pct: number | null): CSSProperties =>
  pct === null ? {} : { background: pct >= 100 ? '#047857' : pct >= 75 ? '#34D399' : pct >= 50 ? '#BEF264' : pct >= 25 ? '#FCD34D' : '#FB7185', color: pct >= 100 ? '#fff' : '#0F172A' }

export default function TransitionView() {
  const { db, update } = useDb()
  const today = todayStr()
  const [picked, setPicked] = useState<string | null>(null)
  const date = picked ?? today
  const stats = transitionStats(db, today)
  const counts = countsOf(db, date)
  const tagged = taggedCounts(db, date)
  const total = counts.omni + counts.pesco + counts.vege + counts.vegan
  const untagged = db.meals.filter((m) => m.date === date && !m.dietType)
  const days = heatmap(db, today)
  const curve = weeklyCurve(db, today)
  const active = stats.pct !== null && stats.pct >= NUTRIENTS_FROM

  const bump = (diet: DietType, delta: 1 | -1) => update((d) => bumpMeal(d, date, diet, delta))
  const addSupplement = (name: string) =>
    update((d) => ({ ...d, supplementsCatalog: [...supplementsOf(d), { id: uid(), name, active: true }], settings: { ...d.settings, supplementsSeeded: true } }))

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title={date === today ? 'Mes repas aujourd’hui' : `Repas du ${fmtLong(date)}`} action={date !== today ? <Btn onClick={() => setPicked(null)}>Revenir à aujourd’hui</Btn> : undefined}>
        <div className="flex items-baseline gap-2"><span className="font-editorial text-6xl leading-none">{total}</span><span className="muted text-sm">repas noté{total > 1 ? 's' : ''}</span></div>
        <div className="mt-3 grid grid-cols-4 gap-2">
          {DIETS.map((d) => (
            <div key={d.id} className="flex flex-col items-stretch gap-1 text-center">
              <Btn variant="primary" className="!px-2 !py-3" onClick={() => bump(d.id, 1)} aria-label={`Ajouter un repas ${d.label}`}><Plus size={14} />{d.label}</Btn>
              <span className="font-editorial text-3xl" data-count={d.id}>{counts[d.id]}</span>
              <Btn variant="ghost" disabled={counts[d.id] <= tagged[d.id]} onClick={() => bump(d.id, -1)} aria-label={`Retirer un repas ${d.label}`}><Minus size={14} /></Btn>
            </div>
          ))}
        </div>
        <p className="muted mt-2 text-xs">Omni = avec viande · Pesco = poisson, sans viande · Végé = sans viande ni poisson · Végan = sans produit animal. Ces chiffres sont le total de ta journée, repas détaillés dans CoachOS compris : s’il en manque un, appuie sur +1 ; s’il y en a un de trop, sur −.</p>
        {untagged.length > 0 && (
          <div className="mt-3 space-y-2">
            <p className="text-sm">{untagged.length} repas sans régime renseigné :</p>
            {untagged.map((m) => (
              <label key={m.id} className="flex items-center gap-2 text-sm">
                <span className="min-w-0 flex-1 truncate">{m.name}</span>
                <select
                  className={`${inputCls} !w-32`} value="" aria-label={`Régime de ${m.name}`}
                  onChange={(e) => { const dietType = e.target.value as DietType; update((d) => rememberDiet({ ...d, meals: d.meals.map((x) => (x.id === m.id ? { ...x, dietType } : x)) }, m.name, dietType)) }}
                >
                  <option value="" disabled>Choisir…</option>
                  {DIETS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
                </select>
              </label>
            ))}
          </div>
        )}
      </Card>

      <Card title="Ma progression">
        <TransitionBar />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <ModeSwitch />
          <div className="flex items-center gap-1 text-xs" role="group" aria-label="Fenêtre de calcul">
            {([14, 30] as const).map((n) => (
              <button key={n} aria-pressed={stats.size === n} onClick={() => update((d) => ({ ...d, vegeTransition: { ...d.vegeTransition, windowDays: n } }))} className={`rounded-full px-3 py-1 font-medium ${stats.size === n ? 'bg-emerald-600 text-white' : 'border border-[color:var(--border-soft)]'}`}>{n} jours</button>
            ))}
          </div>
        </div>
        <div className="mt-2"><ProteinHold /></div>
      </Card>

      <Card title="30 derniers jours">
        <div className="grid grid-cols-10 gap-1">
          {days.map((d) => (
            <button
              key={d.date} onClick={() => setPicked(d.date === today ? null : d.date)} aria-pressed={d.date === date}
              aria-label={`${fmtLong(d.date)} : ${d.pct === null ? 'rien noté' : `${d.pct} %, ${d.meals} repas`}`}
              title={`${fmtShort(d.date)} · ${d.pct === null ? 'rien noté' : `${d.pct} %`}`}
              style={heat(d.pct)}
              className={`aspect-square rounded-md text-[10px] ${d.pct === null ? 'border border-dashed border-[color:var(--border-soft)]' : ''} ${d.date === date ? 'ring-2 ring-sky-500' : ''}`}
            >{Number(d.date.slice(8))}</button>
          ))}
        </div>
        <p className="muted mt-2 text-xs">Du rouge (0 %) au vert foncé (100 %) ; pointillés : rien noté. Touche un jour pour le compléter avec les boutons ci-dessus.</p>
      </Card>

      <Card title="Évolution par semaine">
        {curve.every((w) => w.pct === null) ? (
          <p className="muted text-sm">La courbe apparaît dès le premier repas noté.</p>
        ) : (
          <div className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={curve.map((w) => ({ ...w, label: fmtShort(w.week) }))} margin={{ left: -20, right: 8, top: 8 }}>
                <CartesianGrid stroke="#64748B33" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--muted)' }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: 'var(--muted)' }} />
                <Tooltip formatter={(v) => [`${v} %`, 'Transition']} />
                <Line dataKey="pct" stroke="#10B981" strokeWidth={2.5} dot={{ r: 3 }} connectNulls={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
        <p className="muted text-xs">Semaines du lundi au dimanche (date du lundi). Une semaine sans repas reste vide.</p>
      </Card>

      <div className="lg:col-span-2">
        <Card title="Micronutriments clés">
          {!active ? (
            <p className="muted text-sm">Ce rappel s’active à partir de {NUTRIENTS_FROM} % de transition.</p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {nutrientStatus(db, today).map((n) => (
                <li key={n.id} className="rounded-2xl border border-[color:var(--border-soft)] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold">
                    {n.label}
                    <span className={`text-xs font-medium ${n.state === 'coche' ? 'text-emerald-600 dark:text-emerald-400' : 'muted'}`}>
                      {n.state === 'coche' ? `✓ ${n.names.join(', ')} coché` : n.state === 'liste' ? `${n.names.join(', ')} : pas coché` : 'pas de complément suivi'}
                    </span>
                  </div>
                  <p className="muted mt-1 text-xs">{n.food}</p>
                  {n.state === 'absent' && n.add && <Btn variant="ghost" onClick={() => addSupplement(n.add!)}>Ajouter à ma liste</Btn>}
                </li>
              ))}
            </ul>
          )}
          <Alert tone="blue" className="mt-3">Repères généraux, sans dosage. Un bilan sanguin chez ton médecin reste la référence.</Alert>
        </Card>
      </div>
    </div>
  )
}
