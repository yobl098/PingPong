// v1.12 : tournoi entre amis créé par un joueur (hors classement officiel) ; l'admin supprime un match ou tout le tournoi. Aussi en profil Android.
const { test, expect } = require('@playwright/test');
const { openApp } = require('./helpers');
const { ADMIN, resetEmulators, createAdminUser } = require('./emu');

test.beforeEach(async () => { await resetEmulators(); await createAdminUser(); });

async function adminIn(page) {
  await openApp(page, 'admin-login');
  await page.getByLabel('E-mail', { exact: true }).fill(ADMIN.email);
  await page.getByLabel('Mot de passe', { exact: true }).fill(ADMIN.password);
  await page.getByRole('button', { name: 'Connexion admin' }).click();
  await expect(page.getByRole('heading', { name: 'Joueurs' })).toBeVisible();
}
async function seedPlayers(page) {
  await page.evaluate(async () => { for (const [n, c] of [['Karim', '2001'], ['Nadia', '2002'], ['Sami', '2003']]) await window.PP.data.createPlayer(n, c); });
}
async function playerIn(browser, name, code) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await openApp(page);
  await page.getByLabel('Nom', { exact: true }).fill(name);
  await page.getByLabel('Code (4 ou 5 chiffres)', { exact: true }).fill(code);
  await page.getByRole('button', { name: /ENTRER SUR LE COURT/ }).click();
  await expect(page.locator('#hello')).toContainText(name);
  return { ctx, page };
}

test('un joueur crée un tournoi entre amis, l’organise et le clôture ; un 2e tournoi est refusé', async ({ page, browser }) => {
  await adminIn(page);
  await seedPlayers(page);
  const { ctx, page: k } = await playerIn(browser, 'Karim', '2001');
  await k.locator('#create-friends-t').click();
  await expect(k.locator('#friends-note')).toContainText('Hors classement officiel');
  await k.getByLabel('Nom du tournoi').fill('Vendredi');
  await k.locator('#all-players').click();
  await k.getByRole('button', { name: '🏓 Lancer le tournoi' }).click();
  await expect(k).toHaveURL(/#t\/[A-Za-z0-9]+$/);
  await expect(k.locator('#tournament-view .fbadge')).toHaveText('🤝 Entre amis · créé par Karim');
  await expect(k.locator('#organizer-panel')).toBeVisible();
  // un autre joueur voit le tournoi sans pouvoir l'organiser, et ne peut pas en créer un 2e
  const { ctx: c2, page: n } = await playerIn(browser, 'Nadia', '2002');
  await expect(n.locator('#create-friends-t')).toHaveCount(0);
  const tid = k.url().split('#t/')[1];
  await n.evaluate((id) => { location.hash = '#t/' + id; }, tid);
  await expect(n.locator('#tournament-view .fbadge')).toBeVisible();
  await expect(n.locator('#organizer-panel')).toHaveCount(0);
  const refused = await n.evaluate(() => window.PP.data.launchTournament({ name: 'Autre', date: '2026-12-20', format: 'elim', setsToWin: 1, playerIds: [], friends: true })
    .then(() => 'ok', (e) => e.message));
  expect(refused).toBe('Il faut au moins 2 joueurs');
  const refused2 = await n.evaluate(async () => {
    const ps = await new Promise((res) => { const un = window.PP.data.watchPlayers((p) => { un(); res(p); }); });
    return window.PP.data.launchTournament({ name: 'Autre', date: '2026-12-20', format: 'elim', setsToWin: 1, playerIds: ps.map((p) => p.id), friends: true })
      .then(() => 'ok', (e) => e.message);
  });
  expect(refused2).toBe('Un tournoi est déjà en cours : attends qu’il soit terminé');
  // l'organisateur clôture
  k.once('dialog', (d) => d.accept());
  await k.locator('#close-tournament').click();
  await expect(k.locator('#organizer-panel')).toHaveCount(0);
  await expect(k.locator('#tournament-view .hero .pill.done')).toHaveText('Terminé');
  await ctx.close(); await c2.close();
});

test('classement officiel : les tournois entre amis ne comptent pas', async ({ page }) => {
  await openApp(page, '');
  const r = await page.evaluate(() => {
    const L = window.PP.logic;
    const m = { id: 'A1', p1: 'a', p2: 'b', status: 'done', winner: 'a', sets: [{ a: 11, b: 3 }], confirmedAt: 1 };
    const ms = { t1: [m], t2: [{ ...m, id: 'A2' }] };
    const off = L.generalStandings([{ id: 't1' }], ms).find((x) => x.pid === 'a').wins;
    const both = L.generalStandings([{ id: 't1' }, { id: 't2', friends: true }], ms).find((x) => x.pid === 'a').wins;
    const hist = L.pointsHistory([{ id: 't2', friends: true }], ms, 'a').length;
    return { off, both, hist };
  });
  expect(r).toEqual({ off: 1, both: 1, hist: 0 });
});

test('admin : supprime un match de poule, remet à jouer un match du tableau, supprime tout le tournoi', async ({ page }) => {
  await adminIn(page);
  await seedPlayers(page);
  const ids = await page.evaluate(async () => {
    const D = window.PP.data;
    const ps = await new Promise((res) => { const un = D.watchPlayers((p) => { un(); res(p); }); });
    const pids = ps.map((p) => p.id);
    const tp = await D.launchTournament({ name: 'Poules', date: '2026-12-20', format: 'pools', setsToWin: 1, playerIds: pids, poolCount: 1 });
    const te = await D.launchTournament({ name: 'Tableau', date: '2026-12-20', format: 'elim', setsToWin: 1, playerIds: pids.slice(0, 2), thirdPlace: false });
    await D.adminSetScore(te, 'r1s0', [{ a: 11, b: 5 }]);
    return { tp, te };
  });
  // poule de 3 = 3 matchs ; on en supprime un
  await page.evaluate((id) => { location.hash = '#admin/t/' + id; }, ids.tp);
  await expect(page.locator('[data-match]')).toHaveCount(3);
  // v2.0 : « Supprimer le match » n'apparaît qu'une fois le match ouvert
  await expect(page.locator('[data-delmatch]')).toHaveCount(0);
  await page.locator('[data-match]').first().getByRole('button', { name: 'Saisir' }).click();
  await expect(page.locator('[data-delmatch]')).toHaveText('✕ Supprimer le match');
  page.once('dialog', (d) => d.accept());
  await page.locator('[data-delmatch]').click();
  await expect(page.locator('[data-match]')).toHaveCount(2);
  // tableau : le match joué est remis à jouer (pas supprimé)
  await page.evaluate((id) => { location.hash = '#admin/t/' + id; }, ids.te);
  await page.locator('[data-match="r1s0"]').getByRole('button', { name: 'Corriger' }).click();
  await expect(page.locator('[data-delmatch="r1s0"]')).toHaveText('↺ Remettre à jouer');
  page.once('dialog', (d) => d.accept());
  await page.locator('[data-delmatch="r1s0"]').click();
  await expect(page.locator('#progress-text')).toHaveText('0 match joué sur 1');
  await expect(page.locator('[data-delmatch="r1s0"]')).toHaveCount(0);
  // supprimer tout le tournoi
  page.once('dialog', (d) => d.accept());
  await page.locator('#tournament-menu').click();
  await page.locator('#delete-tournament').click();
  await expect(page).toHaveURL(/#admin\/tournaments$/);
  await expect(page.locator('#tournaments-list .tcard')).toHaveCount(1);
});
