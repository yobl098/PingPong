// v1.9 : l'admin valide, corrige ou supprime un match amical « À confirmer ». Aussi en profil Android.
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

async function pids() {
  const r = await (await fetch(BASE + '/pub/main/players', { headers: OWNER })).json();
  const out = {};
  for (const d of r.documents || []) out[d.fields.name.stringValue] = d.name.split('/').pop();
  return out;
}

async function seedFriendly(id, p1, p2, a, b) {
  const set = { mapValue: { fields: { a: { integerValue: String(a) }, b: { integerValue: String(b) } } } };
  const r = await fetch(BASE + '/pub/main/friendlies?documentId=' + id, { method: 'POST', headers: OWNER, body: JSON.stringify({ fields: {
    p1: { stringValue: p1 }, p2: { stringValue: p2 }, setsToWin: { integerValue: '1' }, sets: { arrayValue: { values: [set] } },
    status: { stringValue: 'pending' }, enteredBy: { stringValue: p1 }, winner: { stringValue: a > b ? p1 : p2 },
    createdAt: { timestampValue: new Date().toISOString() } } }) });
  if (!r.ok) throw new Error('seed amical : ' + r.status);
}

async function friendly(id) {
  const r = await fetch(BASE + '/pub/main/friendlies/' + id, { headers: OWNER });
  return r.ok ? (await r.json()).fields : null;
}

test('admin › Matchs › Amicaux : Valider, Corriger, Supprimer un amical à confirmer', async ({ page }) => {
  await adminIn(page);
  await page.evaluate(async () => { for (const [n, c] of [['Karim', '2001'], ['Nadia', '2002']]) await window.PP.data.createPlayer(n, c); });
  const p = await pids();
  await seedFriendly('f1', p.Karim, p.Nadia, 11, 7);
  await seedFriendly('f2', p.Nadia, p.Karim, 11, 9);
  await seedFriendly('f3', p.Karim, p.Nadia, 11, 3);
  await page.evaluate(() => { location.hash = '#matchs/amicaux'; });
  await expect(page.locator('[data-friendly]')).toHaveCount(3);
  await expect(page.locator('[data-fvalidate]')).toHaveCount(3);
  const okBox = await page.locator('[data-fvalidate="f1"]').boundingBox();
  expect(okBox.height).toBeGreaterThanOrEqual(44);

  // Corriger : le vainqueur change
  await page.locator('[data-fcorrect="f2"]').click();
  await page.locator('[data-friendly="f2"] input[data-set="1"][data-side="a"]').fill('8');
  await page.locator('[data-friendly="f2"] input[data-set="1"][data-side="b"]').fill('11');
  // une mise à jour en direct (ici : Valider un autre amical) ne doit pas effacer la saisie
  // Valider : confirmé tout de suite, les boutons disparaissent
  await page.locator('[data-fvalidate="f1"]').click();
  await expect(page.locator('[data-friendly="f1"] .pill')).toHaveText('Confirmé');
  await expect(page.locator('[data-fvalidate="f1"]')).toHaveCount(0);
  await expect.poll(async () => (await friendly('f1')).status.stringValue).toBe('done');

  await page.getByRole('button', { name: 'Corriger et valider' }).click();
  await expect(page.locator('[data-friendly="f2"] .pill')).toHaveText('Confirmé');
  await expect.poll(async () => { const f2 = await friendly('f2'); return f2.status.stringValue + ' ' + f2.winner.stringValue; }).toBe('done ' + p.Karim);

  // Supprimer (avec confirmation)
  page.once('dialog', (d) => d.accept());
  await page.locator('[data-fdelete="f3"]').click();
  await expect(page.locator('[data-friendly="f3"]')).toHaveCount(0);
  await expect.poll(() => friendly('f3')).toBeNull();
});
