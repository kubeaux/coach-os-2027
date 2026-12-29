// Calculs du hub « Corps & Récup ». Tout est local ; chaque fonction renvoie null quand les données manquent.
import type { CheckinSourced, DailySourced, DataSource, Db, LoadZones, StoredSource } from '../types'
import { addDays, diffDays, range } from './dates'
import { acwr, avg, clamp, dailyOf, isFocused, isHardSet, logHardSets, logSetCount, logsOn, readiness, sessionForDate, weekOf } from './calc'
import { norm } from './csv'

export const ZONE_LABEL: Record<string, string> = {
  epaules: 'Épaules', coudes: 'Coudes', poignets: 'Poignets', bas_dos: 'Bas du dos', hanches: 'Hanches', genoux: 'Genoux', ischios: 'Ischios', chevilles: 'Chevilles',
}

export const DEFAULT_ZONES: LoadZones = {
  hyper: { min: 36, max: 56 },
  focus: { min: 14, max: 22 },
  endurance: { min: 20, max: 60 },
  intense: { min: 0, max: 40 },
}
export const zonesOf = (db: Db): LoadZones => ({ ...DEFAULT_ZONES, ...db.settings.zones })

// ---------- Provenance ----------
export const toDataSource = (s: StoredSource): DataSource => (s === 'import_apple_health' || s === 'raccourci_ios' ? 'importe' : s)

export const dailySource = (db: Db, date: string, f: DailySourced): DataSource | null =>
  dailyOf(db, date)[f] === undefined ? null : toDataSource(dailyOf(db, date).sources?.[f] ?? 'saisi')

export function checkinSource(db: Db, date: string, f: CheckinSourced): DataSource | null {
  const c = db.checkins[date]
  return !c || c[f] === undefined ? null : toDataSource(c.sources?.[f] ?? c.source)
}

/** Badge d'une série : « Importé » si tout vient d'un import, « Saisi » si tout est manuel, les deux sinon. */
export function sourcesIn(list: (DataSource | null)[]): DataSource[] {
  return [...new Set(list.filter((x): x is DataSource => x !== null))]
}

export const lastDays = (today: string, n: number) => range(addDays(today, -(n - 1)), today)

// ---------- Temps de récupération ----------
/**
 * Heures restantes après les dernières séances : 24 h de base, + 1 h par série dure au-delà de 8, + 12 h si
 * séries poussées à l'échec ; 24 à 72 h. Une séance importée (heure inconnue) compte à partir de midi.
 */
export function recoveryTime(db: Db, now: Date = new Date()): { hours: number; lastDate: string } | null {
  const logs = db.logs.filter((l) => logSetCount(l) > 0)
  if (!logs.length) return null
  let left = 0
  let lastDate = ''
  for (const l of logs) {
    if (l.date > lastDate) lastDate = l.date
    const hard = logHardSets(l)
    const toFailure = l.exercises.some((e) => e.sets.some((s) => s.rir === 0))
    const need = clamp(24 + Math.max(0, hard - 8) + (toFailure ? 12 : 0), 24, 72)
    const real = l.source !== 'csv' ? Date.parse(l.endedAt ?? l.startedAt) : NaN
    const [y, m, d] = l.date.split('-').map(Number)
    const end = Number.isFinite(real) ? real : new Date(y, m - 1, d, 12).getTime()
    left = Math.max(left, need - (now.getTime() - end) / 3600000)
  }
  return { hours: Math.max(0, Math.ceil(left)), lastDate }
}

// ---------- Batterie corporelle (estimation) ----------
export interface BatteryDay {
  date: string
  /** Points rechargés par la nuit (null si ni sommeil ni énergie). */
  charge: number | null
  /** Points dépensés : charge d'entraînement, cardio et stress (null si rien de connu). */
  drain: number | null
}

