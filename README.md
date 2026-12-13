# App de coaching — mode d'emploi

Une app pour un coach sportif et ses clients : le coach crée les programmes et suit tout le monde,
le client reçoit ses séances sur son téléphone, note ce qu'il fait et voit ses progrès.

## Lancer l'app sur ce PC

Il faut que **Docker Desktop** soit ouvert. Ensuite, dans ce dossier :

```bash
docker compose up -d --build
```

Puis ouvrir **http://localhost:8080** dans un navigateur.

Pour l'arrêter (les données sont gardées) :

```bash
docker compose stop
```

## Les comptes de démonstration

Au premier démarrage, l'app crée des données d'exemple (réglage `SEED_DEMO=true` du fichier `.env`) :
le coach Lucas, et trois clients dans des situations différentes, dont Jorian avec le vrai programme
« Hypertrophie » des fiches PDF.

Les identifiants sont dans le fichier **`.env`** de ce dossier :

| Compte | Adresse e-mail | Mot de passe |
|---|---|---|
| Coach (Lucas) | ligne `DEMO_COACH_EMAIL` | ligne `DEMO_PASSWORD` |
| Client (Jorian) | ligne `DEMO_CLIENT_EMAIL` | ligne `DEMO_PASSWORD` |

Pour voir les deux côtés en même temps : le coach dans une fenêtre normale, le client dans une
fenêtre de navigation privée (et en taille téléphone : touche F12, puis l'icône téléphone).

### Repartir de zéro

Efface toutes les données locales et recrée la démonstration :

```bash
docker compose down -v
```

```bash
docker compose up -d --build
```

Pour démarrer **sans** données d'exemple : mettre `SEED_DEMO=false` dans `.env`, repartir de zéro,
puis ouvrir l'app. Elle demande alors de créer le compte du coach, avec le code d'installation
(`SETUP_CODE` dans `.env` ; s'il est vide, le code s'affiche avec `docker compose logs app`).

## Ce que fait l'app

**Côté coach (ordinateur ou téléphone)**

- **Ma page** : une page publique à son nom, à ses couleurs, avec des textes déjà écrits (offres, avant / après, avis,
  photos, vidéo, questions, contact). Rien n'est en ligne avant « Mettre en ligne ».
- **Clients** : où en est chacun cette semaine, et une liste « À traiter » (séances faites, messages,
  bilans reçus). Alertes : client inactif, semaine à envoyer, séance plus dure que prévu.
- **Invitation** : on crée la fiche, on envoie le lien ; le client choisit son mot de passe.
  « Mot de passe oublié » : le coach renvoie un lien depuis la fiche du client.
- **Programme** : semaines, séances, trois blocs (échauffement, corps de séance, retour au calme),
  une fiche par exercice avec des champs nommés (séries, répétitions, charge, tempo, récup, RPE, % du max),
  bisets, série dégressive, consignes. Tout s'enregistre tout seul.
  Importer une séance d'un autre programme ou d'un modèle, enregistrer un programme comme modèle. Le client ne voit une semaine qu'une fois **envoyée**.
- **Séances faites** : prévu / réalisé, série par série, et une conversation par séance.
- **Charges de référence** : tests de 1RM (formule du coach). Avec un %RM, l'app calcule la charge.
- **Formulaires** : bilan initial, bilan de la semaine, bilan de fin de programme, entièrement
  modifiables (parties, questions, types, conditions « seulement si l'objectif est… »).
  Envoi manuel, à chaque nouveau client, ou chaque semaine.
- **Exercices** : la bibliothèque, avec lien vidéo et consignes. Un exercice écrit dans une séance
  s'y ajoute tout seul.

**Côté client (téléphone)**

- **Accueil** : la semaine, les séances faites et à faire, les formulaires à remplir, les réponses du coach.
- **Mode séance** : exercice par exercice. Charge et répétitions pré-remplies (série d'avant, charge
  prescrite ou calculée, dernière fois), ressenti (RPE) facultatif, minuteur de récup avec bip,
  bip du tempo, chrono pour les exercices au temps, vidéo de l'exercice, écran qui reste allumé.
  **Marche sans réseau** : tout est gardé sur le téléphone et part tout seul ensuite.
- **Progrès** : 1RM estimé par exercice, records, volume par semaine, assiduité, poids de corps.
- **Infos** : RPE, 1RM (avec calculette), tempo, légende des séances.
- **Profil** : installer l'app sur l'écran d'accueil, changer de mot de passe, télécharger ses
  données, supprimer son compte.

## Mettre en ligne sur le VPS (pas encore fait)

Le VPS (`srv561762`, Ubuntu 24.04) héberge déjà d'autres sites : **Apache** y occupe les ports web
et gère les certificats HTTPS (certbot). L'app s'y glisse sans rien toucher aux autres :
elle tourne dans Docker sur `127.0.0.1:3010`, et Apache lui transmet le trafic de son nom de domaine.

Il faut un **nom de domaine** (ou un sous-domaine, ex. `coach.mondomaine.fr`) qui pointe vers le VPS :
le HTTPS est obligatoire pour installer l'app sur un téléphone et pour le mode hors-ligne.

1. Copier ce dossier sur le VPS (sans `node_modules` ni `.env`), par exemple dans `/opt/app-coach`.
2. Y créer un fichier `.env` à partir de `.env.example` : `POSTGRES_PASSWORD` long et unique,
   `SEED_DEMO=false`, `SETUP_CODE=` un code au choix.
3. Lancer l'app :

```bash
docker compose -f docker-compose.yml -f deploy/docker-compose.prod.yml up -d --build
```

4. Brancher Apache : copier `deploy/apache-coach.conf` dans `/etc/apache2/sites-available/coach.conf`,
   y mettre le nom de domaine, puis `a2ensite coach`, `apache2ctl configtest`, `systemctl reload apache2`
   et `certbot --apache -d <domaine>`.
5. Ouvrir `https://<domaine>` : l'app demande de créer le compte du coach (avec le `SETUP_CODE`).

La base fait une **sauvegarde chaque nuit** dans le dossier `sauvegardes` ; il faut la recopier
ailleurs que sur le VPS. L'app et sa base sont limitées à 512 Mo chacune pour ne pas gêner les autres sites.

À faire avant d'ouvrir l'app aux vrais clients : vérifier si l'hébergement doit être certifié
« HDS » (données de santé) pour du coaching sportif, et relire la page « Tes données » de l'app.

## Pour les développeurs

- `shared/` : règles communes (lecture des cases, 1RM, journaux, formulaires) et formes des réponses de l'API.
- `server/` : API Fastify + PostgreSQL (Drizzle). Node exécute le TypeScript directement.
- `web/` : interface React (Vite, Tailwind), installable (PWA) avec service worker.
- Tests : `npm test` (la base doit tourner : `docker compose up -d db`).
- Vérification des types : `npm run typecheck`.
- Audits à l'écran dans un vrai Chrome (parcours, mesures, hors réseau) : `scripts/audit/`, voir `docs/criteres-perfection.md`.
- Outils d'administration : `npm run cli` (créer un coach, lien de nouveau mot de passe, retirer une page publique signalée).
