import { useRef, useState } from 'react'
import { ArrowRight, Camera, ClipboardCopy, Droplets, Lightbulb, Minus, Pencil, Plus, Sparkles, Trash2, Utensils } from 'lucide-react'
import type { DataSource, MealEntry, MealSlot, TabId } from '../../types'
import { useDb } from '../../lib/store'
import { patchDaily } from '../../lib/actions'
import { deleteFile, uploadImage } from '../../lib/api'
import { addDays, fmtLong, todayStr } from '../../lib/dates'
import { avgWeight, dailyOf, fmt, mealTotals, nutritionOf, uid } from '../../lib/calc'
import { SLOTS, SLOT_LABEL, afterCutoff, buildNutritionReport, coachAdvice, compareMeals, currentSlot, isUrlReferenced, logMeal, nowTime, remaining, slotOfMeal } from '../../lib/nutrition'
import { dailySource, lastDays, sourcesIn } from '../../lib/recovery'
import ScanModal from '../../components/ScanModal'
import Guides from './Guides'
import { MealThumb } from '../../components/RecipeVisual'
import { Alert, Badge, Btn, Card, Empty, Field, Modal, NumField, copyText, inputCls } from '../../components/ui'
import { DIETS, rememberDiet } from '../../lib/transition'
import type { DietType, NutritionSourceId } from '../../types'

const MUTED = { color: 'var(--muted)' }
const SRC_LABEL: Record<DataSource, string> = { saisi: 'Saisi', importe: 'Importé', estime: 'Estimé' }
const COLORS = { protein: '#4E7E56', carbs: '#D48436', fat: '#B5465F', water: '#5B8FA8' }

function Macro({ label, value, target, color, known }: { label: string; value: number; target: number; color: string; known: boolean }) {
  const pct = target > 0 ? Math.min(100, (value / target) * 100) : 0
  return (
    <div>
      <div className="flex items-baseline justify-between text-sm">
        <span className="font-medium">{label}</span>
        <span className="tabular-nums" style={MUTED}><b className="text-[color:var(--ink)]">{known ? fmt(value, 0) : '—'}</b>g / {fmt(target, 0)}g</span>
      </div>
      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-black/[0.07] dark:bg-white/[0.1]" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={target} aria-valuenow={Math.round(value)}>
        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: value > target * 1.1 ? '#C95B6E' : color }} />
      </div>
    </div>
  )
}

const signed = (n: number) => (Math.round(n) < 0 ? `−${fmt(-n, 0)}` : fmt(Math.max(0, n), 0))

