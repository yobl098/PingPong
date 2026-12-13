// Règles de production + variante de test : l'UID admin réel y est lu dans isAdmin() (une seule source)
// puis remplacé par 'test-admin' pour les émulateurs.
const fs = require('node:fs');
const path = require('node:path');

const PROD_RULES = fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8');
const m = /function isAdmin\(\)\s*\{[^}]*request\.auth\.uid == '([^']+)'/.exec(PROD_RULES);
if (!m) throw new Error('UID admin introuvable dans isAdmin() de firestore.rules');
const PROD_ADMIN_UID = m[1];
const TEST_RULES = PROD_RULES.split("'" + PROD_ADMIN_UID + "'").join("'test-admin'");

module.exports = { PROD_RULES, PROD_ADMIN_UID, TEST_RULES };
