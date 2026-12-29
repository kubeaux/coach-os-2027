import { useState } from 'react'
import { CalendarRange, ChevronDown, Info, Minus, Pencil, Plus, Trash2, TriangleAlert } from 'lucide-react'
import type { ConditioningSlot, Db, SplitId, TabId } from '../types'
import { useDb } from '../lib/store'
import { WEEKDAYS, fmtFull, fmtLong, todayStr, weekdayOf, addDays } from '../lib/dates'
import {
  FOCUS_OPTIONS, SPLIT_LABELS, activeSessions, blockEnd, focusGroup, isFocused, phaseAWeeks, recommendedSplit, targetRir, uid, weekOf,
} from '../lib/calc'
import { Alert, Badge, Bar, Btn, Card, Confirm, Field, NumField, inputCls } from '../components/ui'
import TrainingOverview from './TrainingOverview'

const SPLIT_INFO: Record<SplitId, string> = {
  ul3: 'Lundi, mercredi, samedi · phase A du profil (semaines 1 à 4)',
  ul4: 'Lundi, mercredi, samedi, dimanche · phase B (à partir de la semaine 5)',
  fb: '3 jours non consécutifs · 2 à 3 tours du même circuit',
}

const COND_TYPES = ['Boxe', 'Sled', 'Corde à sauter', 'Course', 'Vélo']
const VOLUME_MUSCLES = ['Pecs', 'Dos', 'Épaules/Delts', 'Biceps', 'Triceps', 'Quadris', 'Ischios', 'Mollets', 'Abdos']

