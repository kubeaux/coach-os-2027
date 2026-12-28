import { useState } from 'react'
import { ClipboardCheck, Upload } from 'lucide-react'
import type { TabId } from '../types'
import { useDb } from '../lib/store'
import { fmtLong, todayStr } from '../lib/dates'
import { diagnosis } from '../lib/recovery'
import CheckinModal from '../components/CheckinModal'
import { DailyImporter } from '../components/CsvImport'
import { Btn, Modal } from '../components/ui'
import TopRow from './recovery/TopRow'
import Jewels from './recovery/Jewels'
import LoadBalance from './recovery/LoadBalance'
import BodyComp from './recovery/BodyComp'
import DayLog from './recovery/DayLog'

export default function RecoveryTab({ goTab }: { goTab: (t: TabId) => void }) {
  const { db } = useDb()
  const today = todayStr()
  const [checkin, setCheckin] = useState(false)
  const [csv, setCsv] = useState(false)
  const diag = diagnosis(db, today)

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1 basis-[22rem]">
          <p className="text-xs font-semibold tracking-wide uppercase" style={{ color: 'var(--muted)' }}>Corps &amp; Récup · {fmtLong(today)}</p>
          <h1 className="font-editorial mt-1 text-3xl leading-tight sm:text-[2.6rem]">{diag.title}</h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>{diag.detail}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Btn variant="ghost" onClick={() => setCsv(true)}><Upload size={15} />Importer données montre (CSV)</Btn>
          <Btn variant="primary" className="rounded-full px-5 py-2.5" onClick={() => setCheckin(true)}><ClipboardCheck size={16} />Check-in matin (15 sec)</Btn>
        </div>
      </header>

      <TopRow />
      <Jewels />
      <LoadBalance goTab={goTab} />
      <BodyComp />
      <DayLog />

      {checkin && <CheckinModal open onClose={() => setCheckin(false)} />}
      {csv && <Modal open wide title="Importer les données de ta montre" onClose={() => setCsv(false)}><DailyImporter /></Modal>}
    </div>
  )
}
