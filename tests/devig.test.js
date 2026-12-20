import test from 'node:test';
import assert from 'node:assert/strict';
import { METHODS, METHOD_NAMES, fair, implied, evPct, evUnderMethods, DEFAULT_METHOD } from '../lib/devig.js';
import { evaluate, verdict } from '../lib/devig-eval.js';
import { createCalibration } from '../lib/calibration.js';

const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} vs ${b}`);

test('every method returns probabilities that add up to 1', () => {
  for (const odds of [[-110, -110], [-917, 633], [-150, 130], [-1500, 800], [350, -420], [105, -125]]) {
    for (const m of METHOD_NAMES) { const f = fair(odds, m); assert.ok(f, `${m} ${odds}`); near(f.p[0] + f.p[1], 1, 1e-9); assert.ok(f.p.every((x) => x > 0 && x < 1)); }
  }
});
test('an even market is split evenly by every method', () => {
  for (const m of METHOD_NAMES) near(fair([-110, -110], m).p[0], 0.5, 1e-9);
});
test('Miami +633 against Green Bay -917: the worked example', () => {
  const q = [implied(-917), implied(633)];
  near(q[0] + q[1], 1.0380972, 1e-6);
  near(fair([-917, 633], 'multiplicative').p[1], 0.1314189, 1e-6);
  const k = Math.log(0.10884728) / Math.log(q[1]);   // the power exponent that solves the sum
  near(k, 1.11337, 1e-4);
  near(fair([-917, 633], 'power').p[1], 0.1088473, 1e-6);
  near(q[0] ** k + q[1] ** k, 1, 1e-6);
  near(evPct(fair([-917, 633], 'multiplicative').p[1], 770), 14.334, 1e-2);
  near(evPct(fair([-917, 633], 'power').p[1], 770), -5.303, 1e-2);
});
test('power takes more margin off the longshot than multiplicative does; the methods meet at even odds', () => {
  const m = fair([-917, 633], 'multiplicative').p[1], p = fair([-917, 633], 'power').p[1], s = fair([-917, 633], 'shin').p[1];
  assert.ok(p < s && s < m);
});
test('no margin to remove leaves the prices alone', () => {
  for (const m of ['power', 'shin', 'odds-ratio']) near(fair([100, 100], m).p[0], 0.5, 1e-9);
});
test('evUnderMethods brackets the chosen method', () => {
  const r = evUnderMethods([-917, 633], 1, 770);
  assert.ok(r.low <= r.main.ev && r.main.ev <= r.high);
  assert.ok(r.low < 0 && r.high > 10);          // a longshot that only looks good under one method
  const s = evUnderMethods([-113, -103], 0, -102);    // a near-even total: the methods agree
  assert.ok(s.high - s.low < 0.6);
  assert.equal(DEFAULT_METHOD, 'shin');
});

// Deterministic generator so the test never flakes.
const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
test('evaluate favors the method that generated the outcomes', () => {
  const r = rng(7), games = [];
  const am = (p) => (p >= 0.5 ? Math.round(-100 * p / (1 - p)) : Math.round(100 * (1 - p) / p));
  for (let i = 0; i < 12000; i++) {
    const pTrue = 0.08 + r() * 0.84;                       // true home chance
    const bias = 0.7;                                      // books shade the longshot's price: implied q = true^0.7 style
    const qh = Math.min(0.97, pTrue ** bias), qa = Math.min(0.97, (1 - pTrue) ** bias);
    games.push({ hm: am(qh), am: am(qa), homeWin: r() < pTrue ? 1 : 0 });
  }
  const res = evaluate(games);
  const worst = (m) => Math.max(...Object.values(res.longshots).filter((l) => l.n > 100).map((l) => Math.abs(l.methods[m].z)));
  assert.ok(worst('multiplicative') > worst('power'), 'power should fit a power-distorted market better');
  assert.ok(verdict(res, { minSides: 100 }).enough);
});
test('verdict refuses to pick when there are too few longshot results', () => {
  const res = evaluate([{ hm: -150, am: 130, homeWin: 1 }]);
  assert.equal(verdict(res).enough, false);
});

test('the ledger records the last pregame Pinnacle price and settles on the final score', () => {
  const store = { docs: {}, get(n, i) { return (this.docs[n] ||= i); }, save() {} };
  const q = (h, a) => ({ integrity: { ml: { home: { american_odds: h }, away: { american_odds: a } } } });
  let game = { id: 9, start: 'x', state: 'pre', home: 'A', away: 'B', books: { pin: q(-150, 130) }, final: null };
  const cal = createCalibration({ engines: { nfl: { scan: () => [game] } }, store });
  cal.tick(); game = { ...game, books: { pin: q(-160, 140) } }; cal.tick();
  assert.equal(Object.keys(store.docs.devig_ledger.games).length, 1);
  assert.equal(store.docs.devig_ledger.games['nfl-9'].hm, -160);
  game = { ...game, state: 'post', final: { home: 20, away: 17 } }; cal.tick();
  assert.equal(store.docs.devig_ledger.games['nfl-9'].homeWin, 1);
  assert.equal(cal.report().settled, 1);
  cal.close();
});
