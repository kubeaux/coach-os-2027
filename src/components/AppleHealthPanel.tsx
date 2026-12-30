import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Eye, EyeOff, FileUp, Lock, Plus, RefreshCw, Smartphone } from 'lucide-react'
import { useDb } from '../lib/store'
import { fmt } from '../lib/calc'
import { fmtShort } from '../lib/dates'
import {
  CHANNEL, cancelJob, commitJob, getJob, getSettings, lastSyncText, putSettings, syncMoment, testWebhook, uploadExport,
  type AppleSettings, type JobState, type PreviewDay,
} from '../lib/appleApi'
import { DailyImporter } from './CsvImport'
import { Alert, Btn, Card, CopyButton, Field, Modal, inputCls } from './ui'

const MUTED = { color: 'var(--muted)' }
const PHASE = { opening: 'Ouverture du fichier', parsing: 'Lecture des mesures', aggregating: 'Calcul par jour', done: 'Terminé' }
const COLUMNS: { key: keyof PreviewDay; field: string; label: string; digits: number }[] = [
  { key: 'steps', field: 'steps', label: 'Pas', digits: 0 },
  { key: 'sleepHours', field: 'sleep', label: 'Sommeil (h)', digits: 1 },
  { key: 'restingHr', field: 'restingHr', label: 'Pouls repos (bpm)', digits: 0 },
  { key: 'hrvMs', field: 'hrv', label: 'HRV SDNN (ms)', digits: 0 },
  { key: 'weightKg', field: 'weight', label: 'Poids (kg)', digits: 1 },
  { key: 'bodyFatPct', field: 'bodyFatPct', label: 'Masse grasse (%)', digits: 1 },
  { key: 'dietaryKcal', field: 'dietaryKcal', label: 'Calories mangées', digits: 0 },
  { key: 'proteinG', field: 'proteinG', label: 'Protéines (g)', digits: 0 },
  { key: 'carbsG', field: 'carbsG', label: 'Glucides (g)', digits: 0 },
  { key: 'fatG', field: 'fatG', label: 'Lipides (g)', digits: 0 },
  { key: 'fiberG', field: 'fiberG', label: 'Fibres (g)', digits: 0 },
]

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex w-full items-center justify-between gap-3 text-left text-sm font-medium">
      <span>{label}</span>
      <span className={`relative h-6 w-11 shrink-0 rounded-full border transition ${checked ? 'border-transparent bg-[#4E7E56]' : 'border-current/30 bg-black/20'}`} aria-hidden>
        <span className={`absolute top-0.5 h-[18px] w-[18px] rounded-full bg-white shadow transition-all ${checked ? 'left-[22px]' : 'left-0.5'}`} />
      </span>
    </button>
  )
}

/** Bouton lisible sur la carte sombre. */
function DarkBtn({ children, onClick, label }: { children: ReactNode; onClick: () => void; label?: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-sm font-medium whitespace-nowrap hover:bg-white/20">
      {children}
    </button>
  )
}

// ---------- Carte A : import d'un fichier ----------
type Stage =
  | { step: 'idle' }
  | { step: 'sending'; sent: number; total: number }
  | { step: 'reading'; job?: JobState }
  | { step: 'preview'; job: JobState }
  | { step: 'saving'; job: JobState }

