// Barre et cartes de transition végé ; carte miroir du potentiel naturel (Statut).
import { Leaf, Mountain } from 'lucide-react'
import type { TransitionMode } from '../types'
import { useDb } from '../lib/store'
import { todayStr } from '../lib/dates'
import { fmt } from '../lib/calc'
import { potentialOf } from '../lib/potential'
import { NUTRIENTS_FROM, proteinHold, transitionStats } from '../lib/transition'
import { Btn, Card } from './ui'

export function ModeSwitch() {
  const { db, update } = useDb()
  const mode = db.vegeTransition.targetMode === 'vegan' ? 'vegan' : 'vegetarien'
  const set = (targetMode: TransitionMode) => update((d) => ({ ...d, vegeTransition: { ...d.vegeTransition, targetMode } }))
  return (
    <div className="flex items-center gap-1 text-xs" role="group" aria-label="Objectif">
      <span className="muted mr-1">Objectif</span>
      {([['vegetarien', 'Végétarien'], ['vegan', 'Végan']] as const).map(([id, label]) => (
        <button
          key={id} onClick={() => set(id)} aria-pressed={mode === id}
          className={`rounded-full px-3 py-1 font-medium ${mode === id ? 'bg-emerald-600 text-white' : 'border border-[color:var(--border-soft)]'}`}
        >{label}</button>
      ))}
    </div>
  )
}

export function ProteinHold() {
  const { db } = useDb()
  const p = proteinHold(db, todayStr())
  return (
    <p className="muted text-xs">
      <b>Verrou Athlète (protéines) :</b>{' '}
      {p.avg === null
        ? 'non mesuré (ni repas détaillé ni import Apple Santé sur les 7 jours passés).'
        : `${fmt(p.avg, 0)} g/j sur ${fmt(p.target, 0)} g visés · ${p.days}/7 jours saisis${p.imported ? ` · ${p.imported} importé(s) Yazio / Apple Santé` : ''}${p.avg >= p.target * 0.9 ? '' : ' · sous la cible'}.`}
    </p>
  )
}

export function TransitionBar() {
  const { db } = useDb()
  const t = transitionStats(db, todayStr())
  return (
    <div>
      <div className="flex items-end justify-between gap-3">
        <span className="font-editorial text-5xl leading-none">{t.shown === null ? '—' : `${t.shown} %`}</span>
        <span className="text-right text-xs">
          <span className="font-editorial text-3xl text-emerald-600 dark:text-emerald-400">{t.rank ?? '—'}</span>
          <span className="muted block">Rang · 🔥 {t.streak} j {t.mode === 'vegan' ? 'sans produit animal' : 'sans viande ni poisson'}</span>
        </span>
      </div>
      <div className="mt-2 h-3 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" role="progressbar" aria-label="Transition végé" aria-valuemin={0} aria-valuemax={100} aria-valuenow={t.shown ?? 0}>
        <div className="h-full rounded-full bg-gradient-to-r from-emerald-600 to-lime-400 transition-all duration-700" style={{ width: `${t.pct ?? 0}%` }} />
      </div>
      <p className="mt-1.5 text-sm font-medium">{t.next.text}</p>
      <p className="muted text-xs">{t.days}/{t.size} jours renseignés · {t.meals} repas. Un jour passé sans repas noté coupe la série.</p>
    </div>
  )
}

export function TransitionStatusCard({ onOpen }: { onOpen: () => void }) {
  const { db } = useDb()
  const t = transitionStats(db, todayStr())
  return (
    <Card title="Transition végé" icon={<Leaf size={20} />} action={<Btn variant="ghost" onClick={onOpen}>Ouvrir</Btn>}>
      <TransitionBar />
      <div className="mt-3 space-y-2">
        <ModeSwitch />
        <ProteinHold />
        {t.pct !== null && t.pct >= NUTRIENTS_FROM && <p className="text-xs text-amber-700 dark:text-amber-300">Palier 50 % : surveille B12, fer, oméga-3, zinc et calcium.</p>}
      </div>
    </Card>
  )
}

export function PotentialStatusCard({ onOpen }: { onOpen: () => void }) {
  const { db } = useDb()
  const p = potentialOf(db, todayStr())
  const ratio = p.maxLean && p.lean ? p.lean / p.maxLean : null
  return (
    <Card title="Potentiel physique naturel" icon={<Mountain size={20} />} action={<Btn variant="ghost" onClick={onOpen}>Ouvrir</Btn>}>
      <div className="font-editorial text-5xl leading-none">{ratio === null ? '—' : `${Math.floor(ratio * 100)} %`}</div>
      <div className="mt-2 h-3 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" role="progressbar" aria-label="Potentiel physique naturel" aria-valuemin={0} aria-valuemax={100} aria-valuenow={ratio === null ? 0 : Math.floor(ratio * 100)}>
        <div className="h-full rounded-full bg-sky-500" style={{ width: `${Math.min(100, (ratio ?? 0) * 100)}%` }} />
      </div>
      {p.maxLean === null ? (
        <p className="muted mt-2 text-sm">Renseigne taille, poignet et cheville pour calculer tes repères.</p>
      ) : (
        <p className="muted mt-2 text-sm">
          Masse maigre {p.lean ? `${fmt(p.lean, 1)} kg` : 'non mesurée'} sur {fmt(p.maxLean, 1)} kg estimés, à {fmt(p.targetBf, 1)} % de masse grasse visés. Estimation statistique, pas une limite absolue.
        </p>
      )}
    </Card>
  )
}
