import { useEffect, useState } from 'react'
import {
  BookOpen, Camera, Check, CircleAlert, Clapperboard, Dumbbell, FileText, Grid3x3, HeartPulse, Loader2, Sun, Timer, Utensils, ClipboardList,
} from 'lucide-react'
import type { TabId } from './types'
import { DbProvider, useDb } from './lib/store'
import { useRestTimer } from './lib/timer'
import { fmtTime } from './lib/dates'
import TodayTab from './tabs/TodayTab'
import ProgramTab from './tabs/ProgramTab'
import LiveTab from './tabs/LiveTab'
import VideoTab from './tabs/VideoTab'
import BodyTab from './tabs/BodyTab'
import NutritionTab from './tabs/NutritionTab'
import RecoveryTab from './tabs/RecoveryTab'
import DotsTab from './tabs/DotsTab'
import ReportTab from './tabs/ReportTab'
import ScienceTab from './tabs/ScienceTab'

const NAV: { id: TabId; label: string; short: string; icon: typeof Sun }[] = [
  { id: 'today', label: 'Aujourd’hui', short: 'Aujourd’hui', icon: Sun },
  { id: 'program', label: 'Programme & Focus', short: 'Programme', icon: ClipboardList },
  { id: 'live', label: 'Séance Live', short: 'Séance', icon: Dumbbell },
  { id: 'video', label: 'Labo Vidéo', short: 'Vidéo', icon: Clapperboard },
  { id: 'body', label: 'Carnet Physique', short: 'Physique', icon: Camera },
  { id: 'nutrition', label: 'Nutrition', short: 'Nutrition', icon: Utensils },
  { id: 'recovery', label: 'Récup & Cardio', short: 'Récup', icon: HeartPulse },
  { id: 'dots', label: 'Year in Dots', short: 'Année', icon: Grid3x3 },
  { id: 'report', label: 'Rapport & Check-in', short: 'Rapport', icon: FileText },
  { id: 'science', label: 'Science & Paramètres', short: 'Réglages', icon: BookOpen },
]

function SaveBadge() {
  const { saveState, saveError } = useDb()
  if (saveState === 'error') {
    return (
      <div className="flex items-center gap-1.5 rounded-full bg-rose-600 px-3 py-1 text-xs font-medium text-white shadow" title={saveError}>
        <CircleAlert size={13} /> Non enregistré — nouvel essai…
      </div>
    )
  }
  if (saveState === 'saving') {
    return (
      <div className="flex items-center gap-1.5 rounded-full bg-white/90 px-3 py-1 text-xs text-slate-500 shadow-sm dark:bg-slate-800/90 dark:text-slate-300">
        <Loader2 size={13} className="animate-spin" /> Enregistrement…
      </div>
    )
  }
  return (
    <div
      className={`flex items-center gap-1.5 rounded-full bg-white/90 px-3 py-1 text-xs shadow-sm transition-opacity dark:bg-slate-800/90 ${
        saveState === 'saved' ? 'text-emerald-600 opacity-100 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400 opacity-60'
      }`}
    >
      <Check size={13} /> Enregistré
    </div>
  )
}

function Shell() {
  const { db } = useDb()
  const [tab, setTab] = useState<TabId>('today')
  const [liveRequest, setLiveRequest] = useState<string | null>(null)
  const timer = useRestTimer()

  useEffect(() => {
    document.documentElement.classList.toggle('dark', db.settings.darkMode)
  }, [db.settings.darkMode])

  const goLive = (sessionId: string) => {
    setLiveRequest(sessionId)
    setTab('live')
  }

  return (
    <div className="min-h-screen">
      {/* Barre latérale (PC) */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-slate-100 bg-white px-3 py-5 md:flex dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-6 flex items-center gap-2 px-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 dark:bg-emerald-500">
            <Dumbbell size={18} className="text-emerald-400 dark:text-slate-900" />
          </div>
          <div>
            <div className="text-sm font-bold leading-tight">CoachOS</div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Édition 2027</div>
          </div>
        </div>
        <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto">
          {NAV.map((n) => {
            const Icon = n.icon
            const active = tab === n.id
            return (
              <button
                key={n.id}
                onClick={() => setTab(n.id)}
                className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition ${
                  active
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                    : 'text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
                aria-current={active ? 'page' : undefined}
              >
                <Icon size={18} />
                {n.label}
              </button>
            )
          })}
        </nav>
        <p className="px-2 pt-3 text-[11px] leading-snug text-slate-500 dark:text-slate-400">Tes données restent sur cet ordinateur.</p>
      </aside>

      {/* Contenu */}
      <main className="px-4 pb-28 pt-5 md:pl-[17rem] md:pr-8 md:pb-10">
        <div className="mx-auto max-w-5xl">
          {tab === 'today' && <TodayTab goLive={goLive} goTab={setTab} />}
          {tab === 'program' && <ProgramTab />}
          {tab === 'live' && <LiveTab request={liveRequest} clearRequest={() => setLiveRequest(null)} timer={timer} />}
          {tab === 'video' && <VideoTab />}
          {tab === 'body' && <BodyTab />}
          {tab === 'nutrition' && <NutritionTab />}
          {tab === 'recovery' && <RecoveryTab />}
          {tab === 'dots' && <DotsTab />}
          {tab === 'report' && <ReportTab />}
          {tab === 'science' && <ScienceTab />}
        </div>
      </main>

      {/* Indicateur d'enregistrement + minuteur flottant */}
      <div className="fixed right-3 top-3 z-40 flex flex-col items-end gap-2">
        <SaveBadge />
      </div>
      {(timer.running || timer.finished) && tab !== 'live' && (
        <button
          onClick={() => setTab('live')}
          className="fixed bottom-24 right-4 z-40 flex items-center gap-2 rounded-full bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-lg md:bottom-6 dark:bg-emerald-500 dark:text-slate-900"
        >
          <Timer size={16} />
          {timer.finished ? 'Repos terminé !' : fmtTime(timer.remaining)}
        </button>
      )}

      {/* Navigation mobile */}
      <nav className="no-scrollbar fixed inset-x-0 bottom-0 z-30 flex overflow-x-auto border-t border-slate-100 bg-white/95 px-1 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden dark:border-slate-800 dark:bg-slate-900/95">
        {NAV.map((n) => {
          const Icon = n.icon
          const active = tab === n.id
          return (
            <button
              key={n.id}
              onClick={() => setTab(n.id)}
              className={`flex min-w-[4.6rem] flex-1 flex-col items-center gap-0.5 px-1 py-2 text-[11px] font-medium ${
                active ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
              }`}
              aria-current={active ? 'page' : undefined}
            >
              <Icon size={20} />
              {n.short}
            </button>
          )
        })}
      </nav>
    </div>
  )
}

export default function App() {
  return (
    <DbProvider>
      <Shell />
    </DbProvider>
  )
}
