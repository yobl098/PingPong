// Parcours complet de mise en service (Task 10), sur émulateurs : poules 6 joueurs / 2 poules et élimination 5 joueurs
// jouées de bout en bout par l'interface (saisie par un joueur, confirmation par l'autre), puis classement général.
const { test, expect } = require('@playwright/test');
const { openApp } = require('./helpers');
const { ADMIN, resetEmulators, createAdminUser } = require('./emu');

// Barème FFTT (spec §7), recopié ici volontairement : contrôle indépendant de PP.logic.
// [écart min, favori gagne, favori perd, surprise gagne, surprise perd]
const GRID = [[0, 6, -5, 6, -5], [25, 5.5, -4.5, 7, -6], [50, 5, -4, 8, -7], [100, 4, -3, 10, -8], [150, 3, -2, 13, -10],
  [200, 2, -1, 17, -12.5], [300, 1, -0.5, 22, -16], [400, 0.5, 0, 28, -20], [500, 0, 0, 40, -29]];
function replay(matches) { // matches triés par confirmation : [{winner, loser}], ou bonus de podium (v2.3) : { bonus: joueur, gain } ; free (v2.5) : finale sans perte
  const pts = {}, rec = {};
  const get = (p) => (pts[p] = pts[p] ?? 500, rec[p] = rec[p] || { w: 0, l: 0 }, pts[p]);
  for (const { winner, loser, bonus, gain, free } of matches) {
    if (bonus) { get(bonus); pts[bonus] += gain; continue; }
    const gap = Math.abs(get(winner) - get(loser));
    const row = [...GRID].reverse().find((r) => gap >= r[0]);
    const upset = pts[winner] < pts[loser];
    pts[winner] += upset ? row[3] : row[1];
    if (!free) pts[loser] += upset ? row[4] : row[2];
    rec[winner].w++; rec[loser].l++;
  }
  return { pts, rec };
}
const fr = (n) => String(n).replace('.', ',');

