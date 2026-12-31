// Garde-robe : import Markdown, règles strictes, score, météo et export. Fonctions pures, sans hasard :
// l'application, le briefing et le MCP obtiennent la même proposition pour les mêmes données.
import type { Db, Piece, PieceCategory, Wardrobe, WardrobeContext, WardrobeDay, WearFeedback, WearGroup, WearLog, WeatherData, WishItem } from '../types'
import { addDays, diffDays, weekdayOf } from './dates'
import { colorTone, profileOf } from './look'
import { hasFlorent, weekType } from './schedule'
import { mondayOfDay } from './habits'

export const CATEGORIES: { id: PieceCategory; label: string }[] = [
  { id: 'haut', label: 'Hauts' }, { id: 'couche', label: 'Couches' }, { id: 'bas', label: 'Bas' },
  { id: 'chaussures', label: 'Chaussures' }, { id: 'accessoire', label: 'Accessoires' }, { id: 'parfum', label: 'Parfums' },
]
export const CONTEXTS: { id: WardrobeContext; label: string }[] = [
  { id: 'bureau', label: 'Bureau' }, { id: 'florent', label: 'Cours' }, { id: 'sortie', label: 'Sortie' }, { id: 'salle', label: 'Salle' }, { id: 'contenu', label: 'Contenu' },
]
export const GROUPS: WearGroup[] = ['bureau', 'florent', 'amis', 'contenu']
export const FEEDBACKS: { id: WearFeedback; label: string }[] = [
  { id: 'froid', label: 'Froid' }, { id: 'chaud', label: 'Chaud' }, { id: 'inconfort', label: 'Inconfort' },
  { id: 'remonte', label: 'Remonte' }, { id: 'trop_long', label: 'Trop long' }, { id: 'mouille', label: 'Mouillé' },
]
export const STATUSES: { id: Piece['statut']; label: string }[] = [
  { id: 'actif', label: 'Actif' }, { id: 'a_retoucher', label: 'À retoucher' }, { id: 'a_entretenir', label: 'À entretenir' },
  { id: 'a_vendre', label: 'À vendre' }, { id: 'n_aime_pas', label: 'Je n’aime pas' },
]

export const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[’]/g, "'").toLowerCase()
export const slug = (s: string) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'piece'

export function emptyPiece(nom: string, categorie: PieceCategory): Piece {
  return {
    id: slug(nom), nom, categorie, niveauCouche: 1, chaleur: 2, pluieOk: 'inconnu', contextesAutorises: ['bureau', 'florent', 'sortie', 'contenu'], brasLevesOk: 'inconnu',
    longueurOk: 'inconnu', confort: 'ok', statut: 'actif', quantite: 1, lieA: '', incompatibilites: [], couleurDominante: '', notes: '', aVerifier: [],
  }
}

// ---------- Import Markdown ----------
const SECTIONS: [RegExp, PieceCategory | 'wishlist'][] = [
  [/manque|wishlist|a acheter|priorites reperees/, 'wishlist'],
  [/sous-vetement|accessoire|bijou|sac/, 'accessoire'],
  [/chaussure/, 'chaussures'],
  [/parfum/, 'parfum'],
  [/veste|couche|manteau|exterieur|blouson/, 'couche'],
  [/^bas\b|pantalon|jean|short/, 'bas'],
  [/haut|t-shirt|chemise|pull|manches|debardeur|polo|sweat/, 'haut'],
]
const COLORS = ['gris anthracite', 'anthracite', 'gris fonce', 'bleu marine', 'bleu clair', 'bleu', 'noir', 'blanc', 'gris', 'beige', 'creme', 'bordeaux', 'rouge', 'vert', 'marron', 'camouflage', 'dore', 'argent']

/** Première couleur citée dans le nom ; à position égale, l'expression la plus précise. */
export function colorOf(nom: string): string {
  const text = norm(nom)
  let best = ''
  let at = Infinity
  for (const c of COLORS) {
    const found = new RegExp(`\\b${c}(e|s|es|he|hes)?\\b`).exec(text)
    if (found && (found.index < at || (found.index === at && c.length > best.length))) {
      best = c
      at = found.index
    }
  }
  return best
}

