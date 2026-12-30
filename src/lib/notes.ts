// Lecture de séances notées à la main (Notion, Notes) : un titre « Séance … », puis un exercice par bloc.
//   Lat Pulldown Neutral (réglage) :
//   - 45kg x12 : pas de douleurs, RIR 2
//   Curl A X Triceps B :               ← superset
//   - 10kg x15 + 15kg x15 : commentaire + commentaire
import type { Db, ExerciseLog, SessionTpl, SetLog, WorkoutLog } from '../types'
import { daysSinceExercise, e1rm, fmt, lastPerformance, suggest, targetRir, uid, weekOf } from './calc'
import { addDays, weekdayOf } from './dates'
import { norm } from './csv'

export interface NoteExercise {
  name: string
  sets: (SetLog & { rirGuessed?: boolean })[]
}
export interface NoteSession {
  title: string
  /** AAAA-MM-JJ si une date est écrite dans les notes, sinon vide. */
  date: string
  exercises: NoteExercise[]
  /** Lignes qui ressemblent à une série mais n'ont pas pu être lues. */
  ignored: string[]
}

const DEFAULT_RIR = 2
// Série d'une fiche pas encore faite : le RIR est resté « ? ».
const TODO_RE = /rir\s*\?/i
const SET_RE = /^(?:(\d+(?:[.,]\d+)?)\s*kg|pdc)\s*[x×]\s*(\d+)\s*(?:secs?|s)?$/i
const clampRir = (n: number) => Math.min(4, Math.max(0, n))

function parseComment(comment: string) {
  const c = norm(comment.replace(/(\d)\s*-\s*(\d)/g, '$1a$2'))
  // « pas de douleurs » ne doit pas compter comme une douleur.
  const rest = c.replace(/(pas|aucune|sans) (de |d )?(douleur|gene|inflammation)s?/g, '')
  const pain = /douleur|inflammation|gene\b|blessure/.test(rest)
  // « RIR 4-5 » : on retient la valeur basse, la plus prudente pour la suite.
  const m = /rir (\d+)/.exec(c)
  return { pain, rir: m ? clampRir(Number(m[1])) : DEFAULT_RIR, rirGuessed: !m }
}

