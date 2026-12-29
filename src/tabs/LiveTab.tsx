import { useEffect, useRef, useState } from 'react'
import { Check, ClipboardPaste, Dumbbell, Minus, Pause, Play, Plus, ShieldAlert, Timer, Trash2, TrendingUp } from 'lucide-react'
import type { Db, ExerciseLog, ExerciseTpl, SessionTpl, SplitId, WorkoutLog } from '../types'
import { useDb } from '../lib/store'
import type { RestTimer } from '../lib/timer'
import { fmtLong, fmtShort, fmtTime, todayStr } from '../lib/dates'
import {
  activeSessions, bestE1rm, daysSinceExercise, e1rm, fmt, isFocused, lastPerformance, painAlerts, sessionForDate, suggest, targetRir, uid, weekOf,
} from '../lib/calc'
import { Alert, Badge, Btn, Card, Confirm, CopyButton, Modal, PageTitle, inputCls } from '../components/ui'
import NotesImport from '../components/NotesImport'
import { buildSheet, sheetDate } from '../lib/notes'

const REST_CHOICES = [90, 120, 150, 180]
const autoRest = (e: ExerciseTpl) => (e.kind === 'poly' ? 150 : 120)
const num = (s: string) => {
  const n = Number(s.trim().replace(',', '.'))
  return Number.isFinite(n) ? n : NaN
}

interface Draft {
  load: string
  reps: string
  rir: number
  pain: boolean
}

function findTpl(db: Db, sessionId: string, exId: string): ExerciseTpl | null {
  const all = (Object.keys(db.program.splits) as SplitId[]).flatMap((k) => db.program.splits[k])
  const pref = all.filter((s) => s.id === sessionId)
  for (const s of [...pref, ...all]) {
    const e = s.exercises.find((x) => x.id === exId)
    if (e) return e
  }
  return null
}

function TimerPanel({ timer }: { timer: RestTimer }) {
  const pct = timer.total > 0 ? Math.min(100, (timer.remaining / timer.total) * 100) : 0
  return (
    <Card className="sticky top-2 z-20 !p-3 shadow-md" >
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <Timer size={18} className={timer.finished ? 'text-emerald-500' : 'text-slate-500 dark:text-slate-400'} />
          <div className={`text-2xl font-bold tabular-nums ${timer.finished ? 'text-emerald-600' : ''}`}>
            {timer.running ? fmtTime(timer.remaining) : timer.finished ? 'Go !' : 'Repos'}
          </div>
        </div>
        <div className="flex flex-1 flex-wrap items-center gap-1.5">
          {REST_CHOICES.map((s) => (
            <Btn key={s} className="!px-3 !py-1.5" onClick={() => timer.start(s)}>{s} s</Btn>
          ))}
          {timer.running && (
            <>
              <Btn variant="ghost" className="!px-3 !py-1.5" onClick={() => timer.add(15)}>+15 s</Btn>
              <Btn variant="danger" className="!px-3 !py-1.5" onClick={timer.stop}><Pause size={14} /> Arrêter</Btn>
            </>
          )}
        </div>
      </div>
      {timer.running && (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
        </div>
      )}
    </Card>
  )
}

