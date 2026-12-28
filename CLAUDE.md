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