function warmthOf(cat: PieceCategory, name: string, line: string): { chaleur: number; niveau: number } {
  if (cat === 'couche') {
    if (/manteau|parka|doudoune/.test(name)) return { chaleur: 5, niveau: 4 }
    if (/cardigan|gilet/.test(name)) return { chaleur: 2, niveau: 2 }
    if (/sweat/.test(name)) return { chaleur: 3, niveau: 2 }
    if (/doublure|shearling|laine/.test(line)) return { chaleur: 4, niveau: 3 }
    return { chaleur: /en jean|impermeable|coupe-vent/.test(name) ? 2 : 3, niveau: 3 }
  }
  if (cat === 'haut') {
    if (/pull|sweat|maille/.test(name)) return { chaleur: /laine/.test(line) ? 4 : 3, niveau: 2 }
    if (/chemise/.test(name)) return { chaleur: /manches courtes/.test(name) ? 1 : 2, niveau: 2 }
    return { chaleur: /manches longues|henley/.test(name) ? 2 : 1, niveau: 1 }
  }
  if (cat === 'bas') return { chaleur: /\bshort/.test(name) ? 1 : /laine|velours/.test(name) ? 3 : 2, niveau: 1 }
  return { chaleur: 2, niveau: 1 }
}

/** Contextes de départ : jamais de jogging ni de short au bureau ; « cours » réservé aux bas qui laissent bouger. */
function contextsOf(cat: PieceCategory, name: string): WardrobeContext[] {
  const sport = /jogging|survet|short|legging|running|debardeur|t-shirt|sweat|basket|sneaker/.test(name)
  let list: WardrobeContext[] = ['bureau', 'florent', 'sortie', 'contenu']
  if (cat === 'bas') {
    if (/jogging|survet|short|legging/.test(name)) list = ['florent', 'sortie', 'contenu']
    else if (!/ample|large|cargo|chino|barrel|knee|fluide/.test(name)) list = ['bureau', 'sortie', 'contenu']
  }
  const gym = cat === 'chaussures' && !/mocassin|bottine|botte|sandale|mule|derby|richelieu|escarpin|daim/.test(name)
  if (/debardeur|maillot/.test(name)) list = list.filter((c) => c !== 'bureau')
  return (sport && !/costume|cargo|chino|jean/.test(name)) || gym ? [...list, 'salle'] : list
}

