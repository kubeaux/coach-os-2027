// Routine d'acting : fiches, formats, validation, garde-fous et indicateurs. Fonctions pures.
import type { ActingFormat, ActingLog, ActingRoutine, Db, VoiceMeasure, VideoCriterion } from '../types'
import { addDays, diffDays, range, weekdayOf } from './dates'
import { mondayOfDay } from './habits'
import { hasFlorent, weekType } from './schedule'

export type Family = 'Corps' | 'Souffle' | 'Voix' | 'Articulation' | 'Jeu / Surprise' | 'Séance'
export interface Exercise {
  code: string; family: Family; name: string; goal: string; how: string; sec: number; fresh: string; avoid: string; text?: string
}
const x = (code: string, family: Family, name: string, sec: number, goal: string, how: string, fresh: string, avoid: string, text?: string): Exercise =>
  ({ code, family, name, sec, goal, how, fresh, avoid, text })

export const EXERCISES: Exercise[] = [
  x('C1', 'Corps', 'Secouage & inventaire', 120, 'Réveiller le corps et repérer les tensions.', 'Secoue mains, bras, jambes, puis note où ça tient.', 'Change l’ordre et la vitesse chaque jour.', 'Secouer sans écouter ce que tu sens.'),
  x('C2', 'Corps', 'Enroulé / déroulé de colonne', 120, 'Libérer le dos et la nuque.', '3 passages lents, genoux souples, tête lourde.', 'Un passage avec un son, un autre en silence.', 'Forcer pour toucher le sol.'),
  x('C3', 'Corps', 'Bassin & appuis', 60, 'Sentir les appuis avant de parler.', 'Cercles de bassin, puis poids d’un pied à l’autre.', 'Ferme les yeux une fois.', 'Verrouiller les genoux.'),
  x('C4', 'Corps', 'Mâchoire, langue, caramel mou', 120, 'Détendre mâchoire et langue.', 'Mâche un caramel imaginaire sur « ng ». Bouchon ou crayon : pas tous les jours, 1–2 min au plus.', 'Varie l’ampleur et le rythme.', 'Ouvrir en force ; stop si craquement ou douleur.'),
  x('C5', 'Corps', 'Mobilité dynamique', 120, 'Mettre le corps en mouvement.', 'Rotations d’épaules, hanches, chevilles, fentes actives.', 'Traverse la pièce différemment.', 'Étirements statiques longs avant de jouer.'),
  x('S1', 'Souffle', 'Respiration basse & « s » tenu', 120, 'Souffle bas et régulier.', 'Inspire sans lever les épaules, puis « sss » long et stable.', 'Adresse le « s » à un point différent.', 'Gainer le ventre à l’inspiration.'),
  x('S2', 'Souffle', '« f » (ou « v ») en saccades', 60, 'Rendre le soutien réactif.', 'Séries de « f » courts, en relâchant entre chaque.', 'Improvise un rythme.', 'Bloquer la gorge entre les saccades.'),
  x('S3', 'Souffle', 'Une pensée, un souffle', 120, 'Lier la respiration au sens.', 'Dis ton texte : une inspiration par idée, à quelqu’un.', 'Coupe les pensées ailleurs qu’hier.', 'Respirer à la ponctuation par réflexe.'),
  x('V1', 'Voix', 'Paille étroite (non négociable)', 180, 'Échauffer la voix sans la fatiguer.', 'Sirènes puis mélodie dans la paille, puis une phrase du texte sans paille.', 'Change la phrase et son destinataire.', 'Pousser l’air ; s’arrêter avant la phrase.', 'Ta phrase du texte actif'),
  x('V2', 'Voix', 'Bouche fermée « mmm » vers ouverte', 120, 'Placer la résonance.', '« mmm » puis ouvre sur une voyelle sans changer la sensation.', 'Cherche une nouvelle voyelle.', 'Serrer les lèvres ou la mâchoire.'),
  x('V3', 'Voix', 'Sirènes « ng »', 60, 'Parcourir la tessiture en douceur.', 'Glisse du grave à l’aigu et retour sur « ng ».', 'Dessine une forme avec ta sirène.', 'Forcer les extrêmes.'),
  x('V4', 'Voix', 'Voyelles adressées 1 m / 4 m / 10 m', 120, 'Projeter par l’adresse, pas par la force (2e cercle, Rodenburg).', 'Envoie chaque voyelle à une cible réelle, de plus en plus loin.', 'Choisis des cibles différentes.', 'Crier pour atteindre la distance.'),
  x('A1', 'Articulation', 'Lèvres et langue « pa-ta-ka »', 60, 'Précision des consonnes.', '« pa-ta-ka » lent, puis plus rapide tant que c’est net.', 'Change la syllabe accentuée.', 'La vitesse avant la netteté.'),
  x('A2', 'Articulation', 'Virelangues', 120, 'Articuler avec une intention.', 'Lent, puis vitesse réelle, puis avec une intention.', 'Tire un virelangue au hasard.', 'Réciter en mode automatique.'),
  x('A3', 'Articulation', 'Finales, « e » muet, liaisons', 120, 'Tenir la fin des mots.', 'Lis un passage en soignant finales et liaisons. 5 vers d’alexandrins (césure 6+6, diérèse), facultatifs jusqu’en S3.', 'Change de passage chaque semaine.', 'Sur-articuler jusqu’à perdre le sens.', 'Alexandrins'),
  x('A4', 'Articulation', 'Articuler la pensée', 120, 'Faire entendre l’idée (d’après Cicely Berry).', 'Une phrase : un verbe d’action, un mot en relief.', 'Déplace le mot en relief.', 'Appuyer tous les mots.'),
  x('P1', 'Jeu / Surprise', 'Contraintes aléatoires', 180, 'Casser les habitudes de jeu.', 'Tire les trois dés et joue ton texte avec.', 'Le tirage décide, pas toi.', 'Relancer jusqu’à un tirage confortable.'),
  x('P2', 'Jeu / Surprise', 'Observation Meisner solo', 60, 'Regarder avant d’interpréter.', '3 comportements précis observés, sans les expliquer.', 'Observe une personne ou un lieu nouveau.', 'Inventer une psychologie.'),
  x('P3', 'Jeu / Surprise', 'Le texte comme réponse', 300, 'Jouer en réaction, pas en récitation.', 'Imagine ce qu’on vient de te dire, puis réponds avec ton texte.', 'Change la réplique imaginée.', 'Préparer ta réaction à l’avance.'),
  x('P4', 'Jeu / Surprise', '1 variation jamais faite', 60, 'Garder une part d’inconnu.', 'Une version inédite, décrite en 3 mots.', 'Elle doit te surprendre.', 'Rejouer ta version préférée.'),
  x('R', 'Jeu / Surprise', 'Récupération silencieuse + eau', 180, 'Arriver reposé.', '2 à 5 min sans parler, eau, 5 à 10 min avant de jouer.', 'Respire sans rien préparer.', 'Refiler son texte pendant le silence.'),
]
const SESSION: Exercise[] = [
  x('ALX', 'Séance', 'Posture (Alexander)', 60, 'Se redresser sans se raidir.', 'Nuque libre, tête qui s’allonge, épaules larges.', '', 'Se tenir « droit » en forçant.'),
  x('ART', 'Séance', 'Articulation muette', 90, 'Entraîner sans bruit.', 'Articule en silence, sans chuchoter.', '', 'Chuchotement forcé.'),
  x('FIL', 'Séance', 'Filage mental', 60, 'Parcourir le texte sans voix.', 'Déroule les pensées, pas les mots.', '', 'Murmurer.'),
  x('FELD', 'Séance', 'Feldenkrais au sol', 600, 'Sentir des mouvements plus faciles.', 'Mouvements lents et petits, pauses fréquentes.', '', 'Chercher la performance.'),
  x('TXT', 'Séance', 'Travail de texte', 1200, 'Avancer sur les textes actifs.', 'Van Gogh ×3 avec P1 ; Chaplin à 50 % puis 80 %, jamais 100 % deux fois de suite ; alexandrins facultatifs jusqu’en S3, recommandés ensuite.', '', 'Filer toujours à fond.'),
  x('MES', 'Séance', 'Mesures de la semaine', 300, 'Suivre le souffle et la voix.', 'TMP, s/z, débit, intelligibilité.', '', 'Serrer la gorge pour un record.'),
  x('REV', 'Séance', 'Silence + revue', 300, 'Récupérer et noter.', 'Silence, eau, puis 3 lignes de bilan.', '', 'Se juger.'),
]
export const exerciseOf = (code: string) => [...EXERCISES, ...SESSION].find((e) => e.code === code)!

