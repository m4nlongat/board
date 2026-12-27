import test from 'node:test';
import assert from 'node:assert/strict';
import '../web/edges/edges.js';

const { parseQuery, matches, passes, group, sortGroups, breakEven, fairPrice, floorPrice, worst, betKey, decimal } = globalThis.tbEdges;
const NOW = Date.parse('2026-01-10T15:00:00Z');
let id = 0;
const row = (o = {}) => ({ id: `r${++id}`, sport: 'nfl', gameId: 'g1', market: 's', side: 'home', label: 'Bears +3', book: 'novig', bookName: 'Novig', away: 'Green Bay Packers', home: 'Chicago Bears', odds: 105, evPct: 3, evLow: 1, live: false, start: '2026-01-10T17:00:00Z', observedAt: NOW - 1000, references: [{ book: 'pin', odds: -104, evLow: 1 }], ...o });
const none = { sport: '', market: '', books: [], min: 0, quick: [], q: '', sort: 'value' };
const ctx = (o = {}) => ({ now: NOW, mine: new Set(['czr']), saved: new Set(), hidden: new Set(), query: parseQuery(''), ...o });

test('search turns plain words into filters and keeps the rest as text', () => {
  const q = parseQuery('NFL tonight $2 hard rock under');
  assert.deepEqual([q.sport, q.day, q.min, q.side, q.words], ['nfl', 0, 2, 'under', ['hard', 'rock']]);
  assert.deepEqual(parseQuery('constructor $').words, ['constructor', '$']);
  assert.equal(parseQuery('cfb').sport, 'ncaaf');
  assert.equal(parseQuery('$2.5+').min, 2.5);
});

test('every word must match a team, the bet or the book', () => {
  assert.ok(matches(row(), parseQuery('bears novig'), NOW));
  assert.ok(!matches(row(), parseQuery('bears caesars'), NOW));
  assert.ok(!matches(row(), parseQuery('nhl'), NOW));
  assert.ok(!matches(row({ evPct: 1.99 }), parseQuery('$2'), NOW));
  assert.ok(matches(row({ odds: -110 }), parseQuery('fav'), NOW) && !matches(row({ odds: -110 }), parseQuery('dog'), NOW));
});

test('quick filters mean what they say, and skipping one ignores only that one', () => {
  const f = (...quick) => ({ ...none, quick });
  assert.ok(!passes(row(), f('mine'), ctx()) && passes(row({ book: 'czr' }), f('mine'), ctx()));
  assert.ok(!passes(row(), f('both'), ctx()) && passes(row({ references: [{ book: 'pin' }, { book: 'circa' }] }), f('both'), ctx()));
  assert.ok(passes(row(), f('soon'), ctx()));
  assert.ok(!passes(row({ start: '2026-01-10T18:00:01Z' }), f('soon'), ctx()));
  assert.ok(!passes(row({ live: true }), f('soon'), ctx()) && passes(row({ live: true }), f('live'), ctx()));
  assert.ok(passes(row(), f('mine'), ctx(), 'mine') && !passes(row(), f('mine', 'live'), ctx(), 'mine'));
  const r = row(); assert.ok(!passes(r, none, ctx({ hidden: new Set([betKey(r)]) })));
});

test('the same bet at several books is one row led by the best price', () => {
  const a = row({ evPct: 2 }), b = row({ evPct: 4, book: 'czr' }), other = row({ gameId: 'g2' }), live = row({ live: true });
  const g = group([a, b, other, live]);
  assert.equal(g.length, 3);
  assert.equal(g[0].lead, b); assert.deepEqual(g[0].rows, [b, a]);
});

test('when both sides qualify only the better one is listed', () => {
  const a = row({ evPct: 4 }), b = row({ evPct: 2, label: 'Packers -3', side: 'away' }); a.twoWay = { id: b.id }; b.twoWay = { id: a.id };
  assert.deepEqual(group([b, a]).map((g) => g.lead.id), [a.id]);
});

test('sorting by worst case uses the stricter sharp book', () => {
  const a = row({ gameId: 'a', evPct: 5, evLow: 3, references: [{ evLow: 3 }, { evLow: 0.2 }] }), b = row({ gameId: 'b', evPct: 2, evLow: 1, references: [{ evLow: 1 }] });
  assert.equal(worst(a), 0.2);
  assert.deepEqual(sortGroups(group([a, b]), 'safe').map((g) => g.lead.gameId), ['b', 'a']);
  assert.deepEqual(sortGroups(group([a, b]), 'value').map((g) => g.lead.gameId), ['a', 'b']);
});

test('the lowest price still worth it never gives value away', () => {
  assert.equal(fairPrice(0.5), 100); assert.equal(fairPrice(0.6), -150); assert.equal(breakEven(0), null);
  for (let p = 0.03; p < 0.97; p += 0.00137) {
    const v = breakEven(p); assert.ok(v >= 100 || v < -100, `${v} is a price`);
    assert.ok(p * decimal(v) >= 1 - 1e-9, `${v} at ${p} loses`);
    const lower = v === 100 ? -101 : v - 1; assert.ok(p * decimal(lower) < 1 + 1e-9, `${lower} at ${p} would still be worth it`);
  }
  for (const odds of [-250, -111, 100, 105, 182, 600]) { const r = row({ odds, evLow: 1.5, references: [{ evLow: 1.5 }, { evLow: 0.4 }] }); assert.ok(decimal(floorPrice(r)) <= decimal(odds), 'the offered price is always at or above the floor'); }
});

test('my model agrees only when the price also pays on its number and it is not far from the sharp books', () => {
  const { agrees, QUICK } = globalThis.tbEdges;
  assert.equal(agrees({ model: { ev: 2.1, far: false } }), true);
  assert.equal(agrees({ model: { ev: -0.4, far: false } }), false);
  assert.equal(agrees({ model: { ev: 9, far: true } }), false, 'far from the sharp books usually means missing news');
  assert.equal(agrees({ model: { ev: 25.4, far: false } }), false, 'past 15% it is a different number or missing news far more often than value');
  assert.equal(agrees({ model: null, modelWhy: 'My model does not cover MLB.' }), false);
  assert.equal(QUICK.model[1]({ model: { ev: 1, far: false } }), true);
});