/** Une ligne « - nom (détails) [À VÉRIFIER : …] » devient une pièce ; chaque règle déduite est signalée par un badge. */
export function parsePiece(raw: string, cat: PieceCategory): Piece {
  const flags: string[] = []
  const body = raw.replace(/\*\*/g, '').replace(/\[\s*[ÀA] V[ÉE]RIFIER\s*:?\s*([^\]]*)\]/gi, (_m, what: string) => {
    flags.push(what.trim() || 'à vérifier')
    return ''
  }).trim()
  const cut = body.indexOf(' (')
  const nom = (cut < 0 ? body : body.slice(0, cut)).trim().replace(/[.;,]+$/, '')
  const notes = cut < 0 ? '' : body.slice(cut + 1).trim().replace(/^\(|\)$/g, '')
  const name = norm(nom)
  const line = norm(body)
  const p = emptyPiece(nom, cat)
  p.notes = notes
  p.couleurDominante = colorOf(nom)
  const warmth = warmthOf(cat, name, line)
  p.chaleur = warmth.chaleur
  p.niveauCouche = warmth.niveau
  p.contextesAutorises = contextsOf(cat, name)

  const times = /(?:^|[\s(])x\s?(\d+)\b/.exec(line)
  const sizes = [...line.matchAll(/\b(\d+) en (?:xxs|xs|s|m|l|xl|xxl)\b/g)].reduce((n, m) => n + Number(m[1]), 0)
  p.quantite = times ? Number(times[1]) : sizes || 1

  if (/remonte/.test(line)) { p.brasLevesOk = false; flags.push('remonte bras levés') }
  if (/(fait|font) mal|douloureu/.test(line)) { p.confort = 'douloureux'; flags.push('fait mal') }
  if (/\btrop long(ue)?s?\b/.test(line)) { p.longueurOk = false; p.statut = 'a_retoucher'; flags.push('trop long') }
  if (/bouloch|abime|a raser|a reparer|a nettoyer/.test(line)) { p.statut = 'a_entretenir'; flags.push('à entretenir') }
  if (/n'aime pas|ne (les |le |la )?aime pas|pas (son|mon) style/.test(line)) { p.statut = 'n_aime_pas'; flags.push('n’aime pas') }
  if (/a (re)?vendre/.test(line)) { p.statut = 'a_vendre'; flags.push('à vendre') }
  if (/a eviter au (travail|bureau)/.test(line)) { p.contextesAutorises = p.contextesAutorises.filter((c) => c !== 'bureau'); flags.push('à éviter au travail') }
  if (/soiree uniquement|uniquement en soiree/.test(line)) { p.contextesAutorises = ['sortie']; flags.push('soirée uniquement') }

  const wet = /craint la pluie|a eviter (sous la pluie|par temps humide)|\bdaim\b|nubuck|pas sous la pluie/.test(line)
  const dry = /impermeable|deperlant|gore-?tex|semelle caoutchouc|autorise[es]* par temps humide|resiste a la pluie/.test(line)
  p.pluieOk = wet ? 'non' : dry ? 'oui' : 'inconnu'
  if (wet) flags.push('pas sous la pluie')
  else if (p.pluieOk === 'inconnu' && (cat === 'chaussures' || cat === 'couche')) flags.push('pluie : inconnue')

  p.aVerifier = [...new Set(flags)]
  return p
}

export interface InventoryImport {
  pieces: Piece[]
  wishlist: WishItem[]
  /** Lignes de liste dont la section n'a pas été reconnue. */
  ignored: string[]
}

export function parseInventory(markdown: string): InventoryImport {
  const out: InventoryImport = { pieces: [], wishlist: [], ignored: [] }
  let section: PieceCategory | 'wishlist' | null = null
  let top: PieceCategory | 'wishlist' | null = null
  let underwear = false
  const taken = new Set<string>()
  const links: { piece: Piece; target: string }[] = []
  for (const line of markdown.split(/\r?\n/)) {
    const head = /^(#{2,6})\s+(.*)/.exec(line)
    if (head) {
      const title = norm(head[2])
      const found = SECTIONS.find(([re]) => re.test(title))?.[1] ?? null
      if (head[1].length === 2) top = found
      // Une sous-section reste dans la catégorie de sa section.
      section = head[1].length === 2 ? found : (top ?? found)
      underwear = /sous-vetement/.test(title)
      continue
    }
    const numbered = /^\s*(\d+)[.)]\s+(.*)/.exec(line)
    const bullet = /^\s*[-*+]\s+(.*)/.exec(line)
    if (section === 'wishlist' && (numbered || bullet)) {
      const text = (numbered?.[2] ?? bullet![1]).trim()
      const bold = /^\*\*(.+?)\*\*\s*:?\s*(.*)$/.exec(text)
      const nom = (bold?.[1] ?? text).replace(/\*\*/g, '').replace(/[.;:]+$/, '')
      const all = norm(text)
      out.wishlist.push({
        id: slug(nom), nom, type: /retouche|ourlet/.test(all) ? 'retouche' : 'achat', priorite: numbered ? Number(numbered[1]) : out.wishlist.length + 1,
        categorieManque: /pluie|impermeable/.test(norm(nom)) ? 'pluie' : '', statut: 'ouvert', note: (bold?.[2] ?? '').replace(/\*\*/g, ''),
      })
      continue
    }
    if (!bullet) continue
    if (!section || section === 'wishlist') {
      out.ignored.push(bullet[1])
      continue
    }
    const piece = parsePiece(bullet[1], section)
    if (underwear) piece.aVerifier.push('sous-vêtement classé en accessoire')
    let id = piece.id
    for (let n = 2; taken.has(id); n++) id = `${piece.id}-${n}`
    piece.id = id
    taken.add(id)
    const text = norm(bullet[1])
    // « lié à la veste du costume … » : le lien est strict. Un simple « de l'ensemble … » reste à confirmer.
    const linked = /lie[es]? (?:a|au) (?:la veste |la |le |l')?(?:du |de la )?([^;),]+)/.exec(text)?.[1]
    if (linked) links.push({ piece, target: slug(linked) })
    const set = /de l'ensemble ([^(;,]+)/.exec(text)?.[1]?.trim()
    if (set) piece.aVerifier.push(`ensemble ${set} : porté ensemble ?`)
    out.pieces.push(piece)
  }
  // Ensembles : « (veste + pantalon) » ou « lié à … » partagent la même clé.
  for (const suit of out.pieces.filter((p) => /\bveste\s*\+\s*pantalon\b/.test(norm(p.notes)))) {
    suit.lieA = suit.id
    suit.aVerifier.push('ensemble veste + pantalon')
    const partners = links.filter((l) => suit.id.includes(l.target) || l.target.includes(suit.id))
    for (const l of partners) l.piece.lieA = suit.id
    if (!partners.length) {
      out.pieces.push({ ...emptyPiece(`${suit.nom} (pantalon)`, 'bas'), lieA: suit.id, couleurDominante: suit.couleurDominante, contextesAutorises: ['bureau', 'sortie', 'contenu'], aVerifier: ['ensemble veste + pantalon'] })
    }
  }
  for (const l of links.filter((x) => !x.piece.lieA)) {
    const other = out.pieces.find((p) => p !== l.piece && (p.id.includes(l.target) || l.target.includes(p.id)))
    if (other) {
      other.lieA ||= other.id
      l.piece.lieA = other.lieA
    } else l.piece.aVerifier.push('pièce liée introuvable')
  }
  return out
}

/** Réimport : les pièces déjà là gardent tes modifications ; les nouvelles s'ajoutent ; rien n'est supprimé. */
export function mergeInventory(w: Wardrobe, parsed: InventoryImport): { wardrobe: Wardrobe; added: number; missing: string[] } {
  const known = new Set(w.pieces.map((p) => p.id))
  const fresh = parsed.pieces.filter((p) => !known.has(p.id))
  const wished = new Set(w.wishlist.map((x) => x.id))
  const inFile = new Set(parsed.pieces.map((p) => p.id))
  return {
    wardrobe: { ...w, pieces: [...w.pieces, ...fresh], wishlist: [...w.wishlist, ...parsed.wishlist.filter((x) => !wished.has(x.id))] },
    added: fresh.length,
    missing: w.pieces.filter((p) => !inFile.has(p.id)).map((p) => p.nom),
  }
}

// ---------- Export YAML ----------
const scalar = (v: unknown) => (typeof v === 'string' ? JSON.stringify(v) : String(v ?? 'null'))
function yaml(value: unknown, indent: string): string {
  if (Array.isArray(value)) {
    if (!value.length) return ' []'
    return value.map((v) => (v && typeof v === 'object' ? `\n${indent}-${yaml(v, `${indent}  `).replace(`\n${indent}  `, ' ')}` : `\n${indent}- ${scalar(v)}`)).join('')
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value).filter(([, v]) => v !== undefined)
    if (!entries.length) return ' {}'
    return entries.map(([k, v]) => `\n${indent}${/^[A-Za-z_][\w-]*$/.test(k) ? k : JSON.stringify(k)}:${v && typeof v === 'object' ? yaml(v, `${indent}  `) : ` ${scalar(v)}`}`).join('')
  }
  return ` ${scalar(value)}`
}
/** Toutes les chaînes sont entre guillemets (syntaxe JSON, valide en YAML). */
export const toYaml = (value: object) => `${yaml(value, '').trimStart()}\n`

// ---------- Météo ----------
export interface WeatherSummary {
  ressentieMin: number | null
  pluie: boolean | null
  pluieMaxPct: number | null
  /** De la pluie est annoncée sur un trajet alors que la probabilité reste sous le seuil. */
  averse: { heure: string; mm: number } | null
}

export function commuteSlots(w: Wardrobe, contexts: WardrobeContext[]): string[] {
  const h = w.settings.horairesTrajets
  return [...new Set([h.departMatin, ...(contexts.includes('bureau') ? [h.trajetBureau] : []), ...(contexts.includes('sortie') || contexts.includes('florent') ? [h.sortieSoir] : [])])].sort()
}

/** Pluie : probabilité maximale aux heures de trajet. Une valeur absente ne vaut jamais « pas de pluie ». */
export function summarizeWeather(w: Wardrobe, data: Pick<WeatherData, 'hours'>, contexts: WardrobeContext[]): WeatherSummary {
  const slots = commuteSlots(w, contexts).map((s) => s.slice(0, 2))
  const first = slots[0]
  const last = slots[slots.length - 1]
  const day = data.hours.filter((h) => h.heure.slice(0, 2) >= first && h.heure.slice(0, 2) <= last)
  const felt = day.map((h) => h.ressentie).filter((n): n is number => n !== null)
  // Open-Meteo date la pluie à la fin de l'heure écoulée : un trajet à 18:45 se lit à 19:00.
  const wetHours = slots.map((s) => String(Math.min(23, Number(s) + 1)).padStart(2, '0'))
  const commute = data.hours.filter((h) => wetHours.includes(h.heure.slice(0, 2)))
  const rain = commute.map((h) => h.pluiePct)
  const drops = commute.find((h) => (h.pluieMm ?? 0) > 0)
  const known = rain.filter((n): n is number => n !== null)
  const max = known.length ? Math.max(...known) : null
  const wet = max !== null && max > w.settings.seuilPluiePct
  return { ressentieMin: felt.length ? Math.min(...felt) : null, pluie: wet ? true : known.length === rain.length && rain.length ? false : null, pluieMaxPct: max, averse: !wet && drops ? { heure: drops.heure, mm: drops.pluieMm! } : null }
}

export const defaultContexts = (db: Db, today: string): WardrobeContext[] => {
  const list: WardrobeContext[] = []
  if (weekdayOf(today) <= 5 && weekType(db, mondayOfDay(today)) === 'entreprise') list.push('bureau')
  if (hasFlorent(db, today)) list.push('florent')
  return list.length ? list : ['sortie']
}
export const dayOf = (db: Db, today: string): WardrobeDay =>
  db.wardrobe.jour?.date === today ? db.wardrobe.jour : { date: today, contextes: defaultContexts(db, today) }

// ---------- Règles ----------
/** Chaleur minimale du haut et des couches selon la température ressentie la plus froide. */
export const warmthNeed = (t: number) => (t >= 24 ? 1 : t >= 18 ? 2 : t >= 13 ? 3 : t >= 8 ? 5 : t >= 3 ? 7 : 8)

/** Jours ouvrés (lundi–vendredi) écoulés après `from`, jusqu'à `to` compris. */
export function workdaysBetween(from: string, to: string): number {
  let n = 0
  for (let d = addDays(from, 1); d <= to; d = addDays(d, 1)) if (weekdayOf(d) <= 5) n++
  return n
}

export interface Outfit {
  id: string
  pieces: Piece[]
  score: number
  raison: string
  /** La tenue ne convient pas au cours : prévoir de quoi se changer. */
  sac: boolean
}
export interface Proposals {
  outfits: Outfit[]
  /** Aucune tenue ne résiste à la pluie, alors qu'il en existe sans elle. */
  bloquePluie: boolean
  alertes: string[]
}

const outerOf = (layers: Piece[]) => layers.reduce<Piece | null>((top, p) => (!top || p.niveauCouche > top.niveauCouche ? p : top), null)
const comboKey = (haut: string, couche: string) => `${couche}+${haut}`
const setKey = (ids: string[]) => [...ids].sort().join('+')
const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)

