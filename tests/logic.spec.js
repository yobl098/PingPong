const { test, expect } = require('@playwright/test');
const { openApp } = require('./helpers');

test.beforeEach(async ({ page }) => {
  await openApp(page);
});

const set = (page, a, b) => page.evaluate(([a, b]) => PP.logic.validateSet(a, b), [a, b]);
const outcome = (page, pairs, n) =>
  page.evaluate(([p, n]) => PP.logic.matchOutcome(p.map(([a, b]) => ({ a, b })), n), [pairs, n]);

test('validateSet accepts legal sets', async ({ page }) => {
  for (const [a, b] of [[11, 0], [11, 9], [9, 11], [12, 10], [13, 11], [25, 23]]) {
    expect(await set(page, a, b), `${a}-${b}`).toEqual({ ok: true });
  }
});

test('validateSet rejects impossible sets with a French message', async ({ page }) => {
  for (const [a, b] of [[11, 10], [10, 8], [14, 11], [11, 11], [12, 9], [-1, 11], [11.5, 3]]) {
    const r = await set(page, a, b);
    expect(r.ok, `${a}-${b}`).toBe(false);
    expect(typeof r.error).toBe('string');
    expect(r.error.length).toBeGreaterThan(0);
  }
  expect((await set(page, 11, 10)).error).toBe('Il faut 2 points d’écart');
});

test('matchOutcome: 2 winning sets', async ({ page }) => {
  expect(await outcome(page, [[11, 5], [11, 7]], 2)).toEqual({ ok: true, setsA: 2, setsB: 0, winnerSide: 'a' });
});

test('matchOutcome: 3 winning sets, 3-1', async ({ page }) => {
  expect(await outcome(page, [[11, 8], [9, 11], [11, 6], [12, 10]], 3)).toEqual({ ok: true, setsA: 3, setsB: 1, winnerSide: 'a' });
});

test('matchOutcome: side b can win', async ({ page }) => {
  const r = await outcome(page, [[5, 11], [11, 9], [3, 11]], 2);
  expect(r).toMatchObject({ ok: true, setsA: 1, setsB: 2, winnerSide: 'b' });
});

test('matchOutcome rejects no winner, extra set, invalid set, empty', async ({ page }) => {
  for (const [pairs, n] of [
    [[[11, 5]], 2],
    [[[11, 5], [11, 5], [11, 5]], 2],
    [[[11, 5], [11, 10]], 2],
    [[], 2],
    [[[11, 5], [11, 5], [5, 11], [5, 11]], 3],
  ]) {
    const r = await outcome(page, pairs, n);
    expect(r.ok, JSON.stringify(pairs)).toBe(false);
    expect(r.error.length).toBeGreaterThan(0);
  }
  expect((await outcome(page, [[11, 5], [11, 5], [11, 5]], 2)).error).toBe('Set joué après la victoire');
});

test('matchOutcome fails closed on bad setsToWin', async ({ page }) => {
  for (const n of [4, 0, '2', null]) {
    const r = await page.evaluate((n) => PP.logic.matchOutcome([{ a: 11, b: 5 }, { a: 11, b: 5 }], n), n);
    expect(r, String(n)).toMatchObject({ ok: false, setsA: 0, setsB: 0 });
    expect(r.error.length).toBeGreaterThan(0);
  }
});

test('matchOutcome fails closed when sets is not an array', async ({ page }) => {
  for (const s of [null, undefined, 'abc', { length: 2 }, 5]) {
    const r = await page.evaluate((s) => PP.logic.matchOutcome(s, 2), s);
    expect(r, JSON.stringify(s)).toMatchObject({ ok: false, setsA: 0, setsB: 0 });
    expect(r.error.length).toBeGreaterThan(0);
  }
});

test('matchOutcome fails closed on malformed set entries', async ({ page }) => {
  for (const e of [null, 5, 'x', [11, 5], { a: 11 }, { a: '11', b: 5 }, { a: 11, b: null }]) {
    const r = await page.evaluate((e) => PP.logic.matchOutcome([e], 2), e);
    expect(r, JSON.stringify(e)).toMatchObject({ ok: false, setsA: 0, setsB: 0 });
    expect(r.error.length).toBeGreaterThan(0);
  }
});

