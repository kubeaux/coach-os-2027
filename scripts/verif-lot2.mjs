// Lot 2 : garde-robe (règles strictes, import, export, MCP). Pièces 100 % fictives, en mémoire. Lancer : npm run verif
import fs from 'node:fs'
import { parse as parseYaml } from 'yaml'
import * as core from '../mcp-dist/core.mjs'
import { migrateCoachDb } from '../server/migrate.mjs'
import { buildSeed } from '../server/seed.mjs'

let failures = 0
function check(name, got, expected) {
  const ok = JSON.stringify(got) === JSON.stringify(expected)
  if (!ok) failures++
  console.log(`${ok ? 'OK   ' : 'ÉCHEC'} ${name}${ok ? '' : ` — obtenu ${JSON.stringify(got)}, attendu ${JSON.stringify(expected)}`}`)
}

const today = process.env.COACH_TODAY || '2027-01-20' // un mercredi
const addDays = (s, n) => new Date(Date.parse(`${s}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10)

const piece = (id, categorie, extra = {}) => ({
  id, nom: `Test ${id}`, categorie, niveauCouche: categorie === 'couche' ? 3 : 1, chaleur: 2, pluieOk: 'inconnu', contextesAutorises: ['bureau', 'florent', 'sortie', 'contenu'],
  brasLevesOk: 'inconnu', longueurOk: 'inconnu', confort: 'ok', statut: 'actif', quantite: 1, lieA: '', incompatibilites: [], couleurDominante: '', notes: '', aVerifier: [], ...extra,
})
const BASE = [piece('h1', 'haut'), piece('h2', 'haut'), piece('h3', 'haut'), piece('veste', 'couche', { chaleur: 3 }), piece('bas1', 'bas'), piece('chaussure', 'chaussures')]
function make(pieces = BASE, extra = {}) {
  const db = migrateCoachDb(buildSeed())
  db.wardrobe = { ...db.wardrobe, pieces: structuredClone(pieces), ...extra }
  return core.prepare(db)
}
const day = (contextes, extra = {}) => ({ date: today, contextes, ressentieMin: 15, pluie: false, ...extra })
const propose = (db, d) => core.propose(db, today, d)
const used = (r) => [...new Set(r.outfits.flatMap((o) => o.pieces.map((p) => p.id)))].sort()

console.log('— Base et migration')
{
  const old = migrateCoachDb(buildSeed())
  old.wardrobe = { pieces: [], wearLogs: [], wishlist: [], settings: { lat: 1, horairesTrajets: { departMatin: '07:00' } } }
  const s = migrateCoachDb(old).wardrobe.settings
  check('réglages imbriqués complétés sans écraser', [s.lat, s.seuilPluiePct, s.horairesTrajets.departMatin, s.horairesTrajets.sortieSoir, s.joursBloquesPluie], [1, 40, '07:00', '22:30', []])
  check('base neuve : coordonnées par défaut (centre de Paris), budget vide', [migrateCoachDb(buildSeed()).wardrobe.settings.lat, migrateCoachDb(buildSeed()).wardrobe.settings.budgetMensuelEur], [48.8566, null])
  const r = propose(make(), day(['sortie']))
  check('3 propositions A/B/C avec des hauts différents, identiques d’un appel à l’autre', [r.outfits.length, new Set(r.outfits.map((o) => o.pieces[0].id)).size, JSON.stringify(propose(make(), day(['sortie']))) === JSON.stringify(r)], [3, 3, true])
}

console.log('— Pluie')
{
  const pieces = [piece('h1', 'haut'), piece('bas1', 'bas'), piece('s-inconnu', 'chaussures'), piece('s-non', 'chaussures', { pluieOk: 'non' }), piece('s-oui', 'chaussures', { pluieOk: 'oui' }), piece('v-inconnu', 'couche'), piece('v-oui', 'couche', { pluieOk: 'oui' })]
  const r = propose(make(pieces), day(['sortie'], { pluie: true }))
  check('chaussures et couche « non » ou « inconnu » exclues', [used(r).some((i) => ['s-inconnu', 's-non', 'v-inconnu'].includes(i)), used(r).includes('s-oui'), r.bloquePluie], [false, true, false])
  const blocked = propose(make(pieces.filter((p) => p.id !== 's-oui')), day(['sortie'], { pluie: true }))
  check('aucune tenue pluie : la moins mauvaise, et le jour est bloqué', [blocked.outfits.length > 0, blocked.bloquePluie, used(blocked).includes('s-non')], [true, true, false])
  const none = propose(make(pieces.filter((p) => p.categorie !== 'bas')), day(['sortie'], { pluie: true }))
  check('pas de tenue même sans pluie : règle affichée, jour non compté', [none.outfits.length, none.bloquePluie, none.alertes[0].includes('Bas')], [0, false, true])
  const w = make().wardrobe
  const slots = (hhmm, pct) => ({ hours: Array.from({ length: 24 }, (_, h) => ({ heure: `${String(h).padStart(2, '0')}:00`, ressentie: h === 4 ? -10 : h, pluiePct: h === Number(hhmm) ? pct : pct === null ? null : 0 })) })
  check('pluie au retour de 22 h : ignorée sans cours ni sortie', [core.summarizeWeather(w, slots(23, 80), ['bureau']).pluie, core.summarizeWeather(w, slots(23, 80), ['florent']).pluie], [false, true])
  check('seuil strict : 40 % non, 41 % oui ; valeurs absentes = inconnu', [core.summarizeWeather(w, slots(9, 40), ['sortie']).pluie, core.summarizeWeather(w, slots(9, 41), ['sortie']).pluie, core.summarizeWeather(w, slots(9, null), ['sortie']).pluie], [false, true, null])
  const drizzle = slots(19, 3)
  drizzle.hours[19].pluieMm = 0.8
  const soir = core.summarizeWeather(w, drizzle, ['bureau'])
  check('pluie en mm sous le seuil au retour de 18 h 45 : lue à 19 h, signalée sans exclure', [soir.pluie, soir.averse], [false, { heure: '19:00', mm: 0.8 }])
  check('froid mesuré entre le départ et le dernier trajet (pas à 4 h)', core.summarizeWeather(w, slots(8, 0), ['sortie']).ressentieMin, 8)
}

console.log('— Contextes')
{
  const pieces = [piece('h-ok', 'haut'), piece('h-remonte', 'haut', { brasLevesOk: false }), piece('h-mal', 'haut', { confort: 'douloureux' }), piece('jean', 'bas', { contextesAutorises: ['bureau', 'sortie'] }), piece('cargo', 'bas'), piece('chaussure', 'chaussures'), piece('veste', 'couche')]
  const course = propose(make(pieces), day(['florent']))
  check('cours : ni « remonte », ni douloureux, ni bas rigide', used(course), ['cargo', 'chaussure', 'h-ok', 'veste'])
  const office = propose(make(pieces), day(['bureau']))
  check('bureau : toujours une couche amovible', office.outfits.every((o) => o.pieces.some((p) => p.categorie === 'couche')), true)
  const both = propose(make(pieces.filter((p) => p.id !== 'cargo')), day(['bureau', 'florent']))
  check('bureau puis cours sans tenue commune : alerte sac', [both.outfits.length > 0, both.alertes.includes('Glisse une tenue de cours dans le sac.')], [true, true])
  check('froid : pas assez chaud = aucune tenue', propose(make(pieces), day(['sortie'], { ressentieMin: -5 })).outfits.length, 0)
}

console.log('— Anti-répétition')
{
  const log = (date, groupes, ids = ['h1', 'veste', 'bas1', 'chaussure']) => ({ date, outfitId: ids.join('+'), pieceIds: ids, groupes, retours: [], note: '' })
  const seen = (contextes, groupes, date, ids) => propose(make([...BASE.filter((p) => !['h2', 'h3'].includes(p.id))], { wearLogs: [log(date, groupes, ids)] }), day(contextes)).outfits.length === 0
  // Du 06/01 au 20/01 : 10 jours ouvrés écoulés ; depuis le 05/01 : 11.
  check('bureau : bloquée au 10e jour ouvré, libre au 11e', [core.workdaysBetween('2027-01-06', '2027-01-20'), seen(['bureau'], ['bureau'], '2027-01-06'), seen(['bureau'], ['bureau'], '2027-01-05')], [10, true, false])
  check('cours : bloquée à 21 jours, libre à 22', [seen(['florent'], ['florent'], addDays(today, -21)), seen(['florent'], ['florent'], addDays(today, -22))], [true, false])
  check('contenu : tenue complète bloquée à 30 jours, libre à 31', [seen(['contenu'], ['contenu'], addDays(today, -30)), seen(['contenu'], ['contenu'], addDays(today, -31))], [true, false])
  check('contenu : une autre paire de chaussures suffit', seen(['contenu'], ['contenu'], addDays(today, -3), ['h1', 'veste', 'bas1', 'autre']), false)
  check('salle : jamais bloquée', propose(make([piece('h1', 'haut', { contextesAutorises: ['salle'] }), piece('bas1', 'bas', { contextesAutorises: ['salle'] }), piece('chaussure', 'chaussures', { contextesAutorises: ['salle'] })], { wearLogs: [log(addDays(today, -1), ['florent', 'bureau'], ['h1', 'bas1', 'chaussure'])] }), day(['salle'])).outfits.length, 1)
}

console.log('— Incompatibilités, ensembles, statuts')
{
  const pieces = [piece('h1', 'haut', { incompatibilites: ['bas1'] }), piece('bas1', 'bas'), piece('bas2', 'bas'), piece('chaussure', 'chaussures')]
  check('incompatibilité croisée respectée', propose(make(pieces), day(['sortie'])).outfits.every((o) => !o.pieces.some((p) => p.id === 'bas1')), true)
  const suit = [piece('h1', 'haut'), piece('veste-c', 'couche', { lieA: 'costume' }), piece('pantalon-c', 'bas', { lieA: 'costume' }), piece('bas1', 'bas'), piece('chaussure', 'chaussures')]
  const linked = propose(make(suit), day(['sortie']))
  check('costume : veste et pantalon toujours ensemble', linked.outfits.every((o) => o.pieces.some((p) => p.id === 'veste-c') === o.pieces.some((p) => p.id === 'pantalon-c')), true)
  check('pantalon à retoucher : tout l’ensemble est exclu', used(propose(make(suit.map((p) => (p.id === 'pantalon-c' ? { ...p, statut: 'a_retoucher' } : p))), day(['sortie']))).includes('veste-c'), false)
  const statuses = ['a_retoucher', 'a_vendre', 'n_aime_pas', 'a_entretenir']
  check('statuts exclus du générateur', used(propose(make([...BASE, ...statuses.map((s) => piece(s, 'haut', { statut: s }))]), day(['sortie']))).some((i) => statuses.includes(i)), false)
  const wl = { ...make().wardrobe, wishlist: [{ id: 'a', nom: 'Autre', type: 'achat', priorite: 1, categorieManque: '', statut: 'ouvert', note: '' }, { id: 'b', nom: 'Imper', type: 'achat', priorite: 2, categorieManque: 'pluie', statut: 'ouvert', note: '' }] }
  check('jours de pluie bloqués : l’article de pluie passe en tête', [core.sortedWishlist(wl).items[0].id, core.sortedWishlist({ ...wl, settings: { ...wl.settings, joursBloquesPluie: [today] } }).items[0].id], ['a', 'b'])
  check('retour « remonte » : ajustement proposé sur un haut, jamais sur des chaussures', [core.feedbackFix(piece('x', 'haut'), 'remonte').patch, core.feedbackFix(piece('y', 'chaussures'), 'remonte')], [{ brasLevesOk: false }, null])
}

console.log('— Import Markdown (inventaire fictif)')
const SAMPLE = `# Inventaire
## Vestes et couches extérieures
- **Manteau test noir** (craint la pluie) [À VÉRIFIER : taille]
- Blouson X x Marque vert
- Costume test gris (veste + pantalon)
## Hauts
### Manches longues
- Haut long test bleu (x3, taille M)
- Haut court test blanc (1 en M, 1 en XL ; **remonte quand on lève les bras**)
## Bas
- Pantalon large test noir (lié à la veste du costume test gris ; trop long)
- Pantalon assez long test beige
## Chaussures
- Bottes test (font mal aux pieds)
- Baskets test (je ne les aime pas)
- Mocassins test (semelle caoutchouc)
- Souliers daim test (daim)
## Sous-vêtements
- Chaussettes test
## Divers non classé
- Objet mystère
## Ce qui manque
1. **Un imperméable** : rien pour la pluie.
`
{
  const r = core.parseInventory(SAMPLE)
  const by = (start) => r.pieces.find((p) => p.nom.startsWith(start))
  check('catégories déduites des titres', ['Manteau', 'Haut long', 'Pantalon large', 'Bottes', 'Chaussettes'].map((n) => by(n).categorie), ['couche', 'haut', 'bas', 'chaussures', 'accessoire'])
  check('quantités : x3, deux tailles, « X x Marque » ignoré', [by('Haut long').quantite, by('Haut court').quantite, by('Blouson').quantite], [3, 2, 1])
  check('règles déduites', [by('Haut court').brasLevesOk, by('Bottes').confort, by('Baskets').statut, by('Mocassins').pluieOk, by('Souliers').pluieOk, by('Manteau').pluieOk, by('Blouson').pluieOk], [false, 'douloureux', 'n_aime_pas', 'oui', 'non', 'non', 'inconnu'])
  check('« trop long » : à retoucher ; « manches longues » et « assez long » non concernés', [by('Pantalon large').statut, by('Haut long').statut, by('Pantalon assez').statut], ['a_retoucher', 'actif', 'actif'])
  check('costume relié à son pantalon, sans second pantalon', [by('Costume').lieA, by('Pantalon large').lieA === by('Costume').lieA, r.pieces.filter((p) => p.lieA).length], ['costume-test-gris', true, 2])
  const variants = core.parseInventory('## Hauts\n- Chemise test blanche\n## Bas\n- Short de costume test noir\n- Short test gris').pieces
  check('accord « blanche » ; le short de costume ne va pas à la salle', [variants[0].couleurDominante, variants[1].contextesAutorises.includes('salle'), variants[2].contextesAutorises.includes('salle')], ['blanc', false, true])
  check('badges, couleur, lignes non reconnues, manques', [by('Manteau').aVerifier.includes('taille'), by('Manteau').couleurDominante, r.ignored, r.wishlist.map((x) => [x.nom, x.categorieManque])], [true, 'noir', ['Objet mystère'], [['Un imperméable', 'pluie']]])
  const edited = { ...make([]).wardrobe, pieces: [{ ...by('Bottes'), confort: 'ok' }, piece('a-moi', 'haut')] }
  const merged = core.mergeInventory(edited, r)
  check('réimport : modifications gardées, rien supprimé', [merged.wardrobe.pieces.find((p) => p.id === by('Bottes').id).confort, merged.wardrobe.pieces.some((p) => p.id === 'a-moi'), merged.missing, merged.added], ['ok', true, ['Test a-moi'], r.pieces.length - 1])
  fs.mkdirSync('node_modules/.cache', { recursive: true })
  const yaml = core.toYaml({ ...merged.wardrobe, note: 'guillemets " : # - [x]\nligne' })
  fs.writeFileSync('node_modules/.cache/wardrobe-test.yaml', yaml)
  check('export YAML : sections présentes, chaînes entre guillemets', [['pieces:', 'wearLogs: []', 'wishlist:', 'settings:'].every((k) => yaml.includes(k)), yaml.includes('- id: "'), yaml.includes('note: "guillemets \\" : # - [x]\\nligne"')], [true, true, true])
}

console.log('— Style V2 : silhouette, couches, saison, couleurs')
{
  const p = (id, categorie, nom, extra = {}) => piece(id, categorie, { nom, ...extra })
  const chemise = p('chemise', 'haut', 'Chemise test blanche', { chaleur: 3 })
  const jean = p('jean', 'bas', 'Jean test ample')
  const moc = p('moc', 'chaussures', 'Mocassins test')
  const dad = p('dad', 'chaussures', 'Baskets dad test')
  const all = (r) => r.outfits.flatMap((o) => o.pieces.map((x) => x.id))
  const jogging = p('jog', 'bas', 'Jogging test', { contextesAutorises: ['sortie', 'salle'] })
  check('sport pur : bloqué en sortie même si ses contextes le permettent, gardé à la salle', [propose(make([chemise, jogging, moc]), day(['sortie'])).outfits.length, propose(make([chemise, jogging, moc].map((x) => ({ ...x, contextesAutorises: ['sortie', 'salle'] }))), day(['salle'])).outfits.length], [0, 1])
  const long = p('manteau', 'couche', 'Manteau test long', { chaleur: 5 })
  const street = propose(make([chemise, jean, dad, long]), day(['sortie']))
  check('street/sport jamais sous un manteau long structuré', [street.outfits.some((o) => o.pieces.some((x) => x.id === 'manteau')), propose(make([chemise, jean, moc, long]), day(['sortie'])).outfits.some((o) => o.pieces.some((x) => x.id === 'manteau'))], [false, true])
  const blouson = p('blouson', 'couche', 'Blouson test boxy', { registre: 'workwear', chaleur: 3 })
  const pince = p('pince', 'bas', 'Pantalon test à pinces')
  const hl = propose(make([chemise, p('tee', 'haut', 'T-shirt test'), blouson, pince, jean, moc]), day(['sortie']))
  check('high-low autorisé et en tête : blouson boxy + chemise + pantalon à pinces + mocassins', [hl.outfits[0].pieces.map((x) => x.id), hl.outfits[0].raison.startsWith('High-low maîtrisé'), hl.outfits[0].score > hl.outfits[1].score], [['chemise', 'blouson', 'pince', 'moc'], true, true])
  const hoodie = p('hoodie', 'couche', 'Sweat test zippé', { role: 'midlayer', niveauCouche: 2 })
  const layered = propose(make([chemise, hoodie, blouson, pince, moc]), day(['sortie'])).outfits
  check('avec un sweat dans la tenue, plus d’étiquette high-low', layered.filter((o) => o.pieces.some((x) => x.id === 'hoodie')).map((o) => o.raison.startsWith('High-low')).includes(true), false)
  const under = p('sous', 'haut', 'Tee test de dessous', { role: 'sous_couche' })
  const hidden = propose(make([under, jean, moc]), day(['sortie']))
  const peek = propose(make([p('pull', 'haut', 'Pull test', { chaleur: 3 }), under, jean, moc]), day(['sortie']))
  check('sous-couche : jamais un haut visible, ajoutée sous un pull', [hidden.outfits.length, peek.outfits[0].pieces.map((x) => x.id), /qui dépasse/.test(peek.outfits[0].raison)], [0, ['pull', 'jean', 'moc', 'sous'], true])
  const big = p('zip', 'couche', 'Sweat test oversize', { role: 'midlayer', coupe: 'oversize', registre: 'casual_propre' })
  const stacked = (coupe) => propose(make([chemise, big, p('ext', 'couche', 'Veste test', { coupe }), jean, moc]), day(['sortie'], { ressentieMin: 5 })).outfits.some((o) => ['zip', 'ext'].every((id) => o.pieces.some((x) => x.id === id)))
  check('couche intermédiaire oversize sous une coupe courte, ajustée ou droite : bloquée', [stacked('boxy_court'), stacked('ajuste'), stacked('droit'), stacked('long_structure')], [false, false, false, true])
  const summer = p('polo', 'haut', 'Polo test manches courtes', { chaleur: 3 })
  const veste = p('veste', 'couche', 'Veste test', { chaleur: 4 })
  check('pièce d’été : pas de haut principal sous 12 °C', [propose(make([summer, veste, jean, moc]), day(['sortie'], { ressentieMin: 5 })).outfits.length, propose(make([summer, veste, jean, moc]), day(['sortie'], { ressentieMin: 15 })).outfits.length > 0], [0, true])
  const red = [p('r1', 'haut', 'Haut test rouge', { couleurDominante: 'rouge', chaleur: 3 }), p('r2', 'bas', 'Bas test', { estAccent: true }), jean, moc]
  check('une seule pièce accent par tenue', propose(make(red), day(['sortie'])).outfits.every((o) => !['r1', 'r2'].every((id) => o.pieces.some((x) => x.id === id))), true)
  const suit = [p('v', 'couche', 'Veste test ensemble', { lieA: 's', estAccent: true }), p('b', 'bas', 'Pantalon test ensemble', { lieA: 's', estAccent: true }), chemise, moc]
  check('un ensemble accent compte une fois', all(propose(make(suit), day(['sortie']))).includes('v'), true)
  const coat = p('parka', 'couche', 'Parka test', { chaleur: 5 })
  const cold = propose(make([p('pull', 'haut', 'Pull test', { chaleur: 3 }), p('zipmid', 'couche', 'Sweat test zippé', { role: 'midlayer', niveauCouche: 2 }), coat, jean, moc]), day(['sortie'], { ressentieMin: 5 }))
  check('manteau chaud et pull : pas de 3e couche zippée', [cold.outfits.length > 0, cold.outfits.some((o) => ['zipmid', 'parka'].every((id) => o.pieces.some((x) => x.id === id)))], [true, false])
  const parsed = core.parseInventory('## Bas\n- Jogging test gris\n- Ensemble de sport test\n- Short test\n## Hauts\n- Chemise test manches courtes').pieces
  check('import : joggings en sport pur à la salle, pièces d’été marquées', parsed.map((x) => [x.registre ?? '', x.contextesAutorises.join(), x.saison ?? '']), [['sport_pur', 'salle', ''], ['sport_pur', 'salle', ''], ['', 'florent,sortie,contenu,salle', 'ete'], ['', 'bureau,florent,sortie,contenu', 'ete']])
}

console.log('— Formules, favoris, fichier de style et rejet')
{
  const p = (id, categorie, nom, extra = {}) => piece(id, categorie, { nom, ...extra })
  const pieces = [p('h1', 'haut', 'Haut alpha'), p('h2', 'haut', 'Haut beta'), p('h3', 'haut', 'Chemise gamma'), p('b1', 'bas', 'Bas delta'), p('b2', 'bas', 'Jean epsilon'), p('s1', 'chaussures', 'Chaussure zeta'), p('s2', 'chaussures', 'Chaussure eta'), p('ceinture', 'accessoire', 'Ceinture test')]
  const style = core.parseStyle(parseYaml(`
overrides:
  - piece: Bas
    registre: tailoring
  - piece: Bas delta
    coupe: ample
    saison: hiver
  - piece: introuvable
    role: chapeau
templates:
  - nom: Formule test
    contextes: [sortie]
    detailStyle: Chemise sortie
    slots:
      - { role: haut, motsCles: [chemise] }
      - { role: bas, registres: [tailoring] }
      - { role: chaussures, motsCles: [zeta] }
      - { role: accessoire, motsCles: [ceinture], optionnel: true }
  - nom: Incomplète
favorites:
  - nom: Favori test
    pieces: [Haut beta, Jean epsilon, Chaussure eta]
`))
  check('YAML lu : erreurs signalées, le reste gardé', [style.overrides.length, style.templates.length, style.favorites.length, style.errors.length], [3, 1, 1, 2])
  const base = make(pieces).wardrobe
  const { wardrobe, matches } = core.applyStyle(base, style)
  const bas = wardrobe.pieces.find((x) => x.id === 'b1')
  check('corrections : sous-chaîne puis nom exact ; la base d’origine est intacte', [bas.registre, bas.coupe, bas.saison, base.pieces.find((x) => x.id === 'b1').registre, matches.find((m) => m.piece === 'introuvable').noms], ['tailoring', 'ample', 'hiver', undefined, []])
  const db = make(wardrobe.pieces, { templates: wardrobe.templates, favorites: wardrobe.favorites, overrides: wardrobe.overrides })
  const r = propose(db, day(['sortie'], { ressentieMin: 20 }))
  check('favori puis formule en tête, avec leur détail', [r.outfits[0].formule, r.outfits[0].pieces.map((x) => x.id), r.outfits[1].formule, r.outfits[1].pieces.map((x) => x.id), r.outfits[1].raison.endsWith('Chemise sortie')], ['Favori test', ['h2', 'b2', 's2'], 'Formule test', ['h3', 'b1', 's1', 'ceinture'], true])
  const worn = make(wardrobe.pieces, { favorites: wardrobe.favorites, wearLogs: [{ date: addDays(today, -2), outfitId: 'x', pieceIds: ['h2', 'b2', 's2'], groupes: ['amis'], retours: [], note: '' }] })
  const again = propose(worn, day(['sortie'], { ressentieMin: 20 })).outfits[0]
  check('favori porté récemment : une variante d’une pièce', [again.formule, ['h2', 'b2', 's2'].filter((id) => again.pieces.some((x) => x.id === id)).length], ['Favori test (variante)', 2])
  const formulaOnly = make(wardrobe.pieces, { templates: wardrobe.templates })
  const lead = (db) => propose(db, day(['sortie'], { ressentieMin: 20 })).outfits[0]
  const before = lead(formulaOnly)
  const wornFormula = make(wardrobe.pieces, { templates: wardrobe.templates, wearLogs: [{ date: addDays(today, -1), outfitId: before.id, pieceIds: before.pieces.map((x) => x.id), groupes: ['amis'], retours: [], note: '' }] })
  check('formule portée hier en sortie : elle ne revient pas en A', [before.formule, lead(wornFormula).id === before.id], ['Formule test', false])
  const four = [p('h', 'haut', 'Haut n', { couleurDominante: 'noir' }), p('v', 'couche', 'Veste n', { couleurDominante: 'marron' }), p('b', 'bas', 'Bas n', { couleurDominante: 'bleu marine' }), p('c', 'chaussures', 'Chaussure n', { couleurDominante: 'gris' })]
  const tpl = [{ nom: 'F', contextes: [], detailStyle: '', slots: ['haut', 'couche_ext', 'bas', 'chaussures'].map((role) => ({ role })) }]
  const named = (list) => lead(make(list, { templates: tpl })).formule ?? null
  check('4 neutres : la formule perd sa priorité', [named(four), named(four.map((x) => (x.id === 'c' ? { ...x, couleurDominante: 'noir' } : x)))], [null, 'F'])
  const colored = make([p('a', 'haut', 'Haut a', { couleurDominante: 'bordeaux', chaleur: 3 }), p('b', 'bas', 'Bas b', { couleurDominante: 'gris fonce' }), p('c', 'chaussures', 'Chaussure c', { couleurDominante: 'noir' })])
  check('justification : les vraies couleurs', lead(colored).raison, 'Casual propre · bordeaux sur gris foncé et noir · sans couche')
  check('polo : pièce d’été sauf manches longues', [core.styleOf(p('x', 'haut', 'Polo test')).saison, core.styleOf(p('y', 'haut', 'Polo test manches longues')).saison], ['ete', 'toutes'])
  const first = r.outfits[0]
  const rejected = { ...db, wardrobe: core.rejectOutfit(db.wardrobe, first, today, 'association') }
  const after = propose(rejected, day(['sortie'], { ressentieMin: 20 }))
  const look = (o) => o.pieces.filter((x) => ['haut', 'bas', 'couche'].includes(x.categorie)).map((x) => x.id).join()
  check('rejet 1 tap : la silhouette disparaît, même avec d’autres chaussures', [after.outfits.some((o) => look(o) === look(first)), after.outfits.length, rejected.wardrobe.rejectedCombos[0].motif], [false, 3, 'association'])
  check('corrections appliquées aux pièces importées ensuite', core.mergeInventory(wardrobe, core.parseInventory('## Bas\n- Bas nouveau')).wardrobe.pieces.at(-1).registre, 'tailoring')
  const migrated = migrateCoachDb({ ...buildSeed(), wardrobe: { pieces: [], wearLogs: [], wishlist: [], settings: {} } }).wardrobe
  check('migration : nouvelles listes vides', [migrated.templates, migrated.favorites, migrated.overrides, migrated.rejectedCombos], [[], [], [], []])
}

console.log('— MCP et briefing')
{
  const db = make(BASE.map((p) => ({ ...p, notes: 'payé 987654 €' })), { jour: day(['sortie']), wishlist: [{ id: 'w', nom: 'Manteau', type: 'achat', priorite: 1, categorieManque: '', statut: 'ouvert', note: '987654 €' }] })
  db.wardrobe.settings.budgetMensuelEur = 987654
  const look = JSON.stringify(core.look(db, today, 14))
  check('proposition du jour et règles, sans prix, budget ni €', [look.includes('Test h'), look.includes('Répétition'), /987654|€|budget|prix/i.test(look)], [true, true, false])
  const brief = core.briefing(db, today)
  check('briefing : une ligne « Tenue », sans fuite', [brief.split('\n').filter((l) => l.startsWith('- Tenue')).length, /987654/.test(brief)], [1, false])
  check('le plan du jour reste à 5 entrées au plus', core.quests(db, today, 7).planDuJour.length <= 5, true)
  check('garde-robe vide : rien n’est ajouté', core.look(make([]), today, 14).gardeRobe, null)
}

console.log(failures ? `\n${failures} échec(s)` : '\nTout est conforme (Lot 2).')
if (failures) process.exit(1)