export function batteryDay(db: Db, date: string): BatteryDay {
  const d = dailyOf(db, date)
  const c = db.checkins[date]
  const energy = c?.morningEnergy ?? d.fatigue
  const parts: { s: number; w: number }[] = []
  if (d.sleep !== undefined) parts.push({ s: clamp(((d.sleep - 4) / Math.max(1, db.settings.targets.sleep - 4)) * 100, 0, 100), w: 0.6 })
  if (energy !== undefined) parts.push({ s: ((energy - 1) / 4) * 100, w: 0.4 })
  if (c?.sleepQuality !== undefined) parts.push({ s: ((c.sleepQuality - 1) / 4) * 100, w: 0.2 })
  const w = parts.reduce((a, p) => a + p.w, 0)
  // La qualité seule ne suffit pas : il faut le sommeil ou l'énergie.
  const charge = d.sleep !== undefined || energy !== undefined ? Math.round(parts.reduce((a, p) => a + p.s * p.w, 0) / w) : null

  const hard = logsOn(db, date).reduce((a, l) => a + logHardSets(l), 0)
  const cardio = (d.cardio ?? []).reduce((a, x) => a + x.minutes * (x.intensity === 'Intense' ? 0.8 : x.intensity === 'Modérée' ? 0.5 : 0.25), 0)
  const stress = c?.stress
  const trained = logsOn(db, date).length > 0 || cardio > 0
  const drain = trained || stress !== undefined ? Math.round(clamp(hard * 2.5 + cardio + (stress !== undefined ? (stress - 1) * 8 : 0), 0, 100)) : null
  return { date, charge, drain }
}

/** Niveau du jour : recharge de la nuit moins la moitié de la dépense de la veille et du jour. Null sans donnée de nuit du jour. */
export function batteryScore(db: Db, today: string): number | null {
  const t = batteryDay(db, today)
  if (t.charge === null) return null
  const y = batteryDay(db, addDays(today, -1))
  return Math.round(clamp(t.charge - (y.drain ?? 0) * 0.25 - (t.drain ?? 0) * 0.5, 0, 100))
}

// ---------- HRV & pouls ----------
export function series(db: Db, today: string, n: number, f: 'hrv' | 'restingHr') {
  const metric = f === 'hrv' ? hrvMetricOf(db, today) : null
  return lastDays(today, n).map((date) => {
    const c = db.checkins[date]
    // SDNN et rMSSD ne se mélangent jamais dans une même courbe ni une même moyenne.
    const other = metric !== null && (c?.hrvMetric === 'SDNN') !== (metric === 'SDNN')
    return { date, value: other ? null : c?.[f] ?? null }
  })
}

/** Méthode de la dernière HRV connue à cette date. */
export function hrvMetricOf(db: Db, today: string): 'SDNN' | 'inconnue' {
  const last = Object.keys(db.checkins).filter((d) => d <= today && db.checkins[d].hrv !== undefined).sort().pop()
  return last && db.checkins[last].hrvMetric === 'SDNN' ? 'SDNN' : 'inconnue'
}

/** Compare la dernière valeur HRV à la référence personnelle (60 j). Moins de 7 mesures : pas de verdict. */
export function hrvStatus(db: Db, today: string): { value: number; date: string; base: number | null; label: 'Équilibré' | 'Bas' | 'Élevé' | null; count: number } | null {
  const all = series(db, today, 60, 'hrv').filter((p): p is { date: string; value: number } => p.value !== null)
  const last = all[all.length - 1]
  if (!last || diffDays(last.date, today) > 7) return null
  const prior = all.slice(0, -1).map((p) => p.value)
  if (prior.length < 7) return { ...last, base: null, label: null, count: all.length }
  const base = avg(prior) as number
  const r = last.value / base
  return { ...last, base, label: r < 0.9 ? 'Bas' : r > 1.1 ? 'Élevé' : 'Équilibré', count: all.length }
}

// ---------- Phrase diagnostic ----------
export interface Diagnosis {
  title: string
  detail: string
}

