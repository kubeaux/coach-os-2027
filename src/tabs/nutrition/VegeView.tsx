import { useState } from 'react'
import { Minus, Plus, Trash2 } from 'lucide-react'
import type { VegeLog } from '../../types'
import { useDb } from '../../lib/store'
import { fmtShort, todayStr } from '../../lib/dates'
import { fiberOf, fmt, mondayOf, uid } from '../../lib/calc'
import { norm } from '../../lib/csv'
import { COMMON_PLANTS, plantProteinOf, proteinSplit, supplementsOf, vegeLogOf, vegeTargets, weekPlants } from '../../lib/vege'
import { Bar, Btn, Card, Empty, Field, NumField, inputCls } from '../../components/ui'
import { MicroFocus } from '../../components/TransitionCards'

const chip = (on: boolean) =>
  `rounded-full px-3 py-1.5 text-xs font-medium ${on ? 'bg-[#1C3426] text-[#F4F1EA] dark:bg-[#74A87F] dark:text-[#10170F]' : 'border border-[color:var(--border-soft)] hover:bg-black/5 dark:hover:bg-white/10'}`

export default function VegeView() {
  const { db, update } = useDb()
  const today = todayStr()
  const log = vegeLogOf(db, today)
  const targets = vegeTargets(db)
  const fiber = fiberOf(db, today)
  const plants = weekPlants(db, today)
  const split = proteinSplit(db, today)
  const known = split.plant + split.animal
  const catalog = supplementsOf(db)
  const meals = db.meals.filter((m) => m.date === today)
  const [newPlant, setNewPlant] = useState('')
  const [newSupplement, setNewSupplement] = useState('')

  const setLog = (patch: (l: VegeLog) => Partial<VegeLog>) =>
    update((d) => {
      const current = vegeLogOf(d, today)
      return { ...d, vegeLogs: { ...d.vegeLogs, [today]: { ...current, ...patch(current) } } }
    })
  // Valeur visée explicite (et non bascule) : rejouer la modification ne l'annule pas.
  const setPlant = (name: string) => setLog((l) => ({ plants: [...l.plants.filter((p) => norm(p) !== norm(name)), name] }))
  const unplant = (name: string) =>
    update((d) => {
      // Décocher retire la plante de tous les jours de la semaine en cours.
      const monday = mondayOf(today)
      const logs = Object.fromEntries(Object.entries(d.vegeLogs).map(([k, l]) => [k, k >= monday && k <= today ? { ...l, plants: l.plants.filter((p) => norm(p) !== norm(name)) } : l]))
      return { ...d, vegeLogs: logs }
    })
  const setCatalog = (list: typeof catalog) => update((d) => ({ ...d, supplementsCatalog: list, settings: { ...d.settings, supplementsSeeded: true } }))
  const setTarget = (k: 'portionTarget' | 'fiberTarget' | 'plantTarget', v: number | undefined) => {
    if (v && v > 0) update((d) => ({ ...d, settings: { ...d.settings, vege: { ...d.settings.vege, [k]: Math.round(v) } } }))
  }

  const chips = [...plants, ...COMMON_PLANTS].filter((p, i, a) => a.findIndex((x) => norm(x) === norm(p)) === i)
  const weekHas = new Set(plants.map(norm))

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="lg:col-span-2"><MicroFocus /></div>
      <Card title="Légumes, fruits & fibres · aujourd’hui">
        <div className="flex items-center justify-between gap-3">
          <div>
            <span className="font-editorial text-5xl">{log.vegFruitPortions ?? 0}</span>
            <span className="muted text-sm"> / {targets.portionTarget} portions</span>
          </div>
          <div className="flex gap-2">
            <Btn aria-label="Retirer une portion" onClick={() => setLog((l) => ({ vegFruitPortions: Math.max(0, (l.vegFruitPortions ?? 0) - 1) }))}><Minus size={16} /></Btn>
            <Btn variant="primary" onClick={() => setLog((l) => ({ vegFruitPortions: (l.vegFruitPortions ?? 0) + 1 }))}><Plus size={16} /> 1 portion</Btn>
          </div>
        </div>
        <div className="mt-2"><Bar value={log.vegFruitPortions ?? 0} max={targets.portionTarget} /></div>

        <div className="mt-4 grid grid-cols-2 items-end gap-3">
          <Field label="Fibres du jour (g)"><NumField value={log.fiberGrams} placeholder={fiber.imported ? String(fiber.grams).replace('.', ',') : undefined} onCommit={(v) => setLog(() => ({ fiberGrams: v === undefined ? undefined : Math.max(0, v) }))} /></Field>
          <div className="muted pb-2 text-sm">{fmt(fiber.grams ?? 0, 0)} / {targets.fiberTarget} g</div>
        </div>
        <div className="mt-2"><Bar value={fiber.grams ?? 0} max={targets.fiberTarget} tone="amber" /></div>
        {fiber.imported && <p className="muted mt-1 text-xs"><b>Importé · Yazio / Apple Santé</b> · une saisie ici remplace la valeur importée.</p>}

        <div className="mt-4 grid grid-cols-3 items-end gap-2">
          <Field label="Cible portions"><NumField value={targets.portionTarget} onCommit={(v) => setTarget('portionTarget', v)} /></Field>
          <Field label="Cible fibres (g)"><NumField value={targets.fiberTarget} onCommit={(v) => setTarget('fiberTarget', v)} /></Field>
          <Field label="Plantes / semaine"><NumField value={targets.plantTarget} onCommit={(v) => setTarget('plantTarget', v)} /></Field>
        </div>
      </Card>

      <Card title="Protéines végétales / animales">
        {known > 0 ? (
          <>
            <div className="flex items-baseline gap-2"><span className="font-editorial text-5xl">{Math.round((split.plant / known) * 100)} %</span><span className="muted text-sm">végétales (sur les protéines renseignées)</span></div>
            <div className="mt-2 flex h-2.5 overflow-hidden rounded-full bg-rose-400"><div className="bg-emerald-500" style={{ width: `${(split.plant / known) * 100}%` }} /></div>
            <p className="muted mt-1 text-xs">{fmt(split.plant, 0)} g végétales · {fmt(split.animal, 0)} g animales{split.unknown > 0 ? ` · ${fmt(split.unknown, 0)} g d’origine non renseignée` : ''}</p>
          </>
        ) : (
          <p className="muted text-sm">{meals.length ? 'Indique la part végétale de tes repas ci-dessous pour voir le ratio.' : 'Aucun repas saisi aujourd’hui.'}</p>
        )}
        <ul className="mt-3 space-y-2">
          {meals.map((m) => (
            <li key={m.id} className="flex items-center gap-2 text-sm">
              <span className="min-w-0 flex-1 truncate">{m.name} <span className="muted text-xs">· {fmt(m.protein, 0)} g</span></span>
              <span className="muted text-xs">dont végé</span>
              <div className="w-20">
                <NumField
                  value={plantProteinOf(db, m) ?? undefined}
                  onCommit={(v) => update((d) => ({ ...d, meals: d.meals.map((x) => (x.id === m.id ? { ...x, plantProteinG: v === undefined ? undefined : Math.min(x.protein, Math.max(0, v)) } : x)) }))}
                />
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Diversité végétale de la semaine" action={<span className="font-editorial text-3xl">{plants.length} / {targets.plantTarget}</span>}>
        <Bar value={plants.length} max={targets.plantTarget} />
        <p className="muted mt-1 mb-3 text-xs">Plantes distinctes depuis le lundi {fmtShort(mondayOf(today))}. Repart à zéro chaque lundi.</p>
        <div className="flex flex-wrap gap-1.5">
          {chips.map((p) => (
            <button key={p} className={chip(weekHas.has(norm(p)))} aria-pressed={weekHas.has(norm(p))} onClick={() => (weekHas.has(norm(p)) ? unplant(p) : setPlant(p))}>{p}</button>
          ))}
        </div>
        <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); const v = newPlant.trim(); if (v) setPlant(v); setNewPlant('') }}>
          <input className={inputCls} value={newPlant} onChange={(e) => setNewPlant(e.target.value)} placeholder="Autre végétal" aria-label="Ajouter un végétal" maxLength={40} />
          <Btn type="submit">Ajouter</Btn>
        </form>
      </Card>

      <Card title="Compléments & vitamines du jour">
        {catalog.length === 0 && <Empty>Liste vide.</Empty>}
        <ul className="space-y-1.5">
          {catalog.map((s) => {
            const taken = log.supplementsTaken.includes(s.id)
            return (
              <li key={s.id} className="flex items-center gap-2">
                <button
                  role="checkbox" aria-checked={taken} className={`flex-1 text-left ${chip(taken)}`}
                  onClick={() => setLog((l) => ({ supplementsTaken: taken ? l.supplementsTaken.filter((x) => x !== s.id) : [...new Set([...l.supplementsTaken, s.id])] }))}
                >
                  {taken ? '✓ ' : ''}{s.name}
                </button>
                <button aria-label={`Retirer ${s.name} de la liste`} className="rounded-lg p-1 hover:bg-black/5 dark:hover:bg-white/10" onClick={() => setCatalog(catalog.filter((x) => x.id !== s.id))}><Trash2 size={14} /></button>
              </li>
            )
          })}
        </ul>
        <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); const v = newSupplement.trim(); if (v) setCatalog([...catalog, { id: uid(), name: v, active: true }]); setNewSupplement('') }}>
          <input className={inputCls} value={newSupplement} onChange={(e) => setNewSupplement(e.target.value)} placeholder="Ajouter un complément" aria-label="Ajouter un complément" maxLength={40} />
          <Btn type="submit">Ajouter</Btn>
        </form>
        <p className="muted mt-2 text-xs">Chaque prise cochée rapporte 2 XP de Vitalité. Aucune dose n’est suggérée : vois cela avec un professionnel.</p>
        <p className="mt-2 rounded-2xl border border-[color:var(--border-soft)] p-3 text-xs">
          <b>Avant d’acheter</b>, cherche un contrôle par lot : Informed Sport ou NSF Certified for Sport. La norme européenne NF EN 17444 (bonnes pratiques de fabrication, volontaire) est un plus. Informed Choice et la Kölner Liste sont d’autres repères ; USP Verified atteste la qualité, pas l’absence de produits dopants. Classement des preuves : cadre AIS (groupes A à D). Aucun label ne garantit un risque nul.
        </p>
      </Card>
    </div>
  )
}