export const TONGUE_TWISTERS = [
  'Les chaussettes de l’archiduchesse sont-elles sèches, archi-sèches ?',
  'Un chasseur sachant chasser doit savoir chasser sans son chien.',
  'Si six scies scient six cyprès, six cent six scies scient six cent six cyprès.',
  'Trois tortues trottaient sur trois toits très étroits.',
  'Je veux et j’exige d’exquises excuses.',
  'Ton thé t’a-t-il ôté ta toux ?',
  'Cinq chiens chassent six chats.',
  'Panier, piano, panier, piano.',
]

export interface Step { code: string; sec: number }
const steps = (s: string): Step[] => s.split(' ').map((p) => { const [code, min] = p.split(':'); return { code, sec: Number(min) * 60 } })
const A = 'C1:2 C2:2 C3:1 C4:2 C5:2 S1:2 S2:1 V1:3 V2:2 V3:1 V4:2 A1:1 A2:2 A4:2 P1:3'
export const FORMATS: Record<ActingFormat, { name: string; when: string; steps: Step[]; note?: string }> = {
  a: { name: 'Routine complète', when: 'mardi, vendredi (dimanche facultatif)', steps: steps(A) },
  b: { name: 'Version courte', when: 'journée chargée, partiels, voyage', steps: steps('C1:1 C2:1 C4:1 S1:1 V1:3 A2:1 P1:2') },
  c: { name: 'Échauffement avant cours ou audition', when: 'lundi, mercredi, jeudi, entre 18h45 et 19h15', steps: steps('C1:1 C2:1 C3:1 C4:1 S2:1 V1:2 V4:1 A2:1 S3:1 R:2'), note: 'Pas de filage pleine voix dans l’heure avant de jouer.' },
  d: { name: 'Pause déjeuner discrète', when: 'midi', steps: steps('ALX:1 S1:1 C4:1 V1:1 ART:1.5 FIL:1 P2:1') },
  e: { name: 'Séance longue du week-end', when: 'samedi', steps: [...steps(A), ...steps('FELD:10 TXT:20 P3:5 MES:5 REV:5')] },
}
export const FORMAT_IDS = Object.keys(FORMATS) as ActingFormat[]
export const minutesOf = (f: ActingFormat) => FORMATS[f].steps.reduce((a, s) => a + s.sec, 0) / 60

