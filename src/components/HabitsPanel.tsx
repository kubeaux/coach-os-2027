// Quêtes à trois rythmes (les habitudes) : cocher, minutes, pause, édition, historique, arrivées à venir.
import { useState } from 'react'
import { Archive, ArchiveRestore, Check, Flame, Minus, Pause, Pencil, Play, Plus, Star, X } from 'lucide-react'
import type { Freq, Pillar, Quest } from '../types'
import { useDb } from '../lib/store'
import { fmtFull, fmtShort, todayStr } from '../lib/dates'
import { fmt } from '../lib/calc'
import { PILLARS } from '../lib/hunter'
import {
  RHYTHMS, bumpDay, checkValue, isActive, isAutoDone, isChecked, newHabit, progress, streak, threshold, top3Count, upcomingStart, valueOn, withStatus, withValue,
} from '../lib/habits'
import { Btn, Card, Empty, Field, NumField, inputCls } from './ui'

const iconBtn = 'rounded-lg p-1 text-slate-500 hover:bg-black/5 dark:text-slate-400 dark:hover:bg-white/10'
const AUTO = { sport: 'Séances enregistrées', pas: 'Objectif de pas', sommeil: 'Sommeil cible' } as const

export function CheckBox({ on, onClick, label, color }: { on: boolean; onClick: () => void; label: string; color?: string }) {
  return (
    <button
      role="checkbox" aria-checked={on} aria-label={label} onClick={onClick}
      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border-2 ${on ? 'border-sky-500 bg-sky-500 text-white' : 'border-slate-300 dark:border-slate-600'}`}
      style={on && color ? { background: color, borderColor: color } : undefined}
    >
      {on && <Check size={14} />}
    </button>
  )
}

const stepBtn = 'flex items-center justify-center rounded-lg border border-[color:var(--border-soft)] disabled:opacity-40'

/** Compteur de la période : « 1 / 3 » avec −1 et +1. */
export function Counter({ count, target, label, onStep, buttons = true, compact }: { count: number; target: number; label: string; onStep: (delta: 1 | -1) => void; buttons?: boolean; compact?: boolean }) {
  // Serré dans une case de la grille sur petit écran.
  const step = `${stepBtn} ${compact ? 'h-7 w-7 max-sm:w-6' : 'h-8 w-8'}`
  return (
    <span className={`inline-flex shrink-0 items-center ${compact ? 'gap-0.5 sm:gap-1.5' : 'gap-1.5'}`}>
      {buttons && <button type="button" className={step} aria-label={`Retirer une fois : ${label}`} disabled={count <= 0} onClick={() => onStep(-1)}><Minus size={14} /></button>}
      <span className={`${compact ? 'min-w-8 text-xs sm:text-sm' : 'min-w-10 text-sm'} text-center font-medium tabular-nums ${count >= target ? 'text-emerald-600 dark:text-emerald-400' : ''}`}>{fmt(count, 0)} / {target}</span>
      {buttons && <button type="button" className={step} aria-label={`Ajouter une fois : ${label}`} onClick={() => onStep(1)}><Plus size={14} /></button>}
    </span>
  )
}

function HabitForm({ quest, onClose }: { quest: Quest; onClose: () => void }) {
  const { update } = useDb()
  const today = todayStr()
  const [edit, setEdit] = useState<Quest>(() => ({ ...newHabit(today), ...quest, freq: quest.freq ?? 'daily', unit: quest.unit ?? 'fois', target: quest.target ?? 1, min: quest.min ?? 1, periods: quest.periods ?? [{ start: quest.createdAt ?? today }] }))
  const [error, setError] = useState('')
  const [day, setDay] = useState(today)
  // Corrections d'historique, rejouées sur la quête du moment à l'enregistrement.
  const [fixes, setFixes] = useState<Record<string, number>>({})
  const set = (patch: Partial<Quest>) => setEdit((e) => ({ ...e, ...patch }))
  const period = (i: number, patch: { start?: string; end?: string }) => set({ periods: edit.periods!.map((p, j) => (j === i ? { ...p, ...patch } : p)) })
  const history = Object.entries(edit.log ?? {}).sort(([a], [b]) => b.localeCompare(a))

  const save = () => {
    const target = edit.target ?? 0
    const min = edit.min ?? 0
    if (!edit.title.trim()) return setError('Donne un nom à la quête.')
    if (!(target >= 1 && target <= 10000)) return setError('L’objectif doit être compris entre 1 et 10 000.')
    if (edit.freq === 'daily' && edit.unit === 'min' && !(min >= 1 && min <= target)) return setError('Le minimum doit être compris entre 1 et l’objectif.')
    if (edit.periods!.some((p) => !p.start || (p.end && p.end < p.start))) return setError('Chaque période a besoin d’un début, avant sa fin.')
    const saved: Quest = { ...edit, title: edit.title.trim(), min: Math.max(1, Math.min(min, target)), recurrence: edit.freq === 'weekly' ? 'hebdo' : edit.freq === 'monthly' ? 'mensuelle' : 'quotidienne' }
    // Seuls les champs du formulaire sont appliqués : coches, pause et Top 3 faits entre-temps restent.
    const { title, freq, unit, pillar, xpReward, auto, color, note, periods, recurrence, time } = saved
    const fields = { title, freq, unit, target: saved.target, min: saved.min, pillar, xpReward, auto, color, note, periods, recurrence, time }
    const replay = (q: Quest) => Object.entries(fixes).reduce((x, [date, v]) => withValue(x, date, v), q)
    update((d) => ({
      ...d,
      quests: d.quests.some((q) => q.id === saved.id) ? d.quests.map((q) => (q.id === saved.id ? replay({ ...q, ...fields }) : q)) : [...d.quests, saved],
    }))
    onClose()
  }

  return (
    <Card title={quest.title ? `Modifier « ${quest.title} »` : 'Nouvelle quête'} action={<button className={iconBtn} aria-label="Fermer" onClick={onClose}><X size={16} /></button>}>
      <form className="grid gap-3 md:grid-cols-4" noValidate onSubmit={(e) => { e.preventDefault(); save() }}>
        <div className="md:col-span-2"><Field label="Nom"><input className={inputCls} autoFocus maxLength={160} value={edit.title} onChange={(e) => set({ title: e.target.value })} /></Field></div>
        <Field label="Rythme">
          <select className={inputCls} value={edit.freq} onChange={(e) => set({ freq: e.target.value as Freq })}>{RHYTHMS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select>
        </Field>
        <Field label="Mesure">
          <select className={inputCls} value={edit.unit} onChange={(e) => set({ unit: e.target.value as 'min' | 'fois' })}><option value="min">Minutes</option><option value="fois">Nombre de fois</option></select>
        </Field>
        <Field label="Objectif par période"><NumField value={edit.target} onCommit={(v) => set({ target: v })} /></Field>
        <Field label="Minimum des jours chargés"><NumField value={edit.min} onCommit={(v) => set({ min: v })} /></Field>
        <Field label="Pilier">
          <select className={inputCls} value={edit.pillar} onChange={(e) => set({ pillar: e.target.value as Pillar })}>{PILLARS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
        </Field>
        <Field label="XP"><NumField value={edit.xpReward} onCommit={(v) => set({ xpReward: v ?? 0 })} /></Field>
        <Field label="Validation automatique">
          <select className={inputCls} value={edit.auto ?? ''} onChange={(e) => set({ auto: (e.target.value || undefined) as Quest['auto'] })}>
            <option value="">Aucune</option>{Object.entries(AUTO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Horaire (facultatif)"><input type="time" className={inputCls} value={edit.time ?? ''} onChange={(e) => set({ time: e.target.value || undefined })} /></Field>
        <Field label="Couleur"><input type="color" className={`${inputCls} h-10`} value={edit.color ?? '#38BDF8'} onChange={(e) => set({ color: e.target.value })} /></Field>
        <div className="md:col-span-2"><Field label="Note"><input className={inputCls} maxLength={200} value={edit.note ?? ''} onChange={(e) => set({ note: e.target.value })} /></Field></div>

        <div className="space-y-2 md:col-span-4">
          {edit.periods!.map((p, i) => (
            <div key={i} className="flex flex-wrap items-end gap-3">
              <Field label="Début"><input type="date" className={inputCls} value={p.start} onChange={(e) => period(i, { start: e.target.value })} /></Field>
              <Field label="Fin (facultative)"><input type="date" className={inputCls} value={p.end ?? ''} onChange={(e) => period(i, { end: e.target.value || undefined })} /></Field>
              {edit.periods!.length > 1 && <Btn onClick={() => set({ periods: edit.periods!.filter((_, j) => j !== i) })}>Retirer</Btn>}
            </div>
          ))}
          <Btn onClick={() => set({ periods: [...edit.periods!, { start: today }] })}><Plus size={14} /> Période</Btn>
        </div>

        <details className="md:col-span-4">
          <summary className="cursor-pointer text-sm font-medium">Historique · {history.length} jour(s) saisi(s)</summary>
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <Field label="Corriger un jour"><input type="date" className={inputCls} max={today} value={day} onChange={(e) => setDay(e.target.value)} /></Field>
            <Field label={edit.unit === 'min' ? 'Minutes (0 = effacer)' : 'Fois (0 = effacer)'}><NumField key={day} value={edit.log?.[day]} onCommit={(v) => { if (!day) return; setFixes((f) => ({ ...f, [day]: v ?? 0 })); setEdit((q) => withValue(q, day, v ?? 0)) }} /></Field>
          </div>
          <ul className="muted mt-2 flex max-h-40 flex-wrap gap-x-4 gap-y-1 overflow-auto text-xs">
            {history.map(([d, v]) => <li key={d}>{fmtFull(d)} : {fmt(v, 1)} {edit.unit === 'min' ? 'min' : '×'}</li>)}
          </ul>
        </details>

        {error && <p role="alert" className="text-sm text-rose-600 md:col-span-4">{error}</p>}
        <div className="flex gap-2 md:col-span-4"><Btn type="submit" variant="primary">Enregistrer</Btn><Btn onClick={onClose}>Annuler</Btn></div>
      </form>
    </Card>
  )
}

export default function HabitsPanel() {
  const { db, update } = useDb()
  const today = todayStr()
  const [editing, setEditing] = useState<Quest | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [error, setError] = useState('')
  const set = (id: string, patch: (q: Quest) => Quest) => update((d) => ({ ...d, quests: d.quests.map((q) => (q.id === id ? patch(q) : q)) }))

  const live = db.quests.filter((q) => q.status !== 'archived' && (q.freq ? true : q.active))
  const upcoming = live.filter((q) => upcomingStart(q, today)).sort((a, b) => upcomingStart(a, today)!.localeCompare(upcomingStart(b, today)!))
  const shown = live.filter((q) => !upcomingStart(q, today))
  // Une quête de l'ancienne formule, retirée, garde son XP mais ne revient pas dans les archives.
  const archived = db.quests.filter((q) => q.status === 'archived')

  const toggleTop = (q: Quest) => {
    if (q.top3 !== today && top3Count(db, today) >= 3) return setError('Le Top 3 est complet : retire un élément d’abord.')
    setError('')
    set(q.id, (x) => ({ ...x, top3: x.top3 === today ? undefined : today }))
  }

  const row = (q: Quest) => {
    const freq = q.freq ?? 'daily'
    const r = RHYTHMS.find((x) => x.id === freq)!
    const active = isActive(q, today)
    const on = isChecked(db, q, today)
    const auto = isAutoDone(db, q, today)
    const value = valueOn(db, q, today)
    const run = streak(db, q, today)
    const done = progress(db, q, today)
    const unit = q.unit === 'min' ? 'min' : 'fois'
    return (
      <li key={q.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
        {/* Valeur explicite : rejouée après une synchro, elle ne s'inverse pas. */}
        <CheckBox on={on} color={q.color} label={q.title} onClick={() => { if (!auto && active) { const v = on ? 0 : checkValue(q); set(q.id, (x) => withValue(x, today, v)) } }} />
        <div className={`min-w-[10rem] flex-1 ${active ? '' : 'opacity-50'}`}>
          <p className={`text-sm ${on && freq === 'daily' ? 'line-through opacity-60' : ''}`}>{q.title}</p>
          <p className="muted text-xs">
            {freq === 'daily' ? `${q.target ?? 1} ${unit} par jour${q.unit === 'min' && threshold(q) < (q.target ?? 1) ? ` · ${threshold(q)} les jours chargés` : ''}` : `${fmt(done, 0)} / ${q.target} ${unit} ${r.now}`}
            {q.status === 'paused' ? ' · en pause, série gelée' : !active ? ' · hors période' : ''}
            {auto ? ` · validée par ${AUTO[q.auto!].toLowerCase()}` : ''}
            {q.note ? ` · ${q.note}` : ''}
          </p>
        </div>
        {q.unit === 'min' && active && (
          <div className="w-20"><NumField value={value || undefined} placeholder="min" onCommit={(v) => set(q.id, (x) => withValue(x, today, v ?? 0))} /></div>
        )}
        {freq !== 'daily' && q.unit !== 'min' && !q.auto && active && (
          <Counter count={done} target={q.target ?? 1} label={q.title} onStep={(delta) => set(q.id, (x) => bumpDay(x, today, delta))} />
        )}
        <span className="flex w-16 items-center justify-end gap-1 text-xs tabular-nums" title="Série"><Flame size={13} className={run ? 'text-amber-500' : 'muted'} />{run} {r.unit}</span>
        <button className={`${iconBtn} ${q.top3 === today ? '!text-amber-500' : ''}`} aria-pressed={q.top3 === today} aria-label={`Top 3 : ${q.title}`} title="Mettre dans le Top 3 du jour" onClick={() => toggleTop(q)}><Star size={14} /></button>
        <button className={iconBtn} aria-label={`Modifier ${q.title}`} title="Modifier" onClick={() => setEditing(q)}><Pencil size={14} /></button>
        <button className={iconBtn} aria-label={q.status === 'paused' ? `Reprendre ${q.title}` : `Mettre en pause ${q.title}`} title={q.status === 'paused' ? 'Reprendre' : 'Pause'}
          onClick={() => set(q.id, (x) => withStatus({ ...x, freq: x.freq ?? 'daily', periods: x.periods ?? [{ start: x.createdAt ?? today }] }, x.status === 'paused' ? 'active' : 'paused', today))}>
          {q.status === 'paused' ? <Play size={14} /> : <Pause size={14} />}
        </button>
        <button className={iconBtn} aria-label={`Archiver ${q.title}`} title="Archiver" onClick={() => set(q.id, (x) => withStatus(x, 'archived', today))}><Archive size={14} /></button>
      </li>
    )
  }

  return (
    <>
      {editing && <HabitForm key={editing.id} quest={editing} onClose={() => setEditing(null)} />}
      {error && <p role="alert" className="text-sm text-amber-700 dark:text-amber-300">{error}</p>}
      {!live.length && <Card><Empty>Aucune quête pour l’instant. Crée-en une, ou importe tes habitudes depuis Système › Science & données.</Empty></Card>}
      {RHYTHMS.map((r) => {
        const list = shown.filter((q) => (q.freq ?? 'daily') === r.id)
        if (!list.length) return null
        const counted = list.filter((q) => q.status !== 'paused')
        return (
          <Card key={r.id} title={`Quêtes ${r.label.toLowerCase()}`} action={<span className="muted text-xs">{counted.filter((q) => (r.id === 'daily' ? isChecked(db, q, today) : progress(db, q, today) >= (q.target ?? 1))).length} / {counted.length} {r.now}</span>}>
            <ul className="divide-y divide-[color:var(--border-soft)]">{list.map(row)}</ul>
          </Card>
        )
      })}
      <div className="flex flex-wrap items-center gap-2">
        <Btn onClick={() => setEditing(newHabit(today))}><Plus size={14} /> Nouvelle quête</Btn>
        {archived.length > 0 && <Btn onClick={() => setShowArchived(!showArchived)}><Archive size={14} /> Archives ({archived.length})</Btn>}
      </div>
      {showArchived && (
        <Card>
          {archived.map((q) => (
            <div key={q.id} className="flex items-center justify-between py-1 text-sm">{q.title}<Btn onClick={() => set(q.id, (x) => withStatus(x, 'active', today))}><ArchiveRestore size={14} /> Restaurer</Btn></div>
          ))}
        </Card>
      )}
      {upcoming.length > 0 && (
        <Card title="Bientôt débloquées">
          <ul className="space-y-1">
            {upcoming.map((q) => (
              <li key={q.id} className="flex items-center gap-2 text-sm">
                <span className="h-2 w-2 rounded-full" style={{ background: q.color }} />
                <span className="flex-1">{q.title}</span>
                <span className="muted text-xs">dès le {fmtShort(upcomingStart(q, today)!)} {upcomingStart(q, today)!.slice(0, 4)}</span>
                <button className={iconBtn} aria-label={`Modifier ${q.title}`} onClick={() => setEditing(q)}><Pencil size={14} /></button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  )
}
