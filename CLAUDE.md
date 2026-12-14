# App Coach — ce que Claude doit savoir

> **Claude de Lucas** (nouveau PC, premier démarrage) : lis d'abord `docs/DEMARRAGE-CLAUDE.txt`.

App de coaching pour **Lucas Martins** (coach sportif) et ses clients ; Jorian (l'utilisateur) est le
premier client test. Il n'est pas développeur : répondre en français, simplement. Il veut une app
« pro », utile, qui ne bloque jamais l'utilisateur, et rien d'à moitié fini.

## Décisions prises avec lui

- **Pas de nutrition** pour l'instant (ni calories ni macros) : coaching sportif uniquement.
- **Formulaires entièrement modifiables** par le coach (demande explicite), envoyables à qui il veut.
- **Le tempo** (ex. 3010) ne doit jamais être oublié : affiché partout + bip en mode séance.
- **Direction artistique** validée sur maquettes : encre `#151515`, jaune `#F2B705` (son choix du 13/12/2026 ; orange `#E63C00` avant), fond crème,
  titres Barlow Condensed 800 en capitales, texte Inter ; blocs bleu (échauffement), jaune (corps
  de séance), violet (retour au calme), jaune (récup), vert (dégressive D), bleu (biset S).
  Il a dit : libre de s'écarter des maquettes tant que le style reste le même.
- **Dev en local sous Docker**, même installation que sur son futur VPS (pas encore déployé).
- Les fiches PDF de Lucas font foi pour le vocabulaire et les règles (RPE, 1RM, légende).

## Règles métier à ne pas casser

- 1RM estimé = poids / (1,0278 − 0,0278 × répétitions), **arrondi au kilo** (comme ses fiches), 12 reps max.
- **Pas de codes façon PDF dans l'app** (demande de Jorian le 14/11 : « tout dans le formulaire directement, lisible,
  pas surchargé »). Chaque exercice est une **fiche** avec des champs nommés (Séries, Répétitions, Charge, Tempo, Récup ;
  RPE / % du max / Charge d'échauffement ajoutés d'un clic) ; une phrase d'aide s'affiche sous le champ en cours.
  Le **tempo reste toujours visible** dans le corps de séance. Les cases restent du texte libre (« 8 à 12 », « max »),
  mais les **durées s'écrivent en mots** : `prettyDuration` (« 1-3' » → « 1 à 3 min », « 2'' » → « 2 s »), appliqué en
  quittant le champ et à l'affichage chez le client ; les anciennes données à codes restent lisibles (pas de migration).
- Série dégressive = **une par série**, rattachée à sa ligne. Biset = exercices groupés, séries et récup communes
  (écrits en toutes lettres, plus de lettres « D » / « S »).
- **Les séances d'une semaine se font dans l'ordre** (correction de Jorian le 14/11 : « il y a un ordre »). Pas de jour
  imposé, mais l'app met en avant la première séance pas faite et signale « Après la séance N » ; on peut quand
  même en commencer une autre (« Commencer quand même »), rien n'est bloqué. Une semaine n'est visible du client qu'une fois **envoyée**.
- Vidéos : un lien YouTube se lit **dans l'app** (`web/src/shared/Video.tsx`, youtube-nocookie, CSP `frame-src`) ;
  les autres liens (GOWOD…) s'ouvrent à part.