export default function TodayView({ date, setDate, goTab }: { date: string; setDate: (d: string) => void; goTab: (t: TabId) => void }) {
  const { db, update } = useDb()
  const t = db.settings.targets
  const today = todayStr()
  const isToday = date === today
  const nutri = nutritionOf(db, date)
  const totals = nutri.totals
  const fromSync = nutri.source === 'sync'
  const known = (k: 'kcal' | 'protein' | 'carbs' | 'fat') => nutri.source === null || nutri.known[k]
  const pickSource = (source: NutritionSourceId) => update((d) => ({ ...d, nutritionSource: { ...d.nutritionSource, [date]: source } }))
  const autoSource = () => update((d) => ({ ...d, nutritionSource: Object.fromEntries(Object.entries(d.nutritionSource).filter(([k]) => k !== date)) }))
  const left = remaining(db, date)
  const water = dailyOf(db, date).water ?? 0
  const meals = db.meals.filter((m) => m.date === date).sort(compareMeals)
  const lastMeal = meals[meals.length - 1]
  const recipeOf = (m: MealEntry) => (m.recipeId ? db.recipes.find((x) => x.id === m.recipeId) : undefined)
  const advice = coachAdvice(db, date)

  // ----- Coach : consigne collée depuis Claude Pro -----
  const [editNote, setEditNote] = useState(false)
  const [noteDraft, setNoteDraft] = useState('')
  const note = db.coachNotes.nutritionNote
  const saveNote = () => {
    update((d) => ({ ...d, coachNotes: { ...d.coachNotes, nutritionNote: noteDraft.trim(), nutritionNoteUpdatedAt: noteDraft.trim() ? new Date().toISOString() : null } }))
    setEditNote(false)
  }
  const [copied, setCopied] = useState<'idle' | 'ok' | 'ko'>('idle')
  const copyReport = async () => {
    const ok = await copyText(buildNutritionReport(db, date))
    setCopied(ok ? 'ok' : 'ko')
    window.setTimeout(() => setCopied('idle'), 2500)
  }

  // ----- Repas : édition / suppression -----
  const [editing, setEditing] = useState<MealEntry | null>(null)
  const removeMeal = (m: MealEntry) => {
    update((d) => ({ ...d, meals: d.meals.filter((x) => x.id !== m.id) }))
    // La photo n'est effacée du disque que si rien d'autre ne l'utilise.
    if (m.photo && !isUrlReferenced({ ...db, meals: db.meals.filter((x) => x.id !== m.id) }, m.photo)) void deleteFile(m.photo)
  }

  // ----- Ajout rapide -----
  type Form = { name: string; kcal?: number; protein?: number; carbs?: number; fat?: number }
  const [form, setForm] = useState<Form>({ name: '' })
  const [slot, setSlot] = useState<MealSlot>(currentSlot())
  const [photo, setPhoto] = useState<File | null>(null)
  const [saveTpl, setSaveTpl] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const photoRef = useRef<HTMLInputElement>(null)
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
      update((d) => {
        const n = logMeal(d, date, { ...base, photo: url, slot })
        return saveTpl ? { ...n, mealLibrary: [...n.mealLibrary, { id: uid(), ...base }] } : n
      })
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

  // ----- Pied de carte -----
  const over = left.kcal < 0
  const late = isToday && afterCutoff(db, date, nowTime())
  const dinnerOpen = !late && isToday && (fromSync || (meals.length > 0 && !meals.some((m) => slotOfMeal(m) === 'diner')))
  const rest = (k: 'kcal' | 'protein' | 'carbs' | 'fat') => (known(k) ? signed(left[k]) : '—')
  const footLabel = late ? 'Non consommé aujourd’hui' : dinnerOpen ? 'Reste pour le dîner' : isToday ? 'Reste pour aujourd’hui' : 'Reste pour ce jour'

  // ----- Bilan corporel -----
  const scans = [...db.bodyScans].sort((a, b) => a.date.localeCompare(b.date))
  const fats = scans.filter((s) => s.bodyFatPct !== undefined)
  const leans = scans.filter((s) => s.leanMassKg !== undefined)
  const fatNow = fats[fats.length - 1]
  const fatPrev = fats.slice(0, -1).filter((s) => s.method === fatNow?.method).pop()
  const leanNow = leans[leans.length - 1]
  const leanPrev = leans.slice(0, -1).filter((s) => s.method === leanNow?.method).pop()
  const w7 = avgWeight(db, addDays(today, -6), today)
  const [scanOpen, setScanOpen] = useState(false)
  const delta = (a?: number, b?: number, unit = '', good: 'down' | 'up' = 'down') => {
    if (a === undefined || b === undefined) return null
    const d = Math.round((a - b) * 10) / 10
    if (d === 0) return <span style={MUTED}>= précédent</span>
    const ok = good === 'down' ? d < 0 : d > 0
    return <span className={ok ? 'text-[color:var(--tx-sage)]' : 'text-[color:var(--tx-rose)]'}>{d > 0 ? '+' : '−'}{fmt(Math.abs(d), 1)}{unit} <span style={MUTED}>vs précédent</span></span>
  }

  return (
    <div className="space-y-4">
      {/* Sélecteur de date discret : permet toujours de compléter un autre jour */}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium first-letter:uppercase">{isToday ? 'Aujourd’hui · ' : ''}{fmtLong(date)}</span>
        <input type="date" className={`${inputCls} !w-auto !py-1`} value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Choisir un autre jour" />
        {!isToday && <Btn variant="ghost" className="!py-1" onClick={() => setDate(today)}>Revenir à aujourd’hui</Btn>}
      </div>

      {nutri.sync && (
        <section className="card-paper flex flex-wrap items-center gap-x-4 gap-y-2 p-4" aria-label="Source des totaux du jour">
          {fromSync && <Badge>Importé · Yazio / Apple Santé</Badge>}
          {nutri.both ? (
            <>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Source des totaux">
                {([['meals', 'Mes repas CoachOS', mealTotals(db, date).kcal], ['sync', 'Yazio / Apple Santé', nutri.sync.kcal]] as const).map(([id, label, kcal]) => (
                  <button
                    key={id} onClick={() => pickSource(id)} aria-pressed={nutri.source === id}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold tabular-nums ${nutri.source === id ? 'bg-[#1C3426] text-[#F4F1EA] dark:bg-[#74A87F] dark:text-[#10170F]' : 'border border-[color:var(--border-soft)]'}`}
                  >{label} · {fmt(kcal, 0)} kcal</button>
                ))}
              </div>
              {db.nutritionSource[date] && <button onClick={autoSource} className="text-xs underline" style={MUTED}>Revenir en automatique</button>}
              <p className="w-full text-xs" style={MUTED}>Les deux sources ne sont jamais additionnées. En automatique, tes repas détaillés passent avant l’import.</p>
            </>
          ) : (
            <p className="text-xs" style={MUTED}>{fromSync ? `Totaux reçus${nutri.sync.sourceName ? ` de « ${nutri.sync.sourceName} »` : ''}. Dès qu’un repas est noté ici pour ce jour, tes repas prennent le dessus.` : ''}</p>
          )}
        </section>
      )}

      {/* ===== Bandeau supérieur 3 colonnes ===== */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.25fr)_minmax(0,1.25fr)]">
        <section className="card-paper cream flex flex-col items-center justify-center p-5 text-center" aria-label="Dernier repas">
          <div className="text-xs font-semibold tracking-wide uppercase" style={MUTED}>Dernier repas</div>
          {lastMeal ? (
            <>
              <div className="mt-3 rounded-full p-1.5 ring-2 ring-[#4E7E56]/40">
                <MealThumb photo={lastMeal.photo} recipe={recipeOf(lastMeal)} name={lastMeal.name} shape="circle" size={132} />
              </div>
              <div className="font-editorial mt-3 text-xl leading-tight">{lastMeal.name}</div>
              <div className="mt-0.5 text-xs" style={MUTED}>
                {[slotOfMeal(lastMeal) ? SLOT_LABEL[slotOfMeal(lastMeal)!] : null, lastMeal.time].filter(Boolean).join(' · ') || 'Repas'} · {fmt(lastMeal.kcal, 0)} kcal
              </div>
            </>
          ) : (
            <>
              <div className="mt-3 flex h-[144px] w-[144px] items-center justify-center rounded-full bg-gradient-to-br from-[#F1E6D2] to-[#E6D3B3] text-[#8C6A2F] dark:from-[#2A2518] dark:to-[#3A3220] dark:text-[#D9B97A]">
                <Utensils size={44} strokeWidth={1.4} />
              </div>
              <div className="font-editorial mt-3 text-xl leading-tight">{fromSync ? 'Aucun repas détaillé' : 'Pas encore de repas'}</div>
              <div className="mt-0.5 text-xs" style={MUTED}>{fromSync ? 'Les totaux viennent d’Apple Santé.' : 'Ajoute le premier : la vignette apparaît ici.'}</div>
            </>
          )}
        </section>

        <section className="card-paper flex flex-col justify-center gap-2 p-5" aria-label="Macros du jour">
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <div className="font-editorial text-5xl leading-none">{known('kcal') ? fmt(totals.kcal, 0) : '—'}</div>
              <div className="text-right text-sm" style={MUTED}>kcal consommées / <b className="text-[color:var(--ink)]">{fmt(t.kcal, 0)}</b></div>
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-black/[0.07] dark:bg-white/[0.1]" role="progressbar" aria-label="Calories" aria-valuemin={0} aria-valuemax={t.kcal} aria-valuenow={Math.round(totals.kcal)}>
              <div className="h-full rounded-full bg-[#1C3426] dark:bg-[#74A87F]" style={{ width: `${Math.min(100, (totals.kcal / t.kcal) * 100)}%` }} />
            </div>
          </div>
          <div className="mt-4 space-y-3">
            <Macro label="Protéines" value={totals.protein} target={t.protein} color={COLORS.protein} known={known('protein')} />
            <Macro label="Glucides" value={totals.carbs} target={t.carbs} color={COLORS.carbs} known={known('carbs')} />
            <Macro label="Lipides" value={totals.fat} target={t.fat} color={COLORS.fat} known={known('fat')} />
          </div>
          <div className="mt-4 border-t border-[color:var(--border-soft)] pt-3">
            <div className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-1.5 font-medium"><Droplets size={14} style={{ color: COLORS.water }} />Hydratation</span>
              <span className="tabular-nums" style={MUTED}><b className="text-[color:var(--ink)]">{fmt(water, 2)}</b> L / {fmt(t.water, 1)} L</span>
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/[0.07] dark:bg-white/[0.1]" role="progressbar" aria-label="Hydratation" aria-valuemin={0} aria-valuemax={t.water} aria-valuenow={water}>
                <div className="h-full rounded-full" style={{ width: `${Math.min(100, (water / t.water) * 100)}%`, background: COLORS.water }} />
              </div>
              <button onClick={() => update((x) => patchDaily(x, date, { water: Math.max(0, Math.round((water - 0.25) * 100) / 100) }))} className="flex h-7 w-7 items-center justify-center rounded-full bg-black/[0.06] hover:bg-black/10 dark:bg-white/10" aria-label="Moins 25 cl"><Minus size={13} /></button>
              <button onClick={() => update((x) => patchDaily(x, date, { water: Math.round((water + 0.25) * 100) / 100 }))} className="flex h-7 items-center justify-center gap-1 rounded-full bg-black/[0.06] px-2.5 text-xs font-semibold hover:bg-black/10 dark:bg-white/10" aria-label="Plus 25 cl"><Plus size={13} />25 cl</button>
            </div>
          </div>
        </section>

        {/* Coach Nutrition */}
        <section className="card-forest flex flex-col p-5" aria-label="Coach Nutrition">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-editorial flex items-center gap-2 text-[1.35rem] leading-tight"><Sparkles size={16} style={{ color: 'var(--accent)' }} aria-hidden="true" />Coach Nutrition</h2>
            <span className="text-[10px] tracking-wide uppercase" style={MUTED}>Calculé sur ton appareil</span>
          </div>
          <p className="font-editorial mt-3 text-2xl leading-snug">{advice.headline}</p>
          <ul className="mt-3 space-y-2 text-sm">
            {advice.lines.map((l) => (
              <li key={l.id} className="flex gap-2">
                <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${l.tone === 'warn' ? 'bg-[#E9A860]' : l.tone === 'ok' ? 'bg-[#74A87F]' : 'bg-white/40'}`} aria-hidden="true" />
                <span style={l.tone === 'warn' ? { color: '#F1CFA0' } : undefined}>{l.text}</span>
              </li>
            ))}
          </ul>
          {isToday && (
            <div className="mt-3 rounded-2xl bg-white/[0.08] p-3 text-sm">
              <div className="flex items-center gap-1.5 text-xs font-semibold tracking-wide uppercase" style={MUTED}><Lightbulb size={12} />Idée qui rentre dans tes macros</div>
              {advice.suggestion ? (
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{advice.suggestion.name}</div>
                    <div className="text-xs" style={MUTED}>{fmt(advice.suggestion.kcal, 0)} kcal · {fmt(advice.suggestion.protein, 0)}P · {fmt(advice.suggestion.carbs, 0)}G · {fmt(advice.suggestion.fat, 0)}L</div>
                  </div>
                  <button
                    onClick={() => { const s = advice.suggestion!; update((d) => logMeal(d, date, { name: s.name, kcal: s.kcal, protein: s.protein, carbs: s.carbs, fat: s.fat, recipeId: s.id })) }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#F4F1EA] px-3 py-1.5 text-xs font-semibold text-[#1C3426] hover:bg-white"
                  ><Plus size={13} />Logger</button>
                </div>
              ) : <p className="mt-1 text-xs" style={MUTED}>{advice.noSuggestionReason}</p>}
            </div>
          )}

          {/* Consigne Claude Pro */}
          <div className="mt-3 border-t border-white/10 pt-3">
            <div className="flex items-center justify-between text-xs font-semibold tracking-wide uppercase" style={MUTED}>
              <span>Dernière consigne de Claude Pro{db.coachNotes.nutritionNoteUpdatedAt ? ` · ${db.coachNotes.nutritionNoteUpdatedAt.slice(0, 10).split('-').reverse().join('/')}` : ''}</span>
              {!editNote && <button onClick={() => { setNoteDraft(note); setEditNote(true) }} className="rounded-full p-1 hover:bg-white/10" aria-label="Modifier la consigne de Claude Pro"><Pencil size={13} /></button>}
            </div>
            {editNote ? (
              <div className="mt-2">
                <textarea value={noteDraft} onChange={(e) => setNoteDraft(e.target.value)} rows={4} autoFocus placeholder="Colle ici la consigne nutrition donnée par Claude Pro" className="w-full rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-sm text-[#F4F1EA] placeholder:text-white/40 outline-none focus:border-[#74A87F]" />
                <div className="mt-2 flex justify-end gap-2">
                  <button onClick={() => setEditNote(false)} className="rounded-full px-3 py-1.5 text-xs font-medium hover:bg-white/10">Annuler</button>
                  <button onClick={saveNote} className="rounded-full bg-[#F4F1EA] px-3 py-1.5 text-xs font-semibold text-[#1C3426] hover:bg-white">Enregistrer</button>
                </div>
              </div>
            ) : note ? (
              <p className="mt-1.5 line-clamp-5 text-sm whitespace-pre-line">{note}</p>
            ) : (
              <p className="mt-1.5 text-sm" style={MUTED}>Aucune consigne pour l’instant. Le crayon te permet de coller celle de Claude Pro.</p>
            )}
          </div>
          <button onClick={copyReport} className="mt-4 inline-flex items-center gap-1.5 self-start rounded-full bg-white/10 px-3.5 py-2 text-xs font-medium hover:bg-white/20" aria-live="polite">
            <ClipboardCopy size={14} />{copied === 'ok' ? 'Bilan copié !' : copied === 'ko' ? 'Copie impossible' : 'Copier bilan nutrition du jour'}
          </button>
        </section>
      </div>

      <Guides date={date} />

      {/* ===== Repas du jour ===== */}
      <Card title={isToday ? 'Repas du jour' : `Repas du ${date.split('-').reverse().slice(0, 2).join('/')}`}>
        {meals.length === 0 ? (
          <Empty>{fromSync ? 'Aucun repas détaillé : les totaux ci-dessus sont importés d’Apple Santé.' : 'Aucun repas enregistré. Ajoute-en un ci-dessous, ou logue une recette du catalogue en un clic.'}</Empty>
        ) : (
          <ul className="divide-y divide-[color:var(--border-soft)]">
            {meals.map((m) => {
              const s = slotOfMeal(m)
              return (
                <li key={m.id} className="flex items-center gap-3 py-2.5">
                  <MealThumb photo={m.photo} recipe={recipeOf(m)} name={m.name} size={56} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{m.name}</div>
                    <div className="text-xs" style={MUTED}>{[s ? SLOT_LABEL[s] : null, m.time].filter(Boolean).join(' · ') || 'Repas'}</div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="font-editorial text-2xl leading-none">{fmt(m.kcal, 0)}<span className="ml-0.5 text-xs" style={MUTED}> kcal</span></div>
                    <div className="mt-0.5 text-xs tabular-nums" style={MUTED}>{fmt(m.protein, 0)}P · {fmt(m.carbs, 0)}G · {fmt(m.fat, 0)}L</div>
                  </div>
                  <div className="flex shrink-0 flex-col sm:flex-row">
                    <button onClick={() => setEditing(m)} className="rounded-lg p-2 hover:bg-black/5 dark:hover:bg-white/10" style={MUTED} aria-label={`Modifier ${m.name}`}><Pencil size={15} /></button>
                    <button onClick={() => removeMeal(m)} className="rounded-lg p-2 hover:text-rose-600" style={MUTED} aria-label={`Supprimer ${m.name}`}><Trash2 size={15} /></button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
        <div
          className={`mt-3 rounded-2xl px-4 py-3 text-sm font-medium tabular-nums ${over ? 'border border-[#D48436]/50 bg-[#D48436]/15 text-[#8A5113] dark:text-[#F1CFA0]' : 'bg-[#1C3426]/[0.07] dark:bg-white/[0.06]'}`}
          role="status"
        >
          {footLabel} · {rest('kcal')} kcal · {rest('protein')}P · {rest('carbs')}G · {rest('fat')}L
        </div>
      </Card>

      {/* ===== Ajouter un repas (repas types + ajout rapide conservés) ===== */}
      <Card title="Ajouter un repas">
        {db.mealLibrary.length > 0 && (
          <div className="mb-4">
            <div className="mb-2 text-xs font-semibold tracking-wide uppercase" style={MUTED}>Mes repas types · un clic ajoute à {isToday ? 'aujourd’hui' : 'ce jour'} (estimations : ajuste après pesée)</div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {db.mealLibrary.map((m) => (
                <div key={m.id} className="flex items-start justify-between gap-2 rounded-2xl border border-[color:var(--border-soft)] p-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">{m.name}</div>
                    <div className="text-xs tabular-nums" style={MUTED}>{fmt(m.kcal, 0)} kcal · {fmt(m.protein, 0)}P · {fmt(m.carbs, 0)}G · {fmt(m.fat, 0)}L</div>
                    {m.note && <div className="mt-0.5 line-clamp-2 text-[11px]" style={MUTED}>{m.note}</div>}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <Btn variant="primary" className="!px-3 !py-1.5" onClick={() => update((d) => logMeal(d, date, { name: m.name, kcal: m.kcal, protein: m.protein, carbs: m.carbs, fat: m.fat, dietType: m.dietType }))}><Plus size={14} />Ajouter</Btn>
                    <button className="rounded p-1 hover:text-rose-600" style={MUTED} onClick={() => update((d) => ({ ...d, mealLibrary: d.mealLibrary.filter((x) => x.id !== m.id) }))} aria-label={`Retirer ${m.name} des repas types`}><Trash2 size={13} /></button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
          <div className="col-span-2 sm:col-span-2"><Field label="Repas"><input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="ex. Poulet, riz, légumes" /></Field></div>
          <Field label="Créneau"><select className={inputCls} value={slot} onChange={(e) => setSlot(e.target.value as MealSlot)}>{SLOTS.map((s) => <option key={s} value={s}>{SLOT_LABEL[s]}</option>)}</select></Field>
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
          <label className="flex items-center gap-2 text-sm" style={MUTED}>
            <input type="checkbox" className="h-4 w-4 accent-[#1C3426] dark:accent-[#74A87F]" checked={saveTpl} onChange={(e) => setSaveTpl(e.target.checked)} />
            Enregistrer dans mes repas types
          </label>
          <Btn variant="primary" className="ml-auto" disabled={busy} onClick={submit}><Plus size={16} /> Ajouter le repas</Btn>
        </div>
        {err && <Alert tone="red" className="mt-3">{err}</Alert>}
      </Card>

      {/* ===== Dernier bilan corporel ===== */}
      <section className="card-paper cream p-5" aria-label="Dernier bilan corporel">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-editorial text-[1.35rem] leading-tight">Dernier bilan corporel</h2>
          <div className="flex items-center gap-2">
            <Btn variant="ghost" className="!py-1.5" onClick={() => setScanOpen(true)}><Plus size={14} />Ajouter une mesure</Btn>
            <Btn className="!py-1.5" onClick={() => goTab('recovery')}>Corps &amp; Récup <ArrowRight size={14} /></Btn>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl bg-black/[0.03] p-3.5 dark:bg-white/[0.05]">
            <div className="flex items-center justify-between text-xs font-semibold tracking-wide uppercase" style={MUTED}>Masse grasse {fatNow && <Badge>{SRC_LABEL[fatNow.source]}</Badge>}</div>
            {fatNow ? (<><div className="font-editorial mt-1 text-4xl leading-none">{fmt(fatNow.bodyFatPct, 1)}<span className="text-xl"> %</span></div><div className="mt-1 text-xs">{delta(fatNow.bodyFatPct, fatPrev?.bodyFatPct, ' pt', 'down') ?? <span style={MUTED}>Première mesure</span>}</div></>) : <div className="mt-2 text-sm" style={MUTED}>Aucune mesure</div>}
          </div>
          <div className="rounded-2xl bg-black/[0.03] p-3.5 dark:bg-white/[0.05]">
            <div className="flex items-center justify-between text-xs font-semibold tracking-wide uppercase" style={MUTED}>Masse maigre {leanNow && <Badge>{SRC_LABEL[leanNow.source]}</Badge>}</div>
            {leanNow ? (<><div className="font-editorial mt-1 text-4xl leading-none">{fmt(leanNow.leanMassKg, 1)}<span className="text-xl"> kg</span></div><div className="mt-1 text-xs">{delta(leanNow.leanMassKg, leanPrev?.leanMassKg, ' kg', 'up') ?? <span style={MUTED}>Première mesure</span>}</div></>) : <div className="mt-2 text-sm" style={MUTED}>Aucune mesure</div>}
          </div>
          <div className="rounded-2xl bg-black/[0.03] p-3.5 dark:bg-white/[0.05]">
            <div className="flex items-center justify-between text-xs font-semibold tracking-wide uppercase" style={MUTED}>Poids moy. 7 j {w7 !== null && sourcesIn(lastDays(today, 7).map((x) => dailySource(db, x, 'weight'))).map((x) => <Badge key={x}>{SRC_LABEL[x]}</Badge>)}</div>
            {w7 !== null ? (<><div className="font-editorial mt-1 text-4xl leading-none">{fmt(w7, 1)}<span className="text-xl"> kg</span></div><div className="mt-1 text-xs" style={MUTED}>Moyenne de tes pesées</div></>) : <div className="mt-2 text-sm" style={MUTED}>Aucune pesée sur 7 jours</div>}
          </div>
        </div>
        {!fatNow && !leanNow && <p className="mt-3 text-xs" style={MUTED}>Aucune composition corporelle enregistrée : saisis-la à la main ou importe-la, rien n’est estimé à ta place.</p>}
      </section>

      {editing && <EditMealModal meal={editing} onClose={() => setEditing(null)} onSave={(m) => { update((d) => { const n = { ...d, meals: d.meals.map((x) => (x.id === m.id ? m : x)) }; return m.dietType ? rememberDiet(n, m.name, m.dietType) : n }); setEditing(null) }} />}
      {scanOpen && <ScanModal onClose={() => setScanOpen(false)} />}
    </div>
  )
}

function EditMealModal({ meal, onClose, onSave }: { meal: MealEntry; onClose: () => void; onSave: (m: MealEntry) => void }) {
  const [m, setM] = useState<MealEntry>(meal)
  const slot = slotOfMeal(m) ?? ''
  const timeOk = !m.time || /^\d{2}:\d{2}$/.test(m.time)
  return (
    <Modal open title="Modifier le repas" onClose={onClose}>
      <div className="space-y-3">
        <Field label="Nom"><input className={inputCls} value={m.name} onChange={(e) => setM({ ...m, name: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Créneau"><select className={inputCls} value={slot} onChange={(e) => setM({ ...m, slot: (e.target.value || undefined) as MealSlot | undefined })}><option value="">—</option>{SLOTS.map((s) => <option key={s} value={s}>{SLOT_LABEL[s]}</option>)}</select></Field>
          <Field label="Heure"><input type="time" className={inputCls} value={m.time ?? ''} onChange={(e) => setM({ ...m, time: e.target.value || undefined })} /></Field>
        </div>
        <Field label="Régime" hint="Compte dans la transition végé pour un déjeuner ou un dîner.">
          <select className={inputCls} value={m.dietType ?? ''} onChange={(e) => setM({ ...m, dietType: (e.target.value || undefined) as DietType | undefined })}>
            <option value="">Non renseigné</option>
            {DIETS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-4 gap-2">
          <Field label="kcal"><NumField value={m.kcal} onCommit={(v) => setM((x) => ({ ...x, kcal: Math.max(0, Math.round(v ?? 0)) }))} /></Field>
          <Field label="P (g)"><NumField value={m.protein} onCommit={(v) => setM((x) => ({ ...x, protein: Math.max(0, v ?? 0) }))} /></Field>
          <Field label="G (g)"><NumField value={m.carbs} onCommit={(v) => setM((x) => ({ ...x, carbs: Math.max(0, v ?? 0) }))} /></Field>
          <Field label="L (g)"><NumField value={m.fat} onCommit={(v) => setM((x) => ({ ...x, fat: Math.max(0, v ?? 0) }))} /></Field>
        </div>
        <div className="flex justify-end gap-2">
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn variant="primary" disabled={!m.name.trim() || !timeOk} onClick={() => onSave({ ...m, name: m.name.trim() })}>Enregistrer</Btn>
        </div>
      </div>
    </Modal>
  )
}
