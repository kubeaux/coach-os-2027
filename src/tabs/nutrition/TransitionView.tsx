// Nutrition › Transition Végé : saisie déjeuner/dîner, adhésion 28 j, plan, frise et sécurité nutritionnelle.
import { useState, type CSSProperties } from 'react'
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { DietType, SafetyKey } from '../../types'
import { useDb } from '../../lib/store'
import { fmtLong, fmtShort, todayStr } from '../../lib/dates'
import { slotOfMeal } from '../../lib/nutrition'
import { DIETS, MAIN_DIETS, MEALS, PHASE_LABEL, WINDOW, heatmap, legacyDays, mainMealOf, microFocus, planOf, rememberDiet, safetyOf, setMainMeal, weeklyCurve } from '../../lib/transition'
import { AdherenceBars, B12Banner, PlanStatus } from '../../components/TransitionCards'
import { Alert, Btn, Card, Field, NumField, inputCls } from '../../components/ui'

// Couleurs fixes : le thème Système recolore les classes « emerald » en bleu.
const heat = (pct: number | null): CSSProperties =>
  pct === null ? {} : { background: pct >= 100 ? '#047857' : pct >= 75 ? '#34D399' : pct >= 50 ? '#BEF264' : pct > 0 ? '#FCD34D' : '#FB7185', color: pct >= 100 ? '#fff' : '#0F172A' }

const SAFETY: { id: SafetyKey; label: string; hint: string }[] = [
  { id: 'b12', label: 'Vitamine B12', hint: '4 µg/j (repère nutritionnel). Supplément obligatoire en végan ou avec peu de laitages : posologie à voir avec médecin ou pharmacien. Ni spiruline ni nori.' },
  { id: 'vitD', label: 'Vitamine D', hint: '15 µg/j.' },
  { id: 'omega3Algae', label: 'Oméga-3 (huile d’algue)', hint: 'ALA ~3 g/j · DHA 250 mg/j · EPA + DHA 500 mg/j.' },
  { id: 'iodizedSalt', label: 'Sel iodé', hint: 'Iode 150 µg/j.' },
  { id: 'calciumFortified', label: 'Calcium (aliments enrichis)', hint: '1 000 mg/j de 18 à 24 ans.' },
  { id: 'ironVitC', label: 'Fer + vitamine C', hint: 'Fer 11 mg/j, avec une source de vitamine C.' },
  { id: 'zincTarget', label: 'Zinc', hint: '14 mg/j.' },
  { id: 'lactoseTestDone', label: 'Test lactose fait', hint: 'Utile avant de choisir tes laitages de transition.' },
]

