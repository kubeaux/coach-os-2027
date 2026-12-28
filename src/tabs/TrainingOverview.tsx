import { useRef, useState, type CSSProperties } from 'react'
import { ArrowRight, ArrowUpRight, Camera, Check, ImageOff, Loader2, Plus, Trash2 } from 'lucide-react'
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { Milestone, TabId } from '../types'
import { useDb } from '../lib/store'
import { patchDaily } from '../lib/actions'
import { deleteFile, uploadImage } from '../lib/api'
import { MONTHS_SHORT, WEEKDAYS, addDays, daysInMonth, diffDays, fmtLong, parse, todayStr, weekdayOf } from '../lib/dates'
import {
  KIND_COLOR, MOBILITY_ITEMS, acwr, analyzeLog, blockEnd, clamp, dailyOf, dayTonnage, findTemplate, fmt, isFocused, logHardSets, logSetCount, logTonnage,
  logsOn, logsSorted, mondayOf, planForDate, sessionKind, targetRir, uid, upcomingPlan, weekOf,
  type Kind, type PlanItem,
} from '../lib/calc'
import { ChartTip } from '../components/ChartTip'
import { Badge, Btn, Card, Empty, Field, Modal, inputCls } from '../components/ui'

const DAY3 = ['LUN', 'MAR', 'MER', 'JEU', 'VEN', 'SAM', 'DIM']
const MUTED = { color: 'var(--muted)' }

/** « Aujourd'hui », « Demain » ou « mer. 30 ». */
function dayLabel(date: string, today: string): string {
  const n = diffDays(today, date)
  if (n === 0) return 'Aujourd’hui'
  if (n === 1) return 'Demain'
  return `${WEEKDAYS[weekdayOf(date) - 1].slice(0, 3).toLowerCase()}. ${parse(date).getDate()}`
}

function KindDot({ kind, size = 10 }: { kind: Kind; size?: number }) {
  return <span className="inline-block shrink-0 rounded-full" style={{ width: size, height: size, background: KIND_COLOR[kind] }} aria-hidden="true" />
}

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return <span className="text-xs" style={MUTED}>1ʳᵉ séance de ce type</span>
  const w = 120
  const h = 36
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const pts = values.map((v, i) => [(i / (values.length - 1)) * (w - 8) + 4, h - 6 - ((v - min) / span) * (h - 12)] as const)
  const last = pts[pts.length - 1]
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`Tonnage des ${values.length} dernières séances de ce type : de ${fmt(values[0], 0)} à ${fmt(values[values.length - 1], 0)} kg`}>
      <polyline points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke="#4E7E56" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last[0]} cy={last[1]} r="3.5" fill="#4E7E56" />
    </svg>
  )
}

type TonRow = { date: string; label: string; tonnage: number; sets: number; names: string }

// ---------- Progression : états des cellules ----------
type CatId = 'muscu' | 'focus' | 'cardio' | 'mobilite'
type CellState = 'done' | 'partial' | 'missed' | 'planned' | 'none'
const CATS: { id: CatId; label: string; color: string }[] = [
  { id: 'muscu', label: 'Muscu', color: '#4E7E56' },
  { id: 'focus', label: 'Focus', color: '#D48436' },
  { id: 'cardio', label: 'Cardio', color: '#C95B6E' },
  { id: 'mobilite', label: 'Mobilité', color: '#8A877C' },
]

