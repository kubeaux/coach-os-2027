import { useState } from 'react'
import { Info } from 'lucide-react'

/** Méthode de mesure de la HRV affichée, avec une explication au clic (utilisable au doigt). */
export default function HrvLabel({ sdnn }: { sdnn: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mt-1 text-xs">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="inline-flex items-center gap-1 font-semibold">
        {sdnn ? 'HRV (SDNN)' : 'HRV · méthode non précisée'}
        <Info size={13} aria-hidden />
        <span className="sr-only">Explication</span>
      </button>
      {open && (
        <p className="mt-1 rounded-xl bg-white/10 p-2.5 leading-relaxed">
          {sdnn
            ? 'Apple Watch mesure le SDNN (ms). Ne pas comparer directement avec le rMSSD (Whoop/Garmin/Oura) ; suivre uniquement ta tendance personnelle.'
            : 'Valeur saisie ou issue d’un CSV : selon la montre, ce peut être du rMSSD ou du SDNN. Suis uniquement ta tendance avec un même appareil.'}
        </p>
      )}
    </div>
  )
}
