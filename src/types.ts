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
