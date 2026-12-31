import { useState, type KeyboardEvent, type ReactNode } from 'react'
import { ArrowRight, ClipboardCheck, Dumbbell, Moon, Sun, UtensilsCrossed, Video, HeartPulse } from 'lucide-react'
import { Line, LineChart, ResponsiveContainer, XAxis, YAxis } from 'recharts'
import type { DataSource, TabId } from '../types'
import { toDataSource } from '../lib/recovery'
import { JOINT_ZONES } from '../types'
import { useDb } from '../lib/store'
import { addDays, diffDays, fmtLong, todayStr, weekdayOf } from '../lib/dates'
import {
  acwr, blockEnd, dailyOf, declineFlags, fmt, nutritionOf, nextSession, painAlerts, readiness, sessionForDate, targetRir, weekOf, weekStats,
} from '../lib/calc'
import { Alert, Badge, Btn } from '../components/ui'
import CheckinModal from '../components/CheckinModal'

const SOURCE_LABEL: Record<DataSource, string> = { saisi: 'Saisi', importe: 'Importé', estime: 'Estimé' }
const ZONE_LABEL: Record<string, string> = {
  epaules: 'Épaules', coudes: 'Coudes', poignets: 'Poignets', bas_dos: 'Bas du dos', hanches: 'Hanches', genoux: 'Genoux', ischios: 'Ischios', chevilles: 'Chevilles',
}
const DAY_INITIALS = ['L', 'M', 'M', 'J', 'V', 'S', 'D']
/** Initiale du jour de la semaine pour une date (lundi = 0). */
const initialOf = (date: string) => DAY_INITIALS[weekdayOf(date) - 1]

function SourceBadge({ source }: { source: DataSource }) {
  return (
    <span className="inline-flex items-center rounded-full border border-current/25 px-2 py-0.5 text-[10px] font-semibold tracking-wide uppercase">{SOURCE_LABEL[source]}</span>
  )
}

function MiniBar({ value, max, color = '#4E7E56', track = 'rgba(128,128,120,0.2)' }: { value: number; max: number; color?: string; track?: string }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ background: track }}>
      <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: color }} />
    </div>
  )
}

/** Carte entière cliquable : Entrée / Espace déclenchent aussi l'action. */
function onKey(fn: () => void) {
  return (e: KeyboardEvent) => {
    if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault()
      fn()
    }
  }
}

function FuelRing({ value, max }: { value: number | undefined; max: number }) {
  const r = 52
  const c = 2 * Math.PI * r
  const pct = max > 0 ? Math.min(1, (value ?? 0) / max) : 0
  const over = max > 0 && (value ?? 0) > max
  return (
    <svg width="132" height="132" viewBox="0 0 132 132" role="img" aria-label={`${fmt(value, 0)} kcal consommées sur ${fmt(max, 0)}`} className="shrink-0">
      <circle cx="66" cy="66" r={r} fill="none" stroke="currentColor" strokeOpacity="0.1" strokeWidth="11" />
      <circle
        cx="66" cy="66" r={r} fill="none" stroke={over ? '#C95B6E' : '#4E7E56'} strokeWidth="11" strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - pct)} transform="rotate(-90 66 66)"
      />
      <text x="66" y="68" textAnchor="middle" className="font-editorial" fontSize="30" fill="currentColor">{fmt(value, 0)}</text>
      <text x="66" y="86" textAnchor="middle" fontSize="11" fill="currentColor" opacity="0.65">/ {fmt(max, 0)} kcal</text>
    </svg>
  )
}

