import { useEffect, useMemo, useRef, useState } from 'react'
import { Clapperboard, Columns2, Copy, Download, Loader2, Maximize2, Trash2, Upload } from 'lucide-react'
import type { VideoEntry } from '../types'
import { useDb } from '../lib/store'
import { deleteFile, extractVideoFrames, fetchHealth } from '../lib/api'
import { fmtFull, todayStr } from '../lib/dates'
import { uid } from '../lib/calc'
import { Alert, Badge, Btn, Card, Confirm, CopyButton, Empty, Field, Modal, PageTitle, inputCls } from '../components/ui'

const stamp = (t: number) => {
  const m = Math.floor(t / 60)
  return `${m}:${(t - m * 60).toFixed(1).padStart(4, '0')}`
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image()
    img.onload = () => res(img)
    img.onerror = () => rej(new Error('Image introuvable'))
    img.src = src
  })
}

const label = (v: VideoEntry) => `${v.exerciseName}${v.load ? ` · ${v.load}` : ''}`

/** Planche annotée : numéros #1 à #8, timestamps, nom et charge dessinés sur l'image finale. */
async function downloadAnnotated(v: VideoEntry) {
  const img = await loadImage(v.sheetUrl)
  const W = img.naturalWidth
  const H = img.naturalHeight
  const header = Math.max(64, Math.round(W * 0.05))
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H + header
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas indisponible')
  ctx.fillStyle = '#0f172a'
  ctx.fillRect(0, 0, W, canvas.height)
  ctx.drawImage(img, 0, header)
  ctx.fillStyle = '#ffffff'
  ctx.textBaseline = 'middle'
  ctx.font = `700 ${Math.round(header * 0.42)}px system-ui, -apple-system, Segoe UI, sans-serif`
  ctx.fillText(`${v.exerciseName}${v.load ? ' — ' + v.load : ''}`, 20, header / 2)
  ctx.textAlign = 'right'
  ctx.font = `500 ${Math.round(header * 0.34)}px system-ui, -apple-system, Segoe UI, sans-serif`
  ctx.fillStyle = '#94a3b8'
  ctx.fillText(`${fmtFull(v.date)} · durée ${stamp(v.duration)}`, W - 20, header / 2)
  const tw = W / 4
  const th = H / 2
  const fs = Math.round(tw * 0.085)
  v.frames.slice(0, 8).forEach((f, i) => {
    const x = (i % 4) * tw
    const y = header + Math.floor(i / 4) * th
    // numéro
    ctx.textAlign = 'left'
    ctx.font = `800 ${fs}px system-ui, -apple-system, Segoe UI, sans-serif`
    const txt = `#${f.index}`
    const w = ctx.measureText(txt).width + fs * 0.9
    ctx.fillStyle = 'rgba(15,23,42,0.88)'
    ctx.beginPath()
    ctx.roundRect(x + 10, y + 10, w, fs * 1.6, fs * 0.4)
    ctx.fill()
    ctx.fillStyle = '#34d399'
    ctx.fillText(txt, x + 10 + fs * 0.45, y + 10 + fs * 0.8)
    // timestamp
    ctx.font = `600 ${Math.round(fs * 0.75)}px system-ui, -apple-system, Segoe UI, sans-serif`
    const ts = `${stamp(f.t)} s`
    const tsw = ctx.measureText(ts).width + fs * 0.8
    ctx.fillStyle = 'rgba(15,23,42,0.88)'
    ctx.beginPath()
    ctx.roundRect(x + tw - tsw - 10, y + th - fs * 1.5 - 10, tsw, fs * 1.5, fs * 0.35)
    ctx.fill()
    ctx.fillStyle = '#ffffff'
    ctx.fillText(ts, x + tw - tsw - 10 + fs * 0.4, y + th - fs * 0.75 - 10)
  })
  // quadrillage discret
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'
  ctx.lineWidth = 2
  for (let c = 1; c < 4; c++) { ctx.beginPath(); ctx.moveTo(c * tw, header); ctx.lineTo(c * tw, header + H); ctx.stroke() }
  ctx.beginPath(); ctx.moveTo(0, header + th); ctx.lineTo(W, header + th); ctx.stroke()
  const blob: Blob | null = await new Promise((r) => canvas.toBlob(r, 'image/png'))
  if (!blob) throw new Error('Export impossible')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `planche-${v.exerciseName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${v.date}.png`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
}

