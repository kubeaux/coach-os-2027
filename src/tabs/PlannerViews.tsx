// Objectifs 2027, Calendrier et Vision Board.
import { useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ImagePlus, Plus, Trash2, X } from 'lucide-react'
import type { Goal2027, Polaroid } from '../types'
import { useDb } from '../lib/store'
import { classeLibreFunds } from '../lib/classeLibre'
import { WEEK_TYPES, currentQuarter, hasFlorent, quarterBadge, weekType } from '../lib/schedule'
import QuarterCard from '../components/QuarterCard'
import type { WeekType } from '../types'
import { deleteFile, uploadImage } from '../lib/api'
import { MONTHS, WEEKDAYS, addDays, daysInMonth, fmtLong, todayStr, weekdayOf } from '../lib/dates'
import { clamp, fmt, goalValue, logsOn, mondayOf, uid } from '../lib/calc'
import { Alert, Bar, Btn, Card, Empty, Field, NumField, PageTitle, inputCls } from '../components/ui'

// ---------- Objectifs ----------
function Goal({ goal }: { goal: Goal2027 }) {
  const { db, update } = useDb()
  const [step, setStep] = useState('')
  const set = (patch: (g: Goal2027) => Partial<Goal2027>) => update((d) => ({ ...d, goals2027: d.goals2027.map((g) => (g.id === goal.id ? { ...g, ...patch(g) } : g)) }))
  const steps = goal.steps ?? []
  const computed = !steps.length && !!goal.auto
  const current = goalValue(db, goal)
  const value = steps.length ? steps.filter((s) => s.done).length : current
  const target = steps.length || goal.target
  return (
    <Card
      title={goal.title}
      action={<button aria-label={`Supprimer l’objectif ${goal.title}`} className="rounded-lg p-1 hover:bg-black/5 dark:hover:bg-white/10" onClick={() => window.confirm('Supprimer cet objectif ?') && update((d) => ({ ...d, goals2027: d.goals2027.filter((g) => g.id !== goal.id) }))}><Trash2 size={14} /></button>}
    >
      <div className="flex items-baseline justify-between text-sm">
        <span className="font-editorial text-3xl">{value === null ? '—' : fmt(value, 1)} / {fmt(target, 1)}</span>
        <span className="muted">{steps.length ? 'étapes' : goal.unit}</span>
      </div>
      {goal.auto === 'weight' && computed ? (
        <p className="muted text-sm">{value === null ? 'Aucune pesée enregistrée.' : `Écart avec la cible : ${fmt(Math.abs(target - value), 1)} ${goal.unit}`}</p>
      ) : (
        <Bar value={value ?? 0} max={target} tone="blue" />
      )}
      {computed && <p className="muted mt-1 text-xs">{goal.auto === 'savings' ? classeLibreFunds(db).unknown ? 'Calculé : comptes sans risque. Budget moto à renseigner dans Finances.' : 'Calculé : comptes sans risque, moto déduite si non payée.' : 'Calculé : dernière pesée.'}</p>}
      {goal.note && <p className="muted mt-2 text-xs">{goal.note}</p>}
      {!steps.length && !goal.auto && (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Field label="Actuel"><NumField value={goal.current} onCommit={(v) => set(() => ({ current: v ?? 0 }))} /></Field>
          <Field label="Cible"><NumField value={goal.target} onCommit={(v) => { if (v && v > 0) set(() => ({ target: v })) }} /></Field>
        </div>
      )}
      <ul className="mt-2 space-y-1">
        {steps.map((s) => (
          <li key={s.id} className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-sky-500" checked={s.done} aria-label={s.title} onChange={(e) => { const done = e.target.checked; set((g) => ({ steps: (g.steps ?? []).map((x) => (x.id === s.id ? { ...x, done } : x)) })) }} />
            <span className={`flex-1 ${s.done ? 'line-through opacity-60' : ''}`}>{s.title}</span>
            <button aria-label={`Retirer l’étape ${s.title}`} onClick={() => set((g) => ({ steps: (g.steps ?? []).filter((x) => x.id !== s.id) }))}><X size={13} /></button>
          </li>
        ))}
      </ul>
      <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); const title = step.trim(); if (title) set((g) => ({ steps: [...(g.steps ?? []), { id: uid(), title, done: false }] })); setStep('') }}>
        <input className={inputCls} value={step} onChange={(e) => setStep(e.target.value)} placeholder="Ajouter une sous-étape" aria-label={`Nouvelle étape de ${goal.title}`} maxLength={120} />
        <Btn type="submit" aria-label="Ajouter l’étape"><Plus size={14} /></Btn>
      </form>
    </Card>
  )
}

