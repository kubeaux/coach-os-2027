// Double silhouette avant / arrière. Toujours sombre, dans les deux thèmes, pour que les muscles « s'allument ».
import { useMemo, useState } from 'react'
import { ArrowDownRight, ArrowUpRight, Minus, X } from 'lucide-react'
import { useDb } from '../lib/store'
import { addDays, fmtShort, todayStr } from '../lib/dates'
import { fmt } from '../lib/calc'
import { MUSCLE_LABEL, linkedExercises, muscleSets, weeklyTargets, type MuscleId } from '../lib/muscles'
import { RANKS, RANK_COLOR, UNRANKED_COLOR, muscleRanks } from '../lib/RankEngine'

// Moitié gauche de chaque forme (l'autre est son miroir), dans un repère 200 × 420.
const BODY =
  'M100 50 L91 50 L90 60 C80 66 64 66 55 76 C46 86 46 104 44 120 C42 134 38 146 36 160 C33 178 28 196 26 214 C24 226 28 234 34 232 C40 228 40 218 42 210 C48 192 54 176 56 162 C60 148 62 132 66 118 C68 140 74 158 74 174 C74 188 68 200 68 214 C66 244 68 272 74 300 C76 310 74 318 72 330 C70 352 76 372 78 392 C78 402 70 408 72 412 L90 412 C94 408 90 398 90 390 C92 368 96 346 94 326 C93 316 93 308 94 300 C97 272 99 244 100 222 Z'
const FOREARM = 'M44 157 C50 155 55 160 53 170 C49 184 44 198 40 210 C36 213 31 212 31 208 C33 190 38 170 44 157 Z'

const FRONT: [MuscleId, string][] = [
  ['traps', 'M92 53 C90 62 82 66 72 70 L94 70 Z'],
  ['side_delts', 'M68 72 C56 74 49 84 49 100 C50 106 53 108 56 106 C56 92 60 80 68 72 Z'],
  ['front_delts', 'M70 73 C62 78 57 90 57 105 C64 104 72 94 78 74 Z'],
  ['chest_upper', 'M80 73 C88 72 96 73 99 75 L99 92 C88 90 78 92 68 98 C71 86 75 78 80 73 Z'],
  ['chest', 'M99 94 L99 120 C90 126 76 124 68 114 C66 108 66 104 68 100 C78 94 89 92 99 94 Z'],
  ['biceps', 'M54 109 C60 106 66 108 65 116 C62 132 59 146 54 154 C48 156 44 150 45 142 C46 130 49 117 54 109 Z'],
  ['forearms', FOREARM],
  ['abs', 'M99 127 L86 129 C82 146 82 172 86 190 C90 198 95 202 99 204 Z'],
  ['quads', 'M72 212 C80 208 92 220 97 232 C96 256 94 280 90 298 C84 304 78 302 75 294 C70 268 69 236 72 212 Z'],
  ['calves', 'M75 320 C82 316 90 320 92 330 C93 346 89 364 86 380 L81 380 C76 362 72 340 75 320 Z'],
]
const BACK: [MuscleId, string][] = [
  ['traps', 'M99 52 L93 53 C91 64 80 68 68 72 C80 77 92 92 99 122 Z'],
  ['side_delts', 'M66 74 C55 76 49 86 49 102 C52 108 55 108 57 104 C57 90 60 80 66 74 Z'],
  ['rear_delts', 'M68 75 C62 80 58 90 58 104 C66 103 76 94 82 82 C78 78 73 76 68 75 Z'],
  ['upper_back', 'M83 86 C78 96 68 104 66 112 C68 134 76 148 86 156 L98 141 L98 126 C94 108 90 94 83 86 Z'],
  ['lower_back', 'M99 145 L87 160 C84 174 82 188 84 196 L99 200 Z'],
  ['triceps', 'M55 108 C62 104 67 110 65 120 C62 134 59 146 54 155 C47 156 44 148 46 138 C47 126 50 115 55 108 Z'],
  ['forearms', FOREARM],
  ['glutes', 'M99 203 L82 201 C72 206 68 220 71 234 C78 244 92 244 99 236 Z'],
  ['hamstrings', 'M72 247 C80 250 92 248 97 244 C96 264 94 282 90 300 C85 304 79 302 76 296 C72 282 71 264 72 247 Z'],
  ['calves', 'M74 318 C80 310 92 314 93 328 C94 344 90 356 86 366 L81 380 L78 364 C72 352 71 334 74 318 Z'],
]

const PERIODS = [
  { days: 7, label: '7 jours' },
  { days: 30, label: '30 jours' },
  { days: 365, label: '365 jours' },
]