// ---- Task 3 : génération des matchs ----
const ids = (n) => Array.from({ length: n }, (_, i) => 'p' + i);
// rng déterministe (LCG)
const withRng = (page, fnBody, arg) =>
  page.evaluate(([body, arg]) => {
    let seed = 12345;
    const rng = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
    return new Function('rng', 'arg', body)(rng, arg);
  }, [fnBody, arg]);

test('splitPools sizes and no loss/duplicate', async ({ page }) => {
  const r10 = await withRng(page, 'return PP.logic.splitPools(arg, 2, rng)', ids(10));
  expect(Object.keys(r10)).toEqual(['A', 'B']);
  expect(Object.values(r10).map((x) => x.length)).toEqual([5, 5]);
  const r7 = await withRng(page, 'return PP.logic.splitPools(arg, 2, rng)', ids(7));
  expect(Object.values(r7).map((x) => x.length)).toEqual([4, 3]);
  expect(Object.values(r7).flat().sort()).toEqual(ids(7).sort());
  const r3 = await withRng(page, 'return PP.logic.splitPools(arg, 3, rng)', ids(8));
  expect(Object.keys(r3)).toEqual(['A', 'B', 'C']);
  expect(Object.values(r3).map((x) => x.length)).toEqual([3, 3, 2]);
});

test('splitPools shuffles with the injected rng', async ({ page }) => {
  const a = await withRng(page, 'return PP.logic.splitPools(arg, 1, rng)', ids(10));
  expect(a.A).not.toEqual(ids(10));
  expect([...a.A].sort()).toEqual(ids(10).sort());
});

test('roundRobin pairs', async ({ page }) => {
  for (const [n, count] of [[5, 10], [6, 15], [2, 1], [3, 3]]) {
    const pairs = await page.evaluate((p) => PP.logic.roundRobin(p), ids(n));
    expect(pairs.length).toBe(count);
    const keys = pairs.map(([a, b]) => [a, b].sort().join('|'));
    expect(new Set(keys).size).toBe(count);
    for (const [a, b] of pairs) expect(a).not.toBe(b);
  }
});

test('buildBracket with 8 players has no byes', async ({ page }) => {
  const m = await withRng(page, 'return PP.logic.buildBracket(arg, rng)', ids(8));
  expect(m.filter((x) => x.round === 1).length).toBe(4);
  expect(m.filter((x) => x.round === 2).length).toBe(2);
  expect(m.filter((x) => x.round === 3).length).toBe(1);
  expect(m.some((x) => x.bye)).toBe(false);
  for (const x of m.filter((x) => x.round === 1)) expect(x).toMatchObject({ status: 'todo', winner: null, sets: [], enteredBy: null });
  for (const x of m.filter((x) => x.round > 1)) expect(x).toMatchObject({ p1: null, p2: null, status: 'todo', bye: false });
});

test('bracket with 5 players', async ({ page }) => {
  const m = await withRng(page, 'return PP.logic.buildBracket(arg, rng)', ids(5));
  const r1 = m.filter((x) => x.round === 1), r2 = m.filter((x) => x.round === 2);
  expect(r1.length).toBe(4);
  const byes = r1.filter((x) => x.bye);
  expect(byes.length).toBe(3);
  for (const b of byes) {
    expect(b.status).toBe('done');
    expect([b.p1, b.p2]).toContain(b.winner);
    expect(b.winner).not.toBeNull();
  }
  for (const x of r1) expect(x.p1 === null && x.p2 === null).toBe(false);
  expect(r2.flatMap((x) => [x.p1, x.p2]).filter((p) => p !== null).length).toBe(3);
  // chaque exempté est placé au bon endroit du tour 2
  for (const b of byes) {
    const nx = await page.evaluate(([r, s]) => PP.logic.nextSlot(r, s), [b.round, b.slot]);
    expect(m.find((x) => x.id === nx.id)[nx.side]).toBe(b.winner);
  }
  expect(m.length).toBe(7);
  expect(new Set(m.map((x) => x.id)).size).toBe(7);
  expect(m.filter((x) => x.round === 1 && !x.bye).length).toBe(1);
});

test('buildBracket: no first-round match with two byes, all sizes', async ({ page }) => {
  for (let n = 2; n <= 17; n++) {
    const m = await withRng(page, 'return PP.logic.buildBracket(arg, rng)', ids(n));
    const r1 = m.filter((x) => x.round === 1);
    for (const x of r1) expect(x.p1 === null && x.p2 === null, `n=${n}`).toBe(false);
    const placed = r1.flatMap((x) => [x.p1, x.p2]).filter(Boolean).sort();
    expect(placed, `n=${n}`).toEqual(ids(n).sort());
  }
});

