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
  for (const n of [1, 4, 0, '2', null]) {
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
