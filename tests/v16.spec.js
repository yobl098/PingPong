// v1.6 : matchs de poule rangés par tours, type de tournoi en badge. Lancé aussi en profil Android (voir playwright.config.js).
const { test, expect } = require('@playwright/test');
const { openApp } = require('./helpers');
const { ADMIN, resetEmulators, createAdminUser } = require('./emu');

const goto = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash);

test('poolTour : à chaque tour, chaque joueur joue au plus un match (poules de 2 à 7)', async ({ page }) => {
  await openApp(page);
  const r = await page.evaluate(() => {
    const L = window.PP.logic, out = [];
    for (let k = 2; k <= 7; k++) {
      const members = Array.from({ length: k }, (_, i) => 'p' + i);
      const t = { pools: { A: members } };
      const ms = L.roundRobin(members).map(([p1, p2], i) => ({ id: 'A' + (i + 1), pool: 'A', p1, p2 }));
      const tours = {};
      for (const m of ms) (tours[L.poolTour(m, t)] = tours[L.poolTour(m, t)] || []).push(m);
      const clash = Object.values(tours).some((list) => new Set(list.flatMap((m) => [m.p1, m.p2])).size !== list.length * 2);
      out.push({ k, nTours: Object.keys(tours).length, clash });
    }
    return out;
  });
  for (const x of r) {
    expect(x.clash, 'poule de ' + x.k).toBe(false);
    expect(x.nTours, 'poule de ' + x.k).toBe(x.k % 2 ? x.k : x.k - 1);
  }
});

test.describe('v1.6 parcours', () => {
  test.setTimeout(90000);
  test.beforeEach(async () => { await resetEmulators(); await createAdminUser(); });

  test('tours dans la liste des matchs (joueur + admin) et badge du type de tournoi', async ({ browser }) => {
    const ctx = await browser.newContext();
    const admin = await ctx.newPage();
    await openApp(admin, 'admin-login');
    await admin.getByLabel('E-mail', { exact: true }).fill(ADMIN.email);
    await admin.getByLabel('Mot de passe', { exact: true }).fill(ADMIN.password);
    await admin.getByRole('button', { name: 'Connexion admin' }).click();
    await expect(admin.getByRole('heading', { name: 'Joueurs' })).toBeVisible();
    const { tid, elimTid } = await admin.evaluate(async () => {
      const D = window.PP.data;
      for (let i = 1; i <= 4; i++) await D.createPlayer('Joueur' + i, String(1000 + i));
      const ps = await new Promise((res) => { const un = D.watchPlayers((p) => { un(); res(p); }); });
      const ids = ps.map((p) => p.id);
      const elimTid = await D.launchTournament({ name: 'Coupe', date: '2026-12-10', format: 'elim', setsToWin: 2, playerIds: ids, thirdPlace: true });
      const tid = await D.launchTournament({ name: 'Jeudi', date: '2026-12-17', format: 'pools', setsToWin: 2, playerIds: ids, poolCount: 1 });
      return { tid, elimTid };
    });
    // 4 joueurs : 6 matchs, 3 tours de 2 matchs ; on joue le tour 1 → le tour 2 est « en cours »
    await admin.evaluate(async (id) => {
      for (const mid of ['A1', 'A2']) await window.PP.data.adminSetScore(id, mid, [{ a: 11, b: 5 }, { a: 11, b: 7 }]);
    }, tid);
    await goto(admin, 't/' + tid);
    await admin.getByRole('button', { name: 'Matchs' }).click();
    const heads = admin.locator('.tour-head');
    // v2.0 : les matchs à jouer d'abord, les joués dans leur onglet
    await expect(heads).toHaveText(['Poule A · Tour 2 · en cours', 'Poule A · Tour 3']);
    await expect(admin.locator('.tour-head.cur')).toHaveCount(1);
    await admin.locator('[data-mfilter="done"]').click();
    await expect(heads).toHaveText(['Poule A · Tour 1']);
    await expect(admin.locator('#tournament-view [data-type="pools"]')).toContainText('Poules');
    // admin : mêmes tours dans la gestion du tournoi
    await goto(admin, 'admin/t/' + tid);
    await expect(admin.locator('.tour-head')).toHaveText(['Poule A · Tour 2 · en cours', 'Poule A · Tour 3']);
    await admin.locator('[data-mfilter="done"]').click();
    await expect(admin.locator('.tour-head')).toHaveText(['Poule A · Tour 1']);
    // élimination directe : badge rouge + détail du tableau
    await goto(admin, 't/' + elimTid);
    await expect(admin.locator('[data-type="elim"]').first()).toHaveText('⚔️ Élimination directe');
    await expect(admin.locator('#tournament-view')).toContainText('tableau de 4 · 3e place');
    await ctx.close();
  });
});