test('buildBracket of 2 is a single match r1s0', async ({ page }) => {
  const m = await page.evaluate(() => PP.logic.buildBracket(['x', 'y']));
  expect(m.length).toBe(1);
  expect(m[0]).toMatchObject({ id: 'r1s0', round: 1, slot: 0, bye: false, status: 'todo', winner: null });
  expect([m[0].p1, m[0].p2].sort()).toEqual(['x', 'y']);
});

test('nextSlot', async ({ page }) => {
  expect(await page.evaluate(() => PP.logic.nextSlot(1, 3))).toEqual({ id: 'r2s1', side: 'p2' });
  expect(await page.evaluate(() => PP.logic.nextSlot(2, 0))).toEqual({ id: 'r3s0', side: 'p1' });
});

test('newPid is 12 chars [a-z0-9] and uses rng', async ({ page }) => {
  const p = await page.evaluate(() => PP.logic.newPid());
  expect(p).toMatch(/^[a-z0-9]{12}$/);
  expect(await page.evaluate(() => PP.logic.newPid(() => 0))).toBe('aaaaaaaaaaaa');
});

// ---- Classements ----
const mk = (p1, p2, sets, extra = {}) => ({ p1, p2, sets: sets.map(([a, b]) => ({ a, b })), status: 'done', bye: false, confirmedAt: 1, winner: null, ...extra });
const win = (p1, p2, sets, extra) => {
  const m = mk(p1, p2, sets, extra);
  const sa = sets.filter(([a, b]) => a > b).length;
  m.winner = sa > sets.length - sa ? p1 : p2;
  return m;
};
const pool = (page, pids, ms) => page.evaluate(([p, m]) => PP.logic.poolStandings(p, m), [pids, ms]);

test('poolStandings: pool of 3 simple order and row fields', async ({ page }) => {
  const ms = [win('a', 'b', [[11, 5], [11, 6]]), win('a', 'c', [[11, 5], [11, 6]]), win('b', 'c', [[11, 9], [8, 11], [11, 7]])];
  const r = await pool(page, ['c', 'b', 'a'], ms);
  expect(r.map((x) => x.pid)).toEqual(['a', 'b', 'c']);
  expect(r[0]).toEqual({ pid: 'a', played: 2, wins: 2, losses: 0, setDiff: 4, pointDiff: 22 });
  expect(r[1]).toMatchObject({ pid: 'b', played: 2, wins: 1, losses: 1, setDiff: -1 });
});

test('poolStandings: spec simulation, head-to-head beats point diff', async ({ page }) => {
  const ms = [
    win('Younes', 'Amine', [[11, 8], [9, 11], [11, 7]]),
    win('Sara', 'Karim', [[11, 6], [11, 9]]),
    win('Younes', 'Sara', [[11, 9], [12, 10]]),
    win('Amine', 'Karim', [[11, 13], [11, 5], [11, 8]]),
    win('Younes', 'Karim', [[11, 7], [8, 11], [10, 12]]),
    win('Amine', 'Sara', [[11, 4], [11, 8]])
  ];
  const r = await pool(page, ['Younes', 'Amine', 'Sara', 'Karim'], ms);
  expect(r.map((x) => x.pid)).toEqual(['Younes', 'Amine', 'Sara', 'Karim']);
  const by = Object.fromEntries(r.map((x) => [x.pid, x]));
  expect(by.Younes.wins).toBe(2);
  expect(by.Amine.wins).toBe(2);
  expect(by.Sara.wins).toBe(1);
  expect(by.Karim.wins).toBe(1);
  expect(by.Younes.pointDiff).toBeLessThan(by.Amine.pointDiff); // -4 vs Amine : face-à-face prime
});

