import { useEffect, useRef, useState } from 'react'
import { BookOpen, Download, FileUp, HardDrive, Settings2, Trash2 } from 'lucide-react'
import type { Db, Phase } from '../types'
import { useDb } from '../lib/store'
import { cleanOrphans, deleteVideoOriginal, fetchKnowledge, fetchOrphans, loadDb, normalizeDb, saveDb, type KnowledgeDoc, type OrphanReport } from '../lib/api'
import { fmtFull, todayStr } from '../lib/dates'
import AppleHealthPanel from '../components/AppleHealthPanel'
import RemindersPanel from '../components/RemindersPanel'
import { BriefingCard, PlannerImportCard } from '../components/SystemPanels'
import { Alert, Btn, Card, Confirm, Empty, Field, NumField, PageTitle, inputCls } from '../components/ui'
import { Markdown } from '../components/Markdown'
import { CsvImport } from '../components/CsvImport'
import { zonesOf } from '../lib/recovery'

/** Taille lisible : Ko sous 1 Mo, sinon Mo. */
const size = (b: number) => (b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} Ko` : `${(b / 1048576).toFixed(1).replace('.', ',')} Mo`)

export default function ScienceTab() {
  const { db, update } = useDb()
  const s = db.settings
  const t = s.targets
  const [docs, setDocs] = useState<KnowledgeDoc[]>([])
  const [docId, setDocId] = useState('')
  const [loadErr, setLoadErr] = useState('')
  const [importing, setImporting] = useState<Db | null>(null)
  const [msg, setMsg] = useState<{ tone: 'green' | 'red'; text: string } | null>(null)
  const [delVideo, setDelVideo] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [orph, setOrph] = useState<OrphanReport | null>(null)
  const [orphBusy, setOrphBusy] = useState(false)

  useEffect(() => {
    fetchKnowledge()
      .then((d) => {
        setDocs(d)
        setDocId(d[0]?.id ?? '')
      })
      .catch((e: Error) => setLoadErr(e.message))
  }, [])

  const scanOrphans = () => fetchOrphans().then(setOrph).catch((e: Error) => setMsg({ tone: 'red', text: e.message }))
  useEffect(() => {
    void scanOrphans()
  }, [])
  const doClean = async () => {
    setOrphBusy(true)
    try {
      const r = await cleanOrphans()
      setMsg({ tone: 'green', text: `${r.deleted} fichier(s) orphelin(s) supprimé(s) (${size(r.freed)} libérés).` })
      await scanOrphans()
    } catch (e) {
      setMsg({ tone: 'red', text: (e as Error).message })
    } finally {
      setOrphBusy(false)
    }
  }

  const doc = docs.find((d) => d.id === docId)
  const setSettings = (patch: Partial<typeof s>) => update((d) => ({ ...d, settings: { ...d.settings, ...patch } }))
  const setTargets = (patch: Partial<typeof t>) => update((d) => ({ ...d, settings: { ...d.settings, targets: { ...d.settings.targets, ...patch } } }))

  const exportJson = async () => {
    try {
      const fresh = await loadDb() // exporte exactement ce qui est sur le disque
      const blob = new Blob([JSON.stringify(fresh, null, 2)], { type: 'application/json' })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `coach-db-${todayStr()}.json`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(a.href), 4000)
      setMsg({ tone: 'green', text: 'Export téléchargé.' })
    } catch (e) {
      setMsg({ tone: 'red', text: (e as Error).message })
    }
  }

  const pickImport = async (f: File | undefined) => {
    if (!f) return
    try {
      const parsed = JSON.parse(await f.text()) as Db
      if (!parsed || typeof parsed !== 'object' || !parsed.settings || !parsed.program) throw new Error('Ce fichier n’est pas une sauvegarde CoachOS valide.')
      setImporting(normalizeDb(parsed))
    } catch (e) {
      setMsg({ tone: 'red', text: e instanceof SyntaxError ? 'Fichier illisible (JSON invalide).' : (e as Error).message })
    }
    if (fileRef.current) fileRef.current.value = ''
  }

  const confirmImport = async () => {
    if (!importing) return
    try {
      await saveDb(importing, { force: true })
      window.location.reload()
    } catch (e) {
      setMsg({ tone: 'red', text: (e as Error).message })
      setImporting(null)
    }
  }

  const withOriginal = db.videos.filter((v) => v.originalUrl)
  const removeOriginal = async (id: string) => {
    const v = db.videos.find((x) => x.id === id)
    setDelVideo(null)
    if (!v?.originalUrl) return
    try {
      await deleteVideoOriginal(v.originalUrl)
      update((d) => ({ ...d, videos: d.videos.map((x) => (x.id === id ? { ...x, originalUrl: null } : x)) }))
      setMsg({ tone: 'green', text: 'Vidéo originale supprimée, la planche est conservée.' })
    } catch (e) {
      setMsg({ tone: 'red', text: (e as Error).message })
    }
  }

  return (
    <div className="space-y-4">
      <PageTitle title="Science & Paramètres" subtitle="Les règles qui guident ton programme, et tes réglages." />

      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}

      <BriefingCard />
      <RemindersPanel />
      <PlannerImportCard />

      <Card title="Réglages" icon={<Settings2 size={16} className="text-emerald-600" />}>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Prénom"><input className={inputCls} value={s.firstName} onChange={(e) => setSettings({ firstName: e.target.value })} /></Field>
          <Field label="Phase active">
            <select className={inputCls} value={s.phase} onChange={(e) => setSettings({ phase: e.target.value as Phase })}>
              <option>Lean Bulk</option><option>Sèche</option><option>Recomp</option>
            </select>
          </Field>
          <Field label="Poids cible (kg)"><NumField value={t.weight} onCommit={(v) => v && setTargets({ weight: v })} /></Field>
        </div>
        <h3 className="mb-2 mt-4 text-sm font-semibold">Cibles quotidiennes</h3>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Calories (kcal)"><NumField value={t.kcal} onCommit={(v) => v && setTargets({ kcal: Math.round(v) })} /></Field>
          <Field label="Protéines (g)"><NumField value={t.protein} onCommit={(v) => v && setTargets({ protein: Math.round(v) })} /></Field>
          <Field label="Glucides (g)"><NumField value={t.carbs} onCommit={(v) => v && setTargets({ carbs: Math.round(v) })} /></Field>
          <Field label="Lipides (g)"><NumField value={t.fat} onCommit={(v) => v && setTargets({ fat: Math.round(v) })} /></Field>
          <Field label="Pas · semaines 1 à 4"><NumField value={t.stepsPhaseA} onCommit={(v) => v && setTargets({ stepsPhaseA: Math.round(v) })} /></Field>
          <Field label="Pas · à partir de la semaine 5"><NumField value={t.steps} onCommit={(v) => v && setTargets({ steps: Math.round(v) })} /></Field>
          <Field label="Sommeil (h)"><NumField value={t.sleep} onCommit={(v) => v && setTargets({ sleep: v })} /></Field>
          <Field label="Eau (L)"><NumField value={t.water} onCommit={(v) => v && setTargets({ water: v })} /></Field>
        </div>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Ajuste les calories seulement avec la moyenne de 7 jours : +150 kcal si le poids stagne 2 semaines, −150 kcal si la prise dépasse 0,7 % par semaine.</p>
      </Card>

      <section aria-label="Pont Apple Santé et automatisation" className="space-y-3">
        <h2 className="font-editorial text-3xl leading-none">Pont Apple Santé &amp; Automatisation</h2>
        <AppleHealthPanel />
      </section>

      <Card title="Équilibre 4 semaines : zones cibles (par semaine)">
        <div className="grid gap-3 sm:grid-cols-2">
          {([['hyper', 'Séries effectives (hypertrophie)'], ['focus', 'Séries sur le muscle prioritaire'], ['endurance', 'Cardio Zone 2 / endurance (min)'], ['intense', 'Intensité haute (min)']] as const).map(([k, label]) => {
            const z = zonesOf(db)
            const set = (side: 'min' | 'max', v: number | undefined) => {
              if (v === undefined || v < 0) return
              const next = { ...z[k], [side]: Math.round(v) }
              if (next.min > next.max) next[side === 'min' ? 'max' : 'min'] = next[side]
              setSettings({ zones: { ...z, [k]: next } })
            }
            return (
              <div key={k} className="rounded-2xl border border-[color:var(--border-soft)] p-3">
                <div className="mb-2 text-sm font-semibold">{label}</div>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Minimum"><NumField value={z[k].min} onCommit={(v) => set('min', v)} /></Field>
                  <Field label="Maximum"><NumField value={z[k].max} onCommit={(v) => set('max', v)} /></Field>
                </div>
              </div>
            )
          })}
        </div>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Séries : d’après ton programme. Cardio : repères de départ à ajuster.</p>
      </Card>

      <Card title="Science : les règles verrouillées" icon={<BookOpen size={16} className="text-sky-500" />}>
        {loadErr && <Alert tone="red">{loadErr}</Alert>}
        {docs.length === 0 && !loadErr && <Empty>Chargement…</Empty>}
        {docs.length > 0 && (
          <>
            <div className="mb-3 flex flex-wrap gap-1.5">
              {docs.map((d) => (
                <button key={d.id} onClick={() => setDocId(d.id)} className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${d.id === docId ? 'bg-[#1C3426] text-[#F4F1EA] dark:bg-[#74A87F] dark:text-[#10170F]' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'}`}>
                  {d.id === 'athlete-profile' ? 'Mon profil' : d.title.replace(/\(.*\)/, '').slice(0, 34)}
                </button>
              ))}
            </div>
            {doc && <div className="rounded-2xl bg-slate-50 p-4 dark:bg-slate-800/40"><Markdown source={doc.content} /></div>}
          </>
        )}
      </Card>

      <Card title="Données & sauvegarde" icon={<HardDrive size={16} className="text-amber-500" />}>
        <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">Tout est enregistré dans <code>data/coach-db.json</code> et <code>data/uploads/</code> sur cet ordinateur.</p>
        <div className="flex flex-wrap gap-2">
          <Btn variant="primary" onClick={exportJson}><Download size={16} /> Exporter coach-db.json</Btn>
          <Btn onClick={() => fileRef.current?.click()}><FileUp size={16} /> Importer un JSON…</Btn>
          <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={(e) => pickImport(e.target.files?.[0])} />
        </div>

        <h3 className="mb-2 mt-5 text-sm font-semibold">Fichiers orphelins</h3>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800/60">
          <span>
            {orph === null ? 'Analyse en cours…' : orph.count === 0 ? 'Aucun fichier orphelin : tous les médias sont utilisés.' : `${orph.count} fichier(s) que plus aucune donnée n’utilise (${size(orph.bytes)}).`}
            {orph && orph.recent > 0 && <span className="block text-xs text-slate-600 dark:text-slate-400">{orph.recent} fichier(s) très récent(s) épargné(s) par sécurité.</span>}
          </span>
          <span className="flex gap-2">
            <Btn onClick={scanOrphans}>Analyser</Btn>
            <Btn variant="danger" disabled={!orph || orph.count === 0 || orphBusy} onClick={doClean}><Trash2 size={14} /> Nettoyer</Btn>
          </span>
        </div>

        <h3 className="mb-2 mt-5 text-sm font-semibold">Vidéos originales conservées</h3>
        <label className="mb-2 flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
          <input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={s.deleteOriginalAfterExtraction} onChange={(e) => setSettings({ deleteOriginalAfterExtraction: e.target.checked })} />
          Supprimer automatiquement la vidéo originale après extraction (par défaut)
        </label>
        {withOriginal.length === 0 ? <p className="text-sm text-slate-500 dark:text-slate-400">Aucune vidéo originale sur le disque.</p> : (
          <ul className="space-y-1.5">
            {withOriginal.map((v) => (
              <li key={v.id} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800/60">
                <span className="truncate">{v.exerciseName} · {fmtFull(v.date)}{v.load ? ` · ${v.load}` : ''}</span>
                <Btn variant="danger" className="!px-3 !py-1.5" onClick={() => setDelVideo(v.id)}><Trash2 size={14} /> Supprimer l’original</Btn>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <CsvImport />

      <Confirm
        open={!!importing}
        title="Remplacer toutes tes données ?"
        message={<>
          <p>Cet import <b>remplace</b> tes données actuelles (séances, repas, poids, photos référencées…) par celles du fichier.</p>
          <p className="mt-2">Une copie de sécurité de la base est faite à chaque démarrage du serveur, mais exporte d’abord ton JSON actuel si tu hésites.</p>
        </>}
        confirmLabel="Importer et remplacer"
        danger
        onConfirm={confirmImport}
        onCancel={() => setImporting(null)}
      />
      <Confirm
        open={!!delVideo}
        title="Supprimer la vidéo originale ?"
        message="Le fichier vidéo est effacé du disque pour gagner de la place. La planche contact et les 8 images restent disponibles."
        confirmLabel="Supprimer l’original"
        danger
        onConfirm={() => delVideo && removeOriginal(delVideo)}
        onCancel={() => setDelVideo(null)}
      />
    </div>
  )
}
