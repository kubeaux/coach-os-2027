import { useEffect, useRef, useState } from 'react'
import { Check, CircleAlert, Dumbbell, Grid3x3, Loader2, Moon, Sun, Timer } from 'lucide-react'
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

/** Pilules de la barre supérieure. « Séance Live » et « Year in Dots » ont leur accès direct à droite. */
const PILLS: { id: TabId; label: string }[] = [
  { id: 'today', label: 'Accueil' },
  { id: 'program', label: 'Entraînement' },
  { id: 'nutrition', label: 'Nutrition' },
  { id: 'recovery', label: 'Corps & Récup' },
  { id: 'video', label: 'Labo Vidéo' },
  { id: 'body', label: 'Photos' },
  { id: 'report', label: 'Bilans' },
  { id: 'science', label: 'Science' },
]

function SaveBadge() {
  const { saveState, saveError } = useDb()
  if (saveState === 'error') {
    return (
      <div className="flex items-center gap-1.5 rounded-full bg-[#C95B6E] px-2.5 py-1 text-xs font-medium whitespace-nowrap text-white" title={saveError} role="status">
        <CircleAlert size={13} /> <span>Non enregistré<span className="hidden sm:inline"> — nouvel essai…</span></span>
      </div>
    )
  }
  if (saveState === 'saving') {
    return (
      <div className="flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs whitespace-nowrap text-slate-600 dark:text-slate-300" role="status">
        <Loader2 size={13} className="animate-spin" /> <span className="sr-only sm:not-sr-only">Enregistrement…</span>
      </div>
    )
  }
  return (
    <div
      role="status"
      className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs whitespace-nowrap transition-opacity ${
        saveState === 'saved' ? 'text-[#4E7E56] opacity-100 dark:text-[#74A87F]' : 'text-slate-600 opacity-70 dark:text-slate-400'
      }`}
    >
      <Check size={13} /> <span className="sr-only sm:not-sr-only">Enregistré</span>
    </div>
  )
}

function TopNav({ tab, setTab }: { tab: TabId; setTab: (t: TabId) => void }) {
  const { db, update } = useDb()
  const dark = db.settings.darkMode
  const navRef = useRef<HTMLElement>(null)

  // Sur petit écran, la pilule active reste visible dans la barre défilante.
  useEffect(() => {
    const nav = navRef.current
    const active = nav?.querySelector<HTMLElement>('[aria-current="page"]')
    if (nav && active) nav.scrollLeft = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2
  }, [tab])

  const iconBtn = (active: boolean) =>
    `inline-flex h-9 w-9 items-center justify-center rounded-full border transition ${
      active
        ? 'border-transparent bg-[#181A18] text-white dark:bg-[#F3F1EC] dark:text-[#181A18]'
        : 'border-[color:var(--border-soft)] text-slate-700 hover:bg-black/5 dark:text-slate-200 dark:hover:bg-white/10'
    }`

  return (
    <header className="sticky top-0 z-40 border-b border-[color:var(--border-soft)] bg-[color:var(--nav-bg)] backdrop-blur-md backdrop-saturate-150">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 sm:px-5 lg:flex-nowrap">
        {/* Gauche : logo + enregistrement */}
        <div className="order-1 flex shrink-0 items-center gap-2">
          <button onClick={() => setTab('today')} className="flex items-center gap-2 rounded-full pr-1" aria-label="CoachOS — retour à l’accueil">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#181A18] dark:bg-[#F3F1EC]">
              <span className="h-2.5 w-2.5 rounded-full bg-[#74A87F]" />
            </span>
            <span className="font-editorial text-2xl leading-none text-slate-900 dark:text-slate-50">CoachOS</span>
          </button>
          <SaveBadge />
        </div>

        {/* Droite : accès directs */}
        <div className="order-2 ml-auto flex shrink-0 items-center gap-1.5 lg:order-3 lg:ml-0">
          <button
            onClick={() => setTab('live')}
            aria-current={tab === 'live' ? 'page' : undefined}
            className={`inline-flex h-9 items-center gap-1.5 rounded-full bg-[#1C3426] px-3 text-sm font-semibold sm:px-3.5 whitespace-nowrap text-[#F4F1EA] transition hover:bg-[#244433] ${
              tab === 'live' ? 'ring-2 ring-[#74A87F] ring-offset-2 ring-offset-[color:var(--bg-paper)]' : ''
            }`}
          >
            <Dumbbell size={15} /> <span><span className="sr-only sm:not-sr-only">Séance </span>Live</span>
          </button>
          <button onClick={() => setTab('dots')} className={iconBtn(tab === 'dots')} title="Year in Dots" aria-label="Year in Dots" aria-current={tab === 'dots' ? 'page' : undefined}>
            <Grid3x3 size={16} />
          </button>
          <button
            onClick={() => update((x) => ({ ...x, settings: { ...x.settings, darkMode: !dark } }))}
            className={iconBtn(false)}
            title={dark ? 'Passer en mode papier clair' : 'Passer en mode nuit doux'}
            aria-label={dark ? 'Passer en mode papier clair' : 'Passer en mode nuit doux'}
          >
            {dark ? <Sun size={16} /> : <Moon size={16} />}
          </button>
        </div>

        {/* Centre : pilules (défilement horizontal propre) */}
        <nav ref={navRef} className="no-scrollbar relative order-3 -mx-3 w-[calc(100%+1.5rem)] overflow-x-auto px-3 sm:-mx-5 sm:w-[calc(100%+2.5rem)] sm:px-5 lg:order-2 lg:mx-0 lg:w-auto lg:min-w-0 lg:flex-1 lg:px-0" aria-label="Navigation principale">
          <ul className="flex w-max items-center gap-1 lg:mx-auto">
            {PILLS.map((p) => {
              const active = tab === p.id
              return (
                <li key={p.id}>
                  <button
                    onClick={() => setTab(p.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`rounded-full px-3.5 py-1.5 text-sm font-medium whitespace-nowrap transition ${
                      active
                        ? 'bg-[#181A18] text-white dark:bg-[#F3F1EC] dark:text-[#181A18]'
                        : 'text-slate-600 hover:bg-black/5 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white'
                    }`}
                  >
                    {p.label}
                  </button>
                </li>
              )
            })}
          </ul>
        </nav>
      </div>
    </header>
  )
}

function Shell() {
  const { db } = useDb()
  const [tab, setTab] = useState<TabId>('today')
  const [liveRequest, setLiveRequest] = useState<string | null>(null)
  const timer = useRestTimer()

  useEffect(() => {
    document.documentElement.classList.toggle('dark', db.settings.darkMode)
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', db.settings.darkMode ? '#131410' : '#F5F3EE')
  }, [db.settings.darkMode])

  const goLive = (sessionId: string) => {
    setLiveRequest(sessionId)
    setTab('live')
  }

  return (
    <div className="min-h-screen">
      <TopNav tab={tab} setTab={setTab} />

      <main className="px-3 pt-5 pb-12 sm:px-6">
        <div className="mx-auto max-w-6xl">
          {tab === 'today' && <TodayTab goLive={goLive} goTab={setTab} />}
          {tab === 'program' && <ProgramTab goLive={goLive} goTab={setTab} />}
          {tab === 'live' && <LiveTab request={liveRequest} clearRequest={() => setLiveRequest(null)} timer={timer} />}
          {tab === 'video' && <VideoTab />}
          {tab === 'body' && <BodyTab />}
          {tab === 'nutrition' && <NutritionTab goTab={setTab} />}
          {tab === 'recovery' && <RecoveryTab goTab={setTab} />}
          {tab === 'dots' && <DotsTab />}
          {tab === 'report' && <ReportTab />}
          {tab === 'science' && <ScienceTab />}
        </div>
      </main>

      {/* Minuteur flottant quand on quitte la séance */}
      {(timer.running || timer.finished) && tab !== 'live' && (
        <button
          onClick={() => setTab('live')}
          className="fixed right-4 bottom-4 z-40 flex items-center gap-2 rounded-full bg-[#1C3426] px-4 py-2.5 text-sm font-semibold text-[#F4F1EA] shadow-lg"
        >
          <Timer size={16} />
          {timer.finished ? 'Repos terminé !' : fmtTime(timer.remaining)}
        </button>
      )}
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
