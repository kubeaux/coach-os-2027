import { useEffect, useState } from 'react'
import type { TabId } from '../types'
import { useDb } from '../lib/store'
import { todayStr } from '../lib/dates'
import { seeded } from '../lib/nutrition'
import TodayView from './nutrition/TodayView'
import CatalogView from './nutrition/CatalogView'
import MenuView from './nutrition/MenuView'
import HistoryView from './nutrition/HistoryView'
import VegeView from './nutrition/VegeView'
import TransitionView from './nutrition/TransitionView'

type View = 'today' | 'vege' | 'catalog' | 'menu' | 'history'
const VIEWS: { id: View; label: string }[] = [
  { id: 'today', label: 'Aujourd’hui' },
  { id: 'vege', label: 'Transition Végé' },
  { id: 'catalog', label: 'Catalogue Recettes' },
  { id: 'menu', label: 'Menu 7 jours' },
  { id: 'history', label: 'Historique' },
]

export default function NutritionTab({ goTab, initialView = 'today' }: { goTab: (t: TabId) => void; initialView?: View }) {
  const { db, update } = useDb()
  const [view, setView] = useState<View>(initialView)
  const [date, setDate] = useState(todayStr())

  // Au premier chargement, propose les recettes de départ (uniquement si le catalogue est vide et jamais amorcé).
  // On n'écrit sur le disque que lorsque c'est réellement nécessaire.
  const needsSeed = !db.settings.recipesSeeded
  useEffect(() => {
    if (needsSeed) update((d) => seeded(d) ?? d)
  }, [needsSeed, update])

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-editorial text-4xl leading-none sm:text-[2.9rem]">Nutrition</h1>
          <p className="mt-1.5 text-sm" style={{ color: 'var(--muted)' }}>80 % de repas simples, pesés et répétés. 20 % de souplesse.</p>
        </div>
        <nav className="no-scrollbar -mx-3 max-w-[100vw] overflow-x-auto px-3 sm:mx-0 sm:px-0" aria-label="Sections de la nutrition">
          <ul className="flex w-max gap-1 rounded-full border border-[color:var(--border-soft)] bg-[color:var(--card-light)] p-1">
            {VIEWS.map((v) => (
              <li key={v.id}>
                <button
                  onClick={() => setView(v.id)}
                  aria-current={view === v.id ? 'page' : undefined}
                  className={`rounded-full px-3.5 py-1.5 text-sm font-medium whitespace-nowrap ${view === v.id ? 'bg-[#181A18] text-white dark:bg-[#F3F1EC] dark:text-[#181A18]' : 'hover:bg-black/[0.05] dark:hover:bg-white/10'}`}
                  style={view === v.id ? undefined : { color: 'var(--muted)' }}
                >
                  {v.label}
                </button>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      {view === 'today' && <TodayView date={date} setDate={setDate} goTab={goTab} />}
      {view === 'vege' && (
        <div className="space-y-4">
          <TransitionView />
          <h2 className="font-editorial text-2xl">Végétaux & micronutriments</h2>
          <VegeView />
        </div>
      )}
      {view === 'catalog' && <CatalogView />}
      {view === 'menu' && <MenuView />}
      {view === 'history' && <HistoryView openDay={(d) => { setDate(d); setView('today') }} />}
    </div>
  )
}
