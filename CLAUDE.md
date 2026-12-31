# CoachOS 2027 — Spécifications Techniques & Design

## Stack obligatoire
- Frontend : React + Vite + TypeScript + Tailwind CSS + lucide-react + recharts
- Serveur local : `server.mjs` (Node + Express + multer) écoutant sur le **port 4174** (ne PAS utiliser 4173 pour éviter tout conflit avec un autre outil local)
  - En production (`npm start`) : sert `/dist` + API `/api/*` + fichiers `/uploads/*` sur `http://localhost:4174`
  - En dev : proxy Vite `/api` et `/uploads` vers `http://localhost:4174`

## Persistance réelle sur disque (JAMAIS uniquement localStorage)
- Base JSON unique : `data/coach-db.json` (écriture atomique via fichier temporaire `.tmp` + `fs.renameSync`)
- Médias uploadés :
  - `data/uploads/photos/` (photos bilan 14 jours)
  - `data/uploads/meals/` (photos repas)
  - `data/uploads/videos/` (vidéos originales optionnelles)
  - `data/uploads/sheets/` (planches contact biomécaniques JPEG générées)
- Ne JAMAIS écraser ou supprimer `data/coach-db.json` lors d'une modification de code.
- Sauvegardes datées automatiques (1 par jour, 30 conservées) dans `data/backups/` et copie dans iCloud Drive `CoachOS-sauvegardes/` (base seule, sans jeton ni photos).
- Créer `data/coach-db.json` automatiquement avec des données de départ cohérentes s'il n'existe pas encore.

## Extracteur vidéo FFmpeg obligatoire (`/api/extract-video-frames`)
- Utiliser `child_process.execFile` (jamais `exec` en shell libre, sécurité oblige) pour appeler `ffprobe` et `ffmpeg`.
- Récupérer la durée exacte `D` de la vidéo uploadée (`.mp4`, `.mov`, `.webm`, `.m4v`).
- Extraire **8 images clés** régulièrement espacées entre 5 % et 95 % de `D` (résolution max 640 px de large par image).
- Assembler les 8 images en **planche contact `4x2`** haute lisibilité (fichier JPEG dans `data/uploads/sheets/`), SANS dépendre de `drawtext` qui peut manquer de police système sous Windows : renvoyer au frontend l'URL de la planche JPEG + le tableau JSON des **8 timestamps exacts** et **8 URLs individuelles** afin que l'UI React affiche proprement les badges `#1` à `#8` et permette de télécharger la planche annotée ou l'ouvrir en plein écran.
- Si `ffmpeg` est introuvable dans le PATH, renvoyer un message d'erreur clair en français expliquant de l'installer (`winget install --id Gyan.FFmpeg -e` / `brew install ffmpeg`).

## Design & Ergonomie
- Interface 100 % en français, zéro jargon technique visible.
- Fusion esthétique inspirée de Recomp + BodyOS + FocusHero + gabstaketwo :
  - Mode clair épuré (cartes arrondies blanches, ombres légères, typographie nette, couleurs sobres) avec bouton Jour/Nuit sur la bannière Aujourd'hui.
  - Onglet Year in Dots en mode sombre haute lisibilité (points lumineux).
  - Barre de navigation latérale fixe sur PC, ergonomique aussi en largeur mobile.
- Aucun appel vers une API IA payante externe.

## Règles qualité
- Chaque modification sauvegarde immédiatement vers `/api/data` avec indicateur discret "Enregistré".
- Après chaque bloc important, lancer `npm run build` et corriger toute erreur TypeScript.

## Refonte V2 — Direction Artistique & Architecture "Athlete OS"

### Design System obligatoire
- **Palette éditoriale "Papier chaud + Cartes Bijoux"** :
  - Fond global (mode clair par défaut) : `#F5F3EE` (lin/papier chaud)
  - Cartes standard : `#FFFFFF` ou `#FBF9F5`, bordure fine `1px solid rgba(28, 28, 24, 0.08)`, rayon `22px`, ombre quasi nulle
  - Cartes sombres vedettes ("bijoux", max 1–2 par rangée pour le contraste) :
    - Vert forêt (Coach Nutrition / Readiness / Actions primaires) : `#1C3426` (texte `#F4F1EA`, accent sauge `#74A87F`)
    - Charbon obsidienne (Planning / Batterie Corporelle) : `#181A18` (texte `#F3F1EC`)
    - Bordeaux prune (HRV & Pouls / Courbe de charge intense) : dégradé `#491E2D` → `#291019` (texte `#FBF5F7`, courbe rose poudré `#E07C93`)
    - Olive sombre (Stress quotidien / Récupération) : `#252A22`
  - Accents sémantiques sobres : Vert sauge `#4E7E56`, Ambre `#D48436`, Corail/Rose `#C95B6E`, Gris pierre `#6D6A62`
- **Typographie (Google Fonts dans `index.html` + fallbacks système propres)** :
  - Titres éditoriaux & gros chiffres vedettes : `Instrument Serif` (ou fallback `Newsreader, Georgia, serif`)
  - Corps de texte, badges, menus & tableaux : `Inter` avec `font-variant-numeric: tabular-nums` sur tous les chiffres
