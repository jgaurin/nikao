# Les couleurs : un rôle chacune

Une seule couleur vive : celle de la marque (jaune #F2B705, ou celle choisie par le coach). Tout le reste est neutre, sauf
trois couleurs de sens. La même couleur veut dire la même chose chez le client, chez le coach et sur le site.

| Couleur | Veut dire | Exemples |
|---|---|---|
| **Marque** `brand` | L'action principale, là où tu es, ce qui avance | Lancer la séance, Enregistrer, onglet du menu, séance ou semaine ouverte, barre d'avancement, dernier point d'un graphique |
| **Marque pâle** `brand-soft` | Quelque chose qui te parle | icône d'un message, consigne du coach, nouveau record, top set |
| **Noir** `ink` | Une réponse ou un filtre choisi ; un chiffre qu'on met en avant ; une photo ou une vidéo | RPE, filtres, jour d'aujourd'hui, records, chrono |
| **Blanc à liseré** | L'action secondaire | Modifier, Dupliquer, Installer |
| **Gris** `soft`, `line`, `mute` | Le reste : fonds, traits, précisions | |
| **Vert** `ok` | C'est fait, c'est mieux | séance faite, progrès, semaine envoyée |
| **Orange** `warn` | À faire ou à savoir | « À remplir », semaine à envoyer, hors connexion |
| **Rouge** `danger` | Erreur, client inactif, confirmer une suppression | Les poubelles restent noires : elles rougissent au survol |

- Un bouton d'action n'est **jamais noir** : jaune s'il est le principal, blanc sinon. Un seul jaune par carte.
- Les blocs d'une séance (échauffement, corps, retour au calme) : la marque claire, pleine, puis grise. Plus de bleu ni de violet.
- Leçons et défis : trois teintes (vive, pâle, noire).
- Une couleur claire (jaune) n'est jamais utilisée pour du texte sur fond clair : le texte reste noir (`brand-dark` = noir).
- Jamais de couleur écrite en dur dans un écran : uniquement les noms de `web/src/styles.css`.

`scripts/audit/chrome.mjs` (`measure`) le vérifie sur chaque écran : toute couleur hors de cette liste et tout bouton
d'action noir font échouer l'audit.