/** Combinaisons récemment vues : 10 jours ouvrés au bureau, 21 jours en cours, 30 jours pour la tenue filmée. */
function recent(w: Wardrobe, today: string, contexts: WardrobeContext[]) {
  const byId = new Map(w.pieces.map((p) => [p.id, p]))
  const combos = new Set<string>()
  const full = new Set<string>()
  for (const log of w.wearLogs.filter((l) => l.date < today)) {
    const worn = log.pieceIds.map((id) => byId.get(id)).filter((p): p is Piece => !!p)
    const haut = worn.find((p) => p.categorie === 'haut')
    const key = haut ? comboKey(haut.id, outerOf(worn.filter((p) => p.categorie === 'couche'))?.id ?? '') : ''
    const bureau = contexts.includes('bureau') && log.groupes.includes('bureau') && workdaysBetween(log.date, today) <= 10
    const florent = contexts.includes('florent') && log.groupes.includes('florent') && diffDays(log.date, today) <= 21
    if (key && (bureau || florent)) combos.add(key)
    if (contexts.includes('contenu') && log.groupes.includes('contenu') && diffDays(log.date, today) <= 30) full.add(setKey(log.pieceIds))
  }
  return { combos, full }
}

export const fitsFlorent = (p: Piece) => p.brasLevesOk !== false && p.confort !== 'douloureux' && (p.categorie !== 'bas' || (p.contextesAutorises.includes('florent') && p.longueurOk !== false))
const clash = (a: Piece, b: Piece) => a.incompatibilites.includes(b.id) || b.incompatibilites.includes(a.id)
const PRIMARY: WardrobeContext[] = ['bureau', 'florent', 'contenu', 'sortie', 'salle']

