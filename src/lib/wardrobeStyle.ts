// Style d'une pièce (rôle, registre, coupe, saison, accent) et fichier local de formules. Fonctions pures.
// Un champ saisi l'emporte toujours ; sinon il est déduit du nom à la lecture, sans rien écrire dans la base.
import type { Coupe, Favorite, Formule, Piece, PieceRole, Registre, Saison, StyleOverride, StyleSlot, Wardrobe, WardrobeContext } from '../types'

const cache = new Map<string, string>()
/** Mémorisé : les mêmes noms et couleurs sont comparés des centaines de milliers de fois par proposition. */
export function norm(s: string): string {
  let v = cache.get(s)
  if (v === undefined) cache.set(s, (v = s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[’]/g, "'").toLowerCase()))
  return v
}

export const ROLES: [PieceRole, string][] = [['sous_couche', 'Sous-couche'], ['haut', 'Haut'], ['midlayer', 'Couche intermédiaire'], ['couche_ext', 'Couche extérieure'], ['bas', 'Bas'], ['chaussures', 'Chaussures'], ['accessoire', 'Accessoire'], ['parfum', 'Parfum']]
export const REGISTRES: [Registre, string][] = [['tailoring', 'Tailoring'], ['casual_propre', 'Casual propre'], ['workwear', 'Workwear'], ['street_sport', 'Street / sport'], ['sport_pur', 'Sport pur']]
export const COUPES: [Coupe, string][] = [['ajuste', 'Ajusté'], ['boxy_court', 'Boxy / court'], ['droit', 'Droit'], ['ample', 'Ample'], ['oversize', 'Oversize'], ['long_structure', 'Long structuré']]
export const SAISONS: [Saison, string][] = [['ete', 'Été'], ['mi_saison', 'Mi-saison'], ['hiver', 'Hiver'], ['toutes', 'Toutes']]
const CONTEXT_IDS: WardrobeContext[] = ['bureau', 'florent', 'sortie', 'salle', 'contenu']

export const isSportPur = (name: string) => /jogging|survet|legging|running|brassiere|training|(ensemble|tenue|short|maillot|debardeur) de sport/.test(norm(name)) && !/costume/.test(norm(name))
export const isSummer = (name: string) => /manches courtes|\bshorts?\b|sandale|\blin\b|debardeur/.test(norm(name)) || (/\bpolo\b/.test(norm(name)) && !/manches longues/.test(norm(name)))
export const isKnit = (p: Piece) => /\bpull|maille|sweat|cardigan|hoodie/.test(norm(p.nom))
export const isShirt = (p: Piece) => /\bchemise/.test(norm(p.nom))

export interface Style { role: PieceRole; registre?: Registre; coupe?: Coupe; saison: Saison; accent: boolean }

function roleOf(p: Piece, name: string): PieceRole {
  if (p.categorie === 'couche') return p.niveauCouche <= 2 ? 'midlayer' : 'couche_ext'
  if (p.categorie !== 'haut') return p.categorie
  if (/sous[- ]pull|tricot de corps|sous[- ]chemise|de dessous/.test(name)) return 'sous_couche'
  return /cardigan|gilet/.test(name) ? 'midlayer' : 'haut'
}
function registreOf(p: Piece, name: string): Registre | undefined {
  if (isSportPur(name)) return 'sport_pur'
  if (/sweat|hoodie|capuche/.test(name) || (p.categorie === 'chaussures' && /\bdad\b|massive|chunky|grosse semelle|trail/.test(name))) return 'street_sport'
  if (/costume|blazer|tailleur|a pinces|cravate|mocassin|derby|richelieu/.test(name)) return 'tailoring'
  if (/(veste|blouson) en jean|cargo|workwear|worker|surchemise|chore|carpenter|harrington|blouson|toile/.test(name)) return 'workwear'
  return /chemise|polo|pull|maille|cardigan|chino|jean|t-shirt|henley|manches/.test(name) ? 'casual_propre' : undefined
}
function coupeOf(p: Piece, name: string): Coupe | undefined {
  if (/oversize/.test(name)) return 'oversize'
  if (/\bample|\blarge\b|barrel|baggy|fluide/.test(name)) return 'ample'
  if (/boxy|\bcrop|bomber|harrington/.test(name)) return 'boxy_court'
  if (/ajuste|\bslim\b|cintre|moulant/.test(name)) return 'ajuste'
  return p.categorie === 'couche' && /manteau|trench|pardessus/.test(name) ? 'long_structure' : undefined
}

export function styleOf(p: Piece): Style {
  const name = norm(p.nom)
  return {
    role: p.role ?? roleOf(p, name),
    registre: p.registre ?? registreOf(p, name),
    coupe: p.coupe ?? coupeOf(p, name),
    saison: p.saison ?? (isSummer(name) ? 'ete' : /laine|doudoune|parka|shearling/.test(name) ? 'hiver' : 'toutes'),
    accent: p.estAccent ?? (['rouge', 'camouflage'].includes(p.couleurDominante) || /imprime|\bmotif|leopard|fluo|camouflage|\borange\b|\bjaune\b/.test(name)),
  }
}