function RestBar({ timer }: { timer: RestTimer }) {
  const pct = timer.total > 0 ? Math.min(100, (timer.remaining / timer.total) * 100) : 0
  const state = timer.finished ? 'done' : timer.running ? 'run' : 'idle'
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-40 px-3 sm:px-8">
      <div
        className={`pointer-events-auto mx-auto max-w-3xl overflow-hidden rounded-3xl p-3 shadow-2xl ring-1 transition-colors ${
          state === 'done'
            ? 'animate-pulse bg-emerald-500 text-white ring-emerald-300'
            : state === 'run'
              ? 'bg-slate-900 text-white ring-emerald-400/60 dark:bg-slate-950'
              : 'bg-slate-900 text-white ring-slate-700 dark:bg-slate-800'
        }`}
        role="timer"
        aria-live="polite"
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex min-w-[8.5rem] items-center gap-2">
            <Timer size={22} className={state === 'idle' ? 'text-slate-300' : 'text-emerald-300'} />
            <div>
              <div className="tabular-nums text-4xl font-extrabold leading-none tracking-tight">
                {state === 'run' ? fmtTime(timer.remaining) : state === 'done' ? 'Go !' : '0:00'}
              </div>
              <div className="mt-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-300">
                {state === 'run' ? 'repos en cours' : state === 'done' ? 'repos terminé' : 'minuteur de repos'}
              </div>
            </div>
          </div>
          <div className="flex flex-1 flex-wrap items-center justify-end gap-1.5">
            {REST_CHOICES.map((sec) => (
              <button
                key={sec}
                onClick={() => timer.start(sec)}
                className="min-w-[3.4rem] rounded-xl bg-white/15 px-3 py-2.5 text-sm font-bold tabular-nums text-white transition hover:bg-white/25 active:scale-95"
              >
                {sec} s
              </button>
            ))}
            {state === 'run' && (
              <>
                <button onClick={() => timer.add(15)} className="rounded-xl bg-white/10 px-3 py-2.5 text-sm font-semibold text-white hover:bg-white/20">+15 s</button>
                <button onClick={timer.stop} className="inline-flex items-center gap-1 rounded-xl bg-rose-500 px-3 py-2.5 text-sm font-bold text-white hover:bg-rose-600"><Pause size={14} /> Arrêter</button>
              </>
            )}
          </div>
        </div>
        {state === 'run' && (
          <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-white/15">
            <div className="h-full rounded-full bg-emerald-400 transition-all" style={{ width: `${pct}%` }} />
          </div>
        )}
      </div>
    </div>
  )
}

