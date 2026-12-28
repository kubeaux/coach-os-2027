import { useMemo, useRef, useState } from 'react'
import { CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react'
import { useDb } from '../lib/store'
import {
  DAILY_FIELDS, SESSION_FIELDS, TEMPLATE_DAILY, TEMPLATE_SESSIONS, applyDaily, applySessions, autoMapDaily, autoMapSessions, looksLikeLbs,
  parseCsv, previewDaily, previewSessions, type DailyField, type ParsedCsv, type PreviewRow, type RowStatus, type SessionField,
} from '../lib/csv'
import { fmtFull } from '../lib/dates'
import { Alert, Badge, Btn, Card, Field, inputCls, type Tone } from './ui'

type Kind = 'sessions' | 'daily'

const STATUS: Record<RowStatus, { label: string; tone: Tone }> = {
  new: { label: 'Nouvelle', tone: 'green' },
  dup: { label: 'Doublon', tone: 'slate' },
  conflict: { label: 'Conflit', tone: 'amber' },
  error: { label: 'Ignorée', tone: 'red' },
}

function downloadText(name: string, text: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
}

function Importer({ kind }: { kind: Kind }) {
  const { db, update } = useDb()
  const fileRef = useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = useState('')
  const [parsed, setParsed] = useState<ParsedCsv | null>(null)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [filter, setFilter] = useState<'all' | RowStatus>('all')
  const [sMap, setSMap] = useState<Record<SessionField, number>>({ date: -1, workout: -1, exercise: -1, weight: -1, reps: -1, rir: -1, rpe: -1, setType: -1 })
  const [dMap, setDMap] = useState<Record<DailyField, number>>({ date: -1, weight: -1, steps: -1, sleep: -1, water: -1, restingHr: -1, hrv: -1, stress: -1, bodyFat: -1 })
  const [lbs, setLbs] = useState(false)
  const [defaultRir, setDefaultRir] = useState(2)
  const [skipWarmups, setSkipWarmups] = useState(true)
  const [overwrite, setOverwrite] = useState(false)

  const fields = kind === 'sessions' ? SESSION_FIELDS : DAILY_FIELDS
  const mapOf = (k: string) => (kind === 'sessions' ? sMap[k as SessionField] : dMap[k as DailyField])
  const setMapOf = (k: string, v: number) =>
    kind === 'sessions' ? setSMap((m) => ({ ...m, [k]: v })) : setDMap((m) => ({ ...m, [k]: v }))
  const missing = fields.filter((f) => f.required && mapOf(f.key) < 0).map((f) => f.label)
  const dailyNoValue = kind === 'daily' && DAILY_FIELDS.every((f) => f.key === 'date' || dMap[f.key] < 0)

  const pick = async (f: File | undefined) => {
    if (!f) return
    setError('')
    setDone('')
    try {
      const p = parseCsv(await f.text())
      if (!p.headers.length || !p.rows.length) throw new Error('Ce fichier est vide ou ne contient pas de lignes de données.')
      setParsed(p)
      setFileName(f.name)
      if (kind === 'sessions') setSMap(autoMapSessions(p.headers))
      else setDMap(autoMapDaily(p.headers))
      setLbs(looksLikeLbs(p.headers))
      setFilter('all')
    } catch (e) {
      setParsed(null)
      setError((e as Error).message)
    }
    if (fileRef.current) fileRef.current.value = ''
  }

  const preview = useMemo(() => {
    if (!parsed || missing.length || dailyNoValue) return null
    return kind === 'sessions'
      ? previewSessions(db, parsed, sMap, { lbs, defaultRir, skipWarmups })
      : previewDaily(db, parsed, dMap, { lbs, overwrite })
  }, [parsed, db, kind, sMap, dMap, lbs, defaultRir, skipWarmups, overwrite, missing.length, dailyNoValue])

  const reset = () => {
    setParsed(null)
    setFileName('')
    setError('')
  }

  const validate = () => {
    if (!preview || preview.counts.new === 0) return
    if (kind === 'sessions') {
      const p = preview as ReturnType<typeof previewSessions>
      update((d) => applySessions(d, p))
      setDone(`${p.counts.new} série(s) importée(s) dans ${p.logs.length} séance(s). ${p.counts.dup} doublon(s) ignoré(s).`)
    } else {
      const p = preview as ReturnType<typeof previewDaily>
      update((d) => applyDaily(d, p))
      setDone(`${p.counts.new} journée(s) complétée(s). ${p.counts.dup} doublon(s) et ${p.counts.conflict} conflit(s) laissés tels quels.`)
    }
    reset()
  }

  const rows: PreviewRow[] = preview ? preview.items.filter((i) => filter === 'all' || i.status === filter) : []
  const shown = rows.slice(0, 150)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Btn variant="primary" onClick={() => fileRef.current?.click()}><Upload size={16} /> Choisir un fichier CSV…</Btn>
        <input ref={fileRef} type="file" accept=".csv,.tsv,.txt,text/csv" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
        <Btn variant="ghost" onClick={() => downloadText(kind === 'sessions' ? 'modele-seances.csv' : 'modele-quotidien.csv', kind === 'sessions' ? TEMPLATE_SESSIONS : TEMPLATE_DAILY)}>
          <Download size={16} /> Télécharger un modèle
        </Btn>
      </div>
      <p className="text-xs text-slate-600 dark:text-slate-400">
        {kind === 'sessions'
          ? 'Colonnes reconnues : date, exercice, charge, reps, rir — ou les exports Strong (Weight, RPE…) et Hevy (weight_kg, rpe…). Les dates JJ/MM/AAAA et AAAA-MM-JJ sont acceptées.'
          : 'Colonnes reconnues : date, sommeil_h, pas, pouls_repos, hrv_ms, stress, poids_kg, masse_grasse_pct (et eau). Une valeur déjà enregistrée n’est jamais écrasée sans ton accord.'}
      </p>

      {error && <Alert tone="red">{error}</Alert>}
      {done && <Alert tone="green"><div className="flex items-start gap-2"><CheckCircle2 size={16} className="mt-0.5 shrink-0" /><span>{done}</span></div></Alert>}

      {parsed && (
        <>
          <div className="text-sm text-slate-700 dark:text-slate-300">
            <b>{fileName}</b> · {parsed.rows.length} ligne(s) · séparateur « {parsed.delimiter === '\t' ? 'tabulation' : parsed.delimiter} »
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {fields.map((f) => (
              <Field key={f.key} label={`${f.label}${f.required ? ' *' : ''}`}>
                <select className={inputCls} value={mapOf(f.key)} onChange={(e) => setMapOf(f.key, Number(e.target.value))}>
                  <option value={-1}>— aucune —</option>
                  {parsed.headers.map((h, i) => <option key={i} value={i}>{h || `Colonne ${i + 1}`}</option>)}
                </select>
              </Field>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            <label className="flex items-center gap-2">
              Unité du poids
              <select className={`${inputCls} !w-auto`} value={lbs ? 'lb' : 'kg'} onChange={(e) => setLbs(e.target.value === 'lb')}>
                <option value="kg">kg</option><option value="lb">livres (lb → kg)</option>
              </select>
            </label>
            {kind === 'sessions' ? (
              <>
                <label className="flex items-center gap-2">
                  RIR si absent
                  <select className={`${inputCls} !w-auto`} value={defaultRir} onChange={(e) => setDefaultRir(Number(e.target.value))}>
                    {[0, 1, 2, 3, 4].map((n) => <option key={n} value={n}>{n === 4 ? '4+' : n}</option>)}
                  </select>
                </label>
                <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={skipWarmups} onChange={(e) => setSkipWarmups(e.target.checked)} /> Ignorer les séries d’échauffement</label>
              </>
            ) : (
              <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} /> Écraser les valeurs différentes déjà saisies</label>
            )}
          </div>

          {missing.length > 0 && <Alert tone="amber">Associe d’abord la ou les colonnes obligatoires : {missing.join(', ')}.</Alert>}
          {dailyNoValue && <Alert tone="amber">Associe au moins une colonne de mesure en plus de la date.</Alert>}

          {preview && 'stressScaled' in preview && preview.stressScaled && <Alert tone="blue">Le stress de ce fichier est noté sur 100 : il sera converti sur 5 (0 → 1, 50 → 3, 100 → 5).</Alert>}

          {preview && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                {(['new', 'dup', 'conflict', 'error'] as RowStatus[]).map((s) => (
                  <button key={s} onClick={() => setFilter(filter === s ? 'all' : s)} className={`rounded-full ring-2 transition ${filter === s ? 'ring-emerald-500' : 'ring-transparent'}`}>
                    <Badge tone={STATUS[s].tone} className="!px-3 !py-1 !text-sm">
                      <b className="tabular-nums">{preview.counts[s]}</b> {s === 'new' ? 'à importer' : s === 'dup' ? 'doublon(s)' : s === 'conflict' ? 'conflit(s)' : 'ignorée(s)'}
                    </Badge>
                  </button>
                ))}
                {filter !== 'all' && <Btn variant="ghost" className="!py-1" onClick={() => setFilter('all')}>Tout afficher</Btn>}
              </div>

              <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-700">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    <tr><th className="px-3 py-2">Ligne</th><th className="px-3 py-2">Date</th><th className="px-3 py-2">{kind === 'sessions' ? 'Exercice' : 'Jour'}</th><th className="px-3 py-2">Valeurs</th><th className="px-3 py-2">Statut</th></tr>
                  </thead>
                  <tbody className="[&_td]:px-3 [&_td]:py-1.5 [&_tr]:border-t [&_tr]:border-slate-100 dark:[&_tr]:border-slate-800">
                    {shown.map((r) => (
                      <tr key={r.line} className={r.status === 'new' ? '' : 'opacity-80'}>
                        <td className="tabular-nums text-slate-600 dark:text-slate-400">{r.line}</td>
                        <td className="whitespace-nowrap tabular-nums">{/^\d{4}-/.test(r.date) ? fmtFull(r.date) : r.date}</td>
                        <td>{kind === 'sessions' ? r.label : ''}</td>
                        <td className="tabular-nums">{r.detail || <span className="text-slate-500">—</span>}{r.note && <div className="text-xs text-slate-600 dark:text-slate-400">{r.note}</div>}</td>
                        <td><Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge></td>
                      </tr>
                    ))}
                    {shown.length === 0 && <tr><td colSpan={5} className="text-center text-slate-500">Aucune ligne dans ce filtre.</td></tr>}
                  </tbody>
                </table>
              </div>
              {rows.length > shown.length && <p className="text-xs text-slate-600 dark:text-slate-400">Aperçu limité aux {shown.length} premières lignes sur {rows.length} (le comptage ci-dessus porte sur tout le fichier).</p>}

              <div className="flex flex-wrap items-center gap-2">
                <Btn variant="primary" disabled={preview.counts.new === 0} onClick={validate}>
                  <CheckCircle2 size={16} /> Valider l’import ({preview.counts.new} {kind === 'sessions' ? 'série(s)' : 'journée(s)'})
                </Btn>
                <Btn onClick={reset}>Annuler</Btn>
                <span className="text-xs text-slate-600 dark:text-slate-400">Rien n’est enregistré avant ta validation ; les doublons et lignes ignorées ne sont jamais ajoutés.</span>
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}

/** Import des données de montre (biométrie jour par jour). */
export const DailyImporter = () => <Importer kind="daily" />

export function CsvImport() {
  const [kind, setKind] = useState<Kind>('sessions')
  return (
    <Card title="Importer CSV" icon={<FileSpreadsheet size={16} className="text-emerald-600" />}>
      <div className="mb-4 inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800" role="tablist">
        {([['sessions', 'Séances (Strong, Hevy, CSV maison)'], ['daily', 'Données montre & quotidien']] as [Kind, string][]).map(([k, l]) => (
          <button
            key={k}
            role="tab"
            aria-selected={kind === k}
            onClick={() => setKind(k)}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${kind === k ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white' : 'text-slate-600 dark:text-slate-300'}`}
          >
            {l}
          </button>
        ))}
      </div>
      <Importer key={kind} kind={kind} />
    </Card>
  )
}
