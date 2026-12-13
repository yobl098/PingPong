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
