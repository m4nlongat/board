import test from 'node:test';
import assert from 'node:assert/strict';
import { quoteOf, noteQuote } from '../lib/betprice.js';

const snap = { at: 1, games: [{ id: 'g1', home: 'Home', away: 'Away', state: 'pre', markets: {
  ml: { line: null, fair: { home: -150, away: 150 }, quotes: { fd: { home: { odds: -160, line: null }, away: { odds: 140, line: null } } } },
  s: { line: -3.5, fair: { home: -105, away: 105 }, quotes: { fd: { home: { odds: -110, line: -3.5 }, away: { odds: -110, line: 3.5 } } } } } }] };
const ctx = { snapshot: () => snap };

test('a moneyline leg reads its book and the fair chance', () => {
  const q = quoteOf('nfl', { gid: 'g1', mkt: 'ml', side: 'away' }, 'fd', ctx);
  assert.equal(q.odds, 140); assert.equal(q.p, 0.4);
});
test('a spread leg gets a fair chance only at its own number', () => {
  assert.equal(quoteOf('nfl', { gid: 'g1', mkt: 's', side: 'away', line: 3.5 }, 'fd', ctx).p > 0, true);
  const q = quoteOf('nfl', { gid: 'g1', mkt: 's', side: 'away', line: 2.5 }, 'fd', ctx);
  assert.equal(q.p, null); assert.equal(q.odds, -110); assert.equal(q.line, 3.5);
});
test('a book that does not quote the side gives no price', () => {
  assert.equal(quoteOf('nfl', { gid: 'g1', mkt: 's', side: 'away', line: 2.5 }, 'dk', ctx), null);
  assert.equal(quoteOf('nfl', { gid: 'g1', mkt: 'ml', side: 'home', state: 'won' }, 'fd', ctx), null);
});
test('the series starts at the bet and only grows when something changes', () => {
  const l = {};
  assert.equal(noteQuote(l, { odds: 140, line: null, p: 0.4 }, 1000, { t: 0, odds: 150, line: null, p: 0.38 }), true);
  assert.deepEqual(l.hist, [[0, 150, null, 0.38], [1000, 140, null, 0.4]]);
  assert.equal(noteQuote(l, { odds: 140, line: null, p: 0.4 }, 2000), false);
  assert.equal(noteQuote(l, { odds: 135, line: null, p: 0.41 }, 3000), true);
  for (let i = 0; i < 300; i++) noteQuote(l, { odds: 100 + i, line: null, p: null }, 4000 + i);
  assert.equal(l.hist.length, 160); assert.deepEqual(l.hist[0], [0, 150, null, 0.38]);
});
