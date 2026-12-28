import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Db } from '../types'
import { loadDb, saveDb } from './api'

export type SaveState = 'idle' | 'saving' | 'saved' | 'error'

interface Ctx {
  db: Db
  /** Applique une modification et l'enregistre aussitôt sur le disque. */
  update: (fn: (d: Db) => Db) => void
  saveState: SaveState
  saveError: string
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
      await saveDb(ref.current)
      setSaveError('')
      if (!dirty.current) {
        setSaveState('saved')
        window.clearTimeout(timer.current)
        timer.current = window.setTimeout(() => setSaveState('idle'), 2500)
      }
    } catch (e) {
      dirty.current = true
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
      dirty.current = true
      setDb(next)
      void flush()
    },
    [flush],
  )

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
  return <DbContext.Provider value={{ db, update, saveState, saveError }}>{children}</DbContext.Provider>
}
