// Boussole 2027 : identités, mission, pourquoi, forces, pièges et objectifs 3×3. Import du fichier local.
import { useState } from 'react'
import { Pencil } from 'lucide-react'
import type { Harada, HaradaArea, HaradaGoal } from '../types'
import { useDb } from '../lib/store'
import { todayStr, fmtFull } from '../lib/dates'
import { uid } from '../lib/calc'
import { fetchHaradaFile } from '../lib/api'
import { activeActions, mergeHarada, parseHarada, pinnedCount, type HaradaFile } from '../lib/harada'
import { Alert, Badge, Bar, Btn, Card, Empty, Field, Modal, NumField, inputCls } from './ui'

const WHYS = [
  ['selfTangible', 'Pour moi, concret'], ['selfIntangible', 'Pour moi, intérieur'],
  ['othersTangible', 'Pour les autres, concret'], ['othersIntangible', 'Pour les autres, intérieur'],
] as const
const STATUS = { active: 'Actif', paused: 'En pause', replaced: 'Remplacé' } as const
const lines = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean)
const area = `${inputCls} min-h-24`

function ImportModal({ onClose }: { onClose: () => void }) {
  const { db, update } = useDb()
  const today = todayStr()
  const [file, setFile] = useState<HaradaFile | null>(null)
  const [error, setError] = useState('')
  const read = () =>
    fetchHaradaFile()
      .then((raw) => {
        if (raw === null) return setError('Aucun fichier data/harada-2027.yaml sur ce Mac.')
        setFile(parseHarada(raw))
        setError('')
      })
      .catch((e: Error) => setError(e.message))
  const preview = file ? mergeHarada(db.harada, file.data, today) : null
  return (
    <Modal open title="Importer harada-2027.yaml" onClose={onClose}>
      <p className="muted text-sm">Le fichier apporte les textes et les actions. Tes coches, épingles, liens, progressions, notes, journal et revues sont gardés.</p>
      <Btn variant="primary" className="mt-2" onClick={read}>Lire le fichier de ce Mac</Btn>
      {error && <Alert tone="red" className="mt-2">{error}</Alert>}
      {file && preview && (
        <div className="mt-3 space-y-2 text-sm">
          <p>{file.data.pillars.length} piliers, {file.data.actions.length} actions, {pinnedCount(file.data)} épinglées dans le fichier, {file.data.areas.flatMap((a) => a.goals).length} objectifs.</p>
          <p>Résultat : {preview.added} ajoutée(s), {preview.updated} mise(s) à jour, {preview.archived} archivée(s).</p>
          {!!file.errors.length && <Alert tone="amber">{file.errors.join(' ')}</Alert>}
          <Btn variant="primary" onClick={() => { update((d) => ({ ...d, harada: mergeHarada(d.harada, file.data, today).harada })); onClose() }}>Appliquer</Btn>
        </div>
      )}
    </Modal>
  )
}

type Draft = Pick<Harada, 'visionLongTerm' | 'mission' | 'areas'> & { identities: string; strengths: string; traps: string }

