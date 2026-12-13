const { test, expect } = require('@playwright/test');
const { openApp } = require('./helpers');

test('shows title and version pill', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('h1')).toContainText('PingPong');
  await expect(page.locator('.version-pill')).toHaveText(/^v1\.0 · \d{2}\/\d{2}\/\d{4}$/);
  await expect(page.locator('.credit')).toHaveText('Développé par Younes Bouchta');
});

test('Firebase SDK loads from the local CDN mapping and connects to emulators', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await openApp(page);
  await page.waitForFunction(() => window.PP && window.PP.data && window.PP.data.db);
  expect(await page.evaluate(() => window.PP.data.auth.config.emulator.url)).toBe('http://127.0.0.1:9099/');
  expect(errors).toEqual([]);
});

// ---- Task 6 : données et connexion ----
const { ADMIN, resetEmulators, createAdminUser } = require('./emu');

test.describe('comptes et connexion', () => {
  test.beforeEach(async () => {
    await resetEmulators();
    await createAdminUser();
  });

  async function adminLogin(page) {
    await openApp(page, 'admin-login');
    await page.getByLabel('E-mail', { exact: true }).fill(ADMIN.email);
    await page.getByLabel('Mot de passe', { exact: true }).fill(ADMIN.password);
    await page.getByRole('button', { name: 'Connexion admin' }).click();
    await expect(page.getByRole('heading', { name: 'Joueurs' })).toBeVisible();
  }

  async function createPlayer(page, name, pw) {
    await page.getByLabel('Nom', { exact: true }).fill(name);
    await page.getByLabel(/^Mot de passe/).fill(pw);
    await page.getByRole('button', { name: 'Créer le compte' }).click();
  }

  async function playerLogin(page, name, pw) {
    await openApp(page);
    await page.getByLabel('Nom', { exact: true }).fill(name);
    await page.getByLabel('Mot de passe', { exact: true }).fill(pw);
    await page.getByRole('button', { name: /ENTRER SUR LE COURT/ }).click();
  }

  // Crée « Younès » / secret1 via l'admin, puis ouvre un contexte joueur vierge.
  async function seed(browser, name = 'Younès', pw = 'secret1') {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await adminLogin(p);
    await createPlayer(p, name, pw);
    await expect(p.getByText('Compte de ' + name + ' créé')).toBeVisible();
    await ctx.close();
  }

  test('login screen has fields, links and credit', async ({ page }) => {
    await openApp(page);
    await expect(page.getByLabel('Nom', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Mot de passe', { exact: true })).toHaveAttribute('type', 'password');
    await expect(page.getByRole('link', { name: '📖 Règles du jeu' })).toBeVisible();
    await expect(page.getByRole('link', { name: '👑 Admin' })).toBeVisible();
    await expect(page.locator('.credit')).toHaveText('Développé par Younes Bouchta');
    await openApp(page, 'admin-login');
    await expect(page.getByLabel('Mot de passe', { exact: true })).toHaveAttribute('autocomplete', 'current-password');
  });

  test('SDK load failure shows a banner', async ({ page }) => {
    await page.route('https://www.gstatic.com/firebasejs/**', (r) => r.abort());
    await page.goto('/index.html?emulator=1');
    await expect(page.locator('#load-error')).toHaveText("Impossible de charger l'app, vérifie ta connexion");
  });

  test('name match is case/accent insensitive', async ({ page, browser }) => {
    await seed(browser);
    for (const n of ['Younes', 'YOUNES', 'younès', '  Younès  ']) {
      await playerLogin(page, n, 'secret1');
      await expect(page.getByText('Salut Younès')).toBeVisible();
      await page.getByRole('button', { name: 'Se déconnecter' }).click();
      await expect(page.getByRole('button', { name: /ENTRER SUR LE COURT/ })).toBeVisible();
    }
  });

  test('wrong password and unknown name give the same message', async ({ page, browser }) => {
    await seed(browser);
    await playerLogin(page, 'Younes', 'mauvais1');
    await expect(page.getByRole('alert')).toHaveText('Nom ou mot de passe incorrect');
    await playerLogin(page, 'Inconnu', 'secret1');
    await expect(page.getByRole('alert')).toHaveText('Nom ou mot de passe incorrect');
  });

  test('password under 6 characters is refused, no account created', async ({ page, browser }) => {
    await adminLogin(page);
    await createPlayer(page, 'Court', '12345');
    await expect(page.getByRole('alert').first()).toContainText('6 caractères');
    await expect(page.locator('[data-player]')).toHaveCount(0);
    const r = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/demo-pingpong/accounts:query', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer owner' },
      body: JSON.stringify({ returnUserInfo: true }),
    });
    expect(r.ok).toBe(true);
    const { userInfo = [] } = await r.json();
    expect(userInfo.map((u) => u.email)).toEqual([ADMIN.email]);
  });

  test('duplicate normalized name is refused and admin stays admin after creation', async ({ page }) => {
    await adminLogin(page);
    await createPlayer(page, 'Younes', 'secret1');
    await expect(page.getByText('Compte de Younes créé')).toBeVisible();
    await expect(page.getByText('Younes · secret1')).toBeVisible();
    await expect(page.getByText('Espace admin')).toBeVisible();
    await createPlayer(page, 'Younés', 'secret2');
    await expect(page.getByRole('alert').first()).toHaveText('Ce nom existe déjà');
    await expect(page.locator('[data-player]')).toHaveCount(1);
    await page.reload();
    await expect(page.getByText('Espace admin')).toBeVisible();
  });

  test('player credentials on the admin form end signed out on the login screen (no stale session)', async ({ page, browser }) => {
    await seed(browser);
    await openApp(page, 'admin-login');
    await page.getByLabel('E-mail', { exact: true }).fill('younes@joueurs.pingpong');
    await page.getByLabel('Mot de passe', { exact: true }).fill('secret1');
    await page.getByRole('button', { name: 'Connexion admin' }).click();
    await expect(page.getByRole('alert')).toHaveText('Nom ou mot de passe incorrect');
    await expect.poll(() => page.evaluate(() => window.PP.data.auth.currentUser)).toBeNull();
    await expect(page.locator('#hello')).toHaveCount(0);
    await expect(page.locator('#admin-login-form')).toBeVisible();
  });

  test('one-time password box can be dismissed', async ({ page }) => {
    await adminLogin(page);
    await createPlayer(page, 'Zed', 'secret1');
    await expect(page.getByText('À transmettre au joueur')).toBeVisible();
    await expect(page.locator('.once .credit')).toHaveCount(0);
    await page.getByRole('button', { name: 'OK, transmis' }).click();
    await expect(page.locator('.once')).toHaveCount(0);
  });

  test('admin password is a password field and wrong admin login is refused', async ({ page }) => {
    await openApp(page, 'admin-login');
    await page.getByLabel('E-mail', { exact: true }).fill(ADMIN.email);
    await page.getByLabel('Mot de passe', { exact: true }).fill('faux-faux');
    await page.getByRole('button', { name: 'Connexion admin' }).click();
    await expect(page.getByRole('alert')).toHaveText('Nom ou mot de passe incorrect');
  });

  test('new password: old stops working, new works, player kept; deactivated cannot log in', async ({ page, browser }) => {
    await seed(browser);
    await adminLogin(page);
    const row = page.locator('[data-player="Younès"]');
    await row.getByRole('button', { name: '🔑 nouveau mdp' }).click();
    await page.getByLabel('Nouveau mot de passe de Younès').fill('newpass2');
    await page.getByRole('button', { name: 'Valider' }).click();
    await expect(page.getByText('Nouveau mot de passe de Younès')).toBeVisible();

    const ctx = await browser.newContext();
    const pl = await ctx.newPage();
    await playerLogin(pl, 'Younes', 'secret1');
    await expect(pl.getByRole('alert')).toHaveText('Nom ou mot de passe incorrect');
    await playerLogin(pl, 'Younes', 'newpass2');
    await expect(pl.getByText('Salut Younès')).toBeVisible();
    await pl.getByRole('button', { name: 'Se déconnecter' }).click();
    // e-mail de remplacement : séparateur « . » (impossible dans un loginId)
    const logins = await (await fetch('http://127.0.0.1:8080/v1/projects/demo-pingpong/databases/(default)/documents/logins/younes', { headers: { authorization: 'Bearer owner' } })).json();
    expect(logins.fields.email.stringValue).toBe('younes.2@joueurs.pingpong');

    // L'ancien compte Auth existe encore mais son uids/* est inactif : il est rejeté.
    const r = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'younes@joueurs.pingpong', password: 'secret1', returnSecureToken: true }),
    });
    expect(r.ok).toBe(true);
    const { localId } = await r.json();
    const u = await (await fetch('http://127.0.0.1:8080/v1/projects/demo-pingpong/databases/(default)/documents/uids/' + localId,
      { headers: { authorization: 'Bearer owner' } })).json();
    expect(u.fields.active.booleanValue).toBe(false);

    // Désactivation : connexion refusée.
    await row.getByRole('button', { name: 'Désactiver' }).click();
    await expect(row.getByRole('button', { name: 'Activer' })).toBeVisible();
    // L'interface se met à jour avant l'écriture serveur : on attend l'écriture réelle.
    await expect.poll(async () => {
      const d = await (await fetch('http://127.0.0.1:8080/v1/projects/demo-pingpong/databases/(default)/documents/pub/main/players',
        { headers: { authorization: 'Bearer owner' } })).json();
      return d.documents.map((x) => x.fields.active.booleanValue);
    }).toEqual([false]);
    await playerLogin(pl, 'Younes', 'newpass2');
    await expect(pl.getByRole('alert')).toHaveText('Nom ou mot de passe incorrect');
    await ctx.close();
  });
});
