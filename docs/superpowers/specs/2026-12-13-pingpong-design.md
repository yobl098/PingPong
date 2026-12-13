# 🏓 PingPong : spec de conception (v1.0)

Date : 13/12/2026 · Auteur : Claude pour Younes · Statut : à valider

## 1. Intention

Une web app pour organiser des tournois de ping-pong entre amis.
Chaque joueur l'utilise sur son propre iPhone : il voit les matchs, saisit ses scores, suit le classement en direct.
Younes est l'unique admin : il gère les joueurs et lance les tournois.
Elle reprend la base technique de l'app d'inventaire de Younes (dépôt `yobl098/Inventaire`) pour rester en terrain connu.

**Succès** : un tournoi d'un samedi se joue de bout en bout depuis les téléphones, sans papier, sans dispute sur les scores, et le classement est à jour pour tout le monde à chaque match confirmé.

## 2. Objectifs, non-objectifs, anti-objectifs

| Objectifs v1.0 | Non-objectifs (plus tard) | Anti-objectifs (échec même si ça marche) |
|---|---|---|
| Comptes joueurs créés par l'admin (nom + mot de passe) | Classement Elo | Un mot de passe joueur stocké ou lisible quelque part |
| Tournoi en poules OU élimination directe, choisi par l'admin | Poules puis phase finale combinées | Passer le projet Firebase en offre Blaze (payante) |
| 2 ou 3 sets gagnants, choisi par l'admin | Double (2 contre 2) | Classement figé quand l'admin n'est pas là |
| Saisie du score par un joueur, confirmation par l'adversaire | Notifications push | Devoir utiliser un PC pour quoi que ce soit |
| Classement du tournoi + classement général | Statistiques avancées, photos, chat | Un joueur qui peut modifier un match où il ne joue pas |
| Marche hors ligne, ajoutable à l'écran d'accueil iPhone | Forfaits, abandons |
| Onglet *Règles du jeu* officielles avec démonstrations animées | Vidéos | | |

## 3. Contraintes (base technique imposée par Younes)

| Sujet | Contrainte |
|---|---|
| Code | HTML + CSS + JavaScript pur, sans framework, **un seul `index.html`** ; pas de build ni npm pour l'app ; bibliothèques via CDN (cdnjs, jsdelivr) seulement si besoin |
| Fichiers | `index.html` + `sw.js` + `firestore.rules` (+ `CLAUDE.md`, tests, docs) |
| Dépôt | Nouveau dépôt `yobl098/PingPong` |
| Firebase | **Nouveau projet séparé**, offre **Spark** gratuite (jamais Blaze), Firestore en `europe-west1`. Uniquement **Authentication + Firestore** (pas de Hosting, Storage, Functions, Realtime DB) |
| Hébergement | GitHub Pages |
| Sécurité | La config web Firebase est publique ; toute la protection vient de `firestore.rules` |
| Public | Une collection `pub/*` en lecture libre (classements, matchs en cours) |
| UI | CSS maison dans le fichier (cartes, pastilles), pensé iPhone ; pastille de version `vX.Y · JJ/MM/AAAA` à côté du titre, incrémentée à chaque modification |
| Hors ligne | Service worker `sw.js` + persistance hors ligne Firestore |
| Travail | Younes n'a qu'un iPhone : tout ce qu'il doit faire (console Firebase, fusion des PR, réglages GitHub Pages) doit être faisable depuis Safari/l'app GitHub |
| Git | Jamais de push sur `main` ; une branche par version (`v1.0`, `v1.1`…) ; Claude ouvre la PR, Younes fusionne |
| Tests | Tests automatiques Playwright avant chaque livraison |
| Secret | Ne jamais demander ni afficher le mot de passe admin |

## 4. Choix de Younes (brainstorming du 13/12/2026)