test.describe('mise en service : tournois joués de bout en bout', () => {
  test.setTimeout(180000);
  test.beforeEach(async () => { await resetEmulators(); await createAdminUser(); });

  const goto = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash);
  // Lecture ponctuelle : fiable seulement si la page affiche la vue du tournoi (#t/<tid>), qui garde un écouteur en direct
  // sur les matchs ; sinon on lirait un cache local périmé.
  const matchesOf = (page, tid) => page.evaluate((id) => new Promise((res) => {
    const un = window.PP.data.watchMatches(id, (ms) => { un(); res(ms.map((m) => ({ ...m, confirmedAt: m.confirmedAt && m.confirmedAt.toMillis ? m.confirmedAt.toMillis() : m.confirmedAt }))); });
  }), tid);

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
    return { ctx, page, players };
  }

  async function launch(page, opts) {
    return page.evaluate((o) => window.PP.data.launchTournament(o), { date: '2026-12-13', setsToWin: 2, ...opts });
  }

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

  // Un joueur saisit (le gagnant est celui de `winner`), l'autre confirme, le tout par l'interface.
  async function play(pages, names, tid, m, winnerIsP1, enterer) {
    const [e, c] = enterer === 1 ? [m.p1, m.p2] : [m.p2, m.p1];
    const pe = pages[names[e]], pc = pages[names[c]];
    // la page du joueur reçoit les changements en direct : on attend qu'elle voie le match jouable
    await goto(pe, 't/' + tid);
    await expect.poll(async () => (await matchesOf(pe, tid)).find((x) => x.id === m.id)).toMatchObject({ status: 'todo', p1: m.p1, p2: m.p2 });
    await goto(pe, 't/' + tid + '/m/' + m.id);
    await expect(pe.locator('[data-set="1"][data-side="a"]')).toBeVisible({ timeout: 10000 });
    const win = [[11, 7], [11, 9]], lose = [[7, 11], [9, 11]];
    const sets = winnerIsP1 ? win : lose;
    for (let i = 0; i < 2; i++) {
      await pe.locator('[data-set="' + (i + 1) + '"][data-side="a"]').fill(String(sets[i][0]));
      await pe.locator('[data-set="' + (i + 1) + '"][data-side="b"]').fill(String(sets[i][1]));
    }
    await pe.getByRole('button', { name: 'Envoyer' }).click();
    await expect(pe.locator('#pending-note')).toHaveText('En attente de ' + names[c]);
    await goto(pc, 't/' + tid + '/m/' + m.id);
    await expect(pc.getByText('À confirmer', { exact: true })).toBeVisible();
    await pc.getByRole('button', { name: /Confirmer/ }).click();
    await expect(pc.getByText('Confirmé', { exact: true })).toBeVisible();
  }

  test('poules 6 joueurs / 2 poules, élimination 5 joueurs jusqu’à la finale, classement général', async ({ browser }) => {
    const { ctx, page: admin, players } = await adminSetup(browser, 6);
    const names = Object.fromEntries(players.map((p) => [p.id, p.name]));
    const pages = {};
    for (const p of players) pages[p.name] = await playerPage(browser, p.name);
    const any = pages.Joueur1;

    // ---- Poules : 6 joueurs, 2 poules de 3 = 6 matchs ----
    const poolTid = await launch(admin, { name: 'Poules', format: 'pools', playerIds: players.map((p) => p.id), poolCount: 2 });
    let ms = await matchesOf(any, poolTid);
    expect(ms).toHaveLength(6);
    expect(new Set(ms.map((m) => m.pool))).toEqual(new Set(['A', 'B']));
    for (const [i, m] of ms.entries()) await play(pages, names, poolTid, m, i % 2 === 0, (i % 2) + 1);
    // la page d'un autre joueur reçoit la confirmation en direct : on attend la synchronisation
    await goto(any, 't/' + poolTid);
    await expect.poll(async () => (await matchesOf(any, poolTid)).filter((m) => m.status === 'done' && m.winner && typeof m.confirmedAt === 'number').length).toBe(6);
    ms = await matchesOf(any, poolTid);
    await goto(any, 't/' + poolTid);
    await expect(any.locator('[data-standing]')).toHaveCount(6);
    const poolRec = replay(ms.map((m) => ({ winner: m.winner, loser: m.winner === m.p1 ? m.p2 : m.p1 }))).rec;
    for (const p of players) {
      const r = poolRec[p.id];
      await expect(any.locator('[data-standing="' + p.name + '"] td.v')).toHaveText(String(r.w));
      await expect(any.locator('[data-standing="' + p.name + '"] td.l')).toHaveText(String(r.l));
    }

    // ---- Élimination : 5 joueurs (3 exemptions) jusqu’à la finale ----
    const elimTid = await launch(admin, { name: 'Coupe', format: 'elim', playerIds: players.slice(0, 5).map((p) => p.id) });
    ms = await matchesOf(any, elimTid);
    expect(ms).toHaveLength(7);
    expect(ms.filter((m) => m.bye)).toHaveLength(3);
    let played = 0;
    for (;;) {
      await goto(any, 't/' + elimTid);
      await expect.poll(async () => (await matchesOf(any, elimTid)).filter((m) => m.status === 'done').length, { timeout: 20000 }).toBe(3 + played);
      ms = await matchesOf(any, elimTid);
      const next = ms.find((m) => m.status === 'todo' && m.p1 && m.p2 && !m.bye);
      if (!next) break;
      await play(pages, names, elimTid, next, played % 2 === 0, (played % 3 === 0) ? 1 : 2);
      played++;
    }
    expect(played).toBe(4); // 1 match de 1er tour + 2 demi-finales + finale
    await goto(any, 't/' + elimTid);
    await expect.poll(async () => (await matchesOf(any, elimTid)).every((m) => m.status === 'done')).toBe(true);
    ms = await matchesOf(any, elimTid);
    const final = ms.find((m) => m.id === 'r3s0');
    expect(final).toMatchObject({ status: 'done' });
    expect(ms.every((m) => m.status === 'done')).toBe(true);
    await goto(any, 't/' + elimTid);
    await expect(any.locator('[data-slot="r3s0"] .bl.w')).toHaveText(new RegExp('^' + names[final.winner]));
    await expect(any.getByText('Terminé', { exact: true })).toBeVisible();

    // ---- Classement général : poules puis élimination, rejoués par confirmation croissante ----
    await goto(any, 't/' + poolTid);
    await expect.poll(async () => (await matchesOf(any, poolTid)).every((m) => m.status === 'done')).toBe(true);
    const poolMs = await matchesOf(any, poolTid);
    const all = [...poolMs, ...ms].filter((m) => !m.bye && m.status === 'done').sort((a, b) => a.confirmedAt - b.confirmedAt);
    expect(all).toHaveLength(10);
    // v2.3 : bonus du podium après le dernier match de chaque tournoi (6 joueurs : +8 / +4 / +2, 5 joueurs : +6 / +3).
    const podium = (tid) => any.evaluate(async (id) => {
      const D = window.PP.data, one = (f) => new Promise((res) => { const un = f((x) => { setTimeout(() => un(), 0); res(x); }); });
      const t = (await one((cb) => D.watchTournaments(cb))).find((x) => x.id === id), pod = window.PP.logic.tournamentPodium(t, await one((cb) => D.watchMatches(id, cb)));
      return [pod.first, pod.second, ...pod.thirds];
    }, tid);
    const game = (m) => ({ winner: m.winner, loser: m.winner === m.p1 ? m.p2 : m.p1, free: m.id === final.id && !m.pool });
    const [pool1, pool2, pool3] = await podium(poolTid), [elim1, elim2] = await podium(elimTid);
    expect(elim1).toBe(final.winner);
    const nPool = poolMs.length;
    const { pts, rec } = replay([...all.slice(0, nPool).map(game), { bonus: pool1, gain: 8 }, { bonus: pool2, gain: 4 }, { bonus: pool3, gain: 2 },
      ...all.slice(nPool).map(game), { bonus: elim1, gain: 6 }, { bonus: elim2, gain: 3 }]);
    await goto(any, 'general');
    // v2.4 : seuls les joueurs à 3 matchs ou plus sont au classement, les autres sont dans « Pas encore classés ».
    const nbOf = (id) => rec[id].w + rec[id].l;
    const ranked = players.filter((p) => nbOf(p.id) >= 3);
    expect(ranked.length).toBeGreaterThanOrEqual(5);
    await expect(any.locator('[data-general]')).toHaveCount(ranked.length);
    for (const p of players.filter((x) => !ranked.includes(x))) await expect(any.locator('[data-unranked="' + p.name + '"]')).toContainText(nbOf(p.id) + '/3');
    for (const p of ranked) {
      const row = any.locator('[data-general="' + p.name + '"]');
      await expect(row).toContainText(fr(pts[p.id]));
      await expect(row.locator('td.v')).toHaveText(String(rec[p.id].w));
      await expect(row.locator('td.l')).toHaveText(String(rec[p.id].l));
    }
    const best = ranked.map((p) => p.id).sort((a, b) => pts[b] - pts[a] || rec[b].w - rec[a].w || (a < b ? -1 : 1))[0]; // à égalité parfaite : même départage que l'app (identifiant)
    await expect(any.locator('[data-general]').first()).toHaveAttribute('data-general', names[best]);

    await ctx.close();
    for (const p of Object.values(pages)) await p.context().close();
  });
});