export default function ProgramTab({ goLive, goTab }: { goLive: (id: string) => void; goTab: (t: TabId) => void }) {
  const { db, update } = useDb()
  const { settings, program } = db
  const today = todayStr()
  const week = weekOf(today, settings.blockStart)
  const [pending, setPending] = useState<{ label: string; run: () => void } | null>(null)
  const [focusMsg, setFocusMsg] = useState('')
  const [focusOpen, setFocusOpen] = useState(false)

  const sessions = activeSessions(db)
  const reco = recommendedSplit(db, today)

  /** Anti-papillonnage : toute modification du programme avant 8 semaines demande confirmation. */
  const guarded = (label: string, run: () => void, planned = false) => {
    const early = week >= 1 && week < 8 && today <= blockEnd(settings.blockStart, settings.blockWeeks)
    if (early && !planned) setPending({ label, run })
    else run()
  }

  const setProgram = (fn: (p: Db['program']) => Db['program']) => update((d) => ({ ...d, program: fn(d.program) }))

  const chooseSplit = (id: SplitId) => {
    if (id === program.split) return
    const planned = program.split === 'ul3' && id === 'ul4' && week >= 5
    guarded(`passer à « ${SPLIT_LABELS[id]} »`, () => setProgram((p) => ({ ...p, split: id })), planned)
  }

  const toggleFocus = (m: string) => {
    setFocusMsg('')
    if (m === 'Aucun') return guarded('retirer le focus musculaire', () => setProgram((p) => ({ ...p, focus: [] })))
    const has = program.focus.includes(m)
    const next = has ? program.focus.filter((x) => x !== m) : [...program.focus, m]
    const groups = new Set(next.map(focusGroup))
    if (groups.size > 2) {
      setFocusMsg('Maximum 2 groupes prioritaires par bloc (Pecs et Haut des pecs comptent pour un seul, comme Biceps et Triceps) : sinon la fatigue explose.')
      return
    }
    guarded('changer le focus musculaire', () => setProgram((p) => ({ ...p, focus: next })))
  }

  const setSets = (sessionId: string, exId: string, delta: number) =>
    guarded('modifier le nombre de séries', () =>
      setProgram((p) => ({
        ...p,
        splits: {
          ...p.splits,
          [p.split]: p.splits[p.split].map((s) =>
            s.id !== sessionId ? s : { ...s, exercises: s.exercises.map((e) => (e.id === exId ? { ...e, sets: Math.min(4, Math.max(1, e.sets + delta)) } : e)) },
          ),
        },
      })),
    )

  const setCond = (id: string, patch: Partial<ConditioningSlot>) =>
    setProgram((p) => ({ ...p, conditioning: p.conditioning.map((c) => (c.id === id ? { ...c, ...patch } : c)) }))

  // Volume hebdo par muscle (séries directes) pour le split actif
  const volume = VOLUME_MUSCLES.map((m) => {
    let sets = 0
    let freq = 0
    for (const s of sessions) {
      const n = s.exercises.filter((e) => e.muscles.includes(m)).reduce((a, e) => a + e.sets, 0)
      if (n > 0) freq += s.weekdays.length
      sets += n * s.weekdays.length
    }
    return { m, sets, freq }
  })

  const rir = targetRir(week)
  const endDate = blockEnd(settings.blockStart, settings.blockWeeks)
  const blockName = `${settings.phase} · ${SPLIT_LABELS[program.split]}`
  const subtitle =
    today > endDate
      ? `Bloc terminé · ${blockName}`
      : week === 0
        ? `Le bloc démarre ${fmtLong(settings.blockStart)} · Semaine 0 sur ${settings.blockWeeks} · ${blockName}`
        : `Semaine ${week} sur ${settings.blockWeeks} · ${blockName}`
  const focusSummary = program.focus.length ? program.focus.join(' · ') : 'Aucun'

  return (
    <div className="space-y-4">
      {/* ===== En-tête V2 ===== */}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-editorial text-4xl leading-none sm:text-[2.9rem]">Entraînement</h1>
          <p className="mt-1.5 text-sm" style={{ color: 'var(--muted)' }}>{subtitle}</p>
        </div>
        <div className="relative flex flex-wrap items-center gap-2">
          <button
            onClick={() => setFocusOpen((o) => !o)}
            aria-expanded={focusOpen}
            aria-haspopup="true"
            className="inline-flex max-w-[16rem] items-center gap-2 rounded-full border border-[color:var(--border-soft)] bg-[color:var(--card-light)] px-4 py-2 text-sm font-medium hover:bg-black/[0.03] dark:hover:bg-white/[0.06]"
          >
            <span style={{ color: 'var(--muted)' }}>Focus</span>
            <span className="truncate font-semibold">{focusSummary}</span>
            <ChevronDown size={14} className={focusOpen ? 'rotate-180' : ''} />
          </button>
          <Btn variant="primary" className="rounded-full" onClick={() => document.getElementById('programme-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
            <Pencil size={14} /> Modifier le programme
          </Btn>
          {focusOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setFocusOpen(false)} aria-hidden="true" />
              <div className="card-paper absolute top-full right-0 z-40 mt-2 w-[min(22rem,calc(100vw-2rem))] p-4 shadow-xl" role="dialog" aria-label="Choisir le focus musculaire">
                <p className="mb-2 text-xs" style={{ color: 'var(--muted)' }}>1 à 2 groupes pour tout le bloc. Même règle anti-changement que le programme détaillé.</p>
                <div className="flex flex-wrap gap-1.5">
                  {FOCUS_OPTIONS.map((m) => {
                    const on = m === 'Aucun' ? program.focus.length === 0 : program.focus.includes(m)
                    return (
                      <button
                        key={m}
                        onClick={() => toggleFocus(m)}
                        aria-pressed={on}
                        className={`rounded-full px-3 py-1 text-xs font-medium transition ${on ? 'bg-[#8f5510] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'}`}
                      >
                        {m}
                      </button>
                    )
                  })}
                </div>
                {focusMsg && <Alert tone="amber" className="mt-3 !px-3 !py-2 text-xs">{focusMsg}</Alert>}
              </div>
            </>
          )}
        </div>
      </header>

      {week >= 1 && week < 8 && (
        <Alert tone="amber">
          <div className="flex gap-2"><TriangleAlert size={16} className="mt-0.5 shrink-0" />
            <span><b>Anti-papillonnage :</b> semaine {week} sur {settings.blockWeeks}. Garde ton programme au moins 8 semaines avant de changer d’exercices ou de focus.</span>
          </div>
        </Alert>
      )}

      <TrainingOverview goLive={goLive} goTab={goTab} />

      {/* ===== Programme détaillé (V1 conservé) ===== */}
      <div id="programme-detail" className="scroll-mt-20 space-y-4 pt-2">
      <div>
        <h2 className="font-editorial text-3xl leading-none">Programme détaillé</h2>
        <p className="mt-1.5 text-sm" style={{ color: 'var(--muted)' }}>Les mêmes exercices pendant 8 à 12 semaines : c’est ce qui fait progresser.</p>
      </div>

      {/* Bloc en cours */}
      <Card title="Bloc en cours" icon={<CalendarRange size={16} className="text-emerald-600" />}>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Début du bloc">
            <input type="date" className={inputCls} value={settings.blockStart} onChange={(e) => e.target.value && update((d) => ({ ...d, settings: { ...d.settings, blockStart: e.target.value }, program: { ...d.program, startedOn: e.target.value } }))} />
          </Field>
          <Field label="Durée (8 à 12 semaines)">
            <div className="flex items-center gap-2">
              <Btn onClick={() => update((d) => ({ ...d, settings: { ...d.settings, blockWeeks: Math.max(8, d.settings.blockWeeks - 1) } }))} aria-label="Moins une semaine"><Minus size={16} /></Btn>
              <div className="flex-1 text-center tabular-nums text-2xl font-extrabold text-slate-900 dark:text-white">{settings.blockWeeks} <span className="text-sm font-semibold text-slate-600 dark:text-slate-300">sem.</span></div>
              <Btn onClick={() => update((d) => ({ ...d, settings: { ...d.settings, blockWeeks: Math.min(12, d.settings.blockWeeks + 1) } }))} aria-label="Plus une semaine"><Plus size={16} /></Btn>
            </div>
          </Field>
          <div className="text-sm">
            <div className="mb-1 text-xs font-medium text-slate-600 dark:text-slate-400">Avancement</div>
            <div className="tabular-nums text-2xl font-extrabold text-slate-900 dark:text-white">{week === 0 ? 'Pas encore démarré' : `Semaine ${Math.min(week, settings.blockWeeks)} / ${settings.blockWeeks}`}</div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Fin du bloc : {fmtFull(endDate)}</div>
            <div className="mt-2"><Bar value={Math.min(week, settings.blockWeeks)} max={settings.blockWeeks} /></div>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <Badge tone="blue">RIR cible cette semaine : {rir.label}</Badge>
          <span className="text-xs text-slate-600 dark:text-slate-400">Semaines 1–2 : RIR 3 · 3–4 : RIR 2 · 5 et + : RIR 1–2 · jamais d’échec volontaire.</span>
        </div>
        {week >= 1 && week < 8 && (
          <Alert tone="amber" className="mt-3">
            <div className="flex gap-2"><TriangleAlert size={16} className="mt-0.5 shrink-0" />
              <span><b>Anti-papillonnage :</b> tu es en semaine {week}. Garde ton programme au moins 8 semaines avant de changer d’exercices ou de focus — le changement est possible, mais je te demanderai confirmation.</span>
            </div>
          </Alert>
        )}
      </Card>

      {/* Split */}
      <Card title="Organisation de la semaine (split)">
        <div className="grid gap-3 md:grid-cols-3">
          {(['ul4', 'ul3', 'fb'] as SplitId[]).map((id) => {
            const on = program.split === id
            return (
              <button
                key={id}
                onClick={() => chooseSplit(id)}
                className={`rounded-2xl border p-3 text-left transition ${
                  on ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40' : 'border-slate-200 hover:border-slate-300 dark:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{SPLIT_LABELS[id]}</span>
                  {on && <Badge tone="green">Actif</Badge>}
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{SPLIT_INFO[id]}</p>
                {reco === id && !on && <Badge tone="amber" className="mt-2">Conseillé en ce moment</Badge>}
              </button>
            )
          })}
        </div>
        {program.split === 'ul3' && week >= 5 && !(reco === 'ul4') && (
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">Le passage à 4 séances demande 4 semaines complètes de suite (3 séances chacune) : tu en es à {phaseAWeeks(db, today).current}. Reste à 3 séances jusque-là.</p>
        )}
      </Card>

      {/* Focus */}
      <Card title="Focus musculaire prioritaire" icon={<Info size={16} className="text-amber-500" />}>
        <p className="mb-3 text-sm text-slate-500 dark:text-slate-400">Choisis 1 à 2 groupes pour tout le bloc. Les exercices qui les ciblent reçoivent le badge <Badge tone="amber">+Volume</Badge>.</p>
        <div className="flex flex-wrap gap-2">
          {FOCUS_OPTIONS.map((m) => {
            const on = m === 'Aucun' ? program.focus.length === 0 : program.focus.includes(m)
            return (
              <button
                key={m}
                onClick={() => toggleFocus(m)}
                className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition ${
                  on ? 'bg-[#8f5510] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                }`}
                aria-pressed={on}
              >
                {m}
              </button>
            )
          })}
        </div>
        {focusMsg && <Alert tone="amber" className="mt-3">{focusMsg}</Alert>}
        {program.focus.includes('Arrière d’épaule') && (
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">Aucun exercice du bloc ne cible l’arrière d’épaule (ancienne gêne à droite : on la ménage). Parles-en à ton kiné avant d’en ajouter.</p>
        )}
      </Card>

      {/* Séances */}
      {sessions.map((s) => (
        <Card
          key={s.id}
          title={s.name}
          action={<Badge>{s.weekdays.map((w) => WEEKDAYS[w - 1]).join(' · ')}</Badge>}
        >
          <div className="space-y-2">
            {s.exercises.map((e, i) => {
              const focused = isFocused(e, program.focus)
              const prev = s.exercises[i - 1]
              const inSuperset = !!e.superset
              return (
                <div
                  key={e.id}
                  className={`rounded-2xl border bg-white p-3.5 shadow-[0_1px_0_rgba(15,23,42,0.03)] dark:bg-slate-900 ${inSuperset ? 'border-sky-300 dark:border-sky-800' : 'border-slate-200 dark:border-slate-700'} ${
                    prev?.superset && prev.superset === e.superset ? '-mt-1 ml-3' : ''
                  }`}
                >
                  <div className="flex items-stretch gap-3">
                    <div className="flex w-[6.75rem] shrink-0 flex-col items-center justify-center rounded-xl bg-slate-100 px-2 py-2 text-center dark:bg-slate-800">
                      <div className="whitespace-nowrap tabular-nums text-xl font-extrabold leading-none tracking-tight text-slate-900 dark:text-white">{e.sets} × {e.repMin}–{e.repMax}</div>
                      <div className="mt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">séries × reps</div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-base font-bold text-slate-900 dark:text-white">{e.name}</span>
                        {focused && <Badge tone="amber">+Volume</Badge>}
                        {inSuperset && <Badge tone="blue">Superset</Badge>}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                        {e.muscles.join(' · ')}{e.startLoad ? ` · départ : ${e.startLoad}` : ''}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <Badge tone="blue">RIR {rir.label}</Badge>
                        <Badge>Repos {e.kind === 'poly' ? '2–3 min' : '90–120 s'}</Badge>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col items-center justify-center gap-0.5">
                      <Btn variant="ghost" className="!p-1.5" onClick={() => setSets(s.id, e.id, 1)} aria-label="Plus une série"><Plus size={16} /></Btn>
                      <Btn variant="ghost" className="!p-1.5" onClick={() => setSets(s.id, e.id, -1)} aria-label="Moins une série"><Minus size={16} /></Btn>
                    </div>
                  </div>
                  <p className="mt-2.5 border-t border-slate-100 pt-2 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:text-slate-300">{e.cue}</p>
                </div>
              )
            })}
          </div>
        </Card>
      ))}

      {/* Volume */}
      <Card title="Séries directes par semaine">
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-9">
          {volume.map((v) => (
            <div key={v.m} className={`rounded-2xl p-2.5 text-center ${program.focus.some((f) => f === v.m || (v.m === 'Pecs' && f === 'Haut des pecs')) ? 'bg-amber-50 dark:bg-amber-950/40' : 'bg-slate-50 dark:bg-slate-800/60'}`}>
              <div className="tabular-nums text-3xl font-extrabold leading-tight text-slate-900 dark:text-white">{v.sets}</div>
              <div className="text-[11px] leading-tight text-slate-600 dark:text-slate-400">{v.m}</div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">{v.freq}×/sem.</div>
            </div>
          ))}
        </div>
      </Card>

      {/* Conditionnement */}
      <Card
        title="Conditionnement"
        action={
          <Btn onClick={() => setProgram((p) => ({ ...p, conditioning: [...p.conditioning, { id: uid(), weekday: 5, type: 'Course', minutes: 20, intensity: 'Facile' }] }))}>
            <Plus size={14} /> Ajouter
          </Btn>
        }
      >
        <p className="mb-3 text-xs text-slate-600 dark:text-slate-400">1 à 2 touches par semaine (boxe, sled, corde, course, vélo) sans saboter la récupération des jambes avant une séance bas du corps.</p>
        <div className="space-y-2">
          {program.conditioning.length === 0 && <p className="text-sm text-slate-500 dark:text-slate-400">Rien de planifié.</p>}
          {program.conditioning.map((c) => {
            const tomorrow = sessionForTomorrow(db, c.weekday)
            const risky = c.intensity !== 'Facile' && tomorrow && tomorrow.group !== 'Haut du corps'
            return (
              <div key={c.id} className="rounded-2xl border border-slate-100 p-3 dark:border-slate-800">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  <select className={inputCls} value={c.weekday} onChange={(e) => setCond(c.id, { weekday: Number(e.target.value) })}>
                    {WEEKDAYS.map((w, i) => <option key={w} value={i + 1}>{w}</option>)}
                  </select>
                  <select className={inputCls} value={c.type} onChange={(e) => setCond(c.id, { type: e.target.value })}>
                    {[...new Set([...COND_TYPES, c.type])].map((t) => <option key={t}>{t}</option>)}
                  </select>
                  <NumField value={c.minutes} onCommit={(v) => v && setCond(c.id, { minutes: Math.round(v) })} placeholder="min" />
                  <select className={inputCls} value={c.intensity} onChange={(e) => setCond(c.id, { intensity: e.target.value as ConditioningSlot['intensity'] })}>
                    <option>Facile</option><option>Modérée</option><option>Intense</option>
                  </select>
                  <Btn variant="danger" onClick={() => setProgram((p) => ({ ...p, conditioning: p.conditioning.filter((x) => x.id !== c.id) }))}><Trash2 size={14} /> Retirer</Btn>
                </div>
                {c.note && <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{c.note}</p>}
                {risky && <p className="mt-1.5 text-xs text-amber-600">Attention : séance « {tomorrow?.name} » le lendemain. Garde cette séance facile pour ne pas fatiguer les jambes.</p>}
              </div>
            )
          })}
        </div>
      </Card>

      </div>

      <Confirm
        open={!!pending}
        title="Tu veux vraiment tout changer ?"
        message={
          <>
            <p>Tu es en <b>semaine {week} sur {settings.blockWeeks}</b> et tu veux {pending?.label}.</p>
            <p className="mt-2">Changer de programme avant 8 semaines empêche de mesurer une vraie surcharge progressive. Si ce n’est pas une douleur ou un vrai blocage, reste sur ton plan.</p>
          </>
        }
        confirmLabel="Changer quand même"
        danger
        onConfirm={() => { pending?.run(); setPending(null) }}
        onCancel={() => setPending(null)}
      />
    </div>
  )
}

function sessionForTomorrow(db: Db, weekday: number) {
  const tomorrowDate = addDays('2027-01-04', weekday) // un lundi + weekday jours = lendemain du jour demandé
  const wd = weekdayOf(tomorrowDate)
  return activeSessions(db).find((s) => s.weekdays.includes(wd)) ?? null
}