test('poolStandings: 3-way tie resolved by mini-ranking among the tied', async ({ page }) => {
  // a>b, b>c, c>a, tous battent d : 3 victoires... a,b,c à 2 victoires (1 + d)
  const ms = [
    win('a', 'b', [[11, 9], [11, 9]]), win('b', 'c', [[11, 9], [11, 9]]), win('c', 'a', [[11, 9], [11, 9]]),
    win('a', 'd', [[11, 0], [11, 0]]), win('b', 'd', [[11, 5], [11, 5]]), win('c', 'd', [[11, 9], [11, 9]])
  ];
  // mini-classement : 1 victoire chacun -> repli sur différence de sets globale (égale) puis points globale : a > b > c
  const r = await pool(page, ['a', 'b', 'c', 'd'], ms);
  expect(r.map((x) => x.pid)).toEqual(['a', 'b', 'c', 'd']);
  // mini-classement décisif : e bat f et g, f bat g, tous 2 victoires contre h sauf g
  const ms2 = [
    win('e', 'f', [[11, 9], [11, 9]]), win('e', 'g', [[11, 9], [11, 9]]), win('f', 'g', [[11, 9], [11, 9]]),
    win('g', 'h', [[11, 0], [11, 0]]), win('f', 'h', [[11, 9], [11, 9]]), win('h', 'e', [[11, 0], [11, 0]])
  ];
  // e: 2 v, f: 2 v, g: 1 v, h: 1 v. e bat f -> e, f ; g et h : g bat h
  const r2 = await pool(page, ['g', 'h', 'f', 'e'], ms2);
  expect(r2.map((x) => x.pid)).toEqual(['e', 'f', 'g', 'h']);
  // 3 à égalité où le mini-classement décide contre la différence globale
  const ms3 = [
    win('x', 'y', [[11, 9], [11, 9]]), win('x', 'z', [[11, 9], [11, 9]]), win('y', 'z', [[11, 9], [11, 9]]),
    win('z', 'w', [[11, 0], [11, 0]]), win('y', 'w', [[11, 9], [11, 9]]), win('x', 'w', [[11, 9], [11, 9]])
  ];
  const r3 = await pool(page, ['z', 'y', 'x', 'w'], ms3);
  expect(r3.map((x) => x.pid)).toEqual(['x', 'y', 'z', 'w']);
});

test('poolStandings: pending/todo/bye ignored, empty pool', async ({ page }) => {
  const ms = [win('a', 'b', [[11, 5], [11, 5]], { status: 'pending' }), win('a', 'b', [[11, 5], [11, 5]], { bye: true }), { p1: 'a', p2: 'b', sets: [], status: 'todo', winner: null, bye: false }];
  const r = await pool(page, ['a', 'b'], ms);
  expect(r.map((x) => x.played)).toEqual([0, 0]);
  expect(r.map((x) => x.pid)).toEqual(['a', 'b']); // ordre stable par pid
  expect(await pool(page, [], [])).toEqual([]);
});

const delta = (page, w, l) => page.evaluate(([w, l]) => PP.logic.fftDelta(w, l), [w, l]);

test('fftDelta: spec examples and extremes', async ({ page }) => {
  expect(await delta(page, 500, 500)).toEqual({ win: 6, loss: -5 });
  expect(await delta(page, 490, 530)).toEqual({ win: 7, loss: -6 });
  expect(await delta(page, 530, 490)).toEqual({ win: 5.5, loss: -4.5 });
  expect(await delta(page, 1100, 500)).toEqual({ win: 0, loss: 0 });
  expect(await delta(page, 500, 1100)).toEqual({ win: 40, loss: -29 });
});

test('fftDelta: every row, both columns, inclusive lower bounds', async ({ page }) => {
  const rows = [
    [0, 6, -5, 6, -5], [24, 6, -5, 6, -5], [25, 5.5, -4.5, 7, -6], [49, 5.5, -4.5, 7, -6],
    [50, 5, -4, 8, -7], [99, 5, -4, 8, -7], [100, 4, -3, 10, -8], [149, 4, -3, 10, -8],
    [150, 3, -2, 13, -10], [199, 3, -2, 13, -10], [200, 2, -1, 17, -12.5], [299, 2, -1, 17, -12.5],
    [300, 1, -0.5, 22, -16], [399, 1, -0.5, 22, -16], [400, 0.5, 0, 28, -20], [499, 0.5, 0, 28, -20],
    [500, 0, 0, 40, -29], [2000, 0, 0, 40, -29]
  ];
  for (const [gap, fw, fl, sw, sl] of rows) {
    expect(await delta(page, 1000 + gap, 1000), `fav ${gap}`).toEqual({ win: fw, loss: fl });
    expect(await delta(page, 1000, 1000 + gap), `upset ${gap}`).toEqual({ win: sw, loss: sl });
  }
});