function FileImport({ onBusy }: { onBusy?: (busy: boolean) => void }) {
  const { refresh } = useDb()
  const [stage, setStage] = useState<Stage>({ step: 'idle' })
  const [period, setPeriod] = useState('30')
  const [source, setSource] = useState('')
  const [overwrite, setOverwrite] = useState(false)
  const [message, setMessage] = useState<{ tone: 'red' | 'green'; text: string } | null>(null)
  const [over, setOver] = useState(false)
  const jobId = useRef<string | null>(null)
  const upload = useRef<{ abort: () => void } | null>(null)
  const run = useRef(0) // toute annulation invalide les réponses en route
  const busy = stage.step !== 'idle'

  useEffect(() => onBusy?.(busy), [busy, onBusy])

  const stop = useCallback(() => {
    run.current++
    upload.current?.abort()
    upload.current = null
    if (jobId.current) void cancelJob(jobId.current)
    jobId.current = null
  }, [])
  // Quitter l'écran abandonne l'import en cours (rien n'est écrit sans validation).
  useEffect(() => stop, [stop])

  const fail = (e: unknown) => {
    stop()
    setStage({ step: 'idle' })
    setMessage({ tone: 'red', text: (e as Error).message })
  }

  const start = async (file: File | undefined) => {
    if (!file || busy) return
    if (!/\.(zip|xml)$/i.test(file.name)) return setMessage({ tone: 'red', text: 'Choisis le fichier export.zip, exporter.zip ou export.xml.' })
    const current = ++run.current
    setMessage(null)
    setSource('')
    setOverwrite(false)
    setStage({ step: 'sending', sent: 0, total: file.size })
    try {
      const sending = uploadExport(file, period, (sent, total) => current === run.current && setStage({ step: 'sending', sent, total }))
      upload.current = sending
      const id = await sending.done
      upload.current = null
      if (current !== run.current) return void cancelJob(id)
      jobId.current = id
      setStage({ step: 'reading' })
      for (;;) {
        const job = await getJob(id, '', false)
        if (current !== run.current) return
        if (job.status === 'error') throw new Error(job.error)
        if (job.status === 'ready') return setStage({ step: 'preview', job })
        setStage({ step: 'reading', job })
        await new Promise((r) => window.setTimeout(r, 400))
      }
    } catch (e) {
      if (current === run.current) fail(e)
    }
  }

  /** Recalcule l'aperçu quand on change de source ou l'option d'écrasement. */
  const recompute = async (nextSource: string, nextOverwrite: boolean) => {
    setSource(nextSource)
    setOverwrite(nextOverwrite)
    const id = jobId.current
    if (!id) return
    const current = ++run.current
    try {
      const job = await getJob(id, nextSource, nextOverwrite)
      if (current === run.current && job.status === 'ready') setStage({ step: 'preview', job })
    } catch (e) {
      if (current === run.current) fail(e)
    }
  }

  const commit = async (job: JobState) => {
    if (!jobId.current) return
    run.current++ // un recalcul d'aperçu encore en route ne doit plus rien réafficher
    setStage({ step: 'saving', job })
    try {
      const r = await commitJob(jobId.current, source, overwrite)
      jobId.current = null
      await refresh()
      setStage({ step: 'idle' })
      setMessage({ tone: 'green', text: `Import terminé : ${r.insertedDays} jour(s) ajouté(s), ${r.updatedDays} mis à jour${r.skippedManualFields.length ? `, ${r.skippedManualFields.length} saisie(s) manuelle(s) conservée(s)` : ''}.` })
    } catch (e) {
      setStage({ step: 'preview', job })
      setMessage({ tone: 'red', text: (e as Error).message })
    }
  }

  const cancel = () => {
    stop()
    setStage({ step: 'idle' })
    setMessage(null)
  }

  const job = stage.step === 'preview' || stage.step === 'saving' ? stage.job : null
  const preview = job?.preview
  const read = stage.step === 'reading' ? stage.job?.progress : undefined
  const pct = stage.step === 'sending' ? (stage.total ? stage.sent / stage.total : 0) : read?.totalBytes ? read.bytesRead / read.totalBytes : 0
  const mb = (n: number) => fmt(n / 1048576, 1)

  return (
    <Card title="Importer un fichier" icon={<FileUp size={18} />}>
      {message && <Alert tone={message.tone} className="mb-3">{message.text}</Alert>}

      {stage.step === 'idle' && (
        <>
          <p className="mb-3 text-sm" style={MUTED}>Sur iPhone : <b>Santé → photo de profil → Exporter toutes les données de Santé</b>.</p>
          <div className="mb-3 max-w-xs">
            <Field label="Période à importer">
              <select className={inputCls} value={period} onChange={(e) => setPeriod(e.target.value)}>
                <option value="30">30 derniers jours</option>
                <option value="90">90 derniers jours</option>
                <option value="365">12 mois</option>
                <option value="all">Tout l’historique</option>
              </select>
            </Field>
          </div>
          <label
            onDragOver={(e) => { e.preventDefault(); setOver(true) }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); void start(e.dataTransfer.files[0]) }}
            className={`flex cursor-pointer flex-col items-center gap-1 rounded-2xl border-2 border-dashed p-6 text-center text-sm focus-within:ring-2 focus-within:ring-[#4E7E56] ${over ? 'border-[#4E7E56] bg-[#4E7E56]/10' : 'border-[color:var(--border-soft)]'}`}
          >
            <FileUp size={22} aria-hidden />
            <span className="font-semibold">Glisse ton fichier ici ou clique pour le choisir</span>
            <span style={MUTED}>export.zip, exporter.zip ou export.xml</span>
            <input type="file" accept=".zip,.xml" className="sr-only" onChange={(e) => { void start(e.target.files?.[0]); e.target.value = '' }} />
          </label>
        </>
      )}

      {(stage.step === 'sending' || stage.step === 'reading') && (
        <div role="status">
          <div className="mb-1 flex flex-wrap justify-between gap-2 text-sm">
            <b>{stage.step === 'sending' ? 'Envoi du fichier' : PHASE[read?.phase ?? 'opening']}</b>
            <span className="tabular-nums" style={MUTED}>
              {stage.step === 'sending' ? `${mb(stage.sent)} / ${mb(stage.total)} Mo` : `${mb(read?.bytesRead ?? 0)} / ${mb(read?.totalBytes ?? 0)} Mo · ${fmt(read?.recordsMatched ?? 0, 0)} mesures analysées`}
            </span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
            <div className="h-full rounded-full bg-[#4E7E56] transition-all" style={{ width: `${Math.round(Math.min(1, pct) * 100)}%` }} />
          </div>
          <Btn className="mt-3" onClick={cancel}>Annuler</Btn>
        </div>
      )}

      {preview && job && (
        <div>
          <p className="mb-3 text-sm" style={MUTED}>
            Aperçu de « {job.fileName} » — rien n’est encore enregistré. {preview.summary.totalDays
              ? `${preview.summary.totalDays} jour(s) du ${fmtShort(preview.summary.firstDate!)} au ${fmtShort(preview.summary.lastDate!)}, ${fmt(preview.summary.totalRecordsMatched, 0)} mesures.`
              : 'Aucune donnée sur la période choisie : essaie une période plus longue.'}
          </p>
          <div className="mb-3 flex flex-wrap items-end gap-x-6 gap-y-3">
            <div className="min-w-[14rem]">
              <Field label="Source prioritaire pour les pas">
                <select className={inputCls} value={source} onChange={(e) => void recompute(e.target.value, overwrite)}>
                  <option value="">Automatique (la plus complète chaque jour)</option>
                  {preview.detectedSources.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </Field>
            </div>
            <div className="text-sm">Total des pas sur la période : <b className="font-editorial text-2xl tabular-nums">{fmt(preview.stepsTotal, 0)}</b></div>
          </div>
          <label className="mb-3 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={overwrite} onChange={(e) => void recompute(source, e.target.checked)} />
            Écraser mes saisies manuelles existantes
          </label>
          <PreviewTable preview={preview} />
          {preview.diff.totalChanges === 0 && preview.summary.totalDays > 0 && <p className="mt-2 text-sm font-semibold">Tout est déjà à jour.</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <Btn variant="primary" disabled={stage.step === 'saving' || !preview.summary.totalDays} onClick={() => void commit(job)}>
              {stage.step === 'saving' ? 'Enregistrement…' : 'Importer dans CoachOS'}
            </Btn>
            <Btn disabled={stage.step === 'saving'} onClick={cancel}>Annuler</Btn>
          </div>
        </div>
      )}
    </Card>
  )
}