| # | Sujet | Décision |
|---|---|---|
| 1 | Format | L'admin choisit **poules** ou **élimination directe** avant de lancer chaque tournoi |
| 2 | Score | Un des deux joueurs saisit, **l'adversaire confirme** |
| 3 | Connexion | **Un compte par joueur, créé par l'admin** : nom + mot de passe choisi par l'admin. Remplace la connexion anonyme de la base Inventaire *(révisé le 13/12 : plus de matricule)* |
| 4 | Classements | **Par tournoi** et **général** (tous tournois) |
| 5 | Règles de match | L'admin choisit **2 ou 3 sets gagnants** par tournoi ; sets en 11 points, 2 points d'écart |
| 6 | Classement général | **Points officiels FFTT** (barème coefficient 1), départ à 500 pts *(révisé le 13/12, remplace 3/1 pts)* |
| 7 | ~~Matricule~~ | Abandonné (remplacé par le mot de passe choisi par l'admin) |
| — | Calcul des classements | **Approche A** : chaque téléphone calcule (voir §5) |
| 8 | Younes joue aussi | **Espace admin et espace joueur séparés** : Younes a un compte admin (e-mail) **et** un compte joueur (nom + mot de passe) comme les autres. Ses matchs suivent la même règle (l'adversaire confirme) |
| 9 | Poules | L'admin choisit **les joueurs et le nombre de poules** avant de lancer ; répartition équilibrée (aléatoire) |

## 5. Approches considérées

| Approche | Principe | Compromis | Décision |
|---|---|---|---|
| **A · Chaque téléphone calcule** | Les matchs confirmés sont dans Firestore ; chaque appareil calcule classements et tableau à la volée | En direct pour tous, marche sans l'admin, gratuit ; règles de sécurité plus détaillées | ✅ **Choisie** par Younes |
| B · Le téléphone admin calcule | L'app admin calcule et écrit le classement dans `pub/*` | Classement figé si l'admin ferme l'app | Écartée |
| C · L'admin saisit tout | Seul l'admin écrit les scores | Contredit le choix 2 | Écartée |

Pas de Cloud Functions possible (offre Spark) : aucune logique serveur, tout est client + règles.

## 6. Ce que l'utilisateur voit

Maquettes : `docs/maquettes/maquette-1-formats.png`, `maquette-2-connexion-classement.png`.

### Écrans joueur
1. **Connexion** : champs *Nom* et *Mot de passe*, bouton *Se connecter*. Lien discret *Admin* (e-mail + mot de passe).
2. **Accueil** : tournoi en cours (carte), « Mes matchs » (à jouer / à confirmer en évidence), lien vers les tournois passés.
3. **Tournoi** : onglets *Classement* (poules) ou *Tableau* (élimination), et *Matchs* (pastilles : à jouer, à confirmer, confirmé).
4. **Saisie du score** (seulement sur ses propres matchs) : un score par set, validation des règles (11 pts, 2 d'écart, prolongations 12-10, 13-11…, nombre de sets cohérent avec 2 ou 3 sets gagnants), bouton *Envoyer*.
5. **Confirmation** : l'adversaire voit le score proposé avec *Confirmer* ou *Contester*. Contester remet le match « à jouer » (score effacé), et l'un des deux peut ressaisir. En cas de désaccord persistant, l'admin saisit lui-même le score confirmé. *(choix de Claude)*
6. **Classement général** : tableau # · Joueur · Points FFTT · Dernière variation (+6 / −5) · V–D. Lien « Comment ça marche » vers la carte du barème dans *Règles*.

### 🎨 Style visuel et crédit
- Style **A · Arena Night** (choisi par Younes, `docs/maquettes/maquette-9-design-sport.png`) : fond `#0b0f19`, cartes `#121a2b`, bordures `#1f2a44`, texte `#e6edf7`, texte secondaire `#8ea0c0`, accent vert fluo `#c6ff00`, direct/erreur `#ff2d55`, hausse `#34d399`, baisse `#ff4d6d`. Polices système iOS (pas de police externe), titres et chiffres en gras italique, noms en majuscules, scores géants. Logo texte « PING**PONG** » (2ᵉ partie en vert fluo). L'espace admin garde le même style avec un bandeau 👑. Les maquettes précédentes (fond clair) décrivent le contenu, pas le style. Barre de navigation en bas : Accueil · Matchs · Classement · Règles.
- **Icône ping-pong** (`docs/maquettes/maquette-11-icone.png`, variante **A · raquette vert fluo + balle blanche**, choisie par Younes) : SVG inline dans `index.html`, utilisée dans le logo de l'en-tête et comme icône d'écran d'accueil iPhone (`apple-touch-icon` 180 × 180).
- Mention **« Développé par Younes Bouchta »** visible dans l'app (pied de l'écran de connexion et de l'écran Règles), à côté de la pastille de version.

### 📖 Règles du jeu (ajout de Younes, 13/12)
Onglet *Règles* accessible à tous (joueurs, admin, lien public, hors ligne). Résumé **en français, avec nos propres mots**, des Lois officielles du tennis de table de l'ITTF (édition 2026-27), avec un lien vers le texte officiel. Chaque règle = une carte avec un titre, 2-3 lignes et, quand c'est possible, une **démonstration animée** (SVG + CSS dans `index.html`, sans vidéo ni image externe, rejouable d'un tap) :

| Carte | Contenu | Démonstration animée |
|---|---|---|
| Le set | 11 points, 2 d'écart (12-10, 13-11…) | Tableau de score qui défile jusqu'à 10-10 puis 12-10 |
| Le match | Au meilleur de 3, 5 ou 7 sets (chez nous : 2 ou 3 sets gagnants) | — |
| Le service | Balle posée sur la paume ouverte, immobile ; lancer vertical d'au moins 16 cm ; frappe pendant la descente ; balle derrière la ligne de fond et au-dessus du plan de la table ; toujours visible par l'adversaire | Main ouverte → balle qui monte (repère 16 cm) → frappe en descente |
| Trajectoire du service | Rebond d'abord dans son camp, puis dans le camp adverse | Vue de côté : balle, 2 rebonds |
| Le let (à rejouer) | Service qui touche le filet puis tombe bon ; adversaire pas prêt | Balle qui frôle le filet + « LET » |
| Qui sert ? | Changement tous les 2 points ; à 10-10, tous les points | Compteur de points avec la raquette qui change de côté |
| Changement de côté | Après chaque set ; dans le set décisif quand un joueur atteint 5 points | Deux joueurs qui échangent de côté |
| Point perdu si… | Ne pas renvoyer, balle hors table, double rebond, toucher la table avec la main libre, bouger la table, volée (frapper la balle avant le rebond au-dessus de sa table) | — |
| Le classement | Barème FFTT (tableau ci-dessous §7) + exemple | Deux joueurs, flèches +7 / −6 |
| Double | Service en diagonale, de la moitié droite vers la moitié droite ; les partenaires frappent à tour de rôle | Vue de dessus : diagonale droite-droite |

Source à citer dans l'app : Lois du tennis de table 2026-27 (ITTF), reprises par Table Tennis England : https://www.tabletennisengland.co.uk/content/uploads/2026/07/Laws-of-Table-Tennis-2026-27.pdf . Le builder vérifie chaque carte contre ce texte. Pas de copie mot à mot.

### Espace admin (séparé de l'espace joueur)
Même fichier `index.html`, mais un espace à part : on y entre par le lien *Admin* (e-mail + mot de passe), avec ses propres écrans. Se déconnecter de l'admin ramène à la connexion joueur.
1. **Joueurs** : créer un compte (nom + mot de passe, 6 caractères min.), renommer, désactiver, **nouveau mot de passe** (oubli). Le mot de passe n'est affiché qu'au moment de la création, pour que l'admin le donne au joueur ; il n'est stocké nulle part dans Firestore. Pas de suppression si le joueur a des matchs.
2. **Nouveau tournoi** : nom, date, format (poules / élimination), sets gagnants (2/3), sélection des joueurs, nombre de poules (si poules) → *Lancer* génère les matchs.
3. **Gestion** : corriger ou confirmer n'importe quel score, clôturer le tournoi.

### Affichage public (sans connexion)
Les classements et les matchs en cours sont lisibles sans compte, depuis `pub/*` (ex. écran posé près de la table).

## 7. Règles métier

**Poules** : l'admin fixe le nombre de poules (1 ou plus) ; les joueurs sont répartis au hasard en poules de taille égale (±1). Dans chaque poule, tout le monde se rencontre une fois (round-robin), un classement par poule, pas de phase finale en v1. Classement : 1) victoires, 2) **face-à-face** entre les ex-aequo (victoires dans les matchs entre eux ; à 3 ou plus, mini-classement entre eux), 3) différence de sets, 4) différence de points. *(choix de Younes, règle de la fédération internationale)*

**Élimination directe** : tableau à la puissance de 2 supérieure ; les places manquantes sont des **exemptions** (le joueur passe au tour suivant). Placement initial : **aléatoire** au lancement (choix du builder, voir §9). Le vainqueur d'un match confirmé passe au tour suivant. Pas de match pour la 3ᵉ place en v1.

**Classement général (points FFTT)** : chaque joueur démarre à **500 points**. On rejoue tous les matchs **confirmés** de tous les tournois dans l'ordre de confirmation (`confirmedAt`) ; pour chaque match, selon l'écart de points entre les deux joueurs **avant** le match, et si le favori (plus de points) gagne ou s'il y a surprise :

| Écart | Favori gagne (victoire / défaite) | Surprise (victoire / défaite) |
|---|---|---|
| 0–24 | +6 / −5 | +6 / −5 |
| 25–49 | +5,5 / −4,5 | +7 / −6 |
| 50–99 | +5 / −4 | +8 / −7 |
| 100–149 | +4 / −3 | +10 / −8 |
| 150–199 | +3 / −2 | +13 / −10 |
| 200–299 | +2 / −1 | +17 / −12,5 |
| 300–399 | +1 / −0,5 | +22 / −16 |
| 400–499 | +0,5 / 0 | +28 / −20 |
| 500+ | 0 / 0 | +40 / −29 |

Source : barème FFTT (coefficient 1), https://pingmap.fr/guide/calcul-points-fftt/ . À égalité de points, le favori est celui qui a le plus de victoires (sinon : 0–24, même barème). Les exemptions ne comptent pas. Une correction de l'admin recalcule tout automatiquement (on rejoue l'historique). *Choix de Claude :* pas de plancher à 500 (les points peuvent descendre sous 500), pas de minimum de parties, affichage avec virgule (507,5). Égalité au classement : plus de victoires, puis ordre alphabétique. Le barème et un exemple sont affichés dans l'onglet *Règles* (carte « Le classement »).

**Classement du tournoi** : ne compte que les matchs confirmés.

**Cycle d'un match** : `à jouer` → (un joueur saisit) `à confirmer` → (l'adversaire confirme) `confirmé` ; ou (l'adversaire conteste) → `à jouer`. L'admin peut passer n'importe quel match à n'importe quel score confirmé. En élimination, si une correction de l'admin **change le vainqueur**, les matchs suivants qui dépendaient de ce résultat sont remis « à jouer » avec le bon joueur, après un avertissement à l'admin. *(choix de Claude)*

**Joueurs fixés au lancement** : on ne peut pas ajouter ni retirer un joueur d'un tournoi lancé en v1. *(choix de Claude)*

**Tournoi** : `en cours` (dès le lancement) → `terminé` (clôturé par l'admin, ou automatiquement quand tous les matchs sont confirmés). Plusieurs tournois peuvent exister ; un seul est mis en avant sur l'accueil (le plus récent en cours).

## 8. Comptes et sécurité

**Comptes joueurs** (Firebase Auth e-mail/mot de passe, caché derrière nom + mot de passe) :
- **L'admin crée le compte** depuis l'espace admin : nom + mot de passe (6 caractères minimum, exigence Firebase). Il le transmet lui-même au joueur.
- E-mail technique dérivé du nom normalisé (minuscules, sans accents ni espaces ; ex. `younes@joueurs.pingpong` : domaine fictif, aucun e-mail envoyé). Deux joueurs ne peuvent pas avoir le même nom normalisé (l'admin ajoute une initiale : « Sara B »).
- Le joueur se connecte avec son nom (casse et accents indifférents) + son mot de passe.
- Sans serveur (offre Spark), l'admin **ne peut pas modifier** le mot de passe d'un compte existant. « Nouveau mot de passe » crée donc un nouveau compte de connexion (`younes2@…`, invisible pour le joueur, qui garde le même nom) rattaché au même joueur ; l'ancien compte est détaché et ne peut plus rien écrire. Historique et classements conservés.

**Admin** : un seul compte e-mail/mot de passe, créé par Younes dans la console Firebase ; reconnu dans les règles **par son UID**. Claude ne demande ni n'affiche jamais ce mot de passe.

**Règles Firestore (exigences)** :
- Aucun mot de passe n'est stocké dans Firestore. Le lien compte de connexion → joueur n'est écrit que par l'admin.
- Seul l'admin crée/modifie joueurs et tournois et génère les matchs.
- Un joueur ne peut écrire que sur un match **où il joue**, et seulement pour les transitions de §7 : saisir (si `à jouer`), confirmer ou contester (s'il n'est **pas** celui qui a saisi).
- En élimination, un joueur ne peut pas se placer dans un match qu'il n'a pas gagné (les règles vérifient le résultat des matchs précédents, ou l'avancement est écrit dans la même écriture groupée que la confirmation et contrôlé par les règles : au choix du builder).
- Lecture libre de `pub/*`, rien d'autre en public.
- Volumes visés : ~20 joueurs, quelques tournois par mois. Le calcul côté client lit tous les matchs confirmés : très en dessous des quotas Spark (50 000 lectures/jour).

## 9. Laissé au builder (ses choix, à signaler)

- Le schéma exact des collections et des documents sous `pub/*` et `players/*`, tant que §8 est respecté.
- La rédaction des `firestore.rules`.
- Le placement initial du tableau d'élimination (aléatoire proposé).
- La stratégie de cache du `sw.js` (app shell en cache, Firestore gère ses données hors ligne).
- Comment Playwright teste sans toucher le vrai projet Firebase (émulateur Firebase recommandé, outils de test uniquement, rien dans l'app).
- Projet Firebase : bien un **nouveau** projet, sans lien avec celui de l'app Inventaire (confirmé par Younes).
- Le pas-à-pas pour Younes (créer le projet Firebase, activer e-mail/mot de passe, créer le compte admin, copier son UID et la config web, publier les règles, activer GitHub Pages), entièrement faisable depuis l'iPhone.

## 10. Livraison

- Premier commit du dépôt : `CLAUDE.md` résumant la base technique et les règles de travail de Younes.
- Version **v1.0** sur la branche `v1.0`, PR vers `main` ouverte par Claude, fusionnée par Younes.
- Tests Playwright verts avant d'ouvrir la PR.
