import { useState } from 'react'
import { CalendarCheck, X } from 'lucide-react'
import type { MealSlot, Recipe, WeekDay } from '../../types'
import { WEEK_DAYS } from '../../types'
import { useDb } from '../../lib/store'
import { addDays, parse, todayStr } from '../../lib/dates'
import { fmt, mondayOf, uid } from '../../lib/calc'
import { DAY_LABEL, SLOTS, SLOT_LABEL, logMeal } from '../../lib/nutrition'
import { Alert, Empty } from '../../components/ui'

const MUTED = { color: 'var(--muted)' }

export default function MenuView() {
  const { db, update } = useDb()
  const today = todayStr()
  const mon = mondayOf(today)
  const [msg, setMsg] = useState<{ day: WeekDay; text: string } | null>(null)
  const byId = new Map(db.recipes.map((r) => [r.id, r]))
  const t = db.settings.targets

  const assign = (day: WeekDay, slot: MealSlot, recipeId: string) =>
    update((d) => ({
      ...d,
      weeklyMenu: { ...d.weeklyMenu, days: { ...d.weeklyMenu.days, [day]: [...d.weeklyMenu.days[day].filter((p) => p.slot !== slot), { id: uid(), slot, recipeId }] } },
    }))
  const unassign = (day: WeekDay, id: string) =>
    update((d) => ({ ...d, weeklyMenu: { ...d.weeklyMenu, days: { ...d.weeklyMenu.days, [day]: d.weeklyMenu.days[day].filter((p) => p.id !== id) } } }))

  /** Logue tous les repas planifiés du jour, sans doublon avec ce qui est déjà enregistré. */
  const logDay = (day: WeekDay, date: string) => {
    const planned = db.weeklyMenu.days[day]
      .map((p) => ({ p, r: p.recipeId ? byId.get(p.recipeId) : undefined }))
      .filter((x): x is { p: (typeof x)['p']; r: Recipe } => !!x.r)
    const todo = planned.filter(({ p, r }) => !db.meals.some((m) => m.date === date && m.recipeId === r.id && m.slot === p.slot))
    if (todo.length) {
      update((d) => todo.reduce((acc, { p, r }) => logMeal(acc, date, { name: r.name, kcal: r.kcal, protein: r.protein, carbs: r.carbs, fat: r.fat, recipeId: r.id, slot: p.slot }), d))
    }
    const skipped = planned.length - todo.length
    setMsg({ day, text: todo.length ? `${todo.length} repas ajouté${todo.length > 1 ? 's' : ''}${skipped ? ` (${skipped} déjà présent${skipped > 1 ? 's' : ''})` : ''}.` : 'Tout était déjà enregistré pour ce jour.' })
    window.setTimeout(() => setMsg(null), 3500)
  }

  if (db.recipes.length === 0) return <Empty>Le catalogue est vide : ajoute des recettes dans « Catalogue Recettes » pour composer ton menu.</Empty>

  return (
    <div className="space-y-3">
      <p className="text-sm" style={MUTED}>Choisis une recette par créneau. « Logger toute la journée » l’ajoute à tes repas du jour correspondant, sans doublon.</p>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {WEEK_DAYS.map((day, i) => {
          const date = addDays(mon, i)
          const items = db.weeklyMenu.days[day]
          const planned = items.map((p) => (p.recipeId ? byId.get(p.recipeId) : undefined)).filter((r): r is Recipe => !!r)
          const kcal = planned.reduce((a, r) => a + r.kcal, 0)
          const prot = planned.reduce((a, r) => a + r.protein, 0)
          const isToday = date === today
          return (
            <li key={day} className={`card-paper flex flex-col p-4 ${isToday ? '!border-[#1C3426] ring-2 ring-[#1C3426] dark:!border-[#74A87F] dark:ring-[#74A87F]' : ''}`}>
              <div className="flex items-baseline justify-between">
                <h3 className="font-editorial text-xl leading-tight">{DAY_LABEL[day]}</h3>
                <span className="text-xs tabular-nums" style={MUTED}>{isToday ? 'Aujourd’hui · ' : ''}{parse(date).getDate()}/{String(parse(date).getMonth() + 1).padStart(2, '0')}</span>
              </div>
              <ul className="mt-3 flex-1 space-y-2">
                {SLOTS.map((slot) => {
                  const p = items.find((x) => x.slot === slot)
                  const r = p?.recipeId ? byId.get(p.recipeId) : undefined
                  return (
                    <li key={slot}>
                      <div className="text-[10px] font-semibold tracking-wider uppercase" style={MUTED}>{SLOT_LABEL[slot]}</div>
                      {r && p ? (
                        <div className="mt-0.5 flex items-center gap-1.5 rounded-xl bg-[#1C3426]/[0.07] px-2.5 py-1.5 dark:bg-white/[0.07]">
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-medium">{r.name}</div>
                            <div className="text-[11px] tabular-nums" style={MUTED}>{fmt(r.kcal, 0)} kcal · {fmt(r.protein, 0)}P</div>
                          </div>
                          <button onClick={() => unassign(day, p.id)} className="rounded-full p-1 hover:text-rose-600" style={MUTED} aria-label={`Retirer ${r.name} du ${DAY_LABEL[day].toLowerCase()} (${SLOT_LABEL[slot]})`}><X size={14} /></button>
                        </div>
                      ) : (
                        <select
                          className="mt-0.5 w-full rounded-xl border border-dashed border-[color:var(--border-soft)] bg-transparent px-2.5 py-1.5 text-sm"
                          style={MUTED}
                          value=""
                          onChange={(e) => e.target.value && assign(day, slot, e.target.value)}
                          aria-label={`Choisir une recette pour ${DAY_LABEL[day].toLowerCase()}, ${SLOT_LABEL[slot]}`}
                        >
                          <option value="">+ Choisir…</option>
                          {db.recipes.map((rr) => <option key={rr.id} value={rr.id}>{rr.name} · {fmt(rr.kcal, 0)} kcal</option>)}
                        </select>
                      )}
                    </li>
                  )
                })}
              </ul>
              <div className="mt-3 border-t border-[color:var(--border-soft)] pt-2.5 text-xs tabular-nums" style={MUTED}>
                {planned.length ? <>Prévu : <b className="text-[color:var(--ink)]">{fmt(kcal, 0)}</b> / {fmt(t.kcal, 0)} kcal · {fmt(prot, 0)} / {fmt(t.protein, 0)} g P</> : 'Rien de planifié'}
              </div>
              <button
                onClick={() => logDay(day, date)}
                disabled={planned.length === 0 || date > today}
                className="mt-2 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1C3426] px-3 py-2 text-sm font-medium text-[#F4F1EA] hover:bg-[#244433] disabled:cursor-not-allowed disabled:opacity-40 dark:bg-[#74A87F] dark:text-[#10170F]"
              >
                <CalendarCheck size={15} />{date > today ? 'Disponible le jour venu' : 'Logger toute la journée'}
              </button>
              {msg?.day === day && <Alert tone="green" className="mt-2 !px-3 !py-2 text-xs">{msg.text}</Alert>}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
