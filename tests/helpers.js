const fs = require('fs');
const path = require('path');

const FIREBASE_DIR = path.join(__dirname, '..', 'node_modules', 'firebase');

// Le paquet npm `firebase` fournit, à sa racine, des bundles ESM autonomes
// (firebase-app.js, firebase-auth.js, firebase-firestore.js) identiques à ceux du CDN gstatic :
// ils s'importent entre eux via https://www.gstatic.com/firebasejs/<version>/firebase-app.js.
// On redirige donc toute URL du CDN vers le fichier local du même nom (aucun import map nécessaire).
// Le sandbox de test n'a pas accès à www.gstatic.com.
async function routeFirebaseCdn(page) { // page ou context (context.route voit aussi les requêtes du service worker)
  await page.route('https://www.gstatic.com/firebasejs/**', async (route) => {
    const file = path.join(FIREBASE_DIR, path.basename(new URL(route.request().url()).pathname));
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: 'not in node_modules/firebase' });
    await route.fulfill({
      status: 200,
      contentType: 'text/javascript; charset=utf-8',
      headers: { 'access-control-allow-origin': '*' },
      body: fs.readFileSync(file),
    });
  });
}

// Ouvre l'app sur les émulateurs : index.html?emulator=1#hash
async function openApp(page, hash = '', { sw = false } = {}) {
  // sw : le service worker (sw.js) reste actif ; le CDN est alors routé sur le contexte, car les requêtes du SW
  // ne passent pas par page.route. Par défaut le SW est bloqué (playwright.config.js) pour garder les tests isolés du cache.
  await routeFirebaseCdn(sw ? page.context() : page);
  await page.goto('/index.html?emulator=1' + (hash ? '#' + hash.replace(/^#/, '') : ''));
}

// v2.0 : « Se déconnecter » est dans le menu du compte (bouton rond en haut à droite).
async function logout(page) {
  await page.getByRole('button', { name: 'Mon compte' }).click();
  await page.locator('#logout').click();
}

module.exports = { openApp, routeFirebaseCdn, logout };
