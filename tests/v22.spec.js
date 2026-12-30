// v2.2 : l'accueil et « Mes matchs » montrent tous les tournois en cours (pas seulement le plus récent),
// et le classement garde de la place pour les points à virgule. Lancé aussi en profil Android (voir playwright.config.js).
const { test, expect } = require('@playwright/test');
const { openApp } = require('./helpers');
const { ADMIN, resetEmulators, createAdminUser } = require('./emu');

const goto = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash);
// Lecture sur le serveur, jamais depuis le cache local de la page.
const FIREBASE_VERSION = /FIREBASE_VERSION = '([^']+)'/.exec(require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8'))[1];
const matchesOf = (page, tid) => page.evaluate(async ({ id, cdn }) => {
  const F = await import(cdn + 'firebase-firestore.js');
  const snap = await F.getDocsFromServer(F.collection(window.PP.data.db, 'pub', 'main', 'tournaments', id, 'matches'));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}, { id: tid, cdn: 'https://www.gstatic.com/firebasejs/' + FIREBASE_VERSION + '/' });

test.describe('v2.2 parcours', () => {
  test.setTimeout(90000);
  test.beforeEach(async () => { await resetEmulators(); await createAdminUser(); });

  // Deux tournois en cours : « Ancien » (joueurs 1 à 3, matchs à jouer) et « Récent » (joueurs 1 et 2, à finir ou déjà joué).
  async function setup(browser, recentDone) {
    const page = await (await browser.newContext()).newPage();
    await openApp(page, 'admin-login');
    await page.getByLabel('E-mail', { exact: true }).fill(ADMIN.email);
    await page.getByLabel('Mot de passe', { exact: true }).fill(ADMIN.password);
    await page.getByRole('button', { name: 'Connexion admin' }).click();
    await expect(page.getByRole('heading', { name: 'Joueurs' })).toBeVisible();
    const r = await page.evaluate(async (done) => {
      const D = window.PP.data;
      for (let i = 1; i <= 4; i++) await D.createPlayer('Joueur' + i + ' NOM' + i, String(1000 + i));
      const ps = await new Promise((res) => { const un = D.watchPlayers((p) => { un(); res(p); }); });
      const id = (n) => ps.find((p) => p.name.startsWith('Joueur' + n)).id;
      const base = { format: 'pools', setsToWin: 1, poolCount: 1 };
      const fini = await D.launchTournament({ ...base, name: 'Fini', date: '2026-12-10', playerIds: [id(1), id(2)] });
      await D.closeTournament(fini);
      const ancien = await D.launchTournament({ ...base, name: 'Ancien', date: '2026-12-16', playerIds: [id(1), id(2), id(3)] });
      const recent = await D.launchTournament({ ...base, name: 'Récent', date: '2026-12-18', playerIds: [id(1), id(2)] });
      if (done) {
        const ms = await new Promise((res) => { const un = D.watchMatches(recent, (m) => { un(); res(m); }); });
        await D.adminSetScore(recent, ms[0].id, [{ a: 11, b: 5 }]);
      }
      return { ancien, recent };
    }, recentDone);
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

  test('deux tournois en cours : le match de l’ancien tournoi est proposé, les deux sont listés comme en cours', async ({ browser }) => {
    const { ancien, recent } = await setup(browser, true);
    const p = await player(browser, 1);
    // Le tournoi récent n'a plus rien à jouer pour lui : le prochain match vient de l'ancien.
    await expect(p.locator('#hello')).toHaveText('À toi de jouer, Joueur1');
    await expect(p.locator('#next-match .kicker')).toHaveText('Prochain match, Ancien, poule A');
    await expect(p.getByRole('link', { name: 'Saisir le score' })).toHaveAttribute('href', new RegExp('^#t/' + ancien + '/m/'));
    await expect(p.getByRole('link', { name: '1 autre match à jouer' })).toHaveAttribute('href', '#matchs');
    await expect(p.locator('[data-live-t]')).toHaveCount(2);
    await expect(p.locator('[data-live-t="' + recent + '"]')).toContainText('1 match joué sur 1');
    await expect(p.locator('[data-live-t="' + ancien + '"]')).toContainText('En cours');
    // « Tournois passés » ne contient que le tournoi clôturé.
    await expect(p.locator('#past .tcard')).toHaveCount(1);
    await expect(p.locator('#past')).toContainText('Fini');
    // Mes matchs : les deux tournois, celui où il reste un match d'abord.
    await goto(p, 'matchs');
    await expect(p.locator('#matchs-screen .mlist h2')).toHaveText(['Ancien', 'Récent']);
    await expect(p.locator('#matchs-screen').getByRole('link', { name: 'Saisir', exact: true })).toHaveCount(2);
  });

  test('deux tournois en cours : saisir, confirmer et contester agissent sur le bon tournoi', async ({ browser }) => {
    const { page: admin, ancien, recent } = await setup(browser, false);
    const one = await player(browser, 1);
    // Les matchs du tournoi le plus récent passent d'abord ; en tout : 1 (Récent) + 2 (Ancien).
    await expect(one.locator('#next-match .kicker')).toHaveText('Prochain match, Récent, poule A');
    await expect(one.getByRole('link', { name: '2 autres matchs à jouer' })).toBeVisible();
    await one.evaluate(async ([a, r]) => {
      const D = window.PP.data;
      const get = (t) => new Promise((res) => { const un = D.watchMatches(t, (m) => { un(); res(m); }); });
      const ps = await new Promise((res) => { const un = D.watchPlayers((p) => { un(); res(p); }); });
      const two = ps.find((p) => p.name.startsWith('Joueur2')).id, me = ps.find((p) => p.name.startsWith('Joueur1')).id;
      for (const t of [a, r]) { const m = (await get(t)).find((x) => [x.p1, x.p2].includes(me) && [x.p1, x.p2].includes(two)); await D.enterScore(t, m.id, [{ a: 11, b: 5 }]); }
    }, [ancien, recent]);
    const two = await player(browser, 2);
    const conf = (name) => two.locator('.conf', { hasText: name + ', noté par Joueur1' });
    await expect(two.locator('.conf')).toHaveCount(2);
    await conf('Ancien').getByRole('button', { name: 'Confirmer' }).click();
    await expect(two.locator('.conf')).toHaveCount(1);
    two.once('dialog', (d) => d.accept());
    await conf('Récent').getByRole('button', { name: 'Contester' }).click();
    await expect(two.locator('.conf')).toHaveCount(0);
    const states = () => Promise.all([ancien, recent].map(async (id) => (await matchesOf(admin, id)).map((m) => m.status).sort()));
    await expect.poll(states).toEqual([['done', 'todo', 'todo'], ['todo']]);
  });

  test('un arbitre voit les matchs à arbitrer de tous les tournois en cours, un non-inscrit voit les deux tournois', async ({ browser }) => {
    const { page: admin } = await setup(browser, false);
    await admin.evaluate(async () => {
      const D = window.PP.data;
      const ps = await new Promise((res) => { const un = D.watchPlayers((p) => { un(); res(p); }); });
      await D.setPlayerReferee(ps.find((p) => p.name.startsWith('Joueur4')).id, true);
    });
    const p = await player(browser, 4);
    await expect(p.locator('#to-referee [data-ref]')).toHaveCount(4);
    await expect(p.locator('#to-referee')).toContainText('Ancien');
    await expect(p.locator('#to-referee')).toContainText('Récent');
    await expect(p.locator('[data-live-t]')).toHaveCount(2);
    await expect(p.getByText('Tu ne joues dans aucun tournoi en cours.')).toBeVisible();
    await goto(p, 'matchs');
    await expect(p.locator('#referee-block .btn.gold')).toHaveCount(4);
    await expect(p.locator('#referee-block .sub')).toHaveText(['Récent', 'Ancien']);
  });

  test('direct : des points tapés plus vite que le réseau, « Valider » n’attend pas un envoi par point', async ({ browser }) => {
    const { page: admin, ancien } = await setup(browser, true);
    const m = (await matchesOf(admin, ancien))[0];
    // Réseau lent : chaque envoi du direct prend 700 ms (11 points l'un après l'autre = plus de 7 s).
    await admin.evaluate(() => {
      const D = window.PP.data, write = D.liveWrite;
      window.__writes = 0;
      D.liveWrite = async (...a) => { window.__writes++; await new Promise((r) => setTimeout(r, 700)); return write(...a); };
    });
    await goto(admin, 'admin/live/' + ancien + '/' + m.id);
    await admin.locator('#toss-hand').click();
    await admin.locator('#first-a').click();
    await admin.locator('#left-a').click();
    await admin.locator('#live-go').click();
    await expect(admin.locator('[data-half="a"] .plus')).toBeVisible();
    const before = await admin.evaluate(() => window.__writes);
    for (let i = 0; i < 11; i++) {
      await admin.locator('[data-half="a"] .plus').click();
      if (i === 4) await admin.locator('#side-ok').click();
    }
    await admin.locator('#live-validate').click();
    await expect.poll(async () => (await matchesOf(admin, ancien)).find((x) => x.id === m.id).status, { timeout: 5000 }).toBe('done');
    const done = (await matchesOf(admin, ancien)).find((x) => x.id === m.id);
    expect(done.sets).toEqual([{ a: 11, b: 0 }]);
    expect(done.live.log).toBe('a'.repeat(11)); // aucun point perdu dans le journal
    expect(await admin.evaluate(() => window.__writes) - before).toBeLessThan(11);
  });

  test('classement : les points à virgule ne touchent pas la pastille, même sur un petit écran', async ({ browser }) => {
    const { page, ancien } = await setup(browser, true);
    // v2.4 : il faut 3 matchs pour apparaître au classement.
    for (const m of await matchesOf(page, ancien)) await page.evaluate(([t, id]) => window.PP.data.adminSetScore(t, id, [{ a: 11, b: 5 }]), [ancien, m.id]);
    await goto(page, 'general');
    const row = page.locator('[data-general]').first();
    await expect(row).toBeVisible();
    for (const width of [360, 375, 390, 412]) {
      await page.setViewportSize({ width, height: 800 });
      const r = await page.evaluate(() => {
        const tr = document.querySelector('[data-general]');
        const [pts, last] = [tr.children[4], tr.children[5]];
        pts.textContent = '501,5'; tr.querySelector('.nm2 b').textContent = 'Abderrahmane';
        last.innerHTML = '<span class="delta down">▼ 12,5</span>';
        const range = document.createRange(); range.selectNodeContents(pts);
        const b = last.firstChild.getBoundingClientRect(), losses = document.createRange(); losses.selectNodeContents(tr.children[3]);
        const names = [...document.querySelectorAll('.tbl.gen .nm2 b')].every((e) => e.scrollWidth <= e.clientWidth);
        return { gap: b.left - range.getBoundingClientRect().right, before: range.getBoundingClientRect().left - losses.getBoundingClientRect().right, names, over: document.documentElement.scrollWidth - innerWidth, inCard: b.right <= document.querySelector('.tbl.gen').getBoundingClientRect().right + 1 };
      });
      expect(r.gap, 'largeur ' + width).toBeGreaterThanOrEqual(3);
      expect(r.before, 'largeur ' + width).toBeGreaterThanOrEqual(3);
      expect((width < 390 || r.names) && r.inCard && r.over <= 0, 'largeur ' + width + ' ' + JSON.stringify(r)).toBe(true);
    }
  });

  test('règles du jeu : 1, 2 ou 3 sets gagnants', async ({ page }) => {
    await openApp(page, 'regles');
    await expect(page.locator('main')).toContainText('1, 2 ou 3 sets gagnants');
  });
});
