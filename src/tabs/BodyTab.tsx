import { useRef, useState } from 'react'
import { Camera, ImagePlus, Loader2, Ruler, Trash2 } from 'lucide-react'
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { Measure, PhotoSet } from '../types'
import { useDb } from '../lib/store'
import { deleteFile, uploadImage } from '../lib/api'
import { addDays, diffDays, fmtFull, fmtShort, todayStr } from '../lib/dates'
import { fmt, uid } from '../lib/calc'
import { Alert, Badge, Btn, Card, Empty, Field, NumField, PageTitle, inputCls } from '../components/ui'

const REQUIRED = [
  { id: 'face', label: 'Face' },
  { id: 'dos', label: 'Dos' },
  { id: 'profilG', label: 'Profil G' },
  { id: 'profilD', label: 'Profil D' },
]
const OPTIONAL = [
  { id: 'doubleBiceps', label: 'Double biceps (face)' },
  { id: 'dosOuvert', label: 'Dos ouvert (largeur)' },
  { id: 'pecsProfil', label: 'Pecs de profil' },
]
const ANGLES = [...REQUIRED, ...OPTIONAL]
const angleLabel = (id: string) => ANGLES.find((a) => a.id === id)?.label ?? id

const FIELDS: { key: keyof Omit<Measure, 'date'>; label: string; color: string }[] = [
  { key: 'waist', label: 'Taille (nombril)', color: '#f43f5e' },
  { key: 'chest', label: 'Poitrine', color: '#0ea5e9' },
  { key: 'shoulders', label: 'Épaules', color: '#8b5cf6' },
  { key: 'armL', label: 'Bras G', color: '#10b981' },
  { key: 'armR', label: 'Bras D', color: '#84cc16' },
  { key: 'thighL', label: 'Cuisse G', color: '#f59e0b' },
  { key: 'thighR', label: 'Cuisse D', color: '#fb923c' },
  { key: 'neck', label: 'Cou', color: '#64748b' },
  { key: 'forearm', label: 'Avant-bras', color: '#14b8a6' },
  { key: 'calf', label: 'Mollet', color: '#d946ef' },
]

function Slot({ id, label, url, busy, onFile, onRemove }: { id: string; label: string; url?: string; busy: boolean; onFile: (f: File) => void; onRemove: () => void }) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <div className="space-y-1.5">
      <div className="text-xs font-medium text-slate-600 dark:text-slate-400">{label}</div>
      <div className="relative aspect-[3/4] overflow-hidden rounded-2xl border border-dashed border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-800/50">
        {url ? (
          <>
            <img src={url} alt={label} className="h-full w-full object-cover" />
            <button onClick={onRemove} className="absolute right-1.5 top-1.5 rounded-lg bg-slate-900/70 p-1.5 text-white hover:bg-rose-600" aria-label={`Supprimer ${label}`}><Trash2 size={14} /></button>
          </>
        ) : (
          <button onClick={() => ref.current?.click()} disabled={busy} className="flex h-full w-full flex-col items-center justify-center gap-1 text-slate-500 dark:text-slate-400 hover:text-emerald-600">
            {busy ? <Loader2 className="animate-spin" size={22} /> : <ImagePlus size={22} />}
            <span className="text-xs">Ajouter</span>
          </button>
        )}
        <input ref={ref} data-angle={id} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = '' }} />
      </div>
      {url && <Btn variant="ghost" className="w-full !py-1 text-xs" onClick={() => ref.current?.click()}>Remplacer</Btn>}
    </div>
  )
}

