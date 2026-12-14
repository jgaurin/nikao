# Branche « perfection » : les critères

Demande de Jorian (12/12/2026) : une app simple, intuitive et ergonomique pour le client ; un coach qui duplique
tout facilement ; un coach qui met l'app à ses couleurs (logo, couleur, style). On boucle **audit → corrections →
audit complet** tant qu'un critère n'est pas tenu, et on s'arrête quand **deux tours complets de suite ne trouvent
plus rien**.

Audit : `node scripts/audit/ecrans.mjs <dossier>` (tous les écrans) et `node scripts/audit/parcours.mjs <dossier>`
(les parcours, avec le nombre de touches) ; `MARQUE="#e63c00,moderne,blanc"` devant la commande audite avec une marque. L'app doit tourner (`BASE=http://localhost:8083` par défaut).

## Avant d'ajouter quoi que ce soit (14/12/2026 : « ajoute pas si inutile, améliore selon des critères définis au préalable »)

Une nouveauté n'entre que si les cinq réponses sont oui. Sinon elle saute, même déjà codée.

1. **Fréquent** : elle règle un problème que le coach ou le client rencontre chaque semaine.
2. **Moins** : elle enlève des gestes, une erreur ou une question par rapport à aujourd'hui.
3. **À sa place** : pas de nouvel écran, de nouvel onglet ni de nouveau réglage.
4. **Discrète** : celui qui n'en a pas besoin ne voit presque rien de plus.
5. **Juste** : les chiffres enregistrés deviennent plus vrais, ou restent vrais (hors réseau compris).

| Idée | Verdict |
|---|---|
| Voir la dernière performance en écrivant la séance | oui : aujourd'hui le coach change d'écran pour chaque exercice |
| Copier une semaine en progressant (+2,5 kg) | oui : remplace une retouche charge par charge |
| ± sur toutes les charges d'un exercice | oui : 1 geste au lieu d'une saisie par série |
| « Reprendre » les charges faites dans les lignes | **non** : la copie avec progression fait mieux, et il n'apparaissait que parfois |
| Remplacer un exercice en séance | oui : machine prise ou douleur ; aujourd'hui la charge est notée sur le mauvais exercice |
| Réglage « autoriser le remplacement » | **non** : un réglage de plus pour un cas que personne n'a demandé ; le coach voit l'échange |
| Évolution des bilans | oui, dans l'onglet existant : aujourd'hui il faut ouvrir les bilans un par un |
| Formulaire de contact sur la page publique | **non** : le contact direct (téléphone, message) est déjà sous le pouce |

## Le niveau visé (mesuré, pas ressenti)

