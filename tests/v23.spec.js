// v2.3 : amicaux à 50 %, bonus du podium, tous les tournois comptent, plusieurs tournois en même temps, fin automatique après 48 h sans match.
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

test('points : amical à 50 %, 2 par semaine contre le même joueur, rien avant la mise en ligne', async ({ page }) => {
  await openApp(page, '');
  const r = await page.evaluate(() => {
    const L = window.PP.logic; L.POINTS_FROM = Date.parse('2026-12-29T20:00:00Z');
    const f = (id, p1, p2, at, over) => ({ id, p1, p2, winner: p1, status: 'done', createdAt: Date.parse(at), confirmedAt: Date.parse(at) + 60000, ...over });
    const pts = (fr) => Object.fromEntries(L.generalStandings([], {}, [], fr).map((x) => [x.pid, [x.points, x.wins, x.losses]]));
    return {
      demi: [6, 5.5, -5, -4.5, 0.5, 0, 28, -12.5].map(L.halfDelta),
      un: pts([f('1', 'a', 'b', '2026-12-30T10:00:00Z')]),
      avant: pts([f('1', 'a', 'b', '2026-12-29T19:59:00Z', { confirmedAt: Date.parse('2026-12-30T10:00:00Z') })]),
      attente: pts([f('1', 'a', 'b', '2026-12-30T10:00:00Z', { status: 'pending' })]),
      // 3 la même semaine (le 3e, dans l'autre sens, ne compte pas), un contre un autre joueur, un le lundi suivant
      semaine: L.pointsHistory([], {}, 'a', [f('1', 'a', 'b', '2026-12-30T10:00:00Z'), f('2', 'b', 'a', '2026-12-31T10:00:00Z'), f('3', 'a', 'b', '2027-01-03T23:00:00Z'),
        f('4', 'a', 'c', '2027-01-01T10:00:00Z'), f('5', 'a', 'b', '2027-01-04T00:00:00Z')]).map((x) => x.mid),
      lundi: [L.weekOf(Date.parse('2027-01-03T23:59:59Z')) + 1 === L.weekOf(Date.parse('2027-01-04T00:00:00Z')), L.weekOf(Date.parse('2026-12-28T00:00:00Z')) === L.weekOf(Date.parse('2027-01-03T23:59:59Z'))]
    };
  });
  expect(r).toEqual({ demi: [3, 3, -2.5, -2.5, 0.5, 0, 14, -6.5], un: { a: [503, 1, 0], b: [497.5, 0, 1] }, avant: {}, attente: {}, semaine: ['1', '2', '4', '5'], lundi: [true, true] });
});

test('points : bonus du podium selon le nombre de joueurs, tournoi à 2 joueurs compté comme un amical', async ({ page }) => {
  await openApp(page, '');
  const r = await page.evaluate(() => {
    const L = window.PP.logic, D0 = Date.parse('2026-12-29T20:00:00Z'); L.POINTS_FROM = D0;
    // Poule unique de n joueurs : p0 bat tout le monde, p1 bat les suivants…
    const pool = (n, over = {}, at = D0) => { const ids = Array.from({ length: n }, (_, i) => 'p' + i), ms = [];
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) ms.push({ id: 'A' + (ms.length + 1), pool: 'A', p1: ids[i], p2: ids[j], winner: ids[i], status: 'done', sets: [{ a: 11, b: 5 }], confirmedAt: at + ms.length * 1000 });
      return [{ id: 't', format: 'pools', playerIds: ids, pools: { A: ids }, status: 'done', ...over }, ms]; };
    const bonus = ([t, ms]) => L.pointEvents([t], { t: ms }).filter((e) => e.kind === 'bonus').map((e) => e.pid + '+' + e.gain).join(' ');
    const [t5, m5] = pool(5);
    const duo = pool(2), old = pool(2, {}, D0 - 1e7);
    const h = L.pointsHistory([pool(4)[0]], { t: pool(4)[1] }, 'p0');
    return { b3: bonus(pool(3)), b4: bonus(pool(4)), b5: bonus(pool(5)), b6: bonus(pool(6)), b8: bonus(pool(8)),
      arrete: bonus([t5, m5.map((m, i) => (i === 3 ? { ...m, status: 'todo', winner: null } : m))]), ancien: bonus(pool(4, {}, D0 - 1e7)),
      duo: L.generalStandings([duo[0]], { t: duo[1] }).map((x) => x.points), duoAncien: L.generalStandings([old[0]], { t: old[1] }).map((x) => x.points),
      hist: [h.length, h[3].kind, h[3].place, h[3].players, h[3].delta, h[3].points - h[2].points], forme: L.recentForm([pool(4)[0]], { t: pool(4)[1] }, 'p0').length };
  });
  expect(r).toEqual({ b3: '', b4: 'p0+6 p1+3', b5: 'p0+6 p1+3', b6: 'p0+8 p1+4 p2+2', b8: 'p0+10 p1+5 p2+3', arrete: '', ancien: '',
    duo: [503, 497.5], duoAncien: [506, 495], hist: [4, 'bonus', 1, 4, 6, 6], forme: 3 });
});