/** Rappel du midi selon le rythme d'alternance de la semaine. */
export function lunchNote(db: Db, today: string): string {
  const type = weekType(db, mondayOfDay(today))
  if (type === 'cours') return 'Semaine université : si une salle est vide, ajoute A2 + S3 à voix normale.'
  return `${type === 'entreprise' ? 'En entreprise : ' : ''}Muet ou très faible, pas de chuchotement forcé.`
}
/** Le midi discret se propose en plus, en semaine et hors vacances. */
export const lunchOffered = (db: Db, today: string) => weekdayOf(today) <= 5 && weekType(db, mondayOfDay(today)) !== 'vacances'

export const acting = (db: Db): ActingRoutine => ({
  ...db.actingRoutine,
  alerts: { ...db.actingRoutine.alerts, partnerMeisnerDoneDates: db.actingRoutine.alerts?.partnerMeisnerDoneDates ?? [], weirdVersionWeekDates: db.actingRoutine.alerts?.weirdVersionWeekDates ?? [] },
})

/** Format proposé : mar/ven/dim complet, lun/mer/jeu avant cours, sam long ; court en mode fraîcheur. */
export function suggestedFormat(db: Db, today: string): ActingFormat {
  const day = weekdayOf(today)
  const base: ActingFormat = day === 6 ? 'e' : [1, 3, 4].includes(day) ? 'c' : 'a'
  if (freshness(db, today)) return base === 'c' && hasFlorent(db, today) ? 'c' : 'b'
  const format = base === 'c' && !hasFlorent(db, today) ? 'a' : base
  // Journée orange : version courte (l'échauffement avant cours reste).
  return db.dayModes?.[today]?.mode === 'orange' && format !== 'c' ? 'b' : format
}

