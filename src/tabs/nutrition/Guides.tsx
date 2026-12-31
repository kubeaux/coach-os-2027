// Nutrition › Aujourd'hui : assiette selon le palier, hydratation et timing autour de l'effort.
import { useState } from 'react'
import { useDb } from '../../lib/store'
import { addDays, todayStr } from '../../lib/dates'
import { avgWeight, fmt, sessionForDate } from '../../lib/calc'
import { hasFlorent } from '../../lib/schedule'
import { cutoffLabel, cutoffOf } from '../../lib/nutrition'
import { PHASE_LABEL, plateGuide } from '../../lib/transition'
import { AthletePlate, PLATE_COLORS, PLATE_PARTS, type PlateKind } from '../../components/RecipeVisual'
import { Card } from '../../components/ui'

const URINE = ['#FBF7D5', '#F8EFA8', '#F3E57A', '#EDD84E', '#E2C233', '#C99F22', '#A87B18', '#7D5A12']

export default function Guides({ date }: { date: string }) {
  const { db } = useDb()
  const today = todayStr()
  const session = sessionForDate(db, date)
  const [chosen, setChosen] = useState<PlateKind | null>(null)
  const kind: PlateKind = chosen ?? (session ? 'athlete' : 'general')
  const guide = plateGuide(db, date)
  const cutoff = cutoffOf(db, date)
  const vegan = guide.stage === 'vegan'
  const kg = avgWeight(db, addDays(today, -6), today)
  /** Valeur par kg, convertie avec le poids moyen quand il existe. */
  const perKg = (low: number, high: number, unit: string, digits = 0) =>
    kg === null ? `${fmt(low, 2)} à ${fmt(high, 2)} ${unit}/kg` : `${fmt(low * kg, digits)} à ${fmt(high * kg, digits)} ${unit}`
  const rows = [
    ['legumes', 'Légumes et fruits', guide.foods.legumes],
    ['proteines', 'Protéines', guide.foods.proteines],
    ['feculents', 'Féculents complets', guide.foods.feculents],
    ['laitage', 'En plus', guide.foods.laitage],
  ] as const

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Mon assiette">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Type d’assiette">
          {(Object.keys(PLATE_PARTS) as PlateKind[]).map((k) => (
            <button key={k} aria-pressed={kind === k} onClick={() => setChosen(k)} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${kind === k ? 'bg-[#1C3426] text-[#F4F1EA] dark:bg-[#74A87F] dark:text-[#10170F]' : 'border border-[color:var(--border-soft)]'}`}>{PLATE_PARTS[k].label}</button>
          ))}
        </div>
        <div className="mt-3 flex flex-col items-center gap-3 sm:flex-row sm:items-start">
          <AthletePlate kind={kind} className="w-44 shrink-0" />
          <ul className="min-w-0 space-y-1.5 text-sm">
            {rows.map(([id, label, foods]) => (
              <li key={id}><span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full" style={{ background: PLATE_COLORS[id] }} /><b>{label}</b>{id !== 'laitage' && ` (${PLATE_PARTS[kind][id] === 1 / 3 ? '1/3' : PLATE_PARTS[kind][id] === 1 / 2 ? '1/2' : '1/4'})`} : {foods}</li>
            ))}
          </ul>
        </div>
        <p className="muted mt-2 text-xs">
          {PHASE_LABEL[guide.plan.phase]}{!guide.otherFoods && '.'}
          {guide.otherFoods && ` : ${guide.plan.target} repas sur 14 ${vegan ? 'végans' : 'végétariens'}, comme ci-dessus. Pour les autres : ${guide.otherFoods.proteines.toLowerCase()}.`}
          {vegan && guide.otherFoods && ' On retire le lait, puis les yaourts, le fromage, et les œufs en dernier.'}
          {' '}Proportions à l’œil, pas une pesée : tes cibles restent celles des Réglages.
        </p>
      </Card>

      <div className="space-y-4">
        <Card title="Autour de la séance">
          <p className="text-sm font-medium">{session ? `Séance ${session.name} prévue.` : 'Pas de séance prévue : repères pour un autre effort.'}</p>
          <ul className="mt-2 space-y-1.5 text-sm">
            <li><b>3 à 4 h avant :</b> un repas avec féculents et protéines. Glucides : {perKg(1, 4, 'g')}, compris dans ta cible du jour ({fmt(db.settings.targets.carbs, 0)} g) ; le bas de la fourchette suffit pour une séance de musculation.</li>
            <li><b>Environ 30 min avant :</b> petite collation glucidique (banane, compote, dattes).</li>
            <li><b>Dans l’heure après :</b> 3 à 4 g de glucides pour 1 g de protéines, avec {perKg(0.25, 0.3, 'g')} de protéines ({vegan ? 'boisson soja enrichie, banane, flocons d’avoine' : 'skyr, banane, flocons d’avoine'}).</li>
          </ul>
          {cutoff && (
            <p className="mt-2 rounded-2xl border border-amber-500/50 p-3 text-sm">
              {hasFlorent(db, date) ? 'Cours Florent 19 h 30 – 22 h 30 : récupération et dîner avant de partir, rien au retour.' : `En semaine : récupération terminée avant ${cutoffLabel(cutoff)}, pas de collation à 23 h.`}
            </p>
          )}
          <p className="muted mt-2 text-xs">Le ratio 3:1 à 4:1 vient des sports d’endurance (ISSN 2008) : le total de la journée passe d’abord.</p>
        </Card>

        <Card title="Hydratation : couleur des urines">
          <div className="grid grid-cols-8 gap-1" role="img" aria-label="Échelle de 1 à 8 : 1 à 4 hydraté, 5 à 8 déshydraté">
            {URINE.map((c, i) => <span key={c} className={`rounded-md py-2 text-center text-xs font-semibold ${i >= 6 ? 'text-white' : 'text-slate-900'}`} style={{ background: c }}>{i + 1}</span>)}
          </div>
          <div className="mt-1 grid grid-cols-2 text-xs font-semibold"><span>1 à 4 : hydraté</span><span className="text-right">5 à 8 : déshydraté, bois</span></div>
          <ul className="mt-2 space-y-1 text-sm">
            <li><b>Avant :</b> {perKg(5, 10, 'mL')}, 2 à 4 h avant.</li>
            <li><b>Pendant :</b> 0,4 à 0,8 L par heure, à ajuster à ta sueur.</li>
            <li><b>Après :</b> 1,25 à 1,5 L par kg perdu (pèse-toi avant et après).</li>
          </ul>
          <p className="muted mt-2 text-xs">Un multivitamine (vitamine B2) colore les urines en jaune vif : la couleur ne veut alors plus rien dire. Couleurs indicatives à l’écran.</p>
        </Card>
      </div>
    </div>
  )
}