export function GoalsView() {
  const { db, update } = useDb()
  const [title, setTitle] = useState('')
  return (
    <div className="space-y-4">
      <PageTitle title="Objectifs 2027" subtitle="Découpe chaque objectif en étapes : la jauge suit." />
      <QuarterCard />
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const t = title.trim(); if (t) update((d) => ({ ...d, goals2027: [...d.goals2027, { id: uid(), title: t, current: 0, target: 1, unit: '', note: '' }] })); setTitle('') }}>
        <input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Nouvel objectif" aria-label="Nouvel objectif" maxLength={120} />
        <Btn type="submit" variant="primary">Créer</Btn>
      </form>
      {!db.goals2027.length && <Empty>Aucun objectif. Tu peux aussi importer ceux de ton ancien planner dans Système › Science & données.</Empty>}
      <div className="grid items-start gap-4 lg:grid-cols-2">{db.goals2027.map((g) => <Goal key={g.id} goal={g} />)}</div>
    </div>
  )
}

// ---------- Calendrier ----------
interface Item {
  label: string
  tone: string
}

export function CalendarView() {
  const { db, update } = useDb()
  const today = todayStr()
  const [mode, setMode] = useState<'semaine' | 'mois'>('semaine')
  const [anchor, setAnchor] = useState(today)
  const [picked, setPicked] = useState(today)

  const itemsOf = (date: string): Item[] => [
    ...db.tasks.filter((t) => (t.done ? t.doneAt === date : t.dueDate === date)).map((t) => ({ label: `${t.done ? '✓ ' : ''}${t.dueTime ? `${t.dueTime} ` : ''}${t.title}`, tone: 'bg-sky-500' })),
    // Une échéance sur plusieurs jours couvre toute sa période.
    ...db.studies.filter((s) => date >= (s.start ?? s.due) && date <= s.due).map((s) => ({ label: s.title + (s.indicative ? ' (dates indicatives)' : ''), tone: 'bg-violet-500' })),
    ...(hasFlorent(db, date) ? [{ label: 'Cours Florent 19h30', tone: 'bg-fuchsia-500' }] : []),
    ...db.actingLab.castings.filter((c) => c.date === date).map((c) => ({ label: `Audition : ${c.project || 'sans titre'}`, tone: 'bg-rose-500' })),
    ...db.contentPipeline.items.filter((c) => c.date === date).map((c) => ({ label: `Contenu : ${c.title}`, tone: 'bg-amber-500' })),
    ...logsOn(db, date).map((l) => ({ label: `✓ Séance ${l.sessionName}`, tone: 'bg-emerald-500' })),
  ]

  const [y, m] = anchor.split('-').map(Number)
  const first = mode === 'mois' ? `${anchor.slice(0, 8)}01` : anchor
  const start = mondayOf(first)
  const count = mode === 'semaine' ? 7 : Math.ceil((weekdayOf(first) - 1 + daysInMonth(y, m - 1)) / 7) * 7
  const days = Array.from({ length: count }, (_, i) => addDays(start, i))
  const shownCount = mode === 'semaine' ? 6 : 2
  const move = (dir: number) => {
    if (mode === 'semaine') return setAnchor(addDays(anchor, 7 * dir))
    const d = new Date(y, m - 1 + dir, 1)
    setAnchor(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`)
  }
  const title = mode === 'mois' ? `${MONTHS[m - 1]} ${y}` : `Semaine du ${fmtLong(start)}`

  return (
    <div className="space-y-4">
      <PageTitle title="Calendrier" subtitle={quarterBadge(currentQuarter(today))} />
      <Card
        title={title}
        action={
          <div className="flex gap-1">
            {(['semaine', 'mois'] as const).map((x) => <Btn key={x} variant={mode === x ? 'primary' : 'soft'} aria-pressed={mode === x} onClick={() => setMode(x)}>{x === 'semaine' ? 'Semaine' : 'Mois'}</Btn>)}
            <Btn aria-label="Précédent" onClick={() => move(-1)}><ChevronLeft size={15} /></Btn>
            <Btn aria-label="Suivant" onClick={() => move(1)}><ChevronRight size={15} /></Btn>
          </div>
        }
      >
        <div className="muted mb-2 flex flex-wrap items-center gap-3 text-xs">
          {Object.entries(WEEK_TYPES).filter(([k]) => k !== 'aucun').map(([k, v]) => <span key={k} className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: v.color }} />{v.label}</span>)}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {WEEKDAYS.map((d) => <div key={d} className="muted text-center text-xs">{d.slice(0, 3)}</div>)}
          {days.map((d) => {
            const items = itemsOf(d)
            const out = mode === 'mois' && d.slice(0, 7) !== anchor.slice(0, 7)
            const type = weekType(db, mondayOf(d))
            return (
              <button
                key={d} onClick={() => setPicked(d)} aria-label={`${fmtLong(d)}, ${type === 'aucun' ? '' : `semaine ${WEEK_TYPES[type].label.toLowerCase()}, `}${items.length} élément(s)`} aria-pressed={picked === d}
                style={type === 'aucun' ? undefined : { background: `${WEEK_TYPES[type].color}22`, borderTopColor: WEEK_TYPES[type].color, borderTopWidth: 3 }}
                className={`flex min-w-0 flex-col gap-0.5 rounded-xl border p-1.5 text-left ${mode === 'semaine' ? 'min-h-40' : 'min-h-20'} ${picked === d ? 'border-sky-500' : 'border-[color:var(--border-soft)]'} ${out ? 'opacity-40' : ''}`}
              >
                <span className={`text-xs ${d === today ? 'font-bold text-sky-600 dark:text-sky-300' : 'muted'}`}>{Number(d.slice(8))}</span>
                {items.slice(0, shownCount).map((it, i) => (
                  <span key={i} className="flex min-w-0 items-center gap-1 text-[11px] leading-tight"><span className={`h-1.5 w-1.5 shrink-0 rounded-full ${it.tone}`} /><span className="truncate">{it.label}</span></span>
                ))}
                {items.length > shownCount && <span className="muted text-[11px]">+{items.length - shownCount}</span>}
              </button>
            )
          })}
        </div>
      </Card>
      <Card title={fmtLong(picked)}>
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <Field label="Type de cette semaine">
            <select
              className={inputCls} value={db.weekTypes[mondayOf(picked)] ?? ''}
              onChange={(e) => {
                const value = e.target.value as WeekType | ''
                const monday = mondayOf(picked)
                update((d) => {
                  const weekTypes = { ...d.weekTypes }
                  if (value) weekTypes[monday] = value
                  else delete weekTypes[monday]
                  return { ...d, weekTypes }
                })
              }}
            >
              <option value="">Automatique (alternance 3 / 3)</option>
              {Object.entries(WEEK_TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </Field>
          <Field label="Alternance : lundi du prochain bloc">
            <input type="date" className={inputCls} key={db.schedule.nextBlockStart} defaultValue={db.schedule.nextBlockStart}
              onBlur={(e) => { const v = e.target.value; const nextBlockStart = v ? mondayOf(v) : ''; if (nextBlockStart !== db.schedule.nextBlockStart) update((d) => ({ ...d, schedule: { ...d.schedule, nextBlockStart } })) }} />
          </Field>
          <Field label="Ce bloc est">
            <select className={inputCls} value={db.schedule.nextBlockType} onChange={(e) => { const nextBlockType = e.target.value as 'cours' | 'entreprise'; update((d) => ({ ...d, schedule: { ...d.schedule, nextBlockType } })) }}>
              <option value="cours">En cours</option><option value="entreprise">En entreprise</option>
            </select>
          </Field>
        </div>
        {itemsOf(picked).length === 0 ? <p className="muted text-sm">Rien ce jour-là.</p> : (
          <ul className="space-y-1">{itemsOf(picked).map((it, i) => <li key={i} className="flex items-center gap-2 text-sm"><span className={`h-2 w-2 rounded-full ${it.tone}`} />{it.label}</li>)}</ul>
        )}
      </Card>
    </div>
  )
}

// ---------- Vision Board ----------
function Photo({ p, board, onTop }: { p: Polaroid; board: React.RefObject<HTMLDivElement | null>; onTop: number }) {
  const { update } = useDb()
  const [drag, setDrag] = useState<{ x: number; y: number; dx: number; dy: number } | null>(null)
  const set = (patch: Partial<Polaroid>) => update((d) => ({ ...d, visionBoard: d.visionBoard.map((v) => (v.id === p.id ? { ...v, ...patch } : v)) }))
  const pos = drag ?? p
  const at = (e: React.PointerEvent, dx: number, dy: number) => {
    const r = board.current!.getBoundingClientRect()
    return { x: clamp(((e.clientX - dx - r.left) / r.width) * 100, 0, 82), y: clamp(((e.clientY - dy - r.top) / r.height) * 100, 0, 70), dx, dy }
  }
  return (
    <figure className="absolute w-40 rounded-md bg-white p-2 pb-1 shadow-xl sm:w-48" style={{ left: `${pos.x}%`, top: `${pos.y}%`, transform: `rotate(${p.rot}deg)`, zIndex: drag ? onTop + 1 : p.z }}>
      {/* La position n'est enregistrée qu'au relâchement. */}
      <img
        src={p.src} alt={p.caption || 'Image du Vision Board'} draggable={false}
        className="aspect-square w-full cursor-grab touch-none rounded-sm object-cover select-none active:cursor-grabbing"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          const r = e.currentTarget.parentElement!.getBoundingClientRect()
          setDrag({ x: p.x, y: p.y, dx: e.clientX - r.left, dy: e.clientY - r.top })
        }}
        onPointerMove={(e) => drag && setDrag(at(e, drag.dx, drag.dy))}
        onPointerUp={() => {
          if (drag && (drag.x !== p.x || drag.y !== p.y)) set({ x: drag.x, y: drag.y, z: onTop + 1 })
          setDrag(null)
        }}
      />
      <figcaption className="flex items-center gap-1">
        <input className="w-full bg-transparent py-1 text-center text-xs text-slate-900 outline-none" defaultValue={p.caption} aria-label="Légende" placeholder="Légende" maxLength={60} onBlur={(e) => e.target.value !== p.caption && set({ caption: e.target.value })} />
        <button
          aria-label="Retirer l’image" className="text-slate-400 hover:text-rose-600"
          onClick={() => {
            if (!window.confirm('Retirer cette image du Vision Board ?')) return
            update((d) => ({ ...d, visionBoard: d.visionBoard.filter((v) => v.id !== p.id) }))
            void deleteFile(p.src)
          }}
        ><Trash2 size={13} /></button>
      </figcaption>
    </figure>
  )
}

export function VisionView() {
  const { db, update } = useDb()
  const board = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const top = Math.max(0, ...db.visionBoard.map((v) => v.z))
  const add = async (files: File[]) => {
    setError('')
    let n = db.visionBoard.length
    for (const file of files) {
      try {
        const src = await uploadImage('vision', file)
        const i = n++
        update((d) => ({ ...d, visionBoard: [...d.visionBoard, { id: uid(), src, caption: '', x: 4 + (i % 4) * 22, y: 6 + (Math.floor(i / 4) % 3) * 30, rot: ((i * 7) % 9) - 4, z: top + i + 1, color: '#38BDF8' }] }))
      } catch (e) {
        setError((e as Error).message)
      }
    }
  }
  return (
    <div className="space-y-4">
      <PageTitle title="Vision Board" subtitle="Dépose des images, puis place-les à la souris." />
      <Btn variant="primary" onClick={() => input.current?.click()}><ImagePlus size={15} /> Ajouter des images</Btn>
      <input ref={input} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; void add(files) }} />
      {error && <Alert tone="red">{error}</Alert>}
      <div
        ref={board} className="relative h-[36rem] overflow-hidden rounded-3xl border border-dashed border-[color:var(--border-soft)] bg-[#0B0F17]"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); void add([...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'))) }}
      >
        {!db.visionBoard.length && <p className="absolute inset-0 flex items-center justify-center text-sm text-white/50">Glisse des images ici.</p>}
        {db.visionBoard.map((p) => <Photo key={p.id} p={p} board={board} onTop={top} />)}
      </div>
    </div>
  )
}
