# 🏓 PingPong v1.0 : mise en service (depuis ton iPhone)

Tout se fait depuis **Safari** ou l'app **GitHub**. Aucun ordinateur n'est nécessaire.
Ne donne jamais ton mot de passe admin à Claude : tu le tapes toi-même, et il n'est écrit nulle part.

## 1. Ce qui est déjà fait ✅

| Étape | État |
|---|---|
| Projet Firebase « PingPong FRV APP » créé | ✅ |
| Authentication › méthode E-mail/Mot de passe activée | ✅ |
| Compte admin créé (tu as tapé le mot de passe toi-même) | ✅ |
| Application web enregistrée, config web copiée dans `index.html` | ✅ |
| Firestore créée (base `(default)`, édition Standard, mode production) | ✅ |
| UID admin copié dans `index.html` et `firestore.rules` | ✅ |
| Tests automatiques (`npm test`) verts | ✅ |

> La config web Firebase et l'UID admin sont **publics** : ce n'est pas un secret. La protection des données vient uniquement de `firestore.rules`.

## 2. Publier les règles Firestore (obligatoire, à faire une fois)

Tant que les règles ne sont pas publiées, la base reste fermée à tout le monde (mode production).

| # | Où | Action |
|---|---|---|
| 1 | App **GitHub** › dépôt `yobl098/PingPong` › branche `v1.0` (ou `main` après la fusion) › fichier `firestore.rules` | Appuie sur **Raw** (ou « … » › *View raw*) |
| 2 | Page du fichier brut | Appui long › **Tout sélectionner** › **Copier** |
| 3 | Safari › console Firebase › projet **PingPong FRV APP** › **Firestore Database** › onglet **Règles** | Efface tout le texte existant |
| 4 | Même zone de texte | **Colle** le contenu copié |
| 5 | En haut de l'éditeur | Appuie sur **Publier** et attends la confirmation |

À refaire seulement si `firestore.rules` change dans une prochaine version.

## 3. Activer GitHub Pages (après que tu as fusionné la PR)

L'app GitHub n'a pas les réglages du dépôt (Settings) : fais cette partie dans **Safari**, sur `github.com` (connecte-toi, puis ouvre le dépôt).

| # | Où | Action |
|---|---|---|
| 1 | App GitHub › PR `v1.0 → main` | Relis, puis **Merge** (toi seul fusionne) |
| 2 | Safari › github.com › dépôt › **Settings** › **Pages** | *Build and deployment* › Source : **Deploy from a branch** |
| 3 | Même écran | Branche **main**, dossier **/ (root)** › **Save** |
| 4 | Même écran, 1 à 2 minutes plus tard | L'adresse `https://yobl098.github.io/PingPong/` s'affiche |

⚠️ **Dépôt privé** : GitHub Pages sur un dépôt privé exige une offre GitHub **payante**. Deux possibilités, **c'est ton choix** :

| Option | Comment |
|---|---|
| A. Rendre le dépôt public (gratuit) | Safari › github.com › dépôt › Settings › General › tout en bas **Danger Zone** › **Change visibility** › Public. Le code devient lisible par tous (aucun secret n'y figure : config web publique, pas de mot de passe) |
| B. Garder le dépôt privé | Passer à une offre GitHub payante qui inclut Pages privé |

## 4. Autoriser le domaine dans Firebase Authentication

| # | Où | Action |
|---|---|---|
| 1 | Console Firebase › **Authentication** › onglet **Paramètres** | Ouvre **Domaines autorisés** |
| 2 | Même écran | **Ajouter un domaine** › `yobl098.github.io` › **Ajouter** |

Les domaines autorisés servent surtout aux connexions par redirection ou OAuth. Pour la connexion e-mail/mot de passe de l'app ce n'est a priori pas bloquant, mais ajouter le domaine est sans risque : fais-le par précaution.

## 5. Installer l'app sur l'écran d'accueil

| # | Où | Action |
|---|---|---|
| 1 | **Safari** | Ouvre `https://yobl098.github.io/PingPong/` |
| 2 | Barre du bas | Bouton **Partager** (carré avec une flèche) |
| 3 | Menu | **Sur l'écran d'accueil** › **Ajouter** |
| 4 | Écran d'accueil | Ouvre l'icône « PingPong » : l'app s'affiche en plein écran |

## 6. Premier usage

| # | Action |
|---|---|
| 1 | Sur l'écran de connexion, touche **👑 Admin** et connecte-toi avec l'e-mail et le mot de passe de ton compte admin |
| 2 | **Joueurs** : crée un compte par ami (nom + mot de passe d'au moins 6 caractères). Le mot de passe s'affiche une seule fois : transmets-le au joueur |
| 3 | **Nouveau tournoi** : nom, format (poules ou élimination), sets gagnants, joueurs, nombre de poules › **Lancer le tournoi** |
| 4 | Les joueurs se connectent avec leur nom, saisissent leurs scores ; l'adversaire confirme |
| 5 | **Ton propre compte joueur** : ton compte admin ne joue pas. Crée-toi aussi un compte joueur (onglet **Joueurs**, comme pour un ami) pour pouvoir saisir tes scores |
| 6 | **Classement général** : points FFTT (départ à 500), mis à jour à chaque match confirmé |

## 7. Si l'icône n'apparaît pas sur l'iPhone

L'icône de l'écran d'accueil est intégrée dans `index.html`. Si iOS affiche une capture de page ou une lettre à la place, dis-le à Claude. Le plan B est d'ajouter un fichier `icon-180.png` à la racine du dépôt : cela ajoute un fichier, donc **Claude te demande ton accord avant** (la base technique prévoit seulement `index.html`, `sw.js` et `firestore.rules`).

## À vérifier : région de la base Firestore

La base a été créée en **édition Standard**. La région d'une base Firestore **ne peut plus être changée** après création. La spécification voulait `europe-west1`.

| À faire | Où |
|---|---|
| Regarde l'emplacement affiché | Console Firebase › Firestore Database › en haut (ou *Paramètres du projet* › *Général* › « Emplacement par défaut des ressources GCP ») |
| Dis-le à Claude | Si ce n'est pas `europe-west1`, il le notera dans la spec : l'app fonctionne quand même, seule la latence change |

---
Développé par Younes Bouchta

## Mise à jour v1.1

1. Fusionner la PR `v1.1` dans l'app GitHub.
2. Firebase › Firestore › **Règles** : recoller tout `firestore.rules` (il contient les règles de l'arbitre et des matchs amicaux), puis **Publier**.
3. Espace admin › Joueurs : pour chaque joueur créé en v1.0, appuyer sur **🔑 nouveau code** et lui donner un code à 4 chiffres (les anciens mots de passe restent acceptés, mais le clavier de connexion attend 4 chiffres).
4. Pour désigner un arbitre : interrupteur **Arbitre** sur sa ligne.