function PreviewTable({ preview }: { preview: NonNullable<JobState['preview']> }) {
  const changes = new Map(preview.diff.changes.map((c) => [`${c.date}|${c.field}`, c]))
  const blocked = new Map(preview.diff.skippedManualFields.map((s) => [`${s.date}|${s.field}`, s]))
  const mark = (date: string, field: string) => {
    const kept = blocked.get(`${date}|${field}`)
    if (kept) return { icon: <Lock size={12} />, label: `Saisie manuelle protégée : ${fmt(kept.kept, 1)} conservé`, cls: 'text-[color:var(--tx-amber)]' }
    const c = changes.get(`${date}|${field}`)
    if (!c) return null
    if (c.manual) return { icon: <RefreshCw size={12} />, label: `Remplace ta saisie (${fmt(c.from, 1)})`, cls: 'text-[color:var(--tx-rose)]' }
    if (c.from === null) return { icon: <Plus size={12} />, label: 'Complète un vide', cls: 'text-[color:var(--tx-sage)]' }
    return { icon: <RefreshCw size={12} />, label: `Met à jour un import (${fmt(c.from, 1)})`, cls: 'text-[color:var(--tx-blue)]' }
  }
  return (
    <>
      <div className="max-w-full overflow-x-auto rounded-2xl border border-[color:var(--border-soft)]">
        <table className="w-full min-w-[44rem] text-right text-sm tabular-nums">
          <caption className="sr-only">14 derniers jours lus dans le fichier</caption>
          <thead>
            <tr className="text-xs" style={MUTED}>
              <th scope="col" className="px-3 py-2 text-left">Date</th>
              {COLUMNS.map((c) => <th key={c.key} scope="col" className="px-3 py-2">{c.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {Object.keys(preview.days).sort().reverse().map((date) => (
              <tr key={date} className="border-t border-[color:var(--border-soft)]">
                <th scope="row" className="px-3 py-1.5 text-left font-medium whitespace-nowrap">{fmtShort(date)}</th>
                {COLUMNS.map((c) => {
                  const value = preview.days[date][c.key]
                  const m = value === undefined ? null : mark(date, c.field)
                  return (
                    <td key={c.key} className="px-3 py-1.5 whitespace-nowrap">
                      {value === undefined ? <span style={MUTED}>—</span> : fmt(value, c.digits)}
                      {m && <span className={`ml-1 inline-block align-middle ${m.cls}`} title={m.label}>{m.icon}<span className="sr-only">{m.label}</span></span>}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs" style={MUTED}>
        <span className="flex items-center gap-1"><Plus size={12} />complète un vide</span>
        <span className="flex items-center gap-1"><RefreshCw size={12} />met à jour une valeur</span>
        <span className="flex items-center gap-1"><Lock size={12} />saisie manuelle protégée</span>
        <span>sans icône : déjà à jour</span>
      </p>
    </>
  )
}

// ---------- Carte B : dossier surveillé ----------
function Inbox({ settings, save }: { settings: AppleSettings; save: (patch: Parameters<typeof putSettings>[0], done?: string) => Promise<void> }) {
  const [path, setPath] = useState(settings.inboxPath)
  useEffect(() => setPath(settings.inboxPath), [settings.inboxPath])
  const windows = [7, 30, 90]
  const current = settings.inboxDaysWindow
  return (
    <Card title="Dossier surveillé">
      <div className="space-y-3">
        <Switch label="Activer la surveillance automatique" checked={settings.inboxEnabled} onChange={(v) => void save({ inboxEnabled: v })} />
        <Field label="Chemin du dossier">
          <input className={inputCls} value={path} onChange={(e) => setPath(e.target.value)} />
        </Field>
        <Btn variant="primary" disabled={path === settings.inboxPath} onClick={() => void save({ inboxPath: path }, 'Dossier enregistré.')}>Enregistrer</Btn>
        <Field label="Période importée">
          <select className={inputCls} value={current ?? 'all'} onChange={(e) => void save({ inboxDaysWindow: e.target.value === 'all' ? null : Number(e.target.value) })}>
            {current !== null && !windows.includes(current) && <option value={current}>{current} jours</option>}
            {windows.map((n) => <option key={n} value={n}>{n} jours</option>)}
            {current === null && <option value="all">Tout l’historique</option>}
          </select>
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={settings.archiveProcessed} onChange={(e) => void save({ archiveProcessed: e.target.checked })} />
          Archiver les fichiers traités dans /processed
        </label>
        {!settings.archiveProcessed && <p className="text-xs text-[color:var(--tx-amber)]">Sans archivage, le fichier est supprimé du dossier après import.</p>}
        <p className="text-xs" style={MUTED}>
          Depuis l’iPhone : exporte tes données de Santé, puis « Enregistrer dans Fichiers » et choisis ce dossier (iCloud Drive, OneDrive ou Google Drive synchronisé avec cet ordinateur). CoachOS l’importe dès que le fichier a fini d’arriver.
        </p>
      </div>
    </Card>
  )
}

// ---------- Carte C : raccourci iPhone ----------
const isTailscale = (ip: string) => /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip)

function Webhook({ settings, save }: { settings: AppleSettings; save: (patch: Parameters<typeof putSettings>[0], done?: string) => Promise<void> }) {
  const [show, setShow] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null)
  const urls = settings.localIps.map((ip) => ({ ip, url: `http://${ip}:${settings.port}/api/apple-health/ingest` }))

  const runTest = async () => {
    setTest(null)
    try {
      const r = await testWebhook(settings.webhookToken)
      setTest({ ok: true, text: `Jeton accepté et fusion vérifiée pour le ${fmtShort(r.date)}. Rien n’a été enregistré. Ce test part de cet ordinateur : il ne vérifie pas l’accès depuis l’iPhone.` })
    } catch (e) {
      setTest({ ok: false, text: (e as Error).message })
    }
  }

  return (
    <section className="card-obsidian space-y-3 p-4 sm:p-5" aria-label="Raccourci iPhone du matin">
      <h2 className="font-editorial flex items-center gap-2 text-[1.35rem] leading-tight"><Smartphone size={18} />Raccourci iPhone du matin</h2>
      <Switch label="Autoriser la réception sur le réseau local / Tailscale" checked={settings.allowLanWebhook} onChange={(v) => void save({ allowLanWebhook: v })} />
      {settings.restartRequired && <p className="rounded-xl bg-[#D48436]/20 p-2.5 text-sm font-semibold">Redémarre CoachOS (Lancer-CoachOS.bat) pour appliquer ce changement.</p>}

      <div>
        <div className="mb-1 text-xs font-semibold" style={MUTED}>Adresse à coller dans le raccourci</div>
        {urls.length === 0 && <p className="text-sm">Aucune adresse réseau détectée : connecte cet ordinateur au Wi-Fi.</p>}
        {urls.map(({ ip, url }) => (
          <div key={ip} className="mb-1.5 flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 rounded-xl bg-white/10 px-2.5 py-2 text-xs break-all">{url}</code>
            {isTailscale(ip) && <span className="text-xs" style={MUTED}>Tailscale</span>}
            <CopyButton getText={() => url} label="Copier" variant="soft" />
          </div>
        ))}
        {!settings.allowLanWebhook && <p className="text-xs" style={MUTED}>Réception désactivée : active l’option ci-dessus pour que l’iPhone puisse envoyer.</p>}
      </div>

      <div>
        <div className="mb-1 text-xs font-semibold" style={MUTED}>Jeton secret (en-tête X-Coach-Token)</div>
        <div className="flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 rounded-xl bg-white/10 px-2.5 py-2 text-xs break-all">{show ? settings.webhookToken : '•'.repeat(24)}</code>
          <DarkBtn onClick={() => setShow((v) => !v)} label={show ? 'Masquer le jeton' : 'Afficher le jeton'}>{show ? <EyeOff size={16} /> : <Eye size={16} />}</DarkBtn>
          <CopyButton getText={() => settings.webhookToken} label="Copier" variant="soft" />
          <DarkBtn onClick={() => setConfirm(true)}>Régénérer</DarkBtn>
        </div>
        {confirm && (
          <div className="mt-2 rounded-xl bg-white/10 p-2.5 text-sm">
            L’ancien jeton cessera de fonctionner : il faudra le remplacer dans ton raccourci.
            <div className="mt-2 flex gap-2">
              <DarkBtn onClick={() => { setConfirm(false); void save({ regenerateToken: true }, 'Nouveau jeton créé.') }}>Oui, régénérer</DarkBtn>
              <DarkBtn onClick={() => setConfirm(false)}>Garder l’actuel</DarkBtn>
            </div>
          </div>
        )}
      </div>

      <details className="text-xs">
        <summary className="cursor-pointer font-semibold">Comment régler le raccourci</summary>
        <p className="mt-2 leading-relaxed" style={MUTED}>
          Dans Raccourcis : « Obtenir le contenu de l’URL », méthode POST, en-tête X-Coach-Token, corps JSON avec les champs utiles : steps (pas), sleepHours (sommeil), restingHr (pouls repos), hrvMs (HRV), weightKg (poids), bodyFatPct (masse grasse). Planifie-le chaque matin dans « Automatisation ».
          Nutrition (Yazio, Cronometer) : dietaryKcal, proteinG, carbsG, fatG, fiberG — envoie la somme du jour pour chacun, plutôt le soir ; pour un envoi le lendemain, ajoute date (AAAA-MM-JJ) de la veille.
        </p>
      </details>

      <DarkBtn onClick={() => void runTest()}>Tester le webhook (simule un envoi)</DarkBtn>
      {test && <p role="status" className={`rounded-xl p-2.5 text-sm ${test.ok ? 'bg-[#74A87F]/20' : 'bg-[#C95B6E]/25'}`}>{test.text}</p>}
    </section>
  )
}

// ---------- Panneau complet ----------
export default function AppleHealthPanel({ onBusy }: { onBusy?: (busy: boolean) => void }) {
  const { db, refresh } = useDb()
  const [settings, setSettings] = useState<AppleSettings | null>(null)
  const [note, setNote] = useState<{ tone: 'red' | 'green'; text: string } | null>(null)
  const [csv, setCsv] = useState(false)

  useEffect(() => {
    getSettings().then(setSettings).catch((e: Error) => setNote({ tone: 'red', text: e.message }))
    // Le dossier surveillé et le raccourci écrivent sans prévenir : on relit tant que le panneau est ouvert.
    void refresh()
    const id = window.setInterval(() => void refresh(), 10000)
    return () => window.clearInterval(id)
  }, [refresh])

  const save = async (patch: Parameters<typeof putSettings>[0], done = 'Réglage enregistré.') => {
    try {
      setSettings(await putSettings(patch))
      setNote({ tone: 'green', text: done })
    } catch (e) {
      setNote({ tone: 'red', text: (e as Error).message })
    }
  }

  const journal = (db.appleHealthImports ?? []).slice(0, 10)

  return (
    <div className="space-y-4">
      <div className="card-forest flex flex-wrap items-center justify-between gap-2 p-4">
        <p className="text-sm font-semibold tabular-nums">{lastSyncText(db)}</p>
        <button type="button" onClick={() => setCsv((v) => !v)} aria-expanded={csv} className="text-sm underline underline-offset-4">Autre montre ? Import CSV de secours</button>
      </div>
      {csv && <Card title="Import CSV de secours"><DailyImporter /></Card>}
      <FileImport onBusy={onBusy} />
      {note && <Alert tone={note.tone}>{note.text}</Alert>}
      {settings && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Inbox settings={settings} save={save} />
          <Webhook settings={settings} save={save} />
        </div>
      )}
      <Card title="10 dernières synchronisations">
        {journal.length === 0 ? <p className="text-sm" style={MUTED}>Aucune synchronisation pour l’instant.</p> : (
          <ul className="divide-y divide-[color:var(--border-soft)] text-sm">
            {journal.map((e) => (
              <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2">
                <b className="tabular-nums">{syncMoment(e.at)}</b>
                <span>{CHANNEL[e.via]}</span>
                {e.error ? <span className="text-[color:var(--tx-rose)]">{e.error}</span> : <span className="tabular-nums">{e.insertedDays} ajouté(s) · {e.updatedDays} mis à jour</span>}
                <span className="min-w-0 text-xs break-all" style={MUTED}>{e.sources?.join(', ') || e.sourceName || e.fileName}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
