// v2.0 : nouveau design — accueil « À toi de jouer », saisie qui se complète toute seule, direct en plein écran (Tourner),
// tournoi admin rangé en À jouer / Joués, menus « compte » et « ⋯ ». Lancé aussi en profil Android (voir playwright.config.js).
const { test, expect } = require('@playwright/test');
const { openApp, logout } = require('./helpers');
const { ADMIN, resetEmulators, createAdminUser } = require('./emu');

const goto = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash);
// Lecture sur le serveur, jamais depuis le cache local de la page.
const FIREBASE_VERSION = /FIREBASE_VERSION = '([^']+)'/.exec(require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8'))[1];
const matchesOf = (page, tid) => page.evaluate(async ({ id, cdn }) => {
  const F = await import(cdn + 'firebase-firestore.js');
  const snap = await F.getDocsFromServer(F.collection(window.PP.data.db, 'pub', 'main', 'tournaments', id, 'matches'));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}, { id: tid, cdn: 'https://www.gstatic.com/firebasejs/' + FIREBASE_VERSION + '/' });

test.describe('v2.0 parcours', () => {
  test.setTimeout(90000);
  test.beforeEach(async () => { await resetEmulators(); await createAdminUser(); });

  // Admin connecté, n joueurs, un tournoi en une poule (2 sets gagnants).
  async function setup(browser, n) {
    const page = await (await browser.newContext()).newPage();
    await openApp(page, 'admin-login');
    await page.getByLabel('E-mail', { exact: true }).fill(ADMIN.email);
    await page.getByLabel('Mot de passe', { exact: true }).fill(ADMIN.password);
    await page.getByRole('button', { name: 'Connexion admin' }).click();
    await expect(page.getByRole('heading', { name: 'Joueurs' })).toBeVisible();
    const r = await page.evaluate(async (count) => {
      const D = window.PP.data;
      for (let i = 1; i <= count; i++) await D.createPlayer('Joueur' + i + ' NOM' + i, String(1000 + i));
      const ps = await new Promise((res) => { const un = D.watchPlayers((p) => { un(); res(p); }); });
      const tid = await D.launchTournament({ name: 'Jeudi', date: '2026-12-24', format: 'pools', setsToWin: 2, playerIds: ps.map((p) => p.id), poolCount: 1 });
      return { tid, ids: Object.fromEntries(ps.map((p) => [p.name.split(' ')[0], p.id])) };
    }, n);
    return { page, ...r };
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

  test('joueur : de l’accueil à la saisie, le score se complète, l’adversaire confirme depuis son accueil', async ({ browser }) => {
    const { page: admin, tid, ids } = await setup(browser, 3);
    const p = await player(browser, 1);
    await expect(p.locator('#hello')).toHaveText('À toi de jouer, Joueur1');
    await expect(p.locator('#next-match .ttable')).toContainText('Toi');
    await expect(p.getByRole('link', { name: '1 autre match à jouer' })).toHaveAttribute('href', '#matchs');
    const mid = await p.locator('#next-match').getAttribute('data-next');
    await p.getByRole('link', { name: 'Saisir le score' }).click();
    // le joueur connecté est à gauche, les 2 cases d'un set sont de chaque côté
    await expect(p.locator('.tt-half').first()).toContainText('Toi');
    const send = p.getByRole('button', { name: 'Envoyer le score' });
    await expect(send).toBeInViewport({ ratio: 1 });
    const box = p.locator('#score-form .setrow input');
    await expect(box).toHaveCount(4);
    // points du perdant : 6 → 11, 10 → 12 ; un set chacun fait apparaître le 3e set
    await box.nth(1).fill('6');
    await expect(box.nth(0)).toHaveValue('11');
    await box.nth(2).fill('10');
    await expect(box.nth(3)).toHaveValue('12');
    await expect(box).toHaveCount(6);
    await expect(p.locator('#score-res')).toBeHidden();
    await box.nth(5).fill('9');
    await expect(p.locator('#score-res')).toHaveText('Tu gagnes 2 sets à 1');
    // corriger le 2e set : 2 sets à 0, le 3e devient inutile
    await box.nth(5).fill('');
    await box.nth(3).fill('4');
    await expect(box.nth(2)).toHaveValue('10');
    await box.nth(2).fill('11');
    await expect(p.locator('#score-res')).toHaveText('Tu gagnes 2 sets à 0');
    await expect(box).toHaveCount(4);
    await send.click();
    await expect(p.locator('#pending-note')).toBeVisible();
    const read = async () => (await matchesOf(admin, tid)).find((x) => x.id === mid);
    await expect.poll(read).toMatchObject({ status: 'pending', winner: ids.Joueur1 });
    const m = await read();
    const [mine, other] = m.p1 === ids.Joueur1 ? ['a', 'b'] : ['b', 'a'];
    expect(m.sets.map((s) => [s[mine], s[other]])).toEqual([[11, 6], [11, 4]]);
    // l'adversaire règle tout depuis son accueil
    const opp = Object.keys(ids).find((k) => ids[k] === (m.p1 === ids.Joueur1 ? m.p2 : m.p1));
    const o = await player(browser, Number(opp.replace('Joueur', '')));
    const card = o.locator('[data-confirm="' + mid + '"]');
    await expect(card).toContainText('Toi 0-2 Joueur1');
    await expect(card).toContainText('Jeudi, noté par Joueur1');
    // la carte suffit : pas d'alerte « Un score attend ta confirmation » par-dessus l'accueil
    await o.waitForTimeout(1500);
    await expect(o.locator('#app-alert')).toHaveCount(0);
    await card.getByRole('button', { name: 'Confirmer' }).click();
    await expect(card).toHaveCount(0);
    await expect.poll(async () => (await read()).status).toBe('done');
    // plus rien d'autre que ses propres matchs ; la date du tournoi est en français
    await goto(o, 't/' + tid);
    await expect(o.locator('#tournament-view .hero')).toContainText('24\u00a0déc.');
  });

  test('direct : plein écran, toucher une moitié = +1 en vertical, « Tourner » pivote et reste mémorisé', async ({ browser }) => {
    const { page, tid } = await setup(browser, 2);
    await goto(page, 'admin/t/' + tid);
    await page.locator('[data-match]').getByRole('link', { name: 'Direct' }).click();
    await page.locator('#toss-hand').click();
    await page.locator('#first-a').click();
    await page.locator('#left-a').click();
    await page.locator('#live-go').click();
    const halves = page.locator('#halves .half');
    await expect(page.locator('nav.bottom')).toBeHidden();
    await expect(page.locator('#live-screen .live-actions')).toBeInViewport({ ratio: 1 });
    await expect(halves).toHaveCount(2);
    await expect(halves.nth(1)).toBeInViewport({ ratio: 1 });
    const [t1, b1] = [await halves.nth(0).boundingBox(), await halves.nth(1).boundingBox()];
    expect(b1.y).toBeGreaterThan(t1.y + t1.height - 1); // l'un au-dessus de l'autre
    await page.touchscreen.tap(t1.x + t1.width / 2, t1.y + t1.height / 2).catch(() => page.mouse.click(t1.x + t1.width / 2, t1.y + t1.height / 2));
    await expect(page.locator('[data-pts="a"]')).toHaveText('1');
    // la réponse du serveur ne reconstruit pas la table (sinon un toucher en cours serait perdu)
    await page.locator('#halves').evaluate((el) => { el.dataset.same = '1'; });
    await expect.poll(async () => (await matchesOf(page, tid))[0].live.log).toBe('a');
    await page.waitForTimeout(300);
    await expect(page.locator('#halves')).toHaveAttribute('data-same', '1');
    // « −1 » ne compte pas un point au passage
    await halves.nth(0).getByRole('button', { name: /Retirer un point/ }).click();
    await expect(page.locator('[data-pts="a"]')).toHaveText('0');
    // Tourner : la table occupe la hauteur du téléphone, tout reste à l'écran et les points vont au bon joueur
    await page.locator('#live-rot').click();
    await expect(page.locator('#live-screen')).toHaveClass(/rot/);
    await expect(page.locator('#live-screen .live-actions')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('#live-rot')).toBeInViewport({ ratio: 1 });
    // (l'écran se redessine à chaque point reçu : on relit la position jusqu'à l'avoir)
    const v = page.viewportSize(), boxOf = async (loc) => { let b = null; await expect.poll(async () => { b = await loc.boundingBox(); return !!b; }).toBe(true); return b; };
    const h = await boxOf(page.locator('#halves'));
    expect(h.height).toBeGreaterThan(h.width);
    expect(h.height).toBeGreaterThan(v.height * 0.85);
    const right = await boxOf(halves.nth(1));
    await page.mouse.click(right.x + right.width / 2, right.y + right.height / 2);
    await expect(page.locator('[data-pts="b"]')).toHaveText('1');
    await expect(page.locator('[data-pts="a"]')).toHaveText('0');
    await page.reload();
    await expect(page.locator('#live-screen')).toHaveClass(/rot/);
    await page.locator('#live-rot').click();
    await expect(page.locator('#live-screen')).not.toHaveClass(/rot/);
    // « Quitter » rend l'écran normal, le match en direct est en tête de liste
    await page.getByRole('link', { name: '‹ Quitter' }).click();
    await expect(page.locator('nav.bottom')).toBeVisible();
    await expect(page.locator('[data-match]').first().getByRole('link', { name: 'Ouvrir' })).toBeVisible();
  });

  test('admin : À jouer / Joués / Classement, note après enregistrement, Valider un score en attente, menu « ⋯ »', async ({ browser }) => {
    const { page: admin, tid, ids } = await setup(browser, 3);
    await goto(admin, 'admin/t/' + tid);
    const tab = (id) => admin.locator('[data-mfilter="' + id + '"]');
    await expect(tab('todo')).toHaveText('À jouer 3');
    const first = admin.locator('[data-match]').first(), mid = await first.getAttribute('data-match');
    await first.getByRole('button', { name: 'Saisir' }).click();
    await first.locator('[data-set="1"][data-side="b"]').fill('5');
    await expect(first.locator('[data-set="1"][data-side="a"]')).toHaveValue('11');
    await first.locator('[data-set="2"][data-side="b"]').fill('8');
    await first.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(admin.locator('#saved-note')).toContainText('11-5 · 11-8 enregistré');
    await expect(admin.locator('[data-match="' + mid + '"]')).toHaveCount(0);
    await expect(tab('todo')).toHaveText('À jouer 2');
    await tab('done').click();
    await expect(admin.locator('[data-match="' + mid + '"] .pill')).toHaveText('Confirmé');
    await tab('rank').click();
    await expect(admin.locator('#tournament-section [data-standing]')).toHaveCount(3);
    // un joueur envoie un score : l'admin le valide en un geste, même si l'adversaire ne répond pas
    const m = (await matchesOf(admin, tid)).find((x) => x.status === 'todo');
    const p = await player(browser, Number(Object.keys(ids).find((k) => ids[k] === m.p1).replace('Joueur', '')));
    await p.evaluate(([t, id]) => window.PP.data.enterScore(t, id, [{ a: 11, b: 3 }, { a: 11, b: 4 }]), [tid, m.id]);
    await tab('todo').click();
    await admin.locator('[data-validate="' + m.id + '"]').click();
    await expect(tab('done')).toHaveText('Joués 2');
    // « ⋯ » : se ferme en touchant le fond, et en changeant d'écran
    await expect(admin.locator('#close-tournament')).toHaveCount(0);
    await admin.locator('#tournament-menu').click();
    await expect(admin.locator('#close-tournament')).toBeVisible();
    await admin.locator('.sheet-bg').click({ position: { x: 20, y: 20 } });
    await expect(admin.locator('#tournament-sheet')).toHaveCount(0);
    await admin.locator('#tournament-menu').click();
    await goto(admin, 'admin/tournaments');
    await expect(admin.locator('#tournament-sheet')).toHaveCount(0);
  });

  test('menu du compte : ma fiche, règles, se déconnecter ; tout tient en largeur', async ({ browser }) => {
    const { tid, ids } = await setup(browser, 3);
    const p = await player(browser, 2);
    await p.locator('#account-btn').click();
    await expect(p.locator('#account-sheet .sh-title')).toHaveText('Joueur2 NOM2');
    await p.getByRole('link', { name: 'Ma fiche' }).click();
    await expect(p).toHaveURL(new RegExp('#j/' + ids.Joueur2 + '$'));
    await expect(p.locator('#account-sheet')).toHaveCount(0);
    for (const h of ['home', 'matchs', 'matchs/amicaux', 't/' + tid, 'general', 'regles']) {
      await goto(p, h);
      await expect(p.locator('main')).not.toBeEmpty();
      expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), h).toBeLessThanOrEqual(0);
    }
    await expect(p.locator('nav.bottom a')).toHaveText(['Accueil', 'Matchs', 'Tournoi', 'Classement']);
    await logout(p);
    await expect(p.getByRole('button', { name: /ENTRER SUR LE COURT/ })).toBeVisible();
    await expect(p.locator('#account-btn')).toHaveCount(0);
  });
});