const general = (page, ts, by) => page.evaluate(([t, b]) => PP.logic.generalStandings(t, b), [ts, by]);

test('generalStandings: exact points, order matters, Timestamp-like confirmedAt', async ({ page }) => {
  const T = [{ id: 't1' }];
  const X = (n, t) => win('x', 'y', [[11, 5], [11, 5]], { confirmedAt: t });
  const Y = (t) => win('y', 'x', [[11, 5], [11, 5]], { confirmedAt: t });
  // x gagne 4 fois puis y surprend : x 523,5 / y 480,5 puis surprise (écart 43) +7 / -6
  const order1 = [X(0, 1), X(0, 2), X(0, 3), X(0, 4), Y(5)];
  const r1 = await general(page, T, { t1: order1 });
  expect(r1.find((r) => r.pid === 'x')).toMatchObject({ points: 517.5, lastDelta: -6, wins: 4, losses: 1, tournaments: 1 });
  expect(r1.find((r) => r.pid === 'y')).toMatchObject({ points: 487.5, lastDelta: 7, wins: 1, losses: 4 });
  expect(r1.map((r) => r.pid)).toEqual(['x', 'y']);
  // y gagne d'abord : ordre différent, résultat différent (x 519 / y 486), même si la liste est mélangée
  const order2 = [Y(1), X(0, 2), X(0, 3), X(0, 4), X(0, 5)];
  const r2 = await general(page, T, { t1: [order2[3], order2[0], order2[4], order2[1], order2[2]] });
  expect(r2.map((r) => [r.pid, r.points])).toEqual([['x', 519], ['y', 486]]);
  // confirmedAt de type Timestamp
  const r3 = await page.evaluate((ms) => PP.logic.generalStandings([{ id: 't1' }], { t1: ms.map((m) => ({ ...m, confirmedAt: { toMillis: () => m.confirmedAt } })) }), order1);
  expect(r3.map((r) => [r.pid, r.points])).toEqual([['x', 517.5], ['y', 487.5]]);
});

test('generalStandings: equal or missing confirmedAt is deterministic (tid then match id)', async ({ page }) => {
  const mk = (id, w, l) => ({ ...win(w, l, [[11, 5], [11, 5]], {}), id });
  const ms = [mk('m1', 'y', 'x'), mk('m2', 'y', 'x'), mk('m3', 'x', 'y')];
  const a = await general(page, [{ id: 'tA' }], { tA: ms });
  const b = await general(page, [{ id: 'tA' }], { tA: [ms[2], ms[1], ms[0]] });
  expect(b).toEqual(a);
  // ordre imposé par l'identifiant : m1, m2 (y gagne), m3 (x surprend)
  expect(a.map((r) => [r.pid, r.points])).toEqual([['y', 507], ['x', 496]]);
  // même confirmedAt entre tournois : tid puis identifiant de match
  const t1 = [mk('m1', 'x', 'y'), mk('m2', 'x', 'y')], t2 = [mk('m1', 'y', 'x')];
  const c = await general(page, [{ id: 'tA' }, { id: 'tB' }], { tA: t1, tB: t2 });
  const d = await general(page, [{ id: 'tB' }, { id: 'tA' }], { tB: t2, tA: t1 });
  expect(d).toEqual(c);
});

test('generalStandings: bye and pending ignored, tournaments counted, ties by wins then pid', async ({ page }) => {
  const T = [{ id: 't1' }, { id: 't2' }];
  const ms = {
    t1: [win('a', 'b', [[11, 5], [11, 5]], { confirmedAt: 1 }), win('a', 'c', [[11, 5], [11, 5]], { confirmedAt: 2, bye: true }), win('b', 'c', [[11, 5], [11, 5]], { confirmedAt: 3, status: 'pending' })],
    t2: [win('b', 'a', [[11, 5], [11, 5]], { confirmedAt: 4 })]
  };
  const r = await general(page, T, ms);
  expect(r.find((x) => x.pid === 'c')).toBeUndefined();
  // a 506 / b 495 ; b bat a (écart 11) : +6 / -5 -> 501 chacun
  expect(r.map((x) => [x.pid, x.points, x.wins, x.tournaments])).toEqual([['a', 501, 1, 2], ['b', 501, 1, 2]]);
  expect(await general(page, [], {})).toEqual([]);
  // un tournoi sans match confirmé ne compte pas
  const r2 = await general(page, T, { t1: [win('a', 'b', [[11, 5], [11, 5]], { confirmedAt: 1 })], t2: [] });
  expect(r2.every((x) => x.tournaments === 1)).toBe(true);
});

