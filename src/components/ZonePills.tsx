import { JOINT_ZONES, type JointStatus, type JointZone, type Soreness } from '../types'
import { ZONE_LABEL } from '../lib/recovery'

const NEXT: Record<JointStatus, JointStatus> = { ok: 'tension', tension: 'douleur', douleur: 'ok' }
const STATUS_LABEL: Record<JointStatus, string> = { ok: 'OK', tension: 'Tension', douleur: 'Douleur' }
const STYLE: Record<JointStatus, string> = {
  ok: 'border-[color:var(--border-soft)] bg-black/[0.04] dark:bg-white/[0.07]',
  tension: 'border-[#D48436] bg-[#D48436]/20 text-[#8A5113] dark:text-[#F1CFA0]',
  douleur: 'border-[#B83A4F] bg-[#B83A4F] text-white',
}

export const nextStatus = (s: JointStatus | undefined): JointStatus => NEXT[s ?? 'ok']

/** 8 pilules : un clic fait tourner OK → Tension → Douleur. */
export function ZonePills({ value, onCycle }: { value: Soreness; onCycle: (z: JointZone, next: JointStatus) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {JOINT_ZONES.map((z) => {
        const s = value[z]?.status ?? 'ok'
        return (
          <button key={z} type="button" onClick={() => onCycle(z, nextStatus(value[z]?.status))} className={`rounded-full border px-3 py-1.5 text-sm font-medium ${STYLE[s]}`} aria-label={`${ZONE_LABEL[z]} : ${STATUS_LABEL[s]}. Cliquer pour changer.`}>
            {ZONE_LABEL[z]}
            {s !== 'ok' && <span className="ml-1.5 text-xs font-semibold">· {STATUS_LABEL[s]}</span>}
          </button>
        )
      })}
    </div>
  )
}
