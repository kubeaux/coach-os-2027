// Cocher une tâche et la pousser aussitôt vers Apple Rappels. Utilisé par Quêtes et la carte « Aujourd'hui ».
import { useCallback, useSyncExternalStore } from 'react'
import type { Task } from '../types'
import { useDb } from './store'
import { todayStr } from './dates'
import { remindersToggle } from './api'

export type TaskSync = { state: 'pending' | 'ok' } | { state: 'error'; message: string }

// Partagé entre les écrans : le badge survit à un changement d'onglet.
let states: Record<string, TaskSync> = {}
const listeners = new Set<() => void>()
const setState = (id: string, s: TaskSync) => {
  states = { ...states, [id]: s }
  listeners.forEach((l) => l())
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}
export const useTaskSync = (id: string): TaskSync | undefined => useSyncExternalStore(subscribe, () => states[id])

// Les envois partent dans l'ordre des clics ; seul le dernier d'une tâche décide de son badge.
let queue: Promise<unknown> = Promise.resolve()
const latest: Record<string, number> = {}

export function useTaskToggle() {
  const { update, settle, refresh } = useDb()
  return useCallback(
    (task: Task, done: boolean) => {
      const linked = !!(task.externalId || task.syncToPhone)
      const doneAt = done ? todayStr() : undefined
      const updatedAt = new Date().toISOString()
      update((d) => ({
        ...d,
        tasks: d.tasks.map((t) => (t.id !== task.id ? t : { ...t, done, doneAt, updatedAt, ...(linked ? { dirtyForReminders: true } : {}) })),
      }))
      if (!linked) return
      const turn = (latest[task.id] = (latest[task.id] ?? 0) + 1)
      setState(task.id, { state: 'pending' })
      queue = queue.then(async () => {
        try {
          await settle()
          await remindersToggle({ taskId: task.id, externalId: task.externalId, done })
          if (latest[task.id] === turn) setState(task.id, { state: 'ok' })
        } catch (e) {
          if (latest[task.id] === turn) setState(task.id, { state: 'error', message: (e as Error).message })
        }
        await refresh()
      })
    },
    [update, settle, refresh],
  )
}
