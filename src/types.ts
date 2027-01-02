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
  /** Thème « Système (Solo Leveling) » ; absent = Papier chaud. */
  theme?: 'papier' | 'systeme'
  /** Jour d'activation du Système : l'XP compte à partir de là. */
  hunterSince?: string
  /** Après un import : recalcule le niveau sans annonce « Level up ». */
  quietLevelUp?: boolean
  /** Cibles du traqueur végé ; absentes = 5 portions, 30 g de fibres, 30 plantes. */
  vege?: { portionTarget?: number; fiberTarget?: number; plantTarget?: number }
  supplementsSeeded?: boolean
  /** Paliers de rang personnalisés (D à National), par identifiant de test. */
  rankStandards?: Record<string, number[]>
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
  /** Part végétale des protéines (g) ; absent = non renseigné. */
  plantProteinG?: number
  /** Régime du repas ; absent = non renseigné (jamais deviné). */
  dietType?: DietType
}

export interface MealTpl {
  id: string
  name: string
  kcal: number
  protein: number
  carbs: number
  fat: number
  note?: string
  dietType?: DietType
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
  neck?: number
  forearm?: number
  calf?: number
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
  plantProteinG?: number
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

// ---------- Méthode Harada (grille 81) ----------
export type HaradaType = 'daily' | 'weekly' | 'one_off'
export interface HaradaGoal {
  id: string
  title: string
  kind: 'outcome' | 'input'
  target: number
  unit: string
  progress: number
  deadline: string
  status: 'active' | 'paused' | 'replaced'
  quarterlyNote: string
}
export interface HaradaArea { id: string; name: string; goals: HaradaGoal[] }
export interface HaradaPillar { id: string; index: number; name: string; linkedPillar?: Pillar; isLuckOrCharacter?: boolean }
export interface HaradaAction {
  /** Nom court de la compétence (facultatif). */
  skillName?: string
  id: string
  pillarId: string
  slot: number
  title: string
  /** Vérifiable par oui ou non. */
  robotCriteria: string
  type: HaradaType
  targetPerWeek?: number
  cueTime?: string
  cueLocation?: string
  stackAfter?: string
  envRemove?: string
  envAdd?: string
  minVersion?: string
  pinnedThisWeek: boolean
  doneAt?: string
  /** Quête existante qui tient le compteur : l'action ne compte alors rien elle-même. */
  questId?: string
  createdAt?: string
  /** Action remplacée : son historique reste. */
  archivedAt?: string
  logs: Record<string, number>
}
export interface HaradaEntry {
  mode: 'express' | 'full'
  worked?: string
  changeTomorrow?: string
  scheduleNote?: string
  score10?: number
  wins?: string[]
  mistakeAndFix?: string
  gratitude?: string
}
export interface Harada {
  identities: string[]
  visionLongTerm: string
  mission: {
    title: string
    deadline: string
    whys: { selfTangible: string; selfIntangible: string; othersTangible: string; othersIntangible: string }
    strengths: string[]
    traps: { trap: string; parade: string }[]
  }
  areas: HaradaArea[]
  pillars: HaradaPillar[]
  actions: HaradaAction[]
  journal: Record<string, HaradaEntry>
  reviews: {
    weekly: { week: string; summary: string; note: string; swappedActions?: string; doneAt?: string }[]
    quarterly: { quarter: string; note: string; changes: string }[]
  }
}

// ---------- V3 « Système Unifié » ----------
// Les formes reprises de Planner 2027 gardent les mêmes noms de champs, pour un import direct.

export type Pillar = 'corps' | 'nutrition' | 'acting' | 'contenu' | 'etudes' | 'finances' | 'vie'
export type HunterAttribute = 'for' | 'end' | 'agi' | 'vit' | 'int' | 'cha' | 'ric'
export interface AttributeState {
  xp: number
  level: number
}
export type Rank = 'E' | 'D' | 'C' | 'B' | 'A' | 'S' | 'National'
export interface Checkpoint {
  id: string
  date: string
  testId: string
  value: number
  unit: string
  rank?: Rank
  /** Série testée et poids du jour : le rang ne bouge pas quand le poids change ensuite. */
  load?: number
  reps?: number
  bodyweightKg?: number
  note?: string
}
/** Mesures d'ossature (potentiel naturel Casey Butt, FFMI). Absent = pas encore mesuré. */
export type BodyFatMethod = 'photo' | 'navy' | 'dexa'
export interface PotentialSnapshot {
  date: string
  weight7d: number
  bfPct: number
  method: BodyFatMethod
  lmKg: number
  ffmiNorm: number
  rangePct: [number, number] | null
}
export interface BodyPotential {
  baselineWeightKg: number
  baselineIsProvisional: boolean
  baselineBodyFatPct: number
  baselineBodyFatRange: [number, number]
  currentBodyFatPct: number
  bodyFatMethod: BodyFatMethod
  targetBodyFatPct: number
  targetWeightKg: number
  lastPotentialCheckDate: string | null
  monthlySnapshots: PotentialSnapshot[]
}
export interface FrameMeasurements {
  heightCm?: number
  /** Jamais pré-remplis : vide tant que non mesuré. */
  wristCm?: number | null
  ankleCm?: number | null
  targetBodyFatPct?: number
  updatedAt?: string
}
export type Freq = 'daily' | 'weekly' | 'monthly'
export interface DateRange {
  start: string
  end?: string
}
export type WeekType = 'entreprise' | 'cours' | 'concours' | 'vacances' | 'aucun'
export interface QuarterGoal {
  id: string
  title: string
  /** « bloc », « test:<id> » ou « goal:<id> ». */
  link?: string
  done: boolean
}
export interface Quarter {
  goals: QuarterGoal[]
  review?: MonthlyReset
}
export interface Quest {
  id: string
  title: string
  pillar: Pillar
  xpReward: number
  recurrence: 'quotidienne' | 'hebdo' | 'mensuelle' | 'unique'
  pinned?: boolean
  // Habitude : présente quand la quête a un rythme, des minutes et un historique.
  freq?: Freq
  unit?: 'min' | 'fois'
  target?: number
  /** Minimum des jours chargés : garde la série, avec moins d'XP. */
  min?: number
  color?: string
  note?: string
  status?: 'active' | 'paused' | 'archived'
  periods?: DateRange[]
  pauses?: DateRange[]
  /** « AAAA-MM-JJ » → minutes ou nombre de fois. */
  log?: Record<string, number>
  /** Mesure CoachOS qui la valide toute seule. */
  auto?: 'sport' | 'pas' | 'sommeil'
  /** Jour pour lequel elle est dans le Top 3. */
  top3?: string
  createdAt?: string
  /** Horaire prévu « HH:MM », facultatif. */
  time?: string
  /** Jours « AAAA-MM-JJ » où la quête a été validée. */
  completedDates: string[]
  active: boolean
}
export type DayPeriod = 'matin' | 'aprem' | 'soir'
export interface Task {
  id: string
  title: string
  period: DayPeriod
  dueDate?: string
  done: boolean
  doneAt?: string
  xpReward: number
  pillar: Pillar
  /** Identifiant côté source externe, pour synchroniser sans doublon. */
  externalId?: string
  externalSource?: 'apple_reminders' | 'planner_2027'
  externalList?: string
  /** Heure « HH:MM » de l'échéance. */
  dueTime?: string
  /** Envoyer aussi vers Rappels. */
  syncToPhone?: boolean
  /** Jour pour lequel elle est dans le Top 3. */
  top3?: string
  /** Dernier état coché commun avec Rappels. */
  syncedDone?: boolean
  /** Cochée ou décochée ici, pas encore confirmée par Rappels. */
  dirtyForReminders?: boolean
  updatedAt?: string
}
export interface GoalStep {
  id: string
  title: string
  targetDate?: string
  done: boolean
}
export interface Goal2027 {
  id: string
  title: string
  current: number
  target: number
  unit: string
  note: string
  auto?: 'savings' | 'weight'
  pillar?: Pillar
  steps?: GoalStep[]
}
export interface VegeLog {
  date: string
  vegFruitPortions?: number
  fiberGrams?: number
  plants: string[]
  supplementsTaken: string[]
}
export interface Supplement {
  id: string
  name: string
  dose?: string
  timing?: DayPeriod
  active: boolean
}
export interface Casting {
  id: string
  project: string
  date: string
  type: string
  status: 'preparer' | 'tournee' | 'envoyee' | 'callback' | 'clos'
  note: string
}
export interface Scene {
  id: string
  title: string
  character: string
  updated: string
  fields: Record<string, string>
}
export interface PieceData {
  text: string
  author: string
  partner: string
  known: boolean
  takes: { id: string; date: string; seconds: number; note: string }[]
  notes?: string
}
export interface ActingLab {
  castings: Casting[]
  scenes: Scene[]
  dossier: Record<string, PieceData>
  /** Numéro de tour → date de passage confirmée. */
  rounds: Record<string, string>
  cartesBlanches?: { id: string; title: string; date: string; status: 'idee' | 'en-cours' | 'fait' }[]
  cultureBacklog?: { films: string[]; books: string[]; resources: string[] }
}
export interface ContentItem {
  id: string
  title: string
  stage: 'idee' | 'script' | 'tourne' | 'monte' | 'publie'
  format: string
  platform: string
  date: string
  publishedAt?: string
}
export interface ContentPipeline {
  items: ContentItem[]
  /** Lundi « AAAA-MM-JJ » → minutes créées et consommées. */
  balance: Record<string, { create: number; consume: number }>
}
export interface Account {
  id: string
  name: string
  amount: number
  risky: boolean
  /** Absent = épargne. Un compte courant n'est jamais compté comme épargne. */
  kind?: 'courant' | 'invest'
  envelope?: string
  /** Versements cumulés et plafond de versement (PEA). */
  deposits?: number
  cap?: number
  /** Espèces non investies quand des lignes sont suivies. */
  cash?: number
}
export interface Transaction {
  id: string
  date: string
  type: 'revenu' | 'depense' | 'epargne'
  category: string
  label: string
  amount: number
  account?: string
  /** true = entrée d'argent. Absent = déduit du type. */
  credit?: boolean
  /** Virement entre ses propres comptes. */
  interne?: boolean
  manual?: boolean
}
export interface Position {
  id: string
  accountId: string
  name: string
  classe: 'ETF' | 'Action' | 'Autre'
  quantity: number
  pru: number
  price: number
  priceDate: string
}
export interface BankRule {
  id: string
  motif: string
  category: string
  sens?: 'debit' | 'credit'
}
export interface BankProfile {
  id: string
  label: string
  header: boolean
  date: string
  libelle: string
  montant: string
  debit: string
  credit: string
  frais: string
  solde: string
  etat: string
  devise: string
}
export interface IncomeEntry {
  id: string
  date: string
  lever: 'mission' | 'contenu' | 'vinted' | 'autre'
  revenue: number
  hours: number
}
export interface Finances {
  accounts: Account[]
  transactions: Transaction[]
  budgets: Record<string, number>
  noSpendDays: Record<string, boolean>
  savingsGoal?: number
  motoPaid?: boolean
  motoBudget?: number
  positions?: Position[]
  liabilities?: { id: string; name: string; remaining: number }[]
  incomeLog?: IncomeEntry[]
  netWorth?: Record<string, { actifs: number; passifs: number }>
  resale?: Record<string, number>
  payFirst?: { amount: number | null; done: Record<string, string> }
  /** Règles et profils d'import : absents tant qu'ils ne sont pas modifiés. */
  rules?: BankRule[]
  profiles?: Record<string, Partial<BankProfile>>
}
export interface Polaroid {
  id: string
  src: string
  caption: string
  x: number
  y: number
  rot: number
  z: number
  color: string
}
export interface MonthlyReset {
  worked: string
  blockers: string
  priority: string
  metrics: [string, string][]
  savedAt: string
}
export interface RemindersSettings {
  enabled: boolean
  listName: string
  lastSyncAt: string | null
  /** Rappels dont la tâche a été supprimée ici : à ne pas réimporter. */
  ignoredIds?: string[]
  /** Lancer une synchro après chaque import Apple Santé. */
  syncAfterImport?: boolean
  /** « AAAA-MM-JJ:id » → dernier état coché commun des rappels de quêtes et skincare. */
  cosSynced?: Record<string, boolean>
}
export type DayMode = 'vert' | 'orange' | 'rouge'
export interface DayState { mode: DayMode; motif?: string }

export type PieceCategory = 'haut' | 'bas' | 'couche' | 'chaussures' | 'accessoire' | 'parfum'
export type WardrobeContext = 'bureau' | 'florent' | 'sortie' | 'salle' | 'contenu'
export type WearGroup = 'bureau' | 'florent' | 'amis' | 'contenu'
export type WearFeedback = 'froid' | 'chaud' | 'inconfort' | 'remonte' | 'trop_long' | 'mouille'
export type PieceRole = 'sous_couche' | 'haut' | 'midlayer' | 'couche_ext' | 'bas' | 'chaussures' | 'accessoire' | 'parfum'
export type Registre = 'tailoring' | 'casual_propre' | 'workwear' | 'street_sport' | 'sport_pur'
export type Coupe = 'ajuste' | 'boxy_court' | 'droit' | 'ample' | 'oversize' | 'long_structure'
export type Saison = 'ete' | 'mi_saison' | 'hiver' | 'toutes'
export interface StyleSlot { role: PieceRole; registres?: Registre[]; coupes?: Coupe[]; motsCles?: string[]; optionnel?: boolean }
export interface Formule { nom: string; contextes: WardrobeContext[]; slots: StyleSlot[]; detailStyle: string }
export interface Favorite { nom: string; contextes: WardrobeContext[]; pieces: string[]; detailStyle: string }
export interface StyleOverride { piece: string; role?: PieceRole; registre?: Registre; coupe?: Coupe; saison?: Saison; contextesAutorises?: WardrobeContext[]; estAccent?: boolean }
export type RejectReason = 'silhouette' | 'association' | 'hors_saison' | 'trop_sport'
export interface RejectedCombo { id: string; date: string; pieceIds: string[]; motif: RejectReason }
export interface Piece {
  id: string
  nom: string
  categorie: PieceCategory
  niveauCouche: number
  /** 1 (léger) à 5 (très chaud). */
  chaleur: number
  pluieOk: 'oui' | 'non' | 'inconnu'
  contextesAutorises: WardrobeContext[]
  brasLevesOk: boolean | 'inconnu'
  longueurOk: boolean | 'inconnu'
  confort: 'ok' | 'douloureux'
  statut: 'actif' | 'a_retoucher' | 'a_vendre' | 'n_aime_pas' | 'a_entretenir'
  quantite: number
  /** Clé d'ensemble : les pièces qui la partagent se portent ensemble. */
  lieA: string
  incompatibilites: string[]
  couleurDominante: string
  notes: string
  aVerifier: string[]
  /** Absents = déduits du nom (voir lib/wardrobeStyle). */
  role?: PieceRole
  registre?: Registre
  coupe?: Coupe
  saison?: Saison
  estAccent?: boolean
}
export interface WearLog { date: string; outfitId: string; pieceIds: string[]; groupes: WearGroup[]; retours: WearFeedback[]; photoUrl?: string; note: string }
export interface WishItem { id: string; nom: string; type: 'achat' | 'retouche'; priorite: number; categorieManque: string; statut: 'ouvert' | 'fait'; note: string }
export interface WardrobeSettings {
  lat: number
  lon: number
  horairesTrajets: { departMatin: string; trajetBureau: string; sortieSoir: string }
  seuilPluiePct: number
  budgetMensuelEur: number | null
  joursBloquesPluie: string[]
}
/** Choix du jour (contextes et météo retenue), relu sans réseau par le briefing et le MCP. */
export interface WardrobeDay { date: string; contextes: WardrobeContext[]; ressentieMin?: number | null; pluie?: boolean | null; source?: 'open-meteo' | 'manuel' }
export interface Wardrobe { pieces: Piece[]; wearLogs: WearLog[]; wishlist: WishItem[]; settings: WardrobeSettings; jour?: WardrobeDay; templates?: Formule[]; favorites?: Favorite[]; overrides?: StyleOverride[]; rejectedCombos?: RejectedCombo[] }
export interface WeatherData {
  date: string
  fetchedAt: string
  hours: { heure: string; ressentie: number | null; pluiePct: number | null; pluieMm: number | null }[]
}
export interface Study {
  id: string
  title: string
  kind: 'cours' | 'alternance' | 'examen' | 'rendu' | 'echeance'
  start?: string
  due: string
  done: boolean
  note: string
  /** Dates annoncées mais pas confirmées. */
  indicative?: boolean
}

/** Clés ajoutées par la V3 ; leurs valeurs de départ sont dans server/v3-defaults.json. */
/** Totaux d'une journée reçus d'Apple Santé (Yazio, Cronometer…). Un champ absent n'a pas été reçu : ce n'est pas 0. */
export interface NutritionSync {
  date: string
  source: 'apple_health_nutrition'
  kcal?: number
  protein?: number
  carbs?: number
  fat?: number
  fiber?: number
  sourceName?: string
  via?: string
  updatedAt?: string
}
export type NutritionSourceId = 'meals' | 'sync'

export type ActingFormat = 'a' | 'b' | 'c' | 'd' | 'e'
export interface ActingLog {
  date: string
  format: ActingFormat
  /** « format:exercice », ex. « c:V1 ». */
  completedStepIds: string[]
  /** Figé au cochage : l'XP passée ne bouge plus. */
  validated?: boolean
  alexandrins?: boolean
  bodyInventory?: string
  effortScore?: number
  variationP4?: string
  pleasureScore?: number
  postSportLight?: boolean
  notes?: string
}
export type VideoCriterion = 'penseeArticulation' | 'adresseFocus' | 'espaceSituation' | 'ecoute' | 'energies' | 'presence'
export interface VoiceMeasure {
  date: string
  tmpSecTrials: number[]
  tmpBestSec?: number
  sSec?: number
  zSec?: number
  szRatio?: number
  dictationErrors?: number
  wordsPerMin?: number
  /** Clés de la grille générale, ou « idÉchéance:critère » pour une grille officielle. */
  videoScores?: Partial<Record<VideoCriterion, number>> & Record<string, number | undefined>
  ratedByPeer?: boolean
  notes?: string
}
export interface ActingDeadline {
  id: string
  title: string
  start: string
  end: string
  format?: string
  duration?: string
  constraints?: string
  /** Attendus officiels ; vide tant qu'ils n'ont pas été collés. */
  criteria?: string[]
  repertoire?: string[]
  partnerName?: string
  chosenPiece?: string
  resonanceIdea?: string
  soundCueReady?: boolean
  choraleNotes?: string
  replicaPartner?: string
}
export interface ActingRoutine {
  activeTexts: { id: string; title: string; active: boolean }[]
  logs: Record<string, ActingLog>
  weeklyMeasures: VoiceMeasure[]
  deadlines: ActingDeadline[]
  alerts: { hoarseSinceDate?: string | null; partnerMeisnerDoneDates: string[]; weirdVersionWeekDates: string[] }
  strawOwned: boolean
  /** Début de l'entraînement : la semaine interne S1, S2… en découle (indépendante des échéances). */
  trainingStartDate: string
}

export interface PlanItem { id: string; text: string; done: boolean }
export interface LookProfile {
  faceShape: string
  hairBrief: string
  browBeardBrief: string
  skinType: string
  skinHypotheses: string
  priorityOne: string
  palette: { best: string[]; avoid: string[] }
  clothingGuidelines: string[]
  glassesFrames: string
  planNow: PlanItem[]
  plan30to90: PlanItem[]
  updatedAt?: string
}
export interface SkinStep { id: string; step: string; note: string; active: boolean; /** 0 = dimanche … 6 = samedi (soir seulement). */ days?: number[] }
export interface SkinLog { date: string; morningDoneIds: string[]; eveningDoneIds: string[]; spfApplied?: boolean; morningComplete?: boolean; eveningComplete?: boolean }
export interface LookAndSkincare {
  profile: LookProfile
  morningRoutine: SkinStep[]
  eveningRoutine: SkinStep[]
  logs: Record<string, SkinLog>
  maintenance: { barberEveryWeeks: number; lastBarberDate?: string; lastFacePhotoDate?: string; pillowcaseLastChanged?: string }
  facePhotos: { date: string; url: string }[]
}

export interface V3State {
  harada: Harada
  bodyPotential: BodyPotential
  nutritionDailySync: Record<string, NutritionSync>
  /** Choix manuel de la source d'un jour ; absent = automatique (repas détaillés d'abord). */
  nutritionSource: Record<string, NutritionSourceId>
  xp: number
  level: number
  hunterStats: Partial<Record<HunterAttribute, AttributeState>>
  checkpoints: Checkpoint[]
  frameMeasurements: FrameMeasurements
  quests: Quest[]
  tasks: Task[]
  goals2027: Goal2027[]
  /** « AAAA-MM-JJ » → journal végé du jour. */
  vegeLogs: Record<string, VegeLog>
  supplementsCatalog: Supplement[]
  actingLab: ActingLab
  contentPipeline: ContentPipeline
  finances: Finances
  visionBoard: Polaroid[]
  /** « AAAA-MM » → bilan du mois. */
  monthlyResets: Record<string, MonthlyReset>
  remindersSettings: RemindersSettings
  studies: Study[]
  vegeTransition: VegeTransition
  wardrobe: Wardrobe
  /** « AAAA-MM-JJ » → état de la journée choisi à la main ; absent = vert. */
  dayModes: Record<string, DayState>
  /** Lundi → type de semaine choisi à la main (sinon alternance 3/3). */
  weekTypes: Record<string, WeekType>
  schedule: { nextBlockStart: string; nextBlockType: 'cours' | 'entreprise' }
  /** « 2027-T1 » → objectifs et bilan du trimestre. */
  quarters: Record<string, Quarter>
  monthlyDrafts: Record<string, Pick<MonthlyReset, 'worked' | 'blockers' | 'priority'>>
  /** Éléments déjà repris de l'ancien planner : supprimés ici, ils ne reviennent pas. */
  plannerImported: string[]
  /** Coffres de la quête quotidienne déjà ouverts, par date. */
  dayQuests: Record<string, { openedAt: string; xp: number; done: number; total: number; rank?: string; recovery?: boolean }>
  actingRoutine: ActingRoutine
  lookAndSkincare: LookAndSkincare
}
export type DietType = 'omni' | 'pesco' | 'vege' | 'vegan'
export type TransitionMode = 'vegetarien' | 'vegan'
export type MainDiet = 'omni' | 'vege' | 'vegan'
export type MealKey = 'lunch' | 'dinner'
export interface MainMealDay {
  date: string
  lunch?: MainDiet
  dinner?: MainDiet
}
export type SafetyKey = 'b12' | 'vitD' | 'omega3Algae' | 'iodizedSalt' | 'calciumFortified' | 'ironVitC' | 'zincTarget' | 'lactoseTestDone'
/** Chaque case porte la date à laquelle elle a été cochée, sinon null. */
export type NutritionSafety = Record<SafetyKey, string | null> & { bloodTestDate: string | null; legumesDailyGTarget: number }
export interface VegeTransition {
  /** Héritages conservés, hors calcul. */
  targetMode: TransitionMode
  quickMeals: Record<string, { date: string; omni: number; pesco: number; vege: number; vegan: number }>
  windowDays: number
  vegStartDate: string
  vegCompleteDate: string
  veganStartDate: string
  veganCompleteDate: string
  proteinGateG: number
  extensionWeeks: number
  extensions: { palier: number; weeks: number; at: string }[]
  validatedPaliers: number
  mainMeals: Record<string, MainMealDay>
  nutritionSafety: NutritionSafety
}

export interface Db extends V3State {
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
  | 'statut'
  | 'quetes'
  | 'muscles'
  | 'checkpoints'
  | 'projets'
  | 'look'
  | 'rangs'
  | 'objectifs'
  | 'calendrier'
  | 'vision'
  | 'contenu'
  | 'etudes'
  | 'finances'
  | 'nuage'