export const trainedToday = (db: Db, today: string) => db.logs.some((l) => l.date === today && l.exercises.some((e) => e.sets.length))

export const emptyLog = (date: string, format: ActingFormat): ActingLog => ({ date, format, completedStepIds: [] })
export const logOf = (db: Db, date: string) => db.actingRoutine.logs[date]

/** Un format complet, ou tous les exercices de la version courte, valide le jour. Muscu : C2, C3, C5 facultatifs. */
export function isValidated(ids: string[], postSport: boolean): boolean {
  const optional = postSport ? ['C2', 'C3', 'C5'] : []
  const codes = new Set(ids.map((i) => i.split(':')[1]))
  const full = FORMAT_IDS.some((f) => FORMATS[f].steps.every((s) => ids.includes(`${f}:${s.code}`) || optional.includes(s.code)))
  return full || FORMATS.b.steps.every((s) => codes.has(s.code) || optional.includes(s.code))
}

export function patchLog(db: Db, date: string, patch: Partial<ActingLog>): Db {
  const current = logOf(db, date) ?? emptyLog(date, suggestedFormat(db, date))
  const next = { ...current, ...patch }
  if (patch.completedStepIds) {
    next.postSportLight = trainedToday(db, date)
    next.validated = isValidated(next.completedStepIds, next.postSportLight)
  }
  return { ...db, actingRoutine: { ...db.actingRoutine, logs: { ...db.actingRoutine.logs, [date]: next } } }
}

export function toggleStep(db: Db, date: string, format: ActingFormat, code: string): Db {
  const ids = logOf(db, date)?.completedStepIds ?? []
  const id = `${format}:${code}`
  return patchLog(db, date, { format, completedStepIds: ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id] })
}

export function checkAll(db: Db, date: string, format: ActingFormat): Db {
  const ids = new Set(logOf(db, date)?.completedStepIds ?? [])
  for (const s of FORMATS[format].steps) ids.add(`${format}:${s.code}`)
  return patchLog(db, date, { format, completedStepIds: [...ids] })
}

export const WEEK_TARGET = 6
const last7 = (today: string) => range(addDays(today, -6), today)
export const validatedDays = (db: Db, today: string) => last7(today).filter((d) => logOf(db, d)?.validated).length

// ---------- P1 et P4 ----------
export const DICE = [
  { label: 'Intention', faces: ['séduire', 'menacer', 'consoler', 's’excuser', 'se moquer', 'implorer'] },
  { label: 'Adresse', faces: ['une personne proche', 'un groupe', 'soi-même', 'un absent', 'un enfant', 'un ennemi'] },
  { label: 'Espace & corps', faces: ['assis', 'en marchant', 'dos au mur', 'au sol', 'en faisant une action réelle', 'immobile'] },
]
/** Trois dés indépendants, valeurs 1 à 6. */
export const rollP1 = (random: () => number = Math.random): number[] => DICE.map(() => 1 + Math.floor(random() * 6))

const norm = (s: string) => s.toLocaleLowerCase('fr').replace(/\s+/g, '')
export function mechanicalSignal(db: Db): boolean {
  const last = Object.values(db.actingRoutine.logs).filter((l) => l.variationP4?.trim()).sort((a, b) => a.date.localeCompare(b.date)).slice(-3)
  return last.length === 3 && new Set(last.map((l) => norm(l.variationP4!))).size === 1
}

/** Coche (ou décoche) « fait cette semaine » dans une liste de dates. */
export const doneThisWeek = (dates: string[], today: string) => dates.some((d) => mondayOfDay(d) === mondayOfDay(today))
export const toggleWeek = (dates: string[], today: string) =>
  doneThisWeek(dates, today) ? dates.filter((d) => mondayOfDay(d) !== mondayOfDay(today)) : [...dates, today]

