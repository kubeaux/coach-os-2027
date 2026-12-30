// Corps › Rangs & Potentiel : plage d'incertitude, relevé mensuel, repères et mensurations.
import type { BodyPotential, BodyFatMethod, FrameMeasurements, TabId } from '../types'
import { useDb } from '../lib/store'
import { fmtFull, todayStr } from '../lib/dates'
import { fmt } from '../lib/calc'
import { GIRTHS, currentComposition, currentGirths, ffmi, girthTarget, leanMass, potentialState, progressPct, setBaselineFromAverage, validateMonth, waistAndRatio } from '../lib/potential'
import { Alert, Badge, Bar, Btn, Card, Field, NumField, inputCls } from './ui'

const METHODS: { id: BodyFatMethod; label: string }[] = [
  { id: 'photo', label: 'Photo (±4 pts)' }, { id: 'navy', label: 'Mètre ruban « Navy » (±4 pts)' }, { id: 'dexa', label: 'DEXA (±2 pts)' },
]

export default function PotentialPanel({ goTab }: { goTab: (t: TabId) => void }) {
  const { db, update } = useDb()
  const today = todayStr()
  const f = db.frameMeasurements
  const bp = db.bodyPotential
  const p = potentialState(db, today)
  const weighIns = p.live?.n ?? 0
  const scan = currentComposition(db, today)
  const girths = currentGirths(db)
  const body = waistAndRatio(db)
  const setFrame = (patch: Partial<FrameMeasurements>) => update((d) => ({ ...d, frameMeasurements: { ...d.frameMeasurements, ...patch, updatedAt: today } }))
  const set = (patch: Partial<BodyPotential>) => update((d) => ({ ...d, bodyPotential: { ...d.bodyPotential, ...patch } }))
  const within = (v: number | undefined, min: number, max: number) => v !== undefined && v >= min && v <= max
  const central = (weight: number, bf: number) => {
    const v = progressPct(leanMass(weight, bf), p.startLean, p.targetLean)
    return v === null ? '—' : `${fmt(Math.min(100, Math.max(0, v)), 0)} %`
  }
  const rows = [
    { label: 'Départ', detail: `${fmt(bp.baselineWeightKg, 1)} kg à ${fmt(bp.baselineBodyFatPct, 0)} % (fourchette ${bp.baselineBodyFatRange[0]}–${bp.baselineBodyFatRange[1]} %)`, lean: p.startLean },
    { label: 'Jalon fin 2027', detail: '80 kg à 14–15 %', lean: leanMass(80, 14.5) },
    { label: 'Jalon 2–3 ans', detail: '80 kg à 12 %', lean: leanMass(80, 12) },
    { label: 'Cible perso (4–8 ans)', detail: `${fmt(bp.targetWeightKg, 0)} kg (82–88) à ${fmt(bp.targetBodyFatPct, 0)} %`, lean: p.targetLean },
    { label: 'Plafond probable', detail: 'FFMI ajusté 22', lean: p.probableLean },
    { label: 'Plafond optimiste', detail: 'FFMI ajusté 24', lean: p.optimisticLean },
    ...(p.buttLean === null ? [] : [{ label: 'Borne haute élite (Casey Butt 2008)', detail: 'Modèle non validé par les pairs (plafond élite)', lean: p.buttLean }]),
  ]

  return (
    <Card title="Potentiel physique naturel">
      <div className="muted text-xs">Part du chemin parcourue depuis le départ</div>
      <div className="font-editorial text-5xl leading-tight">{p.range ? `entre ${p.range[0]} et ${p.range[1]} %` : '—'}</div>
      <p className="muted text-sm">
        Point central sur la cible {fmt(bp.targetWeightKg, 0)} kg à {fmt(bp.targetBodyFatPct, 0)} % ({fmt(p.startLean, 1)} → {fmt(p.targetLean, 1)} kg de masse maigre) : {p.central === null ? '—' : `${fmt(p.central, 0)} %`}.
      </p>
      <p className="muted mt-1 text-xs">
        {fmt(p.used.weight, 1)} kg{p.snapshot ? ` (moyenne 7 j au ${fmtFull(p.snapshot.date)})` : p.live ? ` (moyenne 7 j, ${p.live.n} pesée(s), provisoire)` : ' (valeur de départ provisoire : aucune pesée sur 7 jours)'} · {fmt(p.used.bf, 1)} % de masse grasse <Badge>Estimé</Badge> · {fmt(p.lean, 1)} kg maigres · FFMI ajusté {fmt(p.ffmi, 1)}
      </p>

      <div className="mt-3 rounded-2xl border border-[color:var(--border-soft)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm">{p.snapshot ? `Recalcul mensuel (prochain dans ${p.nextCheckIn} j)` : 'Aucun relevé mensuel validé'}</span>
          <Btn variant="primary" disabled={!p.live || p.nextCheckIn > 0} onClick={() => update((d) => validateMonth(d, today))}>Valider le relevé du mois</Btn>
        </div>
        {!p.live && <p className="muted mt-1 text-xs">Il faut au moins une pesée sur les 7 derniers jours.</p>}
        {p.snapshot?.date === today && p.live && <button className="muted mt-1 text-xs underline" onClick={() => update((d) => validateMonth(d, today, true))}>Corriger ce relevé avec les valeurs du jour</button>}
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <Field label="Masse grasse actuelle (%)"><NumField value={bp.currentBodyFatPct} onCommit={(v) => { if (within(v, 4, 45)) set({ currentBodyFatPct: v }) }} /></Field>
        <Field label="Méthode de mesure">
          <select className={inputCls} value={bp.bodyFatMethod} onChange={(e) => set({ bodyFatMethod: e.target.value as BodyFatMethod })}>{METHODS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select>
        </Field>
        <Field label="Masse grasse visée (%)" hint="Zone durable : 10–14 %."><NumField value={bp.targetBodyFatPct} onCommit={(v) => { if (within(v, 5, 30)) set({ targetBodyFatPct: v }) }} /></Field>
        <Field label="Taille (cm)"><NumField value={f.heightCm} onCommit={(v) => { if (within(v, 130, 230)) setFrame({ heightCm: v }) }} /></Field>
        <Field label="Tour de poignet (cm)"><NumField value={f.wristCm ?? undefined} placeholder="à mesurer" onCommit={(v) => setFrame({ wristCm: within(v, 12, 25) ? v : null })} /></Field>
        <Field label="Tour de cheville (cm)"><NumField value={f.ankleCm ?? undefined} placeholder="à mesurer" onCommit={(v) => setFrame({ ankleCm: within(v, 17, 33) ? v : null })} /></Field>
        <Field label="Poids de départ (kg)" hint={!bp.baselineIsProvisional ? 'Confirmé.' : weighIns < 7 ? `Provisoire : ${weighIns}/7 pesées à jeun cette semaine.` : 'Provisoire : confirme avec « Utiliser ma moyenne 7j ».'}><NumField value={bp.baselineWeightKg} onCommit={(v) => { if (within(v, 40, 200)) set({ baselineWeightKg: v }) }} /></Field>
        <Field label="Poids visé (kg)"><NumField value={bp.targetWeightKg} onCommit={(v) => { if (within(v, 40, 200)) set({ targetWeightKg: v }) }} /></Field>
        <div className="flex items-end"><Btn disabled={!p.live} onClick={() => update((d) => setBaselineFromAverage(d, today))}>Utiliser ma moyenne 7j comme départ</Btn></div>
      </div>
      {scan.bf !== null && scan.bf !== bp.currentBodyFatPct && (
        <p className="muted mt-2 text-xs">Dernier bilan de composition : {fmt(scan.bf, 1)} % le {fmtFull(scan.date!)}. <button className="underline" onClick={() => set({ currentBodyFatPct: scan.bf! })}>Utiliser cette valeur</button></p>
      )}
      {(bp.currentBodyFatPct < 10 || bp.targetBodyFatPct < 10) && <Alert tone="amber" className="mt-2">Sous 10 % de masse grasse, l’état est difficile à tenir (énergie, sommeil, hormones). La zone durable est 10–14 %.</Alert>}

      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="muted text-left text-xs"><th className="py-1 font-medium">Repère</th><th className="font-medium">Masse maigre</th><th className="font-medium">FFMI</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-t border-[color:var(--border-soft)]">
                <td className="py-1.5 pr-2">{r.label}<span className="muted block text-xs">{r.detail}</span></td>
                <td className="tabular-nums">{fmt(r.lean, 1)} kg</td>
                <td className="tabular-nums">{fmt(ffmi(r.lean, p.heightCm), 1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted mt-1 text-xs">Sur le chemin vers la cible : jalon fin 2027 ≈ {central(80, 14.5)}, jalon 2–3 ans ≈ {central(80, 12)}.</p>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-[color:var(--border-soft)] p-3">
          <div className="muted text-xs">Tour de taille (nombril)</div>
          <div className="font-editorial text-3xl">{body.waist ? `${fmt(body.waist.cm, 1)} cm` : '—'}</div>
          <div className="muted text-xs">{body.waist ? fmtFull(body.waist.date) : 'à saisir dans Photos 14j'}</div>
        </div>
        <div className="rounded-2xl border border-[color:var(--border-soft)] p-3">
          <div className="muted text-xs">Ratio épaules / taille</div>
          <div className="font-editorial text-3xl">{body.ratio ? fmt(body.ratio.value, 2) : '—'}</div>
          <div className="muted text-xs">{body.ratio ? fmtFull(body.ratio.date) : 'mesure les deux le même jour'}</div>
        </div>
      </div>

      {f.wristCm && f.ankleCm && (
        <div className="mt-4 space-y-2.5">
          <div className="text-sm font-semibold">Mensurations de référence (Casey Butt)</div>
          {GIRTHS.map((g) => {
            const target = girthTarget(g, p.heightCm, f.wristCm!, f.ankleCm!)
            const now = girths[g.id]
            return (
              <div key={g.id}>
                <div className="flex justify-between gap-2 text-sm">
                  <span>{g.label}{!g.verified && <span className="muted text-xs"> · coefficient à vérifier</span>}</span>
                  <span className="muted">{now ? `${fmt(now.cm, 1)} / ` : 'non mesuré · cible '}{fmt(target, 1)} cm</span>
                </div>
                <Bar value={now?.cm ?? 0} max={target} tone="blue" />
              </div>
            )
          })}
        </div>
      )}
      <Btn variant="ghost" className="mt-2" onClick={() => goTab('body')}>Saisir mes mensurations (Photos 14j)</Btn>

      <details className="mt-3 rounded-2xl border border-[color:var(--border-soft)] p-3 text-sm">
        <summary className="cursor-pointer font-semibold">Mesurer poignet et cheville à la bande de papier</summary>
        <ol className="muted mt-2 list-decimal space-y-1 pl-5 text-xs">
          <li>Découpe une fine bande de papier, entoure sans serrer, marque le point de recouvrement, puis mesure à la règle.</li>
          <li>Vérifie d’abord ta règle avec une carte bancaire : son grand côté fait 8,56 cm.</li>
          <li>Poignet : côté main de la bosse osseuse.</li>
          <li>Cheville : le point le plus fin, au-dessus des malléoles.</li>
          <li>Mesure 3 fois et garde la valeur du milieu (médiane).</li>
        </ol>
      </details>
      <Alert tone="blue" className="mt-3">Estimations statistiques, sensibles au % de masse grasse : ce ne sont pas des limites biologiques.</Alert>
    </Card>
  )
}
