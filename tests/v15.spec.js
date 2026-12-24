// v1.5 : poules + phase finale, match pour la 3e place, tableau en arbre, fiche joueur (badges, face-à-face, forme),
// stats du direct + partage, alertes dans l'app, écrans joueur pour l'admin, classement par points seulement.
// Lancé aussi en profil Android (Pixel 7, Chrome) : voir playwright.config.js.
const { test, expect } = require('@playwright/test');
const { openApp } = require('./helpers');
const { ADMIN, resetEmulators, createAdminUser } = require('./emu');

const goto = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash);
const matchesOf = (page, tid) => page.evaluate((id) => new Promise((res) => {
  const un = window.PP.data.watchMatches(id, (ms) => { un(); res(ms); });
}), tid);
const W = [{ a: 11, b: 5 }, { a: 11, b: 7 }];
const LOSE = [{ a: 5, b: 11 }, { a: 7, b: 11 }];

test.describe('v1.5 logique', () => {
  test.beforeEach(async ({ page }) => { await openApp(page); });

  test('buildBracket : 3e place seulement avec 2 vraies demies ; seeded garde l’ordre', async ({ page }) => {
    const r = await page.evaluate(() => {
      const L = window.PP.logic;
      const four = L.buildBracket(['a', 'b', 'c', 'd'], Math.random, { seeded: true, third: true });
      const three = L.buildBracket(['a', 'b', 'c'], Math.random, { seeded: true, third: true });
      const two = L.buildBracket(['a', 'b'], Math.random, { seeded: true, third: true });
      return { four, three: three.map((m) => m.id), two: two.map((m) => m.id) };
    });
    const p3 = r.four.find((m) => m.id === 'p3');
    expect(p3).toMatchObject({ third: true, from: ['r1s0', 'r1s1'], p1: null, p2: null, status: 'todo' });
    // têtes 1 et 2 de part et d'autre du tableau
    expect(r.four.find((m) => m.id === 'r1s0')).toMatchObject({ p1: 'a', p2: 'd' });
    expect(r.four.find((m) => m.id === 'r1s1')).toMatchObject({ p1: 'b', p2: 'c' });
    expect(r.three).not.toContain('p3');
    expect(r.two).toEqual(['r1s0']);
  });

  test('finalsSeeds : 1ers puis 2es, null tant qu’une poule n’est pas finie', async ({ page }) => {
    const r = await page.evaluate(() => {
      const L = window.PP.logic;
      const t = { pools: { A: ['a1', 'a2', 'a3'], B: ['b1', 'b2'] }, qualifiers: 2 };
      const m = (pool, p1, p2, winner, sets) => ({ pool, p1, p2, winner, status: 'done', sets });
      const W = [{ a: 11, b: 5 }, { a: 11, b: 5 }], Wb = [{ a: 5, b: 11 }, { a: 5, b: 11 }];
      const ms = [m('A', 'a1', 'a2', 'a1', W), m('A', 'a1', 'a3', 'a1', W), m('A', 'a2', 'a3', 'a3', Wb), m('B', 'b1', 'b2', 'b2', Wb)];
      return { all: L.finalsSeeds(t, ms), one: L.finalsSeeds({ ...t, qualifiers: 1 }, ms),
        open: L.finalsSeeds(t, [...ms.slice(0, 3), { ...ms[3], status: 'todo', winner: null }]) };
    });
    expect(r.all.slice(0, 2).sort()).toEqual(['a1', 'b2']);
    expect(r.all.slice(2).sort()).toEqual(['a3', 'b1']);
    expect(r.one.sort()).toEqual(['a1', 'b2']);
    expect(r.open).toBeNull();
  });

  test('liveStats : points, service, série et remontada', async ({ page }) => {
    // set 1 : b mène 6-0 puis a gagne 11 points d'affilée (11-6) ; set 2 : a gagne 11-0
    const log = 'b'.repeat(6) + 'a'.repeat(11) + 'a'.repeat(11);
    const s = await page.evaluate((l) => window.PP.logic.liveStats(l, 'a', 2), log);
    expect(s.total).toBe(28);
    expect(s.a.points).toBe(22);
    expect(s.b.points).toBe(6);
    expect(s.a.streak).toBe(22);
    expect(s.a.srvTotal + s.b.srvTotal).toBe(28);
    expect(s.comeback).toMatchObject({ side: 'a', set: 1, d: 6, from: [0, 6], to: [11, 6] });
  });

  test('face-à-face et badges à partir des matchs', async ({ page }) => {
    const r = await page.evaluate(() => {
      const L = window.PP.logic;
      const t = { id: 't', format: 'pools', setsToWin: 2, pools: { A: ['x', 'y', 'z'] } };
      const W = [{ a: 11, b: 5 }, { a: 11, b: 7 }];
      const ms = [
        { id: 'A1', pool: 'A', p1: 'x', p2: 'y', winner: 'x', status: 'done', sets: W, confirmedAt: 1, live: { log: 'b'.repeat(6) + 'a'.repeat(11) + 'a'.repeat(11), first: 'a' } },
        { id: 'A2', pool: 'A', p1: 'x', p2: 'z', winner: 'x', status: 'done', sets: W, confirmedAt: 2 },
        { id: 'A3', pool: 'A', p1: 'y', p2: 'z', winner: 'y', status: 'done', sets: W, confirmedAt: 3 }
      ];
      const fr = [{ p1: 'y', p2: 'x', winner: 'y', status: 'done', sets: [{ a: 11, b: 9 }], setsToWin: 1, confirmedAt: 4 }];
      const b = Object.fromEntries(L.badges([t], { t: ms }, fr, 'x', () => true).map((x) => [x.id, x.on]));
      return { h2h: L.headToHead([t], { t: ms }, fr, 'x'), b, form: L.recentForm([t], { t: ms }, 'x') };
    });
    expect(r.h2h.y).toMatchObject({ w: 1, l: 1, last: { won: false, sets: '0-1' } });
    expect(r.h2h.z).toMatchObject({ w: 1, l: 0 });
    expect(r.b).toMatchObject({ first: true, unbeaten: true, remontada: true, champion: true, podium: true, streak: false, marathon: false });
    expect(r.form).toEqual([true, true]);
  });
});

