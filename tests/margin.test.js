import test from 'node:test';
import assert from 'node:assert/strict';
import { createMarginModel, tiltTo, tiltMean, mirror, meanOf, cut, bet, evOf, breakEven, fairAmerican } from '../lib/margin.js';
import { loadSnapshot } from '../lib/marginsamples.js';

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) < tol, `${a} vs ${b}`);
const { samples } = loadSnapshot('nfl');
const M = createMarginModel(samples);

test('a distribution sums to 1 and puts its mass near the spread', () => {
  const { p } = M.pmf(7); near(p.reduce((s, x) => s + x, 0), 1);
  const m = meanOf(p); assert.ok(m > 6 && m < 8.5, `mean ${m}`);
});
test('3 and 7 are key numbers: a favorite of 7 wins by exactly 7 more often than by 6 or 8', () => {
  const { p } = M.pmf(7); const at = (d) => p[d + 90];
  assert.ok(at(7) > at(6) && at(7) > at(8));
  assert.ok(at(3) > at(2) && at(3) > at(4));
});
test('win, push and lose add to 1; a whole number has a push and a half does not', () => {
  const { p } = M.pmf(7);
  for (const L of [6.5, 7, 7.5, -3, 0.5]) { const c = cut(p, L); near(c.win + c.push + c.lose, 1); }
  assert.ok(cut(p, 7).push > 0.05); assert.equal(cut(p, 6.5).push, 0);
});
test('tilting reproduces the sharp price at its own number', () => {
  for (const [S, target] of [[3, 0.5], [7, 0.54], [13.5, 0.49], [1, 0.46], [24, 0.52]]) {
    const { p } = M.pmf(S); const t = tiltTo(p, S, target); const c = cut(t.p, S);
    near(c.win / (c.win + c.lose), target, 1e-9); near(t.p.reduce((s, x) => s + x, 0), 1);
  }
});
test('an impossible anchor is clamped, not extrapolated', () => {
  const { p } = M.pmf(7); const t = tiltTo(p, 7, 1 - 1e-9); assert.equal(t.clamped, true);
});
test('tilting to a mean gives that mean; mirror swaps favorite and dog', () => {
  const { p } = M.pmf(10); const t = tiltMean(p, 8.25); near(meanOf(t.p), 8.25, 1e-7);
  near(meanOf(mirror(p)), -meanOf(p), 1e-9);
  const c = cut(p, 3), m = cut(mirror(p), -3); near(c.win, m.lose, 1e-9);
});
test('the dog and the favorite at the same number are exact opposites', () => {
  const { p } = M.pmf(6.5); const f = bet(p, 'fav', 6), d = bet(p, 'dog', 6);
  near(f.win, d.lose); near(f.lose, d.win); near(f.push, d.push);
});
test('crossing a key number costs more than crossing an ordinary one', () => {
  const { p } = M.pmf(7); const drop = (a, b) => cut(p, a).win - cut(p, b).win;
  assert.ok(drop(6.5, 7.5) > 2.5 * drop(4.5, 5.5), 'moving 6.5 to 7.5 crosses 7');
  assert.ok(drop(2.5, 3.5) > 2.5 * drop(4.5, 5.5), 'moving 2.5 to 3.5 crosses 3');
});
test('EV at the break-even price is exactly the edge asked for', () => {
  const { p } = M.pmf(3); const t = tiltTo(p, 3, 0.52);
  for (const L of [-1.5, 2.5, 3, 3.5, 7]) for (const side of ['fav', 'dog']) for (const edge of [0, 2]) {
    const c = bet(t.p, side, L), be = breakEven(c, edge);
    assert.ok(be != null);
    assert.ok(Math.abs(evOf(c, be) - edge) < 0.7, `${side} ${L} edge ${edge}: be ${be} ev ${evOf(c, be)}`);   // within the rounding of a whole American price
  }
});
test('a push returns the stake: EV counts only win and lose', () => {
  const c = { win: 0.45, push: 0.1, lose: 0.45 };
  near(evOf(c, -110), (0.45 * (100 / 110) - 0.45) * 100, 1e-9);
  assert.equal(breakEven({ win: 0.5, lose: 0.5 }, 0), 100);
  assert.equal(fairAmerican(0.5), 100);
});
test('a price worse than break-even has negative EV, a better one positive', () => {
  const c = { win: 0.55, push: 0, lose: 0.45 }; const be = breakEven(c, 0);
  assert.equal(be, -122); assert.ok(evOf(c, -110) > 0); assert.ok(evOf(c, -135) < 0);
});

test('nudging the market distribution: weight 0 is the market, weight 1 reaches the projected mean', async () => {
  const { meanOf, tiltTo, tiltMean, createMarginModel: mk } = await import('../lib/margin.js');
  const { loadSnapshot } = await import('../lib/marginsamples.js');
  const m = mk(loadSnapshot('nfl').samples), base = m.pmf(3).p, market = tiltTo(base, 3, 0.5).p;
  const same = tiltMean(market, meanOf(market) + 0 * 5).p;
  assert.ok(same.every((x, i) => Math.abs(x - market[i]) < 1e-9));
  const full = tiltMean(market, meanOf(market) + 1).p;
  assert.ok(Math.abs(meanOf(full) - (meanOf(market) + 1)) < 1e-6);
});

test('the committed model backtests carry a weight inside [0, 1] and a CI that contains it or is stated', async () => {
  const fs = await import('node:fs');
  for (const s of ['nfl', 'ncaaf']) {
    const j = JSON.parse(fs.readFileSync(new URL(`../lib/catalog/model-proof-${s}.json`, import.meta.url), 'utf8'));
    assert.ok(j.weight >= 0 && j.weight <= 1 && j.n > 1000 && j.bCI.length === 2 && j.bCI[0] <= j.b && j.b <= j.bCI[1]);
  }
});
