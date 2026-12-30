// v2.5 : la finale perdue ne coûte aucun point ; en haut de l'accueil, valider un amical en attente ou en créer un.
// Lancé aussi en profil Android (voir playwright.config.js).
const { test, expect } = require('@playwright/test');
const { openApp } = require('./helpers');
const { ADMIN, resetEmulators, createAdminUser } = require('./emu');

const goto = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash);

test('points : perdre la finale ne coûte rien dès 4 joueurs ; les autres matchs ne changent pas', async ({ page }) => {
  await openApp(page, '');
  const r = await page.evaluate(() => {
    const L = window.PP.logic, D0 = Date.parse('2026-12-29T20:00:00Z'); L.POINTS_FROM = D0;
    const m = (id, round, slot, w, l, i, over = {}) => ({ id, round, slot, p1: w, p2: l, winner: w, status: 'done', sets: [{ a: 11, b: 5 }], confirmedAt: D0 + i * 1000, ...over });
    // Demies : a bat d, b bat c. Finale : a bat b. 3e place : c bat d.
    const ms = (over) => [m('r1s0', 1, 0, 'a', 'd', 1), m('r1s1', 1, 1, 'b', 'c', 2), m('r2s0', 2, 0, 'a', 'b', 3, over), m('p3', 2, 1, 'c', 'd', 4, { third: true })];
    const t = { id: 't', format: 'elim', playerIds: ['a', 'b', 'c', 'd'], status: 'done' };
    const of = (tt, mm, p) => L.pointsHistory([tt], { t: mm }, p).map((x) => x.delta + (x.free ? ' libre' : ''));
    const pts = (tt, mm) => Object.fromEntries(L.generalStandings([tt], { t: mm }).map((x) => [x.pid, [x.points, x.wins, x.losses]]));
    const all = ms(), open = all.map((x) => (x.id === 'p3' ? { ...x, status: 'todo', winner: null } : x));
    const old = all.map((x) => ({ ...x, confirmedAt: x.confirmedAt - 1e7 }));
    const three = [m('r1s0', 1, 0, 'a', 'c', 1), m('r2s0', 2, 0, 'a', 'b', 2)];
    const pool = { id: 't', format: 'pools', playerIds: ['a', 'b', 'c', 'd'], pools: { A: ['a', 'b', 'c', 'd'] }, status: 'done' };
    const poolsko = { ...t, format: 'poolsko', pools: { A: ['a', 'c'], B: ['b', 'd'] } };
    const league = [{ id: 'A1', pool: 'A', p1: 'a', p2: 'c', winner: 'a', status: 'done', sets: [{ a: 11, b: 5 }], confirmedAt: D0 }];
    return { points: pts(t, all), a: of(t, all, 'a'), b: of(t, all, 'b'), c: of(t, all, 'c'), d: of(t, all, 'd'), sansP3: of(t, open, 'b'), avant: of(t, old, 'b'),
      trois: of({ ...t, playerIds: ['a', 'b', 'c'] }, three, 'b'), poules: [L.finalOf(pool, league), of(pool, league, 'c')], poulesTableau: of(poolsko, [...league, ...all], 'b'),
      aJouer: L.finalOf(t, all.map((x) => (x.id === 'r2s0' ? { ...x, status: 'todo', winner: null } : x))).id };
  });
  expect(r).toEqual({
    points: { a: [518, 2, 0], b: [509, 1, 1], c: [501, 1, 1], d: [490, 0, 2] },
    a: ['6', '6', '6'], b: ['6', '0 libre', '3'], c: ['-5', '6'], d: ['-5', '-5'],
    sansP3: ['6', '0 libre'], avant: ['6', '-5'], trois: ['-5'], poules: [null, ['-5']], poulesTableau: ['6', '0 libre', '3'], aJouer: 'r2s0' });
});

test('règles : « Finale sans perte » est expliquée', async ({ page }) => {
  await openApp(page, 'regles');
  await expect(page.locator('#final-free')).toHaveText('Finale sans perte. Dès 4 joueurs, perdre la finale ne coûte aucun point. Le finaliste garde son bonus.');
});

