// Briefing Jarvis et import de l'ancien planner, affichés dans Système (ScienceTab).
import { useState } from 'react'
import { Bot, FolderInput } from 'lucide-react'
import { useDb } from '../lib/store'
import { plannerImport, plannerPreview, type PlannerReport } from '../lib/api'
import { todayStr } from '../lib/dates'
import { buildBriefing } from '../lib/briefing'
import { Alert, Btn, Card, CopyButton } from './ui'

export function BriefingCard() {
  const { db } = useDb()
  return (
    <Card title="Briefing Jarvis" icon={<Bot size={18} />}>
      <p className="muted mb-3 text-sm">Niveau, rangs, potentiel, readiness, nutrition et végé, quêtes, échéances et finances, en un seul texte. Il contient tes montants et tes données de santé : colle-le seulement là où tu veux les partager.</p>
      <CopyButton label="Copier mon Briefing complet pour Claude" doneLabel="Briefing copié !" getText={() => buildBriefing(db, todayStr())} />
    </Card>
  )
}

export function PlannerImportCard() {
  const { refresh } = useDb()
  const [report, setReport] = useState<PlannerReport | null>(null)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')
  const run = async (write: boolean) => {
    setError('')
    try {
      setReport(await (write ? plannerImport() : plannerPreview()))
      setDone(write)
      if (write) await refresh()
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const lines = Object.entries(report?.added ?? {})
  return (
    <Card title="Importer l’ancien Planner 2027" icon={<FolderInput size={18} />}>
      <p className="muted mb-3 text-sm">Lit <code>~/dev/planner-2027</code> sans jamais le modifier. Seuls les éléments nouveaux sont ajoutés ; les exemples « demo » sont ignorés.</p>
      <div className="flex gap-2">
        <Btn onClick={() => run(false)}>Voir ce qui serait importé</Btn>
        {report?.found && !done && lines.length > 0 && <Btn variant="primary" onClick={() => run(true)}>Importer</Btn>}
      </div>
      {report && !report.found && <Alert tone="amber" className="mt-3">Aucune base Planner 2027 trouvée.</Alert>}
      {report?.found && (
        <Alert tone={done ? 'green' : 'blue'} className="mt-3">
          {lines.length ? `${done ? 'Importé' : 'À importer'} : ${lines.map(([k, n]) => `${n} ${k}`).join(', ')}.` : 'Rien de nouveau à importer.'}
          {report.skipped.length > 0 && <span className="mt-1 block text-xs">Non repris : {report.skipped.join(', ')}.</span>}
        </Alert>
      )}
      {error && <Alert tone="red" className="mt-3">{error}</Alert>}
    </Card>
  )
}
