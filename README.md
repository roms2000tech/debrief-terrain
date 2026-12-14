# Débrief Terrain (prototype v1)

Tu sors de chez le prospect, tu dictes 30 secondes, l'IA remplit la fiche, tu valides d'un tap, la relance est programmée.

## Ce que fait la v1
1. **Débrief vocal** : bouton micro (reconnaissance vocale du navigateur, gratuite, en français). Sinon, dictée du clavier ou saisie.
2. **Photo** : carte de visite ou devanture, réduite sur le téléphone avant envoi.
3. **Extraction IA** (Claude) : établissement, décideur, fonction, téléphone, email, adresse, besoin, objection, offre, intérêt, prochaine étape, date de relance, résumé, brouillon de message.
4. **Validation en un tap** : fiche pré-remplie, corrigeable, bouton Valider.
5. **Export** : Google Sheets (une ligne par fiche) et CSV.
6. **Relances** : liste du jour et à venir, pastille sur l'onglet, message prêt à copier, boutons SMS, appel, email, ajout à l'agenda (fichier .ics avec rappel, c'est l'agenda du téléphone qui notifie).

Les fiches restent sur le téléphone (stockage du navigateur). Rien n'est enregistré pendant le rendez-vous.

## Stack
| Brique | Choix | Pourquoi |
|---|---|---|
| Interface | HTML, CSS, JavaScript simple, sans framework | Rien à compiler, facile à lire et modifier |
| Appli installable | PWA (manifest + service worker) | « Ajouter à l'écran d'accueil » sur Android et iPhone |
| Serveur | Une seule fonction `api/extract.js` | Garde la clé API secrète, hors du téléphone |
| Hébergement | Vercel, offre gratuite | Déploiement depuis GitHub en un clic, HTTPS fourni (obligatoire pour le micro) |
| IA | Claude Haiku 5.5 (variable MODELE_IA pour changer), effort bas, sortie JSON structurée | Fiable sur le français et les photos ; moins de 0,1 centime par débrief |
| Export | Google Apps Script collé dans ton Sheet | Gratuit, sans connexion OAuth à coder |

## Lancer sur ton ordinateur
Prérequis : Node.js 20 ou plus.
```bash
npm install
npm run dev
```
Ouvre http://localhost:3000. Sans clé, l'appli tourne en **mode démo** (fiche d'exemple, badge « démo »). Pour activer l'IA : copie `.env.example` en `.env.local` et colle ta clé Anthropic (console.anthropic.com > API Keys). Ne mets jamais ce fichier sur GitHub (il est déjà dans `.gitignore`).

## Mettre en ligne (Vercel, gratuit)
1. Mets le dossier dans un dépôt GitHub privé.
2. Sur vercel.com, connecte-toi avec GitHub, « Add New Project », choisis le dépôt. Preset : Other. Rien à changer.
3. Dans Settings > Environment Variables, ajoute `ANTHROPIC_API_KEY` avec ta clé. Redéploie.
4. Ouvre l'adresse `https://ton-projet.vercel.app` sur ton téléphone, puis « Ajouter à l'écran d'accueil ».

Conseil : fixe une limite de dépense mensuelle (ex. 10 €) dans la console Anthropic.

## Dictée vocale
- Android (Chrome) : reconnaissance vocale du navigateur, gratuite, texte en direct.
- iPhone : l'appli enregistre la voix et l'envoie à `api/transcribe.js`, qui la fait transcrire.
  Service choisi selon la clé présente dans Vercel : `GROQ_API_KEY` (Whisper, ~0,07 centime/minute) ou `MISTRAL_API_KEY` (Voxtral, ~0,35 centime/minute).
  Sans clé, le bouton ouvre la zone de texte pour utiliser le micro du clavier.

## Brancher Google Sheets
1. Crée un Google Sheet vide.
2. Extensions > Apps Script. Remplace le code par celui de `apps-script/Code.gs`. Enregistre.
3. Déployer > Nouveau déploiement > type « Application Web ». Exécuter en tant que : moi. Accès : tout le monde. Déployer, autorise.
4. Copie l'adresse qui finit par `/exec`, colle-la dans l'appli : Réglages > Adresse du Google Sheet. Appuie sur « Tester et synchroniser ».

Les fiches vont dans l'onglet « Fiches » : une ligne par fiche, mise à jour à chaque modification. À l'ouverture, l'appli récupère l'historique du Sheet. « Vider l'historique » (écran Fiches) efface le téléphone et le Sheet.
Le script vérifie le code d'accès (`CODE` en haut de `Code.gs`). Après une mise à jour du script : Déployer > Gérer les déploiements > crayon > Version : nouvelle version, pour garder la même adresse.

## Code d'accès
L'appli demande un code (1893 par défaut). Le serveur refuse les appels sans le bon code. Pour le changer : variable `CODE_ACCES` dans Vercel, et `CODE` dans le script Google.

## Hors réseau
Sans réseau, le débrief (texte, photo, enregistrement) est gardé sur le téléphone. Au retour du réseau, il est transcrit et analysé automatiquement, et la fiche est marquée « À vérifier ».

## Fichiers
- `public/index.html` : les écrans
- `public/app.js` : toute la logique du téléphone (dictée, photo, fiches, relances, export)
- `public/style.css` : l'apparence
- `public/sw.js`, `public/manifest.webmanifest` : installation et hors ligne
- `api/extract.js` : appel à Claude, consignes de l'IA (variable `SYSTEM`) et liste des champs (`Fiche`)
- `server.js` : serveur local pour tester, pas utilisé en ligne
- `apps-script/Code.gs` : script à coller dans Google Sheets

## Limites connues de la v1
- Dictée : marche bien sur Chrome Android. Sur iPhone, utilise Safari ; si le bouton micro ne répond pas, la dictée du clavier fonctionne toujours.
- Pas de notification push : le rappel passe par l'agenda (.ics) et la pastille.
- Fiches stockées sur un seul téléphone : vider les données du navigateur les efface. Le Sheet sert de sauvegarde.
- Notion : pas encore (étape suivante si tes testeurs l'utilisent).

## Étapes suivantes
1. Mettre en ligne et tester toi-même une semaine (mesure le temps gagné).
2. Faire tester par 3 à 5 personnes, recueillir les fiches mal remplies pour ajuster les consignes de l'IA.
3. Export Notion, synchro entre appareils, notifications push.