export default function LiveTab({ request, clearRequest, timer }: { request: string | null; clearRequest: () => void; timer: RestTimer }) {
  const { db, update } = useDb()
  const today = todayStr()
  const week = weekOf(today, db.settings.blockStart)
  const live = db.live
  const rir = targetRir(week)
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [auto, setAuto] = useState(true)
  const [confirm, setConfirm] = useState<'finish-empty' | 'discard' | null>(null)
  const [summary, setSummary] = useState<WorkoutLog | null>(null)
  const [notesOpen, setNotesOpen] = useState(false)
  const [imported, setImported] = useState(0)
  const started = useRef(false)

  const startSession = (s: SessionTpl) => {
    const log: WorkoutLog = {
      id: uid(),
      date: todayStr(),
      sessionId: s.id,
      sessionName: s.name,
      week: weekOf(todayStr(), db.settings.blockStart),
      startedAt: new Date().toISOString(),
      exercises: s.exercises.map((e) => ({ exId: e.id, name: e.name, repMin: e.repMin, repMax: e.repMax, targetSets: e.sets, sets: [] })),
    }
    setDrafts({})
    setSummary(null)
    update((d) => ({ ...d, live: log }))
  }

  // Démarrage automatique depuis « Aujourd'hui »
  useEffect(() => {
    if (!request || started.current) return
    started.current = true
    if (!db.live) {
      const s = activeSessions(db).find((x) => x.id === request)
      if (s) startSession(s)
    }
    clearRequest()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request])

  const updateLive = (fn: (l: WorkoutLog) => WorkoutLog) => update((d) => (d.live ? { ...d, live: fn(d.live) } : d))

  const defaultDraft = (log: ExerciseLog, tpl: ExerciseTpl): Draft => {
    const last = lastPerformance(db, { id: log.exId, name: log.name })
    const sug = suggest(last?.ex, tpl, week, daysSinceExercise(db, { id: log.exId, name: log.name }, today))
    const done = log.sets
    let load = ''
    let reps = ''
    if (done.length) {
      load = String(done[done.length - 1].load)
      reps = String(done[done.length - 1].reps)
    } else if (last) {
      load = String(sug.load ?? '')
      reps = String(sug.reps ?? tpl.repMin)
    }
    return { load: load.replace('.', ','), reps, rir: rir.max, pain: false }
  }

  const draftOf = (log: ExerciseLog, tpl: ExerciseTpl) => drafts[log.exId] ?? defaultDraft(log, tpl)
  const patchDraft = (log: ExerciseLog, tpl: ExerciseTpl, p: Partial<Draft>) =>
    setDrafts((d) => ({ ...d, [log.exId]: { ...draftOf(log, tpl), ...p } }))

  const addSet = (log: ExerciseLog, tpl: ExerciseTpl) => {
    const dr = draftOf(log, tpl)
    const load = num(dr.load)
    const reps = Math.round(num(dr.reps))
    if (!(load >= 0) || !(reps > 0)) return
    updateLive((l) => ({
      ...l,
      exercises: l.exercises.map((e) =>
        e.exId === log.exId ? { ...e, sets: [...e.sets, { load, reps, rir: dr.rir, pain: dr.pain, e1rm: e1rm(load, reps) }] } : e,
      ),
    }))
    setDrafts((d) => {
      const n = { ...d }
      delete n[log.exId]
      return n
    })
    if (auto) timer.start(autoRest(tpl))
  }

  const removeSet = (exId: string, idx: number) =>
    updateLive((l) => ({ ...l, exercises: l.exercises.map((e) => (e.exId === exId ? { ...e, sets: e.sets.filter((_, i) => i !== idx) } : e)) }))

  const finish = () => {
    if (!live) return
    const done: WorkoutLog = {
      ...live,
      endedAt: new Date().toISOString(),
      exercises: live.exercises.filter((e) => e.sets.length > 0),
    }
    update((d) => ({ ...d, logs: [...d.logs, done], live: null }))
    setSummary(done)
    setDrafts({})
    timer.stop()
    setConfirm(null)
  }

  const setsDone = live ? live.exercises.reduce((s, e) => s + e.sets.length, 0) : 0
  const setsTotal = live ? live.exercises.reduce((s, e) => s + e.targetSets, 0) : 0
  const history = painAlerts(db)

  // ---------- Écran d'accueil (aucune séance en cours) ----------
  if (!live) {
    const sessions = activeSessions(db)
    const todaySession = sessionForDate(db, today)
    return (
      <div className="space-y-4">
        <PageTitle title="Séance Live" subtitle="Une série = charge, reps, RIR. Le reste est calculé pour toi." />
        {summary && (
          <Alert tone="green">
            <div className="font-semibold">Séance « {summary.sessionName} » enregistrée.</div>
            <ul className="mt-1 space-y-0.5 text-xs">
              {summary.exercises.map((e) => (
                <li key={e.exId}>{e.name} — {e.sets.map((s) => `${fmt(s.load, 2)}×${s.reps}`).join(' · ')} (e1RM {fmt(bestE1rm(e))} kg)</li>
              ))}
            </ul>
          </Alert>
        )}
        <Card title="Choisis ta séance" icon={<Dumbbell size={16} className="text-emerald-600" />}>
          <div className="grid gap-3 sm:grid-cols-2">
            {sessions.map((s) => (
              <button
                key={s.id}
                onClick={() => startSession(s)}
                className={`rounded-2xl border p-4 text-left transition hover:border-emerald-500 ${todaySession?.id === s.id ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40' : 'border-slate-200 dark:border-slate-700'}`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold">{s.name}</span>
                  {todaySession?.id === s.id && <Badge tone="green">Aujourd’hui</Badge>}
                </div>
                <div className="mt-1 text-xs text-slate-600 dark:text-slate-400">{s.exercises.length} exercices · {s.exercises.reduce((a, e) => a + e.sets, 0)} séries</div>
                <div className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-emerald-700 dark:text-emerald-400"><Play size={14} /> Démarrer</div>
              </button>
            ))}
          </div>
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">Échauffement progressif avant la première série dure : il n’est pas compté dans le journal.</p>
        </Card>
        <Card title="Ma fiche pour la salle">
          <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">Copie la fiche dans Notion : exercices et charges conseillées. Note ton RIR à la salle, puis recolle-la ci-dessous.</p>
          <div className="flex flex-wrap gap-2">
            {sessions.map((s) => {
              const date = sheetDate(db, s, today)
              return <CopyButton key={s.id} variant="soft" label={`${s.name} · ${fmtShort(date)}`} doneLabel="Fiche copiée !" getText={() => buildSheet(db, s, date)} />
            })}
          </div>
        </Card>
        <Card title="Séance déjà notée ailleurs ?">
          <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">Colle tes notes Notion : charges, reps, RIR et douleurs sont repris pour les prochains conseils.</p>
          <Btn onClick={() => { setImported(0); setNotesOpen(true) }}><ClipboardPaste size={16} /> Coller mes notes</Btn>
          {imported > 0 && <p className="mt-2 text-sm text-emerald-700 dark:text-emerald-400">{imported} séance{imported > 1 ? 's' : ''} ajoutée{imported > 1 ? 's' : ''}.</p>}
        </Card>
        <TimerPanel timer={timer} />
        <Modal open={notesOpen} wide title="Coller mes notes de séance" onClose={() => setNotesOpen(false)}>
          <NotesImport onDone={(n) => { setImported(n); setNotesOpen(false) }} />
        </Modal>
      </div>
    )
  }

  // ---------- Séance en cours ----------
  return (
    <div className="space-y-4">
      <PageTitle
        title={live.sessionName}
        subtitle={`${fmtLong(live.date)} · semaine ${week || 1} · RIR cible ${rir.label} · ${setsDone}/${setsTotal} séries`}
      />
      <RestBar timer={timer} />
      <div className="flex items-center justify-between text-sm">
        <label className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
          <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} className="h-4 w-4 accent-emerald-600" />
          Lancer le repos automatiquement après chaque série
        </label>
      </div>

      {live.exercises.map((log) => {
        const tpl = findTpl(db, live.sessionId, log.exId)
        if (!tpl) return null
        const last = lastPerformance(db, { id: log.exId, name: log.name })
        const sug = suggest(last?.ex, tpl, week, daysSinceExercise(db, { id: log.exId, name: log.name }, today))
        const dr = draftOf(log, tpl)
        const painHere = log.sets.some((s) => s.pain) || dr.pain
        const twice = history.find((h) => h.name === log.name && h.twice)
        const full = log.sets.length >= log.targetSets
        const sugTone = { up: 'text-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 dark:text-emerald-300', reps: 'text-sky-700 bg-sky-50 dark:bg-sky-950/50 dark:text-sky-300', down: 'text-amber-700 bg-amber-50 dark:bg-amber-950/50 dark:text-amber-300', pain: 'text-rose-700 bg-rose-50 dark:bg-rose-950/50 dark:text-rose-300', first: 'text-slate-600 bg-slate-50 dark:bg-slate-800 dark:text-slate-300' }[sug.kind]
        const best = bestE1rm(log)
        return (
          <Card key={log.exId}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <h3 className="text-base font-semibold">{log.name}</h3>
                  {isFocused(tpl, db.program.focus) && <Badge tone="amber">+Volume</Badge>}
                  {tpl.superset && <Badge tone="blue">Superset</Badge>}
                </div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <Badge>{log.targetSets} séries · {log.repMin}–{log.repMax} reps</Badge>
                  <Badge tone="blue">RIR {rir.label}</Badge>
                  <Badge>Repos {tpl.kind === 'poly' ? '2–3 min' : '90–120 s'}</Badge>
                </div>
              </div>
              <Badge tone={full ? 'green' : 'slate'}>{log.sets.length}/{log.targetSets}</Badge>
            </div>

            <div className={`mt-3 flex items-start gap-2 rounded-xl px-3 py-2 text-sm ${sugTone}`}>
              <TrendingUp size={15} className="mt-0.5 shrink-0" />
              <span>{sug.text}</span>
            </div>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{tpl.cue}</p>

            {/* Séries faites */}
            {log.sets.length > 0 && (
              <ul className="mt-3 space-y-1.5">
                {log.sets.map((s, i) => (
                  <li key={i} className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800/60">
                    <span className="flex items-center gap-2">
                      <Check size={14} className="text-emerald-600" />
                      <b>Série {i + 1}</b> · {fmt(s.load, 2)} kg × {s.reps} · RIR {s.rir}
                      {s.pain && <Badge tone="red">Douleur</Badge>}
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="tabular-nums text-lg font-extrabold text-slate-900 dark:text-white">{fmt(s.e1rm)}<span className="ml-1 text-xs font-semibold text-slate-600 dark:text-slate-300">kg e1RM</span></span>
                      <button onClick={() => removeSet(log.exId, i)} className="rounded p-1 text-slate-500 dark:text-slate-400 hover:text-rose-600" aria-label="Supprimer la série"><Trash2 size={14} /></button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {best > 0 && (
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Meilleur e1RM du jour : {fmt(best)} kg{last ? ` (dernière fois : ${fmt(bestE1rm(last.ex))} kg)` : ''}
              </p>
            )}

            {/* Saisie de la prochaine série */}
            <div className="mt-3 rounded-2xl border border-emerald-200 bg-emerald-50/40 p-3 dark:border-emerald-900 dark:bg-emerald-950/20">
              <div className="mb-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">{full ? `Série bonus ${log.sets.length + 1}` : `Série ${log.sets.length + 1}`}</div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="mb-1 text-xs text-slate-600 dark:text-slate-400">Charge (kg)</div>
                  <div className="flex items-center gap-1">
                    <button className="h-10 w-9 rounded-xl bg-white text-slate-700 dark:text-slate-300 shadow-sm dark:bg-slate-800" onClick={() => patchDraft(log, tpl, { load: fmt(Math.max(0, (num(dr.load) || 0) - tpl.increment), 2) })} aria-label="Moins de charge"><Minus size={14} className="mx-auto" /></button>
                    <input inputMode="decimal" className={`${inputCls} text-center text-lg font-semibold`} value={dr.load} onChange={(e) => patchDraft(log, tpl, { load: e.target.value })} placeholder="0" />
                    <button className="h-10 w-9 rounded-xl bg-white text-slate-700 dark:text-slate-300 shadow-sm dark:bg-slate-800" onClick={() => patchDraft(log, tpl, { load: fmt((num(dr.load) || 0) + tpl.increment, 2) })} aria-label="Plus de charge"><Plus size={14} className="mx-auto" /></button>
                  </div>
                </div>
                <div>
                  <div className="mb-1 text-xs text-slate-600 dark:text-slate-400">Reps réalisées</div>
                  <div className="flex items-center gap-1">
                    <button className="h-10 w-9 rounded-xl bg-white text-slate-700 dark:text-slate-300 shadow-sm dark:bg-slate-800" onClick={() => patchDraft(log, tpl, { reps: String(Math.max(0, (num(dr.reps) || 0) - 1)) })} aria-label="Moins une rep"><Minus size={14} className="mx-auto" /></button>
                    <input inputMode="numeric" className={`${inputCls} text-center text-lg font-semibold`} value={dr.reps} onChange={(e) => patchDraft(log, tpl, { reps: e.target.value })} placeholder="0" />
                    <button className="h-10 w-9 rounded-xl bg-white text-slate-700 dark:text-slate-300 shadow-sm dark:bg-slate-800" onClick={() => patchDraft(log, tpl, { reps: String((num(dr.reps) || 0) + 1) })} aria-label="Plus une rep"><Plus size={14} className="mx-auto" /></button>
                  </div>
                </div>
              </div>
              <div className="mt-3">
                <div className="mb-1 text-xs text-slate-600 dark:text-slate-400">RIR réel (reps en réserve)</div>
                <div className="grid grid-cols-5 gap-1.5">
                  {[0, 1, 2, 3, 4].map((r) => (
                    <button
                      key={r}
                      onClick={() => patchDraft(log, tpl, { rir: r })}
                      className={`h-10 rounded-xl text-sm font-semibold transition ${dr.rir === r ? 'bg-[#1C3426] text-[#F4F1EA] dark:bg-[#74A87F] dark:text-[#10170F]' : 'bg-white text-slate-600 shadow-sm dark:bg-slate-800 dark:text-slate-300'}`}
                    >
                      {r === 4 ? '4+' : r}
                    </button>
                  ))}
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-sm text-rose-700 dark:text-rose-300">
                  <input type="checkbox" checked={dr.pain} onChange={(e) => patchDraft(log, tpl, { pain: e.target.checked })} className="h-4 w-4 accent-rose-600" />
                  Douleur articulaire
                </label>
                <Btn variant="primary" className="px-5 py-2.5" onClick={() => addSet(log, tpl)} disabled={!(num(dr.reps) > 0)}>
                  <Check size={16} /> Valider la série
                </Btn>
              </div>
              {num(dr.load) > 0 && num(dr.reps) > 0 && (
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">e1RM estimé (Epley) : {fmt(e1rm(num(dr.load), Math.round(num(dr.reps))))} kg</p>
              )}
            </div>

            {painHere && (
              <Alert tone="red" className="mt-3">
                <div className="flex gap-2"><ShieldAlert size={16} className="mt-0.5 shrink-0" />
                  <div>
                    <b>Douleur articulaire signalée.</b> Arrête cet exercice maintenant et remplace-le par une variante sans douleur. Si elle persiste ou revient à la prochaine séance, consulte un kiné ou un médecin.
                    {twice && <div className="mt-1 font-semibold">Deuxième séance de suite avec douleur sur cet exercice : rendez-vous chez le kiné avant de reprendre.</div>}
                  </div>
                </div>
              </Alert>
            )}
          </Card>
        )
      })}

      <Alert tone="blue">Vertige, malaise, palpitations ou douleur dans la poitrine : arrête la séance et demande un avis médical.</Alert>

      <div className="flex flex-wrap gap-2">
        <Btn variant="primary" className="flex-1 py-3 text-base" onClick={() => (setsDone === 0 ? setConfirm('finish-empty') : finish())}>
          <Check size={16} /> Terminer et enregistrer la séance
        </Btn>
        <Btn variant="danger" onClick={() => setConfirm('discard')}><Trash2 size={16} /> Abandonner</Btn>
      </div>

      <Confirm
        open={confirm === 'finish-empty'}
        title="Aucune série enregistrée"
        message="Tu n’as validé aucune série. Terminer maintenant va fermer la séance sans rien sauvegarder dans l’historique."
        confirmLabel="Fermer la séance"
        danger
        onConfirm={() => { update((d) => ({ ...d, live: null })); setConfirm(null); timer.stop() }}
        onCancel={() => setConfirm(null)}
      />
      <Confirm
        open={confirm === 'discard'}
        title="Abandonner la séance ?"
        message="Les séries déjà validées de cette séance seront perdues."
        confirmLabel="Abandonner"
        danger
        onConfirm={() => { update((d) => ({ ...d, live: null })); setConfirm(null); timer.stop() }}
        onCancel={() => setConfirm(null)}
      />
      <div className="h-28" aria-hidden="true" />
    </div>
  )
}