// ---------- Échéances et fraîcheur ----------
/** Date de passage Classe Libre : celle du dossier (une seule source). */
export const passageDate = (db: Db, id: string) => (id === 'classe-libre-1' ? db.actingLab.rounds[1] || null : null)

export function freshness(db: Db, today: string): { title: string; date: string } | null {
  for (const d of db.actingRoutine.deadlines) {
    const passage = passageDate(db, d.id)
    // Classe Libre : sans date de passage, pas de bandeau pendant des semaines.
    if (d.id === 'classe-libre-1' && !passage) continue
    const start = passage ?? d.start
    const end = passage ?? d.end
    if (start && today >= addDays(start, -5) && today <= end) return { title: d.title, date: start }
  }
  return null
}

export function nextDeadline(db: Db, today: string): { title: string; date: string } | null {
  return db.actingRoutine.deadlines
    .map((d) => ({ title: d.title, date: passageDate(db, d.id) ?? d.start }))
    .filter((d) => d.date && d.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date))[0] ?? null
}
/** Prochaine échéance de l'école (ou celle en cours), Classe Libre exclue. */
export const nextSchoolDeadline = (db: Db, today: string) =>
  db.actingRoutine.deadlines.filter((d) => d.id !== 'classe-libre-1' && d.end >= today).sort((a, b) => a.start.localeCompare(b.start))[0] ?? null

const GENERAL_GRID: [VideoCriterion, string][] = [
  ['penseeArticulation', 'Pensée / articulation'], ['adresseFocus', 'Adresse / focus'], ['espaceSituation', 'Espace / situation'],
  ['ecoute', 'Écoute'], ['energies', 'Énergies'], ['presence', 'Présence'],
]
/** Grille vidéo de l'échéance active ; à défaut d'attendus officiels, celle de Mises en jeu, annoncée comme telle. */
export function videoGrid(db: Db, today: string): { criteria: { id: string; label: string }[]; note: string } {
  const d = nextSchoolDeadline(db, today)
  const general = GENERAL_GRID.map(([id, label]) => ({ id: id as string, label }))
  if (!d || d.id === 'mises-en-jeu') return { criteria: general, note: 'Grille : Mises en jeu.' }
  if (!d.criteria?.length) return { criteria: general, note: `Attendus de « ${d.title} » à renseigner : grille de Mises en jeu en attendant.` }
  return { criteria: d.criteria.map((label) => ({ id: `${d.id}:${label}`, label })), note: `Grille : attendus de « ${d.title} ».` }
}

/** Classe Libre commencée mais sans date de passage : à signaler à part. */
export function pendingPassage(db: Db, today: string): { end: string } | null {
  const d = db.actingRoutine.deadlines.find((x) => x.id === 'classe-libre-1')
  return d && !passageDate(db, d.id) && today >= d.start && today <= d.end ? { end: d.end } : null
}

// ---------- Semaine interne d'entraînement ----------
/** S1 = les 7 jours à partir de trainingStartDate ; 0 avant le début. Sans lien avec les échéances externes. */
export function internalWeek(db: Db, today: string): number {
  const since = diffDays(db.actingRoutine.trainingStartDate, today)
  return since < 0 ? 0 : Math.floor(since / 7) + 1
}
export const weekLabel = (db: Db, today: string) => {
  const w = internalWeek(db, today)
  return w === 0 ? `début le ${db.actingRoutine.trainingStartDate}` : w === 1 ? 'S1 (Installation : paille + mâchoire + P1, cible 6/7)' : `S${w} (cible ${WEEK_TARGET}/7)`
}
/** Alexandrins facultatifs de S1 à S3 (mi-janvier), recommandés ensuite. */
export const alexandrinStatus = (db: Db, today: string) => (internalWeek(db, today) <= 3 ? 'optionnel jusqu’en S3 (mi-janvier)' : 'recommandé')
/** Ancien titre enregistré (« S9+ ») : corrigé à l'affichage seulement. */
export const textTitle = (title: string) => title.replace(' en S9+', '')
/** Rappel tant que la période Classe Libre n'est pas passée. */
export function classeLibreReminder(db: Db, today: string): string | null {
  const d = db.actingRoutine.deadlines.find((x) => x.id === 'classe-libre-1')
  return d && today <= (passageDate(db, d.id) ?? d.end) ? 'Classe Libre : travaille ton texte avec P1, et fais-toi interrompre en plein élan pour reprendre net.' : null
}

