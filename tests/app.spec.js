const { test, expect } = require('@playwright/test');
const { openApp, routeFirebaseCdn, logout } = require('./helpers');
// v1.8 : le formulaire de création de joueur s'ouvre avec « ➕ Nouveau » ; les actions d'un joueur sont dans son menu « ⋯ ».
async function openCreate(page) {
  if (await page.locator('#create-player-form').isHidden()) await page.locator('#new-player-btn').click();
}
const openSheet = (page, name) => page.getByRole('button', { name: 'Options de ' + name }).click();
// v1.7 : lancement du direct « à la main » (sans tirage au sort) : p1 sert et est à gauche.
async function handStart(page) {
  await page.locator('#toss-hand').click();
  await page.locator('#first-a').click();
  await page.locator('#left-a').click();
  await page.locator('#live-go').click();
}

test('shows title and version pill', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('h1')).toContainText('PingPong');
  await expect(page.locator('.version-pill')).toHaveText(/^v2\.5 · \d{2}\/\d{2}\/\d{4}$/);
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
const FIREBASE_VERSION = /FIREBASE_VERSION = '([^']+)'/.exec(require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8'))[1];
// Lecture directe sur le serveur : un instantané local contient une estimation du horodatage serveur (en attente d'acquittement).
const serverMatches = (page, tid) => page.evaluate(async ({ id, cdn }) => {
  const F = await import(cdn + 'firebase-firestore.js');
  const D = window.PP.data;
  const snap = await F.getDocsFromServer(F.collection(D.db, 'pub', 'main', 'tournaments', id, 'matches'));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}, { id: tid, cdn: 'https://www.gstatic.com/firebasejs/' + FIREBASE_VERSION + '/' });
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
    await openCreate(page);
    await page.getByLabel('Nom', { exact: true }).fill(name);
    await page.getByLabel(/^Code/).fill(pw);
    await page.getByRole('button', { name: 'Créer le compte' }).click();
  }

  async function playerLogin(page, name, pw) {
    await openApp(page);
    await page.getByLabel('Nom', { exact: true }).fill(name);
    await page.getByLabel('Code (4 ou 5 chiffres)', { exact: true }).fill(pw);
    await page.getByRole('button', { name: /ENTRER SUR LE COURT/ }).click();
  }

  // Crée « Younès » / 1001 via l'admin, puis ouvre un contexte joueur vierge.
  async function seed(browser, name = 'Younès', pw = '1001') {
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
    await expect(page.getByLabel('Code (4 ou 5 chiffres)', { exact: true })).toHaveAttribute('type', 'password');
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
      await playerLogin(page, n, '1001');
      await expect(page.getByText('Salut Younès')).toBeVisible();
      await logout(page);
      await expect(page.getByRole('button', { name: /ENTRER SUR LE COURT/ })).toBeVisible();
    }
  });

  test('wrong password and unknown name give the same message', async ({ page, browser }) => {
    await seed(browser);
    await playerLogin(page, 'Younes', '9999');
    await expect(page.getByRole('alert')).toHaveText('Nom ou code incorrect');
    await playerLogin(page, 'Inconnu', '1001');
    await expect(page.getByRole('alert')).toHaveText('Nom ou code incorrect');
  });

  test('code that is not 4 digits is refused, no account created', async ({ page, browser }) => {
    await adminLogin(page);
    await createPlayer(page, 'Court', '123');
    await expect(page.getByRole('alert').first()).toContainText('4 ou 5 chiffres');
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
    await createPlayer(page, 'Younes', '1001');
    await expect(page.getByText('Compte de Younes créé')).toBeVisible();
    await expect(page.getByText('Younes · code 1001')).toBeVisible();
    await expect(page.getByText('Espace admin')).toBeVisible();
    await createPlayer(page, 'Younés', '1002');
    await expect(page.getByRole('alert').first()).toHaveText('Ce nom existe déjà');
    await expect(page.locator('[data-player]')).toHaveCount(1);
    await page.reload();
    await expect(page.getByText('Espace admin')).toBeVisible();
  });

  test('player credentials on the admin form end signed out on the login screen (no stale session)', async ({ page, browser }) => {
    await seed(browser);
    await openApp(page, 'admin-login');
    await page.getByLabel('E-mail', { exact: true }).fill('younes@joueurs.pingpong');
    await page.getByLabel('Mot de passe', { exact: true }).fill('1001');
    await page.getByRole('button', { name: 'Connexion admin' }).click();
    await expect(page.getByRole('alert')).toHaveText('E-mail ou mot de passe incorrect');
    await expect.poll(() => page.evaluate(() => window.PP.data.auth.currentUser)).toBeNull();
    await expect(page.locator('#hello')).toHaveCount(0);
    await expect(page.locator('#admin-login-form')).toBeVisible();
  });

  test('one-time password box can be dismissed', async ({ page }) => {
    await adminLogin(page);
    await createPlayer(page, 'Zed', '1001');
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
    await expect(page.getByRole('alert')).toHaveText('E-mail ou mot de passe incorrect');
  });

  test('new password: old stops working, new works, player kept; deactivated cannot log in', async ({ page, browser }) => {
    await seed(browser);
    await adminLogin(page);
    await openSheet(page, 'Younès');
    await page.locator('#player-sheet').getByRole('button', { name: /Nouveau code/ }).click();
    await page.getByLabel('Nouveau code de Younès').fill('2002');
    await page.getByRole('button', { name: 'Valider' }).click();
    await expect(page.getByText('Nouveau code de Younès')).toBeVisible();
    await expect(page.locator('#player-sheet')).toHaveCount(0); // le menu se ferme pour montrer le code

    const ctx = await browser.newContext();
    const pl = await ctx.newPage();
    await playerLogin(pl, 'Younes', '1001');
    await expect(pl.getByRole('alert')).toHaveText('Nom ou code incorrect');
    await playerLogin(pl, 'Younes', '2002');
    await expect(pl.getByText('Salut Younès')).toBeVisible();
    await logout(pl);
    // e-mail de remplacement : séparateur « . » (impossible dans un loginId)
    const logins = await (await fetch('http://127.0.0.1:8080/v1/projects/demo-pingpong/databases/(default)/documents/logins/younes', { headers: { authorization: 'Bearer owner' } })).json();
    expect(logins.fields.email.stringValue).toBe('younes.2@joueurs.pingpong');

    // L'ancien compte Auth existe encore mais son uids/* est inactif : il est rejeté.
    const r = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'younes@joueurs.pingpong', password: 'ppin-1001', returnSecureToken: true }),
    });
    expect(r.ok).toBe(true);
    const { localId } = await r.json();
    const u = await (await fetch('http://127.0.0.1:8080/v1/projects/demo-pingpong/databases/(default)/documents/uids/' + localId,
      { headers: { authorization: 'Bearer owner' } })).json();
    expect(u.fields.active.booleanValue).toBe(false);

    // Désactivation : connexion refusée.
    await openSheet(page, 'Younès');
    await page.getByRole('button', { name: 'Désactiver Younès' }).click();
    await expect(page.getByRole('button', { name: 'Activer Younès' })).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('[data-player="Younès"]')).toHaveClass(/off/);
    await expect(page.locator('[data-player="Younès"]')).toContainText('Inactif');
    // L'interface se met à jour avant l'écriture serveur : on attend l'écriture réelle.
    await expect.poll(async () => {
      const d = await (await fetch('http://127.0.0.1:8080/v1/projects/demo-pingpong/databases/(default)/documents/pub/main/players',
        { headers: { authorization: 'Bearer owner' } })).json();
      return d.documents.map((x) => x.fields.active.booleanValue);
    }).toEqual([false]);
    await playerLogin(pl, 'Younes', '2002');
    await expect(pl.getByRole('alert')).toHaveText('Nom ou code incorrect');
    await ctx.close();
  });

  // ---- v1.2 ----
  test('v1.2 : code à 5 chiffres accepté, connexion au pavé numérique', async ({ page, browser }) => {
    await seed(browser, 'Cinq', '24680');
    await openApp(page);
    await page.getByLabel('Nom', { exact: true }).fill('Cinq');
    for (const d of '246801') await page.locator('.keypad').getByRole('button', { name: d, exact: true }).click();
    await expect(page.locator('#login-pass')).toHaveValue('24680');
    await expect(page.locator('.pin-boxes i.on')).toHaveCount(5);
    await page.getByRole('button', { name: 'Effacer', exact: true }).click();
    await expect(page.locator('.pin-boxes i.on')).toHaveCount(4);
    await page.getByRole('button', { name: 'Tout effacer' }).click();
    await expect(page.locator('#login-pass')).toHaveValue('');
    for (const d of '9999') await page.locator('.keypad').getByRole('button', { name: d, exact: true }).click();
    await page.getByRole('button', { name: /ENTRER SUR LE COURT/ }).click();
    await expect(page.getByRole('alert')).toHaveText('Nom ou code incorrect');
    await expect(page.locator('#login-pass')).toHaveValue('');
    for (const d of '2468') await page.locator('.keypad').getByRole('button', { name: d, exact: true }).click();
    await page.locator('.keypad').getByRole('button', { name: '0', exact: true }).click();
    await page.getByRole('button', { name: /ENTRER SUR LE COURT/ }).click();
    await expect(page.getByText('Salut Cinq')).toBeVisible();
  });

  test('v1.2 : code à 6 chiffres refusé', async ({ page }) => {
    await adminLogin(page);
    await openCreate(page);
    await page.getByLabel('Nom', { exact: true }).fill('Six');
    await page.getByLabel(/^Code/).evaluate((e) => { e.removeAttribute('maxlength'); });
    await createPlayer(page, 'Six', '123456');
    await expect(page.getByRole('alert').first()).toContainText('4 ou 5 chiffres');
  });
});

