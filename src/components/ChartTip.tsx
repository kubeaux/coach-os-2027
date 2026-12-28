import type { ReactNode } from 'react'

/** Infobulle de graphique lisible en mode clair et sombre. `render` reçoit la ligne de données survolée. */
export function ChartTip<T>({
  active,
  payload,
  render,
}: {
  active?: boolean
  payload?: readonly { payload?: unknown }[]
  render: (row: T) => ReactNode
}) {
  const row = payload?.[0]?.payload as T | undefined
  if (!active || !row) return null
  return (
    <div className="min-w-[10rem] rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-800 shadow-xl dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100">
      {render(row)}
    </div>
  )
}