export default function TrainingOverview({ goLive, goTab }: { goLive: (id: string) => void; goTab: (t: TabId) => void }) {
  const { db, update } = useDb()
  const { settings, program } = db
  const today = todayStr()
  const week = weekOf(today, settings.blockStart)
  const end = blockEnd(settings.blockStart, settings.blockWeeks)
  const rir = targetRir(week)
  const [days, setDays] = useState<7 | 14>(7)
  const [period, setPeriod] = useState<'semaine' | 'mois' | 'total'>('semaine')
  const [msModal, setMsModal] = useState(false)
  const [heroBusy, setHeroBusy] = useState(false)
  const [heroErr, setHeroErr] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  // ---------- Données communes ----------
  const upcoming = upcomingPlan(db, today, 14)
  const nextMuscu = upcoming.find((p) => p.type === 'muscu')
  const todayItems = planForDate(db, today)
  const todayMuscu = todayItems.find((p) => p.type === 'muscu')
  const charge = acwr(db, today)

  // ---------- Tonnage & charge ----------
  const tonData: TonRow[] = Array.from({ length: days }, (_, i) => {
    const date = addDays(today, -(days - 1 - i))
    const logs = logsOn(db, date)
    return {
      date,
      label: days === 7 ? WEEKDAYS[weekdayOf(date) - 1].slice(0, 1) : String(parse(date).getDate()),
      tonnage: Math.round(dayTonnage(db, date)),
      sets: logs.reduce((a, l) => a + logHardSets(l), 0),
      names: logs.map((l) => l.sessionName).join(' + '),
    }
  })
  const tonTotal = tonData.reduce((a, r) => a + r.tonnage, 0)
  const setsTotal = tonData.reduce((a, r) => a + r.sets, 0)

  // ---------- Mobilité du jour ----------
  const mobDone = dailyOf(db, today).mobility ?? []
  const toggleMob = (id: string) =>
    update((x) => {
      const cur = dailyOf(x, today).mobility ?? []
      return patchDaily(x, today, { mobility: cur.includes(id) ? cur.filter((m) => m !== id) : [...cur, id] })
    })

  // ---------- Carte héros ----------
  const onHeroFile = async (file: File | undefined) => {
    if (!file) return
    setHeroErr('')
    if (!file.type.startsWith('image/')) {
      setHeroErr('Choisis un fichier image (JPEG, PNG, WebP).')
      return
    }
    setHeroBusy(true)
    try {
      const url = await uploadImage('photo', file)
      const old = settings.heroImage
      update((x) => ({ ...x, settings: { ...x.settings, heroImage: url } }))
      if (old && old !== url) void deleteFile(old)
    } catch (e) {
      setHeroErr((e as Error).message)
    } finally {
      setHeroBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }
  const removeHero = () => {
    const old = settings.heroImage
    update((x) => ({ ...x, settings: { ...x.settings, heroImage: undefined } }))
    if (old) void deleteFile(old)
  }

  // ---------- Échéances ----------
  const lastPhoto = [...db.photoSets].map((p) => p.date).sort().pop()
  type Deadline = { id: string; title: string; targetDate: string; startDate: string; category: string; custom: boolean }
  const photoTarget = lastPhoto ? addDays(lastPhoto, 14) : settings.blockStart > today ? settings.blockStart : today
  const deadlines: Deadline[] = [
    { id: 'auto-bloc', title: 'Fin du bloc', targetDate: end, startDate: settings.blockStart, category: 'Bloc', custom: false },
    {
      id: 'auto-photo', title: lastPhoto ? 'Bilan photo 14 jours' : 'Bilan photo de départ', targetDate: photoTarget,
      startDate: lastPhoto ?? addDays(photoTarget, -14), category: 'Photos', custom: false,
    },
    ...db.milestones.map((m) => ({ id: m.id, title: m.title, targetDate: m.targetDate, startDate: m.startDate, category: m.category, custom: true })),
  ].sort((a, b) => a.targetDate.localeCompare(b.targetDate))
  const progressOf = (dl: Deadline) => clamp(Math.round((diffDays(dl.startDate, today) / Math.max(1, diffDays(dl.startDate, dl.targetDate))) * 100), 0, 100)
  const featured = deadlines.find((x) => x.targetDate >= today) ?? deadlines[0]
  const featuredLeft = featured ? diffDays(today, featured.targetDate) : 0
  const remainText = (n: number) => (n < 0 ? `en retard de ${-n} j` : n === 0 ? 'aujourd’hui' : n < 14 ? `dans ${n} j` : `dans ${Math.ceil(n / 7)} sem.`)

  // ---------- Séance du jour (3 phases) ----------
  const focusItem: PlanItem | undefined = todayMuscu ?? nextMuscu
  const focusIsToday = !!todayMuscu
  const condToday = todayItems.filter((p) => p.type === 'cond')
  const condEntryId = (p: PlanItem) => `plan-${p.cond!.id}`
  const condDone = (p: PlanItem) => (dailyOf(db, today).cardio ?? []).some((c) => c.id === condEntryId(p))
  const toggleCond = (p: PlanItem) =>
    update((x) => {
      const cur = dailyOf(x, today).cardio ?? []
      const has = cur.some((c) => c.id === condEntryId(p))
      return patchDaily(x, today, {
        cardio: has ? cur.filter((c) => c.id !== condEntryId(p)) : [...cur, { id: condEntryId(p), type: p.cond!.type, minutes: p.cond!.minutes, intensity: p.cond!.intensity }],
      })
    })
  const warmupZones = focusItem?.session
    ? focusItem.session.group === 'Bas du corps'
      ? MOBILITY_ITEMS.filter((m) => ['echauffement', 'hanches', 'dos'].includes(m.id))
      : focusItem.session.group === 'Haut du corps'
        ? MOBILITY_ITEMS.filter((m) => ['echauffement', 'epaules'].includes(m.id))
        : MOBILITY_ITEMS.filter((m) => ['echauffement', 'epaules', 'hanches'].includes(m.id))
    : []

  // ---------- Ruban semaine ----------
  const mon = mondayOf(today)
  const ribbon = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(mon, i)
    return { date, i, items: planForDate(db, date) }
  })

  // ---------- Progression (matrice) ----------
  const periodDates = (): string[][] => {
    if (period === 'semaine') return Array.from({ length: 7 }, (_, i) => [addDays(mon, i)])
    if (period === 'mois') {
      const d = parse(today)
      const first = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
      return Array.from({ length: daysInMonth(d.getFullYear(), d.getMonth()) }, (_, i) => [addDays(first, i)])
    }
    return Array.from({ length: settings.blockWeeks }, (_, w) => Array.from({ length: 7 }, (_, i) => addDays(settings.blockStart, w * 7 + i)))
  }
  const groups = periodDates()
  const dayInfo = (cat: CatId, date: string) => {
    const s = db.program.splits[program.split]?.find((x) => x.weekdays.includes(weekdayOf(date)))
    const logs = logsOn(db, date)
    if (cat === 'muscu') return { planned: !!s, done: logs.length > 0 }
    if (cat === 'focus') {
      const doneFocus = logs.some((l) => {
        const tpl = findTemplate(db, l.sessionId)
        return !!tpl && tpl.exercises.some((e) => isFocused(e, program.focus))
      })
      return { planned: !!s && sessionKind(s, program.focus) === 'Focus', done: doneFocus }
    }
    if (cat === 'cardio') {
      return { planned: program.conditioning.some((c) => c.weekday === weekdayOf(date)), done: (dailyOf(db, date).cardio?.length ?? 0) > 0 }
    }
    return { planned: false, done: (dailyOf(db, date).mobility?.length ?? 0) > 0 }
  }
  const groupState = (cat: CatId, dates: string[]): CellState => {
    const infos = dates.map((d) => ({ d, ...dayInfo(cat, d) }))
    const D = infos.filter((i) => i.done).length
    const missed = infos.filter((i) => i.planned && !i.done && i.d < today).length
    const pending = infos.filter((i) => i.planned && !i.done && i.d >= today).length
    if (cat === 'mobilite' && dates.length > 1) return D >= Math.ceil(dates.length * 0.7) ? 'done' : D > 0 ? 'partial' : 'none'
    if (D > 0) return missed + pending === 0 ? 'done' : 'partial'
    if (missed > 0) return 'missed'
    if (pending > 0) return 'planned'
    return 'none'
  }
  // % des séances complétées (muscu + cardio prévus, jusqu'à aujourd'hui ; la journée en cours ne compte que si elle est faite)
  const flat = groups.flat()
  let plannedN = 0
  let doneN = 0
  for (const d of flat) {
    if (d > today) continue
    for (const cat of ['muscu', 'cardio'] as CatId[]) {
      const inf = dayInfo(cat, d)
      if (inf.planned && (d < today || inf.done)) {
        plannedN++
        if (inf.done) doneN++
      }
    }
  }
  const pctDone = plannedN > 0 ? Math.round((doneN / plannedN) * 100) : null
  const cellSize = period === 'mois' ? 'h-5 w-5' : 'h-7 w-7'
  const cellStyle = (state: CellState, color: string): CSSProperties => {
    if (state === 'done') return { background: color }
    if (state === 'partial') return { background: color, opacity: 0.45 }
    if (state === 'missed') return { border: '2px solid rgba(201,91,110,0.7)' }
    if (state === 'planned') return { border: `1.5px dashed ${color}` }
    return {}
  }
  const cellName = (g: string[], i: number) =>
    period === 'total' ? `Semaine ${i + 1}` : period === 'mois' ? fmtLong(g[0]) : `${WEEKDAYS[weekdayOf(g[0]) - 1]} ${parse(g[0]).getDate()}`
  const STATE_TXT: Record<CellState, string> = { done: 'fait', partial: 'partiel', missed: 'manqué', planned: 'prévu', none: 'rien de prévu' }

  // ---------- Dernières séances ----------
  const recent = logsSorted(db).filter((l) => logSetCount(l) > 0).slice(-3).reverse()

  // ---------- Actions ----------
  const open = (p: PlanItem) => (p.type === 'muscu' && p.session ? goLive(p.session.id) : goTab('recovery'))
  const mainBtn = (() => {
    if (db.live) return { label: 'Reprendre · marquer terminée', run: () => goLive(db.live!.sessionId), disabled: false }
    if (focusItem && focusIsToday && focusItem.done) return { label: 'Séance terminée', run: () => undefined, disabled: true }
    if (focusItem?.session && focusIsToday) return { label: 'Démarrer la séance', run: () => goLive(focusItem.session!.id), disabled: false }
    if (condToday.length > 0 && !focusItem?.session) {
      const p = condToday.find((c) => !condDone(c))
      return p ? { label: 'Marquer terminée', run: () => toggleCond(p), disabled: false } : { label: 'Terminée', run: () => undefined, disabled: true }
    }
    if (focusItem?.session) return { label: 'Démarrer la prochaine séance', run: () => goLive(focusItem.session!.id), disabled: false }
    return { label: 'Aucune séance prévue', run: () => undefined, disabled: true }
  })()

  const saveMilestone = (title: string, targetDate: string, category: string) => {
    const m: Milestone = { id: uid(), title: title.trim(), targetDate, startDate: today, category, progressPct: 0 }
    update((x) => ({ ...x, milestones: [...x.milestones, m] }))
  }

  const ringColor = 'text-[#1C3426] dark:text-[#74A87F]'
  const ringR = 52
  const ringC = 2 * Math.PI * ringR
  const featPct = featured ? progressOf(featured) : 0

  return (
    <div className="space-y-4">
      {/* ===== Rangée supérieure : 3 colonnes ===== */}
      <div className="grid gap-4 lg:grid-cols-3">
        {/* Gauche */}
        <div className="flex flex-col gap-4">
          <Card
            title="Tonnage & Charge"
            action={
              <div className="inline-flex rounded-full bg-black/[0.05] p-0.5 dark:bg-white/10" role="group" aria-label="Période">
                {([7, 14] as const).map((n) => (
                  <button key={n} onClick={() => setDays(n)} aria-pressed={days === n} className={`rounded-full px-3 py-1 text-xs font-semibold ${days === n ? 'bg-[#181A18] text-white dark:bg-[#F3F1EC] dark:text-[#181A18]' : ''}`} style={days === n ? undefined : MUTED}>
                    {n} j
                  </button>
                ))}
              </div>
            }
          >
            <div className="flex items-baseline gap-2">
              <span className="font-editorial text-5xl leading-none">{fmt(tonTotal, 0)}</span>
              <span className="text-sm" style={MUTED}>kg soulevés</span>
            </div>
            <div className="mt-1 flex flex-wrap gap-x-3 text-xs" style={MUTED}>
              <span>{setsTotal} séries dures</span>
              <span>{charge.ratio !== null ? `Charge ${fmt(charge.ratio, 2)} · ${charge.label}` : charge.label}</span>
            </div>
            {tonTotal > 0 ? (
              <div className="mt-3 h-40 w-full" role="img" aria-label={`Tonnage par jour sur ${days} jours`}>
                <ResponsiveContainer>
                  <BarChart data={tonData} margin={{ top: 6, right: 0, bottom: 0, left: 0 }}>
                    <defs>
                      <linearGradient id="tonnage-wine" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#E07C93" />
                        <stop offset="100%" stopColor="#7A2B45" />
                      </linearGradient>
                    </defs>
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--muted)' }} axisLine={false} tickLine={false} interval={0} />
                    <YAxis hide domain={[0, 'dataMax']} />
                    <Tooltip
                      cursor={{ fill: 'rgba(201,91,110,0.10)' }}
                      content={(p) => (
                        <ChartTip<TonRow>
                          {...p}
                          render={(r) => (
                            <>
                              <div className="mb-1 text-xs font-semibold tracking-wide uppercase">{fmtLong(r.date)}</div>
                              <div className="flex items-baseline justify-between gap-4"><span>Tonnage</span><b className="tabular-nums text-lg">{fmt(r.tonnage, 0)} kg</b></div>
                              <div className="flex items-baseline justify-between gap-4"><span>Séries dures</span><b className="tabular-nums">{r.sets}</b></div>
                              {r.names && <div className="mt-1 text-xs opacity-70">{r.names}</div>}
                            </>
                          )}
                        />
                      )}
                    />
                    <Bar dataKey="tonnage" fill="url(#tonnage-wine)" radius={[8, 8, 8, 8]} maxBarSize={days === 7 ? 28 : 16} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="mt-3"><Empty>Aucune séance enregistrée sur {days} jours. Le graphique apparaît dès ta première séance.</Empty></div>
            )}
          </Card>

          <Card title="Mobilité & Échauffement" action={<Badge tone={mobDone.length === MOBILITY_ITEMS.length ? 'green' : 'slate'}>{mobDone.length} / {MOBILITY_ITEMS.length}</Badge>}>
            <ul className="space-y-1.5">
              {MOBILITY_ITEMS.map((m) => {
                const on = mobDone.includes(m.id)
                return (
                  <li key={m.id}>
                    <label className={`flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-sm ${on ? 'tint-sage' : 'hover:bg-black/[0.03] dark:hover:bg-white/[0.05]'}`}>
                      <input type="checkbox" checked={on} onChange={() => toggleMob(m.id)} className="h-4 w-4 shrink-0 accent-[#1C3426] dark:accent-[#74A87F]" />
                      <span className="flex-1">{m.label}</span>
                      <span className="text-xs" style={MUTED}>{m.detail}</span>
                    </label>
                  </li>
                )
              })}
            </ul>
          </Card>
        </div>

        {/* Centre : Planning */}
        <section className="card-obsidian flex flex-col p-5" aria-label="Planning">
          <div className="flex items-center justify-between">
            <h2 className="font-editorial text-[1.35rem] leading-tight">Planning</h2>
            <span className="text-xs" style={MUTED}>14 prochains jours</span>
          </div>
          {upcoming.length === 0 ? (
            <p className="mt-4 text-sm" style={MUTED}>Rien de planifié. Ajoute une séance ou du conditionnement dans le programme ci-dessous.</p>
          ) : (
            <ul className="mt-3 space-y-1.5">
              {upcoming.slice(0, 6).map((p) => (
                <li key={p.key}>
                  <button
                    onClick={() => open(p)}
                    className="flex w-full items-center gap-3 rounded-2xl bg-white/[0.05] px-3.5 py-3 text-left hover:bg-white/[0.1]"
                    aria-label={`${p.title}, ${dayLabel(p.date, today)}${p.type === 'muscu' ? ' — ouvrir la Séance Live' : ' — ouvrir Corps et Récup'}`}
                  >
                    <KindDot kind={p.kind} size={12} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{p.title}</span>
                      <span className="block truncate text-xs" style={MUTED}>
                        {p.type === 'muscu' ? `${p.exos} exos · ~${p.minutes} min` : `${p.minutes} min · ${p.kind}`}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-xs font-medium">{dayLabel(p.date, today)}</span>
                      <span className="mt-0.5 inline-block rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold">{p.effort}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-auto flex flex-wrap gap-x-4 gap-y-1 pt-4 text-[11px]" style={MUTED}>
            {(['Force', 'Focus', 'Cardio', 'Récup'] as Kind[]).map((k) => (
              <span key={k} className="inline-flex items-center gap-1.5"><KindDot kind={k} size={8} />{k}</span>
            ))}
          </div>
        </section>

        {/* Droite : Carte héros */}
        <section
          className="relative flex min-h-[420px] flex-col justify-between overflow-hidden rounded-[22px] border border-[color:var(--border-soft)] p-5 text-[#F4F1EA]"
          style={{ background: 'linear-gradient(160deg, #2A4D36 0%, #1C3426 45%, #0E1A12 100%)' }}
          aria-label="Prochaine séance"
        >
          {settings.heroImage && (
            <>
              <img src={settings.heroImage} alt="" className="absolute inset-0 h-full w-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0E1A12] via-[#0E1A12]/55 to-[#0E1A12]/25" />
            </>
          )}
          {!settings.heroImage && (
            <svg className="absolute -right-10 -bottom-10 opacity-[0.12]" width="320" height="320" viewBox="0 0 320 320" aria-hidden="true">
              <circle cx="160" cy="160" r="150" fill="none" stroke="#F4F1EA" strokeWidth="1.5" />
              <circle cx="160" cy="160" r="110" fill="none" stroke="#F4F1EA" strokeWidth="1.5" />
              <circle cx="160" cy="160" r="70" fill="none" stroke="#F4F1EA" strokeWidth="1.5" />
            </svg>
          )}
          <div className="relative flex items-start justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {focusItem?.session ? (
                <>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-xs font-semibold backdrop-blur"><KindDot kind={focusItem.kind} size={8} />{focusItem.kind}</span>
                  <span className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-semibold backdrop-blur">~{focusItem.minutes} min</span>
                  <span className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-semibold backdrop-blur">{focusItem.exos} exos</span>
                </>
              ) : (
                <span className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-semibold backdrop-blur">Aucune séance prévue</span>
              )}
            </div>
            <div className="flex shrink-0 gap-1.5">
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => void onHeroFile(e.target.files?.[0])} aria-label="Choisir une image pour la carte" />
              <button onClick={() => fileRef.current?.click()} disabled={heroBusy} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 backdrop-blur hover:bg-white/25 disabled:opacity-60" aria-label={settings.heroImage ? 'Changer l’image de la carte' : 'Ajouter une image à la carte'} title="Image de la carte">
                {heroBusy ? <Loader2 size={16} className="animate-spin" /> : <Camera size={16} />}
              </button>
              {settings.heroImage && (
                <button onClick={removeHero} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 backdrop-blur hover:bg-white/25" aria-label="Retirer l’image de la carte" title="Retirer l’image">
                  <ImageOff size={16} />
                </button>
              )}
            </div>
          </div>
          <div className="relative">
            {heroErr && <p className="mb-2 rounded-xl bg-black/40 px-3 py-2 text-xs" role="alert">{heroErr}</p>}
            <p className="text-sm opacity-80">{focusItem ? (db.live ? 'Séance en cours' : focusIsToday ? 'Aujourd’hui' : dayLabel(focusItem.date, today)) : 'Prochaine séance'}</p>
            <div className="flex items-end justify-between gap-3">
              <h2 className="font-editorial text-5xl leading-[0.98] sm:text-6xl">{focusItem ? focusItem.title : 'Repos'}</h2>
              {focusItem?.session && (
                <button
                  onClick={() => goLive(focusItem.session!.id)}
                  className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[#F4F1EA] text-[#1C3426] shadow-lg hover:scale-105"
                  aria-label={`Démarrer ${focusItem.title}`}
                >
                  <ArrowUpRight size={26} />
                </button>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* ===== Rangée centrale : Échéances + Séance du jour ===== */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)]">
        <Card title="Échéances à venir">
          {featured && (
            <div className="flex items-center gap-4">
              <svg width="124" height="124" viewBox="0 0 124 124" className={`shrink-0 ${ringColor}`} role="img" aria-label={`${featured.title} : ${featPct} %`}>
                <circle cx="62" cy="62" r={ringR} fill="none" stroke="currentColor" strokeOpacity="0.12" strokeWidth="10" />
                <circle cx="62" cy="62" r={ringR} fill="none" stroke="currentColor" strokeWidth="10" strokeLinecap="round" strokeDasharray={ringC} strokeDashoffset={ringC * (1 - featPct / 100)} transform="rotate(-90 62 62)" />
                <text x="62" y="70" textAnchor="middle" className="font-editorial" fontSize="30" fill="var(--ink)">{featPct} %</text>
              </svg>
              <div className="min-w-0">
                <div className="text-xs font-semibold tracking-wide uppercase" style={MUTED}>{featured.category}</div>
                <div className="font-editorial text-2xl leading-tight">{featured.title}</div>
                <div className="mt-1 text-sm" style={MUTED}>{fmtLong(featured.targetDate)} · {remainText(featuredLeft)}</div>
                {featured.id === 'auto-bloc' && week === 0 && <div className="mt-1 text-xs" style={MUTED}>Le bloc démarre {fmtLong(settings.blockStart)}.</div>}
              </div>
            </div>
          )}
          {deadlines.filter((x) => x.id !== featured?.id).length > 0 && (
            <ul className="mt-4 space-y-1.5 border-t border-[color:var(--border-soft)] pt-3">
              {deadlines.filter((x) => x.id !== featured?.id).map((dl) => (
                <li key={dl.id} className="flex items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">{dl.title}</span>
                  <span className="shrink-0 text-xs" style={MUTED}>{MONTHS_SHORT[parse(dl.targetDate).getMonth()]} {parse(dl.targetDate).getDate()} · {remainText(diffDays(today, dl.targetDate))}</span>
                  {dl.custom && (
                    <button onClick={() => update((x) => ({ ...x, milestones: x.milestones.filter((m) => m.id !== dl.id) }))} className="shrink-0 rounded-lg p-1 hover:text-rose-600" style={MUTED} aria-label={`Supprimer l’échéance ${dl.title}`}>
                      <Trash2 size={14} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <Btn className="mt-4 w-full" onClick={() => setMsModal(true)}><Plus size={16} /> Ajouter une échéance</Btn>
        </Card>

        <section className="card-paper p-5" aria-label="Séance du jour">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-editorial text-[1.35rem] leading-tight">
              {focusItem && !focusIsToday ? 'Prochaine séance' : 'Séance du jour'}
              {focusItem && <span className="ml-2 text-base" style={MUTED}>· {focusItem.title}</span>}
            </h2>
            {focusItem && <Badge tone="blue">RIR cible {rir.label}</Badge>}
          </div>
          {focusItem?.session ? (
            <div className="space-y-2.5">
              <div className="tint-stone p-3.5">
                <div className="flex items-center gap-2 text-sm font-semibold"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#1C3426] text-xs text-[#F4F1EA]">1</span>Échauffement<span className="ml-auto text-xs font-normal" style={MUTED}>~8 min</span></div>
                <ul className="mt-1.5 space-y-0.5 pl-8 text-sm" style={MUTED}>
                  {warmupZones.map((m) => <li key={m.id}>{m.label} · {m.detail}</li>)}
                  <li>2 séries d’approche légères sur « {focusItem.session.exercises[0]?.name} »</li>
                </ul>
              </div>
              <div className="tint-sage p-3.5">
                <div className="flex items-center gap-2 text-sm font-semibold"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#1C3426] text-xs text-[#F4F1EA]">2</span>Corps de séance<span className="ml-auto text-xs font-normal" style={MUTED}>{focusItem.sets} séries</span></div>
                <ul className="mt-1.5 grid gap-x-6 gap-y-0.5 pl-8 text-sm sm:grid-cols-2">
                  {focusItem.session.exercises.map((e) => (
                    <li key={e.id} className="flex items-baseline justify-between gap-2">
                      <span className="truncate">{e.name}{isFocused(e, program.focus) && <span className="ml-1 text-[10px] font-bold text-[#D48436]">+VOL</span>}</span>
                      <span className="shrink-0 text-xs font-semibold tabular-nums">{e.sets} × {e.repMin}–{e.repMax}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="tint-amber p-3.5">
                <div className="flex items-center gap-2 text-sm font-semibold"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#1C3426] text-xs text-[#F4F1EA]">3</span>Retour au calme / Finisher</div>
                <div className="mt-1.5 space-y-1 pl-8 text-sm">
                  {condToday.length > 0 ? (
                    condToday.map((p) => (
                      <div key={p.key} className="flex items-center justify-between gap-2">
                        <span>{p.title} · {p.minutes} min · {p.effort}</span>
                        <button onClick={() => toggleCond(p)} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${condDone(p) ? 'bg-[#1C3426] text-[#F4F1EA]' : 'bg-black/[0.06] dark:bg-white/10'}`} aria-pressed={condDone(p)}>
                          <Check size={12} />{condDone(p) ? 'Fait' : 'Marquer fait'}
                        </button>
                      </div>
                    ))
                  ) : (
                    <p style={MUTED}>5 min de marche lente, étirements doux des muscles travaillés, respiration calme.</p>
                  )}
                </div>
              </div>
            </div>
          ) : condToday.length > 0 ? (
            <div className="tint-amber space-y-1.5 p-3.5 text-sm">
              <div className="font-semibold">Pas de muscu aujourd’hui : conditionnement prévu</div>
              {condToday.map((p) => <div key={p.key}>{p.title} · {p.minutes} min · {p.effort}</div>)}
            </div>
          ) : (
            <Empty>Jour de repos et aucune séance à venir. Ajoute-en une dans le programme ci-dessous.</Empty>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Btn variant="primary" className="flex-1 py-3 text-base sm:flex-none sm:px-8" disabled={mainBtn.disabled} onClick={mainBtn.run}>
              {mainBtn.disabled ? <Check size={18} /> : <ArrowRight size={18} />} {mainBtn.label}
            </Btn>
            {focusItem?.done && focusItem.session && !db.live && (
              <button onClick={() => goLive(focusItem.session!.id)} className="text-sm font-medium underline underline-offset-2" style={MUTED}>Refaire la séance</button>
            )}
          </div>
        </section>
      </div>

      {/* ===== Ruban semaine ===== */}
      <section aria-label="Ruban de la semaine">
        <h2 className="font-editorial mb-2 text-[1.35rem] leading-tight">Cette semaine</h2>
        <div className="no-scrollbar -mx-3 flex gap-2 overflow-x-auto px-3 pb-1 sm:mx-0 sm:px-0">
          {ribbon.map(({ date, i, items }) => {
            const isToday = date === today
            const clickable = date >= today && items.some((p) => !p.done)
            const first = items.find((p) => !p.done) ?? items[0]
            const cls = `card-paper flex min-h-[132px] min-w-[7.4rem] flex-1 flex-col p-3 text-left ${isToday ? '!border-[#1C3426] ring-2 ring-[#1C3426] dark:!border-[#74A87F] dark:ring-[#74A87F]' : ''}`
            const body = (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold tracking-wider">{DAY3[i]}</span>
                  <span className="text-xs tabular-nums" style={MUTED}>{parse(date).getDate()}</span>
                </div>
                {isToday && <span className="mt-1 w-fit rounded-full bg-[#1C3426] px-2 py-0.5 text-[9px] font-bold tracking-wider text-[#F4F1EA] dark:bg-[#74A87F] dark:text-[#10170F]">AUJOURD’HUI</span>}
                <div className="mt-2 flex-1 space-y-1.5">
                  {items.length === 0 ? (
                    <div className="text-sm" style={MUTED}>Repos</div>
                  ) : (
                    items.map((p) => (
                      <div key={p.key}>
                        <div className="flex items-center gap-1.5 text-sm leading-tight font-semibold"><KindDot kind={p.kind} size={8} /><span className="truncate">{p.title}</span>{p.done && <Check size={12} className="shrink-0 text-[#4E7E56]" aria-label="terminée" />}</div>
                        <div className="pl-3.5 text-xs" style={MUTED}>
                          {p.type === 'muscu' ? (p.done ? `${fmt(dayTonnage(db, p.date), 0)} kg` : `~${p.minutes} min`) : `${p.minutes} min`}
                        </div>
                      </div>
                    ))
                  )}
                </div>
                {first && <span className="mt-2 w-fit rounded-full bg-black/[0.06] px-2 py-0.5 text-[10px] font-semibold dark:bg-white/10">{first.effort}</span>}
              </>
            )
            return clickable && first ? (
              <button key={date} onClick={() => open(first)} className={cls} aria-label={`${WEEKDAYS[i]} : ${items.map((p) => p.title).join(', ')}`}>{body}</button>
            ) : (
              <div key={date} className={cls}>{body}</div>
            )
          })}
        </div>
      </section>

      {/* ===== Progression ===== */}
      <Card
        title="Progression"
        action={
          <div className="inline-flex rounded-full bg-black/[0.05] p-0.5 dark:bg-white/10" role="tablist" aria-label="Période de progression">
            {(['semaine', 'mois', 'total'] as const).map((k) => (
              <button key={k} role="tab" aria-selected={period === k} onClick={() => setPeriod(k)} className={`rounded-full px-3 py-1 text-xs font-semibold ${period === k ? 'bg-[#181A18] text-white dark:bg-[#F3F1EC] dark:text-[#181A18]' : ''}`} style={period === k ? undefined : MUTED}>
                {k === 'semaine' ? 'Semaine' : k === 'mois' ? 'Mois' : 'Total'}
              </button>
            ))}
          </div>
        }
      >
        <div className="mb-4 flex items-baseline gap-2">
          <span className="font-editorial text-5xl leading-none">{pctDone === null ? '—' : `${pctDone} %`}</span>
          <span className="text-sm" style={MUTED}>{pctDone === null ? 'aucune séance prévue jusqu’ici' : `des séances complétées (${doneN} sur ${plannedN})`}</span>
        </div>
        <div className="space-y-3">
          {CATS.map((c) => (
            <div key={c.id} className="flex items-center gap-3">
              <div className="w-16 shrink-0 text-xs font-semibold sm:w-20 sm:text-sm">{c.label}</div>
              <div className="flex flex-wrap gap-1.5">
                {groups.map((g, i) => {
                  const st = groupState(c.id, g)
                  return (
                    <span
                      key={g[0]}
                      title={`${cellName(g, i)} · ${c.label} · ${STATE_TXT[st]}`}
                      aria-label={`${cellName(g, i)}, ${c.label} : ${STATE_TXT[st]}`}
                      role="img"
                      className={`${cellSize} rounded-md ${st === 'none' ? 'bg-black/[0.06] dark:bg-white/[0.08]' : ''} ${g.includes(today) ? 'outline-2 outline-offset-2 outline-[color:var(--ink)]/50' : ''}`}
                      style={cellStyle(st, c.color)}
                    />
                  )
                })}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-[11px]" style={MUTED}>
          <span>{period === 'total' ? 'Une case = une semaine du bloc' : 'Une case = un jour'}</span>
          <span>■ fait</span><span>◧ partiel</span><span>▢ manqué (rose)</span><span>┄ prévu</span>
        </div>
      </Card>

      {/* ===== Comment tu as performé ===== */}
      <section aria-label="Comment tu as performé">
        <h2 className="font-editorial mb-2 text-[1.35rem] leading-tight">Comment tu as performé</h2>
        {recent.length === 0 ? (
          <Empty>Aucune séance terminée pour l’instant. Ta première apparaîtra ici avec son tonnage, ses séries dures et son analyse.</Empty>
        ) : (
          <div className="grid gap-3 lg:grid-cols-3">
            {recent.map((l) => {
              const a = analyzeLog(db, l)
              const hard = logHardSets(l)
              return (
                <article key={l.id} className="card-paper p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-base font-semibold">{l.sessionName}</div>
                      <div className="text-xs first-letter:uppercase" style={MUTED}>{fmtLong(l.date)}</div>
                    </div>
                    <Badge tone="green"><Check size={12} />Terminée</Badge>
                  </div>
                  <div className="mt-3 flex items-end justify-between gap-3">
                    <div>
                      <div className="font-editorial text-4xl leading-none">{fmt(logTonnage(l), 0)}<span className="text-lg"> kg</span></div>
                      <div className="mt-1 text-xs" style={MUTED}>{hard} série{hard > 1 ? 's' : ''} dure{hard > 1 ? 's' : ''} sur {logSetCount(l)}</div>
                    </div>
                    <Sparkline values={a.trend} />
                  </div>
                  <p className="mt-3 border-t border-[color:var(--border-soft)] pt-2.5 text-sm leading-snug">{a.text}</p>
                </article>
              )
            })}
          </div>
        )}
      </section>

      {msModal && <MilestoneModal today={today} onClose={() => setMsModal(false)} onSave={(t, d, c) => { saveMilestone(t, d, c); setMsModal(false) }} />}
    </div>
  )
}

function MilestoneModal({ today, onClose, onSave }: { today: string; onClose: () => void; onSave: (title: string, date: string, category: string) => void }) {
  const [title, setTitle] = useState('')
  const [date, setDate] = useState(addDays(today, 28))
  const [category, setCategory] = useState('Perso')
  const ok = title.trim().length > 0 && /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= today
  return (
    <Modal open title="Nouvelle échéance" onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (ok) onSave(title, date, category)
        }}
      >
        <Field label="Intitulé"><input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex. : Objectif 80 kg au développé couché" maxLength={80} autoFocus /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date visée"><input type="date" className={inputCls} value={date} min={today} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Catégorie">
            <select className={inputCls} value={category} onChange={(e) => setCategory(e.target.value)}>
              {['Perso', 'Poids', 'Force', 'Photos', 'Bloc'].map((c) => <option key={c}>{c}</option>)}
            </select>
          </Field>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">L’anneau de progression se remplit avec le temps qui passe entre aujourd’hui et la date visée.</p>
        <div className="flex justify-end gap-2">
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn variant="primary" disabled={!ok} onClick={() => ok && onSave(title, date, category)}>Ajouter</Btn>
        </div>
      </form>
    </Modal>
  )
}
