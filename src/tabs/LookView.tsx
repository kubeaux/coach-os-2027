// Projets & Finances › Look & Image : priorité, import d'un plan, fiches, routines et plans d'action.
import { useState } from 'react'
import { Trash2, Upload } from 'lucide-react'
import type { LookAndSkincare, LookProfile, PlanItem, SkinStep } from '../types'
import { useDb } from '../lib/store'
import { fmtFull, todayStr } from '../lib/dates'
import { uid } from '../lib/calc'
import { uploadImage } from '../lib/api'
import { ALL_DAYS, DAY_NAMES, DAY_ORDER, IMPORT_EXAMPLE, TEXT_LABELS, applyLookImport, maintenanceItems, parseLookImport, profileOf, type ParseResult } from '../lib/look'
import { CheckBox } from '../components/HabitsPanel'
import { MaintenanceReminders } from '../components/SkinBlocks'
import Wardrobe from '../components/Wardrobe'
import { Alert, Btn, Card, CopyButton, Empty, Field, Modal, NumField, PageTitle, inputCls } from '../components/ui'

function ImportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { update } = useDb()
  const [raw, setRaw] = useState('')
  const [result, setResult] = useState<ParseResult | null>(null)
  const close = () => { setRaw(''); setResult(null); onClose() }
  return (
    <Modal open={open} title="Importer un plan JSON (Claude)" onClose={close}>
      <textarea className={`${inputCls} font-mono !text-xs`} rows={8} value={raw} aria-label="Bloc JSON" placeholder="Colle ici le bloc JSON" onChange={(e) => { setRaw(e.target.value); setResult(null) }} />
      <div className="mt-2 flex flex-wrap gap-2">
        <Btn variant="primary" disabled={!raw.trim()} onClick={() => setResult(parseLookImport(raw))}>Aperçu</Btn>
        <CopyButton label="Copier le format attendu" variant="soft" getText={() => IMPORT_EXAMPLE} />
      </div>
      {result && !result.ok && <Alert tone="red" className="mt-3">{result.error}</Alert>}
      {result?.ok && (
        <div className="mt-3 space-y-2 text-sm">
          {result.warnings.map((w) => <Alert key={w} tone="amber">{w}</Alert>)}
          <ul className="list-disc space-y-1 pl-5">{result.summary.map((s) => <li key={s}>{s}</li>)}</ul>
          <p className="muted text-xs">Seules ces rubriques sont remplacées. Ce que tu as déjà coché reste.</p>
          <Btn variant="primary" onClick={() => { update((d) => applyLookImport(d, result.data, todayStr())); close() }}>Valider et remplir</Btn>
        </div>
      )}
    </Modal>
  )
}

