// v1.10 : grand message « Changez de côté » au set décisif (5 points) et cartes de résultats sur l'accueil admin. Aussi en profil Android.
const { test, expect } = require('@playwright/test');
const { openApp } = require('./helpers');
const { ADMIN, resetEmulators, createAdminUser } = require('./emu');

const BASE = 'http://127.0.0.1:8080/v1/projects/demo-pingpong/databases/(default)/documents';
const OWNER = { 'content-type': 'application/json', authorization: 'Bearer owner' };

test.beforeEach(async () => { await resetEmulators(); await createAdminUser(); });

async function adminIn(page) {
  await openApp(page, 'admin-login');
  await page.getByLabel('E-mail', { exact: true }).fill(ADMIN.email);
  await page.getByLabel('Mot de passe', { exact: true }).fill(ADMIN.password);
  await page.getByRole('button', { name: 'Connexion admin' }).click();
  await expect(page.getByRole('heading', { name: 'Joueurs' })).toBeVisible();
}

test('logique : au set décisif, changement de côté dès 5 points (pas dans les autres sets)', async ({ page }) => {
  await openApp(page, '');
  const r = await page.evaluate(() => {
    const L = window.PP.logic;
    const set1 = 'a'.repeat(11), set2 = 'b'.repeat(11);
    return {
      mid1: L.liveSides('a'.repeat(5), 2, 'a', 'a').swaps, // set 1 à 5-0 : pas de changement
      after1: L.liveSides(set1, 2, 'a', 'a').swaps, // fin du set 1
      dec4: L.liveSides(set1 + set2 + 'aaaa', 2, 'a', 'a').swaps,
      dec5: L.liveSides(set1 + set2 + 'aaaaa', 2, 'a', 'a').swaps,
    };
  });
  expect(r).toEqual({ mid1: 0, after1: 1, dec4: 2, dec5: 3 });
});

test('accueil admin : résultats en cartes, vainqueur en haut, score sur une ligne', async ({ page }) => {
  await adminIn(page);
  await page.evaluate(async () => {
    const D = window.PP.data;
    await D.createPlayer('Abderrahmane ATIF', '3001');
    await D.createPlayer('Karim YOUSSEFSEDDIQ', '3002');
  });
  const r = await (await fetch(BASE + '/pub/main/players', { headers: OWNER })).json();
  const p = {}; for (const d of r.documents) p[d.fields.name.stringValue.split(' ')[0]] = d.name.split('/').pop();
  const set = (a, b) => ({ mapValue: { fields: { a: { integerValue: String(a) }, b: { integerValue: String(b) } } } });
  const res = await fetch(BASE + '/pub/main/friendlies?documentId=f1', { method: 'POST', headers: OWNER, body: JSON.stringify({ fields: {
    p1: { stringValue: p.Abderrahmane }, p2: { stringValue: p.Karim }, setsToWin: { integerValue: '2' },
    sets: { arrayValue: { values: [set(11, 8), set(9, 11), set(11, 6)] } }, status: { stringValue: 'done' }, enteredBy: { stringValue: p.Abderrahmane },
    winner: { stringValue: p.Abderrahmane }, createdAt: { timestampValue: new Date().toISOString() }, confirmedAt: { timestampValue: new Date().toISOString() } } }) });
  expect(res.ok).toBe(true);
  await page.evaluate(() => { location.hash = '#home'; });
  const card = page.locator('#last-results .rcard');
  await expect(card).toHaveCount(1);
  await expect(card.locator('.rnames b')).toHaveText('Abderrahmane ATIF');
  await expect(card.locator('.loser')).toHaveText('Karim YOUSSEFSEDDIQ');
  await expect(card.locator('.pill')).toHaveText('Amical');
  await expect(card.locator('.rscore')).toHaveText('2-1');
  const [c, sc] = [await card.boundingBox(), await card.locator('.rscore').boundingBox()];
  expect(sc.height).toBeLessThan(44); // une seule ligne, pas « 2- / 1 »
  expect(sc.x + sc.width).toBeLessThanOrEqual(c.x + c.width);
  expect(sc.x).toBeGreaterThan(c.x + c.width / 2);
});
