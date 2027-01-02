// Pont Apple Rappels : bouton de synchro (Quêtes) et réglages complets (Système).
import { useState } from 'react'
import { RefreshCw, Smartphone } from 'lucide-react'
import { useDb } from '../lib/store'
import { remindersStatus, remindersSync, type RemindersStatus, type SyncReport } from '../lib/api'
import { Alert, Btn, Card, Field, inputCls } from './ui'

const describe = (r: SyncReport) =>
  `Synchronisé : ${r.imported} importée(s), ${r.checkedFromPhone} cochée(s) et ${r.uncheckedFromPhone} décochée(s) depuis l’iPhone, ${r.pushed} envoyée(s)${r.removed ? `, ${r.removed} retirée(s) (jour rouge ou épingle enlevée)` : ''}${r.unlinked ? `, ${r.unlinked} retirée(s) de Rappels (conservée(s) ici)` : ''}.${r.warning ? ` ${r.warning}` : ''}`

export function SyncButton() {
  const { refresh, settle } = useDb()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'green' | 'red'; text: string } | null>(null)
  const sync = async () => {
    setBusy(true)
    setMsg(null)
    try {
      await settle()
      const report = await remindersSync()
      setMsg({ tone: 'green', text: describe(report) })
    } catch (e) {
      setMsg({ tone: 'red', text: (e as Error).message })
    } finally {
      await refresh()
      setBusy(false)
    }
  }
  return (
    <div className="space-y-2">
      <Btn onClick={sync} disabled={busy}><RefreshCw size={15} className={busy ? 'animate-spin' : ''} /> Synchroniser maintenant</Btn>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
    </div>
  )
}

export default function RemindersPanel() {
  const { db, update } = useDb()
  const r = db.remindersSettings
  const [name, setName] = useState(r.listName)
  const [status, setStatus] = useState<RemindersStatus | null>(null)
  const [error, setError] = useState('')
  const set = (patch: Partial<typeof r>) => update((d) => ({ ...d, remindersSettings: { ...d.remindersSettings, ...patch } }))
  // L'accès n'est testé qu'à la demande : macOS peut afficher une demande d'autorisation.
  const check = () => remindersStatus().then((s) => { setStatus(s); setError('') }).catch((e: Error) => setError(e.message))

  return (
    <Card title="Pont Apple Rappels (iPhone ↔ Mac)" icon={<Smartphone size={18} />}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Liste dédiée dans Rappels" hint="Seule cette liste est lue et modifiée. N’y mets pas une liste personnelle : un rappel saisi à la main y devient une tâche à 10 XP.">
          <input className={inputCls} value={name} placeholder="Système 2027" maxLength={60} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() !== r.listName && set({ listName: name.trim() })} />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-sky-500" checked={r.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
          Synchroniser automatiquement toutes les 5 minutes
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-sky-500" checked={!!r.syncAfterImport} onChange={(e) => set({ syncAfterImport: e.target.checked })} />
          Synchroniser après chaque import Apple Santé
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-start gap-2">
        <Btn onClick={check}>Tester l’accès</Btn>
        <SyncButton />
      </div>
      {status && <Alert tone={status.access ? 'green' : 'amber'} className="mt-3">{status.message}{status.lastSyncAt ? ` Dernière synchro : ${new Date(status.lastSyncAt).toLocaleString('fr-FR')}.` : ''}{status.lastError ? ` Dernière erreur : ${status.lastError}` : ''}</Alert>}
      {error && <Alert tone="red" className="mt-3">{error}</Alert>}
      <p className="muted mt-3 text-xs">
        À la première synchro, macOS demande l’autorisation de contrôler Rappels et la liste est créée ; iCloud la propage sur l’iPhone. Pas de Mac ? Le pont ne fonctionne que
        sur macOS. Les quêtes du jour, la skincare et les actions épinglées de la grille (dès la veille quand elles ont une heure) sont envoyées avec une balise « [COS:…] » dans la note : ne la modifie pas, c’est elle qui relie le rappel à la quête. Une synchro via l’API Google Tasks pourrait être ajoutée plus tard (elle demandera un projet Google Cloud et ton autorisation) ; elle n’existe pas aujourd’hui.
      </p>
    </Card>
  )
}
