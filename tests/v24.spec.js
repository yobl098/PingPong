// v2.4 : seuls les joueurs à 3 matchs ou plus sont au classement ; les autres sont à part, sans place.
// Lancé aussi en profil Android (voir playwright.config.js).
const { test, expect } = require('@playwright/test');
const { openApp } = require('./helpers');
const { ADMIN, resetEmulators, createAdminUser } = require('./emu');

const goto = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash);

test('à partir de 3 matchs qui comptent : tournois et amicaux, pas les amicaux au-delà de 2 par semaine', async ({ page }) => {
  await openApp(page, '');
  const r = await page.evaluate(() => {
    const L = window.PP.logic, day = Date.parse('2027-01-06T12:00:00Z');
    const fr = (id, p2, d) => ({ id, p1: 'a', p2, status: 'done', winner: 'a', sets: [{ a: 11, b: 3 }], createdAt: day + d * 1000, confirmedAt: day + d * 1000 });
    const m = { id: 'A1', p1: 'a', p2: 'd', status: 'done', winner: 'd', sets: [{ a: 3, b: 11 }], confirmedAt: day };
    const t = { id: 't', playerIds: ['a', 'd', 'e'], status: 'live' };
    const ranked = (ts, by, frs) => L.generalStandings(ts, by, ['a', 'b', 'c', 'd', 'e'], frs).filter(L.isRanked).map((x) => x.pid);
    return { deux: ranked([], {}, [fr(1, 'b', 1), fr(2, 'b', 2)]), plafond: ranked([], {}, [fr(1, 'b', 1), fr(2, 'b', 2), fr(3, 'b', 3)]),
      trois: ranked([], {}, [fr(1, 'b', 1), fr(2, 'b', 2), fr(3, 'c', 3)]), mixte: ranked([t], { t: [m] }, [fr(1, 'b', 1), fr(2, 'c', 2)]) };
  });
  expect(r).toEqual({ deux: [], plafond: [], trois: ['a'], mixte: ['a'] });
});

test.describe('v2.4 parcours', () => {
  test.setTimeout(90000);
  test.beforeEach(async () => { await resetEmulators(); await createAdminUser(); });
  test.afterEach(async ({ browser }) => { for (const c of browser.contexts()) await c.close(); });

  test('le classement se remplit au 3e match ; volet « Pas encore classés », fiche et règles', async ({ browser }) => {
    const a = await (await browser.newContext()).newPage();
    await openApp(a, 'admin-login');
    await a.getByLabel('E-mail', { exact: true }).fill(ADMIN.email);
    await a.getByLabel('Mot de passe', { exact: true }).fill(ADMIN.password);
    await a.getByRole('button', { name: 'Connexion admin' }).click();
    await expect(a.getByRole('heading', { name: 'Joueurs' })).toBeVisible();
    const { tid, ms, ids } = await a.evaluate(async () => {
      const D = window.PP.data;
      for (let i = 1; i <= 5; i++) await D.createPlayer('Joueur' + i + ' NOM' + i, String(1000 + i));
      const ps = await new Promise((res) => { const un = D.watchPlayers((p) => { if (p.length === 5) { setTimeout(() => un(), 0); res(p); } }); });
      const ids = Object.fromEntries(ps.map((p) => [p.name, p.id]));
      const tid = await D.launchTournament({ name: 'Ligue', date: '2026-12-30', format: 'pools', setsToWin: 1, poolCount: 1, playerIds: [1, 2, 3, 4].map((n) => ids['Joueur' + n + ' NOM' + n]) });
      const ms = await new Promise((res) => { const un = D.watchMatches(tid, (m) => { if (m.length === 6) { setTimeout(() => un(), 0); res(m); } }); });
      return { tid, ids, ms: ms.map((m) => ({ id: m.id, p1: m.p1, p2: m.p2 })) };
    });
    const nameOf = (pid) => Object.keys(ids).find((n) => ids[n] === pid);
    const is = (m, x, y) => [m.p1, m.p2].sort().join() === [x, y].sort().join();
    const [i1, i2, i3, i4] = [1, 2, 3, 4].map((n) => ids['Joueur' + n + ' NOM' + n]);
    const win = (x, y) => { const m = ms.find((k) => is(k, x, y)); return a.evaluate(([t, id, s]) => window.PP.data.adminSetScore(t, id, [s]), [tid, m.id, m.p1 === x ? { a: 11, b: 5 } : { a: 5, b: 11 }]); };

    const v = await (await browser.newContext()).newPage();
    await openApp(v, 'general');
    await expect(v.locator('#no-ranked')).toHaveText('Personne n’a encore joué 3 matchs.');
    // Volet fermé pour un visiteur ; 5 joueurs dedans.
    await expect(v.locator('#unranked summary')).toHaveText('Pas encore classés (5)');
    await expect(v.locator('[data-unranked]').first()).toBeHidden();
    await v.locator('#unranked summary').click();
    await expect(v.locator('[data-unranked]')).toHaveCount(5);
    // Joueur1 joue ses 3 matchs : lui seul entre au classement, 1er. Le volet reste ouvert pendant les mises à jour.
    await win(i1, i2); await win(i1, i3);
    await expect(v.locator('[data-unranked="Joueur1 NOM1"]')).toContainText('2/3');
    await expect(v.locator('[data-unranked]').first()).toHaveAttribute('data-unranked', 'Joueur1 NOM1');
    await expect(v.locator('[data-general]')).toHaveCount(0);
    await goto(v, 'j/' + i1);
    await expect(v.locator('#unranked-note')).toHaveText('Pas encore classé2/3');
    await expect(v.locator('#player-card .hero')).not.toContainText('1er');
    await win(i1, i4);
    await expect(v.locator('#unranked-note')).toHaveCount(0);
    await expect(v.locator('#player-card .hero')).toContainText('1er ·');
    await goto(v, 'general');
    await expect(v.locator('[data-general]')).toHaveCount(1);
    await expect(v.locator('[data-general="Joueur1 NOM1"] .rk')).toHaveText('🥇');
    await expect(v.locator('#unranked summary')).toHaveText('Pas encore classés (4)');
    // Tous les matchs joués : les 4 inscrits sont classés, le 5e attend.
    await win(i2, i3); await win(i2, i4); await win(i3, i4);
    await expect(v.locator('[data-general]')).toHaveCount(4);
    await expect(v.locator('[data-general] .rk')).toHaveText(['🥇', '🥈', '🥉', '4']);
    await expect(v.locator('[data-general]').last()).toHaveAttribute('data-general', nameOf(i4));
    await expect(v.locator('#unranked summary')).toHaveText('Pas encore classés (1)');
    // Joueur5 connecté : son volet est ouvert d'office.
    const p5 = await (await browser.newContext()).newPage();
    await openApp(p5);
    await p5.getByLabel('Nom', { exact: true }).fill('Joueur5 NOM5');
    await p5.getByLabel('Code (4 ou 5 chiffres)', { exact: true }).fill('1005');
    await p5.getByRole('button', { name: /ENTRER SUR LE COURT/ }).click();
    await expect(p5.locator('#hello')).toContainText('Joueur5');
    await goto(p5, 'general');
    await expect(p5.locator('[data-unranked="Joueur5 NOM5"]')).toBeVisible();
    await expect(p5.locator('[data-unranked="Joueur5 NOM5"]')).toContainText('0/3');
    expect(await p5.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await goto(p5, 'regles');
    await expect(p5.locator('#min-matches')).toContainText('à partir de 3 matchs');
  });
});