function Comparator({ sets }: { sets: PhotoSet[] }) {
  const sorted = [...sets].sort((a, b) => a.date.localeCompare(b.date))
  const [aId, setAId] = useState(sorted[0]?.id ?? '')
  const [bId, setBId] = useState(sorted[sorted.length - 1]?.id ?? '')
  const [angle, setAngle] = useState('face')
  const [mode, setMode] = useState<'slider' | 'side' | 'fade'>('slider')
  const [pos, setPos] = useState(50)
  const box = useRef<HTMLDivElement>(null)
  const A = sorted.find((s) => s.id === aId)
  const B = sorted.find((s) => s.id === bId)
  const ua = A?.shots[angle]
  const ub = B?.shots[angle]

  const move = (clientX: number) => {
    const r = box.current?.getBoundingClientRect()
    if (!r) return
    setPos(Math.min(100, Math.max(0, ((clientX - r.left) / r.width) * 100)))
  }

  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Avant">
          <select className={inputCls} value={aId} onChange={(e) => setAId(e.target.value)}>{sorted.map((s) => <option key={s.id} value={s.id}>{fmtFull(s.date)}</option>)}</select>
        </Field>
        <Field label="Après">
          <select className={inputCls} value={bId} onChange={(e) => setBId(e.target.value)}>{sorted.map((s) => <option key={s.id} value={s.id}>{fmtFull(s.date)}</option>)}</select>
        </Field>
        <Field label="Angle">
          <select className={inputCls} value={angle} onChange={(e) => setAngle(e.target.value)}>{ANGLES.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select>
        </Field>
        <Field label="Affichage">
          <select className={inputCls} value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
            <option value="slider">Curseur Avant / Après</option>
            <option value="side">Côte à côte</option>
            <option value="fade">Superposition (fondu)</option>
          </select>
        </Field>
      </div>

      <div className="mt-3">
        {!ua || !ub ? (
          <Empty>Il manque la photo « {angleLabel(angle)} » pour {!ua ? `le ${A ? fmtFull(A.date) : 'jour choisi'}` : `le ${B ? fmtFull(B.date) : 'jour choisi'}`}.</Empty>
        ) : mode === 'side' ? (
          <div className="grid grid-cols-2 gap-2">
            {[{ u: ua, s: A! }, { u: ub, s: B! }].map(({ u, s }) => (
              <div key={s.id}>
                <img src={u} alt={`${angleLabel(angle)} ${fmtFull(s.date)}`} className="aspect-[3/4] w-full rounded-2xl object-cover" />
                <div className="mt-1 text-center text-xs text-slate-600 dark:text-slate-400">{fmtFull(s.date)}</div>
              </div>
            ))}
          </div>
        ) : mode === 'fade' ? (
          <div className="mx-auto max-w-sm">
            <div className="relative aspect-[3/4] overflow-hidden rounded-2xl bg-black">
              <img src={ua} alt="Avant" className="absolute inset-0 h-full w-full object-cover" />
              <img src={ub} alt="Après" className="absolute inset-0 h-full w-full object-cover" style={{ opacity: pos / 100 }} />
            </div>
            <input type="range" min={0} max={100} value={pos} onChange={(e) => setPos(Number(e.target.value))} className="mt-3 w-full accent-emerald-600" aria-label="Fondu" />
            <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400"><span>{fmtFull(A!.date)}</span><span>{fmtFull(B!.date)}</span></div>
          </div>
        ) : (
          <div className="mx-auto max-w-sm">
            <div
              ref={box}
              className="relative aspect-[3/4] cursor-ew-resize touch-none select-none overflow-hidden rounded-2xl bg-black"
              onPointerDown={(e) => { (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId); move(e.clientX) }}
              onPointerMove={(e) => { if (e.buttons) move(e.clientX) }}
            >
              <img src={ub} alt="Après" className="absolute inset-0 h-full w-full object-cover" draggable={false} />
              <img src={ua} alt="Avant" className="absolute inset-0 h-full w-full object-cover" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }} draggable={false} />
              <div className="absolute inset-y-0 w-0.5 bg-white shadow" style={{ left: `${pos}%` }}>
                <div className="absolute left-1/2 top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-xs font-bold text-slate-700 shadow-lg">↔</div>
              </div>
              <span className="absolute left-2 top-2 rounded-md bg-slate-900/70 px-2 py-0.5 text-xs text-white">Avant · {fmtShort(A!.date)}</span>
              <span className="absolute right-2 top-2 rounded-md bg-slate-900/70 px-2 py-0.5 text-xs text-white">Après · {fmtShort(B!.date)}</span>
            </div>
            <input type="range" min={0} max={100} value={pos} onChange={(e) => setPos(Number(e.target.value))} className="mt-3 w-full accent-emerald-600" aria-label="Curseur avant / après" />
          </div>
        )}
      </div>
    </div>
  )
}

