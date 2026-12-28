import type { ReactNode } from 'react'
import { Droplets, Flame, Footprints, Minus, Moon, Play, Plus, Sun, TriangleAlert } from 'lucide-react'
import type { TabId } from '../types'
import { useDb } from '../lib/store'
import { patchDaily } from '../lib/actions'
import { addDays, diffDays, fmtLong, todayStr } from '../lib/dates'
import {
  dailyOf, dayTotals, declineFlags, fmt, isFocused, nextSession, painAlerts, readiness, sessionForDate, stepsTarget, targetRir, weekOf, blockEnd,
} from '../lib/calc'
import { Alert, Badge, Bar, Btn, Card, NumField } from '../components/ui'

function Banner({ dark, children, onToggle }: { dark: boolean; children: ReactNode; onToggle: () => void }) {
  const stars = [[60, 30], [140, 70], [230, 24], [320, 60], [410, 28], [520, 52], [600, 22], [700, 64], [760, 34], [90, 110], [470, 100], [660, 120]]
  return (
    <div className="relative overflow-hidden rounded-3xl shadow-sm">
      <svg viewBox="0 0 800 230" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full" aria-hidden="true">
        <defs>
          <linearGradient id="sky-day" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#bae6fd" />
            <stop offset="1" stopColor="#f0f9ff" />
          </linearGradient>
          <linearGradient id="sky-night" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#0b1120" />
            <stop offset="1" stopColor="#1e293b" />
          </linearGradient>
        </defs>
        <rect width="800" height="230" fill={dark ? 'url(#sky-night)' : 'url(#sky-day)'} />
        {dark ? (
          <>
            {stars.map(([x, y], i) => (
              <circle key={i} cx={x} cy={y} r={i % 3 === 0 ? 2 : 1.2} fill="#f8fafc" opacity={0.85} />
            ))}
            <circle cx="680" cy="70" r="30" fill="#e2e8f0" />
            <circle cx="694" cy="60" r="27" fill="#0f172a" opacity="0.95" />
          </>
        ) : (
          <>
            <circle cx="680" cy="70" r="62" fill="#fde68a" opacity="0.35" />
            <circle cx="680" cy="70" r="34" fill="#fbbf24" />
            <ellipse cx="200" cy="60" rx="60" ry="16" fill="#fff" opacity="0.85" />
            <ellipse cx="240" cy="52" rx="40" ry="14" fill="#fff" opacity="0.85" />
            <ellipse cx="470" cy="100" rx="50" ry="12" fill="#fff" opacity="0.7" />
          </>
        )}
        <path d="M0 190 Q 150 140 300 175 T 600 160 T 800 180 V230 H0Z" fill={dark ? '#1e293b' : '#a7f3d0'} opacity="0.9" />
        <path d="M0 210 Q 200 175 400 200 T 800 195 V230 H0Z" fill={dark ? '#0f172a' : '#6ee7b7'} />
      </svg>
      <div className={`relative flex min-h-[190px] flex-col justify-between p-5 sm:p-6 ${dark ? 'text-white' : 'text-slate-900'}`}>
        {children}
        <button
          onClick={onToggle}
          className={`absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full backdrop-blur transition ${
            dark ? 'bg-white/15 text-amber-200 hover:bg-white/25' : 'bg-white/70 text-amber-600 hover:bg-white'
          }`}
          aria-label={dark ? 'Passer en mode jour' : 'Passer en mode nuit'}
          title={dark ? 'Mode jour' : 'Mode nuit'}
        >
          {dark ? <Sun size={20} /> : <Moon size={20} />}
        </button>
      </div>
    </div>
  )
}

function Ring({ value }: { value: number }) {
  const r = 46
  const c = 2 * Math.PI * r
  const color = value >= 75 ? '#10b981' : value >= 50 ? '#f59e0b' : '#f43f5e'
  return (
    <svg width="120" height="120" viewBox="0 0 120 120" role="img" aria-label={`Forme ${value} %`}>
      <circle cx="60" cy="60" r={r} fill="none" stroke="currentColor" className="text-slate-100 dark:text-slate-800" strokeWidth="10" />
      <circle
        cx="60" cy="60" r={r} fill="none" stroke={color} strokeWidth="10" strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - value / 100)} transform="rotate(-90 60 60)"
      />
      <text x="60" y="68" textAnchor="middle" fontSize="26" fontWeight="700" className="fill-slate-900 dark:fill-white">{value}%</text>
    </svg>
  )
}