test.describe('v1.5 parcours', () => {
  test.setTimeout(120000);
  test.beforeEach(async () => { await resetEmulators(); await createAdminUser(); });

  async function adminSetup(browser, n) {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await openApp(page, 'admin-login');
    await page.getByLabel('E-mail', { exact: true }).fill(ADMIN.email);
    await page.getByLabel('Mot de passe', { exact: true }).fill(ADMIN.password);
    await page.getByRole('button', { name: 'Connexion admin' }).click();
    await expect(page.getByRole('heading', { name: 'Joueurs' })).toBeVisible();
    const players = await page.evaluate(async (count) => {
      const D = window.PP.data;
      for (let i = 1; i <= count; i++) await D.createPlayer('Joueur' + i, String(1000 + i));
      return new Promise((res) => { const un = D.watchPlayers((p) => { un(); res(p.map((x) => ({ id: x.id, name: x.name }))); }); });
    }, n);
    const byName = Object.fromEntries(players.map((p) => [p.name, p.id]));
    return { ctx, page, players, byName };
  }
  const launch = (page, opts) => page.evaluate((o) => window.PP.data.launchTournament(o), { date: '2026-12-15', setsToWin: 2, name: 'Open', ...opts });
  const score = (page, tid, mid, sets, keepLive) => page.evaluate(([t, m, s, k]) => window.PP.data.adminSetScore(t, m, s, k), [tid, mid, sets, keepLive]);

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

  test('poules + finale : lancer la phase finale, demies, 3e place, tableau en arbre, podium', async ({ browser }) => {
    const { page: admin, players } = await adminSetup(browser, 4);
    const tid = await launch(admin, { format: 'poolsko', playerIds: players.map((p) => p.id), poolCount: 2, qualifiers: 2, thirdPlace: true });
    await goto(admin, 'admin/t/' + tid);
    await expect(admin.locator('#start-finals')).toBeDisabled();
    for (const m of await matchesOf(admin, tid)) await score(admin, tid, m.id, W);
    await expect(admin.locator('#start-finals')).toBeEnabled();
    await admin.locator('#start-finals').click();
    await expect(admin.locator('#finals-ready')).toBeVisible();
    let ms = await matchesOf(admin, tid);
    const ids = ms.filter((m) => typeof m.round === 'number').map((m) => m.id).sort();
    expect(ids).toEqual(['p3', 'r1s0', 'r1s1', 'r2s0']);
    // les 1ers de poule (p1 de chaque poule, vainqueurs) sont têtes de série 1 et 2 : pas face à face en demie
    const firsts = ms.filter((m) => m.pool).map((m) => m.winner);
    const semis = ms.filter((m) => m.round === 1);
    for (const s of semis) expect([s.p1, s.p2].filter((p) => firsts.includes(p)).length).toBeLessThanOrEqual(1);
    // demies : p1 gagne la 1re, p2 gagne la 2e ; les perdants vont en 3e place
    await score(admin, tid, 'r1s0', W);
    await score(admin, tid, 'r1s1', LOSE);
    await expect.poll(async () => { const p3 = (await matchesOf(admin, tid)).find((m) => m.id === 'p3'); return [p3.p1, p3.p2]; })
      .toEqual([semis.find((m) => m.id === 'r1s0').p2, semis.find((m) => m.id === 'r1s1').p1]);
    ms = await matchesOf(admin, tid);
    const fin = ms.find((m) => m.id === 'r2s0');
    expect([fin.p1, fin.p2]).toEqual([semis.find((m) => m.id === 'r1s0').p1, semis.find((m) => m.id === 'r1s1').p2]);
    await score(admin, tid, 'p3', W);
    await score(admin, tid, 'r2s0', W);
    // vue tournoi : onglet Tableau en arbre avec la 3e place, puis le podium
    await goto(admin, 't/' + tid);
    await admin.getByRole('button', { name: 'Tableau' }).click();
    await expect(admin.locator('#bracket .tree .rd')).toHaveCount(2);
    await expect(admin.locator('#bracket .third-box')).toBeVisible();
    await expect(admin.locator('#bracket [data-slot="r2s0"] .bl.w')).toHaveCount(1);
    const pod = await admin.evaluate(([id]) => new Promise((res) => {
      const D = window.PP.data;
      const un = D.watchMatches(id, (ms2) => { un(); D.watchTournaments((ts) => res(window.PP.logic.tournamentPodium(ts.find((t) => t.id === id), ms2))); });
    }), [tid]);
    const p3 = (await matchesOf(admin, tid)).find((m) => m.id === 'p3');
    expect(pod.first).toBe(fin.p1);
    expect(pod.second).toBe(fin.p2);
    expect(pod.thirds).toEqual([p3.p1]);
  });

  test('admin : barre du bas joueur + 👑 Admin, accueil admin, matchs, classement sans onglets de tri', async ({ browser }) => {
    const { page: admin, players } = await adminSetup(browser, 3);
    await launch(admin, { format: 'pools', playerIds: players.map((p) => p.id), poolCount: 1 });
    const nav = admin.locator('nav.bottom');
    await expect(nav.getByRole('link', { name: /Admin/ })).toHaveAttribute('href', '#admin');
    await expect(nav.getByRole('link', { name: 'Règles' })).toHaveCount(0);
    // v2.0 : règles et changement de compte dans le menu en haut à droite
    await admin.locator('#account-btn').click();
    await expect(admin.locator('#account-rules')).toHaveAttribute('href', '#regles');
    await expect(admin.locator('#logout')).toHaveText('Se connecter en joueur');
    await admin.keyboard.press('Escape');
    await nav.getByRole('link', { name: 'Accueil' }).click();
    await expect(admin.locator('#admin-home')).toBeVisible();
    await expect(admin.locator('#todo-play')).toContainText('3');
    await nav.getByRole('link', { name: 'Matchs' }).click();
    await expect(admin.locator('#admin-matchs')).toBeVisible();
    await expect(admin.locator('#admin-matchs-tabs')).toBeVisible();
    await nav.getByRole('link', { name: 'Classement' }).click();
    await expect(admin.getByRole('button', { name: 'Victoires' })).toHaveCount(0);
    await expect(admin.getByRole('button', { name: '%' })).toHaveCount(0);
  });

  test('joueur : alerte « ton match commence », stats du direct + partage, fiche avec forme, badges et face-à-face', async ({ browser }) => {
    const { page: admin, players, byName } = await adminSetup(browser, 2);
    const tid = await launch(admin, { format: 'pools', playerIds: players.map((p) => p.id), poolCount: 1 });
    const [m] = await matchesOf(admin, tid);
    const j1 = await playerPage(browser, 'Joueur1');
    // l'admin lance le direct sur le match de Joueur1 : alerte dans l'app
    await admin.evaluate(([t, id]) => window.PP.data.liveWrite(t, id, 'a', 'a'), [tid, m.id]);
    const alert = j1.locator('#app-alert[data-alert="live"]');
    await expect(alert).toBeVisible({ timeout: 10000 });
    await expect(alert).toContainText('Ton match commence');
    // fin du match depuis le direct : le journal est gardé → stats
    const log = 'b'.repeat(6) + 'a'.repeat(11) + 'a'.repeat(11);
    await admin.evaluate(([t, id, l]) => window.PP.data.liveWrite(t, id, l, 'a'), [tid, m.id, log]);
    await score(admin, tid, m.id, [{ a: 11, b: 6 }, { a: 11, b: 0 }], true);
    await goto(j1, 't/' + tid + '/m/' + m.id);
    await expect(j1.locator('#match-stats')).toBeVisible();
    await expect(j1.locator('#moment-fort')).toBeVisible();
    await expect(j1.locator('#share-result')).toBeVisible();
    // fiche du vainqueur
    const winner = m.p1;
    const loserName = players.find((p) => p.id === m.p2).name;
    await goto(j1, 'j/' + winner);
    await expect(j1.locator('#form-card')).toBeVisible();
    await expect(j1.locator('#badges [data-badge="first"]')).toHaveClass(/on/);
    await expect(j1.locator('#badges [data-badge="remontada"]')).toHaveClass(/on/);
    await expect(j1.locator('#h2h-list [data-h2h="' + loserName + '"]')).toBeVisible();
    await expect(j1.locator('body')).not.toContainText(/\bnull\b/);
    // sa propre fiche : réglage du son des alertes
    await goto(j1, 'j/' + byName.Joueur1);
    await expect(j1.locator('#alerts-card')).toBeVisible();
    await expect(j1.locator('body')).not.toContainText(/\bnull\b/);
  });
});
