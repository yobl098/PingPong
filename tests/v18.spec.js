// v1.8 : écran Joueurs de l'admin (liste compacte, recherche, « ➕ Nouveau », menu « ⋯ »). Aussi en profil Android.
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

test('liste compacte : formulaire ouvert si aucun joueur, recherche sans accents, compteur, menu ⋯', async ({ page }) => {
  await adminIn(page);
  await expect(page.locator('#create-player-form')).toBeVisible(); // aucun joueur : formulaire ouvert
  await page.evaluate(async () => {
    const D = window.PP.data;
    for (const [n, c] of [['Abdelaziz MOUKIL', '1001'], ['Anas EL OUARDIGHI', '1002'], ['Zoé BENNANI', '1003']]) await D.createPlayer(n, c);
  });
  await expect(page.locator('.prow')).toHaveCount(3);
  await page.locator('#new-player-btn').click(); // referme le formulaire
  await expect(page.locator('#create-player-form')).toBeHidden();
  await page.locator('#new-player-btn').click();
  await expect(page.locator('#create-player-form')).toBeVisible();
  await expect(page.locator('#players-count')).toHaveText('3 joueurs');
  // une ligne par joueur : prénom gros, NOM petit, bouton ⋯ (zone tactile ≥ 44 px)
  const row = page.locator('[data-player="Anas EL OUARDIGHI"]');
  await expect(row.locator('b')).toHaveText('Anas');
  await expect(row.locator('small')).toHaveText('EL OUARDIGHI');
  const box = await row.locator('.dots').boundingBox();
  expect(box.height).toBeGreaterThanOrEqual(44);
  // recherche insensible aux accents et à la casse
  await page.locator('#player-search').fill('zoe');
  await expect(page.locator('.prow')).toHaveCount(1);
  await page.locator('#player-search').fill('xyz');
  await expect(page.locator('#players-list')).toHaveText('Aucun joueur ne correspond.');
  await page.locator('#player-search').fill('');
  // menu ⋯ : arbitre → étiquette + compteur ; Échap ferme ; lien vers la fiche
  await page.getByRole('button', { name: 'Options de Abdelaziz MOUKIL' }).click();
  const sheet = page.locator('#player-sheet');
  await expect(sheet.locator('.sh-title')).toHaveText('Abdelaziz MOUKIL');
  await sheet.getByRole('button', { name: 'Rôle arbitre de Abdelaziz MOUKIL' }).click();
  await expect(sheet.getByRole('button', { name: 'Rôle arbitre de Abdelaziz MOUKIL' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-player="Abdelaziz MOUKIL"] .tag.ref')).toBeVisible();
  await expect(page.locator('#players-count')).toHaveText('3 joueurs · 1 arbitre');
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await page.getByRole('button', { name: 'Options de Zoé BENNANI' }).click();
  await sheet.getByRole('link', { name: /Voir sa fiche/ }).click();
  await expect(page).toHaveURL(/#j\//);
  await expect(page.locator('#form-card')).toBeVisible();
});
