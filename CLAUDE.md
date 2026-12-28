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
- Créer une fonction `migrateCoachDb(raw)` dans `server.mjs` (exécutée au démarrage et sur `/api/data`) qui **préserve 100 % des champs V1 existants** et complète uniquement les nouvelles clés V2 manquantes avec des valeurs par défaut sûres :
  - `checkins`: journal quotidien biométrique (pouls repos, HRV optionnel, stress 1–5, énergie matin 1–5, charge/batterie perçue, humeur, notes)
  - `soreness`: statut articulaire par zone (`epaules`, `coudes`, `poignets`, `bas_dos`, `hanches`, `genoux`, `ischios`, `chevilles` -> `'ok' | 'tension' | 'douleur'`)
  - `bodyScans`: mesures de composition corporelle (`date`, `bodyFatPct`, `leanMassKg`, `source: 'saisi' | 'estime' | 'importe'`)
  - `recipes`: catalogue recettes/meal prep (`id`, `name`, `photoUrl`, `kcal`, `protein`, `carbs`, `fat`, `prepMinutes`, `tags`, `ingredients`)
  - `weeklyMenu`: planification des repas sur 7 jours
  - `milestones`: échéances à venir (`id`, `title`, `targetDate`, `startDate`, `category`, `progressPct`)
  - `coachNotes`: notes enregistrées depuis le Projet Claude Pro (dont `nutritionNote` et `weeklyNote` avec date de mise à jour)
- **Zéro donnée inventée cachée** : chaque métrique physiologique avancée (HRV, Batterie Corporelle, Stress, Masse grasse) affiche un mini-badge discret (`Saisi`, `Importé` ou `Estimé`) et montre un état vide clair incitant au check-in 15 secondes ou à l'import quand aucune donnée réelle n'existe encore.