interface Candidate { pieces: Piece[]; torso: number }

/** Toutes les tenues autorisées par les règles strictes (statut, contexte, liens, incompatibilités, répétition, chaleur, pluie). */
function candidates(w: Wardrobe, today: string, day: WardrobeDay, opts: { rain: boolean; both: boolean }): Candidate[] {
  const contexts = day.contextes.length ? day.contextes : ['sortie' as WardrobeContext]
  const main = PRIMARY.find((c) => contexts.includes(c))!
  const strictCourse = main === 'florent' || opts.both
  // La salle est en intérieur : la température ne la concerne pas.
  const t = main === 'salle' ? null : (day.ressentieMin ?? null)
  const ok = w.pieces.filter((p) => p.statut === 'actif' && p.quantite > 0 && p.contextesAutorises.includes(main) && (!strictCourse || fitsFlorent(p)) && !(opts.rain && p.pluieOk === 'non'))
  const of = (c: PieceCategory) => ok.filter((p) => p.categorie === c)
  const hauts = of('haut')
  const bas = of('bas').filter((p) => t === null || t >= 18 || p.chaleur > 1)
  const shoes = of('chaussures').filter((p) => !opts.rain || p.pluieOk === 'oui')
  const couches = of('couche')
  const layers: Piece[][] = [[], ...couches.map((c) => [c])]
  for (const mid of couches.filter((c) => c.niveauCouche <= 2)) for (const out of couches.filter((c) => c.niveauCouche > 2)) layers.push([mid, out])

  const groups = new Map<string, string[]>()
  for (const p of w.pieces.filter((x) => x.lieA && ['haut', 'bas', 'couche'].includes(x.categorie))) groups.set(p.lieA, [...(groups.get(p.lieA) ?? []), p.id])
  const seen = main === 'salle' ? { combos: new Set<string>(), full: new Set<string>() } : recent(w, today, contexts)
  const need = t === null ? 0 : warmthNeed(t)

  const out: Candidate[] = []
  for (const haut of hauts) {
    for (const layer of layers) {
      // Bureau : une couche amovible (climatisation).
      if (contexts.includes('bureau') && !layer.length) continue
      const torso = haut.chaleur + layer.reduce((n, p) => n + p.chaleur, 0)
      if (torso < need) continue
      const outer = outerOf(layer)
      if (opts.rain && outer && outer.pluieOk !== 'oui') continue
      if (seen.combos.has(comboKey(haut.id, outer?.id ?? ''))) continue
      if (layer.some((c) => clash(c, haut)) || (layer.length === 2 && clash(layer[0], layer[1]))) continue
      for (const b of bas) {
        const upper = [haut, ...layer, b]
        const ids = new Set(upper.map((p) => p.id))
        // Ensembles : une pièce liée ne sort qu'avec toutes les autres.
        if (upper.some((p) => p.lieA && groups.get(p.lieA)!.some((id) => !ids.has(id)))) continue
        if ([haut, ...layer].some((p) => clash(p, b))) continue
        for (const s of shoes) {
          if (upper.some((p) => clash(p, s))) continue
          const pieces = [haut, ...layer, b, s]
          if (seen.full.size && seen.full.has(setKey(pieces.map((p) => p.id)))) continue
          out.push({ pieces, torso })
        }
      }
    }
  }
  return out
}

