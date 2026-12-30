// Skincare du matin et du soir + rappels d'entretien, affichés dans « À faire aujourd'hui ».
import { useDb } from '../lib/store'
import { fmtShort, todayStr } from '../lib/dates'
import { checkAllSkin, isSpf, maintenanceItems, skinLog, stepsFor, toggleSkin, type MaintenanceKey, type Moment } from '../lib/look'
import { CheckBox } from './HabitsPanel'
import { Badge, Btn } from './ui'

function Block({ moment, title }: { moment: Moment; title: string }) {
  const { db, update } = useDb()
  const today = todayStr()
  const log = skinLog(db, today)
  const steps = stepsFor(db, moment, today)
  const ids = moment === 'morning' ? log.morningDoneIds : log.eveningDoneIds
  const done = steps.filter((s) => ids.includes(s.id)).length
  return (
    <details className="rounded-2xl border border-[color:var(--border-soft)] p-3">
      <summary className="cursor-pointer text-sm font-semibold">
        {title} <span className="muted font-normal">{done} / {steps.length}</span>
        {moment === 'morning' && steps.some(isSpf) && <Badge tone={log.spfApplied ? 'green' : 'amber'} className="ml-2">SPF {log.spfApplied ? '✓' : 'à mettre'}</Badge>}
      </summary>
      <ul className="mt-1">
        {steps.map((s) => (
          <li key={s.id} className="flex items-center gap-2 py-1 text-sm">
            <CheckBox on={ids.includes(s.id)} label={s.step} onClick={() => update((d) => toggleSkin(d, today, moment, s.id))} />
            <span className={ids.includes(s.id) ? 'line-through opacity-60' : ''}>{s.step}{s.note && <span className="muted text-xs"> · {s.note}</span>}</span>
          </li>
        ))}
      </ul>
      {!steps.length && <p className="muted text-sm">Rien de prévu aujourd’hui.</p>}
      {done < steps.length && <Btn variant="ghost" onClick={() => update((d) => checkAllSkin(d, today, moment))}>Tout cocher</Btn>}
    </details>
  )
}

export function MaintenanceReminders() {
  const { db, update } = useDb()
  const today = todayStr()
  const due = maintenanceItems(db, today).filter((i) => i.due)
  const done = (key: MaintenanceKey) => update((d) => ({ ...d, lookAndSkincare: { ...d.lookAndSkincare, maintenance: { ...d.lookAndSkincare.maintenance, [key]: today } } }))
  return due.length ? (
    <ul className="space-y-1">
      {due.map((i) => (
        <li key={i.key} className="flex flex-wrap items-center gap-2 text-sm">
          <Badge tone="amber">À faire</Badge> <span className="min-w-0 flex-1">{i.label}<span className="muted text-xs"> · {i.last ? `dernier le ${fmtShort(i.last)}` : 'jamais noté'}</span></span>
          <Btn variant="ghost" onClick={() => done(i.key)}>Fait aujourd’hui</Btn>
        </li>
      ))}
    </ul>
  ) : null
}

export default function SkinBlocks() {
  return (
    <div className="mt-4 space-y-2">
      <div className="grid items-start gap-2 md:grid-cols-2">
        <Block moment="morning" title="Skincare Matin" />
        <Block moment="evening" title="Skincare Soir" />
      </div>
      <MaintenanceReminders />
    </div>
  )
}