// ---- Task 7 : espace admin ----
test.describe('espace admin', () => {
  test.beforeEach(async () => {
    await resetEmulators();
    await createAdminUser();
  });

  async function adminIn(page, hash = 'admin') {
    await openApp(page, 'admin-login');
    await page.getByLabel('E-mail', { exact: true }).fill(ADMIN.email);
    await page.getByLabel('Mot de passe', { exact: true }).fill(ADMIN.password);
    await page.getByRole('button', { name: 'Connexion admin' }).click();
    await expect(page.getByRole('heading', { name: 'Joueurs' })).toBeVisible();
    if (hash !== 'admin') await page.evaluate((h) => { location.hash = h; }, hash);
  }

  // Crée Joueur1..JoueurN via la couche données (l'admin est connecté dans la page).
  async function seedPlayers(page, n) {
    await page.evaluate(async (count) => {
      for (let i = 1; i <= count; i++) await window.PP.data.createPlayer('Joueur' + i, String(1000 + i));
    }, n);
  }

  // Remplit « Nouveau tournoi » : coche les n premiers joueurs.
  const addPlayer = (page, name) => page.locator('#add-player').selectOption({ label: name });
  async function fillTournament(page, { name = 'Open', format = 'pools', setsToWin = '2', n, pools, third = false, qual }) {
    await page.goto(page.url().split('#')[0] + '#admin/new');
    await page.getByLabel('Nom du tournoi').fill(name);
    await page.getByRole('radio', { name: { elim: '⚔️ Élimination directe', pools: '🔵 Poules', poolsko: '🏆 Poules + finale' }[format] }).check();
    await page.getByRole('radio', { name: setsToWin === '1' ? '1 set' : setsToWin + ' sets', exact: true }).check();
    if (format !== 'pools' && !third) await page.locator('#t-third').click();
    if (qual === 1) await page.getByRole('radio', { name: '1er seulement' }).check();
    for (let i = 1; i <= n; i++) await addPlayer(page, 'Joueur' + i);
    if (pools) for (let k = 1; k < pools; k++) await page.getByRole('button', { name: 'Plus de poules' }).click();
  }

  const tidOf = (page) => page.url().split('#admin/t/')[1];
  const matchesOf = serverMatches;

  test('pools: 10 players in 2 pools gives 20 matches todo', async ({ page }) => {
    await adminIn(page);
    await seedPlayers(page, 10);
    await fillTournament(page, { n: 10, pools: 2 });
    await expect(page.getByText('2 × 5 joueurs')).toBeVisible();
    await page.getByRole('button', { name: 'Lancer le tournoi' }).click();
    await expect(page.locator('[data-match]')).toHaveCount(20);
    const ms = await matchesOf(page, tidOf(page));
    expect(ms).toHaveLength(20);
    expect(ms.every((m) => m.status === 'todo' && m.winner === null && m.sets.length === 0 && /^[AB]\d+$/.test(m.id))).toBe(true);
    await expect(page.locator('[data-match]').getByRole('button', { name: 'Saisir' })).toHaveCount(20);
    await expect(page.locator('[data-mfilter="todo"]')).toHaveText('À jouer 20');
  });

  test('elimination: 5 players gives 3 byes already done', async ({ page }) => {
    await adminIn(page);
    await seedPlayers(page, 5);
    await fillTournament(page, { format: 'elim', n: 5 });
    await page.getByRole('button', { name: 'Lancer le tournoi' }).click();
    await expect(page.locator('[data-match]').first()).toBeVisible();
    const ms = await matchesOf(page, tidOf(page));
    expect(ms).toHaveLength(7);
    const byes = ms.filter((m) => m.bye);
    expect(byes).toHaveLength(3);
    expect(byes.every((m) => m.status === 'done' && m.winner)).toBe(true);
  });

  test('pool count is capped at n/2 and Lancer needs 2 players', async ({ page }) => {
    await adminIn(page);
    await seedPlayers(page, 5);
    await fillTournament(page, { n: 0 });
    await expect(page.getByRole('button', { name: 'Lancer le tournoi' })).toBeDisabled();
    await addPlayer(page, 'Joueur1');
    await expect(page.getByRole('button', { name: 'Lancer le tournoi' })).toBeDisabled();
    await expect(page.locator('#t-pools-max')).toHaveText('Ajoute 4 joueurs pour faire 2 poules');
    await addPlayer(page, 'Joueur2');
    await expect(page.getByRole('button', { name: 'Lancer le tournoi' })).toBeEnabled();
    for (const n of [3, 4, 5]) await addPlayer(page, 'Joueur' + n);
    await expect(page.locator('#t-pools')).toHaveText('1');
    await expect(page.getByRole('button', { name: 'Moins de poules' })).toBeDisabled();
    // v1.6 : le réglage des poules est sous la liste des joueurs, avec le maximum
    await expect(page.locator('#t-pools-max')).toHaveText('max 2 (2 joueurs mini par poule)');
    expect(await page.evaluate(() => !!(document.querySelector('#chosen-players').compareDocumentPosition(document.querySelector('#pool-field')) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
    await page.getByRole('button', { name: 'Plus de poules' }).click();
    await expect(page.locator('#t-pools')).toHaveText('2');
    await expect(page.getByRole('button', { name: 'Plus de poules' })).toBeDisabled();
    await page.getByRole('radio', { name: '⚔️ Élimination directe' }).check();
    await expect(page.locator('#pool-field')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Lancer le tournoi' })).toBeEnabled();
  });

  // v2.0 : les matchs sont rangés dans « À jouer » et « Joués » ; on ouvre l'onglet où se trouve le match.
  const tab = (page, id) => page.locator('[data-mfilter="' + id + '"]').click();
  async function showMatch(page, mid) {
    const row = page.locator('[data-match="' + mid + '"]');
    await expect(async () => {
      if (await row.count()) return;
      await tab(page, 'todo');
      if (!(await row.count())) await tab(page, 'done');
      expect(await row.count()).toBe(1);
    }).toPass();
    return row;
  }
  const expectDone = async (page, mid) => { await tab(page, 'done'); await expect(page.locator('[data-match="' + mid + '"] .pill')).toHaveText('Confirmé'); };
  const expectTodo = async (page, mid) => { await tab(page, 'todo'); await expect(page.locator('[data-match="' + mid + '"]')).toBeVisible(); };

  async function setScore(page, mid, sets, { closes = true } = {}) {
    const row = await showMatch(page, mid);
    // L'enregistrement précédent peut ne pas être encore acquitté : le formulaire est alors encore ouvert, et un clic le fermerait.
    const edit = row.getByRole('button', { name: /^(Corriger|Saisir)$/ });
    await expect(edit).toHaveAttribute('aria-expanded', 'false');
    await edit.click();
    for (let i = 0; i < sets.length; i++) {
      await row.locator('[data-set="' + (i + 1) + '"][data-side="a"]').fill(String(sets[i][0]));
      await row.locator('[data-set="' + (i + 1) + '"][data-side="b"]').fill(String(sets[i][1]));
    }
    await row.getByRole('button', { name: 'Enregistrer' }).click();
    // Le formulaire se ferme une fois l'enregistrement acquitté par le serveur.
    if (closes) await expect(row.locator('form')).toHaveCount(0);
  }

  test('v1.3 : carte de match — vainqueur 🏆, cases par set, filtres et progression', async ({ page }) => {
    await adminIn(page);
    await seedPlayers(page, 3);
    await fillTournament(page, { n: 3 });
    await page.getByRole('button', { name: 'Lancer le tournoi' }).click();
    await expect(page.locator('[data-match]')).toHaveCount(3);
    await expect(page.locator('#progress-text')).toHaveText('0 match joué sur 3');
    const mid = await page.locator('[data-match]').first().getAttribute('data-match');
    const row = page.locator('[data-match="' + mid + '"]');
    await expect(row.getByRole('button', { name: 'Saisir' })).toBeVisible();
    await setScore(page, mid, [[11, 8], [7, 11], [6, 11]]);
    // le match joué quitte « À jouer »
    await expect(row).toHaveCount(0);
    await tab(page, 'done');
    await expect(row.locator('.sb-row.w')).toHaveAttribute('data-side', 'b');
    await expect(row.locator('.sb-row.w .cup')).toBeVisible();
    await expect(row.locator('.sb-row.l')).toHaveAttribute('data-side', 'a');
    await expect(row.locator('.sb-row.w .sb-s.win')).toHaveCount(2);
    await expect(row.locator('.sb-row.w .sb-t')).toHaveText('2');
    await expect(row.locator('.sb-row.l .sb-t')).toHaveText('1');
    await expect(row.getByRole('button', { name: 'Corriger' })).toBeVisible();
    await expect(page.locator('#progress-text')).toHaveText('1 match joué sur 3');
    await page.locator('#match-filter').getByRole('button', { name: /^Joués/ }).click();
    await expect(page.locator('[data-match]')).toHaveCount(1);
    await page.locator('#match-filter').getByRole('button', { name: /^À jouer/ }).click();
    await expect(page.locator('[data-match]')).toHaveCount(2);
    await page.locator('#match-filter').getByRole('button', { name: 'Classement' }).click();
    await expect(page.locator('#tournament-section [data-standing]')).toHaveCount(3);
  });


  test('admin correction changing a winner resets downstream match with the new player', async ({ page }) => {
    await adminIn(page);
    await seedPlayers(page, 4);
    await fillTournament(page, { format: 'elim', n: 4 });
    await page.getByRole('button', { name: 'Lancer le tournoi' }).click();
    await expect(page.locator('[data-match]')).toHaveCount(3);
    const tid = tidOf(page);
    await setScore(page, 'r1s0', [[11, 5], [11, 7]]);
    await expectDone(page, 'r1s0');
    await setScore(page, 'r1s1', [[11, 5], [11, 7]]);
    await expectDone(page, 'r1s1');
    await setScore(page, 'r2s0', [[11, 1], [11, 1]]);
    await expectDone(page, 'r2s0');
    let ms = Object.fromEntries((await matchesOf(page, tid)).map((m) => [m.id, m]));
    const oldWinner = ms.r1s0.winner;
    expect(ms.r1s0.winner).toBe(ms.r1s0.p1);
    expect(ms.r2s0.p1).toBe(oldWinner);
    expect(ms.r2s0.status).toBe('done');
    const messages = [];
    page.on('dialog', (d) => { messages.push(d.message()); d.accept(); });
    await setScore(page, 'r1s0', [[5, 11], [7, 11]]);
    await expectTodo(page, 'r2s0');
    expect(messages).toEqual(['Le vainqueur change : les matchs suivants seront remis à jouer']);
    ms = Object.fromEntries((await matchesOf(page, tid)).map((m) => [m.id, m]));
    expect(ms.r1s0.winner).toBe(ms.r1s0.p2);
    expect(ms.r2s0).toMatchObject({ p1: ms.r1s0.p2, p2: ms.r1s1.winner, status: 'todo', winner: null, sets: [], enteredBy: null });
    expect(ms.r2s0.confirmedAt).toBeUndefined();
  });

  test('admin confirms a todo elim match directly: winner advances; invalid score is refused', async ({ page }) => {
    await adminIn(page);
    await seedPlayers(page, 4);
    await fillTournament(page, { format: 'elim', n: 4 });
    await page.getByRole('button', { name: 'Lancer le tournoi' }).click();
    await expect(page.locator('[data-match]')).toHaveCount(3);
    await setScore(page, 'r1s0', [[11, 10], [11, 7]], { closes: false });
    await expect(page.getByText(/2 points d.écart/)).toBeVisible();
    await page.locator('[data-match="r1s0"]').getByRole('button', { name: 'Annuler' }).click();
    await setScore(page, 'r1s0', [[11, 9], [11, 7]]);
    await expectDone(page, 'r1s0');
    const ms = Object.fromEntries((await matchesOf(page, tidOf(page))).map((m) => [m.id, m]));
    expect(ms.r2s0.p1).toBe(ms.r1s0.p1);
    await expect.poll(async () => (await matchesOf(page, tidOf(page))).find((m) => m.id === 'r1s0').confirmedAt).toBeTruthy();
    expect(ms.r1s0.enteredBy).toBeNull();
  });

  test('close tournament, list shows it', async ({ page }) => {
    await adminIn(page);
    await seedPlayers(page, 2);
    await fillTournament(page, { name: 'Finale', n: 2 });
    await page.getByRole('button', { name: 'Lancer le tournoi' }).click();
    const messages = [];
    page.once('dialog', (d) => { messages.push(d.message()); d.dismiss(); });
    await page.getByRole('button', { name: 'Options du tournoi' }).click(); // v2.0 : menu « ⋯ »
    await page.getByRole('button', { name: 'Clôturer le tournoi' }).click();
    await expect.poll(() => messages.length).toBe(1);
    await expect(page.getByRole('button', { name: 'Clôturer le tournoi' })).toHaveCount(1);
    page.once('dialog', (d) => { messages.push(d.message()); d.accept(); });
    await page.getByRole('button', { name: 'Clôturer le tournoi' }).click();
    await expect(page.locator('#tournament-section .pill.done')).toHaveText('Terminé');
    await page.getByRole('button', { name: 'Options du tournoi' }).click();
    await expect(page.locator('#delete-tournament')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Clôturer le tournoi' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('#tournament-sheet')).toHaveCount(0);
    expect(messages).toEqual(Array(2).fill('Des matchs ne sont pas terminés : ils ne compteront pas. Clôturer quand même ?'));
    await page.getByRole('link', { name: 'Tournois' }).click();
    // v1.7 : filtre par statut, « En cours » par défaut
    await expect(page.locator('[data-tfilter="live"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('link', { name: /Finale/ })).toHaveCount(0);
    await expect(page.locator('#tournaments-list')).toHaveText('Aucun tournoi en cours.');
    await page.locator('[data-tfilter="done"]').click();
    await expect(page.locator('[data-tfilter="done"]')).toHaveText('Terminés · 1');
    await expect(page.getByRole('link', { name: /Finale/ })).toContainText('Terminé');
    await page.locator('[data-tfilter="all"]').click();
    await expect(page.locator('#tournaments-list .tcard')).toHaveCount(1);
  });

  test('rename player: uniqueness check and login-name note', async ({ page }) => {
    await adminIn(page);
    await seedPlayers(page, 2);
    const sheet = page.locator('#player-sheet');
    await openSheet(page, 'Joueur1');
    await sheet.getByRole('button', { name: /Renommer/ }).click();
    await sheet.getByLabel('Nouveau nom de Joueur1').fill('joueur 2');
    await sheet.getByRole('button', { name: 'Enregistrer le nom' }).click();
    await expect(sheet.getByText('Ce nom existe déjà')).toBeVisible();
    await sheet.getByLabel('Nouveau nom de Joueur1').fill('Zoé');
    await sheet.getByRole('button', { name: 'Enregistrer le nom' }).click();
    await expect(page.locator('[data-player="Zoé"]')).toBeVisible();
    await expect(page.locator('#rename-note')).toHaveText('Le nom de connexion reste joueur1');
    await expect(sheet.locator('.sh-title')).toHaveText('Zoé');
    await page.locator('#sheet-close').click();
    await openSheet(page, 'Joueur2');
    await expect(page.locator('#rename-note')).toHaveText('');
  });

  const byIdOf = async (page, tid) => Object.fromEntries((await matchesOf(page, tid)).map((m) => [m.id, m]));
  const WIN = [[11, 5], [11, 7]]; // p1 gagne
  const LOSE = [[5, 11], [7, 11]]; // p2 gagne

  test('same-winner correction keeps confirmedAt and leaves the next round intact', async ({ page }) => {
    await adminIn(page);
    await seedPlayers(page, 4);
    await fillTournament(page, { format: 'elim', n: 4 });
    await page.getByRole('button', { name: 'Lancer le tournoi' }).click();
    await expect(page.locator('[data-match]')).toHaveCount(3);
    const tid = tidOf(page);
    for (const id of ['r1s0', 'r1s1', 'r2s0']) {
      await setScore(page, id, WIN);
      await expectDone(page, id);
    }
    await expect.poll(async () => (await byIdOf(page, tid)).r2s0.confirmedAt).toBeTruthy();
    const before = await byIdOf(page, tid);
    expect(before.r1s0.confirmedAt).toBeTruthy();
    await setScore(page, 'r1s0', [[11, 3], [11, 2]]);
    await expect(page.locator('[data-match="r1s0"] .score')).toHaveText('11-3 · 11-2');
    const after = await byIdOf(page, tid);
    expect(after.r1s0.sets).toEqual([{ a: 11, b: 3 }, { a: 11, b: 2 }]);
    expect(JSON.stringify(after.r1s0.confirmedAt)).toBe(JSON.stringify(before.r1s0.confirmedAt));
    expect(after.r2s0).toEqual(before.r2s0);
  });

  test('8 players: changing a winner who already advanced two rounds resets r2 and r3', async ({ page }) => {
    await adminIn(page);
    await seedPlayers(page, 8);
    await fillTournament(page, { format: 'elim', n: 8 });
    await page.getByRole('button', { name: 'Lancer le tournoi' }).click();
    await expect(page.locator('[data-match]')).toHaveCount(7);
    const tid = tidOf(page);
    for (const id of ['r1s0', 'r1s1', 'r1s2', 'r1s3', 'r2s0', 'r2s1', 'r3s0']) {
      await setScore(page, id, WIN);
      await expectDone(page, id);
    }
    let ms = await byIdOf(page, tid);
    const oldW = ms.r1s0.winner;
    expect(ms.r3s0.p1).toBe(oldW);
    const messages = [];
    page.on('dialog', (d) => { messages.push(d.message()); d.accept(); });
    await setScore(page, 'r1s0', LOSE);
    await expectTodo(page, 'r3s0');
    expect(messages).toHaveLength(1);
    ms = await byIdOf(page, tid);
    const newW = ms.r1s0.p2;
    expect(ms.r1s0.winner).toBe(newW);
    expect(ms.r2s0).toMatchObject({ p1: newW, p2: ms.r1s1.winner, status: 'todo', winner: null, sets: [] });
    expect(ms.r3s0).toMatchObject({ p1: null, p2: ms.r2s1.winner, status: 'todo', winner: null, sets: [], enteredBy: null });
    expect(ms.r2s0.confirmedAt).toBeUndefined();
    expect(ms.r3s0.confirmedAt).toBeUndefined();
    expect(ms.r2s1.status).toBe('done');
    expect(ms.r2s1.confirmedAt).toBeTruthy();
  });

  test('bye-fed slot is untouched and a swap into a todo next match is silent', async ({ page }) => {
    await adminIn(page);
    await seedPlayers(page, 5);
    await fillTournament(page, { format: 'elim', n: 5 });
    await page.getByRole('button', { name: 'Lancer le tournoi' }).click();
    await expect(page.locator('[data-match]')).toHaveCount(4);
    const tid = tidOf(page);
    let ms = await byIdOf(page, tid);
    const real = Object.values(ms).find((m) => m.round === 1 && !m.bye);
    const nx = 'r2s' + Math.floor(real.slot / 2);
    const mySide = real.slot % 2 === 0 ? 'p1' : 'p2', otherSide = mySide === 'p1' ? 'p2' : 'p1';
    const byeFed = ms[nx][otherSide];
    expect(byeFed).toBeTruthy();
    const messages = [];
    page.on('dialog', (d) => { messages.push(d.message()); d.accept(); });
    await setScore(page, real.id, WIN);
    await expectDone(page, real.id);
    await setScore(page, real.id, LOSE);
    await expectDone(page, real.id);
    await expect.poll(async () => (await byIdOf(page, tid))[nx][mySide]).toBe(real.p2);
    ms = await byIdOf(page, tid);
    expect(ms[nx][otherSide]).toBe(byeFed);
    expect(ms[nx].status).toBe('todo');
    expect(messages).toEqual([]);
  });

  test('dismissing the confirm leaves everything unchanged and shows an error', async ({ page }) => {
    await adminIn(page);
    await seedPlayers(page, 4);
    await fillTournament(page, { format: 'elim', n: 4 });
    await page.getByRole('button', { name: 'Lancer le tournoi' }).click();
    await expect(page.locator('[data-match]')).toHaveCount(3);
    const tid = tidOf(page);
    for (const id of ['r1s0', 'r1s1', 'r2s0']) {
      await setScore(page, id, WIN);
      await expectDone(page, id);
    }
    await expect.poll(async () => (await byIdOf(page, tid)).r2s0.confirmedAt).toBeTruthy();
    const before = await byIdOf(page, tid);
    page.on('dialog', (d) => d.dismiss());
    await setScore(page, 'r1s0', LOSE, { closes: false });
    await expect(page.locator('[data-match="r1s0"]').getByText('Correction annulée')).toBeVisible();
    expect(await byIdOf(page, tid)).toEqual(before);
  });

  test('v1.5 : joueurs ajoutés un par un depuis la liste A→Z, ✕ pour retirer, Tout ajouter', async ({ page }) => {
    await adminIn(page);
    await seedPlayers(page, 3);
    await page.goto(page.url().split('#')[0] + '#admin/new');
    const opts = page.locator('#add-player option');
    await expect(opts).toHaveText(['➕ Ajouter un joueur', 'Joueur1', 'Joueur2', 'Joueur3']);
    await addPlayer(page, 'Joueur2');
    await expect(page.locator('[data-chosen]')).toHaveCount(1);
    await expect(opts).toHaveText(['➕ Ajouter un joueur', 'Joueur1', 'Joueur3']);
    await page.getByRole('button', { name: 'Retirer Joueur2' }).click();
    await expect(page.locator('[data-chosen]')).toHaveCount(0);
    const toggle = page.locator('#all-players');
    await expect(toggle).toHaveText('Tout ajouter');
    await toggle.click();
    await expect(page.locator('[data-chosen]')).toHaveCount(3);
    await expect(toggle).toHaveText('Tout retirer');
    await toggle.click();
    await expect(page.locator('[data-chosen]')).toHaveCount(0);
  });

  test('a tournament over 499 matches is refused', async ({ page }) => {
    await adminIn(page);
    const msg = await page.evaluate(async () => {
      const ids = Array.from({ length: 33 }, (_, i) => 'p' + i); // 1 poule de 33 : 528 matchs
      try { await window.PP.data.launchTournament({ name: 'Géant', date: '2026-01-01', format: 'pools', setsToWin: 2, playerIds: ids, poolCount: 1 }); return null; }
      catch (e) { return e.message; }
    });
    expect(msg).toBe('Trop de matchs pour un seul tournoi (max 499)');
  });

  test('logout button and nav', async ({ page }) => {
    await adminIn(page);
    await expect(page.getByRole('link', { name: 'Nouveau tournoi' })).toBeVisible();
    await page.locator('#account-btn').click();
    await page.getByRole('button', { name: 'Se connecter en joueur' }).click();
    await expect(page.getByRole('button', { name: /ENTRER SUR LE COURT/ })).toBeVisible();
  });
});

// ---- Task 9 : hors ligne et écran d'accueil iPhone ----
test.describe('hors ligne et écran d’accueil', () => {
  const fs = require('fs');
  const path = require('path');
  const root = path.join(__dirname, '..');

  test('APP_VERSION / APP_DATE and CACHE_NAME stay in sync', async () => {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
    const version = /APP_VERSION = '([^']+)'/.exec(html)[1];
    const [, dd, mm, yyyy] = /APP_DATE = '(\d{2})\/(\d{2})\/(\d{4})'/.exec(html);
    expect(/CACHE_NAME = '([^']+)'/.exec(sw)[1]).toBe('pingpong-v' + version + '-' + yyyy + mm + dd);
    expect(/FIREBASE_VERSION = '([^']+)'/.exec(sw)[1]).toBe(/FIREBASE_VERSION = '([^']+)'/.exec(html)[1]);
  });

  test('home screen metas and 180x180 apple-touch-icon', async ({ page }) => {
    await openApp(page);
    const meta = (n) => page.locator('meta[name="' + n + '"]').getAttribute('content');
    expect(await meta('apple-mobile-web-app-capable')).toBe('yes');
    expect(await meta('apple-mobile-web-app-status-bar-style')).toBe('black-translucent');
    expect(await meta('apple-mobile-web-app-title')).toBe('PingPong');
    expect(await meta('theme-color')).toBe('#070b14');
    expect(await meta('viewport')).toContain('viewport-fit=cover');
    const href = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
    expect(href).toMatch(/^data:image\/png;base64,/);
    const png = Buffer.from(href.split(',')[1], 'base64');
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([180, 180]);
    await expect(page.locator('header svg.logo use')).toHaveAttribute('href', '#pp-icon');
  });

  test('offline banner follows navigator.onLine', async ({ page, context }) => {
    await openApp(page);
    await expect(page.locator('#offline-banner')).toBeHidden();
    await context.setOffline(true);
    await expect(page.locator('#offline-banner')).toHaveText('Hors ligne');
    await expect(page.locator('#offline-banner')).toBeVisible();
    await context.setOffline(false);
    await expect(page.locator('#offline-banner')).toBeHidden();
  });

  const expectedCache = (() => {
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'sw.js'), 'utf8');
    return /const CACHE_NAME = '([^']+)'/.exec(src)[1];
  })();

  test('second visit offline: the app shell loads from the service worker cache with the banner', async ({ browser }) => {
    const ctx = await browser.newContext({ serviceWorkers: 'allow' });
    const page = await ctx.newPage();
    await openApp(page, '', { sw: true });
    await page.evaluate(() => navigator.serviceWorker.ready);
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    const keys = await page.evaluate(() => caches.keys());
    expect(keys).toEqual([expectedCache]);
    const cached = await page.evaluate(async (n) => (await (await caches.open(n)).keys()).map((r) => r.url), expectedCache);
    expect(cached.some((u) => u.endsWith('/index.html'))).toBe(true);
    expect(cached.filter((u) => u.startsWith('https://www.gstatic.com/firebasejs/')).length).toBe(3);
    await ctx.setOffline(true);
    await page.reload();
    await expect(page.locator('h1')).toContainText('PingPong');
    await expect(page.locator('#offline-banner')).toBeVisible();
    await expect(page.locator('.credit')).toHaveText('Développé par Younes Bouchta');
    await expect(page.getByRole('button', { name: /ENTRER SUR LE COURT/ })).toBeVisible();
    await ctx.close();
  });

  test('navigations are network-first: a changed index.html shows on reload; offline still works; update banner', async ({ browser }) => {
    const ctx = await browser.newContext({ serviceWorkers: 'allow' });
    const page = await ctx.newPage();
    await openApp(page, '', { sw: true });
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    // le serveur change : la page contient maintenant un marqueur
    let serveNew = true;
    await ctx.route(/\/index\.html/, async (route) => {
      if (!serveNew) return route.fallback();
      const res = await route.fetch();
      await route.fulfill({ response: res, body: (await res.text()).replace('</body>', '<p id="marker-v2">v2</p></body>') });
    });
    await page.reload();
    await expect(page.locator('#marker-v2')).toHaveCount(1);
    // hors ligne : la dernière version reçue est servie depuis le cache
    serveNew = false;
    await ctx.setOffline(true);
    await page.reload();
    await expect(page.locator('#marker-v2')).toHaveCount(1);
    await expect(page.locator('h1')).toContainText('PingPong');
    await ctx.setOffline(false);
    // nouveau sw.js : bandeau non bloquant, pas de rechargement automatique
    await page.evaluate(() => { window.__noReload = true; });
    // nouveau sw.js (octets différents) : le serveur statique lit le fichier à chaque requête
    const swPath = require('path').join(__dirname, '..', 'sw.js');
    const swOriginal = require('fs').readFileSync(swPath, 'utf8');
    try {
      require('fs').writeFileSync(swPath, swOriginal + '\n// test: nouvelle version\n');
      await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration()).update(); });
      await expect(page.locator('#update-banner')).toContainText('Nouvelle version disponible');
      expect(await page.evaluate(() => window.__noReload)).toBe(true);
    } finally {
      require('fs').writeFileSync(swPath, swOriginal);
    }
    await ctx.close();
  });

  test('opened at the scope root: offline fallback serves the latest online content', async ({ browser }) => {
    const ctx = await browser.newContext({ serviceWorkers: 'allow' });
    const page = await ctx.newPage();
    await routeFirebaseCdn(ctx);
    await page.goto('/?emulator=1');
    await expect(page.locator('h1')).toContainText('PingPong');
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    const rootRe = /\/(index\.html)?(\?|$)/;
    await ctx.route(rootRe, async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, body: (await res.text()).replace('</body>', '<p id="marker-root">root</p></body>') });
    });
    await page.reload();
    await expect(page.locator('#marker-root')).toHaveCount(1);
    await ctx.unroute(rootRe);
    await ctx.setOffline(true);
    await page.reload();
    await expect(page.locator('#marker-root')).toHaveCount(1);
    await ctx.close();
  });

  test('network timeout falls back to the cache (~3 s)', async ({ browser }) => {
    const ctx = await browser.newContext({ serviceWorkers: 'allow' });
    const page = await ctx.newPage();
    await openApp(page, '', { sw: true });
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await ctx.route(/\/index\.html/, async (route) => {
      await new Promise((r) => setTimeout(r, 8000));
      await route.abort().catch(() => {});
    });
    const t0 = Date.now();
    await page.reload();
    await expect(page.locator('h1')).toContainText('PingPong');
    expect(Date.now() - t0).toBeLessThan(7000);
    await ctx.close();
  });
});

