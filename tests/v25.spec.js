// v2.5 : bouton « Match amical » en haut de l'accueil du joueur.
// Lancé aussi en profil Android (voir playwright.config.js).
const { test, expect } = require('@playwright/test');
const { openApp } = require('./helpers');
const { ADMIN, resetEmulators, createAdminUser } = require('./emu');

const goto = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash);

test.describe('v2.5 parcours', () => {
  test.setTimeout(90000);
  test.beforeEach(async () => { await resetEmulators(); await createAdminUser(); });
  test.afterEach(async ({ browser }) => { for (const c of browser.contexts()) await c.close(); });

  test('accueil : le bouton « Match amical » est en haut, avec ou sans tournoi en cours, et ouvre la saisie', async ({ browser }) => {
    const a = await (await browser.newContext()).newPage();
    await openApp(a, 'admin-login');
    await a.getByLabel('E-mail', { exact: true }).fill(ADMIN.email);
    await a.getByLabel('Mot de passe', { exact: true }).fill(ADMIN.password);
    await a.getByRole('button', { name: 'Connexion admin' }).click();
    await expect(a.getByRole('heading', { name: 'Joueurs' })).toBeVisible();
    await a.evaluate(async () => { for (let i = 1; i <= 2; i++) await window.PP.data.createPlayer('Joueur' + i + ' NOM' + i, String(1000 + i)); });
    const p = await (await browser.newContext()).newPage();
    await openApp(p);
    await p.getByLabel('Nom', { exact: true }).fill('Joueur1 NOM1');
    await p.getByLabel('Code (4 ou 5 chiffres)', { exact: true }).fill('1001');
    await p.getByRole('button', { name: /ENTRER SUR LE COURT/ }).click();
    await expect(p.locator('#hello')).toHaveText('Salut Joueur1');
    const btn = p.getByRole('link', { name: 'Match amical' });
    await expect(p.locator('#create-friends-t')).toBeVisible();
    await expect(btn).toHaveCount(1);
    const above = async (sel) => (await btn.boundingBox()).y < (await p.locator(sel).first().boundingBox()).y;
    expect(await above('#create-friends-t')).toBe(true);
    expect((await btn.boundingBox()).height).toBeGreaterThanOrEqual(44);
    // Avec un match à jouer : toujours au-dessus, sans défiler.
    await a.evaluate(async () => { const D = window.PP.data;
      const ps = await new Promise((res) => { const un = D.watchPlayers((x) => { if (x.length === 2) { setTimeout(() => un(), 0); res(x); } }); });
      await D.launchTournament({ name: 'Ligue', date: '2026-12-30', format: 'pools', setsToWin: 1, poolCount: 1, playerIds: ps.map((x) => x.id) }); });
    await expect(p.locator('#next-match')).toBeVisible();
    await expect(btn).toHaveCount(1);
    expect(await above('#next-match')).toBe(true);
    await expect(btn).toBeInViewport();
    expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await btn.click();
    await expect(p.locator('#new-friendly')).toBeVisible();
    await expect(p.locator('#friendly-opp')).toBeInViewport();
    await goto(p, 'home');
    await expect(p.locator('#home-friendly')).toBeVisible();
  });
});