test('poolStandings: 3-way tie, mini-ranking overrides better global set/point diff', async ({ page }) => {
  const ms = [
    win('x', 'y', [[11, 9], [11, 9]]), win('x', 'z', [[11, 9], [11, 9]]), win('w', 'x', [[11, 0], [11, 0]]),
    win('y', 'z', [[11, 9], [11, 9]]), win('y', 'w', [[11, 9], [11, 9]]),
    win('z', 'w', [[11, 0], [11, 0]]), win('z', 'v', [[11, 0], [11, 0]])
  ];
  const r = await pool(page, ['z', 'y', 'x', 'w', 'v'], ms);
  const by = Object.fromEntries(r.map((q) => [q.pid, q]));
  expect(by.z.wins).toBe(2);
  expect(by.z.pointDiff).toBeGreaterThan(by.x.pointDiff); // z meilleur au global
  expect(r.map((q) => q.pid)).toEqual(['x', 'y', 'z', 'w', 'v']); // mais x > y > z au mini-classement
});

test('poolStandings: 4-way tie, sub-groups still tied are re-ranked head-to-head before global diffs', async ({ page }) => {
  const W = [[11, 9], [11, 9]], B = [[11, 0], [11, 0]];
  const ms = [
    win('a', 'b', W), win('a', 'c', W), win('b', 'c', B), win('b', 'd', B), win('c', 'd', W), win('d', 'a', W),
    win('c', 'x', W), win('d', 'y', B)
  ];
  const r = await pool(page, ['a', 'b', 'c', 'd', 'x', 'y'], ms);
  expect(r.slice(0, 4).every((q) => q.wins === 2)).toBe(true);
  // 1er passage : a,b (2 victoires entre eux) devant c,d (1) ; puis a bat b et c bat d, malgré de moins bons écarts globaux.
  expect(r.map((q) => q.pid)).toEqual(['a', 'b', 'c', 'd', 'x', 'y']);
});

test('generalStandings: active players without confirmed match listed at 500, 0-0', async ({ page }) => {
  const r = await page.evaluate(() => PP.logic.generalStandings([], {}, ['p', 'q']));
  expect(r.map((x) => [x.pid, x.points, x.wins, x.losses, x.tournaments])).toEqual([['p', 500, 0, 0, 0], ['q', 500, 0, 0, 0]]);
});

test('v1.4 liveState : sets, service, 10-10, fin de match', async ({ page }) => {
  const r = await page.evaluate(() => {
    const L = window.PP.logic;
    const a11 = 'a'.repeat(11);
    return {
      start: L.liveState('', 2, 'b'),
      four: L.liveState('aaba', 2, 'a'),
      deuce: L.liveState('ab'.repeat(10), 2, 'a'),
      deuce1: L.liveState('ab'.repeat(10) + 'a', 2, 'a'),
      set2: L.liveState(a11, 2, 'a'),
      over: L.liveState(a11 + 'b'.repeat(11) + a11 + 'aaa', 2, 'a'),
      twelve: L.liveState('ab'.repeat(10) + 'aa', 1, 'a'),
    };
  });
  expect(r.start).toMatchObject({ server: 'b', setNo: 1, over: false, cur: { a: 0, b: 0 } });
  expect(r.four).toMatchObject({ server: 'a', cur: { a: 3, b: 1 } });
  expect(r.deuce.server).toBe('a');
  expect(r.deuce1.server).toBe('b');
  expect(r.set2).toMatchObject({ sets: [{ a: 11, b: 0 }], setsA: 1, server: 'b', setNo: 2 });
  expect(r.over).toMatchObject({ over: true, winnerSide: 'a', setsA: 2, setsB: 1, server: null });
  expect(r.over.sets).toHaveLength(3);
  expect(r.twelve).toMatchObject({ over: true, sets: [{ a: 12, b: 10 }] });
});


test('v1.4 liveState : setStart marque le début du set en cours', async ({ page }) => {
  const r = await page.evaluate(() => [window.PP.logic.liveState('ab', 2, 'a').setStart, window.PP.logic.liveState('a'.repeat(11) + 'b', 2, 'a').setStart]);
  expect(r).toEqual([0, 11]);
});