export default function BodyTab() {
  const { db, update } = useDb()
  const today = todayStr()
  const sets = [...db.photoSets].sort((a, b) => b.date.localeCompare(a.date))
  const dates = sets.map((s) => s.date)
  // Rythme : dimanche avant le bloc, puis tous les 14 jours
  const first = addDays(db.settings.blockStart, -1)
  const cycle = Math.max(0, Math.ceil(diffDays(first, today) / 14))
  const nextDue = addDays(first, cycle * 14)
  const [date, setDate] = useState(today)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const cur = db.photoSets.find((s) => s.date === date)

  const upload = async (angle: string, file: File) => {
    setBusy(angle)
    setErr('')
    try {
      const url = await uploadImage('photo', file)
      const old = cur?.shots[angle]
      update((d) => {
        const exists = d.photoSets.find((s) => s.date === date)
        const photoSets = exists
          ? d.photoSets.map((s) => (s.date === date ? { ...s, shots: { ...s.shots, [angle]: url } } : s))
          : [...d.photoSets, { id: uid(), date, shots: { [angle]: url } }]
        return { ...d, photoSets }
      })
      if (old) void deleteFile(old)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  const remove = (angle: string) => {
    const url = cur?.shots[angle]
    update((d) => ({
      ...d,
      photoSets: d.photoSets
        .map((s) => {
          if (s.date !== date) return s
          const shots = { ...s.shots }
          delete shots[angle]
          return { ...s, shots }
        })
        .filter((s) => Object.keys(s.shots).length > 0),
    }))
    if (url) void deleteFile(url)
  }

  // ---- Mensurations ----
  const [mDate, setMDate] = useState(today)
  const [draft, setDraft] = useState<Partial<Measure>>({})
  const [shown, setShown] = useState<string[]>(['waist', 'chest', 'shoulders', 'armR'])
  const measures = [...db.measures].sort((a, b) => a.date.localeCompare(b.date))
  const saveMeasure = () => {
    const vals = Object.fromEntries(Object.entries(draft).filter(([, v]) => typeof v === 'number'))
    if (!Object.keys(vals).length) return
    update((d) => {
      const ex = d.measures.find((m) => m.date === mDate)
      const measures = ex ? d.measures.map((m) => (m.date === mDate ? { ...m, ...vals } : m)) : [...d.measures, { date: mDate, ...vals }]
      return { ...d, measures }
    })
    setDraft({})
  }
  const chartData = measures.map((m) => ({ ...m, label: fmtShort(m.date) }))

  return (
    <div className="space-y-4">
      <PageTitle title="Carnet Physique" subtitle="Photos et mensurations tous les 14 jours, toujours dans les mêmes conditions." />

      <Alert tone="blue">
        <b>Protocole standardisé :</b> le matin au réveil, à jeun, après les toilettes, avant toute séance · même pièce, lumière neutre · téléphone vertical à hauteur du sternum, <b>2 m</b> de distance, zoom <b>1x</b> (jamais 0,5x) · même vêtement court ajusté.
        <div className="mt-1 text-xs">Prochaine série conseillée : <b>{fmtFull(nextDue)}</b> (puis tous les 14 jours).</div>
      </Alert>

      <Card title="Série de photos" icon={<Camera size={16} className="text-emerald-600" />}>
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <div className="w-44"><Field label="Date de la série"><input type="date" className={inputCls} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field></div>
          {dates.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {dates.map((d) => (
                <button key={d} onClick={() => setDate(d)} className={`rounded-full px-3 py-1 text-xs font-medium ${d === date ? 'bg-[#1C3426] text-[#F4F1EA] dark:bg-[#74A87F] dark:text-[#10170F]' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>{fmtShort(d)}</button>
              ))}
            </div>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {REQUIRED.map((a) => <Slot key={a.id} id={a.id} label={a.label} url={cur?.shots[a.id]} busy={busy === a.id} onFile={(f) => upload(a.id, f)} onRemove={() => remove(a.id)} />)}
        </div>
        <div className="mb-2 mt-4 flex items-center gap-2 text-sm font-medium">Poses contractées <Badge>facultatif</Badge></div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {OPTIONAL.map((a) => <Slot key={a.id} id={a.id} label={a.label} url={cur?.shots[a.id]} busy={busy === a.id} onFile={(f) => upload(a.id, f)} onRemove={() => remove(a.id)} />)}
        </div>
        {err && <Alert tone="red" className="mt-3">{err}</Alert>}
      </Card>

      <Card title="Comparateur Avant / Après">
        {sets.length < 2 ? <Empty>Ajoute au moins deux séries de photos (deux dates) pour comparer.</Empty> : <Comparator key={sets.length} sets={sets} />}
      </Card>

      <Card title="Mensurations (cm)" icon={<Ruler size={16} className="text-sky-500" />}>
        <p className="mb-3 text-xs text-slate-600 dark:text-slate-400">Ruban souple, sans serrer, au même repère : taille au nombril (expiré relâché) · poitrine à hauteur des tétons · épaules au point le plus large · bras contracté à 90° · cuisse à 15 cm au-dessus de la rotule.</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Date"><input type="date" className={inputCls} value={mDate} onChange={(e) => e.target.value && setMDate(e.target.value)} /></Field>
          {FIELDS.map((f) => (
            <Field key={f.key} label={f.label}>
              <NumField value={draft[f.key]} placeholder={fmt(db.measures.find((m) => m.date === mDate)?.[f.key], 1) === '—' ? 'cm' : fmt(db.measures.find((m) => m.date === mDate)?.[f.key], 1)} onCommit={(v) => setDraft((d) => ({ ...d, [f.key]: v }))} />
            </Field>
          ))}
        </div>
        <Btn variant="primary" className="mt-3" onClick={saveMeasure}>Enregistrer les mensurations</Btn>

        {measures.length === 0 ? <div className="mt-4"><Empty>Aucune mensuration. Prends-les dès que tu as ton mètre ruban.</Empty></div> : (
          <>
            <div className="mt-4 overflow-x-auto rounded-2xl border border-slate-100 dark:border-slate-800">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead className="bg-slate-50 text-xs text-slate-600 dark:text-slate-400 dark:bg-slate-800">
                  <tr><th className="px-3 py-2">Date</th>{FIELDS.map((f) => <th key={f.key} className="px-3 py-2">{f.label}</th>)}<th /></tr>
                </thead>
                <tbody>
                  {[...measures].reverse().map((m, ri, arr) => {
                    const prev = arr[ri + 1]
                    return (
                      <tr key={m.date} className="border-t border-slate-100 dark:border-slate-800">
                        <td className="px-3 py-2 font-medium">{fmtFull(m.date)}</td>
                        {FIELDS.map((f) => {
                          const v = m[f.key]
                          const pv = prev?.[f.key]
                          const delta = v !== undefined && pv !== undefined ? v - pv : null
                          return (
                            <td key={f.key} className="px-3 py-2">
                              {fmt(v, 1)}
                              {delta !== null && delta !== 0 && <span className={`ml-1 text-xs ${delta > 0 ? (f.key === 'waist' ? 'text-amber-600' : 'text-emerald-600') : (f.key === 'waist' ? 'text-emerald-600' : 'text-slate-500 dark:text-slate-400')}`}>{delta > 0 ? '+' : ''}{fmt(delta, 1)}</span>}
                            </td>
                          )
                        })}
                        <td className="px-2"><button className="text-slate-400 hover:text-rose-600" onClick={() => update((d) => ({ ...d, measures: d.measures.filter((x) => x.date !== m.date) }))} aria-label="Supprimer"><Trash2 size={14} /></button></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <div className="mt-4 flex flex-wrap gap-1.5">
              {FIELDS.map((f) => {
                const on = shown.includes(f.key)
                return (
                  <button key={f.key} onClick={() => setShown((s) => (on ? s.filter((x) => x !== f.key) : [...s, f.key]))} className={`rounded-full px-3 py-1 text-xs font-medium transition ${on ? 'text-white' : 'bg-slate-100 text-slate-600 dark:text-slate-400 dark:bg-slate-800'}`} style={on ? { background: f.color } : undefined}>{f.label}</button>
                )
              })}
            </div>
            <div className="mt-3 h-72 w-full">
              <ResponsiveContainer>
                <LineChart data={chartData} margin={{ top: 8, right: 12, bottom: 0, left: -12 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.25} />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="#94a3b8" />
                  <YAxis domain={['auto', 'auto']} tick={{ fontSize: 11 }} stroke="#94a3b8" />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  {FIELDS.filter((f) => shown.includes(f.key)).map((f) => (
                    <Line key={f.key} type="monotone" dataKey={f.key} name={f.label} stroke={f.color} strokeWidth={2.5} dot={{ r: 3 }} connectNulls />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </Card>
    </div>
  )
}