test.describe('v2.5 parcours', () => {
  test.setTimeout(90000);
  test.beforeEach(async () => { await resetEmulators(); await createAdminUser(); });
  test.afterEach(async ({ browser }) => { for (const c of browser.contexts()) await c.close(); });

  test('accueil : rien à valider, le bouton du haut crée un match amical, avec ou sans tournoi en cours', async ({ browser }) => {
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
    const btn = p.getByRole('link', { name: '🤝 Créer un match amical' });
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
  });

  test('accueil : un amical attend ma validation, il passe en premier ; une fois validé, le bouton redevient « Créer »', async ({ browser }) => {
    const a = await (await browser.newContext()).newPage();
    await openApp(a, 'admin-login');
    await a.getByLabel('E-mail', { exact: true }).fill(ADMIN.email);
    await a.getByLabel('Mot de passe', { exact: true }).fill(ADMIN.password);
    await a.getByRole('button', { name: 'Connexion admin' }).click();
    await expect(a.getByRole('heading', { name: 'Joueurs' })).toBeVisible();
    await a.evaluate(async () => { for (let i = 1; i <= 2; i++) await window.PP.data.createPlayer('Joueur' + i + ' NOM' + i, String(1000 + i)); });
    const enter = async (i) => {
      const p = await (await browser.newContext()).newPage();
      await openApp(p);
      await p.getByLabel('Nom', { exact: true }).fill('Joueur' + i + ' NOM' + i);
      await p.getByLabel('Code (4 ou 5 chiffres)', { exact: true }).fill(String(1000 + i));
      await p.getByRole('button', { name: /ENTRER SUR LE COURT/ }).click();
      await expect(p.locator('#hello')).toContainText('Joueur' + i);
      return p;
    };
    const p1 = await enter(1), p2 = await enter(2);
    const send = () => p1.evaluate(async () => { const D = window.PP.data;
      const ps = await new Promise((res) => { const un = D.watchPlayers((x) => { if (x.length === 2) { setTimeout(() => un(), 0); res(x); } }); });
      await D.createFriendly(ps.find((x) => x.name.startsWith('Joueur2')).id, 1, [{ a: 11, b: 6 }]); });
    await send();
    const box = p2.locator('#home-friendly');
    await expect(box.locator('.kicker')).toHaveText('🤝 Match amical à valider');
    await expect(p2.locator('.conf')).toHaveCount(1); // une seule fois sur l'accueil
    await expect(box.locator('.conf')).toContainText('Toi 6-11 Joueur1');
    await expect(p2.locator('#hello')).toHaveText('À toi de jouer, Joueur2');
    const ok = box.getByRole('button', { name: '✓ Valider' }), create = box.getByRole('link', { name: 'Créer un match amical' });
    await expect(ok).toBeInViewport();
    expect((await ok.boundingBox()).y).toBeLessThan((await create.boundingBox()).y);
    // Celui qui a noté le score n'a rien à valider : son bouton sert à créer.
    await expect(p1.locator('#home-friendly .conf')).toHaveCount(0);
    await expect(p1.getByRole('link', { name: '🤝 Créer un match amical' })).toBeVisible();
    await ok.click();
    await expect(p2.locator('.conf')).toHaveCount(0);
    await expect(p2.getByRole('link', { name: '🤝 Créer un match amical' })).toBeVisible();
    await expect(p2.locator('#hello')).toHaveText('Salut Joueur2');
    // Contester efface le match, après une question.
    await send();
    p2.once('dialog', (d) => d.accept());
    await box.getByRole('button', { name: 'Contester' }).click();
    await expect(p2.locator('.conf')).toHaveCount(0);
    await goto(p2, 'matchs/amicaux');
    await expect(p2.locator('[data-friendly]')).toHaveCount(1);
    await expect(p2.locator('[data-friendly] .pill')).toHaveText('Défaite');
  });

  test('fiche du finaliste : la finale perdue vaut 0, le bonus reste', async ({ browser }) => {
    const a = await (await browser.newContext()).newPage();
    await openApp(a, 'admin-login');
    await a.getByLabel('E-mail', { exact: true }).fill(ADMIN.email);
    await a.getByLabel('Mot de passe', { exact: true }).fill(ADMIN.password);
    await a.getByRole('button', { name: 'Connexion admin' }).click();
    await expect(a.getByRole('heading', { name: 'Joueurs' })).toBeVisible();
    const { tid, second } = await a.evaluate(async () => {
      const D = window.PP.data;
      for (let i = 1; i <= 4; i++) await D.createPlayer('Joueur' + i + ' NOM' + i, String(1000 + i));
      const ps = await new Promise((res) => { const un = D.watchPlayers((x) => { if (x.length === 4) { setTimeout(() => un(), 0); res(x); } }); });
      const tid = await D.launchTournament({ name: 'Coupe', date: '2026-12-30', format: 'elim', setsToWin: 1, playerIds: ps.map((x) => x.id) });
      const when = (mid, ok) => new Promise((res) => { const un = D.watchMatches(tid, (l) => { const m = l.find((x) => x.id === mid); if (m && ok(m)) { setTimeout(() => un(), 0); res(m); } }); });
      for (const mid of ['r1s0', 'r1s1', 'r2s0']) { await when(mid, (m) => m.p1 && m.p2); await D.adminSetScore(tid, mid, [{ a: 11, b: 6 }]); }
      const f = await when('r2s0', (m) => m.status === 'done');
      return { tid, second: f.winner === f.p1 ? f.p2 : f.p1 };
    });
    await goto(a, 'j/' + second);
    const card = a.locator('#player-card');
    await expect(card.locator('.hero')).toContainText('509 pts');
    await expect(card.locator('.row', { hasText: 'Coupe · finale sans perte' })).toHaveCount(1);
    await expect(card.locator('.row', { hasText: 'finale sans perte' }).locator('.delta')).toHaveCount(0);
    await expect(card.locator('[data-bonus="2"]')).toContainText('+3');
    await goto(a, 't/' + tid);
    await a.getByRole('button', { name: '🏆 Résultats' }).click();
    await expect(a.locator('.place').first()).toContainText('bonus +3');
  });
});
