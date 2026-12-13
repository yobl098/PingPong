# CLAUDE.md — PingPong

Web app de tournois de ping-pong entre amis (espace joueur, espace admin, classements en direct). Développée par Younes Bouchta.

Documents de référence (à lire avant de toucher au code) :
- Spec : `docs/superpowers/specs/2026-12-13-pingpong-design.md`
- Plan : `docs/superpowers/plans/2026-12-13-pingpong-v1.md`
- Maquettes : `docs/maquettes/`

## Base technique (spec §3)

| Sujet | Contrainte |
|---|---|
| Code | HTML + CSS + JavaScript pur, sans framework, un seul `index.html` ; ni build ni npm pour l'app |
| Fichiers | `index.html` + `sw.js` + `firestore.rules` à la racine (+ `CLAUDE.md`, tests, docs) |
| Dépôt | `yobl098/PingPong` |
| Firebase | Projet séparé, offre Spark (jamais Blaze), Firestore en `europe-west1`. Seulement Authentication (e-mail/mot de passe) + Firestore. Jamais Hosting, Storage, Functions, Realtime DB |
| Hébergement | GitHub Pages |
| Sécurité | La config web Firebase est publique ; toute la protection vient de `firestore.rules` |
| Public | Collection `pub/*` en lecture libre (classements, matchs) |
| UI | CSS maison, style Arena Night (variables `--bg --card --line --text --muted --accent --live --up --down`), pensé iPhone (375 px, zones tactiles ≥ 44 px), textes en français, mention `.credit` « Développé par Younes Bouchta » |
| Version | Pastille `vX.Y · JJ/MM/AAAA` à côté du titre (`APP_VERSION`, `APP_DATE` dans `index.html`, aussi dans `CACHE_NAME` de `sw.js`), incrémentée à chaque modification livrée |
| Hors ligne | Service worker `sw.js` + persistance hors ligne Firestore |
| Tests | Playwright + émulateurs Firebase (`npm test`, projet `demo-pingpong`) avant chaque livraison |

Architecture : `index.html` contient le CSS, la logique pure (`window.PP.logic`, sans Firebase), la couche données (`window.PP.data`) et l'UI (`window.PP.ui`, routage par `location.hash`). `?emulator=1` branche l'app sur les émulateurs (`ADMIN_UID = 'test-admin'`).

## Règles de travail de Younes

- Younes n'a qu'un iPhone : tout ce qu'il doit faire (console Firebase, fusion des PR, réglages GitHub Pages) doit être faisable depuis Safari ou l'app GitHub.
- Tout en français.
- Chaque réponse contient des tableaux et une image de maquette.
- Chaque réponse commence par `💡 Idées` (mode par défaut : on discute, on ne code pas) ou `🛠 Code` (seulement après un « go » de Younes).
- Une branche par version (`v1.0`, `v1.1`…) ; Claude ouvre la PR, Younes la fusionne lui-même.
- Jamais de push sur `main`.
- La pastille de version est incrémentée à chaque modification livrée.
- Tests Playwright verts avant chaque livraison.
- Ne jamais demander ni afficher le mot de passe admin (ni dans le code, les tests, les docs ou les messages). Aucun mot de passe stocké dans Firestore ni loggé.

## Commandes

- `npm install` : outils de test uniquement (devDependencies).
- `npm test` : lance les émulateurs Auth + Firestore puis Playwright. Le CDN Firebase est redirigé vers `node_modules/firebase` (voir `tests/helpers.js`).
