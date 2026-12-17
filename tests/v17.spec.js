// v1.7 : tirage au sort (service + côtés), écran du direct à l'horizontale, changement de côté automatique,
// filtre par statut des tournois. Lancé aussi en profil Android (voir playwright.config.js).
const { test, expect } = require('@playwright/test');
const { openApp } = require('./helpers');
const { ADMIN, resetEmulators, createAdminUser } = require('./emu');

const goto = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash);

test('liveSides : changement après chaque set et à 5 points du set décisif (ITTF 2.14)', async ({ page }) => {
  await openApp(page);
  const r = await page.evaluate(() => {
    const S = (log, stw, left) => window.PP.logic.liveSides(log, stw, 'a', left);
    const a11 = 'a'.repeat(11), b11 = 'b'.repeat(11);
    return {
      start: S('', 2, 'b'),
      set2: S(a11, 2, 'a'),
      set3at4: S(a11 + b11 + 'aaaa', 2, 'a'),
      set3at5: S(a11 + b11 + 'aaaaa', 2, 'a'),
      oneSet4: S('bbbb', 1, 'a'),
      oneSet5: S('bbbbb', 1, 'a'),
      over: S(a11 + a11, 2, 'a'),
    };
  });
  expect(r.start).toEqual({ left: 'b', swaps: 0 });
  expect(r.set2).toEqual({ left: 'b', swaps: 1 });
  expect(r.set3at4).toEqual({ left: 'a', swaps: 2 });
  expect(r.set3at5).toEqual({ left: 'b', swaps: 3 });
  expect(r.oneSet4.swaps).toBe(0);
  expect(r.oneSet5).toEqual({ left: 'b', swaps: 1 });
  expect(r.over.swaps).toBe(1);
});

test.describe('v1.7 parcours', () => {
  test.setTimeout(90000);
  test.beforeEach(async () => { await resetEmulators(); await createAdminUser(); });

  async function adminWithMatch(browser, viewport) {
    const ctx = await browser.newContext(viewport ? { viewport } : {});
    const page = await ctx.newPage();
    await openApp(page, 'admin-login');
    await page.getByLabel('E-mail', { exact: true }).fill(ADMIN.email);
    await page.getByLabel('Mot de passe', { exact: true }).fill(ADMIN.password);
    await page.getByRole('button', { name: 'Connexion admin' }).click();
    await expect(page.getByRole('heading', { name: 'Joueurs' })).toBeVisible();
    const tid = await page.evaluate(async () => {
      const D = window.PP.data;
      for (let i = 1; i <= 2; i++) await D.createPlayer('Joueur' + i, String(1000 + i));
      const ps = await new Promise((res) => { const un = D.watchPlayers((p) => { un(); res(p); }); });
      return D.launchTournament({ name: 'Direct', date: '2026-12-17', format: 'pools', setsToWin: 2, playerIds: ps.map((p) => p.id), poolCount: 1 });
    });
    const m = await page.evaluate((id) => new Promise((res) => { const un = window.PP.data.watchMatches(id, (ms) => { un(); res(ms[0]); }); }), tid);
    return { ctx, page, tid, m };
  }
  const liveOf = (page, tid) => page.evaluate((id) => new Promise((res) => { const un = window.PP.data.watchMatches(id, (ms) => { un(); res(ms[0].live || null); }); }), tid);

  test('tirage au sort : service + côtés enregistrés, refaire, choix à la main', async ({ browser }) => {
    const { ctx, page, tid, m } = await adminWithMatch(browser);
    await goto(page, 't/' + tid + '/m/' + m.id);
    await page.locator('#start-live').click();
    await expect(page.locator('#live-setup')).toContainText('Tirage au sort');
    const first = await page.locator('#toss-server').getAttribute('data-first');
    expect(['a', 'b']).toContain(first);
    await expect(page.locator('#toss-sides .side')).toHaveCount(2);
    // en 40 tirages, le service et le côté changent au moins une fois (hasard)
    const seen = new Set();
    for (let i = 0; i < 40 && seen.size < 4; i++) {
      await page.locator('#toss-again').click();
      seen.add((await page.locator('#toss-server').getAttribute('data-first')) + (await page.locator('#toss-sides .side').first().getAttribute('data-left')));
    }
    expect(seen.size).toBeGreaterThan(1);
    // à la main : Joueur2 (b) sert, Joueur2 à gauche
    await page.locator('#toss-hand').click();
    await page.locator('#first-b').click();
    await page.locator('#left-b').click();
    await expect(page.locator('#toss-sides .side').first()).toContainText('🏓');
    await page.locator('#live-go').click();
    await expect(page.locator('#halves')).toHaveAttribute('data-left', 'b');
    await expect(page.locator('#halves .half').first()).toHaveAttribute('data-half', 'b');
    await expect.poll(() => liveOf(page, tid)).toMatchObject({ log: '', first: 'b', left: 'b' });
    await ctx.close();
  });

  test('à l’horizontale : gauche / droite, toucher la moitié = +1, changement de côté après le set, ⇄', async ({ browser }) => {
    const { ctx, page, tid, m } = await adminWithMatch(browser, { width: 740, height: 360 });
    await goto(page, 't/' + tid + '/m/' + m.id);
    await page.locator('#start-live').click();
    await page.locator('#toss-hand').click();
    await page.locator('#first-a').click();
    await page.locator('#left-a').click();
    await page.locator('#live-go').click();
    const halves = page.locator('#halves .half');
    // côte à côte, l'en-tête et la barre du bas sont cachés
    const [l, r] = [await halves.nth(0).boundingBox(), await halves.nth(1).boundingBox()];
    expect(r.x).toBeGreaterThan(l.x + l.width - 1);
    expect(Math.abs(r.y - l.y)).toBeLessThan(2);
    await expect(page.locator('nav.bottom')).toBeHidden();
    await expect(page.locator('#live-screen .plus').first()).toBeHidden();
    // 11 points pour a en touchant sa moitié (à gauche)
    for (let i = 0; i < 11; i++) await halves.nth(0).click({ position: { x: 30, y: 60 } });
    await expect(page.locator('#side-change')).toContainText('Changez de côté !');
    await expect(page.locator('#side-why')).toHaveText('Fin du set 1');
    await expect(page.locator('#side-detail')).toHaveText('Sets : 1 – 0');
    await expect(page.locator('#side-note')).toHaveCount(0);
    // v1.11 : le message tient dans l'écran à l'horizontale (bouton OK visible)
    await expect(page.locator('#side-ok')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('#halves')).toHaveAttribute('data-left', 'b');
    await expect(page.locator('[data-pts="a"]')).toHaveText('0');
    await expect.poll(async () => (await liveOf(page, tid)).log).toBe('a'.repeat(11));
    // le message reste jusqu'au « OK » de l'arbitre, puis on reprend ; ⇄ inverse à la main
    await page.locator('#side-ok').click();
    await expect(page.locator('#side-change')).toHaveCount(0);
    await halves.nth(1).click({ position: { x: 30, y: 60 } });
    await expect(page.locator('#side-change')).toHaveCount(0);
    await page.locator('#live-flip').click();
    await expect(page.locator('#halves')).toHaveAttribute('data-left', 'a');
    // −1 ne compte pas de point en plus
    await page.getByRole('button', { name: /Retirer un point/ }).first().click();
    await expect.poll(async () => (await liveOf(page, tid)).log).toBe('a'.repeat(11));
    await ctx.close();
  });
});
