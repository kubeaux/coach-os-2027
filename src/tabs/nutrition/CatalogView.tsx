import { useRef, useState } from 'react'
import { Camera, Check, Clock, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import type { MealSlot, Recipe, WeekDay } from '../../types'
import { WEEK_DAYS } from '../../types'
import { useDb } from '../../lib/store'
import { deleteFile, uploadImage } from '../../lib/api'
import { todayStr, weekdayOf } from '../../lib/dates'
import { fmt, uid } from '../../lib/calc'
import { DAY_LABEL, DIET_FILTERS, RECIPE_FILTERS, recipeMatchesDiet, SLOTS, SLOT_LABEL, TAG_SUGGESTIONS, currentSlot, isUrlReferenced, logMeal, recipeMatchesFilter } from '../../lib/nutrition'
import { RecipeVisual } from '../../components/RecipeVisual'
import { Alert, Badge, Btn, Confirm, Empty, Field, Modal, NumField, inputCls } from '../../components/ui'

const MUTED = { color: 'var(--muted)' }

export default function CatalogView() {
  const { db, update } = useDb()
  const [filter, setFilter] = useState<string>('Tous')
  const [q, setQ] = useState('')
  const [diet, setDiet] = useState<string>('Tous régimes')
  const [editing, setEditing] = useState<Recipe | 'new' | null>(null)
  const [menuFor, setMenuFor] = useState<Recipe | null>(null)
  const [delFor, setDelFor] = useState<Recipe | null>(null)
  const [flash, setFlash] = useState<string | null>(null)

  const query = q.trim().toLowerCase()
  const list = db.recipes.filter((x) => recipeMatchesFilter(x, filter) && recipeMatchesDiet(x, diet) && (!query || x.name.toLowerCase().includes(query) || x.ingredients.some((i) => i.toLowerCase().includes(query))))

  const log = (x: Recipe) => {
    update((d) => logMeal(d, todayStr(), { name: x.name, kcal: x.kcal, protein: x.protein, carbs: x.carbs, fat: x.fat, recipeId: x.id }))
    setFlash(x.id)
    window.setTimeout(() => setFlash((f) => (f === x.id ? null : f)), 2200)
  }

  const removeRecipe = (x: Recipe) => {
    const next = {
      ...db,
      recipes: db.recipes.filter((r) => r.id !== x.id),
      weeklyMenu: { ...db.weeklyMenu, days: Object.fromEntries(WEEK_DAYS.map((k) => [k, db.weeklyMenu.days[k].filter((p) => p.recipeId !== x.id)])) as typeof db.weeklyMenu.days },
    }
    update((d) => ({ ...d, recipes: next.recipes, weeklyMenu: next.weeklyMenu }))
    if (x.photoUrl && !isUrlReferenced(next, x.photoUrl)) void deleteFile(x.photoUrl)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[14rem] flex-1">
          <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2" style={MUTED} aria-hidden="true" />
          <input className={`${inputCls} !pl-9`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher une recette ou un ingrédient" aria-label="Rechercher une recette" />
        </div>
        <Btn variant="primary" className="rounded-full" onClick={() => setEditing('new')}><Plus size={15} />Nouvelle recette</Btn>
      </div>

      <div className="no-scrollbar -mx-3 flex gap-1.5 overflow-x-auto px-3 sm:mx-0 sm:px-0" role="group" aria-label="Filtrer par tag">
        {RECIPE_FILTERS.map((f) => (
          <button key={f} onClick={() => setFilter(f)} aria-pressed={filter === f} className={`rounded-full px-3.5 py-1.5 text-sm font-medium whitespace-nowrap ${filter === f ? 'bg-[#181A18] text-white dark:bg-[#F3F1EC] dark:text-[#181A18]' : 'border border-[color:var(--border-soft)] bg-[color:var(--card-light)] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'}`}>{f}</button>
        ))}
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrer par régime">
        {DIET_FILTERS.map((f) => (
          <button key={f} onClick={() => setDiet(f)} aria-pressed={diet === f} className={`rounded-full px-3 py-1 text-xs font-medium ${diet === f ? 'bg-[#1C3426] text-[#F4F1EA] dark:bg-[#74A87F] dark:text-[#10170F]' : 'border border-[color:var(--border-soft)]'}`}>{f}</button>
        ))}
      </div>
      <p className="text-xs" style={MUTED}>Régime : d’après les tags de la recette (Végétarien, Végan, Omnivore). Valeurs estimées pour une portion : pèse tes aliments et ajuste. Les visuels sont provisoires jusqu’à l’ajout de tes propres photos.</p>

      {list.length === 0 ? (
        <Empty>{db.recipes.length === 0 ? 'Le catalogue est vide. Crée ta première recette avec « Nouvelle recette ».' : 'Aucune recette ne correspond à ce filtre ou à cette recherche.'}</Empty>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((x) => (
            <li key={x.id} className="card-paper flex flex-col overflow-hidden">
              <div className="relative aspect-[4/3] w-full overflow-hidden">
                {x.photoUrl ? <img src={x.photoUrl} alt={x.name} className="h-full w-full object-cover" /> : <RecipeVisual id={x.id} name={x.name} className="h-full w-full" />}
                <div className="absolute top-2 right-2 flex gap-1">
                  <button onClick={() => setEditing(x)} className="flex h-8 w-8 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur hover:bg-black/55" aria-label={`Modifier ${x.name}`}><Pencil size={14} /></button>
                  <button onClick={() => setDelFor(x)} className="flex h-8 w-8 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur hover:bg-rose-600" aria-label={`Supprimer ${x.name}`}><Trash2 size={14} /></button>
                </div>
              </div>
              <div className="flex flex-1 flex-col p-4">
                <h3 className="font-editorial text-[1.35rem] leading-tight">{x.name}</h3>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="font-editorial text-4xl leading-none tabular-nums">{fmt(x.kcal, 0)}</span>
                  <span className="text-sm" style={MUTED}>kcal</span>
                  {x.prepMinutes > 0 && <span className="ml-auto inline-flex items-center gap-1 text-xs" style={MUTED}><Clock size={12} />{x.prepMinutes} min</span>}
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5 text-xs font-semibold tabular-nums">
                  <span className="rounded-full bg-[#4E7E56]/15 px-2.5 py-0.5 text-[#3F6A47] dark:text-[#8FC29A]">{fmt(x.protein, 0)}P</span>
                  <span className="rounded-full bg-[#D48436]/15 px-2.5 py-0.5 text-[#9A5A17] dark:text-[#E9B06F]">{fmt(x.carbs, 0)}G</span>
                  <span className="rounded-full bg-[#B5465F]/15 px-2.5 py-0.5 text-[#9A3550] dark:text-[#E9899E]">{fmt(x.fat, 0)}L</span>
                </div>
                {x.tags.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{x.tags.slice(0, 3).map((tg) => <Badge key={tg}>{tg}</Badge>)}</div>}
                <div className="mt-auto flex gap-2 pt-4">
                  <Btn variant="primary" className="flex-1" onClick={() => log(x)} aria-live="polite">{flash === x.id ? <><Check size={15} />Logué</> : <><Plus size={15} />Logger</>}</Btn>
                  <Btn className="flex-1" onClick={() => setMenuFor(x)}><Plus size={15} />Menu</Btn>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing && <RecipeModal recipe={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {menuFor && <MenuModal recipe={menuFor} onClose={() => setMenuFor(null)} />}
      <Confirm
        open={!!delFor}
        title="Supprimer cette recette ?"
        message={<>« {delFor?.name} » sera retirée du catalogue et de ton menu 7 jours. Les repas déjà logués restent dans ton historique.</>}
        confirmLabel="Supprimer"
        danger
        onConfirm={() => { if (delFor) removeRecipe(delFor); setDelFor(null) }}
        onCancel={() => setDelFor(null)}
      />
    </div>
  )
}

function MenuModal({ recipe, onClose }: { recipe: Recipe; onClose: () => void }) {
  const { update } = useDb()
  const [day, setDay] = useState<WeekDay>(WEEK_DAYS[weekdayOf(todayStr()) - 1])
  const [slot, setSlot] = useState<MealSlot>(currentSlot())
  return (
    <Modal open title="Ajouter au menu 7 jours" onClose={onClose}>
      <div className="space-y-3">
        <p className="text-sm">« {recipe.name} »</p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Jour"><select className={inputCls} value={day} onChange={(e) => setDay(e.target.value as WeekDay)}>{WEEK_DAYS.map((k) => <option key={k} value={k}>{DAY_LABEL[k]}</option>)}</select></Field>
          <Field label="Créneau"><select className={inputCls} value={slot} onChange={(e) => setSlot(e.target.value as MealSlot)}>{SLOTS.map((s) => <option key={s} value={s}>{SLOT_LABEL[s]}</option>)}</select></Field>
        </div>
        <div className="flex justify-end gap-2">
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn variant="primary" onClick={() => {
            update((d) => ({
              ...d,
              weeklyMenu: { ...d.weeklyMenu, days: { ...d.weeklyMenu.days, [day]: [...d.weeklyMenu.days[day].filter((p) => p.slot !== slot), { id: uid(), slot, recipeId: recipe.id }] } },
            }))
            onClose()
          }}>Ajouter</Btn>
        </div>
        <p className="text-xs" style={MUTED}>Un seul repas par créneau : en choisir un nouveau remplace l’ancien.</p>
      </div>
    </Modal>
  )
}

function RecipeModal({ recipe, onClose }: { recipe: Recipe | null; onClose: () => void }) {
  const { db, update } = useDb()
  const [name, setName] = useState(recipe?.name ?? '')
  const [kcal, setKcal] = useState<number | undefined>(recipe?.kcal)
  const [p, setP] = useState<number | undefined>(recipe?.protein)
  const [c, setC] = useState<number | undefined>(recipe?.carbs)
  const [f, setF] = useState<number | undefined>(recipe?.fat)
  const [plant, setPlant] = useState<number | undefined>(recipe?.plantProteinG)
  const [prep, setPrep] = useState<number | undefined>(recipe?.prepMinutes)
  const [tags, setTags] = useState<string[]>(recipe?.tags ?? [])
  const [ingr, setIngr] = useState((recipe?.ingredients ?? []).join('\n'))
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const ref = useRef<HTMLInputElement>(null)
  const computed = Math.round((p ?? 0) * 4 + (c ?? 0) * 4 + (f ?? 0) * 9)
  const ok = name.trim().length > 0 && (kcal ?? 0) > 0

  const save = async () => {
    if (!ok) return
    setBusy(true)
    setErr('')
    try {
      const url = file ? await uploadImage('meal', file) : recipe?.photoUrl ?? ''
      const out: Recipe = {
        id: recipe?.id ?? uid(),
        name: name.trim(),
        photoUrl: url,
        kcal: Math.round(kcal ?? 0),
        protein: Math.round((p ?? 0) * 10) / 10,
        carbs: Math.round((c ?? 0) * 10) / 10,
        fat: Math.round((f ?? 0) * 10) / 10,
        prepMinutes: Math.max(0, Math.round(prep ?? 0)),
        tags,
        ingredients: ingr.split('\n').map((s) => s.trim()).filter(Boolean),
        ...(plant === undefined ? {} : { plantProteinG: Math.max(0, Math.round(plant * 10) / 10) }),
      }
      const old = recipe?.photoUrl
      const nextDb = { ...db, recipes: recipe ? db.recipes.map((r) => (r.id === out.id ? out : r)) : [...db.recipes, out] }
      update((d) => ({ ...d, recipes: recipe ? d.recipes.map((r) => (r.id === out.id ? out : r)) : [...d.recipes, out] }))
      if (old && old !== url && !isUrlReferenced(nextDb, old)) void deleteFile(old)
      onClose()
    } catch (e) {
      setErr((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <Modal open title={recipe ? 'Modifier la recette' : 'Nouvelle recette'} onClose={onClose}>
      <div className="space-y-3">
        <Field label="Nom"><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="ex. Pâtes thon-tomate" maxLength={80} autoFocus /></Field>
        <div className="grid grid-cols-5 gap-2">
          <Field label="kcal"><NumField value={kcal} onCommit={setKcal} placeholder={computed ? String(computed) : '0'} /></Field>
          <Field label="P (g)"><NumField value={p} onCommit={setP} /></Field>
          <Field label="G (g)"><NumField value={c} onCommit={setC} /></Field>
          <Field label="L (g)"><NumField value={f} onCommit={setF} /></Field>
          <Field label="Prép. (min)"><NumField value={prep} onCommit={setPrep} /></Field>
        </div>
        {kcal === undefined && computed > 0 && <button type="button" className="text-xs underline underline-offset-2" style={MUTED} onClick={() => setKcal(computed)}>Utiliser {computed} kcal (calculées depuis P/G/L)</button>}
        <div>
          <div className="mb-1 text-xs font-medium text-slate-500 dark:text-slate-400">Tags</div>
          <div className="flex flex-wrap gap-1.5">
            {[...new Set([...TAG_SUGGESTIONS, ...tags])].map((tg) => (
              <button key={tg} type="button" aria-pressed={tags.includes(tg)} onClick={() => setTags((t) => (t.includes(tg) ? t.filter((x) => x !== tg) : [...t, tg]))} className={`rounded-full px-3 py-1 text-xs font-medium ${tags.includes(tg) ? 'bg-[#1C3426] text-[#F4F1EA] dark:bg-[#74A87F] dark:text-[#10170F]' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>{tg}</button>
            ))}
          </div>
        </div>
        <Field label="Dont protéines végétales (g)" hint="Laisse vide si tu ne sais pas."><NumField value={plant} onCommit={setPlant} /></Field>
        <Field label="Ingrédients (un par ligne)"><textarea className={inputCls} rows={4} value={ingr} onChange={(e) => setIngr(e.target.value)} placeholder={'150 g de poulet cuit\n200 g de riz cuit'} /></Field>
        <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-slate-100 px-3 py-2 text-sm text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          <Camera size={15} /> {file ? file.name : recipe?.photoUrl ? 'Remplacer la photo' : 'Photo (facultatif)'}
          <input ref={ref} type="file" accept="image/*" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        {err && <Alert tone="red">{err}</Alert>}
        <div className="flex justify-end gap-2">
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn variant="primary" disabled={!ok || busy} onClick={save}>{busy ? 'Enregistrement…' : 'Enregistrer'}</Btn>
        </div>
      </div>
    </Modal>
  )
}