test('règles : tableau des points et des bonus', async ({ page }) => {
  await openApp(page, 'regles');
  await expect(page.locator('#points-table tbody tr')).toHaveText(['🏆 Tournoi100 %+6 / −5', '🤝 Amical, ou tournoi à 2 joueurs50 %+3 / −2,5']);
  await expect(page.locator('#bonus-table tbody tr')).toHaveText(['4 ou 5+6+30', '6 ou 7+8+4+2', '8 et plus+10+5+3']);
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
    // Le vainqueur : 503, un tournoi à 2 joueurs compte comme un amical (v2.4 : 1 match sur 3, pas encore classé).
    await v.locator('#unranked summary').click();
    await expect(v.locator('[data-unranked]', { hasText: '1/3' })).toHaveCount(2);
    const winner = await a.evaluate(async (tid) => (await new Promise((res) => { const un = window.PP.data.watchMatches(tid, (m) => { if (m.length && m[0].winner) { setTimeout(() => un(), 0); res(m); } }); }))[0].winner, lundi);
    await goto(v, 'j/' + winner);
    await expect(v.locator('#player-card .hero')).toContainText('503 pts');
  });

  test('amicaux : le compteur de la semaine, la fiche et le classement ; bonus sur la fiche et dans les résultats', async ({ browser }) => {
    const a = await admin(browser, true);
    const p1 = await player(browser, 1), p2 = await player(browser, 2);
    await goto(p1, 'matchs/amicaux');
    await expect(p1.locator('#new-friendly .note-blue')).toHaveText('Compte pour la moitié des points, une fois confirmé par ton adversaire.');
    await p1.locator('#friendly-opp').selectOption({ label: 'Joueur2 NOM2' });
    await expect(p1.locator('#friendly-quota')).toHaveText('0 amical sur 2 cette semaine contre Joueur2.');
    const send = async () => { await p1.locator('#friendly-form [data-set="1"][data-side="a"]').fill('11'); await p1.locator('#friendly-form [data-set="1"][data-side="b"]').fill('6');
      await p1.getByRole('button', { name: 'Envoyer pour confirmation' }).click(); };
    await goto(p2, 'matchs/amicaux');
    for (let i = 1; i <= 3; i++) {
      await send();
      await expect(p1.locator('[data-friendly]')).toHaveCount(i);
      await p2.locator('[data-friendly]').getByRole('button', { name: 'Confirmer' }).click();
      await expect(p1.locator('[data-friendly]', { hasText: 'Victoire' })).toHaveCount(i);
      await expect(p1.locator('#friendly-quota')).toHaveText(i === 1 ? '1 amical sur 2 cette semaine contre Joueur2.' : 'Déjà 2 amicaux cette semaine contre Joueur2 : celui-ci sera sans points.');
    }
    // 500 → 503 → 506 : le 3e amical ne change rien.
    await goto(p1, 'general');
    // v2.4 : 2 matchs comptés sur 3, donc pas encore au classement ; les points sont sur la fiche.
    await expect(p1.locator('[data-general]')).toHaveCount(0);
    for (const [who, pts] of [['Joueur1 NOM1', '506 pts'], ['Joueur2 NOM2', '495 pts']]) {
      await expect(p1.locator('[data-unranked="' + who + '"]')).toContainText('2/3');
      await p1.locator('[data-unranked="' + who + '"]').click();
      await expect(p1.locator('#player-card .hero')).toContainText(who);
      await expect(p1.locator('#player-card .hero')).toContainText(pts);
      await goto(p1, 'general');
    }
    // Tournoi à élimination à 4, joué en entier : bonus pour le vainqueur et le finaliste.
    const tid = await launch(a, 'Coupe', [1, 2, 3, 4], { format: 'elim', poolCount: undefined });
    for (const m of ['r1s0', 'r1s1', 'r2s0']) await a.evaluate(([id, mid]) => window.PP.data.adminSetScore(id, mid, [{ a: 11, b: 6 }]), [tid, m]);
    await goto(p2, 't/' + tid);
    await p2.getByRole('button', { name: '🏆 Résultats' }).click();
    await expect(p2.locator('#champion')).toContainText('2 V · 0 D · invaincu · bonus +6');
    await expect(p2.locator('.place').first()).toContainText('bonus +3');
    const champ = await p2.locator('#champion .title').textContent();
    // Le tirage du tableau décide du champion : on ouvre sa fiche directement, qu'il ait déjà 3 matchs ou non.
    const champId = await p2.evaluate((n) => new Promise((res) => { const un = window.PP.data.watchPlayers((p) => { const x = p.find((y) => y.name === n); if (x) { setTimeout(() => un(), 0); res(x.id); } }); }), champ);
    await goto(p2, 'j/' + champId);
    await expect(p2.locator('#player-card [data-bonus="1"]')).toContainText('Bonus vainqueur');
    await expect(p2.locator('#player-card [data-bonus="1"]')).toContainText('Coupe · 4 joueurs');
    await goto(p2, 'j/' + (await p2.evaluate(async () => { const D = window.PP.data; return new Promise((res) => { const un = D.watchPlayers((p) => { setTimeout(() => un(), 0); res(p.find((x) => x.name.startsWith('Joueur1')).id); }); }); })));
    await expect(p2.locator('#friendly-count')).toHaveText('50 % des points, 2 sur 3 comptés');
    await expect(p2.locator('#player-card .hw').first()).toHaveText('½');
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
    // Les matchs de « Vieux » et de « Joué hier » comptent toujours : 2 joueurs à 2 matchs sur 3, ou 1 commun à 2.
    await expect(o.locator('[data-unranked] .steps3 b').filter({ hasText: /^[12]\/3$/ }).first()).toBeVisible();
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
