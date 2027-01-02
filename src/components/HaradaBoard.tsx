// Grille 81 : la mission au centre, huit piliers autour, huit actions par pilier. Toucher un carré le grossit.
import { useState } from 'react'
import { ArrowLeft, Pin, Plus } from 'lucide-react'
import type { HaradaAction, HaradaPillar, HaradaType, Pillar } from '../types'
import { useDb } from '../lib/store'
import { todayStr } from '../lib/dates'
import { uid } from '../lib/calc'
import { PILLARS } from '../lib/hunter'
import {
  MAX_ACTIONS, MAX_PILLARS, MAX_PINS, TYPE_LABEL, activeActions, bump, check, doneOn, pillarAlive, pinnedCount, stepsAllowed, twoMissed, weekCount, weekTarget,
} from '../lib/harada'
import { CheckBox, Counter } from './HabitsPanel'
import { Btn, Card, Field, Modal, NumField, inputCls } from './ui'

/** Les huit places autour du centre d'un carré 3×3. */
const AROUND = [0, 1, 2, 3, 5, 6, 7, 8]
const alive = (v: number | null) => (v === null ? '—' : `${v} %`)
const square = 'grid grid-cols-3 gap-1'

function ActionForm({ action, onClose }: { action: HaradaAction; onClose: () => void }) {
  const { db, update } = useDb()
  const today = todayStr()
  const [edit, setEdit] = useState(action)
  const [error, setError] = useState('')
  const exists = db.harada.actions.some((a) => a.id === action.id)
  const set = (patch: Partial<HaradaAction>) => setEdit((e) => ({ ...e, ...patch }))
  const field = (label: string, key: 'cueLocation' | 'stackAfter' | 'envRemove' | 'envAdd' | 'minVersion') => (
    <Field label={label}><input className={inputCls} maxLength={200} value={edit[key] ?? ''} onChange={(e) => set({ [key]: e.target.value || undefined })} /></Field>
  )

  const save = () => {
    if (!edit.title.trim()) return setError('Donne un titre à l’action.')
    if (!exists && activeActions(db.harada).length >= MAX_ACTIONS) return setError('La grille est pleine : archive d’abord une action.')
    // Seuls les champs du formulaire sont appliqués : les coches faites entre-temps restent.
    const { title, robotCriteria, type, targetPerWeek, questId, cueTime, cueLocation, stackAfter, envRemove, envAdd, minVersion, pinnedThisWeek } = edit
    const fields = { title: title.trim(), robotCriteria, type, targetPerWeek: type === 'weekly' ? Math.max(1, Math.round(targetPerWeek ?? 1)) : undefined, questId, cueTime, cueLocation, stackAfter, envRemove, envAdd, minVersion, pinnedThisWeek }
    update((d) => ({
      ...d,
      harada: { ...d.harada, actions: exists ? d.harada.actions.map((a) => (a.id === edit.id ? { ...a, ...fields } : a)) : [...d.harada.actions, { ...edit, ...fields }] },
    }))
    onClose()
  }
  const archive = () => {
    update((d) => ({ ...d, harada: { ...d.harada, actions: d.harada.actions.map((a) => (a.id === edit.id ? { ...a, archivedAt: today, pinnedThisWeek: false } : a)) } }))
    onClose()
  }
  // Seules les quêtes du même rythme : sinon le compteur n'aurait pas de sens.
  const habits = db.quests.filter((q) => q.freq === edit.type && q.status !== 'archived')

  return (
    <Modal open title={exists ? 'Modifier l’action' : 'Nouvelle action'} onClose={onClose}>
      <form className="grid gap-3 sm:grid-cols-2" noValidate onSubmit={(e) => { e.preventDefault(); save() }}>
        <div className="sm:col-span-2"><Field label="Action"><input className={inputCls} autoFocus maxLength={200} value={edit.title} onChange={(e) => set({ title: e.target.value })} /></Field></div>
        <div className="sm:col-span-2"><Field label="Critère robot (oui ou non, sans discussion)"><input className={inputCls} maxLength={300} value={edit.robotCriteria} onChange={(e) => set({ robotCriteria: e.target.value })} /></Field></div>
        <Field label="Rythme">
          <select className={inputCls} value={edit.type} onChange={(e) => set({ type: e.target.value as HaradaType, questId: undefined })}>{Object.entries(TYPE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </Field>
        {edit.type === 'weekly' && <Field label="Fois par semaine"><NumField value={edit.targetPerWeek} onCommit={(v) => set({ targetPerWeek: v })} /></Field>}
        <div className="sm:col-span-2">
          <Field label="Quête liée (elle tient le compteur et l’XP)">
            <select className={inputCls} value={edit.questId ?? ''} onChange={(e) => set({ questId: e.target.value || undefined })}>
              <option value="">Aucune</option>
              {habits.map((q) => <option key={q.id} value={q.id}>{q.title}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Nom de la compétence (court, facultatif)"><input className={inputCls} maxLength={30} value={edit.skillName ?? ''} onChange={(e) => set({ skillName: e.target.value || undefined })} /></Field>
        <Field label="Heure déclencheuse"><input type="time" className={inputCls} value={edit.cueTime ?? ''} onChange={(e) => set({ cueTime: e.target.value || undefined })} /></Field>
        {field('Lieu', 'cueLocation')}
        {field('Juste après…', 'stackAfter')}
        {field('Version minimale (jour orange)', 'minVersion')}
        {field('À retirer de l’environnement', 'envRemove')}
        {field('À préparer', 'envAdd')}
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" className="h-4 w-4 accent-sky-500" checked={edit.pinnedThisWeek} onChange={(e) => set({ pinnedThisWeek: e.target.checked })} /> Épinglée cette semaine
        </label>
        {error && <p role="alert" className="text-sm text-rose-600 sm:col-span-2">{error}</p>}
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Btn type="submit" variant="primary">Enregistrer</Btn>
          <Btn onClick={onClose}>Annuler</Btn>
          {exists && <Btn variant="ghost" onClick={archive}>Remplacer (archiver)</Btn>}
        </div>
      </form>
    </Modal>
  )
}

export default function HaradaBoard() {
  const { db, update } = useDb()
  const today = todayStr()
  const h = db.harada
  const [zoom, setZoom] = useState<string | null>(null)
  const [editing, setEditing] = useState<HaradaAction | null>(null)
  const actions = activeActions(h)
  const pins = pinnedCount(h)
  const byIndex = (i: number) => h.pillars.find((p) => p.index === i)
  const at = (pillarId: string, slot: number) => actions.find((a) => a.pillarId === pillarId && a.slot === slot)
  const pillar = h.pillars.find((p) => p.id === zoom)

  const setPillar = (id: string, patch: Partial<HaradaPillar>) =>
    update((d) => ({ ...d, harada: { ...d.harada, pillars: d.harada.pillars.map((p) => (p.id === id ? { ...p, ...patch } : p)) } }))
  const addPillars = () =>
    update((d) => {
      const taken = new Set(d.harada.pillars.map((p) => p.index))
      const added = Array.from({ length: MAX_PILLARS }, (_, i) => i).filter((i) => !taken.has(i)).map((i) => ({ id: uid(), index: i, name: `Pilier ${i + 1}` }))
      return { ...d, harada: { ...d.harada, pillars: [...d.harada.pillars, ...added] } }
    })
  const pin = (id: string) => update((d) => ({ ...d, harada: { ...d.harada, actions: d.harada.actions.map((a) => (a.id === id ? { ...a, pinnedThisWeek: !a.pinnedThisWeek } : a)) } }))
  const blank = (pillarId: string, slot: number): HaradaAction => ({ id: `h-${uid()}`, pillarId, slot, title: '', robotCriteria: '', type: 'daily', pinnedThisWeek: false, createdAt: today, logs: {} })

  const habits = db.quests.filter((q) => q.freq && q.status !== 'archived')
  const linked = new Set(actions.map((a) => a.questId))
  const unlinked = habits.filter((q) => !linked.has(q.id))
  const tone = (a?: HaradaAction) => {
    if (!a) return 'border-dashed border-[color:var(--border-soft)]'
    if (doneOn(db, a, today)) return 'border-emerald-500 bg-emerald-500/25'
    return a.pinnedThisWeek ? 'border-amber-500 bg-amber-500/10' : 'border-[color:var(--border-soft)] bg-sky-500/10'
  }

  const cell = (p: HaradaPillar, slot: number) => {
    const a = at(p.id, slot)
    if (!a) {
      return (
        <button key={slot} className="flex min-h-28 items-center justify-center rounded-xl border border-dashed border-[color:var(--border-soft)]" aria-label={`Ajouter une action, case ${slot + 1}`} onClick={() => setEditing(blank(p.id, slot))}>
          <Plus size={18} className="muted" />
        </button>
      )
    }
    const done = doneOn(db, a, today)
    return (
      <div key={slot} className={`flex min-h-28 min-w-0 flex-col gap-1 rounded-xl border p-1.5 ${tone(a)}`}>
        <button className="line-clamp-4 flex-1 text-left text-xs leading-snug break-words sm:text-sm" onClick={() => setEditing(a)}>{a.title}</button>
        {twoMissed(db, a, today) && <span className="text-[10px] font-medium text-rose-600 dark:text-rose-400">2 jours ratés</span>}
        <span className="muted text-[10px] uppercase">{TYPE_LABEL[a.type]}</span>
        <div className="flex flex-wrap items-center justify-between gap-1">
          {a.type === 'weekly'
            ? <Counter compact count={weekCount(db, a, today)} target={weekTarget(db, a)} label={a.title} buttons={stepsAllowed(db, a)} onStep={(delta) => update((d) => bump(d, a.id, today, delta))} />
            : <CheckBox on={done} label={a.title} onClick={() => update((d) => check(d, a.id, today, !done))} />}
          <button className={`rounded-lg p-1 ${a.pinnedThisWeek ? 'text-amber-500' : 'muted'}`} aria-pressed={a.pinnedThisWeek} aria-label={`Épingler : ${a.title}`} onClick={() => pin(a.id)}><Pin size={14} /></button>
        </div>
      </div>
    )
  }

  /** Vue d'ensemble : neuf carrés de neuf cases. */
  const block = (pos: number) => {
    if (pos === 4) {
      return (
        <div key={pos} className={`${square} rounded-xl border border-[color:var(--border-soft)] p-1`}>
          {Array.from({ length: 9 }, (_, i) => {
            const p = i === 4 ? undefined : byIndex(AROUND.indexOf(i))
            return (
              <span key={i} className={`flex aspect-square items-center justify-center overflow-hidden rounded-md p-0.5 text-center text-[8px] leading-tight md:text-[10px] ${i === 4 ? 'bg-emerald-700 font-semibold text-white' : 'bg-sky-500/10'}`}>
                {/* Sur petit écran : le premier mot seulement ; la liste sous la grille donne les noms entiers. */}
                <span className="md:hidden">{i === 4 ? '★' : p?.name.split(/[\s,&]+/)[0].slice(0, 7)}</span>
                <span className="hidden md:line-clamp-3">{i === 4 ? 'Mission' : p?.name}</span>
              </span>
            )
          })}
        </div>
      )
    }
    const p = byIndex(AROUND.indexOf(pos))
    if (!p) return <div key={pos} className="rounded-xl border border-dashed border-[color:var(--border-soft)]" />
    return (
      <button key={pos} aria-label={`Ouvrir le pilier ${p.name}`} onClick={() => setZoom(p.id)} className={`${square} rounded-xl border border-[color:var(--border-soft)] p-1 hover:border-sky-500`}>
        {Array.from({ length: 9 }, (_, i) => {
          if (i === 4) return <span key={i} className="flex aspect-square items-center justify-center rounded-md bg-emerald-700 text-[9px] font-semibold text-white md:text-xs">{alive(pillarAlive(db, p.id, today))}</span>
          const a = at(p.id, AROUND.indexOf(i))
          return (
            <span key={i} className={`flex aspect-square items-center justify-center overflow-hidden rounded-md border p-0.5 text-[9px] leading-tight ${tone(a)}`}>
              <span className="hidden md:line-clamp-3">{a?.title}</span>
            </span>
          )
        })}
      </button>
    )
  }

  if (!h.pillars.length) {
    return (
      <Card title="Grille 81">
        <p className="muted text-sm">Huit piliers autour de ta mission, huit actions par pilier. Importe ton fichier depuis Boussole 2027, ou pars d’une grille vide.</p>
        <Btn variant="primary" className="mt-2" onClick={addPillars}>Créer les 8 piliers</Btn>
      </Card>
    )
  }

  return (
    <Card title="Grille 81">
      {editing && <ActionForm key={editing.id} action={editing} onClose={() => setEditing(null)} />}
      <p className={`mb-2 text-sm font-medium ${pins > MAX_PINS ? 'text-amber-700 dark:text-amber-300' : ''}`}>
        Épinglées cette semaine : {pins} / {MAX_PINS}{pins > MAX_PINS && ' — au-delà, la semaine se disperse.'}
      </p>
      {pillar ? (
        <>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <Btn onClick={() => setZoom(null)}><ArrowLeft size={14} /> Les 81 cases</Btn>
            <span className="muted text-xs">Vivant sur 14 jours : {alive(pillarAlive(db, pillar.id, today))}</span>
          </div>
          <div className={`${square} mx-auto max-w-3xl`}>
            {Array.from({ length: 9 }, (_, i) => (i === 4
              ? <div key={i} className="flex min-h-28 min-w-0 flex-col items-center justify-center gap-1 rounded-xl bg-emerald-700 p-1.5 text-center text-white"><span className="text-sm font-semibold break-words">{pillar.name}</span><span className="text-xs">{alive(pillarAlive(db, pillar.id, today))}</span></div>
              : cell(pillar, AROUND.indexOf(i))))}
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Nom du pilier"><input className={inputCls} maxLength={80} value={pillar.name} onChange={(e) => setPillar(pillar.id, { name: e.target.value })} /></Field>
            <Field label="Pilier Solo Leveling (XP)">
              <select className={inputCls} value={pillar.linkedPillar ?? ''} onChange={(e) => setPillar(pillar.id, { linkedPillar: (e.target.value || undefined) as Pillar | undefined })}>
                <option value="">Vie (par défaut)</option>
                {PILLARS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
              </select>
            </Field>
          </div>
        </>
      ) : (
        <>
          {h.mission.title && <p className="mb-2 text-sm"><span className="muted">Mission : </span>{h.mission.title}</p>}
          <div className="mx-auto grid max-w-4xl grid-cols-3 gap-1.5">{Array.from({ length: 9 }, (_, pos) => block(pos))}</div>
          <ul className="mt-3 grid gap-1 sm:grid-cols-2">
            {[...h.pillars].sort((a, b) => a.index - b.index).map((p) => (
              <li key={p.id}>
                <button className="flex w-full items-center justify-between gap-2 rounded-lg border border-[color:var(--border-soft)] px-3 py-2 text-left text-sm" onClick={() => setZoom(p.id)}>
                  <span className="min-w-0">{p.name}</span><span className="muted tabular-nums">{alive(pillarAlive(db, p.id, today))}</span>
                </button>
              </li>
            ))}
          </ul>
          {h.pillars.length < MAX_PILLARS && <Btn className="mt-2" onClick={addPillars}>Compléter à 8 piliers</Btn>}
        </>
      )}
      {habits.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-medium">Quêtes liées : {habits.length - unlinked.length} · non triées : {unlinked.length}</summary>
          <p className="muted mt-1 text-xs">Pour rattacher une quête, ouvre une action et choisis-la dans « Quête liée ». Rien n’est supprimé ni déplacé.</p>
          <ul className="mt-1 list-disc pl-5">{unlinked.map((q) => <li key={q.id}>{q.title}</li>)}</ul>
        </details>
      )}
    </Card>
  )
}