export function diagnosis(db: Db, today: string): Diagnosis {
  const d = dailyOf(db, today)
  const c = db.checkins[today]
  const session = sessionForDate(db, today)
  const pain = Object.entries(db.soreness).filter(([, v]) => v?.status === 'douleur').map(([k]) => ZONE_LABEL[k].toLowerCase())
  if (pain.length) return { title: `Douleur signalée (${pain.join(', ')}) — adapte la séance, ne force pas.`, detail: 'Remplace le mouvement qui déclenche la douleur ; avis médical ou kiné si elle persiste.' }
  if (d.sleep === undefined && d.weight === undefined && !c) return { title: 'Pas encore de point ce matin — 15 secondes suffisent.', detail: 'Le diagnostic se calcule uniquement à partir de ce que tu saisis ou importes.' }

  const s1 = d.sleep
  const s2 = dailyOf(db, addDays(today, -1)).sleep
  const target = db.settings.targets.sleep
  if (s1 !== undefined && s2 !== undefined && s1 < target - 0.5 && s2 < target - 0.5) {
    return { title: `Sommeil sous ta cible sur 2 nuits — vise 1 RIR de marge en plus aujourd’hui.`, detail: `${s1.toLocaleString('fr-FR')} h cette nuit, ${s2.toLocaleString('fr-FR')} h la précédente.` }
  }
  const rd = readiness(db, today).score
  const hrv = hrvStatus(db, today)
  const load = acwr(db, today)
  if (hrv?.label === 'Bas' && hrv.date === today) return { title: 'HRV sous ta référence — reste prudent, garde une marge.', detail: 'Une seule mesure basse ne dit pas tout : regarde la tendance.' }
  if (load.tone === 'red') return { title: 'Charge élevée cette semaine — pas de série en plus aujourd’hui.', detail: 'Ton volume sur 7 jours dépasse nettement ta moyenne des 4 semaines.' }
  if (rd === null) return { title: 'Point enregistré — ajoute sommeil ou énergie pour un diagnostic.', detail: 'Sans ces deux repères, aucun score n’est calculé.' }
  if (rd < 50) return { title: 'Récupération prioritaire — allège la journée.', detail: `Readiness à ${rd} / 100.` }
  if (rd < 75) return { title: 'Forme correcte — reste dans le plan, sans records.', detail: `Readiness à ${rd} / 100.` }
  const nerve = hrv?.label === 'Équilibré' && hrv.date === today ? 'Système nerveux équilibré' : 'Bons signaux ce matin'
  return { title: `${nerve} — feu vert${session ? ' pour ta séance' : ''}.`, detail: `Readiness à ${rd} / 100.` }
}

export const readinessTag = (s: number) => (s >= 85 ? 'Pic' : s >= 70 ? 'Bon' : s >= 50 ? 'Prudent' : 'Repos')

// ---------- Équilibre 4 semaines ----------
export interface WeekLoad {
  from: string
  hyper: number
  focus: number
  endurance: number
  intense: number
}

/** Quatre fenêtres glissantes de 7 jours, de la plus ancienne à la plus récente. */
export function fourWeeks(db: Db, today: string): WeekLoad[] {
  // Muscles de chaque exercice, retrouvés dans tous les programmes (par identifiant puis par nom).
  const byId = new Map<string, boolean>()
  const byName = new Map<string, boolean>()
  for (const list of Object.values(db.program.splits)) {
    for (const s of list) for (const e of s.exercises) {
      const f = isFocused(e, db.program.focus)
      byId.set(e.id, f)
      byName.set(norm(e.name), f)
    }
  }
  return [3, 2, 1, 0].map((k) => {
    const to = addDays(today, -7 * k)
    const w: WeekLoad = { from: addDays(to, -6), hyper: 0, focus: 0, endurance: 0, intense: 0 }
    for (const date of range(w.from, to)) {
      for (const l of logsOn(db, date)) {
        const week = l.week || weekOf(l.date, db.settings.blockStart)
        for (const e of l.exercises) {
          const n = e.sets.filter((s) => isHardSet(s, week)).length
          w.hyper += n
          if (byId.get(e.exId) ?? byName.get(norm(e.name))) w.focus += n
        }
      }
      for (const c of dailyOf(db, date).cardio ?? []) {
        if (c.intensity === 'Intense') w.intense += c.minutes
        else w.endurance += c.minutes
      }
    }
    return w
  })
}
