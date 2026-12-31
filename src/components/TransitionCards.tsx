// Transition végé (jauges, plan, alertes) et cartes miroirs du Statut.
import { Leaf, Mountain } from 'lucide-react'
import { useDb } from '../lib/store'
import { fmtShort, todayStr } from '../lib/dates'
import { fmt } from '../lib/calc'
import { potentialState } from '../lib/potential'
import {
  B12_ALERT, ESTABLISHED_WEEKS, PHASE_LABEL, WINDOW, adherence, cancelExtension, effectiveDates, extendPalier, gateOf, microFocus, planOf, safetyOf, validatePalier, vegeWeeks,
} from '../lib/transition'
import { Alert, Btn, Card } from './ui'

/** Alerte à part : elle ne change aucun pourcentage, mais on ne peut pas la manquer. */
export function B12Banner() {
  const { db } = useDb()
  return safetyOf(db, todayStr()).b12Alert ? <Alert tone="red"><b role="alert">{B12_ALERT}</b></Alert> : null
}

/** Ce qui devient important au palier actuel et n'est pas encore coché. */
export function MicroFocus() {
  const { db } = useDb()
  const items = microFocus(db, todayStr())
  if (!items.length) return null
  return (
    <Alert tone="amber">
      <b>À surveiller à ce palier</b>
      <ul className="mt-1 list-disc pl-4 text-sm">{items.map((x) => <li key={x.id}>{x.why}</li>)}</ul>
      <p className="mt-1 text-xs">Coche-les dans Transition Végé › Sécurité nutritionnelle. Doses : avec un professionnel.</p>
    </Alert>
  )
}

export function AdherenceBars() {
  const { db } = useDb()
  const a = adherence(db, todayStr())
  const bar = (label: string, pct: number | null, n: number, color: string) => (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-semibold">{label}</span>
        <span className="font-editorial text-3xl leading-none">{pct === null ? '—' : `${pct} %`}</span>
      </div>
      <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-black/10 dark:bg-white/10" role="progressbar" aria-label={`${label} sur ${WINDOW} jours`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? 0}>
        <div className="h-full rounded-full transition-all" style={{ width: `${pct ?? 0}%`, background: color }} />
      </div>
      <p className="muted text-xs">{a.total ? `${n} / ${a.total} repas notés sur ${WINDOW} j (${WINDOW * 2} possibles)` : `Aucun déjeuner ni dîner noté sur ${WINDOW} j`}</p>
    </div>
  )
  return (
    <div className="space-y-2.5">
      {bar('Végétarien', a.vegePct, a.vege, '#059669')}
      {bar('Végan', a.veganPct, a.vegan, '#65A30D')}
    </div>
  )
}

export function PlanStatus({ actions = false }: { actions?: boolean }) {
  const { db, update } = useDb()
  const today = todayStr()
  const vt = db.vegeTransition
  const plan = planOf(vt, today)
  const gate = gateOf(db, today)
  const weeks = vegeWeeks(db, today)
  const dates = effectiveDates(vt)
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-editorial text-2xl leading-none">{PHASE_LABEL[plan.phase]}</span>
        <span className="muted text-sm">
          {plan.phase === 'avant' && `départ le ${fmtShort(dates.vegStart)}`}
          {plan.palier && `palier ${(plan.palier - 1) % 3 + 1} / 3${plan.week ? ` · S${plan.week} / 12` : ' · en attente de validation'}`}
        </span>
      </div>
      <p className="text-sm">
        Cible : <b>{plan.target} repas {plan.kind === 'vegan' ? 'végans' : 'végétariens'} sur 14</b> par semaine
        {plan.phase === 'avant' && ' (premier palier)'}.
      </p>
      <p className="text-sm">
        {weeks >= ESTABLISHED_WEEKS
          ? <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-xs font-semibold text-white">🌿 Végétarien établi · {weeks} sem.</span>
          : <span className="muted text-xs">Végétarien établi : {weeks} / {ESTABLISHED_WEEKS} sem. complètes à 14/14</span>}
      </p>
      {gate && (
        <div className={`rounded-2xl border p-3 text-sm ${gate.pass ? 'border-emerald-600/40' : 'border-amber-500/50'}`}>
          <div className="font-semibold">Verrou du palier {(gate.palier - 1) % 3 + 1} {gate.kind === 'vegan' ? 'végan' : 'végé'} : {gate.pass ? 'prêt à valider' : 'non validé'}</div>
          <p className="muted mt-1 text-xs">
            {gate.adherenceOk ? '✓' : '✗'} Adhésion {WINDOW} j : {gate.count} / {gate.total} repas (cible {gate.target}/14)<br />
            {gate.proteinOk ? '✓' : '✗'} Protéines 7 j : {gate.protein.avg === null ? 'non mesurées' : `${fmt(gate.protein.avg, 0)} g/j`} pour ≥ {gate.protein.gate} g ({gate.protein.days}/7 jours connus)
          </p>
          {actions && (gate.pass
            ? <Btn variant="primary" className="mt-2" onClick={() => update((d) => validatePalier(d, today))}>Valider le palier</Btn>
            : <Btn className="mt-2" onClick={() => update((d) => extendPalier(d, today))}>Prolonger le palier de 2 semaines</Btn>)}
        </div>
      )}
      {vt.extensionWeeks > 0 && (
        <p className="muted text-xs">
          +{vt.extensionWeeks} sem. de prolongation : végé complet le {fmtShort(dates.vegComplete)}, départ végan le {fmtShort(dates.veganStart)}, végan complet le {fmtShort(dates.veganComplete)}.
          {actions && <button className="ml-1 underline" onClick={() => update(cancelExtension)}>Annuler la dernière</button>}
        </p>
      )}
    </div>
  )
}

export function TransitionStatusCard({ onOpen }: { onOpen: () => void }) {
  return (
    <Card title="Transition végé" icon={<Leaf size={20} />} action={<Btn variant="ghost" onClick={onOpen}>Ouvrir</Btn>}>
      <div className="space-y-3">
        <B12Banner />
        <AdherenceBars />
        <PlanStatus />
      </div>
    </Card>
  )
}

export function PotentialStatusCard({ onOpen }: { onOpen: () => void }) {
  const { db } = useDb()
  const p = potentialState(db, todayStr())
  return (
    <Card title="Potentiel physique naturel" icon={<Mountain size={20} />} action={<Btn variant="ghost" onClick={onOpen}>Ouvrir</Btn>}>
      <div className="font-editorial text-4xl leading-tight">{p.range ? `entre ${p.range[0]} et ${p.range[1]} %` : '—'}</div>
      <div className="relative mt-2 h-3 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" role="img" aria-label={p.range ? `Potentiel entre ${p.range[0]} et ${p.range[1]} %` : 'Potentiel non calculable'}>
        {p.range && <div className="absolute h-full rounded-full bg-sky-500/70" style={{ left: `${p.range[0]}%`, width: `${Math.max(1.5, p.range[1] - p.range[0])}%` }} />}
      </div>
      <p className="muted mt-2 text-sm">
        Point central sur la cible {fmt(db.bodyPotential.targetWeightKg, 0)} kg à {fmt(db.bodyPotential.targetBodyFatPct, 0)} % : {p.central === null ? '—' : `${fmt(p.central, 0)} %`} ({fmt(p.lean, 1)} kg de masse maigre).
      </p>
      <p className="muted text-xs">{p.snapshot ? `Relevé du ${fmtShort(p.snapshot.date)}` : 'Provisoire : aucun relevé mensuel validé'}.</p>
    </Card>
  )
}