- Une séance terminée garde la prescription du jour (snapshot).
- (Remplacé depuis : on copie semaines, séances, blocs et exercices, voir « Branche perfection ».) À l'origine,
  un seul geste, **« Importer une séance »** dans la séance ouverte (depuis ce programme, un autre ou un modèle ; refusé
  si le client l'a commencée). Côté serveur, c'est un simple enregistrement de la séance (routes `fill` / `copy-to` supprimées).
- **Modèles et formulaires se dupliquent / suppriment depuis leur liste**, pas depuis l'élément ouvert.
- **Pas de menus « ⋯ »** (il ne les aime pas, 14/11) : des boutons directs partout (supprimer la semaine / la séance /
  l'exercice, dupliquer, monter / descendre). « + Semaine » est un bouton fixe à droite de la liste des semaines.
  On peut supprimer **n'importe quelle semaine** (les suivantes remontent d'un cran) tant qu'aucune séance de
  celle-ci ou d'une suivante n'a été faite.
- **Champs d'un exercice au choix du coach** (`item.fields`, null = ceux du bloc) : on en ajoute (« + Champ ») et on
  en retire (×). Pas que la musculation : force (%RM, RPE), et cardio / perte de poids avec **Durée, Distance,
  Intensité** (allure, vitesse, FC, zone). Un exercice de catégorie « Cardio » démarre avec ces champs.
- Choisir un exercice : on tape son nom (suggestions) ou bouton **« Ma liste »** à droite du nom (biset compris).
  Pas de bouton « Depuis ma liste » ni « Ajouter un biset » sous les blocs (seulement « Ajouter un exercice » ; le biset
  se fait avec « Enchaîner un exercice »). **« + Vidéo »** à droite du nom pour un exercice sans vidéo (le crée dans la
  liste ou complète celui qui existe). « + Champ » juste après les champs ; consigne / dégressive / biset en bas.
- **Côté client (revue du 14/11, « simple, efficace, pas d'action inutile »)**, aujourd'hui 4 onglets (voir « App client v2 ») : 3 onglets (Accueil, Progrès, Infos ;
  « Programme » supprimé car en double avec l'accueil, `/programme` renvoie à l'accueil) ; les séances encore vides
  ne sont pas montrées au client ; une séance faite affiche **ce qui a été fait** + les messages, avec un seul bouton
  **« Corriger mes séries »** (tableau charge × répétitions, plus le mode séance pas à pas) ; Infos = RPE + 4 mots
  (tempo, biset, dégressive, % du max), sans codes ni calculette ; Progrès client = 2 compteurs (le coach garde les 4).
- Mode séance (ses retours du 14/11) : la croix ramène à l'**accueil** ; pas de menu burger (on saute à un exercice en
  touchant la barre d'avancement ; « Abandonner » est sur l'aperçu d'une séance commencée) ; pas d'encart « Ensuite »
  (le bouton du bas suffit) ; « La dernière fois » s'affiche **série par série** (charge × répétitions) : dans la série
  en cours en séance, en étiquettes S1, S2… sur l'aperçu. La page Infos d'origine a été remise (il l'aimait).
- Éditeur de programme : **deux zones séparées** (son retour : « ne fusionne pas semaines et séances ») : un bandeau
  foncé **Semaine** (‹ Semaine N / total ›, dates et état, Envoyer / Retirer, corbeille, numéros 1…N + « + » fixe à
  droite) puis une carte blanche **Séances de la semaine N** (onglets, « + », nom, Importer, corbeille).
- Plus de « Passer cet exercice » en séance (on fait « Exercice suivant »). Les tests de 1RM (« Charges de référence »)
  sont dans l'onglet **Progrès** du client, pas dans Suivi.
- Téléphone, côté coach : les 5 rubriques sont dans une barre en bas ; boutons à icône sur la fiche client ; dans
  l'éditeur, seule la corbeille reste à côté du nom d'un exercice (monter / descendre / dupliquer : sur ordinateur).
- Déconnexion → toujours `/connexion` (`logout({ stay: true })` pour le lien d'invitation ouvert déjà connecté).
- Coach : plus de compteurs en haut du tableau de bord (ils répétaient « À traiter » et les filtres), plus de filtre par
  objectif ; une séance ouverte sans aucune série n'est pas listée (`worthShowing`).
- Vidéos : la démo et les comptes de test ont 4 vidéos YouTube (vérifiées intégrables par oEmbed) ; le lecteur
  intégré a été vérifié dans un vrai Chrome (le navigateur de l'app Claude bloque YouTube, ce n'est pas un bug).
- Page Formulaires : deux onglets « Questions » / « Envoi et réponses ». **Le client reçoit un formulaire en haut de son
  accueil** à la prochaine ouverture de l'app ; ni e-mail ni notification (c'est écrit sur la page d'envoi).
- Le nom écrit par le coach fait foi : `resolveExercises` rattache ou crée l'exercice dans la bibliothèque.

## Retours de Lucas (15/11/2026, en ligne)

Son message (WhatsApp, via Jorian) et ce qui a été fait :
- **Séances en blocs** (`content.blocks`, plus `{ warmup, main, cooldown }`) : autant de blocs que voulu (échauffement,
  plusieurs corps de séance, retour au calme), chacun avec un **format** : Classique, Circuit (tours + récup entre les
  tours), AMRAP (durée), EMOM (durée + « toutes les »), Fractionné (tours, effort, récup). Un bloc peut avoir un nom
  (« Finisher »). En séance, un bloc circuit est **une seule étape** avec son chrono (AMRAP à rebours, EMOM qui bipe et
  coche le tour à chaque minute, fractionné effort / récup) ; chaque tour fait = une série notée pour chaque exercice.
- **Séries détaillées une par une** (`line.rows`, bouton « Série par série ») : chaque série a ses valeurs (répétitions,
  charge, RPE, RIR, tempo, récup…) et un rôle : **Montée, Top set, Back off, Dégressive** (icône + couleur, `SetTag.tsx`).
  **La série dégressive « en bas » est supprimée** (sa demande) : c'est une série détaillée « Dégressive » (récup vide =
  enchaînée). Les anciennes séances sont converties toutes seules au démarrage (`services/upgrade.ts`, idempotent, mêmes
  identifiants ; le journal suit : la dégressive notée dans la même série devient la série d'après).
- **RIR** ajouté aux champs ; « % du max » devient **« %1RM »** partout.
- **Importer un bloc** : la fenêtre « Importer » propose « Toute la séance » ou un seul bloc (ajouté sans rien remplacer,
  nouveaux identifiants via `cloneBlock`).
- **kg / lb** : le client choisit son unité dans son profil (« Mes charges », `users.settings.unit`) ; tout est enregistré
  en kg, affiché et saisi dans son unité. Dans l'éditeur, un nombre seul tapé dans « Charge » reçoit l'unité du client
  (« 90 » → « 90 kg » ou « 90 lb ») ; « 200 lbs » écrit par le coach est compris.
- **Photos d'exercices** : dans la fiche de la bibliothèque et depuis l'éditeur (bouton « Vidéo, photo » à droite du nom) ;
  réduites sur le téléphone (1200 px, JPEG) et gardées **en base** (`exercise_images`, donc dans les sauvegardes) ;
  servies à `/api/exercise-images/:id?v=…` au coach et à ses clients seulement. Progrès (1RM, records) et la calculette 1RM suivent aussi l'unité du client ; le poids de corps reste en kg, et le coach voit les 1RM de test en kg. Le client a un bouton « Photo » à côté
  de « Vidéo ». Vignettes dans la bibliothèque (photo, sinon image YouTube). Pas d'envoi de fichiers vidéo (liens seulement).
- **Banque d'images** (sa demande : « un git avec une grosse banque d'images muscu ») : **free-exercise-db**
  (github.com/yuhonas/free-exercise-db, domaine public / Unlicense), 873 exercices × 2 images (départ, arrivée),
  converties en WebP 480 px dans `web/public/banque/<id>/0.webp|1.webp` (22,5 Mo) + `banque/index.json` (muscles et
  matériel traduits). `exercises.bank_id` : null = jamais choisi, '' = retiré par le coach. 81 des 85 exercices de départ
  y sont associés (`BANK_DEFAULTS` dans `shared/bank.ts`, + quelques noms courants) : nouveaux coachs, exercices créés en
  écrivant une séance, et coachs déjà inscrits (au démarrage, une seule fois). Le coach choisit une autre image depuis la
  fiche (« Banque d'images », recherche en français grâce à un petit glossaire) ou envoie « Ma photo » (prioritaire).
  Les deux images s'enchaînent pour montrer le mouvement. Pour refaire la banque : cloner le dépôt, puis
  `python scripts/banque/build_bank.py <dépôt cloné> scripts/banque/mapping.json web/public/banque` (Pillow).
- Pas fait : la refonte visuelle (« l'interface m'a l'air un peu deg, chaque chose en son temps »).
- Captures de validation : `apercus/retours-lucas/`. **Validé et mis en ligne le 15/11/2026** (branche fusionnée dans `main`) : 96 séances et 1 journal convertis, images de la banque sur 81 exercices ; sauvegarde d'avant dans `/opt/app-coach/sauvegardes/avant-retours-lucas-2026-11-15.dump`.

## Logo (16/11/2026)

Son logo (nouvelle version du 16/11) : « NIIKAO » en lettres carrées + haltère cuivre (#BA683C) au-dessus des deux « i ». Découpé en deux fichiers transparents
`web/public/brand/niikao-logo.png` (lettres noires, fonds clairs) et `niikao-logo-blanc.png` (lettres blanches, fonds
sombres), affichés par `BrandLogo` (`web/src/shared/Brand.tsx`) à la place de l'ancien carré orange + titre : page
d'accueil, connexion / inscription, menu du coach. L'haltère est redessinée seule (cuivre sur encre) pour l'icône de
l'app et de l'onglet (`web/public/icons/`, `favicon.svg`) : **temporaire**, en attendant une vraie icône.

## Page d'accueil et couleur (16/11/2026)

- **Couleur principale : jaune `#F2B705`** (13/12/2026 ; `--color-brand`, même valeur que `DEFAULT_COLOR` dans `shared/brand.ts`), texte NOIR dessus (`--color-on-brand`) ; jamais de texte jaune sur fond clair (→ `text-brand-dark`, ou surligné). Graphiques : `--color-chart` (encre), dernière valeur en couleur.
- La page d'accueil (`/`) reste visible **connecté** (bouton « Mon espace » → `/espace`, qui mène à son espace).
  **L'accueil du client est à `/accueil`** (plus à `/`). L'app installée (standalone) va directement à son espace.
- Accueil refait (ses retours) : titre « Ton prochain programme mérite mieux qu'un PDF » sur tout le premier écran,
  carrousel qui défile (« Pensé pour le coaching »), sections aérées qui apparaissent au défilement, phrases simples,
  plus de points à la fin des titres. Captures de `web/public/landing` refaites sur la démo fictive (`landing-shots`).
- Connexion / inscription : l'icône haltère seule (pas le logo texte), plus de message « Tu es client ? » à l'inscription.

## Page programme v4 (16/11/2026, maquette validée par Jorian)

Refaite de zéro (« simple, efficace, des icônes plutôt que du texte ») : `apercus/maquette-editeur/v4` = la maquette,
`apercus/editeur-v4` = le rendu. Menu du coach réduit à ses icônes sur cette page. **À gauche** : le programme
(semaines en grille de carrés colorés : faite / envoyée / à envoyer / vide, « + » ; la semaine choisie avec ses séances
par nom, copier vers la semaine suivante, supprimer, « Envoyer à … » / « Envoyée » + retirer). **Au centre** : la séance
(nom, importer, dupliquer, supprimer), les blocs en sections (titre → réglages : nom, format, paramètres, déplacer,
supprimer). **Chaque exercice = une ligne** (poignée pour glisser, vignette → vidéo / image, nom, résumé) ; un clic le
déplie : consigne, biset, dupliquer, supprimer, et **toutes les séries écrites une par une** (tableau, « + Série »,
« + » colonne ; le numéro de série donne son rôle). Les anciennes séances sont dépliées en séries à l'affichage
(`withRows`). « Ajouter un exercice » (en bas de chaque bloc) ouvre une fenêtre : ta liste puis la banque d'images
(free-exercise-db, gardée : la banque Gym visual proposée n'est pas libre de droits), plusieurs à la fois, « Créer ».
Importer : **toute la séance** (remplace) ou **un morceau** (exercices ou blocs cochés, ajoutés). Formats : + **For time**
(tours, temps limite ; le client a un chrono qui s'arrête au dernier tour, temps gardé dans `log.data.times`) ;
**fractionné** : effort / récup sur chaque exercice + **récup entre les tours** (`restRounds`).

## Architecture

- Un seul paquet npm. `shared/` (zod, règles pures, DTO `api.ts`), `server/` (Fastify 5, Drizzle + pg,
  PostgreSQL 17), `web/` (React 19, react-router, TanStack Query, Tailwind 4, Vite).
- **Node exécute le TypeScript du serveur directement** (pas de build) : imports avec extension `.ts`,
  pas d'`enum` ni de propriétés de constructeur (`erasableSyntaxOnly`).
- Séances et formulaires = documents JSONB validés par zod ; `log_sets` = séries à plat pour les stats.
- Auth : sessions en base (cookie httpOnly), Argon2id intégré à Node, liens d'accès à usage unique
  (invitation / nouveau mot de passe), vérification d'origine contre le CSRF. Pas d'e-mails (pas de SMTP).
- Hors-ligne : `web/src/lib/logStore.ts` (journal d'abord dans localStorage, envoi idempotent
  `PUT /api/me/workouts/:id/log`, la version la plus récente gagne) + `web/sw.template.js`
  (complété par `scripts/build-sw.ts` au build). Tout le nécessaire est dans `GET /api/me/home`.
- Dans une transaction Drizzle, **ne jamais** faire `Promise.all` de requêtes (une seule connexion).
- Sous-requêtes SQL corrélées : écrire les colonnes préfixées à la main (Drizzle ne préfixe pas sans jointure).

## Commandes

- Lancer : `docker compose up -d --build` → http://localhost:8080 (base sur le port 5439 de ce PC).
- Repartir de zéro (démo recréée) : `docker compose down -v` puis `up -d --build`.
- Tests : `npm test` (75 tests, base `coach_test` créée toute seule) ; types : `npm run typecheck`.
- Audits à l'écran (app lancée) : `scripts/audit/` — `ecrans.mjs`, `parcours.mjs`, `vitrine.mjs`, `premier-jour.mjs`, `hors-ligne.mjs`,
  `vitesse.mjs`, `clavier.mjs`, `noms-longs.mjs` <dossier>
  (le navigateur intégré de Claude **ne sait pas** enregistrer un service worker : ne pas s'y fier pour ça).
- Nouvelle migration après modification de `server/src/db/schema.ts` : `npm run db:generate`.
- Identifiants de démo : dans `.env` (ne pas les écrire dans la conversation).

## Vérifié / pas vérifié (au 14/11/2026)

- Vérifié : 31 tests automatiques (parcours complet coach ↔ client contre une vraie base), parcours à
  l'écran des deux côtés, hors-ligne dans Chrome sans fenêtre (10 points).
- Pas vérifié : un vrai téléphone, l'installation sur l'écran d'accueil, les bips et vibrations (pas
  d'oreilles), la mise en ligne HTTPS (`deploy/` : syntaxe validée seulement), Safari / iPhone.

## Le VPS (vu en lecture seule le 14/11/2026)

`93.127.202.189` (`srv561762`, Ubuntu 24.04, 2 cœurs, 7,9 Go de RAM dont ~2,7 Go libres, 77 Go de disque libre).
SSH root par clé depuis ce PC. **Serveur partagé avec ses sites en production** (ritem.pro, draftpad, clipmap,
sumfy, rankeed, trenchmonsters…, un serveur Minecraft) : ne jamais les casser, ne pas installer ufw.
Apache tient 80/443 avec certbot ; ports pris : 3000-3002, 3005, 3080, 3306, 5000-5001, **5432**, 8001-8002, 8090.
Docker 29 + Compose 2.40 installés. D'où `deploy/` : app sur `127.0.0.1:3010`, base sans port publié,
vhost Apache `deploy/apache-coach.conf` + certbot. Tout `apt install` sur ce serveur peut redémarrer Apache.

**Déployé le 14/11/2026** dans `/opt/app-coach` (containers `app-coach-app/db/backup`, app sur 127.0.0.1:3010,
sauvegardes dans `/opt/app-coach/sauvegardes`).
Réglages en ligne : `/opt/app-coach/.env`, copie locale `.env.vps` (contient le SETUP_CODE du compte coach).
**Adresse : https://niikao.fr depuis le 14/11/2026** (DNS A `@` et `www` chez LWS → 93.127.202.189, pas d'AAAA).
Apache : `niikao.conf` (modèle `deploy/apache-niikao.conf`) + `niikao-le-ssl.conf` créé par certbot ;
`www.niikao.fr` renvoie vers `niikao.fr` (une seule adresse = une seule connexion / app installée ; la règle www du
443 avait été désactivée par certbot, réactivée à la main, copie avant modif dans `/root/niikao-le-ssl.conf.bak`).
**coach.ritem.pro** (première adresse, 14/11) renvoie maintenant tout vers niikao.fr en gardant le chemin
(`coach-le-ssl.conf` = `Redirect permanent`, ancienne version dans `/root/coach-le-ssl.conf.bak`).
L'app n'a pas de réglage d'adresse : elle prend celle du site (liens, balises, contrôle d'origine).
**Base en ligne remise à zéro le 14/11/2026 au soir** (sa demande : « on va boot de zéro avec un vrai coach qui va me
coacher ») : plus aucun compte ni donnée ; sauvegarde d'avant dans `/opt/app-coach/sauvegardes/avant-remise-a-zero-2026-11-14.dump`
(pg_restore). Le vrai coach crée son espace sur https://niikao.fr/inscription (inscriptions ouvertes), puis invite
Jorian comme client. La commande `cli.ts comptes-test` existe toujours mais ne doit plus être lancée en ligne sans sa demande.
**Comptes de test permanents en ligne (16/11/2026, sa demande, à garder)** : `coach.test@niikao.fr` (coach « Coach Test »,
avec ses clients d'exemple) et `client.test@niikao.fr` (« Client Test », programme en cours). Mots de passe choisis par
Jorian via des liens à usage unique (`comptes-test.txt` en local, jamais dans git) ; nouveau lien :
`docker compose exec -T app node server/src/cli.ts lien-mot-de-passe <e-mail>` dans /opt/app-coach.
Mettre à jour : `docker compose build` en local, `docker save app-coach-app:latest | gzip -1 | ssh root@93.127.202.189 'gunzip | docker load'`,
recopier le code (sans node_modules ni .env), puis sur le VPS
`docker compose -f docker-compose.yml -f deploy/docker-compose.prod.yml up -d --no-build`.

## Git et test de style (14/11/2026)

Le dossier est un dépôt git depuis le 14/11 : `main` = le site classique (celui en ligne, sur http://localhost:8080).
Deux essais de style d'après son logo (titres Russo One, texte Montserrat, logo `web/public/brand/niikao-logo.png`
aux lettres noires, couleur « texte sur couleur principale » `--color-on-brand`) :
- **`test-style-niikao`** : mode clair + bleu de l'haltère (#3f5fa3) → **http://localhost:8081** (projet docker `niikao-style`, base port 5440) ;
- **`test-style-bordeaux`** : mode clair + rouge bordeaux (#7b1e2e) → **http://localhost:8082** (projet `niikao-bordeaux`, base port 5441).
(Un premier essai en mode sombre est dans l'historique de `test-style-niikao`.) Relancer un essai :
`git checkout <branche>` puis `APP_PORT=8081 DB_PORT=5440 docker compose -p niikao-style up -d --build` (ou 8082 / 5441 /
niikao-bordeaux), puis `git checkout main`. Logo : `make_logo` (découpe de son image, couleurs des lettres et de l'haltère).
**Décision du 15/11 : il n'aime aucun des deux, on garde le style d'origine** (encre + orange à l'époque, jaune depuis le 13/12, Barlow Condensed, Inter).
Les serveurs d'essai sont arrêtés ; les branches restent seulement pour l'historique.

## Idées pour la suite (pas faites, à proposer)

Notifications push, photos avant / après, export PDF d'un programme, messagerie hors séance,
paiement des abonnements, envoi d'e-mails (SMTP), publication sur les stores (Capacitor).
Deux questions restent à poser à Lucas : la dégressive est-elle bien après **chaque** série, et dans le
tempo 3010 le premier chiffre est-il bien la descente ? (L'app reprend sa légende mot pour mot.)

## Plateforme multi-coachs (14/11/2026)

- Il veut une **plateforme pour plein de coachs** : page d'accueil publique (`web/src/public/Landing.tsx`) à `/`
  pour les visiteurs ; un client connecté voit son accueil, un coach va sur `/coach`. Une seule connexion, rôle détecté.
  Depuis l'app installée, un visiteur va directement à `/connexion`.
- **Inscription des coachs** : `POST /api/auth/signup`, réglage `COACH_SIGNUP=open|closed` (défaut `closed`) ;
  `open` en local **et en ligne depuis le 14/11/2026 (son choix)**. Pas encore de vérification d'e-mail ni d'anti-robot. Un client ne s'inscrit jamais seul (lien de son coach) : c'est dit sur l'accueil et l'inscription.
- **Paiement : plus tard, payé par les coachs.** Rien n'existe encore (ni colonne ni Stripe). Le point d'entrée sera
  `createCoach` / `users.settings` (statut d'abonnement) + une garde sur les routes `/api/coach`.
- Pages légales `/conditions` (brouillon « à faire relire ») et `/mentions-legales` (champs « À COMPLÉTER » : éditeur,
  SIRET, adresse, contact, hébergeur — ne jamais les inventer).
- Captures de la page d'accueil : `web/public/landing/*.webp` + `og.png`, faites sur une démo **fictive**
  (`DEMO_FICTIONAL=true` : coach Alex Morel, cliente Léa Martin, programme inventé). Jamais de vrais noms en public.
  Pour les refaire : `scripts/captures-site.mjs` (mode d'emploi en tête du fichier), sur une copie jetable à part
  (`-p niikao-site`, port 8084) : on ne touche ni à sa copie ni à celle de la branche.
- Le nom de la plateforme est **Niikao** (Agone le 14/11/2026, renommée Niikao le 14/11/2026, domaine prévu niikao.fr) : un seul réglage `APP_NAME` (le serveur l'insère aussi dans les balises de la page).

## App client v2 (27/11/2026, retours de Niboak — maquette `apercus/maquette-client/v1/`)

- **4 onglets** : Accueil, Programme, Progrès, Apprendre (l'ancienne page Infos est devenue les leçons ; `/infos` redirige).
- **Planning** (`shared/schedule.ts`, colonne `programs.schedule`) : jours fixes ou « à la suite » (N séances, M jours de
  repos), séances déplacées (`moves`). Sans planning : jours par défaut selon le nombre de séances (3 → lun, mer, ven).
  Le client choisit sa date de début et son mode sur `/planning` ; « Décaler » une séance depuis l'accueil
  (`PUT /me/workouts/:id/date`, avec décalage des suivantes). Durée estimée d'une séance : `estimateSeconds`.
- **Accueil** : semaine en calendrier, carte de la prochaine séance (durée, bouton décaler), miniatures des exercices,
  « cette semaine » (séances, tonnes, semaines d'affilée), records (réel = 1 rép. la plus lourde, sinon 1RM estimé),
  bandeau d'installation (« Plus tard » le cache, l'option reste dans le profil).
- **Fiche exercice** (`client/ExerciseSheet.tsx`) : volet du bas ouvert par toute miniature (photos, vidéo, muscle et
  matériel de la banque, consignes du coach une par ligne, consigne de la séance).
- **Séance** : onglets par type de bloc + exercices du bloc en miniatures ; la fin ouvre l'écran « Bravo » (stats,
  records, ressenti, message au coach) puis revient à l'accueil.
- **Progrès** : Records, Historique (séances faites, flèches de progrès par exercice), Défis, Photos (bibliothèque datée,
  photos réduites à 1600 px, vidéos ≤ 60 Mo en base `client_media`, servies par morceaux ; partage au coach visible
  dans sa fiche client → Progrès), Courbes (l'ancienne vue).
- **Coach → Apprendre** (`coach/Learn.tsx`) : leçons (6 de départ créées une seule fois, `settings.lessonsSeeded`),
  modifiables, ordonnables, avec une question facultative ; défis (dates, nb de participants).
- **Biset** : chaque exercice a ses colonnes (`line.fields`) et ses séries ; côté client une série ne concerne que les
  exercices qui en ont encore.
- Non fait, **à décider avec Lucas** : la banque de programmes vendus par abonnement (paiement Stripe à brancher).

**Règle (sa demande, 28/11/2026)** : pas de texte en trop, surtout dans les sélecteurs (semaine, séance) : des numéros, des icônes (coche, point « en cours »), pas de phrases ni de dates répétées.

## Branche perfection (12-13/12/2026)

**Fusionnée dans `main`, envoyée sur GitHub et mise en ligne le 13/12/2026** (son accord), commit `a1c1d5d`, migrations 0004
et 0005 (seulement des tables en plus). Sans `SITE_DOMAIN` en ligne : pages à `niikao.fr/c/prenom-nom`.
Retour en arrière (testé sur une copie, la base n'a pas à être restaurée) : sur le VPS, dans `/opt/app-coach`,
`docker tag app-coach-app:avant-perfection app-coach-app:latest` puis la commande `up -d --no-build` habituelle.
Sauvegardes d'avant : `sauvegardes/avant-perfection-2026-12-13.dump` et `code-avant-perfection-2026-12-13.tgz`.

Critères et méthode : `docs/criteres-perfection.md`. Copie locale séparée :
`SITE_DOMAIN=localhost APP_PORT=8083 DB_PORT=5442 docker compose -p niikao-perfection up -d --build` → http://localhost:8083.
- **Ma marque** (`coach/BrandPage.tsx`, `shared/brand.ts`, table `coach_brands`) : logo, nom, couleur, style des titres
  (Sport, Moderne, Élégant), fond. Appliquée à toute l'app des clients par `BrandProvider` (`shared/Brand.tsx`) : elle
  voyage dans `/api/auth/state` (donc hors réseau), l'invitation (`/auth/access`), la page de connexion (dernier client
  connecté) et le manifeste (nom et icône de l'app installée). L'espace coach et le site public restent Niikao.
  Les teintes sont calculées pour rester lisibles : ne jamais écrire `text-white` sur `bg-brand` (→ `text-on-brand`),
  ni `bg-brand` sur du noir (→ `bg-brand-light`). Le logo est redessiné en PNG dans le navigateur (`lib/logo.ts`).
- **Duplications** : « Donner » un programme ou un modèle à plusieurs clients (`GiveModal`, `/programs/:id/give`), nouveau
  client avec un programme prêt, copier une séance vers des semaines (`/workouts/:id/copy`, n'écrase jamais), dupliquer un
  exercice, un bloc, une leçon, un défi (relancé le mois suivant).
- **Client** : une séance ne s'affiche que dans Programme (`/programme?seance=<id>` ; les anciens liens redirigent), avec le
  gros bouton collé en bas ; Progrès = Records (la courbe au toucher), Séances, Corps (poids + photos), Défis ;
  « Choisis tes jours » tant que le planning n'est pas réglé ; biset compact, « Valider » toujours à l'écran.
- Historique : plus lourd = progrès, même avec moins de répétitions (`compareTops`).
- Pas de bilan de la semaine pendant les 5 premiers jours d'un client qui n'a rien fait.
- **Accueil du client** : la séance vient toujours en premier ; bilans, réponses du coach et « Choisis tes jours » passent
  après (sinon « Lancer » sort d'un petit écran). Compteurs : `plural()` de `lib/format.ts` (jamais « 1 séries »).
- **Couleurs** : un seul rôle par couleur, voir `docs/couleurs.md` avant d'en ajouter une (l'audit refuse une couleur hors palette).
- **Rien n'est imposé (sa demande du 13/12)** : chaque message de l'accueil a une croix (`Notice` dans `client/Home.tsx`,
  `POST /me/notices/close`, gardé dans `users.settings.closed`) et reste trouvable ailleurs (bilans → profil, réponse → sous
  la séance). Les bilans hebdomadaires sautés ne s'empilent pas. Tout nouveau message doit suivre cette règle.
  Côté coach, pareil pour « À traiter » (`POST /coach/inbox/seen`, « Tout est vu », « Annuler »).
- **Suppressions dans une séance** (exercice, série, colonne, bloc) : pas de question, un « Annuler » dans le message du bas.
- **Noms longs** : jamais de `truncate` sur un nom écrit par le coach (il passe à la ligne) ; côté coach, `GrowField` (ui.tsx)
  est le champ qui grandit avec le texte. Un extrait voulu porte `data-extrait`.
- **Audit** : `sh scripts/audit/tout.sh <dossier>` démarre sa propre copie jetable (projet `niikao-audit`, 8085) et l'efface.
  Ne pas lancer `parcours.mjs` sur 8083 : il laisse des séances et des comptes dans la démo que Jorian essaie.
- **La page publique du coach (« Ma page », sa demande du 13/12)** : un portfolio à son nom, dans son style.
  `shared/site.ts` = le contenu (zod), les modèles déjà écrits (`starterSite`), l'adresse (`slugify`, `slugOfHost`) et les
  couleurs (`siteVars`) ; `web/src/shared/Site.tsx` = la page, **le même composant** pour le visiteur et l'aperçu (tailles
  en `@container`, donc jamais de `sm:` / `lg:` dedans) ; `coach/SiteEditor.tsx` + `SiteForms.tsx` = l'éditeur ;
  `services/site.ts` joint le contenu et les aperçus de lien au HTML (balises `<!--page-->` de `web/index.html`).
  Adresse : `SITE_DOMAIN` rempli → `prenom-nom.<domaine>` (n'y répondent que la page et ses images), vide → `/c/prenom-nom`.
  En local : `SITE_DOMAIN=localhost` → http://lucas-martins.localhost:8083. **En ligne il manque** le DNS `*`, le
  certificat `*.niikao.fr` et le site Apache (`deploy/apache-niikao-coachs.conf`) : à faire seulement avec son accord.
  Ne jamais inventer d'avis, de prix ou de résultat dans un modèle. Page signalée : `cli.ts retirer-page <prenom-nom>`.

## Branche `ameliorations` (13-14/12/2026)

**Mise en ligne le 14/12/2026** (son accord), commit `2525e50`, sans migration. Pas fusionnée dans `main` ni envoyée sur GitHub
(pas demandé). Retour en arrière (base inchangée) : sur le VPS, dans `/opt/app-coach`,
`docker tag app-coach-app:avant-ameliorations app-coach-app:latest` puis la commande `up -d --no-build` habituelle.
Sauvegardes d'avant : `sauvegardes/avant-ameliorations-2026-12-14.dump` et `code-avant-ameliorations-2026-12-14.tgz`.
Les téléphones gardent hors réseau les données de la version d'avant : tout champ ajouté à `/api/me/home` peut manquer
(testé par `hors-ligne.mjs`).

Sa consigne : « ajoute pas si inutile, améliore selon des critères définis au préalable » et « pas trop le bordel, on doit
comprendre simplement, bien agencé ». **Avant d'ajouter quoi que ce soit : les 5 questions de `docs/criteres-perfection.md`.**
- **Clarté** : dans une liste, on touche la ligne pour l'ouvrir ; deux icônes au plus à côté (dupliquer reste à 1 clic) ; les
  actions rares (archiver, supprimer, mot de passe) sont dans la fenêtre (`RareActions` dans ui.tsx) ou la page ouverte. Exception, sa règle du 14/11 :
  modèles et formulaires se dupliquent et se suppriment depuis leur liste.
  Fiche client : Suivi (avec les séances), Progrès, Formulaires. Accueil du client : seulement les records nouveaux.
  Un onglet vide ne s'affiche pas (Défis). Une seule action principale (bouton plein de la marque) à l'écran.
- **Remplacer un exercice en séance** (`client/SwapExercise.tsx`) : `LineLog.swaps` (`shared/log.ts`), suggestions par muscle
  (`shared/substitutes.ts`) ; les séries déjà faites gardent l'ancien exercice, les records vont au bon. Le coach voit « Prévu : X ».
- **Écrire avec la dernière performance** : sous chaque exercice du coach, ce que le client a fait la dernière fois ; ±2,5 kg
  sur toutes les charges ; copier une semaine ou une séance en progressant (`shared/progress.ts`).
- **Bilans** : à côté de chaque réponse chiffrée, son évolution (`answerHistory`, `Sparkline`).
- **Textes** : dix tailles (`text-xs` à `text-6xl`, `web/src/styles.css`), jamais `text-[13px]` ni de couleur à la main dans un
  écran : `shared/style.test.ts` le refuse.
- **Trois morceaux** (`web/src/lib/parts.ts`) : client (toujours là, hors réseau), coach, site public. `scripts/build-sw.ts`
  compresse les fichiers et **refuse le build** si un client doit télécharger plus de 160 Ko de JavaScript. Ne jamais importer
  un fichier de `coach/` ou `public/` depuis `client/`, `shared/` ou `lib/`.
- **Réseau** : `query.isLoadingError` (première ouverture ratée) et non `isError` (un simple rafraîchissement raté effacerait
  l'écran), toujours avec « Réessayer ». Une erreur d'écran tombe dans `lib/ErrorBoundary.tsx`.
- Derniers contrôles (14/12) : tout est bon sauf la vitesse, à la limite : accueil et programme du client entre 2,36 et 2,62 s
  selon la mesure (objectif 2,5 s).
- **Après chaque mise en ligne, vérifier la compression** (bon le 14/12) : `curl -sD - -o /dev/null -H "Accept-Encoding: br, gzip"` sur un
  `/assets/index-*.js` doit montrer un seul `Content-Encoding: br` (~159 Ko), et l'app doit s'ouvrir. Testé avant derrière un
  Apache 2.4 local réglé comme Ubuntu (mod_deflate) : bon.
- Retiré dans cette branche, à remettre s'il le demande : tous les records à l'accueil du client (ils étaient dans la
  maquette du 27/11 ; maintenant seulement les nouveaux), l'onglet Séances de la fiche client (fondu dans Suivi), les flèches
  « descendre » des leçons et des parties de « Ma page » (remonter suffit).
- `noUnusedLocals` est actif. Les captures du site (`scripts/captures-site.mjs`) sont à refaire quand ces écrans changent.
