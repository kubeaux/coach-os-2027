export type Phase = 'Lean Bulk' | 'Sèche' | 'Recomp'
export type SplitId = 'ul3' | 'ul4' | 'fb'

export interface Targets {
  kcal: number
  protein: number
  carbs: number
  fat: number
  /** Objectif de pas en semaines 1 à 4 */
  stepsPhaseA: number
  /** Objectif de pas à partir de la semaine 5 */
  steps: number
  sleep: number
  weight: number
  water: number
}

export interface Settings {
  firstName: string
  phase: Phase
  blockStart: string
  blockWeeks: number
  darkMode: boolean
  deleteOriginalAfterExtraction: boolean
  targets: Targets
  /** Image de la carte héros « Entraînement » (URL sous /uploads/photos/), facultative. */
  heroImage?: string
  /** Noms d'exercices de tes notes (normalisés) → noms du programme. */
  exerciseAliases?: Record<string, string>
  /** Le catalogue de recettes de départ a déjà été proposé (évite de le recréer après suppression). */
  recipesSeeded?: boolean
  zones?: LoadZones
}

export interface ExerciseTpl {
  id: string
  name: string
  muscles: string[]
  sets: number
  repMin: number
  repMax: number
  kind: 'poly' | 'iso'
  restSec: number
  increment: number
  cue: string
  startLoad?: string
  superset?: string
}

export interface SessionTpl {
  id: string
  name: string
  group: string
  /** 1 = lundi … 7 = dimanche */
  weekdays: number[]
  exercises: ExerciseTpl[]
}

export interface ConditioningSlot {
  id: string
  weekday: number
  type: string
  minutes: number
  intensity: 'Facile' | 'Modérée' | 'Intense'
  note?: string
}

export interface Program {
  split: SplitId
  focus: string[]
  startedOn: string
  splits: Record<SplitId, SessionTpl[]>
  conditioning: ConditioningSlot[]
}

export interface SetLog {
  load: number
  reps: number
  rir: number
  pain: boolean
  e1rm: number
}

export interface ExerciseLog {
  exId: string
  name: string
  repMin: number
  repMax: number
  targetSets: number
  sets: SetLog[]
}

export interface WorkoutLog {
  id: string
  date: string
  sessionId: string
  sessionName: string
  week: number
  startedAt: string
  endedAt?: string
  /** "csv" pour une séance importée */
  source?: string
  exercises: ExerciseLog[]
}

export interface MealEntry {
  id: string
  date: string
  name: string
  kcal: number
  protein: number
  carbs: number
  fat: number
  photo?: string
  /** Créneau (V2) : absent sur les repas saisis avant la V2. */
  slot?: MealSlot
  /** Heure de saisie « HH:MM » (V2). */
  time?: string
  /** Recette du catalogue dont vient ce repas (V2). */
  recipeId?: string
}

export interface MealTpl {
  id: string
  name: string
  kcal: number
  protein: number
  carbs: number
  fat: number
  note?: string
}

export interface CardioEntry {
  id: string
  type: string
  minutes: number
  intensity: 'Facile' | 'Modérée' | 'Intense'
}

export interface DailyEntry {
  weight?: number
  sleep?: number
  steps?: number
  water?: number
  /** Forme ressentie : 1 (épuisé) à 5 (en pleine forme) */
  fatigue?: number
  cardio?: CardioEntry[]
  /** Routines de mobilité / échauffement cochées ce jour-là (identifiants). */
  mobility?: string[]
  /** Provenance champ par champ ; absent = saisi à la main. */
  sources?: Partial<Record<DailySourced, StoredSource>>
  apple?: AppleDayDetails
}

export type DailySourced = 'weight' | 'sleep' | 'steps' | 'water'
export type CheckinSourced = 'restingHr' | 'hrv' | 'stress' | 'morningEnergy' | 'sleepQuality'
export type ScanMethod = 'balance' | 'pince' | 'dexa' | 'estime'
export interface Zone {
  min: number
  max: number
}
/** Zones cibles hebdomadaires de l'équilibre 4 semaines. */
export interface LoadZones {
  hyper: Zone
  focus: Zone
  endurance: Zone
  intense: Zone
}

export interface Measure {
  date: string
  waist?: number
  chest?: number
  shoulders?: number
  armL?: number
  armR?: number
  thighL?: number
  thighR?: number
}

export interface PhotoSet {
  id: string
  date: string
  /** angle → URL */
  shots: Record<string, string>
}

export interface VideoFrame {
  index: number
  t: number
  url: string
}

export interface VideoAnalysis {
  id: string
  date: string
  text: string
}

export interface VideoEntry {
  id: string
  exerciseName: string
  date: string
  load: string
  note: string
  duration: number
  sheetUrl: string
  frames: VideoFrame[]
  originalUrl: string | null
  analyses: VideoAnalysis[]
}

// ---------- V2 « Athlete OS » : nouvelles clés (toutes optionnelles côté saisie, jamais pré-remplies avec des données inventées) ----------