// ---------- Mesures ----------
export function buildMeasure(m: VoiceMeasure): VoiceMeasure {
  const trials = m.tmpSecTrials.filter((n) => Number.isFinite(n) && n > 0)
  return {
    ...m,
    tmpSecTrials: m.tmpSecTrials,
    tmpBestSec: trials.length ? Math.max(...trials) : undefined,
    szRatio: m.sSec && m.zSec ? Math.round((m.sSec / m.zSec) * 100) / 100 : undefined,
  }
}
export const measuresSorted = (db: Db) => [...db.actingRoutine.weeklyMeasures].sort((a, b) => a.date.localeCompare(b.date))
export const lastWith = <K extends keyof VoiceMeasure>(db: Db, key: K) => measuresSorted(db).reverse().find((m) => m[key] !== undefined)

export function saveMeasure(db: Db, date: string, patch: Partial<VoiceMeasure>): Db {
  const list = db.actingRoutine.weeklyMeasures
  const next = buildMeasure({ ...(list.find((m) => m.date === date) ?? { date, tmpSecTrials: [] }), ...patch })
  return { ...db, actingRoutine: { ...db.actingRoutine, weeklyMeasures: [...list.filter((m) => m.date !== date), next] } }
}

// ---------- Alertes ----------
export function meanEffort(db: Db, dates: string[]): number | null {
  const v = dates.map((d) => logOf(db, d)?.effortScore).filter((n): n is number => n !== undefined)
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
}
/** Jours de cours (lun, mer, jeu) d'une semaine lundi–dimanche. */
const courseEffort = (db: Db, monday: string) => meanEffort(db, [0, 2, 3].map((n) => addDays(monday, n)))

export function coachAlerts(db: Db, today: string): string[] {
  const out: string[] = []
  const monday = mondayOfDay(today)
  const high = (w: number) => (courseEffort(db, addDays(monday, -7 * w)) ?? 0) > 5
  if ((high(0) && high(1)) || (high(1) && high(2))) out.push('Effort vocal au-dessus de 5 après les cours deux semaines de suite : parles-en à ton professeur de voix.')
  const tmp = measuresSorted(db).filter((m) => m.tmpBestSec !== undefined)
  const last = tmp[tmp.length - 1]
  const ref = last && [...tmp].reverse().find((m) => diffDays(m.date, last.date) >= 28)
  if (ref && last.tmpBestSec! <= ref.tmpBestSec!) out.push(`TMP qui stagne ou baisse sur 4 semaines (${ref.tmpBestSec} s → ${last.tmpBestSec} s) : montre-le à ton professeur de voix.`)
  if (today < '2027-02-01') out.push('Avant février : fais valider paille, S1, V4 et tes alexandrins par ton professeur de voix.')
  return out
}

export function orlAlert(db: Db, today: string): string | null {
  const since = db.actingRoutine.alerts?.hoarseSinceDate
  return since && diffDays(since, today) > 7 ? `Enroué depuis ${diffDays(since, today)} jours : consulte un ORL (seuil ameli.fr : plus de 7 jours).` : null
}
export const SAFETY_TEXT = 'Douleur, gêne pour avaler ou respirer, sang : médecin ou ORL sans attendre. Mâchoire qui claque ou fait mal : arrête bouchon et ouvertures forcées, vois un médecin ou un dentiste.'

export function videoDue(db: Db, today: string): boolean {
  const last = lastWith(db, 'videoScores')
  return !last || diffDays(last.date, today) >= 14
}

export function dominantFormat(db: Db, today: string): ActingFormat | null {
  const done = last7(today).map((d) => logOf(db, d)).filter((l): l is ActingLog => !!l?.completedStepIds.length)
  const count = (f: ActingFormat) => done.filter((l) => l.format === f).length
  return done.length ? [...FORMAT_IDS].sort((p, q) => count(q) - count(p))[0] : null
}
