import { useRef, useState } from 'react'
import { Camera, Library, Plus, Trash2, Utensils } from 'lucide-react'
import type { MealEntry, MealTpl } from '../types'
import { useDb } from '../lib/store'
import { deleteFile, uploadImage } from '../lib/api'
import { addDays, fmtLong, fmtShort, todayStr } from '../lib/dates'
import { dayTotals, fmt, periodMacros, uid } from '../lib/calc'
import { Alert, Bar, Btn, Card, Empty, Field, NumField, PageTitle, inputCls } from '../components/ui'

type Form = { name: string; kcal?: number; protein?: number; carbs?: number; fat?: number }

export default function NutritionTab() {
  const { db, update } = useDb()
  const t = db.settings.targets
  const [date, setDate] = useState(todayStr())
  const [form, setForm] = useState<Form>({ name: '' })
  const [photo, setPhoto] = useState<File | null>(null)
  const [saveTpl, setSaveTpl] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const photoRef = useRef<HTMLInputElement>(null)

  const totals = dayTotals(db, date)
  const meals = db.meals.filter((m) => m.date === date)
  const week = periodMacros(db, addDays(todayStr(), -6), todayStr())

  const addMeal = (m: Omit<MealEntry, 'id' | 'date'>) =>
    update((d) => ({ ...d, meals: [...d.meals, { ...m, id: uid(), date }] }))

  const submit = async () => {
    if (!form.name.trim() && form.kcal === undefined) return
    setBusy(true)
    setErr('')
    try {
      const url = photo ? await uploadImage('meal', photo) : undefined
      const base = {
        name: form.name.trim() || 'Repas',
        kcal: Math.round(form.kcal ?? 0),
        protein: Math.round((form.protein ?? 0) * 10) / 10,
        carbs: Math.round((form.carbs ?? 0) * 10) / 10,
        fat: Math.round((form.fat ?? 0) * 10) / 10,
      }
      addMeal({ ...base, photo: url })
      if (saveTpl) update((d) => ({ ...d, mealLibrary: [...d.mealLibrary, { id: uid(), ...base }] }))
      setForm({ name: '' })
      setPhoto(null)
      setSaveTpl(false)
      if (photoRef.current) photoRef.current.value = ''
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const removeMeal = (m: MealEntry) => {
    update((d) => ({ ...d, meals: d.meals.filter((x) => x.id !== m.id) }))
    if (m.photo) void deleteFile(m.photo)
  }

  const gauge = (label: string, v: number, target: number, unit: string) => {
    const r = target > 0 ? v / target : 0
    return (
      <div key={label}>
        <div className="mb-1 flex justify-between text-sm"><span className="font-medium">{label}</span><span className="text-slate-600 dark:text-slate-400">{fmt(v, 0)} / {fmt(target, 0)} {unit}</span></div>
        <Bar value={v} max={target} tone={r > 1.1 ? 'red' : r >= 0.9 ? 'green' : 'blue'} />
      </div>
    )
  }

  const wk = (label: string, v: number | undefined, target: number, unit: string) => {
    const pct = v === undefined ? null : Math.round((v / target) * 100)
    return (
      <div key={label} className="rounded-2xl bg-slate-50 p-3 text-center dark:bg-slate-800/60">
        <div className="text-xs text-slate-600 dark:text-slate-400">{label}</div>
        <div className="text-xl font-bold">{v === undefined ? '—' : fmt(v, 0)}<span className="ml-0.5 text-xs font-normal text-slate-500 dark:text-slate-400">{unit}</span></div>
        <div className={`text-xs ${pct === null ? 'text-slate-500 dark:text-slate-400' : Math.abs(pct - 100) <= 10 ? 'text-emerald-600' : 'text-amber-600'}`}>
          {pct === null ? '' : `${pct} % de ${fmt(target, 0)}`}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <PageTitle title="Nutrition" subtitle="80 % de repas simples, pesés et répétés. 20 % de souplesse." />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Jauge du jour" icon={<Utensils size={16} className="text-emerald-600" />} action={<input type="date" className={`${inputCls} !w-auto`} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />}>
          <div className="mb-1 text-xs text-slate-500 dark:text-slate-400">{fmtLong(date)}</div>
          <div className="space-y-3">
            {gauge('Calories', totals.kcal, t.kcal, 'kcal')}
            {gauge('Protéines', totals.protein, t.protein, 'g')}
            {gauge('Glucides', totals.carbs, t.carbs, 'g')}
            {gauge('Lipides', totals.fat, t.fat, 'g')}
          </div>
        </Card>

        <Card title="Moyenne des 7 derniers jours">
          {week.avg ? (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {wk('Calories', week.avg.kcal, t.kcal, 'kcal')}
                {wk('Protéines', week.avg.protein, t.protein, 'g')}
                {wk('Glucides', week.avg.carbs, t.carbs, 'g')}
                {wk('Lipides', week.avg.fat, t.fat, 'g')}
              </div>
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Calculée sur {week.days} jour(s) renseigné(s) du {fmtShort(addDays(todayStr(), -6))} au {fmtShort(todayStr())}.</p>
            </>
          ) : <Empty>Aucun repas saisi sur les 7 derniers jours.</Empty>}
        </Card>
      </div>

      <Card title="Bibliothèque de repas types" icon={<Library size={16} className="text-sky-500" />}>
        <p className="mb-3 text-xs text-slate-600 dark:text-slate-400">Un clic ajoute le repas à la date choisie ({fmtShort(date)}). Les valeurs fournies sont des estimations : ajuste-les après pesée.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {db.mealLibrary.map((m) => (
            <div key={m.id} className="flex items-start justify-between gap-2 rounded-2xl border border-slate-100 p-3 dark:border-slate-800">
              <div className="min-w-0">
                <div className="font-medium">{m.name}</div>
                <div className="text-xs text-slate-600 dark:text-slate-400">{fmt(m.kcal, 0)} kcal · P {fmt(m.protein, 0)} · G {fmt(m.carbs, 0)} · L {fmt(m.fat, 0)}</div>
                {m.note && <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{m.note}</div>}
              </div>
              <div className="flex shrink-0 flex-col gap-1">
                <Btn variant="primary" className="!px-3 !py-1.5" onClick={() => addMeal({ name: m.name, kcal: m.kcal, protein: m.protein, carbs: m.carbs, fat: m.fat })}><Plus size={14} /> Ajouter</Btn>
                <button className="self-end text-slate-400 hover:text-rose-600" onClick={() => update((d) => ({ ...d, mealLibrary: d.mealLibrary.filter((x: MealTpl) => x.id !== m.id) }))} aria-label={`Retirer ${m.name} de la bibliothèque`}><Trash2 size={14} /></button>
              </div>
            </div>
          ))}
          {db.mealLibrary.length === 0 && <Empty>Bibliothèque vide : coche « Enregistrer dans mes repas types » en ajoutant un repas.</Empty>}
        </div>
      </Card>

      <Card title="Ajout rapide">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="col-span-2"><Field label="Repas"><input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="ex. Poulet, riz, légumes" /></Field></div>
          <Field label="kcal"><NumField value={form.kcal} onCommit={(v) => setForm((f) => ({ ...f, kcal: v }))} placeholder="0" /></Field>
          <Field label="Protéines (g)"><NumField value={form.protein} onCommit={(v) => setForm((f) => ({ ...f, protein: v }))} placeholder="0" /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Gluc. (g)"><NumField value={form.carbs} onCommit={(v) => setForm((f) => ({ ...f, carbs: v }))} placeholder="0" /></Field>
            <Field label="Lip. (g)"><NumField value={form.fat} onCommit={(v) => setForm((f) => ({ ...f, fat: v }))} placeholder="0" /></Field>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-slate-100 px-3 py-2 text-sm text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            <Camera size={15} /> {photo ? photo.name : 'Photo (facultatif)'}
            <input ref={photoRef} type="file" accept="image/*" className="hidden" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
            <input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={saveTpl} onChange={(e) => setSaveTpl(e.target.checked)} />
            Enregistrer dans mes repas types
          </label>
          <Btn variant="primary" className="ml-auto" disabled={busy} onClick={submit}><Plus size={16} /> Ajouter le repas</Btn>
        </div>
        {err && <Alert tone="red" className="mt-3">{err}</Alert>}
      </Card>

      <Card title={`Repas du ${fmtShort(date)}`}>
        {meals.length === 0 ? <Empty>Aucun repas ce jour-là.</Empty> : (
          <ul className="space-y-2">
            {meals.map((m) => (
              <li key={m.id} className="flex items-center gap-3 rounded-2xl border border-slate-100 p-2.5 dark:border-slate-800">
                {m.photo ? <img src={m.photo} alt={m.name} className="h-14 w-14 shrink-0 rounded-xl object-cover" /> : <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-300 dark:bg-slate-800"><Utensils size={20} /></div>}
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{m.name}</div>
                  <div className="text-xs text-slate-600 dark:text-slate-400">{fmt(m.kcal, 0)} kcal · P {fmt(m.protein, 0)} g · G {fmt(m.carbs, 0)} g · L {fmt(m.fat, 0)} g</div>
                </div>
                <button className="rounded p-2 text-slate-400 hover:text-rose-600" onClick={() => removeMeal(m)} aria-label={`Supprimer ${m.name}`}><Trash2 size={16} /></button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