export default function LookView() {
  const { db, update } = useDb()
  const today = todayStr()
  const [importing, setImporting] = useState(false)
  const [error, setError] = useState('')
  const look = db.lookAndSkincare
  const p = profileOf(db)
  const setLook = (patch: (l: LookAndSkincare) => Partial<LookAndSkincare>) => update((d) => ({ ...d, lookAndSkincare: { ...d.lookAndSkincare, ...patch(d.lookAndSkincare) } }))
  const setProfile = (patch: Partial<LookProfile>) => setLook(() => ({ profile: { ...p, ...patch, updatedAt: today } }))

  const field = (key: keyof typeof TEXT_LABELS, rows = 2) => (
    <Field label={TEXT_LABELS[key]}>
      <textarea key={`${key}-${p[key]}`} className={inputCls} rows={rows} defaultValue={p[key]} onBlur={(e) => e.target.value !== p[key] && setProfile({ [key]: e.target.value })} />
    </Field>
  )
  const lines = (label: string, value: string[], onSave: (v: string[]) => void) => (
    <Field label={`${label} (une par ligne)`}>
      <textarea key={value.join('|')} className={inputCls} rows={3} defaultValue={value.join('\n')} onBlur={(e) => { const next = e.target.value.split('\n').map((s) => s.trim()).filter(Boolean); if (next.join('\n') !== value.join('\n')) onSave(next) }} />
    </Field>
  )
  const chips = (label: string, list: string[], tone: string) => (
    <div>
      <div className="muted text-xs">{label}</div>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {list.map((c) => (
          <span key={c} className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${tone}`}>
            {CSS.supports('color', c) && <span className="h-3 w-3 rounded-full border border-black/20" style={{ background: c }} />}{c}
          </span>
        ))}
        {!list.length && <span className="muted text-sm">—</span>}
      </div>
    </div>
  )

  const plan = (title: string, key: 'planNow' | 'plan30to90') => {
    const list = p[key]
    const save = (next: PlanItem[]) => setProfile({ [key]: next })
    return (
      <Card title={title}>
        <ul className="space-y-1.5">
          {list.map((i) => (
            <li key={i.id} className="flex items-center gap-2 text-sm">
              <CheckBox on={i.done} label={i.text} onClick={() => save(list.map((x) => (x.id === i.id ? { ...x, done: !x.done } : x)))} />
              <span className={`min-w-0 flex-1 ${i.done ? 'line-through opacity-60' : ''}`}>{i.text}</span>
              <button aria-label={`Supprimer ${i.text}`} className="p-1" onClick={() => window.confirm(`Supprimer « ${i.text} » ?`) && save(list.filter((x) => x.id !== i.id))}><Trash2 size={14} /></button>
            </li>
          ))}
        </ul>
        {!list.length && <Empty>Rien pour l’instant.</Empty>}
        <input className={`${inputCls} mt-2`} placeholder="Ajouter une action puis Entrée" aria-label={`Ajouter à ${title}`} onKeyDown={(e) => {
          const el = e.currentTarget
          if (e.key === 'Enter' && el.value.trim()) { save([...list, { id: uid(), text: el.value.trim(), done: false }]); el.value = '' }
        }} />
      </Card>
    )
  }

  const routine = (title: string, key: 'morningRoutine' | 'eveningRoutine') => {
    const list = look[key]
    const set = (id: string, patch: Partial<SkinStep>) => setLook((l) => ({ [key]: l[key].map((s) => (s.id === id ? { ...s, ...patch } : s)) }))
    return (
      <Card title={title}>
        <ul className="space-y-3">
          {list.map((s) => (
            <li key={s.id} className={s.active ? '' : 'opacity-60'}>
              <div className="flex items-center gap-2">
                <CheckBox on={s.active} label={`Activer ${s.step}`} onClick={() => set(s.id, { active: !s.active })} />
                <input key={s.step} aria-label="Étape" className={inputCls} defaultValue={s.step} onBlur={(e) => e.target.value.trim() && e.target.value !== s.step && set(s.id, { step: e.target.value.trim() })} />
                <input key={`n-${s.note}`} aria-label={`Note ${s.step}`} placeholder="Note" className={inputCls} defaultValue={s.note} onBlur={(e) => e.target.value !== s.note && set(s.id, { note: e.target.value })} />
                <button aria-label={`Supprimer ${s.step}`} className="p-1" onClick={() => window.confirm(`Supprimer « ${s.step} » ?`) && setLook((l) => ({ [key]: l[key].filter((x) => x.id !== s.id) }))}><Trash2 size={14} /></button>
              </div>
              {key === 'eveningRoutine' && (
                <div className="mt-1 flex gap-1 pl-8" role="group" aria-label={`Jours de ${s.step}`}>
                  {DAY_ORDER.map((d) => {
                    const days = s.days ?? ALL_DAYS
                    const on = days.includes(d)
                    return <button key={d} aria-label={DAY_NAMES[d]} aria-pressed={on} onClick={() => set(s.id, { days: on ? days.filter((x) => x !== d) : [...days, d] })} className={`h-7 w-7 rounded-full text-xs font-semibold ${on ? 'bg-sky-600 text-white' : 'border border-[color:var(--border-soft)]'}`}>{DAY_NAMES[d][0].toUpperCase()}</button>
                  })}
                </div>
              )}
            </li>
          ))}
        </ul>
        <input className={`${inputCls} mt-3`} placeholder="Nouvelle étape puis Entrée" aria-label={`Ajouter une étape : ${title}`} onKeyDown={(e) => {
          const el = e.currentTarget
          if (e.key !== 'Enter' || !el.value.trim()) return
          const step: SkinStep = { id: uid(), step: el.value.trim(), note: '', active: true, ...(key === 'eveningRoutine' ? { days: [...ALL_DAYS] } : {}) }
          setLook((l) => ({ [key]: [...l[key], step] }))
          el.value = ''
        }} />
      </Card>
    )
  }

  const addPhoto = async (file: File) => {
    setError('')
    try {
      const url = await uploadImage('photo', file)
      setLook((l) => ({ facePhotos: [...(l.facePhotos ?? []), { date: today, url }], maintenance: { ...l.maintenance, lastFacePhotoDate: today } }))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Envoi impossible.')
    }
  }

  return (
    <div className="space-y-4">
      <PageTitle title="Look & Image" subtitle={p.updatedAt ? `Mis à jour le ${fmtFull(p.updatedAt)}` : 'Importe ton plan ou remplis-le à la main'} />
      <Wardrobe />
      <Card title="Priorité #1" action={<Btn variant="primary" onClick={() => setImporting(true)}><Upload size={14} /> Importer un plan JSON (Claude)</Btn>}>
        <input key={p.priorityOne} aria-label="Priorité numéro 1" className={`${inputCls} !text-lg font-semibold`} defaultValue={p.priorityOne} placeholder="Ta priorité du moment" onBlur={(e) => e.target.value !== p.priorityOne && setProfile({ priorityOne: e.target.value })} />
      </Card>
      <ImportModal open={importing} onClose={() => setImporting(false)} />
      <Alert tone="blue">1 seul actif ciblé à la fois, test préalable dans le pli du coude, SPF quotidien, avis dermatologue si acné persistante ou réaction.</Alert>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card title="Coiffeur / Barber" action={<CopyButton label="Copier la fiche" getText={() => `Coupe : ${p.hairBrief || '—'}\nSourcils / barbe : ${p.browBeardBrief || '—'}`} />}>
          <div className="space-y-2">{field('hairBrief', 3)}{field('browBeardBrief', 3)}</div>
        </Card>
        <Card title="Palette près du visage">
          <div className="space-y-3">
            {chips('À privilégier', p.palette.best, 'border-emerald-500/50')}
            {chips('À éviter', p.palette.avoid, 'border-rose-500/50')}
            {lines('À privilégier', p.palette.best, (best) => setProfile({ palette: { ...p.palette, best } }))}
            {lines('À éviter', p.palette.avoid, (avoid) => setProfile({ palette: { ...p.palette, avoid } }))}
          </div>
        </Card>
        <Card title="Coupes & Lunettes">
          <div className="space-y-2">{field('faceShape', 1)}{field('glassesFrames')}{lines('Vêtements', p.clothingGuidelines, (clothingGuidelines) => setProfile({ clothingGuidelines }))}</div>
        </Card>
        <Card title="Peau">
          <div className="space-y-2">{field('skinType', 1)}{field('skinHypotheses', 3)}</div>
        </Card>
        {routine('Routine du matin', 'morningRoutine')}
        {routine('Routine du soir (rotation)', 'eveningRoutine')}
        {plan('Aujourd’hui / Cette semaine', 'planNow')}
        {plan('30–90 jours', 'plan30to90')}
        <Card title="Entretien">
          <div className="space-y-2">
            <MaintenanceReminders />
            <ul className="muted text-xs">{maintenanceItems(db, today).filter((i) => !i.due).map((i) => <li key={i.key}>{i.label} : prochain le {fmtFull(i.next)}</li>)}</ul>
            <Field label="Coiffeur toutes les (semaines)"><NumField value={look.maintenance.barberEveryWeeks} onCommit={(v) => { if (v && v >= 1 && v <= 26) setLook((l) => ({ maintenance: { ...l.maintenance, barberEveryWeeks: Math.round(v) } })) }} /></Field>
          </div>
        </Card>
        <Card title="Photos visage (mensuelles)">
          <p className="muted text-xs">Séparées des Photos 14j du corps. Lumière naturelle, même angle.</p>
          <input type="file" accept="image/*" aria-label="Ajouter une photo visage" className="mt-2 text-sm" onChange={(e) => { const f = e.target.files?.[0]; if (f) void addPhoto(f); e.target.value = '' }} />
          {error && <Alert tone="red" className="mt-2">{error}</Alert>}
          <div className="mt-2 grid grid-cols-3 gap-2">
            {[...(look.facePhotos ?? [])].reverse().map((f) => <a key={f.url} href={f.url} target="_blank" rel="noreferrer"><img src={f.url} alt={`Visage le ${fmtFull(f.date)}`} className="aspect-square w-full rounded-xl object-cover" /><span className="muted text-xs">{fmtFull(f.date)}</span></a>)}
          </div>
        </Card>
      </div>
    </div>
  )
}