- **Navigation supérieure épurée** : barre horizontale de pilules compactes en haut (comme un operating system éditorial) regroupant les vues : `Accueil`, `Entraînement`, `Nutrition`, `Corps & Récup`, `Labo Vidéo`, `Photos`, `Bilans`, `Science`. Garder l'accès direct à `Séance Live` et `Year in Dots` sans jamais dépasser la largeur d'un écran 13".

### Migration non destructive obligatoire
- Créer une fonction `migrateCoachDb(raw)` dans `server/migrate.mjs` (importée par `server.mjs`, exécutée au démarrage et sur `/api/data`) qui **préserve 100 % des champs V1 existants** et complète uniquement les nouvelles clés V2 manquantes avec des valeurs par défaut sûres :
  - `checkins`: journal quotidien biométrique (pouls repos, HRV optionnel, stress 1–5, énergie matin 1–5, charge/batterie perçue, humeur, notes)
  - `soreness`: statut articulaire par zone (`epaules`, `coudes`, `poignets`, `bas_dos`, `hanches`, `genoux`, `ischios`, `chevilles` -> `'ok' | 'tension' | 'douleur'`)
  - `bodyScans`: mesures de composition corporelle (`date`, `bodyFatPct`, `leanMassKg`, `source: 'saisi' | 'estime' | 'importe'`)
  - `recipes`: catalogue recettes/meal prep (`id`, `name`, `photoUrl`, `kcal`, `protein`, `carbs`, `fat`, `prepMinutes`, `tags`, `ingredients`)
  - `weeklyMenu`: planification des repas sur 7 jours
  - `milestones`: échéances à venir (`id`, `title`, `targetDate`, `startDate`, `category`, `progressPct`)
  - `coachNotes`: notes enregistrées depuis le Projet Claude Pro (dont `nutritionNote` et `weeklyNote` avec date de mise à jour)
- **Zéro donnée inventée cachée** : chaque métrique physiologique avancée (HRV, Batterie Corporelle, Stress, Masse grasse) affiche un mini-badge discret (`Saisi`, `Importé` ou `Estimé`) et montre un état vide clair incitant au check-in 15 secondes ou à l'import quand aucune donnée réelle n'existe encore.

## Module Apple Santé (V2.1 — Streaming `.zip`/`.xml` + Webhook Raccourcis iOS)

