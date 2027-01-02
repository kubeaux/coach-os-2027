// La fenêtre du Système : annonce chaque progression. Elle ne bloque aucun clic.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useDb } from '../lib/store'
import { todayStr } from '../lib/dates'
import { announcements, questState, snapshot, type Snapshot } from '../lib/systeme'

const SEEN = 'coachos-quest-day'

export default function SystemLayer() {
  const { db, update } = useDb()
  const today = todayStr()
  const now = useMemo(() => snapshot(db, today), [db, today])
  const before = useRef<Snapshot | null>(null)
  const [lines, setLines] = useState<string[]>([])
  const [levelUp, setLevelUp] = useState<number | null>(null)
  const quiet = db.settings.quietLevelUp

  // Garde le niveau enregistré à jour et annonce chaque palier une seule fois.
  useEffect(() => {
    const { xp, level } = now
    if (db.settings.hunterSince && xp === db.xp && level <= db.level && !quiet) return
    if (level > db.level && !quiet) setLevelUp(level)
    update((d) => ({ ...d, xp, level: Math.max(d.level, level), settings: { ...d.settings, hunterSince: d.settings.hunterSince ?? today, quietLevelUp: undefined } }))
  }, [now, db.xp, db.level, db.settings.hunterSince, quiet, today, update])

  // Le premier chargement sert de référence : rien n'est annoncé. Un import (quiet) non plus.
  useEffect(() => {
    const previous = before.current
    before.current = now
    if (!previous || quiet) return
    const news = announcements(previous, now)
    if (news.length) setLines(news.slice(0, 6))
  }, [now, quiet])

  // La quête du jour s'annonce une fois par jour sur cet appareil.
  useEffect(() => {
    if (localStorage.getItem(SEEN) === today) return
    localStorage.setItem(SEEN, today)
    const q = questState(db, today)
    if (q.opened) return
    setLines([q.recovery ? 'Quête du jour : récupération' : `Quête du jour : ${q.total} objectif${q.total > 1 ? 's' : ''}`])
    // Seulement à l'ouverture ou au changement de jour, pas à chaque case cochée.
  }, [today]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!lines.length && levelUp === null) return
    const t = window.setTimeout(() => { setLines([]); setLevelUp(null) }, 5000)
    return () => window.clearTimeout(t)
  }, [lines, levelUp])

  if (!lines.length && levelUp === null) return null
  return (
    <div role="status" className="pointer-events-none fixed inset-x-3 bottom-4 z-50 flex justify-center">
      <div className="level-up max-w-sm rounded-2xl border-2 border-sky-400 bg-[#0B0F17]/95 px-6 py-3 text-center text-white shadow-[0_0_30px_-6px_#38BDF8]">
        <p className="text-[10px] font-semibold tracking-[0.35em] text-sky-300 uppercase">Système</p>
        {levelUp !== null && <p className="font-editorial text-3xl">Niveau {levelUp} !</p>}
        <ul className="mt-1 text-sm">{lines.map((l) => <li key={l} className="break-words">{l}</li>)}</ul>
      </div>
    </div>
  )
}