function scorer(db: Db, today: string, day: WardrobeDay) {
  const w = db.wardrobe
  const palette = profileOf(db).palette
  const near = (list: string[], color: string) => !!color && list.some((c) => norm(c).includes(color) || color.includes(norm(c)))
  const lastWorn = new Map<string, string>()
  const pairs = new Set<string>()
  for (const l of [...w.wearLogs].sort((a, b) => a.date.localeCompare(b.date))) {
    for (const id of l.pieceIds) lastWorn.set(id, l.date)
    for (const a of l.pieceIds) for (const b of l.pieceIds) pairs.add(`${a}|${b}`)
  }
  const since = w.wearLogs.map((l) => l.date).sort()[0]
  // « Dort » : non porté depuis plus de 30 jours ; inconnu tant que le suivi est plus récent que ça.
  const sleeps = (id: string) => (lastWorn.has(id) ? diffDays(lastWorn.get(id)!, today) > 30 : !!since && diffDays(since, today) > 30)
  const need = day.ressentieMin === undefined || day.ressentieMin === null ? null : warmthNeed(day.ressentieMin)

  return ({ pieces, torso }: Candidate, sac: boolean): { score: number; why: string[] } => {
    const haut = pieces.find((p) => p.categorie === 'haut')!
    const bas = pieces.find((p) => p.categorie === 'bas')!
    const outer = outerOf(pieces.filter((p) => p.categorie === 'couche'))
    const why: string[] = []
    let score = 0
    const face = [haut, ...(outer ? [outer] : [])]
    if (face.some((p) => near(palette.best, p.couleurDominante))) { score += 2; why.push('couleur de ta palette près du visage') }
    if (face.some((p) => near(palette.avoid, p.couleurDominante))) score -= 3
    const a = colorTone(haut.couleurDominante)
    const b = colorTone(bas.couleurDominante)
    if (a && b && a !== b) { score += 1; why.push('contraste haut / bas') }
    const dormant = pieces.filter((p) => sleeps(p.id))
    if (dormant.length) { score += Math.min(2, dormant.length); why.push(`ressort « ${dormant[0].nom} »`) }
    if (w.wearLogs.length && !pairs.has(`${haut.id}|${bas.id}`)) { score += 0.5; why.push('association jamais portée') }
    if (need !== null && torso > need + 2) score -= torso - need - 2
    // Hors bureau, une couche dont on peut se passer pèse.
    if (need !== null && !day.contextes.includes('bureau')) score -= pieces.filter((p) => p.categorie === 'couche' && torso - p.chaleur >= need).length
    score -= pieces.filter((p) => p.confort === 'douloureux').length * 3
    if (day.contextes.includes('florent') && !sac) score += 2
    return { score, why }
  }
}