function EditForm({ onClose }: { onClose: () => void }) {
  const { db, update } = useDb()
  const h = db.harada
  const [d, setD] = useState<Draft>(() => {
    // Trois domaines de trois objectifs, les vides n'étant pas enregistrés.
    const areas: HaradaArea[] = Array.from({ length: 3 }, (_, i) => {
      const old = h.areas[i] ?? { id: uid(), name: '', goals: [] }
      const blank = (): HaradaGoal => ({ id: uid(), title: '', kind: 'input', target: 1, unit: '', progress: 0, deadline: '', status: 'active', quarterlyNote: '' })
      return { ...old, goals: Array.from({ length: 3 }, (_, j) => old.goals[j] ?? blank()) }
    })
    return {
      visionLongTerm: h.visionLongTerm, mission: h.mission, areas,
      identities: h.identities.join('\n'), strengths: h.mission.strengths.join('\n'), traps: h.mission.traps.map((t) => `${t.trap} => ${t.parade}`).join('\n'),
    }
  })
  const mission = (patch: Partial<Harada['mission']>) => setD((x) => ({ ...x, mission: { ...x.mission, ...patch } }))
  const setArea = (i: number, patch: Partial<HaradaArea>) => setD((x) => ({ ...x, areas: x.areas.map((a, j) => (j === i ? { ...a, ...patch } : a)) }))
  const setGoal = (i: number, k: number, patch: Partial<HaradaGoal>) => setArea(i, { goals: d.areas[i].goals.map((g, j) => (j === k ? { ...g, ...patch } : g)) })

  const save = () => {
    const areas = d.areas.map((a) => ({ ...a, goals: a.goals.filter((g) => g.title.trim()) })).filter((a) => a.name.trim() || a.goals.length)
    const traps = lines(d.traps).map((l) => { const [trap, ...rest] = l.split('=>'); return { trap: trap.trim(), parade: rest.join('=>').trim() } })
    update((db_) => ({
      ...db_,
      harada: { ...db_.harada, identities: lines(d.identities).slice(0, 5), visionLongTerm: d.visionLongTerm, mission: { ...d.mission, strengths: lines(d.strengths), traps }, areas },
    }))
    onClose()
  }

  return (
    <Card title="Modifier la boussole">
      <div className="space-y-3">
        <Field label="Identités, une par ligne (5 au plus) : « Fin 2027, je suis quelqu’un qui… »"><textarea className={area} value={d.identities} onChange={(e) => setD({ ...d, identities: e.target.value })} /></Field>
        <Field label="L’étoile au-dessus de la marche (long terme)"><textarea className={area} value={d.visionLongTerm} onChange={(e) => setD({ ...d, visionLongTerm: e.target.value })} /></Field>
        <Field label="Mission"><textarea className={area} value={d.mission.title} onChange={(e) => mission({ title: e.target.value })} /></Field>
        <Field label="Échéance"><input type="date" className={inputCls} value={d.mission.deadline} onChange={(e) => mission({ deadline: e.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          {WHYS.map(([k, label]) => <Field key={k} label={label}><textarea className={area} value={d.mission.whys[k]} onChange={(e) => mission({ whys: { ...d.mission.whys, [k]: e.target.value } })} /></Field>)}
          <Field label="Forces, une par ligne"><textarea className={area} value={d.strengths} onChange={(e) => setD({ ...d, strengths: e.target.value })} /></Field>
          <Field label="Pièges, un par ligne : piège => parade"><textarea className={area} value={d.traps} onChange={(e) => setD({ ...d, traps: e.target.value })} /></Field>
        </div>
        {d.areas.map((a, i) => (
          <fieldset key={a.id} className="rounded-xl border border-[color:var(--border-soft)] p-3">
            <Field label={`Domaine ${i + 1}`}><input className={inputCls} value={a.name} onChange={(e) => setArea(i, { name: e.target.value })} /></Field>
            {a.goals.map((g, k) => (
              <div key={g.id} className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-6">
                <div className="col-span-2 sm:col-span-6"><Field label={`Objectif ${k + 1}`}><input className={inputCls} value={g.title} onChange={(e) => setGoal(i, k, { title: e.target.value })} /></Field></div>
                <div className="sm:col-span-2"><Field label="Type"><select className={inputCls} value={g.kind} onChange={(e) => setGoal(i, k, { kind: e.target.value as HaradaGoal['kind'] })}><option value="outcome">Outcome (résultat)</option><option value="input">Input (effort)</option></select></Field></div>
                <Field label="Cible"><NumField value={g.target} onCommit={(v) => setGoal(i, k, { target: v ?? 1 })} /></Field>
                <Field label="Unité"><input className={inputCls} value={g.unit} onChange={(e) => setGoal(i, k, { unit: e.target.value })} /></Field>
                <Field label="Échéance"><input type="date" className={inputCls} value={g.deadline} onChange={(e) => setGoal(i, k, { deadline: e.target.value })} /></Field>
                <Field label="État"><select className={inputCls} value={g.status} onChange={(e) => setGoal(i, k, { status: e.target.value as HaradaGoal['status'] })}>{Object.entries(STATUS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
              </div>
            ))}
          </fieldset>
        ))}
        <div className="flex gap-2"><Btn variant="primary" onClick={save}>Enregistrer</Btn><Btn onClick={onClose}>Annuler</Btn></div>
      </div>
    </Card>
  )
}

export default function HaradaCompass() {
  const { db, update } = useDb()
  const h = db.harada
  const [editing, setEditing] = useState(false)
  const [importing, setImporting] = useState(false)
  const m = h.mission
  const goal = (id: string, patch: Partial<HaradaGoal>) =>
    update((d) => ({ ...d, harada: { ...d.harada, areas: d.harada.areas.map((a) => ({ ...a, goals: a.goals.map((g) => (g.id === id ? { ...g, ...patch } : g)) })) } }))

  if (editing) return <EditForm onClose={() => setEditing(false)} />
  return (
    <>
      {importing && <ImportModal onClose={() => setImporting(false)} />}
      <div className="flex flex-wrap gap-2">
        <Btn onClick={() => setEditing(true)}><Pencil size={14} /> Modifier</Btn>
        <Btn onClick={() => setImporting(true)}>Importer mon fichier</Btn>
      </div>
      {!m.title && !h.identities.length && !activeActions(h).length && <Card><Empty>Ta boussole est vide. Importe ton fichier ou remplis-la à la main.</Empty></Card>}
      {h.identities.length > 0 && (
        <Card title="Fin 2027, je suis quelqu’un qui…">
          <ol className="list-decimal space-y-1 pl-5 text-sm">{h.identities.map((x) => <li key={x}>{x}</li>)}</ol>
        </Card>
      )}
      {(m.title || h.visionLongTerm) && (
        <Card title="Mission">
          {h.visionLongTerm && <p className="muted text-sm italic">★ {h.visionLongTerm}</p>}
          <p className="font-editorial mt-2 text-2xl leading-tight">{m.title}</p>
          {m.deadline && <p className="muted text-xs">Échéance : {fmtFull(m.deadline)} {m.deadline.slice(0, 4)}</p>}
          <dl className="mt-3 grid gap-3 sm:grid-cols-2">
            {WHYS.filter(([k]) => m.whys[k]).map(([k, label]) => <div key={k}><dt className="muted text-xs font-semibold uppercase">{label}</dt><dd className="text-sm">{m.whys[k]}</dd></div>)}
          </dl>
          {m.strengths.length > 0 && <><h3 className="muted mt-3 text-xs font-semibold uppercase">Forces</h3><ul className="list-disc pl-5 text-sm">{m.strengths.map((x) => <li key={x}>{x}</li>)}</ul></>}
          {m.traps.length > 0 && <><h3 className="muted mt-3 text-xs font-semibold uppercase">Pièges et parades</h3><ul className="space-y-1 text-sm">{m.traps.map((t) => <li key={t.trap}><span className="font-medium">{t.trap}</span>{t.parade && <span className="muted block">→ {t.parade}</span>}</li>)}</ul></>}
        </Card>
      )}
      {h.areas.length > 0 && (
        <div className="grid gap-3 lg:grid-cols-3">
          {h.areas.map((a) => (
            <Card key={a.id} title={a.name}>
              <ul className="space-y-3">
                {a.goals.map((g) => (
                  <li key={g.id} className={g.status === 'active' ? '' : 'opacity-50'}>
                    <p className="text-sm">{g.title}</p>
                    <p className="my-1 flex flex-wrap items-center gap-1.5">
                      <Badge tone={g.kind === 'outcome' ? 'amber' : 'blue'}>{g.kind === 'outcome' ? 'Outcome' : 'Input'}</Badge>
                      {g.status !== 'active' && <Badge>{STATUS[g.status]}</Badge>}
                    </p>
                    <Bar value={g.progress} max={g.target} />
                    <div className="mt-1 flex items-center gap-2 text-xs">
                      <div className="w-16"><NumField value={g.progress} onCommit={(v) => goal(g.id, { progress: Math.max(0, v ?? 0) })} /></div>
                      <span className="muted">/ {g.target} {g.unit}</span>
                    </div>
                    <input className={`${inputCls} mt-1 text-xs`} aria-label={`Note de revue : ${g.title}`} placeholder="Note de revue trimestrielle" maxLength={300} value={g.quarterlyNote} onChange={(e) => goal(g.id, { quarterlyNote: e.target.value })} />
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </>
  )
}
