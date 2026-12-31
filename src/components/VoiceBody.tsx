// Acting Lab › Voix & Corps : séance guidée, P1, P4, mesures, échéances et garde-fous.
import { useEffect, useState } from 'react'
import { Dices, Timer } from 'lucide-react'
import type { ActingDeadline, ActingLog, VoiceMeasure } from '../types'
import { useDb } from '../lib/store'
import { fmtFull, fmtShort, fmtTime, todayStr } from '../lib/dates'
import { fmt, uid } from '../lib/calc'
import { useRestTimer } from '../lib/timer'
import {
  DICE, EXERCISES, FORMATS, SAFETY_TEXT, TONGUE_TWISTERS, coachAlerts, doneThisWeek, exerciseOf, lastWith, logOf, lunchNote, mechanicalSignal,
  orlAlert, passageDate, patchLog, textTitle, videoGrid, nextSchoolDeadline, rollP1, saveMeasure, suggestedFormat, toggleStep, toggleWeek, trainedToday, videoDue, acting,
} from '../lib/actingRoutine'
import { AlexandrinTag, FormatPicker, FreshBanner, InternalWeek } from './ActingCommon'
import { CheckBox } from './HabitsPanel'
import { Alert, Btn, Card, Field, NumField, inputCls } from './ui'

const FOLLOW_UP: Record<string, [('partnerName' | 'chosenPiece' | 'resonanceIdea' | 'choraleNotes' | 'replicaPartner'), string][]> = {
  resonances: [['partnerName', 'Binôme'], ['chosenPiece', 'Pièce choisie'], ['resonanceIdea', 'Idée de résonance']],
  alexandrins: [['partnerName', 'Binôme'], ['chosenPiece', 'Pièce choisie'], ['choraleNotes', 'Notes sur la chorale']],
  'en-scene': [['partnerName', 'Binôme'], ['chosenPiece', 'Pièce choisie'], ['replicaPartner', 'Je donne la réplique à']],
}

/** Programme officiel et suivi léger d'une échéance de l'école, repliés sous ses dates. */
function SchoolDetails({ deadline: d, open, onChange }: { deadline: ActingDeadline; open: boolean; onChange: (patch: Partial<ActingDeadline>) => void }) {
  if (!d.format) return null
  return (
    <details className="mt-1" open={open}>
      <summary className="muted cursor-pointer text-xs">Programme{open ? ' · prochaine échéance' : ''}</summary>
      <div className="mt-1 space-y-1.5">
        <p className="muted text-xs">{[d.format, d.duration, d.constraints].filter(Boolean).join(' · ')}</p>
        {!!d.repertoire?.length && <p className="muted text-xs">Répertoire : {d.repertoire.join(', ')}</p>}
        {FOLLOW_UP[d.id]?.map(([key, label]) => (
          <Field key={key} label={label}><input className={inputCls} value={d[key] ?? ''} onChange={(e) => onChange({ [key]: e.target.value })} /></Field>
        ))}
        {d.id === 'resonances' && <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-sky-500" checked={!!d.soundCueReady} onChange={(e) => onChange({ soundCueReady: e.target.checked })} /> Son prêt à lancer</label>}
        {d.id !== 'mises-en-jeu' && (
          <Field label="Attendus officiels (un par ligne)">
            <textarea className={inputCls} rows={3} placeholder="À renseigner depuis le livret de l’école" value={(d.criteria ?? []).join('\n')}
              onChange={(e) => onChange({ criteria: e.target.value.split('\n') })}
              onBlur={() => onChange({ criteria: [...new Set((d.criteria ?? []).map((c) => c.trim()).filter(Boolean))] })} />
          </Field>
        )}
      </div>
    </details>
  )
}

/** Cartes blanches et liste culture : données facultatives, sans écran dédié. */
function CartesBlanches() {
  const { db, update } = useDb()
  const [title, setTitle] = useState('')
  const list = db.actingLab.cartesBlanches ?? []
  const culture = db.actingLab.cultureBacklog
  const save = (cartesBlanches: typeof list) => update((d) => ({ ...d, actingLab: { ...d.actingLab, cartesBlanches } }))
  return (
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer font-semibold">Cartes blanches et culture</summary>
      <ul className="mt-2 space-y-1.5">
        {list.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 flex-1">{c.title}</span>
            <input type="date" aria-label={`Date ${c.title}`} className={inputCls} value={c.date} onChange={(e) => save(list.map((x) => (x.id === c.id ? { ...x, date: e.target.value } : x)))} />
            <select aria-label={`Statut ${c.title}`} className={inputCls} value={c.status} onChange={(e) => save(list.map((x) => (x.id === c.id ? { ...x, status: e.target.value as typeof c.status } : x)))}>
              <option value="idee">Idée</option><option value="en-cours">En cours</option><option value="fait">Fait</option>
            </select>
            <button className="muted text-xs" onClick={() => window.confirm('Supprimer cette carte blanche ?') && save(list.filter((x) => x.id !== c.id))}>Supprimer</button>
          </li>
        ))}
      </ul>
      <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (!title.trim()) return; save([...list, { id: uid(), title: title.trim(), date: '', status: 'idee' }]); setTitle('') }}>
        <input className={inputCls} placeholder="Nouvelle carte blanche" value={title} onChange={(e) => setTitle(e.target.value)} />
        <Btn type="submit">Ajouter</Btn>
      </form>
      {culture && (
        <div className="muted mt-2 space-y-1 text-xs">
          <p>Films : {culture.films.join(', ')}</p>
          <p>Livres : {culture.books.join(' · ')}</p>
          {!!culture.resources.length && <p>Ressources : {culture.resources.join(', ')}</p>}
        </div>
      )}
    </details>
  )
}

