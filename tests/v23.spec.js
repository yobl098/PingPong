// v2.3 : tous les tournois comptent, plusieurs tournois en même temps, fin automatique après 48 h sans match.
// Lancé aussi en profil Android (voir playwright.config.js).
const { test, expect } = require('@playwright/test');
const { openApp } = require('./helpers');
const { ADMIN, resetEmulators, createAdminUser } = require('./emu');

const H = 3600 * 1000;
const goto = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash);
// Accès direct à l'émulateur (droits complets) : vieillir un tournoi ou un match, lire l'état réel du serveur.
const REST = 'http://127.0.0.1:8080/v1/projects/demo-pingpong/databases/(default)/documents/pub/main/tournaments/';
const AUTH = { authorization: 'Bearer owner', 'content-type': 'application/json' };
const patch = async (path, fields) => {
  const r = await fetch(REST + path + '?' + Object.keys(fields).map((k) => 'updateMask.fieldPaths=' + k).join('&'), { method: 'PATCH', headers: AUTH, body: JSON.stringify({ fields }) });
  if (!r.ok) throw new Error(await r.text());
};
const ago = (h) => ({ timestampValue: new Date(Date.now() - h * H).toISOString() });
const read = async (path) => (await fetch(REST + path, { headers: AUTH })).json();
const statusOf = async (tid) => (await read(tid)).fields.status.stringValue;

test('règle des 48 h : dernière activité, score à confirmer, tournoi prévu plus tard', async ({ page }) => {
  await openApp(page, '');
  const r = await page.evaluate(() => {
    const L = window.PP.logic, h = 3600000, t0 = new Date('2026-12-20T18:00:00').getTime();
    const t = { status: 'live', date: '2026-12-20', createdAt: t0 };
    const end = (tt, ms) => { const e = L.autoEndAt({ ...t, ...tt }, ms || []); return e === null ? null : (e - t0) / h; };
    return { vide: end({}), match: end({}, [{ status: 'done', confirmedAt: t0 + 5 * h }, { status: 'todo' }]),
      direct: end({}, [{ status: 'todo', live: { log: 'ab', at: t0 + 7 * h } }]), finale: end({ finalsAt: t0 + 9 * h }),
      attente: end({}, [{ status: 'pending', sets: [] }]), plusTard: end({ date: '2026-12-22' }), termine: end({ status: 'done' }), sansDate: end({ createdAt: null }) };
  });
  expect(r).toEqual({ vide: 48, match: 53, direct: 55, finale: 57, attente: null, plusTard: 78, termine: null, sansDate: null });
});

test('badges : une victoire dans un tournoi entre amis compte', async ({ page }) => {
  await openApp(page, '');
  const on = await page.evaluate(() => {
    const m = { id: 'A1', pool: 'A', p1: 'a', p2: 'b', status: 'done', winner: 'a', sets: [{ a: 11, b: 3 }], confirmedAt: 1 };
    const t = { id: 't', friends: true, format: 'pools', playerIds: ['a', 'b'], pools: { A: ['a', 'b'] }, status: 'done' };
    return window.PP.logic.badges([t], { t: [m] }, [], 'a', () => true).filter((b) => b.on).map((b) => b.id);
  });
  expect(on).toEqual(['first', 'podium', 'champion']);
});