/** gris → bleu → or selon séries réalisées / cible. */
function heat(ratio: number): string {
  if (ratio <= 0) return UNRANKED_COLOR
  const stops = [
    [0, [58, 68, 88]],
    [0.55, [56, 189, 248]],
    [1, [245, 158, 11]],
  ] as const
  const r = Math.min(1, ratio)
  const i = r <= 0.55 ? 0 : 1
  const [a, from] = stops[i]
  const [b, to] = stops[i + 1]
  const k = (r - a) / (b - a)
  return `rgb(${from.map((c, j) => Math.round(c + (to[j] - c) * k)).join(',')})`
}

function Trend({ now, before }: { now: number; before: number }) {
  if (!before) return null
  const d = now - before
  const Icon = d > 0 ? ArrowUpRight : d < 0 ? ArrowDownRight : Minus
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs ${d > 0 ? 'text-emerald-500' : d < 0 ? 'text-rose-500' : 'opacity-60'}`} title="Par rapport à la période précédente">
      <Icon size={13} />
      {d > 0 ? '+' : ''}
      {fmt(d, 1)}
    </span>
  )
}

function Figure({ title, shapes, color, glow, selected, onSelect }: { title: string; shapes: [MuscleId, string][]; color: (m: MuscleId) => string; glow: (m: MuscleId) => boolean; selected: MuscleId | null; onSelect: (m: MuscleId) => void }) {
  const mirror = 'translate(200 0) scale(-1 1)'
  return (
    <figure className="min-w-0 flex-1">
      <svg viewBox="0 0 200 420" className="mx-auto h-auto w-full max-w-[230px]" role="group" aria-label={`Silhouette ${title}`}>
        <g fill="#151A24" stroke="#39445A" strokeWidth="1">
          <circle cx="100" cy="30" r="18" />
          <path d={BODY} />
          <path d={BODY} transform={mirror} />
        </g>
        {shapes.map(([m, d]) => (
          <g
            key={m}
            role="button"
            tabIndex={0}
            aria-label={MUSCLE_LABEL[m]}
            aria-pressed={selected === m}
            className="cursor-pointer outline-none hover:brightness-125 focus-visible:brightness-150"
            fill={color(m)}
            stroke={selected === m ? '#FFFFFF' : '#0B0F17'}
            strokeWidth={selected === m ? 1.6 : 0.8}
            style={glow(m) ? { filter: `drop-shadow(0 0 4px ${color(m)})` } : undefined}
            onClick={() => onSelect(m)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onSelect(m)
              }
            }}
          >
            <title>{MUSCLE_LABEL[m]}</title>
            <path d={d} />
            <path d={d} transform={mirror} />
          </g>
        ))}
      </svg>
      <figcaption className="mt-1 text-center text-[11px] tracking-widest text-white/50 uppercase">{title}</figcaption>
    </figure>
  )
}

const chip = (on: boolean) => `rounded-full px-3 py-1 text-xs font-medium ${on ? 'bg-white text-[#0B0F17]' : 'text-white/70 hover:bg-white/10'}`

export default function MuscleBodyMap({ compact, onOpen }: { compact?: boolean; onOpen?: () => void }) {
  const { db } = useDb()
  const today = todayStr()
  const [days, setDays] = useState(7)
  const [view, setView] = useState<'volume' | 'rang'>('volume')
  const [selected, setSelected] = useState<MuscleId | null>(null)

  const now = useMemo(() => muscleSets(db, today, days), [db, today, days])
  const before = useMemo(() => muscleSets(db, addDays(today, -days), days), [db, today, days])
  const targets = useMemo(() => weeklyTargets(db), [db])
  const ranks = useMemo(() => muscleRanks(db, today), [db, today])

  const target = (m: MuscleId) => (targets[m].sets * days) / 7
  const color = (m: MuscleId) => {
    if (view === 'volume') return heat(now[m] / target(m))
    const r = ranks[m].rank
    return r ? RANK_COLOR[r] : UNRANKED_COLOR
  }
  const glow = (m: MuscleId) => (view === 'volume' ? now[m] / target(m) >= 0.55 : ranks[m].rank !== null && ranks[m].rank !== 'E')
  const worked = (Object.keys(now) as MuscleId[]).filter((m) => now[m] > 0 || before[m] > 0).sort((a, b) => now[b] - now[a])
  const select = (m: MuscleId) => (compact ? onOpen?.() : setSelected(m))

  const figures = (
    <div className="flex items-start justify-center gap-2 sm:gap-6">
      <Figure title="Avant" shapes={FRONT} color={color} glow={glow} selected={selected} onSelect={select} />
      <Figure title="Arrière" shapes={BACK} color={color} glow={glow} selected={selected} onSelect={select} />
    </div>
  )

  if (compact) return <div className="rounded-3xl bg-[#0B0F17] p-4 text-white">{figures}</div>

  const sel = selected ? ranks[selected] : null
  const exercises = selected ? linkedExercises(db, selected, today) : []

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
      <section className="rounded-3xl bg-[#0B0F17] p-4 text-white sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-1" role="group" aria-label="Période">
            {PERIODS.map((p) => (
              <button key={p.days} className={chip(days === p.days)} aria-pressed={days === p.days} onClick={() => setDays(p.days)}>{p.label}</button>
            ))}
          </div>
          <div className="flex gap-1" role="group" aria-label="Vue">
            <button className={chip(view === 'volume')} aria-pressed={view === 'volume'} onClick={() => setView('volume')}>Volume / Charge</button>
            <button className={chip(view === 'rang')} aria-pressed={view === 'rang'} onClick={() => setView('rang')}>Rang</button>
          </div>
        </div>
        {figures}
        {view === 'rang' ? (
          <>
            <ul className="mt-4 flex flex-wrap justify-center gap-x-3 gap-y-1 text-xs text-white/70">
              {RANKS.map((r) => (
                <li key={r} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: RANK_COLOR[r] }} />{r}</li>
              ))}
              <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full border border-white/30" style={{ background: UNRANKED_COLOR }} />Non classé</li>
            </ul>
            <p className="mt-2 text-center text-xs text-white/50">Le rang ne dépend pas de la période. Sans test de force, il est provisoire et basé sur le volume des 4 dernières semaines.</p>
          </>
        ) : (
          <div className="mx-auto mt-4 max-w-xs text-xs text-white/60">
            <div className="h-2 rounded-full" style={{ background: `linear-gradient(90deg, ${heat(0.01)}, ${heat(0.55)}, ${heat(1)})` }} />
            <div className="mt-1 flex justify-between"><span>peu</span><span>cible atteinte</span></div>
          </div>
        )}
      </section>

      <aside className="card-paper h-fit p-4" aria-live="polite">
        {!selected || !sel ? (
          <>
            <h3 className="font-editorial text-xl">Muscles travaillés</h3>
            <p className="muted mb-3 text-xs">Clique un muscle pour le détail.</p>
            {worked.length === 0 && <p className="muted text-sm">Aucune série effective sur cette période. La carte s’allume dès ta première séance enregistrée.</p>}
            <ul className="space-y-1">
              {worked.map((m) => (
                <li key={m}>
                  <button className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-sm hover:bg-black/5 dark:hover:bg-white/10" onClick={() => setSelected(m)}>
                    <span>{MUSCLE_LABEL[m]}</span>
                    <span className="flex items-center gap-2"><Trend now={now[m]} before={before[m]} /><b>{fmt(now[m], 1)}</b></span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-editorial text-2xl leading-none">{MUSCLE_LABEL[selected]}</h3>
              <button onClick={() => setSelected(null)} aria-label="Fermer le détail" className="rounded-lg p-1 hover:bg-black/5 dark:hover:bg-white/10"><X size={16} /></button>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="font-editorial text-4xl">{fmt(now[selected], 1)}</span>
              <span className="muted text-sm">/ {fmt(target(selected), 0)} séries effectives</span>
              <Trend now={now[selected]} before={before[selected]} />
            </div>
            <p className="muted text-xs">
              {targets[selected].planned ? 'Cible issue de ton programme.' : 'Muscle hors programme : repère de 8 séries par semaine.'} Secondaire = ½ série.
            </p>
            <div>
              <p className="text-sm font-semibold">
                Rang <span style={{ color: sel.rank ? RANK_COLOR[sel.rank] : undefined }}>{sel.rank ?? 'non classé'}</span>
                {sel.basis === 'volume' && <span className="muted font-normal"> · provisoire (volume)</span>}
                {sel.basis === 'force' && <span className="muted font-normal"> · {sel.status?.test.label}</span>}
              </p>
              {sel.next && <p className="mt-1 text-sm">Pour le rang <b>{sel.next.rank}</b> : {sel.next.text}</p>}
              {sel.basis !== 'force' && sel.tests.length > 0 && <p className="muted mt-1 text-xs">Pour un rang de force, ajoute un checkpoint : {sel.tests.map((t) => t.label).join(', ')}.</p>}
            </div>
            <div>
              <p className="mb-1 text-sm font-semibold">Exercices liés</p>
              {exercises.length === 0 && <p className="muted text-sm">Aucune série enregistrée pour ce muscle.</p>}
              <ul className="space-y-1.5">
                {exercises.slice(0, 6).map((e) => (
                  <li key={e.name} className="text-sm">
                    <div>{e.name}{e.weight < 1 && <span className="muted text-xs"> (secondaire)</span>}</div>
                    <div className="muted text-xs">e1RM {fmt(e.last, 1)} kg le {fmtShort(e.lastDate)} · record {fmt(e.record, 1)} kg le {fmtShort(e.recordDate)}</div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </aside>
    </div>
  )
}
