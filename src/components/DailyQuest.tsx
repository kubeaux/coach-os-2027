// Quête quotidienne : le plan du jour, avec compteur, rang et coffre.
import { Gift } from 'lucide-react'
import { useDb } from '../lib/store'
import { addDays, todayStr } from '../lib/dates'
import { CHEST_XP, openChest, questState } from '../lib/systeme'
import { Btn } from './ui'

export default function DailyQuest() {
  const { db, update } = useDb()
  const today = todayStr()
  const yesterday = addDays(today, -1)
  const q = questState(db, today)
  const late = yesterday >= (db.settings.hunterSince ?? today) ? questState(db, yesterday) : null
  const open = (day: string) => update((d) => openChest(d, day, new Date().toISOString()))

  return (
    <div className="mt-2 rounded-xl border border-sky-400/50 bg-sky-400/10 px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">
          Quête quotidienne · {q.recovery ? 'Récupération' : `${q.done}/${q.total}`}
          {q.rank && <span className="ml-2 rounded-md border border-sky-500 px-1.5 text-xs" title="Rang du jour">Rang {q.opened?.rank ?? q.rank}</span>}
        </p>
        {q.opened ? (
          <span className="text-xs font-medium text-sky-700 dark:text-sky-300">Accomplie · +{q.opened.xp} XP</span>
        ) : q.complete ? (
          <Btn variant="primary" onClick={() => open(today)}><Gift size={15} /> {q.recovery ? 'Valider ma récupération' : 'Ouvrir le coffre'} (+{CHEST_XP} XP)</Btn>
        ) : (
          <span className="muted text-xs">Termine le plan pour ouvrir le coffre (+{CHEST_XP} XP)</span>
        )}
      </div>
      {!q.recovery && q.total > 0 && (
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-black/10 dark:bg-white/10" role="progressbar" aria-label="Quête quotidienne" aria-valuemin={0} aria-valuemax={q.total} aria-valuenow={q.done}>
          <div className="h-full rounded-full bg-sky-500 transition-all duration-500" style={{ width: `${(q.done / q.total) * 100}%` }} />
        </div>
      )}
      {late?.complete && !late.opened && (
        <button className="mt-1.5 text-xs font-medium underline" onClick={() => open(yesterday)}>Le coffre d’hier t’attend : l’ouvrir (+{CHEST_XP} XP)</button>
      )}
    </div>
  )
}