test.describe('v2.3 parcours', () => {
  test.setTimeout(90000);
  test.beforeEach(async () => { await resetEmulators(); await createAdminUser(); });
  // Un admin resté ouvert d'un test précédent terminerait les tournois vieillis du test suivant.
  test.afterEach(async ({ browser }) => { await Promise.all(browser.contexts().map((c) => c.close())); });

  async function admin(browser, seed) {
    const page = await (await browser.newContext()).newPage();
    await openApp(page, 'admin-login');
    await page.getByLabel('E-mail', { exact: true }).fill(ADMIN.email);
    await page.getByLabel('Mot de passe', { exact: true }).fill(ADMIN.password);
    await page.getByRole('button', { name: 'Connexion admin' }).click();
    await expect(page.getByRole('heading', { name: 'Joueurs' })).toBeVisible();
    if (seed) await page.evaluate(async () => { for (let i = 1; i <= 4; i++) await window.PP.data.createPlayer('Joueur' + i + ' NOM' + i, String(1000 + i)); });
    return page;
  }
  async function player(browser, i) {
    const page = await (await browser.newContext()).newPage();
    await openApp(page);
    await page.getByLabel('Nom', { exact: true }).fill('Joueur' + i + ' NOM' + i);
    await page.getByLabel('Code (4 ou 5 chiffres)', { exact: true }).fill(String(1000 + i));
    await page.getByRole('button', { name: /ENTRER SUR LE COURT/ }).click();
    await expect(page.locator('#hello')).toContainText('Joueur' + i);
    return page;
  }
  // Lance un tournoi de poules avec les joueurs donnés (numéros) ; date du jour par défaut.
  const launch = (page, name, nums, opts = {}) => page.evaluate(async ({ name, nums, opts }) => {
    const D = window.PP.data;
    const ps = await new Promise((res) => { const un = D.watchPlayers((p) => { if (p.length === 4) { setTimeout(() => un(), 0); res(p); } }); });
    const d = new Date(), date = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    return D.launchTournament({ name, date, format: 'pools', setsToWin: 1, poolCount: 1, playerIds: nums.map((n) => ps.find((p) => p.name.startsWith('Joueur' + n)).id), ...opts });
  }, { name, nums, opts });

  test('deux tournois créés par des joueurs en même temps : accueil, onglet Tournoi, affichage public, admin', async ({ browser }) => {
    const a = await admin(browser, true);
    const p1 = await player(browser, 1);
    await expect(p1.locator('#create-friends-t')).toBeVisible();
    const lundi = await launch(p1, 'Lundi', [1, 2], { friends: true });
    await expect(p1.locator('[data-live-t="' + lundi + '"]')).toBeVisible();
    // Un tournoi est en cours : un autre joueur peut quand même en créer un, depuis le bouton.
    const p3 = await player(browser, 3);
    await p3.locator('#create-friends-t').click();
    await expect(p3.locator('#friends-note')).toContainText('Il compte au classement');
    await p3.getByLabel('Nom du tournoi').fill('Mardi');
    for (const n of ['Joueur3 NOM3', 'Joueur4 NOM4']) await p3.getByLabel('Ajouter un joueur').selectOption({ label: n });
    await p3.getByRole('button', { name: '🏓 Lancer le tournoi' }).click();
    await expect(p3.locator('#auto-end')).toContainText('Sans nouveau match, se termine tout seul');
    const mardi = p3.url().split('#t/')[1];
    // L'onglet Tournoi mène au tournoi où le joueur est inscrit, pas au plus récent.
    await expect(p1.locator('nav.bottom a').nth(2)).toHaveAttribute('href', '#t/' + lundi);
    await expect(p3.locator('nav.bottom a').nth(2)).toHaveAttribute('href', '#t/' + mardi);
    // Affichage public : on choisit le tournoi.
    const v = await (await browser.newContext()).newPage();
    await openApp(v, 'public');
    await expect(v.locator('#tournament-view h2').first()).toHaveText('Mardi');
    await v.locator('[data-pick="' + lundi + '"]').click();
    await expect(v.locator('#tournament-view h2').first()).toHaveText('Lundi');
    // Admin : les deux tournois sur l'accueil ; Matchs s'ouvre sur celui qui a un score à valider.
    await p1.evaluate(async (tid) => { const D = window.PP.data; const ms = await new Promise((res) => { const un = D.watchMatches(tid, (m) => { if (m.length) { setTimeout(() => un(), 0); res(m); } }); });
      await D.enterScore(tid, ms[0].id, [{ a: 11, b: 6 }]); }, lundi);
    await goto(a, 'home');
    await expect(a.locator('#live-tournaments [data-live-t]')).toHaveCount(2);
    await expect(a.locator('#todo-pending b')).toHaveText('1');
    await expect(a.locator('#todo-play b')).toHaveText('1');
    await a.locator('#todo-pending').click();
    await expect(a.locator('#tournament-section h2.title')).toHaveText('Lundi');
    await expect(a.locator('[data-pick="' + lundi + '"]')).toHaveAttribute('aria-pressed', 'true');
    await a.locator('[data-validate]').click();
    // Le score validé ne fait pas sauter l'écran vers l'autre tournoi, et il compte au classement.
    await expect(a.locator('#tournament-section h2.title')).toHaveText('Lundi');
    await expect(a.locator('#progress-text')).toHaveText('1 match joué sur 1');
    await a.locator('[data-pick="' + mardi + '"]').click();
    await expect(a.locator('#tournament-section h2.title')).toHaveText('Mardi');
    await goto(v, 'general');
    await expect(v.locator('.gen .pts', { hasText: '506' })).toHaveCount(1); // le vainqueur, dans un tournoi créé par un joueur
  });

  test('48 h sans match : le tournoi est montré terminé, puis l’organisateur l’enregistre ; rien n’est effacé', async ({ browser }) => {
    const a = await admin(browser, true);
    const p1 = await player(browser, 1);
    const vieux = await launch(p1, 'Vieux', [1, 2, 3], { friends: true, date: '2026-12-01' });
    const joue = await launch(p1, 'Joué hier', [1, 2, 3], { friends: true, date: '2026-12-01' });
    const attente = await launch(p1, 'En attente', [1, 2, 3], { friends: true, date: '2026-12-01' });
    const samedi = await launch(p1, 'Prévu', [1, 2, 3], { friends: true, date: '2099-01-01' });
    const score = (tid) => a.evaluate((id) => window.PP.data.adminSetScore(id, 'A1', [{ a: 11, b: 6 }]), tid);
    await score(vieux); await score(joue);
    await p1.evaluate(async (tid) => { const D = window.PP.data, me = await new Promise((res) => { const un = D.watchPlayers((p) => { if (p.length === 4) { setTimeout(() => un(), 0); res(p.find((x) => x.name.startsWith('Joueur1')).id); } }); });
      const ms = await new Promise((res) => { const un = D.watchMatches(tid, (m) => { if (m.length) { setTimeout(() => un(), 0); res(m); } }); });
      await D.enterScore(tid, ms.find((m) => m.p1 === me || m.p2 === me).id, [{ a: 11, b: 6 }]); }, attente);
    // Ni l'admin ni l'organisateur ne sont là : on vieillit les tournois.
    await a.context().close(); await p1.context().close();
    await patch(vieux + '/matches/A1', { confirmedAt: ago(49) });
    await patch(joue + '/matches/A1', { confirmedAt: ago(47) });
    for (const t of [vieux, joue, attente, samedi]) await patch(t, { createdAt: ago(80) });
    // Un autre joueur : « Vieux » est passé, les trois autres sont en cours. Il n'a pas le droit de l'enregistrer.
    const p2 = await player(browser, 2);
    await expect(p2.locator('#live-tournaments [data-live-t]')).toHaveCount(3);
    await expect(p2.locator('#past')).toContainText('Vieux');
    await goto(p2, 't/' + vieux);
    await expect(p2.locator('#auto-end')).toHaveText('⏳ Terminé automatiquement : aucun match pendant 48 h.');
    await expect(p2.locator('#tournament-view .hero .pill.done')).toHaveText('Terminé');
    await goto(p2, 't/' + attente);
    await expect(p2.locator('#tournament-view h2').first()).toHaveText('En attente');
    await expect(p2.locator('#auto-end')).toHaveCount(0);
    expect(await statusOf(vieux)).toBe('live');
    // L'organisateur ouvre l'app : la fin est enregistrée, les matchs restent.
    const o = await player(browser, 1);
    await expect.poll(() => statusOf(vieux)).toBe('done');
    await expect(o.locator('#past')).toContainText('Vieux');
    expect((await read(vieux + '/matches')).documents).toHaveLength(3);
    for (const t of [joue, attente, samedi]) expect(await statusOf(t)).toBe('live');
    await goto(o, 'general');
    await expect(o.locator('.gen .v').filter({ hasText: /^2$|^1$/ }).first()).toBeVisible();
  });

  test('48 h sans match : l’admin enregistre la fin de n’importe quel tournoi', async ({ browser }) => {
    const a = await admin(browser, true);
    const tid = await launch(a, 'Officiel', [1, 2, 3], { date: '2026-12-01' });
    await goto(a, 'home');
    await expect(a.getByText('Voir le tournoi « Officiel »')).toBeVisible();
    await patch(tid, { createdAt: ago(49) });
    await expect.poll(() => statusOf(tid)).toBe('done');
    await expect(a.getByText('Aucun tournoi en cours.')).toBeVisible();
  });

  test('hors ligne, un tournoi n’est jamais terminé d’après le cache du téléphone', async ({ browser }) => {
    const a = await admin(browser, true);
    const tid = await launch(a, 'Vieux', [1, 2, 3], { date: '2026-12-01' });
    const ctx = await browser.newContext();
    const v = await ctx.newPage();
    await openApp(v, 'public');
    await expect(v.locator('#tournament-view h2').first()).toHaveText('Vieux');
    await a.context().close();
    await patch(tid, { createdAt: ago(49) });
    await expect(v.getByText('Aucun tournoi en cours pour le moment.')).toBeVisible();
    await ctx.route('http://127.0.0.1:8080/**', (route) => route.abort());
    await v.reload();
    await expect(v.locator('#tournament-view h2').first()).toHaveText('Vieux', { timeout: 20000 });
    await expect(v.locator('#tournament-view .live-badge')).toBeVisible();
  });
});