/** Chronomètre : arrêt = valeur en secondes, au dixième. */
function Stopwatch({ label, value, onStop }: { label: string; value?: number; onStop: (sec: number | undefined) => void }) {
  const [start, setStart] = useState<number | null>(null)
  const [now, setNow] = useState(0)
  useEffect(() => {
    if (start === null) return
    const id = window.setInterval(() => setNow(Date.now()), 100)
    return () => window.clearInterval(id)
  }, [start])
  const live = start === null ? undefined : Math.max(0, Math.round((now - start) / 100) / 10)
  return (
    <Field label={label}>
      <div className="flex gap-1.5">
        {start === null
          ? <NumField value={value} placeholder="s" onCommit={(v) => onStop(v && v > 0 ? v : undefined)} />
          : <div className={`${inputCls} tabular-nums`}>{fmt(live, 1)} s</div>}
        <Btn variant={start === null ? 'soft' : 'primary'} onClick={() => {
          if (start === null) { const t = Date.now(); setNow(t); setStart(t) } else { onStop(Math.round((Date.now() - start) / 100) / 10); setStart(null) }
        }}>{start === null ? 'Chrono' : 'Stop'}</Btn>
      </div>
    </Field>
  )
}

export default function VoiceBody() {
  const { db, update } = useDb()
  const today = todayStr()
  const log = logOf(db, today)
  const format = log?.format ?? suggestedFormat(db, today)
  const routine = acting(db)
  const timer = useRestTimer()
  const [running, setRunning] = useState('')
  const [dice, setDice] = useState<number[] | null>(null)
  const [twister, setTwister] = useState(0)
  const measure = routine.weeklyMeasures.find((m) => m.date === today)
  const orl = orlAlert(db, today)

  const setLog = (patch: Partial<ActingLog>) => update((d) => patchLog(d, today, patch))
  const setMeasure = (patch: Partial<VoiceMeasure>) => update((d) => saveMeasure(d, today, patch))
  const grid = videoGrid(db, today)
  const school = nextSchoolDeadline(db, today)
  const setRoutine = (patch: Partial<typeof routine>) => update((d) => ({ ...d, actingRoutine: { ...d.actingRoutine, ...patch } }))
  const setAlerts = (patch: Partial<typeof routine.alerts>) => setRoutine({ alerts: { ...routine.alerts, ...patch } })
  const startTimer = (code: string, sec: number) => { setRunning(code); timer.start(sec) }
  const setTrial = (i: number, v: number | undefined) => {
    const trials = [0, 1, 2].map((n) => (n === i ? v ?? 0 : measure?.tmpSecTrials[n] ?? 0))
    setMeasure({ tmpSecTrials: trials })
  }
  const setDeadline = (id: string, patch: Partial<ActingDeadline>) => setRoutine({ deadlines: routine.deadlines.map((x) => (x.id === id ? { ...x, ...patch } : x)) })
  const lastTmp = lastWith(db, 'tmpBestSec')
  const lastSz = lastWith(db, 'szRatio')

  const text = (key: 'variationP4' | 'bodyInventory' | 'notes', label: string, placeholder: string) => (
    <Field label={label}><input key={`${key}-${log?.[key] ?? ''}`} className={inputCls} defaultValue={log?.[key] ?? ''} placeholder={placeholder} onBlur={(e) => e.target.value !== (log?.[key] ?? '') && setLog({ [key]: e.target.value })} /></Field>
  )
  const score = (label: string, value: number | undefined, from: number, to: number, onPick: (n: number) => void) => (
    <Field label={label}>
      <select className={inputCls} value={value ?? ''} onChange={(e) => e.target.value !== '' && onPick(Number(e.target.value))}>
        <option value="">—</option>
        {Array.from({ length: to - from + 1 }, (_, i) => from + i).map((n) => <option key={n}>{n}</option>)}
      </select>
    </Field>
  )

  return (
    <div className="space-y-4">
      <FreshBanner />
      {orl && <Alert tone="red"><b>{orl}</b></Alert>}
      {mechanicalSignal(db) && <Alert tone="amber">Signal de mécanique : 3 variations identiques d’affilée — tire P1 et tente une version inédite.</Alert>}
      {coachAlerts(db, today).map((a) => <Alert key={a} tone="amber">{a}</Alert>)}

      <Card title={`Voix & Corps · ${FORMATS[format].name}`} action={log?.validated ? <span className="text-sm font-semibold text-emerald-600">✓ Jour validé</span> : undefined}>
        <div className="mb-3"><InternalWeek /></div>
        <FormatPicker value={format} onPick={(f) => setLog({ format: f })} />
        {trainedToday(db, today) && <p className="mt-2 text-sm"><b>Séance de muscu enregistrée :</b> allège le bloc corps (C1 + C4 suffisent) et relâche le ventre en S1.</p>}
        {FORMATS[format].note && <p className="mt-2 text-sm font-semibold">{FORMATS[format].note}</p>}
        {format === 'd' && <p className="muted mt-2 text-sm">{lunchNote(db, today)}</p>}
        {timer.running || timer.finished ? (
          <p className="sticky top-32 mt-2 flex items-center gap-3 rounded-2xl bg-sky-600 px-4 py-2 text-white" role="timer">
            <Timer size={16} /> <b className="text-xl tabular-nums">{timer.finished ? 'Terminé' : fmtTime(timer.remaining)}</b> <span className="min-w-0 flex-1 truncate text-sm">{running && exerciseOf(running).name}</span>
            <button className="underline" onClick={timer.stop}>Fermer</button>
          </p>
        ) : null}
        <ul className="mt-2 divide-y divide-[color:var(--border-soft)]">
          {FORMATS[format].steps.map((s) => {
            const e = exerciseOf(s.code)
            const on = !!log?.completedStepIds.includes(`${format}:${s.code}`)
            return (
              <li key={s.code} className="flex flex-wrap items-start gap-2 py-2 sm:flex-nowrap">
                <CheckBox on={on} label={e.name} onClick={() => update((d) => toggleStep(d, today, format, s.code))} />
                <details className="min-w-0 flex-1 text-sm">
                  <summary className="cursor-pointer"><b>{s.code}</b> {e.name} <span className="muted">· {fmt(s.sec / 60, 1)} min</span></summary>
                  <p className="muted mt-1 text-xs">{e.goal} {e.how}{e.fresh ? ` Contre la mécanique : ${e.fresh}` : ''} À éviter : {e.avoid}{e.text ? ` Texte : ${e.text}.` : ''}</p>
                </details>
                {s.code === 'R'
                  ? <span className="flex basis-full gap-1.5 pl-8 sm:basis-auto sm:pl-0">{[2, 3, 5].map((m) => <Btn key={m} onClick={() => startTimer('R', m * 60)}>{m} min</Btn>)}</span>
                  : <Btn aria-label={`Minuteur ${e.name}`} onClick={() => startTimer(s.code, s.sec)}><Timer size={14} /></Btn>}
              </li>
            )
          })}
        </ul>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <AlexandrinTag />
          <div className="flex gap-1.5">{[2, 5].map((m) => <Btn key={m} onClick={() => startTimer('R', m * 60)}>Silence {m} min</Btn>)}</div>
        </div>
      </Card>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card title="P1 · Contraintes aléatoires" action={<Btn variant="primary" onClick={() => setDice(rollP1())}><Dices size={14} /> Tirer au sort</Btn>}>
          <div className="grid grid-cols-3 gap-2">
            {DICE.map((d, i) => (
              <div key={d.label} className="rounded-2xl border border-[color:var(--border-soft)] p-2 text-center">
                <div className="muted text-xs">{d.label}</div>
                <div className="font-editorial text-3xl">{dice ? dice[i] : '—'}</div>
                <div className="text-sm">{dice ? d.faces[dice[i] - 1] : 'à tirer'}</div>
              </div>
            ))}
          </div>
          <div className="mt-3 space-y-2 text-sm">
            <label className="flex items-center gap-2"><CheckBox on={doneThisWeek(routine.alerts.weirdVersionWeekDates, today)} label="Version ratée de la semaine" onClick={() => setAlerts({ weirdVersionWeekDates: toggleWeek(routine.alerts.weirdVersionWeekDates, today) })} /> 1 version ratée / absurde cette semaine (droit à l’échec)</label>
            <label className="flex items-center gap-2"><CheckBox on={doneThisWeek(routine.alerts.partnerMeisnerDoneDates, today)} label="Meisner à deux" onClick={() => setAlerts({ partnerMeisnerDoneDates: toggleWeek(routine.alerts.partnerMeisnerDoneDates, today) })} /> Meisner à deux (15 min / sem.)</label>
          </div>
          <div className="mt-3 rounded-2xl border border-[color:var(--border-soft)] p-3 text-sm">
            <p>{TONGUE_TWISTERS[twister]}</p>
            <Btn className="mt-2" onClick={() => setTwister((t) => (t + 1) % TONGUE_TWISTERS.length)}>Virelangue suivant ({twister + 1} / {TONGUE_TWISTERS.length})</Btn>
          </div>
        </Card>

        <Card title="Carnet du jour">
          <div className="space-y-2">
            {text('variationP4', 'P4 · variation jamais faite (3 mots)', 'lent, assis, amusé')}
            {text('bodyInventory', 'C1 · inventaire du corps', 'nuque raide…')}
            <div className="grid grid-cols-2 gap-2">
              {score('Effort vocal (0–10)', log?.effortScore, 0, 10, (n) => setLog({ effortScore: n }))}
              {score('Plaisir (1–5)', log?.pleasureScore, 1, 5, (n) => setLog({ pleasureScore: n }))}
            </div>
            {text('notes', 'Notes', '')}
          </div>
        </Card>
      </div>

      <Card title="Mesures de la semaine" action={videoDue(db, today) ? <span className="muted text-xs">Grille vidéo à refaire (toutes les 2 semaines)</span> : undefined}>
        <p className="muted text-xs">TMP : « a » tenu, 3 essais, le meilleur est gardé. Ne serre pas la gorge pour le record. Ratio s/z : repère autour de 1.</p>
        <div className="mt-2 grid gap-3 sm:grid-cols-3">
          {[0, 1, 2].map((i) => <Stopwatch key={i} label={`TMP · essai ${i + 1}`} value={measure?.tmpSecTrials[i] || undefined} onStop={(v) => setTrial(i, v)} />)}
          <Stopwatch label="« s » tenu" value={measure?.sSec} onStop={(v) => setMeasure({ sSec: v })} />
          <Stopwatch label="« z » tenu" value={measure?.zSec} onStop={(v) => setMeasure({ zSec: v })} />
          <div className="rounded-2xl border border-[color:var(--border-soft)] p-2 text-sm">
            <div>Meilleur TMP : <b>{measure?.tmpBestSec ? `${fmt(measure.tmpBestSec, 1)} s` : '—'}</b></div>
            <div>Ratio s/z : <b>{measure?.szRatio ? fmt(measure.szRatio, 2) : '—'}</b></div>
            <div className="muted text-xs">s &lt; z fréquent au début (débit d’air à réguler sur s avec S1) ; c’est surtout une hausse durable vers/au-dessus de 1+ qui justifie un avis ORL.</div>
            <div className="muted text-xs">Dernier : {lastTmp ? `${fmt(lastTmp.tmpBestSec, 1)} s (${fmtShort(lastTmp.date)})` : '—'} · s/z {lastSz ? fmt(lastSz.szRatio, 2) : '—'}</div>
          </div>
          {measure?.notes && <p className="muted text-xs sm:col-span-3">{measure.notes}</p>}
          <Field label="Intelligibilité (mots mal transcrits, dictée auto)"><NumField value={measure?.dictationErrors} onCommit={(v) => setMeasure({ dictationErrors: v })} /></Field>
          <Field label="Débit (mots / min)"><NumField value={measure?.wordsPerMin} onCommit={(v) => setMeasure({ wordsPerMin: v })} /></Field>
          <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-sky-500" checked={!!measure?.ratedByPeer} onChange={(e) => setMeasure({ ratedByPeer: e.target.checked })} /> Évalué par un camarade</label>
          <p className="muted text-xs sm:col-span-3">{grid.note}</p>
          {grid.criteria.map((c) => <div key={c.id}>{score(`${c.label} (1–5)`, measure?.videoScores?.[c.id], 1, 5, (n) => setMeasure({ videoScores: { ...measure?.videoScores, [c.id]: n } }))}</div>)}
        </div>
      </Card>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card title="Échéances et textes">
          <ul className="space-y-2">
            {routine.deadlines.map((d) => (
              <li key={d.id} className="text-sm">
                <b>{d.title}</b>
                <div className="mt-1 grid grid-cols-2 gap-2">
                  <input type="date" aria-label={`Début ${d.title}`} className={inputCls} value={d.start} onChange={(e) => e.target.value && setDeadline(d.id, { start: e.target.value })} />
                  <input type="date" aria-label={`Fin ${d.title}`} className={inputCls} value={d.end} onChange={(e) => e.target.value && setDeadline(d.id, { end: e.target.value })} />
                </div>
                <SchoolDetails deadline={d} open={d.id === school?.id} onChange={(patch) => setDeadline(d.id, patch)} />
                {d.id === 'classe-libre-1' && (
                  <Field label={passageDate(db, d.id) ? `Ma date de passage (${fmtFull(passageDate(db, d.id)!)})` : 'Ma date de passage (active le mode fraîcheur)'}>
                    <input type="date" className={inputCls} value={passageDate(db, d.id) ?? ''} onChange={(e) => update((x) => {
                      const rounds = { ...x.actingLab.rounds }
                      if (e.target.value) rounds[1] = e.target.value
                      else delete rounds[1]
                      return { ...x, actingLab: { ...x.actingLab, rounds } }
                    })} />
                  </Field>
                )}
              </li>
            ))}
          </ul>
          <CartesBlanches />
          <div className="mt-3 space-y-1.5 text-sm">
            {routine.activeTexts.map((t) => (
              <label key={t.id} className="flex items-center gap-2"><CheckBox on={t.active} label={textTitle(t.title)} onClick={() => setRoutine({ activeTexts: routine.activeTexts.map((x) => (x.id === t.id ? { ...x, active: !x.active } : x)) })} /> {textTitle(t.title)}</label>
            ))}
            <label className="flex items-center gap-2"><CheckBox on={routine.strawOwned} label="Paille étroite" onClick={() => setRoutine({ strawOwned: !routine.strawOwned })} /> Matériel : j’ai ma paille étroite</label>
          </div>
        </Card>

        <Card title="Voix : sécurité">
          <Field label="Enroué depuis le (laisse vide si tout va bien)">
            <input type="date" max={today} className={inputCls} value={routine.alerts.hoarseSinceDate ?? ''} onChange={(e) => setAlerts({ hoarseSinceDate: e.target.value || null })} />
          </Field>
          <p className="muted mt-2 text-xs">Plus de 7 jours d’enrouement : ORL (seuil ameli.fr). {SAFETY_TEXT}</p>
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer font-semibold">Toutes les fiches ({EXERCISES.length})</summary>
            {EXERCISES.map((e) => (
              <details key={e.code} className="mt-1">
                <summary className="cursor-pointer">{e.code} · {e.name} <span className="muted">({e.family}, {fmt(e.sec / 60, 1)} min)</span></summary>
                <p className="muted text-xs">{e.goal} {e.how} Contre la mécanique : {e.fresh} À éviter : {e.avoid}{e.text ? ` Texte : ${e.text}.` : ''}</p>
              </details>
            ))}
          </details>
        </Card>
      </div>
    </div>
  )
}