function buildPrompt(v: VideoEntry, previous?: { date: string; text: string }): string {
  const ts = v.frames.map((f) => `#${f.index} = ${stamp(f.t)}`).join(' · ')
  return [
    `Analyse la technique de mon exercice à partir de la planche contact jointe (8 images chronologiques #1 à #8, grille 4×2, lecture de gauche à droite puis ligne du dessous).`,
    ``,
    `Exercice : ${v.exerciseName}`,
    `Charge : ${v.load || 'non précisée'}`,
    `Date : ${fmtFull(v.date)}`,
    v.note ? `Ma note : ${v.note}` : '',
    `Repères temporels : ${ts}`,
    previous ? `\nPour mémoire, ta dernière analyse de ce mouvement (${fmtFull(previous.date)}) : ${previous.text}\n` : '',
    `Analyse dans cet ordre :`,
    `1. Identification du mouvement et de l'angle de prise de vue (si l'angle empêche de voir un défaut critique, dis-le franchement).`,
    `2. Amplitude réelle : position la plus étirée atteinte ? Pause ou rebond au point bas ?`,
    `3. Trajectoire et alignements clés propres à cet exercice (genoux/pieds, dos neutre, omoplates et coudes, plan de l'épaule, coude fixe…).`,
    `4. Tempo et triche : écart descente/montée, perte de gainage au point le plus dur.`,
    `5. Verdict concret : 3 corrections maximum, classées du plus critique (sécurité/rendement) au détail, puis UNE consigne unique à répéter mentalement à la prochaine séance.`,
    ``,
    `Réponds en français, de façon concise et directe.`,
  ].filter((l) => l !== '').join('\n')
}

function SheetView({ v, onOpen }: { v: VideoEntry; onOpen?: () => void }) {
  return (
    <div className="relative overflow-hidden rounded-2xl bg-slate-900">
      <img src={v.sheetUrl} alt={`Planche contact — ${v.exerciseName}`} className="block w-full" />
      <div className="pointer-events-none absolute inset-0 grid grid-cols-4 grid-rows-2">
        {v.frames.slice(0, 8).map((f) => (
          <div key={f.index} className="relative border border-white/30">
            <span className="absolute left-1 top-1 rounded-md bg-slate-900/85 px-1.5 py-0.5 text-[11px] font-extrabold text-emerald-400 sm:text-xs">#{f.index}</span>
            <span className="absolute bottom-1 right-1 rounded-md bg-slate-900/85 px-1.5 py-0.5 text-[10px] font-semibold text-white sm:text-[11px]">{stamp(f.t)} s</span>
          </div>
        ))}
      </div>
      {onOpen && (
        <button onClick={onOpen} className="absolute right-2 top-2 rounded-lg bg-slate-900/80 p-1.5 text-white hover:bg-slate-900" aria-label="Plein écran"><Maximize2 size={16} /></button>
      )}
    </div>
  )
}