/** « 12/10/2026 », « 2026-10-12 » ou « 12/10 » (année donnée). */
function findDate(line: string, year: number): string {
  const iso = /(\d{4})-(\d{2})-(\d{2})/.exec(line)
  if (iso) return iso[0]
  const fr = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b/.exec(line)
  if (!fr) return ''
  const [, d, m, y] = fr
  if (Number(m) < 1 || Number(m) > 12 || Number(d) < 1 || Number(d) > 31) return ''
  return `${y ?? year}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
}

export function parseNotes(text: string, year = new Date().getFullYear()): NoteSession[] {
  const sessions: NoteSession[] = []
  let session = null as NoteSession | null // affectée par open() : évite que TypeScript la croie toujours nulle
  let names: string[] = [] // exercice(s) du bloc en cours (2 pour un superset)
  const open = (title: string, date = '') => {
    session = { title, date, exercises: [], ignored: [] }
    sessions.push(session)
    return session
  }

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\*\*|__/g, '').trim()
    if (!line) continue
    const body = line.replace(/^[-•*–]\s*/, '')
    const head = line.replace(/^#+\s*/, '')
    if (/^(#+\s*)?s[ée]ance\b/i.test(line)) {
      open(head.replace(/\s*:\s*$/, ''), findDate(head, year))
      names = []
      continue
    }
    const setPart = body.split(':')[0].trim()
    const looksLikeSet = /^(\d+([.,]\d+)?\s*kg|\?\s*kg|pdc)/i.test(setPart)
    if (!looksLikeSet) {
      // En-tête d'exercice : finit par « : » et n'est pas une puce.
      if (/:$/.test(line) && !/^[-•–]/.test(line)) {
        const label = head.replace(/\s*:$/, '').replace(/\([^)]*\)/g, '').trim()
        names = /^[ée]chauffement/i.test(label) ? [] : label.split(/\s+X\s+/).map((n) => n.trim()).filter(Boolean)
      } else if (session && !session.exercises.length && findDate(line, year)) session.date = findDate(line, year)
      else if (!session && findDate(line, year)) open('Séance', findDate(line, year))
      continue
    }
    if (!names.length) continue
    const current: NoteSession = session ?? open('Séance')
    const colon = body.indexOf(':')
    const left = colon < 0 ? body : body.slice(0, colon)
    const comment = colon < 0 ? '' : body.slice(colon + 1).trim()
    if (/[ée]chauffement/i.test(comment)) continue
    const comments = names.length > 1 ? comment.split('+') : [comment]
    const todo = names.map((_, i) => TODO_RE.test(comments[i] ?? comment))
    if (todo.every(Boolean)) continue
    const parts = left.split('+').map((p) => SET_RE.exec(p.trim()))
    if (parts.length !== names.length || parts.some((p, i) => !p && !todo[i])) {
      current.ignored.push(line)
      continue
    }
    parts.forEach((p, i) => {
      if (todo[i]) return
      const load = Number((p![1] ?? '0').replace(',', '.'))
      const reps = Number(p![2])
      const c = parseComment(comments[i] ?? comment)
      let ex = current.exercises.find((e) => e.name === names[i])
      if (!ex) current.exercises.push((ex = { name: names[i], sets: [] }))
      ex.sets.push({ load, reps, rir: c.rir, rirGuessed: c.rirGuessed, pain: c.pain, e1rm: e1rm(load, reps) })
    })
  }
  return sessions.filter((s) => s.exercises.length)
}

// ---------- Correspondance avec les exercices du programme ----------
// Noms que tu utilises dans tes notes → noms du programme.
const ALIASES: Record<string, string> = {
  'incline db bench': 'Développé incliné haltères (15 à 30°)',
  'lat pulldown neutral': 'Tirage vertical prise neutre',
  'cable lateral raise': 'Élévation latérale poulie',
  'incline db curl': 'Curl incliné haltères',
  'curl corde': 'Curl corde',
  'pushdowns triceps': 'Pushdown triceps',
  'pushdown triceps': 'Pushdown triceps',
}

export function programExercises(db: Db) {
  const out = new Map<string, { id: string; name: string; repMin: number; repMax: number }>()
  for (const list of Object.values(db.program.splits)) {
    for (const s of list) for (const e of s.exercises) if (!out.has(norm(e.name))) out.set(norm(e.name), { id: e.id, name: e.name, repMin: e.repMin, repMax: e.repMax })
  }
  return out
}

/** Nom proposé pour un exercice des notes : ton choix précédent, sinon la table, sinon le nom tel quel. */
export function suggestName(db: Db, noteName: string): string {
  const key = norm(noteName)
  const wanted = db.settings.exerciseAliases?.[key] ?? ALIASES[key] ?? noteName
  const known = programExercises(db)
  // Les parenthèses sont retirées à la lecture des notes : on compare aussi les noms sans elles.
  const bare = (n: string) => norm(n.replace(/\([^)]*\)/g, ''))
  return (known.get(norm(wanted)) ?? [...known.values()].find((e) => bare(e.name) === bare(wanted)))?.name ?? wanted
}

/** Séance du programme citée dans un titre (« Séance : Lower A, 04/01/2027 »). */
function programSession(db: Db, title: string): SessionTpl | undefined {
  const t = ` ${norm(title)} `
  return Object.values(db.program.splits).flat().sort((a, b) => b.name.length - a.name.length).find((x) => t.includes(` ${norm(x.name)} `))
}

export function toLog(db: Db, s: NoteSession, date: string, mapping: Record<string, string>): WorkoutLog {
  const known = programExercises(db)
  const session = programSession(db, s.title)
  // Un même exercice existe dans plusieurs séances : celui de la séance citée passe en premier.
  for (const e of session?.exercises ?? []) known.set(norm(e.name), { id: e.id, name: e.name, repMin: e.repMin, repMax: e.repMax })
  const exercises: ExerciseLog[] = s.exercises.map((e) => {
    const name = mapping[e.name] ?? suggestName(db, e.name)
    const k = known.get(norm(name))
    return {
      exId: k?.id ?? `import:${norm(name).replace(/ /g, '-')}`,
      name: k?.name ?? name,
      repMin: k?.repMin ?? 8,
      repMax: k?.repMax ?? 12,
      targetSets: e.sets.length,
      sets: e.sets.map(({ load, reps, rir, pain, e1rm }) => ({ load, reps, rir, pain, e1rm })),
    }
  })
  return {
    id: uid(),
    date,
    sessionId: session?.id ?? 'import',
    sessionName: session?.name ?? s.title,
    week: weekOf(date, db.settings.blockStart),
    startedAt: `${date}T12:00:00.000Z`,
    endedAt: `${date}T12:00:00.000Z`,
    exercises,
    source: 'csv',
  }
}

/** La même séance (date + séries) est-elle déjà enregistrée ? */
export function alreadyImported(db: Db, log: WorkoutLog): boolean {
  const print = (l: WorkoutLog) => l.exercises.flatMap((e) => e.sets.map((s) => `${s.load}x${s.reps}`)).sort().join('|')
  return db.logs.some((l) => l.date === log.date && print(l) === print(log))
}

// ---------- Fiche de séance à copier dans Notion ----------
/** Prochaine date prévue pour cette séance (pas avant le début du bloc). */
export function sheetDate(db: Db, session: SessionTpl, today: string): string {
  const from = today < db.settings.blockStart ? db.settings.blockStart : today
  for (let i = 0; i < 7; i++) {
    const d = addDays(from, i)
    if (session.weekdays.includes(weekdayOf(d))) return d
  }
  return from
}

/** Fiche au format des notes, avec les charges conseillées. Il reste à corriger les reps et à noter le RIR. */
export function buildSheet(db: Db, session: SessionTpl, date: string): string {
  const week = weekOf(date, db.settings.blockStart)
  const rir = targetRir(week)
  const prep = session.exercises.map((e) => {
    const last = lastPerformance(db, e)
    const sug = suggest(last?.ex, e, week, daysSinceExercise(db, e, date))
    const start = /(\d+(?:[.,]\d+)?)\s*kg/i.exec(e.startLoad ?? '')
    const kg = sug.load ?? (start ? Number(start[1].replace(',', '.')) : undefined)
    const load = kg === undefined ? '?kg' : kg === 0 ? 'PDC' : `${fmt(kg, 2).replace(/\s/g, '')}kg`
    const pain = sug.kind === 'pain' ? ', douleur la dernière fois : remplace si besoin' : ''
    return { e, set: `${load} x${sug.reps ?? e.repMin}`, info: `${e.sets} x ${e.repMin}-${e.repMax}, repos ${e.restSec} s${pain}` }
  })

  const out = [`## Séance : ${session.name}, ${date.split('-').reverse().join('/')}`, '',
    `Semaine ${Math.max(week, 1)}, RIR visé ${rir.label}. Corrige la charge et les reps, puis remplace chaque ? par ton RIR.`, '']
  for (let i = 0; i < prep.length; i++) {
    const a = prep[i]
    const b = a.e.superset && prep[i + 1]?.e.superset === a.e.superset ? prep[++i] : null
    out.push(b ? `${a.e.name} (${a.info}) X ${b.e.name} (${b.info}) :` : `${a.e.name} (${a.info}) :`, '')
    const n = b ? Math.max(a.e.sets, b.e.sets) : a.e.sets
    for (let k = 0; k < n; k++) out.push(b ? `- ${a.set} + ${b.set} : RIR ? + RIR ?` : `- ${a.set} : RIR ?`)
    out.push('')
  }
  return out.join('\n')
}