/** A, B, C : meilleures tenues, qui diffèrent par le haut (et si possible par le bas). */
function pick(list: Outfit[]): Outfit[] {
  const chosen: Outfit[] = []
  const part = (o: Outfit, c: PieceCategory) => o.pieces.find((p) => p.categorie === c)!.id
  const key = (o: Outfit) => comboKey(part(o, 'haut'), outerOf(o.pieces.filter((p) => p.categorie === 'couche'))?.id ?? '')
  for (const test of [
    (o: Outfit) => chosen.every((c) => part(c, 'haut') !== part(o, 'haut') && part(c, 'bas') !== part(o, 'bas')),
    (o: Outfit) => chosen.every((c) => part(c, 'haut') !== part(o, 'haut')),
    (o: Outfit) => chosen.every((c) => key(c) !== key(o)),
  ]) {
    for (const o of list) {
      if (chosen.length === 3) return chosen
      if (test(o)) chosen.push(o)
    }
  }
  return chosen
}

export function propose(db: Db, today: string, day: WardrobeDay = dayOf(db, today)): Proposals {
  const w = db.wardrobe
  const rain = day.pluie === true
  const bothWanted = day.contextes.includes('bureau') && day.contextes.includes('florent')
  const alertes: string[] = []
  // D'abord une tenue valable au bureau et en cours ; à défaut, tenue de bureau et sac.
  let list = candidates(w, today, day, { rain, both: bothWanted })
  if (!list.length && bothWanted) list = candidates(w, today, day, { rain, both: false })
  let bloquePluie = false
  if (!list.length && rain) {
    // Seule la règle pluie peut être relâchée.
    list = candidates(w, today, day, { rain: false, both: bothWanted })
    if (!list.length && bothWanted) list = candidates(w, today, day, { rain: false, both: false })
    const spared = list.filter((c) => c.pieces.every((p) => p.pluieOk !== 'non'))
    if (spared.length) list = spared
    bloquePluie = list.length > 0
    if (bloquePluie) alertes.push('Aucune tenue ne tient la pluie : voici la moins mauvaise.')
  }
  const score = scorer(db, today, day)
  // La moins mauvaise : une pièce qui craint la pluie pèse bien plus qu'une pièce inconnue.
  const wet = (c: Candidate) => (bloquePluie ? c.pieces.reduce((n, p) => n + (p.pluieOk === 'non' ? 1000 : (p.categorie === 'chaussures' || p.categorie === 'couche') && p.pluieOk !== 'oui' ? 10 : 0), 0) : 0)
  // Pour chaque haut, couche et bas, seule la meilleure paire de chaussures est gardée : le tri reste léger.
  const seeds = new Map(w.pieces.map((p) => [p.id, hash(`${today}|${p.id}`)]))
  const best = new Map<string, { c: Candidate; sac: boolean; score: number; tie: number; why: string[] }>()
  for (const c of list) {
    const sac = day.contextes.includes('florent') && !c.pieces.every(fitsFlorent)
    const r = score(c, sac)
    const value = r.score - wet(c)
    let tie = 0
    let key = ''
    for (const p of c.pieces) {
      tie = (Math.imul(tie, 31) + seeds.get(p.id)!) >>> 0
      if (p.categorie !== 'chaussures') key += `${p.id}+`
    }
    const old = best.get(key)
    if (!old || value > old.score || (value === old.score && tie < old.tie)) best.set(key, { c, sac, score: value, tie, why: r.why })
  }
  const scored = [...best.values()]
    .sort((a, b) => b.score - a.score || a.tie - b.tie)
    .map((x): Outfit => ({ id: x.c.pieces.map((p) => p.id).join('+'), pieces: x.c.pieces, sac: x.sac, score: x.score, raison: x.why.slice(0, 2).join(' · ') || 'respecte toutes les règles' }))
  const outfits = pick(scored)
  if (!outfits.length) alertes.push(blockingRule(w, day))
  if (outfits.some((o) => o.sac)) alertes.push('Glisse une tenue de cours dans le sac.')
  if (day.pluie === undefined || day.pluie === null) alertes.push('Pluie inconnue : la règle pluie n’est pas appliquée.')
  if (day.ressentieMin === undefined || day.ressentieMin === null) alertes.push('Température inconnue : la chaleur n’est pas vérifiée.')
  return { outfits, bloquePluie, alertes }
}

