import type { TabId } from '../../types'
import { useDb } from '../../lib/store'
import { fmtShort, todayStr } from '../../lib/dates'
import { fmt } from '../../lib/calc'
import { fourWeeks, zonesOf } from '../../lib/recovery'
import { Btn, Card } from '../../components/ui'
import { MUTED } from './bits'

export default function LoadBalance({ goTab }: { goTab: (t: TabId) => void }) {
  const { db } = useDb()
  const zones = zonesOf(db)
  const weeks = fourWeeks(db, todayStr())
  const focus = db.program.focus.join(', ')
  const rows = [
    { key: 'hyper', title: 'Hypertrophie / Tension mécanique', sub: 'Séries effectives (réserve visée par le bloc ou moins)', unit: 'séries', color: '#4E7E56', text: 'var(--tx-sage)' },
    { key: 'focus', title: 'Volume Focus prioritaire', sub: focus ? `Séries sur : ${focus}` : 'Aucun focus choisi dans Entraînement', unit: 'séries', color: '#D48436', text: 'var(--tx-amber)' },
    { key: 'endurance', title: 'Cardio Zone 2 / Endurance', sub: 'Cardio « Facile » ou « Modérée »', unit: 'min', color: '#5B8FA8', text: 'var(--tx-blue)' },
    { key: 'intense', title: 'Intensité haute / Conditionnement', sub: 'Cardio « Intense » : sprints, boxe…', unit: 'min', color: '#C95B6E', text: 'var(--tx-rose)' },
  ] as const

  return (
    <Card title="Équilibre 4 Semaines" action={<Btn variant="ghost" onClick={() => goTab('science')}>Régler les zones</Btn>}>
      <div className="space-y-5">
        {rows.map((r) => {
          const z = zones[r.key]
          const values = weeks.map((w) => w[r.key])
          const now = values[3]
          // Un focus à 0 alors que des séries ont été faites est une vraie valeur, pas une absence de donnée.
          const any = values.some((v) => v > 0) || (r.key === 'focus' && focus !== '' && weeks.some((w) => w.hyper > 0))
          const scale = Math.max(1, z.max * 1.35, ...values)
          const pct = (v: number) => `${(v / scale) * 100}%`
          const inZone = (v: number) => v >= z.min && v <= z.max
          return (
            <div key={r.key}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div><span className="text-sm font-semibold">{r.title}</span><span className="ml-2 text-xs" style={MUTED}>{r.sub}</span></div>
                <div className="text-sm tabular-nums"><b className="font-editorial text-2xl">{any ? fmt(now, 0) : '—'}</b> <span style={MUTED}>{r.unit} · 7 derniers jours · cible {z.min}–{z.max}</span></div>
              </div>
              <div className="relative mt-1.5 h-6" role="img" aria-label={`${r.title} : ${now} ${r.unit}, cible ${z.min} à ${z.max}`}>
                <div className="absolute inset-x-0 top-2 h-2 rounded-full bg-black/[0.07] dark:bg-white/[0.1]" />
                <div className="absolute top-2 h-2 rounded-full" style={{ width: pct(now), background: r.color }} />
                <div className="absolute inset-y-0 rounded-lg border-2 border-dashed" style={{ left: pct(z.min), width: pct(z.max - z.min), borderColor: r.color }} />
              </div>
              <div className="mt-1 grid grid-cols-4 gap-2 text-center text-xs tabular-nums">
                {weeks.map((w, i) => (
                  <div key={w.from} className="rounded-lg bg-black/[0.03] py-1 dark:bg-white/[0.05]">
                    <span style={MUTED}>{i === 3 ? '7 derniers j' : `dès le ${fmtShort(w.from)}`} </span>
                    <b style={any && inZone(values[i]) ? { color: r.text } : undefined}>{any ? fmt(values[i], 0) : '—'}</b>
                  </div>
                ))}
              </div>
            </div>
          )
        })}
      </div>
    </Card>
  )
}
