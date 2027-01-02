// Migration non destructive de coach-db.json, partagée entre le serveur et le serveur MCP (aucun effet de bord à l'import).
import florent from './florent-2627.json' with { type: 'json' }
import v3Defaults from './v3-defaults.json' with { type: 'json' }

// ---------- Migration non destructive V1 -> V2 -> V3 ----------
// Préserve 100 % des champs existants ; ajoute uniquement les clés V2 et V3 manquantes avec des valeurs par défaut sûres
// (vides : aucune donnée physiologique n'est inventée). Ne modifie jamais l'objet reçu et n'écrit rien sur le disque.
const WEEK_DAYS = ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim']
export const isPlainObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const isMissingVal = (v) => v === undefined || v === null
// Valeurs de départ V3, partagées avec le frontend (normalizeDb) : toutes vides.
const V3_DEFAULTS = v3Defaults

const BASELINE = {
  date: '2026-12-30', tmpSecTrials: [19.92, 19.05, 17.72], tmpBestSec: 19.92, sSec: 15.76, zSec: 22.17, szRatio: 0.71,
  notes: 'Mesure de référence (avant démarrage routine) — vidéos Van Gogh/Chaplin encore à enregistrer',
}

export function migrateCoachDb(raw) {
  if (!isPlainObj(raw)) return raw
  const out = { ...raw }
  const fill = (key, make) => {
    if (isMissingVal(out[key])) out[key] = make()
  }
  // checkins : { 'AAAA-MM-JJ': { date, restingHr?, hrv?, stress?, morningEnergy?, perceivedLoad?, battery?, mood?, notes?, source } }
  fill('checkins', () => ({}))
  // soreness : { epaules?: { status: 'ok'|'tension'|'douleur', date, note? }, … } — zone absente = jamais renseignée
  fill('soreness', () => ({}))
  // bodyScans : [{ id, date, bodyFatPct?, leanMassKg?, source: 'saisi'|'estime'|'importe' }]
  fill('bodyScans', () => [])
  // recipes : [{ id, name, photoUrl, kcal, protein, carbs, fat, prepMinutes, tags, ingredients }]
  fill('recipes', () => [])
  fill('weeklyMenu', () => ({ days: Object.fromEntries(WEEK_DAYS.map((d) => [d, []])) }))
  if (isPlainObj(out.weeklyMenu)) {
    const days = isPlainObj(out.weeklyMenu.days) ? { ...out.weeklyMenu.days } : {}
    for (const d of WEEK_DAYS) if (isMissingVal(days[d])) days[d] = []
    out.weeklyMenu = { ...out.weeklyMenu, days }
  }
  // milestones : [{ id, title, targetDate, startDate, category, progressPct }]
  fill('milestones', () => [])
  fill('coachNotes', () => ({}))
  // appleHealthImports : journal des derniers imports Apple Santé
  fill('appleHealthImports', () => [])
  if (isPlainObj(out.coachNotes)) {
    const c = { ...out.coachNotes }
    if (isMissingVal(c.nutritionNote)) c.nutritionNote = ''
    if (isMissingVal(c.nutritionNoteUpdatedAt)) c.nutritionNoteUpdatedAt = null
    if (isMissingVal(c.weeklyNote)) c.weeklyNote = ''
    if (isMissingVal(c.weeklyNoteUpdatedAt)) c.weeklyNoteUpdatedAt = null
    out.coachNotes = c
  }
  // V3 « Système Unifié » : clé absente = valeur vide ; objet existant = seules ses sous-clés manquantes sont ajoutées.
  for (const [key, empty] of Object.entries(V3_DEFAULTS)) {
    fill(key, () => structuredClone(empty))
    if (!isPlainObj(empty) || !isPlainObj(out[key])) continue
    const current = { ...out[key] }
    for (const [sub, value] of Object.entries(empty)) if (current[sub] === undefined) current[sub] = structuredClone(value)
    out[key] = current
  }
  // Mesure de départ de la routine d'acting : ajoutée une seule fois, jamais par-dessus une saisie à cette date.
  const acting = out.actingRoutine
  if (isPlainObj(acting) && Array.isArray(acting.weeklyMeasures) && !acting.weeklyMeasures.some((m) => m?.date === BASELINE.date)) {
    out.actingRoutine = { ...acting, weeklyMeasures: [structuredClone(BASELINE), ...acting.weeklyMeasures] }
  }
  // Programme Cours Florent 26-27 : fusion par échéance, sans toucher aux dates ni aux saisies déjà présentes.
  const routine = out.actingRoutine
  if (isPlainObj(routine) && Array.isArray(routine.deadlines)) {
    const known = new Set(routine.deadlines.map((d) => d?.id))
    const merged = routine.deadlines.map((d) => {
      const ref = florent.find((f) => f.id === d?.id) ?? {}
      const next = { ...structuredClone(ref), ...d }
      // Une liste enregistrée vide ne masque pas le programme ; une liste saisie (non vide) l’emporte toujours.
      for (const key of ['criteria', 'repertoire']) if (Array.isArray(d?.[key]) && !d[key].length && ref[key]?.length) next[key] = structuredClone(ref[key])
      return next
    })
    const missing = florent.filter((f) => !known.has(f.id)).map((f) => structuredClone(f))
    out.actingRoutine = { ...routine, deadlines: [...missing, ...merged] }
  }
  // Sous-clé de second niveau (non couverte par la boucle ci-dessus) : ressources pédagogiques restées vides.
  const culture = out.actingLab?.cultureBacklog
  if (isPlainObj(culture) && !culture.resources?.length) {
    out.actingLab = { ...out.actingLab, cultureBacklog: { ...culture, resources: [...V3_DEFAULTS.actingLab.cultureBacklog.resources] } }
  }
  // Garde-robe : réglages imbriqués sur deux niveaux, complétés sans écraser ce qui existe.
  if (isPlainObj(out.wardrobe)) {
    const base = V3_DEFAULTS.wardrobe.settings
    const current = isPlainObj(out.wardrobe.settings) ? out.wardrobe.settings : {}
    out.wardrobe = {
      ...out.wardrobe,
      settings: { ...structuredClone(base), ...current, horairesTrajets: { ...base.horairesTrajets, ...current.horairesTrajets } },
    }
  }
  // Harada : mission, « pourquoi » et revues sont imbriqués sur deux niveaux.
  if (isPlainObj(out.harada)) {
    const base = V3_DEFAULTS.harada
    const mission = isPlainObj(out.harada.mission) ? out.harada.mission : {}
    out.harada = {
      ...out.harada,
      mission: { ...structuredClone(base.mission), ...mission, whys: { ...base.mission.whys, ...mission.whys } },
      reviews: { ...structuredClone(base.reviews), ...out.harada.reviews },
    }
  }
  // Se payer en premier : objet imbriqué complété sans écraser.
  if (isPlainObj(out.finances?.payFirst)) out.finances = { ...out.finances, payFirst: { ...structuredClone(V3_DEFAULTS.finances.payFirst), ...out.finances.payFirst } }
  // La transition végé se calcule désormais sur 28 jours glissants (l'ancien réglage 14/30 est remplacé).
  if (isPlainObj(out.vegeTransition) && out.vegeTransition.windowDays !== 28) out.vegeTransition = { ...out.vegeTransition, windowDays: 28 }
  return out
}