export default function VideoTab() {
  const { db, update } = useDb()
  const exNames = useMemo(() => {
    const set = new Set<string>()
    for (const k of Object.keys(db.program.splits) as (keyof typeof db.program.splits)[]) for (const s of db.program.splits[k]) for (const e of s.exercises) set.add(e.name)
    return [...set]
  }, [db.program.splits])

  const fileRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [exercise, setExercise] = useState(exNames[0] ?? '')
  const [custom, setCustom] = useState('')
  const [date, setDate] = useState(todayStr())
  const [load, setLoad] = useState('')
  const [note, setNote] = useState('')
  const [delOrig, setDelOrig] = useState(db.settings.deleteOriginalAfterExtraction)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [ffmpegOk, setFfmpegOk] = useState<boolean | null>(null)
  const [selId, setSelId] = useState<string | null>(db.videos[0]?.id ?? null)
  const [full, setFull] = useState<VideoEntry | null>(null)
  const [reply, setReply] = useState('')
  const [toDelete, setToDelete] = useState<VideoEntry | null>(null)
  const [cmpA, setCmpA] = useState('')
  const [cmpB, setCmpB] = useState('')
  const [dlError, setDlError] = useState('')

  useEffect(() => {
    fetchHealth().then((h) => setFfmpegOk(h.ffmpeg && h.ffprobe)).catch(() => setFfmpegOk(null))
  }, [])

  const videos = [...db.videos].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
  const sel = db.videos.find((v) => v.id === selId) ?? null
  const exName = exercise === '__autre' ? custom.trim() : exercise

  const submit = async () => {
    if (!file || !exName) return
    setBusy(true)
    setError('')
    try {
      const r = await extractVideoFrames(file, delOrig)
      const entry: VideoEntry = {
        id: r.id, exerciseName: exName, date, load: load.trim(), note: note.trim(), duration: r.duration,
        sheetUrl: r.sheetUrl, frames: r.frames, originalUrl: r.originalUrl, analyses: [],
      }
      update((d) => ({ ...d, videos: [...d.videos, entry] }))
      setSelId(entry.id)
      setFile(null)
      setNote('')
      if (fileRef.current) fileRef.current.value = ''
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const sameMove = sel ? videos.filter((v) => v.exerciseName === sel.exerciseName) : []
  const history = sameMove.flatMap((v) => v.analyses.map((a) => ({ ...a, video: v }))).sort((a, b) => b.date.localeCompare(a.date))
  const prevAnalysis = history[0] ? { date: history[0].date, text: history[0].text } : undefined

  const saveReply = () => {
    if (!sel || !reply.trim()) return
    const text = reply.trim()
    update((d) => ({ ...d, videos: d.videos.map((v) => (v.id === sel.id ? { ...v, analyses: [...v.analyses, { id: uid(), date: todayStr(), text }] } : v)) }))
    setReply('')
  }

  const removeVideo = async (v: VideoEntry) => {
    update((d) => ({ ...d, videos: d.videos.filter((x) => x.id !== v.id) }))
    if (selId === v.id) setSelId(null)
    setToDelete(null)
    await Promise.all([v.sheetUrl, ...v.frames.map((f) => f.url), ...(v.originalUrl ? [v.originalUrl] : [])].map((u) => deleteFile(u)))
  }

  // Comparaison : par défaut les deux planches les plus récentes du même exercice
  const a = db.videos.find((v) => v.id === cmpA)
  const b = db.videos.find((v) => v.id === cmpB)
  const autoCompare = () => {
    if (!sel) return
    const list = sameMove.slice().sort((x, y) => x.date.localeCompare(y.date))
    if (list.length >= 2) { setCmpA(list[0].id); setCmpB(list[list.length - 1].id) }
    else { setCmpA(sel.id); setCmpB('') }
  }

  return (
    <div className="space-y-4">
      <PageTitle title="Labo Vidéo" subtitle="Filme une série, récupère 8 images clés et fais analyser ta technique." />

      {ffmpegOk === false && (
        <Alert tone="red">
          <b>FFmpeg est introuvable sur cet ordinateur.</b> Installe-le puis relance l’application : sous Windows <code>winget install --id Gyan.FFmpeg -e</code>, sous Mac <code>brew install ffmpeg</code>.
        </Alert>
      )}

      <Card title="Nouvelle vidéo" icon={<Clapperboard size={16} className="text-emerald-600" />}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Vidéo (mp4, mov, webm, m4v)">
            <input ref={fileRef} type="file" accept=".mp4,.mov,.webm,.m4v,video/*" className={inputCls} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </Field>
          <Field label="Exercice">
            <select className={inputCls} value={exercise} onChange={(e) => setExercise(e.target.value)}>
              {exNames.map((n) => <option key={n}>{n}</option>)}
              <option value="__autre">Autre exercice…</option>
            </select>
          </Field>
          {exercise === '__autre' && (
            <Field label="Nom de l’exercice"><input className={inputCls} value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="ex. Squat" /></Field>
          )}
          <Field label="Date"><input type="date" className={inputCls} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
          <Field label="Charge"><input className={inputCls} value={load} onChange={(e) => setLoad(e.target.value)} placeholder="ex. 60 kg × 10" /></Field>
          <div className="sm:col-span-2"><Field label="Note personnelle"><input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} placeholder="ex. dernière rep difficile, genou droit un peu serré" /></Field></div>
        </div>
        <label className="mt-3 flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
          <input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={delOrig} onChange={(e) => setDelOrig(e.target.checked)} />
          Supprimer la vidéo originale après extraction (je garde la planche)
        </label>
        <div className="mt-3 flex items-center gap-3">
          <Btn variant="primary" disabled={!file || !exName || busy} onClick={submit}>
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
            {busy ? 'Extraction des 8 images…' : 'Générer la planche 4×2'}
          </Btn>
          {file && <span className="truncate text-xs text-slate-500 dark:text-slate-400">{file.name} · {(file.size / 1048576).toFixed(1)} Mo</span>}
        </div>
        {error && <Alert tone="red" className="mt-3">{error}</Alert>}
      </Card>

      {videos.length === 0 && <Empty>Aucune vidéo pour l’instant. Ajoute ta première série ci-dessus.</Empty>}

      {videos.length > 0 && (
        <Card title="Mes planches">
          <div className="flex gap-2 overflow-x-auto pb-1">
            {videos.map((v) => (
              <button key={v.id} onClick={() => { setSelId(v.id); setDlError('') }} className={`w-32 shrink-0 rounded-2xl border p-1.5 text-left ${v.id === selId ? 'border-emerald-500' : 'border-slate-200 dark:border-slate-700'}`}>
                <img src={v.sheetUrl} alt="" className="aspect-video w-full rounded-xl object-cover" />
                <div className="mt-1 truncate text-xs font-medium">{v.exerciseName}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{fmtFull(v.date)}</div>
              </button>
            ))}
          </div>
        </Card>
      )}

      {sel && (
        <Card
          title={label(sel)}
          action={<Btn variant="danger" onClick={() => setToDelete(sel)}><Trash2 size={14} /> Supprimer</Btn>}
        >
          <div className="mb-2 flex flex-wrap gap-1.5">
            <Badge>{fmtFull(sel.date)}</Badge>
            <Badge>durée {stamp(sel.duration)}</Badge>
            {sel.originalUrl ? <Badge tone="blue">vidéo originale conservée</Badge> : <Badge>planche seule</Badge>}
          </div>
          {sel.note && <p className="mb-2 text-sm text-slate-600 dark:text-slate-400">Note : {sel.note}</p>}
          <SheetView v={sel} onOpen={() => setFull(sel)} />

          <div className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-8">
            {sel.frames.map((f) => (
              <div key={f.index} className="relative overflow-hidden rounded-xl bg-slate-900">
                <img src={f.url} alt={`Image ${f.index}`} className="aspect-video w-full object-cover" />
                <span className="absolute left-1 top-1 rounded bg-slate-900/85 px-1 text-[11px] font-bold text-emerald-400">#{f.index}</span>
                <span className="absolute bottom-1 right-1 rounded bg-slate-900/85 px-1 text-[10px] text-white">{stamp(f.t)}</span>
              </div>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <Btn variant="primary" onClick={async () => { setDlError(''); try { await downloadAnnotated(sel) } catch (e) { setDlError((e as Error).message) } }}>
              <Download size={16} /> Télécharger planche annotée (PNG)
            </Btn>
            <CopyButton variant="soft" label="Copier prompt d’analyse vidéo" icon={<Copy size={16} />} getText={() => buildPrompt(sel, prevAnalysis)} />
            <Btn onClick={() => setFull(sel)}><Maximize2 size={16} /> Plein écran</Btn>
            <a href={sel.sheetUrl} download className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"><Download size={16} /> Planche brute (JPEG)</a>
          </div>
          {dlError && <Alert tone="red" className="mt-2">{dlError}</Alert>}
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Astuce : télécharge la planche annotée, glisse-la dans ta conversation avec ton coach (Claude) et colle le prompt copié.</p>

          <div className="mt-5">
            <Field label="Réponse du coach (colle-la ici pour garder l’historique)">
              <textarea className={`${inputCls} min-h-28`} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Colle ici l’analyse reçue…" />
            </Field>
            <Btn variant="primary" className="mt-2" disabled={!reply.trim()} onClick={saveReply}>Enregistrer l’analyse</Btn>
          </div>

          {history.length > 0 && (
            <div className="mt-5">
              <h3 className="mb-2 text-sm font-semibold">Historique — {sel.exerciseName}</h3>
              <ul className="space-y-2">
                {history.map((h) => (
                  <li key={h.id} className="rounded-2xl bg-slate-50 p-3 text-sm dark:bg-slate-800/60">
                    <div className="mb-1 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                      <span>Analyse du {fmtFull(h.date)} · planche du {fmtFull(h.video.date)} {h.video.load && `· ${h.video.load}`}</span>
                      <button className="hover:text-rose-600" onClick={() => update((d) => ({ ...d, videos: d.videos.map((v) => v.id === h.video.id ? { ...v, analyses: v.analyses.filter((x) => x.id !== h.id) } : v) }))} aria-label="Supprimer l’analyse"><Trash2 size={13} /></button>
                    </div>
                    <p className="whitespace-pre-wrap">{h.text}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      )}

      {videos.length >= 1 && (
        <Card title="Comparer deux planches" icon={<Columns2 size={16} className="text-sky-500" />} action={sel && <Btn onClick={autoCompare}>Comparer {sel.exerciseName}</Btn>}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Planche A (avant)">
              <select className={inputCls} value={cmpA} onChange={(e) => setCmpA(e.target.value)}>
                <option value="">— choisir —</option>
                {videos.map((v) => <option key={v.id} value={v.id}>{v.exerciseName} · {fmtFull(v.date)}{v.load ? ` · ${v.load}` : ''}</option>)}
              </select>
            </Field>
            <Field label="Planche B (après)">
              <select className={inputCls} value={cmpB} onChange={(e) => setCmpB(e.target.value)}>
                <option value="">— choisir —</option>
                {videos.map((v) => <option key={v.id} value={v.id}>{v.exerciseName} · {fmtFull(v.date)}{v.load ? ` · ${v.load}` : ''}</option>)}
              </select>
            </Field>
          </div>
          {(a || b) && (
            <div className="mt-3 grid gap-3 lg:grid-cols-2">
              {[a, b].map((v, i) => v ? (
                <div key={i}>
                  <div className="mb-1 text-sm font-semibold">{i === 0 ? 'A' : 'B'} · {label(v)} · {fmtFull(v.date)}</div>
                  <SheetView v={v} onOpen={() => setFull(v)} />
                </div>
              ) : <Empty key={i}>Choisis la planche {i === 0 ? 'A' : 'B'}.</Empty>)}
            </div>
          )}
          {a && b && a.exerciseName !== b.exerciseName && <p className="mt-2 text-xs text-amber-600">Ces deux planches ne concernent pas le même exercice.</p>}
        </Card>
      )}

      <Modal wide open={!!full} title={full ? `${label(full)} · ${fmtFull(full.date)}` : ''} onClose={() => setFull(null)}>
        {full && <div className="-mx-2"><SheetView v={full} /></div>}
      </Modal>
      <Confirm
        open={!!toDelete}
        title="Supprimer cette planche ?"
        message="La planche, les 8 images et la vidéo originale éventuelle seront supprimées du disque, avec les analyses associées."
        confirmLabel="Supprimer"
        danger
        onConfirm={() => toDelete && removeVideo(toDelete)}
        onCancel={() => setToDelete(null)}
      />
    </div>
  )
}