/** Origine d'une donnée physiologique : affichée en mini-badge « Saisi / Importé / Estimé ». */
export type DataSource = 'saisi' | 'importe' | 'estime'
/** Valeur enregistrée dans la base : les imports Apple Santé gardent leur origine exacte (affichés « Importé »). */
export type StoredSource = DataSource | 'import_apple_health' | 'raccourci_ios'

export interface AppleDayDetails {
  deepH?: number
  remH?: number
  coreH?: number
  inBedH?: number
  activeKcal?: number
  stepSource?: string
  stepsBySource?: Record<string, number>
}

export interface AppleHealthImport {
  id: string
  at: string
  via: 'upload' | 'inbox' | 'raccourci_ios'
  fileName?: string
  sourceName?: string
  firstDate?: string | null
  lastDate?: string | null
  totalDays?: number
  updatedDays: number
  insertedDays: number
  insertedScans: number
  skippedManualFields: number
  error?: string
  sources?: string[]
}

/** Check-in biométrique du jour (15 secondes). Toute valeur absente = non renseignée. */
export interface Checkin {
  date: string
  restingHr?: number
  hrv?: number
  /** 1 (très mauvaise nuit) à 5 (excellente) */
  sleepQuality?: number
  /** Provenance champ par champ ; à défaut, `source` s'applique. */
  sources?: Partial<Record<CheckinSourced, StoredSource>>
  /** Apple Santé mesure la HRV en SDNN, qui ne se compare pas au rMSSD. Absent = méthode non précisée. */
  hrvMetric?: 'SDNN' | 'rMSSD'
  /** 1 (très calme) à 5 (très stressé) */
  stress?: number
  /** 1 (vidé) à 5 (plein d'énergie) */
  morningEnergy?: number
  /** Charge perçue de la veille, 1 à 5 */
  perceivedLoad?: number
  /** Batterie corporelle perçue, 0 à 100 */
  battery?: number
  /** Humeur, 1 à 5 */
  mood?: number
  notes?: string
  source: StoredSource
  updatedAt?: string
}

export type JointZone = 'epaules' | 'coudes' | 'poignets' | 'bas_dos' | 'hanches' | 'genoux' | 'ischios' | 'chevilles'
export type JointStatus = 'ok' | 'tension' | 'douleur'
export interface JointState {
  status: JointStatus
  date: string
  note?: string
}
/** Zone absente = jamais renseignée (on n'invente pas « tout va bien »). */
export type Soreness = Partial<Record<JointZone, JointState>>

export interface BodyScan {
  id: string
  date: string
  bodyFatPct?: number
  leanMassKg?: number
  source: DataSource
  /** Canal exact quand la mesure vient d'Apple Santé. */
  origin?: StoredSource
  method?: ScanMethod
}

export interface Recipe {
  id: string
  name: string
  photoUrl: string
  kcal: number
  protein: number
  carbs: number
  fat: number
  prepMinutes: number
  tags: string[]
  ingredients: string[]
}

export type WeekDay = 'lun' | 'mar' | 'mer' | 'jeu' | 'ven' | 'sam' | 'dim'
export type MealSlot = 'petit-dej' | 'dejeuner' | 'collation' | 'diner'
export interface PlannedMeal {
  id: string
  slot: MealSlot
  recipeId?: string
  label?: string
}
export interface WeeklyMenu {
  days: Record<WeekDay, PlannedMeal[]>
}

export interface Milestone {
  id: string
  title: string
  targetDate: string
  startDate: string
  category: string
  /** 0 à 100 */
  progressPct: number
}

/** Notes enregistrées depuis le Projet Claude Pro (collées par l'utilisateur, jamais générées ici). */
export interface CoachNotes {
  nutritionNote: string
  nutritionNoteUpdatedAt: string | null
  weeklyNote: string
  weeklyNoteUpdatedAt: string | null
}

export const JOINT_ZONES: JointZone[] = ['epaules', 'coudes', 'poignets', 'bas_dos', 'hanches', 'genoux', 'ischios', 'chevilles']
export const WEEK_DAYS: WeekDay[] = ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim']

export interface Db {
  version: number
  settings: Settings
  program: Program
  logs: WorkoutLog[]
  live: WorkoutLog | null
  meals: MealEntry[]
  mealLibrary: MealTpl[]
  daily: Record<string, DailyEntry>
  measures: Measure[]
  photoSets: PhotoSet[]
  videos: VideoEntry[]
  weeklyQuestion: string
  // V2 (ajoutées sans toucher aux champs V1)
  checkins: Record<string, Checkin>
  soreness: Soreness
  bodyScans: BodyScan[]
  recipes: Recipe[]
  weeklyMenu: WeeklyMenu
  milestones: Milestone[]
  coachNotes: CoachNotes
  appleHealthImports?: AppleHealthImport[]
}

export type TabId =
  | 'today'
  | 'program'
  | 'live'
  | 'video'
  | 'body'
  | 'nutrition'
  | 'recovery'
  | 'dots'
  | 'report'
  | 'science'
