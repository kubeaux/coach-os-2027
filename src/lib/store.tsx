import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Db } from '../types'
import { adoptRevision, ConflictError, fetchDb, loadDb, saveDb } from './api'

export type SaveState = 'idle' | 'saving' | 'saved' | 'error'

interface Ctx {
  db: Db
  /** Applique une modification et l'enregistre aussitôt sur le disque. */
  update: (fn: (d: Db) => Db) => void
  saveState: SaveState
  saveError: string
  /** Relit la base si elle a changé sur le disque (import Apple Santé). */
  refresh: () => Promise<void>
  settle: () => Promise<void>
}

const DbContext = createContext<Ctx | null>(null)

export function useDb(): Ctx {
  const c = useContext(DbContext)
  if (!c) throw new Error('useDb hors du fournisseur')
  return c
}

export function DbProvider({ children }: { children: ReactNode }) {
  const [db, setDb] = useState<Db | null>(null)
  const [loadError, setLoadError] = useState('')
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const [saveError, setSaveError] = useState('')
  const ref = useRef<Db | null>(null)
  const dirty = useRef(false)
  const inflight = useRef(false)
  // Modifications pas encore enregistrées, pour les rejouer si la base a changé entre-temps.
  const pending = useRef<((d: Db) => Db)[]>([])
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => {
    loadDb()
      .then((d) => {
        ref.current = d
        setDb(d)
      })
      .catch((e: Error) => setLoadError(e.message))
  }, [])

  const flush = useCallback(async () => {
    if (inflight.current || !dirty.current || !ref.current) return
    inflight.current = true
    dirty.current = false
    setSaveState('saving')
    try {
      const sent = pending.current.length
      await saveDb(ref.current)
      pending.current.splice(0, sent)
      setSaveError('')
      if (!dirty.current) {
        setSaveState('saved')
        window.clearTimeout(timer.current)
        timer.current = window.setTimeout(() => setSaveState('idle'), 2500)
      }
    } catch (e) {
      dirty.current = true
      if (e instanceof ConflictError) {
        try {
          const fresh = await fetchDb()
          adoptRevision(fresh.rev)
          ref.current = pending.current.reduce((d, fn) => fn(d), fresh.db)
          setDb(ref.current)
          inflight.current = false
          void flush()
          return
        } catch {
          /* serveur injoignable : nouvel essai ci-dessous */
        }
      }
      setSaveState('error')
      setSaveError((e as Error).message)
      inflight.current = false
      window.setTimeout(flush, 4000)
      return
    }
    inflight.current = false
    if (dirty.current) void flush()
  }, [])

  const update = useCallback(
    (fn: (d: Db) => Db) => {
      if (!ref.current) return
      const next = fn(ref.current)
      ref.current = next
      pending.current.push(fn)
      dirty.current = true
      setDb(next)
      void flush()
    },
    [flush],
  )

  const refresh = useCallback(async () => {
    if (!ref.current || dirty.current || inflight.current) return
    try {
      const fresh = await fetchDb()
      if (dirty.current || inflight.current || !adoptRevision(fresh.rev)) return
      ref.current = fresh.db
      setDb(fresh.db)
    } catch {
      /* serveur arrêté : la prochaine sauvegarde le signalera */
    }
  }, [])

  // Au retour sur l'onglet, affiche ce qui a été importé entre-temps.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    window.addEventListener('focus', onVisible)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('focus', onVisible)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refresh])

  // La synchro Rappels écrit côté serveur : une page restée ouverte doit la voir.
  useEffect(() => {
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible' && ref.current?.remindersSettings.enabled) void refresh()
    }, 60_000)
    return () => window.clearInterval(poll)
  }, [refresh])

  /** Attend la fin des enregistrements en cours (5 s au plus). */
  const settle = useCallback(async () => {
    for (let i = 0; i < 50 && (dirty.current || inflight.current); i++) await new Promise((r) => window.setTimeout(r, 100))
    if (dirty.current || inflight.current) throw new Error('Enregistrement en cours impossible : réessaie dans un instant.')
  }, [])

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current || inflight.current) e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])

  if (loadError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-slate-50 text-slate-800">
        <div className="max-w-md rounded-2xl bg-white p-6 shadow">
          <h1 className="text-xl font-semibold mb-2">Impossible de joindre le serveur</h1>
          <p className="text-sm text-slate-700 dark:text-slate-300 mb-3">
            CoachOS a besoin de son serveur local pour lire et enregistrer tes données. Lance-le avec{' '}
            <code className="bg-slate-100 px-1 rounded">npm start</code> puis recharge la page.
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-400">{loadError}</p>
        </div>
      </div>
    )
  }
  if (!db) {
    return <div className="min-h-screen flex items-center justify-center text-slate-600 dark:text-slate-400">Chargement de tes données…</div>
  }
  return <DbContext.Provider value={{ db, update, saveState, saveError, refresh, settle }}>{children}</DbContext.Provider>
}