export default function TodayTab({ goLive, goTab }: { goLive: (id: string) => void; goTab: (t: TabId) => void }) {
  const { db, update } = useDb()
  const { settings, program } = db
  const today = todayStr()
  const dark = settings.darkMode
  const week = weekOf(today, settings.blockStart)
  const toStart = diffDays(today, settings.blockStart)
  const ended = today > blockEnd(settings.blockStart, settings.blockWeeks)
  const d = dailyOf(db, today)
  const t = settings.targets

  const todaySession = sessionForDate(db, today)
  const next = todaySession ? { session: todaySession, date: today } : nextSession(db, addDays(today, 1))
  const session = todaySession ?? next?.session
  const alreadyDone = db.logs.some((l) => l.date === today && l.sessionId === todaySession?.id)
  const live = db.live

  const rd = readiness(db, today)
  const totals = dayTotals(db, today)
  const pains = painAlerts(db)
  const declines = declineFlags(db)
  const rir = targetRir(week)

  const weekLabel = ended
    ? 'Bloc terminé · bilan à faire'
    : week === 0
      ? `Le bloc démarre ${fmtLong(settings.blockStart)} (dans ${toStart} j)`
      : `Semaine ${week} / ${settings.blockWeeks}`

  const macro = (label: string, val: number, target: number, unit: string, big = false) => {
    const left = target - val
    const over = left < 0
    const tone = over ? 'red' : val / target > 0.9 ? 'green' : 'blue'
    return (
      <div key={label} className="rounded-2xl bg-slate-50 p-3.5 ring-1 ring-slate-100 dark:bg-slate-800/60 dark:ring-slate-700/60">
        <div className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">{label}</div>
        <div className="mt-1 flex items-baseline gap-1.5">
          <span className={`tabular-nums font-extrabold leading-none tracking-tight ${big ? 'text-4xl' : 'text-3xl'} ${over ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-white'}`}>
            {over ? '+' : ''}{fmt(Math.abs(left), 0)}
          </span>
          <span className="text-sm font-semibold text-slate-600 dark:text-slate-300">{unit}</span>
        </div>
        <div className={`mt-0.5 text-xs font-medium ${over ? 'text-rose-700 dark:text-rose-300' : 'text-slate-600 dark:text-slate-300'}`}>{over ? 'au-dessus de la cible' : 'restants'}</div>
        <div className="my-2"><Bar value={val} max={target} tone={tone} /></div>
        <div className="text-xs tabular-nums text-slate-600 dark:text-slate-300"><b className="text-slate-900 dark:text-white">{fmt(val, 0)}</b> / {fmt(target, 0)} {unit}</div>
      </div>
    )
  }

  const sessionSets = session ? session.exercises.reduce((s, e) => s + e.sets, 0) : 0
  const focusCount = session ? session.exercises.filter((e) => isFocused(e, program.focus)).length : 0
  const focusLabel = program.focus.length ? program.focus.join(' · ') : 'Aucun'

  return (
    <div className="space-y-4">
      <Banner dark={dark} onToggle={() => update((x) => ({ ...x, settings: { ...x.settings, darkMode: !dark } }))}>
        <div>
          <p className={`text-sm ${dark ? 'text-slate-300' : 'text-slate-700 dark:text-slate-300'}`}>{fmtLong(today)}</p>
          <h1 className="text-2xl font-bold sm:text-3xl">
            {dark ? 'Bonsoir' : 'Bonjour'} {settings.firstName || 'toi'}
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge tone="green" className="!bg-emerald-500/90 !text-white">
            <Flame size={12} /> {settings.phase}
          </Badge>
          <Badge tone="slate" className={dark ? '!bg-white/15 !text-white' : '!bg-white/80 !text-slate-700'}>{weekLabel}</Badge>
        </div>
      </Banner>

      {(pains.some((p) => p.twice) || declines.length >= 2) && (
        <div className="space-y-2">
          {pains.filter((p) => p.twice).map((p) => (
            <Alert key={p.name} tone="red">
              <b>Douleur deux séances de suite — {p.name}.</b> Arrête cet exercice et consulte un kiné avant de reprendre.
            </Alert>
          ))}
          {declines.length >= 2 && (
            <Alert tone="amber">
              <b>Performance en baisse sur 2 séances de suite</b> ({declines.slice(0, 3).join(', ')}). Pense à une semaine allégée : −40 % de volume.
            </Alert>
          )}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Séance du jour */}
        <Card title={todaySession ? 'Séance du jour' : 'Jour de repos'} icon={<Play size={16} className="text-emerald-600" />}>
          {session ? (
            <>
              {!todaySession && next && (
                <p className="mb-2 text-sm text-slate-600 dark:text-slate-400">Prochaine séance : {fmtLong(next.date)}</p>
              )}
              <div className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">{session.name}</div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                <Badge>{session.exercises.length} exercices</Badge>
                <Badge>{sessionSets} séries dures</Badge>
                <Badge tone="blue">RIR cible {rir.label}</Badge>
                <Badge tone={focusCount ? 'amber' : 'slate'}>Focus : {focusLabel}{focusCount ? ` · ${focusCount} exo` : ''}</Badge>
              </div>
              <ul className="mt-3 space-y-1 text-sm text-slate-600 dark:text-slate-300">
                {session.exercises.slice(0, 4).map((e) => (
                  <li key={e.id} className="flex items-center justify-between">
                    <span className="truncate font-medium text-slate-800 dark:text-slate-100">{e.name}</span>
                    <span className="ml-2 shrink-0 text-sm font-bold tabular-nums text-slate-900 dark:text-white">{e.sets} × {e.repMin}–{e.repMax}</span>
                  </li>
                ))}
                {session.exercises.length > 4 && <li className="text-xs text-slate-500 dark:text-slate-400">+ {session.exercises.length - 4} autres exercices</li>}
              </ul>
              <div className="mt-4 flex items-center gap-2">
                <Btn variant="primary" className="flex-1 py-3 text-base" onClick={() => goLive(session.id)}>
                  <Play size={16} />
                  {live ? 'Reprendre la séance' : alreadyDone ? 'Refaire la séance' : 'Démarrer'}
                </Btn>
              </div>
              {alreadyDone && <p className="mt-2 text-xs text-emerald-600">Séance déjà enregistrée aujourd’hui — bravo.</p>}
            </>
          ) : (
            <p className="text-sm text-slate-600 dark:text-slate-400">Aucune séance prévue. Profite de la récupération.</p>
          )}
        </Card>

        {/* Forme du jour (Readiness) */}
        <Card title="Forme du jour">
          <div className="flex items-center gap-4">
            {rd.score !== null ? <Ring value={rd.score} /> : (
              <div className="flex h-[120px] w-[120px] items-center justify-center rounded-full border-8 border-slate-100 text-sm text-slate-500 dark:text-slate-400 dark:border-slate-800">—</div>
            )}
            <div className="min-w-0 flex-1 text-sm">
              <div className="font-semibold">
                {rd.score === null ? 'Renseigne ta nuit pour calculer ta forme' : rd.score >= 75 ? 'Prêt à performer' : rd.score >= 50 ? 'Forme correcte' : 'Récupération prioritaire'}
              </div>
              <ul className="mt-1 space-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                {rd.parts.map((p) => (
                  <li key={p.label} className="flex justify-between gap-2"><span>{p.label}</span><span>{p.detail}</span></li>
                ))}
              </ul>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-[1fr_auto] items-end gap-3">
            <div>
              <div className="mb-1 text-xs font-medium text-slate-600 dark:text-slate-400">Comment te sens-tu ? (1 = épuisé · 5 = en forme)</div>
              <div className="flex gap-1.5">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    onClick={() => update((x) => patchDaily(x, today, { fatigue: n }))}
                    className={`h-9 flex-1 rounded-xl text-sm font-semibold transition ${
                      d.fatigue === n ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
            <div className="w-24">
              <div className="mb-1 text-xs font-medium text-slate-600 dark:text-slate-400">Sommeil (h)</div>
              <NumField value={d.sleep} step={0.25} placeholder="7,5" onCommit={(v) => update((x) => patchDaily(x, today, { sleep: v }))} />
            </div>
          </div>
          <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">Score calculé avec le sommeil, ta forme ressentie, l’hydratation et la tenue des calories (hier si aujourd’hui est vide).</p>
        </Card>

        {/* Macros restantes */}
        <Card title="Il te reste aujourd’hui" action={<Btn variant="ghost" onClick={() => goTab('nutrition')}>Ajouter un repas</Btn>}>
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">{macro('Calories', totals.kcal, t.kcal, 'kcal', true)}</div>
            {macro('Protéines', totals.protein, t.protein, 'g')}
            {macro('Glucides', totals.carbs, t.carbs, 'g')}
            <div className="col-span-2">{macro('Lipides', totals.fat, t.fat, 'g')}</div>
          </div>
        </Card>

        {/* Eau & pas */}
        <div className="grid content-start gap-4">
          <Card title="Eau" icon={<Droplets size={16} className="text-sky-500" />}>
            <div className="tabular-nums text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white">{fmt(d.water ?? 0, 2)} <span className="text-base font-medium text-slate-500 dark:text-slate-400">/ {fmt(t.water)} L</span></div>
            <div className="my-2"><Bar value={d.water ?? 0} max={t.water} tone="blue" /></div>
            <div className="flex gap-2">
              <Btn onClick={() => update((x) => patchDaily(x, today, { water: Math.max(0, Math.round(((d.water ?? 0) - 0.25) * 100) / 100) }))} aria-label="Moins 25 cl"><Minus size={16} /></Btn>
              <Btn className="flex-1" onClick={() => update((x) => patchDaily(x, today, { water: Math.round(((d.water ?? 0) + 0.25) * 100) / 100 }))}><Plus size={16} /> 25 cl</Btn>
              <Btn onClick={() => update((x) => patchDaily(x, today, { water: Math.round(((d.water ?? 0) + 0.5) * 100) / 100 }))}>+50 cl</Btn>
            </div>
            <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">Repère simple : urines jaune pâle.</p>
          </Card>
          <Card title="Pas" icon={<Footprints size={16} className="text-emerald-600" />}>
            <div className="tabular-nums text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white">{fmt(d.steps ?? 0, 0)} <span className="text-base font-medium text-slate-500 dark:text-slate-400">/ {fmt(stepsTarget(db, today), 0)}</span></div>
            <div className="my-2"><Bar value={d.steps ?? 0} max={stepsTarget(db, today)} /></div>
            <div className="flex gap-2">
              <Btn onClick={() => update((x) => patchDaily(x, today, { steps: Math.max(0, (d.steps ?? 0) - 1000) }))}><Minus size={16} /></Btn>
              <Btn className="flex-1" onClick={() => update((x) => patchDaily(x, today, { steps: (d.steps ?? 0) + 1000 }))}><Plus size={16} /> 1 000</Btn>
              <div className="w-24"><NumField value={d.steps} placeholder="Total" onCommit={(v) => update((x) => patchDaily(x, today, { steps: v === undefined ? undefined : Math.max(0, Math.round(v)) }))} /></div>
            </div>
          </Card>
        </div>
      </div>

      {db.logs.length === 0 && (
        <Alert tone="blue">
          <div className="flex items-start gap-2">
            <TriangleAlert size={16} className="mt-0.5 shrink-0" />
            <span>Premier lancement : tes données de départ viennent de ton profil. Prends ta pesée du matin dans <b>Récup & Cardio</b> et tes mensurations dans <b>Carnet Physique</b>.</span>
          </div>
        </Alert>
      )}
    </div>
  )
}