export default function TodayTab({ goLive, goTab }: { goLive: (id: string) => void; goTab: (t: TabId) => void }) {
  const { db, update } = useDb()
  const { settings } = db
  const [checkinOpen, setCheckinOpen] = useState(false)
  const today = todayStr()
  const dark = settings.darkMode
  const t = settings.targets
  const week = weekOf(today, settings.blockStart)
  const toStart = diffDays(today, settings.blockStart)
  const ended = today > blockEnd(settings.blockStart, settings.blockWeeks)
  const d = dailyOf(db, today)

  const rd = readiness(db, today)
  const nutri = nutritionOf(db, today)
  const totals = nutri.totals
  // Une valeur non reçue d'Apple Santé s'affiche « — », jamais 0.
  const got = (k: 'kcal' | 'protein' | 'carbs' | 'fat', v: number) => (nutri.source === 'sync' && !nutri.known[k] ? undefined : v)
  const pains = painAlerts(db)
  const declines = declineFlags(db)
  const ws = weekStats(db, today)
  const charge = acwr(db, today)

  const todaySession = sessionForDate(db, today)
  const next = todaySession ? { session: todaySession, date: today } : nextSession(db, addDays(today, 1))
  const checkin = db.checkins[today]
  // « Check-in du matin fait » = saisie d'AUJOURD'HUI uniquement (la readiness peut s'appuyer sur les calories d'hier).
  const hasMorning = !!checkin || d.sleep !== undefined || d.fatigue !== undefined

  // ---------- Titre éditorial dynamique ----------
  const score = rd.score
  const low = hasMorning && ((d.sleep !== undefined && d.sleep < 6) || (d.fatigue !== undefined && d.fatigue <= 2) || (score !== null && score < 60))
  const red = db.dayModes[today]?.mode === 'rouge'
  let line1: string
  let line2: string
  if (red) {
    line1 = 'Journée rouge.'
    line2 = 'Repos ou marche légère.'
  } else if (!hasMorning) {
    line1 = 'Nouvelle journée.'
    line2 = 'Fais ton point en 15 sec.'
  } else if (score === null) {
    line1 = 'Point du matin enregistré.'
    line2 = 'Ajoute ton sommeil pour calculer ta readiness.'
  } else if (low) {
    line1 = 'Lève le pied aujourd’hui.'
    line2 = `Readiness à ${score} %.`
  } else if (score >= 75) {
    line1 = 'Tu es prêt pour pousser.'
    line2 = `Readiness à ${score} %.`
  } else {
    line1 = 'Journée solide, reste dans le plan.'
    line2 = `Readiness à ${score} %.`
  }

  const weekLabel = ended
    ? 'Bloc terminé · bilan à faire'
    : week === 0
      ? `Le bloc démarre ${fmtLong(settings.blockStart)} (dans ${toStart} j)`
      : `Semaine ${week} / ${settings.blockWeeks}`

  // ---------- Données dérivées ----------
  const sleepWindow = Array.from({ length: 7 }, (_, i) => dailyOf(db, addDays(today, -i)).sleep).filter((x): x is number => typeof x === 'number')
  const sleepAvg = sleepWindow.length ? sleepWindow.reduce((a, b) => a + b, 0) / sleepWindow.length : null
  const sleepShown = d.sleep ?? null

  const weekPoints = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(today, -(6 - i))
    return { label: initialOf(date), hr: db.checkins[date]?.restingHr ?? null }
  })
  const lastPulse = Object.values(db.checkins)
    .filter((c) => c.restingHr !== undefined || c.hrv !== undefined)
    .sort((a, b) => b.date.localeCompare(a.date))[0]
  const hasPulseCurve = weekPoints.some((p) => p.hr !== null)

  const flagged = JOINT_ZONES.filter((z) => db.soreness[z] && db.soreness[z]!.status !== 'ok')
  const rir = targetRir(week)
  const maxBar = Math.max(1, ...ws.days.map((x) => Math.max(x.sets, x.plannedSets)))
  const maxPlanned = Math.max(...ws.days.map((x) => x.plannedSets))
  const left = {
    kcal: Math.max(0, t.kcal - totals.kcal), protein: Math.max(0, t.protein - totals.protein),
    carbs: Math.max(0, t.carbs - totals.carbs), fat: Math.max(0, t.fat - totals.fat),
  }

  const goRecovery = () => goTab('recovery')
  const startSession = () => (todaySession ? goLive(todaySession.id) : next ? goLive(next.session.id) : goTab('live'))

  const quick: { label: string; sub: string; icon: ReactNode; run: () => void }[] = [
    { label: 'Démarrer Séance Live', sub: db.live ? 'Reprendre la séance en cours' : red ? 'Journée rouge : pas de musculation' : todaySession ? todaySession.name : next ? `Prochaine : ${next.session.name}` : 'Aucune séance prévue', icon: <Dumbbell size={18} />, run: startSession },
    { label: 'Check-in matin', sub: hasMorning ? 'Modifier mon point du jour' : '15 secondes', icon: <ClipboardCheck size={18} />, run: () => setCheckinOpen(true) },
    { label: 'Logger un repas', sub: 'Photo ou saisie rapide', icon: <UtensilsCrossed size={18} />, run: () => goTab('nutrition') },
    { label: 'Analyser une vidéo', sub: 'Planche de 8 images clés', icon: <Video size={18} />, run: () => goTab('video') },
  ]

  return (
    <div className="space-y-5">
      {/* ---------- En-tête éditorial ---------- */}
      <header className="relative pt-1">
        <div className="flex flex-wrap items-center gap-2 pr-12">
          <span className="text-sm first-letter:uppercase" style={{ color: 'var(--muted)' }}>{fmtLong(today)}</span>
          <Badge tone="green">{settings.phase}</Badge>
          <Badge tone="slate">{weekLabel}</Badge>
        </div>
        {settings.theme !== 'systeme' && (
          <button
            onClick={() => update((x) => ({ ...x, settings: { ...x.settings, darkMode: !dark } }))}
            className="absolute top-0 right-0 flex h-10 w-10 items-center justify-center rounded-full border border-[color:var(--border-soft)] bg-[color:var(--card-light)] text-slate-700 hover:bg-black/5 dark:text-slate-200 dark:hover:bg-white/10"
            aria-label={dark ? 'Passer en mode jour' : 'Passer en mode nuit'}
            title={dark ? 'Mode jour' : 'Mode nuit'}
          >
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        )}
        <h1 className="font-editorial mt-3 text-[2.9rem] leading-[0.98] sm:text-7xl">
          {line1}
          <br />
          <em className="text-[color:var(--muted)]">{line2}</em>
        </h1>
        {!hasMorning && (
          <div className="mt-4">
            <Btn variant="primary" className="px-5 py-3 text-base" onClick={() => setCheckinOpen(true)}>
              <ClipboardCheck size={18} /> Check-in matin <ArrowRight size={16} />
            </Btn>
          </div>
        )}
      </header>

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

      {/* ---------- Grille asymétrique 3 colonnes ---------- */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)_minmax(0,1.04fr)]">
        {/* Colonne gauche */}
        <div className="flex flex-col gap-4">
          <section className="card-paper p-5" aria-label="Volume hebdomadaire">
            <div className="flex items-start justify-between gap-2">
              <h2 className="font-editorial text-[1.35rem] leading-tight">Volume hebdo</h2>
              <Badge>RIR cible {rir.label}</Badge>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-editorial text-6xl leading-none">{ws.sets}</span>
              <span className="text-base" style={{ color: 'var(--muted)' }}>/ {ws.plannedSets} séries dures</span>
            </div>
            <div className="relative mt-6 flex h-[84px] items-end gap-1.5" role="img" aria-label={`${ws.sets} séries dures réalisées sur ${ws.plannedSets} prévues cette semaine`}>
              {ws.plannedSets > 0 && (
                <div className="pointer-events-none absolute right-0 left-0 border-t border-dashed border-[#D48436]" style={{ bottom: `${(maxPlanned / maxBar) * 100}%` }} aria-hidden="true">
                  <span className="absolute -top-4 right-0 text-[10px] font-medium text-[color:var(--tx-amber)]">objectif</span>
                </div>
              )}
              {ws.days.map((x, i) => {
                const isToday = x.date === today
                return (
                  <div key={x.date} className="relative flex h-full flex-1 flex-col justify-end">
                    {x.plannedSets > 0 && <div className="absolute right-0 bottom-0 left-0 rounded-md border border-[color:var(--border-soft)] bg-black/[0.04] dark:bg-white/[0.06]" style={{ height: `${(x.plannedSets / maxBar) * 100}%` }} />}
                    {x.sets > 0 && <div className="relative rounded-md bg-[#4E7E56]" style={{ height: `${Math.max(6, (x.sets / maxBar) * 100)}%` }} />}
                    <span aria-hidden="true" className={`absolute -bottom-5 left-0 w-full text-center text-[11px] ${isToday ? 'font-bold' : ''}`} style={isToday ? undefined : { color: 'var(--muted)' }}>{DAY_INITIALS[i]}</span>
                  </div>
                )
              })}
            </div>
            <div className="mt-8 flex items-center justify-between text-xs" style={{ color: 'var(--muted)' }}>
              <span>Tonnage : <b className="text-[color:var(--ink)]">{fmt(ws.tonnage, 0)} kg</b></span>
              <span>{ws.plannedSets === 0 ? 'Aucune séance prévue' : `${Math.round((ws.sets / ws.plannedSets) * 100)} % de l’objectif`}</span>
            </div>
          </section>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 lg:grid-cols-1">
            <section className="tint-sage p-4" aria-label="Charge et séances">
              <div className="text-xs font-semibold tracking-wide uppercase" style={{ color: 'var(--muted)' }}>Charge / Séances</div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="font-editorial text-4xl leading-none">{ws.doneSessions}<span className="text-2xl"> / {ws.plannedSessions}</span></span>
                <span className="text-sm" style={{ color: 'var(--muted)' }}>séances</span>
              </div>
              <div className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>
                {charge.ratio !== null ? <>Charge 7 j / 28 j : <b className="text-[color:var(--ink)]">{fmt(charge.ratio, 2)}</b> · {charge.label}</> : charge.label}
              </div>
            </section>

            <section className="tint-amber p-4" aria-label="Sommeil">
              <div className="text-xs font-semibold tracking-wide uppercase" style={{ color: 'var(--muted)' }}>Sommeil</div>
              {sleepShown !== null ? (
                <>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="font-editorial text-4xl leading-none">{fmt(sleepShown, 2)}<span className="text-2xl"> h</span></span>
                    <span className="text-sm" style={{ color: 'var(--muted)' }}>cible {t.sleep} h</span>
                  </div>
                  <div className="mt-2"><MiniBar value={sleepShown} max={t.sleep} color="#D48436" /></div>
                  {sleepAvg !== null && sleepWindow.length >= 2 && <div className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>Moyenne 7 jours : {fmt(sleepAvg, 1)} h</div>}
                </>
              ) : (
                <>
                  <div className="mt-1 text-sm">Pas encore saisi cette nuit.</div>
                  <button onClick={() => setCheckinOpen(true)} className="mt-1 text-xs font-semibold underline underline-offset-2">Renseigner mon sommeil</button>
                  {sleepAvg !== null && <div className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>Moyenne 7 jours : {fmt(sleepAvg, 1)} h</div>}
                </>
              )}
            </section>

            <section className="tint-rose p-4" aria-label="Statut de récupération">
              <div className="text-xs font-semibold tracking-wide uppercase" style={{ color: 'var(--muted)' }}>Statut Récup</div>
              {pains.length > 0 ? (
                <>
                  <div className="mt-1 text-lg leading-snug font-semibold">Douleur signalée</div>
                  <div className="mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>{pains.slice(0, 2).map((p) => p.name).join(', ')}</div>
                </>
              ) : flagged.length > 0 ? (
                <>
                  <div className="mt-1 text-lg leading-snug font-semibold">{flagged.length} zone{flagged.length > 1 ? 's' : ''} à surveiller</div>
                  <div className="mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>{flagged.slice(0, 3).map((z) => ZONE_LABEL[z]).join(', ')}</div>
                </>
              ) : (
                <>
                  <div className="mt-1 text-lg leading-snug font-semibold">{charge.ratio !== null ? charge.label : 'Aucun signal pour l’instant'}</div>
                  <div className="mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>
                    {charge.ratio !== null ? 'Basé sur ton tonnage des 4 dernières semaines.' : 'Les alertes apparaissent avec tes séances et tes douleurs signalées.'}
                  </div>
                </>
              )}
            </section>
          </div>
        </div>

        {/* Colonne centrale : Readiness */}
        <section
          role="link"
          tabIndex={0}
          onClick={goRecovery}
          onKeyDown={onKey(goRecovery)}
          aria-label="Readiness — ouvrir Corps et Récup"
          className="card-forest card-click flex flex-col p-6 lg:min-h-[520px]"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-editorial text-[1.35rem] leading-tight">Readiness</h2>
            <HeartPulse size={18} style={{ color: 'var(--accent)' }} aria-hidden="true" />
          </div>
          <div className="mt-6">
            {score !== null ? (
              <div className="font-editorial text-[7.5rem] leading-[0.85] sm:text-[9rem]">{score}<span className="text-6xl sm:text-7xl"> %</span></div>
            ) : (
              <div className="font-editorial text-[7.5rem] leading-[0.85] opacity-40 sm:text-[9rem]">—</div>
            )}
            <div className="mt-5 h-2 w-full overflow-hidden rounded-full bg-white/15" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={score ?? 0} aria-label="Readiness">
              <div className="h-full rounded-full bg-[#74A87F] transition-all" style={{ width: `${score ?? 0}%` }} />
            </div>
            <p className="mt-3 text-sm" style={{ color: 'var(--muted)' }}>
              {score === null ? 'Renseigne ta nuit et ta forme pour calculer ta readiness.' : score >= 75 ? 'Prêt à performer.' : score >= 50 ? 'Forme correcte.' : 'Récupération prioritaire.'}
            </p>
            {score === null && (
              <Btn
                className="mt-3 !bg-[#F4F1EA] !text-[#1C3426] hover:!bg-white"
                onClick={(e) => { e.stopPropagation(); setCheckinOpen(true) }}
              >
                <ClipboardCheck size={16} /> Check-in matin
              </Btn>
            )}
          </div>

          <dl className="mt-auto space-y-4 border-t border-white/10 pt-6">
            <div>
              <div className="flex items-baseline justify-between text-sm"><dt style={{ color: 'var(--muted)' }}>Sommeil</dt><dd className="font-semibold tabular-nums">{d.sleep !== undefined ? `${fmt(d.sleep, 2)} h` : '—'}</dd></div>
              <div className="mt-1.5"><MiniBar value={d.sleep ?? 0} max={t.sleep} color="#74A87F" track="rgba(255,255,255,0.14)" /></div>
            </div>
            <div>
              <div className="flex items-baseline justify-between text-sm"><dt style={{ color: 'var(--muted)' }}>Récupération / ACWR</dt><dd className="font-semibold tabular-nums">{charge.ratio !== null ? `${fmt(charge.ratio, 2)} · ${charge.label}` : '—'}</dd></div>
              <div className="mt-1.5"><MiniBar value={charge.ratio !== null ? Math.min(charge.ratio, 1.5) : 0} max={1.5} color="#74A87F" track="rgba(255,255,255,0.14)" /></div>
              {charge.ratio === null && <div className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>{charge.label} (4 semaines de séances nécessaires)</div>}
            </div>
            <div>
              <div className="flex items-baseline justify-between text-sm"><dt style={{ color: 'var(--muted)' }}>Nutrition / Hydratation</dt><dd className="font-semibold tabular-nums">{fmt(got('kcal', totals.kcal), 0)} kcal · {fmt(d.water ?? 0, 1)} L</dd></div>
              <div className="mt-1.5"><MiniBar value={totals.kcal} max={t.kcal} color="#74A87F" track="rgba(255,255,255,0.14)" /></div>
            </div>
          </dl>
          <button
            onClick={(e) => { e.stopPropagation(); goRecovery() }}
            className="mt-6 inline-flex items-center gap-1.5 self-start rounded-full bg-white/10 px-3.5 py-2 text-sm font-medium hover:bg-white/20"
          >
            Ouvrir Corps &amp; Récup <ArrowRight size={14} />
          </button>
        </section>

        {/* Colonne droite */}
        <div className="flex flex-col gap-4">
          <section className="card-paper cream p-5" aria-label="Daily Fueling">
            <div className="flex items-center justify-between">
              <h2 className="font-editorial text-[1.35rem] leading-tight">Daily Fueling{nutri.source === 'sync' && <span className="ml-2 align-middle"><Badge>Importé · Yazio / Apple Santé</Badge></span>}</h2>
              <Btn variant="ghost" className="!px-2.5 !py-1.5" onClick={() => goTab('nutrition')}>Ajouter un repas</Btn>
            </div>
            <div className="mt-3 flex items-center gap-4">
              <FuelRing value={got('kcal', totals.kcal)} max={t.kcal} />
              <ul className="min-w-0 flex-1 space-y-3 text-sm">
                {([['P', 'Protéines', 'protein'], ['G', 'Glucides', 'carbs'], ['L', 'Lipides', 'fat']] as const).map(([k, name, key]) => {
                  const v = totals[key]
                  const target = t[key]
                  return (
                  <li key={k} title={name}>
                    <div className="flex items-baseline justify-between"><span className="font-semibold">{k}</span><span className="text-xs tabular-nums" style={{ color: 'var(--muted)' }}><b className="text-[color:var(--ink)]">{fmt(got(key, v), 0)}</b> / {fmt(target, 0)} g</span></div>
                    <div className="mt-1"><MiniBar value={v} max={target} color={v > target ? '#C95B6E' : '#4E7E56'} /></div>
                  </li>
                  )
                })}
              </ul>
            </div>
            <div className="mt-4 rounded-2xl bg-[#1C3426]/[0.07] px-3.5 py-2.5 text-sm dark:bg-white/[0.06]">
              {totals.kcal > t.kcal ? (
                <><b>Cible dépassée</b> de {fmt(totals.kcal - t.kcal, 0)} kcal.</>
              ) : (
                <><b>Reste pour aujourd’hui :</b> {fmt(got('kcal', left.kcal), 0)} kcal · P {fmt(got('protein', left.protein), 0)} g · G {fmt(got('carbs', left.carbs), 0)} g · L {fmt(got('fat', left.fat), 0)} g</>
              )}
            </div>
          </section>

          <section className="card-wine flex-1 p-5" aria-label="Pouls et HRV">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-editorial text-[1.35rem] leading-tight">Pouls &amp; HRV</h2>
              {lastPulse && <SourceBadge source={toDataSource(lastPulse.sources?.restingHr ?? lastPulse.sources?.hrv ?? lastPulse.source)} />}
            </div>
            {lastPulse ? (
              <>
                <div className="mt-2 flex items-baseline gap-5">
                  <div>
                    <span className="font-editorial text-5xl leading-none">{lastPulse.restingHr !== undefined ? fmt(lastPulse.restingHr, 0) : '—'}</span>
                    <span className="ml-1 text-sm" style={{ color: 'var(--muted)' }}>bpm repos</span>
                  </div>
                  <div>
                    <span className="font-editorial text-5xl leading-none">{lastPulse.hrv !== undefined ? fmt(lastPulse.hrv, 0) : '—'}</span>
                    <span className="ml-1 text-sm" style={{ color: 'var(--muted)' }}>ms HRV{lastPulse.hrvMetric === 'SDNN' ? ' (SDNN)' : ''}</span>
                  </div>
                </div>
                <div className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>Dernier relevé : {fmtLong(lastPulse.date)}</div>
                {hasPulseCurve ? (
                  <div className="mt-3 h-16 w-full" aria-label="Pouls de repos sur 7 jours" role="img">
                    <ResponsiveContainer>
                      <LineChart data={weekPoints} margin={{ top: 6, right: 6, bottom: 0, left: 6 }}>
                        <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'rgba(251,245,247,0.6)' }} axisLine={false} tickLine={false} interval={0} />
                        <YAxis hide domain={['dataMin - 3', 'dataMax + 3']} />
                        <Line type="monotone" dataKey="hr" stroke="#E07C93" strokeWidth={2.5} dot={{ r: 3, fill: '#E07C93', strokeWidth: 0 }} connectNulls isAnimationActive={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <p className="mt-3 text-xs" style={{ color: 'var(--muted)' }}>Aucun pouls de repos sur les 7 derniers jours.</p>
                )}
              </>
            ) : (
              <div className="mt-3">
                <p className="text-sm" style={{ color: 'var(--muted)' }}>Aucun relevé pour l’instant. Ton pouls de repos et ta HRV s’affichent ici dès ton premier check-in : rien n’est estimé à ta place.</p>
                <Btn className="mt-3 !bg-white/10 !text-[#FBF5F7] hover:!bg-white/20" onClick={() => setCheckinOpen(true)}>
                  <ClipboardCheck size={16} /> Faire mon check-in
                </Btn>
              </div>
            )}
          </section>
        </div>
      </div>

      {/* ---------- Accès rapide ---------- */}
      <section aria-label="Accès rapide">
        <h2 className="font-editorial mb-2 text-[1.35rem] leading-tight">Accès rapide</h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {quick.map((q, i) => (
            <button
              key={q.label}
              onClick={q.run}
              className={`card-paper flex items-center gap-3 p-4 text-left ${i === 0 ? '!border-transparent !bg-[#1C3426] !text-[#F4F1EA] hover:!bg-[#244433]' : ''}`}
            >
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${i === 0 ? 'bg-white/15' : 'bg-[#1C3426]/10 text-[#1C3426] dark:bg-white/10 dark:text-[#74A87F]'}`}>{q.icon}</span>
              <span className="min-w-0">
                <span className="block text-sm leading-tight font-semibold">{q.label}</span>
                <span className="mt-0.5 block truncate text-xs opacity-70">{q.sub}</span>
              </span>
            </button>
          ))}
        </div>
      </section>

      {db.logs.length === 0 && (
        <Alert tone="blue">
          Premier lancement : tes objectifs viennent de ton profil. Prends ta pesée du matin dans <b>Corps &amp; Récup</b> et tes mensurations dans <b>Photos</b>.
        </Alert>
      )}

      {checkinOpen && <CheckinModal open onClose={() => setCheckinOpen(false)} />}
    </div>
  )
}