### Architecture & Sécurité
- Aucun fichier Apple Santé massif chargé en RAM :
  - `multer.diskStorage` vers `data/tmp-imports/` (limite 4 Go).
  - Décompression streaming via `yauzl` (`lazyEntries: true`) en ciblant la première entrée finissant par `export.xml` (insensible à la casse — fonctionne aussi bien avec `export.zip` qu'avec `exporter.zip` français).
  - Parsing XML streaming via `sax.createStream(true, { trim: true })` avec gestion d'erreur résiliente (`parser.error = null; parser.resume();` sur caractère non-XML tiers) et ignorance de l'en-tête `<!DOCTYPE HealthData [...]>` massif.
  - Exécution en tâche asynchrone identifiée par `jobId` (évite tout timeout HTTP) avec suppression automatique du fichier temporaire dans `data/tmp-imports/` après parsing.
- Dossier surveillé `data/apple-health-inbox/` (polling toutes les 10 s + vérification que la taille du fichier est stable sur 2 relevés consécutifs pour éviter de lire un fichier iCloud/OneDrive encore en cours de téléchargement) ; une fois traité, déplacer dans `data/apple-health-inbox/processed/` (avec horodatage) et conserver un journal des derniers imports dans `coach-db.json` (`appleHealthImports`).
- Endpoint webhook temps réel `POST /api/apple-health/ingest` (pour l'app iOS `Raccourcis`) protégé par un jeton secret aléatoire stocké dans `data/coach-settings.json` (`webhookToken`, en-tête `X-Coach-Token`).
- Sécurité réseau : `server.mjs` écoute sur `0.0.0.0:4174` uniquement si `allowLanWebhook` est activé ; toute requête venant d'une IP non-locale (`!== 127.0.0.1`, `::1`, `::ffff:127.0.0.1`) est bloquée en `403` sur TOUTES les routes **sauf** `POST /api/apple-health/ingest` (qui exige le `X-Coach-Token` valide, sinon `401`).

### Règles scientifiques de normalisation (non négociables)
- Date locale : extraire directement les 10 premiers caractères `YYYY-MM-DD` de `startDate` / `endDate` Apple (`YYYY-MM-DD HH:mm:ss ±HHMM`) pour éviter tout décalage UTC.
- **Pas (`HKQuantityTypeIdentifierStepCount`)** : ne JAMAIS additionner aveuglément plusieurs sources. Grouper par `(date, sourceName)` et exposer le choix de source prioritaire (en automatique : la source la plus complète de chaque jour).
- **Sommeil (`HKCategoryTypeIdentifierSleepAnalysis`)** :
  - Ignorer `HKCategoryValueSleepAnalysisInBed` et `HKCategoryValueSleepAnalysisAwake` pour le total dormi.
  - Compter uniquement `AsleepUnspecified`, `Asleep` (ancien), `AsleepCore`, `AsleepDeep`, `AsleepREM`.
  - **Fusionner les intervalles qui se chevauchent** (`mergeIntervals`) par date de réveil (`endDate` ; si `endDate` >= `18:00`, attribuer à la nuit suivante sauf s'il s'agit d'une sieste < 3 h dans la même journée).
  - Stocker aussi les sous-totaux optionnels (`deepH`, `remH`, `coreH`, `inBedH`).
- **HRV (`HKQuantityTypeIdentifierHeartRateVariabilitySDNN`)** : unité `ms`, marquer explicitement `hrvMetric: 'SDNN'`. Calculer la moyenne des mesures entre `00:00` et `11:00` si dispo (sinon moyenne de la journée). Ne jamais confondre avec rMSSD.
- **Pouls au repos (`HKQuantityTypeIdentifierRestingHeartRate`)** : unité `count/min`, prendre la dernière mesure du jour (ou moyenne).
- **Poids (`HKQuantityTypeIdentifierBodyMass`)** : convertir `lb` → `kg` (`* 0.45359237`).
- **Masse grasse (`HKQuantityTypeIdentifierBodyFatPercentage`)** : si `<= 1`, multiplier par `100` (`0.154` → `15.4`).
- **Masse maigre (`HKQuantityTypeIdentifierLeanBodyMass`)** : convertir `lb` → `kg` si besoin.
- **Énergie active (`HKQuantityTypeIdentifierActiveEnergyBurned`)** : convertir `kJ` → `kcal` (`/ 4.184`).

### Fusion non destructive dans `data/coach-db.json`
- Ne JAMAIS écraser une valeur saisie manuellement (`source === 'saisi'`) sauf option explicite `overwriteManual: true`.
- Toujours mettre à jour les valeurs précédemment importées (`source === 'import_apple_health' | 'raccourci_ios'`).
- Préserver `backup`/écriture atomique `.tmp` + `renameSync` sur `coach-db.json`.

## Refonte V3 — Système Unifié (Solo Leveling + Jarvis + Planner 2027)
- **Navigation épurée en 6 onglets max** (ne pas empiler 15 onglets) :
  1. `Statut` (fenêtre Sung Jin-Woo : Niveau global, XP, 7 attributs, Roue d'équilibre de vie, Briefing Jarvis du jour, Readiness, Slider énergie)
  2. `Quêtes` (Quêtes quotidiennes, Ajout rapide langage naturel, To-Do Matin/Après-midi/Soir synchronisée avec Apple Rappels macOS, Objectifs 2027 découpés en jalons, Vision Board, Calendrier hebdo/mensuel)
  3. `Corps` (Double silhouette SVG avant/arrière qui s'illumine en mode `Charge` ou `Rang`, fenêtres `7j / 30j / 365j`, Checkpoints de test & Rangs `E → S → National`, Potentiel naturel Casey Butt & FFMI, accès `Séance Live`, `Labo Vidéo`, `Photos 14j`, `Corps & Récup`)
  4. `Nutrition` (Hub Fueling V2 + nouveau sous-onglet `Végé & Micronutriments` : légumes/fruits, fibres, diversité plantes/semaine, ratio protéines végé/animales, tags recettes, compléments quotidiens)
  5. `Projets & Finances` (Acting Lab / 11 lois / auditions, Contenu vidéo, Études/Pro, Finances & no-spend days)
  6. `Système` (Year in Dots / nuage d'activité lumineux, Rapport 4 semaines, Export/Import JSON, Pont Apple Santé, Pont Apple Rappels, Science & fiches `knowledge/`)
- **Esthétique hybride maîtrisée** :
  - Garde le confort éditorial V2 (cartes propres, lisibilité `Inter` + `tabular-nums`, titres `Instrument Serif`).
  - Ajoute un **mode thème sélectionnable** dans le header : `Papier Chaud` (V2 actuel) | `Système (Solo Leveling)` (fond obsidienne `#0B0F17`, accents bleu néon `#38BDF8` / ambre or `#F59E0B`, bordures fines lumineuses discrètes) — le mode choisi s'applique immédiatement partout.
- **Sécurité & Migration non destructive** :
  - Étendre `migrateCoachDb(raw)` pour ajouter proprement sans rien effacer : `xp`, `level`, `hunterStats`, `checkpoints`, `frameMeasurements` (`heightCm`, `wristCm`, `ankleCm`), `quests`, `tasks` (`id`, `title`, `period: 'matin' | 'aprem' | 'soir'`, `dueDate`, `done`, `xpReward`, `pillar`, `externalId`, `externalSource`), `goals2027`, `vegeLogs` (`date`, `vegFruitPortions`, `fiberGrams`, `plants`: `string[]`, `supplementsTaken`: `string[]`), `supplementsCatalog`, `actingLab`, `contentPipeline`, `finances`, `visionBoard`, `monthlyResets`, `remindersSettings`.
  - Si `~/dev/planner-2027/data/db.json` existe, fournir un script/endpoint d'import optionnel en lecture seule (ne jamais le supprimer).
