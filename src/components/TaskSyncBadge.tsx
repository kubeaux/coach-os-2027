// État d'envoi d'une tâche vers Apple Rappels. Une erreur est toujours écrite en toutes lettres.
import type { Task } from '../types'
import { useTaskSync } from '../lib/taskSync'

export default function TaskSyncBadge({ task }: { task: Task }) {
  const sync = useTaskSync(task.id)
  if (sync?.state === 'error' && task.dirtyForReminders !== false) {
    return <span role="alert" className="block text-xs text-rose-600 dark:text-rose-400">Non envoyée vers Rappels : {sync.message}</span>
  }
  const pending = sync?.state === 'pending' || task.dirtyForReminders
  if (!pending && sync?.state !== 'ok') return null
  return (
    <span role="status" className={`ml-1.5 rounded-full px-1.5 py-px text-[10px] font-semibold ${pending ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300' : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'}`}>
      {pending ? 'En attente' : 'Synchro OK'}
    </span>
  )
}
