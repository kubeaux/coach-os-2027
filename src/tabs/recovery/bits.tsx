import type { DataSource } from '../../types'

const LABEL: Record<DataSource, string> = { saisi: 'Saisi', importe: 'Importé', estime: 'Estimé' }
export const MUTED = { color: 'var(--muted)' }

/** Mini-badge(s) de provenance, lisible sur carte claire comme sombre. */
export function Src({ of }: { of: (DataSource | null)[] | DataSource | null }) {
  const list = [...new Set((Array.isArray(of) ? of : [of]).filter((x): x is DataSource => x !== null))]
  return (
    <span className="inline-flex gap-1">
      {list.map((s) => (
        <span key={s} className="inline-flex items-center rounded-full border border-current/25 px-2 py-0.5 text-[10px] font-semibold tracking-wide uppercase">{LABEL[s]}</span>
      ))}
    </span>
  )
}

export function CardHead({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <h2 className="font-editorial text-[1.35rem] leading-tight">{title}</h2>
      {children}
    </div>
  )
}

export const dayLetter = (weekday: number) => ['L', 'M', 'M', 'J', 'V', 'S', 'D'][weekday - 1]