export default function TransitionView() {
  const { db, update } = useDb()
  const today = todayStr()
  const [picked, setPicked] = useState<string | null>(null)
  const date = picked ?? today
  const vt = db.vegeTransition
  const plan = planOf(vt, today)
  const safety = safetyOf(db, today)
  const days = heatmap(db, today)
  const curve = weeklyCurve(db, today)
  const legacy = legacyDays(db)
  const focus = new Set(microFocus(db, today).map((x) => x.id))
  const untagged = db.meals.filter((m) => m.date === date && !m.dietType && ['dejeuner', 'diner'].includes(slotOfMeal(m) ?? ''))
  const setSafety = (patch: Partial<typeof vt.nutritionSafety>) =>
    update((d) => ({ ...d, vegeTransition: { ...d.vegeTransition, nutritionSafety: { ...d.vegeTransition.nutritionSafety, ...patch } } }))

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="lg:col-span-2"><B12Banner /></div>

      <Card title={date === today ? 'Mes repas aujourd’hui' : `Repas du ${fmtLong(date)}`} action={date !== today ? <Btn onClick={() => setPicked(null)}>Revenir à aujourd’hui</Btn> : undefined}>
        <div className="space-y-3">
          {MEALS.map((meal) => {
            const current = mainMealOf(db, date, meal.id)
            return (
              <div key={meal.id}>
                <div className="flex items-baseline justify-between text-sm"><span className="font-semibold">{meal.label}</span>{current?.from === 'repas' && <span className="muted text-xs">depuis tes repas détaillés</span>}</div>
                <div className="mt-1 grid grid-cols-3 gap-2" role="group" aria-label={meal.label}>
                  {MAIN_DIETS.map((d) => (
                    <button
                      key={d.id} aria-pressed={current?.diet === d.id}
                      onClick={() => update((x) => setMainMeal(x, date, meal.id, current?.from === 'saisie' && current.diet === d.id ? null : d.id))}
                      className={`rounded-full py-2.5 text-sm font-semibold ${current?.diet === d.id ? (d.id === 'omni' ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white') : 'border border-[color:var(--border-soft)]'}`}
                    >{d.label}</button>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
        <p className="muted mt-2 text-xs">Seuls le déjeuner et le dîner comptent. Au moindre écart (jambon, lardons, thon…), note « Omni ». Retoucher ton choix l’efface.</p>
        {untagged.map((m) => (
          <label key={m.id} className="mt-2 flex items-center gap-2 text-sm">
            <span className="min-w-0 flex-1 truncate">{m.name} <span className="muted text-xs">sans régime</span></span>
            <select
              className={`${inputCls} !w-32`} value="" aria-label={`Régime de ${m.name}`}
              onChange={(e) => { const dietType = e.target.value as DietType; update((d) => rememberDiet({ ...d, meals: d.meals.map((x) => (x.id === m.id ? { ...x, dietType } : x)) }, m.name, dietType)) }}
            >
              <option value="" disabled>Choisir…</option>
              {DIETS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
            </select>
          </label>
        ))}
        <p className="muted mt-2 text-xs"><b>Passage au végan</b>, à retirer dans cet ordre : lait → yaourts → fromage → œufs en dernier.</p>
      </Card>

      <Card title={`Adhésion réelle · ${WINDOW} jours`}><AdherenceBars /></Card>

      <Card title="Avancement du plan">
        <PlanStatus actions />
        <p className="muted mt-2 text-xs">Paliers de 4 semaines : 6, 9 puis 12 repas sur 14, ensuite 14/14. Végé dès le {fmtShort(vt.vegStartDate)}, végan dès le {fmtShort(vt.veganStartDate)}. Phase actuelle : {PHASE_LABEL[plan.phase].toLowerCase()}.</p>
      </Card>

      <Card title={`${WINDOW} derniers jours`}>
        <div className="grid grid-cols-7 gap-1">
          {days.map((d) => (
            <button
              key={d.date} onClick={() => setPicked(d.date === today ? null : d.date)} aria-pressed={d.date === date}
              aria-label={`${fmtLong(d.date)} : ${d.pct === null ? 'rien noté' : `${d.pct} % végétarien, ${d.meals} repas`}`}
              style={heat(d.pct)}
              className={`rounded-md py-1.5 text-xs ${d.pct === null ? 'border border-dashed border-[color:var(--border-soft)]' : ''} ${d.date === date ? 'ring-2 ring-sky-500' : ''}`}
            >{Number(d.date.slice(8))}</button>
          ))}
        </div>
        <p className="muted mt-2 text-xs">Part végétarienne des repas notés ; pointillés : rien noté. Touche un jour pour le compléter.</p>
        {legacy.length > 0 && <p className="muted mt-1 text-xs">Ancien journal conservé mais non compté (il ne disait pas déjeuner ou dîner) : {legacy.map(fmtShort).join(', ')}. Reclasse ces jours ci-dessus si tu veux les inclure.</p>}
      </Card>

      <div className="lg:col-span-2">
        <Card title="Évolution par semaine">
          {curve.every((w) => w.vege === null) ? (
            <p className="muted text-sm">La courbe apparaît dès le premier déjeuner ou dîner noté.</p>
          ) : (
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={curve.map((w) => ({ ...w, label: fmtShort(w.week) }))} margin={{ left: -20, right: 8, top: 8 }}>
                  <CartesianGrid stroke="#64748B33" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--muted)' }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: 'var(--muted)' }} />
                  <Tooltip formatter={(v, name) => [`${v} %`, name]} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line name="Végétarien" dataKey="vege" stroke="#10B981" strokeWidth={2.5} dot={{ r: 3 }} connectNulls={false} isAnimationActive={false} />
                  <Line name="Végan" dataKey="vegan" stroke="#84CC16" strokeWidth={2} strokeDasharray="5 4" dot={{ r: 3 }} connectNulls={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>

      <div className="lg:col-span-2">
        <Card title="Sécurité nutritionnelle">
          <p className="muted text-xs">Repères de départ, à vérifier sur ANSES / EFSA. Ces cases ne changent jamais tes pourcentages d’adhésion.</p>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">
            {SAFETY.map((s) => {
              const since = vt.nutritionSafety[s.id]
              return (
                <li key={s.id} className="rounded-2xl border border-[color:var(--border-soft)] p-3">
                  <label className="flex items-center gap-2 text-sm font-semibold">
                    <input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={!!since} onChange={(e) => setSafety({ [s.id]: e.target.checked ? today : null })} />
                    {s.label}
                    {focus.has(s.id) && <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] font-medium">à ce palier</span>}
                    {since && <span className="muted text-xs font-normal">depuis le {fmtShort(since)}</span>}
                  </label>
                  <p className="muted mt-1 text-xs">{s.hint}</p>
                </li>
              )
            })}
            <li className="rounded-2xl border border-[color:var(--border-soft)] p-3 text-sm">
              <div className="font-semibold">Légumineuses : {safety.legumesTarget} g/j</div>
              <p className="muted mt-1 text-xs">75 g/j pendant la phase végé, 120 g/j en végan.</p>
            </li>
            <li className="rounded-2xl border border-[color:var(--border-soft)] p-3">
              <Field label="Dernier bilan sanguin">
                <input type="date" className={inputCls} max={today} value={vt.nutritionSafety.bloodTestDate ?? ''} onChange={(e) => setSafety({ bloodTestDate: e.target.value || null })} />
              </Field>
              <Field label="Légumineuses en végé (g/j)"><NumField value={vt.nutritionSafety.legumesDailyGTarget} onCommit={(v) => { if (v && v > 0) setSafety({ legumesDailyGTarget: Math.round(v) }) }} /></Field>
            </li>
          </ul>
          {safety.bloodAlert && (
            <Alert tone="amber" className="mt-3">
              {safety.bloodAlert === 'absent' ? 'Aucun bilan sanguin noté.' : 'Ton dernier bilan a plus de 6 mois.'} Prévois {today <= safety.bloodBefore ? `un bilan de référence avant le ${fmtLong(safety.bloodBefore)}, puis un autre 3 à 6 mois après` : 'un bilan 3 à 6 mois après le départ végan'} : B12 / holotranscobalamine, ferritine, 25-OH vitamine D.
            </Alert>
          )}
          <p className="muted mt-2 text-xs">Repères généraux : ton médecin ou ton pharmacien reste la référence.</p>
        </Card>
      </div>
    </div>
  )
}