/** Dit quelle famille de règles ne laisse aucune tenue. */
function blockingRule(w: Wardrobe, day: WardrobeDay): string {
  const main = PRIMARY.find((c) => day.contextes.includes(c)) ?? 'sortie'
  for (const c of ['haut', 'bas', 'chaussures'] as const) {
    const ok = w.pieces.some((p) => p.categorie === c && p.statut === 'actif' && p.contextesAutorises.includes(main) && (main !== 'florent' || fitsFlorent(p)))
    if (!ok) return `Aucune pièce « ${CATEGORIES.find((x) => x.id === c)!.label} » active pour ce contexte.`
  }
  if (main === 'bureau' && !w.pieces.some((p) => p.categorie === 'couche' && p.statut === 'actif' && p.contextesAutorises.includes('bureau'))) return 'Bureau : aucune couche amovible active.'
  return 'Les règles de chaleur, de répétition, d’ensemble ou d’incompatibilité ne laissent aucune tenue.'
}

// ---------- Suivi, retours, wishlist ----------
export const loggedDays = (w: Wardrobe, today: string) => new Set(w.wearLogs.filter((l) => l.date <= today && diffDays(l.date, today) < 28).map((l) => l.date)).size

export function logWear(w: Wardrobe, log: WearLog): Wardrobe {
  return { ...w, wearLogs: [...w.wearLogs.filter((l) => !(l.date === log.date && l.outfitId === log.outfitId)), log] }
}

const FEEDBACK_ON: Record<WearFeedback, PieceCategory[]> = {
  froid: ['haut', 'couche'], chaud: ['haut', 'couche'], inconfort: ['haut', 'couche', 'bas', 'chaussures', 'accessoire'],
  remonte: ['haut', 'couche'], trop_long: ['haut', 'couche', 'bas'], mouille: ['couche', 'chaussures'],
}
/** Ajustement proposé pour une pièce après un retour ; rien n'est appliqué sans un clic. */
export function feedbackFix(p: Piece, f: WearFeedback): { label: string; patch: Partial<Piece> } | null {
  if (!FEEDBACK_ON[f].includes(p.categorie)) return null
  switch (f) {
    case 'remonte': return { label: 'bras levés : non', patch: { brasLevesOk: false } }
    case 'trop_long': return { label: 'à retoucher', patch: { longueurOk: false, statut: 'a_retoucher' } }
    case 'inconfort': return { label: 'douloureux', patch: { confort: 'douloureux' } }
    case 'mouille': return { label: 'pas sous la pluie', patch: { pluieOk: 'non' } }
    case 'froid': return p.chaleur > 1 ? { label: 'tient moins chaud', patch: { chaleur: p.chaleur - 1 } } : null
    case 'chaud': return p.chaleur < 5 ? { label: 'tient plus chaud', patch: { chaleur: p.chaleur + 1 } } : null
  }
}

/** Wishlist triée : tant qu'il y a des jours bloqués par la pluie, les articles de pluie passent en tête. */
export function sortedWishlist(w: Wardrobe): { items: WishItem[]; suggestions: string[] } {
  const blocked = w.settings.joursBloquesPluie.length > 0
  const open = w.wishlist.filter((x) => x.statut === 'ouvert')
  const rank = (x: WishItem) => (blocked && x.categorieManque === 'pluie' ? 0 : 1)
  return {
    items: [...open].sort((a, b) => rank(a) - rank(b) || a.priorite - b.priorite),
    suggestions: blocked && !open.some((x) => x.categorieManque === 'pluie') ? ['Imperméable', 'Chaussures de pluie'] : [],
  }
}

/** Résumé sans prix ni budget, pour le briefing, le plan du jour et le MCP. */
export function wardrobeSummary(db: Db, today: string) {
  if (!db.wardrobe?.pieces.length) return null
  const day = dayOf(db, today)
  const { outfits, alertes } = propose(db, today, day)
  const clean = (s: string) => s.replace(/\d[\d\s.,]*€|€/g, '').trim()
  const names = (o: Outfit) => o.pieces.map((p) => clean(p.nom))
  return {
    contextes: day.contextes,
    meteo: day.pluie === undefined || day.pluie === null ? 'inconnue' : `${day.pluie ? 'pluie' : 'sec'}${day.ressentieMin === undefined || day.ressentieMin === null ? '' : `, ${Math.round(day.ressentieMin)} °C ressentis au plus froid`}`,
    propositions: outfits.map((o) => ({ pieces: names(o), raison: clean(o.raison) })),
    alertes: alertes.map(clean),
    ligne: outfits.length ? `Tenue : ${names(outfits[0]).join(', ')}` : 'Tenue : aucune proposition avec les règles actuelles',
  }
}