| | Critère | Seuil |
|---|---|---|
| M1 | Échelle de texte | 10 tailles au plus dans toute l'app, nommées ; aucune taille écrite à la main |
| M2 | Action principale | un seul bouton plein à la couleur de la marque visible à la fois (hors choix dans une liste) |
| M3 | Poids | un client ne télécharge jamais le code du coach ; JavaScript ≤ 160 Ko envoyés à la première ouverture (250 en ligne le 13/12). Le seuil de départ, 130, demandait d'enlever la relecture des séances gardées hors réseau : non. Vérifié à chaque build |
| M4 | Vitesse | accueil du client affiché en ≤ 2,5 s sur une 4G lente et un téléphone moyen (3,5 s pour le site public et l'espace coach) ; rien ne saute (CLS ≤ 0,05) |
| M5 | Clavier | tout se fait sans souris : focus toujours visible, fenêtre fermée par Échap, focus rendu au bouton |
| M6 | États | chaque liste a son chargement, son vide (avec l'action qui suit) et son erreur (avec « Réessayer ») |

## La clarté (14/12 : « pas trop le bordel, on doit comprendre simplement, bien agencé »)

| | Critère | Comment on vérifie |
|---|---|---|
| L1 | Chaque écran répond à une seule question, et la réponse est en haut | tableau ci-dessous |
| L2 | Le menu dit son nom : un mot sous chaque icône sur téléphone, menu qui se déplie au survol sur ordinateur (choix du 17/11) | relecture |
| L3 | Dans une liste, on touche la ligne pour l'ouvrir ; deux petites icônes au plus à côté, le reste est dans ce qu'elle ouvre. Modèles et formulaires se dupliquent et se suppriment depuis leur liste, pas ailleurs (sa règle du 14/11) | mesuré |
| L4 | Les actions rares (archiver, supprimer, mot de passe) sont dans « Modifier », jamais dans l'en-tête | relecture |
| L5 | Une information n'est montrée qu'une fois : pas de résumé d'un onglet dans un autre | relecture |
| L6 | Rien de vide : un onglet ou une carte sans contenu n'apparaît pas, sauf s'il sert à commencer | relecture |

| Écran | La question |
|---|---|
| Client, Accueil | Qu'est-ce que je fais aujourd'hui ? |
| Client, Programme | Qu'y a-t-il dans ma séance ? |
| Client, Séance | Quelle série maintenant ? |
| Client, Progrès | Est-ce que je progresse ? |
| Coach, Clients | Qui a besoin de moi ? |
| Coach, Fiche client | Où en est cette personne ? |
| Coach, Programme | Qu'est-ce que je lui fais faire ? |

## A. Mesuré sur chaque écran (360 × 640, 390 × 844, 1440 × 900)

1. Rien ne déborde, aucun libellé coupé dans un bouton, un onglet ou un titre.
2. Zone à toucher : 44 px minimum sur téléphone (40 px de large pour les 7 jours d’un calendrier), 32 px sur ordinateur.
3. Aucun texte sous 12 px.
4. Contraste 4,5:1 (3:1 pour les gros titres). Blanc sur la couleur de la marque : 4,1:1, pour garder son
   jaune #F2B705 exact (texte noir dessus) ; les couleurs choisies par un coach sont corrigées toutes seules.
5. Chaque bouton a un nom, aucune erreur JavaScript ni réponse en erreur du serveur.

## B. Client : on ne réfléchit pas

6. Lancer la séance du jour : 1 touche depuis l'accueil. Le bouton est visible en entier dès l'arrivée, même sur 360 × 640 et avec
   un bilan, une réponse du coach et « Choisis tes jours » en attente : ces messages passent après la séance.
7. Valider une série : 1 touche, les valeurs sont déjà remplies ; le bouton est visible sans défiler (390 × 844).
8. Finir la séance avec un mot pour le coach : 3 touches (Terminer, message, Enregistrer).
9. Décaler une séance : 3 touches depuis l'accueil. Choisir ses jours : proposé dès le premier jour.
10. Une séance ne s'affiche qu'à un seul endroit (onglet Programme), avec un gros bouton pour la lancer.
   Un message de l'accueil se ferme d'une touche (croix), ne revient pas, et reste trouvable ailleurs ; pareil pour
   « À traiter » chez le coach (une ligne ou tout, avec « Annuler ») ; une
   suppression du coach se rattrape (« Annuler »).
11. Pas de phrase qui explique un bouton ; aucun titre coupé de plus d'un tiers.

## C. Coach : dupliquer sans y penser

12. Donner un programme ou un modèle à un ou plusieurs clients : 3 clics.
13. Nouveau client avec un programme déjà prêt (modèle ou programme d'un autre client) : une seule fenêtre.
14. Copier une séance vers d'autres semaines : 3 clics. Copier une semaine : 3 clics.
15. Dupliquer un exercice, un bloc, une leçon, un défi, un formulaire : 1 clic.
    Copier une semaine jusqu'à la fin du programme en augmentant les charges : 4 clics.
    Voir l'évolution d'un chiffre de bilan : 0 clic de plus (à côté de la réponse).
    Côté client, remplacer un exercice en séance (machine prise) : 2 touches.
16. Une copie est indépendante : modifier l'une ne change jamais l'autre.

## D. La marque du coach

17. Logo, couleur, style de titre, fond et nom : un seul écran de réglage, avec l'aperçu en direct.
18. Appliquée partout chez ses clients : accueil, séance (même hors réseau), invitation, connexion, icône et nom de
    l'app installée. Rien ne change pour les clients d'un autre coach, ni sur le site public.
19. Toujours lisible, quelle que soit la couleur choisie (texte clair ou foncé calculé).

## D bis. La page publique du coach (sa demande du 13/12 : « une page qui lui serve de portfolio, à son nom »)

- Une page à `prenom-nom.<domaine>` (ou `/c/prenom-nom`), en ligne en **2 clics** : un modèle, « Mettre en ligne ».
- Cinq points de départ déjà écrits ; jamais de faux prix, de faux avis ni de faux résultats : ces parties restent cachées
  tant qu'elles sont vides.
- Tout se change avec l'aperçu en direct (téléphone et ordinateur) : 3 dispositions, claire ou sombre, 10 parties à
  déplacer, cacher, remplir, dupliquer. Sa couleur, son logo et son style de titres viennent de « Ma marque ».
- Belle aussi **sans aucune photo**, et lisible quelle que soit la couleur. Contact toujours sous le pouce.
- À cette adresse, rien d'autre que la page : ni compte, ni données. Vérifié par `scripts/audit/vitrine.mjs`.

## E. Solidité

20. `npm run typecheck` et `npm test` passent, avec des tests pour la marque et les copies.
21. La séance marche sans réseau (`scripts/audit/hors-ligne.mjs`) ; le premier jour est testé (`premier-jour.mjs`).
22. Relecture visuelle de toutes les captures : aéré, peu de texte, des icônes, pas de menu « ⋯ ».

## Ce qui ne peut pas être vérifié d'ici

Un vrai téléphone (installation, vibrations, bips), Safari / iPhone, et l'abonnement payant (à décider avec Lucas).

**Ajouté le 13/12** : le coach écrit ce qu'il veut. Un nom (programme, séance, exercice, client) ou une consigne, même très
long, se lit en entier partout ; seuls les extraits de messages et les vignettes peuvent finir par « … »
(`scripts/audit/noms-longs.mjs`). Une étape d'audit qui se fige s'arrête et le dit.