// ---- Task 8 : espace joueur et affichage public ----
test.describe('espace joueur', () => {
  test.beforeEach(async () => {
    await resetEmulators();
    await createAdminUser();
  });

  // Admin : crée Joueur1..N (mot de passe « 100N ») et lance un tournoi. Retourne { tid, names, matches }.
  async function setup(browser, { n, format = 'pools', setsToWin = 3, poolCount = 1 }) {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await openApp(page, 'admin-login');
    await page.getByLabel('E-mail', { exact: true }).fill(ADMIN.email);
    await page.getByLabel('Mot de passe', { exact: true }).fill(ADMIN.password);
    await page.getByRole('button', { name: 'Connexion admin' }).click();
    await expect(page.getByRole('heading', { name: 'Joueurs' })).toBeVisible();
    const out = await page.evaluate(async ({ n, format, setsToWin, poolCount }) => {
      const D = window.PP.data;
      for (let i = 1; i <= n; i++) await D.createPlayer('Joueur' + i, String(1000 + i));
      const players = await new Promise((res) => { const un = D.watchPlayers((p) => { un(); res(p); }); });
      const tid = await D.launchTournament({ name: 'Open', date: '2026-12-13', format, setsToWin,
        playerIds: players.map((p) => p.id), poolCount: format === 'pools' ? poolCount : undefined });
      const matches = await new Promise((res) => { const un = D.watchMatches(tid, (m) => { un(); res(m); }); });
      return { tid, names: Object.fromEntries(players.map((p) => [p.id, p.name])), matches };
    }, { n, format, setsToWin, poolCount });
    await ctx.close();
    return out;
  }

  async function playerPage(browser, name) {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await openApp(page);
    await page.getByLabel('Nom', { exact: true }).fill(name);
    await page.getByLabel('Code (4 ou 5 chiffres)', { exact: true }).fill(String(1000 + Number(name.replace('Joueur', ''))));
    await page.getByRole('button', { name: /ENTRER SUR LE COURT/ }).click();
    await expect(page.locator('#hello')).toContainText(name);
    return page;
  }

  async function adminLogin(page) {
    await openApp(page, 'admin-login');
    await page.getByLabel('E-mail', { exact: true }).fill(ADMIN.email);
    await page.getByLabel('Mot de passe', { exact: true }).fill(ADMIN.password);
    await page.getByRole('button', { name: 'Connexion admin' }).click();
    await expect(page.getByRole('heading', { name: 'Joueurs' })).toBeVisible();
  }

  const goto = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash);
  const fillSets = async (page, sets) => {
    for (let i = 0; i < sets.length; i++) {
      if (i >= 3 && !(await page.locator('[data-set="' + (i + 1) + '"][data-side="a"]').count())) {
        await page.getByRole('button', { name: '+ set' }).click();
      }
      await page.locator('[data-set="' + (i + 1) + '"][data-side="a"]').fill(String(sets[i][0]));
      await page.locator('[data-set="' + (i + 1) + '"][data-side="b"]').fill(String(sets[i][1]));
    }
  };
  const matchesOfTid = serverMatches;

  test('enter, pending/to-confirm, confirm updates standings live, contest resets', async ({ browser }) => {
    const { tid, names, matches } = await setup(browser, { n: 2 });
    const m = matches[0];
    const A = names[m.p1], B = names[m.p2];
    const pa = await playerPage(browser, A);
    const pb = await playerPage(browser, B);
    // A regarde le classement du tournoi pendant que B confirme
    await goto(pa, 't/' + tid);
    await expect(pa.locator('[data-standing]')).toHaveCount(2);
    await goto(pa, 't/' + tid + '/m/' + m.id);
    await fillSets(pa, [[11, 8], [9, 11], [11, 6], [11, 5]]);
    await pa.getByRole('button', { name: 'Envoyer' }).click();
    await expect(pa.locator('#pending-note')).toHaveText('En attente de ' + B);
    await goto(pb, 't/' + tid + '/m/' + m.id);
    await expect(pb.getByText('À confirmer', { exact: true })).toBeVisible();
    await expect(pb.getByRole('button', { name: /Confirmer/ })).toBeVisible();
    // contester : retour « à jouer »
    await pb.getByRole('button', { name: /Contester/ }).click();
    await expect(pb.locator('[data-set="1"][data-side="a"]')).toBeVisible();
    const afterContest = (await matchesOfTid(pb, tid))[0];
    expect(afterContest).toMatchObject({ status: 'todo', sets: [], winner: null, enteredBy: null });
    // A ressaisit, B confirme
    await expect(pa.locator('[data-set="1"][data-side="a"]')).toBeVisible();
    await fillSets(pa, [[11, 8], [9, 11], [11, 6], [11, 5]]);
    await pa.getByRole('button', { name: 'Envoyer' }).click();
    await expect(pa.locator('#pending-note')).toBeVisible();
    await expect(pb.getByRole('button', { name: /Confirmer/ })).toBeVisible();
    await goto(pa, 't/' + tid);
    await pb.getByRole('button', { name: /Confirmer/ }).click();
    await expect(pb.getByText('Confirmé', { exact: true })).toBeVisible();
    await expect(pa.locator('[data-standing="' + A + '"] td.v')).toHaveText('1');
    await expect(pa.locator('[data-standing="' + A + '"] td.l')).toHaveText('0');
    await expect(pa.locator('[data-standing]').first()).toHaveAttribute('data-standing', A);
    // classement général : tournoi à 2 joueurs, compté comme un amical depuis la v2.3 (50 %) : 500 + 3 / 500 - 2,5
    await goto(pa, 'general');
    // v2.4 : pas encore classés après 1 match ; les points se lisent sur la fiche.
    await expect(pa.locator('[data-general]')).toHaveCount(0);
    await expect(pa.getByRole('link', { name: /Comment ça marche/ })).toHaveAttribute('href', '#regles');
    for (const [who, pts] of [[A, '503 pts'], [B, '497,5 pts']]) {
      await expect(pa.locator('[data-unranked="' + who + '"]')).toContainText('1/3');
      await pa.locator('[data-unranked="' + who + '"]').click();
      await expect(pa.locator('#player-card .hero')).toContainText(who);
      await expect(pa.locator('#player-card .hero')).toContainText(pts);
      await goto(pa, 'general');
    }
  });

  test('offline score is synced', async ({ browser }) => {
    const { tid, names, matches } = await setup(browser, { n: 2 });
    const m = matches[0];
    const A = names[m.p1];
    const ctx = await browser.newContext();
    const pa = await ctx.newPage();
    await openApp(pa);
    await pa.getByLabel('Nom', { exact: true }).fill(A);
    await pa.getByLabel('Code (4 ou 5 chiffres)', { exact: true }).fill(String(1000 + Number(A.replace('Joueur', ''))));
    await pa.getByRole('button', { name: /ENTRER SUR LE COURT/ }).click();
    await expect(pa.locator('#hello')).toContainText(A);
    await goto(pa, 't/' + tid + '/m/' + m.id);
    await expect(pa.locator('[data-set="1"][data-side="a"]')).toBeVisible();
    const writes = [];
    pa.on('request', (r) => { if (r.method() === 'POST' && /Firestore\/Write\/channel/.test(r.url()) && /pending/.test(r.postData() || '')) writes.push(r.url()); });
    await ctx.setOffline(true);
    await expect(pa.locator('#offline-banner')).toBeVisible();
    await expect(pa.locator('#offline-send-note')).toHaveText('Hors ligne : envoi dès le retour du réseau');
    await fillSets(pa, [[11, 8], [11, 6], [11, 5]]);
    await pa.getByRole('button', { name: 'Envoyer' }).click();
    // hors ligne : rien n'est parti, le serveur voit toujours le match « à jouer »
    expect(writes).toHaveLength(0);
    const admin = await browser.newContext();
    const ap = await admin.newPage();
    await adminLogin(ap);
    // lecture admin directe sur le serveur (jamais depuis le cache local)
    const serverMatch = () => ap.evaluate(async ({ tid, mid, cdn }) => {
      const F = await import(cdn + 'firebase-firestore.js');
      return (await F.getDocFromServer(F.doc(window.PP.data.db, 'pub', 'main', 'tournaments', tid, 'matches', mid))).data();
    }, { tid, mid: m.id, cdn: 'https://www.gstatic.com/firebasejs/' + FIREBASE_VERSION + '/' });
    expect(await serverMatch()).toMatchObject({ status: 'todo', enteredBy: null });
    await ctx.setOffline(false);
    await expect(pa.locator('#pending-note')).toHaveText(/En attente de/);
    await expect(pa.locator('#score-error')).toHaveCount(0);
    await expect.poll(async () => (await serverMatch()).status, { timeout: 20000 }).toBe('pending');
    const after = await serverMatch();
    expect(after).toMatchObject({ status: 'pending', enteredBy: m.p1, winner: m.p1, sets: [{ a: 11, b: 8 }, { a: 11, b: 6 }, { a: 11, b: 5 }] });
    // une seule écriture du score (pas de doublon au retour du réseau)
    expect(writes.length).toBe(1);
    await admin.close();
    await ctx.close();
  });

  test('no Saisir button on matches of other players; nav links', async ({ browser }) => {
    const { tid, names } = await setup(browser, { n: 3 });
    const p = await playerPage(browser, 'Joueur1');
    await goto(p, 't/' + tid);
    await p.getByRole('button', { name: 'Matchs' }).click();
    await expect(p.locator('[data-match]')).toHaveCount(3);
    await expect(p.getByRole('link', { name: 'Saisir' })).toHaveCount(2);
    for (const [label, href] of [['Accueil', '#home'], ['Matchs', '#matchs'], ['Tournoi', '#t/' + tid], ['Classement', '#general']]) {
      await expect(p.locator('nav.bottom').getByRole('link', { name: label })).toHaveAttribute('href', href);
    }
    // v2.0 : les règles sont dans le menu du compte (bouton rond en haut à droite)
    await p.locator('#account-btn').click();
    await expect(p.locator('#account-rules')).toHaveAttribute('href', '#regles');
    await p.keyboard.press('Escape');
    // saisie directe sur le match d'autres joueurs : pas de formulaire
    const other = (await matchesOfTid(p, tid)).find((m) => ![m.p1, m.p2].includes(Object.keys(names).find((k) => names[k] === 'Joueur1')));
    await goto(p, 't/' + tid + '/m/' + other.id);
    await expect(p.locator('[data-set="1"][data-side="a"]')).toHaveCount(0);
  });

  test('closed tournament: pending score has no Confirmer/Contester', async ({ browser }) => {
    const { tid, names, matches } = await setup(browser, { n: 2 });
    const m = matches[0];
    const pa = await playerPage(browser, names[m.p1]);
    const pb = await playerPage(browser, names[m.p2]);
    await goto(pa, 't/' + tid + '/m/' + m.id);
    await fillSets(pa, [[11, 8], [11, 6], [11, 5]]);
    await pa.getByRole('button', { name: 'Envoyer' }).click();
    await expect(pa.locator('#pending-note')).toBeVisible();
    await goto(pb, 't/' + tid + '/m/' + m.id);
    await expect(pb.getByRole('button', { name: /Confirmer/ })).toBeVisible();
    const ctx = await browser.newContext();
    const admin = await ctx.newPage();
    await adminLogin(admin);
    await admin.evaluate((id) => window.PP.data.closeTournament(id), tid);
    await ctx.close();
    await expect(pb.locator('#closed-note')).toBeVisible();
    await expect(pb.getByRole('button', { name: /Confirmer|Contester/ })).toHaveCount(0);
  });

  test('admin sees a back link to #admin on #general', async ({ browser }) => {
    const ctx = await browser.newContext();
    const admin = await ctx.newPage();
    await adminLogin(admin);
    await goto(admin, 'general');
    await expect(admin.locator('#back-admin')).toHaveAttribute('href', '#admin');
    await ctx.close();
  });

  test('confirming the final of a 4-player bracket: no next match, no error', async ({ browser }) => {
    const { tid, names, matches } = await setup(browser, { n: 4, format: 'elim', setsToWin: 2 });
    const play = async (mid) => {
      const read = async () => (await matchesOfTid(await anyPage, tid)).find((x) => x.id === mid);
      await expect.poll(async () => { const x = await read(); return !!(x.p1 && x.p2); }).toBe(true);
      const mm = await read();
      const pa = await playerPage(browser, names[mm.p1]);
      const pb = await playerPage(browser, names[mm.p2]);
      await goto(pa, 't/' + tid + '/m/' + mid);
      await fillSets(pa, [[11, 5], [11, 7]]);
      await pa.getByRole('button', { name: 'Envoyer' }).click();
      await expect(pa.locator('#pending-note')).toBeVisible();
      await goto(pb, 't/' + tid + '/m/' + mid);
      await pb.getByRole('button', { name: /Confirmer/ }).click();
      await expect(pb.getByText('Confirmé', { exact: true })).toBeVisible();
      return pb;
    };
    const anyPage = (async () => { const c = await browser.newContext(); const p = await c.newPage(); await openApp(p, 'public'); await p.waitForFunction(() => window.PP && window.PP.data && window.PP.data.watchMatches); return p; })();
    await play('r1s0');
    await play('r1s1');
    const pb = await play('r2s0');
    await expect(pb.locator('#score-error')).toHaveCount(0);
    const finRead = async () => (await matchesOfTid(pb, tid)).find((x) => x.id === 'r2s0');
    await expect.poll(async () => (await finRead()).status).toBe('done');
    await expect.poll(async () => (await finRead()).confirmedAt).toBeTruthy();
    expect(matches.filter((x) => x.round === 2)).toHaveLength(1);
  });

  test('5-player bracket: a pre-filled r2 slot is not overwritten by advancement, confirm succeeds', async ({ browser }) => {
    const { tid, names, matches } = await setup(browser, { n: 5, format: 'elim', setsToWin: 2 });
    const real = matches.find((x) => x.round === 1 && !x.bye);
    const nx = 'r2s' + Math.floor(real.slot / 2);
    const mySide = real.slot % 2 === 0 ? 'p1' : 'p2', otherSide = mySide === 'p1' ? 'p2' : 'p1';
    const byeFed = matches.find((x) => x.id === nx)[otherSide];
    expect(byeFed).toBeTruthy();
    // l'admin place déjà un joueur (p2) dans la case que le vainqueur (p1) viendrait occuper : l'avancement doit être ignoré
    const ctx = await browser.newContext();
    const admin = await ctx.newPage();
    await adminLogin(admin);
    await admin.evaluate(async ({ tid, nx, mySide, pid, cdn }) => {
      const F = await import(cdn + 'firebase-firestore.js');
      const D = window.PP.data;
      await F.updateDoc(F.doc(D.db, 'pub', 'main', 'tournaments', tid, 'matches', nx), { [mySide]: pid });
    }, { tid, nx, mySide, pid: real.p2, cdn: 'https://www.gstatic.com/firebasejs/' + FIREBASE_VERSION + '/' });
    await ctx.close();
    const pa = await playerPage(browser, names[real.p1]);
    const pb = await playerPage(browser, names[real.p2]);
    await goto(pa, 't/' + tid + '/m/' + real.id);
    await fillSets(pa, [[11, 5], [11, 7]]);
    await pa.getByRole('button', { name: 'Envoyer' }).click();
    await expect(pa.locator('#pending-note')).toBeVisible();
    await goto(pb, 't/' + tid + '/m/' + real.id);
    await pb.getByRole('button', { name: /Confirmer/ }).click();
    await expect(pb.getByText('Confirmé', { exact: true })).toBeVisible();
    await expect(pb.locator('#score-error')).toHaveCount(0);
    const ms = Object.fromEntries((await matchesOfTid(pb, tid)).map((x) => [x.id, x]));
    expect(ms[real.id].status).toBe('done');
    expect(ms[nx][mySide]).toBe(real.p2);
    expect(ms[nx][otherSide]).toBe(byeFed);
  });

  test('liens de retour de #regles : joueur vers #home, admin vers #admin', async ({ browser }) => {
    const { names } = await setup(browser, { n: 2 });
    const pa = await playerPage(browser, Object.values(names)[0]);
    await goto(pa, 'regles');
    await expect(pa.locator('#rules-back')).toHaveAttribute('href', '#home');
    const ad = await (await browser.newContext()).newPage();
    await adminLogin(ad);
    await goto(ad, 'regles');
    await expect(ad.locator('#rules-back')).toHaveAttribute('href', '#admin');
  });

  test('impossible score shows inline error and sends nothing', async ({ browser }) => {
    const { tid, names, matches } = await setup(browser, { n: 2, setsToWin: 2 });
    const m = matches[0];
    const pa = await playerPage(browser, names[m.p1]);
    await goto(pa, 't/' + tid + '/m/' + m.id);
    await fillSets(pa, [[11, 10], [11, 5]]);
    await pa.getByRole('button', { name: 'Envoyer' }).click();
    await expect(pa.locator('#score-error')).toContainText('Set 1');
    expect((await matchesOfTid(pa, tid))[0].status).toBe('todo');
    // les champs sont des saisies numériques
    await expect(pa.locator('[data-set="1"][data-side="a"]')).toHaveAttribute('inputmode', 'numeric');
  });

  test('elimination: confirming round 1 advances the winner to round 2 in the same batch', async ({ browser }) => {
    const { tid, names, matches } = await setup(browser, { n: 4, format: 'elim', setsToWin: 2 });
    const m = matches.find((x) => x.id === 'r1s0');
    const pa = await playerPage(browser, names[m.p1]);
    const pb = await playerPage(browser, names[m.p2]);
    await goto(pa, 't/' + tid + '/m/r1s0');
    await fillSets(pa, [[11, 5], [11, 7]]);
    await pa.getByRole('button', { name: 'Envoyer' }).click();
    await expect(pa.locator('#pending-note')).toBeVisible();
    await goto(pb, 't/' + tid + '/m/r1s0');
    await pb.getByRole('button', { name: /Confirmer/ }).click();
    await expect(pb.getByText('Confirmé', { exact: true })).toBeVisible();
    const r2 = (await matchesOfTid(pb, tid)).find((x) => x.id === 'r2s0');
    expect(r2.p1).toBe(m.p1);
    // le tableau affiche le vainqueur au tour suivant
    await goto(pb, 't/' + tid);
    await expect(pb.locator('[data-slot="r2s0"]')).toContainText(names[m.p1]);
  });

  test('#public without login shows standings and matches, read-only', async ({ browser }) => {
    const { names, matches } = await setup(browser, { n: 2 });
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await openApp(page, 'public');
    await expect(page.locator('[data-standing]')).toHaveCount(2);
    await expect(page.locator('[data-standing="' + names[matches[0].p1] + '"]')).toBeVisible();
    await expect(page.locator('[data-match]')).toHaveCount(1);
    await expect(page.getByRole('link', { name: 'Saisir' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Classement général/ })).toHaveAttribute('href', '#general');
    await expect(page.getByRole('link', { name: /Règles/ })).toHaveAttribute('href', '#regles');
    await expect(page.locator('.credit')).toHaveText('Développé par Younes Bouchta');
    expect(page.url()).toContain('#public');
  });

  // ---- v1.1 ----
  test('v1.1 : tournoi en 1 set, saisie d’un seul set puis confirmation', async ({ browser }) => {
    const { tid, names, matches } = await setup(browser, { n: 2, setsToWin: 1 });
    const m = matches[0];
    const pa = await playerPage(browser, names[m.p1]);
    const pb = await playerPage(browser, names[m.p2]);
    await goto(pa, 't/' + tid + '/m/' + m.id);
    await expect(pa.locator('[data-set]')).toHaveCount(2);
    await fillSets(pa, [[11, 7]]);
    await expect(pa.getByRole('button', { name: '+ set' })).toBeHidden();
    await pa.getByRole('button', { name: 'Envoyer' }).click();
    await expect(pa.locator('#pending-note')).toBeVisible();
    await goto(pb, 't/' + tid + '/m/' + m.id);
    await pb.getByRole('button', { name: /Confirmer/ }).click();
    await expect.poll(async () => (await matchesOfTid(pb, tid))[0].status).toBe('done');
    expect((await matchesOfTid(pb, tid))[0]).toMatchObject({ sets: [{ a: 11, b: 7 }], winner: m.p1 });
  });

  test('v1.1 : arbitre désigné par l’admin, valide directement un match où il ne joue pas', async ({ browser }) => {
    const { tid, names, matches } = await setup(browser, { n: 3, setsToWin: 1 });
    const byName = Object.fromEntries(Object.entries(names).map(([k, v]) => [v, k]));
    const target = matches.find((m) => ![m.p1, m.p2].includes(byName.Joueur3));
    const ctx = await browser.newContext();
    const admin = await ctx.newPage();
    await adminLogin(admin);
    await openSheet(admin, 'Joueur3');
    await admin.getByRole('button', { name: 'Rôle arbitre de Joueur3' }).click();
    await expect(admin.getByRole('button', { name: 'Rôle arbitre de Joueur3' })).toHaveAttribute('aria-pressed', 'true');
    const ref = await playerPage(browser, 'Joueur3');
    await expect(ref.locator('#to-referee [data-ref="' + target.id + '"]')).toBeVisible();
    await goto(ref, 't/' + tid + '/m/' + target.id);
    await expect(ref.locator('#referee-form')).toBeVisible();
    await fillSets(ref, [[4, 11]]);
    await ref.getByRole('button', { name: 'Valider comme arbitre' }).click();
    await expect.poll(async () => (await matchesOfTid(ref, tid)).find((m) => m.id === target.id).status).toBe('done');
    const done = (await matchesOfTid(ref, tid)).find((m) => m.id === target.id);
    expect(done).toMatchObject({ refereeBy: byName.Joueur3, winner: target.p2, sets: [{ a: 4, b: 11 }] });
    // un joueur sans le rôle n'a pas de formulaire sur le match des autres
    const other = matches.find((m) => ![m.p1, m.p2].includes(byName.Joueur1));
    const p1 = await playerPage(browser, 'Joueur1');
    await goto(p1, 't/' + tid + '/m/' + other.id);
    await expect(p1.locator('#referee-form')).toHaveCount(0);
    await ctx.close();
  });

  test('v1.4 : score en direct tenu par l’arbitre, vu en direct par les joueurs, puis validé', async ({ browser }) => {
    test.setTimeout(60000); // 4 téléphones à la fois : 10 à 18 s en temps normal, plus de 30 s quand toute la suite tourne
    const { tid, names, matches } = await setup(browser, { n: 3, setsToWin: 1 });
    const byName = Object.fromEntries(Object.entries(names).map(([k, v]) => [v, k]));
    const target = matches.find((m) => ![m.p1, m.p2].includes(byName.Joueur3));
    const n1 = names[target.p1], n2 = names[target.p2];
    const ctx = await browser.newContext();
    const admin = await ctx.newPage();
    await adminLogin(admin);
    await openSheet(admin, 'Joueur3');
    await admin.getByRole('button', { name: 'Rôle arbitre de Joueur3' }).click();
    await expect(admin.getByRole('button', { name: 'Rôle arbitre de Joueur3' })).toHaveAttribute('aria-pressed', 'true');
    const ref = await playerPage(browser, 'Joueur3');
    await goto(ref, 't/' + tid + '/m/' + target.id);
    await ref.locator('#start-live').click();
    await handStart(ref); // v1.7 : choix à la main, p1 sert et est à gauche
    const pt = (n) => ref.getByRole('button', { name: 'Point pour ' + n });
    await pt(n1).click(); await pt(n1).click(); await pt(n2).click();
    await expect(ref.locator('[data-pts="a"]')).toHaveText('2');
    await expect(ref.locator('[data-pts="b"]')).toHaveText('1');
    await ref.getByRole('button', { name: '↶ Annuler' }).click();
    await expect(ref.locator('[data-pts="b"]')).toHaveText('0');
    await expect.poll(async () => ((await matchesOfTid(ref, tid)).find((m) => m.id === target.id).live || {}).log).toBe('aa');
    // −1 : retire le dernier point du joueur dans le set en cours (même s'il n'est pas le dernier point joué)
    await pt(n2).click(); await pt(n1).click();
    await expect(ref.getByRole('button', { name: 'Retirer un point à ' + n2 })).toBeEnabled();
    await ref.getByRole('button', { name: 'Retirer un point à ' + n2 }).click();
    await expect(ref.locator('[data-pts="b"]')).toHaveText('0');
    await expect(ref.locator('[data-pts="a"]')).toHaveText('3');
    await expect(ref.getByRole('button', { name: 'Retirer un point à ' + n2 })).toBeDisabled();
    await ref.getByRole('button', { name: 'Retirer un point à ' + n1 }).click();
    await expect(ref.locator('[data-pts="a"]')).toHaveText('2');
    await expect.poll(async () => ((await matchesOfTid(ref, tid)).find((m) => m.id === target.id).live || {}).log).toBe('aa');
    // un joueur du match voit le direct et ne peut plus saisir le score lui-même
    const pa = await playerPage(browser, n1);
    await expect(pa.locator('#live-now .live-sc')).toContainText('2');
    await goto(pa, 't/' + tid + '/m/' + target.id);
    await expect(pa.locator('#live-note')).toBeVisible();
    await expect(pa.getByRole('button', { name: 'Envoyer' })).toHaveCount(0);
    await pt(n1).click();
    await expect(pa.locator('.live-sc')).toContainText('3');
    // l'admin voit le badge EN DIRECT dans la gestion du tournoi
    await goto(admin, 'admin/t/' + tid);
    await expect(admin.locator('[data-match="' + target.id + '"] .live-pill')).toBeVisible();
    for (let i = 0; i < 8; i++) {
      await pt(n1).click();
      if (i === 1) { // v1.10 : match en 1 set = set décisif → message « Changez de côté » à 5 points, fermé par l'arbitre
        // v1.11 : qui arrive à 5, le score, et « une seule fois »
        await expect(ref.locator('#side-why')).toHaveText(n1 + ' arrive à 5 points');
        await expect(ref.locator('#side-detail')).toHaveText('Score : 5 – 0 · Set décisif');
        await expect(ref.locator('#side-note')).toHaveText('Une seule fois dans ce set.Le service ne change pas.');
        await ref.locator('#side-ok').click();
      }
    }
    await expect(ref.locator('#live-over')).toContainText(n1);
    await expect(pt(n1)).toBeHidden(); // v2.0 : match terminé, la table laisse la place au vainqueur
    await ref.locator('#live-validate').click();
    await expect.poll(async () => (await matchesOfTid(ref, tid)).find((m) => m.id === target.id).status).toBe('done');
    const done = (await matchesOfTid(ref, tid)).find((m) => m.id === target.id);
    expect(done).toMatchObject({ refereeBy: byName.Joueur3, winner: target.p1, sets: [{ a: 11, b: 0 }] });
    expect(done.live.log).toMatch(/^[ab]+$/); // v1.5 : le journal reste pour les stats du match
    await ctx.close();
  });

  test('v1.4 : un joueur du match désigne l’arbitre, qui peut alors arbitrer ce match (et seulement lui)', async ({ browser }) => {
    const { tid, names, matches } = await setup(browser, { n: 3, setsToWin: 1 });
    const byName = Object.fromEntries(Object.entries(names).map(([k, v]) => [v, k]));
    const target = matches.find((m) => ![m.p1, m.p2].includes(byName.Joueur3));
    const other = matches.find((m) => m.id !== target.id && ![m.p1, m.p2].includes(byName.Joueur3));
    const pa = await playerPage(browser, names[target.p1]);
    await goto(pa, 't/' + tid + '/m/' + target.id);
    await pa.locator('#ref-select').selectOption({ label: 'Joueur3' });
    await expect(pa.locator('#ref-remove')).toBeVisible();
    await expect(pa.locator('#ref-select')).toHaveValue(byName.Joueur3);
    const ref = await playerPage(browser, 'Joueur3');
    await expect(ref.locator('#to-referee [data-ref="' + target.id + '"]')).toBeVisible();
    await goto(ref, 't/' + tid + '/m/' + target.id);
    await expect(ref.locator('#start-live')).toBeVisible();
    await fillSets(ref, [[11, 6]]);
    await ref.getByRole('button', { name: 'Valider comme arbitre' }).click();
    await expect.poll(async () => (await matchesOfTid(ref, tid)).find((m) => m.id === target.id).status).toBe('done');
    if (other) { await goto(ref, 't/' + tid + '/m/' + other.id); await expect(ref.locator('#referee-form')).toHaveCount(0); }
  });

  test('v1.4 : amical en direct, tenu par un joueur, vu par les autres, confirmé par l’adversaire', async ({ browser }) => {
    await setup(browser, { n: 3 });
    const pa = await playerPage(browser, 'Joueur1');
    await goto(pa, 'matchs/amicaux');
    await pa.locator('#friendly-opp').selectOption({ label: 'Joueur2' });
    await pa.locator('#friendly-live').click();
    await handStart(pa);
    await expect(pa).toHaveURL(/#matchs\/direct\/[A-Za-z0-9]+$/);
    const pt = (n) => pa.getByRole('button', { name: 'Point pour ' + n });
    for (let i = 0; i < 3; i++) await pt('Joueur1').click();
    const pc = await playerPage(browser, 'Joueur3');
    await expect(pc.locator('#live-friendlies [data-live-friendly]')).toBeVisible();
    await expect(pc.locator('#live-friendlies .sb-s.cur').first()).toHaveText('3');
    for (let i = 0; i < 8; i++) {
      await pt('Joueur1').click();
      if (i === 1) await pa.locator('#side-ok').click(); // v1.10 : 5 points au set décisif
    }
    await pa.locator('#live-validate').click();
    await expect(pa).toHaveURL(/#matchs\/amicaux$/);
    await expect(pc.locator('#live-friendlies')).toHaveCount(0);
    const pb = await playerPage(browser, 'Joueur2');
    await goto(pb, 'matchs/amicaux');
    await pb.locator('[data-friendly]').getByRole('button', { name: 'Confirmer' }).click();
    await expect(pb.locator('[data-friendly] .pill')).toHaveText('Défaite');
  });

  test('v1.1 : match amical entre joueurs, confirmé ; il compte pour moitié au classement (v2.3)', async ({ browser }) => {
    await setup(browser, { n: 2 });
    const pa = await playerPage(browser, 'Joueur1');
    const pb = await playerPage(browser, 'Joueur2');
    await goto(pa, 'matchs/amicaux');
    await pa.locator('#friendly-opp').selectOption({ label: 'Joueur2' });
    await fillSets(pa, [[11, 6]]);
    await pa.getByRole('button', { name: 'Envoyer pour confirmation' }).click();
    await expect(pa.locator('[data-friendly]')).toHaveCount(1);
    await expect(pa.locator('[data-friendly]')).toContainText('En attente de Joueur2');
    await goto(pb, 'matchs/amicaux');
    await pb.locator('[data-friendly]').getByRole('button', { name: 'Confirmer' }).click();
    await expect(pb.locator('[data-friendly]')).toContainText('Défaite');
    await goto(pa, 'general');
    await expect(pa.locator('[data-unranked="Joueur1"]')).toContainText('1/3');
    await pa.locator('[data-unranked="Joueur1"]').click();
    await expect(pa.locator('#player-card .hero')).toContainText('503 pts');
    await expect(pa.locator('#player-card')).toContainText('Amical');
    await expect(pa.locator('#player-card .stats').nth(1)).toContainText('1 V · 0 D');
  });

  test('v1.1 : résultats finaux d’un tournoi terminé (vainqueur et finaliste)', async ({ browser }) => {
    const { tid, names, matches } = await setup(browser, { n: 2, format: 'elim', setsToWin: 1 });
    const m = matches.find((x) => x.p1 && x.p2);
    const pa = await playerPage(browser, names[m.p1]);
    const pb = await playerPage(browser, names[m.p2]);
    await goto(pa, 't/' + tid + '/m/' + m.id);
    await fillSets(pa, [[11, 3]]);
    await pa.getByRole('button', { name: 'Envoyer' }).click();
    await goto(pb, 't/' + tid + '/m/' + m.id);
    await pb.getByRole('button', { name: /Confirmer/ }).click();
    await goto(pb, 't/' + tid);
    await pb.getByRole('button', { name: '🏆 Résultats' }).click();
    await expect(pb.locator('#champion')).toContainText(names[m.p1]);
    await expect(pb.locator('.place').first()).toContainText(names[m.p2]);
  });
});

test.describe('règles du jeu', () => {
  const TITRES = ['Le set', 'Le match', 'Le service', 'Trajectoire du service', 'Le let (à rejouer)', 'Qui sert ?',
    'Changement de côté', 'Point perdu si…', 'Le classement', 'Double'];

  test('#regles sans connexion : 10 cartes, titres, 16 cm, lien officiel, crédit', async ({ page }) => {
    await openApp(page, 'regles');
    await expect(page.locator('#rules section.rule')).toHaveCount(10);
    for (const t of TITRES.slice(0, 9)) await expect(page.locator('#rules section.rule h2', { hasText: t })).toBeVisible();
    await expect(page.locator('#rules section.rule h2', { hasText: /^Le double$|^Double$/ })).toBeVisible();
    await expect(page.locator('#rule-service')).toContainText('16 cm');
    await expect(page.getByRole('link', { name: /Texte officiel/ })).toHaveAttribute('href',
      'https://www.tabletennisengland.co.uk/content/uploads/2026/07/Laws-of-Table-Tennis-2026-27.pdf');
    await expect(page.locator('.credit')).toBeVisible();
    await expect(page.locator('.credit')).toHaveText('Développé par Younes Bouchta');
    await expect(page.locator('#rules-back')).toHaveAttribute('href', '#');
    // le crédit est le dernier élément visible, en bas de #regles
    const last = await page.evaluate(() => {
      const r = document.querySelector('.credit').getBoundingClientRect();
      return [...document.querySelectorAll('#rules, #rules *')].every((e) => e.getBoundingClientRect().bottom <= r.top + 1) && r.bottom >= document.documentElement.scrollHeight - 40;
    });
    expect(last).toBe(true);
    // 8 démos, aucune sur « Le match » ni « Point perdu si… »
    await expect(page.locator('#rules svg.demo')).toHaveCount(8);
    await expect(page.locator('#rule-match svg, #rule-perdu svg')).toHaveCount(0);
  });

  test('Rejouer ajoute .playing au SVG de la carte, et le second clic relance vraiment', async ({ page }) => {
    await openApp(page, 'regles');
    const svg = page.locator('#demo-service');
    await expect(svg).not.toHaveClass(/playing/);
    const btn = page.locator('#rule-service').getByRole('button', { name: /Rejouer/ });
    await btn.click();
    await expect(svg).toHaveClass(/playing/);
    await page.waitForTimeout(600);
    const before = await svg.evaluate((e) => e.querySelector('.d-sball').getAnimations()[0].currentTime);
    expect(before).toBeGreaterThan(300);
    await btn.click();
    await expect(svg).toHaveClass(/playing/);
    // l'animation repart de zéro
    const after = await svg.evaluate((e) => e.querySelector('.d-sball').getAnimations()[0].currentTime);
    expect(after).toBeLessThan(before);
  });

  test('démo « Double » : service dans la moitié droite du serveur vers la moitié droite du relanceur', async ({ page }) => {
    await openApp(page, 'regles');
    const r = async (sel) => page.locator('#demo-double ' + sel).evaluate((e) => ({
      x: +e.getAttribute('x'), y: +e.getAttribute('y'), w: +e.getAttribute('width'), h: +e.getAttribute('height') }));
    const srv = await r('.d-half-srv'), rcv = await r('.d-half-rcv');
    // filet vertical en x = 150 ; serveur à droite : sa moitié droite est en haut (y < 72)
    expect(srv.x).toBeGreaterThanOrEqual(150);
    expect(srv.y + srv.h).toBeLessThanOrEqual(72);
    // relanceur à gauche : sa moitié droite est en bas (y >= 72)
    expect(rcv.x + rcv.w).toBeLessThanOrEqual(150);
    expect(rcv.y).toBeGreaterThanOrEqual(72);
    const d = await page.locator('#demo-double .d-darrow').getAttribute('d');
    const [x1, y1, x2, y2] = d.match(/-?\d+/g).map(Number);
    expect(x1).toBeGreaterThan(150); expect(y1).toBeLessThan(72);
    expect(x2).toBeLessThan(150); expect(y2).toBeGreaterThan(72);
  });

  test('grille FFTT : légende victoire / défaite et lien pingmap.fr', async ({ page }) => {
    await openApp(page, 'regles');
    await expect(page.locator('#fftt-grid thead')).toContainText('victoire / défaite');
    await expect(page.locator('#rule-classement').getByRole('link', { name: 'pingmap.fr' })).toHaveAttribute('href', 'https://pingmap.fr/guide/calcul-points-fftt/');
  });

  test('« Point perdu si… » : formulation corrigée et règles ajoutées', async ({ page }) => {
    await openApp(page, 'regles');
    const t = page.locator('#rule-perdu');
    await expect(t).toContainText('ne retombe pas sur la table adverse');
    await expect(t).not.toContainText('sort de la table');
    await expect(t).toContainText('Tu perds le point');
    await expect(t).not.toContainText(/\bon (perd|frappe|bouge|touche)/);
    await expect(t).toContainText('deux fois de suite');
    await expect(t).toContainText('touches le filet');
    await expect(t).toContainText('avant qu’elle ait rebondi');
  });

  test('carte classement : grille FFTT en décimales françaises et exemple', async ({ page }) => {
    await openApp(page, 'regles');
    const card = page.locator('#rule-classement');
    await expect(card.locator('#fftt-grid tbody tr')).toHaveCount(9);
    await expect(card.locator('#fftt-grid')).toContainText('+5,5 / −4,5');
    await expect(card.locator('#fftt-grid')).toContainText('+17 / −12,5');
    await expect(card.locator('#fftt-example')).toContainText('Karim (490) bat Younes (530) : écart 40, surprise ⚡ → Karim +7, Younes −6');
  });

  test('prefers-reduced-motion : aucune animation, image finale visible', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openApp(page, 'regles');
    await page.locator('#rule-set').getByRole('button', { name: /Rejouer/ }).click();
    await expect(page.locator('#demo-set')).toHaveClass(/playing/);
    expect(await page.locator('#demo-set .d-set3').evaluate((e) => getComputedStyle(e).animationName)).toBe('none');
    expect(await page.locator('#demo-set .d-set3').evaluate((e) => getComputedStyle(e).opacity)).toBe('1');
    expect(await page.locator('#demo-set .d-set1').evaluate((e) => getComputedStyle(e).opacity)).toBe('0');
  });

  test('durées d’animation ≤ 4 s', async ({ page }) => {
    await openApp(page, 'regles');
    for (const id of ['set', 'service', 'trajectoire', 'let', 'qui-sert', 'cotes', 'classement', 'double']) {
      await page.locator('#demo-' + id).evaluate((e) => e.classList.add('playing'));
      const max = await page.locator('#demo-' + id + ' *').evaluateAll((els) => Math.max(0, ...els.map((e) => parseFloat(getComputedStyle(e).animationDuration) || 0)));
      expect(max, id).toBeGreaterThan(0);
      expect(max, id).toBeLessThanOrEqual(4);
    }
  });
});
