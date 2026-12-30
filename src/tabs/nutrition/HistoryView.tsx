import { ArrowRight } from 'lucide-react'
import { useDb } from '../../lib/store'
import { addDays, fmtLong, todayStr } from '../../lib/dates'
import { fmt, hasNutrition, nutritionOf, periodMacros } from '../../lib/calc'
import { Btn, Card, Empty } from '../../components/ui'

const MUTED = { color: 'var(--muted)' }

export default function HistoryView({ openDay }: { openDay: (date: string) => void }) {
  const { db } = useDb()
  const t = db.settings.targets
  const today = todayStr()
  const week = periodMacros(db, addDays(today, -6), today)
  const days = Array.from({ length: 30 }, (_, i) => addDays(today, -i)).filter((d) => hasNutrition(db, d))

  const wk = (label: string, v: number | undefined, target: number, unit: string) => {
    const pct = v === undefined || Number.isNaN(v) ? null : Math.round((v / target) * 100)
    return (
      <div key={label} className="rounded-2xl bg-black/[0.03] p-3 text-center dark:bg-white/[0.05]">
        <div className="text-xs" style={MUTED}>{label}</div>
        <div className="font-editorial text-3xl leading-tight">{fmt(v, 0)}<span className="ml-0.5 text-xs" style={MUTED}> {unit}</span></div>
        <div className={`text-xs ${pct === null ? '' : Math.abs(pct - 100) <= 10 ? 'text-[#4E7E56] dark:text-[#74A87F]' : 'text-[#B9702A] dark:text-[#E9B06F]'}`} style={pct === null ? MUTED : undefined}>{pct === null ? '' : `${pct} % de ${fmt(target, 0)}`}</div>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <Card title="Moyenne des 7 derniers jours">
        {week.avg ? (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {wk('Calories', week.avg.kcal, t.kcal, 'kcal')}
              {wk('Protéines', week.avg.protein, t.protein, 'g')}
              {wk('Glucides', week.avg.carbs, t.carbs, 'g')}
              {wk('Lipides', week.avg.fat, t.fat, 'g')}
            </div>
            <p className="mt-2 text-xs" style={MUTED}>Calculée sur {week.days} jour{week.days > 1 ? 's' : ''} renseigné{week.days > 1 ? 's' : ''}. Ne change jamais tes calories sur un seul jour.</p>
          </>
        ) : <Empty>Aucun repas ni import sur les 7 derniers jours.</Empty>}
      </Card>

      <Card title="30 derniers jours">
        {days.length === 0 ? <Empty>Aucun repas enregistré pour l’instant.</Empty> : (
          <ul className="divide-y divide-[color:var(--border-soft)]">
            {days.map((d) => {
              const n = nutritionOf(db, d)
              const tot = n.totals
              const val = (k: 'kcal' | 'protein' | 'carbs' | 'fat') => (n.known[k] ? fmt(tot[k], 0) : '—')
              const pct = Math.min(100, (tot.kcal / t.kcal) * 100)
              const over = tot.kcal > t.kcal * 1.1
              return (
                <li key={d} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                  <div className="w-40 shrink-0">
                    <div className="text-sm font-semibold first-letter:uppercase">{d === today ? 'Aujourd’hui' : fmtLong(d)}</div>
                    <div className="text-xs" style={MUTED}>{n.source === 'sync' ? 'Importé · Yazio / Apple Santé' : `${n.meals.length} repas`}</div>
                  </div>
                  <div className="min-w-[8rem] flex-1">
                    <div className="flex items-baseline justify-between text-sm tabular-nums"><b>{val('kcal')}</b><span className="text-xs" style={MUTED}>/ {fmt(t.kcal, 0)} kcal</span></div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-black/[0.07] dark:bg-white/[0.1]"><div className="h-full rounded-full" style={{ width: `${pct}%`, background: over ? '#C95B6E' : '#4E7E56' }} /></div>
                  </div>
                  <div className="text-xs tabular-nums" style={MUTED}>{val('protein')}P · {val('carbs')}G · {val('fat')}L</div>
                  <Btn variant="ghost" className="!py-1.5" onClick={() => openDay(d)}>Ouvrir <ArrowRight size={14} /></Btn>
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </div>
  )
}