// ---------- Fichier local wardrobe-style.yaml ----------
export interface StyleFile {
  overrides: StyleOverride[]
  templates: Formule[]
  favorites: Favorite[]
  /** Valeurs refusées, en clair. */
  errors: string[]
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v])
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

export function parseStyle(raw: unknown): StyleFile {
  const out: StyleFile = { overrides: [], templates: [], favorites: [], errors: [] }
  const root = obj(raw)
  const one = <T extends string>(v: unknown, allowed: readonly T[], where: string): T | undefined => {
    if (v === undefined || v === null) return undefined
    if (allowed.includes(v as T)) return v as T
    out.errors.push(`${where} : « ${String(v)} » inconnu`)
    return undefined
  }
  const many = <T extends string>(v: unknown, allowed: readonly T[], where: string) => list(v).map((x) => one(x, allowed, where)).filter((x): x is T => !!x)
  const roles = ROLES.map((r) => r[0])
  const registres = REGISTRES.map((r) => r[0])
  const coupes = COUPES.map((r) => r[0])
  const saisons = SAISONS.map((r) => r[0])

  for (const item of list(root.overrides)) {
    const o = obj(item)
    const piece = text(o.piece)
    if (!piece) { out.errors.push('Correction sans « piece » ignorée'); continue }
    const contexts = o.contextesAutorises ?? o.contextes
    const fix: StyleOverride = { piece }
    const role = one(o.role, roles, piece)
    const registre = one(o.registre, registres, piece)
    const coupe = one(o.coupe, coupes, piece)
    const saison = one(o.saison, saisons, piece)
    if (role) fix.role = role
    if (registre) fix.registre = registre
    if (coupe) fix.coupe = coupe
    if (saison) fix.saison = saison
    if (contexts !== undefined) fix.contextesAutorises = many(contexts, CONTEXT_IDS, piece)
    if (typeof o.estAccent === 'boolean') fix.estAccent = o.estAccent
    out.overrides.push(fix)
  }
  for (const item of list(root.templates)) {
    const t = obj(item)
    const nom = text(t.nom)
    const slots = list(t.slots).flatMap((s): StyleSlot[] => {
      const slot = obj(s)
      const role = one(slot.role, roles, nom || 'formule')
      if (!role) return []
      return [{ role, registres: many(slot.registres, registres, nom), coupes: many(slot.coupes, coupes, nom), motsCles: list(slot.motsCles).map(text).filter(Boolean), optionnel: slot.optionnel === true }]
    })
    if (!nom || !slots.length) { out.errors.push(`Formule ${nom || 'sans nom'} ignorée : il faut « nom » et « slots »`); continue }
    out.templates.push({ nom, contextes: many(t.contextes, CONTEXT_IDS, nom), slots, detailStyle: text(t.detailStyle) })
  }
  for (const item of list(root.favorites)) {
    const f = obj(item)
    const nom = text(f.nom)
    const pieces = list(f.pieces).map(text).filter(Boolean)
    if (!nom || !pieces.length) { out.errors.push(`Favori ${nom || 'sans nom'} ignoré : il faut « nom » et « pieces »`); continue }
    out.favorites.push({ nom, contextes: many(f.contextes, CONTEXT_IDS, nom), pieces, detailStyle: text(f.detailStyle) })
  }
  return out
}

/** Pièces visées par un nom : celles qui portent exactement ce nom, sinon toutes celles qui le contiennent. */
export function matching(pieces: Piece[], key: string): Piece[] {
  const wanted = norm(key)
  const exact = pieces.filter((p) => norm(p.nom) === wanted)
  return exact.length ? exact : pieces.filter((p) => norm(p.nom).includes(wanted))
}

/** Les corrections par morceau de nom passent d'abord, les noms exacts ensuite. */
export function applyOverrides(pieces: Piece[], overrides: StyleOverride[]): Piece[] {
  const exact = (o: StyleOverride) => pieces.some((p) => norm(p.nom) === norm(o.piece))
  let out = pieces
  for (const o of [...overrides.filter((x) => !exact(x)), ...overrides.filter(exact)]) {
    const { piece, ...patch } = o
    const ids = new Set(matching(pieces, piece).map((p) => p.id))
    out = out.map((p) => (ids.has(p.id) ? { ...p, ...patch } : p))
  }
  return out
}

/** Charge le fichier : les corrections sont écrites dans les pièces, donc une retouche faite ensuite dans le Dressing reste. */
export function applyStyle(w: Wardrobe, style: StyleFile): { wardrobe: Wardrobe; matches: { piece: string; noms: string[] }[] } {
  return {
    wardrobe: { ...w, pieces: applyOverrides(w.pieces, style.overrides), overrides: style.overrides, templates: style.templates, favorites: style.favorites },
    matches: [...style.overrides.map((o) => o.piece), ...style.favorites.flatMap((f) => f.pieces)].map((piece) => ({ piece, noms: matching(w.pieces, piece).map((p) => p.nom) })),
  }
}
